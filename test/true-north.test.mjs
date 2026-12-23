import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, allInTotal, classReason, nycToUtc, receipt, rateKey, serviceLabel } from "../api/_trip.mjs";
import { sessionParams, metadataFor } from "../api/_stripe.mjs";
import * as RATES from "../api/_rates.mjs";
import { NOTES, POLICY, CHECKOUT, REASONS, HEADINGS } from "../api/_copy.mjs";
import { textState, localById } from "../api/_places.mjs";
import { routeKey, freeKey, signRoute, readRoute } from "../api/_ticket.mjs";
import { bookingLetters } from "../api/_mail.mjs";
import { POST } from "../api/book.mjs";
import { POST as routePost } from "../api/route.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-11-30T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const SITE = "https://www.nycluxride.com";
const REF = "48213590";
const ALL_IN = ["sedan", "suv", "premium", "first"];
const START = { sedan: 135, suv: 155, premium: 185, first: 235 };
const NEAR = { sedan: 2.5, suv: 3, premium: 3.25, first: 4.5 };
const FAR = { sedan: 4.5, suv: 4.75, premium: 5.5, first: 6.5 };
const HOURLY = { sedan: 110, suv: 130, premium: 150, first: 180 };
const AFTER_TOLLS = /tolls[^.]*charged|charged[^.]*tolls/i;
const ALL_IN_NOTES = [NOTES.flatTolled, POLICY.later.waiting];
const TIMES_SQUARE = "1535 Broadway, New York, NY 10036";
const PLAZA = "768 5th Ave, New York, NY 10019";
const WAINSCOTT = "14 Wainscott Main St, Wainscott, NY 11975";
const GREENWICH = "10 Elm St, Greenwich, CT 06830";
const HOBOKEN = "12 Washington St, Hoboken, NJ 07030";
const BROOKLYN = "277 Bedford Ave, Brooklyn, NY 11211";
const SCARSDALE = "2 Popham Rd, Scarsdale, NY 10583";
const SECAUCUS = "806 6th Street, Secaucus, NJ";
const NIAGARA = "Niagara Falls, NY 14303";
const PHILADELPHIA = "1500 Market St, Philadelphia, PA 19102";
const BOSTON = "1 Beacon St, Boston, MA 02108";
const ME = { name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100" };

const tn = (cls, tenths, states) => {
  const at = Math.max(tenths, 20) / 10;
  const home = states.some((s) => ["NY", "NJ", "CT"].includes(s));
  const near = home ? Math.min(at, 40) - 2 : 0;
  const far = home ? Math.max(at - 40, 0) : at - 2;
  return Math.round(100 * START[cls] + (100 * NEAR[cls] * near * 10 + 100 * FAR[cls] * far * 10) / 10) + (states.includes("NY") && states.includes("NJ") ? 2000 : 0);
};

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 12).join("\n       ")}`);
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
const mock = (fn) => withEnv({ GOOGLE_MOCK: "true" }, fn);
const one = (from, to, extra = {}) => ({ trip_type: "one", from_text: from, to_text: to, date: "2026-12-09", time: "10:00", passengers: "2", class: "suv", tip: "0", action: "pay", ...extra });
const token = (from, to, rides, free) => signRoute([...rides.map(([date, time, tenths, minutes, tolls]) => [routeKey({ address: from }, { address: to }, nycToUtc(date, time).toISOString()), tenths, minutes, ...(Number.isInteger(tolls) ? [tolls] : [])]), ...(Number.isInteger(free) ? [[freeKey([{ address: from }, { address: to }]), free, Math.max(1, Math.round(free / 15))]] : [])], NOW);
const resolved = async (input) => {
  const trip = await resolveTrip(readInput(input), { now: NOW });
  assert.deepEqual(checkTrip(trip, NOW, ON).kind, "price", JSON.stringify(input));
  return trip;
};
const priced = async (input, cls = input.class, vehicle = input.vehicle || "") => {
  const trip = await resolved(input);
  return { trip, price: priceTrip({ ...trip, class: cls, vehicle }, ON) };
};
const stripeSum = (params) => {
  let sum = 0;
  for (let i = 0; params.has(`line_items[${i}][price_data][unit_amount]`); i++) sum += Number(params.get(`line_items[${i}][price_data][unit_amount]`)) * Number(params.get(`line_items[${i}][quantity]`));
  return sum;
};

const FIXTURE = JSON.parse(readFileSync(join(ROOT, "test/fixtures/true-north-rows.json"), "utf8"));

await test("True North minus $10 at True North's own miles: every one of the 296 printed prices on 74 True North routes, in the four all-in classes, is True North's published terms minus $10 to the cent, and within $1 of the printed price minus $10", () => {
  assert.deepEqual(FIXTURE.classes, ALL_IN);
  assert.ok(FIXTURE.rows.length * 4 >= 40, "at least 40 printed prices");
  assert.equal(FIXTURE.rows.length, 74);
  let close = 0;
  for (const { route, from, to, miles, printed } of FIXTURE.rows) {
    ALL_IN.forEach((cls, i) => {
      const ours = allInTotal(cls, Math.round(miles * 10), [from, to]);
      assert.equal(ours, tn(cls, Math.round(miles * 10), [from, to]) - 1000, `${route} ${cls}`);
      assert.ok(Math.abs(ours - (printed[i] - 10) * 100) <= 100, `${route} ${cls}: ${ours} against ${printed[i]} printed`);
      if (Math.abs(ours - (printed[i] - 10) * 100) <= 50) close++;
    });
  }
  assert.ok(close >= 250, `${close} of 296 within $0.50`);
  assert.deepEqual(Object.fromEntries(ALL_IN.map((cls) => [cls, RATES.ALL_IN_RATES[cls]])), Object.fromEntries(ALL_IN.map((cls) => [cls, { start: (START[cls] - 10) * 100, near: NEAR[cls] * 100, far: FAR[cls] * 100 }])), "the all-in table is True North's start minus $10 and its own per-mile rates");
  assert.deepEqual([RATES.ALL_IN_MILES, RATES.ALL_IN_STATES, RATES.NY_NJ_CENTS], [{ included: 2, tier: 40 }, ["NY", "NJ", "CT"], 2000]);
});

const ROUTES = [
  ["Times Square to Greenwich, Connecticut", TIMES_SQUARE, GREENWICH, 306, ["NY", "CT"]],
  ["Times Square to Hoboken, New Jersey", TIMES_SQUARE, HOBOKEN, 52, ["NY", "NJ"]],
  ["Brooklyn to Scarsdale", BROOKLYN, SCARSDALE, 254, ["NY"]],
  ["Secaucus to Niagara Falls", SECAUCUS, NIAGARA, 3990, ["NJ", "NY"]],
  ["Philadelphia to Boston, no end in New York, New Jersey or Connecticut", PHILADELPHIA, BOSTON, 3086, ["PA", "MA"]],
];

await test("through the booking: each route is priced at True North minus $10 on its traffic-free miles, the same at 2 AM, 8:30 AM and 5:30 PM, with any traffic miles and minutes and with $0, $17.06 or $45.00 of tolls, one way and round trip with the return on any date", async () => {
  await mock(async () => {
    for (const [name, from, to, free, states] of ROUTES) {
      const totals = new Set();
      for (const [time, aware, minutes, tolls] of [["02:00", free, Math.round(free / 15), 0], ["08:30", free + 31, Math.round(free / 6), 1706], ["17:30", free + 58, Math.round(free / 4), 4500]]) {
        const input = one(from, to, { time, route: token(from, to, [["2026-12-09", time, aware, minutes, tolls]], free) });
        const trip = await resolved(input);
        assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.free ?? trip.legs[0].ride.tenths], [aware, free], `${name} ${time}`);
        for (const cls of ALL_IN) {
          const price = priceTrip({ ...trip, class: cls }, ON);
          assert.deepEqual([price.total, price.fare + price.fee + price.tolls, price.notes], [tn(cls, free, states) - 1000, price.total, ALL_IN_NOTES], `${name} ${cls} ${time}`);
          totals.add(`${cls} ${price.total}`);
        }
      }
      assert.equal(totals.size, ALL_IN.length, `${name}: one price per class whatever the time or the tolls`);
      for (const back of ["2026-12-10", "2026-12-12", "2026-12-23", "2026-12-31", "2027-06-01"]) {
        const round = await resolved(one(from, to, { return: "1", return_date: back, return_time: "18:00", route: signRoute([[routeKey({ address: from }, { address: to }, nycToUtc("2026-12-09", "10:00").toISOString()), free + 40, 90, 900], [routeKey({ address: to }, { address: from }, nycToUtc(back, "18:00").toISOString()), free + 12, 70, 0], [freeKey([{ address: from }, { address: to }]), free, 60], [freeKey([{ address: to }, { address: from }]), free, 60]], NOW) }));
        for (const cls of ALL_IN) assert.deepEqual(priceTrip({ ...round, class: cls }, ON).legs.map((item) => item.total), [tn(cls, free, states) - 1000, tn(cls, free, states) - 1000], `${name} ${cls} round trip, the return on ${back} at True North minus $10 too`);
      }
    }
  });
});

await test("a legacy route token with no traffic-free entry prices on the miles it holds, and asks Google for nothing", async () => {
  await mock(async () => {
    const trip = await resolved(one(TIMES_SQUARE, GREENWICH, { route: token(TIMES_SQUARE, GREENWICH, [["2026-12-09", "10:00", 320, 61, 0]]) }));
    assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.free], [320, undefined]);
    assert.equal(priceTrip(trip, ON).total, tn("suv", 320, ["NY", "CT"]) - 1000);
  });
});

await test("the owner's numbers stay exact: the Business SUV at $185 between Manhattan and JFK and $190 between Manhattan and Newark, the Executive Sedan at $170 and First Class at $310 between Manhattan and JFK, the Executive Sedan at $175 and the Business Premium SUV at $225 between Manhattan and Newark, at any miles, Newark and JFK at the fixed pair prices, the Hudson, Westfield and Boston caps, each held at the lowest price True North prints for the trip minus $10, The Plaza to Wainscott at $620.10 with the Hamptons a little higher, the $20 stop fee on top, and the First Class and Executive Sprinter minimums", async () => {
  assert.deepEqual([RATES.AIRPORT_TOTALS.suv.jfk, RATES.AIRPORT_TOTALS.suv.ewr, RATES.FLAT_KEEP], [18500, 19500, { suv: { jfk: ["manhattan"], ewr: ["manhattan"], hpn: ["manhattan", "brooklyn", "queens", "bronx", "staten-island"] }, premium: { ewr: ["manhattan"], hpn: ["manhattan", "brooklyn", "queens", "bronx", "staten-island"] }, sedan: { jfk: ["manhattan"], ewr: ["manhattan"], hpn: ["manhattan", "brooklyn", "queens", "bronx", "staten-island"] }, first: { jfk: ["manhattan"], hpn: ["manhattan", "brooklyn", "queens", "bronx", "staten-island"] } }]);
  assert.deepEqual(RATES.OWNER_FLATS, { suv: { ewr: 19000, hpn: 29000 }, premium: { ewr: 22500, hpn: 32500 }, sedan: { jfk: 17000, ewr: 17500, hpn: 25000 }, first: { jfk: 31000, hpn: 42000 } });
  assert.deepEqual(RATES.AIRPORT_PAIRS["ewr-jfk"], { sedan: 22400, suv: 25000, premium: 29000, vip: 45700, first: 38700, electric: 28600, "sprinter-executive": 44300, "sprinter-luxury-jet": 54000, "sprinter-limo-10": 54000, "sprinter-presidential": 61300, "sprinter-limo": 66200, "sprinter-white-limo": 68600 });
  assert.deepEqual(Object.fromEntries(Object.entries(RATES.ROUTE_CAPS).map(([name, cap]) => [name, cap.totals])), {
    hudson: { suv: 21143, premium: 25143, vip: 39600, first: 35429, sedan: 19428, electric: 28572 },
    westfield: { suv: 24120, premium: 27450, vip: 43300, first: 35991, sedan: 22950, electric: 31429 },
    boston: { suv: 87037, premium: 100061, vip: 157800, first: 124045, sedan: 78000, electric: 108403, "sprinter-executive": 198323, "sprinter-luxury-jet": 243532, "sprinter-limo-10": 243532, "sprinter-presidential": 277695, "sprinter-limo": 300399, "sprinter-white-limo": 311644 },
  });
  assert.ok(RATES.ROUTE_CAPS.hudson.towns.includes("Bayonne") && RATES.ROUTE_CAPS.hudson.zips.includes("07002"));
  assert.deepEqual([RATES.STOP_FEE_CENTS, RATES.DISTANCE_RATES.first.minimum, RATES.DISTANCE_RATES["sprinter-executive"].minimum], [2000, 17000, 35000]);
  await mock(async () => {
    const jfk = { address: localById("jfk").addr };
    const ewr = { address: localById("ewr").addr };
    for (const [airport, point, total, owner, routed] of [["jfk", jfk, 18500, [["sedan", 17000], ["first", 31000]], "premium"], ["ewr", ewr, 19000, [["sedan", 17500], ["premium", 22500]], "first"]]) {
      for (const tenths of [90, 180, 300]) {
        const to = await priced({ ...one(TIMES_SQUARE, localById(airport).label, { to_id: airport }), route: signRoute([[routeKey({ address: TIMES_SQUARE }, point, nycToUtc("2026-12-09", "10:00").toISOString()), tenths, 40, 1276]], NOW) });
        assert.deepEqual([to.price.total, to.price.service], [total, "airport"], `Manhattan to ${airport} at ${tenths / 10} miles`);
        const from = await priced({ ...one(localById(airport).label, PLAZA, { from_id: airport }), route: signRoute([[routeKey(point, { address: PLAZA }, nycToUtc("2026-12-09", "10:00").toISOString()), tenths, 40, 1276]], NOW) });
        assert.equal(from.price.total, total, `${airport} to Manhattan at ${tenths / 10} miles`);
        for (const [cls, own] of owner) assert.deepEqual([priceTrip({ ...to.trip, class: cls }, ON).total, priceTrip({ ...from.trip, class: cls }, ON).total], [own, own], `${cls} between Manhattan and ${airport} at ${tenths / 10} miles`);
      }
      const brooklyn = await priced({ ...one(BROOKLYN, localById(airport).label, { to_id: airport }), route: signRoute([[routeKey({ address: BROOKLYN }, point, nycToUtc("2026-12-09", "10:00").toISOString()), 200, 40]], NOW) });
      assert.deepEqual([brooklyn.price.total, brooklyn.price.service], [Math.min(tn("suv", 200, airport === "ewr" ? ["NY", "NJ"] : ["NY"]), RATES.TRUE_NORTH_CAPS[`${airport}-brooklyn-11211`].totals.suv) - 1000, "distance"], `the $${total / 100} is Manhattan only, and Williamsburg is held at True North's Williamsburg price minus $10`);
      const other = await priced({ ...one(TIMES_SQUARE, localById(airport).label, { to_id: airport, class: routed }), route: signRoute([[routeKey({ address: TIMES_SQUARE }, point, nycToUtc("2026-12-09", "10:00").toISOString()), 180, 40]], NOW) });
      assert.equal(other.price.total, Math.min(tn(routed, 180, airport === "ewr" ? ["NY", "NJ"] : ["NY"]), RATES.TRUE_NORTH_CAPS[`${airport}-manhattan-10036`].totals[routed]) - 1000, `the owner's ${airport} prices leave ${routed} by distance, and Times Square is held at True North's lowest Times Square price minus $10`);
    }
    for (const [tenths, total] of [[100, 18500 + RATES.STOP_FEE_CENTS], [160, tn("suv", 160, ["NY"]) - 1000 + RATES.STOP_FEE_CENTS]]) {
      const stop = await priced({ ...one(TIMES_SQUARE, localById("jfk").label, { to_id: "jfk", stop1_text: "200 Park Ave, New York, NY 10166" }), route: signRoute([[routeKey({ address: TIMES_SQUARE }, jfk, nycToUtc("2026-12-09", "10:00").toISOString(), [{ address: "200 Park Ave, New York, NY 10166" }]), tenths, 40]], NOW) });
      assert.deepEqual([stop.price.total, stop.price.stops], [total, RATES.STOP_FEE_CENTS], `a stop on the $185 adds the $20 stop fee to the flat price or to the whole route at ${tenths / 10} miles, whichever is higher`);
    }
    const far = await priced({ ...one(BROOKLYN, TIMES_SQUARE, { stop1_text: SCARSDALE }), route: signRoute([[routeKey({ address: BROOKLYN }, { address: TIMES_SQUARE }, nycToUtc("2026-12-09", "10:00").toISOString(), [{ address: SCARSDALE }]), 420, 90]], NOW) });
    assert.deepEqual([far.price.total, far.price.stops], [tn("suv", 420, ["NY"]) - 1000 + RATES.STOP_FEE_CENTS, RATES.STOP_FEE_CENTS], "a stop pays the whole route plus the $20 stop fee");
    for (const [from, to, a, b] of [["ewr", "jfk", ewr, jfk], ["jfk", "ewr", jfk, ewr]]) {
      const trip = await resolved({ ...one(localById(from).label, localById(to).label, { from_id: from, to_id: to }), route: signRoute([[routeKey(a, b, nycToUtc("2026-12-09", "10:00").toISOString()), 334, 120, 2366]], NOW) });
      for (const cls of ALL_IN) assert.equal(priceTrip({ ...trip, class: cls }, ON).total, Math.min(RATES.AIRPORT_PAIRS["ewr-jfk"][cls], RATES.TRUE_NORTH_CAPS["ewr-jfk"].totals[cls] - 1000), `${from} to ${to} ${cls}`);
    }
    const hudson = await priced({ ...one(localById("jfk").label, HOBOKEN, { from_id: "jfk" }), route: signRoute([[routeKey(jfk, { address: HOBOKEN }, nycToUtc("2026-12-09", "10:00").toISOString()), 300, 80]], NOW) });
    assert.deepEqual([tn("suv", 300, ["NY", "NJ"]) - 1000 > 21143, hudson.price.total], [true, 21143], "JFK to Hoboken never costs more than the Hudson cap");
    const plaza = await priced({ ...one(PLAZA, WAINSCOTT), route: signRoute([[routeKey({ address: PLAZA }, { address: WAINSCOTT }, nycToUtc("2026-12-09", "10:00").toISOString()), 987, 150, 694]], NOW) });
    assert.equal(plaza.price.total, 62010, "The Plaza to 14 Wainscott Main St in the Business SUV is $620.10");
    assert.ok(plaza.price.total > tn("suv", 987, ["NY"]) - 1000, "the Hamptons stay a little higher than True North minus $10");
    assert.equal(RATES.ALL_IN_HAMPTONS_FACTOR, 1.15297);
  });
});

await test("Electric Class and every Sprinter keep their prices: the airport totals and fares, with the owner's new Electric Class $350 at Westchester and no Sprinter flat there, the distance, long-distance and hourly rates and the Newark and JFK prices are the ones before the change", () => {
  const keep = ["electric", "sprinter-executive", "sprinter-luxury-jet", "sprinter-limo-10", "sprinter-presidential", "sprinter-limo", "sprinter-white-limo"];
  const pick = (table) => Object.fromEntries(keep.map((key) => [key, table[key]]));
  assert.deepEqual(pick(RATES.AIRPORT_TOTALS), { electric: { jfk: 25000, lga: 21500, ewr: 25000, teb: 25000, hpn: 35000 }, "sprinter-executive": { jfk: 45000, lga: 45000, ewr: 48500, teb: 47500 }, "sprinter-luxury-jet": { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 }, "sprinter-limo-10": { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 }, "sprinter-presidential": { jfk: 65000, lga: 62500, ewr: 68500, teb: 67500 }, "sprinter-limo": { jfk: 70000, lga: 67500, ewr: 73500, teb: 72500 }, "sprinter-white-limo": { jfk: 75000, lga: 70714, ewr: 78500, teb: 77500 } });
  assert.deepEqual(pick(RATES.AIRPORT_FARES), { electric: { jfk: 21182, lga: 18057, ewr: 20313, teb: 21182, hpn: 30111 }, "sprinter-executive": { jfk: 39039, lga: 39039, ewr: 41295, teb: 41271 }, "sprinter-luxury-jet": { jfk: 50200, lga: 47968, ewr: 52009, teb: 51986 }, "sprinter-limo-10": { jfk: 50200, lga: 47968, ewr: 52009, teb: 51986 }, "sprinter-presidential": { jfk: 56896, lga: 54664, ewr: 59152, teb: 59129 }, "sprinter-limo": { jfk: 61361, lga: 59129, ewr: 63616, teb: 63593 }, "sprinter-white-limo": { jfk: 65825, lga: 61998, ewr: 68080, teb: 68057 } });
  assert.deepEqual(pick(RATES.DISTANCE_RATES), { electric: { base: 10621, mile: 442, minute: 74, minimum: 10621 }, "sprinter-executive": { base: 8000, mile: 900, minute: 145, minimum: 35000 }, "sprinter-luxury-jet": { base: 9829, mile: 1106, minute: 178, minimum: 43000 }, "sprinter-limo-10": { base: 9829, mile: 1106, minute: 178, minimum: 43000 }, "sprinter-presidential": { base: 11200, mile: 1260, minute: 203, minimum: 49000 }, "sprinter-limo": { base: 12114, mile: 1363, minute: 220, minimum: 53000 }, "sprinter-white-limo": { base: 12571, mile: 1414, minute: 228, minimum: 55000 } });
  assert.deepEqual(pick(RATES.LONG_RATES), { electric: { base: 0, mile: 514, minute: 28 }, "sprinter-executive": { base: 7300, mile: 820, minute: 132 }, "sprinter-luxury-jet": { base: 8969, mile: 1007, minute: 162 }, "sprinter-limo-10": { base: 8969, mile: 1007, minute: 162 }, "sprinter-presidential": { base: 10220, mile: 1148, minute: 185 }, "sprinter-limo": { base: 11054, mile: 1242, minute: 200 }, "sprinter-white-limo": { base: 11471, mile: 1289, minute: 207 } });
  assert.deepEqual(keep.map((key) => RATES.VEHICLES[key].hourly), [12500, 17500, 21500, 21500, 24500, 26500, 27500]);
  assert.equal(RATES.HAMPTONS_FACTOR, 1.25998);
  for (const key of keep) assert.ok(!Object.hasOwn(RATES.ALL_IN_RATES, key), key);
});

await test("hourly at every length from 3 to 12 hours on December 9 is the owner's rate plus the 12% service fee with no credit in the Executive Sedan, all three Business SUVs and the Business Premium SUV, $85, $95, $100, $100 and $105 an hour, and exactly $10 under True North in First Class, with the service fee inside and one $10 credit", async () => {
  assert.equal(RATES.HOURLY_CREDIT_CENTS, 1000);
  for (const [vehicle, rate] of [["sedan", 8500], ["suv-suburban", 9500], ["suv-denali", 10000], ["suv-navigator", 10000], ["premium", 10500]]) {
    for (let hours = 3; hours <= 12; hours++) {
      const trip = await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date: "2026-12-09", time: "10:00", passengers: "2", hours: String(hours), class: RATES.VEHICLES[vehicle].cls, vehicle, tip: "0", action: "pay" });
      const price = priceTrip(trip, ON);
      assert.deepEqual([price.fare, price.fee, price.total, price.lines.reduce((sum, item) => sum + item.cents, 0)], [rate * hours, (rate * hours * 12) / 100, (rate * hours * 112) / 100, price.total], `${vehicle} ${hours} hours`);
    }
  }
  for (const [cls, vehicle] of [["first", "first"]]) {
    for (let hours = 3; hours <= 12; hours++) {
      const input = { trip_type: "hour", from_text: TIMES_SQUARE, date: "2026-12-09", time: "10:00", passengers: "2", hours: String(hours), class: cls, vehicle, tip: "0", action: "pay" };
      const trip = await resolved(input);
      const price = priceTrip(trip, ON);
      assert.deepEqual([price.total, price.fare + price.fee, price.lines.reduce((sum, item) => sum + item.cents, 0), price.service], [(HOURLY[cls] * hours - 10) * 100, price.total, price.total, "hourly"], `${vehicle} ${hours} hours`);
    }
  }
  const electric = priceTrip(await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date: "2026-12-09", time: "10:00", passengers: "2", hours: "3", class: "electric", tip: "0", action: "pay" }), ON);
  assert.equal(electric.total, 3 * 12500 + 4500, "Electric Class hourly is unchanged");
});

await test("Electric Class is off for a ride of 400 miles or more, with a short reason that offers the other cars, one way and on either ride of a round trip, while 399.9 miles is priced and every other class keeps its price", async () => {
  assert.equal(RATES.ELECTRIC_RANGE_MILES, 400);
  assert.deepEqual(REASONS["electric-range"], { group: "range", text: "Electric Class is for trips under 400 miles. Choose another car to see its price and book online." });
  assert.equal(HEADINGS.range, "Too far for an electric car");
  await mock(async () => {
    for (const [tenths, off] of [[3999, false], [4000, true], [4400, true]]) {
      const trip = await resolveTrip(readInput(one(PHILADELPHIA, BOSTON, { class: "electric", route: token(PHILADELPHIA, BOSTON, [["2026-12-09", "10:00", tenths, 420]], tenths) })), { now: NOW });
      assert.deepEqual([classReason(trip, "electric"), checkTrip(trip, NOW, ON).reason], [off ? "electric-range" : "", off ? "electric-range" : ""], String(tenths));
      for (const cls of ALL_IN) assert.deepEqual([classReason(trip, cls), priceTrip({ ...trip, class: cls }, ON).total], ["", tn(cls, tenths, ["PA", "MA"]) - 1000], `${cls} ${tenths}`);
      assert.equal(classReason(trip, "sprinter"), "");
    }
    const round = await resolveTrip(readInput(one(TIMES_SQUARE, PHILADELPHIA, { class: "electric", return: "1", return_date: "2026-12-12", return_time: "18:00", route: signRoute([[routeKey({ address: TIMES_SQUARE }, { address: PHILADELPHIA }, nycToUtc("2026-12-09", "10:00").toISOString()), 950, 120], [routeKey({ address: PHILADELPHIA }, { address: TIMES_SQUARE }, nycToUtc("2026-12-12", "18:00").toISOString()), 4010, 420]], NOW) })), { now: NOW });
    assert.equal(classReason(round, "electric"), "electric-range", "a long return turns Electric Class off too");
  });
});

await test("typed New Jersey and Connecticut addresses are placed in their state from the text, so a typed Hoboken address pays the $20 New York to New Jersey amount and a typed Greenwich address the near rate of a home state", async () => {
  for (const [text, state] of [[HOBOKEN, "NJ"], ["1 Main St, Newark NJ 07102", "NJ"], ["Hoboken, New Jersey", "NJ"], ["5 Harbor Dr, Stamford, CT 06902", "CT"], ["Greenwich, Connecticut", "CT"], ["Westport CT", "CT"], [PHILADELPHIA, "PA"], [BOSTON, "MA"], [TIMES_SQUARE, "NY"], ["Austin, TX 78701", "TX"], ["Austin, Texas", "US"], ["350 5th Ave", ""]]) assert.equal(textState(text), state, text);
  await mock(async () => {
    const nj = await priced({ ...one(TIMES_SQUARE, HOBOKEN), route: token(TIMES_SQUARE, HOBOKEN, [["2026-12-09", "10:00", 52, 18]], 52) });
    assert.equal(nj.price.total, tn("suv", 52, ["NY", "NJ"]) - 1000);
    assert.equal(nj.price.total, 14500 + 32 * 30 + 2000);
    const ct = await priced({ ...one(TIMES_SQUARE, GREENWICH), route: token(TIMES_SQUARE, GREENWICH, [["2026-12-09", "10:00", 306, 55]], 306) });
    assert.equal(ct.price.total, 14500 + 286 * 30);
    const both = await priced({ ...one(GREENWICH, HOBOKEN), route: token(GREENWICH, HOBOKEN, [["2026-12-09", "10:00", 380, 65]], 380) });
    assert.equal(both.price.total, tn("suv", 380, ["CT", "NJ"]) - 1000, "Connecticut to New Jersey pays no crossing amount");
  });
});

await test("the tip base does not move with tolls: an all-in ride shows no Tolls line, so the gratuity is a percent of the Fare line shown, the same with $0, $17.06 or $45.00 of route tolls, on a distance ride and on the $185 flat", async () => {
  await mock(async () => {
    const tips = new Set();
    let base = null;
    for (const tolls of [0, 1706, 4500]) {
      const { price } = await priced({ ...one(TIMES_SQUARE, GREENWICH, { tip: "20" }), route: token(TIMES_SQUARE, GREENWICH, [["2026-12-09", "10:00", 306, 55, tolls]], 306) });
      if (base === null) base = price.fare;
      assert.deepEqual([price.tolls, price.tip, price.total - price.tip, price.fare + price.fee, price.lines.map((item) => item.label)], [0, RATES.percentCents(base, "20"), 14500 + 286 * 30, 14500 + 286 * 30, ["Fare", "Service fee", "Tip for your driver (20%)"]], String(tolls));
      tips.add(price.tip);
    }
    assert.deepEqual([tips.size, base + RATES.percentCents(base, "12")], [1, 14500 + 286 * 30]);
    const jfk = { address: localById("jfk").addr };
    for (const tolls of [0, 1276, 3000]) {
      const { price } = await priced({ ...one(TIMES_SQUARE, localById("jfk").label, { to_id: "jfk", tip: "20" }), route: signRoute([[routeKey({ address: TIMES_SQUARE }, jfk, nycToUtc("2026-12-09", "10:00").toISOString()), 180, 45, tolls]], NOW) });
      assert.deepEqual([price.fare, price.tip, price.total], [RATES.AIRPORT_FARES.suv.jfk, RATES.percentCents(RATES.AIRPORT_FARES.suv.jfk, "20"), 18500 + 3076], String(tolls));
    }
  });
});

const BOOKINGS = [
  ["a distance ride with a 20% gratuity", one(TIMES_SQUARE, GREENWICH, { tip: "20", ...ME }), [["2026-12-09", "10:00", 306, 55, 1706]], 306],
  ["a New Jersey ride with meet and greet off and child seats", one(TIMES_SQUARE, HOBOKEN, { passengers: "3", booster_seats: "1", ...ME }), [["2026-12-09", "10:00", 52, 18, 1706]], 52],
  ["a round trip", one(BROOKLYN, SCARSDALE, { return: "1", return_date: "2026-12-12", return_time: "18:00", class: "premium", tip: "15", ...ME }), [["2026-12-09", "10:00", 254, 48, 0]], 254],
  ["a long First Class ride", one(SECAUCUS, NIAGARA, { class: "first", ...ME }), [["2026-12-09", "10:00", 3990, 420, 4500]], 3990],
];

await test("Stripe gets line items that add up to the total and metadata[total_cents] equal to it, with the all-in Checkout text that never says tolls come after the ride, and the receipt rebuilt from the metadata says the same", async () => {
  await mock(async () => {
    for (const [name, input, rides, free] of BOOKINGS) {
      const trip = await resolved({ ...input, route: token(input.from_text, input.to_text, rides, free) });
      const price = priceTrip(trip, ON);
      const params = sessionParams(trip, price, REF, ON, NOW, SITE);
      assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]"))], [price.total, price.total], name);
      const submit = params.get("custom_text[submit][message]");
      assert.ok(submit.startsWith(CHECKOUT.submitFlatTolled) && !AFTER_TOLLS.test(submit), `${name}: ${submit}`);
      const after = receipt(metadataFor(trip, price, REF), ON);
      assert.deepEqual(after.notes, ALL_IN_NOTES, name);
      assert.equal(after.lines.reduce((sum, item) => sum + item.cents, 0), price.total, name);
    }
    const hourly = await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date: "2026-12-09", time: "10:00", passengers: "2", hours: "5", class: "first", tip: "20", action: "pay" });
    const price = priceTrip(hourly, ON);
    const params = sessionParams(hourly, price, REF, ON, NOW, SITE);
    assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), price.total - price.tip], [price.total, price.total, (5 * 180 - 10) * 100]);
  });
});

await test("the emails say tolls are in the price: the customer email of an all-in booking carries the tolls and airport fees included note and never a sentence that charges tolls after the ride", async () => {
  await mock(async () => {
    for (const [name, input, rides, free] of BOOKINGS) {
      const trip = await resolved({ ...input, route: token(input.from_text, input.to_text, rides, free) });
      const price = priceTrip(trip, ON);
      const metadata = metadataFor(trip, price, REF);
      const session = { id: `cs_test_TrueNorth${name.length}a1B2`, object: "checkout.session", livemode: false, status: "complete", payment_status: "paid", amount_total: price.total, currency: "usd", client_reference_id: metadata.ref, payment_intent: null, customer_details: { email: ME.email, name: ME.name, phone: "+12125550100" }, metadata };
      const [letter] = bookingLetters(session, { owners: [] }, NOW.getTime());
      assert.ok(letter.text.includes(NOTES.flatTolled), `${name}: ${letter.text}`);
      const sentences = letter.text.split(/(?<=\.)\s+/).filter((s) => AFTER_TOLLS.test(s));
      assert.deepEqual(sentences, [], name);
    }
  });
});

await test("the booking options show the all-in price and note on the price box and on every all-in class card", async () => {
  await withEnv({ GOOGLE_MOCK: "true", BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" }, async () => {
    const day = new Date(Date.now() + 9 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const input = { ...one(TIMES_SQUARE, GREENWICH), date: day, action: "options", nonce: "nonce-true-north-000001" };
    const res = await (await POST(new Request(`${SITE}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: SITE }, body: JSON.stringify(input) }))).json();
    assert.deepEqual(res.price.notes, ALL_IN_NOTES, JSON.stringify(res.price));
    assert.ok(res.price.notes.every((note) => !AFTER_TOLLS.test(note)));
    const free = Math.round(res.ride.miles * 10);
    for (const cls of ALL_IN) {
      const card = res.classes.find((c) => c.class === cls);
      assert.ok(Number.isInteger(card.total_cents) && card.total_cents >= tn(cls, 20, ["NY", "CT"]) - 1000, `${cls} ${JSON.stringify(card)}`);
    }
    assert.equal(res.classes.find((c) => c.class === "suv").total_cents, res.price.total_cents);
    assert.ok(free > 0);
  });
});

await test("a route cap compares its mile limit with the miles the price uses: the all-in classes with the traffic-free miles, so Times Square to Boston at 260.0 traffic-free and 263.1 traffic miles is capped in every all-in class at 2 AM and 8:30 AM, and JFK to Hoboken at 74.0 traffic-free and 76.0 traffic miles keeps the Hudson cap, while Electric Class keeps the traffic miles", async () => {
  await mock(async () => {
    for (const time of ["02:00", "08:30"]) {
      const trip = await resolved(one(TIMES_SQUARE, BOSTON, { time, route: token(TIMES_SQUARE, BOSTON, [["2026-12-09", time, 2631, 300, 1706]], 2600) }));
      assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.free], [2631, 2600], time);
      for (const cls of ALL_IN) assert.equal(priceTrip({ ...trip, class: cls }, ON).total, RATES.ROUTE_CAPS.boston.totals[cls], `${cls} ${time}`);
      assert.equal(priceTrip({ ...trip, class: "sedan" }, ON).total, 78000);
      assert.ok(priceTrip({ ...trip, class: "electric" }, ON).total > RATES.ROUTE_CAPS.boston.totals.electric, "Electric Class past 260 traffic miles is not capped");
    }
    const jfk = { address: localById("jfk").addr };
    const hudson = await resolved({ ...one(localById("jfk").label, HOBOKEN, { from_id: "jfk" }), route: signRoute([[routeKey(jfk, { address: HOBOKEN }, nycToUtc("2026-12-09", "10:00").toISOString()), 760, 150], [freeKey([jfk, { address: HOBOKEN }]), 740, 60]], NOW) });
    for (const cls of ALL_IN) assert.equal(priceTrip({ ...hudson, class: cls }, ON).total, RATES.ROUTE_CAPS.hudson.totals[cls], cls);
  });
});

await test("an airport ride to an area asks for the street address in the four all-in classes, so JFK to Staten Island, Queens or the Bronx is never priced at the Times Square total, while Electric Class keeps its $250 flat and the Business SUV, Executive Sedan and First Class keep $185, $170 and $310 between JFK and Manhattan and the Business SUV, Business Premium SUV and Executive Sedan $190, $225 and $175 between Newark and Manhattan", async () => {
  await mock(async () => {
    const jfk = localById("jfk").label;
    for (const to_text of ["Staten Island", "Queens", "Bronx", "Brooklyn"]) {
      const trip = await resolveTrip(readInput(one(jfk, to_text, { from_id: "jfk" })), { now: NOW });
      for (const cls of ALL_IN) assert.deepEqual([classReason(trip, cls), checkTrip({ ...trip, class: cls }, NOW, ON)], ["street-address", { kind: "price", reason: "street-address", hold: "" }], `${to_text} ${cls}`);
      assert.deepEqual([classReason(trip, "electric"), priceTrip({ ...trip, class: "electric" }, ON).total], ["", 25000], to_text);
      assert.equal(classReason(trip, "sprinter"), "", to_text);
    }
    const ewr = await resolveTrip(readInput(one(localById("ewr").label, "Bronx", { from_id: "ewr" })), { now: NOW });
    assert.equal(classReason(ewr, "suv"), "street-address", "the $190 Newark flat covers Manhattan only");
    const manhattan = await resolveTrip(readInput(one(jfk, "Manhattan", { from_id: "jfk" })), { now: NOW });
    assert.deepEqual([classReason(manhattan, "suv"), priceTrip(manhattan, ON).total, classReason(manhattan, "premium")], ["", 18500, "street-address"]);
    assert.deepEqual(["sedan", "first"].map((cls) => [classReason(manhattan, cls), priceTrip({ ...manhattan, class: cls }, ON).total]), [["", 17000], ["", 31000]]);
    const newark = await resolveTrip(readInput(one(localById("ewr").label, "Manhattan", { from_id: "ewr" })), { now: NOW });
    assert.deepEqual(["suv", "premium", "sedan"].map((cls) => [classReason(newark, cls), priceTrip({ ...newark, class: cls }, ON).total]), [["", 19000], ["", 22500], ["", 17500]]);
    assert.equal(classReason(newark, "first"), "street-address", "the First Class flat is JFK only");
  });
});

await test("Electric Class and the Sprinters keep their bx194 gratuity on the Newark and JFK fixed prices: 20% of Electric Class with $23.66 of tolls is $46.85 on a $332.85 total", async () => {
  await mock(async () => {
    const jfk = { address: localById("jfk").addr };
    const ewr = { address: localById("ewr").addr };
    const trip = await resolved({ ...one(localById("ewr").label, localById("jfk").label, { from_id: "ewr", to_id: "jfk", class: "electric", tip: "20" }), route: signRoute([[routeKey(ewr, jfk, nycToUtc("2026-12-09", "10:00").toISOString()), 300, 60, 2366], [freeKey([ewr, jfk]), 290, 40]], NOW) });
    const price = priceTrip(trip, ON);
    assert.deepEqual([price.tolls, price.tip, price.total], [2366, 4685, 33285]);
    assert.equal(price.tip, RATES.percentCents(price.fare, "20"));
  });
});

await test("a route token with a zero traffic-free entry makes the booking ask Google for the traffic-free distance itself, and when that call fails the trip is busy, so the price never takes the traffic miles", async () => {
  const fetch = globalThis.fetch;
  const sent = [];
  let unaware = 503;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push(body.routingPreference);
    if (body.routingPreference === "TRAFFIC_UNAWARE") return new Response(JSON.stringify(unaware === 200 ? { routes: [{ duration: "2400s", distanceMeters: 49244 }] } : { error: {} }), { status: unaware, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ routes: [{ duration: "3600s", distanceMeters: 53108 }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await withEnv({ GOOGLE_MAPS_SERVER_KEY: "route-test-key" }, async () => {
      const input = one(TIMES_SQUARE, GREENWICH, { date: "2026-12-10", time: "09:40" });
      const first = await resolveTrip(readInput(input), { now: NOW });
      assert.deepEqual([first.busy, [...sent].sort()], [true, ["TRAFFIC_AWARE", "TRAFFIC_UNAWARE"]], "a failed traffic-free call is busy, never the route miles");
      const entries = (trip) => [...readRoute(trip.route, NOW).entries()].map(([k, { tenths, minutes }]) => [k, tenths, minutes]);
      const free = freeKey([{ address: TIMES_SQUARE }, { address: GREENWICH }]);
      const zero = signRoute([[routeKey({ address: TIMES_SQUARE }, { address: GREENWICH }, nycToUtc("2026-12-10", "09:40").toISOString()), 330, 60], [free, 0, 0]], NOW);
      sent.length = 0;
      const still = await resolveTrip(readInput({ ...input, route: zero }), { now: NOW });
      assert.deepEqual([still.busy, sent], [true, ["TRAFFIC_UNAWARE"]], "the zero entry makes the booking ask for the traffic-free distance, and while that fails the trip is busy");
      unaware = 200;
      sent.length = 0;
      const again = await resolved({ ...input, route: zero });
      assert.deepEqual([sent, again.legs[0].ride.free, entries(again).find(([k]) => k === free)], [["TRAFFIC_UNAWARE"], 306, [free, 306, 40]]);
      assert.equal(priceTrip(again, ON).total, tn("suv", 306, ["NY", "CT"]) - 1000);
    });
  } finally {
    globalThis.fetch = fetch;
  }
});

await test("/api/route signs a traffic-free entry only from Google's traffic-free answer: when that call fails the token holds a zero entry and never the traffic miles", async () => {
  const fetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (body.routingPreference === "TRAFFIC_UNAWARE") return new Response("{}", { status: 503, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ routes: [{ duration: "3600s", distanceMeters: 53108, polyline: { encodedPolyline: "" } }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await withEnv({ GOOGLE_MAPS_SERVER_KEY: "route-test-key" }, async () => {
      const day = new Date(Date.now() + 9 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const res = await routePost(new Request(`${SITE}/api/route`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: SITE, "x-real-ip": "10.9.9.9" }, body: JSON.stringify({ from: { text: TIMES_SQUARE }, to: { text: GREENWICH }, stops: [], date: day, time: "10:00", draw: 1 }) }));
      const body = await res.json();
      assert.equal(body.kind, "ok", JSON.stringify(body));
      const free = freeKey([{ address: TIMES_SQUARE }, { address: GREENWICH }]);
      const signed = readRoute(body.route, Date.now());
      assert.deepEqual([signed.get(free) && signed.get(free).tenths, [...signed.values()].some((ride) => ride.tenths === 330)], [0, true]);
    });
  } finally {
    globalThis.fetch = fetch;
  }
});

await test("the miles shown are the miles priced: an all-in booking's label, metadata miles and receipt read the traffic-free miles, Electric Class the traffic miles it prices on", async () => {
  await mock(async () => {
    const trip = await resolved({ ...one(TIMES_SQUARE, GREENWICH, ME), route: token(TIMES_SQUARE, GREENWICH, [["2026-12-09", "10:00", 381, 70, 0]], 306) });
    const meta = (cls) => metadataFor({ ...trip, class: cls }, priceTrip({ ...trip, class: cls }, ON), REF);
    assert.deepEqual([meta("suv").miles, meta("sedan").miles, meta("electric").miles], ["30.6", "30.6", "38.1"]);
    assert.ok(receipt(meta("suv"), ON).summary.endsWith("Business SUV, 30.6 miles and 70 min."), receipt(meta("suv"), ON).summary);
    assert.equal(serviceLabel({ ...trip, class: "first" }), "First Class, 30.6 miles and 70 min");
  });
});

await test("the price box never says the tolls are the same in every class: JFK to Manhattan with a route has the Business SUV, Executive Sedan and First Class flats with their tolls line, Electric Class with its flat tolls line and the routed Business Premium SUV and the VIP First Class SUV with none, while with no route every flat class but the VIP First Class SUV has its $12.76 line", async () => {
  const ask = async (env, cls) => withEnv({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", ...env }, async () => {
    const day = new Date(Date.now() + 9 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const input = { ...one(localById("jfk-t4").label, TIMES_SQUARE, { from_id: "jfk-t4", class: cls }), date: day, action: "options", nonce: `nonce-same-tolls-${cls}-0001` };
    return (await POST(new Request(`${SITE}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: SITE }, body: JSON.stringify(input) }))).json();
  });
  for (const cls of ["suv", "sedan", "first", "premium", "electric", "vip"]) {
    const routed = await ask({ GOOGLE_MOCK: "true" }, cls);
    assert.deepEqual([Object.keys(routed.price).sort(), routed.price.lines.some((item) => item.label === "Tolls"), routed.price.untipped_cents], [["currency", "lines", "notes", "tips_cents", "total_cents", "untipped_cents"], !["premium", "vip"].includes(cls), routed.price.total_cents], cls);
    const flat = await ask({}, cls);
    assert.deepEqual([Object.keys(flat.price).sort(), (flat.price.lines.find((item) => item.label === "Tolls") || {}).cents, flat.price.untipped_cents], [["currency", "lines", "notes", "tips_cents", "total_cents", "untipped_cents"], cls === "vip" ? undefined : 1276, flat.price.total_cents], cls);
  }
});

await test("prices live only in api/_rates.mjs: the all-in, hourly credit and Electric range constants are named there and no all-in total is written in api/_trip.mjs", () => {
  const trip = readFileSync(join(ROOT, "api/_trip.mjs"), "utf8");
  for (const name of ["ALL_IN_RATES", "ALL_IN_MILES", "ALL_IN_STATES", "NY_NJ_CENTS", "ALL_IN_HAMPTONS_FACTOR", "FLAT_KEEP", "OWNER_FLATS", "HOURLY_CREDIT_CENTS", "TRUE_NORTH_HOURLY", "ELECTRIC_RANGE_MILES"]) assert.ok(name in RATES, name);
  for (const cents of [14500, 12500, 17500, 22500, 18500, 19000, 19500, 17000, 31000, 8500, 9500, 10500, 9821, 11607, 13393, 62010]) assert.doesNotMatch(trip, new RegExp(`\\b${cents}\\b`), String(cents));
  assert.match(trip, /throw new Error\("all-in-config"\)/);
  assert.match(trip, /throw new Error\("hourly-config"\)/);
  assert.equal(rateKey("suv", "suv-denali"), "suv");
});

if (failures) {
  console.error(`\n${failures} True North test(s) failed`);
  process.exit(1);
}
console.log("\nAll True North tests passed");
