import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { VIP_AIRPORTS, VIP_CARD, VIP_PAIR, VIP_ROUTES, VIP_TOLLS, vipCard, vipLines } from "./vip-lib.mjs";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const DB = "http://127.0.0.1:54399";
const SUPABASE = { SUPABASE_URL: DB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_vipsuvVipsuvVipsuv0001", SUPABASE_SECRET_KEY: "sb_secret_testvipsuvVipsuvVipsuv0001" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "vipsuv-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "vipsuv-ticket-secret-0123456789abcdef", ...SUPABASE });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK"]) delete process.env[name];

const BASE = `${baseTree("3a6ea5b")}/api`;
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
    return new Response(JSON.stringify({ id: "cs_test_v1I2p3S4u5V6w7X8y9Z0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_v1I2p3S4u5V6w7X8y9Z0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const R = await import("../api/_rates.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const C = await import("../api/_copy.mjs");
const B = await import("../api/_book.mjs");
const NEW = await import("../api/book.mjs");
const MAIL = await import("../api/_mail.mjs");
const { codeText } = await import("../api/_codes.mjs");
const { localById } = await import("../api/_places.mjs");
const { POST: placesPost } = await import("../api/places.mjs");
const { placeProof } = await import("../api/_ticket.mjs");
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
async function ask(M, fields, action, nonce = `nonce-vipsuv-${String(++nonces).padStart(10, "0")}`) {
  asked += 1;
  if (asked % 1000 === 0) shift += 61000;
  const ip = asked;
  const body = { passengers: "2", time: "10:00", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action, nonce };
  const before = sent.length;
  const res = await M.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.${(ip >> 16) & 255}.${(ip >> 8) & 255}.${ip & 255}` }, body: JSON.stringify(body) }));
  return { status: res.status, answer: await res.json(), call: sent.length > before ? sent[before] : null };
}
const twice = async (fields, action) => {
  const nonce = `nonce-vipsuv-${String(++nonces).padStart(10, "0")}`;
  return [await ask(OLD, fields, action, nonce), await ask(NEW, fields, action, nonce)];
};
const vipOf = (answer) => (answer.classes || []).find((item) => item.class === "vip");
const line = (call, i, part) => call.form.get(`line_items[${i}][price_data]${part === "name" ? "[product_data][name]" : "[unit_amount]"}`);
const lines = (call) => {
  const out = [];
  for (let i = 0; call.form.has(`line_items[${i}][quantity]`); i++) out.push([line(call, i, "name"), Number(line(call, i, "amount"))]);
  return out;
};
const metadataOf = (call) => Object.fromEntries([...call.form].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
const description = (call) => call.form.get("line_items[0][price_data][product_data][description]");
const MAIL_SETTINGS = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };
const sessionOf = (call) => {
  const metadata = metadataOf(call);
  return { id: "cs_test_vipsuvSessionCompare0001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: call.total, currency: "usd", livemode: false, created: 1797800000, payment_intent: "pi_test_vipsuvcompare0001", client_reference_id: metadata.ref, customer_details: { email: metadata.email, name: metadata.name, phone: null }, metadata };
};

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

const SUV_LUGGAGE = [{ large: 3, medium: 0, small: 2 }, { large: 2, medium: 1, small: 2 }, { large: 2, medium: 2, small: 0 }, { large: 1, medium: 3, small: 1 }, { large: 0, medium: 4, small: 2 }, { large: 0, medium: 0, small: 6 }];
const ENTRIES = {
  LUGGAGE_FITS: SUV_LUGGAGE,
  CLASSES: { name: "VIP First Class SUV", seats: 6, bags: "3 large plus 2 small bags" },
  VEHICLES: { cls: "vip", model: "2026 or 2027 Cadillac Escalade ESV", hourly: 15000 },
  CLASS_DEFAULT_VEHICLE: "vip",
  AIRPORT_TOTALS: { jfk: 35000, lga: 35000, ewr: 35000, teb: 35000, hpn: 40000 },
  AIRPORT_FARES: { jfk: 31250, lga: 31250, ewr: 31250, teb: 31250, hpn: 35714 },
  CHILD_SEAT_LIMITS: { seats: 3, adults: 1, oneAdult: 2, byPassengers: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 0 } },
  WAIT_CENTS_PER_MINUTE: 180,
  NOTICE_MINUTES: 30,
  TOLL_CLASS: "1",
};
const TEN = Object.keys(ENTRIES);
const CARD_EXPORTS = ["AIRFIELDS", "CARD_RATES", "FIELD_TOTALS", "FLAT_TOWNS"];
const drop = (table) => Object.fromEntries(Object.entries(table).filter(([key]) => key !== "vip"));
const eachDrop = (table) => Object.fromEntries(Object.entries(table).map(([key, row]) => {
  assert.ok(Object.hasOwn(row, "vip"), key);
  return [key, drop(row)];
}));

await test("Order and constants: the VIP First Class SUV is class vip, third after the Business Premium SUV in CLASSES and in RATE_KEYS, DRIVEN_KEYS is RATE_KEYS without it, each of its ten entries, its Newark and JFK price and its three route prices are exact and sit right after premium, its card is $276.00 with $5.12 and $8.67 a mile, and it is in no distance, all-in, True North, Canada, price limit, code or Westchester table", () => {
  assert.deepEqual(Object.keys(R.CLASSES), ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"]);
  assert.deepEqual(T.RATE_KEYS.slice(0, 3), ["suv", "premium", "vip"]);
  assert.deepEqual(T.DRIVEN_KEYS, T.RATE_KEYS.filter((key) => key !== "vip"));
  assert.deepEqual(R.CARD_RATES, { vip: VIP_CARD });
  const priced = { "AIRPORT_PAIRS ewr-jfk": [R.AIRPORT_PAIRS["ewr-jfk"], VIP_PAIR], ...Object.fromEntries(Object.entries(R.ROUTE_CAPS).map(([route, rule]) => [`ROUTE_CAPS ${route}`, [rule.totals, VIP_ROUTES[route]]])) };
  assert.equal(Object.keys(priced).length, 4);
  for (const [name, table, want] of [...TEN.map((item) => [item, R[item], ENTRIES[item]]), ...Object.entries(priced).map(([item, [totals, cents]]) => [item, totals, cents])]) {
    assert.deepEqual(table.vip, want, name);
    const keys = Object.keys(table);
    assert.equal(keys.indexOf("vip"), keys.indexOf("premium") + 1, `${name} has vip right after premium`);
  }
  assert.equal(R.MIN_NOTICE_MINUTES, 30);
  const untouched = { ALL_IN_RATES: R.ALL_IN_RATES, FLAT_KEEP: R.FLAT_KEEP, OWNER_FLATS: R.OWNER_FLATS, TRUE_NORTH_HOURLY: R.TRUE_NORTH_HOURLY, TRUE_NORTH_AIRPORTS: R.TRUE_NORTH_AIRPORTS, DISTANCE_RATES: R.DISTANCE_RATES, LONG_RATES: R.LONG_RATES, PRICE_LIMITS: R.PRICE_LIMITS, ...Object.fromEntries(Object.entries(R.TRUE_NORTH_CAPS).map(([cap, rule]) => [`TRUE_NORTH_CAPS ${cap}`, rule.totals])) };
  for (const [name, table] of Object.entries(untouched)) assert.equal(Object.hasOwn(table, "vip"), false, name);
  for (const [name, list] of Object.entries({ CANADA_SWAP_CLASSES: R.CANADA_SWAP_CLASSES, CODE_CLASSES: T.CODE_CLASSES, HPN_RATES: P.HPN_RATES })) assert.equal(list.includes("vip"), false, name);
});

await test("Order and constants: tollsAt gives 0 at all five airports, priceLeg splits each airport price into its fare and fee alone, $350 and $400 at Westchester, fixPrice gives the same fares back so tablesOf keeps them, and 3 hours cost 45000 plus 5400", () => {
  assert.deepEqual(AIRPORTS.map((airport) => T.tollsAt("vip", airport)), [0, 0, 0, 0, 0]);
  assert.deepEqual(T.priceLeg("vip", "jfk"), { fare: 31250, fee: 3750, tolls: 0, total: 35000 });
  assert.deepEqual(T.priceLeg("vip", "ewr"), { fare: 31250, fee: 3750, tolls: 0, total: 35000 });
  assert.deepEqual(T.priceLeg("vip", "hpn"), { fare: 35714, fee: 4286, tolls: 0, total: 40000 });
  for (const airport of AIRPORTS) assert.equal(T.fixPrice({ tolls: T.tollsAt("vip", airport) }, VIP_AIRPORTS[airport]).fare, R.AIRPORT_FARES.vip[airport], airport);
  assert.deepEqual(P.tablesOf(P.FACTORY_BOOK).AIRPORT_FARES.vip, R.AIRPORT_FARES.vip);
  assert.deepEqual(T.hourlyPrice("vip", 3), { fare: 45000, fee: 5400 });
  assert.deepEqual([4, 12].map((hours) => T.hourlyPrice("vip", hours)), [{ fare: 60000, fee: 7200 }, { fare: 180000, fee: 21600 }]);
});

async function loadWith(edit) {
  const dir = mkdtempSync(join(tmpdir(), "vip-suv-"));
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

await test("the start-up checks load the VIP as it is and stop every API function on a card class with a town in no state, no towns, an airport missing, no route cap, a distance card and no Newark and JFK price", async () => {
  assert.equal(await loadWith((text) => `${text}\n`), "loaded");
  const towns = 'export const FLAT_TOWNS = { vip: { state: "NJ", stateName: "New Jersey", towns: ["Hoboken", "Jersey City", "Bayonne"], zips: ["07002", "07030", ...JERSEY_CITY_ZIPS] } };';
  assert.equal(await loadWith((text) => text.replace(towns, () => towns.replace('state: "NJ"', 'state: ""'))), "card-config");
  assert.equal(await loadWith((text) => text.replace(towns, () => 'export const FLAT_TOWNS = { vip: { state: "NJ", stateName: "New Jersey", towns: [], zips: [] } };')), "card-config");
  assert.equal(await loadWith((text) => text.replace("vip: { jfk: 35000, lga: 35000, ewr: 35000, teb: 35000, hpn: 40000 }", "vip: { jfk: 35000, lga: 35000, ewr: 35000, teb: 35000 }").replace("vip: { jfk: 31250, lga: 31250, ewr: 31250, teb: 31250, hpn: 35714 }", "vip: { jfk: 31250, lga: 31250, ewr: 31250, teb: 31250 }")), "card-config");
  assert.equal(await loadWith((text) => text.replace("premium: 27450, vip: 43300,", "premium: 27450,")), "card-config");
  assert.equal(await loadWith((text) => text.replace("  premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },\n", "  premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },\n  vip: { base: 9500, mile: 475, minute: 80, minimum: 9500 },\n")), "card-config");
  assert.equal(await loadWith((text) => text.replace("premium: 29000, vip: 45700,", "premium: 29000,")), "card-config");
});

await test("Nothing else moved: every _rates.mjs export deep equals the frozen base except the ten tables and the pair and route tables, each equal to the base once its vip entry is gone and in the same order, the four card tables are the only new exports, _copy.mjs gains only VIP_NOTE and, from releases 31, 35 and 36, TRACKING, TEXTS and the lines of release31-lib, the factory tables gain only the VIP's fares, totals, vehicle, waiting rate, card, pair, routes and Morristown price, and RATE_KEYS and CODE_CLASSES keep the base's old classes", () => {
  assert.deepEqual(Object.keys(R).filter((name) => !Object.hasOwn(OLD_R, name)).sort(), CARD_EXPORTS);
  assert.deepEqual(Object.keys(OLD_R).filter((name) => !Object.hasOwn(R, name)), []);
  for (const name of Object.keys(OLD_R)) {
    if (typeof OLD_R[name] === "function") assert.equal(String(R[name]), String(OLD_R[name]), name);
    else if (TEN.includes(name)) {
      assert.deepEqual(drop(R[name]), name === "LUGGAGE_FITS" ? { ...OLD_R[name], "sprinter-luxury-jet": [{ large: 3, medium: 0, small: 0 }], ...Object.fromEntries(["sprinter-limo-10", "sprinter-limo", "sprinter-white-limo"].map((key) => [key, [{ large: 4, medium: 0, small: 0 }]])) } : OLD_R[name], name);
      assert.deepEqual(Object.keys(drop(R[name])), Object.keys(OLD_R[name]), name);
    } else if (name === "AIRPORT_PAIRS") assert.equal(JSON.stringify(Object.fromEntries(Object.entries(R[name]).map(([pair, totals]) => [pair, drop(totals)]))), JSON.stringify(OLD_R[name]), name);
    else if (name === "ROUTE_CAPS") assert.equal(JSON.stringify(Object.fromEntries(Object.entries(R[name]).map(([route, rule]) => [route, { ...rule, totals: drop(rule.totals) }]))), JSON.stringify(OLD_R[name]), name);
    else assert.deepEqual(R[name], OLD_R[name], name);
  }
  for (const name of ["CARD_RATES", "FIELD_TOTALS", "FLAT_TOWNS"]) assert.deepEqual(drop(R[name]), {}, name);
  assert.deepEqual(Object.keys(C).filter((name) => !Object.hasOwn(OLD_C, name)), ["TEXTS", "TRACKING", "VIP_NOTE"]);
  assert.deepEqual(Object.keys(OLD_C).filter((name) => !Object.hasOwn(C, name)), []);
  const before = L.copyBefore(C);
  assert.equal(before.release31, undefined, JSON.stringify(before.release31));
  for (const name of Object.keys(OLD_C)) {
    if (typeof OLD_C[name] === "function") assert.equal(String(C[name]), String(OLD_C[name]), name);
    else assert.deepEqual(before[name], OLD_C[name], name);
  }
  const factory = structuredClone(B.FACTORY);
  for (const name of ["AIRPORT_TOTALS", "AIRPORT_FARES", "VEHICLES", "WAIT"]) {
    assert.ok(Object.hasOwn(factory[name], "vip"), name);
    delete factory[name].vip;
  }
  for (const totals of [factory.CARD_RATES, factory.FIELD_TOTALS, factory.AIRPORT_PAIRS["ewr-jfk"], ...Object.values(factory.ROUTE_CAPS).map((rule) => rule.totals)]) {
    assert.ok(Object.hasOwn(totals, "vip"));
    delete totals.vip;
  }
  assert.deepEqual([factory.CARD_RATES, factory.FIELD_TOTALS], [{}, {}]);
  delete factory.CARD_RATES;
  delete factory.FIELD_TOTALS;
  assert.deepEqual(factory, structuredClone(OLD_B.FACTORY));
  assert.deepEqual(T.RATE_KEYS.filter((key) => key !== "vip"), OLD_T.RATE_KEYS);
  assert.deepEqual(T.DRIVEN_KEYS, OLD_T.RATE_KEYS);
  assert.deepEqual(T.CODE_CLASSES, OLD_T.CODE_CLASSES);
  assert.deepEqual(eachDrop(P.FACTORY_EXAMPLES), OLD_P.FACTORY_EXAMPLES);
  assert.deepEqual(P.WAIT_CLASSES, OLD_P.WAIT_CLASSES);
});

await test("Nothing else moved: the Times Square figures of every old class and Sprinter, hourly rate, lowest fare and example trip equal the base's under the factory tables and under the owner's latest book on each day, and the VIP's figures are its four $350 totals, $400 at Westchester and Morristown, $504 for 3 hours and its own example trips", async () => {
  const owner = OLD_P.fillBook(JSON.parse(readFileSync(new URL("./fixtures/live-book-113.json", import.meta.url), "utf8")).book);
  for (const [name, oldTable, newTable] of [["factory", OLD_B.FACTORY, B.FACTORY], ["owner", OLD_P.tablesOf(owner), P.tablesOf(P.fillBook(owner))]]) {
    for (const date of DATES) {
      const now = await P.timesSquare(newTable, date);
      assert.deepEqual(now.nyc.vip, { ...ENTRIES.AIRPORT_TOTALS, mmu: 40000 }, `${name} ${date}`);
      assert.deepEqual(now.hour.vip, { rate: 15000, hours: 3, fare: 45000, fee: 5400, total: 50400 }, `${name} ${date}`);
      assert.deepEqual({ ...now, nyc: drop(now.nyc), hour: drop(now.hour) }, await OLD_P.timesSquare(oldTable, date), `${name} ${date}`);
      const examples = await P.exampleFigures(newTable, date);
      assert.deepEqual(eachDrop(examples), await OLD_P.exampleFigures(oldTable, date), `${name} ${date}`);
      assert.deepEqual(Object.fromEntries(Object.entries(examples).map(([id, row]) => [id, row.vip.total])), { philadelphia: 94741, albany: 142426, boston: 157800, washington: 207451, "brooklyn-jfk": 35000, "ewr-jfk": 45700, "east-hampton": 119230 }, `${name} ${date}`);
      assert.deepEqual(await P.boroughFigures(newTable, date), await OLD_P.boroughFigures(oldTable, date), `${name} ${date}`);
      assert.deepEqual(await P.hpnFigures(newTable, date), await OLD_P.hpnFigures(oldTable, date), `${name} ${date}`);
    }
  }
});

await test("Online prices: on 2026-12-23 through POST of api/book.mjs with the Google mock, Times Square to each of the five airports and back is 35000 in the VIP, 40000 at Westchester, with no reason and a round trip is twice that, a JFK payment sends Fare 31250 and Service fee 3750 and no Tolls line with class vip and no vehicle, described from \"From JFK, VIP First Class SUV.\" to \"Extra waiting is $1.80 a minute.\" with no busy, Canada or Sprinter line, and Newark sends the same two", async () => {
  const [date] = DATES;
  for (const airport of AIRPORTS) {
    for (const row of [toAirport(MAN, airport), fromAirport(airport, MAN), { ...toAirport(MAN, airport), return: "1", return_time: "18:00" }]) {
      const { answer } = await ask(NEW, { ...onDate(row, date), class: "vip" }, "options");
      const legs = row.return ? 2 : 1;
      assert.deepEqual([answer.kind, answer.reason, answer.pay, vipOf(answer).total_cents, vipOf(answer).reason, answer.price.total_cents], ["options", "", true, VIP_AIRPORTS[airport] * legs, "", VIP_AIRPORTS[airport] * legs], `${airport} ${JSON.stringify(row)}`);
      assert.deepEqual(answer.price.lines, [{ label: "Fare", cents: R.AIRPORT_FARES.vip[airport] * legs }, { label: "Service fee", cents: (VIP_AIRPORTS[airport] - R.AIRPORT_FARES.vip[airport]) * legs }], airport);
      assert.deepEqual(answer.price.notes, [C.NOTES.flatTolled, C.POLICY.later.airport], airport);
    }
  }
  for (const [airport, fare, fee] of [["jfk", 31250, 3750], ["ewr", 31250, 3750]]) {
    const { answer, call } = await ask(NEW, { ...onDate(fromAirport(airport, MAN), date), class: "vip" }, "pay");
    assert.equal(answer.kind, "pay", airport);
    assert.deepEqual(lines(call), [["Fare", fare], ["Service fee", fee]], airport);
    assert.equal(call.total, 35000, airport);
    const meta = metadataOf(call);
    assert.deepEqual([meta.class, meta.vehicle || "", meta.total_cents, meta.tolls_cents], ["vip", "", "35000", "0"], airport);
    assert.ok(description(call).startsWith(`From ${airport === "jfk" ? "JFK" : "Newark Liberty (EWR)"}, VIP First Class SUV.`), description(call));
    assert.ok(description(call).endsWith("Extra waiting is $1.80 a minute."), description(call));
    const submit = call.form.get("custom_text[submit][message]");
    for (const note of [C.FIRST_BUSY, C.CANADA_SWAP, ...Object.values(C.SPRINTER_NOTES)]) assert.ok(!submit.includes(note) && !description(call).includes(note), note);
    const link = MAIL.rideBackLink(sessionOf(call));
    assert.ok(link.startsWith(`${MAIL.BOOK_URL}?pickup=`) && link.endsWith("&passengers=2&class=vip&trip-type=one"), link);
    assert.equal(L.linkLater(OLD_MAIL.rideBackLink(sessionOf(call))), link.replace("&class=vip", ""));
  }
});

await test("Online prices: Brooklyn 11201, Long Island City 11101, Bronx 10451 and Staten Island 10301 to JFK, Manhattan to Brooklyn, JFK to Greenwich, Westchester to White Plains, Newark to JFK, JFK to Manhattan with a stop and Islip to Manhattan, which gave the VIP no total until release 33, now have their exact price, lines and basis of a paid trip with no reason, and paying opens checkout at that total, while the other classes keep a price", async () => {
  const [date] = DATES;
  const stopLine = [{ label: "Extra stop", cents: 2000 }];
  const rows = [
    ...BOROUGH_TEXTS.map((text) => [toAirport(text, "jfk"), 35000, vipLines(35000, VIP_TOLLS.jfk)]),
    [{ trip_type: "one", from_text: MAN, to_text: "100 Court St, Brooklyn, NY 11201" }, 35178, vipLines(35178)],
    [fromAirport("jfk", "10 Elm St, Greenwich, CT 06830"), 35178, vipLines(35178)],
    [fromAirport("hpn", "100 Main St, White Plains, NY 10601"), 40000, vipLines(40000)],
    [{ ...fromAirport("ewr", nameOf("jfk")), to_id: "jfk" }, 45700, vipLines(45700)],
    [{ ...fromAirport("jfk", MAN), stop1_text: STOP }, 37178, [...vipLines(35178), ...stopLine]],
    [fromAirport("isp", MAN), 35178, vipLines(35178)],
  ];
  assert.equal(rows.length, 10);
  for (const [row, total, want] of rows) {
    const { answer } = await ask(NEW, { ...onDate(row, date), class: "vip" }, "options");
    assert.deepEqual([answer.kind, answer.reason, answer.pay, vipOf(answer).total_cents, vipOf(answer).reason, answer.price.lines], ["options", "", true, total, "", want], JSON.stringify(row));
    assert.ok(answer.classes.filter((item) => item.class !== "vip" && item.total_cents > 0).length >= 4, JSON.stringify(row));
    const paid = await ask(NEW, { ...onDate(row, date), class: "vip" }, "pay");
    assert.deepEqual([paid.answer.kind, paid.call.total, lines(paid.call), metadataOf(paid.call).class], ["pay", total, want.map((item) => [item.label, item.cents]), "vip"], JSON.stringify(row));
  }
  assert.equal(vipCard(168, ["NY", "NY"]), 35178);
});

await test("Online prices: by the hour the VIP is 50400, 67200 and 201600 for 3, 4 and 12 hours, pays as vehicle vip with \"By the hour, 2026 or 2027 Cadillac Escalade ESV (VIP First Class SUV), 3 hours\", and 2 hours is not bookable online", async () => {
  const [date] = DATES;
  for (const [hours, total] of [[3, 50400], [4, 67200], [12, 201600]]) {
    const row = { trip_type: "hour", from_text: MAN, hours: String(hours), class: "vip", date };
    const { answer } = await ask(NEW, row, "options");
    assert.deepEqual([answer.kind, answer.reason, answer.pay, vipOf(answer).total_cents, answer.price.total_cents, answer.selected.vehicle], ["options", "", true, total, total, "vip"], String(hours));
    const paid = await ask(NEW, row, "pay");
    assert.equal(paid.answer.kind, "pay");
    assert.deepEqual(lines(paid.call), [[`Fare, ${hours} hours`, 15000 * hours], ["Service fee", total - 15000 * hours]]);
    const meta = metadataOf(paid.call);
    assert.deepEqual([meta.class, meta.vehicle, meta.hours, meta.total_cents], ["vip", "vip", String(hours), String(total)]);
    assert.ok(description(paid.call).startsWith(`By the hour, 2026 or 2027 Cadillac Escalade ESV (VIP First Class SUV), ${hours} hours.`), description(paid.call));
  }
  const { answer } = await ask(NEW, { trip_type: "hour", from_text: MAN, hours: "2", class: "vip", date }, "options");
  assert.equal(answer.reason, "hours-range");
});

await test("Online prices: 7 passengers give seats, 4 large bags too-many-bags, 1 adult with 3 child seats one-adult and 6 passengers with a child seat child-seats, as in the Business Premium SUV, and a pickup 31 minutes ahead is priced with no notice reason", async () => {
  const [date] = DATES;
  const row = { ...onDate(toAirport(MAN, "jfk"), date), class: "vip" };
  for (const [extra, reason] of [[{ passengers: "7" }, "seats"], [{ large_bags: "4" }, "too-many-bags"], [{ passengers: "4", toddler_seats: "2", infant_seats: "1" }, "one-adult"], [{ passengers: "6", booster_seats: "1" }, "child-seats"]]) {
    const { answer } = await ask(NEW, { ...row, ...extra }, "options");
    assert.deepEqual([vipOf(answer).reason, vipOf(answer).total_cents], [reason, null], JSON.stringify(extra));
    assert.equal(answer.classes.find((item) => item.class === "premium").reason, reason, JSON.stringify(extra));
  }
  const soon = new Date(realNow() + 31.5 * 60000);
  const part = (options) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", ...options }).format(soon);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(soon);
  const { answer } = await ask(NEW, { ...toAirport(MAN, "jfk"), class: "vip", date: part({ year: "numeric", month: "2-digit", day: "2-digit" }), time }, "options");
  assert.deepEqual([answer.reason, answer.hold, vipOf(answer).total_cents, vipOf(answer).reason], ["", "", 35000, ""], time);
  assert.equal(T.noticeReason({ date: part({ year: "numeric", month: "2-digit", day: "2-digit" }), time }, "vip", new Date(realNow())), "");
});

const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const PICKS = [...["suv", "premium", "first", "sedan", "electric"].map((cls) => ({ class: cls })), ...SPRINTERS.map((vehicle) => ({ class: "sprinter", sprinter: vehicle }))];
const PLAIN = [
  ...AIRPORTS.flatMap((airport) => [toAirport(MAN, airport), fromAirport(airport, MAN)]),
  ...AIRPORTS.flatMap((airport) => BOROUGH_TEXTS.map((text) => toAirport(text, airport))),
  { ...fromAirport("ewr", nameOf("jfk")), to_id: "jfk" },
  ...["Philadelphia, PA 19103", "Boston, MA 02116", "East Hampton, NY 11937", "10 Elm St, Greenwich, CT 06830", "100 Court St, Brooklyn, NY 11201"].map((to_text) => ({ trip_type: "one", from_text: MAN, to_text })),
  { ...toAirport(MAN, "jfk"), stop1_text: STOP },
  { ...toAirport(MAN, "lga"), return: "1", return_time: "18:00" },
  { trip_type: "one", from_text: "100 Court St, Brooklyn, NY 11201", to_text: "Philadelphia, PA 19103", return: "1", return_time: "18:00" },
  ...["3", "5", "12"].flatMap((hours) => [{ trip_type: "hour", from_text: MAN, hours }, { trip_type: "hour", from_text: HOBOKEN, from_ticket: HOBOKEN_TICKET, hours }]),
];
const EXTRAS = { tip: "15", toddler_seats: "1", small_dogs: "1", large_bags: "2" };
const ROWS = [...PLAIN, ...PLAIN.filter((row) => row.to_id || row.from_id || row.trip_type === "hour").map((row) => ({ ...row, ...EXTRAS, ...(row.from_id && { meet: "1", flight: "DL 401" }) }))];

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
const RANDOM = Array.from({ length: 20 }, (_, i) => randomBook(7300 + i));
let version = 0;
const live = (book) => () => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version: (version += 1), book });
  shift += 31000;
};
const STATES = [
  ["the factory book with prices not live", () => delete process.env.PRICES_LIVE, OLD_P.FACTORY_BOOK, true],
  ["the factory book from the database", live(OLD_P.FACTORY_BOOK), OLD_P.FACTORY_BOOK, true],
  ["the owner's latest book from the database", live(OWNER), OWNER, true],
  ...RANDOM.map((book, i) => [`random book ${i + 1} from the database`, live(book), book, false]),
];

const VOLATILE = ["earliest", "sprinter_from", "route"];
const strip = (answer) => {
  const out = Object.fromEntries(Object.entries(answer).filter(([key]) => !VOLATILE.includes(key)));
  if (Array.isArray(out.classes)) out.classes = out.classes.filter((item) => item.class !== "vip");
  return out;
};
const stripeOf = (call) => (call ? [...call.form].filter(([key]) => key !== "expires_at") : null);
const refOf = (result) => (result.answer.kind === "pay" ? result.answer.ref : "");
const mask = (value, ref) => (ref ? JSON.parse(JSON.stringify(value).replace(new RegExp(`(?<!\\d)${ref}(?!\\d)`, "g"), "REF")) : value);
const cash = (cents) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const seatsBooked = (letter, meta) => {
  if (!meta.return_date) return letter;
  const fix = (body) => body.replace(/Child seats \((\d+) x \$([\d,]+\.\d{2})\)/g, (all, n, price) => `Child seats (${n} x ${cash(Math.round(Number(price.replace(/,/g, "")) * 100) / 2)}, both rides)`);
  return { ...letter, text: fix(letter.text), html: fix(letter.html) };
};
const mails = (M, session) => [M.bookingLetters(session, MAIL_SETTINGS, 1796000000000).map(({ kind, subject, text, html, to }) => ({ kind, subject, text, html, to })), M.bookingText(session), M.bookingEvents(session), M.rideBackLink(session)];
const vipWanted = (row, book, answer) => {
  if (answer.kind === "quote") return [null, answer.reason];
  const extras = Number(row.toddler_seats || 0) * book["extra.seat"] * (row.return ? 2 : 1) + Number(row.small_dogs || 0) * book["extra.dog-small"];
  if (row.trip_type === "hour") {
    if (Number(row.hours) < book["hours.car"]) return [null, "min-hours"];
    const fare = 15000 * Number(row.hours);
    return [fare + R.percentCents(fare, String(book["rule.fee"] / 100)) + extras, ""];
  }
  const airports = [row.from_id, row.to_id].filter((id) => AIRPORTS.includes(id));
  const city = [row.from_text, row.to_text].some((text) => [MAN, ...BOROUGH_TEXTS].includes(text));
  if (airports.length === 1 && city && !row.stop1_text) return [VIP_AIRPORTS[airports[0]] * (row.return ? 2 : 1) + extras, ""];
  if (airports.length === 2) return [VIP_PAIR + extras, ""];
  const far = [["PA 19", "PA"], ["MA 02", "MA"], ["CT 06", "CT"]].find(([part]) => row.to_text.includes(part));
  const card = vipCard(168, ["NY", far ? far[1] : "NY"], { factor: row.to_text.includes("East Hampton") ? book["rule.hamptons"] / 100000 : 1 });
  return [card * (row.return ? 2 : 1) + (row.stop1_text ? book["extra.stop"] : 0) + extras, ""];
};

await test("Every existing total stays the same: on 2026-12-23, 2027-01-15 and 2027-06-01, under the factory book without and with live prices, the owner's latest book and 20 random valid 217 key books from a database mock, for Times Square and each airport both ways, the four borough samples to each airport, Newark to JFK, Philadelphia, Boston, East Hampton, Greenwich, Manhattan to Brooklyn, a stop, round trips and 3, 5 and 12 hours from Manhattan and Hoboken, plain and with extras, the options answer without its vip entry equals the base, the VIP's own entry is its airport price a leg from all five boroughs, its Newark and JFK price, its card's price by distance or its hourly price, and a payment in each old class and each Sprinter sends the same Stripe parameters, metadata and emails", async () => {
  let compared = 0;
  let paid = 0;
  try {
    for (const [state, enter, book, full] of STATES) {
      enter();
      for (const date of DATES) {
        for (const [i, base] of ROWS.entries()) {
          const row = onDate(base, date);
          const label = `${state} ${date} ${JSON.stringify(base)}`;
          const [was, now] = await twice({ ...row, ...PICKS[i % PICKS.length] }, "options");
          assert.equal(now.status, was.status, label);
          assert.deepEqual(strip(L.answerLater(now.answer, Boolean(row.return))), strip(was.answer), label);
          if (now.answer.classes) {
            const vip = vipOf(now.answer);
            assert.deepEqual([vip.total_cents, vip.reason, now.answer.classes.indexOf(vip)], [...vipWanted(row, book, now.answer), 2], `${label} vip`);
          }
          for (const pick of full ? PICKS : [PICKS[(i + compared) % PICKS.length]]) {
            const [paidWas, paidNow] = await twice({ ...row, ...pick }, "pay");
            const [was, now] = [refOf(paidWas), refOf(paidNow)];
            assert.deepEqual(mask([paidNow.status, strip(L.answerLater(paidNow.answer, Boolean(row.return)))], now), mask([paidWas.status, strip(paidWas.answer)], was), `${label} pay ${JSON.stringify(pick)}`);
            assert.deepEqual(mask(stripeOf(paidNow.call), now), paidWas.call ? L.paramsLater(mask(stripeOf(paidWas.call), was), mask(stripeOf(paidNow.call), now)) : null, `${label} stripe ${JSON.stringify(pick)}`);
            if (paidNow.call) {
              paid += 1;
              assert.equal(paidNow.call.total, paidWas.call.total, label);
              const [letters, text, events, link] = mails(OLD_MAIL, sessionOf(paidWas.call));
              const later = [letters.map((letter) => seatsBooked(L.letterLater(OLD_MAIL, letter, refOf(paidNow), "cs_test_vipsuvSessionCompare0001"), metadataOf(paidWas.call))), text, events, L.linkLater(link)];
              assert.deepEqual(mask(mask(mails(MAIL, sessionOf(paidNow.call)), now), was), mask(mask(later, was), now), `${label} emails ${JSON.stringify(pick)}`);
            }
          }
          compared += 1;
        }
      }
    }
  } finally {
    delete process.env.PRICES_LIVE;
  }
  assert.equal(compared, STATES.length * DATES.length * ROWS.length);
  assert.ok(paid >= compared, `${paid} payments compared`);
});

await test("Codes: a code for all six classes leaves the VIP at its regular price on the trip options, and paying with it in the VIP answers \"This code is for Business SUV, Business Premium SUV, First Class, Executive Sedan, Electric Class and Luxury Sprinter only. Change the car to use it.\"", async () => {
  const words = "This code is for Business SUV, Business Premium SUV, First Class, Executive Sedan, Electric Class and Luxury Sprinter only. Change the car to use it.";
  assert.equal(codeText("car", { classes: T.CODE_CLASSES }), words);
  Object.assign(process.env, { DISCOUNT_CODES: "on", BOOK_MOCK: "true", CODES_MOCK: JSON.stringify([{ code: "VIPALL10", kind: "percent", percent: 10 }]) });
  try {
    const row = { ...onDate(toAirport(MAN, "jfk"), DATES[0]), class: "vip", code: "VIPALL10" };
    const { answer } = await ask(NEW, row, "options");
    assert.deepEqual([vipOf(answer).total_cents, vipOf(answer).code, answer.price.total_cents, answer.code_error && answer.code_error.reason], [35000, undefined, 35000, "car"]);
    assert.equal(answer.code_error.text, words);
    const suv = answer.classes.find((item) => item.class === "suv");
    assert.deepEqual([suv.code, suv.regular_cents, suv.total_cents < suv.regular_cents], ["VIPALL10", 18500, true]);
    const paid = await ask(NEW, row, "pay");
    assert.deepEqual([paid.status, paid.answer.kind, paid.answer.code, paid.answer.reason, paid.answer.text, paid.call], [422, "invalid", "code", "car", words, null]);
  } finally {
    for (const name of ["DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK"]) delete process.env[name];
  }
});

await test("Copy: the name, the model, VIP_NOTE, the thirteen price key labels and the llms.txt lines of the VIP hold no em dash, en dash, semicolon or 2026-2027", async () => {
  const texts = [R.CLASSES.vip.name, R.CLASSES.vip.bags, R.VEHICLES.vip.model, C.VIP_NOTE, ...[...P.VIP_KEYS, ...P.VIP_ADDED_KEYS].map((key) => P.keyLabel(key)), T.vehicleLabel("vip"), T.vehicleName("vip", "vip")];
  const { rateModel, llmsBlock } = await import("../api/_rates-page.mjs");
  texts.push(...llmsBlock(await rateModel(B.FACTORY)).split("\n").filter((text) => text.includes("VIP")));
  assert.equal(C.VIP_NOTE, "The latest model.");
  assert.equal(T.vehicleLabel("vip"), "2026 or 2027 Cadillac Escalade ESV (VIP First Class SUV)");
  for (const text of texts) {
    assert.doesNotMatch(text, /[—–;]/, text);
    assert.doesNotMatch(text, /2026\s*[-‐‑]\s*2027/, text);
  }
  assert.equal(texts.filter((text) => text.startsWith("- ")).length, 6);
});

const FORMS = ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const NEW_WORDS = /VIP|\bseven\b/i;
const pageStrings = (file) => {
  const { document } = new JSDOM(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).window;
  const squash = (text) => text.replace(/\s+/g, " ").trim();
  const out = [...document.querySelectorAll("title, h1, h2, h3, h4, p, li, td, th, dt, dd, caption, figcaption, label, button, summary, small, .ledger__note")].map((el) => squash(el.textContent));
  for (const el of document.querySelectorAll("[alt], [aria-label], [title], meta[content]")) for (const name of ["alt", "aria-label", "title", "content"]) if (el.hasAttribute(name)) out.push(el.getAttribute(name));
  const strings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) out.push(...strings(JSON.parse(script.textContent)));
  return { document, texts: out.filter((text) => NEW_WORDS.test(text)) };
};

await test("Copy: every new string on the pages, the card and pill of the six booking forms, the home slide, the fleet, about, FAQ, 404 and rates pages with their JSON-LD, and the VIP lines of llms.txt, holds no em dash, en dash, semicolon or 2026-2027, and the booking forms say tip and driver, never gratuity or chauffeur", () => {
  const checked = {};
  const clean = (text, file) => {
    assert.doesNotMatch(text, /[—–;]/, `${file}: ${text}`);
    assert.doesNotMatch(text, /2026\s*[-‐‑]\s*2027/, `${file}: ${text}`);
  };
  for (const file of FORMS) {
    const { document } = pageStrings(file);
    const card = document.querySelector('label[for="bk-c-vip"]');
    const pill = document.querySelector('[data-c="vip"]');
    assert.ok(card && pill, `${file} has the VIP card and pill`);
    const texts = [card.textContent.replace(/\s+/g, " ").trim(), pill.textContent.replace(/\s+/g, " ").trim(), ...[...card.querySelectorAll("[alt], [aria-label]")].flatMap((el) => [el.getAttribute("alt"), el.getAttribute("aria-label")].filter(Boolean))];
    for (const text of texts) {
      clean(text, file);
      assert.doesNotMatch(text, /gratuity|chauffeur/i, `${file}: ${text}`);
    }
    assert.ok(texts[0].includes(R.CLASSES.vip.name) && texts[0].includes(R.VEHICLES.vip.model) && texts[0].includes(C.VIP_NOTE), `${file}: ${texts[0]}`);
    checked[file] = texts.length;
  }
  for (const file of ["index.html", "fleet.html", "about.html", "faq.html", "404.html", "rates.html"]) {
    const { texts } = pageStrings(file);
    assert.ok(texts.length > 0, `${file} carries the new class`);
    for (const text of texts) clean(text, file);
    checked[file] = (checked[file] || 0) + texts.length;
  }
  const llms = readFileSync(new URL("../llms.txt", import.meta.url), "utf8").split("\n").filter((text) => text.includes("VIP"));
  assert.ok(llms.length >= 6, llms.join("\n"));
  for (const text of llms) clean(text, "llms.txt");
  assert.equal(Object.keys(checked).length, 11);
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll VIP First Class SUV tests passed");
process.exit(0);
