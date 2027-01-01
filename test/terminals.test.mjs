import assert from "node:assert/strict";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrTerminalKeyOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54396";
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "terminal-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "terminal-ticket-secret-0123456789abcdef", SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_terminalTerminal0001", SUPABASE_SECRET_KEY: "sb_secret_testterminalTerminal0001" });
delete process.env.PRICES_LIVE;
delete process.env.DISCOUNT_CODES;

const PROD = `${baseTree("288e3c8")}/api`;
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push(form);
    return new Response(JSON.stringify({ id: "cs_test_a1T2e3R4m5I6n7A8l9S0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_a1T2e3R4m5I6n7A8l9S0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const OLD = await import(`${PROD}/book.mjs`);
const OLD_TICKET = await import(`${PROD}/_ticket.mjs`);
const NEW = await import("../api/book.mjs");
const T = await import("../api/_trip.mjs");
const PL = await import("../api/_places.mjs");
const TICKET = await import("../api/_ticket.mjs");
const MAIL = await import("../api/_mail.mjs");
const EDITS = await import("../api/_edits.mjs");
const { MAIL: COPY } = await import("../api/_copy.mjs");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const OPEN = { jfk: ["1", "4", "5", "6", "8"], lga: ["B", "C"], ewr: ["A", "B", "C"] };
const ANY = /\bterminal\s*([1-9]|[a-e])\b|\bt([1-9])\b/i;
const compose = (text, terminal) => {
  const hit = ANY.exec(text);
  if (!hit) return terminal ? `${text}, Terminal ${terminal}` : text;
  const before = text.slice(0, hit.index);
  const after = text.slice(hit.index + hit[0].length);
  if (terminal) return `${before}Terminal ${terminal}${after}`;
  return /,\s*$/.test(before) ? before.replace(/,\s*$/, "") + after : before ? before.replace(/\s+$/, "") + after : after.replace(/^[\s,]+/, "");
};
const chains = (text, zone) => [
  ...OPEN[zone].map((t) => [t]),
  [""],
  [OPEN[zone][0], ""],
  [OPEN[zone].at(-1), "", OPEN[zone][0]],
  ["", OPEN[zone].at(-1), OPEN[zone][0], ""],
].map((steps) => steps.reduce((value, t) => compose(value, t), text));

const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + n * 86400000));
const DATE = "2026-12-23" > day(2) ? "2026-12-23" : day(14);
const LOCAL = "http://127.0.0.1:4173";
let n = 0;
async function ask(M, fields, action) {
  n += 1;
  const body = { passengers: "2", time: "10:00", date: DATE, name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action, nonce: `nonce-terminal-${String(n).padStart(12, "0")}` };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.7.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  return { answer: await res.json(), form: sent.length > before ? sent[before] : null };
}
const { percentCents: PC, AIRPORT_TOTALS } = await import("../api/_rates.mjs");
const HOURLY = T.hourlyPrice;
const tipless = (price) => {
  if (!price || !("untipped_cents" in price)) return price || null;
  const { untipped_cents, tips_cents, ...rest } = price;
  assert.deepEqual([untipped_cents, tips_cents], [rest.total_cents - rest.lines.filter((line) => /^Gratuity/.test(line.label)).reduce((sum, line) => sum + line.cents, 0), Object.fromEntries([10, 15, 20, 25].map((rate) => [rate, PC(rest.lines[0].cents, String(rate))]))], "the total without the tip and each percent's tip follow the answer's own lines");
  return rest;
};
const priced = (answer) => ({ kind: answer.kind, reason: answer.reason || "", classes: (answer.classes || []).map((c) => [c.class, c.total_cents, c.reason || ""]), vehicles: (answer.vehicles || []).map((v) => [v.vehicle, v.total_cents]), price: tipless(answer.price), extras: [answer.seat_cents, answer.small_dog_cents, answer.large_dog_cents, answer.stop_cents, answer.meet_cents] });
const L = await import("./release31-lib.mjs");
const later = (answer) => {
  const checked = L.answerLater(answer);
  assert.equal(checked.release31, undefined, JSON.stringify(checked.release31));
  return checked;
};
const apart = (answer) => { const p = priced(later(answer)); return [{ ...p, classes: p.classes.filter(([c]) => c !== "vip") }, [p.classes.findIndex(([c]) => c === "vip"), p.classes.find(([c]) => c === "vip")]]; };
const vipHour = (hours) => { const { fare, fee } = HOURLY("vip", hours); return fare + fee; };
const { vipCard, vipWant } = await import("./vip-lib.mjs");
const vipByMile = async (fields) => {
  const trip = await T.resolveTrip(T.readInput({ passengers: "2", time: "10:00", date: DATE, tip: "0", ...fields, class: "vip", action: "options" }), {});
  const want = vipWant(trip);
  assert.ok(want >= trip.legs.length * 35000 && trip.legs.every((leg) => vipCard(leg.ride.tenths, ["NJ", "NJ"]) <= want), JSON.stringify(fields));
  return want;
};
const vip = async (shape, zone, fields) => [2, /Secaucus/.test(shape) ? ["vip", await vipByMile(fields), ""] : shape === "by the hour" ? ["vip", vipHour(4), ""] : ["vip", AIRPORT_TOTALS.vip[zone] * (/return/.test(shape) ? 2 : 1), ""]];
const TEXTS = /^(?:payment_intent_data\[metadata\]|metadata)\[(?:from_text|to_text)\]$/;
const params = (form) => (form ? [...form].filter(([k]) => !/ref|reference|description|client_reference_id|idempotency|expires_at|custom_text/.test(k) && !TEXTS.test(k)).map(([k, v]) => `${k}=${v}`) : null);
const keys = (form) => (form ? [...form].map(([k]) => k).sort() : null);

const MAN = "350 5th Ave, New York, NY 10118";
const SECAUCUS = "Secaucus, NJ 07094";
const label = (id) => PL.localById(id).label;
const short = (id) => label(id).replace(/.*\((\w+)\), (?=Terminal \w$)/, (m, a) => `${a} `);
const ENDS = [
  ["jfk", { text: label("jfk"), id: "jfk" }],
  ["jfk", { text: short("jfk-t4"), id: "jfk-t4" }],
  ["jfk", { text: label("jfk-t8"), id: "jfk-t8" }],
  ["jfk", { text: "jfk", id: "jfk" }],
  ["jfk", { text: "JFK Airport", id: "" }],
  ["jfk", { text: "John F. Kennedy (JFK), Terminal 4", id: "" }],
  ["lga", { text: label("lga"), id: "lga" }],
  ["lga", { text: short("lga-tb"), id: "lga-tb" }],
  ["ewr", { text: label("ewr"), id: "ewr" }],
  ["ewr", { text: short("ewr-tc"), id: "ewr-tc" }],
];
const anchored = (end) => end.id || (PL.classifyText(end.text) || {}).id || "";
const forms = (end, zone) => [...chains(end.text, zone), label(zone), ...OPEN[zone].map((t) => `${label(zone)}, Terminal ${t}`)];
const SHAPES = [
  ["to Manhattan", (end, text) => ({ trip_type: "one", from_text: text, from_id: anchored(end), to_text: MAN, class: "suv" })],
  ["to Secaucus by the mile", (end, text) => ({ trip_type: "one", from_text: text, from_id: anchored(end), to_text: SECAUCUS, class: "suv" })],
  ["from Manhattan with a return", (end, text) => ({ trip_type: "one", from_text: MAN, to_text: text, to_id: anchored(end), class: "sedan", return: "1", return_date: DATE, return_time: "18:00", return_flight: "DL 402" })],
  ["by the hour", (end, text) => ({ trip_type: "hour", from_text: text, from_id: anchored(end), hours: "4", class: "first" })],
];

await test("T1 the open terminals are JFK 1, 4, 5, 6 and 8, LaGuardia B and C, and Newark A, B and C", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(PL.TERMINALS)), OPEN);
  assert.ok(Object.isFrozen(PL.TERMINALS) && Object.values(PL.TERMINALS).every(Object.isFrozen));
});

await test("T2 terminalOf reads the terminal a text names, in the place list's forms, Google's forms and typed forms", () => {
  const cases = [["JFK Terminal 4", "4"], ["John F. Kennedy (JFK), Terminal 4", "4"], ["LaGuardia (LGA), Terminal B", "B"], ["lga terminal c", "C"], ["JFK T8", "8"], ["JFK Airport Terminal 4, Queens, NY 11430, USA", "4"], ["Terminal B, East Elmhurst, NY 11371", "B"], ["Newark Liberty (EWR), Terminal A", "A"], ["John F. Kennedy (JFK)", ""], ["Newark Liberty (EWR)", ""], ["LaGuardia Airport, East Elmhurst, NY 11371", ""], ["", ""]];
  for (const [text, want] of cases) assert.equal(PL.terminalOf(text), want, text);
});

await test("T3 withTerminal writes the choice the way the place list does, and Not sure yet takes it out", () => {
  const cases = [["John F. Kennedy (JFK)", "4", "John F. Kennedy (JFK), Terminal 4"], ["JFK Terminal 4", "8", "JFK Terminal 8"], ["JFK Terminal 4", "", "JFK"], ["John F. Kennedy (JFK), Terminal 4", "", "John F. Kennedy (JFK)"], ["JFK Terminal 4, Queens, NY", "", "JFK, Queens, NY"], ["Terminal 4, Jamaica, NY 11430", "", "Jamaica, NY 11430"], ["LaGuardia (LGA)", "B", "LaGuardia (LGA), Terminal B"], ["JFK T4", "6", "JFK Terminal 6"], ["John F. Kennedy (JFK)", "", "John F. Kennedy (JFK)"]];
  for (const [text, terminal, want] of cases) {
    assert.equal(PL.withTerminal(text, terminal), want, `${text} with ${terminal || "Not sure yet"}`);
    assert.equal(compose(text, terminal), want, `the booking page writes ${text} with ${terminal || "Not sure yet"} the same way`);
  }
});

await test("T4 a terminal chosen on a JFK, LaGuardia or Newark end never changes the options or a Stripe parameter: every choice, chain of choices and place list form equals production for the end as picked, for a flat fare, a fare by the mile, a drop-off with a return and an hourly start, with the VIP First Class SUV checked on its own", async () => {
  let compared = 0;
  for (const [zone, end] of ENDS) {
    for (const [shape, make] of SHAPES) {
      const plain = make(end, end.text);
      const [was, paidWas] = [await ask(OLD, plain, "options"), await ask(OLD, plain, "pay")];
      assert.equal(paidWas.answer.kind, "pay", `${shape} ${end.text} pays in production`);
      for (const text of forms(end, zone)) {
        const fields = make(end, text);
        const now = await ask(NEW, fields, "options");
        const [rest, own] = apart(now.answer);
        assert.deepEqual(rest, priced(was.answer), `${shape} ${end.text} as ${text}`);
        assert.deepEqual(own, await vip(shape, zone, fields), `${shape} ${text}: the VIP First Class SUV third, on its own`);
        const paid = await ask(NEW, fields, "pay");
        assert.equal(paid.answer.kind, "pay", `${shape} ${text}`);
        assert.deepEqual(params(paid.form), L.textsLater(params(paidWas.form), params(paid.form)), `${shape} ${end.text} as ${text}`);
        assert.deepEqual(keys(paid.form), L.keysLater(keys(paidWas.form)), `${shape} ${text} writes no new Stripe key but return_ride in place of pickup_at and return_at`);
        const field = shape.startsWith("from Manhattan") ? "to_text" : "from_text";
        for (const key of [`metadata[${field}]`, `payment_intent_data[metadata][${field}]`]) assert.equal(paid.form.get(key), text, `${shape} keeps the terminal in ${key}`);
        compared += 1;
      }
    }
  }
  assert.equal(compared, ENDS.reduce((sum, [zone, end]) => sum + SHAPES.length * forms(end, zone).length, 0));
});

await test("T5 the fare by the mile from JFK to Secaucus differs between the JFK row and JFK Terminal 4 picked from the list, and each keeps its own production price with any terminal chosen on it", async () => {
  const suv = async (M, text, id) => (await ask(M, { trip_type: "one", from_text: text, from_id: id, to_text: SECAUCUS, class: "suv" }, "options")).answer.classes.find((c) => c.class === "suv").total_cents;
  const [airport, four] = [await suv(OLD, label("jfk"), "jfk"), await suv(OLD, short("jfk-t4"), "jfk-t4")];
  assert.notEqual(airport, four, "the terminal row has its own address and so its own miles");
  for (const text of chains(label("jfk"), "jfk")) assert.equal(await suv(NEW, text, "jfk"), airport, text);
  for (const text of chains(short("jfk-t4"), "jfk")) assert.equal(await suv(NEW, text, "jfk-t4"), four, text);
});

await test("T6 a Google pick of a JFK place keeps its ticket and its place with any terminal chosen, also when the booking page has matched the pick to a place row, and a text that changes more than the terminal loses the ticket, with the VIP First Class SUV checked on its own", async () => {
  const now = Date.now();
  const picked = "JFK Terminal 4, Queens, NY";
  const ticket = TICKET.signTicket("mock-jfk-t4", "jfk", picked, now);
  assert.ok(OLD_TICKET.verifyTicket(ticket, picked, now), "production reads the same ticket");
  for (const id of ["", "jfk-t4"]) {
    for (const text of chains(picked, "jfk")) {
      const trip = await T.placeTrip(T.readInput({ trip_type: "one", from_text: text, from_ticket: ticket, from_id: id, to_text: MAN, date: DATE, time: "10:00", passengers: "2", class: "suv", action: "options" }), { now });
      assert.deepEqual([trip.ends.from.place, trip.ends.from.zone, trip.ends.from.text], ["mock-jfk-t4", "jfk", text], `${text} with the row ${id || "none"}`);
      const fields = { trip_type: "one", from_text: text, from_ticket: ticket, from_id: id, to_text: SECAUCUS, class: "suv" };
      const [was, got] = [await ask(OLD, { ...fields, from_text: picked }, "options"), await ask(NEW, fields, "options")];
      const [rest, own] = apart(got.answer);
      assert.deepEqual(rest, priced(was.answer), `${text} with the row ${id || "none"}`);
      assert.deepEqual(own, await vip("to Secaucus by the mile", "jfk", fields), `${text}: the VIP First Class SUV third, on its own`);
    }
  }
  for (const text of ["JFK Terminal 4, Brooklyn, NY", "LaGuardia Terminal B, Queens, NY", "Terminal 4, Queens, NY, Gate 9"]) {
    const trip = await T.placeTrip(T.readInput({ trip_type: "one", from_text: text, from_ticket: ticket, to_text: MAN, date: DATE, time: "10:00", passengers: "2", class: "suv", action: "options" }), { now });
    assert.notEqual(trip.ends.from.place, "mock-jfk-t4", text);
  }
});

await test("T7 a place row keeps its own place only for a text that names the same airport with a terminal added, changed or taken out, and text typed with no row resolves as before", async () => {
  const end = async (text, id = "") => (await T.placeTrip(T.readInput({ trip_type: "one", from_text: text, from_id: id, to_text: MAN, date: DATE, time: "10:00", passengers: "2", class: "suv", action: "options" }), {})).ends.from;
  for (const [text, id, place] of [["John F. Kennedy (JFK), Terminal 6", "jfk", "jfk"], ["John F. Kennedy (JFK), Terminal 4", "jfk", "jfk"], ["JFK Terminal 8", "jfk-t4", "jfk-t4"], ["JFK", "jfk-t4", "jfk-t4"], ["LaGuardia (LGA), Terminal C", "lga", "lga"], ["LGA Terminal C", "lga-tb", "lga-tb"], ["Newark Liberty (EWR), Terminal B", "ewr", "ewr"]]) {
    const got = await end(text, id);
    assert.deepEqual([got.place, got.id, got.text], [place, place, text], `${text} on ${id}`);
  }
  assert.equal((await end("LaGuardia (LGA), Terminal B", "jfk")).place, "lga-tb", "another airport is not the row's place");
  assert.equal((await end("Teterboro (TEB), Terminal 4", "teb")).place, "teb", "Teterboro has no terminal choice and resolves as before");
  assert.equal((await end("John F. Kennedy (JFK), Terminal 4")).place, "jfk-t4");
  assert.equal((await end("John F. Kennedy (JFK), Terminal 6")).place, "jfk-t6", "typed with no row it is the row of Terminal 6, as Terminal 4 is");
  assert.equal((await end("JFK Terminal 4")).place, "jfk-t4");
});

const NEAR = `${baseTree("8e6dfb8")}/api`;
await test("T9 JFK Terminal 6 typed in any form has a price in every car, the airport's own to Manhattan and its row's by the mile, and every other airport text, JFK Terminal 7 and LaGuardia Terminal A too, costs to the cent what it cost before the row", async () => {
  const WAS = await import(`${NEAR}/book.mjs`);
  const totals = async (M, text, id, to) => { const { answer } = await ask(M, { trip_type: "one", from_text: text, from_id: id, to_text: to, class: "suv" }, "options"); return [answer.kind, ...(answer.classes || []).map((c) => [c.class, c.total_cents]), ...(answer.vehicles || []).map((v) => [v.vehicle, v.total_cents])]; };
  const PELHAM = "Pelham, NY 10803";
  const typed = await totals(NEW, "JFK Terminal 6", "", MAN);
  assert.equal(typed[0], "options", "JFK Terminal 6 typed has a price");
  const mile = await totals(NEW, label("jfk-t6"), "jfk-t6", PELHAM);
  const flat = await totals(NEW, label("jfk"), "jfk", MAN);
  assert.ok(flat[0] === "options" && flat.length === 14 && flat.slice(1).every(([, cents]) => cents > 0), JSON.stringify(flat));
  assert.ok(mile[0] === "options" && mile.length === 14, JSON.stringify(mile));
  for (const text of ["JFK Terminal 6", "jfk t6", "Terminal 6 JFK", "JFK Airport Terminal 6", "JFK Terminal 6, Queens, NY", "JFK Terminal 6, Jamaica, NY 11430"]) {
    const [near, far] = [await totals(NEW, text, "", MAN), await totals(NEW, text, "", PELHAM)];
    for (const c of ["suv", "sedan", "vip", "first"]) assert.deepEqual(near.find(([k]) => k === c), flat.find(([k]) => k === c), `${text} ${c}`);
    assert.deepEqual(far, mile, text);
  }
  for (const text of ["JFK", "JFK Terminal 1", "JFK Terminal 4", "JFK Terminal 5", "JFK Terminal 7", "John F. Kennedy (JFK), Terminal 7", "JFK Terminal 8", "LaGuardia", "LGA Terminal A", "LaGuardia (LGA), Terminal A", "LGA Terminal B", "LGA Terminal C", "Newark Airport", "EWR Terminal A", "EWR Terminal B", "EWR Terminal C"]) for (const to of [MAN, PELHAM]) {
    const was = await totals(WAS, text, "", to);
    assert.ok(was[0] === "options" && was.length === 14, `${text} to ${to}`);
    assert.deepEqual(await totals(NEW, text, "", to), was, `${text} to ${to}`);
  }
});

let paidSerial = 0;
const sessionOf = (form) => {
  paidSerial += 1;
  const tag = String(paidSerial).padStart(8, "0");
  const metadata = Object.fromEntries([...form].map(([k, v]) => [/^metadata\[(.+)\]$/.exec(k), v]).filter(([m]) => m).map(([m, v]) => [m[1], v]));
  let total = 0;
  for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
  return { id: `cs_test_terminalMail${tag}`, object: "checkout.session", livemode: false, status: "complete", payment_status: "paid", amount_total: total, currency: "usd", client_reference_id: form.get("client_reference_id"), payment_intent: `pi_terminalMail${tag}`, customer_details: { name: "Pat Rider", email: "pat.rider@example.com", phone: "+12125550123" }, metadata };
};
async function booked(fields) {
  const { answer, form } = await ask(NEW, { trip_type: "one", class: "suv", ...fields }, "pay");
  assert.equal(answer.kind, "pay", JSON.stringify(fields));
  return sessionOf(form);
}
const meetLines = (letter) => {
  const lines = letter.text.split("\n");
  const at = lines.indexOf(COPY.where.heading);
  assert.ok(at >= 0, `the ${letter.kind} letter has ${COPY.where.heading}`);
  const end = lines.indexOf("", at);
  return lines.slice(at + 1, end < 0 ? undefined : end);
};

await test("T8 JFK Terminal 5 or 7, picked from the list as it is or changed, chosen on the JFK row, typed or set with Edit ride, gets the curb or inside wording of every other JFK terminal in the confirmation, the reminder and the change email, and no letter names Howard Beach, the AirTrain or Terminals 5 and 7", async () => {
  const W = COPY.where;
  const D = COPY.day;
  const JFK = label("jfk");
  const curb = `${W.curb} ${D.bags}`;
  const clean = (letter, name) => assert.doesNotMatch(`${letter.text} ${letter.html}`, /Howard Beach|AirTrain|Terminals 5 and 7/, name);
  const sign = { meet: "1", sign: "Pat Rider" };
  const outs = [
    ["JFK Terminal 5 picked, then Terminal 8", { from_text: `${JFK}, Terminal 8`, from_id: "jfk-t5" }, curb],
    ["JFK Terminal 7 picked, then Terminal 6", { from_text: `${JFK}, Terminal 6`, from_id: "jfk-t7" }, curb],
    ["JFK Terminal 5 picked with meet and greet, then Terminal 4", { from_text: `${JFK}, Terminal 4`, from_id: "jfk-t5", ...sign }, W.inside],
    ["JFK Terminal 5 picked as it is", { from_text: short("jfk-t5"), from_id: "jfk-t5" }, curb],
    ["JFK Terminal 7 picked as it is, with meet and greet", { from_text: short("jfk-t7"), from_id: "jfk-t7", ...sign }, W.inside],
    ["JFK Terminal 5 picked, then Not sure yet", { from_text: JFK, from_id: "jfk-t5" }, curb],
    ["the JFK row, then Terminal 5", { from_text: `${JFK}, Terminal 5`, from_id: "jfk" }, curb],
    ["the JFK row, then Terminal 7 with meet and greet", { from_text: `${JFK}, Terminal 7`, from_id: "jfk", ...sign }, W.inside],
    ["the JFK row, then Terminal 8", { from_text: `${JFK}, Terminal 8`, from_id: "jfk" }, curb],
    ["the JFK row typed as JFK T5", { from_text: "JFK T5", from_id: "" }, curb],
  ];
  for (const [name, fields, want] of outs) {
    const session = await booked({ to_text: MAN, ...fields });
    assert.equal(session.metadata.from_text, fields.from_text, name);
    const [confirmation] = MAIL.bookingLetters(session, { owners: [] });
    assert.equal(meetLines(confirmation)[0], want, `${name}: the confirmation`);
    assert.deepEqual(meetLines(MAIL.reminderLetter(session, ["a"])), [want], `${name}: the reminder`);
    clean(confirmation, `${name}: the confirmation`);
    clean(MAIL.reminderLetter(session, ["a"]), `${name}: the reminder`);
  }
  const back = (to_text, to_id) => booked({ from_text: MAN, to_text, to_id, class: "sedan", return: "1", return_date: DATE, return_time: "18:00", return_flight: "DL 402" });
  const landing = `${D.tracked} ${W.landing}`;
  for (const [name, session, want] of [["a return from JFK Terminal 5 picked, then Terminal 8", await back(`${JFK}, Terminal 8`, "jfk-t5"), `${curb} ${landing}`], ["a return from the JFK row, then Terminal 5", await back(`${JFK}, Terminal 5`, "jfk"), `${curb} ${landing}`]]) {
    const [confirmation] = MAIL.bookingLetters(session, { owners: [] });
    assert.deepEqual(meetLines(confirmation), [`${W.outLeg}: ${D.pickup}`, `${COPY.reminder.returnLeg}: ${want}`], `${name}: the confirmation`);
    assert.deepEqual(meetLines(MAIL.reminderLetter(session, ["b"])), [want], `${name}: the reminder of the return`);
    clean(confirmation, `${name}: the confirmation`);
  }
  const t5 = await booked({ from_text: short("jfk-t5"), from_id: "jfk-t5", to_text: MAN });
  const t4 = await booked({ from_text: short("jfk-t4"), from_id: "jfk-t4", to_text: MAN });
  const edited = (session, terminal, meet = false) => {
    const m = session.metadata;
    const row = { service: m.service, direction: m.direction, airport: m.airport, car_class: m.class, vehicle: m.vehicle, from_text: PL.withTerminal(m.from_text, terminal), to_text: m.to_text, pickup_at: m.pickup_at, passengers: 2, rider_name: "Pat Rider", rider_email: "pat.rider@example.com", rider_phone: "+12125550123", contact_by: "phone", meet_greet: meet, ends: null };
    return EDITS.overlay(session, row);
  };
  for (const [name, view, place, want] of [
    ["Edit ride sets Terminal 4 on JFK Terminal 5", edited(t5, "4"), "jfk-t5", curb],
    ["Edit ride sets Terminal 8 with meet and greet on JFK Terminal 5", edited(t5, "8", true), "jfk-t5", W.inside],
    ["Edit ride sets Not sure yet on JFK Terminal 5", edited(t5, ""), "jfk-t5", curb],
    ["Edit ride sets Terminal 5 on JFK Terminal 4", edited(t4, "5"), "jfk-t4", curb],
  ]) {
    assert.equal(view.metadata.places, `from ${place}`, `${name} keeps the booked place`);
    assert.deepEqual(meetLines(MAIL.changeLetter(view, ["a"], `change-${place}`)), [want], `${name}: the change email`);
    clean(MAIL.changeLetter(view, ["a"], `change-${place}`), `${name}: the change email`);
    assert.deepEqual(meetLines(MAIL.reminderLetter(view, ["a"])), [want], `${name}: the reminder`);
  }
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll terminals tests passed");
process.exit(0);
