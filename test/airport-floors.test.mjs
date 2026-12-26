import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VIP_ADDED, vipCard } from "./vip-lib.mjs";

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

const DATE = P.pricingDay(new Date(Date.now() + 9 * 86400000));
const MAN = "1535 Broadway, New York, NY 10036";
const ARDSLEY = "Ardsley, NY 10502";
const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const CARS = ["sedan", "suv", "premium", "first"];
const HPN = { sedan: 25000, suv: 29000, premium: 32500, first: 42000, electric: 35000 };
const at = (end, id) => ({ [`${end}_text`]: localById(id).label, [`${end}_id`]: id });
const input = (fields) => T.readInput({ trip_type: "one", date: DATE, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", ...fields });
async function driven(fields, miles, minutes, tolls = 0) {
  const made = await T.placeTrip(input(fields), {});
  return { ...made, legs: made.legs.map((item) => ({ ...item, reason: "", ride: { tenths: Math.round(miles * 10), minutes, tolls } })) };
}
const routed = (fields) => T.resolveTrip(input({ ...fields, ...(fields.return && { return_date: DATE }) }), { now: Date.now() });
const carOf = (key) => (SPRINTERS.includes(key) ? ["sprinter", key] : [key, ""]);
const price = (table, made, key) => {
  const [cls, vehicle] = carOf(key);
  return withTables(table, () => T.priceTrip({ ...made, class: cls, vehicle }));
};
const basis = (table, made, key) => {
  const [cls, vehicle] = carOf(key);
  return withTables(table, () => T.legBasis({ ...made, class: cls, vehicle }, key));
};
const book = (changes = {}) => P.tablesOf({ ...P.FACTORY_BOOK, ...changes });
const ON = book({ "hpn.outside": 1 });

await test("the owner's booking: Ardsley to Atlantic Aviation at Westchester in a Business SUV, 15.7 miles, is $186.10 by distance today, and with Westchester prices outside NYC on it is his $290, Sedan $250, Premium $325, Electric $350 and First $420, while Sprinters stay by distance", async () => {
  const trip = await driven({ from_text: ARDSLEY, ...at("to", "hpn-atlantic") }, 15.7, 25);
  assert.equal(trip.ends.to.zone, "hpn");
  assert.equal(price(FACTORY, trip, "suv").total, 18610);
  for (const key of [...CARS, "electric"]) {
    const was = price(FACTORY, trip, key).total;
    assert.ok(was < HPN[key], `${key} ${was}`);
    const now = price(ON, trip, key);
    assert.equal(now.total, HPN[key], key);
    assert.equal(now.lines.reduce((sum, line) => sum + line.cents, 0), HPN[key], key);
    assert.deepEqual(basis(ON, trip, key).map((item) => [item.basis, item.key, item.total, item.how, item.offers]), [["westchester", key === "electric" ? "nyc.electric.hpn" : `air.${key}.hpn`, HPN[key], [{ kind: "westchester", key: "hpn.outside" }], []]], key);
    assert.deepEqual(basis(FACTORY, trip, key).map((item) => item.offers.filter((offer) => offer.kind === "westchester")), [[{ kind: "westchester", key: "hpn.outside", cents: HPN[key] }]], key);
  }
  for (const key of SPRINTERS) {
    assert.deepEqual(price(ON, trip, key), price(FACTORY, trip, key), key);
    assert.ok(basis(FACTORY, trip, key).every((item) => !item.offers.some((offer) => offer.kind === "westchester")), key);
  }
});

await test("both directions, a round trip and a typed or picked Westchester count: each leg costs at least the Westchester price, and a typed FBO with its White Plains ZIP counts too", async () => {
  const cases = [
    await driven({ from_text: ARDSLEY, ...at("to", "hpn") }, 15.7, 25),
    await driven({ ...at("from", "hpn"), to_text: ARDSLEY }, 15.7, 25),
    await driven({ ...at("from", "hpn-signature"), to_text: ARDSLEY }, 15.7, 25),
    await driven({ from_text: ARDSLEY, to_text: "Westchester County Airport" }, 15.7, 25),
    await driven({ from_text: ARDSLEY, to_text: "Atlantic Aviation, White Plains, NY 10604" }, 15.7, 25),
    await routed({ from_text: ARDSLEY, ...at("to", "hpn-million") }),
  ];
  for (const trip of cases) {
    for (const key of [...CARS, "electric"]) assert.equal(price(ON, trip, key).total, HPN[key], `${trip.from_text} to ${trip.to_text} ${key}`);
  }
  const round = await routed({ from_text: ARDSLEY, ...at("to", "hpn"), return: "1", return_time: "18:00" });
  assert.equal(round.legs.length, 2);
  for (const key of [...CARS, "electric"]) {
    const now = price(ON, round, key);
    assert.deepEqual(now.legs.map((item) => item.total), [HPN[key], HPN[key]], key);
    assert.deepEqual(basis(ON, round, key).map((item) => [item.back, item.basis]), [[false, "westchester"], [true, "westchester"]], key);
  }
  const homes = await driven({ ...at("from", "hpn"), to_text: "38 Wolfe Lane, West Harrison, NY 10604" }, 2, 6);
  for (const key of [...CARS, "electric"]) assert.equal(price(ON, homes, key).total, HPN[key], `a street in the airport ZIP is outside New York City ${key}`);
  const street = await driven({ from_text: ARDSLEY, to_text: "38 Wolfe Lane, West Harrison, NY 10604" }, 3, 8);
  for (const key of [...CARS, "electric"]) assert.deepEqual(price(ON, street, key), price(FACTORY, street, key), `a street in the airport ZIP is not Westchester ${key}`);
  const field = await driven({ from_text: ARDSLEY, to_text: "136 Tower Rd, White Plains, NY 10604" }, 3, 8);
  for (const key of [...CARS, "electric"]) assert.equal(price(ON, field, key).total, HPN[key], `Million Air's street on the airport is Westchester ${key}`);
});

await test("stops follow the airport price rule: Sedan, SUV, Premium and First pay the larger of the Westchester price and the trip by distance, plus the extra stop, and Electric Class the larger of the trip through the stop and the Westchester price plus the stop", async () => {
  const stop = await routed({ from_text: ARDSLEY, stop1_text: "Scarsdale, NY 10583", ...at("to", "hpn-atlantic") });
  assert.equal(stop.legs.length, 1);
  assert.equal(stop.legs[0].stops, 1);
  for (const key of CARS) {
    const was = price(FACTORY, stop, key);
    const now = price(ON, stop, key);
    assert.equal(now.stops, FACTORY.EXTRAS.stop, key);
    assert.equal(now.total, Math.max(was.total - was.stops, HPN[key]) + FACTORY.EXTRAS.stop, key);
    assert.equal(basis(ON, stop, key)[0].basis, "westchester", key);
    assert.deepEqual(basis(ON, stop, key)[0].how.map((step) => step.kind), ["westchester", "stops"], key);
  }
  const was = price(FACTORY, stop, "electric");
  const now = price(ON, stop, "electric");
  assert.ok(now.total >= HPN.electric && now.total >= was.total, `${now.total}`);
  assert.equal(now.total, Math.max(was.total, HPN.electric + FACTORY.EXTRAS.stop));
  const far = await driven({ from_text: ARDSLEY, ...at("to", "hpn") }, 120, 150);
  for (const key of [...CARS, "electric"]) assert.deepEqual(price(ON, far, key), price(FACTORY, far, key), `a long trip already costs more ${key}`);
});

await test("only trips between Westchester and a place outside New York City move: Manhattan, the boroughs, JFK and LaGuardia keep today's prices, Newark, Teterboro and Islip count as outside, Westchester to Greenwich beats the True North limit, and the VIP First Class SUV costs $400 from all of New York City and never less than $400 on any trip to or from Westchester, whatever the switch says", async () => {
  const same = [
    await driven({ from_text: MAN, ...at("to", "hpn") }, 33, 50),
    await driven({ from_text: "100 Court St, Brooklyn, NY 11201", ...at("to", "hpn") }, 42, 65),
    await driven({ ...at("from", "hpn"), ...at("to", "jfk") }, 30, 45),
    await driven({ ...at("from", "lga"), ...at("to", "hpn") }, 20, 35),
    await driven({ from_text: MAN, to_text: ARDSLEY }, 22, 40),
    await driven({ from_text: ARDSLEY, to_text: "10 Elm St, Greenwich, CT 06830" }, 15, 25),
  ];
  for (const trip of same) for (const key of T.DRIVEN_KEYS) assert.deepEqual(price(ON, trip, key), price(FACTORY, trip, key), `${trip.from_text} to ${trip.to_text} ${key}`);
  const vip = (table, trip) => withTables(table, () => T.classReason({ ...trip, class: "vip", vehicle: "" }, "vip") || T.priceTrip({ ...trip, class: "vip", vehicle: "" }));
  assert.deepEqual(same.map((trip) => vip(ON, trip)), same.map((trip) => vip(FACTORY, trip)));
  assert.deepEqual(same.map((trip) => vip(ON, trip)).map((answer) => (typeof answer === "string" ? answer : answer.total)), [40000, 40000, vipCard(300, ["NY", "NY"]), 40000, vipCard(220, ["NY", "NY"]), vipCard(150, ["NY", "CT"])]);
  assert.deepEqual([vipCard(300, ["NY", "NY"]), vipCard(200, ["NY", "NY"]), vipCard(220, ["NY", "NY"]), vipCard(150, ["NY", "CT"])], [41936, 36816, 37840, 34256]);
  const away = [
    await driven({ ...at("from", "hpn"), ...at("to", "ewr") }, 30, 50),
    await driven({ ...at("from", "teb"), ...at("to", "hpn") }, 20, 35),
    await driven({ ...at("from", "isp"), ...at("to", "hpn") }, 2, 6),
    await driven({ ...at("from", "hpn"), to_text: "10 Elm St, Greenwich, CT 06830" }, 9, 18),
  ];
  const AWAY = [vipCard(300, ["NY", "NJ"]), 40000, 40000, 40000];
  assert.equal(AWAY[0], 43936);
  for (const [i, trip] of away.entries()) {
    assert.deepEqual([vip(ON, trip).total, vip(FACTORY, trip).total], [AWAY[i], AWAY[i]], `${trip.from_text} to ${trip.to_text} vip`);
    for (const key of [...CARS, "electric"]) {
      const was = price(FACTORY, trip, key).total;
      assert.equal(price(ON, trip, key).total, Math.max(was, HPN[key]), `${trip.from_text} to ${trip.to_text} ${key}`);
    }
  }
  const greenwich = away.at(-1);
  assert.ok(price(FACTORY, greenwich, "suv").total <= R.TRUE_NORTH_CAPS["hpn-greenwich"].totals.suv);
  assert.equal(price(ON, greenwich, "suv").total, 29000);
});

await test("the Westchester price used is the owner's own: a changed price moves the floor, a cleared one drops it for that car only, and his borough prices at Westchester never feed it", async () => {
  const trip = await driven({ from_text: ARDSLEY, ...at("to", "hpn") }, 15.7, 25);
  assert.equal(price(book({ "hpn.outside": 1, "air.suv.hpn": 30500 }), trip, "suv").total, 30500);
  assert.equal(price(book({ "hpn.outside": 1, "nyc.electric.hpn": 36000 }), trip, "electric").total, 36000);
  const cleared = book({ "hpn.outside": 1, "air.suv.hpn": null });
  assert.deepEqual(price(cleared, trip, "suv"), price(FACTORY, trip, "suv"));
  assert.equal(basis(cleared, trip, "suv")[0].basis, "distance");
  assert.equal(price(cleared, trip, "sedan").total, HPN.sedan);
  assert.equal(price(book({ "hpn.outside": 1, "boro.suv.hpn.bronx": 50000 }), trip, "suv").total, HPN.suv);
  assert.equal(price(book({ "hpn.outside": 0 }), trip, "suv").total, 18610);
});

await test("a lowest airport price raises any cheaper trip to or from JFK, LaGuardia, Newark, Teterboro, Westchester, Islip, Stewart and Republic for that car, both ways and on each leg, and never lowers a higher one", async () => {
  const table = book({ "airlow.suv": 24000 });
  for (const airport of ["jfk", "lga", "ewr", "teb", "hpn"]) {
    for (const trip of [await driven({ from_text: MAN, ...at("to", airport) }, 15, 35), await driven({ ...at("from", airport), to_text: MAN }, 15, 35)]) {
      const was = price(FACTORY, trip, "suv").total;
      const now = price(table, trip, "suv");
      assert.equal(now.total, Math.max(was, 24000), `${trip.from_text} to ${trip.to_text}`);
      assert.equal(basis(table, trip, "suv")[0].basis, was < 24000 ? "airport-lowest" : basis(FACTORY, trip, "suv")[0].basis, `${trip.from_text} to ${trip.to_text}`);
      for (const key of T.RATE_KEYS.filter((k) => k !== "suv")) assert.deepEqual(price(table, trip, key), price(FACTORY, trip, key), `${airport} ${key}`);
    }
  }
  for (const id of ["isp", "swf", "frg-atlantic"]) {
    const trip = await driven({ ...at("from", id), to_text: "Ronkonkoma, NY 11779" }, 3, 8);
    assert.equal(price(table, trip, "suv").total, 24000, id);
    assert.deepEqual(basis(table, trip, "suv").map((item) => [item.basis, item.key]), [["airport-lowest", "airlow.suv"]], id);
  }
  const round = await routed({ from_text: MAN, ...at("to", "lga"), return: "1", return_time: "18:00" });
  assert.deepEqual(price(table, round, "suv").legs.map((item) => item.total), [24000, 24000]);
  const pair = await T.placeTrip(input({ ...at("from", "ewr"), ...at("to", "jfk") }), {});
  const paired = await driven({ ...at("from", "ewr"), ...at("to", "jfk") }, 49, 60);
  assert.equal(price(table, paired, "suv").total, R.AIRPORT_PAIRS["ewr-jfk"].suv);
  assert.equal(price(book({ "airlow.suv": 30000 }), paired, "suv").total, 30000);
  assert.ok(pair.legs.length === 1);
  const long = await driven({ ...at("from", "jfk"), to_text: "Philadelphia, PA 19103" }, 100, 120);
  assert.deepEqual(price(table, long, "suv"), price(FACTORY, long, "suv"));
  const city = await driven({ from_text: MAN, to_text: "10 Elm St, Greenwich, CT 06830" }, 35, 60);
  const short = await driven({ from_text: MAN, to_text: "350 5th Ave, New York, NY 10118" }, 1, 5);
  for (const trip of [city, short]) assert.deepEqual(price(book({ "airlow.suv": 100000 }), trip, "suv"), price(FACTORY, trip, "suv"));
  const lowest = book(Object.fromEntries(CARS.map((cls) => [`airlow.${cls}`, 9000])));
  for (const airport of ["jfk", "lga", "ewr", "teb", "hpn"]) {
    const trip = await driven({ from_text: MAN, ...at("to", airport) }, 15, 35);
    for (const key of T.RATE_KEYS) assert.deepEqual(price(lowest, trip, key), price(FACTORY, trip, key), `$90 never lowers ${airport} ${key}`);
  }
});

await test("by the hour, Electric Class and the Sprinters never take a lowest airport price, and the two settings together charge the larger", async () => {
  const both = book({ "hpn.outside": 1, "airlow.suv": 31000, "airlow.sedan": 20000 });
  const trip = await driven({ from_text: ARDSLEY, ...at("to", "hpn") }, 15.7, 25);
  assert.equal(price(both, trip, "suv").total, 31000);
  assert.equal(basis(both, trip, "suv")[0].basis, "airport-lowest");
  assert.equal(price(both, trip, "sedan").total, HPN.sedan);
  assert.equal(basis(both, trip, "sedan")[0].basis, "westchester");
  const all = book(Object.fromEntries(CARS.map((cls) => [`airlow.${cls}`, 100000])));
  const jfk = await driven({ from_text: MAN, ...at("to", "jfk") }, 17, 40);
  for (const key of ["electric", ...SPRINTERS]) assert.deepEqual(price(all, jfk, key), price(FACTORY, jfk, key), key);
  const hourly = await T.placeTrip(T.readInput({ trip_type: "hour", ...at("from", "jfk"), date: DATE, time: "10:00", hours: "3", passengers: "2", class: "suv", tip: "0", action: "options" }), {});
  for (const vehicle of Object.keys(R.VEHICLES)) {
    const cls = R.VEHICLES[vehicle].cls;
    assert.deepEqual(withTables(all, () => T.priceTrip({ ...hourly, class: cls, vehicle })), withTables(FACTORY, () => T.priceTrip({ ...hourly, class: cls, vehicle })), vehicle);
  }
});

await test("the five keys: the switch is Off by default, On or Off only, the lowest airport prices start empty with the airport limits, $90 to $1,000, all in the Airport section, and a book needs all five or none", () => {
  assert.deepEqual(P.FLOOR_KEYS, ["hpn.outside", "airlow.sedan", "airlow.suv", "airlow.premium", "airlow.first"]);
  assert.deepEqual(P.KEY_NAMES.slice(212, 217), P.FLOOR_KEYS);
  assert.deepEqual(P.KEY_NAMES.slice(217), [...P.VIP_KEYS, ...VIP_ADDED]);
  const hpn = P.keySpec("hpn.outside");
  assert.deepEqual([hpn.min, hpn.max, hpn.nullable, hpn.section, hpn.unit, P.FACTORY_BOOK["hpn.outside"]], [0, 1, false, "airport", "switch", 0]);
  for (const cls of CARS) {
    const spec = P.keySpec(`airlow.${cls}`);
    assert.deepEqual([spec.min, spec.max, spec.nullable, spec.section, spec.unit, P.FACTORY_BOOK[spec.key]], [9000, 100000, true, "airport", "money", null], spec.key);
    for (const value of [spec.min, spec.max, null]) assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: value }), [], `${spec.key} ${value}`);
    for (const value of [spec.min - 1, spec.max + 1]) assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: value }).map((p) => p.code), ["bounds"], `${spec.key} ${value}`);
    assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: 20000.5 }).map((p) => p.code), ["type"], spec.key);
  }
  for (const value of [2, -1]) assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, "hpn.outside": value }).map((p) => p.code), ["bounds"]);
  assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, "hpn.outside": null }).map((p) => p.code), ["type"]);
  assert.deepEqual([P.keyLabel("hpn.outside"), P.keyLabel("airlow.suv"), P.keyLabel("airlow.first")], ["Westchester prices outside NYC", "Business SUV, lowest airport price", "First Class, lowest airport price"]);
  assert.deepEqual([P.valueText(0, "hpn.outside"), P.valueText(1, "hpn.outside"), P.valueText(null, "airlow.suv"), P.valueText(24000, "airlow.suv")], ["Off", "On", "No lowest price", "$240.00"]);
  assert.equal(P.changeLine({ key: "airlow.suv", old: null, new: 24000 }, {}), "Business SUV, lowest airport price, No lowest price to $240.00.");
  assert.equal(P.changeLine({ key: "hpn.outside", old: 0, new: 1 }), "Westchester prices outside NYC, Off to On.");
  assert.deepEqual([P.tablesOf(P.FACTORY_BOOK).HPN_OUT, P.tablesOf(P.FACTORY_BOOK).AIR_LOW], [false, {}]);
  assert.deepEqual([ON.HPN_OUT, book({ "airlow.first": 50000 }).AIR_LOW], [true, { first: 50000 }]);
  const today = Object.fromEntries(P.KEY_NAMES.slice(0, 212).map((key) => [key, P.FACTORY_BOOK[key]]));
  assert.deepEqual(P.fillBook(today), P.FACTORY_BOOK);
  assert.deepEqual(P.checkBook(P.fillBook(today)), []);
  const { "airlow.first": _, ...part } = P.FACTORY_BOOK;
  assert.deepEqual(P.checkBook(P.fillBook(part)).map((p) => `${p.key} ${p.code}`), ["airlow.first missing"]);
  assert.equal(P.sectionKeys("airport").filter((key) => P.FLOOR_KEYS.includes(key)).length, 5);
});

await test("with the five keys at their starting values every total, line and leg equals the live release, under the starting prices, today's 212 key book and the owner's book, on the trips the two settings touch, and the VIP First Class SUV has its own price on each of them: $400 at Westchester, $350 from Manhattan, its card by distance and $457 between Newark and JFK", async () => {
  const LIVE = "/Users/alghuman/nycluxride-work/rel3-2026-12-10-proof/trees/live/rel3/api";
  const LT = await import(`${LIVE}/_trip.mjs`);
  const LP = await import(`${LIVE}/_prices.mjs`);
  const LB = await import(`${LIVE}/_book.mjs`);
  const owner = JSON.parse(readFileSync(new URL("./fixtures/live-book-113.json", import.meta.url), "utf8")).book;
  const ROWS = [
    [{ from_text: ARDSLEY, ...at("to", "hpn-atlantic") }, 15.7, 25],
    [{ ...at("from", "hpn"), to_text: ARDSLEY }, 15.7, 25],
    [{ ...at("from", "hpn"), to_text: "10 Elm St, Greenwich, CT 06830" }, 9, 18],
    [{ ...at("from", "hpn"), ...at("to", "ewr") }, 30, 50],
    [{ ...at("from", "isp"), ...at("to", "hpn") }, 2, 6],
    [{ from_text: ARDSLEY, to_text: "Atlantic Aviation, White Plains, NY 10604" }, 15.7, 25],
    [{ from_text: MAN, ...at("to", "lga") }, 9, 30],
    [{ ...at("from", "jfk"), to_text: MAN }, 17, 40],
    [{ ...at("from", "swf"), to_text: MAN }, 60, 75],
    [{ ...at("from", "ewr"), ...at("to", "jfk") }, 49, 60],
  ];
  const place = async (M, [fields, miles, minutes]) => {
    const made = await M.placeTrip(M.readInput({ trip_type: "one", date: DATE, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", ...fields }), {});
    return { ...made, legs: made.legs.map((item) => ({ ...item, reason: "", ride: { tenths: Math.round(miles * 10), minutes, tolls: 0 } })) };
  };
  const today = Object.fromEntries(P.KEY_NAMES.slice(0, 212).map((key) => [key, P.fillBook(owner)[key]]));
  const books = [["starting prices", LB.FACTORY, P.tablesOf(P.FACTORY_BOOK)], ["today's 212 key book", LP.tablesOf(LP.fillBook(owner)), P.tablesOf(P.fillBook(today))], ["the owner's book", LP.tablesOf(LP.fillBook(owner)), P.tablesOf(P.fillBook(owner))]];
  let compared = 0;
  for (const [name, was, now] of books) {
    for (const row of ROWS) {
      const [o, w] = [await place(LT, row), await place(T, row)];
      for (const key of T.DRIVEN_KEYS) {
        const [cls, vehicle] = carOf(key);
        const before = LB.withTables(was, () => LT.priceTrip({ ...o, class: cls, vehicle }));
        const after = withTables(now, () => T.priceTrip({ ...w, class: cls, vehicle }));
        assert.deepEqual([after.total, after.lines, after.legs], [before.total, before.lines, before.legs], `${name} ${row[0].from_text} to ${row[0].to_text} ${key}`);
        compared += 1;
      }
    }
  }
  assert.equal(compared, books.length * ROWS.length * T.DRIVEN_KEYS.length);
  const vip = [];
  for (const [, , now] of books) {
    for (const row of ROWS) {
      const w = { ...(await place(T, row)), class: "vip", vehicle: "" };
      vip.push(withTables(now, () => T.classReason(w, "vip") || T.priceTrip(w).total));
    }
  }
  const OWN = [40000, 40000, 40000, 43936, 40000, 40000, 35000, 35000, vipCard(600, ["NY", "NY"]), 45700];
  assert.equal(OWN[8], 64396);
  assert.deepEqual(vip, [...OWN, ...OWN, ...OWN]);
  assert.deepEqual(await P.hpnFigures(P.tablesOf(P.FACTORY_BOOK), DATE), { sedan: 15925, suv: 18610, premium: 21953, first: 28665, electric: 21739 });
  assert.deepEqual(await P.hpnFigures(ON, DATE), HPN);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll airport floor tests passed");
process.exit(0);
