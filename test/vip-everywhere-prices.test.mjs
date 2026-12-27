import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { VIP_ADDED, VIP_ADDED_FACTORY, VIP_SEVEN, VIP_SEVEN_FACTORY, vipCard, vipLines } from "./vip-lib.mjs";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const DB = "http://127.0.0.1:54434";
const SUPABASE = { SUPABASE_URL: DB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_vipbookVipbookVipbook01", SUPABASE_SECRET_KEY: "sb_secret_testvipbookVipbookVipbook01" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "vipbook-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "vipbook-ticket-secret-0123456789abcdef", ...SUPABASE });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK", "TRACK_DEV_KEY"]) delete process.env[name];

const BASE = `${baseTree("a54f318")}/api`;
const SITE = "http://127.0.0.1:4175";
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const db = { version: 0, book: null };
const site = { body: null };
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u === `${DB}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (u === `${SITE}/api/rates-page?book=1`) return Response.json(site.body);
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const P = await import("../api/_prices.mjs");
const B = await import("../api/_book.mjs");
const T = await import("../api/_trip.mjs");
const NEW = await import("../api/book.mjs");
const { rateModel, llmsBlock } = await import("../api/_rates-page.mjs");
const { pull, snapshotBook } = await import("../scripts/prices-pull.mjs");
const { liveHistory, LIVE_VERSIONS } = await import("./fixtures/live-prices.mjs");
const { localById } = await import("../api/_places.mjs");
const { signTicket } = await import("../api/_ticket.mjs");
const OLD_P = await import(`${BASE}/_prices.mjs`);

let failures = 0;
async function test(name, fn) {
  const only = process.env.ONLY;
  if (only && !new RegExp(only).test(name)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const OWNER_217 = JSON.parse(readFileSync(new URL("./fixtures/live-book-91.json", import.meta.url), "utf8")).book;
const OWNER_224 = OLD_P.fillBook(OWNER_217);
const GROUPS = ["SAVED_SHAPES", "ADDED_KEYS", "AIRPORT_KEYS", "BOROUGH_KEYS", "LOWEST_KEYS", "WAIT_KEYS", "FLOOR_KEYS", "CARS", "CITY_KEYS", "LONG_KEYS", "TRIP_KEYS", "HPN_RATES", "WAIT_CLASSES"];

await test("P1 keys: 230 in all, the first 224 equal release 32's in order, group, bounds, nullable and factory but the factory of nyc.vip.hpn, 40000 and no longer 35000, the last six are Morristown, trips by distance, Newark and JFK, Hudson, Westfield and Boston at 40000, 94741, 45700, 39600, 43300 and 157800, VIP_KEYS is still the seven of release 30, and every older key group equals the base's", () => {
  assert.equal(P.KEY_NAMES.length, 230);
  assert.equal(OLD_P.KEY_NAMES.length, 224);
  const back = (spec) => (spec.key === "nyc.vip.hpn" ? { ...spec, reference: 35000 } : spec);
  assert.deepEqual(P.KEYS.slice(0, 224).map(back), OLD_P.KEYS.map((spec) => ({ ...spec })));
  assert.equal(P.keySpec("nyc.vip.hpn").reference, 40000);
  assert.deepEqual(OLD_P.KEY_NAMES.filter((key) => P.FACTORY_BOOK[key] !== OLD_P.FACTORY_BOOK[key]), ["nyc.vip.hpn"]);
  assert.deepEqual([OLD_P.FACTORY_BOOK["nyc.vip.hpn"], P.FACTORY_BOOK["nyc.vip.hpn"]], [35000, 40000]);
  assert.deepEqual(P.KEY_NAMES.slice(224), VIP_ADDED);
  assert.deepEqual(VIP_ADDED.map((key) => P.FACTORY_BOOK[key]), VIP_ADDED_FACTORY);
  assert.deepEqual(P.VIP_ADDED_KEYS, VIP_ADDED);
  assert.deepEqual(P.VIP_KEYS, VIP_SEVEN);
  assert.deepEqual(P.VIP_KEYS, OLD_P.VIP_KEYS);
  assert.deepEqual(VIP_SEVEN.map((key) => P.FACTORY_BOOK[key]), VIP_SEVEN_FACTORY);
  assert.deepEqual(P.CARD_KEYS, ["vip"]);
  for (const name of GROUPS) assert.deepEqual(P[name], OLD_P[name], name);
  const spec = (key) => (({ group, section, unit, nullable, min, max, reference, absolute, pages }) => ({ group, section, unit, nullable, min, max, reference, absolute, pages }))(P.keySpec(key));
  const like = (key, old, reference) => assert.deepEqual(spec(key), { ...spec(old), reference }, key);
  like("nyc.vip.mmu", "nyc.vip.jfk", 40000);
  like("trip.vip", "trip.premium", 94741);
  like("pair.ewr-jfk.vip", "pair.ewr-jfk.premium", 45700);
  for (const [route, cents] of [["hudson", 39600], ["westfield", 43300], ["boston", 157800]]) like(`route.${route}.vip`, `route.${route}.premium`, cents);
  assert.deepEqual([P.keySpec("nyc.vip.mmu").min, P.keySpec("nyc.vip.mmu").max, P.keySpec("trip.vip").min, P.keySpec("trip.vip").max, P.keySpec("route.boston.vip").min, P.keySpec("route.boston.vip").max], [9000, 100000, 20000, 500000, 9000, 1000000]);
  for (const [section, added] of [["airport", ["nyc.vip.mmu"]], ["trips", ["trip.vip"]], ["pairs", ["pair.ewr-jfk.vip"]], ["routes", ["route.hudson.vip", "route.westfield.vip", "route.boston.vip"]], ["hourly", []], ["long", []], ["extras", []], ["rules", []]]) assert.deepEqual(P.sectionKeys(section), [...OLD_P.sectionKeys(section), ...added], section);
});

await test("P2 labels: the VIP's airport rows end in and New York City, the six new keys read as the cars' keys do, the change lines and bounds are exact, and every other key keeps release 32's label, name and bounds", () => {
  assert.deepEqual([...VIP_SEVEN.slice(0, 5), ...VIP_ADDED].map((key) => P.keyLabel(key)), [
    "VIP First Class SUV, JFK and New York City", "VIP First Class SUV, LaGuardia and New York City", "VIP First Class SUV, Newark and New York City", "VIP First Class SUV, Teterboro and New York City", "VIP First Class SUV, Westchester and New York City",
    "VIP First Class SUV, Morristown and New York City", "VIP First Class SUV, trips by distance", "VIP First Class SUV, Newark and JFK", "VIP First Class SUV, Hudson County, NJ", "VIP First Class SUV, Westfield, NJ", "VIP First Class SUV, Boston",
  ]);
  assert.deepEqual(VIP_ADDED.map((key) => P.rowName(P.keySpec(key))), Array(6).fill("VIP First Class SUV"));
  assert.equal(P.changeLine({ key: "nyc.vip.hpn", old: 35000, new: 40000 }), "VIP First Class SUV, Westchester and New York City, $350.00 to $400.00.");
  assert.equal(P.changeLine({ key: "trip.vip", old: 94741, new: 100000 }), "VIP First Class SUV, trips by distance, $947.41 to $1,000.00.");
  assert.equal(P.boundsText(P.keySpec("trip.vip")), "Use a price between $200 and $5,000.");
  assert.equal(P.boundsText(P.keySpec("route.hudson.vip")), "Use a price between $90 and $10,000.");
  assert.equal(P.boundsText(P.keySpec("nyc.vip.mmu")), "Use a price between $90 and $1,000.");
  for (const key of OLD_P.KEY_NAMES.filter((name) => !/^nyc\.vip\./.test(name))) assert.deepEqual([P.keyLabel(key), P.rowName(P.keySpec(key)), P.boundsText(P.keySpec(key))], [OLD_P.keyLabel(key), OLD_P.rowName(OLD_P.keySpec(key)), OLD_P.boundsText(OLD_P.keySpec(key))], key);
  const [now, was] = [P.SECTIONS, OLD_P.SECTIONS].map((list) => list.filter((section) => section.id !== "trips"));
  assert.deepEqual(now, was);
});

await test("P3 fill: the owner's version 91 as saved, 217 keys with none of the VIP's, fills to 230 with Westchester at the factory 40000, a 224 key book saved with 35000 or 36500 keeps it, his 35 saved 52 key versions fill too, every saved value is kept, all pass checkBook, and a book with three of the six or part of the seven stays unfilled and names what is missing", () => {
  assert.equal(Object.keys(OWNER_217).length, 217);
  assert.equal(Object.keys(OWNER_217).some((key) => VIP_SEVEN.includes(key) || VIP_ADDED.includes(key)), false);
  const history = liveHistory(OLD_P.FACTORY_BOOK, OLD_P.SAVED_SHAPES[0]);
  assert.equal(history.length, LIVE_VERSIONS);
  for (const [name, saved, hpn] of [["217", OWNER_217, 40000], ["224 at 35000", OWNER_224, 35000], ["224 at 36500", { ...OWNER_224, "nyc.vip.hpn": 36500 }, 36500], ...history.map(({ book, id }) => [`version ${id}`, book, 40000])]) {
    const filled = P.fillBook(saved);
    assert.deepEqual(Object.keys(filled).sort(), [...P.KEY_NAMES].sort(), name);
    assert.deepEqual(P.checkBook(filled), [], name);
    for (const key of Object.keys(saved)) assert.equal(filled[key], saved[key], `${name} ${key}`);
    assert.equal(filled["nyc.vip.hpn"], hpn, name);
    assert.deepEqual(VIP_ADDED.map((key) => filled[key]), VIP_ADDED_FACTORY, name);
  }
  const three = { ...OWNER_224, "nyc.vip.mmu": 40000, "trip.vip": 94741, "route.boston.vip": 157800 };
  assert.equal(P.fillBook(three), three);
  assert.deepEqual(P.checkBook(three).map((problem) => [problem.key, problem.code]), [["pair.ewr-jfk.vip", "missing"], ["route.hudson.vip", "missing"], ["route.westfield.vip", "missing"]]);
  const part = { ...OWNER_217, "nyc.vip.jfk": 35000 };
  assert.equal(P.fillBook(part), part);
  assert.ok(P.checkBook(part).some((problem) => problem.key === "nyc.vip.hpn" && problem.code === "missing"));
  const six = { ...OWNER_217, ...Object.fromEntries(VIP_ADDED.map((key) => [key, P.FACTORY_BOOK[key]])) };
  assert.deepEqual([P.fillBook(six)["nyc.vip.hpn"], P.checkBook(P.fillBook(six))], [40000, []]);
  assert.deepEqual(P.diffBooks(P.fillBook(OWNER_217), { ...P.fillBook(OWNER_217), "hour.sedan": 9999 }).map((change) => change.key), ["hour.sedan"]);
});

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(realNow() + n * 86400000));
const DATE = "2026-12-23" > day(1) ? "2026-12-23" : day(2);
let asked = 0;
async function total(row, book) {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { version: db.version + 1, book });
  shift += 31000;
  asked += 1;
  try {
    const body = { trip_type: "one", passengers: "2", time: "10:00", date: DATE, tip: "0", class: "vip", ...row, action: "options", nonce: `nonce-vipbook-${String(asked).padStart(10, "0")}` };
    const res = await NEW.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.8.${(asked >> 8) & 255}.${asked & 255}` }, body: JSON.stringify(body) }));
    const answer = await res.json();
    assert.deepEqual([answer.kind, answer.reason], ["options", ""], JSON.stringify(row));
    return answer.price;
  } finally {
    delete process.env.PRICES_LIVE;
  }
}
const MAN = "1535 Broadway, New York, NY 10036";
const FIFTH = "350 5th Ave, New York, NY 10118";
const FBO = "1 Airport Rd, Morristown, NJ 07960";
const HOBOKEN = "1332 Clinton Street, Hoboken, NJ";
const air = (name, id) => ({ [`${name}_text`]: localById(id).label, [`${name}_id`]: id });
const hoboken = (name) => ({ [`${name}_text`]: HOBOKEN, [`${name}_ticket`]: signTicket("mock-clinton", "outside", HOBOKEN, realNow(), 0, "NJ", "07030", null) });

await test("P4 tables: each of the owner's rows moves its trips and nothing else, a 15% fee leaves the VIP's prices alone, New York and New Jersey at $30 adds $10 to Secaucus and the Hamptons rule moves Wainscott, a route at $300 caps Brooklyn, JFK and North Bergen trips, the Newark and JFK price at $320 stands under both airports, and checkBook names a VIP price that cannot be split", async () => {
  const book = P.fillBook(OWNER_224);
  const cases = [
    [{ "trip.vip": 100000 }, { from_text: FIFTH, to_text: "277 Bedford Ave, Brooklyn, NY 11211" }, 30537],
    [{ "pair.ewr-jfk.vip": 50000 }, { ...air("from", "ewr"), ...air("to", "jfk") }, 50000],
    [{ "pair.ewr-jfk.vip": 32000 }, { ...air("from", "ewr"), ...air("to", "jfk") }, 32000],
    [{ "nyc.vip.mmu": 45000 }, { from_text: MAN, to_text: FBO }, 45000],
    [{ "nyc.vip.mmu": 45000 }, { from_text: MAN, ...air("to", "jfk") }, 35000],
    [{ "rule.fee": 1500 }, { from_text: MAN, ...air("to", "jfk") }, 35000],
    [{ "rule.fee": 1500 }, { from_text: MAN, to_text: FBO }, 40000],
    [{ "rule.fee": 1500 }, { from_text: FIFTH, to_text: "1500 Market St, Philadelphia, PA 19102" }, 95261],
    [{ "rule.nynj": 3000 }, { from_text: "806 6th Street, Secaucus, NJ", ...air("to", "jfk") }, 38178],
    [{ "rule.hamptons": 120000 }, { from_text: "The Plaza Hotel, 768 5th Ave, New York, NY 10019", to_text: "14 Wainscott Main St, Wainscott, NY 11975" }, 117539],
    [{ "route.hudson.vip": 30000 }, { from_text: "100 Court St, Brooklyn, NY 11201", ...hoboken("to") }, 30000],
    [{}, { from_text: "100 Court St, Brooklyn, NY 11201", ...hoboken("to") }, 37178],
    [{ "route.hudson.vip": 30000 }, { ...air("from", "jfk"), ...hoboken("to") }, 30000],
    [{}, { ...air("from", "jfk"), ...hoboken("to") }, 35000],
    [{ "route.hudson.vip": 30000 }, { ...air("from", "jfk"), to_text: "7000 Kennedy Blvd E, North Bergen, NJ 07047" }, 30000],
    [{}, { ...air("from", "jfk"), to_text: "7000 Kennedy Blvd E, North Bergen, NJ 07047" }, 37178],
    [{ "extra.stop": 5000 }, { ...air("from", "jfk"), stop1_text: FIFTH, to_text: "277 Bedford Ave, Brooklyn, NY 11211" }, 40178],
  ];
  for (const [change, row, cents] of cases) assert.equal((await total(row, { ...book, ...change })).total_cents, cents, `${JSON.stringify(change)} ${JSON.stringify(row)}`);
  const philly = await P.exampleFigures(P.tablesOf({ ...book, "trip.vip": 100000 }), DATE, ["philadelphia"]);
  assert.equal(philly.philadelphia.vip.total, 100000);
  assert.equal(philly.philadelphia.premium.total, (await P.exampleFigures(P.tablesOf(book), DATE, ["philadelphia"])).philadelphia.premium.total);
  assert.deepEqual((await total({ ...air("from", "jfk"), ...hoboken("to") }, { ...book, "route.hudson.vip": 30000 })).lines, [{ label: "Fare", cents: 26786 }, { label: "Service fee", cents: 3214 }]);
  assert.equal(vipCard(168, ["NJ", "NY"]), 37178);
  assert.deepEqual(vipLines(30000).map((item) => item.cents), [26786, 3214]);
  const moved = P.tablesOf({ ...book, "nyc.vip.mmu": 45000, "trip.vip": 100000 });
  assert.deepEqual([moved.FIELD_TOTALS, moved.ALL_IN_SCALE, Object.keys(moved.AIRPORT_TOTALS.vip)], [{ vip: { mmu: 45000 } }, { vip: [100000, 94741] }, ["jfk", "lga", "ewr", "teb", "hpn"]]);
  for (const [key, value, code] of [["nyc.vip.mmu", 8999, "bounds"], ["nyc.vip.mmu", 100001, "bounds"], ["trip.vip", 19999, "bounds"], ["trip.vip", 500001, "bounds"], ["pair.ewr-jfk.vip", 8999, "bounds"], ["route.boston.vip", 1000001, "bounds"], ["route.hudson.vip", null, "type"], ["trip.vip", null, "type"], ["nyc.vip.mmu", 40000.5, "type"]]) assert.deepEqual(P.checkBook({ ...book, [key]: value }).map((problem) => [problem.key, problem.code]), [[key, code]], `${key} ${value}`);
  const split = structuredClone(P.tablesOf(book));
  split.FIELD_TOTALS.vip.mmu = 0;
  assert.deepEqual(P.tableProblems(B.deepFreeze(split)), [{ key: "nyc.vip.mmu", code: "split" }]);
  assert.deepEqual(B.withTables(P.tablesOf(book), () => T.priceLeg("vip", "hpn")), { fare: 31250, fee: 3750, tolls: 0, total: 35000 });
});

await test("P5 snapshot and pull: a 217, 224 or 230 key snapshot reads filled, the price pull takes each of them from the running site and writes 230 keys with the saved Westchester price or the factory's, and refuses an answer with three of the six, while release 32 refuses a 230 key answer", async () => {
  const full = P.fillBook(OWNER_217);
  for (const [version, book] of [[7, OWNER_217], [8, OWNER_224], [9, full]]) assert.equal(P.snapshotVersion({ version, book }), version);
  assert.equal(P.snapshotVersion({ version: 10, book: { ...OWNER_224, "trip.vip": 94741 } }), -1);
  assert.equal(OLD_P.snapshotVersion({ version: 9, book: full }), -1);
  const dir = mkdtempSync(join(tmpdir(), "vip-book-"));
  try {
    const file = pathToFileURL(join(dir, "_prices-snapshot.mjs"));
    for (const [version, book, hpn] of [[11, OWNER_217, 40000], [12, OWNER_224, 35000], [13, { ...full, "nyc.vip.hpn": 41000 }, 41000]]) {
      site.body = { source: "database", version, book };
      assert.deepEqual(await pull({ origin: SITE, file }), { ok: true, version, message: `prices snapshot written, version ${version}` });
      const written = snapshotBook(file);
      assert.deepEqual([Object.keys(written).length, written["nyc.vip.hpn"], P.checkBook(written)], [230, hpn, []]);
    }
    const kept = readFileSync(file, "utf8");
    site.body = { source: "database", version: 14, book: { ...OWNER_224, "nyc.vip.mmu": 40000, "trip.vip": 94741, "route.boston.vip": 157800 } };
    assert.deepEqual(await pull({ origin: SITE, file }), { ok: false, message: "prices snapshot not pulled: the price book is not valid" });
    assert.equal(readFileSync(file, "utf8"), kept);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("P6 the rates model and llms.txt: Morristown 40000, the VIP's Newark and JFK price 45700 and Hudson route 39600 come from the book, the block ends its airport lines with Morristown at $400 or $450 when he moves it, and every other class keeps its words", async () => {
  const model = await rateModel(B.FACTORY, DATE);
  assert.deepEqual([model.nyc.vip.mmu, model.nyc.vip.hpn, model.pairs.vip, model.routes.vip], [40000, 40000, 45700, 39600]);
  const airports = (block) => block.split("\n").filter((line) => line.startsWith("- "));
  const lines = airports(llmsBlock(model));
  assert.deepEqual([lines.length, lines.at(-1)], [6, "- Morristown (MMU) to or from Manhattan: VIP First Class SUV $400."]);
  assert.ok(lines[4].startsWith("- Westchester (HPN) to or from Manhattan: ") && lines[4].includes("VIP First Class SUV $400"), lines[4]);
  const moved = airports(llmsBlock(await rateModel(P.tablesOf({ ...P.fillBook(OWNER_217), "nyc.vip.mmu": 45000 }), DATE)));
  assert.equal(moved.at(-1), "- Morristown (MMU) to or from Manhattan: VIP First Class SUV $450.");
  const OLD_PAGE = await import(`${BASE}/_rates-page.mjs`);
  const OLD_B = await import(`${BASE}/_book.mjs`);
  const bare = (list) => list.map((line) => line.replace(/, VIP First Class SUV \$[\d,.]+|VIP First Class SUV \$[\d,.]+, /, ""));
  assert.deepEqual(bare(lines.slice(0, 5)), bare(airports(OLD_PAGE.llmsBlock(await OLD_PAGE.rateModel(OLD_B.FACTORY, DATE)))));
});

console.log(failures ? `\n${failures} failed` : "\nVIP everywhere prices: all passed");
process.exit(failures ? 1 : 0);
