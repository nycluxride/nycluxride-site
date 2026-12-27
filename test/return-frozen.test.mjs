import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const DB = "http://127.0.0.1:54398";
const SUPABASE = { SUPABASE_URL: DB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_frozenFrozenFrozen0001", SUPABASE_SECRET_KEY: "sb_secret_testfrozenFrozenFrozen0001" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "frozen-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "frozen-ticket-secret-0123456789abcdef", ...SUPABASE });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK", "RIDE_BACK_LINK"]) delete process.env[name];

const BASE = `${baseTree("7be51c4")}/api`;
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { version: 0, book: null };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${DB}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push({ form, total });
    return new Response(JSON.stringify({ id: "cs_test_f1R2o3Z4e5N6r7E8t9U0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_f1R2o3Z4e5N6r7E8t9U0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const NEW = await import("../api/book.mjs");
const T = await import("../api/_trip.mjs");
const MAIL = await import("../api/_mail.mjs");
const { localById } = await import("../api/_places.mjs");
const { POST: placesPost } = await import("../api/places.mjs");
const { placeProof } = await import("../api/_ticket.mjs");
const { TRACKING } = await import("../api/_copy.mjs");
const { trackLink, trackToken } = await import("../api/_tracking.mjs");
const L = await import("./release31-lib.mjs");
const { VIP_AIRPORTS, vipWant, oneAnswer, oneForm, oneLetter, hasTolls, tipShares } = await import("./vip-lib.mjs");
const OLD = await import(`${BASE}/book.mjs`);
const OLD_T = await import(`${BASE}/_trip.mjs`);
const OLD_P = await import(`${BASE}/_prices.mjs`);
const OLD_B = await import(`${BASE}/_book.mjs`);
const OLD_MAIL = await import(`${BASE}/_mail.mjs`);
const OLD_R = await import(`${BASE}/_rates.mjs`);

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 16).join("\n       ")}`);
  }
}

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(realNow() + n * 86400000));
const DATES = ["2026-12-23", "2027-01-15", "2027-06-01"].map((date, i) => (date > day(1) ? date : day(2 + i)));
const later = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const onDate = (row, date) => ({ ...row, date, ...(row.return && { return_date: later(date, 2) }) });
let asked = 0;
let nonces = 0;
const nonceOf = () => `nonce-frozen-${String(++nonces).padStart(10, "0")}`;
const bodyOf = (fields) => ({ passengers: "2", time: "10:00", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields });
async function ask(M, fields, action, nonce = nonceOf()) {
  asked += 1;
  if (asked % 1000 === 0) shift += 61000;
  const ip = asked;
  const body = { ...bodyOf(fields), action, nonce };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.${(ip >> 16) & 255}.${(ip >> 8) & 255}.${ip & 255}` }, body: JSON.stringify(body) }));
  return { status: res.status, answer: await res.json(), call: sent.length > before ? sent[before] : null };
}
const twice = async (fields, action, nonce = nonceOf()) => [await ask(OLD, fields, action, nonce), await ask(NEW, fields, action, nonce)];
const asReturn = (fields) => {
  const { return: back, ...rest } = fields;
  return { ...rest, trip_type: "return" };
};
const metadataOf = (call) => Object.fromEntries([...call.form].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
const SESSION_ID = "cs_test_frozenSessionCompare00001";
const MAIL_SETTINGS = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };
const sessionOf = (call) => {
  const metadata = metadataOf(call);
  return { id: SESSION_ID, object: "checkout.session", status: "complete", payment_status: "paid", amount_total: call.total, currency: "usd", livemode: false, created: 1797800000, payment_intent: "pi_test_frozencompare0001", client_reference_id: metadata.ref, customer_details: { email: metadata.email, name: metadata.name, phone: null }, metadata };
};
const VOLATILE = ["earliest", "sprinter_from", "route"];
const strip = (answer) => Object.fromEntries(Object.entries(answer).filter(([key]) => !VOLATILE.includes(key)));
const stripeOf = (call) => (call ? [...call.form].filter(([key]) => key !== "expires_at") : null);
const refOf = (result) => (result.answer.kind === "pay" ? result.answer.ref : "");
const mask = (value, ref) => (ref ? JSON.parse(JSON.stringify(value).replace(new RegExp(`(?<!\\d)${ref}(?!\\d)`, "g"), "REF")) : value);

const MAN = "1535 Broadway, New York, NY 10036";
const AIRPORTS = ["jfk", "lga", "ewr", "teb", "hpn"];
const nameOf = (id) => localById(id).label;
const toAirport = (from_text, airport) => ({ trip_type: "one", from_text, to_text: nameOf(airport), to_id: airport });
const fromAirport = (airport, to_text) => ({ trip_type: "one", from_text: nameOf(airport), from_id: airport, to_text });
const BOROUGH_TEXTS = ["100 Court St, Brooklyn, NY 11201", "10-50 Jackson Ave, Long Island City, NY 11101", "1 E 161st St, Bronx, NY 10451", "10 Richmond Terrace, Staten Island, NY 10301"];
const STOP = "350 5th Ave, New York, NY 10118";
const HOBOKEN = "1332 Clinton Street, Hoboken, NJ";
const picked = await placesPost(new Request(`${LOCAL}/api/places`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ action: "pick", id: "mock-clinton", label: HOBOKEN, session: "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6c", proof: placeProof("mock-clinton", HOBOKEN) }) }));
const HOBOKEN_TICKET = (await picked.json()).ticket;
const BACK = { return: "1", return_time: "18:00" };
const EWR_TEXT = "Newark Liberty International Airport, Newark, NJ 07114";
const RIVERSIDE = "19 Coventry Ln, Riverside, CT 06878";
const SPRINTERS = Object.keys(OLD_R.VEHICLES).filter((key) => OLD_R.VEHICLES[key].cls === "sprinter");
const PICKS = [...["suv", "premium", "vip", "first", "sedan", "electric"].map((cls) => ({ class: cls })), ...SPRINTERS.map((vehicle) => ({ class: "sprinter", sprinter: vehicle }))];
const PLAIN = [
  ...AIRPORTS.flatMap((airport) => [toAirport(MAN, airport), fromAirport(airport, MAN)]),
  ...AIRPORTS.flatMap((airport) => BOROUGH_TEXTS.map((text) => toAirport(text, airport))),
  { ...fromAirport("ewr", nameOf("jfk")), to_id: "jfk" },
  ...["Philadelphia, PA 19103", "Boston, MA 02116", "East Hampton, NY 11937", "10 Elm St, Greenwich, CT 06830", "100 Court St, Brooklyn, NY 11201", "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9"].map((to_text) => ({ trip_type: "one", from_text: MAN, to_text })),
  { ...toAirport(MAN, "jfk"), stop1_text: STOP },
  ...AIRPORTS.map((airport) => ({ ...toAirport(MAN, airport), ...BACK })),
  ...AIRPORTS.map((airport) => ({ ...fromAirport(airport, MAN), ...BACK })),
  { ...toAirport(MAN, "jfk"), stop1_text: STOP, ...BACK },
  { ...fromAirport("lga", MAN), stop1_text: STOP, stop2_text: "100 Court St, Brooklyn, NY 11201", ...BACK },
  { ...fromAirport("jfk", MAN), flight: "DL 401", ...BACK, return_flight: "DL 402" },
  { ...toAirport(MAN, "ewr"), ...BACK, return_flight: "UA 15" },
  { trip_type: "one", from_text: EWR_TEXT, to_text: RIVERSIDE, ...BACK },
  { trip_type: "one", from_text: "100 Court St, Brooklyn, NY 11201", to_text: "Philadelphia, PA 19103", ...BACK },
  { trip_type: "one", from_text: MAN, to_text: "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9", ...BACK },
  { trip_type: "one", from_text: MAN, to_text: HOBOKEN, to_ticket: HOBOKEN_TICKET, ...BACK },
  ...["3", "5", "12"].flatMap((hours) => [{ trip_type: "hour", from_text: MAN, hours }, { trip_type: "hour", from_text: HOBOKEN, from_ticket: HOBOKEN_TICKET, hours }]),
];
const TIPS = ["0", "10", "15", "20", "25", "custom"];
const EXTRAS = { toddler_seats: "1", small_dogs: "1", large_bags: "2" };
const extraOf = (row, i) => ({ ...row, ...EXTRAS, tip: TIPS[i % TIPS.length], ...(TIPS[i % TIPS.length] === "custom" && { tip_amount: "40" }), ...(row.from_id && { meet: "1", flight: row.flight || "DL 401" }), ...(i % 4 === 0 && { infant_seats: "1", large_dogs: "1" }) });
const ROWS = [...PLAIN, ...PLAIN.filter((row) => row.to_id || row.from_id || row.trip_type === "hour" || row.return).map(extraOf)];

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
const randomBook = (seed) => {
  const rand = seeded(seed);
  return Object.fromEntries(OLD_P.KEYS.map((spec) => [spec.key, spec.nullable && rand() < 0.35 ? null : spec.min + Math.floor(rand() * (spec.max - spec.min + 1))]));
};
const OWNER = OLD_P.fillBook(JSON.parse(readFileSync(new URL("./fixtures/live-book-113.json", import.meta.url), "utf8")).book);
const RANDOM = Array.from({ length: 20 }, (_, i) => randomBook(9100 + i));
let version = 0;
const live = (book) => () => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version: (version += 1), book });
  shift += 31000;
};
const STATES = [
  ["the factory book with prices not live", () => delete process.env.PRICES_LIVE, true],
  ["the factory book from the database", live(OLD_P.FACTORY_BOOK), true],
  ["the owner's latest book from the database", live(OWNER), true],
  ...RANDOM.map((book, i) => [`random book ${i + 1} from the database`, live(book), false]),
];

async function oldRide(fields, meta, book = null) {
  const tables = book || (await OLD_P.loadBook());
  return OLD_B.withTables(tables, async () => {
    const now = new Date(Date.now());
    const trip = await OLD_T.resolveTrip(OLD_T.readInput({ ...bodyOf(fields), action: "pay" }), { now });
    const plain = OLD_T.priceTrip(trip);
    const charged = OLD_T.chargedTrip(trip);
    const sides = charged.legs.map((item) => Boolean(item.back));
    assert.deepEqual(sides.slice(-1), [true]);
    assert.equal(sides.filter(Boolean).length, 1);
    const back = plain.legs.at(-1);
    const coded = /^([A-Z0-9]{3,20}) ([1-9]\d{0,6})$/.exec(meta.discount || "");
    const cents = coded ? Number(coded[2]) : 0;
    const base = plain.legs.reduce((sum, item) => sum + item.fare + item.fee, 0);
    const take = cents - plain.legs.slice(0, -1).reduce((sum, item) => sum + Math.floor((cents * (item.fare + item.fee)) / base), 0);
    const leg = coded ? OLD_T.fixPrice({ tolls: back.tolls }, back.fare + back.fee + back.tolls - take) : back;
    const tolled = OLD_T.tollsIn(charged);
    const states = [false, true].map((side) => (charged.legs.filter((item) => Boolean(item.back) === side).every((item) => !item.ride || item.flat) ? "f" : tolled ? "t" : "x"));
    const item = charged.legs[1];
    const minutes = states[1] === "f" || !(item.driven || item.ride) ? 0 : (item.driven || item.ride).minutes;
    return `${leg.fare} ${leg.fee} ${leg.tolls} ${plain.tip ? Math.round((plain.tip * back.fare) / plain.fare) : 0} ${coded ? take : 0} ${minutes} ${states.join("")}`;
  });
}

const noVip = (answer) => (Array.isArray(answer.classes) ? { ...answer, classes: answer.classes.filter((item) => item.class !== "vip") } : answer);
const vipOf = (answer) => (answer.classes || []).find((item) => item.class === "vip");
const offline = () => process.env.PRICES_LIVE !== "on";
const vipMoved = (row, was) => row.trip_type === "one" && (was.answer.reason === "no-airport" || (offline() && [row.from_id, row.to_id].includes("hpn")));
const rulesNow = () => {
  if (offline()) return { airports: VIP_AIRPORTS, seat: 2000, small: 2000, large: 4500 };
  const book = db.book;
  return { airports: Object.fromEntries(AIRPORTS.map((airport) => [airport, book[`nyc.vip.${airport}`]])), nynj: book["rule.nynj"], hamptons: book["rule.hamptons"] / 100000, stop: book["extra.stop"], seat: book["extra.seat"], small: book["extra.dog-small"], large: book["extra.dog-large"] };
};
async function vipTotal(row) {
  const { seat, small, large, ...rules } = rulesNow();
  const trip = await T.resolveTrip(T.readInput({ ...bodyOf(row), class: "vip", action: "options" }), { now: new Date(Date.now()) });
  return { ride: vipWant(trip, rules), extras: (Number(row.toddler_seats || 0) + Number(row.infant_seats || 0)) * seat * (row.return ? 2 : 1) + Number(row.small_dogs || 0) * small + Number(row.large_dogs || 0) * large };
}

const mails = (M, session) => [M.bookingLetters(session, MAIL_SETTINGS, 1796000000000).map(({ kind, subject, text, html, to }) => ({ kind, subject, text, html, to })), M.bookingText(session), M.bookingEvents(session), M.rideBackLink(session)];
const mailsLater = (M, ref, [letters, text, events, link]) => [letters.map((letter) => L.letterLater(M, letter, ref, SESSION_ID)), text, events, L.linkLater(link)];
const ownMeta = (meta) => Object.keys(meta).filter((key) => /return_(from|to)/.test(key) || /return_(from|to)/.test(meta[key] || ""));

async function compareRow(row, picks, label, counted) {
  const nonce = nonceOf();
  const [was, now] = await twice(row, "options", nonce);
  assert.equal(now.status, was.status, label);
  if (row.class === "vip" && vipMoved(row, was)) {
    const others = await twice({ ...row, class: "premium" }, "options");
    assert.deepEqual(noVip(L.answerLater(strip(others[1].answer), Boolean(row.return))), noVip(strip(others[0].answer)), `${label} in the Business Premium SUV`);
    assert.deepEqual([now.answer.kind, now.answer.reason], ["options", vipOf(now.answer).reason], label);
  } else if (row.class === "vip" && hasTolls(was.answer)) {
    assert.deepEqual(oneAnswer(noVip(L.answerLater(strip(now.answer), Boolean(row.return)))), oneAnswer(noVip(strip(was.answer))), `${label} the VIP apart from the split of its ride`);
    assert.equal(hasTolls(now.answer), false, label);
    counted.split += 1;
  } else assert.deepEqual(noVip(L.answerLater(strip(now.answer), Boolean(row.return))), noVip(strip(was.answer)), label);
  if (row.trip_type === "one" && now.answer.kind === "options") {
    const limit = now.answer.classes.find((item) => item.class === "premium").reason;
    const { ride, extras } = await vipTotal(row);
    assert.deepEqual([vipOf(now.answer).total_cents, vipOf(now.answer).reason], limit ? [null, limit] : [ride + extras, ""], `${label} the VIP's own price`);
    counted.vip += 1;
  } else assert.deepEqual(vipOf(now.answer), vipOf(was.answer), `${label} the VIP by the hour`);
  if (row.return) {
    const tab = await ask(NEW, asReturn(row), "options", nonce);
    assert.deepEqual(strip(tab.answer), strip(now.answer), `${label} on the Return tab`);
  }
  for (const pick of picks) {
    const fields = { ...row, ...pick };
    const [paidWas, paidNow] = await twice(fields, "pay");
    if (pick.class === "vip" && vipMoved(row, paidWas)) {
      if (paidNow.answer.kind === "quote") {
        assert.ok(["adult", "child-seats", "one-adult"].includes(paidNow.answer.reason), `${label} ${paidNow.answer.reason}`);
        continue;
      }
      const meta = metadataOf(paidNow.call);
      const cents = (key) => Number(meta[key] || 0);
      assert.equal(cents("fare_cents") + cents("tax_cents") + cents("tolls_cents") + cents("stops_cents"), (await vipTotal(row)).ride, `${label} the VIP pays its own price`);
      assert.equal(paidNow.call.total, cents("total_cents"), label);
      if (row.return) assert.match(meta.return_ride, L.RIDE_HEAD, label);
      counted.vipPaid += 1;
      continue;
    }
    const [a, b] = [refOf(paidWas), refOf(paidNow)];
    assert.deepEqual(mask([paidNow.status, noVip(strip(L.answerLater(paidNow.answer, Boolean(row.return))))], b), mask([paidWas.status, noVip(strip(paidWas.answer))], a), `${label} pay ${JSON.stringify(pick)}`);
    if (!paidNow.call) continue;
    counted.paid += 1;
    if (pick.class === "vip" && Number(metadataOf(paidWas.call).tolls_cents) > 0) {
      const [was30, now35] = [mask(stripeOf(paidWas.call), a), mask(stripeOf(paidNow.call), b)];
      assert.deepEqual(oneForm(now35), oneForm(L.paramsLater(was30, now35)), `${label} stripe, the VIP apart from the split of its ride`);
      const [meta30, meta35] = [metadataOf(paidWas.call), metadataOf(paidNow.call)];
      assert.deepEqual([meta35.tolls_cents, paidNow.call.total - Number(meta35.tip_cents || 0)], ["0", paidWas.call.total - Number(meta30.tip_cents || 0)], label);
      assert.equal(Number(meta35.tip_cents || 0), Number(meta35.tip_percent) > 0 ? Math.round((Number(meta35.fare_cents) * Number(meta35.tip_percent)) / 100) : Number(meta30.tip_cents || 0), `${label} the tip`);
      if (row.return) {
        counted.round += 1;
        const bare = (line) => { const [fare, fee, tolls, share, ...others] = line.split(" "); return [Number(fare) + Number(fee) + Number(tolls), ...others]; };
        assert.deepEqual(bare(meta35.return_ride), bare(await oldRide(fields, meta30)), `${label} return_ride`);
        assert.equal(...tipShares(meta35), `${label} the return's share of the tip`);
      }
      if (!(Number(meta35.tip_percent) > 0)) {
        const [session30, session35] = [sessionOf(paidWas.call), sessionOf(paidNow.call)];
        const flat = ([letters, ...others]) => [letters.map(oneLetter), ...others];
        assert.deepEqual(flat(mask(mask(mails(MAIL, session35), b), a)), flat(mask(mask(mailsLater(OLD_MAIL, b, mails(OLD_MAIL, session30)), a), b)), `${label} emails ${JSON.stringify(pick)}`);
      }
      counted.split += 1;
      continue;
    }
    const before = mask(stripeOf(paidWas.call), a);
    const after = mask(stripeOf(paidNow.call), b);
    assert.deepEqual(after, L.paramsLater(before, after), `${label} stripe ${JSON.stringify(pick)}`);
    assert.equal(paidNow.call.total, paidWas.call.total, label);
    const oldMeta = metadataOf(paidWas.call);
    const newMeta = metadataOf(paidNow.call);
    assert.deepEqual(ownMeta(newMeta), [], `${label} own route keys`);
    if (row.return) {
      counted.round += 1;
      assert.equal(newMeta.return_ride, await oldRide(fields, oldMeta), `${label} return_ride ${JSON.stringify(pick)}`);
    } else assert.equal(newMeta.return_ride, undefined, label);
    const [oldSession, newSession] = [sessionOf(paidWas.call), sessionOf(paidNow.call)];
    assert.deepEqual(mask(mask(mails(MAIL, newSession), b), a), mask(mask(mailsLater(OLD_MAIL, b, mails(OLD_MAIL, oldSession)), a), b), `${label} emails ${JSON.stringify(pick)}`);
    for (const created of [undefined, 1796000000, 1797800000]) assert.deepEqual(T.receipt(newMeta, T.readSettings(process.env), undefined, created), OLD_T.receipt(oldMeta, OLD_T.readSettings(process.env), undefined, created), `${label} receipt ${created} ${JSON.stringify(pick)}`);
    assert.equal(T.pickupAt(newMeta), oldMeta.pickup_at, label);
    assert.equal(T.returnAt(newMeta), oldMeta.return_at || "", label);
  }
}

await test("Every trip shape that exists today keeps its figures: on 2026-12-23, 2027-01-15 and 2027-06-01, under the factory book without and with live prices, the owner's latest book and 20 random valid books, for one way trips to and from each airport, the borough samples, Newark to JFK, long, Hamptons, Greenwich, Brooklyn and Toronto trips, a stop, reversed round trips at each airport with and without stops, with flights, the Electric toll fixture and Hoboken, and 3, 5 and 12 hours, plain and with seats, dogs, bags, meet and greet and each tip, every class and the six Sprinters, with the VIP's trips that release 33 prices anew checked at the VIP's own price and its flat airport rides, which have no tolls line since release 35, compared apart from the split of the ride, its note and a percent tip, the options answer equals release 30 apart from the ride prices it adds, the Return tab sends the same trip as One way with return=1, and every payment sends release 30's Stripe request with only pickup_at and return_at gone and return_ride in return_at's place, its value worked from release 30's own legs, with the same emails apart from the step about the driver and the tracking paragraph and link, the same text, calendar events and receipt, and the ride back link ending in trip-type=one", async () => {
  const counted = { rows: 0, paid: 0, round: 0, vip: 0, vipPaid: 0, split: 0 };
  try {
    for (const [state, enter, full] of STATES) {
      enter();
      for (const date of DATES) {
        for (const [i, base] of ROWS.entries()) {
          const row = onDate(base, date);
          await compareRow({ ...row, ...PICKS[i % PICKS.length] }, full ? PICKS : [PICKS[(i + counted.rows) % PICKS.length]], `${state} ${date} ${JSON.stringify(base)}`, counted);
          counted.rows += 1;
        }
      }
    }
  } finally {
    delete process.env.PRICES_LIVE;
  }
  assert.equal(counted.rows, STATES.length * DATES.length * ROWS.length);
  assert.ok(counted.paid >= counted.rows, `${counted.paid} payments compared`);
  assert.ok(counted.round >= 1000, `${counted.round} round trip payments compared`);
  assert.ok(counted.split >= 100, `${counted.split} flat VIP airport rides compared apart from their split`);
  assert.ok(counted.vip >= counted.rows / 2 && counted.vipPaid >= 100, `${counted.vip} VIP totals and ${counted.vipPaid} new VIP payments checked`);
});

const S = await import("../api/_stripe.mjs");
const OLD_S = await import(`${BASE}/_stripe.mjs`);
const RULES = [{ code: "FROZEN10", kind: "percent", percent: 10 }, { code: "FROZEN25", kind: "amount", amount_cents: 2500 }].map((rule) => ({ classes: T.CODE_CLASSES, trips: ["airport", "city", "hourly"], min_cents: null, version: 3, ...rule }));
const SETTINGS = { paymentsEnabled: true, blackout: [], blackoutBad: false };
async function codedParams(M, B, fields, rule, book) {
  return B.withTables(book, async () => {
    const now = new Date(Date.now());
    const trip = await M.T.resolveTrip(M.T.readInput({ ...bodyOf(fields), action: "pay" }), { now });
    const plain = M.T.priceTrip(trip, SETTINGS);
    const done = M.T.applyCode(plain, trip, rule);
    const price = done && done.price ? done.price : plain;
    return { price, params: [...M.S.sessionParams(trip, price, "48213590", SETTINGS, now, LOCAL)].filter(([key]) => key !== "expires_at") };
  });
}

await test("Codes on every existing shape: a 10% code and a $25 code for airport, city and hourly rides, with no tip, 15%, 20% and a custom tip, on one way trips, reversed round trips with and without a stop and an hourly trip, in every class the code covers, give release 30's price and Stripe request, with return_ride carrying the return's figures after the code and its share of the saving", async () => {
  const [date] = DATES;
  let round = 0;
  const rows = [toAirport(MAN, "jfk"), fromAirport("lga", MAN), { ...toAirport(MAN, "jfk"), ...BACK }, { ...fromAirport("ewr", MAN), ...BACK, tip: "15" }, { ...toAirport(MAN, "jfk"), stop1_text: STOP, ...BACK, tip: "custom", tip_amount: "30" }, { trip_type: "one", from_text: MAN, to_text: "100 Court St, Brooklyn, NY 11201", ...BACK, tip: "20" }, { trip_type: "hour", from_text: MAN, hours: "4" }];
  for (const rule of RULES) for (const base of rows) for (const pick of PICKS.filter((item) => T.CODE_CLASSES.includes(item.class))) {
    const fields = { ...onDate(base, date), ...pick };
    const label = `${rule.code} ${JSON.stringify(fields)}`;
    const was = await codedParams({ T: OLD_T, S: OLD_S }, OLD_B, fields, rule, OLD_B.FACTORY);
    const now = await codedParams({ T, S }, await import("../api/_book.mjs"), fields, rule, (await import("../api/_book.mjs")).FACTORY);
    assert.ok(was.price.discount, label);
    assert.deepEqual([now.price.total, now.price.fare, now.price.fee, now.price.tolls, now.price.tip, now.price.discount], [was.price.total, was.price.fare, was.price.fee, was.price.tolls, was.price.tip, was.price.discount], label);
    assert.deepEqual(now.params, L.paramsLater(was.params, now.params), label);
    const meta = Object.fromEntries(now.params.filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
    const oldMeta = Object.fromEntries(was.params.filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
    if (base.return) {
      round += 1;
      assert.equal(meta.return_ride, await oldRide(fields, oldMeta, OLD_B.FACTORY), label);
      assert.ok(Number(meta.return_ride.split(" ")[4]) > 0, label);
    }
  }
  assert.ok(round >= 40, `${round} coded round trips`);
});

await test("The tracking paragraph and link: the rider confirmation email of a paid booking carries TRACKING.mail and the link Turn off tracking to /booking-confirmed?tracking=<token> right after the trip rows, in the text and the HTML, once each, the owner email never, and sessionBody gives the same token", async () => {
  const [date] = DATES;
  const { call, answer } = await ask(NEW, { ...onDate({ ...toAirport(MAN, "jfk"), ...BACK }, date), class: "suv" }, "pay");
  assert.equal(answer.kind, "pay");
  const session = sessionOf(call);
  const link = trackLink(session.metadata.ref, SESSION_ID);
  assert.equal(link, `https://www.nycluxride.com/booking-confirmed?tracking=${trackToken(session.metadata.ref, SESSION_ID)}`);
  const [customer, owner] = MAIL.bookingLetters(session, MAIL_SETTINGS, 1796000000000);
  assert.equal(customer.text.split(TRACKING.mail).length, 2);
  assert.equal(customer.text.split(`${TRACKING.mailLink}: ${link}`).length, 2);
  assert.ok(customer.text.indexOf(TRACKING.mail) < customer.text.indexOf("\nYour payment\n"));
  assert.ok(customer.text.indexOf(TRACKING.mail) > customer.text.indexOf("\nYour trip\n"));
  assert.equal(customer.html.split(`>${TRACKING.mail}</p>`).length, 2);
  assert.equal(customer.html.split(`href="${link}"`).length, 2);
  for (const part of [TRACKING.mail, link, "tracking="]) assert.ok(!owner.text.includes(part) && !owner.html.includes(part), part);
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll return-frozen tests passed");
process.exit(0);
