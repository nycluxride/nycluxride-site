import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const BASE = "http://127.0.0.1:54397";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_allbookAllbookAllbook1", SUPABASE_SECRET_KEY: "sb_secret_testallbookAllbookAllbook1" };
Object.assign(process.env, { GOOGLE_MOCK: "true", ...SUPABASE });
delete process.env.PRICES_LIVE;
const realFetch = globalThis.fetch;
const db = { version: 0, book: null, calls: 0 };
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) {
    db.calls += 1;
    return Response.json({ version: db.version, book: db.book });
  }
  throw new Error(`no network in this test: ${u}`);
};
const logged = [];
const realError = console.error;
console.error = (...args) => logged.push(args.map(String).join(" "));

const R = await import("../api/_rates.mjs");
const P = await import("../api/_prices.mjs");
const { FACTORY, withTables } = await import("../api/_book.mjs");
const T = await import("../api/_trip.mjs");
const OWNER = JSON.parse(readFileSync(new URL("./fixtures/owner-book.json", import.meta.url), "utf8"));

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    realError(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const TODAY = P.SAVED_SHAPES[0];
const NEW = P.KEYS.slice(0, 113).filter((spec) => !P.SAVED_SHAPES[1].includes(spec.key));
const today = (book) => Object.fromEntries(TODAY.map((key) => [key, book[key]]));
const codes = (book) => P.checkBook(book).map((p) => `${p.key} ${p.code}`);
const loader = (snapshot = null) => {
  const clock = { t: 5_000_000 };
  return { clock, load: P.priceLoader({ env: () => ({ PRICES_LIVE: "on", ...SUPABASE }), clock: () => clock.t, snapshot }) };
};

await test("the book has 230 keys, the 57 on today's Prices screen first, then the 56 of December 6, then the 5 Westchester prices, then the 94 borough, lowest fare, New York and New Jersey and waiting keys, then the Westchester switch and 4 lowest airport prices, then the 7 VIP First Class SUV keys of release 30 and the 6 of release 33, every key has a section, a unit, a name and integer bounds, and the factory book is today's constants", () => {
  assert.equal(P.KEYS.length, 230);
  assert.equal(new Set(P.KEY_NAMES).size, 230);
  assert.deepEqual(P.KEY_NAMES.slice(0, 57), P.SAVED_SHAPES[1]);
  assert.equal(NEW.length, 56);
  assert.deepEqual(P.KEY_NAMES.slice(57, 113), NEW.map((spec) => spec.key));
  assert.deepEqual(P.KEY_NAMES.slice(113, 118), P.AIRPORT_KEYS);
  assert.deepEqual(P.KEY_NAMES.slice(118, 217), [...P.BOROUGH_KEYS, ...P.LOWEST_KEYS, ...P.WAIT_KEYS, ...P.FLOOR_KEYS]);
  assert.deepEqual(P.KEY_NAMES.slice(217, 224), P.VIP_KEYS);
  assert.deepEqual(P.KEY_NAMES.slice(224), P.VIP_ADDED_KEYS);
  assert.deepEqual([P.VIP_KEYS.length, P.VIP_ADDED_KEYS.length], [7, 6]);
  assert.deepEqual(Object.keys(P.FACTORY_BOOK), P.KEY_NAMES);
  const sprinters = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
  assert.deepEqual(P.KEYS.filter((k) => k.group === "long").map((k) => k.rate), ["electric", ...sprinters]);
  assert.deepEqual(P.KEYS.filter((k) => k.group === "trip").map((k) => k.cls), ["sedan", "suv", "premium", "first", "vip"]);
  assert.deepEqual(P.KEYS.filter((k) => k.group === "pair").map((k) => k.rate), ["sedan", "suv", "premium", "first", "electric", ...sprinters, "vip"]);
  assert.deepEqual(P.KEYS.filter((k) => k.group === "route").map((k) => k.key), Object.entries(R.ROUTE_CAPS).flatMap(([route, rule]) => ["sedan", "suv", "premium", "first", "electric", ...sprinters].filter((key) => key in rule.totals).map((key) => `route.${route}.${key}`)).concat(Object.keys(R.ROUTE_CAPS).map((route) => `route.${route}.vip`)));
  for (const spec of P.KEYS) {
    assert.ok(["airport", "hourly", "long", "trips", "pairs", "routes", "extras", "rules"].includes(spec.section), spec.key);
    assert.ok(["money", "fare", "total", "hours", "switch", "factor", "fee"].includes(spec.unit), spec.key);
    assert.ok(P.rowName(spec) && P.keyLabel(spec.key) !== spec.key, spec.key);
    assert.ok(Number.isInteger(spec.min) && Number.isInteger(spec.max) && spec.min < spec.max, spec.key);
  }
  const want = {
    "long.electric": 52050, "long.sprinter-executive": 100380, "long.sprinter-white-limo": 157731, "trip.sedan": 46750, "trip.first": 75350,
    "pair.ewr-jfk.sedan": R.AIRPORT_PAIRS["ewr-jfk"].sedan, "route.hudson.sedan": R.ROUTE_CAPS.hudson.totals.sedan, "route.boston.sprinter-white-limo": R.ROUTE_CAPS.boston.totals["sprinter-white-limo"],
    "extra.seat": R.CHILD_SEAT_CENTS, "extra.dog-small": R.SMALL_DOG_CENTS, "extra.dog-large": R.LARGE_DOG_CENTS, "extra.stop": R.STOP_FEE_CENTS, "extra.meet": R.MEET_AND_GREET, "extra.meet-sprinter": R.MEET_AND_GREET_SPRINTER,
    "hours.car": R.HOURS.min, "hours.sprinter": R.VEHICLES["sprinter-executive"].minHours, "rule.north": 1, "rule.north-less": R.TRUE_NORTH_LESS_CENTS,
    "rule.hamptons": Math.round(R.ALL_IN_HAMPTONS_FACTOR * 100000), "rule.hamptons-long": Math.round(R.HAMPTONS_FACTOR * 100000), "rule.fee": Number(R.FEE_PERCENT) * 100,
  };
  for (const [key, value] of Object.entries(want)) assert.equal(P.FACTORY_BOOK[key], value, key);
  for (const spec of P.KEYS.filter((k) => k.group === "long")) assert.equal(spec.reference, T.distanceFare(spec.rate, R.LONG_EXAMPLE.miles * 10, R.LONG_EXAMPLE.minutes), spec.key);
  for (const spec of P.KEYS.filter((k) => k.group === "trip")) assert.equal(spec.reference, T.allInTotal(spec.cls, R.LONG_EXAMPLE.miles * 10, ["NY", "PA"]), spec.key);
});

await test("bounds: the whole named limits of api/_rates.mjs, the switch exactly 0 or 1, and checkBook refuses one past each end, a float, a string and null for every new key", () => {
  const limits = { long: R.LONG_LIMITS, trip: R.TRIP_LIMITS, route: R.ROUTE_LIMITS, extra: R.EXTRA_LIMITS, hours: R.MIN_HOURS_LIMITS, "rule.north-less": R.NORTH_LESS_LIMITS, "rule.hamptons": R.HAMPTONS_LIMITS, "rule.hamptons-long": R.HAMPTONS_LIMITS, "rule.fee": R.FEE_LIMITS };
  for (const spec of NEW) {
    const book = (value) => ({ ...P.FACTORY_BOOK, [spec.key]: value });
    if (spec.key === "rule.north") assert.deepEqual([spec.min, spec.max, spec.absolute], [0, 1, R.SWITCH_LIMITS]);
    else {
      const absolute = spec.group === "pair" ? (spec.rate.startsWith("sprinter") ? R.PRICE_LIMITS.sprinter : R.PRICE_LIMITS.air) : limits[spec.group] || limits[spec.key];
      assert.deepEqual(spec.absolute, absolute, spec.key);
      assert.deepEqual([spec.min, spec.max], absolute, spec.key);
      assert.ok(spec.min <= spec.reference && spec.reference <= spec.max, spec.key);
    }
    assert.deepEqual(codes(book(spec.min)), [], `${spec.key} min`);
    assert.deepEqual(codes(book(spec.max)), [], `${spec.key} max`);
    assert.deepEqual(codes(book(spec.min - 1)), [`${spec.key} bounds`], spec.key);
    assert.deepEqual(codes(book(spec.max + 1)), [`${spec.key} bounds`], spec.key);
    assert.deepEqual(codes(book(spec.min + 0.5)), [`${spec.key} type`], spec.key);
    assert.deepEqual(codes(book(String(spec.min))), [`${spec.key} type`], spec.key);
    assert.deepEqual(codes(book(null)), [`${spec.key} type`], spec.key);
  }
});

await test("inside the bounds the invariant check never fails: every key at its min and its max alone, all keys at their min together and all at their max together", () => {
  for (const spec of P.KEYS) for (const value of [spec.min, spec.max]) assert.deepEqual(P.tableProblems(P.tablesOf({ ...P.FACTORY_BOOK, [spec.key]: value })), [], `${spec.key} ${value}`);
  const low = Object.fromEntries(P.KEYS.map((spec) => [spec.key, spec.min]));
  const high = Object.fromEntries(P.KEYS.map((spec) => [spec.key, spec.max]));
  assert.deepEqual(P.checkBook(low), []);
  assert.deepEqual(P.checkBook(high), []);
});

await test("tablesOf(FACTORY_BOOK) holds the factory value of every new table, and prices every airport, hourly and example trip exactly as the factory tables on every date", async () => {
  const made = P.tablesOf(P.FACTORY_BOOK);
  for (const name of ["DISTANCE_RATES", "LONG_RATES", "ALL_IN_RATES", "AIRPORT_PAIRS", "ROUTE_CAPS", "EXTRAS", "NORTH", "HAMPTONS", "FEE_PERCENT", "DISTANCE_SCALE", "ALL_IN_SCALE", "AIRPORT_FARES", "AIRPORT_TOTALS", "VEHICLES", "TRUE_NORTH_HOURLY"]) assert.deepEqual(made[name], FACTORY[name], name);
  for (const date of ["2026-12-09", "2026-12-23", "2027-06-01"]) {
    assert.deepEqual(await P.timesSquare(made, date), await P.timesSquare(FACTORY, date), date);
    assert.deepEqual(await P.exampleFigures(made, date), await P.exampleFigures(FACTORY, date), date);
  }
});

await test("fillBook adds every missing key from the factory book and keeps every saved value, a saved null included, and leaves unknown keys for checkBook to refuse", () => {
  const saved = today(OWNER.book);
  assert.equal(Object.keys(saved).length, 52);
  assert.deepEqual(codes(saved).filter((c) => !c.endsWith(" missing")), []);
  assert.equal(codes(saved).length, 178);
  const filled = P.fillBook(saved);
  assert.deepEqual(Object.keys(filled).sort(), [...P.KEY_NAMES].sort());
  for (const key of TODAY) assert.equal(filled[key], saved[key], key);
  for (const key of P.KEY_NAMES.filter((name) => !TODAY.includes(name))) assert.equal(filled[key], P.FACTORY_BOOK[key], key);
  assert.ok(TODAY.some((key) => saved[key] === null && P.FACTORY_BOOK[key] !== null), "the owner-like book has a saved Automatic over a factory number");
  assert.deepEqual(P.checkBook(filled), []);
  assert.deepEqual(codes(P.fillBook({ ...saved, owner_peak: false })), ["owner_peak unknown"]);
  assert.equal(P.fillBook(null), null);
  assert.deepEqual(P.fillBook([]), []);
  assert.deepEqual(P.fillBook(P.FACTORY_BOOK), P.FACTORY_BOOK);
});

await test("a 52-key book from the database fills, prices as that book, and an unknown key still makes the loader fall back", async () => {
  Object.assign(db, { version: 35, book: today(OWNER.book), calls: 0 });
  const state = await loader().load.load();
  assert.deepEqual([state.version, state.source], [35, "database"]);
  assert.deepEqual(state.book, P.fillBook(today(OWNER.book)));
  assert.deepEqual(await P.timesSquare(state.tables, "2026-12-23"), await P.timesSquare(P.tablesOf(P.fillBook(today(OWNER.book))), "2026-12-23"));
  Object.assign(db, { version: 36, book: { ...today(OWNER.book), "air.suv.isp": 1 } });
  logged.length = 0;
  const bad = await loader().load.load();
  assert.equal(bad.source, "defaults");
  assert.ok(logged.includes("prices-invalid 36"), logged.join("|"));
  Object.assign(db, { version: 0, book: null });
  assert.equal((await loader().load.load()).book, P.FACTORY_BOOK);
});

await test("a 52-key release snapshot fills and serves when the database is down, and a snapshot with an unknown key is refused", async () => {
  const fallen = P.priceLoader({ env: () => ({ PRICES_LIVE: "on", ...SUPABASE }), clock: () => 9_000_000, snapshot: { version: 35, book: today(OWNER.book) } });
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  try {
    const state = await fallen.load();
    assert.deepEqual([state.version, state.source], [35, "snapshot"]);
    assert.deepEqual(state.book, P.fillBook(today(OWNER.book)));
    assert.equal(P.snapshotVersion({ version: 35, book: today(OWNER.book) }), 35);
    assert.equal(P.snapshotVersion({ version: 35, book: { ...today(OWNER.book), extra: 1 } }), -1);
  } finally {
    globalThis.fetch = async (url) => {
      if (String(url) === `${BASE}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
      throw new Error(`no network in this test: ${url}`);
    };
  }
});

await test("the snapshot pull at ship accepts the 57-key book production answers today and a 52-key book, writes each filled, and still stops on an unknown key", async () => {
  const { pull, snapshotBook } = await import("../scripts/prices-pull.mjs");
  const answers = [];
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(answers.shift()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(join(tmpdir(), "nlr-prices-all-pull-"));
  const file = pathToFileURL(join(dir, "snap.mjs"));
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = realFetch;
  try {
    writeFileSync(file, 'export const SNAPSHOT = {"version":0,"book":null};\n');
    answers.push({ version: 35, source: "database", book: today(OWNER.book) });
    assert.deepEqual(await pull({ origin: `http://127.0.0.1:${server.address().port}`, file }), { ok: true, version: 35, message: "prices snapshot written, version 35" });
    const written = await import(`${file.href}?one`);
    assert.deepEqual(written.SNAPSHOT, { version: 35, book: P.fillBook(today(OWNER.book)) });
    assert.deepEqual(snapshotBook(file), P.fillBook(today(OWNER.book)));
    const screen = Object.fromEntries(P.SAVED_SHAPES[1].map((key) => [key, P.fillBook(today(OWNER.book))[key]]));
    answers.push({ version: 35, source: "database", book: screen });
    assert.deepEqual(await pull({ origin: `http://127.0.0.1:${server.address().port}`, file }), { ok: true, version: 35, message: "prices snapshot written, version 35" });
    assert.deepEqual((await import(`${file.href}?lineup`)).SNAPSHOT, { version: 35, book: P.fillBook(today(OWNER.book)) });
    answers.push({ version: 36, source: "database", book: { ...today(OWNER.book), "air.suv.isp": 1 } });
    assert.deepEqual(await pull({ origin: `http://127.0.0.1:${server.address().port}`, file }), { ok: false, message: "prices snapshot not pulled: the price book is not valid" });
    assert.deepEqual((await import(`${file.href}?two`)).SNAPSHOT.version, 35);
  } finally {
    globalThis.fetch = fetchBefore;
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

const LATER = { "boro.suv.isp.brooklyn": 20000, "boro.electric.jfk.staten-island": null, "low.coach": 40000, "low.sedan": null, "wait.coach": 175, "wait.sprinter-coach": 400 };
const SCREEN = Object.fromEntries(P.SAVED_SHAPES[1].map((key) => [key, P.fillBook(today(OWNER.book))[key]]));
const FULL = { ...P.fillBook(today(OWNER.book)), "extra.stop": 2200, "rule.fee": 1300 };
const LIVE = JSON.parse(readFileSync(new URL("./fixtures/live-book-113.json", import.meta.url), "utf8")).book;

await test("fillBook drops the boro, low and wait keys of a later release that this one does not know before the check, fills the rest as before, and leaves every other unknown key for checkBook to refuse", () => {
  for (const saved of [P.FACTORY_BOOK, FULL, today(OWNER.book), SCREEN, LIVE]) {
    const later = P.fillBook({ ...saved, ...LATER });
    assert.deepEqual(later, P.fillBook(saved));
    assert.deepEqual(Object.keys(later), Object.keys(P.fillBook(saved)));
    assert.deepEqual(P.checkBook(later), []);
  }
  assert.equal(P.fillBook(FULL), FULL);
  assert.deepEqual([Object.keys(LIVE).length, Object.keys(P.fillBook({ ...LIVE, ...LATER })).length], [113, 230]);
  assert.deepEqual(P.fillBook({ ...LIVE, ...LATER }), { ...LIVE, ...Object.fromEntries(P.KEY_NAMES.slice(113).map((key) => [key, P.FACTORY_BOOK[key]])) });
  const odd = { "boros.suv": 1, boro: 1, "low-electric": 1, "rule.nynj-later": 1, "rule.wait": 1, "air.suv.isp": 1, "Boro.suv.jfk.queens": 1 };
  assert.deepEqual(codes(P.fillBook({ ...FULL, ...LATER, ...odd })), Object.keys(odd).map((key) => `${key} unknown`));
});

await test("a stored book with boro, low and wait keys of a later release that this one does not know loads from the database with no prices-invalid log and prices exactly as the book without them", async () => {
  for (const [version, saved] of [[41, FULL], [42, today(OWNER.book)], [43, SCREEN], [44, LIVE]]) {
    Object.assign(db, { version, book: { ...saved, ...LATER }, calls: 0 });
    logged.length = 0;
    const state = await loader().load.load();
    assert.deepEqual([state.version, state.source], [version, "database"]);
    assert.deepEqual(state.book, P.fillBook(saved));
    assert.deepEqual(state.tables, P.tablesOf(P.fillBook(saved)));
    assert.deepEqual(await P.timesSquare(state.tables, "2026-12-23"), await P.timesSquare(P.tablesOf(P.fillBook(saved)), "2026-12-23"));
    assert.deepEqual(await P.exampleFigures(state.tables, "2026-12-23"), await P.exampleFigures(P.tablesOf(P.fillBook(saved)), "2026-12-23"));
    assert.deepEqual(logged.filter((line) => line.startsWith("prices-")), []);
  }
  Object.assign(db, { version: 0, book: null });
});

await test("a release snapshot with the keys of a later release serves when the database is down, and the snapshot pull at ship accepts it and writes the book without them", async () => {
  assert.equal(P.snapshotVersion({ version: 41, book: { ...FULL, ...LATER } }), 41);
  const fallen = P.priceLoader({ env: () => ({ PRICES_LIVE: "on", ...SUPABASE }), clock: () => 9_000_000, snapshot: { version: 41, book: { ...FULL, ...LATER } } });
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  try {
    const state = await fallen.load();
    assert.deepEqual([state.version, state.source, state.book], [41, "snapshot", FULL]);
  } finally {
    globalThis.fetch = fetchBefore;
  }
  const { pull, snapshotBook } = await import("../scripts/prices-pull.mjs");
  const answers = [];
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(answers.shift()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(join(tmpdir(), "nlr-prices-later-pull-"));
  const file = pathToFileURL(join(dir, "snap.mjs"));
  globalThis.fetch = realFetch;
  try {
    writeFileSync(file, 'export const SNAPSHOT = {"version":0,"book":null};\n');
    answers.push({ version: 41, source: "database", book: { ...FULL, ...LATER } });
    assert.deepEqual(await pull({ origin: `http://127.0.0.1:${server.address().port}`, file }), { ok: true, version: 41, message: "prices snapshot written, version 41" });
    assert.deepEqual((await import(`${file.href}?later`)).SNAPSHOT, { version: 41, book: FULL });
    assert.deepEqual(snapshotBook(file), FULL);
    answers.push({ version: 42, source: "database", book: { ...today(OWNER.book), ...LATER } });
    assert.deepEqual(await pull({ origin: `http://127.0.0.1:${server.address().port}`, file }), { ok: true, version: 42, message: "prices snapshot written, version 42" });
    assert.deepEqual((await import(`${file.href}?later-today`)).SNAPSHOT, { version: 42, book: P.fillBook(today(OWNER.book)) });
  } finally {
    globalThis.fetch = fetchBefore;
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("every pricing path reads the editable tables through tables(): outside the start-up checks, _trip.mjs and book.mjs never read an editable constant", () => {
  const editable = ["DISTANCE_RATES", "LONG_RATES", "ALL_IN_RATES", "AIRPORT_PAIRS", "ROUTE_CAPS", "CHILD_SEAT_CENTS", "SMALL_DOG_CENTS", "LARGE_DOG_CENTS", "STOP_FEE_CENTS", "MEET_AND_GREET", "MEET_AND_GREET_SPRINTER", "meetCents", "ALL_IN_HAMPTONS_FACTOR", "HAMPTONS_FACTOR", "HOURLY_CREDIT_CENTS"];
  const trip = readFileSync(new URL("../api/_trip.mjs", import.meta.url), "utf8");
  const cut = (text, from, to) => {
    const a = text.indexOf(from);
    const b = text.indexOf(to, a);
    assert.ok(a >= 0 && b > a, from);
    return text.slice(0, a) + text.slice(b + to.length);
  };
  let body = trip.slice(trip.indexOf('} from "./_rates.mjs";'));
  body = cut(body, "for (const key of RATE_KEYS) {", 'throw new Error("airport-config");');
  body = cut(body, "const cardOk", 'throw new Error("peak-config");');
  body = body.replace("const allIn = (key) => has(ALL_IN_RATES, key);", "");
  const reads = (text, name) => new RegExp(`(?<![.\\w])${name}\\b`).test(text);
  for (const name of editable) assert.ok(!reads(body, name), `_trip.mjs reads ${name}`);
  assert.equal((body.match(/(?<![.\w])FEE_PERCENT\b/g) || []).length, 1, "the constant fee is read only for the real tolls line");
  assert.match(body, /export const tollsAt = [^\n]*percentCents\(AIRPORT_FARES\[key\]\[airport\], FEE_PERCENT\)/);
  const book = readFileSync(new URL("../api/book.mjs", import.meta.url), "utf8");
  for (const name of editable) assert.ok(!reads(book, name), `book.mjs reads ${name}`);
  assert.match(book, /tables\(\)\.EXTRAS/);
});

console.error = realError;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-all-book tests passed");
process.exit(0);
