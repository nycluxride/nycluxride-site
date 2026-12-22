import assert from "node:assert/strict";
import { vipCard } from "./vip-lib.mjs";

process.env.GOOGLE_MOCK = "true";
delete process.env.PRICES_LIVE;

const R = await import("../api/_rates.mjs");
const P = await import("../api/_prices.mjs");
const T = await import("../api/_trip.mjs");
const { FACTORY, withTables } = await import("../api/_book.mjs");
const { localById } = await import("../api/_places.mjs");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 9 * 86400000));
const MAN = "1535 Broadway, New York, NY 10036";
const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const label = (id) => localById(id).label;
async function trip(fields, miles, minutes) {
  const made = await T.placeTrip(T.readInput({ trip_type: "one", date: DATE, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", from_text: MAN, ...fields }), {});
  return { ...made, legs: made.legs.map((item) => ({ ...item, reason: "", ride: { tenths: miles * 10, minutes, tolls: 0 } })) };
}
const carOf = (key) => (SPRINTERS.includes(key) ? ["sprinter", key] : [key, ""]);
const price = (table, made, key) => {
  const [cls, vehicle] = carOf(key);
  return withTables(table, () => T.priceTrip({ ...made, class: cls, vehicle }));
};
const book = (changes) => P.tablesOf({ ...P.FACTORY_BOOK, ...changes });

await test("with low.sprinter-executive at $400, a 1 mile Executive Luxury Sprinter trip has a $400 fare before the fee and tolls, and Price check names the lowest fare", async () => {
  const short = await trip({ to_text: "350 5th Ave, New York, NY 10118" }, 1, 5);
  const table = book({ "low.sprinter-executive": 40000 });
  const now = price(table, short, "sprinter-executive");
  assert.equal(now.fare, 40000);
  assert.equal(now.total, 40000 + now.fee + now.tolls);
  assert.equal(price(FACTORY, short, "sprinter-executive").fare, R.DISTANCE_RATES["sprinter-executive"].minimum);
  const basis = withTables(table, () => T.legBasis({ ...short, class: "sprinter", vehicle: "sprinter-executive" }, "sprinter-executive"));
  assert.deepEqual(basis.map((item) => [item.basis, item.key, item.offers]), [["lowest-fare", "low.sprinter-executive", []]]);
  const automatic = withTables(FACTORY, () => T.legBasis({ ...short, class: "sprinter", vehicle: "sprinter-executive" }, "sprinter-executive"));
  assert.deepEqual(automatic.map((item) => [item.basis, item.key, item.offers]), [["lowest-fare", "long.sprinter-executive", [{ kind: "lowest", key: "low.sprinter-executive" }]]]);
  for (const key of ["electric", ...SPRINTERS.filter((k) => k !== "sprinter-executive")]) assert.deepEqual(price(table, short, key), price(FACTORY, short, key), key);
});

await test("moving long.sprinter-executive leaves the set lowest fare at $400 while Philadelphia moves, and with the lowest fare on Automatic the minimum moves with it", async () => {
  const short = await trip({ to_text: "350 5th Ave, New York, NY 10118" }, 1, 5);
  const philly = await trip({ to_text: "Philadelphia, PA 19103" }, 95, 115);
  const raised = Math.round(P.FACTORY_BOOK["long.sprinter-executive"] * 1.2);
  const set = book({ "low.sprinter-executive": 40000, "long.sprinter-executive": raised });
  assert.equal(price(set, short, "sprinter-executive").fare, 40000);
  assert.ok(price(set, philly, "sprinter-executive").total > price(FACTORY, philly, "sprinter-executive").total);
  const automatic = book({ "long.sprinter-executive": raised });
  assert.equal(price(automatic, short, "sprinter-executive").fare, Math.round((R.DISTANCE_RATES["sprinter-executive"].minimum * raised) / P.FACTORY_BOOK["long.sprinter-executive"]));
  assert.equal(withTables(automatic, () => T.automaticLowest("sprinter-executive")), price(automatic, short, "sprinter-executive").fare);
  const lower = book({ "low.sprinter-executive": 20000 });
  assert.equal(price(lower, short, "sprinter-executive").fare, 20000);
  assert.ok(price(lower, short, "sprinter-executive").fare < price(FACTORY, short, "sprinter-executive").fare);
});

await test("a route cap still wins over a set lowest fare, the Hamptons factor and the airport fare floor apply after it, and null restores today's scaled minimum to the cent", async () => {
  const boston = await trip({ to_text: "Boston, MA 02116" }, 215, 270);
  const high = book({ "low.sprinter-executive": 300000 });
  assert.equal(price(high, boston, "sprinter-executive").total, R.ROUTE_CAPS.boston.totals["sprinter-executive"]);
  const hamptons = await trip({ to_text: "East Hampton, NY 11937" }, 2, 6);
  const set = book({ "low.sprinter-executive": 40000 });
  assert.equal(price(set, hamptons, "sprinter-executive").fare, Math.round((40000 * Math.round(R.HAMPTONS_FACTOR * 100000)) / 100000));
  const floor = withTables(set, () => T.priceRide("sprinter-executive", { tenths: 30, minutes: 8, tolls: 0 }, ["manhattan", "jfk"]));
  assert.equal(floor.fare, Math.max(40000, R.AIRPORT_FARES["sprinter-executive"].jfk));
  const floorLow = withTables(book({ "low.sprinter-executive": 10000 }), () => T.priceRide("sprinter-executive", { tenths: 30, minutes: 8, tolls: 0 }, ["manhattan", "jfk"]));
  assert.equal(floorLow.fare, R.AIRPORT_FARES["sprinter-executive"].jfk);
  for (const key of ["electric", ...SPRINTERS]) {
    for (const made of [boston, hamptons, await trip({ to_text: "350 5th Ave, New York, NY 10118" }, 1, 5), await trip({ to_text: "Philadelphia, PA 19103" }, 95, 115)]) {
      assert.deepEqual(price(book({ [`low.${key}`]: null }), made, key), price(FACTORY, made, key), key);
    }
  }
});

await test("the seven lowest fare keys: Electric $50 to $1,000, Sprinters $100 to $3,000, nullable, starting null, on the Long trips section with their own card", () => {
  assert.deepEqual(P.LOWEST_KEYS, ["low.electric", ...SPRINTERS.map((key) => `low.${key}`), "rule.nynj"]);
  for (const spec of P.KEYS.filter((k) => k.group === "low")) {
    assert.deepEqual([spec.min, spec.max, spec.nullable, spec.section, spec.unit, P.FACTORY_BOOK[spec.key]], spec.rate === "electric" ? [5000, 100000, true, "long", "fare", null] : [10000, 300000, true, "long", "fare", null], spec.key);
    assert.equal(spec.reference, R.DISTANCE_RATES[spec.rate].minimum, spec.key);
    for (const value of [spec.min, spec.max]) assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: value }), [], `${spec.key} ${value}`);
    assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: spec.min - 1 }).map((p) => p.code), ["bounds"], spec.key);
  }
  assert.equal(P.keyLabel("low.sprinter-executive"), "Executive Luxury Sprinter, lowest fare");
  assert.deepEqual(P.tablesOf(P.FACTORY_BOOK).LOW_FARES, {});
  assert.deepEqual(P.tablesOf({ ...P.FACTORY_BOOK, "low.electric": 15000 }).LOW_FARES, { electric: 15000 });
});

await test("New York and New Jersey: rule.nynj at 0, 2000 and 4000 moves only Sedan, SUV, Premium, VIP and First Class trips by distance with ends in both states", async () => {
  const nj = await trip({ to_text: "1 Nassau St, Princeton, NJ 08542" }, 50, 75);
  const bases = Object.fromEntries(T.DRIVEN_KEYS.map((key) => [key, price(FACTORY, nj, key).total]));
  for (const cents of [0, 2000, 4000]) {
    const table = book({ "rule.nynj": cents });
    assert.deepEqual([withTables(table, () => T.classReason({ ...nj, class: "vip", vehicle: "" }, "vip")), price(table, nj, "vip").total], ["", vipCard(500, ["NY", "NJ"], { nynj: cents })], `vip ${cents}`);
    for (const key of T.DRIVEN_KEYS) {
      const total = price(table, nj, key).total;
      if (["sedan", "suv", "premium", "first"].includes(key)) assert.equal(total, bases[key] - 2000 + cents, `${key} ${cents}`);
      else assert.equal(total, bases[key], `${key} ${cents}`);
    }
  }
  const basis = withTables(book({ "rule.nynj": 3500 }), () => T.legBasis({ ...nj, class: "sedan", vehicle: "" }, "sedan"));
  assert.deepEqual(basis[0].how, [{ kind: "nynj", key: "rule.nynj", cents: 3500 }]);
  assert.deepEqual(withTables(book({ "rule.nynj": 0 }), () => T.legBasis({ ...nj, class: "sedan", vehicle: "" }, "sedan"))[0].how, []);
});

await test("the New York and New Jersey amount never moves Philadelphia, your own airport prices, Airport to airport or a fixed route", async () => {
  const cases = [
    [await trip({ to_text: "Philadelphia, PA 19103" }, 95, 115), "Philadelphia"],
    [await trip({ to_text: label("ewr"), to_id: "ewr" }, 16, 35), "Times Square to Newark"],
    [await T.placeTrip(T.readInput({ trip_type: "one", date: DATE, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", from_text: label("ewr"), from_id: "ewr", to_text: label("jfk"), to_id: "jfk" }), {}), "Newark to JFK"],
    [await trip({ from_text: label("jfk"), from_id: "jfk", to_text: "30 Hudson St, Jersey City, NJ 07302" }, 22, 45), "JFK to Jersey City"],
  ];
  cases.push([await trip({ from_text: label("ewr"), from_id: "ewr", to_text: label("jfk"), to_id: "jfk" }, 49, 60), "Newark to JFK by distance"]);
  for (const [made, name] of cases) {
    for (const key of ["sedan", "suv", "premium", "first"].filter((cls) => (name !== "Times Square to Newark" || P.FACTORY_BOOK[`air.${cls}.ewr`] !== null) && (name !== "JFK to Jersey City" || price(FACTORY, made, cls).total === R.ROUTE_CAPS.hudson.totals[cls]))) {
      const before = price(FACTORY, made, key);
      assert.equal(price(book({ "rule.nynj": 4500 }), made, key).total, before.total, `${name} ${key}`);
      const none = price(book({ "rule.nynj": 0 }), made, key).total;
      if (name === "JFK to Jersey City") assert.ok(before.total === R.ROUTE_CAPS.hudson.totals[key] && none <= before.total, `${name} ${key}: the route cap holds the price, and without the amount the trip can cost less`);
      else assert.equal(none, before.total, `${name} ${key}`);
    }
  }
});

await test("rule.nynj is $0 to $50, starts at $20, sits in Rules after the service fee, and the start-up check still reads the constant", () => {
  const spec = P.keySpec("rule.nynj");
  assert.deepEqual([spec.min, spec.max, spec.nullable, spec.section, spec.unit, P.FACTORY_BOOK["rule.nynj"]], [0, 5000, false, "rules", "money", R.NY_NJ_CENTS]);
  assert.equal(R.NY_NJ_CENTS, 2000);
  assert.ok(P.KEY_NAMES.indexOf("rule.nynj") > P.KEY_NAMES.indexOf("rule.fee"));
  assert.equal(P.keyLabel("rule.nynj"), "New York and New Jersey trips");
  assert.equal(FACTORY.NY_NJ, R.NY_NJ_CENTS);
  assert.equal(P.tablesOf({ ...P.FACTORY_BOOK, "rule.nynj": 0 }).NY_NJ, 0);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll lowest fare tests passed");
process.exit(0);
