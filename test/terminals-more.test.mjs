import assert from "node:assert/strict";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrTerminalsMoreKeyInTests"].join("_");
const BASE = "http://127.0.0.1:54397";
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "terminals-more-ref-secret-0123456789ab", PLACE_TICKET_SECRET: "terminals-more-ticket-secret-0123456789", SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_terminalsMore00001", SUPABASE_SECRET_KEY: "sb_secret_testterminalsMore00001" });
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
    return new Response(JSON.stringify({ id: "cs_test_b2T3e4R5m6M7o8R9e0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_b2T3e4R5m6M7o8R9e0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const OLD = await import(`${PROD}/book.mjs`);
const NEW = await import("../api/book.mjs");
const PL = await import("../api/_places.mjs");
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
const chains = (text, zone) => [
  ...OPEN[zone].map((t) => [t]),
  [""],
  [OPEN[zone][0], ""],
  [OPEN[zone].at(-1), "", OPEN[zone][0]],
  ["", OPEN[zone].at(-1), OPEN[zone][0], ""],
].map((steps) => steps.reduce((value, t) => PL.withTerminal(value, t), text));

const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + n * 86400000));
const DATE = "2026-12-23" > day(2) ? "2026-12-23" : day(14);
const LOCAL = "http://127.0.0.1:4173";
let n = 0;
async function ask(M, fields, action) {
  n += 1;
  const body = { passengers: "2", time: "10:00", date: DATE, name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action, nonce: `nonce-termmore-${String(n).padStart(12, "0")}` };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.8.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  return { answer: await res.json(), form: sent.length > before ? sent[before] : null };
}
const { percentCents: PC, AIRPORT_TOTALS } = await import("../api/_rates.mjs");
const { hourlyPrice: HOURLY } = await import("../api/_trip.mjs");
const tipless = (price) => {
  if (!price || !("untipped_cents" in price)) return price || null;
  const { untipped_cents, tips_cents, ...rest } = price;
  assert.deepEqual([untipped_cents, tips_cents], [rest.total_cents - rest.lines.filter((line) => /^Gratuity/.test(line.label)).reduce((sum, line) => sum + line.cents, 0), Object.fromEntries([10, 15, 20, 25].map((rate) => [rate, PC(rest.lines[0].cents, String(rate))]))], "the total without the tip and each percent's tip follow the answer's own lines");
  return rest;
};
const priced = (answer) => ({ kind: answer.kind, reason: answer.reason || "", classes: (answer.classes || []).map((c) => [c.class, c.total_cents, c.reason || ""]), vehicles: (answer.vehicles || []).map((v) => [v.vehicle, v.total_cents]), price: tipless(answer.price), extras: [answer.seat_cents, answer.small_dog_cents, answer.large_dog_cents, answer.stop_cents, answer.meet_cents] });
const R31 = await import("./release31-lib.mjs");
const later = (answer) => {
  const checked = R31.answerLater(answer);
  assert.equal(checked.release31, undefined, JSON.stringify(checked.release31));
  return checked;
};
const apart = (answer) => { const p = priced(later(answer)); return [{ ...p, classes: p.classes.filter(([c]) => c !== "vip") }, [p.classes.findIndex(([c]) => c === "vip"), p.classes.find(([c]) => c === "vip")]]; };
const vipHour = (hours) => { const { fare, fee } = HOURLY("vip", hours); return fare + fee; };
const { vipCard, vipWant } = await import("./vip-lib.mjs");
const NEW_T = await import("../api/_trip.mjs");
const vipByMile = async (fields) => {
  const trip = await NEW_T.resolveTrip(NEW_T.readInput({ passengers: "2", time: "10:00", date: DATE, tip: "0", ...fields, class: "vip", action: "options" }), {});
  const want = vipWant(trip);
  assert.ok(want >= trip.legs.length * 35000 && trip.legs.every((leg) => vipCard(leg.ride.tenths, ["NJ", "NJ"]) <= want), JSON.stringify(fields));
  return want;
};
const vip = async (shape, zone, fields) => [2, /Secaucus/.test(shape) ? ["vip", await vipByMile(fields), ""] : shape === "by the hour" ? ["vip", vipHour(4), ""] : ["vip", AIRPORT_TOTALS.vip[zone] * (/return/.test(shape) ? 2 : 1), ""]];
const TEXTS = /^(?:payment_intent_data\[metadata\]|metadata)\[(?:from_text|to_text)\]$/;
const params = (form) => (form ? [...form].filter(([k]) => !/ref|reference|description|client_reference_id|idempotency|expires_at|custom_text/.test(k) && !TEXTS.test(k)).map(([k, v]) => `${k}=${v}`) : null);
const keys = (form) => (form ? [...form].map(([k]) => k).sort() : null);
const lines = (form) => {
  const out = [];
  for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) out.push(form.get(`line_items[${i}][price_data][product_data][name]`));
  return out;
};

const MAN = "350 5th Ave, New York, NY 10118";
const SECAUCUS = "Secaucus, NJ 07094";
const label = (id) => PL.localById(id).label;
const short = (id) => label(id).replace(/.*\((\w+)\), (?=Terminal \w$)/, (m, a) => `${a} `);
const anchored = (end) => end.id || (PL.classifyText(end.text) || {}).id || "";
const forms = (end, zone) => [...chains(end.text, zone), label(zone), ...OPEN[zone].map((t) => `${label(zone)}, Terminal ${t}`)];
const RETURN = { return: "1", return_date: DATE, return_time: "18:00", return_flight: "UA 1150" };

const DROPS = [
  ["jfk", { text: label("jfk"), id: "jfk" }],
  ["jfk", { text: short("jfk-t1"), id: "jfk-t1" }],
  ["jfk", { text: label("jfk-t8"), id: "jfk-t8" }],
  ["lga", { text: label("lga"), id: "lga" }],
  ["lga", { text: short("lga-tc"), id: "lga-tc" }],
  ["lga", { text: label("lga-ta"), id: "lga-ta" }],
  ["ewr", { text: label("ewr"), id: "ewr" }],
  ["ewr", { text: short("ewr-ta"), id: "ewr-ta" }],
  ["ewr", { text: label("ewr-tb"), id: "ewr-tb" }],
  ["ewr", { text: short("ewr-tc"), id: "ewr-tc" }],
  ["ewr", { text: "Newark Airport", id: "" }],
  ["ewr", { text: "EWR Terminal B", id: "" }],
];
const DROP_SHAPES = [
  ["from Manhattan one way", (end, text) => ({ trip_type: "one", from_text: MAN, to_text: text, to_id: anchored(end), class: "sedan" })],
  ["from Secaucus by the mile one way", (end, text) => ({ trip_type: "one", from_text: SECAUCUS, to_text: text, to_id: anchored(end), class: "suv" })],
  ["from Manhattan with a return", (end, text) => ({ trip_type: "one", from_text: MAN, to_text: text, to_id: anchored(end), class: "suv", ...RETURN })],
  ["from Secaucus by the mile with a return", (end, text) => ({ trip_type: "one", from_text: SECAUCUS, to_text: text, to_id: anchored(end), class: "suv", ...RETURN })],
];
const NEWARK = [
  ["ewr", { text: label("ewr"), id: "ewr" }],
  ["ewr", { text: short("ewr-ta"), id: "ewr-ta" }],
  ["ewr", { text: label("ewr-tb"), id: "ewr-tb" }],
  ["ewr", { text: short("ewr-tc"), id: "ewr-tc" }],
  ["ewr", { text: "Newark Liberty International Airport Terminal A, Newark, NJ 07114", id: "" }],
];
const PICKUP_SHAPES = [
  ["to Manhattan", (end, text) => ({ trip_type: "one", from_text: text, from_id: anchored(end), to_text: MAN, class: "suv" })],
  ["to Secaucus by the mile", (end, text) => ({ trip_type: "one", from_text: text, from_id: anchored(end), to_text: SECAUCUS, class: "suv" })],
  ["to Manhattan with a return", (end, text) => ({ trip_type: "one", from_text: text, from_id: anchored(end), to_text: MAN, class: "sedan", ...RETURN, return_flight: "" })],
  ["by the hour", (end, text) => ({ trip_type: "hour", from_text: text, from_id: anchored(end), hours: "4", class: "first" })],
];

async function same(list, shapes, field) {
  let compared = 0;
  for (const [zone, end] of list) {
    for (const [shape, make] of shapes) {
      const plain = make(end, end.text);
      const [was, paidWas] = [await ask(OLD, plain, "options"), await ask(OLD, plain, "pay")];
      assert.equal(paidWas.answer.kind, "pay", `${shape} ${end.text} pays in production: ${JSON.stringify(paidWas.answer).slice(0, 200)}`);
      for (const text of forms(end, zone)) {
        const fields = make(end, text);
        const now = await ask(NEW, fields, "options");
        const [rest, own] = apart(now.answer);
        assert.deepEqual(rest, priced(was.answer), `${shape} ${end.text} as ${text}`);
        assert.deepEqual(own, await vip(shape, zone, fields), `${shape} ${text}: the VIP First Class SUV third, on its own`);
        const paid = await ask(NEW, fields, "pay");
        assert.equal(paid.answer.kind, "pay", `${shape} ${text}`);
        assert.deepEqual(params(paid.form), R31.textsLater(params(paidWas.form), params(paid.form)), `${shape} ${end.text} as ${text}`);
        assert.deepEqual(keys(paid.form), R31.keysLater(keys(paidWas.form)), `${shape} ${text} writes no new Stripe key but return_ride in place of pickup_at and return_at`);
        assert.deepEqual(lines(paid.form), lines(paidWas.form), `${shape} ${text} has the same line items`);
        for (const key of [`metadata[${field}]`, `payment_intent_data[metadata][${field}]`]) assert.equal(paid.form.get(key), text, `${shape} keeps the terminal in ${key}`);
        compared += 1;
      }
    }
  }
  return compared;
}

await test("TM1 a drop-off terminal chosen on a ride to JFK, LaGuardia or Newark never changes the options or a Stripe parameter: every choice, chain of choices and place list form equals production for the drop-off as picked, one way and with a return, at a flat fare and by the mile, with the VIP First Class SUV checked on its own", async () => {
  const compared = await same(DROPS, DROP_SHAPES, "to_text");
  assert.equal(compared, DROPS.reduce((sum, [zone, end]) => sum + DROP_SHAPES.length * forms(end, zone).length, 0));
});

await test("TM2 Newark Terminals A, B and C picked from the list, the Newark row and a Google style Newark text keep their production price with every pickup terminal choice, to Manhattan, by the mile, with a return to Newark and by the hour, with the VIP First Class SUV checked on its own", async () => {
  const compared = await same(NEWARK, PICKUP_SHAPES, "from_text");
  assert.equal(compared, NEWARK.reduce((sum, [zone, end]) => sum + PICKUP_SHAPES.length * forms(end, zone).length, 0));
});

await test("TM3 by the mile from Secaucus each Newark terminal row keeps its own fare, so a choice on Terminal A does not move the trip to the Terminal C fare, and the return leg by the mile reads the same place", async () => {
  const suv = async (M, text, id, extra = {}) => (await ask(M, { trip_type: "one", from_text: SECAUCUS, to_text: text, to_id: id, class: "suv", ...extra }, "options")).answer.classes.find((c) => c.class === "suv").total_cents;
  const rows = ["ewr", "ewr-ta", "ewr-tb", "ewr-tc"];
  const fares = {};
  for (const id of rows) fares[id] = [await suv(OLD, label(id), id), await suv(OLD, label(id), id, RETURN)];
  assert.ok(new Set(rows.map((id) => fares[id][0])).size > 1, `the Newark rows have their own miles: ${JSON.stringify(fares)}`);
  for (const id of rows) {
    assert.ok(fares[id][1] > fares[id][0], `${id}: the return adds a leg`);
    for (const text of chains(label(id), "ewr")) assert.deepEqual([await suv(NEW, text, id), await suv(NEW, text, id, RETURN)], fares[id], `${text} on ${id}`);
  }
});

let paidSerial = 0;
const sessionOf = (form) => {
  paidSerial += 1;
  const tag = String(paidSerial).padStart(8, "0");
  const metadata = Object.fromEntries([...form].map(([k, v]) => [/^metadata\[(.+)\]$/.exec(k), v]).filter(([m]) => m).map(([m, v]) => [m[1], v]));
  let total = 0;
  for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
  return { id: `cs_test_termMoreMail${tag}`, object: "checkout.session", livemode: false, status: "complete", payment_status: "paid", amount_total: total, currency: "usd", client_reference_id: form.get("client_reference_id"), payment_intent: `pi_termMoreMail${tag}`, customer_details: { name: "Pat Rider", email: "pat.rider@example.com", phone: "+12125550123" }, metadata };
};
async function booked(fields) {
  const { answer, form } = await ask(NEW, { trip_type: "one", class: "suv", ...fields }, "pay");
  assert.equal(answer.kind, "pay", JSON.stringify(fields));
  return sessionOf(form);
}
const L = COPY.labels;
const row = (letter, name) => letter.text.split("\n").filter((line) => line.startsWith(`${name}: `)).map((line) => line.slice(name.length + 2));
const backFrom = new RegExp(`^${L.backFrom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("\\{time\\}", ".+").replace("\\{place\\}", "(.+)")}$`);

await test("TM4 on a round trip one place text serves both legs: the confirmation gives the return from the drop-off with its terminal, the reminder of the return picks up at that terminal and drops off at the pickup, and the ride out keeps its own ends", async () => {
  const cases = [
    ["to JFK Terminal 8 chosen on the JFK row", { from_text: MAN, to_text: `${label("jfk")}, Terminal 8`, to_id: "jfk", ...RETURN }],
    ["to LaGuardia Terminal B chosen on Terminal C", { from_text: MAN, to_text: "LGA Terminal B", to_id: "lga-tc", ...RETURN }],
    ["to Newark Terminal A picked from the list", { from_text: MAN, to_text: label("ewr-ta"), to_id: "ewr-ta", ...RETURN }],
    ["to Newark Terminal C chosen on Terminal A, by the mile", { from_text: SECAUCUS, to_text: `${label("ewr")}, Terminal C`, to_id: "ewr-ta", ...RETURN }],
    ["from Newark Terminal B with a return to it", { from_text: label("ewr-tb"), from_id: "ewr-tb", to_text: MAN, ...RETURN, return_flight: "" }],
  ];
  for (const [name, fields] of cases) {
    const session = await booked(fields);
    assert.deepEqual([session.metadata.from_text, session.metadata.to_text], [fields.from_text, fields.to_text], name);
    assert.equal(Object.keys(session.metadata).some((k) => /^return_(?:from|to|place|text)/.test(k)), false, `${name}: the return has no place of its own`);
    const [confirmation] = MAIL.bookingLetters(session, { owners: [] });
    assert.deepEqual(row(confirmation, L.from), [fields.from_text], `${name}: the confirmation pickup`);
    assert.deepEqual(row(confirmation, L.to), [fields.to_text], `${name}: the confirmation drop-off`);
    const back = row(confirmation, L.back);
    assert.equal(back.length, 1, `${name}: one return row`);
    assert.equal((backFrom.exec(back[0]) || [])[1], fields.to_text, `${name}: the return row ${back[0]}`);
    const out = MAIL.reminderLetter(session, ["a"]);
    assert.deepEqual([row(out, L.from), row(out, L.to)], [[fields.from_text], [fields.to_text]], `${name}: the reminder of the ride out`);
    const ret = MAIL.reminderLetter(session, ["b"]);
    assert.deepEqual([row(ret, L.from), row(ret, L.to)], [[fields.to_text], [fields.from_text]], `${name}: the reminder of the return`);
    assert.ok(ret.text.includes(COPY.reminder.returnLeg), `${name}: the return reminder names the return ride`);
  }
});

await test("TM5 Edit ride changing the drop-off terminal of a round trip keeps the booked drop-off place for both legs, and the change email and the return reminder give the new terminal", async () => {
  const cases = [
    [{ from_text: MAN, to_text: label("ewr-tb"), to_id: "ewr-tb", ...RETURN }, "C", "ewr-tb", `${label("ewr")}, Terminal C`],
    [{ from_text: MAN, to_text: `${label("lga")}, Terminal B`, to_id: "lga", ...RETURN }, "C", "lga", `${label("lga")}, Terminal C`],
    [{ from_text: SECAUCUS, to_text: short("jfk-t4"), to_id: "jfk-t4", ...RETURN }, "", "jfk-t4", "JFK"],
  ];
  for (const [fields, terminal, place, want] of cases) {
    const session = await booked(fields);
    const m = session.metadata;
    assert.match(m.places, new RegExp(`\\bto ${place}\\b`), `${fields.to_text} books ${place}`);
    const next = PL.withTerminal(m.to_text, terminal);
    assert.equal(next, want);
    const view = EDITS.overlay(session, { service: m.service, direction: m.direction, airport: m.airport, car_class: m.class, vehicle: m.vehicle, from_text: m.from_text, to_text: next, pickup_at: m.pickup_at, return_at: m.return_at, return_flight: m.return_flight, passengers: 2, rider_name: "Pat Rider", rider_email: "pat.rider@example.com", rider_phone: "+12125550123", contact_by: "phone", meet_greet: false, ends: null });
    assert.equal(view.metadata.to_text, want);
    assert.match(view.metadata.places, new RegExp(`\\bto ${place}\\b`), `${want} keeps the booked ${place}`);
    const change = MAIL.changeLetter(view, ["a", "b"], `change-${place}`);
    assert.deepEqual(row(change, L.to), [want], `the change email gives ${want}`);
    const ret = MAIL.reminderLetter(view, ["b"]);
    assert.deepEqual(row(ret, L.from), [want], `the return reminder picks up at ${want}`);
  }
});

await test("TM6 a drop-off terminal chosen on a ride with a stop to LaGuardia never changes the options or a Stripe parameter: every terminal form prices and pays as the drop-off as picked, so the booking page may keep the price it shows", async () => {
  const ride = (text) => ({ trip_type: "one", from_text: MAN, stop1_text: "26 Ann St, New York, NY 10038", to_text: text, to_id: "lga", class: "suv" });
  const was = await ask(NEW, ride(label("lga")), "options");
  const paidWas = await ask(NEW, ride(label("lga")), "pay");
  assert.deepEqual([was.answer.kind, paidWas.answer.kind, was.answer.price.lines.map((l) => l.label)], ["options", "pay", ["Fare", "Service fee", "Extra stop"]]);
  for (const text of forms({ text: label("lga"), id: "lga" }, "lga")) {
    const now = await ask(NEW, ride(text), "options");
    assert.deepEqual(priced(now.answer), priced(was.answer), text);
    const paid = await ask(NEW, ride(text), "pay");
    assert.equal(paid.answer.kind, "pay", text);
    assert.deepEqual([params(paid.form), keys(paid.form), lines(paid.form)], [R31.textsLater(params(paidWas.form), params(paid.form)), R31.keysLater(keys(paidWas.form)), lines(paidWas.form)], text);
  }
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll terminals more tests passed");
process.exit(0);
