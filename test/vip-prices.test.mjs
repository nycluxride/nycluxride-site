import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { VIP_ADDED, VIP_ADDED_FACTORY, VIP_AIRPORTS, VIP_SEVEN_FACTORY } from "./vip-lib.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const DB = "http://127.0.0.1:54400";
const SUPABASE = { SUPABASE_URL: DB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_vipkeysVipkeysVipkeys01", SUPABASE_SECRET_KEY: "sb_secret_testvipkeysVipkeysVipkeys01" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "vipkeys-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "vipkeys-ticket-secret-0123456789abcdef", ...SUPABASE });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK"]) delete process.env[name];

const BASE = "/Users/alghuman/nycluxride-work/vip-suv-2026-12-19/base/api";
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { version: 0, book: null };
const site = { body: null };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${DB}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (u === "http://127.0.0.1:4174/api/rates-page?book=1") return Response.json(site.body);
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push({ form, total });
    return new Response(JSON.stringify({ id: "cs_test_k1E2y3S4v5I6p7K8e9Y0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_k1E2y3S4v5I6p7K8e9Y0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const R = await import("../api/_rates.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const B = await import("../api/_book.mjs");
const NEW = await import("../api/book.mjs");
const { rateModel, llmsBlock } = await import("../api/_rates-page.mjs");
const { pull, snapshotBook } = await import("../scripts/prices-pull.mjs");
const { liveHistory, LIVE_VERSIONS } = await import("./fixtures/live-prices.mjs");
const { localById } = await import("../api/_places.mjs");
const OLD_P = await import(`${BASE}/_prices.mjs`);
const OLD_B = await import(`${BASE}/_book.mjs`);
const OLD_PAGE = await import(`${BASE}/_rates-page.mjs`);

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const SEVEN = ["nyc.vip.jfk", "nyc.vip.lga", "nyc.vip.ewr", "nyc.vip.teb", "nyc.vip.hpn", "hour.vip", "wait.vip"];
const LABELS = ["VIP First Class SUV, JFK and New York City", "VIP First Class SUV, LaGuardia and New York City", "VIP First Class SUV, Newark and New York City", "VIP First Class SUV, Teterboro and New York City", "VIP First Class SUV, Westchester and New York City", "VIP First Class SUV by the hour", "VIP First Class SUV, extra waiting"];
const OWNER = OLD_P.fillBook(JSON.parse(readFileSync(new URL("./fixtures/live-book-113.json", import.meta.url), "utf8")).book);
const GROUPS = ["SAVED_SHAPES", "ADDED_KEYS", "AIRPORT_KEYS", "BOROUGH_KEYS", "LOWEST_KEYS", "WAIT_KEYS", "FLOOR_KEYS"];

await test("VIP_KEYS is the seven keys in order after the first 217, release 33's six follow them at the end of the book, 230 in all, the first 217 keys equal the base's with the same group, bounds, nullable and factory, the seven are their own group with the factory prices 35000 four times, 40000 at Westchester, 15000 and 180, and every saved shape and older group equals the base", () => {
  assert.deepEqual(P.VIP_KEYS, SEVEN);
  assert.equal(P.KEY_NAMES.length, 230);
  assert.equal(OLD_P.KEY_NAMES.length, 217);
  assert.deepEqual(P.KEY_NAMES.slice(217, 224), SEVEN);
  assert.deepEqual(P.KEY_NAMES.slice(224), VIP_ADDED);
  assert.deepEqual(P.VIP_ADDED_KEYS, VIP_ADDED);
  assert.deepEqual(P.KEYS.slice(0, 217), OLD_P.KEYS);
  assert.deepEqual(P.KEY_NAMES.slice(0, 217).map((key) => P.FACTORY_BOOK[key]), OLD_P.KEY_NAMES.map((key) => OLD_P.FACTORY_BOOK[key]));
  assert.deepEqual(SEVEN.map((key) => P.FACTORY_BOOK[key]), [35000, 35000, 35000, 35000, 40000, 15000, 180]);
  assert.deepEqual(SEVEN.map((key) => P.FACTORY_BOOK[key]), VIP_SEVEN_FACTORY);
  const spec = (key) => (({ group, section, unit, nullable, min, max, reference, pages }) => ({ group, section, unit, nullable, min, max, reference, pages }))(P.keySpec(key));
  for (const key of SEVEN.slice(0, 5)) assert.deepEqual(spec(key), { group: "nyc", section: "airport", unit: "money", nullable: false, min: 9000, max: 100000, reference: key === "nyc.vip.hpn" ? 40000 : 35000, pages: undefined }, key);
  assert.deepEqual(spec("hour.vip"), { group: "hour", section: "hourly", unit: "money", nullable: false, min: 5000, max: 50000, reference: 15000, pages: undefined });
  assert.deepEqual(spec("wait.vip"), { group: "wait", section: "extras", unit: "money", nullable: false, min: 50, max: 1000, reference: 180, pages: undefined });
  assert.deepEqual(SEVEN.slice(0, 5).map((key) => P.keySpec(key).airport), ["jfk", "lga", "ewr", "teb", "hpn"]);
  for (const name of GROUPS) assert.deepEqual(P[name], OLD_P[name], name);
  assert.deepEqual(P.CARD_KEYS, ["vip"]);
  assert.deepEqual(P.sectionKeys("airport").slice(-6), [...SEVEN.slice(0, 5), "nyc.vip.mmu"]);
  assert.deepEqual(P.sectionKeys("hourly").slice(-1), ["hour.vip"]);
  assert.deepEqual(P.sectionKeys("extras").slice(-1), ["wait.vip"]);
  assert.deepEqual(["airport", "hourly", "extras"].map((section) => P.sectionKeys(section).filter((key) => ![...SEVEN, "nyc.vip.mmu"].includes(key))), ["airport", "hourly", "extras"].map((section) => OLD_P.sectionKeys(section)));
});

await test("the Prices screen names the seven as section 5 does, the change email line for JFK from 35000 to 36000 is \"VIP First Class SUV, JFK and New York City, $350.00 to $360.00.\", the bounds read $90 and $1,000, $50 and $500 and $0.50 and $10, and every old key keeps the base's name, label, value text and bounds", () => {
  assert.deepEqual(SEVEN.map((key) => P.keyLabel(key)), LABELS);
  assert.deepEqual(SEVEN.map((key) => P.rowName(P.keySpec(key))), Array(7).fill("VIP First Class SUV"));
  assert.equal(P.changeLine({ key: "nyc.vip.jfk", old: 35000, new: 36000 }), "VIP First Class SUV, JFK and New York City, $350.00 to $360.00.");
  assert.equal(P.changeLine({ key: "hour.vip", old: 15000, new: 16000 }), "VIP First Class SUV by the hour, $150.00 to $160.00.");
  assert.equal(P.changeLine({ key: "wait.vip", old: 180, new: 200 }), "VIP First Class SUV, extra waiting, $1.80 a minute to $2.00 a minute.");
  assert.deepEqual(["nyc.vip.jfk", "hour.vip", "wait.vip"].map((key) => P.boundsText(P.keySpec(key))), ["Use a price between $90 and $1,000.", "Use a price between $50 and $500.", "Use a price between $0.50 and $10."]);
  assert.equal(P.rateName("vip"), "VIP First Class SUV");
  for (const key of OLD_P.KEY_NAMES) {
    const [now, was] = [P.keySpec(key), OLD_P.keySpec(key)];
    assert.deepEqual([P.keyLabel(key), P.rowName(now), P.valueText(P.FACTORY_BOOK[key], key), P.boundsText(now)], [OLD_P.keyLabel(key), OLD_P.rowName(was), OLD_P.valueText(OLD_P.FACTORY_BOOK[key], key), OLD_P.boundsText(was)], key);
  }
});

await test("the owner's latest 217 key book and his 35 saved 52 key versions fill to 230 with every saved value kept and the seven and the six at their factory prices and pass checkBook, a full 230 key book is kept as it is, a 224 key book keeps its seven and gains the six, and a 217 key book with three of the seven or an unknown key stays unfilled and refused", () => {
  const filled = P.fillBook(OWNER);
  assert.equal(Object.keys(OWNER).length, 217);
  assert.equal(Object.keys(filled).length, 230);
  assert.deepEqual(VIP_ADDED.map((key) => filled[key]), VIP_ADDED_FACTORY);
  assert.deepEqual(P.checkBook(filled), []);
  for (const key of OLD_P.KEY_NAMES) assert.equal(filled[key], OWNER[key], key);
  for (const key of SEVEN) assert.equal(filled[key], P.FACTORY_BOOK[key], key);
  assert.deepEqual(OLD_P.checkBook(OWNER), []);
  const history = liveHistory(P.FACTORY_BOOK, P.SAVED_SHAPES[0]);
  assert.equal(history.length, LIVE_VERSIONS);
  assert.equal(LIVE_VERSIONS, 35);
  for (const { book, id } of history) {
    assert.equal(Object.keys(book).length, 52, String(id));
    const done = P.fillBook(book);
    assert.equal(Object.keys(done).length, 230, String(id));
    assert.deepEqual(P.checkBook(done), [], String(id));
    for (const key of Object.keys(book)) assert.equal(done[key], book[key], `${id} ${key}`);
    for (const key of SEVEN) assert.equal(done[key], P.FACTORY_BOOK[key], `${id} ${key}`);
    assert.deepEqual(Object.fromEntries(OLD_P.KEY_NAMES.map((key) => [key, done[key]])), OLD_P.fillBook(book), String(id));
  }
  const full = { ...filled, "nyc.vip.jfk": 36000 };
  assert.equal(P.fillBook(full), full);
  const older = Object.fromEntries(Object.entries({ ...full, "nyc.vip.hpn": 35000 }).filter(([key]) => !VIP_ADDED.includes(key)));
  assert.equal(Object.keys(older).length, 224);
  assert.deepEqual(P.fillBook(older), { ...older, ...Object.fromEntries(VIP_ADDED.map((key, i) => [key, VIP_ADDED_FACTORY[i]])) });
  for (const some of [{ ...OWNER, "nyc.vip.jfk": 35000, "nyc.vip.lga": 35000, "hour.vip": 15000 }, { ...OWNER, "wait.vip": 180 }, { ...filled, "nyc.vip.xyz": 35000 }]) {
    assert.equal(P.fillBook(some), some);
    assert.ok(P.checkBook(some).length > 0, JSON.stringify(Object.keys(some).filter((key) => key.includes("vip"))));
  }
  assert.deepEqual(P.checkBook({ ...OWNER, "nyc.vip.jfk": 35000, "nyc.vip.lga": 35000, "hour.vip": 15000 }).map((problem) => [problem.key, problem.code]), [["nyc.vip.ewr", "missing"], ["nyc.vip.teb", "missing"], ["nyc.vip.hpn", "missing"], ["wait.vip", "missing"], ...VIP_ADDED.map((key) => [key, "missing"])]);
});

await test("checkBook refuses a VIP price outside its bounds or empty, tablesOf moves the VIP's JFK total and fare, hourly rate and waiting rate, a 15% service fee keeps every VIP airport total, $350 and $400 at Westchester, with the fare split again, and tableProblems names a VIP split by its own key", () => {
  const book = P.fillBook(OWNER);
  for (const [key, value] of [["nyc.vip.jfk", 8999], ["nyc.vip.hpn", 100001], ["hour.vip", 4999], ["hour.vip", 50001], ["wait.vip", 49], ["wait.vip", 1001], ["nyc.vip.ewr", null], ["hour.vip", null], ["wait.vip", 180.5]]) {
    const problems = P.checkBook({ ...book, [key]: value });
    assert.deepEqual(problems.map((problem) => [problem.key, problem.code]), [[key, value === null || !Number.isInteger(value) ? "type" : "bounds"]], `${key} ${value}`);
  }
  const moved = P.tablesOf({ ...book, "nyc.vip.jfk": 40000, "hour.vip": 16000, "wait.vip": 200 });
  assert.deepEqual([moved.AIRPORT_TOTALS.vip.jfk, moved.AIRPORT_FARES.vip.jfk, moved.VEHICLES.vip.hourly, moved.WAIT.vip], [40000, 34575, 16000, 200]);
  assert.deepEqual(B.withTables(moved, () => T.priceLeg("vip", "jfk")), { fare: 34575, fee: 4149, tolls: 1276, total: 40000 });
  assert.deepEqual(B.withTables(moved, () => T.hourlyPrice("vip", 3)), { fare: 48000, fee: 5760 });
  const fee = P.tablesOf({ ...book, "rule.fee": 1500 });
  for (const airport of ["jfk", "lga", "ewr", "teb", "hpn"]) {
    const leg = B.withTables(fee, () => T.priceLeg("vip", airport));
    const total = VIP_AIRPORTS[airport];
    assert.deepEqual([leg.total, leg.tolls, leg.fare + leg.fee + leg.tolls, leg.fare], [total, T.tollsAt("vip", airport), total, B.withTables(fee, () => T.fixPrice({ tolls: T.tollsAt("vip", airport) }, total).fare)], airport);
    assert.ok(leg.fare < R.AIRPORT_FARES.vip[airport], airport);
  }
  const split = structuredClone(P.tablesOf(book));
  split.AIRPORT_TOTALS.vip.ewr = 2000;
  split.AIRPORT_FARES.vip.ewr = 0;
  assert.deepEqual(P.tableProblems(B.deepFreeze(split)), [{ key: "nyc.vip.ewr", code: "split" }]);
});

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(realNow() + n * 86400000));
const DATE = "2026-12-23" > day(1) ? "2026-12-23" : day(2);
let asked = 0;
async function ask(fields, action) {
  asked += 1;
  const body = { passengers: "2", time: "10:00", date: DATE, name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action, nonce: `nonce-vipkeys-${String(asked).padStart(10, "0")}` };
  const before = sent.length;
  const res = await NEW.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.9.${(asked >> 8) & 255}.${asked & 255}` }, body: JSON.stringify(body) }));
  return { answer: await res.json(), call: sent.length > before ? sent[before] : null };
}
const serve = (version, book) => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version, book });
  shift += 31000;
};
const MAN = "1535 Broadway, New York, NY 10036";
const JFK = { trip_type: "one", from_text: localById("jfk").label, from_id: "jfk", to_text: MAN, class: "vip" };

await test("with prices live and nyc.vip.jfk 40000, hour.vip 16000 and wait.vip 200 in the database, JFK charges 40000 as fare 34575, fee 4149 and tolls 1276, 3 hours 53760, and checkout says \"$2.00 a minute\", a 15% service fee keeps JFK at 35000, and a 217 key book from today's Prices screen prices the VIP at its factory $350 and $504", async () => {
  try {
    serve(40, { ...P.fillBook(OWNER), "nyc.vip.jfk": 40000, "hour.vip": 16000, "wait.vip": 200 });
    const jfk = await ask(JFK, "pay");
    assert.equal(jfk.answer.kind, "pay");
    assert.deepEqual([0, 1, 2].map((i) => Number(jfk.call.form.get(`line_items[${i}][price_data][unit_amount]`))), [34575, 4149, 1276]);
    assert.equal(jfk.call.total, 40000);
    assert.ok(jfk.call.form.get("line_items[0][price_data][product_data][description]").endsWith("Extra waiting is $2.00 a minute."));
    const hours = await ask({ trip_type: "hour", from_text: MAN, hours: "3", class: "vip" }, "options");
    assert.equal(hours.answer.price.total_cents, 53760);
    serve(41, { ...P.fillBook(OWNER), "rule.fee": 1500 });
    const fee = await ask(JFK, "options");
    assert.deepEqual([fee.answer.price.total_cents, fee.answer.price.lines.map((line) => line.label)], [35000, ["Fare", "Service fee", "Tolls"]]);
    serve(42, OWNER);
    const saved = await ask(JFK, "options");
    const hourly = await ask({ trip_type: "hour", from_text: MAN, hours: "3", class: "vip" }, "options");
    assert.deepEqual([saved.answer.price.total_cents, hourly.answer.price.total_cents], [35000, 50400]);
    const state = await P.loadState();
    assert.deepEqual([state.version, state.source, Object.keys(state.book).length], [42, "database", 230]);
  } finally {
    delete process.env.PRICES_LIVE;
  }
});

await test("a 217 or 230 key snapshot reads filled, a snapshot with some of the seven is refused, and the build's price pull takes a 217 or 230 key answer from the running site and writes 230 keys, while the base's pull refuses the 230 key answer", async () => {
  assert.equal(P.snapshotVersion({ version: 7, book: OWNER }), 7);
  assert.equal(P.snapshotVersion({ version: 8, book: P.fillBook(OWNER) }), 8);
  assert.equal(P.snapshotVersion({ version: 9, book: { ...OWNER, "hour.vip": 15000 } }), -1);
  assert.equal(OLD_P.snapshotVersion({ version: 8, book: P.fillBook(OWNER) }), -1);
  const dir = mkdtempSync(join(tmpdir(), "vip-prices-"));
  try {
    const file = pathToFileURL(join(dir, "_prices-snapshot.mjs"));
    for (const [version, book] of [[11, OWNER], [12, { ...P.fillBook(OWNER), "nyc.vip.jfk": 36000 }]]) {
      site.body = { source: "database", version, book };
      assert.deepEqual(await pull({ origin: "http://127.0.0.1:4174", file }), { ok: true, version, message: `prices snapshot written, version ${version}` });
      const written = snapshotBook(file);
      assert.deepEqual([Object.keys(written).length, written["nyc.vip.jfk"], P.checkBook(written)], [230, version === 12 ? 36000 : 35000, []]);
      for (const key of OLD_P.KEY_NAMES) assert.equal(written[key], book[key], `${version} ${key}`);
    }
    site.body = { source: "database", version: 13, book: { ...OWNER, "wait.vip": 180 } };
    assert.deepEqual(await pull({ origin: "http://127.0.0.1:4174", file }), { ok: false, message: "prices snapshot not pulled: the price book is not valid" });
    assert.ok(OLD_P.checkBook(OLD_P.fillBook(P.fillBook(OWNER))).some((problem) => problem.code === "unknown"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    site.body = null;
  }
});

await test("the llms.txt price block names the VIP First Class SUV on each of the five airport lines in price order, $350 and $400 at Westchester, then on its own Morristown line, follows a VIP publish, and is the base's block with only the VIP's prices, that line and its words of the first sentence added, while the Times Square pairs of rateModel equal the base's beside the VIP's own 45700", async () => {
  for (const [oldTable, newTable] of [[OLD_B.FACTORY, B.FACTORY], [OLD_P.tablesOf(OWNER), P.tablesOf(P.fillBook(OWNER))]]) {
    const [was, now] = [await OLD_PAGE.rateModel(oldTable), await rateModel(newTable)];
    const { vip, ...pairs } = now.pairs;
    assert.deepEqual(pairs, was.pairs);
    assert.equal(vip, 45700);
    const block = llmsBlock(now);
    const lines = block.split("\n").filter((text) => text.startsWith("- "));
    assert.deepEqual([lines.length, lines[5]], [6, "- Morristown (MMU) to or from Manhattan: VIP First Class SUV $400."]);
    for (const [i, text] of lines.slice(0, 5).entries()) {
      assert.equal(text.split(`VIP First Class SUV $${i === 4 ? 400 : 350}`).length, 2, text);
      const prices = [...text.replace(/Luxury Sprinter from \$[\d,.]+/, "").matchAll(/\$([\d,.]+)/g)].map((m) => Number(m[1].replace(/,/g, "")));
      assert.deepEqual(prices, [...prices].sort((a, b) => a - b), text);
    }
    const sentence = "Times Square in Manhattan. Some classes cost the same from any Manhattan address, and the VIP First Class SUV from anywhere in New York City, Hoboken, Jersey City and Bayonne.";
    assert.equal(block.split(sentence).length, 2);
    assert.equal(block.replace(`${lines[5]}\n`, "").replace(sentence, "Times Square in Manhattan, and some classes cost the same from any Manhattan address.").replace(/, VIP First Class SUV \$(?:350|400)/g, ""), OLD_PAGE.llmsBlock(was));
  }
  const published = await rateModel(P.tablesOf({ ...P.fillBook(OWNER), "nyc.vip.jfk": 36000 }));
  assert.match(llmsBlock(published), /^- JFK to or from Manhattan: .*VIP First Class SUV \$360(, Luxury Sprinter from \$[\d,]+)?\.$/m);
  assert.equal(llmsBlock(await rateModel(B.FACTORY)).split("\n").find((text) => text.startsWith("- JFK")), "- JFK to or from Manhattan: Executive Sedan $170, Business SUV $185, Business Premium SUV $228, Electric Class $250, First Class $310, VIP First Class SUV $350, Luxury Sprinter from $450.");
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll VIP price book tests passed");
process.exit(0);
