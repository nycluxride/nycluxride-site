import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54398";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_cacheCacheCacheCache01", SUPABASE_SECRET_KEY: "sb_secret_testcacheCacheCacheCache01" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "cache-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "cache-ticket-secret-0123456789abcdef", ...SUPABASE });
delete process.env.PRICES_LIVE;
delete process.env.DISCOUNT_CODES;

const realFetch = globalThis.fetch;
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { mode: "ok", version: 0, book: null, calls: 0, other: 0, hold: [] };
const stripe = [];
const holds = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) {
    db.calls += 1;
    if (db.mode === "500") return new Response('{"message":"down"}', { status: 500 });
    if (db.mode === "hang") return new Promise((_, reject) => {
      const keep = setTimeout(() => {}, 60000);
      init.signal.addEventListener("abort", () => {
        clearTimeout(keep);
        reject(init.signal.reason);
      });
    });
    if (db.mode === "invalid") return Response.json({ version: db.version, book: { ...db.book, "air.sedan.ewr": 1 } });
    return Response.json({ version: db.version, book: db.book });
  }
  if (u.startsWith(BASE)) {
    db.other += 1;
    return new Response("{}", { status: 404 });
  }
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    stripe.push({ form, total });
    if (holds.length) await holds.shift();
    return new Response(JSON.stringify({ id: "cs_test_a1B2c3D4e5F6g7H8i9J0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_a1B2c3D4e5F6g7H8i9J0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};

const logged = [];
const realError = console.error;
console.error = (...args) => logged.push(args.map(String).join(" "));

const P = await import("../api/_prices.mjs");
const { POST } = await import("../api/book.mjs");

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

const dir = mkdtempSync(join(tmpdir(), "nlr-prices-cache-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const factory = () => P.factoryBook();
const edited = (changes) => ({ ...factory(), ...changes });
const LOCAL = "http://127.0.0.1:4173";
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(realNow() + 3 * 86400000));
const later = (i) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(realNow() + (4 + i) * 86400000));
let n = 0;
async function book(fields) {
  n += 1;
  const body = { trip_type: "one", from_text: "1535 Broadway, New York, NY 10036", to_text: "Newark Liberty (EWR)", to_id: "ewr", date: day, time: "10:00", passengers: "2", class: "sedan", tip: "0", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", nonce: `nonce-cache-${String(n).padStart(12, "0")}`, ...fields };
  const res = await POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.9.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  return res.json();
}
const SEDAN_EWR = (await P.timesSquare((await import("../api/_book.mjs")).FACTORY, day)).air.sedan.ewr;
const sedanEwr = async () => (await book({ action: "options" })).classes.find((c) => c.class === "sedan").total_cents;

function loader(env = { PRICES_LIVE: "on", ...SUPABASE }, snapshot = null) {
  const clock = { t: 1_000_000 };
  return { clock, load: P.priceLoader({ env: () => env, clock: () => clock.t, snapshot }) };
}

await test("G7: with PRICES_LIVE unset, options, a quote and a pay make no Supabase call at all", async () => {
  db.calls = 0;
  db.other = 0;
  assert.equal((await book({ action: "options" })).kind, "options");
  assert.equal((await book({ action: "options", to_text: "Somewhere far, Elsewhere", to_id: "" })).kind, "quote");
  assert.equal((await book({ action: "pay" })).kind, "pay");
  assert.equal(await sedanEwr(), SEDAN_EWR);
  assert.deepEqual([db.calls, db.other], [0, 0]);
});

await test("G7: with PRICES_LIVE=on, an empty price_versions (version 0) is read at most once per 30 seconds per instance, and the prices are today's", async () => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { mode: "ok", version: 0, book: null, calls: 0, other: 0 });
  for (let i = 0; i < 6; i++) assert.equal(await sedanEwr(), SEDAN_EWR);
  assert.equal((await book({ action: "pay" })).kind, "pay");
  assert.equal(db.calls, 1);
  shift += 29000;
  assert.equal(await sedanEwr(), SEDAN_EWR);
  assert.equal(db.calls, 1);
  shift += 1500;
  assert.equal(await sedanEwr(), SEDAN_EWR);
  assert.equal(db.calls, 2);
  assert.equal(db.other, 0);
});

await test("G7: with the factory book saved as version 1, and again with DISCOUNT_CODES=on and no code posted, prices are today's and price_book stays at one call per 30 seconds", async () => {
  Object.assign(db, { version: 1, book: factory(), calls: 0 });
  shift += 31000;
  for (let i = 0; i < 5; i++) assert.equal(await sedanEwr(), SEDAN_EWR);
  assert.equal(db.calls, 1);
  process.env.DISCOUNT_CODES = "on";
  for (let i = 0; i < 5; i++) assert.equal(await sedanEwr(), SEDAN_EWR);
  assert.equal((await book({ action: "pay" })).kind, "pay");
  assert.equal(db.calls, 1);
  assert.equal(db.other, 0);
  delete process.env.DISCOUNT_CODES;
});

await test("an owner number published in the database reaches quotes and Stripe within 30 seconds, with no redeploy", async () => {
  Object.assign(db, { version: 2, book: edited({ "air.sedan.ewr": 18000 }), calls: 0 });
  assert.equal(await sedanEwr(), SEDAN_EWR);
  shift += 31000;
  assert.equal(await sedanEwr(), 18000);
  for (const date of ["2026-12-09", "2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"].map((date, i) => (date > day ? date : later(i)))) assert.equal((await book({ action: "options", date })).classes.find((c) => c.class === "sedan").total_cents, 18000, date);
  const before = stripe.length;
  assert.equal((await book({ action: "pay" })).kind, "pay");
  assert.equal(stripe.length, before + 1);
  assert.equal(stripe.at(-1).total, 18000);
  assert.equal(stripe.at(-1).form.get("metadata[total_cents]"), "18000");
});

await test("P9: two /api/book requests on one instance with different book versions, interleaved at their awaits, each price every class and pay Stripe with their own book", async () => {
  Object.assign(db, { mode: "ok", version: 20, book: edited({ "air.sedan.ewr": 18000, "air.suv.ewr": 20000 }) });
  shift += 31000;
  assert.equal(await sedanEwr(), 18000);
  let release;
  holds.push(new Promise((resolve) => (release = resolve)));
  const first = book({ action: "pay", class: "suv" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  Object.assign(db, { version: 21, book: edited({ "air.sedan.ewr": 16000, "air.suv.ewr": 18000 }) });
  shift += 31000;
  const options = await book({ action: "options" });
  const second = await book({ action: "pay", class: "suv" });
  release();
  const done = await first;
  assert.deepEqual([done.kind, second.kind], ["pay", "pay"]);
  const totals = stripe.slice(-2).map((call) => [call.form.get("metadata[class]"), call.total, call.form.get("metadata[total_cents]")]);
  assert.deepEqual(totals, [["suv", 20000, "20000"], ["suv", 18000, "18000"]]);
  assert.deepEqual(options.classes.filter((c) => ["sedan", "suv"].includes(c.class)).map((c) => c.total_cents), [18000, 16000]);
  Object.assign(db, { version: 22, book: factory() });
  shift += 31000;
  assert.equal(await sedanEwr(), SEDAN_EWR);
});

await test("P10: the cache makes no call within 30 seconds, one after, one for many concurrent requests, and a newer version replaces the cache while the same version renews it", async () => {
  const { clock, load } = loader();
  Object.assign(db, { mode: "ok", version: 3, book: edited({ "hour.sedan": 9000 }), calls: 0 });
  assert.equal((await load.load()).version, 3);
  assert.equal(db.calls, 1);
  clock.t += 29999;
  assert.equal((await load.load()).source, "database");
  assert.equal(db.calls, 1);
  clock.t += 1;
  const many = await Promise.all(Array.from({ length: 25 }, () => load.load()));
  assert.equal(db.calls, 2);
  assert.ok(many.every((state) => state === many[0] && state.version === 3));
  db.version = 4;
  db.book = edited({ "hour.sedan": 9500 });
  clock.t += 30000;
  const four = await load.load();
  assert.deepEqual([four.version, four.tables.VEHICLES.sedan.hourly, db.calls], [4, 9500, 3]);
  clock.t += 30000;
  assert.equal((await load.load()).version, 4);
  clock.t += 29000;
  assert.equal((await load.load()).version, 4);
  assert.equal(db.calls, 4);
});

await test("P10: an invalid book from the database is ignored with prices-invalid and its version, the last good book is used and the next try waits 10 seconds", async () => {
  const { clock, load } = loader();
  Object.assign(db, { mode: "ok", version: 5, book: edited({ "air.sedan.lga": 15000 }), calls: 0 });
  assert.equal((await load.load()).version, 5);
  logged.length = 0;
  Object.assign(db, { mode: "invalid", version: 6 });
  clock.t += 30000;
  const stale = await load.load();
  assert.deepEqual([stale.version, stale.source, stale.tables.OWNER_FLATS.sedan.lga], [5, "stale", 15000]);
  assert.ok(logged.includes("prices-invalid 6"), logged.join("|"));
  assert.ok(logged.includes("prices-stale 5"), logged.join("|"));
  clock.t += 9999;
  await load.load();
  assert.equal(db.calls, 2);
  clock.t += 1;
  await load.load();
  assert.equal(db.calls, 3);
});

await test("P10: with the database down the instance keeps its last good book at any age, tries again only after 10 seconds and logs prices-stale once a minute", async () => {
  const { clock, load } = loader();
  Object.assign(db, { mode: "ok", version: 7, book: edited({ "nyc.electric.jfk": 26000 }), calls: 0 });
  await load.load();
  db.mode = "500";
  logged.length = 0;
  for (let i = 0; i < 12; i++) {
    clock.t += 31000;
    const state = await load.load();
    assert.deepEqual([state.version, state.source, state.tables.AIRPORT_TOTALS.electric.jfk], [7, "stale", 26000]);
  }
  assert.equal(db.calls, 13);
  assert.equal(logged.filter((line) => line === "prices-stale 7").length, 6);
  clock.t += 3600000 * 24;
  assert.equal((await load.load()).version, 7);
  db.mode = "ok";
  clock.t += 10000;
  assert.equal((await load.load()).source, "database");
});

await test("P10: a cold instance during an outage uses the release snapshot, then the defaults when the snapshot is missing or invalid, each with its log line", async () => {
  const nine = { version: 9, book: edited({ "air.sedan.ewr": 16500 }) };
  db.mode = "500";
  logged.length = 0;
  const snap = loader(undefined, nine);
  const state = await snap.load.load();
  assert.deepEqual([state.version, state.source, state.tables.OWNER_FLATS.sedan.ewr], [9, "snapshot", 16500]);
  assert.ok(logged.includes("prices-fallback snapshot 9"), logged.join("|"));
  assert.deepEqual(await loader(undefined, { version: 0, book: null }).load.load().then((s) => [s.version, s.source]), [0, "snapshot"]);
  logged.length = 0;
  const none = await loader(undefined, null).load.load();
  assert.deepEqual([none.version, none.source], [0, "defaults"]);
  assert.ok(logged.includes("prices-fallback defaults"), logged.join("|"));
  assert.equal((await loader(undefined, { version: 2, book: edited({ "air.sedan.ewr": 1 }) }).load.load()).source, "defaults");
  for (const torn of [{ version: 2 }, { version: "2", book: edited({}) }, "snapshot", [], 9]) assert.equal((await loader(undefined, torn).load.load()).source, "defaults", JSON.stringify(torn));
  assert.equal(P.snapshotVersion(nine), 9);
  assert.equal(P.snapshotVersion(null), -1);
});

await test("P10: the committed snapshot is a module that the loader and the sweep import, so it ships in every function bundle, and it is the factory book at version 0", async () => {
  const { SNAPSHOT } = await import("../api/_prices-snapshot.mjs");
  assert.deepEqual(SNAPSHOT, { version: 0, book: null });
  assert.equal(P.snapshotVersion(), 0);
  assert.equal(existsSync(new URL("../api/_prices-snapshot.json", import.meta.url)), false);
  for (const name of ["_prices.mjs", "portal-sweep.mjs"]) {
    const source = readFileSync(new URL(`../api/${name}`, import.meta.url), "utf8");
    assert.match(source, /^import \{ SNAPSHOT \} from "\.\/_prices-snapshot\.mjs";$/m, name);
    assert.doesNotMatch(source, /readFileSync|_prices-snapshot\.json|import\.meta\.url/, name);
  }
  db.mode = "500";
  const state = await P.priceLoader({ env: () => ({ PRICES_LIVE: "on", ...SUPABASE }) }).load();
  assert.deepEqual([state.version, state.source], [0, "snapshot"], "the default loader falls back to the imported snapshot");
  db.mode = "ok";
});

await test("P10: with PRICES_LIVE not on, or no Supabase settings, the loader returns the factory book and never calls the database", async () => {
  db.calls = 0;
  for (const env of [{ ...SUPABASE }, { PRICES_LIVE: "1", ...SUPABASE }, { PRICES_LIVE: "ON", ...SUPABASE }, { PRICES_LIVE: "on" }, { PRICES_LIVE: "on", SUPABASE_URL: "https://bad", SUPABASE_PUBLISHABLE_KEY: "x", SUPABASE_SECRET_KEY: "y" }]) {
    const state = await loader(env).load.load();
    assert.deepEqual([state.version, state.source], [0, "defaults"], JSON.stringify(env));
    assert.equal(state.tables, (await import("../api/_book.mjs")).FACTORY);
  }
  assert.equal(db.calls, 0);
});

await test("P10: a hanging database costs at most one 800 ms wait every 10 seconds, and /api/book answers within its budget", async () => {
  const { clock, load } = loader();
  db.mode = "hang";
  db.calls = 0;
  let started = realNow();
  const state = await load.load();
  const waited = realNow() - started;
  assert.equal(state.source, "defaults");
  assert.ok(waited >= 700 && waited < 1600, `waited ${waited} ms`);
  started = realNow();
  for (let i = 0; i < 10; i++) {
    clock.t += 900;
    await load.load();
  }
  assert.ok(realNow() - started < 700, `${realNow() - started} ms`);
  assert.equal(db.calls, 1);
  clock.t += 1000;
  started = realNow();
  await load.load();
  assert.ok(realNow() - started >= 700, `${realNow() - started} ms`);
  assert.equal(db.calls, 2);
  shift += 31000;
  started = realNow();
  const answer = await book({ action: "options" });
  assert.equal(answer.kind, "options");
  assert.ok(realNow() - started < 2500, `${realNow() - started} ms`);
  db.mode = "ok";
});

await test("P10: a save on one instance shows there at once and on another instance within 30 seconds of mocked time", async () => {
  Object.assign(db, { mode: "ok", version: 10, book: edited({ "air.suv.lga": 17000 }) });
  const a = loader();
  const b = loader();
  assert.equal((await a.load.load()).version, 10);
  assert.equal((await b.load.load()).version, 10);
  Object.assign(db, { version: 11, book: edited({ "air.suv.lga": 17500 }) });
  a.load.drop();
  assert.equal((await a.load.load()).tables.OWNER_FLATS.suv.lga, 17500);
  b.clock.t += 29000;
  assert.equal((await b.load.load()).version, 10);
  b.clock.t += 1000;
  assert.equal((await b.load.load()).tables.OWNER_FLATS.suv.lga, 17500);
  db.mode = "500";
  a.load.drop();
  assert.equal((await a.load.load()).version, 11);
  db.mode = "ok";
});

await test("P11: prices-pull writes the snapshot only for source database with a valid book after an owner save, keeps the file on 404, while prices are off on the site and at database version 0, and stops with a message on any other failure", async () => {
  const { pull } = await import("../scripts/prices-pull.mjs");
  globalThis.fetch = realFetch;
  const answers = [];
  const server = createServer((req, res) => {
    const [status, type, body] = answers.shift();
    res.writeHead(status, { "content-type": type });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { snapshotModule, SNAPSHOT_FILE } = await import("../scripts/prices-pull.mjs");
  assert.equal(SNAPSHOT_FILE.href, new URL("../api/_prices-snapshot.mjs", import.meta.url).href);
  const file = join(dir, "pulled.mjs");
  const target = pathToFileURL(file);
  const zero = snapshotModule({ version: 0, book: null });
  assert.equal(zero, readFileSync(new URL("../api/_prices-snapshot.mjs", import.meta.url), "utf8"));
  writeFileSync(file, zero);
  const json = (body) => [200, "application/json", JSON.stringify(body)];
  try {
    answers.push([404, "text/plain", "Not Found"]);
    assert.deepEqual(await pull({ origin, file: target }), { ok: true, kept: true, message: "prices snapshot kept" });
    assert.equal(readFileSync(file, "utf8"), zero);
    answers.push(json({ version: 0, source: "defaults", book: P.FACTORY_BOOK }));
    assert.deepEqual(await pull({ origin, file: target }), { ok: true, kept: true, message: "prices snapshot kept" }, "with prices off on the site the pull keeps the snapshot");
    assert.equal(readFileSync(file, "utf8"), zero);
    answers.push(json({ version: 0, source: "database", book: P.FACTORY_BOOK }));
    assert.deepEqual(await pull({ origin, file: target }), { ok: true, kept: true, message: "prices snapshot kept" }, "with no owner save yet the database answers version 0 and the pull keeps the snapshot");
    assert.equal(readFileSync(file, "utf8"), zero);
    const book = edited({ "air.sedan.ewr": 18000 });
    answers.push(json({ version: 12, source: "database", book }));
    const wrote = await pull({ origin, file: target });
    assert.deepEqual([wrote.ok, wrote.version], [true, 12]);
    assert.equal(readFileSync(file, "utf8"), snapshotModule({ version: 12, book }));
    assert.deepEqual((await import(`${target.href}?pulled=12`)).SNAPSHOT, { version: 12, book });
    assert.equal(P.snapshotVersion((await import(`${target.href}?pulled=12`)).SNAPSHOT), 12);
    for (const [answer, message] of [
      [json({ version: 13, source: "stale", book }), /stale prices/],
      [json({ version: 13, source: "snapshot", book }), /snapshot prices/],
      [json({ version: 13, source: "defaults", book }), /defaults prices/],
      [json({ version: 13, source: "database", book: { ...book, "air.sedan.ewr": 5 } }), /not valid/],
      [json({ version: -1, source: "database", book }), /not valid/],
      [[500, "text/plain", "boom"], /answered 500/],
      [[200, "text/html", "<html>"], /not JSON/],
    ]) {
      answers.push(answer);
      const result = await pull({ origin, file: target });
      assert.equal(result.ok, false);
      assert.match(result.message, message);
      assert.equal(readFileSync(file, "utf8"), snapshotModule({ version: 12, book }));
    }
    answers.push(json({ version: 0, source: "defaults", book: P.FACTORY_BOOK }));
    assert.deepEqual(await pull({ origin, file: target }), { ok: true, kept: true, message: "prices snapshot kept" }, "after a back out the owner's last snapshot stays");
    assert.equal(readFileSync(file, "utf8"), snapshotModule({ version: 12, book }));
    server.close();
    const gone = await pull({ origin, file: target });
    assert.deepEqual([gone.ok, gone.message], [false, "prices snapshot not pulled: no answer from the site"]);
    assert.ok(existsSync(file));
  } finally {
    server.close();
  }
});

console.error = realError;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-cache tests passed");
process.exit(0);
