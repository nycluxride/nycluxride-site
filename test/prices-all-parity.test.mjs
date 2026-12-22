import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54395";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_parityParityParity0001", SUPABASE_SECRET_KEY: "sb_secret_testparityParityParity0001" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "parity-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "parity-ticket-secret-0123456789abcdef", ...SUPABASE });
delete process.env.PRICES_LIVE;
delete process.env.DISCOUNT_CODES;

const PROD = "/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/api";
const REL3 = "/Users/alghuman/nycluxride-work/rel3-2026-12-10-proof/trees/live/rel3/api";
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { version: 0, book: null };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push({ form, total });
    return new Response(JSON.stringify({ id: "cs_test_a1B2c3D4e5F6g7H8i9J0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_a1B2c3D4e5F6g7H8i9J0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const OLD = await import(`${PROD}/book.mjs`);
const OLD_T = await import(`${PROD}/_trip.mjs`);
const OLD_P = await import(`${PROD}/_prices.mjs`);
const OLD_B = await import(`${PROD}/_book.mjs`);
const LIVE_B = await import(`${REL3}/book.mjs`);
const LIVE_T = await import(`${REL3}/_trip.mjs`);
const LIVE_P = await import(`${REL3}/_prices.mjs`);
const LIVE_BK = await import(`${REL3}/_book.mjs`);
const NEW = await import("../api/book.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const B = await import("../api/_book.mjs");
const OWNER = JSON.parse(readFileSync(new URL("./fixtures/owner-book.json", import.meta.url), "utf8"));
const TODAY = (book) => Object.fromEntries(P.SAVED_SHAPES[0].map((key) => [key, book[key]]));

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

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(realNow() + n * 86400000));
const DATES = ["2026-12-09", "2026-12-23", "2027-06-01"].map((date, i) => (date > day(1) ? date : day(2 + i)));
let n = 0;
async function ask(M, fields, action) {
  n += 1;
  const body = { passengers: "2", time: "10:00", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action, nonce: `nonce-parity-${String(n).padStart(12, "0")}` };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.6.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  const answer = await res.json();
  return { answer, call: sent.length > before ? sent[before] : null };
}
const described = (call) => (call ? [...call.form].filter(([k]) => /description/.test(k)).map(([k, v]) => `${k}=${v.replace(/\b[1-9]\d{7}\b/g, "REF")}`) : null);
const params = (call) => (call ? [...call.form].filter(([k]) => !/ref|reference|description|client_reference_id|idempotency|expires_at|custom_text/.test(k)).map(([k, v]) => `${k}=${v}`) : null);
const { percentCents: PC } = await import("../api/_rates.mjs");
const L = await import("./release31-lib.mjs");
const { VIP_AIRPORTS, vipCard, vipWant } = await import("./vip-lib.mjs");
const rides = (answer, row, label) => {
  const checked = L.answerLater(answer, Boolean(row.return));
  assert.equal(checked.release31, undefined, `${label} ${JSON.stringify(checked.release31)}`);
  return checked;
};
const WORDS = [["Gratuity for your chauffeur", "Tip for your driver"], ["Paid in full to your chauffeur.", "Paid in full to your driver."]];
const worded = (value) => (typeof value === "string" ? WORDS.reduce((text, [was, now]) => text.split(was).join(now), value) : Array.isArray(value) ? value.map(worded) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, worded(item)])) : value);
const tipless = (price) => {
  if (!price || !("untipped_cents" in price)) return price || null;
  const { untipped_cents, tips_cents, ...rest } = price;
  assert.deepEqual([untipped_cents, tips_cents], [rest.total_cents - rest.lines.filter((line) => /^Tip for your driver/.test(line.label)).reduce((sum, line) => sum + line.cents, 0), Object.fromEntries([10, 15, 20, 25].map((rate) => [rate, PC(rest.lines[0].cents, String(rate))]))], "the total without the tip and each percent's tip follow the answer's own lines");
  return rest;
};
const priced = (answer) => ({ kind: answer.kind, reason: answer.reason || "", classes: (answer.classes || []).map((c) => [c.class, c.total_cents, c.reason || ""]), vehicles: (answer.vehicles || []).map((v) => [v.vehicle, v.total_cents]), price: tipless(answer.price), extras: [answer.seat_cents, answer.small_dog_cents, answer.large_dog_cents, answer.stop_cents, answer.meet_cents] });

const MAN = "1535 Broadway, New York, NY 10036";
const ROWS = [
  ...["jfk", "lga", "ewr", "teb"].flatMap((ap) => ["sedan", "suv", "premium", "first", "electric", "sprinter"].map((cls) => ({ trip_type: "one", from_text: MAN, to_text: ap, to_id: ap, class: cls, ...(cls === "sprinter" && { sprinter: "sprinter-presidential" }) }))),
  ...["sedan", "first", "electric", "sprinter"].flatMap((cls) => ["Philadelphia, PA 19103", "Boston, MA 02116", "East Hampton, NY 11937", "Washington, DC 20001", "10 Elm St, Greenwich, CT 06830"].map((to) => ({ trip_type: "one", from_text: MAN, to_text: to, class: cls }))),
  { trip_type: "one", from_text: "Newark Liberty (EWR)", from_id: "ewr", to_text: "jfk", to_id: "jfk", class: "sedan" },
  { trip_type: "one", from_text: "Newark Liberty (EWR)", from_id: "ewr", to_text: "jfk", to_id: "jfk", class: "sprinter", sprinter: "sprinter-white-limo" },
  { trip_type: "one", from_text: "Newark Liberty (EWR)", from_id: "ewr", to_text: "jfk", to_id: "jfk", class: "sprinter", sprinter: "sprinter-limo-10" },
  { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "30 Hudson St, Jersey City, NJ 07302", class: "premium" },
  { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MAN, class: "sprinter", sprinter: "sprinter-limo", meet: "1", flight: "DL 401", tip: "20", infant_seats: "1", small_dogs: "1", large_dogs: "1" },
  { trip_type: "one", from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", to_text: "Teterboro (TEB)", to_id: "teb", class: "suv", tip: "custom", tip_amount: "30" },
  { trip_type: "one", from_text: MAN, to_text: "LaGuardia (LGA)", to_id: "lga", class: "electric", return: "1", return_time: "18:00", tip: "15" },
  ...[3, 4, 6, 12].flatMap((hours) => [["sedan", ""], ["first", ""], ["suv", "suv-navigator"], ["sprinter", "sprinter-executive"], ["sprinter", "sprinter-limo-10"]].map(([cls, vehicle]) => ({ trip_type: "hour", from_text: MAN, hours: String(hours), class: cls, ...(cls === "suv" && { suv: vehicle }), ...(cls === "sprinter" && { sprinter: vehicle }), tip: "20" }))),
  { trip_type: "one", from_text: "100 Court St, Brooklyn, NY 11201", to_text: "jfk", to_id: "jfk", class: "suv" },
  { trip_type: "one", from_text: "30-30 Steinway St, Astoria, NY 11103", to_text: "lga", to_id: "lga", class: "sedan" },
  { trip_type: "one", from_text: "LaGuardia (LGA)", from_id: "lga", to_text: "100 Elm St, Westfield, NJ 07090", class: "first" },
  { trip_type: "one", from_text: "Long Island MacArthur (ISP)", from_id: "isp", to_text: MAN, class: "electric" },
  { trip_type: "one", from_text: MAN, to_text: "Albany, NY 12207", class: "sprinter", sprinter: "sprinter-luxury-jet" },
  { trip_type: "one", from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", stop2_text: "200 Park Ave, New York, NY 10166", to_text: "jfk", to_id: "jfk", class: "premium" },
  { trip_type: "one", from_text: "100 Court St, Brooklyn, NY 11201", to_text: "Philadelphia, PA 19103", class: "sedan", return: "1", return_time: "18:00" },
  ...[3, 4, 12].flatMap((hours) => [["suv", "suv-suburban"], ["suv", "suv-denali"], ["premium", ""], ["electric", ""], ...["sprinter-luxury-jet", "sprinter-presidential", "sprinter-limo", "sprinter-white-limo"].map((vehicle) => ["sprinter", vehicle])].map(([cls, vehicle]) => ({ trip_type: "hour", from_text: MAN, hours: String(hours), class: cls, ...(cls === "suv" && { suv: vehicle }), ...(cls === "sprinter" && { sprinter: vehicle }), tip: "0" }))),
];
const { localById } = await import("../api/_places.mjs");
for (const row of ROWS) if (row.to_id && !row.to_text.includes(" ")) row.to_text = localById(row.to_id).label;
const vipWanted = async (row, answer) => {
  if (answer.reason) return [null, answer.reason];
  if (row.trip_type === "hour") return [15000 * Number(row.hours) + PC(15000 * Number(row.hours), "12"), ""];
  const legs = row.return ? 2 : 1;
  const trip = await T.resolveTrip(T.readInput({ time: "10:00", passengers: "2", ...row, tip: "0", action: "options" }), {});
  return [vipWant(trip) + Number(row.infant_seats || 0) * 2000 * legs + Number(row.small_dogs || 0) * 2000 + Number(row.large_dogs || 0) * 4500, ""];
};
const apart = async (answer, row, label) => {
  if (!answer.classes) return answer;
  const vip = answer.classes.find((c) => c.class === "vip");
  assert.deepEqual([answer.classes.indexOf(vip), vip.total_cents, vip.reason || ""], [2, ...(await vipWanted(row, answer))], `${label} vip`);
  return { ...answer, classes: answer.classes.filter((c) => c !== vip) };
};
const VIP_FIGURES = [{ ...VIP_AIRPORTS, mmu: 40000 }, { rate: 15000, hours: 3, fare: 45000, fee: 5400, total: 50400 }];
const withoutVip = (figures, label) => {
  assert.deepEqual([figures.nyc.vip, figures.hour.vip], VIP_FIGURES, `${label} vip`);
  const strip = (row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "vip"));
  return { ...figures, nyc: strip(figures.nyc), hour: strip(figures.hour) };
};
const later = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const onDate = (row, date) => ({ ...row, date, ...(row.return && { return_date: later(date, 2) }) });

const STATES = {
  "the factory book": () => Object.assign(db, { version: 0, book: null }),
  "today's 52 keys at their factory values": () => Object.assign(db, { version: 1, book: TODAY(P.FACTORY_BOOK) }),
  "today's 57 keys at their factory values": () => Object.assign(db, { version: 2, book: Object.fromEntries(P.SAVED_SHAPES[1].map((key) => [key, P.FACTORY_BOOK[key]])) }),
  "a full factory book with every key": () => Object.assign(db, { version: 3, book: P.FACTORY_BOOK }),
  "a book shaped like the owner's 35 live versions": () => Object.assign(db, { version: 35, book: TODAY(OWNER.book) }),
  "the owner's book as today's Prices screen saves it, with 57 keys": () => Object.assign(db, { version: 36, book: Object.fromEntries(P.SAVED_SHAPES[1].map((key) => [key, P.fillBook(TODAY(OWNER.book))[key]])) }),
};

await test("for every trip type on Dec 9, Dec 23 and 2027-06-01, every class price, Sprinter and SUV price, price line and extra in options, and every Stripe parameter and metadata value of a payment, equal production under the same book with the words tip and driver in place of gratuity and chauffeur, for the factory book, a 52-key and a 57-key factory book, a full factory book and the owner's book with 52 and 57 keys, with the new VIP First Class SUV checked on its own", async () => {
  process.env.PRICES_LIVE = "on";
  let compared = 0;
  const kinds = {};
  try {
    for (const [state, enter] of Object.entries(STATES)) {
      enter();
      shift += 31000;
      for (const date of DATES) {
        for (const row of ROWS.map((r) => onDate(r, date))) {
          const [was, now] = [await ask(OLD, row, "options"), await ask(NEW, row, "options")];
          assert.deepEqual(priced(await apart(rides(now.answer, row, `${state} ${date} options ${JSON.stringify(row)}`), row, `${state} ${date} options ${JSON.stringify(row)}`)), worded(priced(was.answer)), `${state} ${date} options ${JSON.stringify(row)}`);
          const [paidWas, paidNow] = [await ask(OLD, row, "pay"), await ask(NEW, row, "pay")];
          assert.equal(paidNow.answer.kind, paidWas.answer.kind, `${state} ${date} pay ${JSON.stringify(row)}`);
          assert.deepEqual(params(paidNow.call), L.textsLater(worded(params(paidWas.call)), params(paidNow.call)), `${state} ${date} stripe ${JSON.stringify(row)}`);
          assert.equal(JSON.stringify(params(paidWas.call)).includes(WORDS[0][0]), Boolean(paidWas.call) && (Number(row.tip) > 0 || row.tip === "custom"), `${state} ${date} the tip line ${JSON.stringify(row)}`);
          assert.doesNotMatch(JSON.stringify([priced(now.answer), params(paidNow.call)]), /chauffeur|gratuity/i, `${state} ${date} plain words ${JSON.stringify(row)}`);
          compared += 1;
          kinds[paidNow.answer.kind] = (kinds[paidNow.answer.kind] || 0) + 1;
        }
      }
    }
  } finally {
    delete process.env.PRICES_LIVE;
  }
  assert.equal(compared, Object.keys(STATES).length * DATES.length * ROWS.length);
  assert.ok(kinds.pay >= compared * 0.9, JSON.stringify(kinds));
  assert.ok(sent.length >= kinds.pay * 2, "both trees sent each payment to Stripe");
});

await test("the engine prices the airport figures, the hourly rates and long trips, Hamptons, pairs and routes from Times Square exactly as production under the owner-shaped book and under the factory book, with the new VIP First Class SUV checked on its own", async () => {
  const trip = async (M, to, miles, minutes, extra = {}) => {
    const placed = await M.placeTrip(M.readInput({ trip_type: "one", from_text: MAN, to_text: to, date: DATES[1], time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", ...extra }), {});
    return { ...placed, legs: placed.legs.map((item) => ({ ...item, reason: "", ride: { tenths: miles * 10, minutes, tolls: 0 } })) };
  };
  const cases = [["Philadelphia, PA 19103", 95, 115], ["Boston, MA 02116", 215, 270], ["East Hampton, NY 11937", 105, 150], ["Albany, NY 12207", 150, 165], ["10 Elm St, Greenwich, CT 06830", 35, 60]];
  for (const [name, oldTable, newTable] of [["factory", OLD_B.FACTORY, P.tablesOf(P.FACTORY_BOOK)], ["owner", OLD_P.tablesOf(OLD_P.fillBook(TODAY(OWNER.book))), P.tablesOf(P.fillBook(TODAY(OWNER.book)))]]) {
    const four = ({ low, ...figures }) => ({ ...figures, ...Object.fromEntries(["air", "nyc"].map((group) => [group, Object.fromEntries(Object.entries(figures[group]).map(([key, row]) => [key, Object.fromEntries(Object.entries(row).filter(([airport]) => airport !== "hpn"))]))])) });
    for (const date of DATES) assert.deepEqual(four(withoutVip(await P.timesSquare(newTable, date), `${name} ${date}`)), await OLD_P.timesSquare(oldTable, date), `${name} ${date}: every figure but the new Westchester ones`);
    for (const [to, miles, minutes] of cases) {
      const [o, w] = [await trip(OLD_T, to, miles, minutes), await trip(T, to, miles, minutes)];
      const far = { Philadelphia: "PA", Boston: "MA", "10 Elm St": "CT" }[to.split(",")[0]] || "NY";
      const card = vipCard(miles * 10, ["NY", far], { factor: to.startsWith("East Hampton") ? 1.15297 : 1 });
      assert.deepEqual([T.classReason({ ...w, class: "vip", vehicle: "" }, "vip"), B.withTables(newTable, () => T.priceTrip({ ...w, class: "vip", vehicle: "" }).total)], ["", far === "MA" ? 157800 : card], `${name} ${to} vip`);
      for (const key of T.DRIVEN_KEYS) {
        const [cls, vehicle] = Object.hasOwn(T.RATE_KEYS, key) || !key.startsWith("sprinter") ? [key, ""] : ["sprinter", key];
        const before = OLD_B.withTables(oldTable, () => OLD_T.priceTrip({ ...o, class: cls, vehicle }));
        const after = B.withTables(newTable, () => T.priceTrip({ ...w, class: cls, vehicle }));
        assert.deepEqual([after.total, after.lines], [before.total, before.lines], `${name} ${to} ${key}`);
      }
    }
  }
});

const LIVE_BOOK = JSON.parse(readFileSync(new URL("./fixtures/live-book-113.json", import.meta.url), "utf8")).book;
const R = await import("../api/_rates.mjs");
const VEHICLE_ROWS = Object.keys(R.VEHICLES).filter((vehicle) => !Object.hasOwn(R.CARD_RATES, R.VEHICLES[vehicle].cls)).map((vehicle) => [R.VEHICLES[vehicle].cls, vehicle]);
const NEW_ROWS = [
  ...["jfk", "lga", "ewr", "teb", "hpn"].flatMap((ap) => ["sedan", "suv", "premium", "first", "electric", "sprinter"].map((cls) => ({ trip_type: "one", from_text: MAN, to_text: localById(ap).label, to_id: ap, class: cls, ...(cls === "sprinter" && { sprinter: "sprinter-executive" }) }))),
  ...R.BOROUGH_EXAMPLES.flatMap((example) => ["sedan", "suv", "premium", "first", "electric", "sprinter"].map((cls) => ({ trip_type: "one", from_text: example.from, to_text: localById(example.airport).label, to_id: example.airport, class: cls, ...(cls === "sprinter" && { sprinter: "sprinter-luxury-jet" }) }))),
  ...["suv", "first", "sprinter"].flatMap((cls) => [
    { trip_type: "one", from_text: "30-30 Steinway St, Astoria, NY 11103", to_text: localById("lga").label, to_id: "lga", class: cls },
    { trip_type: "one", from_text: localById("ewr").label, from_id: "ewr", to_text: localById("jfk").label, to_id: "jfk", class: cls },
    { trip_type: "one", from_text: localById("jfk").label, from_id: "jfk", to_text: "30 Hudson St, Jersey City, NJ 07302", class: cls },
    { trip_type: "one", from_text: localById("lga").label, from_id: "lga", to_text: "100 Elm St, Westfield, NJ 07090", class: cls },
    { trip_type: "one", from_text: localById("hpn").label, from_id: "hpn", to_text: "10 Elm St, Greenwich, CT 06830", class: cls },
    { trip_type: "one", from_text: localById("isp").label, from_id: "isp", to_text: MAN, class: cls },
    ...["Philadelphia, PA 19103", "Albany, NY 12207", "East Hampton, NY 11937"].map((to) => ({ trip_type: "one", from_text: MAN, to_text: to, class: cls })),
    { trip_type: "one", from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", to_text: localById("teb").label, to_id: "teb", class: cls },
    { trip_type: "one", from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", stop2_text: "200 Park Ave, New York, NY 10166", to_text: localById("jfk").label, to_id: "jfk", class: cls },
    { trip_type: "one", from_text: MAN, to_text: localById("lga").label, to_id: "lga", class: cls, return: "1", return_time: "18:00" },
    { trip_type: "one", from_text: localById("hpn").label, from_id: "hpn", stop1_text: "Scarsdale, NY 10583", to_text: "Ardsley, NY 10502", class: cls },
    { trip_type: "one", from_text: "Ardsley, NY 10502", to_text: localById("hpn").label, to_id: "hpn", class: cls, return: "1", return_time: "18:00" },
    { trip_type: "one", from_text: localById("hpn").label, from_id: "hpn", to_text: localById("ewr").label, to_id: "ewr", class: cls },
    { trip_type: "one", from_text: localById("isp").label, from_id: "isp", to_text: localById("hpn").label, to_id: "hpn", class: cls },
  ].map((row) => ({ ...row, ...(cls === "sprinter" && { sprinter: "sprinter-presidential" }) }))),
  ...["sedan", "suv", "premium", "first", "electric", "sprinter"].map((cls) => ({ trip_type: "one", from_text: "Ardsley, NY 10502", to_text: localById("hpn-atlantic").label, to_id: "hpn-atlantic", class: cls, ...(cls === "sprinter" && { sprinter: "sprinter-executive" }) })),
  ...[3, 4, 12].flatMap((hours) => VEHICLE_ROWS.map(([cls, vehicle]) => ({ trip_type: "hour", from_text: MAN, hours: String(hours), class: cls, ...(cls === "suv" && { suv: vehicle }), ...(cls === "sprinter" && { sprinter: vehicle }), tip: "0" }))),
];
const LIVE_STATES = {
  "the factory book": () => Object.assign(db, { version: 0, book: null }),
  "the 113 key book the live database holds": () => Object.assign(db, { version: 40, book: LIVE_BOOK }),
  "the 118 key book this release saves today": () => Object.assign(db, { version: 41, book: Object.fromEntries(P.KEY_NAMES.slice(0, 118).map((key) => [key, P.fillBook(LIVE_BOOK)[key]])) }),
  "the 212 key book the live site saves today": () => Object.assign(db, { version: 43, book: Object.fromEntries(P.KEY_NAMES.slice(0, 212).map((key) => [key, P.fillBook(LIVE_BOOK)[key]])) }),
  "the owner's book with every new key at its starting value": () => Object.assign(db, { version: 42, book: P.fillBook(LIVE_BOOK) }),
};

await test("with every borough price, lowest fare, New York and New Jersey amount, waiting rate, the Westchester switch and lowest airport price at its starting value, every option, price line, extra and Stripe parameter equals the live release for Times Square to every airport, each borough example, Queens to LaGuardia, Newark to JFK, JFK to Jersey City, LaGuardia to Westfield, Westchester to Greenwich, Islip, Philadelphia, Albany, East Hampton, stops, a round trip, Ardsley to Westchester one way, with a stop and round trip, Westchester to Newark, Islip to Westchester and every vehicle by the hour, with the new VIP First Class SUV checked on its own", async () => {
  process.env.PRICES_LIVE = "on";
  let compared = 0;
  try {
    for (const [state, enter] of Object.entries(LIVE_STATES)) {
      enter();
      shift += 31000;
      for (const row of NEW_ROWS.map((r) => onDate(r, DATES[1]))) {
        const [was, now] = [await ask(LIVE_B, row, "options"), await ask(NEW, row, "options")];
        assert.deepEqual(priced(await apart(rides(now.answer, row, `${state} options ${JSON.stringify(row)}`), row, `${state} options ${JSON.stringify(row)}`)), priced(was.answer), `${state} options ${JSON.stringify(row)}`);
        const [paidWas, paidNow] = [await ask(LIVE_B, row, "pay"), await ask(NEW, row, "pay")];
        assert.equal(paidNow.answer.kind, paidWas.answer.kind, `${state} pay ${JSON.stringify(row)}`);
        assert.deepEqual(params(paidNow.call), L.textsLater(params(paidWas.call), params(paidNow.call)), `${state} stripe ${JSON.stringify(row)}`);
        assert.deepEqual(described(paidNow.call), described(paidWas.call), `${state} description ${JSON.stringify(row)}`);
        compared += 1;
      }
    }
  } finally {
    delete process.env.PRICES_LIVE;
  }
  assert.equal(compared, Object.keys(LIVE_STATES).length * NEW_ROWS.length);
});

await test("the Times Square figures and every borough example trip price exactly as the live release under the starting prices and the owner's book, with the new VIP First Class SUV checked on its own", async () => {
  const placed = async (M, example) => {
    const made = await M.placeTrip(M.readInput({ trip_type: "one", from_text: example.from, to_text: localById(example.airport).label, to_id: example.airport, date: DATES[1], time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options" }), {});
    return { ...made, legs: made.legs.map((item) => ({ ...item, reason: "", ride: { tenths: example.miles * 10, minutes: example.minutes, tolls: 0 } })) };
  };
  for (const [name, oldTable, newTable] of [["factory", LIVE_BK.FACTORY, P.tablesOf(P.FACTORY_BOOK)], ["owner", LIVE_P.tablesOf(LIVE_P.fillBook(LIVE_BOOK)), P.tablesOf(P.fillBook(LIVE_BOOK))]]) {
    const { low, ...figures } = withoutVip(await P.timesSquare(newTable, DATES[1]), `${name} Times Square`);
    assert.deepEqual(figures, await LIVE_P.timesSquare(oldTable, DATES[1]), `${name} Times Square`);
    for (const example of R.BOROUGH_EXAMPLES) {
      const [o, w] = [await placed(LIVE_T, example), await placed(T, example)];
      assert.deepEqual([T.classReason({ ...w, class: "vip", vehicle: "" }, "vip"), B.withTables(newTable, () => T.priceTrip({ ...w, class: "vip", vehicle: "" }).total)], ["", VIP_AIRPORTS[example.airport]], `${name} ${example.id} vip`);
      for (const key of T.DRIVEN_KEYS) {
        const [cls, vehicle] = key.startsWith("sprinter") ? ["sprinter", key] : [key, ""];
        const before = LIVE_BK.withTables(oldTable, () => LIVE_T.priceTrip({ ...o, class: cls, vehicle }));
        const after = B.withTables(newTable, () => T.priceTrip({ ...w, class: cls, vehicle }));
        assert.deepEqual([after.total, after.lines], [before.total, before.lines], `${name} ${example.id} ${key}`);
      }
    }
  }
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-all-parity tests passed");
process.exit(0);
