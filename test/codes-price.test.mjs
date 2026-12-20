import assert from "node:assert/strict";

Object.assign(process.env, { GOOGLE_MOCK: "true", PLACE_TICKET_SECRET: "codes-ticket-secret-0123456789abcdef", BOOKING_REF_SECRET: "codes-ref-secret-0123456789abcdef" });
delete process.env.GOOGLE_MAPS_SERVER_KEY;
globalThis.fetch = async (url) => {
  throw new Error(`no network in this test: ${url}`);
};

const T = await import("../api/_trip.mjs");
const R = await import("../api/_rates.mjs");
const K = await import("../api/_ticket.mjs");
const PL = await import("../api/_places.mjs");
const P = await import("../api/_prices.mjs");
const { FACTORY, withTables } = await import("../api/_book.mjs");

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

const NOW = new Date("2026-11-30T16:00:00.000Z");
const MAN = "1535 Broadway, New York, NY 10036";
const ALL = ["suv", "premium", "first", "sedan", "electric", "sprinter"];
const TRIPS = ["airport", "city", "hourly"];
const rule = (over = {}) => ({ id: "00000000-0000-4000-8000-000000000001", version: 1, code: "WINTER10", kind: "percent", percent: 10, amount_cents: null, classes: ALL, trips: TRIPS, min_cents: null, per_customer: false, ...over });
const amount = (cents, over = {}) => rule({ code: "SAVE20", kind: "amount", percent: null, amount_cents: cents, ...over });
const point = (text) => ({ address: text });
const routeOf = (a, b, date, time, tenths) => K.signRoute([[K.routeKey(point(a), point(b), T.nycToUtc(date, time).toISOString()), tenths, Math.round(tenths / 4), 0]], NOW);
const airportEnd = (id) => ({ text: PL.localById(id).label, id });

async function build(fields, table = FACTORY) {
  const trip = await T.resolveTrip(T.readInput({ passengers: "2", time: "10:00", tip: "0", action: "pay", ...fields }), { now: NOW, env: process.env });
  return withTables(table, () => ({ trip, price: T.priceTrip(trip) }));
}
const toAirport = (ap, cls, date, extra = {}) => build({ trip_type: "one", from_text: MAN, to_text: airportEnd(ap).text, to_id: ap, class: cls, date, ...extra });
const hourly = (vehicle, hours, date, extra = {}) => build({ trip_type: "hour", from_text: MAN, hours: String(hours), class: R.VEHICLES[vehicle].cls, vehicle, suv: vehicle, sprinter: vehicle, date, ...extra });
const city = (cls, date, extra = {}) => build({ trip_type: "one", from_text: MAN, to_text: "277 Bedford Ave, Brooklyn, NY 11211", class: cls, date, route: routeOf(MAN, "277 Bedford Ave, Brooklyn, NY 11211", date, "10:00", 82), ...extra });

function invariants(before, after, cents, label) {
  const ride = before.fare + before.fee + before.tolls;
  assert.ok(cents > 0 && cents <= Math.floor(ride / 2) && cents <= before.fare + before.fee - 100, `${label}: saving ${cents} of ${ride}`);
  assert.equal(after.fare + after.fee + after.tolls, ride - cents, `${label}: the ride drops by the saving`);
  assert.equal(after.tolls, before.tolls, `${label}: tolls keep their amount`);
  assert.ok(after.fare > 0 && after.fee >= 0, `${label}: every line stays above zero`);
  for (const [name, i] of [["meet", 0], ["stops", 0], ["seats", 0], ["dogs", 0], ["tip", 0]]) assert.equal(after[name], before[name], `${label}: ${name} keeps its amount ${i}`);
  assert.ok(after.lines.every((line) => line.cents >= 0), label);
  assert.equal(after.lines.reduce((sum, line) => sum + line.cents, 0), after.total, `${label}: the lines sum to the total`);
  assert.equal(after.total, before.total - cents, `${label}: the total drops by the saving`);
  assert.deepEqual(after.lines.map((line) => line.label), before.lines.map((line) => line.label), `${label}: the same lines, no minus line`);
  assert.deepEqual(after.lines.slice(2), before.lines.slice(2), `${label}: tolls, meet and greet, stops, seats, pets and gratuity are unchanged`);
  if (before.legs.length) {
    const base = before.legs.reduce((sum, leg) => sum + leg.fare + leg.fee, 0);
    let left = cents;
    before.legs.forEach((leg, i) => {
      const take = i === before.legs.length - 1 ? left : Math.floor((cents * (leg.fare + leg.fee)) / base);
      left -= take;
      assert.deepEqual(after.legs[i], T.fixPrice({ tolls: leg.tolls }, leg.fare + leg.fee + leg.tolls - take), `${label}: leg ${i + 1} is split again at 12%`);
    });
    assert.equal(after.fare, after.legs.reduce((sum, leg) => sum + leg.fare, 0), label);
    assert.equal(after.fee, after.legs.reduce((sum, leg) => sum + leg.fee, 0), label);
  } else assert.deepEqual({ fare: after.fare, fee: after.fee }, (({ fare, fee }) => ({ fare, fee }))(T.fixPrice({ tolls: 0 }, ride - cents)), `${label}: split again at 12%`);
  assert.equal(after.value, before.value - before.fare + after.fare, `${label}: analytics value is the paid value after the code`);
  assert.deepEqual(after.discount, { code: after.discount.code, cents, regular: before.total, version: after.discount.version }, label);
}

const parts = (p) => ({ fare: p.fare, fee: p.fee, tolls: p.tolls, ride: p.fare + p.fee + p.tolls });

await test("D1: part B's four examples to the cent, the Business SUV and Executive Sedan at Newark on December 9 at the owner's prices, Suburban 4 hours at $95 and a $67.20 ride held at half", async () => {
  const suv = await build({ trip_type: "one", from_text: airportEnd("ewr").text, from_id: "ewr", to_text: MAN, class: "suv", date: "2026-12-09" });
  assert.deepEqual(parts(suv.price), { fare: 14955, fee: 1795, tolls: 2250, ride: 19000 });
  assert.deepEqual(parts(T.applyCode(suv.price, suv.trip, rule()).price), { fare: 13259, fee: 1591, tolls: 2250, ride: 17100 });
  const sedan = await build({ trip_type: "one", from_text: airportEnd("ewr").text, from_id: "ewr", to_text: MAN, class: "sedan", date: "2026-12-09" });
  assert.deepEqual(parts(sedan.price), { fare: 13617, fee: 1634, tolls: 2249, ride: 17500 });
  assert.deepEqual(parts(T.applyCode(sedan.price, sedan.trip, amount(2000)).price), { fare: 11831, fee: 1420, tolls: 2249, ride: 15500 });
  const suburban = await hourly("suv-suburban", 4, "2026-12-09");
  assert.deepEqual(parts(suburban.price), { fare: 38000, fee: 4560, tolls: 0, ride: 42560 });
  assert.deepEqual(parts(T.applyCode(suburban.price, suburban.trip, rule({ percent: 15 })).price), { fare: 32300, fee: 3876, tolls: 0, ride: 36176 });
  const small = { ...suburban.price, legs: [], fare: 6000, fee: 720, tolls: 0, tip: 0, meet: 0, stops: 0, seats: 0, dogs: 0, total: 6720, value: 6000, lines: [{ label: "Fare, 4 hours", cents: 6000 }, { label: "Service fee", cents: 720 }] };
  const held = T.applyCode(small, suburban.trip, amount(10000));
  assert.deepEqual([held.cents, parts(held.price)], [3360, { fare: 3000, fee: 360, tolls: 0, ride: 3360 }]);
});

await test("D1: the half ceiling and the Fare floor hold, a percent saving rounds to the cent, a dollar saving comes off once, and a 20% gratuity stays 20% of the fare before the code", async () => {
  const { trip, price } = await toAirport("jfk", "suv", "2026-12-09");
  assert.equal(T.applyCode(price, trip, rule({ percent: 50 })).cents, Math.floor(price.total / 2));
  assert.equal(T.applyCode(price, trip, amount(50000)).cents, Math.floor(price.total / 2));
  const tolled = { ...price, legs: [{ fare: 500, fee: 60, tolls: 5000, total: 5560 }], fare: 500, fee: 60, tolls: 5000, total: 5560, value: 500, lines: [{ label: "Fare", cents: 500 }, { label: "Service fee", cents: 60 }, { label: "Tolls and airport fees", cents: 5000 }] };
  const floor = T.applyCode(tolled, trip, rule({ percent: 50 }));
  assert.equal(floor.cents, 460);
  assert.ok(floor.price.fare > 0 && floor.price.fare + floor.price.fee === 100, JSON.stringify(floor.price.legs));
  const tipped = await toAirport("ewr", "suv", "2026-12-09", { tip: "20" });
  const done = T.applyCode(tipped.price, tipped.trip, rule());
  assert.equal(done.price.tip, R.percentCents(14955, "20"));
  assert.equal(done.price.tip, 2991, "20% of $149.55, the fare before the code, is $29.91");
  invariants(tipped.price, done.price, done.cents, "tip 20");
});

const DATES = ["2026-12-09", "2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"];

await test("D1: every class key and every hourly vehicle, percent and dollar, on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01, with each gratuity, a typed gratuity and every extra, keeps every invariant and saves the same on every date, and the VIP First Class SUV, which no code names, keeps its price", async () => {
  const keys = T.RATE_KEYS.map((key) => (R.VEHICLES[key] && R.VEHICLES[key].cls === "sprinter" ? { cls: "sprinter", sprinter: key } : { cls: key }));
  const seen = new Map();
  const same = (id, value) => {
    if (!seen.has(id)) seen.set(id, value);
    assert.deepEqual(value, seen.get(id), id);
  };
  for (const date of DATES) {
    for (const { cls, sprinter } of keys) {
      for (const ap of ["jfk", "lga", "ewr", "teb"]) {
        for (const extra of [{}, { tip: "10" }, { tip: "15" }, { tip: "20", meet: "1", flight: "DL 401" }, { tip: "25", infant_seats: "1", small_dogs: "1" }, { tip: "custom", tip_amount: "30", large_dogs: "1" }]) {
          const fields = { trip_type: "one", from_text: airportEnd(ap).text, from_id: ap, to_text: MAN, class: cls, date, ...(sprinter && { sprinter }), passengers: "2", ...extra };
          const { trip, price } = await build(fields);
          for (const r of [rule(), rule({ percent: 33 }), amount(2000), amount(50000)]) {
            const done = T.applyCode(price, trip, r);
            if (cls === "vip") {
              assert.deepEqual(done, { reason: "car" }, `${date} vip ${ap} ${JSON.stringify(extra)} ${r.code}`);
              same(`vip ${ap} ${JSON.stringify(extra)} ${r.code} ${r.percent || r.amount_cents}`, [price.total, price.total - price.tip - price.meet - price.seats - price.dogs]);
              assert.equal(price.total - price.tip - price.meet - price.seats - price.dogs, 35000, `${date} vip ${ap} ${JSON.stringify(extra)}`);
              continue;
            }
            invariants(price, done.price, done.cents, `${date} ${cls} ${sprinter || ""} ${ap} ${JSON.stringify(extra)} ${r.code}`);
            same(`${cls} ${sprinter || ""} ${ap} ${JSON.stringify(extra)} ${r.code} ${r.percent || r.amount_cents}`, [price.total, done.cents, done.price.total]);
            if (extra.tip && extra.tip !== "custom") assert.equal(done.price.tip, R.percentCents(price.fare, extra.tip), "the percent gratuity stays on the fare before the code");
          }
        }
      }
    }
    for (const vehicle of Object.keys(R.VEHICLES)) {
      const hours = Math.max(R.VEHICLES[vehicle].minHours || R.HOURS.min, 3);
      const { trip, price } = await hourly(vehicle, hours, date, { tip: "20" });
      for (const r of [rule(), amount(2000)]) {
        const done = T.applyCode(price, trip, r);
        if (vehicle === "vip") {
          assert.deepEqual([done, price.total - price.tip], [{ reason: "car" }, 50400], `${date} vip hourly ${r.code}`);
          continue;
        }
        invariants(price, done.price, done.cents, `${date} ${vehicle} hourly ${r.code}`);
        same(`${vehicle} hourly ${r.code} ${r.percent || r.amount_cents}`, [price.total, done.cents, done.price.total]);
      }
    }
  }
});

await test("D1: a round trip out on Dec 9 and back on Dec 10, Dec 23, Dec 31 or 2027-06-01 takes the saving once, splits it over the legs by their Fare plus Service fee with the last leg taking the rounding cent, and saves the same whatever the return date", async () => {
  for (const cls of ["suv", "sedan", "first", "premium", "electric"]) for (const back of DATES.slice(1)) {
    for (const r of [rule(), rule({ percent: 7 }), amount(2000), amount(100)]) {
      const { trip, price } = await toAirport("ewr", cls, "2026-12-09", { return: "1", return_date: back, return_time: "18:00" });
      const first = await toAirport("ewr", cls, "2026-12-09", { return: "1", return_date: "2026-12-10", return_time: "18:00" });
      assert.deepEqual([price.total, T.applyCode(price, trip, r).cents], [first.price.total, T.applyCode(first.price, first.trip, r).cents], `${cls} back ${back}`);
      assert.equal(price.legs.length, 2);
      const done = T.applyCode(price, trip, r);
      assert.equal(done.cents, Math.min(r.kind === "percent" ? R.percentCents(price.fare + price.fee + price.tolls, String(r.percent)) : r.amount_cents, Math.floor((price.fare + price.fee + price.tolls) / 2), price.fare + price.fee - 100), "a dollar amount comes off once, not once a leg");
      invariants(price, done.price, done.cents, `round ${cls} ${r.code} ${r.percent || r.amount_cents}`);
    }
  }
});

await test("D1: every OWNER_FLATS entry, the four Westchester numbers included, pays exactly its number on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01, and with a Hamptons trip and a trip with stops keeps every invariant", async () => {
  const table = P.tablesOf(P.factoryBook());
  let flats = 0;
  for (const [cls, row] of Object.entries(table.OWNER_FLATS)) {
    for (const ap of Object.keys(row)) {
      for (const date of DATES) {
        const { trip, price } = await build({ trip_type: "one", from_text: MAN, to_text: airportEnd(ap).text, to_id: ap, class: cls, date }, table);
        assert.equal(price.total, row[ap], `${cls} ${ap} ${date}`);
        const done = T.applyCode(price, trip, rule());
        invariants(price, done.price, done.cents, `${cls} ${ap} ${date}`);
        flats++;
      }
    }
  }
  assert.equal(flats, 10 * DATES.length);
  const east = "27 Main St, East Hampton, NY 11937";
  const hamptons = await build({ trip_type: "one", from_text: MAN, to_text: east, class: "suv", date: "2026-12-09", route: routeOf(MAN, east, "2026-12-09", "10:00", 1050) });
  assert.ok(T.hamptonsTrip(hamptons.trip));
  const done = T.applyCode(hamptons.price, hamptons.trip, rule());
  invariants(hamptons.price, done.price, done.cents, "hamptons");
  const stopped = await toAirport("jfk", "sedan", "2026-12-09", { stop1_text: "350 5th Ave, New York, NY 10118" });
  assert.ok(stopped.price.stops > 0 || stopped.price.total > 0);
  const s = T.applyCode(stopped.price, stopped.trip, amount(2000));
  invariants(stopped.price, s.price, s.cents, "stops");
});

await test("D1: the minimum compares the total before the code with Gratuity None, exactly at it passes, 1 cent under fails, 1 cent over passes", async () => {
  const { trip, price } = await toAirport("jfk", "suv", "2026-12-09", { tip: "20", meet: "1", flight: "DL 401" });
  const before = price.total - price.tip;
  assert.equal(T.applyCode(price, trip, rule({ min_cents: before })).cents > 0, true);
  assert.deepEqual(T.applyCode(price, trip, rule({ min_cents: before + 1 })), { reason: "minimum" });
  assert.equal(T.applyCode(price, trip, rule({ min_cents: before - 1 })).cents > 0, true);
  assert.equal(T.applyCode(price, trip, rule({ min_cents: 0 })).cents > 0, true);
});

await test("D1: every car and trip combination, with every Sprinter counted as sprinter, every hourly SUV as suv, an airport at either end as airport, and anything else as city", async () => {
  const cases = [
    [await toAirport("jfk", "suv", "2026-12-09"), "suv", "airport"],
    [await build({ trip_type: "one", from_text: airportEnd("teb").text, from_id: "teb", to_text: MAN, class: "sedan", date: "2026-12-09" }), "sedan", "airport"],
    [await toAirport("lga", "sprinter", "2026-12-09", { sprinter: "sprinter-limo" }), "sprinter", "airport"],
    [await hourly("suv-denali", 3, "2026-12-09"), "suv", "hourly"],
    [await hourly("sprinter-executive", 4, "2026-12-09"), "sprinter", "hourly"],
    [await hourly("premium", 3, "2026-12-09"), "premium", "hourly"],
    [await city("first", "2026-12-09"), "first", "city"],
    [await city("electric", "2026-12-09"), "electric", "city"],
  ];
  for (const [{ trip, price }, cls, kind] of cases) {
    assert.equal(trip.class, cls);
    assert.equal(T.codeTrip(trip), kind, `${cls} ${kind}`);
    for (const classes of [[cls], ALL.filter((c) => c !== cls), ALL]) {
      for (const trips of [[kind], TRIPS.filter((t) => t !== kind), TRIPS]) {
        const done = T.applyCode(price, trip, rule({ classes, trips }));
        const want = !classes.includes(cls) ? { reason: "car" } : !trips.includes(kind) ? { reason: "trip" } : null;
        if (want) assert.deepEqual(done, want, `${cls} ${kind} ${classes} ${trips}`);
        else invariants(price, done.price, done.cents, `${cls} ${kind}`);
      }
    }
  }
});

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

await test("D2: under 200 random valid price books, every airport class, Sprinter and hourly vehicle with a random percent or dollar code keeps every invariant, and the VIP First Class SUV keeps its random price with no code", async () => {
  const draw = (rand, spec) => (spec.nullable && rand() < 0.35 ? null : spec.min + Math.floor(rand() * (spec.max - spec.min + 1)));
  const vehicles = Object.keys(R.VEHICLES).filter((key) => key !== "vip");
  let vips = 0;
  for (let i = 0; i < 200; i++) {
    const rand = seeded(9000 + i);
    const book = P.fillBook(Object.fromEntries(P.KEYS.filter((spec) => !P.VIP_KEYS.includes(spec.key)).map((spec) => [spec.key, draw(rand, spec)])));
    assert.equal(Object.keys(book).length, P.KEYS.length, `book ${i}`);
    if (P.checkBook(book).length) continue;
    const table = P.tablesOf(book);
    const r = rand() < 0.5 ? rule({ percent: 1 + Math.floor(rand() * 50) }) : amount(100 * (1 + Math.floor(rand() * 500)));
    const date = DATES[Math.floor(rand() * DATES.length)];
    const ap = ["jfk", "lga", "ewr", "teb"][Math.floor(rand() * 4)];
    for (const fields of [
      { trip_type: "one", from_text: MAN, to_text: airportEnd(ap).text, to_id: ap, class: ["suv", "premium", "first", "sedan", "electric"][i % 5], date, tip: "20" },
      { trip_type: "one", from_text: airportEnd(ap).text, from_id: ap, to_text: MAN, class: "sprinter", sprinter: Object.keys(R.VEHICLES).filter((k) => R.VEHICLES[k].cls === "sprinter")[i % 5], date, meet: "1", flight: "DL 401" },
      { trip_type: "hour", from_text: MAN, hours: "4", class: R.VEHICLES[vehicles[i % 12]].cls, vehicle: vehicles[i % 12], suv: vehicles[i % 12], sprinter: vehicles[i % 12], date },
    ]) {
      const { trip, price } = await build(fields, table);
      const done = T.applyCode(price, trip, r);
      if (done.reason) assert.fail(`${i} ${done.reason}`);
      invariants(price, done.price, done.cents, `book ${i} ${fields.trip_type} ${fields.class}`);
    }
    const vip = { ...book, ...Object.fromEntries(P.KEYS.filter((spec) => P.VIP_KEYS.includes(spec.key)).map((spec) => [spec.key, draw(rand, spec)])) };
    assert.deepEqual(P.checkBook(vip), [], `book ${i} vip`);
    for (const [fields, total] of [
      [{ trip_type: "one", from_text: airportEnd(ap).text, from_id: ap, to_text: MAN, class: "vip", date }, vip[`nyc.vip.${ap}`]],
      [{ trip_type: "hour", from_text: MAN, hours: "4", class: "vip", vehicle: "vip", date }, 4 * vip["hour.vip"] + R.percentCents(4 * vip["hour.vip"], String(vip["rule.fee"] / 100))],
    ]) {
      const { trip, price } = await build(fields, P.tablesOf(vip));
      assert.deepEqual([price.total, T.applyCode(price, trip, r)], [total, { reason: "car" }], `book ${i} vip ${fields.trip_type}`);
      vips++;
    }
  }
  assert.ok(vips >= 100, `${vips} VIP prices`);
});

await test("D5: the code line keeps Stripe's 40,000 character limit for a line item's product description, keeps the whole code note, never splits a character and leaves a short fare line as it is", async () => {
  const S = await import("../api/_stripe.mjs");
  assert.equal(S.MAX_LINE_DESCRIPTION, 40000);
  const note = T.fill((await import("../api/_copy.mjs")).CODE_COPY.fare, { code: "ABCDEFGHIJKLMNOPQRST", saving: "$500.00" });
  assert.equal(S.withCodeNote("Business SUV to JFK. Reference 12345678.", note), `Business SUV to JFK. Reference 12345678. ${note}`);
  for (const text of ["x".repeat(50000), "x".repeat(40000 - note.length - 2) + "\u{1F697}".repeat(10), "y".repeat(39999)]) {
    const line = S.withCodeNote(text, note);
    assert.ok(line.length <= 40000, String(line.length));
    assert.ok(line.endsWith(` ${note}`));
    assert.doesNotMatch(line, /[\ud800-\udbff](?![\udc00-\udfff])/);
  }
  assert.equal(S.withCodeNote("x".repeat(50000), note).length, 40000);
});

await test("D6: the code floor, the code amount and minimum ranges and the absolute price limits are named constants in api/_rates.mjs, used by pricing, the price book, the code rules and the owner's code form", async () => {
  const { readFileSync } = await import("node:fs");
  const C = await import("../api/_codes.mjs");
  assert.equal(R.CODE_FLOOR_CENTS, 100);
  assert.deepEqual(R.CODE_AMOUNT, { min: 100, max: 50000 });
  assert.deepEqual(R.CODE_MINIMUM, { min: 0, max: 10000000 });
  assert.deepEqual(R.PRICE_LIMITS, { air: [9000, 100000], electric: [9000, 100000], sprinter: [25000, 300000], car: [5000, 50000], van: [10000, 80000] });
  for (const spec of P.KEYS.filter((k) => ["air", "nyc", "hour"].includes(k.group))) assert.deepEqual(spec.absolute, spec.group === "air" ? R.PRICE_LIMITS.air : spec.group === "nyc" ? R.PRICE_LIMITS[spec.rate === "electric" ? "electric" : spec.rate === "vip" ? "air" : "sprinter"] : R.PRICE_LIMITS[R.VEHICLES[spec.vehicle].cls === "sprinter" ? "van" : "car"], spec.key);
  for (const spec of P.KEYS.filter((k) => k.group === "pair")) assert.deepEqual(spec.absolute, R.PRICE_LIMITS[R.VEHICLES[spec.rate] && R.VEHICLES[spec.rate].cls === "sprinter" ? "sprinter" : "air"], spec.key);
  const body = (over) => ({ ok: true, id: "00000000-0000-4000-8000-000000000001", version: 1, code: "SAVE20", kind: "amount", amount_cents: 2000, classes: ALL, trips: TRIPS, min_cents: null, ...over });
  for (const cents of [R.CODE_AMOUNT.min, R.CODE_AMOUNT.max]) assert.equal(C.ruleOf(body({ amount_cents: cents })).amount_cents, cents);
  for (const cents of [R.CODE_AMOUNT.min - 1, R.CODE_AMOUNT.max + 1]) assert.equal(C.ruleOf(body({ amount_cents: cents })), null, String(cents));
  for (const cents of [R.CODE_MINIMUM.min, R.CODE_MINIMUM.max]) assert.equal(C.ruleOf(body({ min_cents: cents })).min_cents, cents);
  for (const cents of [R.CODE_MINIMUM.min - 1, R.CODE_MINIMUM.max + 1]) assert.equal(C.ruleOf(body({ min_cents: cents })), null, String(cents));
  const { trip, price } = await toAirport("jfk", "suv", "2026-12-09");
  const tolled = { ...price, legs: [{ fare: 500, fee: 60, tolls: 5000, total: 5560 }], fare: 500, fee: 60, tolls: 5000, total: 5560, value: 500, lines: [{ label: "Fare", cents: 500 }, { label: "Service fee", cents: 60 }, { label: "Tolls and airport fees", cents: 5000 }] };
  const floor = T.applyCode(tolled, trip, rule({ percent: 50 })).price;
  assert.equal(floor.fare + floor.fee, R.CODE_FLOOR_CENTS);
  const source = (file) => readFileSync(new URL(`../api/${file}`, import.meta.url), "utf8");
  assert.doesNotMatch(source("_trip.mjs"), /price\.fee - \d/);
  assert.doesNotMatch(source("_prices.mjs"), /\[\d+, \d+\]/);
  for (const file of ["_codes.mjs", "portal.mjs"]) assert.doesNotMatch(source(file), /(amount|min)_cents, \d/, file);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll codes-price tests passed");
process.exit(0);
