import assert from "node:assert/strict";

process.env.GOOGLE_MOCK = "true";
delete process.env.PRICES_LIVE;

const R = await import("../api/_rates.mjs");
const P = await import("../api/_prices.mjs");
const T = await import("../api/_trip.mjs");
const { FACTORY, withTables } = await import("../api/_book.mjs");
const { localById } = await import("../api/_places.mjs");
const { LABELS } = await import("../api/_copy.mjs");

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
const BROOKLYN = "100 Court St, Brooklyn, NY 11201";
const QUEENS = "35-01 Ditmars Blvd, Queens, NY 11105";
const MAN = "1535 Broadway, New York, NY 10036";
const label = (id) => localById(id).label;
const input = (fields) => T.readInput({ trip_type: "one", date: DATE, time: "10:00", passengers: "2", class: "suv", tip: "0", action: "options", ...fields });
async function trip(fields, ride = null) {
  const made = await T.placeTrip(input(fields), {});
  return ride ? { ...made, legs: made.legs.map((item) => ({ ...item, reason: "", ride: { ...ride, tolls: 0 } })) } : made;
}
const toJfk = (from) => ({ from_text: from, to_text: label("jfk"), to_id: "jfk" });
const fromJfk = (to) => ({ from_text: label("jfk"), from_id: "jfk", to_text: to });
const price = (table, made, cls = "suv") => withTables(table, () => T.priceTrip({ ...made, class: cls, vehicle: "" }));
const book = (changes) => P.tablesOf({ ...P.FACTORY_BOOK, ...changes });
const SET = { "boro.suv.jfk.brooklyn": 20000 };
const DRIVE = { tenths: 170, minutes: 35 };

await test("with boro.suv.jfk.brooklyn at $200, Brooklyn to JFK and JFK to Brooklyn in a Business SUV cost $200 with and without a driven route, and the price beats True North", async () => {
  const table = book(SET);
  for (const fields of [toJfk(BROOKLYN), fromJfk(BROOKLYN)]) {
    for (const ride of [null, DRIVE, { tenths: 40, minutes: 10 }]) {
      const made = await trip(fields, ride);
      const now = price(table, made);
      assert.equal(now.total, 20000, `${JSON.stringify(fields)} ${JSON.stringify(ride)}`);
      assert.deepEqual(now.lines.slice(0, 3).map((line) => line.label), [LABELS.fare, LABELS.fee, LABELS.tolls]);
      assert.equal(now.lines.slice(0, 3).reduce((sum, line) => sum + line.cents, 0), 20000);
      const basis = withTables(table, () => T.legBasis({ ...made, class: "suv", vehicle: "" }, "suv"));
      assert.deepEqual(basis.map((item) => [item.basis, item.key, item.total]), [["borough-airport", "boro.suv.jfk.brooklyn", 20000]]);
    }
  }
  const cheap = await trip(toJfk(BROOKLYN), { tenths: 20, minutes: 8 });
  assert.ok(price(FACTORY, cheap).total < 20000, "a short Brooklyn trip costs less than $200 by distance");
  assert.equal(price(table, cheap).total, 20000);
  const north = withTables(table, () => T.northCap(cheap, T.chargedTrip({ ...cheap, class: "suv", vehicle: "" }).legs[0], "suv"));
  assert.ok(north === null || north < 20000, "True North would hold the price lower if it applied");
});

await test("Manhattan and Queens to JFK, and Brooklyn in the other car classes, price exactly as before, and the VIP First Class SUV keeps its one $350 from Manhattan, Queens and Brooklyn", async () => {
  const table = book(SET);
  for (const [from, ride] of [[MAN, null], [MAN, { tenths: 180, minutes: 40 }], [QUEENS, null], [QUEENS, { tenths: 140, minutes: 30 }]]) {
    const made = await trip(toJfk(from), ride);
    for (const cls of ["sedan", "suv", "premium", "first"]) assert.deepEqual(price(table, made, cls), price(FACTORY, made, cls), `${from} ${cls}`);
    const reason = withTables(table, () => T.classReason({ ...made, class: "vip", vehicle: "" }, "vip"));
    assert.deepEqual([reason, price(table, made, "vip").total, price(table, made, "vip")], ["", 35000, price(FACTORY, made, "vip")], `${from} vip`);
  }
  const brooklyn = await trip(toJfk(BROOKLYN), DRIVE);
  for (const cls of ["sedan", "premium", "first"]) assert.deepEqual(price(table, brooklyn, cls), price(FACTORY, brooklyn, cls), cls);
  assert.deepEqual([withTables(table, () => T.classReason({ ...brooklyn, class: "vip", vehicle: "" }, "vip")), price(table, brooklyn, "vip").total, price(table, brooklyn, "vip")], ["", 35000, price(FACTORY, brooklyn, "vip")]);
  assert.equal(price(FACTORY, brooklyn).total, 19000);
});

await test("the Brooklyn price still applies with air.suv.jfk set to null, and the Manhattan price no longer does", async () => {
  const table = book({ ...SET, "air.suv.jfk": null });
  assert.equal(price(table, await trip(toJfk(BROOKLYN), DRIVE)).total, 20000);
  const manhattan = await trip(toJfk(MAN), { tenths: 180, minutes: 40 });
  assert.deepEqual(price(table, manhattan), price(book({ "air.suv.jfk": null }), manhattan));
  assert.notEqual(price(table, manhattan).total, 18500);
});

await test("a stop trip follows the stop rule: the borough price plus the stop when that is more than the trip by distance with the stop", async () => {
  const fields = { ...toJfk(BROOKLYN), stop1_text: "200 Atlantic Ave, Brooklyn, NY 11201" };
  const made = await T.resolveTrip(input(fields), { now: Date.now() });
  assert.deepEqual([made.legs.length, made.legs[0].stops], [1, 1]);
  const table = book(SET);
  const before = price(FACTORY, made);
  const after = price(table, made);
  const legs = withTables(table, () => T.chargedLegs({ ...made, class: "suv", vehicle: "" }));
  assert.equal(legs[0].feeStops, 1);
  assert.equal(after.total, 20000 + R.STOP_FEE_CENTS);
  assert.ok(after.total > before.total);
  assert.ok(after.lines.some((line) => line.cents === R.STOP_FEE_CENTS));
});

await test("setting the key back to null restores the distance price to the cent, for every borough and airport and both directions", async () => {
  for (const example of R.BOROUGH_EXAMPLES) {
    const key = `boro.sedan.${example.airport}.${example.zone}`;
    const fields = { from_text: example.from, to_text: label(example.airport), to_id: example.airport };
    const made = await trip(fields, { tenths: example.miles * 10, minutes: example.minutes });
    const set = price(book({ [key]: 23000 }), made, "sedan");
    const back = price(book({ [key]: null }), made, "sedan");
    assert.deepEqual(back, price(FACTORY, made, "sedan"), key);
    assert.equal(set.total, 23000, key);
  }
});

await test("Westchester: a borough price beats the one Westchester price for that borough only, and every other borough keeps the Westchester price", async () => {
  const table = book({ "boro.suv.hpn.brooklyn": 31000 });
  const at = async (from) => price(table, await trip({ from_text: from, to_text: label("hpn"), to_id: "hpn" }, { tenths: 400, minutes: 60 }));
  assert.equal((await at(BROOKLYN)).total, 31000);
  assert.equal((await at(QUEENS)).total, 29000);
  assert.equal((await at(MAN)).total, 29000);
  const cleared = book({ "boro.suv.hpn.brooklyn": 31000, "air.suv.hpn": null });
  const made = await trip({ from_text: QUEENS, to_text: label("hpn"), to_id: "hpn" }, { tenths: 400, minutes: 60 });
  assert.deepEqual(price(cleared, made), price(book({ "air.suv.hpn": null }), made));
  assert.equal(price(cleared, await trip({ from_text: BROOKLYN, to_text: label("hpn"), to_id: "hpn" }, { tenths: 400, minutes: 60 })).total, 31000);
});

await test("tablesOf writes ZONE_FLATS and adds the borough to FLAT_KEEP even where the air loop deleted the airport, tableProblems checks each borough price splits, and checkBook takes the whole range", () => {
  const table = book({ ...SET, "boro.premium.lga.bronx": 22000, "air.premium.ewr": null });
  assert.deepEqual(table.ZONE_FLATS, { suv: { jfk: { brooklyn: 20000 } }, premium: { lga: { bronx: 22000 } } });
  assert.deepEqual(table.FLAT_KEEP.suv.jfk, ["manhattan", "brooklyn"]);
  assert.deepEqual(table.FLAT_KEEP.premium.lga, ["bronx"]);
  assert.equal(Object.hasOwn(table.OWNER_FLATS.premium, "lga"), false);
  assert.deepEqual(P.tablesOf(P.FACTORY_BOOK).ZONE_FLATS, {});
  for (const spec of P.KEYS.filter((k) => k.group === "boro")) {
    assert.deepEqual([spec.min, spec.max, spec.nullable, spec.section, spec.unit, P.FACTORY_BOOK[spec.key]], [9000, 100000, true, "airport", "money", null], spec.key);
    for (const value of [spec.min, spec.max]) assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: value }), [], `${spec.key} ${value}`);
    assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [spec.key]: spec.max + 1 }).map((p) => p.code), ["bounds"], spec.key);
  }
  const split = withTables(FACTORY, () => T.fixPrice(T.priceLeg("sedan", "ewr"), 9000));
  assert.ok(split.fare > 0);
  assert.deepEqual(P.tableProblems({ ...P.tablesOf(P.FACTORY_BOOK), ZONE_FLATS: { sedan: { ewr: { brooklyn: 100 } } } }), [{ key: "boro.sedan.ewr.brooklyn", code: "split" }]);
});

await test("the 80 borough keys come after the Westchester keys, every airport and car class has four, a book without them is filled with null, and a book with part of them is refused", () => {
  assert.equal(P.BOROUGH_KEYS.length, 80);
  assert.deepEqual(P.KEY_NAMES.slice(118, 198), P.BOROUGH_KEYS);
  assert.deepEqual(P.BOROUGH_KEYS.slice(0, 4), ["boro.suv.jfk.brooklyn", "boro.suv.jfk.queens", "boro.suv.jfk.bronx", "boro.suv.jfk.staten-island"]);
  for (const cls of P.CARS) for (const airport of P.AIRPORTS) assert.equal(P.BOROUGH_KEYS.filter((key) => key.startsWith(`boro.${cls}.${airport}.`)).length, 4, `${cls} ${airport}`);
  const shape = Object.fromEntries(P.KEY_NAMES.slice(0, 118).map((key) => [key, P.FACTORY_BOOK[key]]));
  const filled = P.fillBook(shape);
  assert.deepEqual(P.checkBook(filled), []);
  for (const key of P.BOROUGH_KEYS) assert.equal(filled[key], null, key);
  const part = P.fillBook({ ...shape, "boro.suv.jfk.brooklyn": 20000 });
  assert.ok(P.checkBook(part).some((p) => p.code === "missing" && p.key.startsWith("boro.")));
});

await test("labels, names and Automatic text: Business SUV, JFK and Brooklyn, The Bronx, and the shown figure from the borough examples", async () => {
  assert.equal(P.keyLabel("boro.suv.jfk.brooklyn"), "Business SUV, JFK and Brooklyn");
  assert.equal(P.keyLabel("boro.first.hpn.staten-island"), "First Class, Westchester and Staten Island");
  assert.equal(P.rowName(P.keySpec("boro.sedan.lga.bronx")), "The Bronx");
  const figures = await P.autoFigures(P.FACTORY_BOOK);
  assert.equal(figures.boro.suv.jfk.brooklyn, 19000);
  assert.equal(P.autoText("boro.suv.jfk.brooklyn", figures), "Automatic, $190 from Brooklyn");
  assert.equal(P.autoText("boro.suv.jfk.queens", figures), `Automatic, ${P.valueText(figures.boro.suv.jfk.queens).replace(/\.00$/, "")} from Long Island City`);
  assert.equal(P.changeLine({ key: "boro.suv.jfk.brooklyn", old: null, new: 20000 }, figures), "Business SUV, JFK and Brooklyn, Automatic ($190 from Brooklyn) to $200.00.");
  assert.deepEqual(R.BOROUGH_EXAMPLES.find((example) => example.id === R.TRIP_AIRPORT_PREVIEW.id), { ...R.TRIP_AIRPORT_PREVIEW, zone: "brooklyn", airport: "jfk" });
  assert.equal(R.BOROUGH_EXAMPLES.length, 20);
  assert.deepEqual(Object.values(R.BOROUGH_FROM), ["Brooklyn, NY 11201", "Long Island City, NY 11101", "Bronx, NY 10451", "Staten Island, NY 10301"]);
});

await test("Price check names the borough price as Your borough price and offers a borough price for a borough airport ride priced by distance, never for Westchester or Manhattan", async () => {
  const made = await trip(toJfk(BROOKLYN), DRIVE);
  const open = withTables(FACTORY, () => T.legBasis({ ...made, class: "suv", vehicle: "" }, "suv"));
  assert.deepEqual(open[0].offers, [{ kind: "borough", key: "boro.suv.jfk.brooklyn", airport: "jfk", zone: "brooklyn" }]);
  const back = await trip(fromJfk(BROOKLYN), DRIVE);
  assert.deepEqual(withTables(FACTORY, () => T.legBasis({ ...back, class: "sedan", vehicle: "" }, "sedan"))[0].offers.map((offer) => offer.key), ["boro.sedan.jfk.brooklyn"]);
  const man = await trip(toJfk(MAN), DRIVE);
  assert.deepEqual(withTables(FACTORY, () => T.legBasis({ ...man, class: "sedan", vehicle: "" }, "sedan"))[0].offers, []);
  const hpn = await trip({ from_text: BROOKLYN, to_text: label("hpn"), to_id: "hpn" }, { tenths: 400, minutes: 60 });
  assert.deepEqual(withTables(FACTORY, () => T.legBasis({ ...hpn, class: "suv", vehicle: "" }, "suv"))[0].offers, []);
  assert.deepEqual(withTables(FACTORY, () => T.legBasis({ ...made, class: "electric", vehicle: "" }, "electric"))[0].offers.filter((offer) => offer.kind === "borough"), []);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll borough price tests passed");
process.exit(0);
