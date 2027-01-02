import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readInput,
  readSettings,
  resolveTrip,
  checkTrip,
  priceTrip,
  legsOf,
  bookingRef,
  nycToUtc,
  formatDate,
  formatTime,
  composeMessage,
  contactLinks,
  fill,
  receipt,
  checkDetails,
  firstSlot,
  sprinterFrom,
  noticeReason,
  REF,
  distanceFare,
  priceDistance,
  priceRide,
  floorPrice,
  legTax,
  priceLeg,
  serviceLabel,
  classTotal,
  shownLines,
  bagCounts,
  bagText,
  paxMeta,
  bookingData,
  rateKey,
  classReason,
  canadaNote,
  midtownMiles,
} from "../api/_trip.mjs";
import { ERRORS, REASONS, NOTES, POLICY, LABELS, CANADA_SWAP } from "../api/_copy.mjs";
import { MIN_NOTICE_MINUTES, SPRINTER_NOTICE_HOURS, AUTO_LEAD_MINUTES, DISTANCE_RATES, DISTANCE_SKIP_ZIPS, AIRPORT_TOTALS, AIRPORT_FARES, AIRPORT_PLACES, CLASSES, VEHICLES, STOP_FEE_CENTS, HAMPTONS_FACTOR, percentCents } from "../api/_rates.mjs";
import * as RATES from "../api/_rates.mjs";
import { ROUTE, routeKey, freeKey, signRoute, readRoute, signTicket, TICKET_TTL } from "../api/_ticket.mjs";
import { localById } from "../api/_places.mjs";
import { vipTotals, vipWant } from "./vip-lib.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-10-01T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const BROOKLYN = "277 Bedford Ave, Brooklyn, NY 11211";
const BASE = { trip_type: "one", from_text: MANHATTAN, to_text: "John F. Kennedy (JFK)", to_id: "jfk", date: "2026-10-14", time: "07:30", passengers: "2", class: "suv", action: "pay" };
const FROM_JFK = { ...BASE, from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MANHATTAN, to_id: "" };
const HOURLY = { trip_type: "hour", from_text: MANHATTAN, date: "2026-10-14", time: "07:30", passengers: "2", hours: "3", class: "sedan", action: "pay" };
const LEG = [["Fare", 15379], ["Service fee", 1845], ["Tolls and airport fees", 1276]];
const OLD_LEG = [["Fare", 15500], ["NYC sales tax", 1376], ["Black Car Fund", 349], ["Tolls and airport fees", 1275]];
const FEE = (fare) => percentCents(fare, RATES.FEE_PERCENT);
const ALL_IN = (cls) => Object.hasOwn(RATES.ALL_IN_RATES, cls);
const FLAT = (cls) => Object.hasOwn(RATES.CARD_RATES, cls);
const DRIVEN = Object.keys(CLASSES).filter((cls) => !FLAT(cls));
const HELD = (cap, cls, total) => (Object.hasOwn(RATES.ALL_IN_RATES, cls) ? Math.min(total, RATES.TRUE_NORTH_CAPS[cap].totals[cls] - RATES.TRUE_NORTH_LESS_CENTS) : total);
const TN = (cls, tenths, nj = false) => RATES.ALL_IN_RATES[cls].start + Math.round((RATES.ALL_IN_RATES[cls].near * (Math.min(Math.max(tenths, 20), 400) - 20) + RATES.ALL_IN_RATES[cls].far * Math.max(tenths - 400, 0)) / 10) + (nj ? RATES.NY_NJ_CENTS : 0);
const FAR = (cls, tenths) => RATES.ALL_IN_RATES[cls].start + Math.round((RATES.ALL_IN_RATES[cls].far * (Math.max(tenths, 20) - 20)) / 10);
const ALL_IN_NOTES = [NOTES.flatTolled, POLICY.later.waiting];
const ALL_IN_AIRPORT = [NOTES.flatTolled, POLICY.later.airport];
const SPLIT = (total) => {
  let fare = Math.floor(total / 1.12) + 2;
  while (fare + FEE(fare) > total) fare--;
  return { fare, fee: total - fare };
};
const FLAT_AT = (cls, airport) => (Object.hasOwn(RATES.OWNER_FLATS, rateKey(cls)) && Object.hasOwn(RATES.OWNER_FLATS[rateKey(cls)], airport) ? RATES.OWNER_FLATS[rateKey(cls)][airport] : AIRPORT_TOTALS[rateKey(cls)][airport]);
const OWN_FARES = { suv: { ewr: 14955 }, premium: { ewr: 18081 }, sedan: { jfk: 14039, ewr: 13617 }, first: { jfk: 26539 } };
const FARE_AT = (cls, airport) => (Object.hasOwn(OWN_FARES, rateKey(cls)) && Object.hasOwn(OWN_FARES[rateKey(cls)], airport) ? OWN_FARES[rateKey(cls)][airport] : AIRPORT_FARES[rateKey(cls)][airport]);
const HOUR_TOTAL = (vehicle, hours) => (ALL_IN(rateKey(VEHICLES[vehicle].cls, vehicle)) && !Object.hasOwn(RATES.TRUE_NORTH_HOURLY, vehicle) ? (VEHICLES[vehicle].hourly + FEE(VEHICLES[vehicle].hourly)) * hours - RATES.HOURLY_CREDIT_CENTS : VEHICLES[vehicle].hourly * hours + FEE(VEHICLES[vehicle].hourly * hours));

const seenErrors = new Set();
const seenReasons = new Set();

async function run(fields, settings = ON, now = NOW) {
  const trip = await resolveTrip(readInput(fields), { now });
  const result = checkTrip(trip, now, settings);
  if (result.kind === "invalid") seenErrors.add(result.code);
  if (result.kind === "quote") seenReasons.add(result.reason);
  if (result.kind === "price" && result.reason) seenReasons.add(result.reason);
  if (result.kind === "price" && result.hold) seenReasons.add(result.hold);
  return { trip, result, price: result.kind === "price" && !result.reason ? priceTrip(trip, settings) : null };
}

async function priced(fields, settings = ON) {
  const out = await run(fields, settings);
  assert.deepEqual(out.result, { kind: "price", reason: "", hold: "" }, JSON.stringify(fields));
  return out.price;
}

const pairs = (lines) => lines.map(({ label, cents }) => [label, cents]);
const isError = async (fields, code, settings = ON, now = NOW) => assert.deepEqual((await run(fields, settings, now)).result, { kind: "invalid", code }, JSON.stringify(fields));
const isQuote = async (fields, reason, field = "", settings = ON, now = NOW) => assert.deepEqual((await run(fields, settings, now)).result, { kind: "quote", reason, field }, JSON.stringify(fields));
const isClass = async (fields, reason, settings = ON) => assert.deepEqual((await run(fields, settings)).result, { kind: "price", reason, hold: "" }, JSON.stringify(fields));
const isHold = async (fields, hold, settings = ON, now = NOW) => assert.deepEqual((await run(fields, settings, now)).result, { kind: "price", reason: "", hold }, JSON.stringify(fields));
const vips = async (...list) => {
  for (const fields of list) {
    const { trip, result, price } = await run({ ...fields, class: "vip", sprinter: "" });
    const text = JSON.stringify(fields);
    assert.deepEqual(result, { kind: "price", reason: "", hold: "" }, text);
    const legs = vipTotals(trip);
    const extras = price.meet + price.seats + price.dogs + price.tip;
    assert.deepEqual([price.legs.map((leg) => leg.total), price.total - extras], [legs.map((cents, i) => cents - (trip.legs[i].stops || 0) * STOP_FEE_CENTS), legs.reduce((sum, cents) => sum + cents, 0)], text);
    assert.equal(price.lines.reduce((sum, line) => sum + line.cents, 0), price.total, text);
  }
};

const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;

let failures = 0;
async function test(name, fn) {
  skew += 61000;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`);
  }
}

const PRICED = [
  ["Manhattan to JFK, Business SUV", BASE, 18500],
  ["JFK Terminal 4 to Manhattan with meet and greet", { ...FROM_JFK, meet: "1" }, 21000],
  ["Brooklyn to LaGuardia, First Class", { ...BASE, from_text: BROOKLYN, to_text: "LaGuardia (LGA)", to_id: "lga", class: "first" }, 25700],
  ["LaGuardia to Manhattan, Business Premium SUV", { ...FROM_JFK, from_text: "LaGuardia (LGA)", from_id: "lga", class: "premium" }, 19800],
  ["Manhattan to Newark Terminal B, Executive Sedan", { ...BASE, to_text: "Newark Liberty (EWR), Terminal B", to_id: "ewr-tb", class: "sedan" }, 17500],
  ["Manhattan to Newark Terminal B, Business SUV", { ...BASE, to_text: "Newark Liberty (EWR), Terminal B", to_id: "ewr-tb" }, 19000],
  ["Manhattan to Newark Terminal B, Business Premium SUV", { ...BASE, to_text: "Newark Liberty (EWR), Terminal B", to_id: "ewr-tb", class: "premium" }, 22500],
  ["Manhattan to Newark Terminal B, First Class", { ...BASE, to_text: "Newark Liberty (EWR), Terminal B", to_id: "ewr-tb", class: "first" }, 31100],
  ["Newark Terminal C to Manhattan, Business Premium SUV", { ...FROM_JFK, from_text: "Newark Liberty (EWR), Terminal C", from_id: "ewr-tc", class: "premium" }, 22500],
  ["Manhattan to Newark Terminal B, Electric Class", { ...BASE, to_text: "Newark Liberty (EWR), Terminal B", to_id: "ewr-tb", class: "electric" }, 25000],
  ["Manhattan to JFK, Electric Class", { ...BASE, class: "electric" }, 25000],
  ["LaGuardia to Manhattan, Electric Class", { ...FROM_JFK, from_text: "LaGuardia (LGA)", from_id: "lga", class: "electric" }, 21500],
  ["Teterboro Jet Aviation to Manhattan, Electric Class", { ...FROM_JFK, from_text: "Teterboro (TEB), Jet Aviation", from_id: "teb-jet", class: "electric" }, 25000],
  ["Teterboro Jet Aviation to Manhattan, Luxury Sprinter", { ...FROM_JFK, from_text: "Teterboro (TEB), Jet Aviation", from_id: "teb-jet", class: "sprinter" }, AIRPORT_TOTALS["sprinter-executive"].teb],
  ["typed JFK alias to a typed Queens ZIP", { ...BASE, from_text: "jfk airport", to_text: "Astoria, NY 11102", to_id: "" }, 18500],
  ["Manhattan to JFK, Executive Sedan", { ...BASE, class: "sedan" }, 17000],
  ["JFK Terminal 4 to Manhattan, First Class", { ...FROM_JFK, class: "first" }, 31000],
  ["Executive Sedan, 3 hours", HOURLY, 28560],
  ["Executive Sedan, 5 hours", { ...HOURLY, hours: "5" }, 47600],
  ["Electric Class, 3 hours", { ...HOURLY, class: "electric" }, 42000],
  ["Electric Class, 12 hours", { ...HOURLY, class: "electric", hours: "12" }, 168000],
  ["Chevrolet Suburban or similar, 3 hours", { ...HOURLY, class: "suv", vehicle: "suv-suburban" }, 31920],
  ["GMC Denali, 3 hours", { ...HOURLY, class: "suv", vehicle: "suv-denali" }, 33600],
  ["Lincoln Navigator, 8 hours", { ...HOURLY, class: "suv", vehicle: "suv-navigator", hours: "8" }, 89600],
  ["Business Premium SUV, Cadillac Escalade ESV, 4 hours", { ...HOURLY, class: "premium", hours: "4" }, 47040],
  ["First Class, 3 hours", { ...HOURLY, class: "first" }, 53000],
  ["First Class, 12 hours", { ...HOURLY, class: "first", hours: "12" }, 215000],
  ["the retired suv-escalade key prices the default Business SUV vehicle, 3 hours", { ...HOURLY, class: "suv", vehicle: "suv-escalade" }, 31920],
  ["hourly from JFK, Executive Sedan, 3 hours", { ...HOURLY, from_text: "John F. Kennedy (JFK)", from_id: "jfk" }, 28560],
  ["hourly from LaGuardia, Executive Sedan, 3 hours", { ...HOURLY, from_text: "LaGuardia (LGA)", from_id: "lga" }, 28560],
  ["hourly from LaGuardia, Electric Class, 3 hours", { ...HOURLY, from_text: "LaGuardia (LGA)", from_id: "lga", class: "electric" }, 42000],
];

for (const [name, fields, total] of PRICED) {
  await test(`priced: ${name} is ${total} cents`, async () => assert.equal((await priced(fields)).total, total));
}

await test("the JFK drop-off lines, notes, value and service", async () => {
  const price = await priced(BASE);
  assert.deepEqual(pairs(price.lines), LEG);
  assert.deepEqual(price.notes, [NOTES.included, POLICY.later.airport]);
  assert.equal(NOTES.airport, NOTES.included + " " + POLICY.later.airport);
  assert.equal(price.value, 15379);
  assert.equal(price.service, "airport");
  assert.deepEqual([price.fare, price.fee, price.tolls, price.meet, price.tip, price.tipPercent, price.total], [15379, 1845, 1276, 0, 0, 0, AIRPORT_TOTALS.suv.jfk]);
  assert.equal(price.fee, Math.round(price.fare * 0.12));
  assert.equal("tax" in price || "bcf" in price, false);
});

await test("the JFK pickup with meet and greet and a 15% tip: lines in the contract order, the tip on the fare only", async () => {
  const price = await priced({ ...FROM_JFK, meet: "1", tip: "15" });
  assert.deepEqual(pairs(price.lines), [...LEG, ["Meet and greet", 2500], ["Tip for your driver (15%)", 2307]]);
  assert.equal(price.total, 23307);
  assert.equal(price.value, 17879);
});

await test("hourly lines have no tolls line and the hourly note", async () => {
  const price = await priced({ ...HOURLY, class: "suv", vehicle: "suv-denali" });
  assert.deepEqual(pairs(price.lines), [["Fare, 3 hours", 30000], ["Service fee", 3600]]);
  assert.deepEqual(price.notes, [POLICY.later.hourly]);
  assert.equal(NOTES.hourly, POLICY.later.hourly);
  assert.equal(price.service, "hourly");
});

await test("hourly meet and greet is offered from JFK, LaGuardia, Newark Liberty, Teterboro and Westchester, one way from every priced airport, never on a drop-off or at another airport", async () => {
  assert.equal((await priced({ ...HOURLY, from_text: "John F. Kennedy (JFK)", from_id: "jfk", meet: "1" })).meet, 2500);
  for (const [from_text, from_id] of [["LaGuardia (LGA)", "lga"], ["Newark Liberty (EWR)", "ewr"], ["Newark Liberty (EWR), Terminal C", "ewr-tc"], ["Teterboro (TEB)", "teb"], ["Teterboro (TEB), Signature Aviation East", "teb-sig-east"], ["Westchester County (HPN)", "hpn"], ["Westchester County (HPN), Million Air", "hpn-million"]]) {
    const { trip, price } = await run({ ...HOURLY, from_text: localById(from_id).label, from_id, meet: "1" });
    assert.deepEqual([trip.meetOffered, trip.meet, price.meet, pairs(price.lines).at(-1)], [true, true, 2500, ["Meet and greet", 2500]], from_text);
  }
  for (const from_id of ["isp", "swf-atlantic"]) assert.deepEqual(await run({ ...HOURLY, from_text: localById(from_id).label, from_id, meet: "1" }).then(({ trip }) => [trip.meetOffered, trip.meet]), [false, false], from_id);
  assert.equal((await run({ ...HOURLY, meet: "1" })).trip.meet, false);
  for (const code of ["JFK", "LGA", "EWR", "TEB"]) {
    const { trip } = await run({ ...FROM_JFK, from_text: code, from_id: "", meet: "1" });
    assert.deepEqual([trip.meetOffered, trip.meet], [true, true], code);
  }
  assert.equal((await priced({ ...BASE, meet: "1" })).meet, 0);
  assert.equal((await run({ ...FROM_JFK, from_text: "Westchester County (HPN)", from_id: "hpn", meet: "1" })).trip.meet, true);
  assert.equal((await run({ ...FROM_JFK, from_text: "Long Island MacArthur (ISP)", from_id: "isp", meet: "1" })).trip.meet, false);
});

await test("the input codes of 7.3 in order: form, trip_type, from, to, date, date-past, return-date", async () => {
  await isError({ ...BASE, nlr_hp: "x" }, "form");
  await isError({ ...BASE, trip_type: "" }, "trip_type");
  await isError({ ...BASE, trip_type: "round" }, "trip_type");
  await isError({ ...BASE, from_text: "" }, "from");
  await isError({ ...BASE, from_text: "   " }, "from");
  await isError({ ...BASE, to_text: "" }, "to");
  await isError({ ...BASE, date: "" }, "date");
  await isError({ ...BASE, date: "2026-02-30" }, "date");
  await isError({ ...BASE, time: "7:30" }, "date");
  await isError({ ...BASE, time: "24:00" }, "date");
  await isError({ ...BASE, date: "2026-10-01", time: "11:59" }, "date-past");
  await isError({ ...BASE, date: "2026-10-01", time: "12:00" }, "date-past");
  await isError({ ...BASE, return: "1", return_date: "", return_time: "" }, "return-date");
  await isError({ ...BASE, return: "1", return_date: "2026-10-14", return_time: "07:30" }, "return-date");
  await isError({ ...BASE, return: "1", return_date: "2026-10-13", return_time: "20:00" }, "return-date");
  await isError({ ...BASE, return: "1", return_date: "2026-10-14", return_time: "7:31" }, "return-date");
});

await test("the input codes of 7.3 in order: passengers, hours, class, vehicle, flight, return_flight, tip", async () => {
  for (const passengers of ["", "0", "15", "two", "1.5"]) await isError({ ...BASE, passengers }, "passengers");
  assert.equal((await priced({ ...BASE, class: "sprinter", passengers: "14" })).total, AIRPORT_TOTALS["sprinter-executive"].jfk);
  await isError({ ...HOURLY, hours: "" }, "hours");
  await isError({ ...HOURLY, hours: "3.5" }, "hours");
  await isError({ ...BASE, class: "" }, "class");
  await isError({ ...BASE, class: "limo" }, "class");
  await isError({ ...BASE, class: "", action: "quote" }, "class");
  const trip = { ...(await run(HOURLY)).trip, vehicle: "suv-bus" };
  const result = checkTrip(trip, NOW, ON);
  assert.deepEqual(result, { kind: "invalid", code: "vehicle" });
  seenErrors.add(result.code);
  assert.equal((await priced({ ...BASE, to_text: "LaGuardia (LGA)", to_id: "lga", class: "sprinter", sprinter: "sprinter-white-limo" })).total, AIRPORT_TOTALS["sprinter-white-limo"].lga);
  assert.equal((await priced({ ...BASE, class: "sprinter", sprinter: "sprinter-limo" })).total, AIRPORT_TOTALS["sprinter-limo"].jfk);
  await isError({ ...HOURLY, class: "sprinter", sprinter: "sprinter-luxury-jet", hours: "3" }, "sprinter-hours");
  for (const sprinter of ["sprinter-executive", "sprinter-limo"]) for (const event of ["", "yes", "1"]) assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter, hours: "4", passengers: "2", event })).fare, 4 * VEHICLES[sprinter].hourly, `${sprinter} ${event}`);
  await isError({ ...FROM_JFK, flight: "DL#401" }, "flight");
  await isError({ ...FROM_JFK, flight: "X".repeat(21) }, "flight");
  await isError({ ...BASE, return: "1", return_date: "2026-10-18", return_time: "18:00", return_flight: "DL_401" }, "return_flight");
  for (const tip of ["5", "100", "x", "15%", "Custom", "other"]) await isError({ ...BASE, tip }, "tip");
  for (const tip_amount of ["", "0", "00", "1000000", "40.5", "40.00", "$40", "-1", "abc", "1e3", "9".repeat(30)]) await isError({ ...BASE, tip: "custom", tip_amount }, "tip_amount");
  await isError({ ...BASE, tip: "custom", tip_amount: "40", return: "1", return_date: "2026-10-18", return_time: "18:00", return_flight: "DL_401" }, "return_flight");
  await isError({ ...BASE, tip: "custom", tip_amount: "0", passengers: "0" }, "passengers");
  for (const tip_amount of ["1", "40", "040", "500", "501", "999999"]) assert.equal((await run({ ...BASE, tip: "custom", tip_amount })).result.kind, "price", tip_amount);
});

await test("the options action falls back to Business SUV when class is missing or unknown, quote and pay do not", async () => {
  for (const cls of ["", "limo"]) {
    const { trip, result } = await run({ ...BASE, class: cls, action: "options" });
    assert.equal(trip.class, "suv");
    assert.equal(result.kind, "price");
  }
  assert.equal((await run({ ...HOURLY, class: "", action: "options" })).trip.vehicle, "suv-suburban");
  assert.deepEqual(readInput({ action: "options" }).action, "options");
  assert.deepEqual(readInput({ action: "quote" }).action, "quote");
  assert.deepEqual(readInput({ action: "price" }).action, "pay");
  assert.deepEqual(readInput({}).action, "pay");
});

await test("an empty or unknown end is unplaced with the field of that end", async () => {
  await isQuote({ ...BASE, from_text: "350 5th Ave" }, "unplaced", "from_text");
  await isQuote({ ...FROM_JFK, to_text: "The Plaza Hotel" }, "unplaced", "to_text");
  await isQuote({ ...BASE, stop1_text: "Kennedy" }, "unplaced", "stop1_text");
  await isQuote({ ...BASE, stop2_text: "Somewhere nice" }, "unplaced", "stop2_text");
  await isQuote({ ...HOURLY, from_text: "The Plaza Hotel" }, "unplaced", "from_text");
});

await test("legs without stops and with no route to price them by: airport-to-airport, no-airport, also to or from an airport with no flat price, and outside-city", async () => {
  await isQuote({ ...BASE, from_text: "LaGuardia (LGA)", from_id: "lga" }, "airport-to-airport");
  await isQuote({ ...BASE, to_text: BROOKLYN, to_id: "" }, "no-airport");
  await isQuote({ ...BASE, to_text: "Long Island MacArthur (ISP)", to_id: "isp" }, "no-airport");
  await isQuote({ ...FROM_JFK, to_text: "Hoboken, NJ 07030" }, "outside-city");
  await isQuote({ ...BASE, from_text: "Long Island MacArthur (ISP)", from_id: "isp", to_text: MANHATTAN, to_id: "" }, "no-airport");
  assert.equal((await priced({ ...BASE, to_text: "Westchester County (HPN)", to_id: "hpn" })).total, 29000, "Westchester has a flat price with no route");
  assert.equal((await priced({ ...BASE, from_text: "Westchester County (HPN), Million Air", from_id: "hpn-million", to_text: MANHATTAN, to_id: "" })).total, 29000);
  for (const sprinter of Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter")) await isClass({ ...BASE, to_text: "Westchester County (HPN)", to_id: "hpn", class: sprinter }, "no-airport");
  await isQuote({ ...BASE, to_text: "Westchester County (HPN)", to_id: "hpn", from_text: "1 Main St, Greenwich, CT 06830" }, "outside-city");
  await isQuote({ ...FROM_JFK, to_text: "Westchester County (HPN)", to_id: "hpn" }, "airport-to-airport");
  await isQuote({ ...BASE, from_text: "Hoboken, NJ" }, "outside-city");
  await isQuote({ ...BASE, from_text: "Hoboken, NJ", return: "1", return_date: "2026-10-18", return_time: "18:00" }, "outside-city");
});

await test("stops: without Google routes every trip with a stop is stop-leg, also one whose parts are all airport transfers, and an empty stop is ignored", async () => {
  await isQuote({ ...BASE, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: BROOKLYN, stop2_text: "", to_text: "John F. Kennedy (JFK)", to_id: "jfk" }, "stop-leg");
  await isQuote({ ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: BROOKLYN, to_id: "" }, "stop-leg");
  await isQuote({ ...BASE, stop1_text: BROOKLYN }, "stop-leg");
  await isQuote({ ...BASE, stop1_text: "Westchester County (HPN)", stop1_id: "hpn" }, "stop-leg");
  await isQuote({ ...FROM_JFK, stop1_text: "LaGuardia (LGA)", stop1_id: "lga" }, "stop-leg");
  await isQuote({ ...FROM_JFK, stop2_text: "Hoboken, NJ" }, "stop-leg");
  assert.equal((await priced({ ...BASE, stop1_text: "", stop2_text: "" })).total, 18500);
});

await test("legsOf: pickup to stop 1 to stop 2 to drop-off, plus the return leg reversed", async () => {
  const { trip } = await run({ ...FROM_JFK, stop1_text: "LaGuardia (LGA)", stop1_id: "lga", stop2_text: BROOKLYN, return: "1", return_date: "2026-10-18", return_time: "18:00" });
  assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.back]), [["jfk", "lga", false], ["lga", "brooklyn", false], ["brooklyn", "manhattan", false], ["manhattan", "jfk", true]]);
  assert.deepEqual(legsOf({ ...trip, return: false }).length, 3);
  const { trip: one } = await run({ ...FROM_JFK, return: "1", return_date: "2026-10-18", return_time: "18:00" });
  assert.deepEqual(one.legs.map((leg) => [leg.airport, leg.direction, leg.reason]), [["jfk", "from-airport", ""], ["jfk", "to-airport", ""]]);
});

await test("hourly reasons: outside-hourly for typed text outside the city with no pick, hours-range, the Sprinter 4-hour minimum, then the class reason seats with the Limo Sprinter's 10 seats", async () => {
  for (const from_text of ["Hoboken, NJ", "1332 Clinton Street, Hoboken, NJ 07030"]) await isQuote({ ...HOURLY, from_text }, "outside-hourly");
  for (const from_text of ["Newark Liberty (EWR)", "Teterboro (TEB)", "Westchester County (HPN)"]) assert.equal((await priced({ ...HOURLY, from_text })).fare, 25500, from_text);
  await isQuote({ ...HOURLY, hours: "2" }, "hours-range");
  await isQuote({ ...HOURLY, hours: "13" }, "hours-range");
  assert.equal((await priced({ ...HOURLY, hours: "12" })).fare, 102000);
  await isError({ ...HOURLY, class: "sprinter" }, "sprinter-hours");
  assert.equal((await priced({ ...HOURLY, class: "sprinter", hours: "4" })).fare, 70000);
  await isClass({ ...HOURLY, class: "sprinter", sprinter: "sprinter-white-limo", hours: "4", passengers: "11" }, "seats");
  assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter: "sprinter-white-limo", hours: "4", passengers: "10" })).fare, 110000);
  await isClass({ ...HOURLY, class: "sprinter", sprinter: "sprinter-luxury-jet", hours: "4", passengers: "9" }, "seats");
  assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter: "sprinter-luxury-jet", hours: "4", passengers: "8" })).fare, 86000);
  for (const passengers of ["12", "13", "14"]) assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter: "sprinter-presidential", hours: "4", passengers })).fare, 98000, passengers);
  await isClass({ ...HOURLY, class: "sprinter", sprinter: "sprinter-limo-10", hours: "4", passengers: "11" }, "seats");
  assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter: "sprinter-limo-10", hours: "4", passengers: "10" })).fare, 86000);
  assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter: "sprinter-limo", hours: "4", passengers: "14" })).fare, 106000);
  assert.equal((await priced({ ...HOURLY, class: "sprinter", sprinter: "sprinter-executive", hours: "4", passengers: "14" })).fare, 70000);
  await isClass({ ...HOURLY, class: "premium", passengers: "7" }, "seats");
  await isClass({ ...HOURLY, class: "suv", vehicle: "suv-navigator", passengers: "7" }, "seats");
  await isClass({ ...BASE, class: "premium", passengers: "7" }, "seats");
  await isClass({ ...BASE, class: "suv", passengers: "7" }, "seats");
  for (const fields of [{ ...HOURLY, class: "premium", passengers: "6" }, { ...HOURLY, class: "suv", vehicle: "suv-navigator", passengers: "6" }, { ...BASE, class: "premium", passengers: "6" }, { ...BASE, class: "suv", passengers: "6" }]) await isClass(fields, "");
  assert.equal((await priced({ ...BASE, class: "premium", passengers: "5" })).total, 22800);
  await isClass({ ...BASE, class: "sedan", passengers: "4" }, "seats");
  await isClass({ ...BASE, class: "electric", passengers: "4" }, "seats");
  await isClass({ ...HOURLY, class: "electric", passengers: "4" }, "seats");
  assert.equal((await priced({ ...BASE, class: "electric", passengers: "3" })).total, 25000);
  assert.equal((await priced({ ...HOURLY, class: "electric", passengers: "3" })).total, 42000);
  await isClass({ ...BASE, class: "first", passengers: "4" }, "seats");
  await isClass({ ...BASE, class: "suv", passengers: "7" }, "seats");
  assert.equal((await priced({ ...BASE, class: "suv", passengers: "6" })).total, AIRPORT_TOTALS.suv.jfk);
  assert.equal((await priced({ ...BASE, class: "sprinter", passengers: "12" })).total, AIRPORT_TOTALS["sprinter-executive"].jfk);
});

await test("holds never hide prices: payments off, blackout dates and a bad entry are paused, the clock change hour has its own clock-change hold", async () => {
  const off = readSettings({});
  await isHold(BASE, "paused", off);
  assert.equal((await run(BASE, off)).result.kind, "price");
  assert.equal(priceTrip((await run(BASE, off)).trip, off).total, 18500);
  await isError({ ...BASE, from_text: "" }, "from", off);
  await isHold(BASE, "paused", readSettings({ PAYMENTS_ENABLED: "true", PAY_BLACKOUT_DATES: "2026-12-24, 2026-10-14" }));
  for (const list of ["2026-10-14", "2026-12-31,2026-10-14", "2026-12-31 2026-10-14", "2026-12-31;2026-10-14", "2026-12-31\n2026-10-14"]) {
    await isHold(BASE, "paused", readSettings({ PAYMENTS_ENABLED: "true", PAY_BLACKOUT_DATES: list }));
  }
  const bad = readSettings({ PAYMENTS_ENABLED: "true", PAY_BLACKOUT_DATES: "2026-12-24, Dec 25" });
  assert.equal(bad.blackoutBad, true);
  assert.deepEqual(bad.blackout, ["2026-12-24"]);
  await isHold(BASE, "paused", bad);
  await isHold({ ...BASE, date: "2026-11-01", time: "01:30" }, "clock-change");
  await isHold({ ...BASE, date: "2026-11-01", time: "01:00" }, "clock-change");
  await isHold({ ...BASE, date: "2026-11-01", time: "01:50" }, "clock-change");
  await isHold({ ...BASE, date: "2026-11-01", time: "00:50" }, "");
  await isHold({ ...BASE, date: "2026-11-01", time: "02:00" }, "");
  await isHold({ ...BASE, date: "2027-03-14", time: "02:30" }, "clock-change");
  await isHold({ ...BASE, date: "2027-03-14", time: "02:00" }, "clock-change");
  await isHold({ ...BASE, date: "2027-03-14", time: "01:50" }, "");
  await isHold({ ...BASE, date: "2026-11-01", time: "03:00" }, "");
  await isHold({ ...BASE, date: "2026-11-01", time: "01:30" }, "paused", readSettings({ PAYMENTS_ENABLED: "true", PAY_BLACKOUT_DATES: "2026-11-01" }));
});

await test("a return pickup on a blackout date is paused, in the clock change hour clock-change, beyond 365 days is far-ahead", async () => {
  const back = { ...BASE, return: "1", return_date: "2026-10-18", return_time: "18:00" };
  await isHold(back, "");
  await isHold(back, "paused", readSettings({ PAYMENTS_ENABLED: "true", PAY_BLACKOUT_DATES: "2026-10-18" }));
  await isHold({ ...back, return_date: "2026-11-01", return_time: "01:15" }, "clock-change");
  await isHold({ ...back, date: "2027-09-25", return_date: "2027-10-02", return_time: "18:00" }, "far-ahead");
});

await test("in the second pass of the repeated hour when the clocks go back, a pickup later in that hour gets the clock-change hold and not date-past, and a time already passed is date-past", async () => {
  for (const [now, time] of [["2026-11-01T05:10:00.000Z", "01:45"], ["2026-11-01T06:10:00.000Z", "01:45"], ["2026-11-01T06:10:00.000Z", "01:15"], ["2026-11-01T06:50:00.000Z", "01:55"]]) await isHold({ ...BASE, date: "2026-11-01", time }, "clock-change", ON, new Date(now));
  for (const [now, date, time] of [["2026-11-01T06:10:00.000Z", "2026-11-01", "01:05"], ["2026-11-01T06:10:00.000Z", "2026-11-01", "00:50"], ["2027-03-14T07:40:00.000Z", "2027-03-14", "02:30"], ["2026-11-02T06:10:00.000Z", "2026-11-02", "01:05"]]) await isError({ ...BASE, date, time }, "date-past", ON, new Date(now));
});

await test("short-notice within 30 minutes of the earliest pickup, 29 minutes away is short notice and 30 or 31 is priced, far-ahead beyond 365 days", async () => {
  await isHold({ ...BASE, date: "2026-10-01", time: "12:10" }, "short-notice");
  await isHold({ ...BASE, date: "2026-10-01", time: "12:20" }, "short-notice");
  await isHold({ ...BASE, date: "2026-10-01", time: "12:29" }, "short-notice");
  await isHold({ ...BASE, date: "2026-10-01", time: "12:30" }, "");
  await isHold({ ...BASE, date: "2026-10-01", time: "12:31" }, "");
  await isHold({ ...BASE, date: "2026-10-01", time: "13:00" }, "");
  await isHold({ ...BASE, date: "2026-10-01", time: "18:00" }, "");
  await isHold({ ...BASE, date: "2026-10-02", time: "11:00" }, "");
  await isHold({ ...BASE, date: "2027-10-01", time: "12:00" }, "");
  await isHold({ ...BASE, date: "2027-10-01", time: "12:01" }, "far-ahead");
  await isHold({ ...HOURLY, date: "2026-10-01", time: "12:29" }, "short-notice");
  await isHold({ ...HOURLY, date: "2026-10-01", time: "12:31" }, "");
  await isHold({ ...BASE, date: "2026-10-01", time: "12:31", return: "1", return_date: "2026-10-01", return_time: "18:00" }, "");
  await isHold({ ...BASE, date: "2026-10-01", time: "12:29", return: "1", return_date: "2026-10-01", return_time: "18:00" }, "short-notice");
});

await test("the online notice is MIN_NOTICE_MINUTES, 30 minutes, the shortest of NOTICE_MINUTES, checked against the instant: 29 minutes 59 seconds away is short notice, 30 and 31 minutes are priced", async () => {
  assert.equal(MIN_NOTICE_MINUTES, 30);
  assert.deepEqual(RATES.NOTICE_MINUTES, { suv: 30, premium: 30, vip: 30, first: 90, sedan: 30, electric: 30, sprinter: 180 });
  assert.deepEqual(Object.keys(RATES.NOTICE_MINUTES).sort(), Object.keys(CLASSES).sort());
  assert.equal(MIN_NOTICE_MINUTES, Math.min(...Object.values(RATES.NOTICE_MINUTES)));
  assert.equal(RATES.NOTICE_MINUTES.sprinter, SPRINTER_NOTICE_HOURS * 60);
  assert.equal("MIN_NOTICE_HOURS" in RATES, false);
  const pickup = Date.parse("2026-10-14T11:30:00.000Z");
  for (const [ahead, hold] of [[29 * 60000, "short-notice"], [30 * 60000 - 1000, "short-notice"], [30 * 60000, ""], [31 * 60000, ""]]) await isHold(BASE, hold, ON, new Date(pickup - ahead));
});

await test("each class at 29, 30, 89 and 90 minutes: the Executive Sedan, Business SUV, Business Premium SUV and Electric Class pay from 30 minutes, First Class gets first-notice under 90 minutes, a Sprinter keeps sprinter-notice, and under 30 minutes every class also gets short-notice", async () => {
  const pickup = Date.parse("2026-10-14T11:30:00.000Z");
  const want = {
    suv: [["", "short-notice"], ["", ""], ["", ""], ["", ""]],
    premium: [["", "short-notice"], ["", ""], ["", ""], ["", ""]],
    sedan: [["", "short-notice"], ["", ""], ["", ""], ["", ""]],
    electric: [["", "short-notice"], ["", ""], ["", ""], ["", ""]],
    first: [["first-notice", "short-notice"], ["first-notice", ""], ["first-notice", ""], ["", ""]],
    sprinter: [["sprinter-notice", "short-notice"], ["sprinter-notice", ""], ["sprinter-notice", ""], ["sprinter-notice", ""]],
  };
  for (const [cls, rows] of Object.entries(want)) {
    const fields = { ...BASE, class: cls, ...(cls === "sprinter" && { passengers: "8" }) };
    for (const [i, minutes] of [29, 30, 89, 90].entries()) {
      const [reason, hold] = rows[i];
      assert.deepEqual((await run(fields, ON, new Date(pickup - minutes * 60000))).result, { kind: "price", reason, hold }, `${cls} ${minutes} minutes`);
      assert.equal(noticeReason(fields, cls, pickup - minutes * 60000), reason, `${cls} ${minutes} minutes`);
    }
  }
  assert.deepEqual([noticeReason(BASE, "first", pickup - 90 * 60000 + 1), noticeReason(BASE, "first", pickup - 90 * 60000), noticeReason({ ...BASE, date: "", time: "" }, "first", pickup), noticeReason(BASE, "limo", pickup)], ["first-notice", "", "", ""]);
});

await test("First Class follows its 90 minute notice on the first pickup of a round trip and by the hour, while the other cars pay from 30 minutes", async () => {
  const pickup = Date.parse("2026-10-14T11:30:00.000Z");
  const back = { return: "1", return_date: "2026-10-14", return_time: "18:00" };
  for (const [fields, label] of [[{ ...BASE, ...back }, "round trip"], [{ ...HOURLY }, "by the hour"], [{ ...FROM_JFK }, "from the airport"]]) {
    for (const cls of ["suv", "premium", "sedan", "electric"]) {
      assert.deepEqual((await run({ ...fields, class: cls }, ON, new Date(pickup - 30 * 60000))).result, { kind: "price", reason: "", hold: "" }, `${label} ${cls}`);
      assert.deepEqual((await run({ ...fields, class: cls }, ON, new Date(pickup - 29 * 60000))).result, { kind: "price", reason: "", hold: "short-notice" }, `${label} ${cls}`);
    }
    assert.deepEqual((await run({ ...fields, class: "first" }, ON, new Date(pickup - 89 * 60000))).result, { kind: "price", reason: "first-notice", hold: "" }, `${label} first`);
    assert.deepEqual((await run({ ...fields, class: "first" }, ON, new Date(pickup - 90 * 60000))).result, { kind: "price", reason: "", hold: "" }, `${label} first`);
  }
  assert.deepEqual((await run({ ...BASE, class: "first", return: "1", return_date: "2026-10-14", return_time: "12:00" }, ON, new Date(pickup - 2 * 3600000))).result, { kind: "price", reason: "", hold: "" }, "a return 30 minutes after the pickup is not the first pickup");
});

await test("a Sprinter needs SPRINTER_NOTICE_HOURS, 3 hours, checked against the instant of the first pickup: 2 hours 59 minutes and 2 hours 59 minutes 59 seconds away are sprinter-notice, 3 hours and 3 hours 1 minute are priced, for each Sprinter", async () => {
  assert.equal(SPRINTER_NOTICE_HOURS, 3);
  const pickup = Date.parse("2026-10-14T11:30:00.000Z");
  const H = 3600000;
  for (const sprinter of Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter")) {
    for (const [ahead, reason] of [[3 * H - 60000, "sprinter-notice"], [3 * H - 1000, "sprinter-notice"], [3 * H, ""], [3 * H + 60000, ""], [5 * 24 * H, ""]]) {
      assert.deepEqual((await run({ ...BASE, class: "sprinter", sprinter, passengers: "8" }, ON, new Date(pickup - ahead))).result, { kind: "price", reason, hold: "" }, `${sprinter} ${ahead}`);
    }
  }
  assert.deepEqual([noticeReason(BASE, "sprinter", pickup - 3 * H + 1), noticeReason(BASE, "sprinter", pickup - 3 * H), noticeReason(BASE, "suv", pickup - H), noticeReason({ ...BASE, date: "", time: "" }, "sprinter", pickup)], ["sprinter-notice", "", "", ""]);
});

await test("the Sprinter notice is the first pickup of a round trip, by the hour and from the airport, counts real hours across both clock changes, and never touches the other classes, which keep their own notice", async () => {
  const H = 3600000;
  const at = (iso) => new Date(iso);
  const sprinter = { ...BASE, class: "sprinter", passengers: "8" };
  const back = { return: "1", return_date: "2026-10-20", return_time: "18:00" };
  assert.deepEqual((await run({ ...sprinter, ...back }, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 2.5 * H))).result, { kind: "price", reason: "sprinter-notice", hold: "" }, "the first pickup is 2 hours 30 minutes away, the return is days away");
  assert.deepEqual((await run({ ...sprinter, ...back }, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 3 * H - 60000))).result, { kind: "price", reason: "", hold: "" });
  const hourly = { ...HOURLY, class: "sprinter", sprinter: "sprinter-limo", hours: "4", passengers: "10" };
  assert.deepEqual((await run(hourly, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 2.5 * H))).result, { kind: "price", reason: "sprinter-notice", hold: "" });
  assert.deepEqual((await run(hourly, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 3 * H))).result, { kind: "price", reason: "", hold: "" });
  assert.deepEqual((await run({ ...FROM_JFK, class: "sprinter" }, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 2.5 * H))).result, { kind: "price", reason: "sprinter-notice", hold: "" });
  for (const cls of ["suv", "premium", "first", "sedan", "electric"]) {
    assert.deepEqual((await run({ ...BASE, class: cls }, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 2 * H))).result, { kind: "price", reason: "", hold: "" }, cls);
    assert.deepEqual((await run({ ...HOURLY, class: cls }, ON, new Date(Date.parse("2026-10-14T11:30:00.000Z") - 2 * H))).result, { kind: "price", reason: "", hold: "" }, cls);
  }
  const spring = at("2027-03-14T05:30:00.000Z");
  assert.deepEqual(sprinterFrom(spring), { date: "2027-03-14", time: "04:30" }, "12:30 AM on the day the clocks go forward plus 3 hours is 4:30 AM, 4 hours on the wall clock");
  for (const [time, reason] of [["04:20", "sprinter-notice"], ["04:29", "sprinter-notice"], ["04:30", ""]]) assert.deepEqual((await run({ ...sprinter, date: "2027-03-14", time }, ON, spring)).result, { kind: "price", reason, hold: "" }, time);
  const fall = at("2026-11-01T04:30:00.000Z");
  assert.deepEqual(sprinterFrom(fall), { date: "2026-11-01", time: "02:30" }, "12:30 AM on the day the clocks go back plus 3 hours is 2:30 AM, 2 hours on the wall clock");
  for (const [time, reason] of [["02:20", "sprinter-notice"], ["02:29", "sprinter-notice"], ["02:30", ""]]) assert.deepEqual((await run({ ...sprinter, date: "2026-11-01", time }, ON, fall)).result, { kind: "price", reason, hold: "" }, time);
  assert.deepEqual(sprinterFrom(at("2026-10-01T16:00:00.000Z")), { date: "2026-10-01", time: "15:00" });
  assert.deepEqual(sprinterFrom(at("2026-10-01T16:00:00.001Z")), { date: "2026-10-01", time: "15:01" }, "the first whole minute at least 3 hours away");
});

await test("the old Sprinter short-notice line is merged into the swap note: SPRINTER_BUSY_HOURS is gone, no Sprinter pickup is busy at any lead time, and First Class keeps its FIRST_BUSY_HOURS line", async () => {
  const { busyNote } = await import("../api/_trip.mjs");
  const { BUSY_LINES, BUSY_NOTES, FIRST_BUSY } = await import("../api/_copy.mjs");
  assert.equal("SPRINTER_BUSY_HOURS" in RATES, false);
  assert.deepEqual([BUSY_LINES, BUSY_NOTES], [{ first: FIRST_BUSY }, { first: FIRST_BUSY }]);
  const H = 3600000;
  const pickup = Date.parse("2026-10-14T11:30:00.000Z");
  assert.deepEqual([24 * H - 1, 24 * H - 60000, 3 * H, 0, 24 * H, 5 * 24 * H].map((ahead) => busyNote("sprinter", pickup, pickup - ahead)), ["", "", "", "", "", ""]);
  assert.deepEqual([2 * H - 1, 2 * H].map((ahead) => busyNote("first", pickup, pickup - ahead)), [FIRST_BUSY, ""]);
  assert.deepEqual(Object.keys(CLASSES).filter((cls) => cls !== "first").map((cls) => busyNote(cls, pickup, pickup - H)), ["", "", "", "", "", ""]);
});

await test("a paid Sprinter session never carries the old two SUVs short-notice line, also when its Stripe page from before this release showed it, while First Class keeps its line when its page showed it, with the session's creation time deciding only when Stripe sends no page text", async () => {
  const { sessionBusy, sessionNote } = await import("../api/_trip.mjs");
  const { FIRST_BUSY } = await import("../api/_copy.mjs");
  const OLD = "Due to high demand, if no Sprinter is free, we send two SUVs.";
  const pickup = "2026-10-14T11:30:00.000Z";
  const created = Math.floor((Date.parse(pickup) - 5 * 3600000) / 1000);
  const page = (message) => ({ created, custom_text: { submit: { message } } });
  assert.deepEqual([sessionBusy(page(`You pay the total shown today. ${OLD}`), "sprinter", pickup), sessionBusy({ created }, "sprinter", pickup), sessionBusy({ created: created + 4 * 3600 }, "sprinter", pickup), sessionNote(page(`You pay the total shown today. ${OLD}`), "sprinter", pickup)], [false, false, false, ""]);
  assert.deepEqual([sessionBusy(page(`You pay the total shown today. ${FIRST_BUSY}`), "first", pickup), sessionBusy(page("You pay the total shown today."), "first", pickup), sessionBusy(page(`You pay the total shown today. ${FIRST_BUSY}`), "suv", pickup)], [true, false, false]);
  assert.deepEqual([sessionBusy({ created }, "first", pickup), sessionBusy({ created: created + 4 * 3600 }, "first", pickup), sessionBusy({ created: created + 4 * 3600, custom_text: { submit: null } }, "first", pickup), sessionBusy({}, "first", pickup)], [false, true, true, false]);
});

await test("the first Sprinter slot skips the repeated hour when the clocks go back, so the slot the server sends can be booked", async () => {
  const now = Date.parse("2026-11-01T03:30:00Z");
  const slot = sprinterFrom(now);
  assert.deepEqual(slot, { date: "2026-11-01", time: "02:00" }, "11:30 PM the day before plus 3 hours is 1:30 AM in the repeated hour, so the first slot is 2:00 AM");
  assert.equal(noticeReason({ ...BASE, ...slot }, "sprinter", now), "");
  assert.deepEqual((await run({ ...BASE, class: "sprinter", passengers: "8", ...slot }, ON, new Date(now))).result, { kind: "price", reason: "", hold: "" });
});

await test("the handler refuses a Sprinter pay post under 3 hours away with the sprinter-notice code before Stripe", async () => {
  const { POST } = await import("../api/book.mjs");
  const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(ny.formatToParts(new Date(realNow() + 2.5 * 3600000)).map(({ type, value }) => [type, value]));
  const fields = { ...BASE, class: "sprinter", date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100" };
  const res = await POST(new Request("https://www.nycluxride.com/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "https://www.nycluxride.com" }, body: JSON.stringify(fields) }));
  const body = await res.json();
  assert.deepEqual([res.status, body], [422, { kind: "invalid", code: "sprinter-notice", field: "class", text: ERRORS["sprinter-notice"].text }]);
  seenErrors.add(body.code);
});

await test("the handler refuses a trip from a place to the same place before Stripe, while checkTrip still reads one, so a saved booking with it opens and can be edited", async () => {
  const { POST } = await import("../api/book.mjs");
  const later = new Date(realNow() + 5 * 86400000).toISOString().slice(0, 10);
  const fields = { ...FROM_JFK, to_text: FROM_JFK.from_text, to_id: "jfk-t4", date: later, name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100" };
  const res = await POST(new Request("https://www.nycluxride.com/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "https://www.nycluxride.com" }, body: JSON.stringify(fields) }));
  const body = await res.json();
  assert.deepEqual([res.status, body], [422, { kind: "invalid", code: "same-place", field: "to_text", text: "The drop-off is the same as the pickup. Change one, or choose By the hour." }]);
  seenErrors.add(body.code);
  await isQuote({ ...FROM_JFK, to_text: FROM_JFK.from_text, to_id: "jfk-t4" }, "airport-to-airport");
  await isQuote({ ...BASE, to_text: MANHATTAN, to_id: "" }, "no-airport");
  assert.equal(REASONS["airport-to-airport"].text, "We can't price this trip online. We'll send you a price.");
});

await test("the handler refuses a First Class pay post under 90 minutes away with the first-notice code before Stripe, in a one-way trip, a round trip and by the hour", async () => {
  const { POST } = await import("../api/book.mjs");
  const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const at = (ms) => Object.fromEntries(ny.formatToParts(new Date(realNow() + ms)).map(({ type, value }) => [type, value]));
  const p = at(60 * 60000);
  const later = at(5 * 3600000);
  const who = { name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100" };
  const when = { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  for (const fields of [{ ...BASE, class: "first", ...when, ...who }, { ...BASE, class: "first", ...when, return: "1", return_date: `${later.year}-${later.month}-${later.day}`, return_time: `${later.hour}:${later.minute}`, ...who }, { ...HOURLY, class: "first", vehicle: "first", ...when, ...who }]) {
    const res = await POST(new Request("https://www.nycluxride.com/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "https://www.nycluxride.com" }, body: JSON.stringify(fields) }));
    const body = await res.json();
    assert.deepEqual([res.status, body], [422, { kind: "invalid", code: "first-notice", field: "class", text: ERRORS["first-notice"].text }], fields.trip_type);
    seenErrors.add(body.code);
  }
  assert.equal(ERRORS["first-notice"].text, "Book First Class at least 90 minutes ahead. Choose a later pickup or another car, or send us the trip.");
});

await test("readSettings reads payments and blackout dates only, the old tax settings are gone", () => {
  const settings = readSettings({ PAYMENTS_ENABLED: "true", SALES_TAX_RATE_ID: "txr_test0000000000", SALES_TAX_PERCENT: "8.875" });
  assert.deepEqual(settings, { paymentsEnabled: true, blackout: [], blackoutBad: false });
  assert.equal(readSettings({ PAYMENTS_ENABLED: "1" }).paymentsEnabled, false);
});

await test("the New York time helper gives the recorded instants", () => {
  assert.equal(nycToUtc("2026-10-14", "07:30").toISOString(), "2026-10-14T11:30:00.000Z");
  assert.equal(nycToUtc("2026-12-01", "14:00").toISOString(), "2026-12-01T19:00:00.000Z");
  assert.equal(nycToUtc("2027-03-14", "03:30").toISOString(), "2027-03-14T07:30:00.000Z");
  assert.equal(nycToUtc("2026-11-01", "01:30").toISOString(), "2026-11-01T05:30:00.000Z");
  assert.equal(nycToUtc("2026-11-01", "02:30").toISOString(), "2026-11-01T07:30:00.000Z");
  assert.equal(nycToUtc("2027-03-14", "02:30").toISOString(), "2027-03-14T07:30:00.000Z");
});

await test("firstSlot gives the R1 examples: the first New York 10-minute slot at least 30 minutes and 5 minutes ahead, skipping the clock-change hour", () => {
  const slot = (at) => firstSlot(new Date(at));
  assert.deepEqual([MIN_NOTICE_MINUTES, AUTO_LEAD_MINUTES], [30, 5]);
  assert.deepEqual(slot("2026-10-19T10:46:20-04:00"), { date: "2026-10-19", time: "11:30" });
  assert.deepEqual(slot("2026-10-19T10:25:00-04:00"), { date: "2026-10-19", time: "11:00" });
  assert.deepEqual(slot("2026-10-19T10:25:01-04:00"), { date: "2026-10-19", time: "11:10" });
  assert.deepEqual(slot("2026-10-19T23:16:00-04:00"), { date: "2026-10-20", time: "00:00" });
  assert.deepEqual(slot("2026-12-31T23:30:00-05:00"), { date: "2027-01-01", time: "00:10" });
  assert.equal(`${formatDate("2027-01-01")}, ${formatTime("00:10")}`, "Fri, Jan 1, 2027, 12:10 AM");
  assert.deepEqual(slot("2026-11-01T00:30:00-04:00"), { date: "2026-11-01", time: "02:00" });
  assert.deepEqual(slot("2026-11-01T01:20:00-04:00"), { date: "2026-11-01", time: "02:00" });
  assert.deepEqual(slot("2026-11-01T01:20:00-05:00"), { date: "2026-11-01", time: "02:00" });
  assert.deepEqual(slot("2026-11-01T01:40:00-05:00"), { date: "2026-11-01", time: "02:20" });
  assert.deepEqual(slot("2027-03-14T01:00:00-05:00"), { date: "2027-03-14", time: "01:40" });
  assert.deepEqual(slot("2027-03-14T01:28:00-05:00"), { date: "2027-03-14", time: "03:10" });
  assert.deepEqual(firstSlot(Date.parse("2026-10-19T14:46:20Z")), { date: "2026-10-19", time: "11:30" });
});

await test("firstSlot is always bookable online in the four 30 minute classes: a 10-minute slot 35 to 45 minutes ahead, or 2:00 AM after the fall-back hour, never short notice and never in a clock-change hour", async () => {
  const { trip } = await run(BASE);
  let count = 0;
  for (const start of ["2026-10-19T00:00:00Z", "2026-10-31T16:00:00Z", "2027-03-13T16:00:00Z", "2026-12-31T16:00:00Z"]) {
    for (let now = Date.parse(start); now < Date.parse(start) + 86400000; now += 67000, count++) {
      const { date, time } = firstSlot(now);
      const at = `${new Date(now).toISOString()} gives ${date} ${time}`;
      const ahead = nycToUtc(date, time).getTime() - now;
      assert.match(time, /^([01]\d|2[0-3]):[0-5]0$/, at);
      assert.ok(ahead >= (MIN_NOTICE_MINUTES + AUTO_LEAD_MINUTES) * 60000, at);
      assert.ok(ahead < 45 * 60000 || (date === "2026-11-01" && time === "02:00"), at);
      for (const cls of ["suv", "premium", "sedan", "electric"]) assert.deepEqual(checkTrip({ ...trip, class: cls, date, time }, now, ON), { kind: "price", reason: "", hold: "" }, `${cls} ${at}`);
      assert.equal(checkTrip({ ...trip, class: "first", date, time }, now, ON).hold, "", at);
    }
  }
  assert.ok(count > 5000, String(count));
});

await test("bookingRef is stable for one nonce, differs for another, depends on the server key, and is 8 digits with no leading zero", () => {
  const nonce = "4f6c2a8e-1b3d-4e5f-9a7b-0c1d2e3f4a5b";
  assert.equal(bookingRef(nonce), bookingRef(nonce));
  assert.notEqual(bookingRef(nonce), bookingRef(`${nonce}x`));
  const plain = bookingRef(nonce);
  process.env.BOOKING_REF_SECRET = "k".repeat(32);
  assert.notEqual(bookingRef(nonce), plain);
  assert.equal(bookingRef(nonce), bookingRef(nonce));
  delete process.env.BOOKING_REF_SECRET;
  assert.equal(bookingRef(nonce), plain);
  assert.equal(String(REF), String(/^[1-9]\d{7}$/));
  const refs = new Set();
  for (let i = 0; i < 2000; i++) {
    const ref = bookingRef(`nonce-${i}-0123456789abcdef`);
    assert.match(ref, /^[1-9]\d{7}$/, "8 digits with no leading zero");
    assert.ok(REF.test(ref), ref);
    refs.add(ref);
  }
  assert.ok(refs.size > 1995, `${refs.size} distinct references from 2000 nonces`);
  assert.deepEqual([...new Set([...refs].map((ref) => ref[0]))].sort().join(""), "123456789");
});

await test("formatDate and formatTime write by hand with ordinary spaces", () => {
  assert.equal(formatDate("2026-10-14"), "Wed, Oct 14, 2026");
  assert.equal(formatDate("2026-10-15"), "Thu, Oct 15, 2026");
  assert.equal(formatTime("12:40"), "12:40 PM");
  assert.equal(formatTime("00:05"), "12:05 AM");
  assert.equal(formatTime("23:45"), "11:45 PM");
  for (const text of [formatDate("2026-10-14"), formatTime("07:30")]) assert.ok(!/[\u202f\u00a0]/.test(text), JSON.stringify(text));
});

const MESSAGE = [
  "Hi NYC LUX RIDE, I would like to book this trip.",
  "Reference: 48213590",
  "Trip: Round trip",
  "Pickup: John F. Kennedy (JFK), Terminal 4",
  "Stop 1: 277 Bedford Ave, Brooklyn, NY 11211 (Brooklyn)",
  "Drop-off: The New York EDITION, Madison Avenue",
  "Date: Wed, Oct 14, 2026",
  "Time: 7:30 AM",
  "Flight: DL 401",
  "Return: Sun, Oct 18, 2026, 6:00 PM",
  "Passengers: 2",
  "Vehicle: Executive Luxury Sprinter",
  "Meet and greet: Yes",
  "Total shown: $1,234.50",
].join("\n");

await test("composeMessage writes the 7.5 lines in order, the area of typed text with a known area, and the total shown", async () => {
  const { trip } = await run({ ...FROM_JFK, stop1_text: BROOKLYN, to_text: "The New York EDITION, Madison Avenue", class: "sprinter", meet: "1", flight: "DL 401", return: "1", return_date: "2026-10-18", return_time: "18:00" });
  assert.equal(composeMessage(trip, "48213590", 123450), MESSAGE);
  assert.equal(composeMessage(trip, "", undefined), MESSAGE.split("\n").filter((line) => !line.startsWith("Reference") && !line.startsWith("Total")).join("\n"));
  assert.equal(composeMessage({ ...trip, tip: "custom", tip_amount: "500" }, "48213590", 123450), MESSAGE.replace("Meet and greet: Yes\n", "Meet and greet: Yes\nTip: $500.00\n"));
});

await test("flight numbers: an airline code and a number like BA 117, B6 1234, DL-401 or AAL123 pass, while one letter, digits only or a trailing extra number are refused with the airline code message, on the ride out and the return, and pay.js checks the same pattern", async () => {
  for (const flight of ["BA 117", "BA117", "B6 1234", "6E 21", "DL-401", "dl401", "AAL123", "UA 1234A"]) assert.equal((await run({ ...FROM_JFK, flight })).result.kind, "price", flight);
  for (const flight of ["X", "117", "AA 1234 5", "AAAA 1", "BA", "BA 12345", "11 7"]) await isError({ ...FROM_JFK, flight }, "flight");
  for (const return_flight of ["117", "X"]) await isError({ ...BASE, return: "1", return_date: "2026-10-18", return_time: "18:00", return_flight }, "return_flight");
  assert.equal((await run({ ...BASE, return: "1", return_date: "2026-10-18", return_time: "18:00", return_flight: "B6 1234" })).result.kind, "price");
  assert.deepEqual([ERRORS.flight.text, ERRORS.return_flight.text], ["Type the airline code and flight number, like BA 117.", "Type the return airline code and flight number, like BA 117."]);
  const pay = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((n) => /^pay\..*\.js$/.test(n))), "utf8");
  assert.ok(pay.includes("bf=k=>fv(k)&&!/^(?:[A-Za-z]\\d|\\d[A-Za-z]|[A-Za-z]{2,3})\\s?-?\\d{1,4}[A-Za-z]?$/.test(fv(k))"), "the form marks the field with the server's pattern");
  assert.ok(pay.includes('!/^(?:[A-Z]\\d|\\d[A-Z]|[A-Z]{2,3})\\d{1,4}[A-Z]?$/.test(v)') && pay.includes('n=v.replace(/^([A-Z]\\d|\\d[A-Z]|[A-Z]{2,3})(?=\\d)/,m=>m+" ")'), "the lookup never splits 117 into 11 7");
});

await test("a round trip message says Round trip above its Return line, and a return with no valid date or time keeps One way with no Return line", async () => {
  const { trip } = await run({ ...FROM_JFK, to_text: "The New York EDITION, Madison Avenue", class: "suv", return: "1", return_date: "2026-10-18", return_time: "18:00" });
  const lines = composeMessage(trip, "48213590").split("\n");
  assert.deepEqual([lines[2], lines.filter((line) => line.startsWith("Trip:")).length, lines.find((line) => line.startsWith("Return:"))], ["Trip: Round trip", 1, "Return: Sun, Oct 18, 2026, 6:00 PM"]);
  for (const change of [{ return: false }, { return_date: "" }, { return_time: "" }, { return_time: "25:00" }]) {
    const text = composeMessage({ ...trip, ...change }, "48213590");
    assert.ok(text.includes("\nTrip: One way\n") && !text.includes("Round trip") && !text.includes("Return:"), JSON.stringify(change));
  }
});

await test("an hourly message names the hours and the vehicle and has no drop-off, stop or return line", async () => {
  const { trip } = await run({ ...HOURLY, class: "premium", hours: "4", to_text: "JFK", stop1_text: "x", return: "1", return_date: "2026-10-18", return_time: "18:00" });
  assert.equal(
    composeMessage(trip, "48213590", 47040),
    ["Hi NYC LUX RIDE, I would like to book this trip.", "Reference: 48213590", "Trip: By the hour, 4 hours", "Pickup: 350 5th Ave, New York, NY 10118 (Manhattan)", "Date: Wed, Oct 14, 2026", "Time: 7:30 AM", "Passengers: 2", "Vehicle: Cadillac Escalade ESV (Business Premium SUV)", "Total shown: $470.40"].join("\n"),
  );
});

await test("the WhatsApp, email and phone links: encoded message, %20 in the email, no links without a trip", async () => {
  const { trip } = await run(BASE);
  const text = composeMessage(trip, "48213590", 18500);
  const links = contactLinks(trip, "48213590", 18500);
  assert.equal(links.whatsapp, `https://wa.me/16467750556?text=${encodeURIComponent(text)}`);
  assert.equal(links.mailto, `mailto:info@nycluxride.com?subject=Booking%20request%2048213590&body=${encodeURIComponent(text)}`);
  assert.equal(links.tel, "tel:+16467750556");
  assert.ok(!links.mailto.includes("+"));
  assert.ok(text.endsWith("Total shown: $185.00"));
  assert.deepEqual(contactLinks(), {});
  const tipped = composeMessage({ ...trip, tip: 20 }, "48213590", 22600).split("\n");
  assert.deepEqual(tipped.slice(-2), ["Tip: 20%", "Total shown: $226.00"]);
  assert.ok(!composeMessage({ ...trip, tip: 0 }, "48213590", 18500).includes("Tip"));
  const custom = composeMessage({ ...trip, tip: "custom", tip_amount: "40" }, "48213590", 22500).split("\n");
  assert.deepEqual(custom.slice(-2), ["Tip: $40.00", "Total shown: $225.00"]);
  assert.equal(custom.filter((line) => line.startsWith("Tip")).length, 1);
  for (const tip_amount of ["0", "", "abc"]) assert.ok(!composeMessage({ ...trip, tip: "custom", tip_amount }, "48213590", 18500).includes("Tip"), tip_amount);
});

await test("readInput keeps the new fields, drops the old ones, and hourly drops the drop-off, the stops and the return", async () => {
  const trip = readInput({ ...BASE, from: "jfk", to: "manhattan", from_zone: "jfk", stop1_text: "s1", stop2_text: "s2", return: "1", return_date: "2026-10-18", return_time: "18:00", return_flight: "DL 402" });
  assert.deepEqual([trip.from, trip.to, trip.from_zone], ["", "", undefined]);
  const KEYS = "trip_type from_text from_id from_ticket stop1_text stop1_id stop1_ticket stop2_text stop2_id stop2_ticket to_text to_id to_ticket return_from_text return_from_id return_from_ticket return_to_text return_to_id return_to_ticket date time flight return return_date return_time return_flight passengers seats dogs bags hours class vehicle suvVehicle sprinterVehicle meet tip tip_amount action nonce nlr_hp route from to ends legs meetOffered details";
  assert.deepEqual(Object.keys(trip).sort(), KEYS.split(" ").sort());
  assert.deepEqual([trip.stop1_text, trip.stop2_text, trip.return, trip.return_date, trip.return_time, trip.return_flight], ["s1", "s2", true, "2026-10-18", "18:00", "DL 402"]);
  const hourly = readInput({ ...HOURLY, to_text: "JFK", to_id: "jfk", stop1_text: "s1", return: "1", return_date: "2026-10-18", return_time: "18:00" });
  assert.deepEqual([hourly.to_text, hourly.to_id, hourly.stop1_text, hourly.return, hourly.return_date], ["", "", "", false, ""]);
  const one = readInput({ ...BASE, hours: "99", vehicle: "premium" });
  assert.deepEqual([one.hours, one.vehicle], ["", ""]);
  assert.equal(readInput({ ...BASE, return: "on" }).return, false);
  assert.equal("event" in readInput({ ...HOURLY, class: "sprinter", event: "1" }), false);
});

await test("hourly vehicle: suv with an suv-* key keeps it, otherwise the class default", () => {
  assert.equal(readInput({ ...HOURLY, class: "suv", vehicle: "suv-denali" }).vehicle, "suv-denali");
  assert.equal(readInput({ ...HOURLY, class: "suv", vehicle: "sedan" }).vehicle, "suv-suburban");
  assert.equal(readInput({ ...HOURLY, class: "suv", vehicle: "nope" }).vehicle, "suv-suburban");
  assert.equal(readInput({ ...HOURLY, class: "first", vehicle: "suv-denali" }).vehicle, "first");
  assert.equal(readInput({ ...HOURLY, class: "first", vehicle: "suv-denali" }).suvVehicle, "suv-denali");
  assert.equal(readInput({ ...HOURLY, class: "sprinter" }).vehicle, "sprinter-executive");
});

await test("the flight is kept only at an airport pickup, the return flight only when the drop-off is an airport", async () => {
  assert.equal((await run({ ...BASE, flight: "DL 401" })).trip.flight, "");
  assert.equal((await run({ ...FROM_JFK, flight: "DL 401" })).trip.flight, "DL 401");
  assert.equal((await run({ ...FROM_JFK, from_text: "Westchester County (HPN)", from_id: "hpn", flight: "DL 401" })).trip.flight, "DL 401");
  assert.equal((await run({ ...FROM_JFK, flight: "DL#401", from_text: MANHATTAN, from_id: "", to_text: "JFK" })).result.kind, "price");
  const back = { return: "1", return_date: "2026-10-18", return_time: "18:00", return_flight: "DL 402" };
  assert.equal((await run({ ...BASE, ...back })).trip.return_flight, "DL 402");
  assert.equal((await run({ ...FROM_JFK, ...back })).trip.return_flight, "");
});

await test("strings are cleaned and cut to 200 code points, ids must match the id pattern, tickets the ticket pattern", () => {
  const trip = readInput({ ...BASE, from_text: `  ${"A".repeat(250)}  `, passengers: " 02 ", from_id: "JFK", to_id: "a".repeat(25), from_ticket: "v1.short.mac", to_ticket: `v1.${"a".repeat(513)}.${"b".repeat(43)}` });
  assert.equal(trip.from_text, "A".repeat(200));
  assert.equal(trip.passengers, "2");
  assert.deepEqual([trip.from_id, trip.to_id, trip.from_ticket, trip.to_ticket], ["", "", "", ""]);
  const good = `v1.${"a".repeat(40)}.${"b".repeat(43)}`;
  assert.equal(readInput({ ...BASE, from_ticket: good }).from_ticket, good);
  const longest = `v1.${"a".repeat(512)}.${"b".repeat(43)}`;
  assert.deepEqual([longest.length, readInput({ ...BASE, to_ticket: longest }).to_ticket], [559, longest]);
  assert.equal(readInput({ ...BASE, from_id: "jfk-t4" }).from_id, "jfk-t4");
  assert.equal(readInput({ ...BASE, from_text: "350 Fifth Avenue\ud800" }).from_text, "350 Fifth Avenue");
  assert.equal(readInput({ ...BASE, from_text: "a\nb\u202ec\u2066d\u0000e" }).from_text, "a b c d e");
  const emoji = `${"A".repeat(199)}\u{1F600}`;
  assert.equal(readInput({ ...BASE, from_text: emoji }).from_text, emoji);
  assert.equal(readInput({ ...BASE, from_text: `${"A".repeat(200)}\u{1F600}` }).from_text, "A".repeat(200));
  for (const from_text of ["350 Fifth Avenue\ud800", emoji, "x\u0000y\u2028z", "\udbff\udbff"]) assert.doesNotThrow(() => contactLinks(readInput({ ...BASE, from_text }), "48213590"));
});

await test("a local id counts only when the box text equals its label, the browser can never claim a zone", async () => {
  assert.equal((await run({ ...BASE, to_text: "John F Kennedy Blvd", to_id: "jfk" })).result.reason, "unplaced");
  assert.equal((await run({ ...BASE, to_text: "Somewhere in Ohio", to_id: "jfk" })).result.reason, "unplaced");
  assert.equal((await run({ ...BASE, from_zone: "manhattan", to_zone: "jfk", from_text: "350 5th Ave" })).result.reason, "unplaced");
  assert.equal((await run({ ...BASE, to_text: "john f. kennedy (jfk)", to_id: "jfk" })).trip.ends.to.id, "jfk");
});

await test("a one way trip that was never resolved is never priced", () => {
  assert.deepEqual(checkTrip(readInput(BASE), NOW, ON), { kind: "quote", reason: "unplaced", field: "from_text" });
  const hourly = checkTrip(readInput(HOURLY), NOW, ON);
  assert.equal(hourly.kind, "quote");
});

await test("tip, nonce, meet and non-string fields", () => {
  assert.deepEqual(["", "0", "10", "15", "20", "7", "custom", "Custom"].map((tip) => readInput({ tip }).tip), [0, 0, 10, 15, 20, null, "custom", null]);
  assert.equal(readInput({}).tip, 0);
  assert.deepEqual(["40", "040", " 40 ", "0", "", "40.5", "$40"].map((tip_amount) => readInput({ tip: "custom", tip_amount }).tip_amount), ["40", "40", "40", "0", "", "40.5", "$40"]);
  assert.deepEqual(["", "0", "20", "x"].map((tip) => readInput({ tip, tip_amount: "40" }).tip_amount), ["", "", "", ""]);
  assert.equal(readInput({}).tip_amount, "");
  assert.equal(readInput({ nonce: "short" }).nonce, "");
  assert.equal(readInput({ nonce: "4f6c2a8e-1b3d-4e5f-9a7b-0c1d2e3f4a5b" }).nonce, "4f6c2a8e-1b3d-4e5f-9a7b-0c1d2e3f4a5b");
  assert.equal(readInput({ meet: "yes" }).meet, false);
  const fields = Object.create({ trip_type: "one" });
  fields.from_text = 7;
  const trip = readInput(fields);
  assert.deepEqual([trip.trip_type, trip.from_text], ["", ""]);
});

await test("receipt: new sessions rebuild the checkout lines with one Service fee line from tax_cents, sessions paid with a Black Car Fund line keep their sales tax and Black Car Fund lines, legacy sessions keep their gratuity and sales tax lines", () => {
  const meta = { ref: "48213590", service: "airport", direction: "to-airport", airport: "jfk", class: "suv", legs: "1", date: "2026-10-15", time: "12:40", fare_cents: "15379", tax_cents: "1845", tolls_cents: "1276", meet_cents: "0", tip_percent: "15", tip_cents: "2307", total_cents: "20807" };
  const out = receipt(meta, ON);
  assert.equal(out.summary, "Thu, Oct 15, 2026, 12:40 PM. To JFK, Business SUV.");
  assert.deepEqual(pairs(out.lines), [...LEG, ["Tip for your driver (15%)", 2307]]);
  assert.deepEqual(out.notes, [NOTES.included, POLICY.later.airport]);
  assert.equal(out.value, 15379);
  assert.equal(out.lines.reduce((sum, item) => sum + item.cents, 0), Number(meta.total_cents));
  const before = { ...meta, fare_cents: "15500", tax_cents: "1376", bcf_cents: "349", tolls_cents: "1275", tip_cents: "2325", total_cents: "20825" };
  assert.deepEqual(pairs(receipt(before, ON).lines), [...OLD_LEG, ["Tip for your driver (15%)", 2325]]);
  assert.deepEqual(pairs(shownLines(receipt(before, ON).lines)), [["Fare", 15500], ["Taxes and fees", 1725], ["Tolls", 1275], ["Tip for your driver (15%)", 2325]]);
  assert.deepEqual(pairs(receipt({ ...before, tax_cents: "0", bcf_cents: "379" }, ON).lines).slice(1, 2), [["Black Car Fund", 379]]);
  assert.equal(receipt({ ...meta, legs: "2", direction: "from-airport" }, ON).summary, "Thu, Oct 15, 2026, 12:40 PM. Business SUV, 2 airport transfers.");
  const custom = receipt({ ...meta, tip_percent: "0", tip_cents: "4000", total_cents: "22500" }, ON);
  assert.deepEqual(pairs(custom.lines), [...LEG, ["Tip for your driver", 4000]]);
  assert.equal(custom.value, 15379);
  const unlabeled = { ...meta, tip_cents: "4000" };
  delete unlabeled.tip_percent;
  assert.deepEqual(pairs(receipt(unlabeled, ON).lines).at(-1), ["Tip for your driver", 4000]);
  const hourly = receipt({ ref: "48213590", service: "hourly", class: "premium", vehicle: "premium", hours: "4", date: "2026-12-01", time: "14:00", fare_cents: "42000", tax_cents: "5040", tolls_cents: "0", meet_cents: "0", tip_cents: "0", tip_percent: "0" }, ON);
  assert.equal(hourly.summary, "Tue, Dec 1, 2026, 2:00 PM. By the hour, Cadillac Escalade ESV (Business Premium SUV), 4 hours.");
  assert.deepEqual(pairs(hourly.lines), [["Fare, 4 hours", 42000], ["Service fee", 5040]]);
  assert.deepEqual(pairs(receipt({ ref: "48213590", service: "hourly", class: "premium", vehicle: "premium", hours: "4", date: "2026-12-01", time: "14:00", fare_cents: "42000", tax_cents: "3728", bcf_cents: "945", tolls_cents: "0", meet_cents: "0", tip_cents: "0", tip_percent: "0" }, ON).lines), [["Fare, 4 hours", 42000], ["NYC sales tax", 3728], ["Black Car Fund", 945]]);
  assert.deepEqual(hourly.notes, [POLICY.later.hourly]);
  const legacy = { ref: "10000001", service: "transfer", direction: "from-airport", airport: "jfk", class: "suv", date: "2026-10-14", time: "07:30", fare_cents: "16500", meet_cents: "2500", gratuity_cents: "3300", tax_cents: "1686", total_cents: "23986" };
  assert.deepEqual(pairs(receipt(legacy, ON).lines), [["Fare", 16500], ["Meet and greet", 2500], ["Tip for your driver (20%)", 3300], ["Sales tax", 1686]]);
  assert.deepEqual(pairs(receipt({ ...legacy, tax_cents: "0" }, ON, 1700).lines).at(-1), ["Sales tax", 1700]);
  assert.deepEqual(pairs(receipt({ ...legacy, tax_cents: "0" }, ON).lines).length, 3);
  assert.deepEqual(receipt({}, ON), { summary: "", lines: [], value: 0, notes: [NOTES.included, POLICY.later.airport] });
});

await test("shownLines, the display of the price box, the confirmation page and the emails: one Service fee line in the place of the fees, Tolls for the tolls, every other line and the total as charged, the charged lines untouched, and a session paid with sales tax and the Black Car Fund shows them as one Taxes and fees line", async () => {
  assert.deepEqual([LABELS.fee, LABELS.taxes, LABELS.tollsShort, LABELS.tax, LABELS.bcf, LABELS.tolls], ["Service fee", "Taxes and fees", "Tolls", "NYC sales tax", "Black Car Fund", "Tolls and airport fees"]);
  const price = await priced({ ...FROM_JFK, meet: "1", tip: "15", passengers: "3", infant_seats: "1", booster_seats: "1" });
  const charged = JSON.parse(JSON.stringify(price.lines));
  const shown = shownLines(price.lines);
  assert.deepEqual(pairs(shown), [["Fare", 15379], ["Service fee", 1845], ["Tolls", 1276], ["Meet and greet", 2500], ["Child seats (2 x $20.00)", 4000], ["Tip for your driver (15%)", 2307]]);
  assert.equal(1845, price.fee);
  assert.deepEqual(price.lines, charged);
  const paidBefore = receipt({ ref: "48213590", service: "hourly", class: "premium", vehicle: "premium", hours: "4", date: "2026-12-01", time: "14:00", fare_cents: "42000", tax_cents: "3728", bcf_cents: "945", tolls_cents: "0", meet_cents: "0", tip_cents: "0", tip_percent: "0" }, ON).lines;
  const paidNow = receipt({ ref: "48213590", service: "hourly", class: "premium", vehicle: "premium", hours: "4", date: "2026-12-01", time: "14:00", fare_cents: "42000", tax_cents: "5040", tolls_cents: "0", meet_cents: "0", tip_cents: "0", tip_percent: "0" }, ON).lines;
  for (const lines of [price.lines, (await priced(HOURLY)).lines, paidNow, paidBefore]) {
    const sum = (list) => list.reduce((total, item) => total + item.cents, 0);
    assert.equal(sum(shownLines(lines)), sum(lines));
    assert.equal(shownLines(lines).filter((item) => item.label === (lines === paidBefore ? "Taxes and fees" : "Service fee")).length, 1);
    assert.ok(!shownLines(lines).some((item) => /sales tax|Black Car Fund|airport fees|%\)$/.test(item.label) && !item.label.startsWith("Tip for your driver")), JSON.stringify(shownLines(lines)));
  }
  assert.deepEqual(pairs(shownLines(paidBefore)), [["Fare, 4 hours", 42000], ["Taxes and fees", 4673]]);
  assert.deepEqual(pairs(shownLines(paidNow)), [["Fare, 4 hours", 42000], ["Service fee", 5040]]);
  assert.deepEqual(pairs(shownLines((await priced(HOURLY)).lines)), [["Fare, 3 hours", 25500], ["Service fee", 3060]]);
  const legacy = receipt({ ref: "10000001", service: "transfer", direction: "from-airport", airport: "jfk", class: "suv", date: "2026-10-14", time: "07:30", fare_cents: "16500", meet_cents: "2500", gratuity_cents: "3300", tax_cents: "1686", total_cents: "23986" }, ON);
  assert.deepEqual(shownLines(legacy.lines), legacy.lines);
  assert.deepEqual(shownLines([]), []);
});

await test("fill replaces every named placeholder and leaves unknown ones", () => {
  assert.equal(fill("Booking request {ref}", { ref: "48213590" }), "Booking request 48213590");
  assert.equal(fill("{a} and {b}", { a: 1 }), "1 and {b}");
});

await test("readInput fills trip.details with the limits and defaults of 4.9.1", () => {
  assert.deepEqual(readInput(BASE).details, { rider: "me", name: "", email: "", phone: "", phone_cc: "US", reach: "phone", pname: "", pphone: "", pphone_cc: "", sign: "", notes: "" });
  assert.deepEqual(["phone_cc", "pphone_cc"].map((key) => readInput({ ...BASE, rider: "other", phone_cc: "gb", pphone_cc: "" }).details[key]), ["GB", "US"]);
  assert.deepEqual(["phone_cc", "pphone_cc"].map((key) => readInput({ ...BASE, phone_cc: "", pphone_cc: "GB" }).details[key]), ["US", ""]);
  assert.equal(readInput({ ...BASE, phone_cc: "ZZ" }).details.phone_cc, "ZZ");
  const long = (n) => "x".repeat(n);
  const d = readInput({ ...BASE, rider: long(20), name: long(90), email: long(300), phone: long(40), reach: long(20), pname: long(90), pphone: long(40), sign: long(60), notes: long(600) }).details;
  assert.deepEqual([d.rider, d.name, d.email, d.phone, d.reach, d.pname, d.pphone, d.sign, d.notes].map((v) => v.length), [8, 80, 254, 32, 16, 0, 0, 45, 500]);
  const o = readInput({ ...BASE, rider: "other", pname: ` ${long(90)} `, pphone: long(40), notes: "Two cases\nand a stroller\tplease", name: 42 }).details;
  assert.deepEqual([o.rider, o.pname.length, o.pphone.length, o.notes, o.name], ["other", 80, 32, "Two cases\nand a stroller please", ""]);
  assert.equal(readInput({ ...BASE, notes: "Child seat\r\n\r\nTwo large bags\rCall on arrival" }).details.notes, "Child seat\nTwo large bags\nCall on arrival");
  const ch = (n) => String.fromCharCode(n);
  assert.deepEqual([readInput({ ...BASE, name: `${ch(0x200b)}${ch(0x200b)}` }).details.name, readInput({ ...BASE, name: `Kenn${ch(0xad)}edy` }).details.name, readInput({ ...BASE, sign: ch(0xfeff) }).details.sign], ["", "Kennedy", ""]);
  assert.equal(readInput({ ...BASE, phone: `${ch(0x200e)}+1 212${ch(0x2011)}555${ch(0x2011)}0100${ch(0x200e)}` }).details.phone, "+1 212 555 0100");
  assert.deepEqual(["phone", "pphone"].map((key) => readInput({ ...BASE, rider: "other", phone: "(212) 555-0100", pphone: "07700 900123", pphone_cc: "GB" }).details[key]), ["+1 212 555 0100", "+44 7700 900123"]);
  assert.equal(readInput({ ...BASE, phone: "555-0100" }).details.phone, "555-0100");
  assert.deepEqual([readInput({ ...BASE, rider: "", reach: "" }).details.rider, readInput({ ...BASE, rider: "", reach: "" }).details.reach], ["me", "phone"]);
});

await test("checkDetails follows the order of 4.9.2 with JavaScript and without it", () => {
  const ok = { rider: "me", name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100", reach: "whatsapp" };
  const code = (fields, required) => {
    const r = checkDetails(readInput({ ...BASE, ...fields }), required);
    if (r) seenErrors.add(r.code);
    return r ? r.code : "";
  };
  assert.deepEqual(checkDetails(readInput({ ...BASE, ...ok }), true), null);
  assert.equal(code({ rider: "guest", reach: "sms", name: "" }, true), "rider");
  assert.equal(code({ reach: "sms", name: "" }, true), "reach");
  assert.equal(code({ ...ok, name: "A", email: "x" }, true), "name");
  assert.equal(code({ ...ok, email: "x", phone: "1" }, true), "email");
  assert.equal(code({ ...ok, phone: "1" }, true), "phone");
  assert.equal(code({ ...ok, rider: "other", pphone: "x" }, true), "pname");
  assert.equal(code({ ...ok, rider: "other", pname: "Ben Ortiz", pphone: "x" }, true), "pphone");
  assert.equal(code({ ...ok, rider: "other", pname: "Ben Ortiz", pphone: "+44 20 7946 0958" }, true), "");
  assert.equal(code({}, true), "name");
  assert.equal(code({}, false), "");
  assert.equal(code({ rider: "other" }, false), "pname");
  assert.equal(code({ rider: "other", pname: "Ben Ortiz" }, false), "pphone");
  assert.equal(code({ rider: "other", pname: "Ben Ortiz", pphone: "+1 917 555 0142" }, false), "");
  assert.equal(code({ meet: "1" }, false), "name");
  assert.equal(code({ meet: "1", sign: "Ana Lopez" }, false), "");
  assert.equal(code({ meet: "1", name: "Ana Lopez" }, false), "");
  assert.equal(code({ meet: "1", rider: "other", pname: "Ben Ortiz", pphone: "+1 917 555 0142" }, false), "");
  assert.equal(code({ name: "A" }, false), "name");
  assert.equal(code({ email: "a@b" }, false), "email");
  assert.equal(code({ phone: "12345" }, false), "phone");
  assert.equal(code({ rider: "other", pname: "Ben Ortiz", pphone: "x" }, false), "pphone");
  const ch = (n) => String.fromCharCode(n);
  const digits = (base, text) => [...text].map((d) => ch(base + Number(d))).join("");
  for (const phone of [`+44${ch(0xa0)}7700${ch(0xa0)}900123`, `+1 212${ch(0x2011)}555${ch(0x2011)}0100`, `${ch(0x202a)}+44 7700 900123${ch(0x202c)}`, `${ch(0x200e)}+44 7700 900123${ch(0x200e)}`, "+49 171/1234567", `${ch(0xff0b)}${digits(0xff10, "81")} ${digits(0xff10, "9012345678")}`, `+${digits(0x660, "971501234567")}`, `+${digits(0x6f0, "971501234567")}`, `646 ${ch(0x2013)} 775 ${ch(0x2013)} 0556`, `+1 212${ch(0x2212)}555${ch(0x2212)}0100`]) assert.equal(code({ ...ok, phone }, true), "", JSON.stringify(phone));
  assert.equal(code({ rider: "x" }, false), "rider");
  assert.equal(code({ reach: "x" }, false), "reach");
  for (const [phone, valid] of [["2125550100", true], ["(212) 555-0100", true], ["+44 20.7946.0958", true], ["555-0100", false], ["12345", false], ["+1 212 555 0100 x2", false], ["1234567890123456", false]]) assert.equal(code({ ...ok, phone }, true), valid ? "" : "phone", phone);
  const COUNTRY_CASES = [
    ["US", "1 212 555 0100", true], ["US", "+1 1 212 555 0100", true], ["US", "+1242 555 0100", true], ["US", "123 456 7890", false], ["US", "212 155 0100", false], ["US", "0207 946 0958", false],
    ["US", "+44 7700 900123", true], ["US", "0044 7700 900123", true], ["US", "011 44 7700 900123", true], ["GB", "7700 900123", true], ["GB", "07700 900123", true], ["GB", "+44 07700 900123", true],
    ["GB", "+44 (0)20 7946 0958", true], ["DE", "0171 1234567", true], ["FR", "06 12 34 56 78", true], ["AU", "0412 345 678", true], ["IT", "06 1234 5678", true], ["IT", "347 123 4567", true],
    ["BJ", "01 97 12 34 56", true], ["RU", "8 912 345 67 89", true], ["RU", "812 123 45 67", true], ["BY", "8 029 123 45 67", true], ["BY", "029 123 45 67", true], ["HU", "06 30 123 4567", true],
    ["JP", "090-1234-5678", true], ["NU", "+683 1234", true], ["GB", "7700 900", false], ["GB", "12345", false], ["IN", "98765", false], ["US", "+44 7700 900", false], ["CA", "+7 495 123 45 67", true], ["", "2125550100", true], ["ZZ", "7700 900123", false], ["ZZ", "+44 7700 900123", true],
    ["US", "+888 1234 5678", false], ["US", "call me", false], ["ZZ", "212 555 0100", false], ["GB", "+1 212 555 0100", true],
  ];
  for (const [phone_cc, phone, valid] of COUNTRY_CASES) {
    assert.equal(code({ ...ok, phone, phone_cc }, true), valid ? "" : "phone", `${phone_cc} ${phone}`);
    assert.equal(code({ ...ok, rider: "other", pname: "Ben Ortiz", pphone: phone, pphone_cc: phone_cc }, true), valid ? "" : "pphone", `passenger ${phone_cc} ${phone}`);
  }
  for (const [email, valid] of [["a.b+c@mail.example.co", true], ["o'neil@example.ie", true], ["a_b-c.d%e@example.com", true], ["john..doe@example.com", false], [".john@example.com", false], ["john.@example.com", false], ["ana@example", false], ["ana@@example.com", false], ["ana@example.c", false], [`${"a".repeat(250)}@example.com`, false]]) assert.equal(code({ ...ok, email }, true), valid ? "" : "email", email);
});

const GREENWICH = "Greenwich, CT 06830";
const PARK = "200 Park Ave, New York, NY 10166";
const MONTAUK = "1 Ocean Rd, Montauk, NY 11954";
const RALEIGH = "Raleigh, NC";
const BAR_HARBOR = "Bar Harbor, ME 04609";
const RIDE = { ...BASE, to_text: BROOKLYN, to_id: "" };
const withMock = async (fn) => {
  process.env.GOOGLE_MOCK = "true";
  try {
    return await fn();
  } finally {
    delete process.env.GOOGLE_MOCK;
  }
};

await test("the owner's distance and time rates and limits are in api/_rates.mjs, in cents, with a rate for every class but the VIP First Class SUV and every Sprinter, and no list of areas a ride must start or end in", () => {
  assert.deepEqual(DISTANCE_RATES, {
    suv: { base: 8500, mile: 400, minute: 65, minimum: 8500 },
    premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },
    first: { base: 10500, mile: 525, minute: 90, minimum: 17000 },
    sedan: { base: 7500, mile: 300, minute: 50, minimum: 7500 },
    electric: { base: 10621, mile: 442, minute: 74, minimum: 10621 },
    "sprinter-executive": { base: 8000, mile: 900, minute: 145, minimum: 35000 },
    "sprinter-luxury-jet": { base: 9829, mile: 1106, minute: 178, minimum: 43000 },
    "sprinter-limo-10": { base: 9829, mile: 1106, minute: 178, minimum: 43000 },
    "sprinter-presidential": { base: 11200, mile: 1260, minute: 203, minimum: 49000 },
    "sprinter-limo": { base: 12114, mile: 1363, minute: 220, minimum: 53000 },
    "sprinter-white-limo": { base: 12571, mile: 1414, minute: 228, minimum: 55000 },
  });
  assert.deepEqual(RATES.LONG_RATES, {
    suv: { base: 0, mile: 410, minute: 25 },
    premium: { base: 0, mile: 470, minute: 30 },
    first: { base: 0, mile: 585, minute: 35 },
    sedan: { base: 0, mile: 370, minute: 20 },
    electric: { base: 0, mile: 514, minute: 28 },
    "sprinter-executive": { base: 7300, mile: 820, minute: 132 },
    "sprinter-luxury-jet": { base: 8969, mile: 1007, minute: 162 },
    "sprinter-limo-10": { base: 8969, mile: 1007, minute: 162 },
    "sprinter-presidential": { base: 10220, mile: 1148, minute: 185 },
    "sprinter-limo": { base: 11054, mile: 1242, minute: 200 },
    "sprinter-white-limo": { base: 11471, mile: 1289, minute: 207 },
  });
  assert.deepEqual([RATES.SHORT_MILES, RATES.LONG_MILES, RATES.FEE_PERCENT, RATES.TIME_CAP_PER_MILE, RATES.TIME_CAP_BASE], [50, 75, "12", 2.5, 10]);
  for (const [key, rate] of Object.entries(DISTANCE_RATES)) assert.equal(rate.minimum, VEHICLES[key] && VEHICLES[key].cls === "sprinter" ? Math.round((35000 * VEHICLES[key].hourly) / VEHICLES["sprinter-executive"].hourly) : key === "first" ? 17000 : rate.base, key);
  assert.deepEqual(Object.keys(DISTANCE_RATES), [...DRIVEN.filter((cls) => cls !== "sprinter").map((cls) => rateKey(cls)), ...Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter")]);
  assert.deepEqual([Object.keys(DISTANCE_RATES).includes("vip"), Object.keys(RATES.LONG_RATES).includes("vip")], [false, false]);
  assert.equal(rateKey("sprinter"), "sprinter-executive");
  for (const key of ["sprinter-luxury-jet", "sprinter-limo-10", "sprinter-presidential", "sprinter-limo", "sprinter-white-limo"]) for (const card of [DISTANCE_RATES, RATES.LONG_RATES]) for (const part of Object.keys(card[key])) assert.equal(card[key][part], Math.round((card["sprinter-executive"][part] * VEHICLES[key].hourly) / VEHICLES["sprinter-executive"].hourly), `${key} ${part}`);
  assert.ok(!("DISTANCE_AREAS" in RATES), "a ride needs no end in New York City");
  assert.ok(!("DISTANCE_LIMITS" in RATES), "a ride has no distance or time limit");
  assert.deepEqual(DISTANCE_SKIP_ZIPS, ["11430", "11371", "07114", "07608"]);
});

await test("distanceFare under SHORT_MILES is max(minimum, base + miles x per mile + billed minutes x per minute) in exact cents, with tenths of a mile and half cents rounded up, and billed minutes at most 2.5 a mile plus 10", () => {
  const CASES = [
    ["sedan", 0, 0, 7500],
    ["sedan", 46, 27, 9930],
    ["sedan", 150, 33, 13650],
    ["sedan", 150, 34, 13700],
    ["sedan", 150, 35, 13750],
    ["sedan", 314, 52, 19520],
    ["sedan", 316, 58, 19880],
    ["electric", 0, 0, 10621],
    ["electric", 46, 27, 14208],
    ["electric", 150, 35, 19841],
    ["electric", 314, 52, 28348],
    ["electric", 316, 58, 28880],
    ["suv", 0, 0, 8500],
    ["suv", 46, 27, 11705],
    ["suv", 150, 45, 17425],
    ["suv", 314, 52, 24440],
    ["premium", 9, 8, 10568],
    ["premium", 161, 20, 18748],
    ["premium", 163, 20, 18843],
    ["premium", 314, 52, 28575],
    ["first", 0, 0, 17000],
    ["first", 117, 15, 17993],
    ["first", 163, 40, 22658],
    ["first", 314, 52, 31665],
    ["sprinter", 0, 0, 35000],
    ["sprinter", 46, 27, 35000],
    ["sprinter", 125, 46, 35000],
    ["sprinter", 250, 30, 35000],
    ["sprinter", 266, 30, 36290],
    ["sprinter", 250, 45, 37025],
    ["sprinter", 314, 52, 43800],
  ];
  for (const [cls, tenths, minutes, cents] of CASES) {
    assert.equal(distanceFare(rateKey(cls), tenths, minutes), cents, `${cls} ${tenths / 10} mi ${minutes} min`);
    assert.ok(Number.isInteger(distanceFare(rateKey(cls), tenths, minutes)));
  }
  assert.deepEqual(priceDistance("suv", { tenths: 150, minutes: 45 }), { fare: 17425, fee: 2091, tolls: 0, total: 19516 });
  assert.deepEqual(priceDistance("sedan", { tenths: 46, minutes: 27 }), { fare: 9930, fee: 1192, tolls: 0, total: 11122 });
  assert.equal(distanceFare("sedan", 46, 27), 7500 + (46 * 300) / 10 + 21 * 50, "4.6 miles bills 21 of the 27 minutes");
  assert.deepEqual(priceDistance("electric", { tenths: 46, minutes: 27 }), { fare: 14208, fee: 1705, tolls: 0, total: 15913 });
  assert.equal(distanceFare("electric", 150, 35), 10621 + (150 * 442) / 10 + 35 * 74);
  assert.deepEqual(priceDistance("first", { tenths: 314, minutes: 52 }), { fare: 31665, fee: 3800, tolls: 0, total: 35465 });
  assert.equal(distanceFare("sprinter-executive", 314, 52), 8000 + (314 * 900) / 10 + 52 * 145);
  assert.deepEqual(priceDistance("sprinter-executive", { tenths: 314, minutes: 52 }), { fare: 43800, fee: 5256, tolls: 0, total: 49056 });
  assert.deepEqual(priceDistance("sprinter-executive", { tenths: 46, minutes: 27 }), { fare: 35000, fee: 4200, tolls: 0, total: 39200 });
});

await test("no limits: rides over the old 500 miles and 720 minutes are priced on the long-distance card with the time cap like any other, in every class and Sprinter", () => {
  for (const ride of [{ tenths: 5000, minutes: 720 }, { tenths: 5001, minutes: 10 }, { tenths: 10, minutes: 721 }, { tenths: 601, minutes: 181 }, { tenths: 7904, minutes: 760 }, { tenths: 27906, minutes: 2465 }]) {
    for (const key of Object.keys(DISTANCE_RATES)) {
      const price = priceDistance(key, ride);
      assert.deepEqual([price.fare, price.fee, price.total], [distanceFare(key, ride.tenths, ride.minutes), FEE(price.fare), price.fare + FEE(price.fare)], `${key} ${JSON.stringify(ride)}`);
    }
  }
  assert.equal(distanceFare("suv", 27906, 2465), RATES.LONG_RATES.suv.base + Math.round((27906 * RATES.LONG_RATES.suv.mile) / 10) + 2465 * RATES.LONG_RATES.suv.minute, "2,790.6 miles and 2,465 minutes are on the long-distance card, under the time cap");
});

await test("a one-way trip with no airport end is priced from the Google route in every class, the four True North classes at True North minus $10 and Electric Class and the Luxury Sprinter by distance and time", async () => {
  await withMock(async () => {
    const price = await priced({ ...RIDE, class: "suv" });
    assert.deepEqual(pairs(price.lines), [["Fare", 13643], ["Service fee", 1637]]);
    assert.deepEqual([price.fare, price.fee, price.tolls, price.meet, price.tip, price.total, price.value, price.service], [13643, 1637, 0, 0, 0, 15280, 13643, "distance"]);
    assert.deepEqual(price.notes, ALL_IN_NOTES);
    for (const [cls, total] of [["suv", 15280], ["premium", 18345], ["first", 23670], ["sedan", 13150], ["electric", 15913], ["sprinter", 39200]]) assert.equal((await priced({ ...RIDE, class: cls })).total, total, cls);
    for (const cls of ["suv", "premium", "first", "sedan"]) assert.equal(TN(cls, 46), [15280, 18345, 23670, 13150][["suv", "premium", "first", "sedan"].indexOf(cls)], cls);
    for (const [cls, total] of [["suv", 23320], ["premium", 27055], ["first", 35730], ["sedan", 19850], ["electric", 31750], ["sprinter", 49056]]) assert.equal((await priced({ ...RIDE, to_text: GREENWICH, class: cls })).total, total, `${cls}: Manhattan to Connecticut carries the same 12% service fee`);
    for (const [cls, fare] of [["suv", 14500], ["premium", 17500], ["first", 22500], ["sedan", 12500], ["electric", 11611], ["sprinter", 35000]]) {
      const park = await priced({ ...RIDE, to_text: PARK, class: cls });
      if (ALL_IN(cls)) {
        assert.equal(park.total, fare, `${cls}: 0.9 miles is the start, which covers the first 2 miles`);
        continue;
      }
      const rate = DISTANCE_RATES[rateKey(cls)];
      assert.deepEqual([park.fare, park.fee], [fare, FEE(fare)], cls);
      assert.equal(park.fare, Math.max(rate.minimum, rate.base + Math.round((9 * rate.mile) / 10) + 8 * rate.minute), cls);
      assert.equal(park.fare === rate.minimum, cls === "sprinter", `${cls}: only the Sprinter has a minimum above its base`);
    }
    const sprinter = await priced({ ...RIDE, class: "sprinter" });
    assert.deepEqual(pairs(sprinter.lines), [["Fare", 35000], ["Service fee", 4200]]);
    assert.deepEqual([sprinter.fare, sprinter.tolls, sprinter.total, sprinter.service, sprinter.notes], [Math.max(DISTANCE_RATES["sprinter-executive"].minimum, 8000 + (46 * 900) / 10 + 27 * 145), 0, 39200, "distance", [POLICY.later.hourly]]);
    const far = await priced({ ...RIDE, to_text: GREENWICH, class: "sprinter" });
    assert.deepEqual(pairs(far.lines), [["Fare", 8000 + (314 * 900) / 10 + 52 * 145], ["Service fee", 5256]]);
    assert.equal(far.total, 43800 + 5256);
    const { trip } = await run({ ...RIDE, class: "sprinter" });
    assert.deepEqual(["suv", "premium", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(trip, cls)), [15280, 18345, 23670, 13150, 15913, 39200]);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.reason, leg.ride]), [["manhattan", "brooklyn", "", { tenths: 46, minutes: 27 }]]);
    assert.equal(serviceLabel({ ...trip, class: "suv" }), "Business SUV, 4.6 miles and 27 min");
    assert.equal(composeMessage({ ...trip, class: "suv" }, "48213590", 15280).split("\n").at(-1), "Total shown: $152.80");
  });
});

await test("each ride of a return trip of that kind is priced from its own route and pickup time, then the service fee of each ride and the gratuity", async () => {
  await withMock(async () => {
    const back = { return: "1", return_date: "2026-10-18", return_time: "18:00" };
    const both = await priced({ ...RIDE, ...back, class: "sedan" });
    assert.deepEqual(both.legs.map((leg) => [leg.fare, leg.fee]), [[11741, 1409], [11786, 1414]]);
    assert.deepEqual(pairs(both.lines), [["Fare", 23527], ["Service fee", 2823]]);
    assert.equal(both.total, 26350);
    const far = await priced({ ...RIDE, ...back, to_text: GREENWICH, class: "sedan", tip: "15" });
    assert.deepEqual(far.legs.map((leg) => [leg.fare, leg.fee, leg.tolls]), [[17723, 2127, 0], [17768, 2132, 0]]);
    assert.deepEqual(pairs(far.lines), [["Fare", 35491], ["Service fee", 4259], ["Tip for your driver (15%)", 5324]]);
    assert.equal(far.total, 35491 + 4259 + 5324);
    const { trip } = await run({ ...RIDE, ...back, to_text: GREENWICH, class: "sedan" });
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.back, leg.ride]), [["manhattan", "outside", false, { tenths: 314, minutes: 52 }], ["outside", "manhattan", true, { tenths: 316, minutes: 58 }]]);
    assert.equal(serviceLabel(trip), "Executive Sedan, 2 rides, 63.0 miles and 110 min");
    assert.equal(serviceLabel({ ...trip, class: "electric" }), "Electric Class, 2 rides, 63.0 miles and 110 min");
    assert.equal((await priced({ ...RIDE, class: "suv", tip: "custom", tip_amount: "40" })).total, 15280 + 4000);
    assert.equal((await priced({ ...RIDE, class: "suv", tip: "20" })).total, 15280 + percentCents(13643, "20"));
  });
});

await test("guardrails: both ends outside the five boroughs is priced, over 500 miles or 720 minutes is priced too, no route keeps the no-airport request, airports keep their rules, a stop is priced over the whole route, and an airport to an address outside New York City pays at least the airport fare", async () => {
  await withMock(async () => {
    const both = await priced({ ...RIDE, from_text: "Hoboken, NJ 07030", to_text: GREENWICH });
    assert.deepEqual([both.service, both.total], ["distance", TN("suv", 168)], "New Jersey to Connecticut has no New York to New Jersey amount");
    assert.deepEqual([(await priced({ ...RIDE, to_text: RALEIGH })).total, (await priced({ ...RIDE, to_text: BAR_HARBOR })).total], [TN("suv", 5010), TN("suv", 4800)]);
    assert.equal((await priced({ ...RIDE, to_text: RALEIGH, return: "1", return_date: "2026-10-18", return_time: "18:00" })).service, "distance");
    assert.equal((await priced({ ...RIDE, to_text: MONTAUK })).total, Math.round(TN("suv", 1183) * RATES.ALL_IN_HAMPTONS_FACTOR), "Montauk is in the Hamptons");
    assert.equal((await priced({ ...RIDE, to_text: MONTAUK, class: "electric" })).fare, Math.round(distanceFare("electric", 1183, 165) * HAMPTONS_FACTOR), "Electric Class keeps HAMPTONS_FACTOR");
    const stop = await priced({ ...RIDE, stop1_text: PARK });
    assert.deepEqual([stop.service, stop.legs.length, stop.total, stop.stops, stop.tolls], ["distance", 1, TN("suv", 168) + STOP_FEE_CENTS, STOP_FEE_CENTS, 0]);
    assert.equal((await priced(BASE)).total, AIRPORT_TOTALS.suv.jfk);
    assert.equal((await priced({ ...FROM_JFK, to_text: BROOKLYN })).total, HELD("jfk-brooklyn-11211", "suv", TN("suv", 168)), "the Business SUV flat at JFK is for Manhattan, Brooklyn is priced on the route, held at True North's JFK to Williamsburg price minus $10");
    assert.equal((await priced({ ...FROM_JFK, to_text: BROOKLYN, class: "electric" })).total, AIRPORT_TOTALS.electric.jfk);
    const hoboken = await priced({ ...FROM_JFK, to_text: "Hoboken, NJ 07030" });
    assert.deepEqual([pairs(hoboken.lines), hoboken.tolls, hoboken.total, hoboken.service], [[["Fare", SPLIT(TN("suv", 168, true)).fare], ["Service fee", SPLIT(TN("suv", 168, true)).fee]], 0, TN("suv", 168, true), "distance"]);
    const electric = await priced({ ...FROM_JFK, to_text: "Hoboken, NJ 07030", class: "electric" });
    assert.ok(electric.fare > AIRPORT_FARES.electric.jfk, "the Electric Class distance fare is above the JFK floor");
    assert.equal((await priced({ ...HOURLY, from_text: BROOKLYN })).total, 28560);
  });
  await isQuote(RIDE, "no-airport");
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    await isQuote({ ...RIDE, date: "2026-10-21" }, "no-airport");
    assert.deepEqual(calls, ["https://routes.googleapis.com/directions/v2:computeRoutes", "https://routes.googleapis.com/directions/v2:computeRoutes"], "the route and its traffic-free distance are asked for together");
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("an airport typed as a street address with its ZIP code gets the airport ZIP code request and never gets a distance price", async () => {
  await withMock(async () => {
    for (const text of ["3 Brewster Rd, Newark, NJ 07114", "Terminal B, Newark, NJ 07114", "3 Brewster Rd, Newark, NJ 07114-3709", "111 Industrial Ave, Teterboro, NJ 07608"]) {
      await isQuote({ ...RIDE, to_text: text }, "airport-zip");
      await isQuote({ ...RIDE, from_text: text, to_text: MANHATTAN }, "airport-zip");
      await isQuote({ ...RIDE, to_text: text, return: "1", return_date: "2026-10-18", return_time: "18:00" }, "airport-zip");
      const { trip } = await run({ ...RIDE, to_text: text });
      assert.deepEqual([trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["", [["airport-zip", undefined]]], text);
    }
    assert.equal((await priced({ ...RIDE, to_text: "12 Washington St, Hoboken, NJ 07030", class: "suv" })).service, "distance");
    assert.equal((await priced({ ...BASE, to_text: "Newark Liberty International Airport, 3 Brewster Rd, Newark, NJ 07114", to_id: "" })).total, 19000);
  });
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    await isQuote({ ...RIDE, to_text: "3 Brewster Rd, Newark, NJ 07114", date: "2026-10-21" }, "airport-zip");
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
  await isQuote({ ...RIDE, to_text: "3 Brewster Rd, Newark, NJ 07114" }, "airport-zip");
});

await test("an address typed in the JFK or LaGuardia ZIP code without the airport's name gets the airport ZIP code request on that end, one way and by the hour, while the airport typed with its ZIP code keeps its flat rate and other unknown text keeps the ZIP code request", async () => {
  for (const [fields, field] of [[{ ...BASE, to_text: "TWA Hotel, One Idlewild Dr, Jamaica, NY 11430", to_id: "" }, "to_text"], [{ ...BASE, to_text: "Terminal B, East Elmhurst, NY 11371", to_id: "" }, "to_text"], [{ ...FROM_JFK, from_text: "Queens, NY 11430", from_id: "" }, "from_text"], [{ ...BASE, stop1_text: "1 Idlewild Dr, 11430-1234" }, "stop1_text"], [{ ...HOURLY, from_text: "TWA Hotel, One Idlewild Dr, Jamaica, NY 11430" }, "from_text"]]) {
    await isQuote(fields, "airport-zip", field);
  }
  assert.equal((await priced({ ...BASE, to_text: "TWA Hotel at JFK, Jamaica, NY 11430", to_id: "" })).total, AIRPORT_TOTALS.suv.jfk);
  assert.equal((await priced({ ...BASE, to_text: "LaGuardia Airport, East Elmhurst, NY 11371", to_id: "" })).total, AIRPORT_TOTALS.suv.lga);
  await isQuote({ ...BASE, to_text: "The Plaza Hotel", to_id: "" }, "unplaced", "to_text");
  await isQuote({ ...HOURLY, from_text: "The Plaza Hotel" }, "unplaced", "from_text");
});

await test("an address with its ZIP code typed before New York, NY or NYC is placed by that ZIP code and gets its flat airport rate or its distance price, while a house number there still asks for the ZIP code", async () => {
  for (const to_text of ["1535 Broadway, 10036 New York", "Empire State Building, 10118, NYC", "Times Square, 10036 New York, USA"]) assert.equal((await priced({ ...FROM_JFK, to_text })).total, AIRPORT_TOTALS.suv.jfk, to_text);
  assert.equal((await priced({ ...BASE, from_text: "Flushing, 11354 New York" })).total, AIRPORT_TOTALS.suv.jfk);
  await withMock(async () => assert.equal((await priced({ ...RIDE, to_text: "277 Bedford Ave, 11211 NY" })).service, "distance"));
  await isQuote({ ...FROM_JFK, to_text: "10036 Broadway, New York" }, "unplaced", "to_text");
  await isQuote({ ...FROM_JFK, to_text: "TWA Hotel, 11430 New York" }, "airport-zip", "to_text");
});

await test("the route numbers come from the server: a signed route token it issued is reused, a changed, expired or other-trip token is ignored", async () => {
  await withMock(async () => {
    const fields = { ...RIDE, date: "2026-10-22", time: "09:10", class: "suv" };
    const first = await run(fields);
    assert.match(first.trip.route, ROUTE);
    assert.deepEqual([...readRoute(first.trip.route, NOW).values()].map(({ tenths, minutes }) => [tenths, minutes]), [[46, 27], [46, 27]]);
    const key = routeKey({ address: MANHATTAN }, { address: BROOKLYN }, nycToUtc("2026-10-23", "09:10").toISOString());
    const token = signRoute([[key, 150, 45]], NOW);
    const own = await run({ ...fields, date: "2026-10-23", route: token });
    assert.deepEqual([own.trip.legs[0].ride, own.price.fare, own.price.total], [{ tenths: 150, minutes: 45 }, 16429, 18400]);
    const [head, payload, mac] = token.split(".");
    const forged = `${head}.${Buffer.from(JSON.stringify({ t: Math.floor(NOW / 1000), l: [[key, 1, 1]] })).toString("base64url")}.${mac}`;
    for (const bad of [forged, `${head}.${payload}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`, signRoute([[key, 150, 45]], NOW - 21601000), signRoute([[routeKey({ address: MANHATTAN }, { address: BROOKLYN }, nycToUtc("2026-10-24", "09:10").toISOString()), 150, 45]], NOW)]) {
      const out = await run({ ...fields, date: "2026-10-23", route: bad });
      assert.deepEqual(out.trip.legs[0].ride, { tenths: 46, minutes: 27 }, bad);
    }
    assert.equal(readInput({ ...fields, route: token }).route, token);
    for (const route of ["r1.short.mac", `v1.${payload}.${mac}`, `r1.${"a".repeat(520)}.${mac}`, 7]) assert.equal(readInput({ ...fields, route }).route, "", String(route));
  });
});

await test("receipt: a distance trip rebuilds the lines with no tolls line, the hourly after the ride note and the miles and minutes", () => {
  const meta = { ref: "48213590", service: "distance", class: "suv", legs: "1", miles: "4.6", minutes: "27", date: "2026-10-14", time: "07:30", fare_cents: "11000", tax_cents: "976", bcf_cents: "248", tolls_cents: "0", meet_cents: "0", tip_percent: "20", tip_cents: "2200", total_cents: "14424" };
  const out = receipt(meta, ON);
  assert.equal(out.summary, "Wed, Oct 14, 2026, 7:30 AM. Business SUV, 4.6 miles and 27 min.");
  assert.deepEqual(pairs(out.lines), [["Fare", 11000], ["NYC sales tax", 976], ["Black Car Fund", 248], ["Tip for your driver (20%)", 2200]]);
  assert.deepEqual(out.notes, [POLICY.later.hourly]);
  assert.equal(out.value, 11000);
  assert.equal(receipt({ ...meta, legs: "2", miles: "9.4", minutes: "58", return_date: "2026-10-18", return_time: "18:00" }, ON).summary, "Wed, Oct 14, 2026, 7:30 AM. Return Sun, Oct 18, 2026, 6:00 PM. Business SUV, 2 rides, 9.4 miles and 58 min.");
});

const SECAUCUS = "Secaucus, NJ 07094";
const JFK_ADDRESS = "John F. Kennedy International Airport, Queens, NY 11430";
const NJ_JFK = { ...BASE, from_text: SECAUCUS };
const JFK_NJ = { ...FROM_JFK, to_text: SECAUCUS };
const ROUND_TRIP = { return: "1", return_date: "2026-10-18", return_time: "18:00" };
const TAX = "NYC sales tax";
const FEE_LINE = "Service fee";

await test("an airport fare is the floor of a ride between an airport and an address outside New York City: max(AIRPORT_FARES, distanceFare), then the service fee, no tolls", () => {
  assert.deepEqual([distanceFare("suv", 250, 45), distanceFare("sedan", 250, 45), distanceFare("sedan", 90, 18)], [21425, 17250, 11100]);
  assert.deepEqual(priceDistance("suv", { tenths: 250, minutes: 45 }, "jfk"), { fare: 21425, fee: 2571, tolls: 0, total: 23996 });
  assert.deepEqual(priceDistance("sedan", { tenths: 90, minutes: 18 }, "jfk"), { fare: AIRPORT_FARES.sedan.jfk, fee: 1642, tolls: 0, total: 15324 });
  assert.equal(priceDistance("sedan", { tenths: 90, minutes: 18 }, "jfk").total, AIRPORT_TOTALS.sedan.jfk - priceLeg("sedan", "jfk").tolls, "the floor is the flat total without its tolls");
  for (const cls of DRIVEN) {
    for (const airport of RATES.FLOOR_AIRPORTS) {
      for (const [tenths, minutes] of [[0, 0], [90, 18], [250, 45], [600, 180]]) {
        const fare = Math.max(AIRPORT_FARES[rateKey(cls)][airport], distanceFare(rateKey(cls), tenths, minutes));
        assert.equal(priceDistance(rateKey(cls), { tenths, minutes }, airport).fare, fare, `${cls} ${airport} ${tenths} ${minutes}`);
      }
      assert.equal(priceDistance(rateKey(cls), { tenths: 0, minutes: 0 }, airport).fare, AIRPORT_FARES[rateKey(cls)][airport], `${cls} ${airport} floor`);
      assert.equal(priceDistance(rateKey(cls), { tenths: 600, minutes: 180 }, airport).fare, distanceFare(rateKey(cls), 600, 180), `${cls} ${airport} distance`);
    }
    for (const [tenths, minutes] of [[0, 0], [90, 18], [250, 45]]) assert.equal(priceDistance(rateKey(cls), { tenths, minutes }, "hpn").fare, distanceFare(rateKey(cls), tenths, minutes), `${cls} hpn: the Westchester price is for New York City only and is no floor`);
  }
  assert.deepEqual(priceDistance("suv", { tenths: 150, minutes: 45 }, ""), priceDistance("suv", { tenths: 150, minutes: 45 }));
});

await test("an airport trip to or from an address outside New York City is priced from the Google route, by distance with tolls and airport fees included in the all-in classes, and at the airport fare or by distance and time, whichever is higher, with no tolls line and the after the ride note in Electric Class and the Luxury Sprinter", async () => {
  await withMock(async () => {
    const floor = await priced({ ...NJ_JFK, to_text: "Newark Liberty (EWR)", to_id: "ewr", class: "electric" });
    assert.deepEqual(pairs(floor.lines), [["Fare", 20313], [FEE_LINE, 2438]]);
    assert.deepEqual([floor.fare, floor.fee, floor.tolls, floor.meet, floor.tip, floor.total, floor.value, floor.service], [AIRPORT_FARES.electric.ewr, 2438, 0, 0, 0, 22751, 20313, "distance"]);
    assert.deepEqual(floor.notes, [POLICY.later.outside]);
    const ewr = await priced({ ...NJ_JFK, to_text: "Newark Liberty (EWR)", to_id: "ewr" });
    assert.deepEqual([pairs(ewr.lines), ewr.tolls, ewr.total, ewr.service, ewr.notes], [[["Fare", 14821], [FEE_LINE, 1779]], 0, 16600, "distance", ALL_IN_AIRPORT], "Secaucus to Newark is 9.0 miles, with no floor at the Newark total");
    await vips({ ...NJ_JFK, to_text: "Newark Liberty (EWR)", to_id: "ewr" }, NJ_JFK, JFK_NJ);
    for (const cls of DRIVEN) {
      const out = await priced({ ...NJ_JFK, to_text: "Newark Liberty (EWR)", to_id: "ewr", class: cls });
      if (ALL_IN(rateKey(cls))) assert.equal(out.total, TN(rateKey(cls), 90), cls);
      else assert.equal(out.fare, AIRPORT_FARES[rateKey(cls)].ewr, cls);
    }
    assert.deepEqual(["suv", "premium", "first", "sedan"].map((cls) => TN(cls, 90)), [16600, 19775, 25650, 14250]);
    const suv = await priced(NJ_JFK);
    assert.deepEqual(pairs(suv.lines), [["Fare", 20893], [FEE_LINE, 2507]], "Secaucus, New Jersey, to JFK carries the same 12% service fee");
    assert.deepEqual([suv.fare, suv.tolls, suv.total, suv.value, suv.service], [20893, 0, 23400, 20893, "distance"]);
    assert.equal(suv.total, TN("suv", 250, true), "25.0 miles from New Jersey to New York pays the $20 crossing");
    assert.deepEqual(suv.notes, ALL_IN_AIRPORT);
    const sedan = await priced({ ...NJ_JFK, class: "sedan" });
    assert.deepEqual(pairs(sedan.lines), [["Fare", 18080], [FEE_LINE, 2170]]);
    assert.equal(sedan.total, 20250);
    const sprinter = await priced({ ...NJ_JFK, class: "sprinter" });
    assert.deepEqual([distanceFare("sprinter-executive", 250, 45), 8000 + (250 * 900) / 10 + 45 * 145, AIRPORT_FARES["sprinter-executive"].jfk], [37025, 37025, 39039]);
    assert.equal(sprinter.fare, Math.max(AIRPORT_FARES["sprinter-executive"].jfk, distanceFare("sprinter-executive", 250, 45)));
    assert.deepEqual(pairs(sprinter.lines), [["Fare", AIRPORT_FARES["sprinter-executive"].jfk], [FEE_LINE, 4685]]);
    assert.deepEqual([sprinter.fare, sprinter.tolls, sprinter.total, sprinter.service, sprinter.notes], [AIRPORT_FARES["sprinter-executive"].jfk, 0, AIRPORT_FARES["sprinter-executive"].jfk + 4685, "distance", [POLICY.later.outside]]);
    assert.equal(sprinter.total, 43724, "Secaucus to JFK in the Executive Sprinter is $437.24");
    const direct = routeKey({ address: SECAUCUS }, { address: JFK_ADDRESS }, nycToUtc("2026-10-14", "07:30").toISOString());
    const beyond = await priced({ ...NJ_JFK, class: "sprinter", route: signRoute([[direct, 350, 60]], NOW) });
    assert.deepEqual([distanceFare("sprinter-executive", 350, 60) > AIRPORT_FARES["sprinter-executive"].jfk, beyond.fare, beyond.total, beyond.service], [true, distanceFare("sprinter-executive", 350, 60), priceRide("sprinter-executive", { tenths: 350, minutes: 60 }).total, "distance"]);
    assert.deepEqual(pairs(beyond.lines), [["Fare", 48200], [FEE_LINE, 5784]]);
    assert.equal(beyond.total, 53984);
    const floored = await priced({ ...NJ_JFK, to_text: "Newark Liberty (EWR)", to_id: "ewr", class: "sprinter" });
    assert.equal(distanceFare("sprinter-executive", 90, 18), DISTANCE_RATES["sprinter-executive"].minimum);
    assert.deepEqual(pairs(floored.lines), [["Fare", AIRPORT_FARES["sprinter-executive"].ewr], [FEE_LINE, 4955]]);
    assert.deepEqual([floored.tolls, floored.total, floored.service, floored.notes], [0, AIRPORT_TOTALS["sprinter-executive"].ewr - priceLeg("sprinter-executive", "ewr").tolls, "distance", [POLICY.later.outside]]);
    const { trip } = await run({ ...NJ_JFK, class: "sprinter" });
    assert.deepEqual(["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(trip, cls)), [23400, 26975, 41376, 34850, 20250, 28001, 43724]);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.airport, leg.direction, leg.reason, leg.ride]), [["outside", "jfk", "jfk", "to-airport", "", { tenths: 250, minutes: 45 }]]);
    assert.match(trip.route, ROUTE);
    assert.deepEqual([...readRoute(trip.route, NOW).values()].map(({ tenths, minutes }) => [tenths, minutes]), [[250, 45], [250, 45]]);
    assert.equal(serviceLabel({ ...trip, class: "suv" }), "Business SUV, 25.0 miles and 45 min");
    assert.equal(composeMessage({ ...trip, class: "suv" }, "48213590", 23400).split("\n").at(-1), "Total shown: $234.00");
    assert.equal((await priced({ ...NJ_JFK, to_text: "JFK Airport, Queens, NY 11430", to_id: "" })).total, 23400);
    assert.equal((await priced({ ...NJ_JFK, to_text: "Newark Liberty International Airport, 3 Brewster Rd, Newark, NJ 07114", to_id: "" })).total, 16600);
    assert.equal((await priced({ ...FROM_JFK, from_text: "JFK Airport, Queens, NY 11430", from_id: "", to_text: SECAUCUS })).total, 23520);
  });
});

await test("a JFK pickup to New Jersey keeps the flight number, meet and greet and the gratuity of an airport trip, and a drop-off at JFK from New Jersey offers no meet and greet", async () => {
  await withMock(async () => {
    const { trip, price } = await run({ ...JFK_NJ, flight: "EK 201", meet: "1", tip: "15" });
    assert.deepEqual([trip.flight, trip.meetOffered, trip.meet, trip.legs[0].direction, trip.legs[0].airport, trip.legs[0].ride], ["EK 201", true, true, "from-airport", "jfk", { tenths: 252, minutes: 50 }]);
    assert.deepEqual(pairs(price.lines), [["Fare", 20946], [FEE_LINE, 2514], ["Meet and greet", 2500], ["Tip for your driver (15%)", 3142]]);
    assert.deepEqual([price.tolls, price.total, price.value, price.service, price.notes], [0, 29102, 23446, "distance", ALL_IN_AIRPORT]);
    assert.equal(price.tip, Math.round((20946 * 15) / 100));
    assert.equal(20946 + 2514, TN("suv", 252, true));
    const drop = await run({ ...NJ_JFK, flight: "EK 201", meet: "1" });
    assert.deepEqual([drop.trip.flight, drop.trip.meetOffered, drop.trip.meet, drop.price.meet, drop.price.total, drop.price.notes], ["", false, false, 0, 23400, ALL_IN_AIRPORT]);
    const sedan = await priced({ ...JFK_NJ, class: "sedan", tip: "15" });
    assert.deepEqual(pairs(sedan.lines), [["Fare", 18125], [FEE_LINE, 2175], ["Tip for your driver (15%)", 2719]]);
    assert.equal(sedan.total, 23019);
    const sprinter = await priced({ ...JFK_NJ, class: "sprinter", tip: "15" });
    assert.deepEqual(pairs(sprinter.lines), [["Fare", AIRPORT_FARES["sprinter-executive"].jfk], [FEE_LINE, 4685], ["Tip for your driver (15%)", 5856]], "the JFK floor holds on a pickup too");
  });
});

await test("each ride of a return trip between an airport and an address outside New York City is priced from its own route and pickup time, each with its own airport floor", async () => {
  await withMock(async () => {
    const suv = await priced({ ...NJ_JFK, ...ROUND_TRIP, return_flight: "B6 1234" });
    assert.deepEqual(suv.legs.map((leg) => [leg.fare, leg.fee, leg.tolls]), [[20893, 2507, 0], [21000, 2520, 0]]);
    assert.deepEqual(pairs(suv.lines), [["Fare", 41893], [FEE_LINE, 5027]]);
    assert.equal(suv.total, 46920);
    assert.equal(suv.total, TN("suv", 250, true) + TN("suv", 254, true));
    assert.deepEqual(suv.notes, ALL_IN_AIRPORT);
    const sedan = await priced({ ...NJ_JFK, ...ROUND_TRIP, class: "sedan" });
    assert.deepEqual(sedan.legs.map((leg) => leg.fare), [18080, 18170]);
    assert.equal(sedan.total, 40600);
    const sprinter = await priced({ ...NJ_JFK, ...ROUND_TRIP, class: "sprinter" });
    assert.deepEqual(sprinter.legs.map((leg) => leg.fare), [AIRPORT_FARES["sprinter-executive"].jfk, AIRPORT_FARES["sprinter-executive"].jfk], "each ride keeps its own JFK floor");
    assert.equal(sprinter.total, 2 * (39039 + 4685));
    const { trip } = await run({ ...NJ_JFK, ...ROUND_TRIP, return_flight: "B6 1234" });
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.back, leg.ride]), [["outside", "jfk", false, { tenths: 250, minutes: 45 }], ["jfk", "outside", true, { tenths: 254, minutes: 52 }]]);
    assert.deepEqual([trip.return_flight, serviceLabel(trip)], ["B6 1234", "Business SUV, 2 rides, 50.4 miles and 97 min"]);
  });
});

await test("guardrails of an airport trip to an address outside New York City: priced over 500 miles or 720 minutes too, an airport ZIP code address keeps its request, other airports and airport to airport are priced by distance, a stop is priced over the whole route at least at the airport fare, and no Google or no route keeps outside-city", async () => {
  await withMock(async () => {
    const LONG = { ...BASE, from_text: "John F. Kennedy (JFK)", from_id: "jfk", to_text: MONTAUK, to_id: "" };
    assert.equal((await priced(LONG)).total, Math.round(TN("suv", 1046) * RATES.ALL_IN_HAMPTONS_FACTOR), "JFK is in New York City and Montauk in the Hamptons, which keep the owner's Hamptons price with no cap");
    assert.equal((await priced(LONG)).total, 65241);
    assert.equal((await priced({ ...LONG, class: "electric" })).fare, Math.max(AIRPORT_FARES.electric.jfk, Math.round(distanceFare("electric", 1046, 125) * HAMPTONS_FACTOR)));
    assert.equal((await priced({ ...LONG, ...ROUND_TRIP })).legs[0].fare, 58251);
    assert.deepEqual((await run(LONG)).trip.legs.map((leg) => [leg.reason, leg.ride]), [["", { tenths: 1046, minutes: 125 }]]);
    const out = routeKey({ address: SECAUCUS }, { address: JFK_ADDRESS }, nycToUtc("2026-10-14", "07:30").toISOString());
    const back = routeKey({ address: JFK_ADDRESS }, { address: SECAUCUS }, nycToUtc("2026-10-18", "18:00").toISOString());
    assert.equal((await priced({ ...NJ_JFK, route: signRoute([[out, 4000, 721]], NOW) })).total, TN("suv", 4000, true));
    assert.equal((await priced({ ...NJ_JFK, route: signRoute([[out, 4000, 721]], NOW) })).total, 198900);
    assert.equal((await priced({ ...NJ_JFK, route: signRoute([[out, 5001, 180]], NOW) })).total, TN("suv", 5001, true));
    assert.equal((await priced({ ...NJ_JFK, route: signRoute([[out, 5000, 720]], NOW) })).total, TN("suv", 5000, true));
    assert.equal((await priced({ ...NJ_JFK, route: signRoute([[out, 601, 181]], NOW) })).total, TN("suv", 601, true));
    assert.equal((await priced({ ...NJ_JFK, class: "sprinter", route: signRoute([[out, 4000, 721]], NOW) })).fare, distanceFare("sprinter-executive", 4000, 721));
    assert.equal((await priced({ ...NJ_JFK, ...ROUND_TRIP, route: signRoute([[out, 250, 45], [back, 4000, 721]], NOW) })).total, 23400 + TN("suv", 4000, true));
    assert.equal((await priced({ ...NJ_JFK, ...ROUND_TRIP, route: signRoute([[out, 250, 45], [back, 5001, 60]], NOW) })).total, 23400 + TN("suv", 5001, true));
    assert.equal((await priced({ ...NJ_JFK, ...ROUND_TRIP, route: signRoute([[out, 250, 45], [back, 5000, 720]], NOW) })).total, 23400 + TN("suv", 5000, true));
    for (const text of ["3 Brewster Rd, Newark, NJ 07114", "Terminal B, Newark, NJ 07114", "1 Hotel Rd, Newark, NJ 07114", "111 Industrial Ave, Teterboro, NJ 07608"]) {
      await isQuote({ ...FROM_JFK, to_text: text }, "outside-city");
      await isQuote({ ...BASE, from_text: text }, "outside-city");
      await isQuote({ ...BASE, from_text: text, ...ROUND_TRIP }, "outside-city");
      const { trip } = await run({ ...FROM_JFK, to_text: text });
      assert.deepEqual([trip.to, trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["outside", "", [["outside-city", undefined]]], text);
    }
    assert.equal((await priced({ ...NJ_JFK, from_text: "Westchester County (HPN)", from_id: "hpn", to_text: SECAUCUS, to_id: "" })).service, "distance");
    const ewrJfk = await priced({ ...NJ_JFK, from_text: "Newark Liberty (EWR)", from_id: "ewr" });
    assert.deepEqual([ewrJfk.service, ewrJfk.total >= Math.max(AIRPORT_TOTALS.suv.ewr, AIRPORT_TOTALS.suv.jfk)], ["distance", true]);
    for (const [fields, direct] of [[{ ...NJ_JFK, stop1_text: MANHATTAN, class: "electric" }, { tenths: 250, minutes: 45 }], [{ ...JFK_NJ, stop1_text: "Hoboken, NJ 07030", class: "electric" }, { tenths: 252, minutes: 50 }]]) {
      const stop = await priced(fields);
      const plain = priceRide("electric", direct, ["jfk"]);
      assert.ok(plain.total + STOP_FEE_CENTS > priceRide("electric", { tenths: 168, minutes: 43 }, ["jfk"]).total, fields.stop1_text);
      assert.deepEqual([stop.service, stop.legs, stop.fare, stop.tolls, stop.stops, stop.total, stop.notes, pairs(stop.lines).at(-1)], ["distance", [plain], plain.fare, 0, STOP_FEE_CENTS, plain.total + STOP_FEE_CENTS, [POLICY.later.outside], ["Extra stop", STOP_FEE_CENTS]], fields.stop1_text);
      const suv = await priced({ ...fields, class: "suv" });
      assert.deepEqual([suv.service, suv.tolls, suv.stops, suv.total, suv.notes, pairs(suv.lines).at(-1)], ["distance", 0, STOP_FEE_CENTS, TN("suv", 168, true) + STOP_FEE_CENTS, ALL_IN_AIRPORT, ["Extra stop", STOP_FEE_CENTS]], fields.stop1_text);
      assert.equal(suv.total, 22940);
    }
    const whole = routeKey({ address: SECAUCUS }, { address: JFK_ADDRESS }, nycToUtc("2026-10-14", "07:30").toISOString(), [{ address: MANHATTAN }]);
    const far = await priced({ ...NJ_JFK, stop1_text: MANHATTAN, route: signRoute([[whole, 400, 90]], NOW), class: "electric" });
    assert.deepEqual([far.service, far.legs.length, far.fare, far.tolls, far.stops, far.total, far.notes, pairs(far.lines).map(([label]) => label)], ["distance", 1, distanceFare("electric", 400, 90), 0, 0, priceRide("electric", { tenths: 400, minutes: 90 }).total, [POLICY.later.outside], ["Fare", FEE_LINE]]);
    const farSuv = await priced({ ...NJ_JFK, stop1_text: MANHATTAN, route: signRoute([[whole, 400, 90]], NOW) });
    assert.deepEqual([farSuv.legs.length, farSuv.stops, farSuv.total, farSuv.notes], [1, STOP_FEE_CENTS, TN("suv", 400, true) + STOP_FEE_CENTS, ALL_IN_AIRPORT]);
    assert.equal(farSuv.total, 29900);
    assert.equal((await priced(BASE)).total, AIRPORT_TOTALS.suv.jfk);
  });
  await isQuote(NJ_JFK, "outside-city");
  await isQuote(JFK_NJ, "outside-city");
  await isQuote({ ...NJ_JFK, ...ROUND_TRIP }, "outside-city");
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    await isQuote({ ...NJ_JFK, date: "2026-10-21" }, "outside-city");
    assert.deepEqual(calls, ["https://routes.googleapis.com/directions/v2:computeRoutes", "https://routes.googleapis.com/directions/v2:computeRoutes"], "the route and its traffic-free distance are asked for together");
    calls.length = 0;
    await isQuote({ ...FROM_JFK, to_text: "3 Brewster Rd, Newark, NJ 07114", date: "2026-10-21" }, "outside-city");
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("the route of an airport trip to New Jersey comes from the server: its signed route token is reused, a token of another trip is ignored", async () => {
  await withMock(async () => {
    const fields = { ...NJ_JFK, date: "2026-10-23", time: "09:10" };
    const key = routeKey({ address: SECAUCUS }, { address: JFK_ADDRESS }, nycToUtc("2026-10-23", "09:10").toISOString());
    const own = await run({ ...fields, route: signRoute([[key, 300, 60]], NOW) });
    assert.deepEqual([own.trip.legs[0].ride, own.price.fare, own.price.total], [{ tenths: 300, minutes: 60 }, 22232, 24900]);
    const other = await run({ ...fields, route: signRoute([[routeKey({ address: SECAUCUS }, { address: JFK_ADDRESS }, nycToUtc("2026-10-24", "09:10").toISOString()), 300, 60]], NOW) });
    assert.deepEqual([other.trip.legs[0].ride, other.price.total], [{ tenths: 250, minutes: 45 }, 23400]);
  });
});

await test("receipt: an airport trip to New Jersey rebuilds its lines with meet and greet and the gratuity, no tolls line, the after the ride note of a trip priced by distance and time, and the miles and minutes", () => {
  const meta = { ref: "48213590", service: "distance", direction: "from-airport", airport: "jfk", class: "suv", legs: "1", miles: "25.2", minutes: "50", date: "2026-10-14", time: "07:30", flight: "EK 201", meet: "1", fare_cents: "21830", tax_cents: "2620", tolls_cents: "0", meet_cents: "2500", tip_percent: "15", tip_cents: "3275", total_cents: "30225" };
  const out = receipt(meta, ON);
  assert.equal(out.summary, "Wed, Oct 14, 2026, 7:30 AM. Business SUV, 25.2 miles and 50 min.");
  assert.deepEqual(pairs(out.lines), [["Fare", 21830], [FEE_LINE, 2620], ["Meet and greet", 2500], ["Tip for your driver (15%)", 3275]]);
  assert.equal(out.lines.reduce((sum, item) => sum + item.cents, 0), 30225);
  assert.deepEqual([out.notes, out.value], [[POLICY.later.outside], 24330]);
});

await test("an airport trip to or from text that names a New York City ZIP code or New York, NY and also another state or a ZIP code outside the city asks for the ZIP code or a pick, and never gets the price of an address outside New York City without its tolls line", async () => {
  await withMock(async () => {
    for (const text of ["350 5th Ave, New York, NY 10118, NJ", "350 5th Ave, 07030, New York, NY"]) {
      await isQuote({ ...BASE, from_text: text }, "unplaced", "from_text");
      await isQuote({ ...BASE, from_text: text, ...ROUND_TRIP }, "unplaced", "from_text");
      await isQuote({ ...FROM_JFK, to_text: text }, "unplaced", "to_text");
      await isQuote({ ...BASE, to_text: "LaGuardia (LGA)", to_id: "lga", from_text: text, class: "sedan" }, "unplaced", "from_text");
    }
    assert.deepEqual(pairs((await priced(BASE)).lines), LEG);
    assert.deepEqual([(await priced({ ...BASE, from_text: "New York Ave, Union City, NJ 07087" })).service, (await priced({ ...FROM_JFK, to_text: "100 Manhattan Ave, Union City, NJ" })).service], ["distance", "distance"]);
  });
});

await test("an end that names only an area gets no distance price: a pickup that names a borough, New York, a ZIP code, a county or a state, typed or picked, asks for the pickup street address on every trip type, a round trip asks for the return pickup, and a drop-off area asks for the street address on a trip priced by distance and on an airport ride in the four all-in classes, apart from the Business SUV, Executive Sedan and First Class between Manhattan and JFK, with no route lookup", async () => {
  await withMock(async () => {
    for (const [from_text, to_text] of [["Manhattan", "Brooklyn"], ["10001", "11201"], ["New York, NY", BROOKLYN], ["Staten Island", "Manhattan"], ["Brooklyn 11201", "The Bronx"]]) {
      await isQuote({ ...RIDE, from_text, to_text }, "pickup-address");
      await isQuote({ ...RIDE, from_text, to_text, ...ROUND_TRIP }, "pickup-address");
    }
    for (const to_text of ["Queens", "Brooklyn", "11201", "New York, NY"]) {
      await isQuote({ ...RIDE, to_text }, "street-address");
      await isQuote({ ...RIDE, to_text, ...ROUND_TRIP }, "return-address");
    }
    const { trip } = await run({ ...RIDE, from_text: "Manhattan", to_text: "Brooklyn" });
    assert.deepEqual([trip.route, trip.ends.from.area, trip.ends.to.area, trip.legs.map((leg) => [leg.reason, leg.ride])], ["", true, true, [["street-address", undefined]]]);
    for (const text of ["07030", "07030, NJ", "NJ 07094", "New Jersey 07030"]) {
      await isQuote({ ...JFK_NJ, to_text: text }, "street-address");
      await isQuote({ ...JFK_NJ, to_text: text, ...ROUND_TRIP }, "return-address");
      await isQuote({ ...NJ_JFK, from_text: text }, "pickup-address");
      await isQuote({ ...NJ_JFK, from_text: text, ...ROUND_TRIP }, "pickup-address");
    }
    const picked = (id, zone, label, area) => signTicket(id, zone, label, NOW, area);
    await isQuote({ ...JFK_NJ, to_text: "Hoboken, NJ, USA", to_ticket: picked("mock-hoboken", "outside", "Hoboken, NJ, USA", true) }, "street-address");
    await isQuote({ ...RIDE, from_text: "Manhattan, New York, NY", from_ticket: picked("ChIJmanhattan", "manhattan", "Manhattan, New York, NY", true) }, "pickup-address");
    assert.equal((await priced({ ...JFK_NJ, to_text: "Hoboken, NJ, USA", to_ticket: picked("mock-hoboken", "outside", "Hoboken, NJ, USA", false) })).service, "distance");
    assert.equal((await priced({ ...JFK_NJ, to_text: "Hoboken, NJ, USA", to_ticket: picked("mock-hoboken", "outside", "Hoboken, NJ, USA", 2) })).service, "distance");
    assert.equal((await priced({ ...RIDE, from_text: "Manhattan, New York, NY", from_ticket: picked("ChIJmanhattan", "manhattan", "Manhattan, New York, NY", false) })).service, "distance");
    for (const [from_text, to_text] of [["Upper East Side, New York, NY", "Williamsburg, Brooklyn, NY"], ["Times Square, New York, NY", BROOKLYN], [MANHATTAN, "Hoboken, NJ 07030"], [MANHATTAN, GREENWICH]]) assert.equal((await priced({ ...RIDE, from_text, to_text })).service, "distance", `${from_text} to ${to_text}`);
    assert.equal((await priced(NJ_JFK)).total, 23400);
    await isQuote({ ...BASE, from_text: "Manhattan" }, "pickup-address");
    await isQuote({ ...BASE, from_text: "Manhattan", ...ROUND_TRIP }, "pickup-address");
    assert.equal((await priced(BASE)).total, AIRPORT_TOTALS.suv.jfk);
    for (const cls of ["suv", "premium", "first", "sedan"]) assert.deepEqual((await run({ ...FROM_JFK, to_text: "Brooklyn", class: cls })).result, { kind: "price", reason: "street-address", hold: "" }, cls);
    assert.equal((await priced({ ...FROM_JFK, to_text: "Brooklyn", class: "electric" })).total, AIRPORT_TOTALS.electric.jfk);
    assert.equal((await priced({ ...FROM_JFK, to_text: "Manhattan" })).total, AIRPORT_TOTALS.suv.jfk);
    assert.deepEqual(await Promise.all(["sedan", "first"].map(async (cls) => (await priced({ ...FROM_JFK, to_text: "Manhattan", class: cls })).total)), [17000, 31000]);
    assert.deepEqual((await run({ ...FROM_JFK, to_text: "Manhattan", class: "premium" })).result, { kind: "price", reason: "street-address", hold: "" });
    await isQuote({ ...FROM_JFK, to_text: "Brooklyn", ...ROUND_TRIP }, "return-address");
    await isQuote({ ...HOURLY, from_text: "Manhattan" }, "pickup-address");
    assert.equal((await priced(HOURLY)).total, 28560);
    for (const fields of [{ ...JFK_NJ, to_text: "Bergen County, NJ" }, { ...JFK_NJ, to_text: "Fairfield County, CT" }]) await isQuote(fields, "street-address");
    for (const fields of [{ ...NJ_JFK, from_text: "Bergen County, NJ" }, { ...NJ_JFK, from_text: "Bergen County, NJ", ...ROUND_TRIP }, { ...RIDE, from_text: "Queens County" }, { ...RIDE, from_text: "Borough of Manhattan" }, { ...RIDE, from_text: "Manhattan Borough" }, { ...HOURLY, from_text: "Queens County" }]) await isQuote(fields, "pickup-address");
    await isQuote({ ...RIDE, from_text: "07030", to_text: GREENWICH }, "pickup-address");
    await isQuote({ ...RIDE, from_text: "07114" }, "airport-zip");
  });
  await isQuote({ ...RIDE, from_text: "Manhattan", to_text: "Brooklyn" }, "no-airport");
  await isQuote({ ...JFK_NJ, to_text: "07030" }, "outside-city");
  await isQuote({ ...BASE, from_text: "Manhattan" }, "pickup-address");
  await isQuote({ ...HOURLY, from_text: "Manhattan" }, "pickup-address");
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    await isQuote({ ...RIDE, from_text: "Manhattan", to_text: "Brooklyn", date: "2026-10-21" }, "pickup-address");
    await isQuote({ ...RIDE, to_text: "Brooklyn", date: "2026-10-21" }, "street-address");
    await isQuote({ ...JFK_NJ, to_text: "07030", date: "2026-10-21" }, "street-address");
    await isQuote({ ...JFK_NJ, to_text: "Bergen County, NJ", date: "2026-10-21" }, "street-address");
    await isQuote({ ...NJ_JFK, from_text: "Bergen County, NJ", ...ROUND_TRIP, date: "2026-10-16" }, "pickup-address");
    await isQuote({ ...RIDE, from_text: "Queens County", date: "2026-10-21" }, "pickup-address");
    await isQuote({ ...RIDE, to_text: "Queens", ...ROUND_TRIP, date: "2026-10-16" }, "return-address");
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("a Google pick whose ticket has expired and whose Place Details refresh fails is never priced from its label: a pickup or drop-off labeled 350 5th Ave, New York, NY 10118 but signed outside New York City in New Jersey goes to the dispatch request as unplaced, with no zone, region or place, also with Google off, while the same label typed with no ticket gets the Manhattan rate and a fresh ticket is priced where the signed place is", async () => {
  const OLD = NOW - (TICKET_TTL + 60) * 1000;
  const offline = async (fn) => {
    process.env.PLACE_TICKET_SECRET = "p".repeat(40);
    try {
      return await fn();
    } finally {
      delete process.env.PLACE_TICKET_SECRET;
    }
  };
  for (const google of [true, false]) {
    await (google ? withMock : offline)(async () => {
      const old = signTicket("mock-west350", "outside", MANHATTAN, OLD, 0, "NJ");
      assert.ok(old, "a signed ticket");
      const DROP = { ...FROM_JFK, to_ticket: old };
      await isQuote({ ...BASE, from_ticket: old }, "unplaced", "from_text");
      await isQuote(DROP, "unplaced", "to_text");
      await isQuote({ ...DROP, ...ROUND_TRIP }, "unplaced", "to_text");
      const { trip } = await run({ ...BASE, from_ticket: old });
      assert.deepEqual(trip.ends.from, { text: MANHATTAN, zone: "unknown", place: "", id: "" }, `google ${google}`);
    });
  }
  assert.equal((await priced(BASE)).total, AIRPORT_TOTALS.suv.jfk);
  await withMock(async () => {
    const price = await priced({ ...BASE, from_ticket: signTicket("mock-west350", "outside", MANHATTAN, NOW, 0, "NJ") });
    assert.deepEqual([price.service, price.fee], ["distance", FEE(price.fare)]);
    assert.notEqual(price.total, AIRPORT_TOTALS.suv.jfk);
  });
});

await test("the pickup must be an exact spot: a picked city, borough, neighborhood or ZIP code as the pickup of a one way trip priced by distance, an airport trip at the flat rate, an airport trip priced by distance, a trip with a stop priced online and an hourly booking asks for the pickup street address with no route lookup, also when its ticket has expired, while a map spot, a street address, a hotel, an airport and an intersection are exact and priced", async () => {
  await withMock(async () => {
    const t = (id, zone, label, level) => signTicket(id, zone, label, NOW, level);
    const PICKS = [
      ["Hoboken, NJ, USA", t("mock-hoboken", "outside", "Hoboken, NJ, USA", 2)],
      ["New York, NY, USA", t("ChIJnyc", "manhattan", "New York, NY, USA", 1)],
      ["Brooklyn, NY, USA", t("ChIJbrooklyn", "brooklyn", "Brooklyn, NY, USA", 1)],
      ["Upper East Side, New York, NY, USA", t("ChIJues", "manhattan", "Upper East Side, New York, NY, USA", 2)],
      ["New York, NY 10001, USA", t("ChIJ10001", "manhattan", "New York, NY 10001, USA", 1)],
    ];
    for (const [from_text, from_ticket] of PICKS) {
      const end = { from_text, from_ticket };
      await isQuote({ ...RIDE, ...end }, "pickup-address");
      await isQuote({ ...RIDE, ...end, ...ROUND_TRIP }, "pickup-address");
      await isQuote({ ...NJ_JFK, ...end }, "pickup-address");
      if (!from_text.startsWith("Hoboken")) {
        await isQuote({ ...BASE, ...end }, "pickup-address");
        await isQuote({ ...HOURLY, ...end }, "pickup-address");
      }
      const { trip } = await run({ ...RIDE, ...end });
      assert.deepEqual([trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["", [["street-address", undefined]]], from_text);
    }
    const STOP = { stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk" };
    await isQuote({ ...RIDE, from_text: "Manhattan", ...STOP }, "pickup-address");
    for (const [from_text, from_ticket] of PICKS) await isQuote({ ...RIDE, from_text, from_ticket, ...STOP }, "pickup-address");
    assert.equal((await priced({ ...RIDE, ...STOP })).total, TN("suv", 168) + STOP_FEE_CENTS);
    assert.equal((await priced({ ...RIDE, ...STOP, class: "electric" })).total, priceDistance("electric", { tenths: 168, minutes: 43 }, "jfk").total);
    const town = "Hoboken, NJ, USA";
    const old = signTicket("mock-hoboken", "outside", town, NOW - (TICKET_TTL + 60) * 1000, 2);
    for (let i = 0; i < 2; i++) await isQuote({ ...RIDE, from_text: town, from_ticket: old }, "pickup-address");
    await isQuote({ ...RIDE, to_text: town, to_ticket: old, ...ROUND_TRIP }, "return-address");
    assert.equal((await priced({ ...RIDE, to_text: town, to_ticket: old })).service, "distance");
    await isQuote({ ...HOURLY, from_text: "Hoboken, NJ, USA", from_ticket: PICKS[0][1] }, "pickup-address");
    await isQuote({ ...BASE, from_text: PICKS[3][0], from_ticket: PICKS[3][1], to_text: "Westchester County (HPN)", to_id: "hpn" }, "pickup-address");
    await isQuote({ ...BASE, from_text: PICKS[3][0], from_ticket: PICKS[3][1], to_text: "Vancouver, BC V6B 1A1", to_id: "" }, "outside-us");
    await isQuote({ ...BASE, from_text: PICKS[3][0], from_ticket: PICKS[3][1], to_text: "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9", to_id: "" }, "pickup-address");
    const EXACT = [
      ["277 Bedford Ave, Brooklyn, NY 11211", t("mock-bedford", "brooklyn", "277 Bedford Ave, Brooklyn, NY 11211", 0)],
      ["The New York EDITION, Madison Avenue, New York, NY", t("mock-edition", "manhattan", "The New York EDITION, Madison Avenue, New York, NY", 0)],
      ["Central Park Ave & Tuckahoe Rd, Yonkers, NY", signTicket("ChIJcorner", "outside", "Central Park Ave & Tuckahoe Rd, Yonkers, NY", NOW, 0, "6511")],
    ];
    for (const [from_text, from_ticket] of EXACT) {
      assert.equal((await priced({ ...RIDE, from_text, from_ticket })).service, "distance", from_text);
      assert.equal((await priced({ ...NJ_JFK, from_text, from_ticket, class: "electric" })).service, from_text.includes("Yonkers") ? "distance" : "airport", from_text);
      assert.equal((await priced({ ...NJ_JFK, from_text, from_ticket })).service, from_text.includes("EDITION") ? "airport" : "distance", from_text);
    }
    assert.equal((await priced({ ...HOURLY, from_text: EXACT[0][0], from_ticket: EXACT[0][1] })).service, "hourly");
    assert.equal((await priced({ ...BASE, from_text: EXACT[1][0], from_ticket: EXACT[1][1] })).total, AIRPORT_TOTALS.suv.jfk);
    assert.equal((await priced(FROM_JFK)).total, AIRPORT_TOTALS.suv.jfk);
    assert.equal((await priced({ ...FROM_JFK, ...ROUND_TRIP })).total, 2 * AIRPORT_TOTALS.suv.jfk);
    assert.equal((await priced({ ...HOURLY, from_text: "John F. Kennedy (JFK)", from_id: "jfk" })).service, "hourly");
    await isQuote({ ...RIDE, stop1_text: "Hoboken, NJ, USA", stop1_ticket: PICKS[0][1] }, "stop-address", "stop1_text");
  });
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    process.env.PLACE_TICKET_SECRET = "p".repeat(40);
    const label = "Hoboken, NJ, USA";
    await isQuote({ ...RIDE, from_text: label, from_ticket: signTicket("mock-hoboken", "outside", label, NOW, 2), date: "2026-10-21" }, "pickup-address");
    await isQuote({ ...NJ_JFK, from_text: label, from_ticket: signTicket("mock-hoboken", "outside", label, NOW, 2), date: "2026-10-21" }, "pickup-address");
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.PLACE_TICKET_SECRET;
  }
});

await test("a typed New York City name is routed inside its borough: the price asks Google for the name with its borough and NY, and a name with a borough gets NY, while an address with a ZIP code, NY or New York and a town outside the city go as typed", async () => {
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const sent = [];
  globalThis.fetch = async (url, init) => (sent.push(JSON.parse(init.body)), new Response(JSON.stringify({ routes: [{ duration: "1500s", distanceMeters: 8047 }] }), { status: 200, headers: { "content-type": "application/json" } }));
  try {
    for (const [to_text, address] of [["Civic Center", "Civic Center, Manhattan, NY"], ["Manhattan Beach", "Manhattan Beach, Brooklyn, NY"], ["South Beach", "South Beach, Staten Island, NY"], ["Castle Hill", "Castle Hill, The Bronx, NY"], ["Union Square", "Union Square, Manhattan, NY"], ["Vermont St, Brooklyn", "Vermont St, Brooklyn, NY"], [BROOKLYN, BROOKLYN], ["Times Square, New York", "Times Square, New York"], ["Hoboken, NJ 07030", "Hoboken, NJ 07030"]]) {
      sent.length = 0;
      const { price } = await run({ ...RIDE, to_text, date: "2026-10-27" });
      assert.deepEqual([sent.length > 0 && sent.length <= 2, sent[0] && sent[0].origin, sent[0] && sent[0].destination, sent[0] && sent[0].routingPreference], [true, { address: MANHATTAN }, { address }, "TRAFFIC_AWARE"], to_text);
      assert.deepEqual(sent.slice(1).map((body) => [body.origin, body.destination, body.routingPreference]), sent.length === 2 ? [[{ address: MANHATTAN }, { address }, "TRAFFIC_UNAWARE"]] : [], to_text);
      assert.deepEqual([price && price.service, price && price.total], ["distance", TN("suv", 50, address.includes(", NJ"))], to_text);
      assert.equal(price.total, address.includes(", NJ") ? 17400 : 15400, to_text);
    }
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("an airport typed with its code or named after a terminal gets its flat airport rate, and a typed JFK terminal pickup keeps meet and greet and the flight number, also on a trip to New Jersey", async () => {
  await withMock(async () => {
    for (const [to_text, airport] of [["LaGuardia Airport (LGA)", "lga"], ["JFK Airport (JFK)", "jfk"], ["Newark Liberty International Airport (EWR)", "ewr"], ["Teterboro Airport (TEB)", "teb"], ["Terminal 4, JFK Airport, Queens, NY", "jfk"], ["Terminal B, LaGuardia Airport, Queens, NY", "lga"], ["LaGuardia Airport (LGA), Queens, NY", "lga"], ["Terminal C, Newark Liberty International Airport, Newark, NJ", "ewr"]]) {
      const price = await priced({ ...BASE, to_text, to_id: "", class: "electric" });
      assert.deepEqual([price.service, price.total], ["airport", AIRPORT_TOTALS.electric[airport]], to_text);
      const suv = await priced({ ...BASE, to_text, to_id: "" });
      if (airport === "jfk" || airport === "ewr") assert.deepEqual([suv.service, suv.total], ["airport", { jfk: 18500, ewr: 19000 }[airport]], to_text);
      else assert.equal(suv.service, "distance", to_text);
      if (airport === "ewr") for (const [cls, total] of [["premium", 22500], ["sedan", 17500]]) {
        const own = await priced({ ...BASE, to_text, to_id: "", class: cls });
        assert.deepEqual([own.service, own.total], ["airport", total], `${to_text} ${cls}`);
      }
    }
    const T4 = { ...FROM_JFK, from_text: "Terminal 4, JFK Airport, Queens, NY", from_id: "" };
    const { trip, price } = await run({ ...T4, flight: "B6 123", meet: "1" });
    assert.deepEqual([trip.from, trip.flight, trip.meetOffered, trip.meet, trip.legs[0].direction], ["jfk", "B6 123", true, true, "from-airport"]);
    assert.deepEqual(pairs(price.lines), [...LEG, ["Meet and greet", 2500]]);
    assert.equal(price.total, 21000);
    const nj = await run({ ...T4, to_text: SECAUCUS, flight: "EK 201", meet: "1" });
    assert.deepEqual([nj.trip.flight, nj.trip.meet, nj.trip.legs[0].airport, nj.trip.legs[0].ride, nj.price.service], ["EK 201", true, "jfk", { tenths: 254, minutes: 52 }, "distance"]);
    assert.deepEqual(pairs(nj.price.lines), [["Fare", 21000], [FEE_LINE, 2520], ["Meet and greet", 2500]]);
    assert.equal(21000 + 2520, TN("suv", 254, true));
    await isQuote({ ...BASE, to_text: "LaGuardia Airport (JFK)", to_id: "" }, "unplaced", "to_text");
    await isQuote({ ...BASE, to_text: "New York (LGA)", to_id: "" }, "unplaced", "to_text");
    assert.equal((await priced({ ...RIDE, to_text: "Hilton, JFK, Queens" })).service, "distance");
  });
  assert.equal((await priced({ ...BASE, to_text: "Terminal 4, JFK Airport, Queens, NY", to_id: "" })).total, AIRPORT_TOTALS.suv.jfk);
});

await test("a place picked with a long Google place ID keeps its ticket: the ticket of a 239 character ID reaches the trip, so an intersection in Yonkers to JFK is priced as an address outside New York City instead of asking for a ZIP code", async () => {
  await withMock(async () => {
    const label = "Central Park Ave & Tuckahoe Rd, Yonkers, NY";
    const id = `Ei${"x".repeat(237)}`;
    const ticket = signTicket(id, "outside", label, NOW, 0, "6511");
    assert.equal(ticket.length, 470);
    const { trip, price } = await run({ ...NJ_JFK, from_text: label, from_ticket: ticket });
    assert.deepEqual([trip.from, trip.ends.from.place, trip.ends.from.region, price && price.service, price && price.total], ["outside", id, "6511", "distance", 18940]);
    const plain = await run({ ...NJ_JFK, from_text: label, from_ticket: signTicket(id, "outside", label, NOW) });
    assert.deepEqual([plain.trip.ends.from.region, plain.price && plain.price.total], ["NY", 18940], "the pick with no county is priced too");
    await isQuote({ ...NJ_JFK, from_text: label }, "unplaced", "from_text");
  });
});

const SECAUCUS_STREET = "806 6th Street, Secaucus, NJ";
const NIAGARA = "Niagara Falls, NY 14303";
const PHILADELPHIA = "1500 Market St, Philadelphia, PA 19102";
const BOSTON = "1 Beacon St, Boston, MA 02108";
const OWNER = { ...BASE, from_text: SECAUCUS_STREET, to_text: NIAGARA, to_id: "" };

await test("the owner's trip from 806 6th Street, Secaucus, NJ to Niagara Falls, NY, 400.0 miles and 420 minutes with no end in New York City, is priced all in by distance in the four all-in classes, the Executive Sedan at 12,500 + 38 x 250 + 360 x 450 + 2,000 = 186,000 cents with tolls and fees included, the Luxury Sprinter on the long-distance card of LONG_RATES at 7300 + 400 x 820 + 420 x 132 = 390,740 cents plus the 12% service fee, Electric Class is too far, and there is no charge for the drive back", async () => {
  await withMock(async () => {
    assert.deepEqual([12500 + 38 * 250 + 360 * 450 + 2000, 7300 + 400 * 820 + 420 * 132], [186000, 390740]);
    const sedan = await priced({ ...OWNER, class: "sedan" });
    assert.deepEqual(pairs(sedan.lines), [["Fare", 166071], [FEE_LINE, 19929]], "Secaucus, New Jersey, to Niagara Falls carries the same 12% service fee inside the total");
    assert.deepEqual([sedan.fare, sedan.fee, sedan.tolls, sedan.meet, sedan.tip, sedan.total, sedan.value, sedan.service, sedan.notes], [166071, 19929, 0, 0, 0, 186000, 166071, "distance", ALL_IN_NOTES]);
    const suv = await priced({ ...OWNER, class: "suv" });
    assert.deepEqual(pairs(suv.lines), [["Fare", 177589], [FEE_LINE, 21311]]);
    assert.equal(suv.total, 198900);
    const WANT = { suv: 198900, premium: 229850, first: 275600, sedan: 186000 };
    for (const [cls, total] of Object.entries(WANT)) {
      assert.equal(total, TN(cls, 4000, true), cls);
      const price = await priced({ ...OWNER, class: cls });
      assert.deepEqual([price.fare, price.total, price.fare + price.fee, price.tolls, price.legs.length], [SPLIT(total).fare, total, total, 0, 1], cls);
    }
    await isClass({ ...OWNER, class: "electric" }, "electric-range");
    const long = RATES.LONG_RATES["sprinter-executive"];
    assert.equal(390740, long.base + 400 * long.mile + 420 * long.minute);
    assert.deepEqual(priceRide("sprinter-executive", { tenths: 4000, minutes: 420 }), { fare: 390740, fee: FEE(390740), tolls: 0, total: 437629 });
    const sprinter = await priced({ ...OWNER, class: "sprinter" });
    assert.equal(sprinter.fare, distanceFare("sprinter-executive", 4000, 420));
    assert.deepEqual(pairs(sprinter.lines), [["Fare", 390740], [FEE_LINE, 46889]]);
    assert.deepEqual([sprinter.tolls, sprinter.total, sprinter.service, sprinter.notes], [0, 437629, "distance", [POLICY.later.hourly]]);
    const { trip } = await run({ ...OWNER, class: "sprinter" });
    assert.deepEqual(["suv", "premium", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(trip, cls)), [198900, 229850, 275600, 186000, null, 437629]);
    assert.deepEqual([trip.from, trip.to, trip.legs.map((leg) => [leg.from, leg.to, leg.airport, leg.reason, leg.ride])], ["outside", "outside", [["outside", "outside", "", "", { tenths: 4000, minutes: 420 }]]]);
    assert.match(trip.route, ROUTE);
    assert.deepEqual([...readRoute(trip.route, NOW).values()].map(({ tenths, minutes }) => [tenths, minutes]), [[4000, 420], [4000, 420]]);
    assert.equal(serviceLabel({ ...trip, class: "suv" }), "Business SUV, 400.0 miles and 7 h");
    assert.equal(composeMessage({ ...trip, class: "suv" }, "48213590", 198900).split("\n").at(-1), "Total shown: $1,989.00");
    const round = await priced({ ...OWNER, ...ROUND_TRIP, class: "sedan" });
    assert.deepEqual(round.legs.map((leg) => [leg.fare, leg.fee]), [[166071, 19929], [166232, 19948]]);
    assert.deepEqual([round.fare, round.total], [166071 + 166232, 372180]);
    assert.equal(round.total, 186000 + TN("sedan", 4004, true));
    await isQuote({ ...OWNER, to_text: "Niagara Falls, NY" }, "unplaced", "to_text");
    await isQuote({ ...OWNER, to_text: "Niagara Falls, NY, USA", to_ticket: signTicket("ChIJniagara", "outside", "Niagara Falls, NY, USA", NOW, true) }, "street-address");
    assert.equal((await priced({ ...OWNER, to_text: "Niagara Falls State Park, Niagara Falls, NY, USA", to_ticket: signTicket("ChIJniagarapark", "outside", "Niagara Falls State Park, Niagara Falls, NY, USA", NOW) })).service, "distance");
  });
});

await test("a round trip to a picked city asks for the exact return pickup, a one way trip to the same city is priced, and the street address pickup to a picked Niagara Falls, NY city still gets its price", async () => {
  await withMock(async () => {
    const city = "Niagara Falls, NY, USA";
    const town = signTicket("ChIJniagara", "outside", city, NOW, 2);
    const one = await priced({ ...OWNER, to_text: city, to_ticket: town, class: "sedan" });
    assert.equal(one.service, "distance");
    assert.ok(one.total > 0);
    await isQuote({ ...OWNER, to_text: city, to_ticket: town, ...ROUND_TRIP }, "return-address");
    const hoboken = signTicket("mock-hoboken", "outside", "Hoboken, NJ, USA", NOW, 2);
    assert.equal((await priced({ ...RIDE, to_text: "Hoboken, NJ, USA", to_ticket: hoboken })).service, "distance");
    await isQuote({ ...RIDE, to_text: "Hoboken, NJ, USA", to_ticket: hoboken, ...ROUND_TRIP }, "return-address");
    await isQuote({ ...FROM_JFK, to_text: "Upper East Side, New York, NY, USA", to_ticket: signTicket("ChIJues", "manhattan", "Upper East Side, New York, NY, USA", NOW, 2), ...ROUND_TRIP }, "return-address");
    assert.equal((await priced({ ...FROM_JFK, to_text: "Upper East Side, New York, NY, USA", to_ticket: signTicket("ChIJues", "manhattan", "Upper East Side, New York, NY, USA", NOW, 2) })).total, AIRPORT_TOTALS.suv.jfk);
    assert.equal((await priced({ ...OWNER, ...ROUND_TRIP, class: "sedan" })).service, "distance");
  });
});

await test("Philadelphia to Boston, 308.6 miles and 322 minutes with neither end in New York, New Jersey or Connecticut, is priced at the far rate for every mile past the first two in the all-in classes and by distance and time in Electric Class and the Luxury Sprinter", async () => {
  await withMock(async () => {
    const fields = { ...BASE, from_text: PHILADELPHIA, to_text: BOSTON, to_id: "" };
    const FAR_WANT = { suv: 160135, premium: 186130, first: 221790, sedan: 150470 };
    for (const [cls, total] of Object.entries(FAR_WANT)) {
      const price = await priced({ ...fields, class: cls });
      assert.deepEqual([total, price.total, price.fare + price.fee, price.tolls, price.service, price.notes], [FAR(cls, 3086), total, total, 0, "distance", ALL_IN_NOTES], cls);
    }
    await vips(fields);
    for (const cls of DRIVEN.filter((cls) => !ALL_IN(rateKey(cls)))) {
      const price = await priced({ ...fields, class: cls });
      const want = priceRide(rateKey(cls), { tenths: 3086, minutes: 322 });
      assert.deepEqual([price.fare, price.fee, price.tolls, price.total, price.service, price.notes], [want.fare, want.fee, 0, want.total, "distance", [POLICY.later.hourly]], cls);
      const long = RATES.LONG_RATES[rateKey(cls)];
      assert.equal(price.fare, long.base + Math.round((3086 * long.mile) / 10) + 322 * long.minute, cls);
    }
    const suv = await priced(fields);
    assert.deepEqual([pairs(suv.lines), suv.total], [[["Fare", 142978], [FEE_LINE, 17157]], 160135]);
    const sprinter = await priced({ ...fields, class: "sprinter" });
    assert.deepEqual([pairs(sprinter.lines), sprinter.total], [[["Fare", 7300 + 253052 + 322 * 132], [FEE_LINE, 36343]], 339199]);
    const { trip } = await run(fields);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.reason, leg.ride]), [["outside", "outside", "", { tenths: 3086, minutes: 322 }]]);
    assert.equal(serviceLabel(trip), "Business SUV, 308.6 miles and 5 h 22 min");
  });
});

await test("no distance limit: 501.0 miles to Raleigh, NC and 721 minutes to Bar Harbor, ME are priced by distance one way, round trip and by distance and time in the Luxury Sprinter, Electric Class is too far, the long-trip reason and its text are gone, and in the Luxury Sprinter a ride of 500.1 miles or 721 minutes pays like one of 500.0 miles and 720 minutes", async () => {
  assert.equal("long-trip" in REASONS, false);
  await withMock(async () => {
    for (const [to_text, tenths, minutes] of [[RALEIGH, 5010, 480], [BAR_HARBOR, 4800, 721]]) {
      const one = await priced({ ...RIDE, to_text });
      assert.deepEqual([one.service, one.total, one.fare + one.fee, one.notes], ["distance", TN("suv", tenths), TN("suv", tenths), ALL_IN_NOTES], to_text);
      await isClass({ ...RIDE, to_text, class: "electric" }, "electric-range");
      assert.equal((await priced({ ...RIDE, to_text, ...ROUND_TRIP })).service, "distance", to_text);
      assert.equal((await priced({ ...RIDE, to_text, class: "sprinter" })).fare, distanceFare("sprinter-executive", tenths, minutes), to_text);
      assert.deepEqual((await run({ ...RIDE, to_text })).trip.legs.map((leg) => [leg.reason, leg.ride]), [["", { tenths, minutes }]]);
    }
    const key = routeKey({ address: MANHATTAN }, { address: RALEIGH }, nycToUtc("2026-10-14", "07:30").toISOString());
    const edge = await priced({ ...RIDE, to_text: RALEIGH, route: signRoute([[key, 5000, 720]], NOW) });
    assert.deepEqual([edge.total, edge.service, edge.legs[0].fare], [TN("suv", 5000), "distance", 218214]);
    assert.equal(edge.total, 244400);
    assert.equal((await priced({ ...RIDE, to_text: RALEIGH, class: "sprinter", route: signRoute([[key, 5000, 720]], NOW) })).legs[0].fare, distanceFare("sprinter-executive", 5000, 720));
    for (const ride of [[5001, 720], [5000, 721]]) {
      assert.equal((await priced({ ...RIDE, to_text: RALEIGH, route: signRoute([[key, ...ride]], NOW) })).total, TN("suv", ride[0]));
      assert.equal((await priced({ ...RIDE, to_text: RALEIGH, class: "sprinter", route: signRoute([[key, ...ride]], NOW) })).fare, distanceFare("sprinter-executive", ...ride));
    }
  });
});

await test("a trip with an end in Mexico or in Canada outside Ontario and Quebec stays with dispatch with the outside-us text: a postal code with no province or country, a province or Mexico at the end of typed text, a ticket signed abroad, one way, round trip, to or from an airport and in the Luxury Sprinter, with no route lookup, while Canada with no province asks for the province with the canada-province text, and hourly bookings, stops and text that can't be placed keep their requests", async () => {
  assert.deepEqual(REASONS["outside-us"], { group: "price", text: "For trips that start or end outside the United States, we'll send you a price." });
  assert.ok(!("outside-trip" in REASONS));
  await withMock(async () => {
    for (const text of ["Vancouver, BC V6B 1A1", "Halifax, Nova Scotia", "Calgary AB T2P 1J9", "M5V 3L9", "Cancún, Quintana Roo, México"]) {
      await isQuote({ ...RIDE, to_text: text }, "outside-us");
      await isQuote({ ...RIDE, from_text: text, to_text: MANHATTAN }, "outside-us");
      await isQuote({ ...OWNER, to_text: text, ...ROUND_TRIP }, "outside-us");
      await isQuote({ ...FROM_JFK, to_text: text }, "outside-us");
      await isQuote({ ...BASE, from_text: text }, "outside-us");
      await isQuote({ ...RIDE, to_text: text, class: "sprinter" }, "outside-us");
      const { trip } = await run({ ...RIDE, to_text: text });
      assert.deepEqual([trip.to, trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["abroad", "", [["outside-us", undefined]]], text);
    }
    for (const text of ["Ottawa, Canada", "Toronto, Canada", "Montreal, Canada."]) {
      await isQuote({ ...RIDE, to_text: text }, "canada-province");
      await isQuote({ ...RIDE, from_text: text, to_text: MANHATTAN }, "canada-province");
      await isQuote({ ...OWNER, to_text: text, ...ROUND_TRIP }, "canada-province");
      await isQuote({ ...FROM_JFK, to_text: text }, "canada-province");
      await isQuote({ ...RIDE, to_text: text, class: "sprinter" }, "canada-province");
      const { trip } = await run({ ...RIDE, to_text: text });
      assert.deepEqual([trip.to, trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["abroad", "", [["canada-province", undefined]]], text);
    }
    await isQuote({ ...RIDE, from_text: "Cancún, Quintana Roo, México", to_text: "Ottawa, Canada" }, "outside-us");
    const label = "CN Tower, Bremner Boulevard, Toronto, ON, Canada";
    await isQuote({ ...OWNER, to_text: label, to_ticket: signTicket("mock-cn-tower", "abroad", label, NOW) }, "outside-us");
    await isQuote({ ...OWNER, to_text: "Ottawa, Canada", to_ticket: signTicket("ChIJottawa", "abroad", "Ottawa, Canada", NOW) }, "outside-us");
    await isQuote({ ...OWNER, to_text: "Toronto Pearson Airport", to_ticket: signTicket("ChIJpearson", "abroad", "Toronto Pearson Airport", NOW) }, "outside-us");
    await isQuote({ ...RIDE, stop1_text: "Vancouver, BC" }, "stop-leg");
    await isQuote({ ...HOURLY, from_text: "Vancouver, BC" }, "outside-hourly");
    await isQuote({ ...HOURLY, from_text: "Toronto, ON" }, "outside-hourly");
    await isQuote({ ...RIDE, to_text: "Toronto" }, "unplaced", "to_text");
    await isQuote({ ...RIDE, from_text: "Toronto", to_text: "Toronto, ON" }, "unplaced", "from_text");
  });
  await isQuote({ ...RIDE, to_text: "Vancouver, BC" }, "outside-us");
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    await isQuote({ ...RIDE, to_text: "Vancouver, BC V6B 1A1", date: "2026-10-21" }, "outside-us");
    await isQuote({ ...FROM_JFK, to_text: "Halifax, NS", date: "2026-10-21" }, "outside-us");
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("typed text that ends with the country code CA after a province other than Ontario or Quebec, a postal code of another province, or a Mexican state code and its postal code, stays with dispatch with the outside-us text and no route lookup, one way, round trip, to and from an airport and in the Luxury Sprinter, while Ontario and Quebec before CA and US places that end in CA keep their price", async () => {
  const typed = ["1 Granville St, Vancouver, BC V6C 1T2, CA", "Vancouver, BC, CA", "Halifax, N.S., CA", "Calgary, Alberta T2P 1J9, CA", "Toronto, ON H3B 2B6, CA", "Montreal, QC M5V 3L9", "Tijuana, B.C. 22000", "Monterrey, N.L. 64000"];
  await withMock(async () => {
    for (const text of typed) {
      await isQuote({ ...RIDE, to_text: text }, "outside-us");
      await isQuote({ ...RIDE, from_text: text, to_text: MANHATTAN }, "outside-us");
      await isQuote({ ...OWNER, to_text: text, ...ROUND_TRIP }, "outside-us");
      await isQuote({ ...FROM_JFK, to_text: text }, "outside-us");
      await isQuote({ ...BASE, from_text: text }, "outside-us");
      await isQuote({ ...RIDE, to_text: text, class: "sprinter" }, "outside-us");
      const { trip } = await run({ ...RIDE, to_text: text });
      assert.deepEqual([trip.to, trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["abroad", "", [["outside-us", undefined]]], text);
    }
    for (const text of ["1 Civic Center Dr, Ontario, CA 91764", "123 Main St, Ontario, CA", "La Canada, CA 91011", "Vancouver, WA 98660"]) {
      const price = await priced({ ...RIDE, to_text: text });
      assert.ok(price.total > 0, text);
      const { trip } = await run({ ...RIDE, to_text: text });
      assert.equal(trip.to, "outside", text);
    }
    for (const [text, region] of [["1 Place Ville Marie, Montreal, QC H3B 2B6, CA", "QC"], ["Montreal, QC, CA", "QC"], ["Toronto, ON M5V 3L9, CA", "ON"], ["Niagara Falls, ON, CA", "ON"], ["Montreal, Quebec, CA", "QC"], ["Toronto, Ontario M5V 3L9, CA", "ON"]]) {
      const price = await priced({ ...RIDE, to_text: text });
      assert.ok(price.total > 0, text);
      const { trip } = await run({ ...RIDE, to_text: text });
      assert.deepEqual([trip.to, trip.ends.to.region, Boolean(trip.route), trip.legs.map((leg) => leg.reason)], ["outside", region, true, [""]], text);
    }
  });
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    for (const text of typed) await isQuote({ ...RIDE, to_text: text, date: "2026-10-21" }, "outside-us");
    await isQuote({ ...FROM_JFK, to_text: "Vancouver, BC, CA", date: "2026-10-21" }, "outside-us");
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("trips between two airports, trips between Westchester (HPN) and a place outside New York City and trips to or from Long Island MacArthur (ISP), Stewart (SWF) or Republic (FRG) are priced by distance like any ride, one way and round trip, in Electric Class a trip between two airports never below the flat total of either flat airport on it, Newark and JFK at the fixed AIRPORT_PAIRS total, and with no route they fall back to the ride reasons", async () => {
  const airport = (id) => ({ text: localById(id).label, id });
  const ends = (from, to) => ({ ...BASE, from_text: from.text ?? from, from_id: from.id ?? "", to_text: to.text ?? to, to_id: to.id ?? "" });
  const cases = [
    [airport("jfk"), airport("ewr"), "airport-to-airport"], [airport("lga"), airport("jfk"), "airport-to-airport"], [airport("ewr"), airport("teb"), "airport-to-airport"], [airport("jfk-t4"), airport("hpn"), "airport-to-airport"],
    [airport("hpn"), PHILADELPHIA, "outside-city"], [airport("isp"), PHILADELPHIA, "no-airport"], [SECAUCUS_STREET, airport("hpn"), "outside-city"], [airport("swf"), NIAGARA, "no-airport"], [BOSTON, airport("frg"), "no-airport"],
  ];
  const flats = (trip, cls) => [trip.from, trip.to].filter((zone) => RATES.FLOOR_AIRPORTS.includes(zone) && AIRPORT_TOTALS[cls][zone]).map((zone) => AIRPORT_TOTALS[cls][zone]);
  await withMock(async () => {
    for (const [from, to] of cases) {
      for (const extra of [{}, ROUND_TRIP]) {
        const { trip, result } = await run({ ...ends(from, to), ...extra });
        assert.deepEqual(result, { kind: "price", reason: "", hold: "" }, JSON.stringify([from, to, extra]));
        assert.ok(trip.route && trip.legs.every((leg) => !leg.reason && leg.ride), JSON.stringify([from, to, extra]));
        for (const cls of ["suv", "premium", "first", "sedan", "electric"]) {
          const price = priceTrip({ ...trip, class: cls });
          assert.equal(price.service, "distance", `${cls} ${JSON.stringify([from, to])}`);
          for (const [i, leg] of price.legs.entries()) {
            const item = trip.legs[i];
            const fixed = (RATES.AIRPORT_PAIRS[[item.from, item.to].sort().join("-")] || {})[cls];
            if (ALL_IN(cls)) {
              const tenths = Number.isInteger(item.ride.free) ? item.ride.free : item.ride.tenths;
              const pair = [item.from, item.to].sort().join("-");
              const own = fixed || TN(cls, tenths, JSON.stringify([from, to]).includes("Secaucus"));
              assert.deepEqual([leg.total, leg.fare + leg.fee + leg.tolls], [Object.hasOwn(RATES.TRUE_NORTH_CAPS, pair) ? HELD(pair, cls, own) : own, leg.total], `${cls} ${JSON.stringify([from, to, leg])}`);
              continue;
            }
            const plain = priceRide(cls, item.ride, [item.from, item.to]);
            const floor = Math.max(0, ...flats(item, cls));
            if (fixed) {
              assert.deepEqual([leg.total, leg.fare + leg.fee + leg.tolls, leg.tolls], [fixed, fixed, plain.tolls], `${cls} ${JSON.stringify([from, to, leg])}`);
              continue;
            }
            assert.ok(leg.total >= floor && leg.total >= plain.total - 1 && leg.fee === FEE(leg.fare) && leg.tolls === plain.tolls, `${cls} ${JSON.stringify([from, to, leg, plain, floor])}`);
            if (plain.total < floor) assert.ok(leg.total - floor <= 1, `${cls} the floor binds ${JSON.stringify([leg, floor])}`);
          }
        }
      }
    }
    const short = signRoute([[routeKey({ address: localById("jfk").addr }, { address: localById("lga").addr }, nycToUtc(BASE.date, BASE.time).toISOString()), 106, 22, 0]], NOW);
    const jfkLga = await run({ ...ends(airport("jfk"), airport("lga")), route: short });
    assert.deepEqual([jfkLga.trip.legs[0].ride, ...["suv", "sedan", "first", "electric", "premium"].map((cls) => priceTrip({ ...jfkLga.trip, class: cls }).total)], [{ tenths: 106, minutes: 22, tolls: 0 }, 17080, 14650, 26370, 25000, 20295], "JFK to LaGuardia, 10.6 miles and 22 min, is priced by distance in the all-in classes and costs the JFK flat total in Electric Class");
    assert.deepEqual(["suv", "sedan", "first", "premium"].map((cls) => TN(cls, 106)), [17080, 14650, 26370, 20295]);
    assert.deepEqual(pairs(priceTrip(jfkLga.trip).lines), [["Fare", 15250], [LABELS.fee, 1830]]);
    assert.deepEqual(pairs(priceTrip({ ...jfkLga.trip, class: "electric" }).lines), [["Fare", 22321], [LABELS.fee, 2679]], "the fare rises until the total reaches the JFK flat total, the fee stays 12%, and no tolls line shows");
  });
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const calls = [];
  globalThis.fetch = async (url) => (calls.push(String(url)), new Response("{}", { status: 503 }));
  try {
    for (const [from, to, reason] of cases) await isQuote({ ...ends(from, to), date: "2026-10-21" }, reason);
    assert.ok(calls.some((url) => url.includes("routes.googleapis.com")), "the route is asked for");
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("Philadelphia to JFK, 97.5 miles and 118 minutes, is priced by distance with tolls and airport fees included in the all-in classes, and at the airport fare or by distance and time, whichever is higher, with no tolls line and the after the ride note of an airport trip outside New York City in Electric Class and the Luxury Sprinter", async () => {
  await withMock(async () => {
    const fields = { ...BASE, from_text: PHILADELPHIA };
    const WANT = { suv: 53213, premium: 61475, first: 76975, sedan: 47875 };
    for (const [cls, total] of Object.entries(WANT)) {
      const price = await priced({ ...fields, class: cls });
      assert.deepEqual([TN(cls, 975), price.total, price.fare + price.fee, price.tolls, price.service, price.notes], [total, total, total, 0, "distance", ALL_IN_AIRPORT], cls);
    }
    await vips(fields);
    for (const cls of DRIVEN.filter((cls) => !ALL_IN(rateKey(cls)))) {
      const price = await priced({ ...fields, class: cls });
      const fare = Math.max(AIRPORT_FARES[rateKey(cls)].jfk, distanceFare(rateKey(cls), 975, 118));
      assert.deepEqual([price.fare, price.fee, price.total, price.tolls, price.service, price.notes], [fare, FEE(fare), priceRide(rateKey(cls), { tenths: 975, minutes: 118 }, ["jfk"]).total, 0, "distance", [POLICY.later.outside]], cls);
      assert.equal(fare, distanceFare(rateKey(cls), 975, 118), cls);
    }
    const suv = await priced(fields);
    assert.deepEqual([pairs(suv.lines), suv.total], [[["Fare", 47512], [FEE_LINE, 5701]], 53213]);
    const sprinter = await priced({ ...fields, class: "sprinter" });
    assert.deepEqual([pairs(sprinter.lines), sprinter.total, sprinter.notes], [[["Fare", 7300 + 79950 + 118 * 132], [FEE_LINE, 12339]], 7300 + 79950 + 118 * 132 + 12339, [POLICY.later.outside]]);
    assert.ok(sprinter.fare > AIRPORT_FARES["sprinter-executive"].jfk);
    const { trip } = await run(fields);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.airport, leg.direction, leg.reason, leg.ride]), [["outside", "jfk", "jfk", "to-airport", "", { tenths: 975, minutes: 118 }]]);
    const key = routeKey({ address: PHILADELPHIA }, { address: JFK_ADDRESS }, nycToUtc("2026-10-14", "07:30").toISOString());
    const floor = await priced({ ...fields, class: "electric", route: signRoute([[key, 100, 20]], NOW) });
    assert.deepEqual([distanceFare("electric", 100, 20) < AIRPORT_FARES.electric.jfk, floor.fare, floor.total], [true, AIRPORT_FARES.electric.jfk, 23724]);
    assert.equal((await priced({ ...fields, class: "sedan", route: signRoute([[key, 100, 20]], NOW) })).total, TN("sedan", 100));
    assert.equal(TN("sedan", 100), 14500);
  });
});

await test("airport transfers to or from a New York City address keep their flat totals in every class at JFK, LaGuardia, Newark and Teterboro with no route, the VIP First Class SUV at its one $350.00 from Brooklyn as from Manhattan, with no tolls line and the note that tolls and airport fees are included, one way and round trip, the others with the tolls line, while with a route the all-in classes are priced by distance apart from the Business SUV between Manhattan and JFK or Newark, the Executive Sedan and First Class between Manhattan and JFK and the Business Premium SUV and Executive Sedan between Manhattan and Newark, which keep their flat totals, $185, $190, $170, $310, $225 and $175, with any route token", async () => {
  const CODES = { jfk: "JFK", lga: "LGA", ewr: "EWR", teb: "TEB" };
  const check = async (google) => {
    for (const cls of Object.keys(CLASSES)) {
      for (const airport of RATES.FLOOR_AIRPORTS) {
        if (FLAT(cls)) {
          const to = await priced({ ...BASE, class: cls, to_text: CODES[airport], to_id: "" });
          const both = await priced({ ...BASE, class: cls, to_text: CODES[airport], to_id: "", ...ROUND_TRIP });
          const from = await priced({ ...FROM_JFK, class: cls, from_text: CODES[airport], from_id: "", to_text: BROOKLYN });
          assert.deepEqual([from.total, pairs(from.lines), from.service, from.notes, from.tolls], [35000, pairs(to.lines), "airport", ALL_IN_AIRPORT, 0], `${cls} ${airport} Brooklyn`);
          assert.deepEqual([to.total, both.total, to.service, both.service, to.fare, to.lines.at(-1).label], [FLAT_AT(cls, airport), 2 * FLAT_AT(cls, airport), "airport", "airport", FARE_AT(cls, airport), FEE_LINE], `${cls} ${airport}`);
          continue;
        }
        const to = await priced({ ...BASE, class: cls, to_text: CODES[airport], to_id: "" });
        const from = await priced({ ...FROM_JFK, class: cls, from_text: CODES[airport], from_id: "", to_text: BROOKLYN });
        const both = await priced({ ...BASE, class: cls, to_text: CODES[airport], to_id: "", ...ROUND_TRIP });
        const flat = FLAT_AT(cls, airport);
        if (!google || !ALL_IN(rateKey(cls))) {
          const williamsburg = Object.hasOwn(RATES.TRUE_NORTH_CAPS, `${airport}-brooklyn-11211`) ? HELD(`${airport}-brooklyn-11211`, rateKey(cls), AIRPORT_TOTALS[rateKey(cls)][airport]) : AIRPORT_TOTALS[rateKey(cls)][airport];
          assert.deepEqual([to.total, from.total, both.total, to.service, to.fare, to.lines.at(-1).label], [flat, williamsburg, 2 * flat, "airport", FARE_AT(cls, airport), "Tolls and airport fees"], `${cls} ${airport}`);
          continue;
        }
        const kept = (cls === "suv" && (airport === "jfk" || airport === "ewr")) || (Object.hasOwn(RATES.OWNER_FLATS, cls) && Object.hasOwn(RATES.OWNER_FLATS[cls], airport));
        assert.deepEqual([to.service, from.service, both.service, to.notes], [kept ? "airport" : "distance", "distance", kept ? "airport" : "distance", kept ? [NOTES.included, POLICY.later.airport] : ALL_IN_AIRPORT], `${cls} ${airport}`);
        if (kept) assert.deepEqual([to.total, both.total, to.lines.at(-1).label], [flat, 2 * flat, "Tolls and airport fees"], `${cls} ${airport}`);
      }
    }
    const key = routeKey({ address: MANHATTAN }, { address: JFK_ADDRESS }, nycToUtc("2026-10-14", "07:30").toISOString());
    assert.equal((await priced({ ...BASE, route: signRoute([[key, 5000, 720]], NOW) })).total, AIRPORT_TOTALS.suv.jfk);
  };
  await check(false);
  await withMock(() => check(true));
});

const SEATS_MAX = { infant_seats: "4", toddler_seats: "4", booster_seats: "4" };
const seatLine = (n) => [`Child seats (${n} x $20.00)`, n * 2000];
const seatBoth = (n) => [`Child seats (${n} x $20.00, both rides)`, n * 4000];

await test("child seats: CHILD_SEAT_CENTS is 2000 in api/_rates.mjs and the seat types are the child, infant and booster seats the car seat page names, each with its own form field", () => {
  assert.equal(RATES.CHILD_SEAT_CENTS, 2000);
  assert.deepEqual(RATES.CHILD_SEATS, ["toddler", "infant", "booster"]);
  assert.deepEqual(LABELS.seatTypes, { toddler: "Child seats", infant: "Infant seats", booster: "Booster seats" });
  assert.deepEqual(readInput({ ...BASE, infant_seats: " 02 ", toddler_seats: "", booster_seats: "1" }).seats, { toddler: "", infant: "2", booster: "1" });
  assert.deepEqual(readInput({ ...BASE, child_seats: "3", seats: "3" }).seats, { toddler: "", infant: "", booster: "" });
  assert.deepEqual(readInput({ ...HOURLY, booster_seats: "1" }).seats, { toddler: "", infant: "", booster: "1" });
});

await test("child seats on a one way airport trip: 0, 1 and the maximum of one seat per passenger with an adult on board (12 in a Luxury Sprinter with 13 passengers) add count x $20.00 once as their own line after meet and greet and before the gratuity, with no service fee on them, like meet and greet, and the fare, fee, tolls and gratuity unchanged", async () => {
  const base = await priced({ ...FROM_JFK, meet: "1", tip: "15" });
  assert.deepEqual(pairs(base.lines), [...LEG, ["Meet and greet", 2500], ["Tip for your driver (15%)", 2307]]);
  assert.deepEqual([base.seats, base.seatCount, base.total, base.value], [0, 0, 23307, 17879]);
  const one = await priced({ ...FROM_JFK, meet: "1", tip: "15", infant_seats: "1" });
  assert.deepEqual(pairs(one.lines), [...LEG, ["Meet and greet", 2500], seatLine(1), ["Tip for your driver (15%)", 2307]]);
  assert.deepEqual([one.fare, one.fee, one.tolls, one.meet, one.seats, one.seatCount, one.tip, one.total, one.value], [15379, 1845, 1276, 2500, 2000, 1, 2307, 25307, 19879]);
  const fare = AIRPORT_FARES["sprinter-executive"].jfk;
  const max = await priced({ ...FROM_JFK, meet: "1", tip: "15", class: "sprinter", passengers: "13", ...SEATS_MAX });
  const tip = RATES.percentCents(fare, "15");
  assert.deepEqual(pairs(max.lines).slice(3), [["Meet and greet", RATES.MEET_AND_GREET_SPRINTER], seatLine(12), ["Tip for your driver (15%)", tip]]);
  assert.deepEqual([max.fare, max.seats, max.seatCount, max.total], [fare, 24000, 12, AIRPORT_TOTALS["sprinter-executive"].jfk + 8000 + 24000 + tip]);
  assert.equal(max.total, 82856);
  assert.equal(max.fee, FEE(fare), "the seats add no service fee");
  assert.equal(max.lines.reduce((sum, l) => sum + l.cents, 0), max.total);
  assert.equal((await priced({ ...BASE, passengers: "3", toddler_seats: "2" })).total, AIRPORT_TOTALS.suv.jfk + 4000);
});

await test("child seats on a round trip are charged once per ride, so twice for the booking and never per stop: 0, 1 and the maximum (12 in a Luxury Sprinter with 13 passengers both ways)", async () => {
  const none = await priced({ ...BASE, ...ROUND_TRIP, class: "first", passengers: "3", tip: "10" });
  assert.deepEqual([none.legs.length, none.total], [2, 2 * FLAT_AT("first", "jfk") + RATES.percentCents(2 * FARE_AT("first", "jfk"), "10")]);
  assert.equal(none.total, 62000 + 5308);
  const one = await priced({ ...BASE, ...ROUND_TRIP, class: "first", passengers: "3", tip: "10", booster_seats: "1" });
  assert.deepEqual([one.legs.length, one.seats, one.total - none.total, one.tip], [2, 4000, 4000, none.tip]);
  assert.equal(one.lines.filter((l) => l.label.startsWith("Child seats")).length, 1);
  assert.deepEqual(one.lines.at(-2), { label: "Child seats (1 x $20.00, both rides)", cents: 4000 });
  const full = await priced({ ...BASE, ...ROUND_TRIP, class: "suv", passengers: "5", infant_seats: "1", toddler_seats: "1", booster_seats: "1" });
  assert.equal(full.total, 2 * AIRPORT_TOTALS.suv.jfk + 12000, "the most a Business SUV takes, 3 child seats with 2 adults and 3 children, on both rides");
  assert.deepEqual(pairs(full.lines).at(-1), seatBoth(3));
  const max = await priced({ ...BASE, ...ROUND_TRIP, class: "sprinter", passengers: "13", ...SEATS_MAX });
  assert.deepEqual([max.legs.length, max.seats, max.total], [2, 48000, 2 * AIRPORT_TOTALS["sprinter-executive"].jfk + 48000]);
  assert.deepEqual(pairs(max.lines).at(-1), seatBoth(12));
});

await test("child seats on an hourly booking: 0, 1 and the maximum (3 in a Business SUV with 2 adults and 3 children) add count x $20.00 once, after the fare and the service fee, and the gratuity stays a percent of the fare", async () => {
  const [fare, fee] = [VEHICLES.sedan.hourly * 3, FEE(VEHICLES.sedan.hourly * 3)];
  assert.deepEqual([fare, fee, fare + fee, HOUR_TOTAL("sedan", 3)], [25500, 3060, 28560, 28560]);
  const none = await priced({ ...HOURLY, tip: "20" });
  assert.deepEqual(pairs(none.lines), [["Fare, 3 hours", fare], [FEE_LINE, fee], ["Tip for your driver (20%)", 5100]]);
  const one = await priced({ ...HOURLY, tip: "20", infant_seats: "1" });
  assert.deepEqual(pairs(one.lines), [["Fare, 3 hours", fare], [FEE_LINE, fee], seatLine(1), ["Tip for your driver (20%)", 5100]]);
  assert.deepEqual([one.total - none.total, one.value, one.tip], [2000, fare + 2000, percentCents(fare, "20")]);
  const max = await priced({ ...HOURLY, class: "suv", vehicle: "suv-denali", passengers: "5", toddler_seats: "1", booster_seats: "1", infant_seats: "1" });
  assert.deepEqual(pairs(max.lines), [["Fare, 3 hours", 30000], [FEE_LINE, 3600], seatLine(3)]);
  assert.equal(max.total, HOUR_TOTAL("suv-denali", 3) + 6000);
  assert.equal(max.total, 39600);
});

await test("child seats on trips priced by distance and time: one way adds count x $20.00 once and a return trip adds it once per ride, on top of the route fare and the service fee", async () => {
  await withMock(async () => {
    const one = await priced({ ...RIDE, class: "suv", passengers: "3", booster_seats: "2" });
    assert.deepEqual(pairs(one.lines), [["Fare", 13643], [FEE_LINE, 1637], seatLine(2)]);
    assert.deepEqual([one.total, one.service], [TN("suv", 46) + 4000, "distance"]);
    assert.equal(one.total, 19280);
    const back = await priced({ ...RIDE, ...ROUND_TRIP, to_text: GREENWICH, class: "sedan", tip: "15", infant_seats: "1" });
    assert.deepEqual(pairs(back.lines), [["Fare", 35491], [FEE_LINE, 4259], seatBoth(1), ["Tip for your driver (15%)", 5324]]);
    assert.deepEqual(back.legs.map((leg) => leg.total), [TN("sedan", 314), TN("sedan", 316)]);
    assert.equal(back.total, 35491 + 4259 + 5324 + 4000);
  });
});

await test("the seat limit: at most one child seat per passenger, counted over the three types, on one way, round trip and hourly bookings, with bad counts refused", async () => {
  await isError({ ...BASE, passengers: "2", infant_seats: "3" }, "child_seats");
  await isError({ ...BASE, passengers: "2", infant_seats: "1", toddler_seats: "1", booster_seats: "1" }, "child_seats");
  await isError({ ...BASE, ...ROUND_TRIP, passengers: "1", booster_seats: "2" }, "child_seats");
  await isError({ ...HOURLY, passengers: "2", toddler_seats: "3" }, "child_seats");
  await isError({ ...BASE, class: "sprinter", passengers: "12", ...SEATS_MAX, booster_seats: "5" }, "child_seats");
  for (const bad of ["-1", "1.5", "x", "1e1", "0x1", "99999999999999999999999", "+1"]) await isError({ ...BASE, infant_seats: bad }, "child_seats");
  for (const ok of ["", "0", "00", " 2 ", "02"]) assert.deepEqual((await run({ ...BASE, class: "sprinter", passengers: "3", infant_seats: ok })).result, { kind: "price", reason: "", hold: "" }, ok);
  assert.equal((await priced({ ...BASE, class: "sprinter", passengers: "3", infant_seats: "2" })).seatCount, 2);
  assert.equal((await priced({ ...HOURLY, class: "sprinter", vehicle: "sprinter-executive", hours: "4", passengers: "3", infant_seats: "1", booster_seats: "1" })).seatCount, 2);
  await isError({ ...BASE, passengers: "15", infant_seats: "1" }, "passengers");
  assert.deepEqual(ERRORS.child_seats, { field: "child_seats", text: "Choose at most one child seat per passenger. Children count as passengers." });
});

await test("class totals and the too small car reason include the seats: every priced class card adds the seats once, the Sprinter keeps its own reasons, and a car with fewer seats than passengers keeps the seats reason", async () => {
  const { trip } = await run({ ...BASE, passengers: "3", toddler_seats: "1" });
  assert.deepEqual(["suv", "premium", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(trip, cls)), ["suv", "premium", "first", "sedan", "electric", "sprinter"].map((cls) => FLAT_AT(cls, "jfk") + 2000));
  const two = await run({ ...BASE, passengers: "3", toddler_seats: "2" });
  assert.deepEqual(["suv", "premium", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(two.trip, cls)), [AIRPORT_TOTALS.suv.jfk + 4000, AIRPORT_TOTALS.premium.jfk + 4000, null, null, null, AIRPORT_TOTALS["sprinter-executive"].jfk + 4000], "First Class, like the sedans, takes 1 child seat");
  const crowd = await run({ ...BASE, passengers: "6", infant_seats: "5", class: "first" });
  assert.deepEqual(crowd.result, { kind: "price", reason: "seats", hold: "" });
  assert.equal(classTotal(crowd.trip, "first"), null);
  assert.equal(classTotal(crowd.trip, "suv"), null);
  assert.equal(classTotal(crowd.trip, "sprinter"), AIRPORT_TOTALS["sprinter-executive"].jfk + 10000);
});

await test("the reserve by email and WhatsApp messages and the dispatch quote path list each seat type with its count after meet and greet, only for the types chosen, and nothing when no seat is chosen", async () => {
  const { trip, price } = await run({ ...FROM_JFK, meet: "1", tip: "15", passengers: "4", infant_seats: "1", booster_seats: "1" });
  const text = composeMessage(trip, "48213590", price.total);
  assert.ok(text.includes("\nVehicle: Business SUV\nMeet and greet: Yes\nInfant seats: 1\nBooster seats: 1\nTip: 15%\nTotal shown: $273.07"), text);
  assert.ok(!text.includes("Child seats:") && !/toddler/i.test(text), text);
  const links = contactLinks(trip, "48213590", price.total);
  for (const href of [links.whatsapp, links.mailto]) assert.ok(decodeURIComponent(href).includes("\nInfant seats: 1\nBooster seats: 1\n"), href);
  assert.ok(!/seats: /.test(composeMessage((await run(FROM_JFK)).trip, "48213590", 18500)));
  for (const fields of [{ ...RIDE, to_text: "Niagara Falls, ON L2E 6T2", toddler_seats: "1" }, { ...HOURLY, hours: "13", toddler_seats: "1" }, { ...BASE, stop1_text: BROOKLYN, toddler_seats: "1" }]) {
    const out = await run(fields);
    assert.ok(["quote", "price"].includes(out.result.kind) && (out.result.reason || out.result.kind === "quote"), JSON.stringify(out.result));
    assert.ok(composeMessage(out.trip, "48213590").includes("\nChild seats: 1"), JSON.stringify(fields));
  }
});

await test("the receipt rebuilds the seat line from the payment metadata, with the price per seat it was paid at, adds it to the value, and leaves it out when the booking has no seats", () => {
  const meta = { ref: "48213590", service: "airport", direction: "from-airport", airport: "jfk", class: "suv", date: "2026-10-14", time: "07:30", legs: "1", fare_cents: "15379", tax_cents: "1845", tolls_cents: "1276", meet_cents: "2500", tip_percent: "15", tip_cents: "2307", seats_cents: "6000", child_seats: "3", infant_seats: "1", booster_seats: "2" };
  const r = receipt(meta, ON);
  assert.deepEqual(pairs(r.lines), [...LEG, ["Meet and greet", 2500], ["Child seats (3 x $20.00)", 6000], ["Tip for your driver (15%)", 2307]]);
  assert.equal(r.value, 15379 + 2500 + 6000);
  assert.equal(r.lines.reduce((sum, l) => sum + l.cents, 0), 29307);
  assert.deepEqual(pairs(receipt({ ...meta, seats_cents: "3000", child_seats: "2" }, ON).lines)[4], ["Child seats (2 x $15.00)", 3000], "an old booking keeps the price per seat it was paid at");
  assert.deepEqual(pairs(receipt({ ...meta, child_seats: "" }, ON).lines)[4], ["Child seats", 6000]);
  assert.deepEqual(pairs(receipt({ ...meta, child_seats: "7" }, ON).lines)[4], ["Child seats", 6000]);
  const none = { ...meta };
  for (const k of ["seats_cents", "child_seats", "infant_seats", "booster_seats"]) delete none[k];
  assert.deepEqual(pairs(receipt(none, ON).lines), [...LEG, ["Meet and greet", 2500], ["Tip for your driver (15%)", 2307]]);
  assert.equal(receipt(none, ON).value, 17879);
  const paidBefore = receipt({ ...meta, fare_cents: "15500", tax_cents: "1376", bcf_cents: "349", tolls_cents: "1275", tip_cents: "2325" }, ON);
  assert.deepEqual(pairs(paidBefore.lines), [...OLD_LEG, ["Meet and greet", 2500], ["Child seats (3 x $20.00)", 6000], ["Tip for your driver (15%)", 2325]], "a booking paid with sales tax and the Black Car Fund keeps its lines");
});

const LGA_ADDRESS = "LaGuardia Airport, East Elmhurst, NY 11371";
const ANN = "26 Ann St, New York, NY 10038";
const WALL = "40 Wall St, New York, NY 10005";
const CHURCH = "55 Church St, New York, NY 10007";
const STOPS = { ...BASE, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: ANN, to_text: CHURCH, to_id: "", time: "09:00" };
const stopKey = (stops, date = "2026-10-14", time = "09:00") => routeKey({ address: LGA_ADDRESS }, { address: CHURCH }, nycToUtc(date, time).toISOString(), stops.map((address) => ({ address })));
const rideOf = (trip) => trip.legs[0].ride;
const routesDown = async (fn) => {
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const sent = [];
  globalThis.fetch = async (url, init) => (sent.push(JSON.parse(init.body)), new Response("{}", { status: 503 }));
  try {
    return await fn(sent);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
};

await test("the owner's trip with a stop, LaGuardia to 26 Ann St then 55 Church St a few blocks apart, costs the whole route by distance plus STOP_FEE_CENTS from api/_rates.mjs in the all-in classes, and in Electric Class and the Luxury Sprinter the LaGuardia flat total plus STOP_FEE_CENTS, with its tolls line, an Extra stop line and the notes of an airport transfer, when that is more than the whole route by distance and time, and the whole route when that costs more, as the 16.8 miles and 43 min of the mock route do in Electric Class", async () => {
  await withMock(async () => {
    assert.equal(STOP_FEE_CENTS, 2000);
    const { trip } = await run(STOPS);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.airport, leg.direction, leg.stops, leg.reason, leg.ride]), [["lga", "manhattan", "lga", "from-airport", 1, "", { tenths: 168, minutes: 43 }]]);
    assert.deepEqual(trip.legs[0].plain, { from: "lga", to: "manhattan", airport: "lga", direction: "from-airport", back: false, reason: "", salesTax: { area: "8081", percent: "8.875" } });
    const NEAR = signRoute([[stopKey([ANN]), 100, 30]], NOW);
    const OWNER = { suv: 18900, premium: 22100, first: 28100, sedan: 16500, electric: 23500, sprinter: 47000 };
    assert.deepEqual(Object.keys(OWNER), DRIVEN);
    await vips({ ...STOPS, route: NEAR }, STOPS);
    for (const [cls, total] of Object.entries(OWNER)) {
      if (ALL_IN(cls)) {
        const price = await priced({ ...STOPS, class: cls, route: NEAR });
        assert.deepEqual([price.tolls, price.stops, price.stopCount, price.total, price.service, price.notes, price.lines.map((item) => item.label)], [0, 2000, 1, TN(cls, 100) + STOP_FEE_CENTS, "distance", ALL_IN_AIRPORT, ["Fare", FEE_LINE, "Extra stop"]], cls);
        assert.equal(price.total, total, cls);
        continue;
      }
      const whole = priceDistance(rateKey(cls), { tenths: 100, minutes: 30 }, "lga");
      assert.ok(whole.fare === Math.max(AIRPORT_FARES[rateKey(cls)].lga, distanceFare(rateKey(cls), 100, 30)) && whole.total < total, cls);
      const price = await priced({ ...STOPS, class: cls, route: NEAR });
      assert.deepEqual([price.fare, price.tolls, price.stops, price.stopCount, price.total, price.service, price.notes, price.legs], [AIRPORT_FARES[rateKey(cls)].lga, priceLeg(rateKey(cls), "lga").tolls, 2000, 1, total, "airport", [NOTES.included, POLICY.later.airport], [priceLeg(rateKey(cls), "lga")]], cls);
      assert.deepEqual(price.lines.map((item) => item.label), ["Fare", FEE_LINE, "Tolls and airport fees", "Extra stop"], cls);
      assert.deepEqual([price.total, price.value], [AIRPORT_TOTALS[rateKey(cls)].lga + STOP_FEE_CENTS, AIRPORT_FARES[rateKey(cls)].lga + STOP_FEE_CENTS], cls);
    }
    const MOCK = { suv: 20940, premium: 24310, first: 31160, sedan: 18200, electric: 23776, sprinter: 47000 };
    for (const [cls, total] of Object.entries(MOCK)) {
      if (ALL_IN(cls)) {
        assert.equal(total, TN(cls, 168) + STOP_FEE_CENTS, cls);
        assert.equal((await priced({ ...STOPS, class: cls })).total, total, cls);
        continue;
      }
      const whole = priceDistance(rateKey(cls), { tenths: 168, minutes: 43 }, "lga");
      const flat = AIRPORT_TOTALS[rateKey(cls)].lga - priceLeg(rateKey(cls), "lga").tolls + STOP_FEE_CENTS;
      const price = await priced({ ...STOPS, class: cls });
      assert.equal(price.total, total, cls);
      assert.equal(price.total, cls === "sprinter" ? flat + priceLeg(rateKey(cls), "lga").tolls : whole.total, cls);
      assert.equal(whole.total > flat, cls !== "sprinter", `${cls}: the whole route is dearer than the flat total plus the fee`);
      if (cls !== "sprinter") assert.deepEqual([price.fare, price.fee, price.stops, price.tolls, price.service, price.notes, price.lines.map((item) => item.label)], [distanceFare(rateKey(cls), 168, 43), FEE(price.fare), 0, 0, "distance", [POLICY.later.outside], ["Fare", FEE_LINE]], cls);
    }
    assert.deepEqual(["electric", "sprinter"].map((cls) => priceDistance(rateKey(cls), { tenths: 168, minutes: 43 }, "lga").total), [23776, AIRPORT_TOTALS["sprinter-executive"].lga - priceLeg("sprinter-executive", "lga").tolls], "the whole route alone");
    const sprinter = await priced({ ...STOPS, class: "sprinter" });
    assert.deepEqual([distanceFare("sprinter-executive", 168, 43), AIRPORT_FARES["sprinter-executive"].lga], [Math.max(35000, 8000 + 15120 + 43 * 145), 39039]);
    assert.deepEqual(pairs(sprinter.lines), [["Fare", 39039], [FEE_LINE, 4685], ["Tolls and airport fees", 1276], ["Extra stop", 2000]]);
    assert.deepEqual(pairs(shownLines(sprinter.lines)), [["Fare", 39039], [FEE_LINE, 4685], ["Tolls", 1276], ["Extra stop", 2000]]);
    assert.deepEqual([sprinter.total, sprinter.service, sprinter.notes], [AIRPORT_TOTALS["sprinter-executive"].lga + STOP_FEE_CENTS, "airport", [NOTES.included, POLICY.later.airport]]);
    assert.equal(sprinter.total, 47000, "the client's LaGuardia trip by 26 Ann St to 55 Church St in the Luxury Sprinter is $470.00");
    const extras = await priced({ ...STOPS, class: "sprinter", tip: "20", meet: "1", toddler_seats: "1" });
    assert.deepEqual([extras.fare, extras.fee, extras.stops, extras.meet, extras.seats, extras.tip, extras.total], [39039, 4685, 2000, 8000, 2000, percentCents(39039, "20"), 47000 + 8000 + 2000 + percentCents(39039, "20")], "the stop fee carries no service fee and is outside the gratuity, like meet and greet and child seats");
    assert.deepEqual(pairs(extras.lines).map(([label]) => label), ["Fare", FEE_LINE, "Tolls and airport fees", "Meet and greet", "Extra stop", "Child seats (1 x $20.00)", "Tip for your driver (20%)"]);
    const owner = await priced({ ...STOPS, class: "sprinter", route: signRoute([[stopKey([ANN]), 125, 46]], NOW) });
    assert.deepEqual([distanceFare("sprinter-executive", 125, 46), 8000 + 11250 + 46 * 145], [35000, 25920]);
    assert.deepEqual([pairs(owner.lines), owner.total, (await priced({ ...STOPS, route: NEAR })).total], [pairs(sprinter.lines), AIRPORT_TOTALS["sprinter-executive"].lga + STOP_FEE_CENTS, 18900]);
    assert.deepEqual(["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(trip, cls)), [20940, 24310, 37178, 31160, 18200, 23776, 47000]);
    const { trip: nearTrip } = await run({ ...STOPS, route: NEAR });
    assert.deepEqual(["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"].map((cls) => classTotal(nearTrip, cls)), [18900, 22100, 37000, 28100, 16500, 23500, 47000]);
    assert.equal(serviceLabel(nearTrip), "Business SUV, 10.0 miles and 30 min");
    assert.equal(serviceLabel({ ...nearTrip, class: "electric" }), "From LaGuardia (LGA), Electric Class");
    assert.equal(serviceLabel(trip), "Business SUV, 16.8 miles and 43 min");
    assert.equal(composeMessage(nearTrip, "48213590", 18900), ["Hi NYC LUX RIDE, I would like to book this trip.", "Reference: 48213590", "Trip: One way", "Pickup: LaGuardia (LGA)", `Stop 1: ${ANN} (Manhattan)`, `Drop-off: ${CHURCH} (Manhattan)`, "Date: Wed, Oct 14, 2026", "Time: 9:00 AM", "Passengers: 2", "Vehicle: Business SUV", "Total shown: $189.00"].join("\n"));
    const stopPoints = [{ address: LGA_ADDRESS }, { address: ANN }, { address: CHURCH }];
    assert.deepEqual([...readRoute(trip.route, NOW).entries()].map(([key, { tenths, minutes }]) => [key, tenths, minutes]), [[stopKey([ANN]), 168, 43], [freeKey(stopPoints), 168, 43]], "a flat ride without the stop needs no route of its own, and the whole route is signed with its traffic-free distance");
    const far = { tenths: 250, minutes: 70 };
    for (const cls of ["suv", "premium", "first", "sedan"]) assert.equal((await priced({ ...STOPS, class: cls, route: signRoute([[stopKey([ANN]), 250, 70]], NOW) })).total, TN(cls, 250) + STOP_FEE_CENTS, cls);
    for (const [cls, fare, stops] of [["electric", 26851, 0], ["sprinter", AIRPORT_FARES["sprinter-executive"].lga, 2000]]) {
      const price = await priced({ ...STOPS, class: cls, route: signRoute([[stopKey([ANN]), 250, 70]], NOW) });
      assert.deepEqual([price.fare, price.stops, price.total, price.service], [fare, stops, stops ? OWNER[cls] : priceDistance(rateKey(cls), far).total, stops ? "airport" : "distance"], cls);
      assert.equal(price.total, Math.max(priceDistance(rateKey(cls), far, "lga").total, OWNER[cls]), cls);
      assert.ok(price.total >= OWNER[cls], `${cls}: a far stop never costs less than a near one`);
    }
    const long = await priced({ ...STOPS, class: "electric", route: signRoute([[stopKey([ANN]), 250, 70]], NOW) });
    assert.deepEqual([long.fare, long.total, long.tolls, long.notes, long.lines.map((item) => item.label)], [distanceFare("electric", 250, 70), priceDistance("electric", far).total, 0, [POLICY.later.outside], ["Fare", FEE_LINE]]);
    const longSuv = await priced({ ...STOPS, route: signRoute([[stopKey([ANN]), 250, 70]], NOW) });
    assert.deepEqual([longSuv.total, longSuv.tolls, longSuv.notes, longSuv.lines.map((item) => item.label)], [23400, 0, ALL_IN_AIRPORT, ["Fare", FEE_LINE, "Extra stop"]]);
    const back = await priced({ ...STOPS, from_text: CHURCH, from_id: "", stop1_text: ANN, to_text: "LaGuardia (LGA)", to_id: "lga", meet: "1" });
    assert.deepEqual([back.meet, back.stops, back.total, back.service], [0, 2000, TN("suv", 168) + STOP_FEE_CENTS, "distance"]);
    const backElectric = await priced({ ...STOPS, from_text: CHURCH, from_id: "", stop1_text: ANN, to_text: "LaGuardia (LGA)", to_id: "lga", meet: "1", class: "electric" });
    assert.deepEqual([backElectric.fare, backElectric.meet, backElectric.stops, backElectric.total, backElectric.service], [distanceFare("electric", 168, 43), 0, 0, 23776, "distance"]);
    const backNear = await priced({ ...STOPS, from_text: CHURCH, from_id: "", stop1_text: ANN, to_text: "LaGuardia (LGA)", to_id: "lga", meet: "1", route: signRoute([[routeKey({ address: CHURCH }, { address: LGA_ADDRESS }, nycToUtc("2026-10-14", "09:00").toISOString(), [{ address: ANN }]), 100, 30]], NOW) });
    assert.deepEqual([backNear.meet, backNear.stops, backNear.total, backNear.service], [0, 2000, TN("suv", 100) + STOP_FEE_CENTS, "distance"]);
    const backNearElectric = await priced({ ...STOPS, from_text: CHURCH, from_id: "", stop1_text: ANN, to_text: "LaGuardia (LGA)", to_id: "lga", meet: "1", class: "electric", route: signRoute([[routeKey({ address: CHURCH }, { address: LGA_ADDRESS }, nycToUtc("2026-10-14", "09:00").toISOString(), [{ address: ANN }]), 100, 30]], NOW) });
    assert.deepEqual([backNearElectric.fare, backNearElectric.meet, backNearElectric.stops, backNearElectric.total, backNearElectric.service], [AIRPORT_FARES.electric.lga, 0, 2000, 23500, "airport"]);
    for (const cls of Object.keys(CLASSES)) {
      const key = rateKey(cls);
      if (FLAT(cls)) {
        await vips({ ...STOPS, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" }, { ...FROM_JFK, stop1_text: "Hoboken, NJ 07030", to_text: "LaGuardia (LGA)", to_id: "lga" });
        continue;
      }
      if (ALL_IN(key)) {
        const toJfk = await priced({ ...STOPS, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" });
        const back = await priced({ ...FROM_JFK, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "LaGuardia (LGA)", to_id: "lga" });
        assert.deepEqual([toJfk.stops, toJfk.total, back.total], [STOP_FEE_CENTS, TN(key, 168, true) + STOP_FEE_CENTS, TN(key, 168, true) + STOP_FEE_CENTS], `${cls} a stop in New Jersey between two New York airports pays the crossing`);
        if (cls === "suv") assert.equal(toJfk.total, 22940);
        continue;
      }
      const floor = Math.max(AIRPORT_TOTALS[key].lga, AIRPORT_TOTALS[key].jfk);
      const stopRule = (leg) => Math.max(floorPrice(priceRide(key, leg.ride, [leg.from, leg.to]), floor).total, floorPrice(priceRide(key, leg.plain.ride, [leg.from, leg.to]), floor).total + STOP_FEE_CENTS);
      const toJfk = await priced({ ...STOPS, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" });
      const { trip: viaHoboken } = await run({ ...STOPS, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" });
      const ride = viaHoboken.legs[0].ride;
      assert.equal(toJfk.total, stopRule(viaHoboken.legs[0]), `${cls} from LaGuardia to JFK is priced by distance without the stop too, at least the JFK flat total, so the stop rule prices it`);
      assert.ok(toJfk.total >= floor + toJfk.stops, cls);
      const { trip: back, price: backPrice } = await run({ ...FROM_JFK, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "LaGuardia (LGA)", to_id: "lga" });
      assert.equal(backPrice.total, stopRule(back.legs[0]), `${cls} from JFK to LaGuardia`);
      if (cls === "electric") assert.deepEqual([ride, toJfk.fare, toJfk.stops, toJfk.total], [{ tenths: 168, minutes: 43 }, 22321, STOP_FEE_CENTS, 27000]);
      if (cls === "sprinter") assert.deepEqual([toJfk.total, toJfk.stops], [AIRPORT_TOTALS["sprinter-executive"].jfk + STOP_FEE_CENTS, STOP_FEE_CENTS], "the JFK flat total prices the Sprinter, plus the stop");
    }
  });
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const sent = [];
  globalThis.fetch = async (url, init) => (sent.push(JSON.parse(init.body)), new Response(JSON.stringify({ routes: [{ duration: "4200s", distanceMeters: 40234 }] }), { status: 200, headers: { "content-type": "application/json" } }));
  try {
    const price = (await run({ ...STOPS, date: "2026-10-28" })).price;
    assert.deepEqual(sent.map((body) => [body.origin, body.intermediates, body.destination, body.routingPreference]), [[{ address: LGA_ADDRESS }, [{ address: ANN }], { address: CHURCH }, "TRAFFIC_AWARE"], [{ address: LGA_ADDRESS }, [{ address: ANN }], { address: CHURCH }, "TRAFFIC_UNAWARE"]]);
    assert.deepEqual([price.total, price.stops, price.service], [TN("suv", 250) + STOP_FEE_CENTS, STOP_FEE_CENTS, "distance"]);
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("the stop fee and the whole route are compared like for like in Electric Class: the flat airport total without its tolls line plus the fee against the whole route by distance and time, whose tolls are charged after the ride, so a whole route of 13.5 miles and 50 min, which bills 37 minutes, pays the fee and 13.6, 24.5 and 25.0 miles pay the whole route, while the all-in classes pay the whole route plus the fee", async () => {
  await withMock(async () => {
    const lga = priceLeg("electric", "lga");
    const fee = lga.total - lga.tolls + STOP_FEE_CENTS;
    assert.deepEqual([fee, priceDistance("electric", { tenths: 135, minutes: 50 }, "lga").total, priceDistance("electric", { tenths: 136, minutes: 50 }, "lga").total], [22224, 22142, 22275]);
    assert.deepEqual([priceDistance("electric", { tenths: 90, minutes: 50 }, "lga").total, distanceFare("electric", 111, 50), 10621 + 4906 + 37 * 74], [20224, 18265, 18265]);
    const at = async (tenths, cls = "electric") => priced({ ...STOPS, class: cls, route: signRoute([[stopKey([ANN]), tenths, 50]], NOW) });
    const near = await at(135);
    assert.deepEqual([near.total, near.tolls, near.stops, near.service, near.notes], [AIRPORT_TOTALS.electric.lga + STOP_FEE_CENTS, lga.tolls, STOP_FEE_CENTS, "airport", [NOTES.included, POLICY.later.airport]]);
    for (const tenths of [136, 245, 250]) {
      const far = await at(tenths);
      const whole = priceDistance("electric", { tenths, minutes: 50 }, "lga");
      assert.deepEqual([far.total, far.tolls, far.stops, far.service, far.notes], [whole.total, 0, 0, "distance", [POLICY.later.outside]], String(tenths));
    }
    assert.deepEqual([(await at(245)).total, (await at(250)).total], [28168, 28416]);
    for (const tenths of [111, 112, 245, 250]) {
      const suv = await at(tenths, "suv");
      assert.deepEqual([suv.total, suv.tolls, suv.stops, suv.service, suv.notes], [TN("suv", tenths) + STOP_FEE_CENTS, 0, STOP_FEE_CENTS, "distance", ALL_IN_AIRPORT], String(tenths));
    }
    assert.deepEqual([(await at(111, "suv")).total, (await at(250, "suv")).total], [19230, 23400]);
  });
});

await test("trips with stops whose parts are all airport transfers take the stop rule like every other trip with stops: the whole route by distance plus STOP_FEE_CENTS per stop in the all-in classes, and in Electric Class and the Luxury Sprinter the higher of the trip without the stops plus STOP_FEE_CENTS per stop and the whole route by distance and time, never below the highest airport fare on the route, one way, with two stops and round trip, and with Google routes off they stay with dispatch as stop-leg", async () => {
  const JFK_STOP = { stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk" };
  const WHOLE = { tenths: 168, minutes: 43 };
  const FLOOR = { electric: 23776, sprinter: 43724 };
  const FLOOR_NJ = { ...FLOOR, sprinter: 46224 };
  const BY_ROUTE = [
    [{ ...BASE, ...JFK_STOP, to_text: BROOKLYN, to_id: "" }, ["jfk"]],
    [{ ...BASE, from_text: BROOKLYN, ...JFK_STOP, to_text: MANHATTAN, to_id: "" }, ["jfk"]],
    [{ ...BASE, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: BROOKLYN }, ["lga", "jfk"]],
    [{ ...BASE, from_text: "Newark Liberty (EWR)", from_id: "ewr", stop1_text: MANHATTAN, to_text: "Teterboro (TEB)", to_id: "teb" }, ["ewr", "teb"]],
    [{ ...FROM_JFK, stop1_text: MANHATTAN, to_text: "LaGuardia (LGA)", to_id: "lga" }, ["jfk", "lga"]],
  ];
  const TWO = { ...FROM_JFK, stop1_text: MANHATTAN, stop2_text: "LaGuardia (LGA)", stop2_id: "lga", to_text: BROOKLYN };
  const BY_FEE = { electric: 29000, sprinter: 49000 };
  const BY_FEE_ROUND = { electric: 54000, sprinter: 94000 };
  const ALL_IN_SUV = [20940, 20940, 20940, 22940, 20940];
  await withMock(async () => {
    for (const cls of Object.keys(CLASSES)) {
      if (FLAT(cls)) {
        await vips(...BY_ROUTE.map(([fields]) => fields), TWO, { ...TWO, ...ROUND_TRIP });
        continue;
      }
      if (ALL_IN(rateKey(cls))) {
        for (const [i, [fields, airports]] of BY_ROUTE.entries()) {
          const price = await priced({ ...fields, class: cls });
          assert.deepEqual([price.total, price.stops, price.tolls, price.service, price.notes], [TN(cls, 168, airports.includes("ewr")) + STOP_FEE_CENTS, STOP_FEE_CENTS, 0, "distance", ALL_IN_AIRPORT], `${cls} ${JSON.stringify(fields)}`);
          if (cls === "suv") assert.equal(price.total, ALL_IN_SUV[i]);
        }
        const two = await priced({ ...TWO, class: cls });
        assert.deepEqual([two.total, two.stops, two.stopCount, two.service, pairs(two.lines).map(([label]) => label)], [TN(cls, 168) + 2 * STOP_FEE_CENTS, 2 * STOP_FEE_CENTS, 2, "distance", ["Fare", FEE_LINE, "Extra stops (2 x $20.00)"]], cls);
        const round = await priced({ ...TWO, ...ROUND_TRIP, class: cls });
        assert.deepEqual([round.total, round.stops, round.legs.map((leg) => leg.total)], [2 * TN(cls, 168) + 2 * STOP_FEE_CENTS, 2 * STOP_FEE_CENTS, [TN(cls, 168), TN(cls, 168)]], cls);
        if (cls === "suv") assert.deepEqual([two.total, round.total], [22940, 41880]);
        continue;
      }
      for (const [fields, airports] of BY_ROUTE) {
        const price = await priced({ ...fields, class: cls });
        const interstate = airports.includes("ewr");
        const whole = priceDistance(rateKey(cls), WHOLE, ...airports);
        if (airports.length === 2) {
          const { trip: between } = await run({ ...fields, class: cls });
          const floor = Math.max(...airports.map((airport) => AIRPORT_TOTALS[rateKey(cls)][airport]));
          const direct = floorPrice(priceRide(rateKey(cls), between.legs[0].plain.ride, airports), floor);
          const route = floorPrice(whole, floor);
          const fee = direct.total + STOP_FEE_CENTS > route.total;
          assert.deepEqual([price.total, price.stops, price.service], [Math.max(route.total, direct.total + STOP_FEE_CENTS), fee ? STOP_FEE_CENTS : 0, "distance"], `${cls} a trip between two airports by a stop takes the stop rule, never below the flat total of either airport ${JSON.stringify(fields)}`);
          assert.ok(price.total >= floor + price.stops && route.total >= (interstate ? FLOOR_NJ : FLOOR)[cls], `${cls} ${JSON.stringify(fields)}`);
          continue;
        }
        assert.deepEqual([price.total, price.fare, price.fee, price.tolls, price.stops, price.service, price.notes], [(interstate ? FLOOR_NJ : FLOOR)[cls], whole.fare, whole.fee, 0, 0, "distance", [POLICY.later.outside]], `${cls} ${JSON.stringify(fields)}`);
        assert.equal(whole.fare, Math.max(distanceFare(rateKey(cls), 168, 43), ...airports.map((airport) => AIRPORT_FARES[rateKey(cls)][airport])), `${cls} never below the highest airport fare on the route`);
        assert.deepEqual(price.lines.map((item) => item.label), ["Fare", FEE_LINE], "Newark by a Manhattan stop to Teterboro carries the same service fee line");
      }
      const two = await priced({ ...TWO, class: cls });
      assert.deepEqual([two.total, two.legs, two.stops, two.stopCount, two.service, two.notes], [BY_FEE[cls], [priceLeg(rateKey(cls), "jfk")], 2 * STOP_FEE_CENTS, 2, "airport", [NOTES.included, POLICY.later.airport]], cls);
      assert.deepEqual(pairs(two.lines).map(([label]) => label), ["Fare", FEE_LINE, "Tolls and airport fees", "Extra stops (2 x $20.00)"], cls);
      const round = await priced({ ...TWO, ...ROUND_TRIP, class: cls });
      assert.deepEqual([round.total, round.legs, round.stops, round.service], [BY_FEE_ROUND[cls], [priceLeg(rateKey(cls), "jfk"), priceLeg(rateKey(cls), "jfk")], 2 * STOP_FEE_CENTS, "airport"], cls);
      assert.equal(BY_FEE[cls], AIRPORT_TOTALS[rateKey(cls)].jfk + 2 * STOP_FEE_CENTS, cls);
      assert.equal(BY_FEE_ROUND[cls], 2 * AIRPORT_TOTALS[rateKey(cls)].jfk + 2 * STOP_FEE_CENTS, cls);
      assert.ok(priceLeg(rateKey(cls), "jfk").total - priceLeg(rateKey(cls), "jfk").tolls + 2 * STOP_FEE_CENTS > priceDistance(rateKey(cls), WHOLE, "jfk", "lga").total, cls);
    }
    const { trip } = await run(BY_ROUTE[0][0]);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.stops, leg.flat, leg.reason, leg.ride, leg.plain && leg.plain.ride]), [["manhattan", "brooklyn", 1, undefined, "", WHOLE, { tenths: 46, minutes: 27 }]]);
    assert.equal(serviceLabel(trip), "Business SUV, 16.8 miles and 43 min");
    const { trip: between } = await run(BY_ROUTE[4][0]);
    assert.deepEqual([between.legs.length, between.legs[0].plain.reason, between.legs[0].plain.ride.tenths > 0], [1, "", true], "a trip between two airports by a stop has a price without the stop too, by distance and time");
    await isQuote({ ...FROM_JFK, stop1_text: "Brooklyn", stop2_text: "LaGuardia (LGA)", stop2_id: "lga", to_text: "Queens" }, "street-address");
  });
  for (const [fields] of BY_ROUTE) await isQuote(fields, "stop-leg");
  await isQuote(TWO, "stop-leg");
  await isQuote({ ...TWO, ...ROUND_TRIP }, "stop-leg");
});

await test("a part of the ride out between two airports, an airport stop next to an airport pickup or drop-off or two airport stops in a row, takes the stop rule like every other trip with stops, the whole route plus the fee per stop in the all-in classes and the old rule in Electric Class and the Luxury Sprinter, one way, with two stops and round trip, and a return between two airports or a stop at another airport is priced over its route too, while JFK to Manhattan by an airport in the Executive Sedan and First Class pays the higher of the owner's price and the whole route, plus the fee per stop, like the Business SUV's $185", async () => {
  const J = { text: "John F. Kennedy (JFK)", id: "jfk" };
  const L = { text: "LaGuardia (LGA)", id: "lga" };
  const E = { text: "Newark Liberty (EWR)", id: "ewr" };
  const T = { text: "Teterboro (TEB)", id: "teb" };
  const H = { text: "Westchester County (HPN)", id: "hpn" };
  const at = (name, end) => (typeof end === "string" ? { [`${name}_text`]: end, [`${name}_id`]: "" } : { [`${name}_text`]: end.text, [`${name}_id`]: end.id });
  const trip = (from, stops, to, extra = {}) => ({ ...BASE, ...at("from", from), ...(stops[0] && at("stop1", stops[0])), ...(stops[1] && at("stop2", stops[1])), ...at("to", to), ...extra });
  const WHOLE = { tenths: 168, minutes: 43 };
  const FLOOR = { electric: 23776 };
  const ONE_FEE = { electric: 27000 };
  const TWO_FEES = { electric: 29000 };
  const OUT_ROUND = { electric: 45276 };
  const BACK_ROUND = { electric: 52000 };
  const ALL_IN_CASES = [[false, 1, 1], [false, 1, 1], [true, 1, 1], [false, 2, 1], [true, 2, 1], [false, 1, 2], [false, 1, 2]];
  const ALL_IN_SUV = [20940, 20940, 22940, 22940, 24940, 39880, 39880];
  const EXECUTIVE = [
    [47000, "airport", STOP_FEE_CENTS, AIRPORT_TOTALS["sprinter-executive"].lga + STOP_FEE_CENTS],
    [47000, "airport", STOP_FEE_CENTS, AIRPORT_TOTALS["sprinter-executive"].jfk + STOP_FEE_CENTS],
    [49500, "airport", STOP_FEE_CENTS, AIRPORT_TOTALS["sprinter-executive"].teb + STOP_FEE_CENTS],
    [43724, "distance", 0, priceDistance("sprinter-executive", WHOLE, "jfk", "lga").total],
    [49000, "airport", 2 * STOP_FEE_CENTS, AIRPORT_TOTALS["sprinter-executive"].jfk + 2 * STOP_FEE_CENTS],
    [92000, "airport", STOP_FEE_CENTS, 2 * AIRPORT_TOTALS["sprinter-executive"].lga + STOP_FEE_CENTS],
    [92000, "airport", STOP_FEE_CENTS, 2 * AIRPORT_TOTALS["sprinter-executive"].jfk + STOP_FEE_CENTS],
  ];
  const CASES = [
    ["350 5th Ave by JFK to LaGuardia", trip(MANHATTAN, [J], L), FLOOR, "distance", 0, (cls) => priceDistance(rateKey(cls), WHOLE, "jfk", "lga").total],
    ["JFK by LaGuardia to 350 5th Ave", trip(J, [L], MANHATTAN), ONE_FEE, "airport", STOP_FEE_CENTS, (cls) => AIRPORT_TOTALS[rateKey(cls)].jfk + STOP_FEE_CENTS],
    ["350 5th Ave by Newark to Teterboro", trip(MANHATTAN, [E], T), ONE_FEE, "airport", STOP_FEE_CENTS, (cls) => AIRPORT_TOTALS[rateKey(cls)].teb + STOP_FEE_CENTS],
    ["350 5th Ave by JFK and LaGuardia to 200 Park Ave", trip(MANHATTAN, [J, L], PARK), FLOOR, "distance", 0, (cls) => priceDistance(rateKey(cls), WHOLE, "jfk", "lga").total],
    ["JFK by LaGuardia and Newark to 350 5th Ave", trip(J, [L, E], MANHATTAN), TWO_FEES, "airport", 2 * STOP_FEE_CENTS, (cls) => AIRPORT_TOTALS[rateKey(cls)].jfk + 2 * STOP_FEE_CENTS],
    ["350 5th Ave by JFK to LaGuardia, round trip", trip(MANHATTAN, [J], L, ROUND_TRIP), OUT_ROUND, "distance", 0, (cls) => priceDistance(rateKey(cls), WHOLE, "jfk", "lga").total + AIRPORT_TOTALS[rateKey(cls)].lga],
    ["277 Bedford Ave by LaGuardia to JFK, round trip", trip(BROOKLYN, [L], J, ROUND_TRIP), BACK_ROUND, "airport", STOP_FEE_CENTS, (cls) => 2 * AIRPORT_TOTALS[rateKey(cls)].jfk + STOP_FEE_CENTS],
  ];
  let owned = 0;
  await withMock(async () => {
    for (const cls of Object.keys(CLASSES)) {
      if (FLAT(cls)) {
        await vips(...CASES.map(([, fields]) => fields));
        continue;
      }
      for (const [i, [name, fields, totals, service, stops, rule]] of CASES.entries()) {
        const price = await priced({ ...fields, class: cls });
        if (ALL_IN(rateKey(cls))) {
          const [nj, count, legs] = ALL_IN_CASES[i];
          const own = [1, 4].includes(i) && Object.hasOwn(RATES.OWNER_FLATS, rateKey(cls)) && Object.hasOwn(RATES.OWNER_FLATS[rateKey(cls)], "jfk") ? FLAT_AT(cls, "jfk") : 0;
          if (own > TN(cls, 168, nj)) {
            assert.deepEqual([price.total, price.service, price.stops, price.notes], [own + count * STOP_FEE_CENTS, "airport", count * STOP_FEE_CENTS, [NOTES.included, POLICY.later.airport]], `${cls} ${name}: the owner's JFK and Manhattan price plus the stop fee, above the whole route`);
            owned++;
            continue;
          }
          assert.deepEqual([price.total, price.service, price.stops, price.notes], [TN(cls, 168, nj) + count * STOP_FEE_CENTS + (legs - 1) * TN(cls, 168), "distance", count * STOP_FEE_CENTS, ALL_IN_AIRPORT], `${cls} ${name}`);
          if (cls === "suv") assert.equal(price.total, ALL_IN_SUV[i], name);
          assert.equal(price.lines.reduce((sum, item) => sum + item.cents, 0), price.total, `${cls} ${name}`);
          continue;
        }
        const want = cls === "sprinter" ? EXECUTIVE[i] : [totals[cls], typeof service === "function" ? service(cls) : service, typeof stops === "function" ? stops(cls) : stops, rule(cls)];
        assert.deepEqual([price.total, price.service, price.stops], want.slice(0, 3), `${cls} ${name}`);
        assert.equal(price.total, want[3], `${cls} ${name}`);
        assert.equal(price.lines.reduce((sum, item) => sum + item.cents, 0), price.total, `${cls} ${name}`);
      }
      const charged = cls === "sprinter" ? (a, b) => a > b : (a, b) => a <= b;
      if (!ALL_IN(rateKey(cls))) assert.ok(charged(AIRPORT_TOTALS[rateKey(cls)].lga - priceLeg(rateKey(cls), "lga").tolls + STOP_FEE_CENTS, priceDistance(rateKey(cls), WHOLE, "jfk", "lga").total), `${cls}: the whole route is charged when it costs at least the trip without the stop plus the fee, and the Executive Sprinter, whose JFK and LaGuardia fares are the same, pays the trip without the stop plus the fee`);
    }
    assert.equal(owned, 2, "the Executive Sedan and First Class by LaGuardia, while by LaGuardia and Newark the whole route with the New Jersey amount costs more");
    const tie = await priced({ ...CASES[0][1], class: "electric" });
    assert.deepEqual([pairs(tie.lines), tie.notes], [[["Fare", 21229], [FEE_LINE, 2547]], [POLICY.later.outside]]);
    assert.equal(AIRPORT_TOTALS.electric.lga - priceLeg("electric", "lga").tolls + STOP_FEE_CENTS, 22224, "the whole route of Electric Class costs more than A and B is charged");
    const suvTie = await priced(CASES[0][1]);
    assert.deepEqual([pairs(suvTie.lines), suvTie.notes], [[["Fare", 16911], [FEE_LINE, 2029], ["Extra stop", 2000]], ALL_IN_AIRPORT]);
    const fee = await priced({ ...CASES[1][1], class: "electric" });
    assert.deepEqual([pairs(fee.lines), fee.legs, fee.notes], [[["Fare", 21182], [FEE_LINE, 2542], ["Tolls and airport fees", 1276], ["Extra stop", 2000]], [priceLeg("electric", "jfk")], [NOTES.included, POLICY.later.airport]]);
    const fees = await priced(CASES[4][1]);
    assert.deepEqual(pairs(fees.lines).at(-1), ["Extra stops (2 x $20.00)", 4000]);
    const out = await priced({ ...CASES[5][1], class: "electric" });
    assert.deepEqual([out.legs, pairs(out.lines).map(([label]) => label), out.notes], [[priceDistance("electric", WHOLE, "jfk", "lga"), priceLeg("electric", "lga")], ["Fare", FEE_LINE, "Tolls and airport fees"], [NOTES.returnFlat, POLICY.later.returnFlat]]);
    const back = await priced({ ...CASES[6][1], class: "electric" });
    assert.deepEqual([back.legs, pairs(back.lines).at(-1)], [[priceLeg("electric", "jfk"), priceLeg("electric", "jfk")], ["Extra stop", 2000]]);
    for (const [name, fields] of CASES) {
      const { trip: resolved } = await run(fields);
      assert.deepEqual(resolved.legs.filter((item) => !item.back).map((item) => [item.stops, item.reason, item.ride]), [[(fields.stop2_text ? 2 : 1), "", WHOLE]], name);
    }
    for (const fields of [trip(J, [MANHATTAN], L, ROUND_TRIP), trip(L, [BROOKLYN], J, ROUND_TRIP), trip(MANHATTAN, [J], H), trip(MANHATTAN, [H], J), trip(L, [H], MANHATTAN), trip(J, [L, H], MANHATTAN)]) {
      await vips(fields);
      for (const cls of DRIVEN) {
        const price = await priced({ ...fields, class: cls });
        assert.equal(price.lines.reduce((sum, item) => sum + item.cents, 0), price.total, `${cls} ${JSON.stringify(fields)}`);
      }
      const { trip: resolved } = await run(fields);
      assert.ok(resolved.route && resolved.legs.every((item) => !item.reason && (item.ride || item.flat)), JSON.stringify(fields));
      if (fields.return) {
        const ride = resolved.legs.find((item) => item.back);
        assert.ok(ride.ride && priceTrip({ ...resolved, class: "electric" }).legs.at(-1).total >= Math.max(AIRPORT_TOTALS.electric.jfk, AIRPORT_TOTALS.electric.lga), "the return between two airports is priced by distance, in Electric Class never below either flat total");
        assert.equal(priceTrip(resolved).legs.at(-1).total, TN("suv", Number.isInteger(ride.ride.free) ? ride.ride.free : ride.ride.tenths), "the Business SUV return between two airports is priced by distance");
      }
    }
  });
  for (const [, fields] of CASES) await isQuote(fields, "stop-leg");
});

await test("with Google routes failing, trips with stops that need their whole route ask Google once for the whole route through the stops in order, once for its traffic-free distance and once more for the ride without the stops when that is priced by distance, then stay with dispatch as stop-leg, also when a part is an airport transfer or runs between two airports", async () => {
  const point = (id) => (localById(id).gid ? { placeId: localById(id).gid } : { address: localById(id).addr });
  const aware = (sent) => sent.filter((body) => body.routingPreference !== "TRAFFIC_UNAWARE").map((body) => [body.origin, body.intermediates, body.destination]);
  const free = (sent) => sent.filter((body) => body.routingPreference === "TRAFFIC_UNAWARE").map((body) => [body.origin, body.intermediates, body.destination]);
  await routesDown(async (sent) => {
    await isQuote({ ...FROM_JFK, stop1_text: MANHATTAN, to_text: "LaGuardia (LGA)", to_id: "lga", date: "2026-11-05" }, "stop-leg");
    assert.deepEqual(aware(sent), [[point("jfk-t4"), [{ address: MANHATTAN }], point("lga")], [point("jfk-t4"), [], point("lga")]], "a trip between two airports is priced by distance without the stop too, so its ride without the stop is asked for");
    assert.deepEqual(free(sent), [[point("jfk-t4"), [{ address: MANHATTAN }], point("lga")]], "only the whole route asks for its traffic-free distance");
    sent.length = 0;
    await isQuote({ ...BASE, from_text: BROOKLYN, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: MANHATTAN, to_id: "", date: "2026-11-05" }, "stop-leg");
    assert.deepEqual(aware(sent), [[{ address: BROOKLYN }, [point("jfk")], { address: MANHATTAN }], [{ address: BROOKLYN }, [], { address: MANHATTAN }]]);
    assert.deepEqual(free(sent), [[{ address: BROOKLYN }, [point("jfk")], { address: MANHATTAN }]]);
    sent.length = 0;
    await isQuote({ ...FROM_JFK, stop1_text: MANHATTAN, stop2_text: "LaGuardia (LGA)", stop2_id: "lga", to_text: BROOKLYN, date: "2026-11-05" }, "stop-leg");
    assert.deepEqual(aware(sent), [[point("jfk-t4"), [{ address: MANHATTAN }, point("lga")], { address: BROOKLYN }]]);
    assert.deepEqual(free(sent), [[point("jfk-t4"), [{ address: MANHATTAN }, point("lga")], { address: BROOKLYN }]]);
    sent.length = 0;
    await isQuote({ ...FROM_JFK, stop1_text: "LaGuardia (LGA)", stop1_id: "lga", date: "2026-11-05" }, "stop-leg");
    await isQuote({ ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", stop2_text: "LaGuardia (LGA)", stop2_id: "lga", to_text: PARK, to_id: "", date: "2026-11-05" }, "stop-leg");
    assert.deepEqual(aware(sent), [[point("jfk-t4"), [point("lga")], { address: MANHATTAN }], [{ address: MANHATTAN }, [point("jfk"), point("lga")], { address: PARK }], [{ address: MANHATTAN }, [], { address: PARK }]]);
    assert.deepEqual(free(sent), [[point("jfk-t4"), [point("lga")], { address: MANHATTAN }], [{ address: MANHATTAN }, [point("jfk"), point("lga")], { address: PARK }]]);
    sent.length = 0;
    await isQuote({ ...FROM_JFK, stop1_text: MANHATTAN, to_text: "LaGuardia (LGA)", to_id: "lga", ...ROUND_TRIP, date: "2026-11-05", return_date: "2026-11-06" }, "stop-leg");
    await isQuote({ ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: "Westchester County (HPN)", to_id: "hpn", date: "2026-11-05" }, "stop-leg");
    const asked = new Set(sent.map((body) => JSON.stringify([body.origin, body.destination])));
    for (const pair of [[point("jfk-t4"), point("lga")], [point("lga"), point("jfk-t4")], [{ address: MANHATTAN }, point("hpn")]]) assert.ok(asked.has(JSON.stringify(pair)), `a return between two airports and a stop at another airport ask for their routes too: ${JSON.stringify(pair)}`);
  });
});

await test("Brooklyn by a JFK stop to 350 5th Ave in a Business SUV costs $249.00, a whole route of 30.0 miles plus the stop fee, where it cost the two flat JFK transfers of $370.00 before, and in Electric Class the whole route by distance and time of $325.48 is more than the trip without the stop plus the stop fee", async () => {
  const fields = { ...BASE, from_text: BROOKLYN, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: MANHATTAN, to_id: "" };
  const jfk = localById("jfk").gid ? { placeId: localById("jfk").gid } : { address: localById("jfk").addr };
  const key = routeKey({ address: BROOKLYN }, { address: MANHATTAN }, nycToUtc("2026-10-14", "07:30").toISOString(), [jfk]);
  await withMock(async () => {
    const price = await priced({ ...fields, route: signRoute([[key, 300, 70]], NOW) });
    assert.deepEqual(pairs(price.lines), [["Fare", 20446], [FEE_LINE, 2454], ["Extra stop", 2000]]);
    assert.deepEqual([price.total, price.stops, price.tolls, price.service, price.notes], [24900, STOP_FEE_CENTS, 0, "distance", ALL_IN_AIRPORT]);
    assert.equal(price.total, TN("suv", 300) + STOP_FEE_CENTS);
    assert.ok(2 * AIRPORT_TOTALS.suv.jfk === 37000 && price.total < 37000);
    const electric = await priced({ ...fields, class: "electric", route: signRoute([[key, 300, 70]], NOW) });
    assert.deepEqual(pairs(electric.lines), [["Fare", 29061], [FEE_LINE, 3487]]);
    assert.deepEqual([electric.total, electric.stops, electric.tolls, electric.service, electric.notes], [32548, 0, 0, "distance", [POLICY.later.outside]]);
    assert.equal(electric.total, priceDistance("electric", { tenths: 300, minutes: 70 }, "jfk").total);
    const without = priceDistance("electric", { tenths: 48, minutes: 31 });
    assert.ok(without.total + STOP_FEE_CENTS < electric.total);
    assert.deepEqual(await priced({ ...fields, route: signRoute([[key, 5001, 70]], NOW) }).then((far) => [far.service, far.total]), ["distance", TN("suv", 5001) + STOP_FEE_CENTS], "a whole route of 500.1 miles is priced too");
    assert.deepEqual(await priced({ ...fields, class: "sprinter", route: signRoute([[key, 5001, 70]], NOW) }).then((far) => [far.service, far.fare]), ["distance", distanceFare("sprinter-executive", 5001, 70)]);
  });
});

await test("a round trip with stops: in the all-in classes each ride is priced by distance with the stop fee on top, and in Electric Class and the Luxury Sprinter a ride out with a stop a few blocks away costs its flat airport total plus the stop fee and the return keeps its flat total with its tolls line, a far stop prices the ride out over the whole route by distance and time with the return as today, and an address to address round trip prices the ride out without the stop plus the fee", async () => {
  await withMock(async () => {
    const NEAR = signRoute([[stopKey([ANN]), 100, 30]], NOW);
    const suv = await priced({ ...STOPS, ...ROUND_TRIP, route: NEAR });
    assert.deepEqual([suv.legs.map((leg) => leg.total), pairs(suv.lines), suv.total, suv.service, suv.notes], [[TN("suv", 100), TN("suv", 168)], [["Fare", 32000], [FEE_LINE, 3840], ["Extra stop", 2000]], 37840, "distance", ALL_IN_AIRPORT]);
    const owner = await priced({ ...STOPS, ...ROUND_TRIP, class: "electric", route: NEAR });
    assert.deepEqual(owner.legs, [priceLeg("electric", "lga"), priceLeg("electric", "lga")]);
    assert.deepEqual([pairs(owner.lines), owner.total, owner.service, owner.notes], [[["Fare", 36114], [FEE_LINE, 4334], ["Tolls and airport fees", 2552], ["Extra stop", 2000]], 2 * AIRPORT_TOTALS.electric.lga + STOP_FEE_CENTS, "airport", [NOTES.included, POLICY.later.airport]]);
    assert.ok(owner.total > priceDistance("electric", { tenths: 100, minutes: 30 }, "lga").total + AIRPORT_TOTALS.electric.lga);
    const mock = await priced({ ...STOPS, ...ROUND_TRIP, class: "electric" });
    assert.deepEqual([mock.legs, mock.total, mock.service], [[priceDistance("electric", { tenths: 168, minutes: 43 }, "lga"), priceLeg("electric", "lga")], 23776 + AIRPORT_TOTALS.electric.lga, "distance"], "the 16.8 mile route out is dearer than the flat total plus the fee");
    assert.equal((await priced({ ...STOPS, ...ROUND_TRIP })).total, 2 * TN("suv", 168) + STOP_FEE_CENTS);
    const { trip } = await run({ ...STOPS, ...ROUND_TRIP });
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.back, leg.stops, leg.flat, leg.reason, leg.ride]), [["lga", "manhattan", false, 1, undefined, "", { tenths: 168, minutes: 43 }], ["manhattan", "lga", true, undefined, true, "", { tenths: 168, minutes: 43 }]]);
    const nearTrip = (await run({ ...STOPS, ...ROUND_TRIP, route: NEAR })).trip;
    assert.deepEqual([serviceLabel(nearTrip), serviceLabel({ ...nearTrip, class: "electric" })], ["Business SUV, 2 rides, 26.8 miles and 73 min", "Electric Class, 2 airport transfers"]);
    await vips({ ...STOPS, ...ROUND_TRIP, route: NEAR });
    for (const cls of DRIVEN) {
      const total = (await priced({ ...STOPS, ...ROUND_TRIP, class: cls, route: NEAR })).total;
      assert.equal(total, ALL_IN(rateKey(cls)) ? TN(cls, 100) + TN(cls, 168) + STOP_FEE_CENTS : 2 * AIRPORT_TOTALS[rateKey(cls)].lga + STOP_FEE_CENTS, cls);
    }
    const sprinter = await priced({ ...STOPS, ...ROUND_TRIP, class: "sprinter" });
    assert.deepEqual(sprinter.legs, [priceLeg("sprinter-executive", "lga"), priceLeg("sprinter-executive", "lga")]);
    assert.deepEqual([pairs(sprinter.lines), sprinter.total, sprinter.notes], [[["Fare", 2 * 39039], [FEE_LINE, 2 * 4685], ["Tolls and airport fees", 2 * 1276], ["Extra stop", 2000]], 2 * AIRPORT_TOTALS["sprinter-executive"].lga + 2000, [NOTES.included, POLICY.later.airport]]);
    const road = await priced({ ...RIDE, stop1_text: PARK, to_text: "Hoboken, NJ 07030", ...ROUND_TRIP, class: "electric" });
    assert.deepEqual([road.legs.map((leg) => leg.fare), road.tolls, road.stops, road.service, road.notes], [[distanceFare("electric", 168, 43), distanceFare("electric", 168, 43)], 0, 2000, "distance", [POLICY.later.hourly]]);
    const roadSuv = await priced({ ...RIDE, stop1_text: PARK, to_text: "Hoboken, NJ 07030", ...ROUND_TRIP });
    assert.deepEqual([roadSuv.legs.map((leg) => leg.total), roadSuv.tolls, roadSuv.stops, roadSuv.total, roadSuv.notes], [[TN("suv", 168, true), TN("suv", 168, true)], 0, 2000, 43880, ALL_IN_NOTES]);
    const turn = await priced({ ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: BROOKLYN, to_id: "", ...ROUND_TRIP, class: "electric" });
    assert.deepEqual([turn.legs, turn.tolls, turn.stops, turn.service, turn.total], [[priceDistance("electric", { tenths: 168, minutes: 43 }, "jfk"), priceDistance("electric", { tenths: 48, minutes: 31 })], 0, 0, "distance", 39872]);
    const turnSuv = await priced({ ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: BROOKLYN, to_id: "", ...ROUND_TRIP });
    assert.deepEqual([turnSuv.legs.map((leg) => leg.total), turnSuv.stops, turnSuv.total], [[TN("suv", 168), 15340], 2000, 36280]);
    const out = stopKey([ANN]);
    const home = routeKey({ address: CHURCH }, { address: LGA_ADDRESS }, nycToUtc("2026-10-18", "18:00").toISOString());
    const route = signRoute([[out, 250, 70], [home, 100, 30]], NOW);
    const far = await priced({ ...STOPS, ...ROUND_TRIP, class: "electric", route });
    assert.deepEqual(far.legs, [priceDistance("electric", { tenths: 250, minutes: 70 }, "lga"), priceLeg("electric", "lga")]);
    assert.deepEqual([far.total, far.stops, far.service, far.notes, far.lines.map((item) => item.label)], [priceDistance("electric", { tenths: 250, minutes: 70 }).total + AIRPORT_TOTALS.electric.lga, 0, "distance", [NOTES.returnFlat, POLICY.later.returnFlat], ["Fare", FEE_LINE, "Tolls and airport fees"]]);
    assert.ok(far.total > owner.total);
    const farSuv = await priced({ ...STOPS, ...ROUND_TRIP, route });
    assert.deepEqual([farSuv.legs.map((leg) => leg.total), farSuv.total], [[TN("suv", 250), TN("suv", 100)], 40300]);
    assert.ok(farSuv.total > suv.total);
    assert.deepEqual([NOTES.returnFlat, POLICY.later.returnFlat], ["Tolls and airport fees for the return are included.", "Tolls for the ride out, extra waiting and parking are charged to your card after the ride."]);
    await isQuote({ ...STOPS, ...ROUND_TRIP, to_text: "Manhattan" }, "return-address");
  });
});

await test("a round trip with an airport stop on the ride out, 350 5th Ave by JFK to 277 Bedford Ave, takes the stop rule for the ride out over its whole route, the whole route plus the fee in the all-in classes and never below the JFK fare in Electric Class and the Luxury Sprinter, and prices the return by its own route as before, so adding the return never costs less than the ride out alone, in every class", async () => {
  const OUT = { ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: BROOKLYN, to_id: "" };
  const WHOLE = { tenths: 168, minutes: 43 };
  const jfk = localById("jfk").gid ? { placeId: localById("jfk").gid } : { address: localById("jfk").addr };
  const departure = nycToUtc("2026-10-14", "07:30").toISOString();
  const out = routeKey({ address: MANHATTAN }, { address: BROOKLYN }, departure, [jfk]);
  const alone = routeKey({ address: MANHATTAN }, { address: BROOKLYN }, departure, ["alone"]);
  const home = routeKey({ address: BROOKLYN }, { address: MANHATTAN }, nycToUtc("2026-10-18", "18:00").toISOString());
  const ROUND = { electric: 39872, sprinter: 82924 };
  const ALL_IN_ROUND = { suv: 36280, premium: 42720, first: 54920, sedan: 31400 };
  await withMock(async () => {
    await vips(OUT, { ...OUT, ...ROUND_TRIP });
    for (const cls of DRIVEN) {
      const one = await priced({ ...OUT, class: cls });
      const round = await priced({ ...OUT, ...ROUND_TRIP, class: cls });
      if (ALL_IN(cls)) {
        assert.deepEqual([one.total, one.stops, one.service], [TN(cls, 168) + STOP_FEE_CENTS, STOP_FEE_CENTS, "distance"], cls);
        assert.deepEqual([round.legs.map((leg) => leg.total), round.total, round.stops, round.notes], [[TN(cls, 168), TN(cls, 48)], ALL_IN_ROUND[cls], STOP_FEE_CENTS, ALL_IN_AIRPORT], cls);
        assert.ok(round.total > one.total, cls);
        continue;
      }
      const ride = priceDistance(rateKey(cls), WHOLE, "jfk");
      const back = priceDistance(rateKey(cls), { tenths: 48, minutes: 31 });
      assert.ok(ride.total > priceDistance(rateKey(cls), { tenths: 46, minutes: 27 }).total + STOP_FEE_CENTS, cls);
      assert.deepEqual([one.total, one.stops, one.service], [ride.total, 0, "distance"], cls);
      assert.deepEqual(round.legs, [ride, back], cls);
      assert.deepEqual([round.total, round.tolls, round.stops, round.service, round.notes], [ROUND[cls], 0, 0, "distance", [POLICY.later.outside]], cls);
      assert.equal(ROUND[cls], one.total + back.total, cls);
      assert.deepEqual(pairs(round.lines).map(([label]) => label), ["Fare", FEE_LINE], cls);
      assert.ok(round.total > one.total, cls);
    }
    assert.deepEqual([NOTES.outFlat, POLICY.later.outFlat], ["Tolls and airport fees for the ride out are included.", "Tolls for the return, extra waiting and parking are charged to your card after the ride."]);
    const { trip } = await run({ ...OUT, ...ROUND_TRIP });
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.back, leg.stops, leg.flat, leg.reason, leg.ride]), [["manhattan", "brooklyn", false, 1, undefined, "", WHOLE], ["brooklyn", "manhattan", true, undefined, undefined, "", { tenths: 48, minutes: 31 }]]);
    assert.deepEqual([...readRoute(trip.route, NOW).keys()], [out, home, alone, freeKey([{ address: MANHATTAN }, jfk, { address: BROOKLYN }]), freeKey([{ address: BROOKLYN }, { address: MANHATTAN }])]);
    assert.equal(serviceLabel(trip), "Business SUV, 2 rides, 21.6 miles and 74 min");
    const sprinter = await priced({ ...OUT, ...ROUND_TRIP, class: "sprinter" });
    assert.deepEqual([priceDistance("sprinter-executive", { tenths: 48, minutes: 31 }).total, sprinter.total, sprinter.tolls], [39200, priceDistance("sprinter-executive", WHOLE, "jfk").total + 39200, 0]);
    assert.equal((await priced({ ...OUT, class: "sprinter" })).total, AIRPORT_TOTALS["sprinter-executive"].jfk - priceLeg("sprinter-executive", "jfk").tolls);
    const longer = await priced({ ...OUT, ...ROUND_TRIP, route: signRoute([[home, 100, 30]], NOW) });
    assert.deepEqual([longer.total, TN("suv", 168) + STOP_FEE_CENTS + TN("suv", 100)], [37840, 37840]);
    assert.equal((await priced({ ...OUT, ...ROUND_TRIP, class: "electric", route: signRoute([[home, 100, 30]], NOW) })).total, priceDistance("electric", WHOLE, "jfk").total + priceDistance("electric", { tenths: 100, minutes: 30 }).total);
    assert.equal((await priced({ ...OUT, ...ROUND_TRIP, route: signRoute([[home, 5001, 30]], NOW) })).total, TN("suv", 168) + STOP_FEE_CENTS + TN("suv", 5001), "a return of 500.1 miles is priced");
    assert.equal((await priced({ ...OUT, ...ROUND_TRIP, route: signRoute([[out, 5001, 30]], NOW) })).total, TN("suv", 5001) + STOP_FEE_CENTS + TN("suv", 48), "a ride out of 500.1 miles is priced");
    assert.equal((await priced({ ...OUT, ...ROUND_TRIP, class: "sprinter", route: signRoute([[out, 5001, 30]], NOW) })).total, priceDistance("sprinter-executive", { tenths: 5001, minutes: 30 }, "jfk").total + 39200, "a Sprinter ride out of 500.1 miles is priced");
    await isQuote({ ...OUT, ...ROUND_TRIP, to_text: "Brooklyn" }, "return-address");
  });
  await routesDown(async (sent) => {
    await isQuote({ ...OUT, ...ROUND_TRIP, date: "2026-10-29", return_date: "2026-10-30" }, "stop-leg");
    assert.deepEqual(sent.filter((body) => body.routingPreference !== "TRAFFIC_UNAWARE").map((body) => [body.origin, body.intermediates, body.destination]), [[{ address: MANHATTAN }, [jfk], { address: BROOKLYN }], [{ address: BROOKLYN }, [], { address: MANHATTAN }], [{ address: MANHATTAN }, [], { address: BROOKLYN }]]);
    assert.deepEqual(sent.filter((body) => body.routingPreference === "TRAFFIC_UNAWARE").map((body) => [body.origin, body.intermediates, body.destination]), [[{ address: MANHATTAN }, [jfk], { address: BROOKLYN }], [{ address: BROOKLYN }, [], { address: MANHATTAN }]]);
  });
});

await test("an airport stop on a route priced by distance sets the floor like an airport pickup or drop-off in Electric Class and the Luxury Sprinter: the fare is never below the flat fare of any airport on the route, so going on past a JFK stop never costs less than the plain JFK transfer, with the after the ride note of an airport trip, while the all-in classes pay the whole route plus the fee", async () => {
  await withMock(async () => {
    const PAST = { ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: "Hoboken, NJ 07030", to_id: "" };
    const key = routeKey({ address: MANHATTAN }, { address: "Hoboken, NJ 07030" }, nycToUtc("2026-10-14", "07:30").toISOString(), [localById("jfk").gid ? { placeId: localById("jfk").gid } : { address: localById("jfk").addr }]);
    const alone = routeKey({ address: MANHATTAN }, { address: "Hoboken, NJ 07030" }, nycToUtc("2026-10-14", "07:30").toISOString(), ["alone"]);
    const NEAR = signRoute([[key, 60, 20], [alone, 40, 15]], NOW);
    await vips({ ...PAST, route: NEAR }, PAST, { ...BASE, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: "Hoboken, NJ 07030", stop2_text: "John F. Kennedy (JFK)", stop2_id: "jfk", to_text: MANHATTAN, to_id: "" });
    for (const cls of DRIVEN) {
      const past = await priced({ ...PAST, class: cls, route: NEAR });
      if (ALL_IN(cls)) {
        assert.deepEqual([past.total, past.stops, past.tolls, past.service, past.notes, past.legs.length], [TN(cls, 60, true) + STOP_FEE_CENTS, STOP_FEE_CENTS, 0, "distance", ALL_IN_AIRPORT, 1], cls);
        assert.equal((await priced({ ...PAST, class: cls })).total, TN(cls, 168, true) + STOP_FEE_CENTS, cls);
        const two = await priced({ ...BASE, class: cls, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: "Hoboken, NJ 07030", stop2_text: "John F. Kennedy (JFK)", stop2_id: "jfk", to_text: MANHATTAN, to_id: "" });
        assert.deepEqual([two.total, two.stops], [TN(cls, 168, true) + 2 * STOP_FEE_CENTS, 2 * STOP_FEE_CENTS], cls);
        continue;
      }
      assert.ok(distanceFare(rateKey(cls), 60, 20) < AIRPORT_FARES[rateKey(cls)].jfk, cls);
      assert.deepEqual([past.fare, past.fee, past.tolls, past.service, past.notes, past.legs.length], [AIRPORT_FARES[rateKey(cls)].jfk, FEE(AIRPORT_FARES[rateKey(cls)].jfk), 0, "distance", [POLICY.later.outside], 1], cls);
      assert.ok(past.fare >= (await priced({ ...BASE, class: cls })).fare, cls);
      const mock = await priced({ ...PAST, class: cls });
      assert.equal(mock.total, Math.max(priceDistance(rateKey(cls), { tenths: 168, minutes: 43 }, "jfk").total, priceDistance(rateKey(cls), { tenths: 168, minutes: 43 }).total + STOP_FEE_CENTS), `${cls}: the higher of the whole route and the trip without the stop plus the fee`);
      const two = await priced({ ...BASE, class: cls, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: "Hoboken, NJ 07030", stop2_text: "John F. Kennedy (JFK)", stop2_id: "jfk", to_text: MANHATTAN, to_id: "" });
      const whole = priceRide(rateKey(cls), { tenths: 168, minutes: 43 }, ["lga", "jfk"]);
      assert.equal(whole.fare, Math.max(AIRPORT_FARES[rateKey(cls)].lga, AIRPORT_FARES[rateKey(cls)].jfk, distanceFare(rateKey(cls), 168, 43)), `${cls} from LaGuardia past a JFK stop`);
      assert.equal(two.fee, FEE(two.fare), `${cls}: a stop in Hoboken, New Jersey, carries the same service fee`);
      const fees = AIRPORT_TOTALS[rateKey(cls)].lga + 2 * STOP_FEE_CENTS;
      assert.equal(two.total, fees - priceLeg(rateKey(cls), "lga").tolls > whole.total ? fees : whole.total, `${cls} from LaGuardia past a JFK stop`);
      assert.ok(two.total >= whole.total && whole.fare >= AIRPORT_FARES[rateKey(cls)].jfk, cls);
    }
    const { trip } = await run(PAST);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.airport, leg.direction, leg.stops, leg.via, leg.reason]), [["manhattan", "outside", "jfk", "", 1, ["jfk"], ""]]);
    const sprinter = await priced({ ...PAST, class: "sprinter" });
    assert.deepEqual([pairs(sprinter.lines), sprinter.total, sprinter.notes], [[["Fare", AIRPORT_FARES["sprinter-executive"].jfk], [FEE_LINE, 4685]], AIRPORT_FARES["sprinter-executive"].jfk + 4685, [POLICY.later.outside]]);
    assert.deepEqual(pairs((await priced({ ...PAST, class: "electric", route: NEAR })).lines), [["Fare", AIRPORT_FARES.electric.jfk], [FEE_LINE, FEE(AIRPORT_FARES.electric.jfk)]], "going on past a JFK stop never costs less than the plain JFK transfer without its tolls");
    assert.equal((await priced({ ...PAST, class: "electric", route: signRoute([[key, 300, 90]], NOW) })).fare, distanceFare("electric", 300, 90));
    assert.deepEqual(pairs((await priced({ ...PAST, route: NEAR })).lines), [["Fare", 15804], [FEE_LINE, 1896], ["Extra stop", 2000]]);
    assert.equal((await priced({ ...PAST, route: signRoute([[key, 300, 90]], NOW) })).total, TN("suv", 300, true) + STOP_FEE_CENTS);
  });
});

await test("two stops are routed in their order, pickup, stop 1, stop 2 and the drop-off, as one ride, and each other order or stop is another route", async () => {
  await withMock(async () => {
    const two = { ...STOPS, stop2_text: WALL };
    const { trip } = await run(two);
    assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.stops, leg.ride]), [["lga", "manhattan", 2, { tenths: 168, minutes: 43 }]]);
    assert.deepEqual([...readRoute(trip.route, NOW).keys()], [stopKey([ANN, WALL]), freeKey([{ address: LGA_ADDRESS }, { address: ANN }, { address: WALL }, { address: CHURCH }])]);
    assert.equal(new Set([stopKey([ANN, WALL]), stopKey([WALL, ANN]), stopKey([ANN]), stopKey([WALL]), stopKey([])]).size, 5);
    assert.equal(stopKey([]), routeKey({ address: LGA_ADDRESS }, { address: CHURCH }, nycToUtc("2026-10-14", "09:00").toISOString()));
    const price = await priced({ ...two, route: signRoute([[stopKey([ANN, WALL]), 300, 80]], NOW) });
    assert.deepEqual([price.total, price.stops], [TN("suv", 300) + 2 * STOP_FEE_CENTS, 2 * STOP_FEE_CENTS]);
    assert.equal(price.total, 26900);
    const electric = await priced({ ...two, class: "electric", route: signRoute([[stopKey([ANN, WALL]), 300, 80]], NOW) });
    assert.deepEqual([electric.fare, electric.total], [distanceFare("electric", 300, 80), priceDistance("electric", { tenths: 300, minutes: 80 }).total]);
    assert.equal((await priced({ ...two, stop1_text: WALL, stop2_text: ANN, route: signRoute([[stopKey([ANN, WALL]), 300, 80]], NOW) })).total, TN("suv", 168) + 2 * STOP_FEE_CENTS, "the other order is the mock route, not the signed one");
    assert.equal((await priced({ ...two, stop2_text: "", route: signRoute([[stopKey([ANN, WALL]), 300, 80]], NOW) })).total, TN("suv", 168) + STOP_FEE_CENTS);
    assert.equal((await priced({ ...two, stop2_text: "", route: signRoute([[stopKey([ANN]), 100, 30]], NOW) })).total, TN("suv", 100) + STOP_FEE_CENTS);
    assert.equal((await priced({ ...two, stop2_text: "", class: "electric", route: signRoute([[stopKey([ANN]), 100, 30]], NOW) })).fare, AIRPORT_FARES.electric.lga, "a near stop of its own route pays the flat fare plus the fee");
  });
  await routesDown(async (sent) => {
    await isQuote({ ...STOPS, stop2_text: WALL, date: "2026-10-29" }, "stop-leg");
    assert.deepEqual(sent.map((body) => [body.origin, body.intermediates, body.destination, body.routingPreference]), [[{ address: LGA_ADDRESS }, [{ address: ANN }, { address: WALL }], { address: CHURCH }, "TRAFFIC_AWARE"], [{ address: LGA_ADDRESS }, [{ address: ANN }, { address: WALL }], { address: CHURCH }, "TRAFFIC_UNAWARE"]]);
  });
});

await test("a stop priced by distance must be an exact spot: a typed or picked borough, ZIP code, city, town or neighborhood as a stop asks for the street address with no route lookup, after the pickup street address, also on a trip whose parts are all airport transfers, which takes the stop rule too", async () => {
  await withMock(async () => {
    const t = (id, zone, label, level) => signTicket(id, zone, label, NOW, level);
    const AREAS = [
      ["Brooklyn", ""],
      ["New York, NY 10001", ""],
      ["Hoboken, NJ, USA", t("mock-hoboken", "outside", "Hoboken, NJ, USA", 2)],
      ["Brooklyn, NY, USA", t("ChIJbrooklyn", "brooklyn", "Brooklyn, NY, USA", 1)],
      ["Upper East Side, New York, NY, USA", t("ChIJues", "manhattan", "Upper East Side, New York, NY, USA", 2)],
    ];
    for (const [stop1_text, stop1_ticket] of AREAS) {
      await isQuote({ ...STOPS, stop1_text, stop1_ticket }, "stop-address", "stop1_text");
      await isQuote({ ...STOPS, stop2_text: stop1_text, stop2_ticket: stop1_ticket }, "stop-address", "stop2_text");
      await isQuote({ ...STOPS, stop1_text, stop1_ticket, stop2_text: stop1_text, stop2_ticket: stop1_ticket }, "stop-address", "stop1_text");
      await isQuote({ ...STOPS, stop1_text, stop1_ticket, ...ROUND_TRIP }, "stop-address", "stop1_text");
      await isQuote({ ...STOPS, from_text: "Manhattan", from_id: "", stop1_text, stop1_ticket }, "pickup-address");
      await isQuote({ ...STOPS, to_text: "Manhattan", stop1_text, stop1_ticket }, "street-address");
      const { trip } = await run({ ...STOPS, stop1_text, stop1_ticket });
      assert.deepEqual([trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["", [["stop-address", undefined], ["stop-address", undefined]]], stop1_text);
    }
    assert.deepEqual(REASONS["stop-address"], { group: "price", text: "Add the street address of each stop to see the price.", google: "Add the street address of each stop, or pick it from the list, to see the price." });
    await isQuote({ ...STOPS, to_text: "Manhattan" }, "street-address");
    const street = await priced({ ...STOPS, stop1_text: "277 Bedford Ave, Brooklyn, NY 11211", stop1_ticket: t("mock-bedford", "brooklyn", "277 Bedford Ave, Brooklyn, NY 11211", 0) });
    assert.deepEqual([street.service, street.total], ["distance", 20940]);
    assert.equal(street.total, TN("suv", 168) + STOP_FEE_CENTS);
    const electric = await priced({ ...STOPS, class: "electric", stop1_text: "277 Bedford Ave, Brooklyn, NY 11211", stop1_ticket: t("mock-bedford", "brooklyn", "277 Bedford Ave, Brooklyn, NY 11211", 0) });
    assert.equal(electric.total, Math.max(priceDistance("electric", { tenths: 168, minutes: 43 }, "lga").total, AIRPORT_TOTALS.electric.lga - priceLeg("electric", "lga").tolls + STOP_FEE_CENTS));
    await isQuote({ ...FROM_JFK, stop1_text: "Brooklyn", stop2_text: "LaGuardia (LGA)", stop2_id: "lga", to_text: "Queens" }, "street-address");
    await isQuote({ ...FROM_JFK, stop1_text: "Brooklyn", stop2_text: "LaGuardia (LGA)", stop2_id: "lga", to_text: BROOKLYN }, "stop-address", "stop1_text");
  });
  await routesDown(async (sent) => {
    await isQuote({ ...STOPS, stop1_text: "Brooklyn", date: "2026-10-29" }, "stop-address", "stop1_text");
    assert.deepEqual(sent, []);
  });
});

await test("a stop in Mexico or in Canada outside Ontario and Quebec stays with dispatch as stop-leg with no route lookup, a stop in Ontario or Quebec is priced over its route, a stop at another airport is priced over its route, a part of the ride out between two airports takes the stop rule, and an airport ZIP code address as a stop gets the airport ZIP code request", async () => {
  await withMock(async () => {
    for (const fields of [{ stop1_text: "Vancouver, BC" }, { stop1_text: "999 Canada Pl, Vancouver, BC V6C 3T4" }, { stop2_text: "Tijuana, B.C. 22000" }]) {
      await isQuote({ ...STOPS, ...fields }, "stop-leg");
      await isQuote({ ...STOPS, ...fields, class: "sprinter" }, "stop-leg");
      const { trip } = await run({ ...STOPS, ...fields });
      assert.deepEqual([trip.route, trip.legs.every((leg) => !leg.ride)], ["", true], JSON.stringify(fields));
    }
    for (const fields of [{ stop1_text: "Westchester County (HPN)", stop1_id: "hpn" }, { stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", stop2_text: "Westchester County (HPN)", stop2_id: "hpn" }]) {
      await vips({ ...STOPS, ...fields });
      for (const cls of DRIVEN) {
        const price = await priced({ ...STOPS, ...fields, class: cls });
        assert.equal(price.lines.reduce((sum, item) => sum + item.cents, 0), price.total, `${cls} ${JSON.stringify(fields)}`);
      }
      const { trip } = await run({ ...STOPS, ...fields });
      assert.ok(trip.route && trip.legs.every((leg) => !leg.reason && leg.ride), JSON.stringify(fields));
    }
    await isQuote({ ...STOPS, from_text: "Vancouver, BC", from_id: "" }, "stop-leg");
    for (const fields of [{ stop1_text: "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9" }, { stop2_text: "1 Place Ville Marie, Montreal, QC H3B 2B6" }]) {
      const price = await priced({ ...STOPS, ...fields });
      assert.equal(price.lines.reduce((sum, item) => sum + item.cents, 0), price.total, JSON.stringify(fields));
      const { trip } = await run({ ...STOPS, ...fields });
      assert.ok(trip.route && trip.legs.every((leg) => !leg.reason && leg.ride), JSON.stringify(fields));
    }
    const between = { suv: 22940, premium: 26310, first: 33160, sedan: 20200, electric: 25500, sprinter: 49000 };
    for (const [cls, total] of Object.entries(between)) {
      const price = await priced({ ...STOPS, class: cls, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", stop2_text: ANN });
      if (ALL_IN(cls)) {
        assert.deepEqual([price.total, price.stops], [TN(cls, 168) + 2 * STOP_FEE_CENTS, 2 * STOP_FEE_CENTS], cls);
        assert.equal(price.total, total, cls);
        continue;
      }
      const whole = priceDistance(rateKey(cls), { tenths: 168, minutes: 43 }, "lga", "jfk").total;
      assert.equal(price.total, AIRPORT_TOTALS[rateKey(cls)].lga - priceLeg(rateKey(cls), "lga").tolls + 2 * STOP_FEE_CENTS > whole ? AIRPORT_TOTALS[rateKey(cls)].lga + 2 * STOP_FEE_CENTS : whole, cls);
      assert.deepEqual([price.total, price.stops], [total, price.service === "airport" ? 2 * STOP_FEE_CENTS : 0], cls);
    }
    for (const stop1_text of ["3 Brewster Rd, Newark, NJ 07114", "111 Industrial Ave, Teterboro, NJ 07608"]) await isQuote({ ...STOPS, stop1_text }, "airport-zip");
    await isQuote({ ...STOPS, stop1_text: "1 Idlewild Dr, 11430" }, "airport-zip", "stop1_text");
  });
  await routesDown(async (sent) => {
    await isQuote({ ...STOPS, stop1_text: "Vancouver, BC", date: "2026-10-29" }, "stop-leg");
    await isQuote({ ...STOPS, stop1_text: "3 Brewster Rd, Newark, NJ 07114", date: "2026-10-29" }, "airport-zip");
    assert.deepEqual(sent, []);
  });
});

await test("the whole route of a trip with stops has no distance limit: 500.0 miles and 720 minutes from pickup through the stops to the drop-off is priced, and so are 500.1 miles, 721 minutes or both", async () => {
  await withMock(async () => {
    assert.equal((await priced({ ...STOPS, route: signRoute([[stopKey([ANN]), 5000, 720]], NOW) })).total, TN("suv", 5000) + STOP_FEE_CENTS);
    assert.equal((await priced({ ...STOPS, class: "sprinter", route: signRoute([[stopKey([ANN]), 5000, 720]], NOW) })).fare, distanceFare("sprinter-executive", 5000, 720));
    for (const ride of [[5001, 60], [5001, 721]]) {
      assert.equal((await priced({ ...STOPS, route: signRoute([[stopKey([ANN]), ...ride]], NOW) })).total, TN("suv", ride[0]) + STOP_FEE_CENTS, JSON.stringify(ride));
      assert.equal((await priced({ ...STOPS, class: "sprinter", route: signRoute([[stopKey([ANN]), ...ride]], NOW) })).fare, distanceFare("sprinter-executive", ...ride), JSON.stringify(ride));
    }
    assert.equal((await priced({ ...STOPS, route: signRoute([[stopKey([ANN]), 100, 721]], NOW) })).total, (await priced({ ...STOPS, route: signRoute([[stopKey([ANN]), 100, 35]], NOW) })).total, "721 minutes over 10.0 miles is priced, with the time cap of 35 minutes");
    assert.equal((await priced({ ...STOPS, stop2_text: WALL, route: signRoute([[stopKey([ANN, WALL]), 5001, 60]], NOW) })).total, TN("suv", 5001) + 2 * STOP_FEE_CENTS);
    const { trip } = await run({ ...STOPS, route: signRoute([[stopKey([ANN]), 5001, 60]], NOW) });
    assert.deepEqual(trip.legs.map((leg) => [leg.stops, leg.reason, leg.ride]), [[1, "", { tenths: 5001, minutes: 60 }]]);
  });
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  globalThis.fetch = async () => new Response(JSON.stringify({ routes: [{ duration: "3600s", distanceMeters: 806281 }] }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    assert.equal((await priced({ ...STOPS, stop1_text: WALL, date: "2026-10-30" })).total, TN("suv", 5010) + STOP_FEE_CENTS, "501.0 miles from Google is priced");
    assert.equal((await priced({ ...STOPS, stop1_text: WALL, class: "sprinter", date: "2026-10-30" })).fare, distanceFare("sprinter-executive", 5010, 60));
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("with Google routes off or failing, a trip with stops that needs its whole route stays with dispatch as stop-leg, with the text of the new rule, also when every part is an airport transfer", async () => {
  assert.deepEqual(REASONS["stop-leg"], { group: "price", text: "We can't price this trip with stops online. Send it to us and we'll reply with a price." });
  assert.deepEqual(["sprinter-distance", "sprinter-outside", "sprinter-stops"].map((key) => REASONS[key]), [undefined, undefined, undefined]);
  for (const fields of [STOPS, { ...STOPS, stop2_text: WALL }, { ...STOPS, ...ROUND_TRIP }, { ...RIDE, stop1_text: PARK }]) {
    await isQuote(fields, "stop-leg");
    await isQuote({ ...fields, class: "sprinter" }, "stop-leg");
  }
  for (const fields of [{ ...BASE, stop1_text: "John F. Kennedy (JFK)", stop1_id: "jfk", to_text: BROOKLYN, to_id: "" }, { ...FROM_JFK, stop1_text: MANHATTAN, to_text: "LaGuardia (LGA)", to_id: "lga" }]) {
    await isQuote(fields, "stop-leg");
    await isQuote({ ...fields, ...ROUND_TRIP }, "stop-leg");
  }
  await routesDown(async (sent) => {
    await isQuote({ ...STOPS, date: "2026-10-31" }, "stop-leg");
    await isQuote({ ...STOPS, ...ROUND_TRIP, date: "2026-10-31", return_date: "2026-11-02" }, "stop-leg");
    assert.deepEqual(sent.filter((body) => body.routingPreference !== "TRAFFIC_UNAWARE").map((body) => [body.origin, body.intermediates, body.destination]), [[{ address: LGA_ADDRESS }, [{ address: ANN }], { address: CHURCH }], [{ address: LGA_ADDRESS }, [{ address: ANN }], { address: CHURCH }], [{ address: CHURCH }, [], { address: LGA_ADDRESS }]]);
    const asked = new Set(sent.filter((body) => body.routingPreference !== "TRAFFIC_UNAWARE").map((body) => JSON.stringify([body.origin, body.intermediates, body.destination])));
    assert.ok(sent.filter((body) => body.routingPreference === "TRAFFIC_UNAWARE").every((body) => asked.has(JSON.stringify([body.origin, body.intermediates, body.destination]))), "a traffic-free distance is only asked for a route that is asked for");
    const { trip } = await run({ ...STOPS, date: "2026-10-31" });
    assert.deepEqual([trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["", [["", undefined], ["no-airport", undefined]]]);
  });
});

await test("an address to address trip with a stop costs the whole route by distance plus STOP_FEE_CENTS per stop in the all-in classes, and in Electric Class and the Luxury Sprinter a stop a few blocks off the way costs the distance and time fare without the stop plus STOP_FEE_CENTS, a far stop is priced over the whole route, two near stops add two stop fees and a near and a far stop are priced over the whole route, and the route token keeps the ride without the stops and the traffic-free whole route", async () => {
  await withMock(async () => {
    const TRIP = { ...RIDE, to_text: GREENWICH };
    assert.deepEqual(legTax([{ region: "8081" }, { region: "8081" }, { region: "US" }]), { area: "", percent: "0" }, "Manhattan to Greenwich, Connecticut, is interstate");
    const at = nycToUtc("2026-10-14", "07:30").toISOString();
    const key = (stops) => routeKey({ address: MANHATTAN }, { address: GREENWICH }, at, stops.map((address) => ({ address })));
    const alone = routeKey({ address: MANHATTAN }, { address: GREENWICH }, at, ["alone"]);
    assert.notEqual(alone, key([]), "the ride without the stops never stands in for a trip with no stop");
    const direct = { tenths: 314, minutes: 52 };
    const CASES = [
      ["one near stop", { stop1_text: PARK }, [PARK], { tenths: 320, minutes: 58 }, true],
      ["one far stop", { stop1_text: PARK }, [PARK], { tenths: 450, minutes: 95 }, false],
      ["two near stops", { stop1_text: PARK, stop2_text: WALL }, [PARK, WALL], { tenths: 330, minutes: 62 }, true],
      ["a near and a far stop", { stop1_text: PARK, stop2_text: WALL }, [PARK, WALL], { tenths: 520, minutes: 110 }, false],
    ];
    for (const [name, stops, list, whole, near] of CASES) {
      const fields = { ...TRIP, ...stops, route: signRoute([[key(list), whole.tenths, whole.minutes]], NOW) };
      await vips(fields);
      for (const cls of DRIVEN) {
        const price = await priced({ ...fields, class: cls });
        const fee = list.length * STOP_FEE_CENTS;
        if (ALL_IN(cls)) {
          assert.deepEqual([price.total, price.stops, price.notes], [TN(cls, whole.tenths) + fee, fee, ALL_IN_NOTES], `${name} ${cls}`);
          continue;
        }
        const plain = priceRide(rateKey(cls), direct);
        const route = priceRide(rateKey(cls), whole);
        assert.equal(price.total, Math.max(plain.total + fee, route.total), `${name} ${cls}`);
        assert.ok(price.total >= plain.total + fee, `${name} ${cls}: a stop never costs less than the fee`);
        if (cls === "electric") assert.equal(plain.total + fee > route.total, near, name);
      }
      const electric = await priced({ ...fields, class: "electric" });
      const fee = list.length * STOP_FEE_CENTS;
      assert.deepEqual([electric.service, electric.tolls, electric.notes, electric.stops], ["distance", 0, [POLICY.later.hourly], near ? fee : 0], name);
      assert.deepEqual(electric.legs, [priceRide("electric", near ? direct : whole)], name);
      assert.deepEqual(pairs(electric.lines).map(([label]) => label), ["Fare", FEE_LINE, ...(near ? [list.length > 1 ? `Extra stops (${list.length} x $20.00)` : "Extra stop"] : [])], name);
      const suv = await priced(fields);
      assert.deepEqual(pairs(suv.lines).map(([label]) => label), ["Fare", FEE_LINE, list.length > 1 ? `Extra stops (${list.length} x $20.00)` : "Extra stop"], name);
      const { trip } = await run(fields);
      assert.equal(serviceLabel(trip), `Business SUV, ${(whole.tenths / 10).toFixed(1)} miles and ${whole.minutes} min`, `${name}: the label gives the miles and minutes of the route the car drives, also when the stop fee prices it`);
      assert.deepEqual([...readRoute(trip.route, NOW).entries()].map(([k, { tenths, minutes }]) => [k, tenths, minutes]), [[key(list), whole.tenths, whole.minutes], [alone, direct.tenths, direct.minutes]], name);
      assert.deepEqual([trip.legs.length, trip.legs[0].ride, trip.legs[0].plain], [1, whole, { from: "manhattan", to: "outside", airport: "", direction: "", back: false, reason: "", salesTax: { area: "", percent: "0" }, ride: direct }], name);
      assert.deepEqual(rideOf(trip), whole, `${name}: the map keeps the whole route`);
    }
    const near = await priced({ ...TRIP, stop1_text: PARK, route: signRoute([[key([PARK]), 320, 58]], NOW) });
    assert.deepEqual([pairs(near.lines), near.total, near.value], [[["Fare", 20982], [FEE_LINE, 2518], ["Extra stop", 2000]], 25500, 20982 + 2000]);
    const two = await priced({ ...TRIP, stop1_text: PARK, stop2_text: WALL, route: signRoute([[key([PARK, WALL]), 330, 62]], NOW) });
    assert.deepEqual([pairs(two.lines).at(-1), two.total, two.value], [["Extra stops (2 x $20.00)", 4000], 23800 + 4000, 21250 + 4000]);
    const electricNear = await priced({ ...TRIP, class: "electric", stop1_text: PARK, route: signRoute([[key([PARK]), 320, 58]], NOW) });
    assert.deepEqual([pairs(electricNear.lines), electricNear.total], [[["Fare", 28348], [FEE_LINE, 3402], ["Extra stop", 2000]], 31750 + 2000]);
    const electricTwo = await priced({ ...TRIP, class: "electric", stop1_text: PARK, stop2_text: WALL, route: signRoute([[key([PARK, WALL]), 330, 62]], NOW) });
    assert.deepEqual([pairs(electricTwo.lines).at(-1), electricTwo.total, electricTwo.value], [["Extra stops (2 x $20.00)", 4000], 31750 + 4000, 28348 + 4000]);
    const far = await priced({ ...TRIP, class: "electric", stop1_text: PARK, route: signRoute([[key([PARK]), 450, 95]], NOW) });
    assert.deepEqual([far.fare, far.total, far.stops], [distanceFare("electric", 450, 95), priceRide("electric", { tenths: 450, minutes: 95 }).total, 0]);
    assert.ok(far.total > electricNear.total);
    assert.equal((await priced({ ...TRIP, stop1_text: PARK, route: signRoute([[key([PARK]), 450, 95]], NOW) })).total, TN("suv", 450) + STOP_FEE_CENTS);
    const cached = await run({ ...TRIP, class: "electric", stop1_text: PARK, route: signRoute([[key([PARK]), 320, 58], [alone, 400, 70]], NOW) });
    assert.equal(cached.price.total, Math.max(priceRide("electric", { tenths: 400, minutes: 70 }).total + 2000, priceRide("electric", { tenths: 320, minutes: 58 }).total), "the ride without the stops comes from the route token when it is there");
    assert.equal((await priced({ ...TRIP, class: "sprinter", stop1_text: PARK, route: signRoute([[key([PARK]), 320, 58], [alone, 5001, 60]], NOW) })).total, priceRide("sprinter-executive", { tenths: 5001, minutes: 60 }).total + 2000, "a ride without the stops of 500.1 miles is priced");
  });
});

await test("trips with stops keep what is not new: a trip between two airports by an address stop takes the stop rule, the whole route plus the fee in the all-in classes and in Electric Class and the Luxury Sprinter against the trip without the stop, priced by distance and at least the flat total of either airport, also when both its parts are airport transfers, hourly bookings drop their stops, and the stop fee never shows without a stop", async () => {
  const rule = async (fields) => {
    const { trip } = await run(fields);
    const [leg] = trip.legs;
    const key = rateKey(fields.class);
    const floor = Math.max(AIRPORT_TOTALS[key][leg.from], AIRPORT_TOTALS[key][leg.to]);
    return Math.max(floorPrice(priceRide(key, leg.ride, [leg.from, leg.to]), floor).total, floorPrice(priceRide(key, leg.plain.ride, [leg.from, leg.to]), floor).total + STOP_FEE_CENTS);
  };
  await withMock(async () => {
    for (const cls of Object.keys(CLASSES)) {
      const fields = { ...BASE, class: cls, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: BROOKLYN };
      if (FLAT(cls)) {
        await vips(fields, { ...STOPS, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" });
        const plain = await priced({ ...STOPS, class: cls, stop1_text: "" });
        assert.deepEqual([plain.total, plain.stops, plain.service, plain.lines.some((item) => /^Extra/.test(item.label))], [AIRPORT_TOTALS[cls].lga, 0, "airport", false], cls);
        continue;
      }
      const flat = await priced(fields);
      if (ALL_IN(cls)) {
        const hoboken = await priced({ ...STOPS, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" });
        const plain = await priced({ ...STOPS, class: cls, stop1_text: "" });
        assert.deepEqual([flat.total, flat.service, hoboken.total, plain.total, plain.stops, plain.lines.some((item) => /^Extra/.test(item.label))], [TN(cls, 168) + STOP_FEE_CENTS, "distance", TN(cls, 168, true) + STOP_FEE_CENTS, HELD("lga-manhattan-10007", cls, TN(cls, 168)), 0, false], `${cls}: LaGuardia to Lower Manhattan with no stop is held at True North's LaGuardia to One World Trade Center price minus $10`);
        continue;
      }
      assert.deepEqual([flat.total, flat.service], [await rule(fields), "distance"], cls);
      const hoboken = { ...STOPS, class: cls, stop1_text: "Hoboken, NJ 07030", to_text: "John F. Kennedy (JFK)", to_id: "jfk" };
      const between = await priced(hoboken);
      assert.deepEqual([between.fee, between.total], [FEE(between.fare), await rule(hoboken)], `${cls}: LaGuardia by a Hoboken stop to JFK carries the same service fee`);
      const plain = await priced({ ...STOPS, class: cls, stop1_text: "" });
      assert.deepEqual([plain.total, plain.stops, plain.lines.some((item) => /^Extra/.test(item.label))], [AIRPORT_TOTALS[rateKey(cls)].lga, 0, false], cls);
    }
    const hourly = await priced({ ...HOURLY, stop1_text: ANN });
    assert.deepEqual([hourly.stops, hourly.total, hourly.lines.some((item) => /^Extra/.test(item.label))], [0, (await priced(HOURLY)).total, false]);
  });
});

await test("with Google routes failing for the ride without the stops, an address to address trip with a stop stays with dispatch as stop-leg, as when the whole route fails, and a trip whose ride without the stops is a flat airport transfer asks Google for the whole route only", async () => {
  const fetch = globalThis.fetch;
  process.env.GOOGLE_MAPS_SERVER_KEY = "route-test-key";
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    return body.intermediates.length ? new Response(JSON.stringify({ routes: [{ duration: "3480s", distanceMeters: 51499 }] }), { status: 200, headers: { "content-type": "application/json" } }) : new Response("{}", { status: 503 });
  };
  try {
    await isQuote({ ...RIDE, to_text: GREENWICH, stop1_text: PARK, date: "2026-11-02" }, "stop-leg");
    assert.deepEqual(sent.map((body) => [body.origin, body.intermediates, body.destination, body.routingPreference]), [[{ address: MANHATTAN }, [{ address: PARK }], { address: GREENWICH }, "TRAFFIC_AWARE"], [{ address: MANHATTAN }, [], { address: GREENWICH }, "TRAFFIC_AWARE"], [{ address: MANHATTAN }, [{ address: PARK }], { address: GREENWICH }, "TRAFFIC_UNAWARE"]]);
    sent.length = 0;
    const { trip, price } = await run({ ...STOPS, stop1_text: PARK, date: "2026-11-03" });
    assert.deepEqual(sent.map((body) => [body.intermediates, body.routingPreference]), [[[{ address: PARK }], "TRAFFIC_AWARE"], [[{ address: PARK }], "TRAFFIC_UNAWARE"]], "a flat airport ride without the stops needs no route of its own");
    assert.deepEqual([price.total, price.stops], [TN("suv", 320) + STOP_FEE_CENTS, STOP_FEE_CENTS]);
    assert.deepEqual([priceTrip({ ...trip, class: "electric" }).total, priceTrip({ ...trip, class: "electric" }).stops], [priceDistance("electric", { tenths: 320, minutes: 58 }, "lga").total, 0], "32.0 miles and 58 min for the whole route costs more than the flat total plus the fee");
  } finally {
    globalThis.fetch = fetch;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
  }
});

await test("receipt rebuilds the Extra stop line from stops_cents and the stop texts in the metadata, adds it to the value, and keeps the lines summing to the total", () => {
  const base = { service: "airport", direction: "from-airport", airport: "lga", class: "suv", date: "2026-10-14", time: "09:00", legs: "1", fare_cents: "13593", tax_cents: "1631", tolls_cents: "1276", total_cents: "18500", stop1_text: ANN };
  const one = receipt({ ...base, stops_cents: "2000" }, ON);
  assert.deepEqual([pairs(one.lines), one.value, one.summary, one.notes], [[["Fare", 13593], [FEE_LINE, 1631], ["Tolls and airport fees", 1276], ["Extra stop", 2000]], 15593, "Wed, Oct 14, 2026, 9:00 AM. From LaGuardia (LGA), Business SUV.", [NOTES.included, POLICY.later.airport]]);
  assert.equal(one.lines.reduce((sum, item) => sum + item.cents, 0), 18500);
  assert.deepEqual(pairs(receipt({ ...base, stop2_text: WALL, stops_cents: "4000" }, ON).lines).at(-1), ["Extra stops (2 x $20.00)", 4000]);
  assert.deepEqual(pairs(receipt({ ...base, stop1_text: "", stops_cents: "4000" }, ON).lines).at(-1), ["Extra stops", 4000]);
  assert.ok(!receipt({ ...base, total_cents: "16500" }, ON).lines.some((item) => /^Extra/.test(item.label)));
});

const MINEOLA = "1 Old Country Rd, Mineola, NY 11501";
const SCARSDALE = "2 Popham Rd, Scarsdale, NY 10583";
const YONKERS = "40 Warburton Ave, Yonkers, NY 10705";
const YONKERS_MIXED = "1 Getty Sq, Yonkers, NY 10701";
const YONKERS_CITY_HALL = "40 S Broadway, Yonkers, NY 10701";
const YONKERS_RIDGE_HILL = "1 Ridge Hill, Yonkers, NY 10710";
const TUCKAHOE = "1 Main St, Tuckahoe, NY 10707";
const HOBOKEN = "12 Washington St, Hoboken, NJ 07030";
const STAMFORD = "10 Elm St, Greenwich, CT 06830";
const EWR_ROW = { to_text: "Newark Liberty (EWR)", to_id: "ewr" };

await test("places: the Publication 718 table still places New York pickups by county, New York City 8081, Nassau 2811, Westchester 5581 and Yonkers 6511, from the 2/25 edition effective March 1, 2025, and no sales tax or Black Car Fund percent is left in api/_rates.mjs", () => {
  assert.deepEqual([RATES.PUB_718.edition, RATES.PUB_718.effective, RATES.PUB_718.url], ["2/25", "2025-03-01", "https://www.tax.ny.gov/pdf/publications/sales/pub718.pdf"]);
  assert.deepEqual(["8081", "2811", "5581", "6511", "4711", "3921", "3731", "5311", "4111"].map((area) => [RATES.TAX_AREAS[area].name, RATES.TAX_AREAS[area].percent]), [["New York City", "8.875"], ["Nassau", "8.625"], ["Westchester", "8.375"], ["Yonkers", "8.875"], ["Suffolk", "8.75"], ["Rockland", "8.375"], ["Putnam", "8.375"], ["Washington", "7"], ["Saratoga", "7"]]);
  assert.equal("NYC_TAX_PERCENT" in RATES || "BCF_PERCENT" in RATES, false);
  assert.equal(RATES.NYC_TAX_AREA, "8081");
  assert.equal(Object.keys(RATES.COUNTY_AREAS).length, 62);
  for (const borough of ["Bronx", "Kings", "New York", "Queens", "Richmond"]) assert.equal(RATES.COUNTY_AREAS[borough], "8081", borough);
  assert.ok(Object.values(RATES.COUNTY_AREAS).every((area) => area in RATES.TAX_AREAS));
  assert.deepEqual(RATES.CITY_AREAS, { Westchester: { Yonkers: "6511" } });
  assert.deepEqual(RATES.CITY_ZIPS, { "6511": "10583 10701 10707 10708 10710" });
  assert.ok(RATES.CITY_ZIPS["6511"].split(" ").every((zip) => RATES.ZIP_AREAS["5581"].split(" ").includes(zip)), "a ZIP code partly in Yonkers is listed under Westchester");
  const zips = Object.entries(RATES.ZIP_AREAS).flatMap(([area, list]) => list.split(" ").map((zip) => [zip, area]));
  assert.ok(zips.every(([zip, area]) => /^(?:1[0-4]\d{3}|00501|00544|06390)$/.test(zip) && area in RATES.TAX_AREAS && area !== "8081"));
  assert.equal(new Set(zips.map(([zip]) => zip)).size, zips.length);
  assert.deepEqual(["11501", "10583", "10705", "10701", "11954"].map((zip) => zips.find(([code]) => code === zip)[1]), ["2811", "5581", "6511", "5581", "4711"]);
  assert.ok(!zips.some(([zip]) => zip === "11001"), "a ZIP code in two counties is left out");
});

await test("places: legTax places a trip that starts and ends in New York State in its pickup's Publication 718 area, and in none when the pickup, a stop or the drop-off is outside the state, and no price uses it", () => {
  const at = (region) => ({ region });
  assert.deepEqual(legTax([at("8081"), at("8081")]), { area: "8081", percent: "8.875" });
  assert.deepEqual(legTax([at("2811"), at("8081")]), { area: "2811", percent: "8.625" });
  assert.deepEqual(legTax([at("8081"), at("2811")]), { area: "8081", percent: "8.875" });
  assert.deepEqual(legTax([at("8081"), at("NJ")]), { area: "", percent: "0" });
  assert.deepEqual(legTax([at("NJ"), at("8081")]), { area: "", percent: "0" });
  assert.deepEqual(legTax([at("8081"), at("US"), at("8081")]), { area: "", percent: "0" }, "a stop outside the state makes the trip interstate");
  assert.deepEqual(legTax([at("NY"), at("NJ")]), { area: "", percent: "0" }, "an interstate trip needs no county");
  assert.equal(legTax([at("NY"), at("8081")]), null, "a New York pickup with no known county is not guessed");
  assert.equal(legTax([at(""), at("8081")]), null);
  const ride = (salesTax) => priceTrip({ trip_type: "one", class: "suv", vehicle: "", tip: 0, passengers: "2", legs: [{ from: "outside", to: "manhattan", airport: "", direction: "", back: false, reason: "", salesTax, ride: { tenths: 231, minutes: 55 } }] });
  assert.deepEqual([ride(legTax([at("2811"), at("8081")])), ride(legTax([at("NY"), at("8081")])), ride(legTax([at("NJ"), at("8081")]))].map((price) => [price.fare, price.fee, price.total]), Array(3).fill([18598, 2232, 20830]));
});

await test("service fee: Manhattan to JFK, LaGuardia, Newark and Teterboro and back keeps every flat total with the AIRPORT_FARES fare and a 12% service fee, the same at the New Jersey airports as at JFK, in every class, and the owner's Executive Sedan $170 and First Class $310 at JFK and Business SUV $190, Business Premium SUV $225 and Executive Sedan $175 at Newark keep the airport's tolls line with the fare and fee of the owner's total, while the VIP First Class SUV has its fare and fee alone", async () => {
  for (const cls of Object.keys(CLASSES)) {
    for (const airport of ["jfk", "lga", "ewr", "teb"]) {
      for (const fields of [{ ...BASE, class: cls, to_text: localById(airport).label, to_id: airport }, { ...BASE, class: cls, from_text: localById(airport).label, from_id: airport, to_text: MANHATTAN, to_id: "" }]) {
        const price = await priced(fields);
        const fare = FARE_AT(cls, airport);
        assert.deepEqual([price.fare, price.fee, price.tolls, price.total, price.service], [fare, FEE(fare), priceLeg(rateKey(cls), airport).tolls, FLAT_AT(cls, airport), "airport"], `${cls} ${airport}`);
        assert.equal(price.fare + price.fee + price.tolls, FLAT_AT(cls, airport), `${cls} ${airport}`);
        assert.deepEqual(price.lines.map((item) => item.label), FLAT(cls) ? ["Fare", FEE_LINE] : ["Fare", FEE_LINE, "Tolls and airport fees"], `${cls} ${airport}`);
      }
    }
    const jfk = priceLeg(rateKey(cls), "jfk");
    const ewr = priceLeg(rateKey(cls), "ewr");
    const teb = priceLeg(rateKey(cls), "teb");
    assert.equal(ewr.tolls, FLAT(cls) ? 0 : ["premium", "first", "sedan", "electric"].includes(cls) ? 2249 : 2250, `${cls}: Newark includes the owner's $22.50 of tolls, $22.49 where a 12% fee to the cent cannot land on it`);
    if (cls === "sprinter") assert.deepEqual([ewr.fare, ewr.fee, ewr.total - jfk.total, teb.total - jfk.total], [41295, 4955, 3500, 2500], "the Executive Sprinter costs $35 more at Newark and $25 more at Teterboro");
    else if (ALL_IN(cls)) assert.deepEqual([teb.fee, teb.tolls, ewr.total - jfk.total, teb.total - jfk.total], [FEE(teb.fare), jfk.tolls, { suv: 1000, premium: 1500, first: 1200, sedan: 1600 }[cls], { suv: 1200, premium: 200, first: -600, sedan: 600 }[cls]], `${cls}: Teterboro splits like JFK, and the Business SUV costs $10 more at Newark`);
    else assert.deepEqual([teb.fare, teb.fee, teb.tolls, ewr.total - jfk.total], [jfk.fare, jfk.fee, jfk.tolls, 0], `${cls}: Teterboro and Newark cost the same as JFK`);
  }
  const suv = await priced({ ...BASE, ...EWR_ROW });
  assert.deepEqual(pairs(suv.lines), [["Fare", 14955], [FEE_LINE, 1795], ["Tolls and airport fees", 2250]]);
  assert.deepEqual(pairs(shownLines(suv.lines)), [["Fare", 14955], [FEE_LINE, 1795], ["Tolls", 2250]]);
  assert.equal(suv.total, 19000);
  const back = await priced({ ...BASE, ...EWR_ROW, ...ROUND_TRIP });
  assert.deepEqual([back.fare, back.fee, back.tolls, back.total, back.legs.map((leg) => leg.fee)], [2 * 14955, 2 * 1795, 2 * 2250, 38000, [1795, 1795]]);
  const newark = await priced({ ...BASE, from_text: "Newark Liberty (EWR)", from_id: "ewr", to_text: MANHATTAN, to_id: "", meet: "1" });
  assert.deepEqual(pairs(newark.lines), [["Fare", 14955], [FEE_LINE, 1795], ["Tolls and airport fees", 2250], ["Meet and greet", 2500]]);
  assert.deepEqual([newark.total, newark.notes], [21500, [NOTES.included, POLICY.later.airport]]);
  assert.ok(!/tax/i.test(NOTES.included), "the included note makes no claim about taxes");
  assert.equal(NOTES.included, "Tolls, airport fees and the service fee are included.");
  const { trip } = await run({ ...BASE, ...EWR_ROW, ...ROUND_TRIP });
  assert.deepEqual(trip.legs.map((leg) => leg.salesTax), [{ area: "", percent: "0" }, { area: "", percent: "0" }]);
});

await test("service fee: a New Jersey address to JFK and JFK to a Connecticut address are priced by distance and time at no less than the JFK fare, with the same 12% service fee", async () => {
  await withMock(async () => {
    for (const [fields, nj] of [[{ ...BASE, from_text: HOBOKEN }, true], [{ ...FROM_JFK, to_text: STAMFORD }, false]]) {
      const { trip, price } = await run(fields);
      const ride = trip.legs[0].ride;
      const split = SPLIT(TN("suv", ride.tenths, nj));
      assert.deepEqual([pairs(price.lines), price.total, price.service], [[["Fare", split.fare], [FEE_LINE, split.fee]], TN("suv", ride.tenths, nj), "distance"], JSON.stringify(fields));
      const electric = await priced({ ...fields, class: "electric" });
      const fare = Math.max(AIRPORT_FARES.electric.jfk, distanceFare("electric", ride.tenths, ride.minutes));
      assert.deepEqual([pairs(electric.lines), electric.total, electric.service], [[["Fare", fare], [FEE_LINE, FEE(fare)]], fare + FEE(fare), "distance"], JSON.stringify(fields));
    }
    const nj = await priced({ ...BASE, from_text: HOBOKEN });
    assert.equal(nj.total, 20940);
    const { trip } = await run({ ...FROM_JFK, to_text: STAMFORD });
    assert.deepEqual([trip.ends.from.region, trip.ends.to.region, trip.legs[0].salesTax], ["8081", "US", { area: "", percent: "0" }]);
  });
});

await test("service fee: a pickup in New York State outside the city, in Nassau, Westchester or Yonkers, is still placed in its area and pays the same 12% service fee as any trip, one way and both ways of a round trip", async () => {
  await withMock(async () => {
    for (const [from_text, area] of [[MINEOLA, "2811"], [SCARSDALE, "5581"], [YONKERS, "6511"], [YONKERS_MIXED, "6511"], [YONKERS_CITY_HALL, "6511"], [YONKERS_RIDGE_HILL, "6511"], [TUCKAHOE, "5581"]]) {
      const { trip, price } = await run({ ...BASE, from_text });
      const ride = trip.legs[0].ride;
      const split = SPLIT(TN("suv", ride.tenths));
      assert.deepEqual([trip.ends.from.region, trip.legs[0].salesTax.area, price.fare, price.fee, price.total], [area, area, split.fare, split.fee, TN("suv", ride.tenths)], from_text);
    }
    const round = await priced({ ...RIDE, to_text: SCARSDALE, ...ROUND_TRIP });
    assert.deepEqual(round.legs.map((leg) => [leg.fare, leg.fee]), [[16911, 2029], [16911, 2029]], "each direction pays the same fee on its own fare");
    assert.equal(round.total, 2 * 18940);
    const from = await priced({ ...RIDE, from_text: SCARSDALE, to_text: MANHATTAN });
    assert.equal(from.fee, FEE(from.fare));
  });
});

await test("service fee: a New York pickup outside the city whose county is unknown is priced like any other address outside the city, typed with a ZIP code in two counties or picked with no county, one way, round trip and to Newark, and the same street typed without a ZIP code still gets the ZIP code request", async () => {
  await withMock(async () => {
    const rides = [
      { ...BASE, from_text: "100 Jericho Tpke, Floral Park, NY 11001" },
      { ...BASE, from_text: "1 Tulip Ave, Floral Park, NY 11001" },
      { ...RIDE, to_text: "100 Jericho Tpke, Floral Park, NY 11001", ...ROUND_TRIP },
      { ...BASE, from_text: "Floral Park, NY, USA", from_ticket: signTicket("ChIJfloral", "outside", "Floral Park, NY, USA", NOW, 0, "NY") },
      { ...BASE, from_text: "Floral Park, NY, USA", from_ticket: signTicket("ChIJfloral", "outside", "Floral Park, NY, USA", NOW, 0, "2811") },
      { ...BASE, from_text: "100 Jericho Tpke, Floral Park, NY 11001", ...EWR_ROW },
    ];
    const got = [];
    for (const fields of rides) {
      const price = await priced(fields);
      assert.equal(price.fee, price.legs.reduce((sum, item) => sum + FEE(item.fare), 0), JSON.stringify(fields));
      got.push([price.service, price.total]);
    }
    assert.deepEqual(got, [["distance", 18940], ["distance", 18940], ["distance", 37880], ["distance", 18940], ["distance", 18940], ["distance", 20940]]);
    await isQuote({ ...BASE, from_text: "1 Tulip Ave, Floral Park, NY" }, "unplaced", "from_text");
    const out = await priced({ ...BASE, from_text: "100 Jericho Tpke, Floral Park, NY 11001", ...EWR_ROW });
    assert.deepEqual([out.fee, out.fare, out.total], [2244, 18696, TN("suv", 168, true)]);
    const outElectric = await priced({ ...BASE, from_text: "100 Jericho Tpke, Floral Park, NY 11001", ...EWR_ROW, class: "electric" });
    assert.ok(outElectric.fare > AIRPORT_FARES.electric.ewr);
  });
});

await test("places: a typed address whose state and ZIP code disagree, New York with a ZIP code outside it or another state with a New York ZIP code or city name, gets the county request, also on a trip that leaves the state, and the same address with its own ZIP code is priced", async () => {
  await withMock(async () => {
    await isQuote({ ...BASE, from_text: "1 Old Country Rd, Mineola, NY 07030" }, "county", "from_text");
    await isQuote({ ...BASE, from_text: "1 Old Country Rd, Mineola, New York 06830" }, "county", "from_text");
    await isQuote({ ...BASE, from_text: "350 5th Ave, Manhattan, NY 07030" }, "county", "from_text");
    await isQuote({ ...BASE, from_text: "1 Old Country Rd, Mineola, NJ 11501" }, "county", "from_text");
    await isQuote({ ...BASE, from_text: "350 5th Ave, New York, NJ" }, "unplaced", "from_text");
    await isQuote({ ...RIDE, from_text: MANHATTAN, to_text: "1 Old Country Rd, Mineola, NY 07030" }, "county", "to_text");
    await isQuote({ ...BASE, stop1_text: "1 Old Country Rd, Mineola, NY 07030" }, "county", "stop1_text");
    await isQuote({ ...BASE, from_text: "1 Old Country Rd, Mineola, NY 07030", ...EWR_ROW }, "county", "from_text");
    const nassau = await priced({ ...BASE, from_text: MINEOLA });
    assert.deepEqual([nassau.fare, nassau.fee, nassau.total], [16911, 2029, 18940]);
  });
});

await test("places: a typed street address that names a town outside the city with a city ZIP code, like 1 Main St, Niagara Falls, NY 10036, is read as outside the city and gets the county request with and without Google, never an airport flat, and typed city addresses keep their zones and prices with and without a ZIP code", async () => {
  const towns = ["1 Main St, Niagara Falls, NY 10036", "1 Main St, Buffalo, NY 10001", "1 Main St, Niagara Falls NY 10036", "1 Main St, Niagara Falls, New York 10036, USA", "1 Main St, Mount Vernon, NY 10458", "1 Main St, Hempstead, NY 11201"];
  const check = async () => {
    for (const text of towns) {
      for (const [fields, field] of [[{ ...BASE, from_text: text }, "from_text"], [{ ...FROM_JFK, to_text: text }, "to_text"], [{ ...BASE, ...EWR_ROW, from_text: text }, "from_text"], [{ ...RIDE, from_text: text }, "from_text"], [{ ...BASE, from_text: text, ...ROUND_TRIP }, "from_text"]]) {
        const { trip, result } = await run(fields);
        assert.deepEqual(result, { kind: "quote", reason: "county", field }, `${text} ${JSON.stringify(fields)}`);
        assert.equal(trip.ends[field.slice(0, -5)].zone, "outside", text);
        assert.ok(trip.legs.every((item) => !item.flat && item.reason !== ""), text);
      }
      await isQuote({ ...HOURLY, from_text: text }, "outside-hourly");
    }
  };
  await check();
  await withMock(check);
  for (const wrap of [async (fn) => fn(), withMock]) {
    await wrap(async () => {
      const flat = (await priced(BASE)).total;
      const brooklyn = (await priced({ ...BASE, from_text: "100 Van Brunt St, Brooklyn, NY 11231" })).total;
      const city = [["1535 Broadway, New York, NY 10036", flat], ["1535 Broadway, New York, NY", flat], ["1535 Broadway, Manhattan, NY 10036", flat], ["Times Square", flat], ["Times Square, New York, NY 10036", flat], ["200 Central Park S, Central Park, NY 10019", flat], ["89 South St, Seaport District, NY 10038", flat], ["1 W 72nd St, Lincoln Square, NY 10023", flat], ["60 Furman St, Brooklyn, NY 11201", brooklyn], ["60 Furman St, Brooklyn, NY", brooklyn], ["60 Furman St, Brooklyn Heights, NY 11201", brooklyn]];
      for (const [text, total] of city) {
        const { trip } = await run({ ...BASE, from_text: text });
        assert.equal(trip.ends.from.zone, text.includes("Brooklyn") ? "brooklyn" : "manhattan", text);
        const price = await priced({ ...BASE, from_text: text });
        assert.equal(price.total, total, text);
      }
      for (const [text, zone] of [["30-30 Thomson Ave, Long Island City, NY 11101", "queens"], ["21-10 31st St, Astoria, NY 11105", "queens"], ["1 Main St, Staten Island, NY 10301", "staten-island"], ["1 Fordham Plaza, Bronx, NY 10458", "bronx"], ["80-00 Little Neck Pkwy, Floral Park, NY 11004", "queens"]]) {
        const { trip, result } = await run({ ...BASE, from_text: text });
        assert.deepEqual([trip.ends.from.zone, result.kind, result.reason], [zone, "price", ""], text);
      }
    });
  }
});

await test("places: a typed city address with a hotel, building or floor line before New York, or a city neighbourhood typed as the town with its ZIP code, keeps its zone and the price of the same street typed with the borough, with and without Google, both ways", async () => {
  const same = [
    ["768 5th Ave, The Plaza Hotel, New York, NY 10019", "768 5th Ave, New York, NY 10019", "manhattan"],
    ["350 5th Ave, Empire State Building, New York, NY 10118", MANHATTAN, "manhattan"],
    ["1535 Broadway, Marriott Marquis, New York, NY 10036", "1535 Broadway, New York, NY 10036", "manhattan"],
    ["1 Main St, Mezzanine, New York, NY 10036", "1 Main St, New York, NY 10036", "manhattan"],
    ["1 Main St, Lower Level, NY 10036", "1 Main St, New York, NY 10036", "manhattan"],
    ["1 Main St, Front entrance, NY 10036", "1 Main St, New York, NY 10036", "manhattan"],
    ["1 Main St, Gramercy Park, NY 10010", "1 Main St, New York, NY 10010", "manhattan"],
    ["1 Main St, FiDi, NY 10004", "1 Main St, New York, NY 10004", "manhattan"],
    ["500 Pennsylvania Ave, East New York, NY 11207", "500 Pennsylvania Ave, Brooklyn, NY 11207", "brooklyn"],
    ["1 Main St, Boro Park, NY 11219", "1 Main St, Brooklyn, NY 11219", "brooklyn"],
    ["1 Main St, Stuyvesant Heights, NY 11233", "1 Main St, Brooklyn, NY 11233", "brooklyn"],
    ["1 Main St, Ditmars, NY 11105", "1 Main St, Queens, NY 11105", "queens"],
    ["1 Main St, Neponsit, NY 11694", "1 Main St, Queens, NY 11694", "queens"],
    ["1 Main St, Throggs Neck, NY 10465", "1 Main St, Bronx, NY 10465", "bronx"],
    ["1 Main St, Woodlawn, NY 10470", "1 Main St, Bronx, NY 10470", "bronx"],
    ["1 Main St, Saint George, NY 10301", "1 Main St, Staten Island, NY 10301", "staten-island"],
    ["1 Main St, Huguenot NY 10312", "1 Main St, Staten Island, NY 10312", "staten-island"],
  ];
  for (const wrap of [async (fn) => fn(), withMock]) {
    await wrap(async () => {
      for (const [text, plain, zone] of same) {
        for (const [fields, end] of [[{ ...BASE, from_text: text }, "from"], [{ ...FROM_JFK, to_text: text }, "to"]]) {
          const { trip } = await run(fields);
          assert.equal(trip.ends[end].zone, zone, text);
          const other = { ...fields, [`${end}_text`]: plain };
          assert.equal((await priced(fields)).total, (await priced(other)).total, text);
        }
      }
    });
  }
});

await test("places: a typed address in a ZIP code partly in Yonkers that names no place gets no county but is priced by its route, with no county request", async () => {
  await withMock(async () => {
    const unnamed = [];
    for (const from_text of ["40 S Broadway, NY 10701", "1 Ridge Hill 10710"]) {
      const { trip, price } = await run({ ...BASE, from_text });
      unnamed.push([trip.ends.from.region, price && price.service, price && price.fee === FEE(price.fare)]);
    }
    assert.deepEqual(unnamed, [["NY", "distance", true], ["NY", "distance", true]]);
    for (const from_text of [YONKERS_CITY_HALL, TUCKAHOE]) {
      const price = await priced({ ...BASE, from_text });
      assert.equal(price.fee, FEE(price.fare), from_text);
    }
  });
});

await test("service fee: a stop in New Jersey or in Brooklyn carries the same 12% service fee and the stop rule prices the trip", async () => {
  await withMock(async () => {
    for (const stop1_text of [HOBOKEN, BROOKLYN]) {
      const { trip, price } = await run({ ...BASE, stop1_text });
      const ride = trip.legs[0].ride;
      assert.equal(price.total, Math.max(TN("suv", ride.tenths, stop1_text === HOBOKEN) + STOP_FEE_CENTS, AIRPORT_TOTALS.suv.jfk + STOP_FEE_CENTS), stop1_text);
      const electric = await priced({ ...BASE, stop1_text, class: "electric" });
      const whole = priceDistance("electric", ride, "jfk").total;
      assert.equal(electric.total, AIRPORT_TOTALS.electric.jfk - priceLeg("electric", "jfk").tolls + STOP_FEE_CENTS > whole ? AIRPORT_TOTALS.electric.jfk + STOP_FEE_CENTS : whole, stop1_text);
      assert.equal(price.fee, FEE(price.fare), stop1_text);
      assert.ok(!price.lines.some((item) => [TAX, "Black Car Fund", "Taxes and fees"].includes(item.label)), stop1_text);
    }
    const near = await priced({ ...BASE, stop1_text: HOBOKEN, route: signRoute([[routeKey({ address: MANHATTAN }, { address: JFK_ADDRESS }, nycToUtc("2026-10-14", "07:30").toISOString(), [{ address: HOBOKEN }]), 60, 20]], NOW) });
    const jfkKey = localById("jfk").gid ? { placeId: localById("jfk").gid } : { address: localById("jfk").addr };
    const nearKey = routeKey({ address: MANHATTAN }, jfkKey, nycToUtc("2026-10-14", "07:30").toISOString(), [{ address: HOBOKEN }]);
    const flat = await priced({ ...BASE, stop1_text: HOBOKEN, route: signRoute([[nearKey, 60, 20]], NOW) });
    assert.deepEqual([pairs(flat.lines), flat.total, flat.service], [[...LEG, ["Extra stop", 2000]], AIRPORT_TOTALS.suv.jfk + STOP_FEE_CENTS, "airport"]);
    assert.ok(near.total >= flat.total);
    const far = await priced({ ...RIDE, stop1_text: HOBOKEN, to_text: PARK });
    assert.deepEqual([far.fee, far.service], [FEE(far.fare), "distance"]);
  });
});

await test("service fee: hourly bookings from New York City pay 12% of the fare, from an address and from JFK", async () => {
  for (const fields of [HOURLY, { ...HOURLY, from_text: "John F. Kennedy (JFK)", from_id: "jfk" }]) {
    const price = await priced(fields);
    assert.deepEqual([price.fare, price.fee], [25500, 3060]);
    assert.deepEqual(pairs(price.lines).slice(0, 2), [["Fare, 3 hours", 25500], [FEE_LINE, 3060]]);
  }
});

const CLINTON = "1332 Clinton Street, Hoboken, NJ";
const SCARSDALE_PICK = "2 Popham Road, Scarsdale, NY";
const HPN_PICK = "Westchester County Airport, White Plains, NY";
const NEAR_HOUR = { trip_type: "hour", from_text: CLINTON, date: "2026-11-29", time: "17:40", passengers: "5", hours: "4", class: "premium", tip: "0", action: "pay" };
const SUV_HOUR = { ...NEAR_HOUR, passengers: "2", class: "suv" };
const pickTicket = (id, label, region, at = NOW, zone = "outside") => signTicket(id, zone, label, at, 0, region);
const { fare: SUV_FARE, fee: SUV_FEE } = SPLIT(HOUR_TOTAL("suv-suburban", 4));
const suvPickups = () => [
  ["Newark Liberty (EWR)", { from_text: "Newark Liberty (EWR)", from_id: "ewr" }, "NJ", "0"],
  ["Newark Liberty (EWR), Terminal B", { from_text: "Newark Liberty (EWR), Terminal B", from_id: "ewr-tb" }, "NJ", "0"],
  ["Teterboro (TEB)", { from_text: "Teterboro (TEB)", from_id: "teb" }, "NJ", "0"],
  ["Teterboro (TEB), Atlantic Aviation", { from_text: "Teterboro (TEB), Atlantic Aviation", from_id: "teb-atlantic" }, "NJ", "0"],
  ["John F. Kennedy (JFK)", { from_text: "John F. Kennedy (JFK)", from_id: "jfk" }, "8081", "8.875"],
  ["LaGuardia (LGA)", { from_text: "LaGuardia (LGA)", from_id: "lga" }, "8081", "8.875"],
  ["1332 Clinton Street, Hoboken", { from_text: CLINTON, from_ticket: pickTicket("mock-clinton", CLINTON, "NJ") }, "NJ", "0"],
  ["30 Station Place, Stamford", { from_text: "30 Station Place, Stamford, CT", from_ticket: pickTicket("mock-stamford", "30 Station Place, Stamford, CT", "CT") }, "CT", "0"],
  ["Nassau Hall, Princeton", { from_text: "Nassau Hall, Princeton, NJ", from_ticket: pickTicket("mock-princeton", "Nassau Hall, Princeton, NJ", "NJ") }, "NJ", "0"],
  ["1500 Market Street, Philadelphia", { from_text: "1500 Market Street, Philadelphia, PA", from_ticket: pickTicket("ChIJmarket", "1500 Market Street, Philadelphia, PA", "PA") }, "PA", "0"],
  ["2 Popham Road, Scarsdale", { from_text: SCARSDALE_PICK, from_ticket: pickTicket("mock-scarsdale", SCARSDALE_PICK, "5581") }, "5581", "8.375"],
  ["40 South Broadway, Yonkers", { from_text: "40 South Broadway, Yonkers, NY", from_ticket: pickTicket("mock-yonkers", "40 South Broadway, Yonkers, NY", "6511") }, "6511", "8.875"],
  ["Westchester County (HPN)", { from_text: "Westchester County (HPN)", from_id: "hpn" }, "5581", "8.375"],
  ["Westchester County (HPN) typed", { from_text: "Westchester County (HPN)" }, "5581", "8.375"],
  ["Westchester County Airport, picked", { from_text: HPN_PICK, from_ticket: pickTicket("mock-hpn", HPN_PICK, "5581", NOW, "airport-other") }, "5581", "8.375"],
  ["Long Island MacArthur (ISP)", { from_text: "Long Island MacArthur (ISP)", from_id: "isp" }, "4711", "8.75"],
];

await test("hourly from any pickup: api/_rates.mjs has no list of hourly start zones, only SERVICE_MILES from Midtown, and every pickup the site can place inside it prices at the class's hourly rate", () => {
  for (const name of ["HOURLY_START", "HOURLY_NEAR", "EARTH_MILES"]) assert.ok(!(name in RATES), name);
  assert.equal(RATES.SERVICE_MILES, 120);
  assert.deepEqual([VEHICLES["suv-suburban"].hourly, VEHICLES.premium.hourly, RATES.TAX_AREAS["5581"].percent, RATES.TAX_AREAS["4711"].percent], [9500, 10500, "8.375", "8.75"]);
});

await test("hourly from any pickup: 4 hours in a Business SUV from Newark Liberty, Teterboro, JFK, LaGuardia, Hoboken, Stamford, Princeton, Philadelphia, a Westchester address, Yonkers, Westchester County Airport and MacArthur, each placed in its region and each with the same 12% service fee", async () => {
  await withMock(async () => {
    const pickups = suvPickups();
    for (const [name, fields, region] of pickups) {
      const { trip, result, price } = await run({ ...SUV_HOUR, ...fields });
      assert.deepEqual([result, trip.ends.from.region, trip.vehicle], [{ kind: "price", reason: "", hold: "" }, region, "suv-suburban"], name);
      assert.deepEqual([price.fare, price.fee, price.tolls, price.total, price.service, price.notes], [SUV_FARE, SUV_FEE, 0, SUV_FARE + SUV_FEE, "hourly", [POLICY.later.hourly]], name);
      assert.deepEqual(pairs(price.lines), [["Fare, 4 hours", SUV_FARE], [FEE_LINE, SUV_FEE]], name);
      assert.equal(classTotal(trip, "suv"), SUV_FARE + SUV_FEE, name);
    }
    const totals = async (fields) => (await priced({ ...SUV_HOUR, ...fields })).total;
    assert.deepEqual(await Promise.all([0, 2, 6, 10, 4].map((i) => totals(pickups[i][1]))), [42560, 42560, 42560, 42560, 42560]);
    assert.deepEqual([SUV_FARE, SUV_FEE, VEHICLES["suv-suburban"].hourly * 4 + FEE(VEHICLES["suv-suburban"].hourly * 4)], [38000, 4560, 42560]);
  });
});

await test("hourly from any pickup: the customer's 4 hours in a Business Premium SUV from 1332 Clinton Street, Hoboken, NJ, Sun Nov 29 at 5:40 PM for 5 passengers, is priced at four hours of the owner's $105 with the 12% service fee on top, $470.40", async () => {
  await withMock(async () => {
    const { trip, price } = await run({ ...NEAR_HOUR, from_ticket: pickTicket("mock-clinton", CLINTON, "NJ") });
    assert.deepEqual([trip.ends.from.zone, trip.ends.from.region, trip.ends.from.place, trip.vehicle], ["outside", "NJ", "mock-clinton", "premium"]);
    assert.ok(!("near" in trip.ends.from));
    assert.deepEqual(pairs(price.lines), [["Fare, 4 hours", 42000], [FEE_LINE, 5040]]);
    assert.deepEqual([price.fare, price.fee, price.tolls, price.total, price.service, price.notes], [42000, 5040, 0, 47040, "hourly", [POLICY.later.hourly]]);
    assert.deepEqual([VEHICLES.premium.hourly + FEE(VEHICLES.premium.hourly), HOUR_TOTAL("premium", 4)], [11760, 47040]);
    assert.deepEqual(pairs(shownLines(price.lines)), [["Fare, 4 hours", 42000], [FEE_LINE, 5040]]);
    assert.equal(classTotal(trip, "premium"), 47040);
    assert.equal(classTotal(trip, "suv"), HOUR_TOTAL("suv-suburban", 4));
    assert.equal(classTotal(trip, "sedan"), null);
  });
});

await test("hourly from any pickup: Jersey City, Newark, Yonkers and Scarsdale pay the same hourly fare and the same 12% service fee", async () => {
  await withMock(async () => {
    const pickups = [
      ["mock-clinton", CLINTON, "NJ"],
      ["mock-jersey-city", "30 Hudson Street, Jersey City, NJ", "NJ"],
      ["mock-newark", "1 Gateway Center, Newark, NJ", "NJ"],
      ["mock-yonkers", "40 South Broadway, Yonkers, NY", "6511"],
      ["mock-scarsdale", SCARSDALE_PICK, "5581"],
    ];
    for (const [id, from_text, region] of pickups) {
      const { trip, price } = await run({ ...NEAR_HOUR, from_text, from_ticket: pickTicket(id, from_text, region) });
      assert.deepEqual([trip.ends.from.region, price.fare, price.fee, price.total], [region, 42000, 5040, 47040], from_text);
    }
  });
});

await test("hourly from any pickup: 10 hours for a day of meetings from Newark Liberty, Teterboro with meet and greet, and Hoboken, priced at 10 times the hourly rate with the 12% service fee, and the day can end back at the airport", async () => {
  await withMock(async () => {
    const ewr = await priced({ ...SUV_HOUR, from_text: "Newark Liberty (EWR)", from_id: "ewr", hours: "10", flight: "UA 1234" });
    assert.deepEqual([ewr.fare, ewr.fee, ewr.meet, ewr.total], [95000, 11400, 0, 106400]);
    const teb = await run({ ...SUV_HOUR, from_text: "Teterboro (TEB)", from_id: "teb", hours: "10", meet: "1" });
    assert.deepEqual([teb.trip.meet, teb.price.fare, teb.price.fee, teb.price.meet, teb.price.total], [true, 95000, 11400, 2500, 108900]);
    assert.deepEqual(pairs(teb.price.lines), [["Fare, 10 hours", 95000], [FEE_LINE, 11400], ["Meet and greet", 2500]]);
    const hoboken = await priced({ ...NEAR_HOUR, from_ticket: pickTicket("mock-clinton", CLINTON, "NJ"), hours: "10" });
    assert.deepEqual([hoboken.fare, hoboken.fee, hoboken.total], [105000, 12600, 117600]);
    await isQuote({ ...SUV_HOUR, from_text: "Newark Liberty (EWR)", from_id: "ewr", hours: "13" }, "hours-range");
    assert.equal((await priced({ ...SUV_HOUR, from_text: "Newark Liberty (EWR)", from_id: "ewr", hours: "12" })).fare, 114000);
  });
});

await test("hourly from any pickup: typed text outside the city with no pick, typed text that needs a ZIP, a pickup abroad and posted coordinates, zones or regions keep their requests, a New York State pickup with no county, picked from the list or Republic Airport, is priced, and an expired ticket is checked again with Place Details", async () => {
  await withMock(async () => {
    for (const from_text of [CLINTON, "1332 Clinton St, Hoboken, NJ 07030", "30 Hudson Street, Jersey City, NJ", "1 Gateway Center, Newark, NJ 07102", "40 S Broadway, Yonkers, NY 10701", "2 Popham Rd, Scarsdale, NY 10583", "30 Station Place, Stamford, CT"]) await isQuote({ ...NEAR_HOUR, from_text }, "outside-hourly");
    await isQuote({ ...NEAR_HOUR, from_text: "40 South Broadway, Yonkers, NY" }, "unplaced", "from_text");
    await isQuote({ ...NEAR_HOUR, from_text: "Hoboken" }, "unplaced", "from_text");
    await isQuote({ ...NEAR_HOUR, from_text: "Toronto, ON" }, "outside-hourly");
    const tower = "CN Tower, Bremner Boulevard, Toronto, ON, Canada";
    await isQuote({ ...NEAR_HOUR, from_text: tower, from_ticket: signTicket("mock-cn-tower", "abroad", tower, NOW) }, "outside-hourly");
    const somewhere = await priced({ ...NEAR_HOUR, from_text: "1 Main Street, Somewhere, NY", from_ticket: pickTicket("ChIJsomewhere", "1 Main Street, Somewhere, NY", "NY") });
    assert.deepEqual([somewhere.fare, somewhere.fee, somewhere.total], [42000, 5040, 47040]);
    const republic = await priced({ ...NEAR_HOUR, from_text: "Republic (FRG)", from_id: "frg" });
    assert.deepEqual([republic.fare, republic.fee, republic.total], [42000, 5040, 47040], "Republic Airport, a New York State pickup with no county, is priced by the hour");
    const posted = { from_lat: "40.753", from_lng: "-74.0343", lat: "40.753", lng: "-74.0343", near: "1", from_near: "1", from_zone: "manhattan", from_region: "8081", from_place: "mock-clinton", location: "40.753,-74.0343" };
    await isQuote({ ...NEAR_HOUR, ...posted }, "outside-hourly");
    const ignored = await run({ ...NEAR_HOUR, ...posted, from_text: "1 Main Street, Somewhere, NY", from_ticket: pickTicket("ChIJsomewhere", "1 Main Street, Somewhere, NY", "NY") });
    assert.deepEqual([ignored.trip.ends.from.zone, ignored.trip.ends.from.region, ignored.trip.ends.from.place, ignored.price.total], ["outside", "NY", "ChIJsomewhere", somewhere.total], "the posted zone, region and place are not read");
    const old = NOW - (TICKET_TTL + 60) * 1000;
    const fresh = await run({ ...SUV_HOUR, from_text: SCARSDALE_PICK, from_ticket: pickTicket("mock-scarsdale", SCARSDALE_PICK, "5581", old) });
    assert.deepEqual([fresh.result, fresh.trip.ends.from.region, fresh.price.total], [{ kind: "price", reason: "", hold: "" }, "5581", 42560]);
    const airport = await run({ ...SUV_HOUR, from_text: HPN_PICK, from_ticket: pickTicket("mock-hpn", HPN_PICK, "", old, "airport-other") });
    assert.deepEqual([airport.result, airport.trip.ends.from.zone, airport.trip.ends.from.region, airport.price.total], [{ kind: "price", reason: "", hold: "" }, "hpn", "5581", 42560]);
  });
});

await test("hourly from any pickup: a tampered ticket and a ticket for another label are never read, so the pickup is typed text and keeps the request for typed text", async () => {
  await withMock(async () => {
    const plain = pickTicket("mock-scarsdale", SCARSDALE_PICK, "5581");
    const [, payload, mac] = plain.split(".");
    const forged = `v1.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString("utf8")), j: "NJ" })).toString("base64url")}.${mac}`;
    await isQuote({ ...NEAR_HOUR, from_text: SCARSDALE_PICK, from_ticket: forged }, "unplaced", "from_text");
    await isQuote({ ...NEAR_HOUR, from_text: "30 Station Place, Stamford, CT", from_ticket: pickTicket("mock-clinton", CLINTON, "NJ") }, "outside-hourly");
    await isQuote({ ...NEAR_HOUR, from_text: SCARSDALE_PICK, from_ticket: `v1.${payload}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}` }, "unplaced", "from_text");
    await isQuote({ ...NEAR_HOUR, from_ticket: `v1.${payload}.${mac}` }, "outside-hourly");
    assert.equal((await priced({ ...NEAR_HOUR, from_text: SCARSDALE_PICK, from_ticket: plain })).fee, 5040);
  });
});

await test("hourly from any pickup: every pickup keeps the other hourly rules, 3 to 12 hours, the Sprinter 4-hour minimum, the seats of each class and a street address for a town pick, also a town in New York State", async () => {
  await withMock(async () => {
    for (const fields of [{ from_ticket: pickTicket("mock-clinton", CLINTON, "NJ") }, { from_text: "Newark Liberty (EWR)", from_id: "ewr" }, { from_text: "Teterboro (TEB)", from_id: "teb" }]) {
      await isQuote({ ...NEAR_HOUR, ...fields, hours: "13" }, "hours-range");
      await isQuote({ ...NEAR_HOUR, ...fields, hours: "2" }, "hours-range");
      await isError({ ...NEAR_HOUR, ...fields, class: "sprinter", sprinter: "sprinter-executive", hours: "3" }, "sprinter-hours");
      await isClass({ ...NEAR_HOUR, ...fields, class: "sedan" }, "seats");
      const sprinter = await priced({ ...NEAR_HOUR, ...fields, class: "sprinter", sprinter: "sprinter-executive", passengers: "12" });
      assert.deepEqual([sprinter.fare, sprinter.fee, sprinter.total], [VEHICLES["sprinter-executive"].hourly * 4, 8400, 78400]);
    }
    await isQuote({ ...NEAR_HOUR, from_text: "Hoboken, NJ, USA", from_ticket: signTicket("mock-hoboken", "outside", "Hoboken, NJ, USA", NOW, 2, "NJ") }, "pickup-address");
    await isQuote({ ...NEAR_HOUR, from_text: "Yonkers, NY, USA", from_ticket: signTicket("ChIJyonkers", "outside", "Yonkers, NY, USA", NOW, 2) }, "pickup-address");
    await isQuote({ ...NEAR_HOUR, from_text: "Westchester County, NY, USA", from_ticket: signTicket("ChIJwestchester", "outside", "Westchester County, NY, USA", NOW, 1) }, "pickup-address");
  });
});

await test("hourly from New York City keeps its rates: Manhattan, Brooklyn, JFK and LaGuardia pay the 12% service fee, and meet and greet at JFK and LaGuardia is $25", async () => {
  for (const fields of [{}, { from_text: "277 Bedford Ave, Brooklyn, NY 11211" }, { from_text: "John F. Kennedy (JFK)", from_id: "jfk", meet: "1" }, { from_text: "LaGuardia (LGA)", from_id: "lga", meet: "1" }]) {
    const price = await priced({ ...HOURLY, ...fields });
    assert.deepEqual([price.fare, price.fee, price.meet, price.total], [25500, 3060, fields.meet ? 2500 : 0, 28560 + (fields.meet ? 2500 : 0)], JSON.stringify(fields));
  }
});

await test("service fee: the receipt rebuilt from the payment metadata matches the charged lines and total for airport, distance, round and hourly trips, with one Service fee line from tax_cents and no sales tax line", async () => {
  await withMock(async () => {
    for (const fields of [BASE, { ...BASE, ...EWR_ROW, tip: "15" }, { ...BASE, from_text: MINEOLA }, { ...BASE, from_text: HOBOKEN, meet: "1" }, { ...BASE, ...EWR_ROW, ...ROUND_TRIP }, HOURLY]) {
      const { trip, price } = await run(fields);
      const meta = Object.fromEntries(Object.entries({ ref: "48213590", service: price.service, class: trip.class, hours: trip.hours, vehicle: trip.vehicle, airport: (trip.legs[0] || {}).airport || "", direction: (trip.legs[0] || {}).direction || "", legs: trip.trip_type === "hour" ? "0" : String(trip.legs.length), date: trip.date, time: trip.time, fare_cents: price.fare, tax_cents: price.fee, tolls_cents: price.tolls, meet_cents: price.meet, tip_percent: price.tipPercent, tip_cents: price.tip, total_cents: price.total }).map(([key, value]) => [key, String(value)]));
      const out = receipt(meta, ON);
      assert.deepEqual(pairs(shownLines(out.lines)), pairs(shownLines(price.lines)), JSON.stringify(fields));
      assert.equal(out.lines.reduce((sum, item) => sum + item.cents, 0), price.total, JSON.stringify(fields));
      assert.equal(out.lines.some((item) => item.label === TAX || item.label === "Black Car Fund"), false, JSON.stringify(fields));
      assert.deepEqual(out.lines.filter((item) => item.label === FEE_LINE).map((item) => item.cents), [price.fee], JSON.stringify(fields));
    }
  });
});

const DOGS = { small_dogs: "1", large_dogs: "2" };
const dogLines = [["Small dog (1 x $20.00)", 2000], ["Large dog (2 x $45.00)", 9000]];

await test("pets: SMALL_DOG_CENTS is 2000 and LARGE_DOG_CENTS is 4500 in api/_rates.mjs, next to the child seats, at most MAX_DOGS of 3 of each size, each size with its own form field read as a count", () => {
  assert.deepEqual([RATES.SMALL_DOG_CENTS, RATES.LARGE_DOG_CENTS, RATES.MAX_DOGS], [2000, 4500, 3]);
  assert.deepEqual(RATES.DOG_SIZES, ["small", "large"]);
  assert.deepEqual(readInput({ ...BASE, small_dogs: " 02 ", large_dogs: "" }).dogs, { small: "2", large: "" });
  assert.deepEqual(readInput({ ...BASE, dogs: "3", small: "1" }).dogs, { small: "", large: "" });
  assert.deepEqual(readInput({ ...HOURLY, large_dogs: "1" }).dogs, { small: "", large: "1" });
});

await test("pets on a one way airport trip: 1 small dog and 2 large dogs add $20.00 and 2 x $45.00 as two lines of their own after the child seats and before the gratuity, with no service fee on them and outside the gratuity like the child seats, and the fare, fee, tolls and gratuity stay the same", async () => {
  const base = await priced({ ...FROM_JFK, meet: "1", tip: "15", infant_seats: "1" });
  const dogs = await priced({ ...FROM_JFK, meet: "1", tip: "15", infant_seats: "1", ...DOGS });
  assert.deepEqual(pairs(dogs.lines), [...LEG, ["Meet and greet", 2500], ["Child seats (1 x $20.00)", 2000], ...dogLines, ["Tip for your driver (15%)", 2307]]);
  assert.deepEqual([dogs.fare, dogs.fee, dogs.tolls, dogs.meet, dogs.seats, dogs.tip], [base.fare, base.fee, base.tolls, base.meet, base.seats, base.tip]);
  assert.equal(dogs.fee, 1845);
  assert.deepEqual([dogs.dogs, dogs.dogCounts, dogs.dogCents], [11000, { small: 1, large: 2 }, { small: 2000, large: 9000 }]);
  assert.deepEqual([base.total, dogs.total, dogs.value], [25307, 36307, 15379 + 2500 + 2000 + 11000]);
  assert.equal(dogs.lines.reduce((sum, l) => sum + l.cents, 0), 36307);
  assert.deepEqual(pairs(shownLines(dogs.lines)).slice(-3), [...dogLines, ["Tip for your driver (15%)", 2307]], "the dog lines are never merged with the fees or each other");
  assert.deepEqual(pairs((await priced({ ...BASE, small_dogs: "1" })).lines).at(-1), ["Small dog (1 x $20.00)", 2000]);
  assert.deepEqual(pairs((await priced({ ...BASE, large_dogs: "1" })).lines).at(-1), ["Large dog (1 x $45.00)", 4500]);
  const max = await priced({ ...BASE, small_dogs: "3", large_dogs: "3" });
  assert.deepEqual([pairs(max.lines).slice(-2), max.total], [[["Small dog (3 x $20.00)", 6000], ["Large dog (3 x $45.00)", 13500]], AIRPORT_TOTALS.suv.jfk + 19500]);
  const none = await priced({ ...BASE, small_dogs: "0", large_dogs: "0" });
  assert.deepEqual([none.dogs, none.total, none.lines.some((l) => /dog/i.test(l.label))], [0, AIRPORT_TOTALS.suv.jfk, false]);
});

await test("pets in every class at every airport, flat totals from Manhattan, the owner's Executive Sedan $170 and First Class $310 at JFK among them, plus $20.00 for each small dog and $45.00 for each large dog, with no change to the service fee", async () => {
  for (const cls of Object.keys(CLASSES)) {
    for (const [airport, to_text, to_id] of [["jfk", "John F. Kennedy (JFK)", "jfk"], ["lga", "LaGuardia (LGA)", "lga"], ["ewr", "Newark Liberty (EWR)", "ewr"]]) {
      const fields = { ...BASE, class: cls, to_text, to_id, passengers: "1" };
      const plain = await priced(fields);
      const dogs = await priced({ ...fields, ...DOGS });
      assert.deepEqual([plain.total, dogs.total, dogs.fee, plain.fee], [FLAT_AT(cls, airport), FLAT_AT(cls, airport) + 11000, FEE(plain.fare), FEE(plain.fare)], `${cls} ${airport}`);
      assert.deepEqual(pairs(dogs.lines).slice(-2), dogLines, `${cls} ${airport}`);
    }
  }
});

await test("pets on a round trip are charged once for the booking, not once per ride, in a First Class and a Luxury Sprinter", async () => {
  for (const cls of ["first", "sprinter"]) {
    const none = await priced({ ...BASE, ...ROUND_TRIP, class: cls, passengers: "3", tip: "10" });
    const dogs = await priced({ ...BASE, ...ROUND_TRIP, class: cls, passengers: "3", tip: "10", ...DOGS });
    assert.deepEqual([dogs.legs.length, dogs.total - none.total, dogs.tip], [2, 11000, none.tip], cls);
    assert.equal(dogs.lines.filter((l) => /dog/.test(l.label)).length, 2);
    assert.deepEqual(pairs(dogs.lines).slice(-3, -1), dogLines, cls);
  }
  const sprinter = await priced({ ...BASE, ...ROUND_TRIP, class: "sprinter", passengers: "12", small_dogs: "3", large_dogs: "3" });
  assert.equal(sprinter.total, 2 * AIRPORT_TOTALS["sprinter-executive"].jfk + 19500);
});

await test("pets on hourly bookings in every class that books by the hour: count x $20.00 and count x $45.00 once, after the fare and the service fee, and the gratuity stays a percent of the fare", async () => {
  for (const [cls, vehicle, fare, fee] of [["sedan", "sedan", 25500, 3060], ["electric", "electric", 37500, 4500], ["suv", "suv-denali", 30000, 3600], ["premium", "premium", 31500, 3780], ["first", "first", 47321, 5679]]) {
    const fields = { ...HOURLY, class: cls, vehicle, passengers: "1", tip: "20" };
    const none = await priced(fields);
    const dogs = await priced({ ...fields, ...DOGS });
    assert.equal(fare + fee, HOUR_TOTAL(vehicle, 3), cls);
    assert.deepEqual([none.fare, dogs.fare, dogs.fee, none.fee, dogs.tip, dogs.total - none.total], [fare, fare, fee, fee, percentCents(fare, "20"), 11000], cls);
    assert.deepEqual(pairs(dogs.lines).slice(-3), [...dogLines, [`Tip for your driver (20%)`, percentCents(fare, "20")]], cls);
  }
  const sedan = await priced({ ...HOURLY, tip: "20", small_dogs: "2" });
  assert.deepEqual(pairs(sedan.lines), [["Fare, 3 hours", 25500], [FEE_LINE, 3060], ["Small dog (2 x $20.00)", 4000], ["Tip for your driver (20%)", 5100]]);
  assert.equal(sedan.total, 25500 + 3060 + 4000 + 5100);
});

await test("pets on trips priced by distance and time and on trips with stops add the same lines once on top of the route fare or the stop fee", async () => {
  await withMock(async () => {
    const one = await priced({ ...RIDE, class: "suv", ...DOGS });
    assert.deepEqual(pairs(one.lines), [["Fare", 13643], [FEE_LINE, 1637], ...dogLines]);
    assert.deepEqual([one.total, one.service], [TN("suv", 46) + 11000, "distance"]);
    const back = await priced({ ...RIDE, ...ROUND_TRIP, to_text: GREENWICH, class: "sedan", tip: "15", large_dogs: "1" });
    assert.deepEqual(pairs(back.lines), [["Fare", 35491], [FEE_LINE, 4259], ["Large dog (1 x $45.00)", 4500], ["Tip for your driver (15%)", 5324]]);
    assert.equal(back.total, 35491 + 4259 + 4500 + 5324);
    const stop = await priced({ ...STOPS, ...DOGS, route: signRoute([[stopKey([ANN]), 100, 30]], NOW) });
    assert.deepEqual(pairs(stop.lines), [["Fare", 15089], [FEE_LINE, 1811], ["Extra stop", 2000], ...dogLines]);
    assert.deepEqual([stop.total, stop.service], [TN("suv", 100) + 2000 + 11000, "distance"]);
    const electric = await priced({ ...STOPS, ...DOGS, class: "electric", route: signRoute([[stopKey([ANN]), 100, 30]], NOW) });
    assert.deepEqual(pairs(electric.lines), [["Fare", 18057], [FEE_LINE, 2167], ["Tolls and airport fees", 1276], ["Extra stop", 2000], ...dogLines]);
    assert.deepEqual([electric.total, electric.service], [AIRPORT_TOTALS.electric.lga + 2000 + 11000, "airport"]);
    const sprinter = await priced({ ...STOPS, class: "sprinter", small_dogs: "1" });
    assert.equal(sprinter.total, AIRPORT_TOTALS["sprinter-executive"].lga + 2000 + 2000);
  });
});

await test("class totals include the pets once: every priced class card adds them, and a car too small for the passengers keeps the seats reason", async () => {
  const { trip } = await run({ ...BASE, passengers: "3", ...DOGS });
  assert.deepEqual(Object.keys(CLASSES).map((cls) => classTotal(trip, cls)), Object.keys(CLASSES).map((cls) => FLAT_AT(cls, "jfk") + 11000));
  const crowd = await run({ ...BASE, passengers: "5", class: "first", small_dogs: "1" });
  assert.deepEqual(crowd.result, { kind: "price", reason: "seats", hold: "" });
  assert.equal(classTotal(crowd.trip, "suv"), AIRPORT_TOTALS.suv.jfk + 2000);
});

await test("the pet limit: 0 to 3 dogs of each size, on one way, round trip and hourly bookings, and anything else is the dogs error with its own message, checked on the server whatever the page sent", async () => {
  for (const name of ["small_dogs", "large_dogs"]) {
    for (const bad of ["4", "10", "-1", "1.5", "x", "1e1", "0x1", "99999999999999999999999", "+1", "3 dogs"]) await isError({ ...BASE, [name]: bad }, "dogs");
    for (const ok of ["", "0", "00", " 2 ", "03", "3"]) assert.deepEqual((await run({ ...BASE, [name]: ok })).result, { kind: "price", reason: "", hold: "" }, `${name} ${ok}`);
    await isError({ ...BASE, ...ROUND_TRIP, [name]: "4" }, "dogs");
    await isError({ ...HOURLY, [name]: "4" }, "dogs");
    await isError({ ...BASE, action: "options", [name]: "4" }, "dogs");
  }
  await isError({ ...BASE, passengers: "2", infant_seats: "3", small_dogs: "4" }, "child_seats");
  assert.deepEqual(ERRORS.dogs, { field: "dogs", text: "Choose up to 3 small dogs and up to 3 large dogs." });
  assert.ok(ERRORS.dogs.text.includes(`up to ${RATES.MAX_DOGS} small dogs and up to ${RATES.MAX_DOGS} large dogs`));
  assert.equal((await priced({ ...BASE, passengers: "1", small_dogs: "3", large_dogs: "3" })).dogs, 19500, "dogs are not passengers, so one rider can bring six");
});

await test("the reserve by email and WhatsApp messages and the dispatch quote path list each dog size with its count after the child seats, only for the sizes chosen, and nothing when no dog is chosen", async () => {
  const { trip, price } = await run({ ...FROM_JFK, meet: "1", tip: "15", passengers: "3", infant_seats: "1", ...DOGS });
  const text = composeMessage(trip, "48213590", price.total);
  assert.ok(text.includes("\nMeet and greet: Yes\nInfant seats: 1\nSmall dogs: 1\nLarge dogs: 2\nTip: 15%\nTotal shown: $363.07"), text);
  assert.equal(price.total, 36307);
  const links = contactLinks(trip, "48213590", price.total);
  for (const href of [links.whatsapp, links.mailto]) assert.ok(decodeURIComponent(href).includes("\nSmall dogs: 1\nLarge dogs: 2\n"), href);
  assert.ok(!/dogs: /.test(composeMessage((await run(FROM_JFK)).trip, "48213590", 18500)));
  assert.ok(composeMessage((await run({ ...BASE, large_dogs: "1" })).trip, "48213590").includes("\nLarge dogs: 1") && !composeMessage((await run({ ...BASE, large_dogs: "1" })).trip, "48213590").includes("Small dogs"));
  for (const fields of [{ ...RIDE, to_text: "Niagara Falls, ON L2E 6T2", small_dogs: "2" }, { ...HOURLY, hours: "13", small_dogs: "2" }, { ...BASE, stop1_text: BROOKLYN, small_dogs: "2" }]) {
    const out = await run(fields);
    assert.ok(["quote", "price"].includes(out.result.kind) && (out.result.reason || out.result.kind === "quote"), JSON.stringify(out.result));
    assert.ok(composeMessage(out.trip, "48213590").includes("\nSmall dogs: 2"), JSON.stringify(fields));
  }
});

await test("the receipt rebuilds the dog lines from the dogs metadata, with the price per dog it was paid at, adds them to the value, counts the child seats by type when the booking has dogs, and leaves them out when there are none", () => {
  const meta = { ref: "48213590", service: "airport", direction: "from-airport", airport: "jfk", class: "suv", date: "2026-10-14", time: "07:30", legs: "1", fare_cents: "15379", tax_cents: "1845", tolls_cents: "1276", meet_cents: "2500", tip_percent: "15", tip_cents: "2307", seats_cents: "6000", infant_seats: "1", booster_seats: "2", dogs: "1 small 2000, 2 large 9000" };
  const r = receipt(meta, ON);
  assert.deepEqual(pairs(r.lines), [...LEG, ["Meet and greet", 2500], ["Child seats (3 x $20.00)", 6000], ...dogLines, ["Tip for your driver (15%)", 2307]]);
  assert.equal(r.value, 15379 + 2500 + 6000 + 11000);
  assert.equal(r.lines.reduce((sum, l) => sum + l.cents, 0), 40307);
  assert.deepEqual(pairs(receipt({ ...meta, dogs: "2 large 6000" }, ON).lines).slice(-2, -1), [["Large dog (2 x $30.00)", 6000]], "an old booking keeps the price per dog it was paid at");
  assert.deepEqual(pairs(receipt({ ...meta, dogs: "3 small 6000" }, ON).lines).slice(-2, -1), [["Small dog (3 x $20.00)", 6000]]);
  const none = { ...meta };
  delete none.dogs;
  assert.deepEqual(pairs(receipt({ ...none, child_seats: "3" }, ON).lines), [...LEG, ["Meet and greet", 2500], ["Child seats (3 x $20.00)", 6000], ["Tip for your driver (15%)", 2307]]);
  assert.equal(receipt({ ...none, child_seats: "3" }, ON).value, 23879);
  assert.deepEqual(pairs(receipt({ ...none, dogs: "lots of dogs" }, ON).lines).filter(([l]) => /dog/i.test(l)), []);
});

const BAGS = { large_bags: "4", medium_bags: "3", small_bags: "2" };
const FEW_BAGS = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };

await test("bags: BAG_SIZES is large, medium and small and MAX_BAGS is 14 in api/_rates.mjs, next to the pets, each size with its own form field read as a count, LUGGAGE_FITS holds the rows of the owner's luggage chart for each class, each row large, medium and small, BAG_INCHES the three sizes, and CLASSES states the first row", () => {
  assert.deepEqual([RATES.BAG_SIZES, RATES.MAX_BAGS], [["large", "medium", "small"], 14]);
  assert.deepEqual(readInput({ ...BASE, large_bags: " 03 ", small_bags: "" }).bags, { large: "3", medium: "", small: "" });
  assert.deepEqual(readInput({ ...BASE, bags: "3", large: "1", medium: "2" }).bags, { large: "", medium: "", small: "" });
  assert.deepEqual(readInput({ ...HOURLY, small_bags: "1" }).bags, { large: "", medium: "", small: "1" });
  assert.deepEqual(readInput({ ...HOURLY, medium_bags: " 05 " }).bags, { large: "", medium: "5", small: "" });
  assert.deepEqual(readInput({ ...BASE, ...BAGS, action: "options" }).bags, { large: "4", medium: "3", small: "2" });
  const row = (large, medium, small) => ({ large, medium, small });
  const SEDAN = [row(2, 0, 1), row(1, 1, 1), row(0, 2, 2), row(0, 0, 4)];
  const SUV = [row(3, 0, 2), row(2, 1, 2), row(2, 2, 0), row(1, 3, 1), row(0, 4, 2), row(0, 0, 6)];
  const VANS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
  assert.deepEqual(RATES.LUGGAGE_FITS, { suv: SUV, premium: SUV, vip: SUV, first: SEDAN, sedan: SEDAN, electric: SEDAN, sprinter: [row(10, 0, 2)], ...Object.fromEntries(VANS.map((k) => [k, FEW_BAGS[k] ? [row(FEW_BAGS[k], 0, 0)] : [row(10, 0, 2), row(0, 0, VEHICLES[k].seats)]])) });
  assert.deepEqual(Object.keys(RATES.LUGGAGE_FITS), [...Object.keys(CLASSES), ...VANS], "the Presidential and the Executive Luxury Sprinter also take one small bag per seat, the Jet Sprinter takes 3 bags and each Limo Sprinter 4");
  assert.ok(!("BAG_CAPACITY" in RATES), "the chart rows replace the old large and small counts");
  assert.deepEqual(RATES.BAG_INCHES, { large: [30, 20, 12], medium: [26, 18, 10], small: [22, 14, 9] });
  assert.deepEqual(Object.fromEntries(Object.entries(CLASSES).map(([k, c]) => [k, c.bags])), { suv: "3 large plus 2 small bags", premium: "3 large plus 2 small bags", vip: "3 large plus 2 small bags", first: "2 large plus 1 small bag", sedan: "2 large plus 1 small bag", electric: "2 large plus 1 small bag", sprinter: "10 large plus 2 small bags" });
});

await test("the bag limit: 0 to 14 bags of each size, on one way, round trip and hourly bookings and on options and quotes, and anything else is the bags error with its own message, checked on the server whatever the page sent", async () => {
  for (const name of ["large_bags", "medium_bags", "small_bags"]) {
    for (const bad of ["15", "99", "-1", "1.5", "x", "1e1", "0x1", "99999999999999999999999", "+1", "2 bags"]) await isError({ ...BASE, [name]: bad }, "bags");
    for (const ok of ["", "0", "00", " 7 ", "014", "14"]) assert.deepEqual((await run({ ...BASE, [name]: ok })).result, { kind: "price", reason: Number(ok) > 6 ? "too-many-bags" : "", hold: "" }, `${name} ${ok}: a valid count, and more than the Business SUV holds turns it off`);
    await isError({ ...BASE, ...ROUND_TRIP, [name]: "15" }, "bags");
    await isError({ ...HOURLY, [name]: "15" }, "bags");
    await isError({ ...BASE, action: "options", [name]: "15" }, "bags");
    await isError({ ...BASE, action: "quote", [name]: "15" }, "bags");
  }
  await isError({ ...BASE, small_dogs: "4", large_bags: "15" }, "dogs");
  assert.deepEqual(ERRORS.bags, { field: "bags", text: "Choose up to 14 suitcases of each size. For more bags, tell us in the notes." });
  assert.ok(ERRORS.bags.text.includes(`up to ${RATES.MAX_BAGS} suitcases of each size`));
});

await test("bags are free and add no price line, and a class is off with too-many-bags unless some row of its LUGGAGE_FITS takes the bags, a larger space taking a smaller bag but never the other way, one way, round trip and hourly, and bags are not passengers", async () => {
  const most = { large_bags: "14", medium_bags: "14", small_bags: "14" };
  const holds = (cls, large, medium, small) => RATES.LUGGAGE_FITS[cls === "sprinter" ? RATES.CLASS_DEFAULT_VEHICLE.sprinter : cls].some((r) => large <= r.large && large + medium <= r.large + r.medium && large + medium + small <= r.large + r.medium + r.small);
  for (const cls of Object.keys(CLASSES)) {
    const plain = await priced({ ...BASE, class: cls });
    const with_ = await priced({ ...BASE, class: cls, small_bags: "1" });
    assert.deepEqual([pairs(with_.lines), with_.total, with_.value], [pairs(plain.lines), plain.total, plain.value], cls);
    for (const bags of [BAGS, most]) {
      await isClass({ ...BASE, class: cls, ...bags }, holds(cls, +bags.large_bags, +bags.medium_bags, +bags.small_bags) ? "" : "too-many-bags");
      await isClass({ ...BASE, ...ROUND_TRIP, class: cls, ...bags }, holds(cls, +bags.large_bags, +bags.medium_bags, +bags.small_bags) ? "" : "too-many-bags");
    }
    const round = await priced({ ...BASE, ...ROUND_TRIP, class: cls, small_bags: "1" });
    assert.equal(round.total, (await priced({ ...BASE, ...ROUND_TRIP, class: cls })).total, cls);
  }
  const edges = {
    suv: [[3, 0, 2, true], [3, 0, 3, false], [2, 0, 3, true], [2, 1, 2, true], [2, 2, 0, true], [2, 2, 1, false], [1, 1, 3, true], [1, 3, 1, true], [0, 3, 3, true], [0, 4, 2, true], [0, 5, 0, false], [0, 0, 6, true], [0, 0, 7, false], [4, 0, 0, false], [3, 1, 0, false], [2, 3, 3, false]],
    premium: [[3, 0, 2, true], [3, 0, 3, false], [2, 2, 0, true], [1, 3, 1, true], [0, 4, 2, true], [0, 4, 3, false], [0, 0, 6, true], [0, 0, 7, false]],
    vip: [[3, 0, 2, true], [3, 0, 3, false], [2, 2, 0, true], [1, 3, 1, true], [0, 4, 2, true], [0, 4, 3, false], [0, 0, 6, true], [0, 0, 7, false]],
    first: [[2, 0, 1, true], [2, 0, 2, false], [1, 1, 1, true], [1, 1, 2, false], [0, 1, 3, true], [0, 2, 2, true], [0, 3, 0, false], [0, 0, 4, true], [0, 0, 5, false], [3, 0, 0, false], [1, 2, 0, false], [1, 0, 3, false], [0, 2, 3, false]],
    sedan: [[2, 0, 1, true], [2, 0, 2, false], [1, 1, 1, true], [1, 1, 2, false], [0, 1, 3, true], [0, 2, 2, true], [0, 3, 0, false], [0, 0, 4, true], [0, 0, 5, false], [3, 0, 0, false], [1, 2, 0, false], [1, 0, 3, false], [0, 2, 3, false]],
    electric: [[2, 0, 1, true], [1, 1, 1, true], [0, 2, 2, true], [0, 0, 4, true], [2, 1, 0, false], [0, 0, 5, false]],
    sprinter: [[10, 0, 2, true], [5, 5, 2, true], [11, 0, 0, false], [6, 5, 0, false], [0, 0, 12, true], [0, 0, 13, true], [0, 0, 14, true], [1, 0, 12, false], [0, 1, 12, false], [2, 3, 3, true]],
  };
  for (const [cls, list] of Object.entries(edges)) {
    for (const [large, medium, small, fit] of list) {
      assert.equal(holds(cls, large, medium, small), fit, `${cls} ${large} ${medium} ${small}`);
      await isClass({ ...BASE, class: cls, large_bags: String(large), medium_bags: String(medium), small_bags: String(small) }, fit ? "" : "too-many-bags");
      await isClass({ ...HOURLY, class: cls, hours: "4", ...(cls === "sprinter" && { vehicle: "sprinter-executive" }), large_bags: String(large), medium_bags: String(medium), small_bags: String(small) }, fit ? "" : "too-many-bags");
    }
  }
  for (const [vehicle, most] of Object.entries(FEW_BAGS)) {
    for (const [large, medium, small, fit] of [[most, 0, 0, true], [0, most, 0, true], [0, 0, most, true], [1, 1, most - 2, true], [most + 1, 0, 0, false], [0, most + 1, 0, false], [0, 0, most + 1, false], [most, 0, 1, false], [0, 0, VEHICLES[vehicle].seats, false]]) {
      const counts = { large_bags: String(large), medium_bags: String(medium), small_bags: String(small) };
      for (const trip of [{ ...BASE, sprinter: vehicle }, { ...BASE, ...ROUND_TRIP, sprinter: vehicle }, { ...HOURLY, hours: "4", vehicle }]) await isClass({ ...trip, class: "sprinter", ...counts }, fit ? "" : "too-many-bags");
    }
  }
  const owner = { ...BASE, passengers: "6", infant_seats: "1", large_bags: "2", medium_bags: "3", small_bags: "3" };
  const { trip: ownerTrip } = await run(owner);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => [cls, classTotal(ownerTrip, cls)]), [["suv", null], ["premium", null], ["vip", null], ["first", null], ["sedan", null], ["electric", null], ["sprinter", AIRPORT_TOTALS["sprinter-executive"].jfk + RATES.CHILD_SEAT_CENTS]], "the owner's 6 passengers with 2 large, 3 medium and 3 small bags fit only the Luxury Sprinter");
  await isClass({ ...owner, class: "suv" }, "too-many-bags");
  await isClass({ ...owner, class: "premium" }, "too-many-bags");
  await isClass({ ...owner, class: "vip" }, "too-many-bags");
  await isClass({ ...owner, class: "first" }, "seats");
  await isClass({ ...owner, class: "sprinter" }, "");
  const hourly = await priced({ ...HOURLY, small_bags: "1" });
  assert.equal(hourly.total, (await priced(HOURLY)).total);
  await isClass({ ...HOURLY, ...most }, "too-many-bags");
  assert.ok(!(await priced({ ...BASE, ...BAGS, class: "sprinter" })).lines.some((l) => /bag/i.test(l.label)));
  const { trip } = await run({ ...BASE, ...most });
  assert.deepEqual(Object.keys(CLASSES).map((cls) => classTotal(trip, cls)), Object.keys(CLASSES).map(() => null), "no car takes 42 bags");
  await isClass({ ...BASE, passengers: "4", class: "first", large_bags: "1" }, "seats");
  assert.deepEqual((await run({ ...BASE, passengers: "1", class: "first", large_bags: "2", small_bags: "1" })).result, { kind: "price", reason: "", hold: "" }, "bags are not passengers, so one rider can bring what First Class holds");
});

await test("bag counts and text: bagCounts reads each size as a whole number, bagText names the sizes chosen in the site's count style, and nothing when no bag is chosen", () => {
  assert.deepEqual(bagCounts({ bags: { large: "2", small: "" } }), { large: 2, medium: 0, small: 0 });
  assert.deepEqual(bagCounts({ bags: { large: "x", medium: "1", small: "3" } }), { large: 0, medium: 1, small: 3 });
  assert.deepEqual(bagCounts({}), { large: 0, medium: 0, small: 0 });
  assert.equal(bagText({ bags: { large: "4", small: "2" } }), "4 large suitcases and 2 small suitcases or hand carry");
  assert.equal(bagText({ bags: { large: "1", small: "1" } }), "1 large suitcase and 1 small suitcase or hand carry");
  assert.equal(bagText({ bags: { large: "4", medium: "3", small: "2" } }), "4 large suitcases, 3 medium suitcases and 2 small suitcases or hand carry");
  assert.equal(bagText({ bags: { large: "1", medium: "1", small: "1" } }), "1 large suitcase, 1 medium suitcase and 1 small suitcase or hand carry");
  assert.equal(bagText({ bags: { medium: "2" } }), "2 medium suitcases");
  assert.equal(bagText({ bags: { large: "0", small: "3" } }), "3 small suitcases or hand carry");
  assert.equal(bagText({ bags: { large: "1", small: "0" } }), "1 large suitcase");
  assert.equal(bagText({ bags: { large: "", small: "" } }), "");
  assert.deepEqual(LABELS.bagTypes, { large: "Large suitcase", medium: "Medium suitcase", small: "Small suitcase or hand carry" });
});

await test("bags ride in the passengers metadata value: the count first, then each size chosen, so the worst case adds no key, and bookingData reads the counts back and old bookings without bags read as before", () => {
  assert.equal(paxMeta({ passengers: "3", bags: { large: "2", small: "1" } }), "3, 2 large bags, 1 small bag");
  assert.equal(paxMeta({ passengers: "12", bags: { large: "1", small: "14" } }), "12, 1 large bag, 14 small bags");
  assert.equal(paxMeta({ passengers: "1", bags: { large: "", small: "3" } }), "1, 3 small bags");
  assert.equal(paxMeta({ passengers: "3", bags: { large: "2", medium: "1", small: "1" } }), "3, 2 large bags, 1 medium bag, 1 small bag");
  assert.equal(paxMeta({ passengers: "14", bags: { large: "14", medium: "14", small: "14" } }), "14, 14 large bags, 14 medium bags, 14 small bags");
  assert.equal(paxMeta({ passengers: "2", bags: { medium: "3" } }), "2, 3 medium bags");
  assert.equal(paxMeta({ passengers: "2", bags: { large: "0", small: "0" } }), "2");
  assert.equal(paxMeta({ passengers: "2" }), "2");
  const base = { ref: "48213590", class: "suv", date: "2026-10-14", time: "07:30" };
  assert.deepEqual(bookingData({ ...base, passengers: "3, 2 large bags, 1 small bag" }), { ...base, passengers: "3", large_bags: "2", small_bags: "1" });
  assert.deepEqual(bookingData({ ...base, passengers: "1, 3 small bags" }), { ...base, passengers: "1", small_bags: "3" });
  assert.deepEqual(bookingData({ ...base, passengers: "3, 2 large bags, 1 medium bag, 4 small bags" }), { ...base, passengers: "3", large_bags: "2", medium_bags: "1", small_bags: "4" });
  assert.deepEqual(bookingData({ ...base, passengers: "2, 3 medium bags" }), { ...base, passengers: "2", medium_bags: "3" });
  assert.deepEqual(bookingData({ ...base, passengers: "3" }), { ...base, passengers: "3" }, "an old booking without bags");
  assert.deepEqual(bookingData({ ...base, passengers: "3, many bags" }), { ...base, passengers: "3, many bags" }, "a value the site never writes is left as it is");
  assert.deepEqual(bookingData(base), base);
  assert.deepEqual(bookingData({ ...base, passengers: 3 }), { ...base, passengers: 3 });
});

await test("the receipt of a booking with bags is the receipt without them: bags add no line and no value, from new and old metadata", () => {
  const meta = { ref: "48213590", service: "airport", direction: "from-airport", airport: "jfk", class: "suv", date: "2026-10-14", time: "07:30", legs: "1", passengers: "2", fare_cents: "15379", tax_cents: "1845", tolls_cents: "1276", meet_cents: "2500", tip_percent: "15", tip_cents: "2307" };
  const old = receipt(meta, ON);
  const bagged = receipt({ ...meta, passengers: "2, 4 large bags, 3 medium bags, 2 small bags" }, ON);
  assert.deepEqual([pairs(bagged.lines), bagged.value, bagged.summary, bagged.notes], [pairs(old.lines), old.value, old.summary, old.notes]);
  assert.deepEqual(pairs(old.lines), [...LEG, ["Meet and greet", 2500], ["Tip for your driver (15%)", 2307]]);
});

await test("the reserve by email and WhatsApp messages and the dispatch quote path list each bag size with its count right after the passengers, only for the sizes chosen, and nothing when no bag is chosen", async () => {
  const { trip } = await run({ ...FROM_JFK, meet: "1", tip: "15", passengers: "3", infant_seats: "1", small_dogs: "1", ...BAGS });
  const price = priceTrip(trip);
  const text = composeMessage(trip, "48213590", price.total);
  assert.ok(text.includes("\nPassengers: 3\nLarge suitcase: 4\nMedium suitcase: 3\nSmall suitcase or hand carry: 2\nVehicle: Business SUV\nMeet and greet: Yes\nInfant seats: 1\nSmall dogs: 1\nTip: 15%\n"), text);
  const links = contactLinks(trip, "48213590", price.total);
  for (const href of [links.whatsapp, links.mailto]) assert.ok(decodeURIComponent(href).includes("\nPassengers: 3\nLarge suitcase: 4\nMedium suitcase: 3\nSmall suitcase or hand carry: 2\n"), href);
  assert.ok(!/suitcase/i.test(composeMessage((await run(FROM_JFK)).trip, "48213590", 18500)));
  const small = composeMessage((await run({ ...BASE, small_bags: "1" })).trip, "48213590");
  assert.ok(small.includes("\nPassengers: 2\nSmall suitcase or hand carry: 1\n") && !small.includes("Large suitcase") && !small.includes("Medium suitcase"), small);
  const medium = composeMessage((await run({ ...BASE, medium_bags: "2" })).trip, "48213590");
  assert.ok(medium.includes("\nPassengers: 2\nMedium suitcase: 2\nVehicle: ") && !/(Large|Small) suitcase/.test(medium), medium);
  for (const fields of [{ ...RIDE, to_text: "Niagara Falls, ON L2E 6T2", large_bags: "2" }, { ...HOURLY, hours: "13", large_bags: "2" }, { ...BASE, stop1_text: BROOKLYN, large_bags: "2" }]) {
    const out = await run(fields);
    assert.ok(["quote", "price"].includes(out.result.kind) && (out.result.reason || out.result.kind === "quote"), JSON.stringify(out.result));
    assert.ok(composeMessage(out.trip, "48213590").includes("\nPassengers: 2\nLarge suitcase: 2\n"), JSON.stringify(fields));
  }
});

await test("child seat limits per class: the Executive Sedan, Electric Class and First Class take 1 child seat, the Business SUV, Business Premium SUV and VIP First Class SUV seat 6 with up to 3 child seats, at least 1 adult, 2 child seats with only 1 adult and at most SEATS_BY_PASSENGERS for the passenger count, and the Sprinters keep one child seat per passenger", async () => {
  const { childReason } = await import("../api/_trip.mjs");
  assert.deepEqual(RATES.SEATS_BY_PASSENGERS, { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 0 });
  assert.deepEqual(RATES.CHILD_SEAT_LIMITS, { suv: { seats: 3, adults: 1, oneAdult: 2, byPassengers: RATES.SEATS_BY_PASSENGERS }, premium: { seats: 3, adults: 1, oneAdult: 2, byPassengers: RATES.SEATS_BY_PASSENGERS }, vip: { seats: 3, adults: 1, oneAdult: 2, byPassengers: RATES.SEATS_BY_PASSENGERS }, first: { seats: 1, adults: 1 }, sedan: { seats: 1, adults: 1 }, electric: { seats: 1, adults: 1 }, sprinter: { seats: 14, adults: 1 } });
  assert.deepEqual([CLASSES.suv.seats, CLASSES.premium.seats, CLASSES.vip.seats, CLASSES.first.seats, CLASSES.sedan.seats, CLASSES.electric.seats], [6, 6, 6, 3, 3, 3]);
  for (const cls of ["sedan", "electric", "first"]) {
    assert.equal((await priced({ ...BASE, class: cls, passengers: "2", infant_seats: "1" })).seatCount, 1, cls);
    assert.equal((await priced({ ...BASE, class: cls, passengers: "2", booster_seats: "1" })).seatCount, 1, cls);
    await isClass({ ...BASE, class: cls, passengers: "1", booster_seats: "1" }, "adult");
    await isClass({ ...HOURLY, class: cls, vehicle: cls, passengers: "1", infant_seats: "1" }, "adult");
    await isClass({ ...BASE, class: cls, passengers: "3", infant_seats: "1", booster_seats: "1" }, "child-seats");
    await isClass({ ...BASE, class: cls, passengers: "2", toddler_seats: "2" }, "child-seats");
    await isClass({ ...HOURLY, class: cls, vehicle: cls, passengers: "3", toddler_seats: "2" }, "child-seats");
    await isClass({ ...BASE, class: cls, passengers: "3", toddler_seats: "3" }, "child-seats");
    await isClass({ ...BASE, class: cls, passengers: "4", toddler_seats: "1" }, "seats");
  }
  for (const cls of ["suv", "premium", "vip"]) {
    assert.equal((await priced({ ...BASE, class: cls, passengers: "4", toddler_seats: "2" })).total, AIRPORT_TOTALS[cls].jfk + 4000, `${cls}: 2 adults and 2 children`);
    assert.equal((await priced({ ...BASE, class: cls, passengers: "4", infant_seats: "1", booster_seats: "1" })).seatCount, 2, cls);
    assert.equal((await priced({ ...BASE, class: cls, passengers: "5", toddler_seats: "1" })).seatCount, 1, `${cls}: 4 adults and 1 child seat`);
    assert.equal((await priced({ ...BASE, class: cls, passengers: "3", toddler_seats: "2" })).seatCount, 2, `${cls}: 1 adult and 2 child seats`);
    assert.equal((await priced({ ...BASE, class: cls, passengers: "2", booster_seats: "1" })).seatCount, 1, `${cls}: 1 adult and 1 child seat`);
    for (const [passengers, seats, reason] of [[4, 2, ""], [4, 3, "one-adult"], [5, 1, ""], [5, 2, ""], [5, 3, ""], [5, 4, "child-seats"], [6, 0, ""], [6, 1, "child-seats"], [6, 2, "child-seats"], [6, 3, "child-seats"]]) {
      await isClass({ ...BASE, class: cls, passengers: String(passengers), toddler_seats: String(seats) }, reason);
      await isClass({ ...HOURLY, class: cls, ...(cls === "suv" && { vehicle: "suv-denali" }), passengers: String(passengers), infant_seats: String(seats) }, reason);
    }
    assert.equal((await priced({ ...BASE, class: cls, passengers: "6" })).total, AIRPORT_TOTALS[cls].jfk, `${cls}: 6 passengers`);
    await isClass({ ...BASE, class: cls, passengers: "6", toddler_seats: "4" }, "child-seats");
    await isClass({ ...BASE, class: cls, passengers: "6", infant_seats: "2", booster_seats: "2" }, "child-seats");
    await isClass({ ...BASE, class: cls, passengers: "4", toddler_seats: "3" }, "one-adult");
    await isClass({ ...BASE, class: cls, passengers: "2", toddler_seats: "2" }, "adult");
    await isClass({ ...BASE, class: cls, passengers: "1", infant_seats: "1" }, "adult");
    await isClass({ ...BASE, class: cls, passengers: "3", infant_seats: "3" }, "adult");
    await isClass({ ...BASE, class: cls, passengers: "7" }, "seats");
    await isClass({ ...BASE, class: cls, passengers: "7", toddler_seats: "2" }, "seats");
  }
  await isClass({ ...HOURLY, class: "suv", vehicle: "suv-navigator", passengers: "4", booster_seats: "3" }, "one-adult");
  await isClass({ ...HOURLY, class: "premium", vehicle: "premium", passengers: "2", booster_seats: "2" }, "adult");
  await isClass({ ...BASE, class: "first", passengers: "3", infant_seats: "3" }, "child-seats");
  await isClass({ ...BASE, class: "sprinter", passengers: "3", infant_seats: "3" }, "adult");
  await isClass({ ...BASE, class: "sprinter", passengers: "2", toddler_seats: "2" }, "adult");
  await isClass({ ...BASE, class: "sprinter", passengers: "1", infant_seats: "1" }, "adult");
  await isClass({ ...BASE, class: "sprinter", passengers: "4", infant_seats: "3" }, "");
  assert.equal((await priced({ ...BASE, class: "sprinter", passengers: "14", infant_seats: "4", toddler_seats: "5", booster_seats: "4" })).seatCount, 13, "the Sprinters keep one child seat per passenger, with at least 1 adult");
  assert.equal((await priced({ ...BASE, class: "sprinter", passengers: "2", infant_seats: "1" })).seatCount, 1, "the Sprinters keep one child seat per passenger");
  for (const cls of Object.keys(CLASSES)) assert.equal(childReason({ passengers: "1", seats: { booster: "1" } }, cls), "adult", `${cls}: a party of children only needs an adult in every class`);
  await isError({ ...BASE, class: "sedan", passengers: "1", infant_seats: "2" }, "child_seats");
  const four = { passengers: "4", seats: { toddler: "3" } };
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason(four, cls)), ["one-adult", "one-adult", "one-adult", "child-seats", "child-seats", "child-seats", ""]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason({ passengers: "5", seats: { booster: "2" } }, cls)), ["", "", "", "child-seats", "child-seats", "child-seats", ""]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason({ passengers: "5", seats: { booster: "3" } }, cls)), ["", "", "", "child-seats", "child-seats", "child-seats", ""]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason({ passengers: "5", seats: { booster: "4" } }, cls)), ["child-seats", "child-seats", "child-seats", "child-seats", "child-seats", "child-seats", ""]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason({ passengers: "6", seats: { infant: "1" } }, cls)), ["child-seats", "child-seats", "child-seats", "", "", "", ""]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason({ passengers: "6", seats: {} }, cls)), ["", "", "", "", "", "", ""]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => childReason({ passengers: "3", seats: { infant: "1" } }, cls)), ["", "", "", "", "", "", ""]);
  assert.deepEqual(["child-seats", "adult", "one-adult"].map((r) => [REASONS[r].group, REASONS[r].text]), [
    ["phone", "An Executive Sedan, Electric Class or First Class takes 1 child seat, an SUV up to 3, none with 6 passengers. Choose another car or send the trip."],
    ["phone", "Every car needs at least 1 adult on board. Children count as passengers. Add an adult, or send us the trip."],
    ["phone", "With only 1 adult, an SUV takes up to 2 child seats. With 2 adults, choose 5 passengers. Otherwise choose another car, or send us the trip."],
  ]);
});

await test("2 adults and 3 children book 3 child seats in a Business SUV or Business Premium SUV, one way, on a round trip and by the hour, at 3 times the seat price of the book in use, the starting prices or a saved book with another seat price, 1 adult and 3 children get one-adult and 6 riders with 1 child seat get child-seats", async () => {
  const { FACTORY, withTables } = await import("../api/_book.mjs");
  const P = await import("../api/_prices.mjs");
  const saved = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "live-book-113.json"), "utf8")).book;
  const books = [[FACTORY, 2000, "Child seats (3 x $20.00)"], [P.tablesOf(P.fillBook({ ...saved, "extra.seat": 2500 })), 2500, "Child seats (3 x $25.00)"]];
  assert.equal(RATES.CHILD_SEAT_CENTS, 2000);
  for (const [table, seat, label] of books) {
    assert.equal(table.EXTRAS.seat, seat);
    await withTables(table, async () => {
      for (const cls of ["suv", "premium"]) {
        const hour = { ...HOURLY, class: cls, vehicle: cls === "suv" ? "suv-denali" : "premium" };
        for (const fields of [{ ...BASE, class: cls }, { ...BASE, ...ROUND_TRIP, class: cls }, hour]) {
          const rides = fields === hour || !fields.return ? 1 : 2;
          const shown = rides === 2 ? label.replace(")", ", both rides)") : label;
          const none = await priced({ ...fields, passengers: "5" });
          const three = await priced({ ...fields, passengers: "5", infant_seats: "1", toddler_seats: "1", booster_seats: "1" });
          assert.deepEqual([three.seatCount, three.seats, three.total - none.total, three.lines.filter((l) => l.label.startsWith("Child seats")).map((l) => [l.label, l.cents])], [3, 3 * seat * rides, 3 * seat * rides, [[shown, 3 * seat * rides]]], `${cls} ${fields.trip_type} ${fields.return ? "round trip" : ""}`);
          assert.equal((await priced({ ...fields, passengers: "5", toddler_seats: "3" })).total, three.total, `${cls}: 3 seats of one type cost the same`);
          await isClass({ ...fields, passengers: "4", infant_seats: "1", toddler_seats: "1", booster_seats: "1" }, "one-adult");
          await isClass({ ...fields, passengers: "4", toddler_seats: "3" }, "one-adult");
          await isClass({ ...fields, passengers: "6", infant_seats: "1" }, "child-seats");
          await isClass({ ...fields, passengers: "6", booster_seats: "1" }, "child-seats");
        }
      }
    });
  }
});

await test("a trip to Canada is priced in every class but Electric Class, which is too far at 491.3 miles to Toronto, the VIP First Class SUV at $4,383.33 with no Canada note, CANADA_SWAP_CLASSES carry the Canada note and the other classes none, and a trip with no Canadian end keeps every class with no note", async () => {
  assert.ok(!("CANADA_CLASSES" in RATES), "no class is kept off Canada trips");
  await withMock(async () => {
    const toronto = { ...BASE, from_text: MANHATTAN, to_text: "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9", to_id: "" };
    for (const cls of Object.keys(CLASSES)) {
      const { result, trip } = await run({ ...toronto, class: cls });
      const reason = cls === "electric" ? "electric-range" : "";
      if (FLAT(cls)) assert.equal(classTotal(trip, cls), 438333);
      assert.deepEqual([result, classReason(trip, cls), canadaNote(trip, cls)], [{ kind: "price", reason, hold: "" }, reason, RATES.CANADA_SWAP_CLASSES.includes(cls) ? CANADA_SWAP : ""], cls);
      assert.equal(canadaNote((await run({ ...RIDE, class: cls })).trip, cls), "", `${cls}: no note on a US trip`);
    }
    for (const cls of Object.keys(CLASSES)) assert.deepEqual((await run({ ...RIDE, class: cls })).result, { kind: "price", reason: "", hold: "" }, cls);
  });
});

await test("the handler refuses a pay post whose discount code is not valid with the code field before Stripe, and ignores the code with DISCOUNT_CODES off", async () => {
  const { POST } = await import("../api/book.mjs");
  const keep = { DISCOUNT_CODES: process.env.DISCOUNT_CODES, BOOK_MOCK: process.env.BOOK_MOCK, PAYMENTS_ENABLED: process.env.PAYMENTS_ENABLED };
  const at = new Date(realNow() + 5 * 86400000).toISOString().slice(0, 10);
  const fields = { ...BASE, date: at, time: "12:00", name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100", code: "x-1", tip: "0" };
  const post = () => POST(new Request("http://127.0.0.1/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "http://127.0.0.1" }, body: JSON.stringify(fields) }));
  try {
    Object.assign(process.env, { DISCOUNT_CODES: "on", BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
    const res = await post();
    const body = await res.json();
    assert.deepEqual([res.status, body], [422, { kind: "invalid", code: "code", field: "code", reason: "invalid", text: ERRORS.code.text }]);
    seenErrors.add(body.code);
    delete process.env.DISCOUNT_CODES;
    const off = await post();
    assert.equal((await off.json()).kind, "pay");
  } finally {
    for (const [name, value] of Object.entries(keep)) if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

await test("with a longer shortest booking for cars, a car by the hour below it has the min-hours reason and at it the price, and a Sprinter keeps its own error", async () => {
  const { FACTORY, withTables } = await import("../api/_book.mjs");
  const table = structuredClone(FACTORY);
  for (const key of Object.keys(table.VEHICLES)) if (table.VEHICLES[key].cls !== "sprinter") table.VEHICLES[key].minHours = 4;
  await withTables(table, async () => {
    for (const cls of ["sedan", "suv", "premium", "electric", "first"]) {
      await isClass({ ...HOURLY, class: cls }, "min-hours");
      await isClass({ ...HOURLY, class: cls, hours: "4" }, "");
    }
    await isError({ ...HOURLY, class: "sprinter", sprinter: "sprinter-executive" }, "sprinter-hours");
  });
});

const AREA = {
  chicago: "233 S Wacker Dr, Chicago, IL 60606",
  atlanta: "225 Baker St NW, Atlanta, GA 30313",
  washington: "1600 Pennsylvania Ave NW, Washington, DC 20500",
  raleigh: "Raleigh, NC",
  losAngeles: "2800 E Observatory Rd, Los Angeles, CA 90027",
  philadelphia: "1500 Market St, Philadelphia, PA 19102",
  logan: "Boston Logan International Airport, East Boston, MA 02128",
  faneuil: "Faneuil Hall, Boston, MA",
  barHarbor: "Bar Harbor, ME 04609",
};
const northOf = (miles) => ({ lat: Math.round((RATES.MIDTOWN.lat + (miles / 3958.8) * (180 / Math.PI)) * 1e5) / 1e5, lng: RATES.MIDTOWN.lng });
const spotTicket = (id, label, region, zip, at, zone = "outside") => signTicket(id, zone, label, NOW, 0, region, zip, at);

await test("service area: SERVICE_MILES is 120 miles in a straight line of Midtown Manhattan at 40.7549, -73.9840, Philadelphia, Montauk and the Hamptons are inside it, and Boston, Washington and Chicago are past it", () => {
  assert.deepEqual([RATES.SERVICE_MILES, RATES.MIDTOWN], [120, { lat: 40.7549, lng: -73.984 }]);
  assert.equal(midtownMiles(RATES.MIDTOWN), 0);
  const miles = (lat, lng) => Math.round(midtownMiles({ lat, lng }) * 10) / 10;
  assert.deepEqual([miles(39.952584, -75.165953), miles(41.035144, -71.944656), miles(40.940842, -72.247223), miles(39.3643, -74.4229)], [83.3, 108.3, 91.7, 98.8]);
  assert.deepEqual([miles(42.3585, -71.0618), miles(38.897676, -77.036529), miles(41.878876, -87.635915)], [187.3, 206.6, 711.9]);
  assert.deepEqual([miles(northOf(119.9).lat, -73.984), miles(northOf(120.1).lat, -73.984)], [119.9, 120.1]);
});

await test("service area: a one way trip, a round trip and a trip with a stop whose pickup and drop-off are both past 120 miles of Midtown get the outside-area request, typed or picked, with no route ticket, and REASONS has its plain text", async () => {
  assert.deepEqual(REASONS["outside-area"], { group: "price", text: "For this trip, we'll send you a price." });
  await withMock(async () => {
    const far = [
      { ...BASE, from_text: AREA.chicago, to_text: AREA.atlanta, to_id: "" },
      { ...BASE, from_text: AREA.losAngeles, to_text: AREA.chicago, to_id: "", class: "sprinter", sprinter: "sprinter-jet" },
      { ...BASE, from_text: AREA.washington, to_text: AREA.raleigh, to_id: "", ...ROUND_TRIP },
      { ...BASE, from_text: AREA.washington, stop1_text: AREA.chicago, to_text: AREA.atlanta, to_id: "" },
      { ...BASE, from_text: AREA.faneuil, from_ticket: spotTicket("mock-faneuil", AREA.faneuil, "MA", "02109", { lat: 42.360083, lng: -71.05888 }), to_text: AREA.logan, to_id: "" },
      { ...BASE, from_text: AREA.faneuil, from_ticket: spotTicket("mock-faneuil", AREA.faneuil, "MA", "02109", { lat: 42.360083, lng: -71.05888 }), to_text: AREA.barHarbor, to_ticket: spotTicket("ChIJbarharbor", AREA.barHarbor, "ME", "04609", { lat: 44.3876, lng: -68.2043 }), to_id: "" },
    ];
    for (const fields of far) {
      for (const cls of ["suv", "sedan", "first", "electric", "sprinter"]) {
        const { trip, result } = await run({ ...fields, class: cls, ...(cls === "sprinter" && { sprinter: fields.sprinter || "sprinter-executive" }) });
        assert.deepEqual(result, { kind: "quote", reason: "outside-area", field: "" }, `${cls} ${JSON.stringify(fields)}`);
        assert.equal(trip.route, "", JSON.stringify(fields));
        assert.ok(trip.legs.length > 0 && trip.legs.every((item) => item.reason === "outside-area"), `${cls} ${JSON.stringify(fields)}`);
      }
    }
    const picked = await run(far.at(-1));
    assert.ok(picked.trip.legs.every((item) => !item.ride), "two picked ends past the 120 miles need no route lookup");
    const twice = await run(far[0]);
    assert.deepEqual([twice.result.reason, twice.trip.route], ["outside-area", ""], "the same far trip again on this server still gets the request");
  });
});

await test("service area: a trip with one end inside the 120 miles is priced as before in every class, the VIP First Class SUV on its own card, Manhattan to Chicago, Chicago to Manhattan, Philadelphia to Washington, Boston to Philadelphia and a picked Boston to JFK", async () => {
  await withMock(async () => {
    const near = [
      { ...BASE, to_text: AREA.chicago, to_id: "" },
      { ...BASE, from_text: AREA.chicago, to_text: MANHATTAN, to_id: "" },
      { ...BASE, from_text: AREA.philadelphia, to_text: AREA.washington, to_id: "" },
      { ...BASE, from_text: "1 Beacon St, Boston, MA 02108", to_text: AREA.philadelphia, to_id: "", ...ROUND_TRIP },
      { ...BASE, from_text: AREA.faneuil, from_ticket: spotTicket("mock-faneuil", AREA.faneuil, "MA", "02109", { lat: 42.360083, lng: -71.05888 }) },
    ];
    for (const fields of near) {
      const { trip, result } = await run(fields);
      assert.deepEqual(result, { kind: "price", reason: "", hold: "" }, JSON.stringify(fields));
      assert.ok(DRIVEN.filter((cls) => cls !== "electric").every((cls) => Number.isInteger(classTotal(trip, cls))), JSON.stringify(fields));
      assert.deepEqual([classTotal(trip, "vip"), classReason(trip, "vip")], [vipWant(trip), ""], JSON.stringify(fields));
    }
  });
});

await test("service area: an hourly pickup past 120 miles of Midtown gets the outside-hourly request, picked with its spot, an older ticket with no spot looked up once, or a typed airport, 119.9 miles north is priced at the hourly rate and 120.1 miles north is not, and Philadelphia is priced", async () => {
  await withMock(async () => {
    await isQuote({ ...NEAR_HOUR, from_text: AREA.faneuil, from_ticket: spotTicket("mock-faneuil", AREA.faneuil, "MA", "02109", { lat: 42.360083, lng: -71.05888 }) }, "outside-hourly");
    await isQuote({ ...NEAR_HOUR, from_text: AREA.faneuil, from_ticket: pickTicket("mock-faneuil", AREA.faneuil, "MA") }, "outside-hourly");
    await isQuote({ ...NEAR_HOUR, from_text: AREA.logan }, "outside-hourly");
    await isQuote({ ...SUV_HOUR, from_text: AREA.logan, class: "sprinter", sprinter: "sprinter-jet", passengers: "8" }, "outside-hourly");
    const label = "1 Main Street, Somewhere, NY";
    const inside = await priced({ ...SUV_HOUR, from_text: label, from_ticket: spotTicket("ChIJsomewhere", label, "NY", "", northOf(119.9)) });
    assert.deepEqual([inside.fare, inside.fee, inside.total], [SUV_FARE, SUV_FEE, SUV_FARE + SUV_FEE]);
    await isQuote({ ...SUV_HOUR, from_text: label, from_ticket: spotTicket("ChIJsomewhere", label, "NY", "", northOf(120.1)) }, "outside-hourly");
    const philadelphia = await priced({ ...SUV_HOUR, from_text: AREA.philadelphia, from_ticket: spotTicket("ChIJphiladelphia", AREA.philadelphia, "PA", "19102", { lat: 39.952584, lng: -75.165953 }) });
    assert.deepEqual([philadelphia.fare, philadelphia.fee], [SUV_FARE, SUV_FEE]);
    const typed = await priced({ ...SUV_HOUR, from_text: "Philadelphia International Airport, Philadelphia, PA 19153" });
    assert.deepEqual([typed.fare, typed.fee], [SUV_FARE, SUV_FEE]);
  });
});

await test("an own return route asks for the street address of a return pickup or a return drop-off that is an area, a return the website can't price online gives return-quote beside a priced ride out, and an unplaced return end is named by its own field", async () => {
  const back = { trip_type: "return", return_date: "2026-10-18", return_time: "18:00" };
  await isQuote({ ...FROM_JFK, ...back, return_from_text: "Brooklyn" }, "return-pickup");
  await withMock(() => isQuote({ ...FROM_JFK, ...back, return_from_text: MANHATTAN, return_to_text: "Brooklyn" }, "return-dropoff"));
  await isQuote({ ...FROM_JFK, ...back, return_from_text: "Hoboken, NJ" }, "return-quote");
  await isQuote({ ...FROM_JFK, ...back, return_from_text: BROOKLYN, return_to_text: "40-15 Main St, Flushing, NY 11354" }, "return-quote");
  await isQuote({ ...FROM_JFK, ...back, return_from_text: "Nowhere Plaza Hotel" }, "unplaced", "return_from_text");
  await isQuote({ ...FROM_JFK, ...back, return_to_text: "Nowhere Plaza Hotel" }, "unplaced", "return_to_text");
  await isQuote({ ...FROM_JFK, to_text: "Nowhere Plaza Hotel", ...back, return_from_text: BROOKLYN }, "unplaced", "to_text");
  const reversed = await run({ ...FROM_JFK, ...back, return_from_text: MANHATTAN, return_to_text: FROM_JFK.from_text, return_to_id: FROM_JFK.from_id });
  assert.deepEqual([reversed.trip.return_own, reversed.result], [false, { kind: "price", reason: "", hold: "" }]);
  assert.deepEqual(reversed.price.legs, (await run({ ...FROM_JFK, return: "1", return_date: "2026-10-18", return_time: "18:00" })).price.legs);
});

await test("every ERRORS code and every REASONS key has a case", () => {
  assert.deepEqual([...seenErrors].sort(), Object.keys(ERRORS).sort());
  assert.deepEqual([...seenReasons].sort(), Object.keys(REASONS).sort());
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll book-pricing tests passed");
process.exit(0);
