import assert from "node:assert/strict";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54396";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_stripeStripeStripe0001", SUPABASE_SECRET_KEY: "sb_secret_teststripeStripeStripe0001" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "stripe-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "stripe-ticket-secret-0123456789abcdef", ...SUPABASE });
delete process.env.PRICES_LIVE;
delete process.env.DISCOUNT_CODES;

const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { mode: "ok", version: 0, book: null };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) {
    if (db.mode === "down") return new Response("{}", { status: 503 });
    return Response.json({ version: db.version, book: db.book });
  }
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

const OLD = await import("/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/api/book.mjs");
const OLD_MAIL = await import("/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/api/_mail.mjs");
const OLD_TRIP = await import("/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/api/_trip.mjs");
const NEW_MAIL = await import("../api/_mail.mjs");
const L = await import("./release31-lib.mjs");
const NEW = await import("../api/book.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const OLD_RATES = await import("/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/api/_rates.mjs");
const NEW_RATES = await import("../api/_rates.mjs");
const NAMES = Object.fromEntries(Object.keys(OLD_RATES.VEHICLES).filter((key) => OLD_RATES.VEHICLES[key].name && OLD_RATES.VEHICLES[key].name !== NEW_RATES.VEHICLES[key].name).map((key) => [OLD_RATES.VEHICLES[key].name, NEW_RATES.VEHICLES[key].name]));
const OLD_NAME = new RegExp(Object.keys(NAMES).sort((a, b) => b.length - a.length).join("|"), "g");
const renamed = (value) => (Object.keys(NAMES).length ? JSON.parse(JSON.stringify(value).replace(OLD_NAME, (name) => NAMES[name])) : value);
const { MEET_AND_GREET, MEET_AND_GREET_SPRINTER } = await import("../api/_rates.mjs");
const UP = MEET_AND_GREET_SPRINTER - MEET_AND_GREET;
const liftMeta = (meta) => ({ ...meta, meet_cents: String(MEET_AND_GREET_SPRINTER), total_cents: String(Number(meta.total_cents) + UP) });
const liftParams = (list) => {
  const at = list.find((p) => p.endsWith("[price_data][product_data][name]=Meet and greet")).match(/^line_items\[(\d+)\]/)[1];
  return list.map((p) => (p === `line_items[${at}][price_data][unit_amount]=${MEET_AND_GREET}` ? `line_items[${at}][price_data][unit_amount]=${MEET_AND_GREET_SPRINTER}` : /\[meet_cents\]=/.test(p) ? p.replace(/=.*/, `=${MEET_AND_GREET_SPRINTER}`) : /\[total_cents\]=/.test(p) ? p.replace(/=(\d+)$/, (m, v) => `=${Number(v) + UP}`) : p));
};
const SEAT = NEW_RATES.CHILD_SEAT_CENTS;
const dollars = (cents) => `$${(cents / 100).toFixed(2)}`;
const seatCount = (row) => ["infant_seats", "toddler_seats", "booster_seats"].reduce((sum, key) => sum + Number(row[key] || 0), 0);
const seatName = (count) => `Child seats (${count} x ${dollars(SEAT)})`;
const bothName = (count) => `Child seats (${count} x ${dollars(SEAT)}, both rides)`;
const seatMeta = (meta, count) => ({ ...meta, seats_cents: String(2 * count * SEAT), total_cents: String(Number(meta.total_cents) + count * SEAT) });
const seatParams = (list, count) => {
  const at = list.find((p) => p.endsWith(`[price_data][product_data][name]=${seatName(count)}`)).match(/^line_items\[(\d+)\]/)[1];
  return list.map((p) => (p === `line_items[${at}][price_data][unit_amount]=${count * SEAT}` ? `line_items[${at}][price_data][unit_amount]=${2 * count * SEAT}` : p === `line_items[${at}][price_data][product_data][name]=${seatName(count)}` ? `line_items[${at}][price_data][product_data][name]=${bothName(count)}` : /\[seats_cents\]=/.test(p) ? p.replace(/=.*/, `=${2 * count * SEAT}`) : /\[total_cents\]=/.test(p) ? p.replace(/=(\d+)$/, (m, v) => `=${Number(v) + count * SEAT}`) : p));
};
const oldSeat = (count) => `Child seats (${count} x ${dollars(2 * SEAT)})`;
const seatLines = (value, count) => JSON.stringify(value).split(oldSeat(count)).length - 1;
const seatLabel = (value, count) => JSON.parse(JSON.stringify(value).split(oldSeat(count)).join(bothName(count)));
const WORDS = [["Gratuity for your chauffeur", "Tip for your driver"], ["Notes for the chauffeur", "Notes for your driver"], ["chauffeur", "driver"]];
const worded = (value) => (typeof value === "string" ? WORDS.reduce((text, [was, now]) => text.split(was).join(now), value) : Array.isArray(value) ? value.map(worded) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, worded(item)])) : value);
const OLD_WORDS = /chauffeur|gratuity/i;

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
let n = 0;
async function pay(M, fields) {
  n += 1;
  const body = { passengers: "2", time: "10:00", date: day(4), name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action: "pay", nonce: `nonce-stripe-${String(n).padStart(12, "0")}` };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.7.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  const answer = await res.json();
  if (answer.kind !== "pay") return { answer };
  const call = sent[before];
  const metadata = Object.fromEntries([...call.form].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
  const intent = Object.fromEntries([...call.form].filter(([k]) => k.startsWith("payment_intent_data[metadata][")).map(([k, v]) => [k.slice(30, -1), v]));
  return { answer, call, metadata, intent };
}

const MAN = "1535 Broadway, New York, NY 10036";
const GRID = [
  ...["jfk", "lga", "ewr", "teb"].flatMap((ap) => ["sedan", "suv", "premium", "first", "electric"].map((cls) => ({ trip_type: "one", from_text: MAN, to_text: T.receipt ? ap : ap, to_id: ap, class: cls }))),
  { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MAN, class: "sprinter", sprinter: "sprinter-limo", meet: "1", flight: "DL 401", tip: "20" },
  { trip_type: "one", from_text: "Newark Liberty (EWR)", from_id: "ewr", to_text: "277 Bedford Ave, Brooklyn, NY 11211", class: "suv", tip: "15", infant_seats: "1" },
  { trip_type: "one", from_text: MAN, to_text: "LaGuardia (LGA)", to_id: "lga", class: "premium", return: "1", return_date: day(6), return_time: "18:00", small_dogs: "1" },
  { trip_type: "one", from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", to_text: "Teterboro (TEB)", to_id: "teb", class: "sedan", tip: "custom", tip_amount: "30" },
  { trip_type: "one", from_text: "10 Elm St, Greenwich, CT 06830", to_text: "John F. Kennedy (JFK)", to_id: "jfk", class: "first" },
  { trip_type: "hour", from_text: MAN, hours: "4", class: "sedan", tip: "20" },
  { trip_type: "hour", from_text: MAN, hours: "5", class: "first" },
  { trip_type: "hour", from_text: MAN, hours: "6", class: "sprinter", sprinter: "sprinter-executive" },
  { trip_type: "hour", from_text: MAN, hours: "3", class: "suv", suv: "suv-denali", tip: "10" },
  { trip_type: "hour", from_text: MAN, hours: "4", class: "premium", passengers: "4", toddler_seats: "1", booster_seats: "1" },
  { trip_type: "one", from_text: MAN, stop1_text: "40 Wall St, New York, NY 10005", to_text: "John F. Kennedy (JFK)", to_id: "jfk", class: "suv", passengers: "4", infant_seats: "1", toddler_seats: "1" },
];
for (const row of GRID) if (row.to_id && !row.to_text.includes(" ")) row.to_text = (await import("../api/_places.mjs")).localById(row.to_id).label;
const VIP_GRID = [
  { trip_type: "one", from_text: MAN, to_text: GRID[0].to_text, to_id: "jfk", class: "vip", tip: "15" },
  { trip_type: "one", from_text: "Newark Liberty (EWR)", from_id: "ewr", to_text: MAN, class: "vip", meet: "1", flight: "UA 15", infant_seats: "1" },
  { trip_type: "hour", from_text: MAN, hours: "3", class: "vip", tip: "20" },
];

const WORST = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", stop1_text: "350 5th Ave, New York, NY 10118", stop2_text: "40 Wall St, New York, NY 10005", to_text: MAN, return: "1", return_date: day(6), return_time: "18:00", return_flight: "DL 402", flight: "DL 401", meet: "1", sign: "Ben Ortiz", class: "sprinter", sprinter: "sprinter-limo", passengers: "6", tip: "20", rider: "other", pname: "Ben Ortiz", pphone: "+44 20 7946 0958", reach: "whatsapp", notes: "Two strollers and a wheelchair", infant_seats: "1", booster_seats: "1", small_dogs: "1", large_dogs: "1", large_bags: "4", small_bags: "2" };
const MARKERS = ["emailed_at", "email_attempt", "reminded"];
const DATES = ["2026-12-09", "2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"].map((date, i) => (date > day(1) ? date : day(2 + i)));
const later = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const onDate = (row, date) => ({ ...row, date, ...(row.return && { return_date: later(date, 2) }) });

function seeded(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randomBook(seed) {
  const rand = seeded(seed);
  return Object.fromEntries(P.KEYS.map((spec) => [spec.key, spec.nullable && rand() < 0.35 ? null : spec.min + Math.floor(rand() * (spec.max - spec.min + 1))]));
}
const air = P.KEYS.filter((k) => k.group === "air");
const EDGE = [
  { ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, null])), "hour.first": null },
  { ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, k.reference])), "hour.first": 16071 },
  Object.fromEntries(P.KEYS.map((k) => [k.key, k.min])),
  Object.fromEntries(P.KEYS.map((k) => [k.key, k.max])),
  { ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, k.max])), ...Object.fromEntries(P.KEYS.filter((k) => k.group === "hour").map((k) => [k.key, k.min])) },
];

let version = 0;
function useBook(book) {
  process.env.PRICES_LIVE = "on";
  version += 1;
  Object.assign(db, { mode: "ok", version, book });
  shift += 31000;
}

const ALLOWED = new Set(["ref", "service", "direction", "airport", "class", "vehicle", "hours", "from_text", "to_text", "stop1_text", "stop2_text", "zones", "places", "date", "time", "return_date", "return_time", "return_ride", "passengers", "flight", "return_flight", "meet", "tip_percent", "legs", "miles", "minutes", "fare_cents", "tax_cents", "tolls_cents", "tolls_est_cents", "stops_cents", "meet_cents", "seats", "seats_cents", "dogs", "tip_cents", "total_cents", "rider", "name", "email", "phone", "reach", "passenger_name", "passenger_phone", "sign_name", "notes"]);

function checkSession(result, label) {
  const { call, metadata, intent } = result;
  assert.equal(String(call.total), metadata.total_cents, label);
  assert.deepEqual(intent, metadata, label);
  const settings = T.readSettings(process.env);
  const rebuilt = T.receipt(metadata, settings);
  assert.equal(rebuilt.lines.reduce((sum, line) => sum + line.cents, 0), call.total, label);
  for (const key of Object.keys(metadata)) assert.ok(ALLOWED.has(key), `${label} ${key}`);
  assert.ok(Object.keys(metadata).length <= 46, `${label} ${Object.keys(metadata).length}`);
  for (let i = 0; call.form.has(`line_items[${i}][quantity]`); i++) assert.ok(Number(call.form.get(`line_items[${i}][price_data][unit_amount]`)) >= 0, label);
}

await test("T1: for the factory book, the edge books and 200 random valid books, on the pay grid on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01 or a later day for each that has passed, the line items add up to metadata[total_cents], which equals the total Stripe returns, the receipt rebuilt from the metadata equals it, every key is one of the 46 booking keys, return_ride in place of pickup_at and return_at, and each book's total for a trip is the same on every date", async () => {
  const books = [P.factoryBook(), ...EDGE, ...Array.from({ length: 200 }, (_, i) => randomBook(9000 + i))];
  let sessions = 0;
  for (const [i, book] of books.entries()) {
    assert.deepEqual(P.checkBook(book), [], `book ${i}`);
    useBook(book);
    const rows = i < 1 + EDGE.length ? [...GRID, ...VIP_GRID] : [GRID[(i * 7) % GRID.length], GRID[(i * 11 + 3) % GRID.length], GRID.at(-1 - (i % 4)), VIP_GRID[i % VIP_GRID.length]];
    for (const row of rows) {
      const totals = [];
      const least = row.trip_type === "hour" ? book[row.class === "sprinter" ? "hours.sprinter" : "hours.car"] : 0;
      const fitted = Number(row.hours) < least ? { ...row, hours: String(least) } : row;
      for (const date of i < 1 + EDGE.length ? DATES : [DATES[i % DATES.length], DATES[(i + 2) % DATES.length]]) {
        const result = await pay(NEW, onDate(fitted, date));
        assert.equal(result.answer.kind, "pay", `book ${i} ${date} ${JSON.stringify(row)} ${JSON.stringify(result.answer).slice(0, 200)}`);
        checkSession(result, `book ${i} ${date} ${row.class} ${row.to_id || row.trip_type}`);
        totals.push(result.call.total);
        sessions++;
      }
      assert.equal(new Set(totals).size, 1, `book ${i} ${JSON.stringify(row)} ${totals}`);
    }
  }
  assert.equal(sessions, (1 + EDGE.length) * (GRID.length + VIP_GRID.length) * DATES.length + 200 * 4 * 2);
  delete process.env.PRICES_LIVE;
});

const strip = (meta) => Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "ref"));
const STATES = {
  S1: () => delete process.env.PRICES_LIVE,
  S2: () => {
    process.env.PRICES_LIVE = "on";
    Object.assign(db, { mode: "ok", version: (version += 1), book: null });
    db.version = 0;
    shift += 31000;
  },
  S3: () => useBook(P.factoryBook()),
  S4: () => {
    useBook(P.factoryBook());
    process.env.DISCOUNT_CODES = "on";
  },
  S5: () => {
    useBook(P.factoryBook());
    db.mode = "down";
    shift += 31000;
  },
};

await test("T2, G6 and G8: with no code, in S1 to S5, on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01 or a later day for each that has passed, every Stripe parameter, metadata key and value, both emails, the owner text, the calendar events and the booking confirmed lines equal today's on the pay grid apart from the new reference, the child seats charged on both rides of a round trip, the words tip and driver in place of gratuity and chauffeur, return_ride in place of pickup_at and return_at, the step about the driver in both emails and the tracking paragraph and link in the rider email, and the worst booking writes one key fewer than today, at most 46, and at most 49 with the three markers", async () => {
  let compared = 0;
  for (const [state, enter] of Object.entries(STATES)) {
    enter();
    for (const row of DATES.flatMap((date) => [...GRID, WORST].map((trip) => onDate(trip, date)))) {
      const before = await pay(OLD, row);
      const after = await pay(NEW, row);
      assert.equal(after.answer.kind, before.answer.kind, `${state} ${JSON.stringify(row)}`);
      assert.equal(before.answer.kind, "pay", `${state} ${JSON.stringify(row)}`);
      const pairs = (r) => [...r.call.form].filter(([k]) => !/ref|reference|description|client_reference_id|idempotency|expires_at|custom_text/.test(k));
      const params = (r) => pairs(r).map(([k, v]) => `${k}=${v}`);
      const later = (list) => L.paramsLater(list.map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]), pairs(after)).map(([k, v]) => `${k}=${v}`);
      const lift = row.class === "sprinter" && row.meet === "1" && before.metadata.meet_cents === String(MEET_AND_GREET);
      if (lift) assert.deepEqual([before.metadata.meet_cents, after.metadata.meet_cents, Number(after.metadata.total_cents) - Number(before.metadata.total_cents)], [String(MEET_AND_GREET), String(MEET_AND_GREET_SPRINTER), UP], `${state} Sprinter inside pickup`);
      const seated = seatCount(row);
      const both = row.trip_type === "one" && row.return === "1" && seated > 0;
      if (both) assert.deepEqual([before.metadata.seats_cents, after.metadata.seats_cents, Number(after.metadata.total_cents) - Number(before.metadata.total_cents) - (lift ? UP : 0)], [String(seated * SEAT), String(2 * seated * SEAT), seated * SEAT], `${state} child seats on both rides`);
      const lifted = lift ? liftMeta(before.metadata) : before.metadata;
      const was = both ? seatMeta(lifted, seated) : lifted;
      const wasTotal = before.call.total + (lift ? UP : 0) + (both ? seated * SEAT : 0);
      const wasParams = lift ? liftParams(params(before)) : params(before);
      assert.deepEqual(params(after), later(worded(both ? seatParams(wasParams, seated) : wasParams)), `${state} ${row.class}`);
      assert.equal(params(before).some((p) => p.includes("Gratuity for your chauffeur")), Number(row.tip) > 0 || row.tip === "custom", `${state} ${row.class} the tip line`);
      assert.deepEqual(strip(after.metadata), strip(L.metaLater(was, after.metadata)), `${state} ${row.class}`);
      assert.deepEqual(Object.keys(after.metadata).sort(), Object.keys(L.metaLater(before.metadata, after.metadata)).sort());
      assert.equal(Boolean(after.metadata.return_ride), row.return === "1", `${state} ${row.class} return_ride`);
      checkSession(after, `${state} ${row.class}`);
      const session = (metadata) => ({ id: "cs_test_g6SessionForCompare0001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: wasTotal, currency: "usd", livemode: false, created: 1797800000, payment_intent: "pi_test_g6compare0001", client_reference_id: before.metadata.ref, customer_details: { email: metadata.email, name: metadata.name, phone: null }, metadata });
      const old = session(was);
      const mine = session({ ...after.metadata, ref: before.metadata.ref });
      const settings = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };
      const letters = (M, s) => M.bookingLetters(s, settings, 1796000000000).map(({ kind, subject, text, html, to }) => ({ kind, subject, text, html, to }));
      const fresh = letters(NEW_MAIL, mine).map((letter) => L.letterBefore(NEW_MAIL, letter, mine.metadata.ref, mine.id));
      const van = row.class === "sprinter";
      const note = T.sprinterNote(row.class, after.metadata.vehicle);
      assert.equal(Boolean(note), van, `${state} ${row.class}`);
      assert.deepEqual(fresh.map((l) => [l.kind, l.text.split(note || "\0").length - 1, l.html.split(note || "\0").length - 1]), [["customer", +van, +van], ["owner", 0, 0]], `${state} the swap note ${row.class}`);
      const SWAP = /If a Sprinter is not available, we will send (two|three) SUVs\./;
      const unnoted = (l) => ({ ...l, text: l.text.replace(new RegExp(`${SWAP.source}\n\n`), ""), html: l.html.replace(new RegExp(`<p style="[^"]*">${SWAP.source}</p>\n`), "") });
      const older = (value) => worded(both ? seatLabel(renamed(value), seated) : renamed(value));
      assert.doesNotMatch(JSON.stringify([params(after), fresh, NEW_MAIL.bookingText(mine), NEW_MAIL.bookingEvents(mine), T.receipt(mine.metadata, T.readSettings({}))]), OLD_WORDS, `${state} ${row.class} plain words`);
      if (both) assert.deepEqual([letters(OLD_MAIL, old).map((l) => [l.kind, seatLines(l.text, seated), seatLines(l.html, seated)]), seatLines(OLD_MAIL.bookingText(old), seated), seatLines(OLD_MAIL.bookingEvents(old), seated), seatLines(OLD_TRIP.receipt(old.metadata, OLD_TRIP.readSettings({})), seated)], [[["customer", 1, 1], ["owner", 1, 1]], 0, 0, 1], `${state} the seat line of each old letter, text, event and receipt`);
      assert.deepEqual(fresh.map(unnoted), older(letters(OLD_MAIL, old)).map(L.stepLater).map(unnoted), `${state} emails ${row.class}, apart from the Sprinter names, the swap note of its size, the child seats on both rides, the step about the driver and the plain words`);
      assert.deepEqual(letters(NEW_MAIL, mine).map((l) => l.kind), ["customer", "owner"]);
      assert.ok(NEW_MAIL.bookingEvents(mine).length >= 1 && NEW_MAIL.bookingText(mine).length > 50);
      assert.deepEqual(NEW_MAIL.bookingText(mine), older(OLD_MAIL.bookingText(old)), `${state} text ${row.class}`);
      assert.deepEqual(NEW_MAIL.bookingEvents(mine), older(OLD_MAIL.bookingEvents(old)), `${state} calendar ${row.class}`);
      assert.deepEqual(T.receipt(mine.metadata, T.readSettings({})), older(OLD_TRIP.receipt(old.metadata, OLD_TRIP.readSettings({}))), `${state} confirmed page ${row.class}`);
      compared++;
    }
    const worst = await pay(NEW, WORST);
    const keys = Object.keys(worst.metadata);
    assert.ok(keys.length <= 46 && keys.length + MARKERS.length <= 50, `${state} ${keys.length}`);
    assert.equal(keys.length, Object.keys((await pay(OLD, WORST)).metadata).length - 1, state);
    assert.ok(keys.includes("return_ride") && !keys.includes("pickup_at") && !keys.includes("return_at"), state);
    delete process.env.DISCOUNT_CODES;
  }
  assert.equal(compared, 5 * DATES.length * (GRID.length + 1));
  db.mode = "ok";
  delete process.env.PRICES_LIVE;
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-stripe tests passed");
process.exit(0);
