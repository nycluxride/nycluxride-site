import assert from "node:assert/strict";

const BASE = "http://127.0.0.1:54396";
const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_allpriceAllpriceAllpr1", SUPABASE_SECRET_KEY: "sb_secret_testallpriceAllpriceAllpr1" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "allprice-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "allprice-ticket-secret-0123456789abcdef", ...SUPABASE });
delete process.env.PRICES_LIVE;
delete process.env.DISCOUNT_CODES;
const db = { version: 0, book: null };
globalThis.fetch = async (url) => {
  if (String(url) === `${BASE}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  throw new Error(`no network in this test: ${url}`);
};

const R = await import("../api/_rates.mjs");
const P = await import("../api/_prices.mjs");
const T = await import("../api/_trip.mjs");
const { FACTORY, withTables } = await import("../api/_book.mjs");
const { POST } = await import("../api/book.mjs");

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

const TS = "1535 Broadway, New York, NY 10036";
const DATE = "2026-12-23";
const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const allIn = (key) => Object.hasOwn(R.ALL_IN_RATES, key);
const inside = (key) => allIn(key) || Object.hasOwn(R.CARD_RATES, key);
const carOf = (key) => (SPRINTERS.includes(key) ? ["sprinter", key] : [key, ""]);
async function placed(id, from, to, miles, minutes, extra = {}, more = {}) {
  const trip = await T.placeTrip(T.readInput({ trip_type: "one", from_text: from, to_text: to, date: DATE, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", ...extra }), {});
  const legs = trip.legs.map((item) => (miles ? { ...item, reason: "", ride: { tenths: miles * 10, minutes, tolls: 0 } } : item)).map((item) => ({ ...item, ...more }));
  return { id, trip: { ...trip, legs }, routed: Boolean(miles) };
}
const TRIPS = [
  await placed("philadelphia", TS, "Philadelphia, PA 19103", 95, 115),
  await placed("albany", TS, "Albany, NY 12207", 150, 165),
  await placed("boston", TS, "Boston, MA 02116", 215, 270),
  await placed("washington", TS, "Washington, DC 20001", 225, 290),
  await placed("east-hampton", TS, "East Hampton, NY 11937", 105, 150),
  await placed("brooklyn-jfk", "Brooklyn, NY 11201", "JFK", 17, 35, { to_id: "jfk" }),
  await placed("ewr-jfk", "Newark Liberty (EWR)", "JFK", 49, 60, { from_id: "ewr", to_id: "jfk" }),
  await placed("jfk-jersey-city", "JFK", "30 Hudson St, Jersey City, NJ 07302", 12, 30, { from_id: "jfk" }),
  await placed("lga-westfield", "LaGuardia (LGA)", "Westfield, NJ 07090", 30, 45, { from_id: "lga" }),
  await placed("greenwich", TS, "10 Elm St, Greenwich, CT 06830", 35, 60),
  await placed("greenwich-stop", TS, "10 Elm St, Greenwich, CT 06830", 35, 60, {}, { feeStops: 1 }),
  await placed("ts-mmu", TS, "1 Airport Rd, Morristown, NJ 07960", 32, 45),
  await placed("ts-jfk", TS, "JFK", 0, 0, { to_id: "jfk" }),
  await placed("jfk-meet", "JFK", TS, 0, 0, { from_id: "jfk", meet: "1" }),
  await placed("jfk-seat", "JFK", TS, 0, 0, { from_id: "jfk", toddler_seats: "1" }),
  await placed("jfk-small-dog", "JFK", TS, 0, 0, { from_id: "jfk", small_dogs: "1" }),
  await placed("jfk-large-dog", "JFK", TS, 0, 0, { from_id: "jfk", large_dogs: "1" }),
  await placed("jfk-tip", "JFK", TS, 0, 0, { from_id: "jfk", tip: "20" }),
];
const HOURS_GRID = [3, 4, 5, 6, 8];

function grid(table) {
  return withTables(table, () => {
    const out = new Map();
    for (const { id, trip, routed } of TRIPS) {
      for (const key of T.RATE_KEYS) {
        const [cls, vehicle] = carOf(key);
        const priced = { ...trip, class: cls, vehicle };
        if (Object.hasOwn(R.CARD_RATES, key)) assert.equal(T.classReason(priced, cls), "", `${id} ${key}`);
        const price = T.priceTrip(priced);
        out.set(`${id}|${key}`, { id, key, kind: "trip", routed, total: price.total, fare: price.fare, fee: price.fee, tolls: price.tolls, lines: price.lines });
      }
    }
    for (const vehicle of Object.keys(R.VEHICLES)) {
      for (const hours of HOURS_GRID) {
        const cls = R.VEHICLES[vehicle].cls;
        const trip = { trip_type: "hour", hours: String(hours), class: cls, vehicle, passengers: "2", seats: {}, dogs: {}, bags: {}, tip: 0, legs: [], ends: null };
        const reason = T.classReason(trip, cls);
        const price = reason ? null : T.hourlyPrice(vehicle, hours);
        out.set(`hour|${vehicle}|${hours}`, { id: "hour", key: vehicle, hours, kind: "hour", total: price ? price.fare + price.fee : reason });
      }
    }
    return out;
  });
}

const BASE_GRID = grid(FACTORY);
const book = (changes) => ({ ...P.FACTORY_BOOK, ...changes });
const tableOf = (changes) => P.tablesOf(book(changes));
const sprinter = (key) => SPRINTERS.includes(key);
const ROUTE_TRIPS = { hudson: "jfk-jersey-city", westfield: "lga-westfield", boston: "boston" };
const EXTRA_TRIPS = { seat: ["jfk-seat"], "dog-small": ["jfk-small-dog"], "dog-large": ["jfk-large-dog"], stop: ["greenwich-stop"], meet: ["jfk-meet"], "meet-sprinter": ["jfk-meet"] };

function allowed(spec, entry, value) {
  if (spec.group === "nyc") return entry.id === "ts-mmu" && entry.key === spec.rate;
  if (spec.group === "long") return entry.kind === "trip" && entry.routed && entry.key === spec.rate;
  if (spec.group === "trip") return entry.kind === "trip" && entry.routed && entry.key === spec.cls;
  if (spec.group === "pair") return entry.id === spec.pair && entry.key === spec.rate;
  if (spec.group === "route") return entry.id === ROUTE_TRIPS[spec.route] && entry.key === spec.rate;
  if (spec.group === "extra") return EXTRA_TRIPS[spec.extra].includes(entry.id) && (spec.extra === "meet" ? !sprinter(entry.key) : spec.extra === "meet-sprinter" ? sprinter(entry.key) : true);
  if (spec.group === "hours") return entry.kind === "hour" && sprinter(entry.key) === (spec.kind === "sprinter") && entry.hours < Math.max(value, spec.reference);
  if (spec.rule === "north" || spec.rule === "north-less") return (entry.kind === "trip" && allIn(entry.key)) || (entry.kind === "hour" && entry.key === "first");
  if (spec.rule === "hamptons") return entry.id === "east-hampton" && inside(entry.key);
  if (spec.rule === "hamptons-long") return entry.id === "east-hampton" && !inside(entry.key);
  if (spec.rule === "fee") return entry.kind === "hour" || entry.id === "jfk-tip" || (entry.kind === "trip" && entry.routed && !inside(entry.key));
  return false;
}

function changed(spec) {
  if (spec.key === "rule.north") return 0;
  if (spec.unit === "hours") return spec.reference + 1;
  if (spec.unit === "factor") return spec.reference + 5000;
  if (spec.unit === "fee") return 1300;
  if (spec.group === "route") return spec.min;
  if (spec.group === "pair") return Math.max(spec.min, Math.round((spec.reference * 0.88) / 100) * 100 + 37);
  return Math.min(spec.max, Math.round((spec.reference * 1.12) / 100) * 100 + 37);
}

await test("each of the 56 new prices and the VIP First Class SUV's six, changed inside its bounds, moves only the prices it is for across a grid of every car on long trips, Hamptons, airport pairs, fixed routes, stops, extras and every hourly length, and moves some of them", () => {
  const news = P.KEYS.slice(0, 113).filter((spec) => !P.SAVED_SHAPES[1].includes(spec.key));
  assert.equal(news.length, 56);
  assert.deepEqual(news.filter((spec) => (spec.rate || "") === "sprinter-limo-10").map((spec) => spec.key), ["long.sprinter-limo-10", "pair.ewr-jfk.sprinter-limo-10", "route.boston.sprinter-limo-10"]);
  const added = P.KEYS.filter((spec) => P.VIP_ADDED_KEYS.includes(spec.key));
  assert.equal(added.length, 6);
  for (const spec of [...news, ...added]) {
    const value = changed(spec);
    assert.deepEqual(P.checkBook(book({ [spec.key]: value })), [], spec.key);
    const next = grid(tableOf({ [spec.key]: value }));
    const wrong = [];
    let moved = 0;
    for (const [id, entry] of next) {
      if (entry.total === BASE_GRID.get(id).total) continue;
      moved++;
      if (!allowed(spec, entry, value)) wrong.push(`${id} ${BASE_GRID.get(id).total} -> ${entry.total}`);
    }
    assert.deepEqual(wrong.slice(0, 6), [], spec.key);
    assert.ok(moved > 0, `${spec.key} moved nothing`);
  }
});

await test("the long trip example prices exactly the typed fare in every Electric Class and Sprinter, and Albany, Boston and Washington DC move by the same share unless the Boston route holds them", () => {
  for (const spec of P.KEYS.filter((k) => k.group === "long")) {
    for (const value of [spec.min, 57255, spec.reference + 1, spec.max].filter((v) => v >= spec.min && v <= spec.max)) {
      const table = tableOf({ [spec.key]: value });
      const next = grid(table);
      const phl = next.get(`philadelphia|${spec.rate}`);
      assert.equal(phl.fare, value, `${spec.key} ${value}`);
      assert.equal(phl.total, value + withTables(table, () => T.feeOf(value)), spec.key);
      for (const id of ["albany", "washington"]) {
        const base = BASE_GRID.get(`${id}|${spec.rate}`).fare;
        assert.equal(next.get(`${id}|${spec.rate}`).fare, Math.round((base * value) / spec.reference), `${spec.key} ${id}`);
      }
      const boston = next.get(`boston|${spec.rate}`);
      const cap = R.ROUTE_CAPS.boston.totals[spec.rate];
      if (cap !== undefined) assert.ok(boston.total <= cap, `${spec.key} Boston stays under the route`);
    }
  }
});

await test("the sedan and SUV example prices exactly the typed total while True North is higher, and True North minus your dollars holds it when lower, on, off, $5 and $20", () => {
  for (const spec of P.KEYS.filter((k) => k.group === "trip" && allIn(k.cls))) {
    const north = R.TRUE_NORTH_CAPS.philadelphia.totals[spec.cls];
    const below = Math.min(spec.max, north - 2000);
    assert.equal(grid(tableOf({ [spec.key]: below })).get(`philadelphia|${spec.cls}`).total, below, spec.key);
    const above = Math.min(spec.max, north + 5000);
    assert.equal(grid(tableOf({ [spec.key]: above })).get(`philadelphia|${spec.cls}`).total, north - 1000, spec.key);
    assert.equal(grid(tableOf({ [spec.key]: above, "rule.north": 0 })).get(`philadelphia|${spec.cls}`).total, above, `${spec.key} off`);
    assert.equal(grid(tableOf({ [spec.key]: above, "rule.north-less": 500 })).get(`philadelphia|${spec.cls}`).total, north - 500, `${spec.key} $5`);
    assert.equal(grid(tableOf({ [spec.key]: above, "rule.north-less": 2000 })).get(`philadelphia|${spec.cls}`).total, north - 2000, `${spec.key} $20`);
    const albany = BASE_GRID.get(`albany|${spec.cls}`).total;
    assert.equal(grid(tableOf({ [spec.key]: below })).get(`albany|${spec.cls}`).total, Math.round((albany * below) / spec.reference), `${spec.key} Albany`);
  }
});

await test("the VIP First Class SUV example prices exactly the typed total with no True North limit, on or off, Albany and Washington DC move by the same share and Boston stays under its route", () => {
  const spec = P.keySpec("trip.vip");
  for (const value of [spec.min, 60000, 100000, spec.max]) for (const north of [0, 1]) {
    const next = grid(tableOf({ "trip.vip": value, "rule.north": north }));
    assert.equal(next.get("philadelphia|vip").total, value, String(value));
    for (const id of ["albany", "washington"]) assert.equal(next.get(`${id}|vip`).total, Math.round((BASE_GRID.get(`${id}|vip`).total * value) / 94741), `${id} ${value}`);
    assert.ok(next.get("boston|vip").total <= 157800, String(value));
  }
  assert.deepEqual(["philadelphia", "albany", "boston", "washington", "east-hampton"].map((id) => BASE_GRID.get(`${id}|vip`).total), [94741, 142426, 157800, 207451, 119230]);
});

await test("First Class by the hour while Automatic takes the dollars under True North off, follows the dollars, and takes nothing off with the rule off", () => {
  const rate = R.VEHICLES.first.hourly;
  for (const [changes, off] of [[{}, 1000], [{ "rule.north-less": 500 }, 500], [{ "rule.north-less": 2000 }, 2000], [{ "rule.north": 0 }, 0], [{ "rule.north": 0, "rule.north-less": 2000 }, 0]]) {
    const table = tableOf(changes);
    for (const hours of HOURS_GRID) {
      const want = withTables(table, () => T.fixPrice({ tolls: 0 }, (rate + T.feeOf(rate)) * hours - off).total);
      assert.equal(grid(table).get(`hour|first|${hours}`).total, want, `${JSON.stringify(changes)} ${hours}`);
    }
  }
  const owned = tableOf({ "hour.first": 15000, "rule.north": 0 });
  assert.equal(grid(owned).get("hour|first|3").total, 45000 + withTables(owned, () => T.feeOf(45000)), "a number of his own is never touched by the rule");
});

await test("both Hamptons factors move East Hampton by exactly the factor in their own cars and no other trip", () => {
  const states = ["NY", "NY"];
  for (const [key, cars] of [["rule.hamptons", [...Object.keys(R.ALL_IN_RATES), "vip"]], ["rule.hamptons-long", T.DRIVEN_KEYS.filter((k) => !allIn(k))]]) {
    for (const value of [100000, 120000, 160000]) {
      const table = tableOf({ [key]: value });
      const next = grid(table);
      for (const car of cars) {
        if (inside(car)) assert.equal(next.get(`east-hampton|${car}`).total, withTables(table, () => T.allInTotal(car, 1050, states, value / 100000)), `${key} ${value} ${car}`);
        else assert.equal(next.get(`east-hampton|${car}`).fare, Math.round((T.distanceFare(car, 1050, 150) * value) / 100000), `${key} ${value} ${car}`);
      }
    }
  }
});

await test("the service fee moves hourly prices and Electric Class and Sprinter trips by distance, keeps every airport total and its tolls line, keeps every all-in, pair and route total, and the tip follows the fare", () => {
  for (const fee of [600, 1250, 1300, 2000]) {
    const table = tableOf({ "rule.fee": fee });
    const next = grid(table);
    const percent = String(fee / 100);
    for (const [id, entry] of next) {
      const base = BASE_GRID.get(id);
      if (entry.kind === "hour" && typeof entry.total === "number") {
        const hours = entry.hours;
        const rate = R.VEHICLES[entry.key].hourly;
        if (entry.key !== "first" && !Object.hasOwn(R.TRUE_NORTH_HOURLY, entry.key)) assert.equal(entry.total, rate * hours + R.percentCents(rate * hours, percent), id);
        continue;
      }
      if (entry.kind !== "trip") continue;
      assert.equal(typeof entry.total, "number", `${fee} ${id}`);
      if (!entry.routed || inside(entry.key) || id.startsWith("ewr-jfk|")) {
        if (!id.startsWith("jfk-tip|")) assert.equal(entry.total, base.total, `${fee} ${id}`);
        if (!entry.routed) assert.equal(entry.tolls, base.tolls, `${fee} ${id} tolls line`);
        assert.equal(entry.fee, entry.total - entry.fare - entry.tolls - (entry.total - entry.fare - entry.fee - entry.tolls), id);
      } else if (id.startsWith("philadelphia|")) assert.equal(entry.fee, R.percentCents(entry.fare, percent), id);
      if (id.startsWith("jfk-tip|")) assert.equal(entry.lines.find((line) => /^Tip for your driver/.test(line.label)).cents, R.percentCents(entry.fare, "20"), `${fee} ${id} tip`);
    }
    for (const id of ["ts-jfk|sedan", "ts-jfk|electric", "ts-jfk|sprinter-executive"]) {
      assert.equal(next.get(id).total, BASE_GRID.get(id).total, `${fee} ${id}`);
      assert.equal(next.get(id).fare + next.get(id).fee, BASE_GRID.get(id).fare + BASE_GRID.get(id).fee, `${fee} ${id}`);
    }
  }
});

await test("each extra is charged at its new price in the lines and the total, the meet price follows the car, and nothing else moves", () => {
  const changes = { "extra.seat": 2500, "extra.dog-small": 2200, "extra.dog-large": 5000, "extra.stop": 3000, "extra.meet": 3500, "extra.meet-sprinter": 9000 };
  const next = grid(tableOf(changes));
  const delta = (id) => next.get(id).total - BASE_GRID.get(id).total;
  for (const key of T.RATE_KEYS) {
    assert.equal(delta(`jfk-seat|${key}`), 500, key);
    assert.equal(delta(`jfk-small-dog|${key}`), 200, key);
    assert.equal(delta(`jfk-large-dog|${key}`), 500, key);
    assert.equal(delta(`greenwich-stop|${key}`), 1000, key);
    assert.equal(delta(`jfk-meet|${key}`), sprinter(key) ? 1000 : 1000, key);
    assert.equal(next.get(`jfk-meet|${key}`).lines.find((line) => /meet/i.test(line.label)).cents, sprinter(key) ? 9000 : 3500, key);
    assert.ok(next.get(`jfk-seat|${key}`).lines.some((line) => line.cents === 2500), key);
    assert.equal(delta(`ts-jfk|${key}`), 0, key);
  }
});

await test("the shortest booking: below the minimum a car or a Sprinter has no price, at the minimum it is priced as before, and the Sprinter error names the minimum", () => {
  for (const [key, value] of [["hours.car", 4], ["hours.car", 6], ["hours.sprinter", 3], ["hours.sprinter", 5], ["hours.sprinter", 8]]) {
    const table = tableOf({ [key]: value });
    const next = grid(table);
    for (const vehicle of Object.keys(R.VEHICLES)) {
      if (sprinter(vehicle) !== (key === "hours.sprinter")) continue;
      for (const hours of HOURS_GRID) {
        const entry = next.get(`hour|${vehicle}|${hours}`);
        if (hours < value) assert.equal(entry.total, "min-hours", `${key} ${value} ${vehicle} ${hours}`);
        else assert.equal(entry.total, typeof BASE_GRID.get(`hour|${vehicle}|${hours}`).total === "number" ? BASE_GRID.get(`hour|${vehicle}|${hours}`).total : T.hourlyPrice(vehicle, hours).fare + withTables(FACTORY, () => T.hourlyPrice(vehicle, hours).fee), `${key} ${value} ${vehicle} ${hours}`);
      }
    }
    const figures = withTables(table, () => T.minHoursOf(key === "hours.car" ? "sedan" : "sprinter-executive"));
    assert.equal(figures, value);
  }
});

await test("the booking page answers carry the extras and the shortest bookings of the live book, and the Sprinter error and every price follow it", async () => {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 5 * 86400000));
  let n = 0;
  const ask = async (fields) => {
    n += 1;
    const body = { trip_type: "one", from_text: TS, to_text: "JFK", to_id: "jfk", date: day, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", nonce: `nonce-allprice-${String(n).padStart(12, "0")}`, ...fields };
    const res = await POST(new Request("http://127.0.0.1:4173/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "http://127.0.0.1:4173", "x-real-ip": `10.8.${n % 250}.${(n * 7) % 250}` }, body: JSON.stringify(body) }));
    return res.json();
  };
  const factory = await ask({});
  assert.deepEqual([factory.seat_cents, factory.small_dog_cents, factory.large_dog_cents, factory.stop_cents, factory.min_hours], [2000, 2000, 4500, 2000, { car: 3, sprinter: 4 }]);
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version: 7, book: book({ "extra.seat": 2500, "extra.dog-small": 2200, "extra.dog-large": 5000, "extra.stop": 3000, "extra.meet": 3500, "extra.meet-sprinter": 9000, "hours.car": 4, "hours.sprinter": 5 }) });
  try {
    const options = await ask({});
    assert.deepEqual([options.seat_cents, options.small_dog_cents, options.large_dog_cents, options.stop_cents, options.min_hours], [2500, 2200, 5000, 3000, { car: 4, sprinter: 5 }]);
    const met = await ask({ from_text: "JFK", from_id: "jfk", to_text: TS, to_id: "", meet: "1" });
    assert.equal(met.meet_cents, 3500);
    const van = await ask({ from_text: "JFK", from_id: "jfk", to_text: TS, to_id: "", meet: "1", class: "sprinter", sprinter: "sprinter-executive" });
    assert.equal(van.meet_cents, 9000);
    const seated = await ask({ toddler_seats: "1" });
    assert.ok(seated.price.lines.some((line) => line.cents === 2500), JSON.stringify(seated.price.lines));
    const quote = await ask({ to_text: "Somewhere Nowhere", to_id: "" });
    assert.equal(quote.kind, "quote");
    assert.deepEqual([quote.seat_cents, quote.stop_cents, quote.min_hours], [2500, 3000, { car: 4, sprinter: 5 }]);
    const short = await ask({ trip_type: "hour", hours: "4", class: "sprinter", sprinter: "sprinter-executive", to_text: "" });
    assert.deepEqual([short.kind, short.code, short.text], ["invalid", "sprinter-hours", "A Sprinter is booked for 5 hours or more."]);
    const car = await ask({ trip_type: "hour", hours: "3", class: "sedan", to_text: "" });
    assert.equal(car.classes.find((c) => c.class === "sedan").reason, "min-hours");
  } finally {
    delete process.env.PRICES_LIVE;
  }
});

await test("paying for a car by the hour under a longer shortest booking answers the request block for more hours, in JSON and from a form post, with no Stripe call", async () => {
  const { REASONS } = await import("../api/_copy.mjs");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 5 * 86400000));
  const fields = (cls, n) => ({ trip_type: "hour", from_text: TS, hours: "3", date: day, time: "10:00", passengers: "2", class: cls, tip: "0", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", action: "pay", nonce: `nonce-minhours-${String(n).padStart(12, "0")}` });
  const headers = (type, n) => ({ "content-type": type, origin: "http://127.0.0.1:4173", "x-real-ip": `10.9.${n}.${n * 3}` });
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version: 8, book: book({ "hours.car": 4 }) });
  try {
    for (const [n, cls] of [[1, "sedan"], [2, "suv"]]) {
      const res = await POST(new Request("http://127.0.0.1:4173/api/book", { method: "POST", headers: { ...headers("application/json", n), accept: "application/json" }, body: JSON.stringify(fields(cls, n)) }));
      const body = await res.json();
      assert.deepEqual([res.status, body.kind, body.reason, body.group, body.text], [200, "quote", "min-hours", "phone", REASONS["min-hours"].text], cls);
      assert.equal(body.classes.find((c) => c.class === cls).reason, "min-hours", cls);
    }
    const form = await POST(new Request("http://127.0.0.1:4173/api/book", { method: "POST", headers: headers("application/x-www-form-urlencoded", 3), body: new URLSearchParams(fields("electric", 3)).toString() }));
    assert.deepEqual([form.status, form.headers.get("location")], [303, "/book#q-min-hours"]);
  } finally {
    delete process.env.PRICES_LIVE;
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-all-pricing tests passed");
process.exit(0);
