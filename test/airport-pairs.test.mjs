import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, priceRide, floorPrice, fixPrice, tollsIn, fixedTrip, feeOf, nycToUtc, receipt, classReason, RATE_KEYS, DRIVEN_KEYS } from "../api/_trip.mjs";
import { sessionParams, metadataFor } from "../api/_stripe.mjs";
import { AIRPORT_PAIRS, AIRPORT_TOTALS, CLASSES, VEHICLES, STOP_FEE_CENTS, ALL_IN_RATES, NY_NJ_CENTS, TRUE_NORTH_LESS_CENTS, TRUE_NORTH_CAPS } from "../api/_rates.mjs";
import { NOTES, POLICY, CHECKOUT } from "../api/_copy.mjs";
import { localById } from "../api/_places.mjs";
import { routeKey, signRoute } from "../api/_ticket.mjs";
import { POST } from "../api/book.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-11-29T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const SITE = "https://www.nycluxride.com";
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const FIXED = { sedan: 22400, suv: 25000, premium: 29000, first: 38700, electric: 28600, "sprinter-executive": 44300, "sprinter-luxury-jet": 54000, "sprinter-limo-10": 54000, "sprinter-presidential": 61300, "sprinter-limo": 66200, "sprinter-white-limo": 68600 };
const CARS = DRIVEN_KEYS.map((key) => {
  const cls = VEHICLES[key] && VEHICLES[key].cls === "sprinter" ? "sprinter" : key;
  return { key, cls, vehicle: cls === "sprinter" ? key : "" };
});
const VIP = { key: "vip", cls: "vip", vehicle: "" };
const RIDES = [
  { tenths: 162, minutes: 24, tolls: 0 },
  { tenths: 171, minutes: 29, tolls: 1479 },
  { tenths: 264, minutes: 118, tolls: 2479 },
  { tenths: 318, minutes: 165, tolls: 3821 },
  { tenths: 296, minutes: 140 },
];
const AFTER_TOLLS = /tolls[^.]*charged|charged[^.]*tolls/i;
const ALL_IN = (key) => Object.hasOwn(ALL_IN_RATES, key);
const allInTotal = (key, tenths, nj) => {
  const rate = ALL_IN_RATES[key];
  const at = Math.max(tenths, 20);
  return rate.start + Math.round((rate.near * (Math.min(at, 400) - 20) + rate.far * Math.max(at - 400, 0)) / 10) + (nj ? NY_NJ_CENTS : 0);
};
const DATES = ["2026-12-09", "2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"];
const held = (pair, key, total) => (ALL_IN(key) ? Math.min(total, TRUE_NORTH_CAPS[pair].totals[key] - TRUE_NORTH_LESS_CENTS) : total);
const fixedOf = (key) => held("ewr-jfk", key, FIXED[key]);

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 10).join("\n       ")}`);
  }
}

const withEnv = async (env, fn) => {
  const keep = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
};
const stripeSum = (params) => {
  let sum = 0;
  for (let i = 0; params.has(`line_items[${i}][price_data][unit_amount]`); i++) sum += Number(params.get(`line_items[${i}][price_data][unit_amount]`)) * Number(params.get(`line_items[${i}][quantity]`));
  return sum;
};
const end = (id) => ({ text: localById(id).label, zone: localById(id).zone, place: id, id, region: id === "ewr" ? "NJ" : "8081" });
const leg = (from, to, ride, extra = {}) => ({ from, to, airport: from, direction: "", back: false, reason: "", salesTax: { area: "", percent: "0" }, ride, ...extra });
const pairTrip = (car, from, to, ride, extra = {}) => ({ trip_type: "one", class: car.cls, vehicle: car.vehicle, tip: 0, passengers: "2", date: "2026-12-09", time: "17:30", ends: { from: end(from), stop1: null, stop2: null, to: end(to) }, legs: [leg(from, to, ride)], ...extra });
const wp = (id) => ({ address: localById(id).addr });
const fields = (from, to, time, extra = {}) => ({ trip_type: "one", from_text: localById(from).label, from_id: from, to_text: localById(to).label, to_id: to, date: "2026-12-09", time, passengers: "2", class: "suv", tip: "0", action: "pay", ...extra });
const routeOf = (rides) => signRoute(rides.map(([from, to, date, time, tenths, minutes, tolls]) => [routeKey(wp(from), wp(to), nycToUtc(date, time).toISOString()), tenths, minutes, ...(Number.isInteger(tolls) ? [tolls] : [])]), NOW);
const resolved = async (input) => {
  const trip = await resolveTrip(readInput(input), { now: NOW });
  assert.deepEqual(checkTrip(trip, NOW, ON), { kind: "price", reason: "", hold: "" }, JSON.stringify(input));
  return trip;
};

await test("AIRPORT_PAIRS in api/_rates.mjs fixes Newark to JFK in every class but the VIP First Class SUV: the owner's Business SUV $250.00 and Business Premium SUV $290.00, the Executive Sedan $224.00 and First Class $387.00 at True North's printed Newark Terminal B to JFK Terminal 4 price minus $10, Electric Class and the Sprinters as before, so the classes keep their order", () => {
  assert.deepEqual([FIXED.sedan, FIXED.first], [23400 - 1000, 39700 - 1000]);
  assert.deepEqual(Object.keys(AIRPORT_PAIRS), ["ewr-jfk"]);
  assert.deepEqual(AIRPORT_PAIRS["ewr-jfk"], FIXED);
  assert.deepEqual(Object.keys(AIRPORT_PAIRS["ewr-jfk"]).sort(), [...DRIVEN_KEYS].sort());
  assert.deepEqual(RATE_KEYS.filter((key) => !Object.hasOwn(AIRPORT_PAIRS["ewr-jfk"], key)), ["vip"]);
  const order = ["sedan", "suv", "electric", "premium", "first"];
  for (let i = 1; i < order.length; i++) assert.ok(FIXED[order[i]] > FIXED[order[i - 1]], order[i]);
  const sprinters = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
  for (const a of sprinters) for (const b of sprinters) assert.equal(Math.sign(FIXED[a] - FIXED[b]), Math.sign(VEHICLES[a].hourly - VEHICLES[b].hourly), `${a} ${b}`);
});

await test("fixPrice keeps the tolls, puts the 12% service fee on the fare and gives the fee any odd cent, so fare + fee + tolls is the fixed total exactly", () => {
  for (const total of Object.values(FIXED)) {
    for (const tolls of [0, 1, 1479, 2479, 3821]) {
      const price = fixPrice({ fare: 1, fee: 0, tolls, total: 1 + tolls }, total);
      assert.equal(price.total, total);
      assert.equal(price.fare + price.fee + price.tolls, total);
      assert.equal(price.tolls, tolls);
      assert.ok(price.fee - feeOf(price.fare) >= 0 && price.fee - feeOf(price.fare) <= 1, `${total} ${tolls} ${JSON.stringify(price)}`);
      assert.ok(price.fare + 1 + feeOf(price.fare + 1) + tolls > total, `${total} ${tolls}: the highest fare`);
    }
  }
});

await test("Newark to JFK and JFK to Newark with no stop land on the fixed total in every class but the VIP First Class SUV, which asks for a price, and in every Sprinter, held at True North's lower Newark and JFK price minus $10 in the four all-in classes (the Executive Sedan $218.54 and First Class $377.36, the owner's Business SUV $250.00 and Business Premium SUV $290.00 under it), for short night rides and long rush-hour rides, whatever the miles, minutes or tolls, with the tolls in the total and a note that says tolls are included", () => {
  for (const car of CARS) {
    for (const ride of RIDES) {
      for (const [from, to] of [["ewr", "jfk"], ["jfk", "ewr"]]) {
        for (const [date, time] of DATES.flatMap((date) => [[date, "02:00"], [date, "17:30"]])) {
          const trip = pairTrip(car, from, to, ride, { date, time });
          const price = priceTrip(trip, ON);
          const tolls = ALL_IN(car.key) ? 0 : ride.tolls || 0;
          const label = `${car.key} ${from} ${to} ${date} ${time} ${JSON.stringify(ride)}`;
          const fixed = fixedOf(car.key);
          assert.deepEqual([price.total, price.fare + price.fee + price.tolls, price.tolls, price.estimate, price.service], [fixed, fixed, tolls, tolls, "distance"], label);
          assert.ok(price.fee - feeOf(price.fare) >= 0 && price.fee - feeOf(price.fare) <= 1, label);
          assert.equal(price.lines.reduce((sum, l) => sum + l.cents, 0), fixed, label);
          assert.deepEqual([tollsIn(trip), fixedTrip(trip)], [true, true], label);
          assert.deepEqual(price.notes, [NOTES.flatTolled, POLICY.later.airport], label);
          assert.ok(price.notes.every((note) => !AFTER_TOLLS.test(note)), label);
        }
      }
    }
  }
  for (const ride of RIDES) for (const [from, to] of [["ewr", "jfk"], ["jfk", "ewr"]]) for (const date of DATES) assert.equal(classReason(pairTrip(VIP, from, to, ride, { date }), "vip"), "no-airport", `vip ${from} ${to} ${date}`);
  assert.deepEqual(["sedan", "suv", "premium", "first"].map(fixedOf), [21854, 25000, 29000, 37736]);
  const far = RIDES[3];
  assert.ok(priceRide("suv", far, ["ewr", "jfk"]).total > FIXED.suv, "a long rush-hour ride would cost more by distance");
  assert.ok(priceRide("suv", RIDES[0], ["ewr", "jfk"]).total < FIXED.suv, "a short night ride would cost less by distance");
});

await test("a round trip between Newark and JFK charges each leg the same fixed total whatever the return date, December 10, 23 and 31 and June 2027 included, with each leg's tolls inside it", () => {
  for (const car of CARS) {
    for (const [out, back, date] of [[RIDES[0], RIDES[3], "2026-12-12"], [RIDES[2], RIDES[4], "2026-12-10"], [RIDES[1], RIDES[1], "2026-12-23"], [RIDES[3], RIDES[0], "2026-12-31"], [RIDES[4], RIDES[2], "2027-06-01"]]) {
      const trip = { ...pairTrip(car, "ewr", "jfk", out), return: true, return_date: date, return_time: "18:00" };
      trip.legs.push(leg("jfk", "ewr", back, { airport: "jfk", back: true }));
      const price = priceTrip(trip, ON);
      const label = `${car.key} ${JSON.stringify([out, back])} back on ${date}`;
      assert.deepEqual(price.legs.map((l) => l.total), [fixedOf(car.key), fixedOf(car.key)], label);
      const tolls = (ride) => (ALL_IN(car.key) ? 0 : ride.tolls || 0);
      assert.deepEqual(price.legs.map((l) => l.tolls), [tolls(out), tolls(back)], label);
      assert.deepEqual([price.total, price.tolls], [2 * fixedOf(car.key), tolls(out) + tolls(back)], label);
      assert.deepEqual(price.notes, [NOTES.flatTolled, POLICY.later.airport], label);
    }
  }
  const round = { ...pairTrip(VIP, "ewr", "jfk", RIDES[0]), return: true, return_date: "2026-12-12", return_time: "18:00" };
  round.legs.push(leg("jfk", "ewr", RIDES[3], { airport: "jfk", back: true }));
  assert.equal(classReason(round, "vip"), "no-airport");
});

await test("a trip with a stop is not a fixed-price trip: Newark to JFK by way of Manhattan is priced by distance, the four True North classes at their all-in price for the whole route plus the stop fee with tolls inside, the others by distance and time with the Newark floor, one way and round trip, and the note keeps tolls after the ride when they are not known outside the all-in classes", () => {
  const ride = RIDES[3];
  for (const car of CARS) {
    const trip = pairTrip(car, "ewr", "jfk", ride, { legs: [leg("ewr", "jfk", ride, { stops: 1, via: ["manhattan"] })] });
    trip.ends.stop1 = { text: MANHATTAN, zone: "manhattan", place: "", id: "", region: "8081" };
    const expected = ALL_IN(car.key) ? allInTotal(car.key, ride.tenths, true) + STOP_FEE_CENTS : floorPrice(priceRide(car.key, ride, ["ewr", "manhattan", "jfk"]), Math.max(AIRPORT_TOTALS[car.key].ewr, AIRPORT_TOTALS[car.key].jfk)).total;
    const price = priceTrip(trip, ON);
    assert.equal(fixedTrip(trip), ALL_IN(car.key), car.key);
    assert.equal(price.total, expected, car.key);
    assert.ok(price.total > FIXED[car.key], car.key);
    if (ALL_IN(car.key)) assert.deepEqual([price.stops, price.tolls, price.notes], [STOP_FEE_CENTS, 0, [NOTES.flatTolled, POLICY.later.airport]], car.key);
    else assert.notDeepEqual(price.notes, [NOTES.flatTolled, POLICY.later.waiting], car.key);
    for (const date of ["2026-12-12", ...DATES]) {
      const round = { ...trip, return: true, return_date: date, return_time: "18:00", legs: [...trip.legs, leg("jfk", "ewr", ride, { airport: "jfk", back: true })] };
      const both = priceTrip(round, ON);
      assert.equal(fixedTrip(round), ALL_IN(car.key), car.key);
      if (ALL_IN(car.key)) assert.deepEqual(both.legs.map((l) => l.total), [expected - STOP_FEE_CENTS, allInTotal(car.key, ride.tenths, true)], `${car.key} back on ${date}: the return of a trip with a stop is not fixed either, it is all-in at its own miles`);
      else assert.ok(both.legs.every((l) => l.total > FIXED[car.key]), `${car.key} back on ${date}: the return of a trip with a stop is not fixed either`);
    }
  }
  const stopped = pairTrip(VIP, "ewr", "jfk", ride, { legs: [leg("ewr", "jfk", ride, { stops: 1, via: ["manhattan"] })] });
  stopped.ends.stop1 = { text: MANHATTAN, zone: "manhattan", place: "", id: "", region: "8081" };
  assert.equal(classReason(stopped, "vip"), "no-airport");
  const unknown = pairTrip(CARS.find((car) => car.key === "electric"), "ewr", "jfk", RIDES[4], { legs: [leg("ewr", "jfk", RIDES[4], { stops: 1, via: ["manhattan"] })] });
  unknown.ends.stop1 = { text: MANHATTAN, zone: "manhattan", place: "", id: "", region: "8081" };
  assert.deepEqual([tollsIn(unknown), priceTrip(unknown, ON).notes], [false, [POLICY.later.outside]]);
});

await test("other trips between airports are priced by distance: JFK to LaGuardia, Newark to LaGuardia and Newark to Teterboro at the all-in price in the four True North classes, with the $20 New York to New Jersey amount on Newark to LaGuardia, JFK to LaGuardia and Newark to LaGuardia held at True North's lower printed price minus $10 within the cap's mileage limit, and with the flat floor in the others, as before", () => {
  for (const ride of [RIDES[1], RIDES[3]]) {
    for (const [from, to] of [["jfk", "lga"], ["ewr", "lga"], ["ewr", "teb"]]) {
      for (const car of CARS) {
        const trip = pairTrip(car, from, to, ride);
        const capped = to === "lga" && ride.tenths <= TRUE_NORTH_CAPS[`${from}-${to}`].miles * 10;
        const expected = ALL_IN(car.key) ? (capped ? (total) => held(`${from}-${to}`, car.key, total) : (total) => total)(allInTotal(car.key, ride.tenths, from === "ewr" && to === "lga")) : floorPrice(priceRide(car.key, ride, [from, to]), Math.max(AIRPORT_TOTALS[car.key][from], AIRPORT_TOTALS[car.key][to])).total;
        assert.equal(priceTrip(trip, ON).total, expected, `${from} ${to} ${car.key} ${ride.tenths}`);
        assert.equal(fixedTrip(trip), ALL_IN(car.key), `${from} ${to} ${car.key}`);
      }
      assert.equal(classReason(pairTrip(VIP, from, to, ride), "vip"), "no-airport", `${from} ${to} vip`);
    }
  }
  assert.deepEqual([TRUE_NORTH_CAPS["jfk-lga"].miles, TRUE_NORTH_CAPS["ewr-lga"].miles], [27, 47], "JFK to LaGuardia at 31.8 miles is past its 27 mile limit, Newark to LaGuardia inside its 47");
});

await test("booked through the route: Newark to JFK Terminal 4 at 2 AM and JFK to Newark at 5:30 PM, with different miles, minutes and tolls, one way and round trip, give every class card the fixed total but the VIP First Class SUV, which asks for a price, and the Stripe lines and metadata[total_cents] equal the total, with tolls included in the checkout text", async () => {
  await withEnv({ GOOGLE_MOCK: "true" }, async () => {
    const cases = [
      [fields("ewr", "jfk-t4", "02:00"), [["ewr", "jfk-t4", "2026-12-09", "02:00", 158, 23, 0]]],
      [fields("jfk-t4", "ewr", "17:30"), [["jfk-t4", "ewr", "2026-12-09", "17:30", 287, 132, 2479]]],
      [fields("ewr", "jfk", "17:30", { return: "1", return_date: "2026-12-12", return_time: "02:00" }), [["ewr", "jfk", "2026-12-09", "17:30", 312, 161, 3821], ["jfk", "ewr", "2026-12-12", "02:00", 160, 25, 1479]]],
      [fields("ewr", "jfk", "17:30", { return: "1", return_date: "2026-12-23", return_time: "02:00" }), [["ewr", "jfk", "2026-12-09", "17:30", 312, 161, 3821], ["jfk", "ewr", "2026-12-23", "02:00", 160, 25, 1479]]],
      [fields("jfk-t4", "ewr", "17:30", { date: "2026-12-31" }), [["jfk-t4", "ewr", "2026-12-31", "17:30", 287, 132, 2479]]],
      [fields("ewr", "jfk-t4", "02:00", { date: "2027-06-01" }), [["ewr", "jfk-t4", "2027-06-01", "02:00", 158, 23, 0]]],
    ];
    for (const [input, rides] of cases) {
      const trip = await resolved({ ...input, route: routeOf(rides) });
      assert.deepEqual(trip.legs.map((l) => [l.ride.tenths, l.ride.minutes, l.ride.tolls]), rides.map((r) => r.slice(4)), JSON.stringify(input));
      for (const car of CARS) {
        const priced = { ...trip, class: car.cls, vehicle: car.vehicle };
        const price = priceTrip(priced, ON);
        const label = `${car.key} ${JSON.stringify(input)}`;
        assert.equal(price.total, rides.length * fixedOf(car.key), label);
        assert.equal(price.tolls, ALL_IN(car.key) ? 0 : rides.reduce((sum, r) => sum + r[6], 0), label);
        const params = sessionParams(priced, price, "48213590", ON, NOW, SITE);
        assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), Number(params.get("metadata[tolls_cents]"))], [price.total, price.total, price.tolls], label);
        assert.equal(params.get("custom_text[submit][message]").startsWith(CHECKOUT.submitAirportTolled), true, label);
        assert.ok(!AFTER_TOLLS.test(params.get("custom_text[submit][message]")), label);
        const after = receipt(metadataFor(priced, price, "48213590"), ON);
        assert.ok(after.notes.every((note) => !AFTER_TOLLS.test(note)), `${label} the receipt never says tolls come after the ride`);
      }
      assert.equal(classReason({ ...trip, class: "vip", vehicle: "" }, "vip"), "no-airport", JSON.stringify(input));
    }
  });
});

await test("the booking options for Newark to JFK show the fixed total on the price and on each class card, with the tolls included note, and the VIP First Class SUV card asks for a price", async () => {
  await withEnv({ GOOGLE_MOCK: "true", BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" }, async () => {
    const day = new Date(Date.now() + 9 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const input = { ...fields("ewr", "jfk", "10:00"), date: day, action: "options", nonce: "nonce-airport-pair-000001" };
    const res = await (await POST(new Request(`${SITE}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: SITE }, body: JSON.stringify(input) }))).json();
    assert.equal(res.price.total_cents, held("ewr-jfk", "suv", FIXED.suv), JSON.stringify(res.price));
    assert.deepEqual(res.price.notes, [NOTES.flatTolled, POLICY.later.airport]);
    for (const card of res.classes.filter((c) => Number.isInteger(c.total_cents) && c.class !== "sprinter")) assert.equal(card.total_cents, held("ewr-jfk", card.class, FIXED[card.class]), card.class);
    assert.deepEqual(res.classes.filter((c) => !Number.isInteger(c.total_cents)).map((c) => [c.class, c.reason]), [["vip", "no-airport"]]);
    const stopped = await (await POST(new Request(`${SITE}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: SITE }, body: JSON.stringify({ ...input, stop1_text: MANHATTAN, nonce: "nonce-airport-pair-000002" }) }))).json();
    assert.deepEqual(stopped.price.lines.at(-1), { label: "Extra stop", cents: STOP_FEE_CENTS }, JSON.stringify(stopped.price));
    assert.notEqual(stopped.price.total_cents, FIXED.suv);
    assert.deepEqual(stopped.price.notes, [NOTES.flatTolled, POLICY.later.airport], "the Business SUV with a stop is all-in for the whole route plus the stop fee");
  });
});

await test("api/_trip.mjs refuses a bad AIRPORT_PAIRS at load and the pair prices live only in api/_rates.mjs", () => {
  const trip = readFileSync(join(ROOT, "api/_trip.mjs"), "utf8");
  assert.match(trip, /throw new Error\("pair-config"\)/);
  for (const cents of Object.values(FIXED)) assert.doesNotMatch(trip, new RegExp(`\\b${cents}\\b`), String(cents));
});

if (failures) {
  console.error(`\n${failures} airport pair test(s) failed`);
  process.exit(1);
}
console.log("\nAll airport pair tests passed");
