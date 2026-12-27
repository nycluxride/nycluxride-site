import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54417";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_lineupLineupLineup01", SUPABASE_SECRET_KEY: "sb_secret_testlineupLineupLineup01" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "lineup-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "lineup-ticket-secret-0123456789abcdef" });
for (const k of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "SUPABASE_URL"]) delete process.env[k];

const realFetch = globalThis.fetch;
const sent = [];
const db = { version: 0, book: null };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (!u.startsWith("https://api.stripe.com/v1/checkout/sessions")) throw new Error(`no network in this test: ${u}`);
  const form = new URLSearchParams(init.body);
  let total = 0;
  for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
  sent.push(form);
  return new Response(JSON.stringify({ id: "cs_test_lineup00000000000001", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_lineup00000000000001", amount_total: total }), { status: 200, headers: { "content-type": "application/json" } });
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const PROD = `${baseTree("0eb500f")}/api/_rates.mjs`;
const R = await import("../api/_rates.mjs");
const OLD = await import(PROD);
const C = await import("../api/_copy.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const G = await import("../scripts/sprinters.mjs");
const { POST } = await import("../api/book.mjs");
const { liveHistory, LIVE_VERSIONS } = await import("./fixtures/live-prices.mjs");
const { VEHICLES, CLASSES } = R;
const SPRINTERS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const KEPT = ["sprinter-luxury-jet", "sprinter-presidential", "sprinter-executive", "sprinter-limo", "sprinter-white-limo"];
const read = (file) => readFileSync(join(ROOT, file), "utf8");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

await test("the lineup is the owner's six Sprinters in his order with today's ids, his names and seats: Jet 8, Limo 10 passengers 10, Presidential 14, Executive Luxury 14, Limo 14 passengers 14 and White Limo 10, under their full names everywhere", () => {
  assert.deepEqual(SPRINTERS.map((k) => [k, VEHICLES[k].name, VEHICLES[k].seats]), [
    ["sprinter-luxury-jet", "Jet Sprinter", 8],
    ["sprinter-limo-10", "Limo Sprinter, 10 passengers", 10],
    ["sprinter-presidential", "Presidential Sprinter", 14],
    ["sprinter-executive", "Executive Luxury Sprinter", 14],
    ["sprinter-limo", "Limo Sprinter, 14 passengers", 14],
    ["sprinter-white-limo", "White Limo Sprinter", 10],
  ]);
  assert.deepEqual(SPRINTERS.filter((k) => !(k in OLD.VEHICLES)), ["sprinter-limo-10"]);
  assert.deepEqual(Object.keys(OLD.VEHICLES).filter((k) => !(k in VEHICLES)), []);
  assert.equal(R.CLASS_DEFAULT_VEHICLE.sprinter, OLD.CLASS_DEFAULT_VEHICLE.sprinter);
  assert.deepEqual(R.RETIRED_VEHICLES, OLD.RETIRED_VEHICLES);
  assert.equal(CLASSES.sprinter.seats, Math.max(...SPRINTERS.map((k) => VEHICLES[k].seats)));
});

await test("every constant price of the five existing ids is exactly today's: airport totals and fares, the Newark and JFK pair, the distance and long cards, the Boston cap and the hourly rate, and nothing else in api/_rates.mjs moved apart from the VIP First Class SUV's own airport, waiting, hourly, Newark and JFK and Boston prices", () => {
  for (const key of KEPT) {
    assert.deepEqual([R.AIRPORT_TOTALS[key], R.AIRPORT_FARES[key], R.AIRPORT_PAIRS["ewr-jfk"][key], R.ALL_IN_RATES[key], R.LONG_RATES[key], R.ROUTE_CAPS.boston.totals[key], VEHICLES[key].hourly, VEHICLES[key].minHours], [OLD.AIRPORT_TOTALS[key], OLD.AIRPORT_FARES[key], OLD.AIRPORT_PAIRS["ewr-jfk"][key], OLD.ALL_IN_RATES[key], OLD.LONG_RATES[key], OLD.ROUTE_CAPS.boston.totals[key], OLD.VEHICLES[key].hourly, OLD.VEHICLES[key].minHours], key);
  }
  const VIP_TABLES = ["AIRPORT_TOTALS", "AIRPORT_FARES", "WAIT_CENTS_PER_MINUTE"];
  const drop = (table, name) => Object.fromEntries(Object.entries(table).filter(([k]) => k !== "sprinter-limo-10" && !(k === "vip" && VIP_TABLES.includes(name))));
  const westchester = (table) => Object.fromEntries(Object.entries(table).map(([k, row]) => [k, row && typeof row === "object" && !Array.isArray(row) ? Object.fromEntries(Object.entries(row).filter(([airport]) => airport !== "hpn")) : row]));
  for (const name of ["AIRPORT_TOTALS", "AIRPORT_FARES", "ALL_IN_RATES", "LONG_RATES", "OWNER_FLATS", "FLAT_KEEP", "TRUE_NORTH_HOURLY", "MEET_AND_GREET", "MEET_AND_GREET_SPRINTER", "CHILD_SEAT_CENTS", "STOP_FEE_CENTS", "FEE_PERCENT", "WAIT_CENTS_PER_MINUTE", "PRICE_LIMITS"]) assert.deepEqual(typeof R[name] === "object" ? westchester(drop(R[name], name)) : R[name], OLD[name], `${name}, apart from the new Westchester prices`);
  assert.deepEqual(drop(R.AIRPORT_PAIRS["ewr-jfk"], "AIRPORT_TOTALS"), OLD.AIRPORT_PAIRS["ewr-jfk"]);
  assert.deepEqual(drop(R.ROUTE_CAPS.boston.totals, "AIRPORT_TOTALS"), OLD.ROUTE_CAPS.boston.totals);
  assert.deepEqual([R.AIRPORT_PAIRS["ewr-jfk"].vip, R.ROUTE_CAPS.boston.totals.vip], [45700, 157800]);
  assert.deepEqual(Object.fromEntries(Object.entries(VEHICLES).filter(([k]) => k !== "sprinter-limo-10" && k !== "vip").map(([k, v]) => [k, v.hourly])), Object.fromEntries(Object.entries(OLD.VEHICLES).map(([k, v]) => [k, v.hourly])));
  assert.deepEqual([R.AIRPORT_TOTALS.vip, R.AIRPORT_FARES.vip, R.WAIT_CENTS_PER_MINUTE.vip, VEHICLES.vip.hourly], [{ jfk: 35000, lga: 35000, ewr: 35000, teb: 35000, hpn: 40000 }, { jfk: 31250, lga: 31250, ewr: 31250, teb: 31250, hpn: 35714 }, 180, 15000]);
});

await test("the new Limo Sprinter, 10 passengers has factory prices JFK $575, LaGuardia $550, Newark $605, Teterboro $595 and $215 an hour, with its pair, distance, long and Boston prices copied from today's sprinter-luxury-jet constants", () => {
  assert.deepEqual(R.AIRPORT_TOTALS["sprinter-limo-10"], { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 });
  assert.equal(VEHICLES["sprinter-limo-10"].hourly, 21500);
  assert.deepEqual([VEHICLES["sprinter-limo-10"].minHours, VEHICLES["sprinter-limo-10"].cls], [4, "sprinter"]);
  const jet = "sprinter-luxury-jet";
  assert.deepEqual([R.AIRPORT_FARES["sprinter-limo-10"], R.AIRPORT_PAIRS["ewr-jfk"]["sprinter-limo-10"], R.ALL_IN_RATES["sprinter-limo-10"], R.LONG_RATES["sprinter-limo-10"], R.ROUTE_CAPS.boston.totals["sprinter-limo-10"]], [OLD.AIRPORT_FARES[jet], OLD.AIRPORT_PAIRS["ewr-jfk"][jet], OLD.ALL_IN_RATES[jet], OLD.LONG_RATES[jet], OLD.ROUTE_CAPS.boston.totals[jet]]);
  assert.deepEqual(R.LUGGAGE_FITS["sprinter-limo-10"], [{ large: 10, medium: 0, small: 2 }, { large: 0, medium: 0, small: 10 }]);
});

await test("one swap note by size, two SUVs for 8 and 10 seats and three SUVs for 12 to 14, also for a retired key or a Sprinter booking with no vehicle, none for other cars, and the old short-notice line is gone from the copy, the busy lines and the Sprinter notice", () => {
  assert.deepEqual(C.SPRINTER_NOTES, { 2: "If a Sprinter is not available, we will send two SUVs.", 3: "If a Sprinter is not available, we will send three SUVs." });
  assert.deepEqual(R.SPRINTER_SWAP_SUVS, [{ seats: 10, suvs: 2 }, { seats: 14, suvs: 3 }]);
  assert.deepEqual([8, 10, 11, 12, 13, 14].map(T.swapSuvs), [2, 2, 3, 3, 3, 3]);
  assert.deepEqual(SPRINTERS.map((k) => T.sprinterNote("sprinter", k)), [2, 2, 3, 3, 3, 2].map((n) => C.SPRINTER_NOTES[n]));
  assert.deepEqual(["sprinter-jet", "sprinter-shuttle", "", "bogus"].map((k) => T.sprinterNote("sprinter", k)), Array(4).fill(C.SPRINTER_NOTES[3]));
  assert.deepEqual(["suv", "premium", "vip", "first", "sedan", "electric"].map((cls) => T.sprinterNote(cls, "")), ["", "", "", "", "", ""]);
  for (const name of ["SPRINTER_NOTE", "SPRINTER_SWAP", "SPRINTER_BUSY"]) assert.equal(name in C, false, name);
  assert.equal("SPRINTER_BUSY_HOURS" in R, false);
  assert.deepEqual([Object.keys(C.BUSY_LINES), Object.keys(C.BUSY_NOTES)], [["first"], ["first"]]);
  for (const note of Object.values(C.SPRINTER_NOTES)) assert.doesNotMatch(note, /[–—;]/);
});

let n = 0;
const day = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + d * 86400000));
const nyAt = (ms) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${String(Math.ceil(Number(parts.minute) / 10) * 10 % 60).padStart(2, "0")}` };
};
async function pay(fields) {
  n += 1;
  const body = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "1535 Broadway, New York, NY 10036", passengers: "2", time: "10:00", date: day(5), name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", nonce: `nonce-lineup-${String(n).padStart(10, "0")}`, ...fields };
  const before = sent.length;
  const res = await POST(new Request("http://127.0.0.1:4173/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "http://127.0.0.1:4173", "x-real-ip": `10.7.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  return { answer: await res.json(), form: sent.length > before ? sent[before] : null };
}

await test("the Stripe page of every Sprinter shows its swap note once after the payment text, 5 hours, 23 hours and 5 days ahead alike, never the old two SUVs short-notice line, and names the Sprinter in full in the line item and the payment description", async () => {
  for (const key of SPRINTERS) {
    for (const ahead of [5, 23, 120]) {
      const at = nyAt(Date.now() + ahead * 3600000 + 600000);
      const { answer, form } = await pay({ class: "sprinter", sprinter: key, ...at });
      assert.equal(answer.kind, "pay", `${key} ${ahead} ${JSON.stringify(answer).slice(0, 200)}`);
      const message = form.get("custom_text[submit][message]");
      assert.equal(message.match(/SUVs/g).length, 1, `${key} ${ahead}`);
      assert.ok(message.endsWith(` ${T.sprinterNote("sprinter", key)}`), message);
      assert.ok(!message.includes("Due to high demand") && !message.includes("If no Sprinter is free"), message);
      assert.ok(form.get("payment_intent_data[description]").includes(`, ${VEHICLES[key].name}, `), form.get("payment_intent_data[description]"));
      assert.equal(form.get("metadata[vehicle]"), key);
    }
  }
  const { form } = await pay({ class: "suv" });
  assert.doesNotMatch(form.get("custom_text[submit][message]"), /SUVs/);
});

await test("every page with Sprinter cards, rows or tables is the generator's output for today's lineup: the six cards and three coach sizes on the six forms, the select with each note size, both notes in the price box, the empty confirmation line, /rates and /fleet, and a second run changes nothing", () => {
  const pages = G.sprinterPages();
  for (const [file, html] of Object.entries(pages)) assert.equal(read(file), html, file);
  assert.deepEqual(G.sprinterPages((file) => pages[file] ?? read(file)), pages);
  const forms = G.FORM_PAGES.map((file) => new JSDOM(read(file)).window.document);
  for (const doc of forms) {
    assert.deepEqual([...doc.querySelectorAll("#bk-cards [name=class][data-v]")].map((i) => i.value), SPRINTERS);
    assert.deepEqual([...doc.querySelectorAll("#bk-cards .bk-card__name")].slice(6).map((nm) => nm.textContent), SPRINTERS.map((k) => VEHICLES[k].name));
    assert.deepEqual([...doc.querySelectorAll("#bk-cards .bk-card__name")].slice(6).map((nm) => nm.children.length), SPRINTERS.map(() => 0));
    assert.deepEqual([...doc.querySelectorAll(".bk-coach__name")].map((nm) => nm.textContent), C.COACHES.map((c) => c.name));
    assert.deepEqual(C.COACHES.map((c) => c.name), ["Mini coach, 24 to 35 passengers", "Standard coach bus, 47 to 56 passengers", "Large coach bus, 55 to 60 passengers"]);
  }
  assert.equal(new Set(G.FORM_PAGES.map((file) => read(file).match(/<fieldset class="bk-cards" id="bk-cards">[\s\S]*?<\/fieldset>/)[0])).size, 1);
  const confirmed = new JSDOM(read("booking-confirmed.html")).window.document;
  assert.equal(confirmed.getElementById("cf-spn").textContent, "");
  const fleet = new JSDOM(read("fleet.html")).window.document;
  assert.deepEqual([...fleet.querySelectorAll("#luxury-sprinter .fleet-card h3")].map((h) => h.textContent), SPRINTERS.map((k) => VEHICLES[k].name));
  assert.deepEqual([...fleet.querySelectorAll("#coach-bus ul li")].map((li) => li.textContent), C.COACHES.map((c) => c.name));
  const rates = new JSDOM(read("rates.html")).window.document;
  assert.deepEqual([...rates.querySelectorAll('tr[id^="sprinter-airport-"]')].map((tr) => [tr.id, tr.querySelector("th").firstChild.textContent, tr.dataset.seats]), SPRINTERS.map((k) => [`sprinter-airport-${k.slice(9)}`, VEHICLES[k].name, String(VEHICLES[k].seats)]));
  assert.deepEqual([...rates.querySelectorAll('#luxury-sprinter tbody tr')].map((tr) => tr.querySelector("th").firstChild.textContent), SPRINTERS.map((k) => VEHICLES[k].name));
});

const LEGACY = P.SAVED_SHAPES[0];
const history = liveHistory(P.FACTORY_BOOK, LEGACY);
const latest = history.at(-1).book;

await test("the price book gains exactly the new vehicle's 4 airports and its hourly rate, at its factory prices, and today's 52 keys keep their factory price and every value their old bounds took", () => {
  assert.deepEqual(P.ADDED_KEYS, ["nyc.sprinter-limo-10.jfk", "nyc.sprinter-limo-10.lga", "nyc.sprinter-limo-10.ewr", "nyc.sprinter-limo-10.teb", "hour.sprinter-limo-10"]);
  assert.deepEqual([P.KEY_NAMES.length, P.SAVED_SHAPES[1].length, LEGACY.length], [230, 57, 52]);
  assert.deepEqual([...P.SAVED_SHAPES[1]].sort(), [...LEGACY, ...P.ADDED_KEYS].sort());
  assert.deepEqual(P.ADDED_KEYS.map((k) => P.FACTORY_BOOK[k]), [57500, 55000, 60500, 59500, 21500]);
  const sql = readFileSync(join(ROOT, "..", "supabase/migrations/20261206000000_prices_and_codes.sql"), "utf8");
  const old = Object.fromEntries([...sql.matchAll(/\{"key":"([^"]+)","nullable":(true|false),"min":(\d+),"max":(\d+),"factory":(\d+|null)\}/g)].map((m) => [m[1], [m[2] === "true", Number(m[3]), Number(m[4]), m[5] === "null" ? null : Number(m[5])]]));
  assert.deepEqual(Object.keys(old).sort(), [...LEGACY].sort());
  for (const key of LEGACY) {
    const [nullable, min, max, factory] = old[key];
    const spec = P.keySpec(key);
    assert.deepEqual([spec.nullable, P.FACTORY_BOOK[key]], [nullable, factory], key);
    assert.deepEqual([spec.min, spec.max], spec.absolute, key);
    assert.ok(spec.min <= min && max <= spec.max, key);
  }
});

await test("a saved book with today's 52 keys, like the owner's 35 versions, fills the new keys from the factory and keeps every saved value, and a book with only some new keys or an unknown key is not filled and stays refused", () => {
  assert.equal(history.length, LIVE_VERSIONS);
  assert.equal(LIVE_VERSIONS, 35);
  assert.deepEqual([history[0].at, history.at(-1).at], ["2026-12-05T03:29:00.000Z", "2026-12-05T09:38:00.000Z"]);
  assert.deepEqual([latest["nyc.sprinter-luxury-jet.jfk"], latest["nyc.sprinter-executive.jfk"]], [45000, 55000]);
  for (const { book, id } of history) {
    assert.deepEqual(P.checkBook(book).map((p) => p.code), Array(P.KEY_NAMES.length - LEGACY.length).fill("missing"), String(id));
    const filled = P.fillBook(book);
    assert.deepEqual(P.checkBook(filled), [], String(id));
    for (const key of LEGACY) assert.equal(filled[key], book[key], `${id} ${key}`);
    for (const key of P.ADDED_KEYS) assert.equal(filled[key], P.FACTORY_BOOK[key], `${id} ${key}`);
  }
  const full = { ...P.fillBook(latest), "hour.sprinter-limo-10": 22000 };
  assert.equal(P.fillBook(full), full);
  const some = { ...latest, "hour.sprinter-limo-10": 22000 };
  assert.equal(P.fillBook(some), some);
  assert.deepEqual(P.checkBook(some).map((p) => p.code), Array(P.KEY_NAMES.length - LEGACY.length - 1).fill("missing"));
  assert.ok(P.checkBook(P.fillBook({ ...latest, extra: 1 })).some((p) => p.code === "unknown"));
  for (const bad of [null, [], "book"]) assert.equal(P.fillBook(bad), bad);
});

await test("with prices live the site prices from the owner's latest 52 key version filled, never the snapshot or the constants because keys are missing: his $450 Jet Sprinter and $550 Executive Luxury Sprinter from JFK pay those amounts and the new Limo Sprinter, 10 passengers its factory $575", async () => {
  Object.assign(db, { version: LIVE_VERSIONS, book: latest });
  const env = { PRICES_LIVE: "on", ...SUPABASE };
  const state = await P.priceLoader({ env: () => env, clock: () => 1000 }).load();
  assert.deepEqual([state.version, state.source], [LIVE_VERSIONS, "database"]);
  assert.deepEqual(state.book, P.fillBook(latest));
  const snap = await P.priceLoader({ env: () => ({ PRICES_LIVE: "off" }), snapshot: { version: LIVE_VERSIONS, book: latest } });
  assert.equal((await snap.load()).source, "defaults");
  Object.assign(process.env, env);
  try {
    P.dropBook();
    const priced = {};
    for (const key of ["sprinter-luxury-jet", "sprinter-executive", "sprinter-limo-10"]) priced[key] = (await pay({ class: "sprinter", sprinter: key })).form.get("metadata[total_cents]");
    assert.deepEqual(priced, { "sprinter-luxury-jet": "45000", "sprinter-executive": "55000", "sprinter-limo-10": "57500" });
  } finally {
    for (const k of Object.keys(env)) delete process.env[k];
    P.dropBook();
  }
});

await test("the release snapshot of a 52 key book is read filled, and scripts/prices-pull.mjs at ship accepts a saved book with today's key set from the running site and writes it filled with every saved value kept", async () => {
  const fallback = P.priceLoader({ env: () => ({ PRICES_LIVE: "on", ...SUPABASE }), snapshot: { version: LIVE_VERSIONS, book: latest } });
  globalThis.fetch = async () => {
    throw new Error("down");
  };
  try {
    const state = await fallback.load();
    assert.deepEqual([state.source, state.version, state.book], ["snapshot", LIVE_VERSIONS, P.fillBook(latest)]);
    assert.equal(P.snapshotVersion({ version: LIVE_VERSIONS, book: latest }), LIVE_VERSIONS);
  } finally {
    globalThis.fetch = realFetch;
  }
  const { pull, snapshotModule } = await import("../scripts/prices-pull.mjs");
  const answers = [];
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(answers.shift()));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(join(tmpdir(), "nlr-lineup-pull-"));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const file = pathToFileURL(join(dir, "pulled.mjs"));
    writeFileSync(file, snapshotModule({ version: 0, book: null }));
    answers.push({ version: LIVE_VERSIONS, source: "database", book: latest });
    assert.deepEqual(await pull({ origin, file }), { ok: true, version: LIVE_VERSIONS, message: `prices snapshot written, version ${LIVE_VERSIONS}` });
    assert.equal(readFileSync(file, "utf8"), snapshotModule({ version: LIVE_VERSIONS, book: P.fillBook(latest) }));
    answers.push({ version: 36, source: "database", book: { ...latest, "hour.sprinter-limo-10": 22000 } });
    assert.equal((await pull({ origin, file })).ok, false);
    answers.push({ version: 36, source: "database", book: { ...P.fillBook(latest), "hour.sprinter-limo-10": 22000 } });
    assert.equal((await pull({ origin, file })).version, 36);
    assert.equal(JSON.parse(readFileSync(file, "utf8").slice("export const SNAPSHOT = ".length, -2)).book["hour.sprinter-limo-10"], 22000);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the new copy is short and plain: no em dash, en dash or semicolon in the vehicle names, the coach names or the notes", () => {
  for (const text of [...SPRINTERS.map((k) => VEHICLES[k].name), ...C.COACHES.map((c) => c.name), ...Object.values(C.SPRINTER_NOTES)]) assert.doesNotMatch(text, /[–—;]/, text);
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} Sprinter lineup test(s) failed`);
  process.exit(1);
}
console.log("\nAll Sprinter lineup tests passed");
process.exit(0);
