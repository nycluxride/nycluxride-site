import assert from "node:assert/strict";
import * as RATES from "../api/_rates.mjs";
import { FACTORY, withTables, tables } from "../api/_book.mjs";
import { KEYS, KEY_NAMES, factoryBook, checkBook, tablesOf, tableProblems, diffBooks, timesSquare } from "../api/_prices.mjs";
import { readInput, placeTrip, priceTrip, priceLeg, fixPrice, hourlyPrice, RATE_KEYS } from "../api/_trip.mjs";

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

const codes = (book) => checkBook(book).map((p) => `${p.key} ${p.code}`);
const with_ = (changes) => ({ ...factoryBook(), ...changes });

await test("the book has 230 keys: the first 57 are 16 airport and Manhattan cells, 4 Electric Class and 24 Sprinter airport prices and 13 hourly rates, then the 56 new ones, then the 5 Westchester prices, then 80 borough airport prices, 7 lowest fares, the New York and New Jersey amount and 6 waiting rates, then the Westchester outside New York City switch and 4 lowest airport prices, then the VIP First Class SUV's 5 airport prices, hourly rate and waiting rate, then its Morristown price, its trips by distance, Newark and JFK and 3 routes, and no December 10 switch", () => {
  assert.equal(KEYS.length, 230);
  const count = (group) => KEYS.filter((k) => k.group === group).length;
  assert.deepEqual([count("air"), count("nyc"), count("hour")], [20, 35, 14]);
  assert.deepEqual(KEY_NAMES.slice(113, 118), ["air.suv.hpn", "air.premium.hpn", "air.first.hpn", "air.sedan.hpn", "nyc.electric.hpn"]);
  assert.deepEqual(KEYS.slice(0, 57).map((k) => k.group), [...Array(16).fill("air"), ...Array(28).fill("nyc"), ...Array(13).fill("hour")]);
  assert.deepEqual([...new Set(KEYS.slice(0, 113).map((k) => k.group))], ["air", "nyc", "hour", "long", "trip", "pair", "route", "extra", "hours", "rule"]);
  assert.deepEqual([count("long"), count("trip"), count("pair"), count("route"), count("extra"), count("hours"), count("rule")], [7, 5, 12, 24, 6, 2, 6]);
  assert.deepEqual([count("boro"), count("low"), count("wait"), count("hpn"), count("airlow")], [80, 7, 7, 1, 4]);
  assert.deepEqual([...new Set(KEYS.slice(118, 217).map((k) => k.group))], ["boro", "low", "rule", "wait", "hpn", "airlow"]);
  assert.deepEqual(KEY_NAMES.slice(198, 217), ["low.electric", "low.sprinter-luxury-jet", "low.sprinter-limo-10", "low.sprinter-presidential", "low.sprinter-executive", "low.sprinter-limo", "low.sprinter-white-limo", "rule.nynj", "wait.sedan", "wait.electric", "wait.suv", "wait.premium", "wait.first", "wait.sprinter", "hpn.outside", "airlow.sedan", "airlow.suv", "airlow.premium", "airlow.first"]);
  assert.deepEqual(KEY_NAMES.slice(217), ["nyc.vip.jfk", "nyc.vip.lga", "nyc.vip.ewr", "nyc.vip.teb", "nyc.vip.hpn", "hour.vip", "wait.vip", "nyc.vip.mmu", "trip.vip", "pair.ewr-jfk.vip", "route.hudson.vip", "route.westfield.vip", "route.boston.vip"]);
  assert.deepEqual(KEYS.slice(217).map((k) => k.group), ["nyc", "nyc", "nyc", "nyc", "nyc", "hour", "wait", "nyc", "trip", "pair", "route", "route", "route"]);
  assert.equal(KEYS.filter((k) => k.group === "nyc" && k.rate === "electric").length, 5);
  assert.deepEqual(KEYS.filter((k) => k.group === "hour").map((k) => k.vehicle), [...Object.keys(RATES.VEHICLES).filter((vehicle) => vehicle !== "vip"), "vip"]);
  assert.deepEqual(new Set(KEY_NAMES).size, 230);
  assert.equal(KEY_NAMES.includes("owner_peak"), false);
  for (const spec of KEYS) assert.ok(Number.isInteger(spec.min) && Number.isInteger(spec.max) && spec.min < spec.max, spec.key);
});

await test("the factory book is today's constants: the owner's six airport numbers and his four Westchester numbers, the other ten cells Automatic, the airport totals and every hourly rate with First Class Automatic, and nothing else", () => {
  const book = factoryBook();
  assert.deepEqual(Object.entries(book).filter(([key, value]) => key.startsWith("air.") && value !== null), [["air.suv.jfk", 18500], ["air.suv.ewr", 19000], ["air.premium.ewr", 22500], ["air.first.jfk", 31000], ["air.sedan.jfk", 17000], ["air.sedan.ewr", 17500], ["air.suv.hpn", 29000], ["air.premium.hpn", 32500], ["air.first.hpn", 42000], ["air.sedan.hpn", 25000]]);
  assert.equal(book["nyc.electric.hpn"], 35000);
  assert.equal(Object.keys(book).filter((key) => key.startsWith("air.") && book[key] === null).length, 10);
  for (const spec of KEYS.filter((k) => k.group === "nyc")) assert.equal(book[spec.key], (spec.key === "nyc.vip.mmu" ? RATES.FIELD_TOTALS : RATES.AIRPORT_TOTALS)[spec.rate][spec.airport], spec.key);
  assert.deepEqual([book["nyc.vip.mmu"], book["nyc.vip.hpn"], book["trip.vip"]], [40000, 40000, 94741]);
  for (const spec of KEYS.filter((k) => k.group === "hour")) assert.equal(book[spec.key], spec.vehicle === "first" ? null : RATES.VEHICLES[spec.vehicle].hourly, spec.key);
  assert.deepEqual(Object.keys(book), KEY_NAMES);
  assert.equal(Object.hasOwn(book, "owner_peak"), false);
  assert.equal(Object.hasOwn(FACTORY, "owner_peak"), false);
});

await test("G4: tablesOf(factoryBook()) deep-equals the constants with the Business SUV $185 at JFK moved into OWNER_FLATS, and checkBook(factoryBook()) is empty", () => {
  const made = tablesOf(factoryBook());
  const moved = structuredClone({
    OWNER_FLATS: RATES.OWNER_FLATS, FLAT_KEEP: RATES.FLAT_KEEP, AIRPORT_TOTALS: RATES.AIRPORT_TOTALS, AIRPORT_FARES: RATES.AIRPORT_FARES, VEHICLES: RATES.VEHICLES, TRUE_NORTH_HOURLY: RATES.TRUE_NORTH_HOURLY,
    DISTANCE_RATES: RATES.DISTANCE_RATES, LONG_RATES: RATES.LONG_RATES, ALL_IN_RATES: RATES.ALL_IN_RATES, CARD_RATES: RATES.CARD_RATES, AIRPORT_PAIRS: RATES.AIRPORT_PAIRS, ROUTE_CAPS: RATES.ROUTE_CAPS, FIELD_TOTALS: RATES.FIELD_TOTALS,
    EXTRAS: { seat: RATES.CHILD_SEAT_CENTS, "dog-small": RATES.SMALL_DOG_CENTS, "dog-large": RATES.LARGE_DOG_CENTS, stop: RATES.STOP_FEE_CENTS, meet: RATES.MEET_AND_GREET, "meet-sprinter": RATES.MEET_AND_GREET_SPRINTER },
    NORTH: { on: true, less: RATES.TRUE_NORTH_LESS_CENTS, credit: RATES.HOURLY_CREDIT_CENTS },
    HAMPTONS: { allIn: RATES.ALL_IN_HAMPTONS_FACTOR, long: RATES.HAMPTONS_FACTOR },
    FEE_PERCENT: RATES.FEE_PERCENT,
    DISTANCE_SCALE: {},
    ALL_IN_SCALE: {},
    ZONE_FLATS: {},
    LOW_FARES: {},
    NY_NJ: RATES.NY_NJ_CENTS,
    WAIT: RATES.WAIT_CENTS_PER_MINUTE,
    HPN_OUT: false,
    AIR_LOW: {},
  });
  moved.OWNER_FLATS.suv.jfk = RATES.AIRPORT_TOTALS.suv.jfk;
  assert.deepEqual(made, moved);
  assert.deepEqual({ ...FACTORY, OWNER_FLATS: moved.OWNER_FLATS }, moved);
  assert.equal(made.OWNER_FLATS.suv.jfk, 18500);
  assert.deepEqual(RATES.FLAT_KEEP.suv.jfk, ["manhattan"]);
  assert.equal(Object.hasOwn(RATES.OWNER_FLATS.suv, "jfk"), false);
  assert.deepEqual(checkBook(factoryBook()), []);
  assert.ok(Object.isFrozen(made) && Object.isFrozen(made.OWNER_FLATS.suv) && Object.isFrozen(made.VEHICLES.sedan));
});

await test("P1: checkBook refuses an unknown key, a missing key, a string, a float, a negative, null where not allowed and the old December 10 switch", () => {
  assert.deepEqual(codes(null), [" shape"]);
  assert.deepEqual(codes([]), [" shape"]);
  assert.deepEqual(codes({ ...factoryBook(), "air.suv.isp": 20000 }), ["air.suv.isp unknown"]);
  assert.deepEqual(codes({ ...factoryBook(), "nyc.sprinter-executive.hpn": 45000 }), ["nyc.sprinter-executive.hpn unknown"]);
  const missing = factoryBook();
  delete missing["hour.sedan"];
  assert.deepEqual(codes(missing), ["hour.sedan missing"]);
  assert.deepEqual(codes(with_({ "air.sedan.ewr": "17500" })), ["air.sedan.ewr type"]);
  assert.deepEqual(codes(with_({ "air.sedan.ewr": 17500.5 })), ["air.sedan.ewr type"]);
  assert.deepEqual(codes(with_({ "nyc.electric.jfk": -25000 })), ["nyc.electric.jfk bounds"]);
  assert.deepEqual(codes(with_({ "nyc.electric.jfk": null })), ["nyc.electric.jfk type"]);
  assert.deepEqual(codes(with_({ "hour.sedan": null })), ["hour.sedan type"]);
  assert.deepEqual(codes(with_({ "hour.first": 17000 })), []);
  assert.deepEqual(codes(with_({ "air.suv.lga": null, "air.sedan.jfk": null })), []);
  assert.deepEqual(codes(with_({ owner_peak: true })), ["owner_peak unknown"]);
  assert.deepEqual(codes(with_({ owner_peak: false })), ["owner_peak unknown"]);
  assert.deepEqual(codes(with_({ "air.suv.lga": Number.NaN })), ["air.suv.lga type"]);
  assert.deepEqual(codes(with_({ "air.suv.lga": Infinity })), ["air.suv.lga type"]);
});

await test("P1: every price accepts both ends of its bounds and refuses one cent outside each end, with the whole absolute limits as its bounds", () => {
  const absolute = { air: [9000, 100000], electric: [9000, 100000], sprinter: [25000, 300000], car: [5000, 50000], van: [10000, 80000], long: [20000, 1000000], trip: [20000, 500000], route: [9000, 1000000], extra: [500, 20000], hours: [3, 8], "north-less": [0, 5000], hamptons: [100000, 160000], "hamptons-long": [100000, 160000], fee: [500, 2000], north: [0, 1], boro: [9000, 100000], wait: [50, 1000], nynj: [0, 5000], hpn: [0, 1], airlow: [9000, 100000] };
  const sprinter = (key) => Object.hasOwn(RATES.VEHICLES, key) && RATES.VEHICLES[key].cls === "sprinter";
  for (const spec of KEYS) {
    const limits = spec.group === "air" ? absolute.air : spec.group === "nyc" ? (spec.rate === "electric" ? absolute.electric : spec.rate === "vip" ? absolute.air : absolute.sprinter) : spec.group === "hour" ? (RATES.VEHICLES[spec.vehicle].cls === "sprinter" ? absolute.van : absolute.car) : spec.group === "pair" ? (sprinter(spec.rate) ? absolute.sprinter : absolute.air) : spec.group === "rule" ? absolute[spec.rule] : spec.group === "low" ? (spec.rate === "electric" ? [5000, 100000] : [10000, 300000]) : absolute[spec.group];
    assert.deepEqual(spec.absolute, limits, spec.key);
    assert.equal(spec.min, spec.key === "rule.north" ? 0 : limits[0], spec.key);
    assert.equal(spec.max, spec.key === "rule.north" ? 1 : limits[1], spec.key);
    assert.deepEqual(codes(with_({ [spec.key]: spec.min })), [], `${spec.key} at ${spec.min}`);
    assert.deepEqual(codes(with_({ [spec.key]: spec.max })), [], `${spec.key} at ${spec.max}`);
    assert.deepEqual(codes(with_({ [spec.key]: spec.min - 1 })), [`${spec.key} bounds`], spec.key);
    assert.deepEqual(codes(with_({ [spec.key]: spec.max + 1 })), [`${spec.key} bounds`], spec.key);
  }
  const sedan = KEYS.find((k) => k.key === "air.sedan.jfk");
  assert.deepEqual([sedan.min, sedan.max], [9000, 100000]);
  assert.deepEqual(["nyc.vip.jfk", "hour.vip", "wait.vip"].map((key) => [KEYS.find((k) => k.key === key).min, KEYS.find((k) => k.key === key).max]), [[9000, 100000], [5000, 50000], [50, 1000]]);
});

await test("P1: an Automatic cell's bounds come from its Times Square price with the defaults, the same on every date, and null is allowed only for the 16 airport cells and First Class by the hour", async () => {
  const figures = await timesSquare(FACTORY, "2026-12-09");
  for (const date of ["2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"]) assert.deepEqual({ ...(await timesSquare(FACTORY, date)), date: "" }, { ...figures, date: "" }, date);
  for (const spec of KEYS.filter((k) => k.group === "air")) {
    const own = factoryBook()[spec.key];
    assert.equal(spec.reference, own === null ? figures.air[spec.cls][spec.airport] : own, spec.key);
    assert.equal(spec.nullable, true);
  }
  assert.equal(KEYS.find((k) => k.key === "air.first.ewr").reference, 30452);
  assert.deepEqual(KEYS.filter((k) => k.nullable).map((k) => k.key), [...KEYS.slice(0, 113).filter((k) => k.group === "air").map((k) => k.key), "hour.first", ...KEYS.slice(113).filter((k) => ["air", "boro", "low", "airlow"].includes(k.group)).map((k) => k.key)]);
});

await test("P1: the invariant check refuses a flat whose Fare split is zero and a flat whose fee and tolls would go negative, and checkBook runs it once every value is in bounds", () => {
  const tollsOf = (key, airport) => withTables(FACTORY, () => priceLeg(key, airport).tolls);
  const zero = tablesOf(with_({ "nyc.electric.jfk": 25000 }));
  const broken = structuredClone(zero);
  broken.AIRPORT_TOTALS.electric.jfk = tollsOf("electric", "jfk");
  broken.AIRPORT_FARES.electric.jfk = 0;
  assert.deepEqual(tableProblems(broken).map((p) => `${p.key} ${p.code}`), ["nyc.electric.jfk split"]);
  const negative = structuredClone(zero);
  negative.AIRPORT_FARES["sprinter-limo"].ewr = negative.AIRPORT_TOTALS["sprinter-limo"].ewr;
  assert.deepEqual(tableProblems(negative).map((p) => `${p.key} ${p.code}`), ["nyc.sprinter-limo.ewr tolls"]);
  const flat = structuredClone(zero);
  flat.OWNER_FLATS.sedan.ewr = tollsOf("sedan", "ewr");
  assert.deepEqual(tableProblems(flat).map((p) => `${p.key} ${p.code}`), ["air.sedan.ewr split"]);
  const hour = structuredClone(zero);
  hour.VEHICLES.sedan.hourly = 0;
  assert.deepEqual(tableProblems(hour).map((p) => `${p.key} ${p.code}`), ["hour.sedan hourly"]);
  assert.deepEqual(tableProblems(FACTORY), []);
  for (const spec of KEYS) for (const value of [spec.min, spec.max]) assert.deepEqual(tableProblems(tablesOf(with_({ [spec.key]: value }))), [], `${spec.key} ${value}`);
});

await test("an Electric Class or Sprinter number keeps today's tolls line and splits the rest at 12% the way every all-in price does, and a VIP First Class SUV number at Morristown splits the same way with its tolls inside", () => {
  for (const spec of KEYS.filter((k) => k.group === "nyc")) {
    const legIn = (table) => withTables(table, () => (spec.airport === "mmu" ? fixPrice({ tolls: 0 }, table.FIELD_TOTALS[spec.rate].mmu) : priceLeg(spec.rate, spec.airport)));
    const before = legIn(FACTORY);
    for (const value of [spec.min, spec.min + 1, spec.min + 7, Math.round((spec.min + spec.max) / 2), spec.max - 3, spec.max]) {
      const leg = legIn(tablesOf(with_({ [spec.key]: value })));
      assert.equal(leg.total, value, spec.key);
      assert.equal(leg.tolls, before.tolls, spec.key);
      assert.equal(leg.fare + leg.fee + leg.tolls, value, spec.key);
      assert.ok(leg.fee - Math.round((leg.fare * 12) / 100) >= 0 && leg.fee - Math.round((leg.fare * 12) / 100) <= 1, `${spec.key} ${value} fee ${leg.fee} fare ${leg.fare}`);
    }
  }
  const fixed = withTables(tablesOf(with_({ "nyc.electric.jfk": 27000 })), () => priceLeg("electric", "jfk"));
  assert.deepEqual([fixed.fare, fixed.fee, fixed.tolls], [22968, 2756, 1276]);
});

await test("P2: diffBooks lists exactly the changed keys in key order, and an empty list for the same book", () => {
  assert.deepEqual(diffBooks(factoryBook(), factoryBook()), []);
  const next = with_({ "air.sedan.ewr": 18000, "hour.first": 17000, "hour.sprinter-limo": 27000, "air.suv.lga": 17500 });
  assert.deepEqual(diffBooks(factoryBook(), next), [
    { key: "air.suv.lga", old: null, new: 17500 },
    { key: "air.sedan.ewr", old: 17500, new: 18000 },
    { key: "hour.first", old: null, new: 17000 },
    { key: "hour.sprinter-limo", old: 26500, new: 27000 },
  ]);
  const undone = { ...next };
  for (const change of diffBooks(factoryBook(), next).filter((c) => c.key !== "hour.sprinter-limo")) undone[change.key] = change.old;
  assert.deepEqual(diffBooks(next, undone).map((c) => c.key), ["air.suv.lga", "air.sedan.ewr", "hour.first"]);
  assert.deepEqual(diffBooks(factoryBook(), undone), [{ key: "hour.sprinter-limo", old: 26500, new: 27000 }]);
  assert.deepEqual(diffBooks(next, factoryBook()).map((c) => [c.key, c.new]), [["air.suv.lga", null], ["air.sedan.ewr", 17500], ["hour.first", null], ["hour.sprinter-limo", 26500]]);
});

await test("a number in an Automatic cell gives it a flat Manhattan price, and Automatic on a numbered cell returns it to route pricing", () => {
  const book = tablesOf(with_({ "air.sedan.lga": 15000, "air.sedan.ewr": null }));
  assert.equal(book.OWNER_FLATS.sedan.lga, 15000);
  assert.deepEqual(book.FLAT_KEEP.sedan.lga, ["manhattan"]);
  assert.equal(Object.hasOwn(book.OWNER_FLATS.sedan, "ewr"), false);
  assert.equal(Object.hasOwn(book.FLAT_KEEP.sedan, "ewr"), false);
  const none = tablesOf(with_(Object.fromEntries(KEYS.filter((k) => k.group === "air").map((k) => [k.key, null]))));
  assert.deepEqual([none.OWNER_FLATS, none.FLAT_KEEP], [{}, {}]);
  const first = tablesOf(with_({ "hour.first": 17000 }));
  assert.deepEqual([first.VEHICLES.first.hourly, first.TRUE_NORTH_HOURLY.first], [17000, 16071]);
  assert.equal(Object.hasOwn(FACTORY.TRUE_NORTH_HOURLY, "first"), false);
});

const inputOf = (airport, date) => readInput({ trip_type: "one", from_text: "1535 Broadway, New York, NY 10036", to_text: "John F. Kennedy (JFK)", to_id: airport, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options" });

await test("P9: two pricing runs with different books, forced to interleave at their awaits, each price every class with their own book", async () => {
  const cheap = tablesOf(with_({ "air.sedan.jfk": 15000, "air.suv.jfk": 16000, "air.first.jfk": 29000, "air.premium.jfk": 21000, "nyc.electric.jfk": 24000, "nyc.vip.jfk": 34000, "nyc.sprinter-executive.jfk": 44000, "hour.sedan": 8000 }));
  const dear = tablesOf(with_({ "air.sedan.jfk": 19000, "air.suv.jfk": 20000, "air.first.jfk": 33000, "air.premium.jfk": 25000, "nyc.electric.jfk": 26000, "nyc.vip.jfk": 36000, "nyc.sprinter-executive.jfk": 47000, "hour.sedan": 9000 }));
  const trip = await placeTrip(inputOf("jfk", "2026-12-09"), {});
  const order = [];
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const run = (book, name) => withTables(book, async () => {
    const out = [];
    for (const key of RATE_KEYS) {
      const vehicle = RATES.VEHICLES[key] && RATES.VEHICLES[key].cls === "sprinter" ? key : "";
      out.push(priceTrip({ ...trip, class: vehicle ? "sprinter" : key, vehicle }).total);
      order.push(name);
      if (name === "a" && out.length === 3) await gate;
      else await new Promise((resolve) => setImmediate(resolve));
    }
    out.push(hourlyPrice("sedan", 3).fare);
    return out;
  });
  const a = run(cheap, "a");
  const b = run(dear, "b").then((value) => {
    release();
    return value;
  });
  const [x, y] = await Promise.all([a, b]);
  assert.ok(order.indexOf("b") < order.lastIndexOf("a"), "the runs did not interleave");
  const expect = (book) => withTables(book, () => [...RATE_KEYS.map((key) => priceTrip({ ...trip, class: RATES.VEHICLES[key] && RATES.VEHICLES[key].cls === "sprinter" ? "sprinter" : key, vehicle: RATES.VEHICLES[key] && RATES.VEHICLES[key].cls === "sprinter" ? key : "" }).total), hourlyPrice("sedan", 3).fare]);
  assert.deepEqual(x, expect(cheap));
  assert.deepEqual(y, expect(dear));
  assert.deepEqual(x.slice(0, 6), [16000, 21000, 34000, 29000, 15000, 24000]);
  assert.deepEqual(y.slice(0, 6), [20000, 25000, 36000, 33000, 19000, 26000]);
  assert.deepEqual([x.at(-1), y.at(-1)], [24000, 27000]);
});

await test("P9: under PRICES_STRICT=1 a pricing call outside withTables throws while a request runs, the factory tables answer when none runs, and the context is gone after the run", async () => {
  assert.equal(process.env.PRICES_STRICT, "1", "the runner sets PRICES_STRICT=1");
  let release;
  const hold = new Promise((resolve) => (release = resolve));
  const running = withTables(tablesOf(with_({ "hour.sedan": 9000 })), async () => {
    await hold;
    return tables().VEHICLES.sedan.hourly;
  });
  assert.throws(() => hourlyPrice("sedan", 3), /prices-no-context/);
  assert.throws(() => tables(), /prices-no-context/);
  setTimeout(() => assert.throws(() => hourlyPrice("sedan", 3), /prices-no-context/), 0);
  await new Promise((resolve) => setTimeout(resolve, 5));
  release();
  assert.equal(await running, 9000);
  assert.equal(tables(), FACTORY);
  assert.equal(hourlyPrice("sedan", 3).fare, 25500);
  assert.equal(withTables(FACTORY, () => tables()), FACTORY);
  assert.throws(() => withTables(FACTORY, () => {
    throw new Error("boom");
  }), /boom/);
  assert.equal(hourlyPrice("sedan", 3).fare, 25500);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-book tests passed");
process.exit(0);
