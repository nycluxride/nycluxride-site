import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, cpSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, nycToUtc, receipt, classReason, RATE_KEYS } from "../api/_trip.mjs";
import { sessionParams, metadataFor } from "../api/_stripe.mjs";
import * as RATES from "../api/_rates.mjs";
import { localById } from "../api/_places.mjs";
import { routeKey, freeKey, signRoute } from "../api/_ticket.mjs";
import { vipWant } from "./vip-lib.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-11-30T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const SITE = "https://www.nycluxride.com";
const REF = "48213591";
const BEFORE = "2026-12-09";
const LATER = ["2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"];
const DATES = [BEFORE, ...LATER];
const LESS = 1000;
const ALL_IN = ["sedan", "suv", "premium", "first"];
const START = { sedan: 135, suv: 155, premium: 185, first: 235 };
const NEAR = { sedan: 2.5, suv: 3, premium: 3.25, first: 4.5 };
const FAR = { sedan: 4.5, suv: 4.75, premium: 5.5, first: 6.5 };
const HOURLY = { sedan: 110, suv: 130, premium: 150, first: 180 };
const PRINTED = { sedan: { jfk: 176, lga: 153, ewr: 192, teb: 182, hpn: 216 }, suv: { jfk: 204, lga: 177, ewr: 219, teb: 207, hpn: 250.7 }, premium: { jfk: 238, lga: 208, ewr: 253, teb: 240, hpn: 288.68 }, first: { jfk: 309, lga: 267, ewr: 321, teb: 303, hpn: 378.55 } };
const FLATS = { jfk: 18500, ewr: 19500 };
const KEPT = { jfk: { suv: 18500, sedan: 17000, first: 31000 }, ewr: { suv: 19000, premium: 22500, sedan: 17500 } };
const OWNER = { jfk: { sedan: 17000, first: 31000 }, ewr: { suv: 19000, premium: 22500, sedan: 17500 }, hpn: { sedan: 25000, suv: 29000, premium: 32500, first: 42000 } };
const OWN_HOURLY = { sedan: 8500, "suv-suburban": 9500, "suv-denali": 10000, "suv-navigator": 10000, premium: 10500, vip: 15000 };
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
const area = (name, cls) => (Object.hasOwn(AREA, name) ? RATES.TRUE_NORTH_CAPS[AREA[name]].totals[cls] - LESS : Infinity);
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
const FLAT_CARS = CARS.filter((car) => Object.hasOwn(RATES.CARD_RATES, car.key));
const sameAnswer = (before, later, car, label) => {
  assert.deepEqual([classReason(before, car.cls), classReason(later, car.cls)], ["", ""], label);
  const total = vipWant(before);
  assert.deepEqual([priceOf(before, car).total, priceOf(later, car).total, vipWant(later)], [total, total, total], label);
  return total;
};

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

const own = ([, , , tenths, , , states, kind, zone], cls) => {
  const priced = tn(cls, tenths, states) - LESS;
  if (kind === "kept") return Object.hasOwn(KEPT[zone], cls) ? KEPT[zone][cls] : priced;
  if (kind === "pair") return PAIR[cls];
  if (Object.hasOwn(CAPS, kind)) return Math.min(priced, CAPS[kind][cls]);
  if (kind === "hamptons") return Math.round((priced * HAMPTONS) / 100000);
  return priced;
};
const ownerFlat = (row, cls) => (row[7] === "kept" && Object.hasOwn(OWNER[row[8]], cls) ? OWNER[row[8]][cls] : 0);
const expected = (row, cls) => Math.max(ownerFlat(row, cls), Math.min(Object.hasOwn(NORTH, row[0]) ? Math.min(own(row, cls), NORTH[row[0]][cls] - LESS) : own(row, cls), area(row[0], cls)));

const gridTrip = async (row, date) => {
  const [, from, to, tenths, minutes, tolls] = row;
  return resolved({ ...one(from, to, date), route: routeOf([[from, to, date, "10:00", tenths, minutes, tolls]]) });
};

await test("the rise is off: PEAK_START_DATE and PEAK_END_DATE in api/_rates.mjs are null, so no date gets True North minus $5, while True North minus $10, PEAK_LESS_CENTS, True North's printed airport prices and the owner's numbers stay in api/_rates.mjs, and no date or price is written in api/_trip.mjs", () => {
  assert.deepEqual([RATES.PEAK_START_DATE, RATES.PEAK_END_DATE, RATES.PEAK_LESS_CENTS, RATES.TRUE_NORTH_LESS_CENTS, RATES.HOURLY_CREDIT_CENTS], [null, null, 500, 1000, 1000]);
  assert.deepEqual(RATES.OWNER_FLATS, { suv: { ewr: OWNER.ewr.suv, hpn: OWNER.hpn.suv }, premium: { ewr: OWNER.ewr.premium, hpn: OWNER.hpn.premium }, sedan: { jfk: OWNER.jfk.sedan, ewr: OWNER.ewr.sedan, hpn: OWNER.hpn.sedan }, first: { jfk: OWNER.jfk.first, hpn: OWNER.hpn.first } });
  assert.deepEqual(Object.fromEntries(Object.keys(OWN_HOURLY).map((key) => [key, RATES.VEHICLES[key].hourly])), OWN_HOURLY);
  assert.deepEqual(RATES.TRUE_NORTH_AIRPORTS, Object.fromEntries(Object.entries(PRINTED).map(([cls, row]) => [cls, Object.fromEntries(Object.entries(row).map(([zone, dollars]) => [zone, Math.round(dollars * 100)]))])));
  for (const cls of ALL_IN) {
    for (const zone of RATES.AIRPORT_PLACES) {
      const own = cls === "suv" && Object.hasOwn(FLATS, zone) ? FLATS[zone] : Math.round((PRINTED[cls][zone] - 10) * 100);
      assert.equal(RATES.AIRPORT_TOTALS[cls][zone], own, `${cls} ${zone}: the rates page total is True North's printed price minus $10, or the owner's flat`);
    }
  }
  const trip = readFileSync(join(ROOT, "api/_trip.mjs"), "utf8");
  for (const text of ["2026-12-10", "2026-12"]) assert.ok(!trip.includes(text), text);
  for (const cents of [20400, 21900, 17600, 30900]) assert.doesNotMatch(trip, new RegExp(`\\b${cents}\\b`), String(cents));
  assert.match(trip, /throw new Error\("peak-config"\)/);
});

const withPeak = async (start, end, fn) => {
  const dir = mkdtempSync(join(tmpdir(), "nlr-peak-"));
  try {
    for (const name of readdirSync(join(ROOT, "api")).filter((file) => file.endsWith(".mjs"))) cpSync(join(ROOT, "api", name), join(dir, name));
    const rates = readFileSync(join(dir, "_rates.mjs"), "utf8");
    const set = rates.replace("export const PEAK_START_DATE = null;", `export const PEAK_START_DATE = ${JSON.stringify(start)};`).replace("export const PEAK_END_DATE = null;", `export const PEAK_END_DATE = ${JSON.stringify(end)};`);
    assert.equal(set.includes(`export const PEAK_START_DATE = ${JSON.stringify(start)};`) && set.includes(`export const PEAK_END_DATE = ${JSON.stringify(end)};`), true, "the copy has the dates");
    writeFileSync(join(dir, "_rates.mjs"), set);
    return await fn(await import(pathToFileURL(join(dir, "_trip.mjs")).href));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

await test("the load check of api/_trip.mjs, run on a copy of api/ with other dates in api/_rates.mjs: null with no end date loads, a malformed PEAK_START_DATE, an end date with no start and an end before the start throw peak-config, and PEAK_START_DATE 2026-12-10 brings back the rise exactly as it was, the Newark Business SUV from Times Square $190.00 on December 9 and $209.68 on December 10", async () => {
  for (const [start, end] of [["2026-13-01", null], ["2026-12-32", null], ["2026-02-29", null], ["12/10/2026", null], ["2026-12-1", null], ["", null], [20261210, null], [null, "2026-12-31"], ["2026-12-10", "2026-12-09"], ["2026-12-10", "2026-12-40"]]) {
    await assert.rejects(withPeak(start, end, async () => {}), /peak-config/, JSON.stringify([start, end]));
  }
  const trip = async (mod, from, to, date) => mod.resolveTrip(mod.readInput(one(from, to, date)), { now: NOW });
  const totals = (mod, trip) => ["sedan", "suv", "premium", "first", "electric"].map((cls) => mod.priceTrip({ ...trip, class: cls }, mod.readSettings({ PAYMENTS_ENABLED: "true" })).total);
  await noGoogle(async () => {
    await withPeak(null, null, async (mod) => {
      for (const date of DATES) assert.deepEqual(totals(mod, await trip(mod, place(TIMES_SQUARE), airport("ewr"), date)), [17500, 19000, 22500, 30452, 25000], date);
    });
    await withPeak("2026-12-10", null, async (mod) => {
      assert.deepEqual(totals(mod, await trip(mod, place(TIMES_SQUARE), airport("ewr"), BEFORE)), [17500, 19000, 22500, 30452, 25000]);
      assert.deepEqual(totals(mod, await trip(mod, place(TIMES_SQUARE), airport("ewr"), "2026-12-10")), [18307, 20968, 24299, 30952, 25000]);
      assert.deepEqual(totals(mod, await trip(mod, place(TIMES_SQUARE), airport("jfk"), "2026-12-23")), [17078, 19893, 23300, 31000, 25000]);
      const hours = mod.priceTrip(await mod.resolveTrip(mod.readInput({ trip_type: "hour", from_text: TIMES_SQUARE, date: "2026-12-10", time: "10:00", passengers: "2", hours: "3", class: "sedan", vehicle: "sedan", tip: "0", action: "pay" }), { now: NOW }), ON);
      assert.equal(hours.total, 32500, "3 hours in the Executive Sedan at True North minus $5");
    });
    await withPeak("2026-12-10", "2026-12-31", async (mod) => {
      assert.deepEqual(totals(mod, await trip(mod, place(TIMES_SQUARE), airport("ewr"), "2027-01-01")), [17500, 19000, 22500, 30452, 25000], "after the end date");
    });
  });
});

await test("every class on the grid trips costs on December 10, 23 and 31 and on June 1, 2027 exactly what it costs on December 9: the four all-in classes at True North minus $10, the owner's numbers where they are, every trip True North prints for its area held at that printed price minus $10 apart from the owner's Executive Sedan $170 and First Class $310 between Manhattan and JFK and his Business SUV $190, Business Premium SUV $225 and Executive Sedan $175 between Manhattan and Newark, which no cap lowers, and Electric Class and every Sprinter unchanged", async () => {
  await mock(async () => {
    let held = 0;
    let flat = 0;
    for (const row of GRID) {
      const [name] = row;
      const before = await gridTrip(row, BEFORE);
      for (const date of LATER) {
        const later = await gridTrip(row, date);
        for (const cls of ALL_IN) {
          const [was, now] = [priceOf(before, { cls, vehicle: "" }), priceOf(later, { cls, vehicle: "" })];
          assert.deepEqual([was.total, now.total], [expected(row, cls), expected(row, cls)], `${name} ${cls} ${date}`);
          assert.deepEqual([now.fare, now.fee, now.tolls, now.lines], [was.fare, was.fee, was.tolls, was.lines], `${name} ${cls} ${date}`);
          assert.equal(now.fare + now.fee + now.tolls, now.total, `${name} ${cls} ${date}`);
          if (now.total === area(name, cls)) held++;
        }
        for (const car of KEPT_CARS.filter((car) => !FLAT_CARS.includes(car))) assert.equal(priceOf(later, car).total, priceOf(before, car).total, `${name} ${car.key} ${date} is unchanged`);
        for (const car of FLAT_CARS) if (sameAnswer(before, later, car, `${name} ${car.key} ${date}`) === 35000) flat++;
      }
    }
    assert.ok(held >= 10 * LATER.length, `${held} held at True North's printed price minus $10`);
    assert.equal(flat, 7 * LATER.length * FLAT_CARS.length, "the VIP First Class SUV costs its one $350 between New York City and each of the four airports, and its own card's price on every other trip of the grid");
  });
});

await test("the owner's numbers hold on every date: JFK and Newark to Times Square in the Business SUV $185 and $190, the Newark and JFK pair at 33.4 and 15.8 miles, the Jersey City and Hoboken cap, the owner's Boston prices and the Hamptons factor on True North minus $10, where production had True North minus $5 from December 10", async () => {
  await mock(async () => {
    const shown = async (row, date) => {
      const trip = await gridTrip(row, date);
      return ALL_IN.map((cls) => priceOf(trip, { cls, vehicle: "" }).total);
    };
    for (const date of DATES) {
      for (const [i, want] of [[0, [17000, 18500, 22538, 31000]], [4, [17000, 18500, 19775, 31000]], [2, [17500, 19000, 22500, 30452]], [5, [21854, 25000, 29000, 37736]], [7, [21854, 25000, 29000, 37736]], [8, [19428, 21143, 25143, 34850]], [11, [78000, 87037, 100061, 124045]], [12, [55821, 62010, 71640, 89649]]]) {
        assert.deepEqual(await shown(GRID[i], date), want, `${GRID[i][0]} ${date}`);
      }
    }
    assert.deepEqual([tn("suv", 175, ["NY"]) - LESS, tn("suv", 160, ["NJ", "NY"]) - LESS], [19150, 20700], "True North minus $10 on the route is above the owner's $185 and $190, which still hold");
    assert.deepEqual(ALL_IN.map((cls) => tn(cls, 334, ["NJ", "NY"]) - LESS), [22350, 25920, 29705, 38630], "and above the Newark and JFK prices");
  });
});

await test("with no route, the airport rides from and to Times Square cost the same on every date in the four all-in classes, the rates page total held at True North's lowest Times Square price minus $10, the owner's Executive Sedan $170 and First Class $310 at JFK and Business SUV $190, Business Premium SUV $225 and Executive Sedan $175 at Newark exactly, with their tolls line, and Electric Class, the VIP First Class SUV and the Sprinters keep their flat totals", async () => {
  await noGoogle(async () => {
    for (const zone of RATES.AIRPORT_PLACES) {
      for (const [from, to] of [[place(TIMES_SQUARE), airport(zone)], [airport(zone), place(TIMES_SQUARE)]]) {
        const before = await resolved(one(from, to, BEFORE));
        assert.ok(!before.legs[0].ride, zone);
        for (const date of LATER) {
          const later = await resolved(one(from, to, date));
          assert.ok(!later.legs[0].ride, zone);
          for (const cls of ALL_IN) {
            const [was, now] = [priceOf(before, { cls, vehicle: "" }), priceOf(later, { cls, vehicle: "" })];
            const lowest = RATES.TRUE_NORTH_CAPS[`${zone}-manhattan-10036`].totals[cls];
            const flat = Object.hasOwn(OWNER, zone) && Object.hasOwn(OWNER[zone], cls) ? OWNER[zone][cls] : 0;
            const want = flat || Math.min(RATES.AIRPORT_TOTALS[cls][zone], lowest - LESS);
            assert.deepEqual([was.total, now.total, now.tolls, now.lines.reduce((sum, item) => sum + item.cents, 0)], [want, want, was.tolls, now.total], `${cls} ${zone} ${date}`);
            if (flat) assert.equal(now.total, flat, `${cls} ${zone} ${date}: the owner's price`);
          }
          for (const car of KEPT_CARS.filter((car) => Object.hasOwn(RATES.AIRPORT_TOTALS[car.key], zone))) assert.equal(priceOf(later, car).total, RATES.AIRPORT_TOTALS[car.key][zone], `${car.key} ${zone} ${date}`);
        }
      }
    }
  });
});

await test("a Business SUV ride between Manhattan and JFK with a stop pays the higher of the $185 and the whole route at True North minus $10, plus the $20 stop fee, on every date", async () => {
  await mock(async () => {
    const park = "200 Park Ave, New York, NY 10166";
    for (const date of DATES) {
      for (const [tenths, total] of [[100, 18500 + 2000], [160, tn("suv", 160, ["NY"]) - LESS + 2000]]) {
        const input = { ...one(place(TIMES_SQUARE), airport("jfk"), date, "10:00", { stop1_text: park }), route: signRoute([[routeKey({ address: TIMES_SQUARE }, airport("jfk").point, nycToUtc(date, "10:00").toISOString(), [{ address: park }]), tenths, 40]], NOW) };
        const price = priceTrip(await resolved(input), ON);
        assert.deepEqual([price.total, price.stops], [total, 2000], `${tenths / 10} miles on ${date}`);
      }
    }
  });
});

const hourlyWant = (vehicle, hours) => {
  const rate = RATES.VEHICLES[vehicle].hourly;
  if (Object.hasOwn(OWN_HOURLY, vehicle)) return (OWN_HOURLY[vehicle] * hours * 112) / 100;
  if (vehicle === "first") return HOURLY.first * hours * 100 - LESS;
  return rate * hours + Math.round((rate * hours * 12) / 100);
};

await test("hourly in every vehicle at every length from its minimum to 12 hours costs the same on December 9, 10, 23 and 31 and on June 1, 2027: the owner's rate plus the 12% service fee with no credit in the Executive Sedan, all three Business SUVs, the Business Premium SUV and the VIP First Class SUV, $85, $95, $100, $100, $105 and $150 an hour, exactly $10 under True North in First Class, and Electric Class and the Sprinters at their hourly rate plus the service fee", async () => {
  let checked = 0;
  for (const vehicle of Object.keys(RATES.VEHICLES)) {
    for (let hours = RATES.VEHICLES[vehicle].minHours || RATES.HOURS.min; hours <= RATES.HOURS.max; hours++) {
      const totals = [];
      for (const date of DATES) {
        const trip = await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "2", hours: String(hours), class: RATES.VEHICLES[vehicle].cls, vehicle, sprinter: RATES.VEHICLES[vehicle].cls === "sprinter" ? vehicle : "", tip: "0", action: "pay" });
        assert.equal(trip.vehicle, vehicle);
        const price = priceTrip(trip, ON);
        assert.deepEqual([price.total, price.fare + price.fee, price.lines.reduce((sum, item) => sum + item.cents, 0)], [hourlyWant(vehicle, hours), price.total, price.total], `${vehicle} ${hours} hours on ${date}`);
        if (Object.hasOwn(OWN_HOURLY, vehicle)) assert.deepEqual([price.fare, price.fee], [OWN_HOURLY[vehicle] * hours, (OWN_HOURLY[vehicle] * hours * 12) / 100], `${vehicle} ${hours} hours on ${date}`);
        totals.push([price.fare, price.fee]);
        checked++;
      }
      assert.ok(totals.every((each) => each[0] === totals[0][0] && each[1] === totals[0][1]), `${vehicle} ${hours} hours`);
    }
  }
  assert.equal(checked, (8 * 10 + 6 * 9) * DATES.length);
  assert.deepEqual(["sedan", "suv-suburban", "suv-denali", "suv-navigator", "premium", "first"].map((vehicle) => hourlyWant(vehicle, 3)), [28560, 31920, 33600, 33600, 35280, 53000]);
});

await test("the date read in New York time changes nothing: 11:59 PM on December 9, which is December 10 in UTC, midnight, 12:01 AM and 11:59 PM on December 10, 12:01 AM on December 11 and June 1, 2030 all price at True North minus $10, for a ride and for an hourly start", async () => {
  assert.ok(nycToUtc(BEFORE, "23:59").toISOString().startsWith("2026-12-10T04:59"));
  await mock(async () => {
    for (const [date, time] of [[BEFORE, "23:59"], ["2026-12-10", "00:00"], ["2026-12-10", "00:01"], ["2026-12-10", "23:59"], ["2026-12-11", "00:01"], ["2030-06-01", "10:00"]]) {
      const trip = await resolveTrip(readInput({ ...one(place(TIMES_SQUARE), place(GREENWICH), date, time), route: routeOf([[place(TIMES_SQUARE), place(GREENWICH), date, time, 306, 55, 0]]) }), { now: NOW });
      for (const cls of ALL_IN) assert.equal(priceTrip({ ...trip, class: cls }, ON).total, tn(cls, 306, ["NY", "CT"]) - LESS, `${cls} ${date} ${time}`);
    }
  });
  for (const [date, time] of [[BEFORE, "23:30"], ["2026-12-10", "00:01"]]) {
    const trip = await resolved({ trip_type: "hour", from_text: TIMES_SQUARE, date, time, passengers: "2", hours: "8", class: "suv", vehicle: "suv-suburban", tip: "0", action: "pay" });
    assert.equal(priceTrip(trip, ON).total, (8 * 9500 * 112) / 100, `${date} ${time}, 8 hours`);
  }
});

await test("a round trip with the return on December 10, also across midnight, or on December 23 or 31 or in June 2027 prices both legs like December 9: a distance ride at True North minus $10 both ways, the Business SUV $185, the Executive Sedan $170, First Class $310 and the VIP First Class SUV $350 to JFK both ways, and Electric Class and the Sprinters what both legs on December 9 cost", async () => {
  await mock(async () => {
    const [ts, greenwich, jfk] = [place(TIMES_SQUARE), place(GREENWICH), airport("jfk")];
    const round = (from, to, out, back, tenths) => {
      const rides = [[from, to, ...out, tenths, 55, 0], [to, from, ...back, tenths, 55, 0]];
      return resolved({ ...one(from, to, out[0], out[1], { return: "1", return_date: back[0], return_time: back[1] }), route: signRoute([...rides.map(([a, b, date, time, t, minutes, tolls]) => [routeKey(a.point, b.point, nycToUtc(date, time).toISOString()), t, minutes, tolls]), [freeKey([from.point, to.point]), tenths, 50], [freeKey([to.point, from.point]), tenths, 50]], NOW) });
    };
    const same = await round(ts, greenwich, [BEFORE, "10:00"], [BEFORE, "23:50"], 306);
    for (const [out, back] of [[[BEFORE, "10:00"], ["2026-12-10", "18:00"]], [[BEFORE, "23:00"], ["2026-12-10", "00:30"]], [[BEFORE, "10:00"], ["2026-12-23", "18:00"]], [["2026-12-23", "10:00"], ["2026-12-31", "18:00"]], [["2026-12-31", "10:00"], ["2027-06-01", "18:00"]]]) {
      const trip = await round(ts, greenwich, out, back, 306);
      for (const cls of ALL_IN) {
        const price = priceTrip({ ...trip, class: cls }, ON);
        assert.deepEqual([price.legs.map((item) => item.total), price.total], [[tn(cls, 306, ["NY", "CT"]) - LESS, tn(cls, 306, ["NY", "CT"]) - LESS], 2 * (tn(cls, 306, ["NY", "CT"]) - LESS)], `${cls} ${out} ${back}`);
      }
      for (const car of KEPT_CARS.filter((car) => !FLAT_CARS.includes(car))) assert.equal(priceOf(trip, car).total, priceOf(same, car).total, `${car.key} ${out} ${back}`);
      for (const car of FLAT_CARS) assert.equal(sameAnswer(same, trip, car, `${car.key} ${out} ${back}`), 2 * 42243);
    }
    for (const [out, back] of [[BEFORE, "2026-12-10"], [BEFORE, "2026-12-31"], ["2026-12-10", "2026-12-12"], ["2026-12-23", "2027-06-01"]]) {
      const flat = await round(ts, jfk, [out, "10:00"], [back, "18:00"], 175);
      for (const [cls, legs] of [["suv", [18500, 18500]], ["sedan", [17000, 17000]], ["first", [31000, 31000]], ["premium", [tn("premium", 175, ["NY"]) - LESS, tn("premium", 175, ["NY"]) - LESS]], ["vip", [35000, 35000]]]) assert.deepEqual(priceOf(flat, { cls, vehicle: "" }).legs.map((item) => item.total), legs, `${cls} out ${out} back ${back}`);
    }
    assert.deepEqual([tn("suv", 175, ["NY"]) - LESS, tn("sedan", 175, ["NY"]) - LESS], [19150, 16375], "the owner's $185 holds where True North minus $10 is higher, and the $170 where it is lower");
  });
});

const dayAfter = (date) => new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
const bookings = (date) => {
  const [ts, greenwich, jfk, ewr] = [place(TIMES_SQUARE), place(GREENWICH), airport("jfk"), airport("ewr")];
  return [
    ["a distance ride with a 20% gratuity", { ...one(ts, greenwich, date, "10:00", { tip: "20", ...ME }), route: routeOf([[ts, greenwich, date, "10:00", 306, 55, 1706]]) }],
    ["the Business SUV from JFK with meet and greet and 15%", { ...one(jfk, ts, date, "10:00", { meet: "1", tip: "15", flight: "DL 401", ...ME }), route: routeOf([[jfk, ts, date, "10:00", 175, 45, 1276]]) }],
    ["Times Square to Newark in the Business SUV", { ...one(ts, ewr, date, "10:00", ME), route: routeOf([[ts, ewr, date, "10:00", 168, 40, 1679]]) }],
    ["Newark to JFK in First Class", { ...one(ewr, jfk, date, "10:00", { class: "first", ...ME }), route: routeOf([[ewr, jfk, date, "10:00", 334, 60, 2366]]) }],
    ["The Plaza to Wainscott with a child seat", { ...one(place(PLAZA), place(WAINSCOTT), date, "10:00", { booster_seats: "1", ...ME }), route: routeOf([[place(PLAZA), place(WAINSCOTT), date, "10:00", 987, 150, 694]]) }],
    ["JFK to Jersey City in the Business Premium SUV", { ...one(jfk, place(JERSEY_CITY), date, "10:00", { class: "premium", ...ME }), route: routeOf([[jfk, place(JERSEY_CITY), date, "10:00", 250, 60, 0]]) }],
    ["a round trip back the next day", { ...one(ts, greenwich, date, "10:00", { return: "1", return_date: dayAfter(date), return_time: "18:00", class: "sedan", tip: "10", ...ME }), route: routeOf([[ts, greenwich, date, "10:00", 306, 55, 0], [greenwich, ts, dayAfter(date), "18:00", 306, 55, 0]]) }],
    ["5 hours in First Class with 20%", { trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "2", hours: "5", class: "first", tip: "20", action: "pay", ...ME }],
    ["4 hours in the Executive Sprinter", { trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "8", hours: "4", class: "sprinter", vehicle: "sprinter-executive", sprinter: "sprinter-executive", tip: "0", action: "pay", ...ME }],
  ];
};

await test("Stripe gets the same checkout for a ride on December 10, 23 or 31 or in June 2027 as on December 9: card only, the receipt to the rider, line items that add up to the total and metadata[total_cents] equal to it, the same total and the same metadata keys, and the receipt rebuilt from the metadata adds up to the total", async () => {
  await mock(async () => {
    const seen = new Map();
    for (const date of DATES) {
      for (const [name, input] of bookings(date)) {
        const trip = await resolved(input);
        const price = priceTrip(trip, ON);
        const params = sessionParams(trip, price, REF, ON, NOW, SITE);
        assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]"))], [price.total, price.total], `${name} ${date}`);
        assert.deepEqual([params.getAll("allowed_payment_method_types[0]"), params.has("allowed_payment_method_types[1]"), params.get("customer_email"), params.get("payment_intent_data[receipt_email]")], [["card"], false, ME.email, ME.email], `${name} ${date}`);
        const keys = [...new Set([...params.keys()].filter((k) => k.startsWith("metadata[")))].sort();
        if (!seen.has(name)) seen.set(name, { total: price.total, keys });
        assert.deepEqual([price.total, keys], [seen.get(name).total, seen.get(name).keys], `${name} ${date}: the December 9 total and metadata keys`);
        assert.equal(receipt(metadataFor(trip, price, REF), ON).lines.reduce((sum, item) => sum + item.cents, 0), price.total, `${name} ${date}`);
      }
    }
    assert.deepEqual([seen.get("Times Square to Newark in the Business SUV").total, seen.get("Newark to JFK in First Class").total, seen.get("4 hours in the Executive Sprinter").total], [19000, 37736, hourlyWant("sprinter-executive", 4)]);
  });
});

const CHANGE = /\b(?:December|Dec\.?) 10\b|\b12-10\b|\b(?:from|before) December(?! \d{4}\b)|higher for rides/i;
const squash = (text) => text.replace(/\s+/g, " ").trim();

await test("rates.html says nothing about a price change: no December 10, Dec 10, 12-10, from December, before December or higher for rides in the text, the attributes, the meta tags or the JSON-LD, the airport section ends on its fixed price sentence, the OfferCatalog has no description, the captions and the all-in offers name no date, and the rate questions in the JSON-LD equal the answers on the page", () => {
  const html = readFileSync(join(ROOT, "rates.html"), "utf8");
  const doc = new JSDOM(html).window.document;
  assert.doesNotMatch(html, CHANGE);
  assert.doesNotMatch(html, /December|\bDec\b/);
  for (const el of doc.querySelectorAll("*")) for (const attr of el.attributes) assert.doesNotMatch(attr.value, CHANGE, `${el.tagName} ${attr.name}`);
  assert.deepEqual([...doc.querySelectorAll("#airport .prose p")].map((p) => squash(p.textContent)).slice(-1), ["Airport rides to or from a place outside New York City show the total before you pay, with tolls in the price. Some have a fixed price."]);
  for (const id of ["airport-caption", "hourly-caption", "routes-caption", "pair-caption"]) assert.doesNotMatch(squash(doc.getElementById(id).textContent), /before|December|higher/, id);
  assert.deepEqual(["airport-caption", "routes-caption", "pair-caption"].map((id) => squash(doc.getElementById(id).textContent)), ["One way airport transfers to or from Times Square in Manhattan, per car, by vehicle class.", "Highest one-way total between JFK, LaGuardia, Queens or Brooklyn and Jersey City, Hoboken, Bayonne, North Bergen or Union City, by vehicle class.", "Newark Airport (EWR) to JFK, either direction. One-way airport-to-airport totals per car, by vehicle class."]);
  const nodes = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []);
  const catalog = nodes.find((n) => n["@type"] === "OfferCatalog");
  assert.ok(!Object.hasOwn(catalog, "description"), catalog.description);
  const ALL_IN_NAMES = ["Business SUV", "Business Premium SUV", "First Class", "Executive Sedan"];
  const offers = catalog.itemListElement.filter((o) => ALL_IN_NAMES.includes(o.name.split(", ").at(-1)));
  assert.equal(offers.length, 4 * 4 + 4 + 4 + 4 + 4);
  const allowed = [...["JFK Airport", "Newark Airport (EWR)", "Teterboro Airport", "LaGuardia Airport"].flatMap((place) => ["Times Square in Manhattan", "any Manhattan address"].map((where) => `${place} to or from ${where}, one way, with tolls, airport fees and the service fee included.`)), "Westchester Airport (HPN) to or from any New York City address, Manhattan included, one way, with tolls, airport fees and the service fee included.", "A 12% service fee is added at booking.", "Highest one-way total in either direction with no stops, with tolls and the service fee included.", "Newark Airport (EWR) to JFK, either direction, one way with no stops, with tolls, airport fees and the service fee included. This price is only for this airport-to-airport trip."];
  for (const offer of offers) assert.ok(allowed.includes(offer.description), `${offer.name}: ${offer.description}`);
  const faq = nodes.find((n) => n["@type"] === "FAQPage").mainEntity;
  assert.deepEqual(faq.map((q) => q.acceptedAnswer.text), [...doc.querySelectorAll("#faq .acc__body, .acc__body")].map((el) => squash(el.textContent)).slice(0, faq.length));
  for (const q of faq) assert.doesNotMatch(q.acceptedAnswer.text, CHANGE, q.name);
  assert.equal(faq.filter((q) => /^It's \$/.test(q.acceptedAnswer.text)).length, 4);
});

const textFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  if (["test", "node_modules", ".git", ".vercel"].includes(entry.name)) return [];
  const full = join(dir, entry.name);
  if (entry.isDirectory()) return textFiles(full);
  return /\.(html|xml|txt|json|mjs|js|css|webmanifest|md)$/.test(entry.name) ? [full] : [];
});

await test("no file of the site says prices change on December 10: every page, the sitemap, robots.txt, the scripts and styles, the booking and confirmation pages, the portal, the emails and the api messages", () => {
  const files = textFiles(ROOT);
  assert.ok(files.length > 150 && files.some((file) => file.endsWith("book.html")) && files.some((file) => file.endsWith("booking-confirmed.html")) && files.some((file) => file.includes("/portal/")) && files.some((file) => file.endsWith("api/_copy.mjs")) && files.some((file) => file.endsWith("sitemap.xml")), String(files.length));
  const PAGE_DATES = /<lastmod>\d{4}-12-10<\/lastmod>|"dateModified":"\d{4}-12-10"|Last Updated: December 10, \d{4}/g;
  const hits = files.flatMap((file) => [...readFileSync(file, "utf8").replace(PAGE_DATES, "").matchAll(new RegExp(CHANGE.source, "gi"))].map((m) => `${file.slice(ROOT.length + 1)}: ${m[0]}`));
  assert.deepEqual(hits, []);
});

const OWN_JFK = { sedan: 17000, first: 31000 };
const MANHATTAN_ADDRESSES = [TIMES_SQUARE, PLAZA, "200 Park Ave, New York, NY 10166", "1 Battery Pl, New York, NY 10004", "5000 Broadway, New York, NY 10034"];
const zipOf = (text) => text.match(/\b(\d{5})$/)[1];
const jfkCap = (text, cls) => {
  const name = Object.keys(RATES.TRUE_NORTH_CAPS).find((key) => key.startsWith("jfk-manhattan-") && RATES.TRUE_NORTH_AREAS[RATES.TRUE_NORTH_CAPS[key].to].zips.includes(zipOf(text)));
  return name ? RATES.TRUE_NORTH_CAPS[name].totals[cls] - LESS : Infinity;
};
const ownerWant = (cls, text, tenths) => {
  if (cls === "electric") return RATES.AIRPORT_TOTALS.electric.jfk;
  if (cls === "sedan" || cls === "first") return OWN_JFK[cls];
  if (cls === "suv") return 18500;
  return tenths === null ? Math.min(RATES.AIRPORT_TOTALS.premium.jfk, jfkCap(text, "premium")) : Math.min(tn(cls, tenths, ["NY"]) - LESS, jfkCap(text, cls));
};

await test("the owner's Executive Sedan $170 and First Class $310 between JFK and Manhattan, both ways, for every Manhattan address tried, with a route at 9, 17.9 and 30 miles and with no route, on December 9, 10, 23 and 31 and on June 1, 2027: exactly the owner's price, so no cap lowers it and no date raises it, while the Business SUV, the Business Premium SUV and Electric Class keep their prices", async () => {
  const CLS = ["sedan", "suv", "premium", "first", "electric"];
  const seen = { routed: 0, none: 0 };
  await mock(async () => {
    for (const text of MANHATTAN_ADDRESSES) {
      for (const id of ["jfk", "jfk-t4", "jfk-t8"]) {
        for (const [from, to] of [[airport(id), place(text)], [place(text), airport(id)]]) {
          for (const tenths of [90, 179, 300]) {
            for (const date of DATES) {
              const trip = await resolved({ ...one(from, to, date), route: routeOf([[from, to, date, "10:00", tenths, 40, 1276]]) });
              for (const cls of CLS) {
                const price = priceTrip({ ...trip, class: cls }, ON);
                assert.deepEqual([price.total, price.fare + price.fee + price.tolls], [ownerWant(cls, text, tenths), price.total], `${from.text} to ${to.text} ${cls} ${tenths} ${date}`);
              }
              seen.routed++;
            }
          }
        }
      }
    }
  });
  await noGoogle(async () => {
    for (const text of MANHATTAN_ADDRESSES) {
      for (const [from, to] of [[airport("jfk"), place(text)], [place(text), airport("jfk")]]) {
        for (const date of DATES) {
          const trip = await resolved(one(from, to, date));
          assert.ok(!trip.legs[0].ride, text);
          for (const cls of CLS) {
            const price = priceTrip({ ...trip, class: cls }, ON);
            assert.deepEqual([price.total, price.tolls], [ownerWant(cls, text, null), 1276], `${from.text} to ${to.text} ${cls} no route ${date}`);
          }
          seen.none++;
        }
      }
    }
  });
  assert.deepEqual(seen, { routed: 5 * 3 * 2 * 3 * DATES.length, none: 5 * 2 * DATES.length });
  await mock(async () => {
    const shown = async (from, to, date, tenths) => {
      const trip = await resolved(tenths === null ? one(from, to, date) : { ...one(from, to, date), route: routeOf([[from, to, date, "10:00", tenths, 40, 1276]]) });
      return CLS.map((cls) => priceTrip({ ...trip, class: cls }, ON).total);
    };
    for (const [from, to] of [[place(TIMES_SQUARE), airport("jfk-t4")], [airport("jfk-t4"), place(TIMES_SQUARE)]]) {
      for (const date of DATES) assert.deepEqual(await shown(from, to, date, 179), [17000, 18500, 22668, 31000, 25000], `${from.text} at 17.9 miles on ${date}`);
    }
    for (const date of DATES) assert.deepEqual(await shown(place("5000 Broadway, New York, NY 10034"), airport("jfk"), date, 300), [17000, 18500, tn("premium", 300, ["NY"]) - LESS, 31000, 25000], `Inwood at 30 miles on ${date}, with no True North cap for its ZIP code`);
    assert.ok(tn("sedan", 300, ["NY"]) - LESS > 17000 && tn("suv", 300, ["NY"]) - LESS > 18500, "True North minus $10 at 30 miles is above the owner's prices, which still hold");
  });
  await noGoogle(async () => {
    for (const date of DATES) {
      const trip = await resolved(one(place(TIMES_SQUARE), airport("jfk"), date));
      assert.deepEqual(CLS.map((cls) => priceTrip({ ...trip, class: cls }, ON).total), [17000, 18500, 22800, 31000, 25000], `no route on ${date}`);
    }
  });
});

const NEWARK_PICKED = ["ewr", "ewr-ta", "ewr-tb", "ewr-tc"];
const NEWARK_TYPED = ["EWR", "Newark Airport", "Newark Liberty International Airport (EWR)", "Terminal C, Newark Liberty International Airport, Newark, NJ"];
const ewrCap = (text, cls) => {
  const name = Object.keys(RATES.TRUE_NORTH_CAPS).find((key) => key.startsWith("ewr-manhattan-") && RATES.TRUE_NORTH_AREAS[RATES.TRUE_NORTH_CAPS[key].to].zips.includes(zipOf(text)));
  return name ? RATES.TRUE_NORTH_CAPS[name].totals[cls] - LESS : Infinity;
};
const newarkWant = (car, text, tenths) => {
  const cls = car.key;
  if (!ALL_IN.includes(cls)) return RATES.AIRPORT_TOTALS[cls].ewr;
  if (Object.hasOwn(OWNER.ewr, cls)) return OWNER.ewr[cls];
  return tenths === null ? Math.min(RATES.AIRPORT_TOTALS.first.ewr, ewrCap(text, "first")) : Math.min(tn(cls, tenths, ["NJ", "NY"]) - LESS, ewrCap(text, cls));
};
const paidRight = (trip, car, label) => {
  const price = priceOf(trip, car);
  const params = sessionParams({ ...trip, class: car.cls, vehicle: car.vehicle, ...ME }, price, REF, ON, NOW, SITE);
  assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), price.fare + price.fee + price.tolls + price.stops], [price.total, price.total, price.total], label);
  assert.equal(receipt(metadataFor({ ...trip, class: car.cls, vehicle: car.vehicle }, price, REF), ON).lines.reduce((sum, item) => sum + item.cents, 0), price.total, label);
  return price;
};

await test("the owner's Business SUV $190, Business Premium SUV $225 and Executive Sedan $175 between Newark and Manhattan, both ways, from every Newark terminal picked and Newark typed four ways, for every Manhattan address tried, with a route at 12, 16.8 and 25 miles and with no route, on December 9, 10, 23 and 31 and on June 1, 2027: exactly the owner's price, so no cap lowers it and no date raises it, First Class, Electric Class, the VIP First Class SUV and the Sprinters keep their prices, and Stripe gets line items equal to metadata[total_cents] equal to the total", async () => {
  const seen = { routed: 0, typed: 0, none: 0 };
  await mock(async () => {
    for (const text of MANHATTAN_ADDRESSES) {
      for (const id of NEWARK_PICKED) {
        for (const [from, to] of [[airport(id), place(text)], [place(text), airport(id)]]) {
          for (const tenths of [120, 168, 250]) {
            for (const date of DATES) {
              const trip = await resolved({ ...one(from, to, date), route: routeOf([[from, to, date, "10:00", tenths, 40, 1679]]) });
              for (const car of CARS) {
                const price = paidRight(trip, car, `${from.text} to ${to.text} ${car.key} ${tenths} ${date}`);
                assert.equal(price.total, newarkWant(car, text, tenths), `${from.text} to ${to.text} ${car.key} ${tenths} ${date}`);
                if (Object.hasOwn(OWNER.ewr, car.key)) assert.deepEqual([price.service, price.lines.at(-1).label], ["airport", "Tolls and airport fees"], `${from.text} to ${to.text} ${car.key}`);
              }
              seen.routed++;
            }
          }
        }
      }
      for (const typed of NEWARK_TYPED) {
        for (const [from, to] of [[place(typed), place(text)], [place(text), place(typed)]]) {
          for (const date of DATES) {
            const trip = await resolved(one(from, to, date));
            assert.equal(trip.legs[0].airport, "ewr", typed);
            const tenths = trip.legs[0].ride.free ?? trip.legs[0].ride.tenths;
            for (const car of CARS) assert.equal(paidRight(trip, car, `${from.text} to ${to.text} ${car.key} ${date}`).total, newarkWant(car, text, tenths), `${from.text} to ${to.text} ${car.key} ${date}`);
            seen.typed++;
          }
        }
      }
    }
  });
  await noGoogle(async () => {
    for (const text of MANHATTAN_ADDRESSES) {
      for (const end of [...NEWARK_PICKED.map(airport), ...NEWARK_TYPED.map(place)]) {
        for (const [from, to] of [[end, place(text)], [place(text), end]]) {
          for (const date of DATES) {
            const trip = await resolved(one(from, to, date));
            assert.ok(!trip.legs[0].ride, `${from.text} to ${to.text}`);
            for (const car of CARS) {
              const price = paidRight(trip, car, `${from.text} to ${to.text} ${car.key} no route ${date}`);
              assert.equal(price.total, newarkWant(car, text, null), `${from.text} to ${to.text} ${car.key} no route ${date}`);
              if (car.key !== "first" && ALL_IN.includes(car.key)) assert.equal(price.tolls, car.key === "suv" ? 2250 : 2249, `${car.key} keeps its Newark tolls line`);
            }
            seen.none++;
          }
        }
      }
    }
  });
  assert.deepEqual(seen, { routed: 5 * 4 * 2 * 3 * DATES.length, typed: 5 * 4 * 2 * DATES.length, none: 5 * 8 * 2 * DATES.length });
  const CLS = ["sedan", "suv", "premium", "first", "electric"];
  await mock(async () => {
    for (const [from, to] of [[airport("ewr-tc"), place(TIMES_SQUARE)], [place(TIMES_SQUARE), airport("ewr-tc")]]) {
      const shown = async (date) => {
        const trip = await resolved(one(from, to, date));
        assert.equal(trip.legs[0].ride.tenths, 168);
        return CLS.map((cls) => priceTrip({ ...trip, class: cls }, ON).total);
      };
      for (const date of DATES) assert.deepEqual(await shown(date), [17500, 19000, 22500, 30452, 25000], `${from.text} on ${date}`);
    }
  });
  await noGoogle(async () => {
    for (const date of DATES) {
      const trip = await resolved(one(place(TIMES_SQUARE), airport("ewr"), date));
      assert.deepEqual(CLS.map((cls) => priceTrip({ ...trip, class: cls }, ON).total), [17500, 19000, 22500, 30452, 25000], `no route on ${date}, $209.68 in the Business SUV in production`);
    }
  });
});

await test("a Newark and Manhattan ride with one or two stops pays the higher of the owner's price and the whole route at True North minus $10 plus $20 a stop in the Business SUV, Business Premium SUV and Executive Sedan, First Class pays the whole route plus the stops, the VIP First Class SUV its own card for the whole route, never under its Newark $350, plus the stops, every other class prices the same on December 9, 10, 23 and 31 and on June 1, 2027, and Stripe agrees, both ways", async () => {
  const park = "200 Park Ave, New York, NY 10166";
  const plaza = PLAZA;
  let checked = 0;
  await mock(async () => {
    for (const stops of [[park], [park, plaza]]) {
      for (const [from, to] of [[airport("ewr-tb"), place(TIMES_SQUARE)], [place(TIMES_SQUARE), airport("ewr-tb")]]) {
        for (const tenths of [90, 250]) {
          const totals = {};
          for (const date of DATES) {
            const extra = { stop1_text: stops[0], ...(stops[1] && { stop2_text: stops[1] }) };
            const input = { ...one(from, to, date, "10:00", extra), route: signRoute([[routeKey(from.point, to.point, nycToUtc(date, "10:00").toISOString(), stops.map((address) => ({ address }))), tenths, 50]], NOW) };
            const trip = await resolved(input);
            for (const car of CARS) {
              const price = paidRight(trip, car, `${from.text} by ${stops.length} stops ${car.key} ${tenths} ${date}`);
              const fee = stops.length * RATES.STOP_FEE_CENTS;
              const route = tn(car.key, tenths, ["NJ", "NY", "NY"]) - LESS;
              if (ALL_IN.includes(car.key)) assert.equal(price.stops, fee, car.key);
              if (Object.hasOwn(OWNER.ewr, car.key)) assert.equal(price.total, Math.max(OWNER.ewr[car.key], route) + fee, `${car.key} ${tenths} ${date} ${stops.length}`);
              else if (car.key === "first") assert.equal(price.total, route + fee, `first ${tenths} ${date}`);
              else if (car.key === "vip") assert.deepEqual([price.total, price.total], [{ 90: 35000, 250: 41376 }[tenths] + fee, vipWant(trip)], `vip ${tenths} ${date}`);
              (totals[car.key] ||= []).push(price.total);
              checked++;
            }
          }
          for (const [key, all] of Object.entries(totals)) assert.ok(all.length === DATES.length && all.every((total) => total === all[0]), `${key} the same on every date`);
        }
      }
    }
  });
  assert.equal(checked, 2 * 2 * 2 * DATES.length * CARS.length);
  assert.deepEqual(["suv", "premium", "sedan"].map((cls) => [tn(cls, 90, ["NJ", "NY"]) - 1000, tn(cls, 250, ["NJ", "NY"]) - 1000]), [[18600, 23400], [21775, 26975], [16250, 20250]], "9 miles is under the owner's prices and 25 miles above them");
});

await test("a round trip between Newark and Times Square out on December 9 and back on December 10, 23 or 31 or in June 2027 pays the owner's price both ways, leg by leg, in the Business SUV, Business Premium SUV and Executive Sedan, and First Class the same both ways", async () => {
  await mock(async () => {
    const [from, to] = [airport("ewr-ta"), place(TIMES_SQUARE)];
    for (const back of LATER) {
      const input = { ...one(from, to, BEFORE, "10:00", { return: "1", return_date: back, return_time: "18:00" }), route: routeOf([[from, to, BEFORE, "10:00", 168, 40], [to, from, back, "18:00", 168, 40]]) };
      const trip = await resolved(input);
      for (const [cls, leg] of [["suv", 19000], ["premium", 22500], ["sedan", 17500], ["first", 30452]]) {
        const price = paidRight(trip, { key: cls, cls, vehicle: "" }, `${cls} ${back}`);
        assert.deepEqual([price.legs.map((item) => item.total), price.total], [[leg, leg], 2 * leg], `${cls} ${back}`);
      }
    }
  });
});

await test("by the hour, every vehicle at 3, 5 and 8 hours on December 9, 10, 23 and 31 and on June 1, 2027: the owner's $85, $95, $100, $100, $105 and $150 an hour plus the 12% service fee, First Class at True North minus $10, Electric Class and the Sprinters at their hourly rate plus the fee, and Stripe gets line items equal to metadata[total_cents] equal to the total", async () => {
  let checked = 0;
  for (const vehicle of Object.keys(RATES.VEHICLES)) {
    for (const hours of [3, 5, 8]) {
      if (hours < (RATES.VEHICLES[vehicle].minHours || 3)) continue;
      for (const date of DATES) {
        const input = { trip_type: "hour", from_text: TIMES_SQUARE, date, time: "10:00", passengers: "2", hours: String(hours), class: RATES.VEHICLES[vehicle].cls, vehicle, sprinter: RATES.VEHICLES[vehicle].cls === "sprinter" ? vehicle : "", tip: "0", action: "pay", ...ME };
        const trip = await resolved(input);
        assert.equal(trip.vehicle, vehicle);
        const price = priceTrip(trip, ON);
        const params = sessionParams(trip, price, REF, ON, NOW, SITE);
        assert.deepEqual([price.total, stripeSum(params), Number(params.get("metadata[total_cents]"))], [hourlyWant(vehicle, hours), price.total, price.total], `${vehicle} ${hours} hours on ${date}`);
        if (Object.hasOwn(OWN_HOURLY, vehicle)) assert.deepEqual([price.fare, price.fee, params.get("line_items[0][price_data][unit_amount]")], [OWN_HOURLY[vehicle] * hours, (OWN_HOURLY[vehicle] * hours * 12) / 100, String(OWN_HOURLY[vehicle] * hours)], `${vehicle} ${hours} hours on ${date}`);
        assert.equal(receipt(metadataFor(trip, price, REF), ON).lines.reduce((sum, item) => sum + item.cents, 0), price.total, `${vehicle} ${hours} hours on ${date}`);
        checked++;
      }
    }
  }
  assert.equal(checked, (8 * 3 + 6 * 2) * DATES.length);
  assert.deepEqual(["sedan", "suv-suburban", "suv-denali", "suv-navigator", "premium"].map((vehicle) => hourlyWant(vehicle, 3)), [28560, 31920, 33600, 33600, 35280], "production charged $325.00, $385.00, $385.00, $385.00 and $445.00 from December 10");
});

if (failures) {
  console.error(`\n${failures} peak date test(s) failed`);
  process.exit(1);
}
console.log("\nAll peak date tests passed");
