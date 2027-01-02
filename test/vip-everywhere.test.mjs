import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VIP_CARD, VIP_AIRPORTS, VIP_TOLLS, VIP_ADDED, vipCard, vipSplit, vipLines, oneAnswer, oneForm, oneLetter, hasTolls, tipShares } from "./vip-lib.mjs";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const DB = "http://127.0.0.1:54433";
const SUPABASE = { SUPABASE_URL: DB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_vipallVipallVipall0001", SUPABASE_SECRET_KEY: "sb_secret_testvipallVipallVipall0001" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "vipall-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "vipall-ticket-secret-0123456789abcdef", ...SUPABASE });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK", "TRACK_DEV_KEY"]) delete process.env[name];

const BASE = `${baseTree("a54f318")}/api`;
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { version: 0, book: null };
const sent = [];
const paidSessions = new Map();
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${DB}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  const known = /^https:\/\/api\.stripe\.com\/v1\/checkout\/sessions\/(cs_test_[A-Za-z0-9]+)/.exec(u);
  if (known && paidSessions.has(known[1])) return Response.json(paidSessions.get(known[1]));
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push({ form, total });
    return new Response(JSON.stringify({ id: "cs_test_v1I2p3A4l5L6e7V8e9R0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_v1I2p3A4l5L6e7V8e9R0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-|receipt-)/.test(String(args[0]))) quiet(...args);
};

const R = await import("../api/_rates.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const C = await import("../api/_copy.mjs");
const B = await import("../api/_book.mjs");
const MANUAL = await import("../api/_manual.mjs");
const NEW = await import("../api/book.mjs");
const MAIL = await import("../api/_mail.mjs");
const { codeText } = await import("../api/_codes.mjs");
const { localById } = await import("../api/_places.mjs");
const { signTicket } = await import("../api/_ticket.mjs");
const OLD_R = await import(`${BASE}/_rates.mjs`);
const OLD_T = await import(`${BASE}/_trip.mjs`);
const OLD_P = await import(`${BASE}/_prices.mjs`);
const OLD_C = await import(`${BASE}/_copy.mjs`);
const OLD_B = await import(`${BASE}/_book.mjs`);
const OLD = await import(`${BASE}/book.mjs`);
const OLD_MAIL = await import(`${BASE}/_mail.mjs`);
const L = await import("./release31-lib.mjs");

let failures = 0;
async function test(name, fn) {
  const only = process.env.ONLY;
  if (only && !new RegExp(only).test(name)) return;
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
const DATES = ["2026-12-23", "2027-01-15", "2027-06-01"].map((date, i) => (date > day(1) ? date : day(2 + i)));
const later = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const onDate = (row, date) => ({ ...row, date, ...(row.return && { return_date: later(date, 2) }) });
let asked = 0;
let nonces = 0;
async function ask(M, fields, action, nonce = `nonce-vipall-${String(++nonces).padStart(10, "0")}`) {
  asked += 1;
  if (asked % 1000 === 0) shift += 61000;
  const ip = asked;
  const body = { passengers: "2", time: "10:00", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action, nonce };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.${(ip >> 16) & 255}.${(ip >> 8) & 255}.${ip & 255}` }, body: JSON.stringify(body) }));
  return { status: res.status, answer: await res.json(), call: sent.length > before ? sent[before] : null };
}
const twice = async (fields, action) => {
  const nonce = `nonce-vipall-${String(++nonces).padStart(10, "0")}`;
  return [await ask(OLD, fields, action, nonce), await ask(NEW, fields, action, nonce)];
};
const pairAsk = async (fields, action) => {
  const nonce = `nonce-vipall-${String(++nonces).padStart(10, "0")}`;
  return [await ask(WAS, fields, action, nonce), await ask(NEW, fields, action, nonce)];
};
const vipOf = (answer) => (answer.classes || []).find((item) => item.class === "vip");
const vipAsk = async (row, action = "options") => ask(NEW, { ...onDate(row, DATES[0]), class: "vip" }, action);
const metadataOf = (call) => Object.fromEntries([...call.form].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
const description = (call) => call.form.get("line_items[0][price_data][product_data][description]");
const linesOf = (call) => {
  const out = [];
  for (let i = 0; call.form.has(`line_items[${i}][quantity]`); i++) out.push({ label: call.form.get(`line_items[${i}][price_data][product_data][name]`), cents: Number(call.form.get(`line_items[${i}][price_data][unit_amount]`)) });
  return out;
};
const MAIL_SETTINGS = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };
const SESSION = "cs_test_vipallSessionCompare0001";
const sessionOf = (call) => {
  const metadata = metadataOf(call);
  return { id: SESSION, object: "checkout.session", status: "complete", payment_status: "paid", amount_total: call.total, currency: "usd", livemode: false, created: 1797900000, payment_intent: "pi_test_vipallcompare0001", client_reference_id: metadata.ref, customer_details: { email: metadata.email, name: metadata.name, phone: null }, metadata };
};
async function sessionAnswer(M, call) {
  paidSessions.set(SESSION, sessionOf(call));
  asked += 1;
  const res = await M.GET(new Request(`${LOCAL}/api/book?session_id=${SESSION}`, { headers: { accept: "application/json", origin: LOCAL, "x-real-ip": `10.200.${(asked >> 8) & 255}.${asked & 255}` } }));
  return res.json();
}

const MAN = "1535 Broadway, New York, NY 10036";
const AIRPORTS = ["jfk", "lga", "ewr", "teb", "hpn"];
const nameOf = (id) => localById(id).label;
const airEnd = (name, airport) => ({ [`${name}_text`]: nameOf(airport), [`${name}_id`]: airport });
const pickedEnd = (name, place) => ({ [`${name}_text`]: place.text, [`${name}_ticket`]: signTicket(place.id, place.zone, place.text, realNow(), 0, place.region, place.zip || "", null) });
const endOf = (name, place) => (typeof place === "string" ? { [`${name}_text`]: place } : place.id ? pickedEnd(name, place) : airEnd(name, place.airport));
const at = (airport) => ({ airport });
const ride = (from, to, extra = {}) => ({ trip_type: "one", ...endOf("from", from), ...endOf("to", to), ...extra });
const label = (place) => (typeof place === "string" ? place : place.airport || place.text);

const BOROUGHS = ["100 Court St, Brooklyn, NY 11201", "10-50 Jackson Ave, Long Island City, NY 11101", "1 E 161st St, Bronx, NY 10451", "10 Richmond Terrace, Staten Island, NY 10301"];
const BROOKLYN = BOROUGHS[0];
const FIFTH = "350 5th Ave, New York, NY 10118";
const BEDFORD = "277 Bedford Ave, Brooklyn, NY 11211";
const HOBOKEN = { id: "mock-clinton", text: "1332 Clinton Street, Hoboken, NJ", zone: "outside", region: "NJ", zip: "07030" };
const JERSEY = { id: "mock-jersey-city", text: "30 Hudson Street, Jersey City, NJ", zone: "outside", region: "NJ", zip: "07302" };
const COMMUNIPAW = { id: "mock-communipaw", text: "500 Communipaw Avenue, Jersey City, NJ", zone: "outside", region: "NJ", zip: "07304" };
const BAYONNE = "1 Broadway, Bayonne, NJ 07002";
const TOWNS = [HOBOKEN, JERSEY, COMMUNIPAW, BAYONNE];
const NORTH_BERGEN = "7000 Kennedy Blvd E, North Bergen, NJ 07047";
const SECAUCUS = "806 6th Street, Secaucus, NJ";
const MILLION = "Million Air, 240 Airport Road, White Plains, NY 10604";
const FBO_1 = "1 Airport Rd, Morristown, NJ 07960";
const FBO_50 = "50 Airport Rd, Suite 180, Morristown, NJ 07960";
const MMU = "Morristown Municipal Airport, Morristown, NJ 07960";
const MMU_PICKED = { id: "place-morristown-airport", text: "Morristown Municipal Airport, Airport Road, Morristown, NJ, USA", zone: "airport-other", region: "NJ" };
const FIELDS = [FBO_1, FBO_50, MMU, MMU_PICKED];
const STEAMBOAT = "1 Steamboat Rd, Greenwich, CT 06830";
const PHILLY = "1500 Market St, Philadelphia, PA 19102";
const BOSTON = "1 Beacon St, Boston, MA 02108";
const PLAZA = "The Plaza Hotel, 768 5th Ave, New York, NY 10019";
const WAINSCOTT = "14 Wainscott Main St, Wainscott, NY 11975";
const CN_TOWER = { id: "mock-cn-tower", text: "CN Tower, Bremner Boulevard, Toronto, ON, Canada", zone: "outside", region: "ON" };

const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const PICKS = [...["suv", "premium", "first", "sedan", "electric"].map((cls) => ({ class: cls })), ...SPRINTERS.map((vehicle) => ({ class: "sprinter", sprinter: vehicle }))];
const ROUND = { return: "1", return_time: "18:00" };
const GRID = [
  ...AIRPORTS.flatMap((airport) => [ride(MAN, at(airport)), ride(at(airport), MAN)]),
  ...AIRPORTS.flatMap((airport) => BOROUGHS.map((text) => ride(text, at(airport)))),
  ...AIRPORTS.flatMap((airport) => [HOBOKEN, JERSEY, BAYONNE].map((town, i) => (i % 2 ? ride(at(airport), town) : ride(town, at(airport))))),
  ...FIELDS.map((field, i) => (i % 2 ? ride(field, MAN) : ride(BROOKLYN, field))),
  ride(MILLION, FIFTH),
  ride(at("hpn"), STEAMBOAT),
  ride(MMU, at("teb")),
  ride(at("ewr"), at("jfk")),
  ride(at("jfk"), at("lga")),
  ride(at("jfk"), at("ewr"), ROUND),
  ride(at("jfk"), NORTH_BERGEN),
  ride(SECAUCUS, at("jfk")),
  ride("10 Main St, Morristown, NJ 07960", MAN),
  ride(at("isp"), FIFTH),
  ...[PHILLY, BOSTON, "2 Main St, East Hampton, NY 11937", "10 Elm St, Greenwich, CT 06830", BROOKLYN, BEDFORD, CN_TOWER].map((to) => ride(FIFTH, to)),
  ride(PLAZA, WAINSCOTT),
  ride(MAN, at("jfk"), { stop1_text: FIFTH }),
  ride(at("ewr"), FIFTH, { stop1_text: STEAMBOAT }),
  ride(at("jfk"), BEDFORD, { stop1_text: FIFTH }),
  ride(MAN, at("lga"), ROUND),
  ride(BROOKLYN, PHILLY, ROUND),
  { ...ride(MAN, at("jfk"), ROUND), return_from_text: nameOf("jfk"), return_from_id: "jfk", return_to_text: BAYONNE },
  { ...ride(at("jfk"), BROOKLYN, ROUND), return_from_text: FIFTH, return_to_text: nameOf("ewr"), return_to_id: "ewr" },
  ...["3", "5", "12"].flatMap((hours) => [{ trip_type: "hour", from_text: MAN, hours }, { trip_type: "hour", ...endOf("from", HOBOKEN), hours }]),
];
const EXTRAS = { tip: "15", toddler_seats: "1", small_dogs: "1", large_bags: "2" };
const ROWS = [...GRID, ...GRID.filter((row) => row.to_id || row.from_id || row.trip_type === "hour").map((row) => ({ ...row, ...EXTRAS, ...(row.from_id && { meet: "1", flight: "DL 401" }) }))];

const AT_AIRPORT = { [FBO_1]: MMU, [FBO_50]: MMU, [MILLION]: at("hpn") };
const twinOf = (row) => {
  const end = ["from", "to"].find((name) => Object.hasOwn(AT_AIRPORT, row[`${name}_text`]));
  return end ? { ...row, ...endOf(end, AT_AIRPORT[row[`${end}_text`]]) } : null;
};
const VOLATILE = ["earliest", "sprinter_from", "route", "car"];
function strip(answer) {
  const out = Object.fromEntries(Object.entries(answer).filter(([key]) => !VOLATILE.includes(key)));
  if (Array.isArray(out.classes)) out.classes = out.classes.filter((item) => item.class !== "vip");
  return out;
}
const priceOf = (answer) => {
  const { kind, reason, service, legs, classes, vehicles, meet, meet_cents, price, pay, hold, ride: driven } = strip(answer);
  return { kind, reason, service, legs, classes, vehicles, meet, meet_cents, price, pay, hold, ride: driven };
};
const live = (book) => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version: db.version + 1, book });
  shift += 31000;
};
const offline = () => delete process.env.PRICES_LIVE;
const OWNER_217 = JSON.parse(readFileSync(new URL("./fixtures/live-book-91.json", import.meta.url), "utf8")).book;
const OWNER_224 = OLD_P.fillBook(OWNER_217);
const drop = (table) => Object.fromEntries(Object.entries(table).filter(([key]) => key !== "vip"));
const without = (table, key) => Object.fromEntries(Object.entries(table).filter(([name]) => name !== key));

async function priced(row, book = null) {
  if (book) live(book);
  try {
    const { answer } = await vipAsk(row);
    return answer;
  } finally {
    if (book) offline();
  }
}
async function basisFor(row, book = null) {
  const table = book ? P.tablesOf(P.fillBook(book)) : B.FACTORY;
  return B.withTables(table, async () => {
    const trip = await T.resolveTrip(T.readInput({ passengers: "2", time: "10:00", tip: "0", ...onDate(row, DATES[0]), class: "vip", action: "options" }), {});
    return T.legBasis({ ...trip, class: "vip", vehicle: "" });
  });
}
const wants = (answer, total, tolls, text, legs = 1) => {
  assert.deepEqual([answer.kind, answer.reason, answer.pay, vipOf(answer) && vipOf(answer).total_cents, vipOf(answer) && vipOf(answer).reason, answer.price && answer.price.total_cents], ["options", "", true, total, "", total], text);
  assert.deepEqual(answer.price.lines, vipLines(total / legs, tolls).map((item) => ({ ...item, cents: item.cents * legs })), text);
};

await test("V1 the constants: CARD_RATES, FLAT_TOWNS, AIRFIELDS and FIELD_TOTALS hold the VIP's card, its three New Jersey towns, Morristown and $400, the Newark and JFK pair is 45700 and the three routes 39600, 43300 and 157800, FLAT_ONLY is gone, RATE_KEYS and DRIVEN_KEYS are the base's, the VIP's airports are the base's with Westchester at 40000, their fares 31250 and 35714 with no tolls beside them, and _trip.mjs and _manual.mjs keep their own FIELDS lists", () => {
  assert.deepEqual(R.CARD_RATES, { vip: VIP_CARD });
  assert.deepEqual(R.FLAT_TOWNS, { vip: { state: "NJ", stateName: "New Jersey", towns: ["Hoboken", "Jersey City", "Bayonne"], zips: ["07002", "07030", "07302", "07304", "07305", "07306", "07307", "07310", "07311"] } });
  assert.deepEqual(R.AIRFIELDS, { mmu: { state: "NJ", stateName: "New Jersey", towns: [], zips: ["07960"] } });
  assert.deepEqual(R.FIELD_TOTALS, { vip: { mmu: 40000 } });
  assert.equal(R.AIRPORT_PAIRS["ewr-jfk"].vip, 45700);
  assert.deepEqual(Object.fromEntries(Object.entries(R.ROUTE_CAPS).map(([name, rule]) => [name, rule.totals.vip])), { hudson: 39600, westfield: 43300, boston: 157800 });
  for (const table of [R.AIRPORT_PAIRS["ewr-jfk"], ...Object.values(R.ROUTE_CAPS).map((rule) => rule.totals)]) assert.equal(Object.keys(table).indexOf("vip"), Object.keys(table).indexOf("premium") + 1);
  assert.equal("FLAT_ONLY" in R, false);
  assert.deepEqual(T.RATE_KEYS, OLD_T.RATE_KEYS);
  assert.deepEqual(T.DRIVEN_KEYS, OLD_T.DRIVEN_KEYS);
  assert.deepEqual(R.AIRPORT_TOTALS.vip, { ...OLD_R.AIRPORT_TOTALS.vip, hpn: 40000 });
  assert.deepEqual(R.AIRPORT_FARES.vip, { jfk: 31250, lga: 31250, ewr: 31250, teb: 31250, hpn: 35714 });
  assert.deepEqual(Object.keys(R.AIRPORT_FARES.vip), Object.keys(OLD_R.AIRPORT_FARES.vip));
  assert.deepEqual(OLD_R.AIRPORT_TOTALS.vip, { jfk: 35000, lga: 35000, ewr: 35000, teb: 35000, hpn: 35000 });
  assert.deepEqual(AIRPORTS.map((airport) => T.tollsAt("vip", airport)), AIRPORTS.map((airport) => VIP_TOLLS[airport]));
  assert.deepEqual(T.priceLeg("vip", "hpn"), { fare: 35714, fee: 4286, tolls: 0, total: 40000 });
  for (const name of ["_trip.mjs", "_manual.mjs"]) {
    const list = (text) => /\nconst FIELDS = ([\s\S]*?);\n/.exec(text)[1];
    assert.equal(list(readFileSync(new URL(`../api/${name}`, import.meta.url), "utf8")), list(readFileSync(`${BASE}/${name}`, "utf8")), name);
  }
  assert.equal(typeof MANUAL.planNew, "function");
});

await test("V1 the card: allInTotal gives 94741 for 95 miles in New York and Pennsylvania, 28931 for 4.6, 27600 for 2, 37178 for 16.8 between New Jersey and New York and 119230 for 105 at the Hamptons factor, equals the card written out in vip-lib over 200 random trips, and gives each car the base's total over 40", () => {
  assert.deepEqual([[950, ["NY", "PA"]], [46, ["NY", "NY"]], [20, ["NY", "NY"]], [168, ["NJ", "NY"]]].map(([tenths, states]) => T.allInTotal("vip", tenths, states)), [94741, 28931, 27600, 37178]);
  assert.equal(T.allInTotal("vip", 1050, ["NY", "NY"], 1.15297), 119230);
  const rand = seeded(33);
  const STATES = ["NY", "NJ", "CT", "PA", "MA", "ON", ""];
  const draw = () => [Math.floor(rand() * 4000), [STATES[Math.floor(rand() * 7)], STATES[Math.floor(rand() * 7)]], rand() < 0.3 ? 1.15297 : 1];
  for (let i = 0; i < 200; i++) {
    const [tenths, states, factor] = draw();
    assert.equal(T.allInTotal("vip", tenths, states, factor), vipCard(tenths, states, { factor }), `${tenths} ${states} ${factor}`);
  }
  for (const cls of ["sedan", "suv", "premium", "first"]) for (let i = 0; i < 40; i++) {
    const [tenths, states, factor] = draw();
    assert.equal(T.allInTotal(cls, tenths, states, factor), OLD_T.allInTotal(cls, tenths, states, factor), `${cls} ${tenths} ${states}`);
  }
});

async function loadWith(edit) {
  const dir = mkdtempSync(join(tmpdir(), "vip-all-"));
  try {
    cpSync(fileURLToPath(new URL("../api", import.meta.url)), dir, { recursive: true });
    const file = join(dir, "_rates.mjs");
    const text = readFileSync(file, "utf8");
    const edited = edit(text);
    assert.notEqual(edited, text, "the edit changes _rates.mjs");
    writeFileSync(file, edited);
    await import(pathToFileURL(join(dir, "_trip.mjs")).href);
    return "loaded";
  } catch (error) {
    return String(error.message);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await test("V2 the start-up check card-config stops every API function for a VIP with a distance card, a True North airport price or hourly rate, no Newark and JFK or Boston price, no Westchester or Morristown price, a price for an unknown airfield, a town ZIP of four digits or no town list, and for a card on a class that is not there", async () => {
  assert.equal(await loadWith((text) => `${text}\n`), "loaded");
  const cases = [
    ["  premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },\n", "  premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },\n  vip: { base: 9500, mile: 475, minute: 80, minimum: 9500 },\n"],
    ["export const TRUE_NORTH_AIRPORTS = {\n", "export const TRUE_NORTH_AIRPORTS = {\n  vip: { jfk: 36000, lga: 36000, ewr: 36000, teb: 36000, hpn: 36000 },\n"],
    ["premium: 13393, sedan: 9821 }", "premium: 13393, sedan: 9821, vip: 17000 }"],
    [", vip: 45700", ""],
    [", vip: 157800", ""],
    [", hpn: 40000 }", " }", ", hpn: 35714 }", " }"],
    ["FIELD_TOTALS = { vip: { mmu: 40000 } }", "FIELD_TOTALS = { vip: {} }"],
    ["FIELD_TOTALS = { vip: { mmu: 40000 } }", "FIELD_TOTALS = { vip: { mmu: 40000, xyz: 40000 } }"],
    ['zips: ["07002", "07030", ...JERSEY_CITY_ZIPS] } };\nexport const AIRFIELDS', 'zips: ["07002", "7030", ...JERSEY_CITY_ZIPS] } };\nexport const AIRFIELDS'],
    ["export const FLAT_TOWNS = { vip:", "export const FLAT_TOWNS = { other:"],
    ["export const CARD_RATES = { vip: {", "export const CARD_RATES = { limo: { start: 1, near: 1, far: 1 }, vip: {"],
    ["start: 27600, near", "start: 0, near"],
  ];
  for (const [from, to, also = "", other = ""] of cases) assert.equal(await loadWith((text) => text.replace(from, () => to).replace(also, () => other)), "card-config", from);
});

await test("V3 nothing else moved: every _rates.mjs export deep equals release 32's but the VIP entries of the pair and route tables, its Westchester price, its airport fares, which hold no tolls since release 35, and the four new exports, in the same key order, and _copy.mjs moves only VIP_NOTE beside release 33's own TRACKING block, the five lines of release 35 and the seven of release 36, with TEXTS as its one new export", () => {
  assert.deepEqual(Object.keys(R).filter((name) => !Object.hasOwn(OLD_R, name)).sort(), ["AIRFIELDS", "CARD_RATES", "FIELD_TOTALS", "FLAT_TOWNS"]);
  assert.deepEqual(Object.keys(OLD_R).filter((name) => !Object.hasOwn(R, name)), ["FLAT_ONLY"]);
  const same = (now, was, name) => {
    assert.deepEqual(now, was, name);
    assert.equal(JSON.stringify(now), JSON.stringify(was), `${name} order`);
  };
  const back = (table, value) => ({ ...table, vip: { ...table.vip, hpn: value } });
  for (const name of Object.keys(OLD_R).filter((item) => item !== "FLAT_ONLY")) {
    if (typeof OLD_R[name] === "function") assert.equal(String(R[name]), String(OLD_R[name]), name);
    else if (name === "AIRPORT_PAIRS") same(Object.fromEntries(Object.entries(R[name]).map(([pair, totals]) => [pair, drop(totals)])), OLD_R[name], name);
    else if (name === "ROUTE_CAPS") same(Object.fromEntries(Object.entries(R[name]).map(([route, rule]) => [route, { ...rule, totals: drop(rule.totals) }])), OLD_R[name], name);
    else if (name === "AIRPORT_TOTALS") same(back(R[name], 35000), OLD_R[name], name);
    else if (name === "AIRPORT_FARES") same({ ...R[name], vip: OLD_R[name].vip }, OLD_R[name], name);
    else if (name === "LUGGAGE_FITS") same(R[name], { ...OLD_R[name], "sprinter-luxury-jet": [{ large: 3, medium: 0, small: 0 }], ...Object.fromEntries(["sprinter-limo-10", "sprinter-limo", "sprinter-white-limo"].map((key) => [key, [{ large: 4, medium: 0, small: 0 }]])) }, name);
    else assert.deepEqual(R[name], OLD_R[name], name);
  }
  assert.deepEqual(Object.keys(C).filter((name) => !Object.hasOwn(OLD_C, name)), ["TEXTS"]);
  assert.deepEqual(Object.keys(C).filter((name) => name !== "TEXTS"), Object.keys(OLD_C));
  const before = L.copyBefore(C, [...L.COPY_41, ...L.COPY_35, ...L.COPY_36]);
  assert.equal(before.release31, undefined, JSON.stringify(before.release31));
  assert.deepEqual([L.COPY_41.length, L.COPY_35.length, L.COPY_36.length], [5, 5, 7]);
  for (const name of Object.keys(OLD_C).filter((item) => !["VIP_NOTE", "TRACKING"].includes(item))) {
    if (typeof OLD_C[name] === "function") assert.equal(String(C[name]), String(OLD_C[name]), name);
    else assert.deepEqual(before[name], OLD_C[name], name);
  }
  assert.deepEqual([OLD_C.VIP_NOTE, C.VIP_NOTE], ["The latest model. Airport rides to and from Manhattan, or by the hour.", "The latest model."]);
});

await test("V3 nothing else moved: FACTORY is release 32's plus CARD_RATES and FIELD_TOTALS once the VIP's new entries go, in the same key order, and the Times Square, hourly, lowest fare, borough, Ardsley and example figures of every old class equal the base's under the factory tables, version 91 and 20 random books on three dates", async () => {
  const factory = structuredClone(B.FACTORY);
  assert.deepEqual([factory.CARD_RATES, factory.FIELD_TOTALS], [{ vip: VIP_CARD }, { vip: { mmu: 40000 } }]);
  delete factory.CARD_RATES;
  delete factory.FIELD_TOTALS;
  delete factory.AIRPORT_PAIRS["ewr-jfk"].vip;
  for (const rule of Object.values(factory.ROUTE_CAPS)) delete rule.totals.vip;
  factory.AIRPORT_TOTALS.vip.hpn = 35000;
  assert.deepEqual(factory.AIRPORT_FARES.vip, R.AIRPORT_FARES.vip);
  factory.AIRPORT_FARES.vip = OLD_B.FACTORY.AIRPORT_FARES.vip;
  assert.equal(JSON.stringify(factory), JSON.stringify(OLD_B.FACTORY));
  const books = [["factory", OLD_B.FACTORY, B.FACTORY], ["version 91", OLD_P.tablesOf(OWNER_224), P.tablesOf(P.fillBook(OWNER_224))], ...Array.from({ length: 20 }, (_, i) => randomBook(9100 + i)).map((book, i) => [`random ${i + 1}`, OLD_P.tablesOf(book), P.tablesOf(P.fillBook(book))])];
  for (const [name, was, now] of books) for (const date of DATES) {
    const [old, next] = [await OLD_P.timesSquare(was, date), await P.timesSquare(now, date)];
    assert.deepEqual({ ...next, nyc: drop(next.nyc) }, { ...old, nyc: drop(old.nyc) }, `${name} ${date}`);
    assert.deepEqual(Object.keys(next.nyc.vip), [...AIRPORTS, "mmu"], `${name} ${date}`);
    const examples = await P.exampleFigures(now, date);
    assert.ok(Object.values(examples).every((row) => row.vip.total > 0), `${name} ${date}`);
    assert.deepEqual(Object.fromEntries(Object.entries(examples).map(([id, row]) => [id, drop(row)])), await OLD_P.exampleFigures(was, date), `${name} ${date}`);
    assert.deepEqual(await P.boroughFigures(now, date), await OLD_P.boroughFigures(was, date), `${name} ${date}`);
    assert.deepEqual(await P.hpnFigures(now, date), await OLD_P.hpnFigures(was, date), `${name} ${date}`);
  }
});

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
  return Object.fromEntries(OLD_P.KEYS.map((spec) => [spec.key, spec.nullable && rand() < 0.35 ? null : spec.min + Math.floor(rand() * (spec.max - spec.min + 1))]));
}

await test("V4 airport prices: Times Square and an address in Brooklyn, Queens, the Bronx and Staten Island to and from JFK, LaGuardia, Newark and Teterboro is 35000 and Westchester 40000, with the Fare and Service fee lines and no Tolls line, the notes \"Tolls and airport fees are included.\" and the airport line and no reason, a round trip is twice that, and JFK, Newark and Westchester pay their exact lines described as an airport ride", async () => {
  for (const city of [MAN, ...BOROUGHS]) for (const airport of AIRPORTS) for (const row of [ride(city, at(airport)), ride(at(airport), city)]) {
    const text = `${city} ${airport} ${row.from_text === city ? "to" : "from"}`;
    const answer = await priced(row);
    wants(answer, VIP_AIRPORTS[airport], VIP_TOLLS[airport], text);
    assert.deepEqual([answer.service, answer.price.notes], ["airport", [C.NOTES.flatTolled, C.POLICY.later.airport]], text);
  }
  for (const airport of AIRPORTS) wants(await priced(ride(MAN, at(airport), { return: "1", return_time: "18:00" })), VIP_AIRPORTS[airport] * 2, VIP_TOLLS[airport], `round ${airport}`, 2);
  for (const [airport, words, amounts] of [["jfk", "JFK", [31250, 3750]], ["ewr", "Newark Liberty (EWR)", [31250, 3750]], ["hpn", "Westchester (HPN)", [35714, 4286]]]) {
    const { answer, call } = await vipAsk(ride(at(airport), BROOKLYN), "pay");
    assert.equal(answer.kind, "pay", airport);
    assert.deepEqual(linesOf(call), ["Fare", "Service fee"].map((name, i) => ({ label: name, cents: amounts[i] })), airport);
    assert.equal(call.total, VIP_AIRPORTS[airport], airport);
    assert.deepEqual([metadataOf(call).class, metadataOf(call).service, metadataOf(call).total_cents], ["vip", "airport", String(VIP_AIRPORTS[airport])]);
    assert.ok(description(call).startsWith(`From ${words}, VIP First Class SUV.`), description(call));
    assert.ok(description(call).endsWith("Extra waiting is $1.80 a minute."), description(call));
  }
});

await test("V4 airport prices: Hoboken, two Jersey City addresses and a typed Bayonne address to and from all five airports cost the airport's VIP price as one total with no Tolls line, the notes \"Tolls and airport fees are included.\" and the airport line, service distance and basis city-airport with that airport's key, both ways", async () => {
  for (const town of TOWNS) for (const airport of AIRPORTS) for (const row of [ride(town, at(airport)), ride(at(airport), town)]) {
    const text = `${label(town)} ${airport}`;
    const answer = await priced(row);
    wants(answer, VIP_AIRPORTS[airport], 0, text);
    assert.deepEqual([answer.service, answer.price.notes], ["distance", [C.NOTES.flatTolled, C.POLICY.later.airport]], text);
    const [basis] = await basisFor(row);
    assert.deepEqual([basis.basis, basis.key, basis.total, basis.offers], ["city-airport", `nyc.vip.${airport}`, VIP_AIRPORTS[airport], []], text);
  }
  assert.equal(C.NOTES.flatTolled, "Tolls and airport fees are included.");
  assert.deepEqual([vipSplit(35000), vipSplit(40000)], [{ fare: 31250, fee: 3750, tolls: 0 }, { fare: 35714, fee: 4286, tolls: 0 }]);
  const { call } = await vipAsk(ride(HOBOKEN, at("jfk")), "pay");
  assert.deepEqual([metadataOf(call).service, metadataOf(call).tolls_est_cents, metadataOf(call).tolls_cents, call.total], ["distance", "0", "0", 35000]);
});

await test("V4 the towns are only those three: North Bergen, Union City, Weehawken, West New York, Guttenberg and Secaucus to JFK go by distance at 37178, and a Hoboken in another state is not the town", async () => {
  for (const text of [NORTH_BERGEN, "3900 Bergenline Ave, Union City, NJ 07087", "500 Avenue at Port Imperial, Weehawken, NJ 07086", "428 60th St, West New York, NJ 07093", "6800 Park Ave, Guttenberg, NJ 07093", SECAUCUS]) {
    const [basis] = await basisFor(ride(text, at("jfk")));
    wants(await priced(ride(text, at("jfk"))), 37178, 0, text);
    assert.deepEqual([basis.basis, basis.key, basis.total], ["distance", "trip.vip", 37178], text);
  }
  assert.equal((await basisFor(ride("12 Main St, Hoboken, GA 31542", at("jfk"))))[0].key, "trip.vip");
});

await test("V4 Westchester follows the live book: with nyc.vip.hpn at 35000 Times Square, Brooklyn and Hoboken cost 35000, at 45000 they cost 45000, as one fare and fee with no tolls from the boroughs as from Hoboken, and the owner's 217 key book, which has no VIP key, charges the factory 40000", async () => {
  for (const [value, book] of [[35000, OWNER_224], [45000, { ...OWNER_224, "nyc.vip.hpn": 45000 }], [40000, OWNER_217]]) {
    for (const city of [MAN, BROOKLYN]) wants(await priced(ride(city, at("hpn")), book), value, 0, `${city} ${value}`);
    wants(await priced(ride(at("hpn"), HOBOKEN), book), value, 0, `Hoboken ${value}`);
  }
  assert.deepEqual([vipSplit(35000), vipSplit(40000), vipSplit(45000)], [{ fare: 31250, fee: 3750, tolls: 0 }, { fare: 35714, fee: 4286, tolls: 0 }, { fare: 40179, fee: 4821, tolls: 0 }]);
});

await test("V4 a Westchester FBO typed as a street address, so zone outside, is Westchester: Million Air at 240 Airport Road, White Plains 10604 to and from 350 5th Ave is 40000 as one total, and 35000 with nyc.vip.hpn at 35000", async () => {
  for (const row of [ride(MILLION, FIFTH), ride(FIFTH, MILLION)]) {
    wants(await priced(row), 40000, 0, JSON.stringify(row));
    wants(await priced(row, OWNER_224), 35000, 0, JSON.stringify(row));
    assert.deepEqual((await basisFor(row)).map((item) => [item.basis, item.key, item.offers]), [["city-airport", "nyc.vip.hpn", []]]);
  }
});

await test("V4 Morristown: Times Square, 100 Court St and Hoboken to and from both FBO addresses, the typed airport and the airport picked with no postal code cost 40000 as Fare 35714 and Service fee 4286 with no Tolls line, the tolls included note first, no meet and greet and basis nyc.vip.mmu with no offer line, while every other class keeps its base answer, an FBO address the base's answer for the airport itself", async () => {
  for (const field of FIELDS) for (const city of [MAN, BROOKLYN, HOBOKEN]) for (const row of [ride(city, field), ride(field, city)]) {
    const text = `${label(city)} ${label(field)}`;
    const answer = await priced(row);
    wants(answer, 40000, 0, text);
    assert.deepEqual([answer.price.notes, answer.meet, answer.meet_cents, answer.price.lines], [["Tolls and airport fees are included.", C.POLICY.later.airport], false, null, [{ label: "Fare", cents: 35714 }, { label: "Service fee", cents: 4286 }]], text);
    const [basis] = await basisFor(row);
    assert.deepEqual([basis.basis, basis.key, basis.offers], ["city-airport", "nyc.vip.mmu", []], text);
    const suv = { class: "suv", meet: "1" };
    const twin = twinOf(row);
    if (twin) {
      const [was, now] = [await ask(OLD, { ...onDate(twin, DATES[0]), ...suv }, "options"), await ask(NEW, { ...onDate(row, DATES[0]), ...suv }, "options")];
      assert.deepEqual(priceOf(L.cardsLater(now.answer)), priceOf(L.cardsLater(was.answer, false)), text);
      continue;
    }
    const [was, now] = await twice({ ...onDate(row, DATES[0]), ...suv }, "options");
    assert.deepEqual(strip(L.cardsLater(now.answer)), strip(L.cardsLater(was.answer, false)), text);
  }
});

await test("V4 an address in Morristown with no airport words goes by distance: 10 Main St, Morristown 07960 to Times Square is 37178 with no floor and basis trip.vip, and Morristown Regional Airport in Tennessee is not Morristown", async () => {
  const row = ride("10 Main St, Morristown, NJ 07960", MAN);
  wants(await priced(row), 37178, 0, "10 Main St");
  assert.deepEqual((await basisFor(row)).map((item) => [item.basis, item.key, item.nynj]), [["distance", "trip.vip", undefined]]);
  assert.deepEqual((await basisFor(row))[0].how, [{ kind: "nynj", key: "rule.nynj", cents: 2000 }]);
  const far = await basisFor(ride({ id: "place-moristown-tn", text: "Morristown Regional Airport, Morristown, TN, USA", zone: "airport-other", region: "TN" }, MAN));
  assert.deepEqual(far.map((item) => item.key), ["trip.vip"]);
});

await test("V4 a route and the Newark and JFK price always win: with nyc.vip.jfk at 40000 Times Square to JFK is 40000, JFK to 30 Hudson St 39600 with basis route.hudson.vip and JFK to North Bergen 39600, held at the route and not lifted to 40000, and with pair.ewr-jfk.vip at 32000 Newark to JFK is 32000 with basis pair, never 35000", async () => {
  const book = P.fillBook(OWNER_224);
  const jfk = { ...book, "nyc.vip.jfk": 40000 };
  wants(await priced(ride(MAN, at("jfk")), jfk), 40000, 0, "Times Square");
  const hudson = ride(at("jfk"), JERSEY);
  const answer = await priced(hudson, jfk);
  wants(answer, 39600, 0, "30 Hudson St");
  assert.deepEqual(answer.price.lines, [{ label: "Fare", cents: 35357 }, { label: "Service fee", cents: 4243 }]);
  assert.deepEqual((await basisFor(hudson, jfk)).map((item) => [item.basis, item.key, item.total]), [["route", "route.hudson.vip", 39600]]);
  const bergen = ride(at("jfk"), NORTH_BERGEN);
  wants(await priced(bergen, jfk), 39600, 0, "North Bergen");
  assert.deepEqual((await basisFor(bergen, jfk)).map((item) => [item.basis, item.key, item.total]), [["route", "route.hudson.vip", 39600]]);
  wants(await priced(bergen), 37178, 0, "North Bergen at the factory");
  const pair = { ...book, "pair.ewr-jfk.vip": 32000 };
  const row = ride(at("ewr"), at("jfk"));
  const paired = await priced(row, pair);
  wants(paired, 32000, 0, "pair");
  assert.deepEqual(paired.price.lines, [{ label: "Fare", cents: 28571 }, { label: "Service fee", cents: 3429 }]);
  assert.deepEqual((await basisFor(row, pair)).map((item) => [item.basis, item.key, item.total]), [["pair", "pair.ewr-jfk.vip", 32000]]);
});

await test("V4 the notes after payment are checkout's: for 350 5th Ave to Philadelphia, Hoboken to JFK, the picked Morristown airport to Times Square and Times Square to JFK with a return from JFK to Hoboken, the confirmation page and the notes of both emails equal price.notes, and the own route submits as an airport ride with tolls included", async () => {
  const own = { ...ride(MAN, at("jfk")), return: "1", return_time: "18:00", return_from_text: nameOf("jfk"), return_from_id: "jfk", return_to_text: HOBOKEN.text, return_to_ticket: pickedEnd("x", HOBOKEN).x_ticket };
  for (const [name, row, total] of [["Philadelphia", ride(FIFTH, PHILLY), 95261], ["Hoboken", ride(HOBOKEN, at("jfk")), 35000], ["Morristown", ride(MMU_PICKED, MAN), 40000], ["own route", own, 70000]]) {
    const answer = await priced(row);
    assert.equal(answer.price.total_cents, total, name);
    const { call } = await vipAsk(row, "pay");
    assert.equal(call.total, total, name);
    const back = await sessionAnswer(NEW, call);
    assert.deepEqual(back.notes, answer.price.notes, name);
    assert.equal(answer.price.notes[0], C.NOTES.flatTolled, name);
    const letters = MAIL.bookingLetters(sessionOf(call), MAIL_SETTINGS, 1796000000000);
    assert.deepEqual(letters.map((letter) => letter.kind).sort(), ["customer", "owner"], name);
    for (const letter of letters) for (const note of answer.price.notes) assert.ok(letter.text.includes(note), `${name} ${letter.kind} ${note}`);
    if (name === "own route") {
      assert.equal(metadataOf(call).return_ride.split("\n")[0].slice(-2), "ft");
      assert.ok(call.form.get("custom_text[submit][message]").includes(C.CHECKOUT.submitAirportTolled), call.form.get("custom_text[submit][message]"));
      assert.deepEqual(answer.price.rides.map((item) => item.cents), [35000, 35000]);
    }
  }
});

await test("V5 every other trip has a price: a city ride of 4.6 miles 28931, Philadelphia 95261, Islip to Midtown 56420, JFK and Newark 45700 a ride each way as a pair, JFK to LaGuardia on 10.6 miles 35000 as JFK's lowest airport price, Westchester to Greenwich 40000 and 35178 with Westchester at 35000, also from the typed Million Air address, Morristown to Teterboro 40000, Boston 157800 as the route, Wainscott 112932 and Toronto 438333 with no Canada line", async () => {
  const rows = [
    [ride(FIFTH, BEDFORD), 28931, "distance", "trip.vip"],
    [ride(FIFTH, PHILLY), 95261, "distance", "trip.vip"],
    [ride(at("isp"), FIFTH), 56420, "distance", "trip.vip"],
    [ride(at("jfk"), at("ewr")), 45700, "pair", "pair.ewr-jfk.vip"],
    [ride(at("ewr"), at("jfk")), 45700, "pair", "pair.ewr-jfk.vip"],
    [ride(at("hpn"), STEAMBOAT), 40000, "airport-floor", "nyc.vip.hpn"],
    [ride(MILLION, STEAMBOAT), 40000, "airport-floor", "nyc.vip.hpn"],
    [ride(MMU, at("teb")), 40000, "airport-floor", "nyc.vip.mmu"],
    [ride(FIFTH, BOSTON), 157800, "route", "route.boston.vip"],
    [ride(PLAZA, WAINSCOTT), 112932, "distance", "trip.vip"],
    [ride(FIFTH, CN_TOWER), 438333, "distance", "trip.vip"],
  ];
  for (const [row, total, basis, key] of rows) {
    const text = `${row.from_text} to ${row.to_text}`;
    wants(await priced(row), total, 0, text);
    assert.deepEqual((await basisFor(row)).map((item) => [item.basis, item.key, item.total]), [[basis, key, total]], text);
  }
  assert.deepEqual(vipLines(28931), [{ label: "Fare", cents: 25831 }, { label: "Service fee", cents: 3100 }]);
  assert.deepEqual(vipLines(95261), [{ label: "Fare", cents: 85054 }, { label: "Service fee", cents: 10207 }]);
  assert.deepEqual(vipLines(45700), [{ label: "Fare", cents: 40804 }, { label: "Service fee", cents: 4896 }]);
  for (const from of [at("hpn"), MILLION]) {
    wants(await priced(ride(from, STEAMBOAT), OWNER_224), 35178, 0, `${label(from)} at 35000`);
    assert.deepEqual((await basisFor(ride(from, STEAMBOAT), OWNER_224)).map((item) => [item.basis, item.key]), [["distance", "trip.vip"]]);
  }
  assert.deepEqual((await basisFor(ride(MMU, at("teb"))))[0].offers, []);
  assert.deepEqual((await basisFor(ride(at("isp"), FIFTH)))[0].offers, [{ kind: "other-airport", key: "trip.vip" }]);
  assert.deepEqual((await basisFor(ride(PLAZA, WAINSCOTT)))[0].how, [{ kind: "hamptons", key: "rule.hamptons" }]);
  const { call } = await vipAsk(ride(FIFTH, CN_TOWER), "pay");
  assert.ok(!description(call).includes(C.CANADA_SWAP) && !call.form.get("custom_text[submit][message]").includes(C.CANADA_SWAP));
  const short = { from: "jfk", to: "lga", airport: "jfk", back: false, reason: "", salesTax: null, ride: { tenths: 106, minutes: 25 } };
  const near = { ...T.readInput({ ...onDate(ride(at("jfk"), at("lga")), DATES[0]), passengers: "2", time: "10:00", class: "vip", tip: "0" }), legs: [short] };
  assert.deepEqual([T.priceTrip(near).total, T.legBasis(near).map((item) => [item.basis, item.key, item.total])], [35000, [["airport-floor", "nyc.vip.jfk", 35000]]]);
});

await test("V5 stops and round trips: Newark, a stop in Greenwich, then 350 5th Ave is 71344 with Extra stop $20.00, JFK, a stop at 350 5th Ave, then 277 Bedford Ave is 37178 with $20.00, a stop never takes a JFK ride under 35000 plus 2000, JFK and Newark and back is 45700 twice, and Times Square to JFK with a return from JFK to Hoboken is 35000 and 35000", async () => {
  const stopped = async (row, total) => {
    const answer = await priced(row);
    assert.deepEqual([answer.reason, answer.price.total_cents, vipOf(answer).total_cents], ["", total, total], JSON.stringify(row));
    assert.deepEqual(answer.price.lines, [...vipLines(total - 2000), { label: C.LABELS.stop, cents: 2000 }], JSON.stringify(row));
  };
  await stopped(ride(at("ewr"), FIFTH, { stop1_text: STEAMBOAT }), 71344);
  await stopped(ride(at("jfk"), BEDFORD, { stop1_text: FIFTH }), 37178);
  await stopped(ride(MAN, at("jfk"), { stop1_text: "200 Park Ave, New York, NY 10166" }), 37178);
  const basis = await basisFor(ride(at("ewr"), FIFTH, { stop1_text: STEAMBOAT }));
  assert.deepEqual(basis.map((item) => [item.basis, item.key, item.how.map((step) => step.kind)]), [["distance", "trip.vip", ["nynj", "stops"]]]);
  const both = await priced(ride(at("jfk"), at("ewr"), { return: "1", return_time: "18:00" }));
  assert.deepEqual([both.price.total_cents, both.price.rides.map((item) => item.cents)], [91400, [45700, 45700]]);
});

await test("V5 by the hour is unchanged at 50400, 67200 and 201600 for 3, 4 and 12 hours, none of the trips of V4 and V5 answers no-airport for the VIP, and with the route service off Brooklyn to JFK stays 35000 while Hoboken to JFK is the same trip quote in every class", async () => {
  for (const [hours, total] of [[3, 50400], [4, 67200], [12, 201600]]) {
    const { answer } = await ask(NEW, { trip_type: "hour", from_text: MAN, hours: String(hours), class: "vip", date: DATES[0] }, "options");
    assert.deepEqual([answer.reason, answer.price.total_cents, vipOf(answer).total_cents], ["", total, total]);
  }
  for (const row of GRID.filter((item) => item.trip_type === "one")) {
    const { answer } = await vipAsk(row);
    assert.deepEqual([answer.kind, answer.reason, answer.pay], ["options", "", true], JSON.stringify(row));
    assert.ok(Number.isInteger(vipOf(answer).total_cents) && vipOf(answer).reason === "", JSON.stringify(row));
  }
  delete process.env.GOOGLE_MOCK;
  try {
    const city = await vipAsk(ride(BROOKLYN, at("jfk")));
    assert.deepEqual([city.answer.reason, city.answer.price.total_cents], ["", 35000]);
    for (const cls of Object.keys(R.CLASSES)) {
      const { answer } = await ask(NEW, { ...onDate(ride(BAYONNE, at("jfk")), DATES[0]), class: cls }, "options");
      assert.deepEqual([answer.kind, answer.reason, answer.price || null], ["quote", "outside-city", null], cls);
    }
  } finally {
    process.env.GOOGLE_MOCK = "true";
  }
});

const stripeOf = (call) => (call ? [...call.form].filter(([key]) => key !== "expires_at") : null);
const sessionBare = (answer) => {
  assert.equal(answer.kind, "session");
  assert.match(String(answer.tracking), /^t1\.[1-9]\d{7}\./);
  const { tracking, ...rest } = strip(answer);
  return rest;
};
const refOf = (result) => (result.answer.kind === "pay" ? result.answer.ref : "");
const mask = (value, ref) => (ref ? JSON.parse(JSON.stringify(value).replace(new RegExp(`(?<!\\d)${ref}(?!\\d)`, "g"), "REF")) : value);
const lettersOf = (M, session) => M.bookingLetters(session, MAIL_SETTINGS, 1796000000000).map(({ kind, subject, text, html, to }) => ({ kind, subject, text, html, to }));
const beside = (M, session) => [M.bookingText(session), M.bookingEvents(session), M.rideBackLink(session)];

const RANDOM = Array.from({ length: 20 }, (_, i) => randomBook(8300 + i));
const RUNS = [
  ["the factory book with prices not live", offline, true],
  ["the factory book from the database", () => live(OLD_P.FACTORY_BOOK), true],
  ["version 91 from the database", () => live(OWNER_217), true],
  ...RANDOM.map((book, i) => [`random book ${i + 1} from the database`, () => live(book), false]),
];

await test("V6 every other class stays the same: on 2026-12-23, 2027-01-15 and 2027-06-01, under the factory book without and with live prices, version 91 and 20 random 224 key books, every trip of V4 and V5 and release 30's grid, plain and with extras, answers its options without the VIP entry as release 32 does, and a payment in each old class and each Sprinter sends the same Stripe parameters, metadata, both emails, text, calendar entries and confirmation answer, with release 36's step about the driver in both emails, while the VIP has a price on every trip and an FBO typed as a street address costs in every car, to the line, what release 32 asks for its airport", async () => {
  let compared = 0;
  let paid = 0;
  try {
    for (const [state, enter, full] of RUNS) {
      enter();
      for (const date of full ? DATES : [DATES[compared % 3]]) {
        for (const [i, base] of ROWS.entries()) {
          const row = onDate(base, date);
          const text = `${state} ${date} ${JSON.stringify(base)}`;
          const twin = twinOf(base);
          if (twin) {
            for (const pick of full && date === DATES[0] ? PICKS : [PICKS[(i + compared) % PICKS.length]]) {
              const [was, now] = [await ask(OLD, { ...onDate(twin, date), ...pick }, "options"), await ask(NEW, { ...row, ...pick }, "options")];
              assert.deepEqual([now.status, priceOf(L.cardsLater(now.answer))], [was.status, priceOf(L.cardsLater(was.answer, false))], text);
              const [paidWas, paidNow] = [await ask(OLD, { ...onDate(twin, date), ...pick }, "pay"), await ask(NEW, { ...row, ...pick }, "pay")];
              assert.deepEqual([paidNow.status, paidNow.answer.kind, paidNow.call.total, linesOf(paidNow.call)], [paidWas.status, paidWas.answer.kind, paidWas.call.total, linesOf(paidWas.call)], text);
              paid += 1;
            }
            assert.ok(vipOf((await ask(NEW, row, "options")).answer).total_cents > 0, text);
            compared += 1;
            continue;
          }
          const [was, now] = await twice({ ...row, ...PICKS[i % PICKS.length] }, "options");
          assert.equal(now.status, was.status, text);
          assert.deepEqual(strip(L.cardsLater(now.answer)), strip(L.cardsLater(was.answer, false)), text);
          if (row.trip_type === "one") assert.ok(vipOf(now.answer).total_cents > 0 && vipOf(now.answer).reason === "", `${text} vip ${JSON.stringify(vipOf(now.answer))}`);
          const picks = full && date === DATES[0] ? PICKS : [PICKS[(i + compared) % PICKS.length]];
          for (const pick of picks) {
            const [paidWas, paidNow] = await twice({ ...row, ...pick }, "pay");
            const pickText = `${text} pay ${JSON.stringify(pick)}`;
            const [ref, oldRef] = [refOf(paidNow), refOf(paidWas)];
            assert.deepEqual(mask([paidNow.status, strip(L.cardsLater(paidNow.answer))], ref), mask([paidWas.status, strip(L.cardsLater(paidWas.answer, false))], oldRef), pickText);
            assert.deepEqual(mask(stripeOf(paidNow.call), ref), mask(stripeOf(paidWas.call), oldRef), pickText);
            if (!paidNow.call) continue;
            paid += 1;
            assert.ok(Object.keys(metadataOf(paidNow.call)).length <= 50, pickText);
            const [oldSession, newSession] = [sessionOf(paidWas.call), sessionOf(paidNow.call)];
            assert.deepEqual(mask(lettersOf(MAIL, newSession).map((letter) => L.letterBefore(MAIL, letter, ref, SESSION)), ref), mask(lettersOf(OLD_MAIL, oldSession).map((letter) => L.letterBefore32(OLD_MAIL, letter, oldRef, SESSION)), oldRef), `${pickText} emails`);
            assert.deepEqual(mask(beside(MAIL, newSession), ref), mask(beside(OLD_MAIL, oldSession), oldRef), `${pickText} text and calendar`);
            if (paid % 40 === 0) assert.deepEqual(mask(sessionBare(L.sessionLater(await sessionAnswer(NEW, paidNow.call))), ref), mask(sessionBare(await sessionAnswer(OLD, paidWas.call)), oldRef), `${pickText} session`);
          }
          compared += 1;
        }
      }
    }
  } finally {
    offline();
  }
  assert.equal(compared, (3 * 3 + 20) * ROWS.length);
  assert.ok(paid >= compared, `${paid} payments compared`);
});

await test("V7 codes: a code for all six classes leaves the VIP at 35000 from Hoboken to JFK and 95261 to Philadelphia, and paying with it in the VIP answers \"This code is for Business SUV, Business Premium SUV, First Class, Executive Sedan, Electric Class and Luxury Sprinter only. Change the car to use it.\"", async () => {
  const words = "This code is for Business SUV, Business Premium SUV, First Class, Executive Sedan, Electric Class and Luxury Sprinter only. Change the car to use it.";
  assert.deepEqual(T.CODE_CLASSES, OLD_T.CODE_CLASSES);
  assert.equal(codeText("car", { classes: T.CODE_CLASSES }), words);
  Object.assign(process.env, { DISCOUNT_CODES: "on", BOOK_MOCK: "true", CODES_MOCK: JSON.stringify([{ code: "VIPALL10", kind: "percent", percent: 10 }]) });
  try {
    for (const [row, total] of [[ride(HOBOKEN, at("jfk")), 35000], [ride(FIFTH, PHILLY), 95261]]) {
      const fields = { ...onDate(row, DATES[0]), class: "vip", code: "VIPALL10" };
      const { answer } = await ask(NEW, fields, "options");
      assert.deepEqual([vipOf(answer).total_cents, vipOf(answer).code, answer.price.total_cents, answer.code_error && answer.code_error.reason], [total, undefined, total, "car"]);
      assert.equal(answer.code_error.text, words);
      const suv = answer.classes.find((item) => item.class === "suv");
      assert.deepEqual([suv.code, suv.total_cents < suv.regular_cents], ["VIPALL10", true]);
      const paid = await ask(NEW, fields, "pay");
      assert.deepEqual([paid.status, paid.answer.kind, paid.answer.code, paid.answer.reason, paid.answer.text, paid.call], [422, "invalid", "code", "car", words, null]);
    }
  } finally {
    for (const name of ["DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK"]) delete process.env[name];
  }
});

await test("V8 copy: VIP_NOTE, the labels of the six new keys, the trips lines, the /rates Westchester, Morristown, table foot, route and pair text, the three new and five changed offers, the /fleet sentence and the llms.txt lines are the exact words of the spec with no em dash, en dash, semicolon or 2026-2027", async () => {
  const page = readFileSync(new URL("../rates.html", import.meta.url), "utf8");
  const fleet = readFileSync(new URL("../fleet.html", import.meta.url), "utf8");
  const llms = readFileSync(new URL("../llms.txt", import.meta.url), "utf8");
  const trips = P.SECTIONS.find((section) => section.id === "trips");
  const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
  const id = (name) => plain(new RegExp(`<p class="prose" id="${name}">([^\\n]*)</p>`).exec(page)[1]);
  const hpn = /<table class="rate-table" id="airport-hpn">\n([\s\S]*?)\n<\/table>/.exec(page)[1];
  const part = (name) => new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(hpn)[1];
  const cells = (html) => [...html.matchAll(/<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/g)].map((cell) => plain(cell[2].replace(/<span class="fits-(?:yes|no)">[^<]*<\/span>/g, "")));
  const graph = [...page.matchAll(/<script type="application\/ld\+json">\n([^\n]*)\n<\/script>/g)].flatMap((found) => JSON.parse(found[1])["@graph"] || []);
  const offers = new Map(graph.find((node) => node["@type"] === "OfferCatalog").itemListElement.map((offer) => [offer.name, offer]));
  const area = "any address in New York City, Hoboken, Jersey City or Bayonne";
  const wanted = [
    [C.VIP_NOTE, "The latest model."],
    [VIP_ADDED.map((key) => P.keyLabel(key)).join("|"), "VIP First Class SUV, Morristown and New York City|VIP First Class SUV, trips by distance|VIP First Class SUV, Newark and JFK|VIP First Class SUV, Hudson County, NJ|VIP First Class SUV, Westfield, NJ|VIP First Class SUV, Boston"],
    [trips.line, "Executive Sedan, Business SUV, Business Premium SUV, VIP First Class SUV and First Class, trips by distance. Tolls and fees are in the price. Set the price for one trip. Every trip for that car goes up or down by the same percent."],
    [trips.more, "This also moves airport rides priced by distance. Your own airport prices stay."],
    [plain(part("caption")), "Westchester (HPN) to or from any address in New York City, one way."],
    [cells(part("thead")).join("|"), "Class|Price"],
    [[...part("tbody").matchAll(/<tr id="hpn-([a-z]+)" data-seats="(\d)">([\s\S]*?)<\/tr>/g)].map(([, cls, seats, row]) => [cls, seats, ...cells(row)].join(" ")).join("|"), "suv 6 Business SUV $290|premium 6 Business Premium SUV $325|vip 6 VIP First Class SUV $400|first 3 First Class $420|sedan 3 Executive Sedan $250|electric 3 Electric Class $350"],
    [cells(part("tfoot")).join("|"), "Tolls, airport fees and the service fee included. Sprinters show their total before you pay."],
    [id("airport-mmu"), `Morristown (MMU) to or from ${area}, one way: VIP First Class SUV $400, with tolls, airport fees and the service fee included. Other classes show their total before you pay.`],
    [/(The VIP First Class SUV has [^<]*?\.)/.exec(plain(page))[1], "The VIP First Class SUV has one flat price anywhere in New York City, Hoboken, Jersey City and Bayonne."],
    [offers.get("Airport transfer, Morristown, VIP First Class SUV").description, `Morristown Airport (MMU) to or from ${area}, one way, with tolls, airport fees and the service fee included.`],
    [offers.get("Airport transfer, Westchester, VIP First Class SUV").description, `Westchester Airport (HPN) to or from ${area}, one way, with tolls, airport fees and the service fee included.`],
    [plain(/(Airport rides from anywhere in New York City[^<]*)/.exec(fleet)[1]), "Airport rides from anywhere in New York City, Hoboken, Jersey City and Bayonne have a fixed price at each airport. Any other trip shows its total before you book."],
    [/\n(- VIP First Class SUV:[^\n]*)/.exec(llms)[1], "- VIP First Class SUV: 2026 or 2027 Cadillac Escalade ESV. Up to 6 passengers."],
    [/\n(- Morristown \(MMU\)[^\n]*)/.exec(llms)[1], "- Morristown (MMU) to or from Manhattan: VIP First Class SUV $400."],
    [/(Each price is to or from Times Square[^\n]*)/.exec(llms)[1], "Each price is to or from Times Square in Manhattan. Some classes cost the same from any Manhattan address, and the VIP First Class SUV from anywhere in New York City, Hoboken, Jersey City and Bayonne."],
  ];
  for (const [now, want] of wanted) {
    assert.equal(now, want);
    assert.doesNotMatch(now, /[—–;]/);
    assert.doesNotMatch(now, /2026\s*[-‐‑]\s*2027/);
  }
  assert.equal(part("tbody").split("<tr").length - 1, 6, "six rows, each with its own id");
  assert.equal(page.split('id="airport-hpn"').length - 1, 1);
  assert.deepEqual([offers.size, offers.get("Airport transfer, Morristown, VIP First Class SUV").price, offers.get("Airport transfer, Westchester, VIP First Class SUV").price], [61, "400", "400"]);
  assert.equal(offers.get("Fixed-price route, Newark Airport (EWR) to JFK, either direction, VIP First Class SUV").price, "457");
  assert.equal(offers.get("Fixed-price route, JFK, LaGuardia, Queens or Brooklyn and Jersey City, Hoboken, Bayonne, North Bergen or Union City, VIP First Class SUV").priceSpecification.maxPrice, "396");
  for (const text of ["Airport rides to and from Manhattan, or by the hour.", "for every Manhattan address, and we send a price for other addresses", "books online for airport rides to and from Manhattan", "We send a price for its other trips."]) for (const [name, body] of [["rates", page], ["fleet", fleet], ["llms", llms]]) assert.ok(!body.includes(text), `${name}: ${text}`);
});

const BASE_34 = `${baseTree("7db8d02")}/api`;
const WAS = await import(`${BASE_34}/book.mjs`);
const WAS_MAIL = await import(`${BASE_34}/_mail.mjs`);
const bare = (answer, checked) => {
  const out = Object.fromEntries(Object.entries(L.cardsLater(answer, checked)).filter(([key]) => !VOLATILE.includes(key)));
  return out;
};
const LOOP = [ride(MAN, at("jfk"), { stop1_text: FIFTH, ...ROUND }), ride(at("ewr"), MAN, { stop1_text: "200 Park Ave, New York, NY 10166", ...ROUND }), ride(BROOKLYN, at("hpn"), { stop1_text: FIFTH, ...ROUND }), ride(HOBOKEN, at("jfk"), { stop1_text: FIFTH, ...ROUND })];

await test("V9 against release 34, every trip of V6's grid under the factory book, version 91 and six random books: every class but the VIP answers its options, its payment, both emails, the text, the calendar and the confirmation as before to the byte, with release 36's step about the driver in both emails, and an FBO typed as a street address costs to the line what release 34 asks for its airport", async () => {
  let compared = 0;
  let paid = 0;
  try {
    for (const [state, enter] of RUNS.slice(0, 9)) {
      enter();
      for (const [i, base] of [...ROWS, ...LOOP].entries()) {
        const row = onDate(base, DATES[compared % 3]);
        const pick = PICKS[(i + compared) % PICKS.length];
        const text = `${state} ${JSON.stringify({ ...base, ...pick })}`;
        const twin = twinOf(row);
        if (twin) {
          const [was, now] = [await ask(WAS, { ...twin, ...pick }, "options"), await ask(NEW, { ...row, ...pick }, "options")];
          assert.deepEqual([now.status, priceOf(L.cardsLater(now.answer))], [was.status, priceOf(L.cardsLater(was.answer, false))], text);
          const [paidWas, paidNow] = [await ask(WAS, { ...twin, ...pick }, "pay"), await ask(NEW, { ...row, ...pick }, "pay")];
          assert.deepEqual([paidNow.call.total, linesOf(paidNow.call)], [paidWas.call.total, linesOf(paidWas.call)], text);
          compared += 1;
          paid += 1;
          continue;
        }
        const [was, now] = await pairAsk({ ...row, ...pick }, "options");
        assert.deepEqual([now.status, bare(now.answer)], [was.status, bare(was.answer, false)], text);
        const [paidWas, paidNow] = await pairAsk({ ...row, ...pick }, "pay");
        const [ref, oldRef] = [refOf(paidNow), refOf(paidWas)];
        assert.deepEqual(mask([paidNow.status, bare(paidNow.answer), stripeOf(paidNow.call)], ref), mask([paidWas.status, bare(paidWas.answer, false), stripeOf(paidWas.call)], oldRef), text);
        compared += 1;
        if (!paidNow.call) continue;
        paid += 1;
        const [session, oldSession] = [sessionOf(paidNow.call), sessionOf(paidWas.call)];
        assert.deepEqual([lettersOf(MAIL, oldSession), beside(MAIL, oldSession)], [lettersOf(WAS_MAIL, oldSession).map(L.stepLater), beside(WAS_MAIL, oldSession)], text);
        assert.deepEqual(beside(MAIL, session).slice(0, 1), beside(WAS_MAIL, session).slice(0, 1), text);
        if (paid % 10 === 0) assert.deepEqual(L.sessionLater(await sessionAnswer(NEW, paidWas.call)), await sessionAnswer(WAS, paidWas.call), text);
      }
    }
  } finally {
    offline();
  }
  assert.equal(compared, 9 * (ROWS.length + LOOP.length));
  assert.ok(paid > compared / 2, `${paid} of ${compared} paid`);
});

await test("V9 against release 34, the VIP: on every trip of V6's grid, also with a stop and a return, the total before a tip, each ride's total, the rest of the answer, of the Stripe request, of its metadata, of both emails, of the text and the calendar times stay as they were, only the split of the ride changes, no trip has a Tolls line or tolls_cents above 0, a flat airport ride says \"Tolls and airport fees are included.\", and a trip that had no tolls before is the same to the byte, with release 36's step about the driver in both emails, and an FBO typed as a street address has the total and the notes of its airport", async () => {
  let [flat, same, unpriced] = [0, 0, 0];
  try {
    for (const [state, enter] of RUNS.slice(0, 6)) {
      enter();
      for (const base of [...ROWS, ...LOOP].map((row) => (row.tip ? { ...row, tip: "custom", tip_amount: "40" } : row))) {
        const row = { ...onDate(base, DATES[(flat + same + unpriced) % 3]), class: "vip" };
        const text = `${state} ${JSON.stringify(base)}`;
        const twin = twinOf(row);
        if (twin) {
          const [was, now] = [await ask(WAS, twin, "options"), await ask(NEW, row, "options")];
          assert.deepEqual(priceOf(oneAnswer(L.cardsLater(now.answer))), priceOf(oneAnswer(L.cardsLater(was.answer, false))), text);
          assert.deepEqual([vipOf(now.answer).total_cents, (await ask(NEW, row, "pay")).call.total], [vipOf(was.answer).total_cents, (await ask(WAS, twin, "pay")).call.total], text);
          continue;
        }
        const [was, now] = await pairAsk(row, "options");
        assert.deepEqual([now.status, oneAnswer(bare(now.answer))], [was.status, oneAnswer(bare(was.answer, false))], text);
        if (!now.answer.price) {
          assert.deepEqual([bare(now.answer), row.trip_type], [bare(was.answer, false), "hour"], text);
          unpriced += 1;
          continue;
        }
        assert.ok(!now.answer.price.lines.some((item) => item.label === "Tolls"), text);
        const tolled = hasTolls(was.answer);
        const [paidWas, paidNow] = await pairAsk(row, "pay");
        const [ref, oldRef] = [refOf(paidNow), refOf(paidWas)];
        const [session, oldSession] = [sessionOf(paidNow.call), sessionOf(paidWas.call)];
        assert.deepEqual(mask(oneForm(stripeOf(paidNow.call)), ref), mask(oneForm(stripeOf(paidWas.call)), oldRef), text);
        assert.equal(paidNow.call.total, paidWas.call.total, text);
        if (row.return) assert.equal(...tipShares(metadataOf(paidNow.call)), text);
        assert.equal(metadataOf(paidNow.call).tolls_cents, "0", text);
        assert.deepEqual(mask(beside(MAIL, session), ref), mask(beside(WAS_MAIL, oldSession), oldRef), `${text} text and calendar`);
        const letters = lettersOf(MAIL, session).map(oneLetter);
        const before = lettersOf(WAS_MAIL, oldSession).map(L.stepLater).map(oneLetter);
        const [mine, its] = [mask(letters.map((letter) => L.letterBefore(MAIL, letter, ref, SESSION)), ref), mask(before.map((letter) => L.letterBefore(MAIL, letter, oldRef, SESSION)), oldRef)];
        assert.deepEqual(mine, its, `${text} emails`);
        assert.deepEqual([lettersOf(MAIL, oldSession), beside(MAIL, oldSession)], [lettersOf(WAS_MAIL, oldSession).map(L.stepLater), beside(WAS_MAIL, oldSession)], `${text} booked before the release`);
        const [seen, saw] = [await sessionAnswer(NEW, paidNow.call), await sessionAnswer(NEW, paidWas.call)];
        assert.deepEqual(L.sessionLater(saw), await sessionAnswer(WAS, paidWas.call), `${text} the confirmation of a ride booked before the release`);
        assert.deepEqual(seen.notes, now.answer.price.notes, text);
        assert.ok(!seen.lines.some((item) => item.label === "Tolls"), text);
        if (!tolled) {
          assert.deepEqual([bare(now.answer), mask(stripeOf(paidNow.call), ref)], [bare(was.answer, false), mask(stripeOf(paidWas.call), oldRef)], text);
          same += 1;
          continue;
        }
        flat += 1;
        assert.equal(now.answer.price.notes[0], C.NOTES.flatTolled, text);
        assert.ok(saw.lines.some((item) => item.label === "Tolls") && Number(metadataOf(paidWas.call).tolls_cents) > 0, text);
        const rides = now.answer.price.rides || [now.answer.price.lines.reduce((sum, item) => ({ cents: sum.cents + (["Fare", "Service fee"].includes(item.label) ? item.cents : 0), ...(item.label === "Fare" ? { fare: item.cents } : { fare: sum.fare }), tolls: 0 }), { cents: 0 })].map((item) => ({ ...item, fee: item.cents - item.fare }));
        const table = process.env.PRICES_LIVE === "on" ? P.tablesOf(P.fillBook(db.book)) : B.FACTORY;
        for (const item of rides) {
          const { fare, fee, tolls } = B.withTables(table, () => T.fixPrice({ tolls: 0 }, item.cents));
          assert.deepEqual([item.fare, item.fee, item.tolls], [fare, fee, tolls], text);
          if (table.FEE_PERCENT === B.FACTORY.FEE_PERCENT) assert.deepEqual([fare, fee, tolls], Object.values(vipSplit(item.cents)), text);
        }
      }
    }
  } finally {
    offline();
  }
  assert.ok(flat > 200 && same > 200 && unpriced < 40, `${flat} flat, ${same} by distance and ${unpriced} hours too few for a random book`);
});

await test("V9 the tip: 20% on a flat airport ride goes from 6022 to 6250 at JFK, LaGuardia and Teterboro, from 5848 to 6250 at Newark and from 6915 to 7143 at Westchester, every percent follows the fare, and no tip and a custom tip leave the total where it was", async () => {
  for (const [airport, was20, now20] of [["jfk", 6022, 6250], ["lga", 6022, 6250], ["teb", 6022, 6250], ["ewr", 5848, 6250], ["hpn", 6915, 7143]]) {
    const row = { ...onDate(ride(BROOKLYN, at(airport)), DATES[0]), class: "vip" };
    const [was, now] = await pairAsk(row, "options");
    assert.deepEqual([was.answer.price.tips_cents[20], now.answer.price.tips_cents[20]], [was20, now20], airport);
    const { fare } = vipSplit(VIP_AIRPORTS[airport]);
    assert.deepEqual(now.answer.price.tips_cents, Object.fromEntries([10, 15, 20, 25].map((rate) => [rate, Math.round((fare * rate) / 100)])), airport);
    assert.deepEqual([was.answer.price.total_cents, now.answer.price.total_cents], [VIP_AIRPORTS[airport], VIP_AIRPORTS[airport]], airport);
    const [customWas, customNow] = await pairAsk({ ...row, tip: "custom", tip_amount: "60" }, "pay");
    assert.deepEqual([customWas.call.total, customNow.call.total], [VIP_AIRPORTS[airport] + 6000, VIP_AIRPORTS[airport] + 6000], airport);
    const [paidWas, paidNow] = await pairAsk({ ...row, tip: "20" }, "pay");
    assert.deepEqual([paidWas.call.total, paidNow.call.total], [VIP_AIRPORTS[airport] + was20, VIP_AIRPORTS[airport] + now20], airport);
  }
});

await test("V9 Edit ride's price check of a VIP airport ride booked before this release: with no tip and with a custom tip the website's price is what he paid, and with a percent tip it is the new tip more, at most $5.03 a ride, 25% at Newark", async () => {
  const { websitePrice } = await import("../api/_edits.mjs");
  const { websitePrice: priceWas } = await import(`${BASE_34}/_edits.mjs`);
  let most = 0;
  for (const airport of AIRPORTS) for (const round of [{}, ROUND]) for (const tip of [{ tip: "0" }, { tip: "custom", tip_amount: "60" }, ...["10", "15", "20", "25"].map((rate) => ({ tip: rate }))]) {
    const text = `${airport} ${JSON.stringify({ ...round, ...tip })}`;
    const row = { ...onDate(ride(MAN, at(airport), round), DATES[0]), class: "vip", ...tip };
    const { call } = await ask(WAS, row, "pay");
    const session = sessionOf(call);
    const [was, now] = [await priceWas(session), await websitePrice(session)];
    const rides = round.return ? 2 : 1;
    const percent = Number(tip.tip) || 0;
    const more = Math.round((vipSplit(VIP_AIRPORTS[airport]).fare * rides * percent) / 100) - (percent ? Number(metadataOf(call).tip_cents) : 0);
    assert.deepEqual([was.cents, now.cents], [call.total, call.total + more], text);
    assert.equal(more > 0, percent > 0, text);
    most = Math.max(most, more / rides);
  }
  assert.ok(most > 500 && most <= 503, `${most} cents a ride`);
});

await test("V9 the calendar: a VIP round trip with a stop on the way out keeps the drive time for the ride out and the flat ride's own time for the return, from the states of return_ride, on this release and on a booking made before it", async () => {
  for (const base of LOOP.slice(0, 3)) {
    const row = { ...onDate(base, DATES[0]), class: "vip" };
    const [was, now] = await pairAsk(row, "pay");
    const minutes = (M, call) => M.bookingEvents(sessionOf(call)).map((event) => (Date.parse(event.end.dateTime) - Date.parse(event.start.dateTime)) / 60000);
    const drive = Number(metadataOf(now.call).minutes);
    assert.equal(metadataOf(now.call).return_ride.slice(-2), "tf", JSON.stringify(base));
    assert.ok(drive > 0 && drive !== 60, String(drive));
    assert.deepEqual([minutes(MAIL, now.call), minutes(MAIL, was.call), minutes(WAS_MAIL, was.call)], [[drive, 60], [drive, 60], [drive, 60]], JSON.stringify(base));
    for (const call of [now.call, was.call]) {
      const { summary } = await sessionAnswer(NEW, call);
      assert.ok(summary.endsWith((await sessionAnswer(WAS, was.call)).summary.split(". ").slice(-1)[0]), summary);
    }
  }
});

console.log(failures ? `\n${failures} failed` : "\nVIP everywhere: all passed");
process.exit(failures ? 1 : 0);
