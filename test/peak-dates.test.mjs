import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, nycToUtc, receipt, RATE_KEYS } from "../api/_trip.mjs";
import { sessionParams, metadataFor } from "../api/_stripe.mjs";
import * as RATES from "../api/_rates.mjs";
import { localById } from "../api/_places.mjs";
import { routeKey, freeKey, signRoute } from "../api/_ticket.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-11-30T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const SITE = "https://www.nycluxride.com";
const REF = "48213591";
const BEFORE = "2026-12-09";
const AFTER = "2026-12-10";
const ALL_IN = ["sedan", "suv", "premium", "first"];
const START = { sedan: 135, suv: 155, premium: 185, first: 235 };
const NEAR = { sedan: 2.5, suv: 3, premium: 3.25, first: 4.5 };
const FAR = { sedan: 4.5, suv: 4.75, premium: 5.5, first: 6.5 };
const HOURLY = { sedan: 110, suv: 130, premium: 150, first: 180 };
const PRINTED = { sedan: { jfk: 176, lga: 153, ewr: 192, teb: 182 }, suv: { jfk: 204, lga: 177, ewr: 219, teb: 207 }, premium: { jfk: 238, lga: 208, ewr: 253, teb: 240 }, first: { jfk: 309, lga: 267, ewr: 321, teb: 303 } };
const FLATS = { jfk: 18500, ewr: 19500 };
const PAIR = { sedan: 22400, suv: 25000, premium: 29000, first: 38700 };
const CAPS = {
  hudson: { suv: 21143, premium: 25143, first: 35429, sedan: 19428 },
  westfield: { suv: 24120, premium: 27450, first: 35991, sedan: 22950 },
  boston: { suv: 87037, premium: 100061, first: 124045, sedan: 78000 },
};
const HAMPTONS = 115297;
const NORTH = {
  "Midtown to Boston": { suv: 108400, premium: 125175, first: 152075, sedan: 100300 },
  "Midtown to Philadelphia": { suv: 53300, premium: 61400, first: 76800, sedan: 48100 },
};
const AREA = { "JFK to Midtown": "jfk-manhattan-10036", "LaGuardia to Midtown": "lga-manhattan-10036", "Newark to Midtown": "ewr-manhattan-10036", "Teterboro to Midtown": "teb-manhattan-10036", "Midtown to JFK, short": "jfk-manhattan-10036", "Newark to JFK": "ewr-jfk", "JFK to Newark": "ewr-jfk", "Newark to JFK at 2 AM": "ewr-jfk", "JFK to Jersey City": "jfk-hudson", "JFK to Bayonne": "jfk-hudson", "LaGuardia to Westfield": "lga-westfield" };
const area = (name, cls, date) => (Object.hasOwn(AREA, name) ? RATES.TRUE_NORTH_CAPS[AREA[name]].totals[cls] - less(date) : Infinity);
const TIMES_SQUARE = "1535 Broadway, New York, NY 10036";
const PLAZA = "768 5th Ave, New York, NY 10019";
const WAINSCOTT = "14 Wainscott Main St, Wainscott, NY 11975";
const GREENWICH = "10 Elm St, Greenwich, CT 06830";
const BROOKLYN = "277 Bedford Ave, Brooklyn, NY 11211";
const SCARSDALE = "2 Popham Rd, Scarsdale, NY 10583";
const PHILADELPHIA = "1500 Market St, Philadelphia, PA 19102";
const BOSTON = "1 Beacon St, Boston, MA 02108";
const JERSEY_CITY = "30 Hudson St, Jersey City, NJ 07302";
const BAYONNE = "1 Broadway, Bayonne, NJ 07002";
const WESTFIELD = "1 Elm St, Westfield, NJ 07090";
const ME = { name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100" };
const CARS = RATE_KEYS.map((key) => {
  const cls = RATES.VEHICLES[key] && RATES.VEHICLES[key].cls === "sprinter" ? "sprinter" : key;
  return { key, cls, vehicle: cls === "sprinter" ? key : "" };
});
const KEPT_CARS = CARS.filter((car) => !ALL_IN.includes(car.key));

const tn = (cls, tenths, states) => {
  const at = Math.max(tenths, 20) / 10;
  const home = states.some((s) => ["NY", "NJ", "CT"].includes(s));
  const near = home ? Math.min(at, 40) - 2 : 0;
  const far = home ? Math.max(at - 40, 0) : at - 2;
  return Math.round(100 * START[cls] + (100 * NEAR[cls] * near * 10 + 100 * FAR[cls] * far * 10) / 10) + (states.includes("NY") && states.includes("NJ") ? 2000 : 0);
};
const less = (date) => (date >= AFTER ? 500 : 1000);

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
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
};
const mock = (fn) => withEnv({ GOOGLE_MOCK: "true" }, fn);
const noGoogle = (fn) => withEnv({ GOOGLE_MOCK: undefined, GOOGLE_MAPS_SERVER_KEY: undefined }, fn);
const stripeSum = (params) => {
  let sum = 0;
  for (let i = 0; params.has(`line_items[${i}][price_data][unit_amount]`); i++) sum += Number(params.get(`line_items[${i}][price_data][unit_amount]`)) * Number(params.get(`line_items[${i}][quantity]`));
  return sum;
};
const airport = (id) => ({ text: localById(id).label, id, point: { address: localById(id).addr } });
const place = (text) => ({ text, id: "", point: { address: text } });
const one = (from, to, date, time = "10:00", extra = {}) => ({ trip_type: "one", from_text: from.text, ...(from.id && { from_id: from.id }), to_text: to.text, ...(to.id && { to_id: to.id }), date, time, passengers: "2", class: "suv", tip: "0", action: "pay", ...extra });
const routeOf = (rides) => signRoute(rides.map(([a, b, date, time, tenths, minutes, tolls]) => [routeKey(a.point, b.point, nycToUtc(date, time).toISOString()), tenths, minutes, ...(Number.isInteger(tolls) ? [tolls] : [])]), NOW);
const resolved = async (input) => {
  const trip = await resolveTrip(readInput(input), { now: NOW });
  assert.deepEqual(checkTrip(trip, NOW, ON).kind, "price", JSON.stringify(input));
  return trip;
};
const priceOf = (trip, car) => priceTrip({ ...trip, class: car.cls, vehicle: car.vehicle }, ON);

const GRID = [
  ["JFK to Midtown", airport("jfk"), place(TIMES_SQUARE), 175, 45, 1276, ["NY"], "kept", "jfk"],
  ["LaGuardia to Midtown", airport("lga"), place(TIMES_SQUARE), 95, 30, 0, ["NY"], "tn"],
  ["Newark to Midtown", airport("ewr"), place(TIMES_SQUARE), 160, 40, 1679, ["NJ", "NY"], "kept", "ewr"],
  ["Teterboro to Midtown", airport("teb"), place(TIMES_SQUARE), 130, 35, 1679, ["NJ", "NY"], "tn"],
  ["Midtown to JFK, short", place(TIMES_SQUARE), airport("jfk"), 90, 25, 0, ["NY"], "kept", "jfk"],
  ["Newark to JFK", airport("ewr"), airport("jfk"), 334, 60, 2366, ["NJ", "NY"], "pair"],
  ["JFK to Newark", airport("jfk"), airport("ewr"), 334, 70, 2366, ["NY", "NJ"], "pair"],
  ["Newark to JFK at 2 AM", airport("ewr"), airport("jfk"), 158, 23, 0, ["NJ", "NY"], "pair"],
  ["JFK to Jersey City", airport("jfk"), place(JERSEY_CITY), 250, 60, 1679, ["NY", "NJ"], "hudson"],
  ["JFK to Bayonne", airport("jfk"), place(BAYONNE), 220, 50, 0, ["NY", "NJ"], "hudson"],
  ["LaGuardia to Westfield", airport("lga"), place(WESTFIELD), 370, 70, 1679, ["NY", "NJ"], "westfield"],
  ["Midtown to Boston", place(TIMES_SQUARE), place(BOSTON), 2580, 290, 1706, ["NY", "MA"], "boston"],
  ["The Plaza to Wainscott", place(PLAZA), place(WAINSCOTT), 987, 150, 694, ["NY"], "hamptons"],
  ["Midtown to Philadelphia", place(TIMES_SQUARE), place(PHILADELPHIA), 975, 120, 1700, ["NY", "PA"], "tn"],
  ["Brooklyn to Scarsdale", place(BROOKLYN), place(SCARSDALE), 254, 48, 0, ["NY"], "tn"],
];

const own = ([, , , tenths, , , states, kind, zone], cls, date) => {
  const priced = tn(cls, tenths, states) - less(date);
  const owner = (own) => (date >= AFTER ? Math.max(own, priced) : own);
  if (kind === "kept") return cls === "suv" ? owner(FLATS[zone]) : priced;
  if (kind === "pair") return owner(PAIR[cls]);
  if (Object.hasOwn(CAPS, kind)) return Math.min(priced, owner(CAPS[kind][cls]));
  if (kind === "hamptons") return Math.round((priced * HAMPTONS) / 100000);
  return priced;
};
const expected = (row, cls, date) => Math.min(Object.hasOwn(NORTH, row[0]) ? Math.min(own(row, cls, date), NORTH[row[0]][cls] - less(date)) : own(row, cls, date), area(row[0], cls, date));

const gridTrip = async (row, date) => {
  const [, from, to, tenths, minutes, tolls] = row;
  return resolved({ ...one(from, to, date), route: routeOf([[from, to, date, "10:00", tenths, minutes, tolls]]) });
};

await test("the rule lives in api/_rates.mjs: True North minus $5 from PEAK_START_DATE 2026-12-10 with no end date, True North minus $10 before it, True North's printed airport prices, and no date or price written in api/_trip.mjs", () => {
  assert.deepEqual([RATES.PEAK_START_DATE, RATES.PEAK_END_DATE, RATES.PEAK_LESS_CENTS, RATES.TRUE_NORTH_LESS_CENTS, RATES.HOURLY_CREDIT_CENTS], ["2026-12-10", null, 500, 1000, 1000]);
  assert.deepEqual(RATES.TRUE_NORTH_AIRPORTS, Object.fromEntries(Object.entries(PRINTED).map(([cls, row]) => [cls, Object.fromEntries(Object.entries(row).map(([zone, dollars]) => [zone, dollars * 100]))])));
  for (const cls of ALL_IN) {
    for (const zone of RATES.AIRPORT_PLACES) {
      const own = cls === "suv" && Object.hasOwn(FLATS, zone) ? FLATS[zone] : (PRINTED[cls][zone] - 10) * 100;
      assert.equal(RATES.AIRPORT_TOTALS[cls][zone], own, `${cls} ${zone}: the rates page total is True North's printed price minus $10, or the owner's flat`);
    }
  }
  const trip = readFileSync(join(ROOT, "api/_trip.mjs"), "utf8");
  for (const text of ["2026-12-10", "2026-12"]) assert.ok(!trip.includes(text), text);
  for (const cents of [20400, 21900, 17600, 30900]) assert.doesNotMatch(trip, new RegExp(`\\b${cents}\\b`), String(cents));
  assert.match(trip, /throw new Error\("peak-config"\)/);
});

await test("every class on the grid trips on December 9 and December 10: the four all-in classes at True North minus $10 and then minus $5, the owner's numbers rising to True North minus $5 only where that is higher, every trip True North prints for its area held at that printed price minus the discount, and Electric Class and every Sprinter unchanged", async () => {
  await mock(async () => {
    let rose = 0;
    let stayed = 0;
    let held = 0;
    for (const row of GRID) {
      const [name, , , , , , , kind] = row;
      const before = await gridTrip(row, BEFORE);
      const after = await gridTrip(row, AFTER);
      for (const cls of ALL_IN) {
        const [was, now] = [priceOf(before, { cls, vehicle: "" }), priceOf(after, { cls, vehicle: "" })];
        assert.deepEqual([was.total, now.total], [expected(row, cls, BEFORE), expected(row, cls, AFTER)], `${name} ${cls}`);
        assert.ok(now.total >= was.total, `${name} ${cls}: never lower on December 10`);
        assert.deepEqual([now.fare + now.fee + now.tolls, was.fare + was.fee + was.tolls], [now.total, was.total], `${name} ${cls}`);
        if (kind !== "tn" && kind !== "hamptons" && (kind !== "kept" || cls === "suv")) now.total === was.total ? stayed++ : rose++;
        if (was.total === area(name, cls, BEFORE) && now.total === area(name, cls, AFTER)) held++;
      }
      for (const car of KEPT_CARS) assert.equal(priceOf(after, car).total, priceOf(before, car).total, `${name} ${car.key} is unchanged`);
    }
    assert.ok(rose >= 20 && stayed >= 3 && held >= 10, `${rose} owner prices rose, ${stayed} stayed, ${held} held at True North's printed price minus the discount on both dates`);
  });
});

await test("the owner's numbers on December 10: the Business SUV $185 and $195 become True North minus $5 on the route when that is higher, up to True North's printed Times Square price minus $5, the Newark and JFK prices rise in every all-in class at 33.4 miles to True North's lower Newark and JFK price minus $5 and stay at 15.8 miles under it, the caps give way to True North minus $5 up to True North's own Boston price minus $5, and the Hamptons keep the factor above True North minus $5", async () => {
  await mock(async () => {
    const jfk = await gridTrip(GRID[0], AFTER);
    assert.deepEqual([priceOf(jfk, { cls: "suv", vehicle: "" }).total, tn("suv", 175, ["NY"]) - 500], [19650, 19650]);
    const short = await gridTrip(GRID[4], AFTER);
    assert.equal(priceOf(short, { cls: "suv", vehicle: "" }).total, 18500, "9.0 miles to JFK keeps the $185, True North minus $5 is lower");
    const ewr = await gridTrip(GRID[2], AFTER);
    assert.deepEqual([priceOf(ewr, { cls: "suv", vehicle: "" }).total, tn("suv", 160, ["NJ", "NY"]) - 500], [20968, 21200], "held at True North's Times Square hotel to Newark Terminal C price, $214.68, minus $5");
    const pair = await gridTrip(GRID[5], AFTER);
    assert.deepEqual(ALL_IN.map((cls) => priceOf(pair, { cls, vehicle: "" }).total), [22354, 25825, 29560, 38236]);
    assert.deepEqual(ALL_IN.map((cls) => tn(cls, 334, ["NJ", "NY"]) - 500), [22850, 26420, 30205, 39130], "True North minus $5 on 33.4 miles is above True North's own lower price minus $5");
    const night = await gridTrip(GRID[7], AFTER);
    assert.deepEqual(ALL_IN.map((cls) => priceOf(night, { cls, vehicle: "" }).total), ALL_IN.map((cls) => Math.min(PAIR[cls], RATES.TRUE_NORTH_CAPS["ewr-jfk"].totals[cls] - 500)));
    assert.deepEqual(ALL_IN.map((cls) => priceOf(night, { cls, vehicle: "" }).total), [22354, 25000, 29000, 38236]);
    const hudson = await gridTrip(GRID[8], AFTER);
    assert.deepEqual([priceOf(hudson, { cls: "suv", vehicle: "" }).total, priceOf(await gridTrip(GRID[8], BEFORE), { cls: "suv", vehicle: "" }).total], [23900, 21143]);
    const boston = await gridTrip(GRID[11], AFTER);
    assert.deepEqual(ALL_IN.map((cls) => priceOf(boston, { cls, vehicle: "" }).total), ALL_IN.map((cls) => Math.min(tn(cls, 2580, ["NY", "MA"]), NORTH["Midtown to Boston"][cls]) - 500));
    assert.deepEqual(ALL_IN.map((cls) => priceOf(boston, { cls, vehicle: "" }).total), [99800, 107900, 124675, 151575], "True North's Boston price minus $5, never True North minus $5 on the longer route");
    const plaza = await gridTrip(GRID[12], AFTER);
    const plazaBefore = await gridTrip(GRID[12], BEFORE);
    assert.deepEqual([priceOf(plazaBefore, { cls: "suv", vehicle: "" }).total, priceOf(plaza, { cls: "suv", vehicle: "" }).total], [62010, 62587]);
    assert.ok(priceOf(plaza, { cls: "suv", vehicle: "" }).total > tn("suv", 987, ["NY"]) - 500);
  });
});

await test("with no route, the airport rides on December 10 cost True North's printed price from Times Square minus $5 in the four all-in classes, the Business SUV too, and never more than the lowest price True North prints from Times Square to that airport minus the discount, keep their tolls line, and Electric Class and the Sprinters keep their flat totals", async () => {
  await noGoogle(async () => {
    for (const zone of RATES.AIRPORT_PLACES) {
      for (const [from, to] of [[place(TIMES_SQUARE), airport(zone)], [airport(zone), place(TIMES_SQUARE)]]) {
        const before = await resolved(one(from, to, BEFORE));
        const after = await resolved(one(from, to, AFTER));
        assert.ok(!before.legs[0].ride && !after.legs[0].ride, zone);
        for (const cls of ALL_IN) {
          const [was, now] = [priceOf(before, { cls, vehicle: "" }), priceOf(after, { cls, vehicle: "" })];
          const lowest = RATES.TRUE_NORTH_CAPS[`${zone}-manhattan-10036`].totals[cls];
          assert.deepEqual([was.total, now.total, now.tolls, now.lines.reduce((sum, item) => sum + item.cents, 0)], [Math.min(RATES.AIRPORT_TOTALS[cls][zone], lowest - 1000), Math.min(PRINTED[cls][zone] * 100, lowest) - 500, was.tolls, now.total], `${cls} ${zone}`);
        }
        for (const car of KEPT_CARS) assert.equal(priceOf(after, car).total, RATES.AIRPORT_TOTALS[car.key][zone], `${car.key} ${zone}`);
      }
    }
  });
});

await test("a Business SUV ride between Manhattan and JFK with a stop on December 10 pays the higher of the $185 and the whole route at True North minus $5, plus the $20 stop fee", async () => {
  await mock(async () => {
    const park = "200 Park Ave, New York, NY 10166";
    for (const [tenths, date, total] of [[100, BEFORE, 18500 + 2000], [100, AFTER, 18500 + 2000], [160, BEFORE, tn("suv", 160, ["NY"]) - 1000 + 2000], [160, AFTER, tn("suv", 160, ["NY"]) - 500 + 2000]]) {
      const input = { ...one(place(TIMES_SQUARE), airport("jfk"), date, "10:00", { stop1_text: park }), route: signRoute([[routeKey({ address: TIMES_SQUARE }, airport("jfk").point, nycToUtc(date, "10:00").toISOString(), [{ address: park }]), tenths, 40]], NOW) };
      const price = priceTrip(await resolved(input), ON);
      assert.deepEqual([price.total, price.stops], [total, 2000], `${tenths / 10} miles on ${date}`);
    }
  });
});

await test("hourly uses the start date: exactly $10 under True North on December 9 and exactly $5 under on December 10 at every length from 3 to 12 hours in every all-in vehicle, while Electric Class and the Sprinters keep their hourly prices", async () => {
  for (const [cls, vehicle] of [["sedan", "sedan"], ["suv", "suv-suburban"], ["suv", "suv-denali"], ["suv", "suv-navigator"], ["premium", "premium"], ["first", "first"]]) {
    for (let hours = 3; hours <= 12; hours++) {
      for (const date of [BEFORE, AFTER]) {
        const trip = await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "2", hours: String(hours), class: cls, vehicle, tip: "0", action: "pay" });
        const price = priceTrip(trip, ON);
        assert.deepEqual([price.total, price.fare + price.fee, price.lines.reduce((sum, item) => sum + item.cents, 0)], [HOURLY[cls] * hours * 100 - less(date), price.total, price.total], `${vehicle} ${hours} hours on ${date}`);
      }
    }
  }
  for (const vehicle of ["electric", ...Object.keys(RATES.VEHICLES).filter((key) => RATES.VEHICLES[key].cls === "sprinter")]) {
    for (const hours of [3, 4, 8]) {
      const [before, after] = await Promise.all([BEFORE, AFTER].map(async (date) => priceTrip(await resolveTrip(readInput({ trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "2", hours: String(hours), class: RATES.VEHICLES[vehicle].cls, vehicle, tip: "0", action: "pay" }), { now: NOW }), ON)));
      assert.equal(after.total, before.total, `${vehicle} ${hours} hours`);
    }
  }
});

await test("the date is read in New York time: 11:59 PM on December 9 is before the change though it is December 10 in UTC, midnight and 12:01 AM on December 10 are after it, for a ride and for an hourly start", async () => {
  assert.ok(nycToUtc(BEFORE, "23:59").toISOString().startsWith("2026-12-10T04:59"));
  await mock(async () => {
    for (const [date, time, minus] of [[BEFORE, "23:59", 1000], [AFTER, "00:00", 500], [AFTER, "00:01", 500], [AFTER, "23:59", 500], ["2026-12-11", "00:01", 500], ["2030-06-01", "10:00", 500]]) {
      const trip = await resolveTrip(readInput({ ...one(place(TIMES_SQUARE), place(GREENWICH), date, time), route: routeOf([[place(TIMES_SQUARE), place(GREENWICH), date, time, 306, 55, 0]]) }), { now: NOW });
      for (const cls of ALL_IN) assert.equal(priceTrip({ ...trip, class: cls }, ON).total, tn(cls, 306, ["NY", "CT"]) - minus, `${cls} ${date} ${time}`);
    }
  });
  for (const [date, time, minus] of [[BEFORE, "23:30", 1000], [AFTER, "00:01", 500]]) {
    const trip = await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date, time, passengers: "2", hours: "8", class: "suv", vehicle: "suv-suburban", tip: "0", action: "pay" });
    assert.equal(priceTrip(trip, ON).total, 8 * 13000 - minus, `${date} ${time}, 8 hours`);
  }
});

await test("a round trip with legs on both sides of the date prices each leg by its own date: out on December 9 and back on December 10, also across midnight, on a distance ride and on the Business SUV $185 to JFK, and Electric Class and the Sprinters pay what both legs on December 9 cost", async () => {
  await mock(async () => {
    const [ts, greenwich, jfk] = [place(TIMES_SQUARE), place(GREENWICH), airport("jfk")];
    const round = (from, to, out, back, tenths) => {
      const rides = [[from, to, ...out, tenths, 55, 0], [to, from, ...back, tenths, 55, 0]];
      return resolved({ ...one(from, to, out[0], out[1], { return: "1", return_date: back[0], return_time: back[1] }), route: signRoute([...rides.map(([a, b, date, time, t, minutes, tolls]) => [routeKey(a.point, b.point, nycToUtc(date, time).toISOString()), t, minutes, tolls]), [freeKey([from.point, to.point]), tenths, 50], [freeKey([to.point, from.point]), tenths, 50]], NOW) });
    };
    for (const [out, back] of [[[BEFORE, "10:00"], [AFTER, "18:00"]], [[BEFORE, "23:00"], [AFTER, "00:30"]]]) {
      const trip = await round(ts, greenwich, out, back, 306);
      const same = await round(ts, greenwich, out, [BEFORE, "23:50"], 306);
      for (const cls of ALL_IN) {
        const price = priceTrip({ ...trip, class: cls }, ON);
        assert.deepEqual([price.legs.map((item) => item.total), price.total], [[tn(cls, 306, ["NY", "CT"]) - 1000, tn(cls, 306, ["NY", "CT"]) - 500], 2 * tn(cls, 306, ["NY", "CT"]) - 1500], `${cls} ${out} ${back}`);
      }
      for (const car of KEPT_CARS) assert.equal(priceOf(trip, car).total, priceOf(same, car).total, `${car.key} ${out} ${back}`);
    }
    const flat = await round(ts, jfk, [BEFORE, "10:00"], [AFTER, "18:00"], 175);
    assert.deepEqual(priceOf(flat, { cls: "suv", vehicle: "" }).legs.map((item) => item.total), [18500, tn("suv", 175, ["NY"]) - 500], "the $185 out, True North minus $5 back");
    assert.deepEqual(priceOf(flat, { cls: "sedan", vehicle: "" }).legs.map((item) => item.total), [tn("sedan", 175, ["NY"]) - 1000, tn("sedan", 175, ["NY"]) - 500]);
    const later = await round(ts, jfk, [AFTER, "10:00"], ["2026-12-12", "18:00"], 175);
    assert.deepEqual(priceOf(later, { cls: "suv", vehicle: "" }).legs.map((item) => item.total), [19650, 19650]);
  });
});

await test("Stripe gets line items that add up to the total and metadata[total_cents] equal to it on December 10 bookings, with the same metadata keys as on December 9, and the receipt rebuilt from the metadata adds up to the total", async () => {
  await mock(async () => {
    const [ts, greenwich, jfk, ewr] = [place(TIMES_SQUARE), place(GREENWICH), airport("jfk"), airport("ewr")];
    const bookings = (date) => [
      ["a distance ride with a 20% gratuity", { ...one(ts, greenwich, date, "10:00", { tip: "20", ...ME }), route: routeOf([[ts, greenwich, date, "10:00", 306, 55, 1706]]) }],
      ["the Business SUV from JFK with meet and greet and 15%", { ...one(jfk, ts, date, "10:00", { meet: "1", tip: "15", flight: "DL 401", ...ME }), route: routeOf([[jfk, ts, date, "10:00", 175, 45, 1276]]) }],
      ["Newark to JFK in First Class", { ...one(ewr, jfk, date, "10:00", { class: "first", ...ME }), route: routeOf([[ewr, jfk, date, "10:00", 334, 60, 2366]]) }],
      ["The Plaza to Wainscott with a child seat", { ...one(place(PLAZA), place(WAINSCOTT), date, "10:00", { booster_seats: "1", ...ME }), route: routeOf([[place(PLAZA), place(WAINSCOTT), date, "10:00", 987, 150, 694]]) }],
      ["JFK to Jersey City in the Business Premium SUV", { ...one(jfk, place(JERSEY_CITY), date, "10:00", { class: "premium", ...ME }), route: routeOf([[jfk, place(JERSEY_CITY), date, "10:00", 250, 60, 0]]) }],
      ["a round trip back on December 11", { ...one(ts, greenwich, date, "10:00", { return: "1", return_date: "2026-12-11", return_time: "18:00", class: "sedan", tip: "10", ...ME }), route: routeOf([[ts, greenwich, date, "10:00", 306, 55, 0], [greenwich, ts, "2026-12-11", "18:00", 306, 55, 0]]) }],
      ["5 hours in First Class with 20%", { trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "2", hours: "5", class: "first", tip: "20", action: "pay", ...ME }],
    ];
    const before = new Map();
    for (const [name, input] of bookings(BEFORE)) {
      const trip = await resolved(input);
      before.set(name, { total: priceTrip(trip, ON).total, keys: [...new Set([...sessionParams(trip, priceTrip(trip, ON), REF, ON, NOW, SITE).keys()].filter((k) => k.startsWith("metadata[")))].sort() });
    }
    for (const [name, input] of bookings(AFTER)) {
      const trip = await resolved(input);
      const price = priceTrip(trip, ON);
      const params = sessionParams(trip, price, REF, ON, NOW, SITE);
      assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]"))], [price.total, price.total], name);
      assert.ok(price.total > before.get(name).total, `${name}: ${before.get(name).total} then ${price.total}`);
      assert.deepEqual([...new Set([...params.keys()].filter((k) => k.startsWith("metadata[")))].sort(), before.get(name).keys, `${name}: no new metadata keys`);
      const after = receipt(metadataFor(trip, price, REF), ON);
      assert.equal(after.lines.reduce((sum, item) => sum + item.cents, 0), price.total, name);
    }
  });
});

await test("rates.html keeps its tables and its one plain line, in the airport section and in the OfferCatalog JSON-LD alike, saying prices are higher for rides from the month and day of PEAK_START_DATE and that the booking page shows the exact price", () => {
  const html = readFileSync(join(ROOT, "rates.html"), "utf8");
  const doc = new JSDOM(html).window.document;
  const line = "Prices are higher for rides from December 10. The booking page shows the exact price.";
  const [, month, day] = RATES.PEAK_START_DATE.split("-").map(Number);
  assert.ok(line.includes(`${new Date(Date.UTC(2026, month - 1, day)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} ${day}.`));
  assert.deepEqual([...doc.querySelectorAll("#airport p")].filter((p) => p.textContent.includes("December")).map((p) => p.textContent.replace(/\s+/g, " ").trim()), ["Airport rides to or from a place outside New York City show the total before you pay, with tolls in the price. Before December 10, some have a fixed price.", line]);
  assert.equal(html.split(line).length - 1, 2, "once on the page and once in the JSON-LD");
  const nodes = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []);
  assert.equal(nodes.find((n) => n["@type"] === "OfferCatalog").description, line);
  assert.doesNotMatch(line, /[–—;]/);
});

await test("every rates.html sentence that shows an all-in price or calls a price fixed, flat or capped is true before and from December 10: it says for rides before December 10, in the page and in the JSON-LD alike, and nothing on the page says the owner's numbers hold from December 10", () => {
  const doc = new JSDOM(readFileSync(join(ROOT, "rates.html"), "utf8")).window.document;
  const squash = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const BEFORE_TEN = /\b[Bb]efore December 10\b/;
  for (const id of ["airport-caption", "hourly-caption", "routes-caption", "pair-caption"]) assert.match(squash(doc.getElementById(id)), BEFORE_TEN, id);
  const sentences = (text) => text.split(/(?<=\.)\s+/);
  const body = doc.querySelector("main").cloneNode(true);
  for (const el of body.querySelectorAll("table tbody, table thead, #sprinter-rates, #sprinter-hourly, #waiting-rates, script")) el.remove();
  const claims = sentences(squash(body)).filter((t) => /never costs more|one fixed price|one flat price|fixed price|\$\d/.test(t));
  const ADD_ONS = /\$(20|25|45|1\.20)\b|per seat|per small dog|Each stop adds|Sprinter|Electric Class and Luxury Sprinter have/;
  const open = claims.filter((t) => !BEFORE_TEN.test(t) && !ADD_ONS.test(t));
  assert.deepEqual(open, [], "a price or a fixed price with no date");
  assert.equal(claims.filter((t) => BEFORE_TEN.test(t)).length, 10, String(claims.filter((t) => BEFORE_TEN.test(t)).length));
  const nodes = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []);
  const faq = nodes.find((n) => n["@type"] === "FAQPage").mainEntity;
  assert.deepEqual(faq.map((q) => q.acceptedAnswer.text), [...doc.querySelectorAll("#faq .acc__body, .acc__body")].map(squash).slice(0, faq.length));
  for (const q of faq) if (/\$\d/.test(q.acceptedAnswer.text)) assert.match(q.acceptedAnswer.text, BEFORE_TEN, q.name);
  const ALL_IN_NAMES = ["Business SUV", "Business Premium SUV", "First Class", "Executive Sedan"];
  const offers = nodes.find((n) => n["@type"] === "OfferCatalog").itemListElement.filter((o) => ALL_IN_NAMES.includes(o.name.split(", ").at(-1)));
  assert.equal(offers.length, 4 * 4 + 4 + 4 + 4);
  for (const offer of offers) assert.match(offer.description, /for rides before December 10, /, offer.name);
});

if (failures) {
  console.error(`\n${failures} peak date test(s) failed`);
  process.exit(1);
}
console.log("\nAll peak date tests passed");
