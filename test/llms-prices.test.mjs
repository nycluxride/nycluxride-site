import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
delete process.env.PRICES_LIVE;
const outside = [];
globalThis.fetch = async (url) => {
  outside.push(String(url));
  throw new Error(`no network in this test: ${url}`);
};

const { TEMPLATE } = await import("../api/_rates-template.mjs");
const { renderRates, rateModel, llmsBlock, withLlms, money, LLMS_HEAD } = await import("../api/_rates-page.mjs");
const P = await import("../api/_prices.mjs");
const R = await import("../api/_rates.mjs");
const { snapshotBook, snapshotModule } = await import("../scripts/prices-pull.mjs");
const { writeLlms } = await import("../scripts/pages-build.mjs");
const TXT = readFileSync(join(ROOT, "llms.txt"), "utf8");
const BUILD = readFileSync(join(ROOT, "scripts", "pages-build.mjs"), "utf8");
const WORDS = JSON.parse(readFileSync(join(ROOT, "test/fixtures/prose-words.json"), "utf8"));
const ORIGIN = "https://www.nycluxride.com";
const DAY = P.pricingDay();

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

const squash = (text) => text.replace(/\s+/g, " ").trim();
const AIRPORTS = [["jfk", "JFK"], ["lga", "LaGuardia (LGA)"], ["ewr", "Newark (EWR)"], ["teb", "Teterboro (TEB)"], ["hpn", "Westchester (HPN)"]];
const CARS = ["sedan", "suv", "premium", "electric", "first"];
const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const blockOf = (text) => {
  const start = text.indexOf(`\n${LLMS_HEAD}\n`) + 1;
  return text.slice(start, text.indexOf("\n## ", start));
};
const lineOf = (block, label) => block.split("\n").filter((line) => line.startsWith(`- ${label} to or from Manhattan: `));
const pricesOf = (line) => Object.fromEntries(line.replace(/^- [^:]+: /, "").replace(/\.$/, "").split(", ").map((part) => {
  const m = part.match(/^(.+?) (from )?(\$[\d,]+(?:\.\d\d)?)$/);
  return [m[1], m[3]];
}));
const expected = (model, airport) => {
  const out = Object.fromEntries(CARS.map((cls) => [R.CLASSES[cls].name, money(cls === "electric" ? model.nyc.electric[airport] : model.air[cls][airport])]));
  out[R.CLASSES.vip.name] = money(model.nyc.vip[airport]);
  const vans = SPRINTERS.filter((key) => Object.hasOwn(model.nyc[key], airport)).map((key) => model.nyc[key][airport]);
  if (vans.length) out[R.CLASSES.sprinter.name] = money(Math.min(...vans));
  return out;
};
function checkBlock(block, model, label) {
  for (const [airport, name] of AIRPORTS) {
    const lines = lineOf(block, name);
    assert.equal(lines.length, 1, `${label} ${name}`);
    assert.deepEqual(pricesOf(lines[0]), expected(model, airport), `${label} ${name}`);
    const cents = Object.values(pricesOf(lines[0])).map((text) => Number(text.slice(1).replace(/,/g, "")));
    assert.ok(cents.every(Number.isFinite), `${label} ${name}`);
  }
}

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
function randomBook(seed) {
  const rand = seeded(seed);
  return Object.fromEntries(P.KEYS.map((spec) => [spec.key, spec.nullable && rand() < 0.35 ? null : spec.min + Math.floor(rand() * (spec.max - spec.min + 1))]));
}

function scratch(llms, snapshot) {
  const dir = mkdtempSync(join(tmpdir(), "nlr-llms-prices-"));
  mkdirSync(join(dir, "api"));
  writeFileSync(join(dir, "llms.txt"), llms);
  writeFileSync(join(dir, "api", "_prices-snapshot.mjs"), snapshot);
  return dir;
}

await test("llms.txt carries the Fixed airport prices block written from the committed price book snapshot, after Services and before Areas", async () => {
  const model = await rateModel(P.tablesOf(snapshotBook()), DAY);
  assert.equal(withLlms(TXT, llmsBlock(model)), TXT);
  const heads = TXT.split("\n").filter((line) => line.startsWith("## "));
  assert.equal(heads.indexOf(LLMS_HEAD), heads.indexOf("## Services") + 1);
  assert.equal(heads[heads.indexOf(LLMS_HEAD) + 1], "## Areas");
  checkBlock(blockOf(TXT), model, "committed");
});

await test("each airport line is one way per car to or from Manhattan, and its prices are the /rates prices of the same book, cell for cell", async () => {
  const block = blockOf(TXT);
  assert.ok(block.includes("One way, per car, in either direction, with tolls, airport fees and the service fee included. Each price is to or from Times Square in Manhattan. Some classes cost the same from any Manhattan address, and the VIP First Class SUV from anywhere in New York City, Hoboken, Jersey City and Bayonne."));
  const { document } = new JSDOM(await renderRates(TEMPLATE, P.tablesOf(snapshotBook()), DAY)).window;
  const cell = (id, n) => document.querySelectorAll(`#${id} td.num`)[n].textContent.replace(/\.00$/, "");
  const column = { jfk: 0, ewr: 1, teb: 2, lga: 3 };
  for (const [airport, name] of AIRPORTS.filter(([airport]) => airport !== "hpn")) {
    const shown = pricesOf(lineOf(block, name)[0]);
    for (const cls of CARS) assert.equal(shown[R.CLASSES[cls].name], cell(`airport-${cls}`, column[airport]), `${name} ${cls}`);
    assert.equal(shown[R.CLASSES.vip.name], cell("airport-vip", column[airport]), `${name} vip`);
    assert.equal(shown[R.CLASSES.sprinter.name], cell("airport-sprinter", column[airport]), `${name} sprinter`);
  }
  const hpn = Object.fromEntries([...document.querySelectorAll("#airport-hpn tbody tr")].map((tr) => [tr.querySelector("th").firstChild.textContent, tr.querySelector("td.num").textContent]));
  const west = pricesOf(lineOf(block, "Westchester (HPN)")[0]);
  assert.deepEqual([Object.keys(west).length, Object.fromEntries(Object.entries(hpn).sort()), document.querySelectorAll("#airport-hpn small").length], [6, Object.fromEntries(Object.entries(west).sort()), 0]);
  const field = lineOf(block, "Morristown (MMU)");
  assert.deepEqual([field.length, Object.keys(pricesOf(field[0]))], [1, [R.CLASSES.vip.name]]);
  assert.ok(squash(document.getElementById("airport-mmu").textContent).includes(`one way: ${R.CLASSES.vip.name} ${pricesOf(field[0])[R.CLASSES.vip.name]}, with tolls`));
});

await test("the electric and Sprinter airport totals and the owner's flat cells of the book are the prices llms.txt prints", async () => {
  const book = { ...P.factoryBook(), "air.sedan.ewr": 16500, "air.first.lga": 24000, "nyc.electric.jfk": 26000, "nyc.sprinter-executive.ewr": 47000 };
  assert.deepEqual(P.checkBook(book), []);
  const block = llmsBlock(await rateModel(P.tablesOf(book), DAY));
  assert.equal(pricesOf(lineOf(block, "Newark (EWR)")[0])["Executive Sedan"], "$165");
  assert.equal(pricesOf(lineOf(block, "LaGuardia (LGA)")[0])["First Class"], "$240");
  assert.equal(pricesOf(lineOf(block, "JFK")[0])["Electric Class"], "$260");
  assert.equal(pricesOf(lineOf(block, "Newark (EWR)")[0])["Luxury Sprinter"], money(Math.min(47000, ...SPRINTERS.filter((key) => key !== "sprinter-executive").map((key) => book[`nyc.${key}.ewr`]))));
  for (const airport of ["jfk", "lga", "ewr", "teb", "hpn"]) assert.equal(pricesOf(lineOf(block, AIRPORTS.find(([a]) => a === airport)[1])[0])["Electric Class"], money(book[`nyc.electric.${airport}`]), airport);
});

await test("the VIP First Class SUV totals of the book are the prices llms.txt prints, one on each of the five airport lines, in price order among the cars, and on its own Morristown line after them, and its car line names its model and seats", async () => {
  const book = { ...P.factoryBook(), "nyc.vip.jfk": 36000, "nyc.vip.lga": 20000, "nyc.vip.ewr": 29000, "nyc.vip.teb": 9000, "nyc.vip.hpn": 100000, "nyc.vip.mmu": 41550 };
  assert.deepEqual(P.checkBook(book), []);
  const block = llmsBlock(await rateModel(P.tablesOf(book), DAY));
  const names = (label) => Object.keys(pricesOf(lineOf(block, label)[0]));
  assert.equal(lineOf(block, "JFK")[0], "- JFK to or from Manhattan: Executive Sedan $170, Business SUV $185, Business Premium SUV $228, Electric Class $250, First Class $310, VIP First Class SUV $360, Luxury Sprinter from $450.");
  assert.equal(lineOf(block, "LaGuardia (LGA)")[0], "- LaGuardia (LGA) to or from Manhattan: Executive Sedan $143, Business SUV $167, Business Premium SUV $198, VIP First Class SUV $200, Electric Class $215, First Class $257, Luxury Sprinter from $450.");
  assert.deepEqual(names("Newark (EWR)").slice(3, 6), ["Electric Class", "VIP First Class SUV", "First Class"]);
  assert.equal(names("Teterboro (TEB)")[0], "VIP First Class SUV");
  assert.equal(lineOf(block, "Westchester (HPN)")[0], "- Westchester (HPN) to or from Manhattan: Executive Sedan $250, Business SUV $290, Business Premium SUV $325, Electric Class $350, First Class $420, VIP First Class SUV $1,000.");
  const rows = block.split("\n").filter((l) => l.startsWith("- "));
  assert.deepEqual([rows.length, rows.at(-1)], [6, "- Morristown (MMU) to or from Manhattan: VIP First Class SUV $415.50."]);
  for (const [airport, name] of AIRPORTS) assert.equal(block.split("\n").filter((l) => l.startsWith(`- ${name} `)).join("").split(R.CLASSES.vip.name).length - 1, 1, airport);
  assert.equal(withLlms(TXT, block).replace(blockOf(withLlms(TXT, block)), ""), TXT.replace(blockOf(TXT), ""));
  assert.ok(TXT.split("\n").includes(`- ${R.CLASSES.vip.name}: ${R.VEHICLES.vip.model}. Up to ${R.CLASSES.vip.seats} passengers.`));
});

await test("for 30 random valid books every price in the block is that book's figure, in rising order with the Sprinter last, and nothing else in llms.txt moves", async () => {
  for (let seed = 1; seed <= 30; seed++) {
    const book = randomBook(seed);
    assert.deepEqual(P.checkBook(book), [], String(seed));
    const model = await rateModel(P.tablesOf(book), DAY);
    const block = llmsBlock(model);
    checkBlock(block, model, `seed ${seed}`);
    for (const [, name] of AIRPORTS) {
      const shown = Object.entries(pricesOf(lineOf(block, name)[0])).filter(([cls]) => cls !== R.CLASSES.sprinter.name).map(([, text]) => Number(text.slice(1).replace(/,/g, "")));
      assert.deepEqual(shown, [...shown].sort((a, b) => a - b), `seed ${seed} ${name}`);
    }
    const next = withLlms(TXT, block);
    assert.equal(next.replace(blockOf(next), ""), TXT.replace(blockOf(TXT), ""), `seed ${seed}`);
    assert.doesNotMatch(block, /NaN|undefined|Infinity/);
  }
});

await test("the build writes the block from the snapshot it just pulled, the same way the page prices are written, and keeps the committed file when it cannot", async () => {
  const book = { ...P.factoryBook(), "air.sedan.ewr": 16500, "nyc.electric.jfk": 26000 };
  const dir = scratch(TXT, snapshotModule({ version: 41, book }));
  try {
    assert.deepEqual(await writeLlms({ root: dir, date: DAY }), { ok: true, message: "llms.txt prices written" });
    const written = readFileSync(join(dir, "llms.txt"), "utf8");
    assert.equal(written, withLlms(TXT, llmsBlock(await rateModel(P.tablesOf(snapshotBook(pathToFileURL(join(dir, "api", "_prices-snapshot.mjs")))), DAY))));
    assert.ok(lineOf(blockOf(written), "Newark (EWR)")[0].includes("Executive Sedan $165") && lineOf(blockOf(written), "JFK")[0].includes("Electric Class $260"));
    assert.equal(written.replace(blockOf(written), ""), TXT.replace(blockOf(TXT), ""));
    assert.deepEqual(await writeLlms({ root: dir, date: DAY }), { ok: true, message: "llms.txt prices already current" });
    writeFileSync(join(dir, "api", "_prices-snapshot.mjs"), snapshotModule({ version: 0, book: null }));
    assert.equal((await writeLlms({ root: dir, date: DAY })).ok, true);
    assert.equal(readFileSync(join(dir, "llms.txt"), "utf8"), TXT, "the factory book writes the committed file");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const [label, llms, snapshot] of [["a broken snapshot", TXT, "export const SNAPSHOT = {;\n"], ["no block in llms.txt", TXT.replace(`${blockOf(TXT)}\n`, ""), snapshotModule({ version: 41, book })]]) {
    const odd = scratch(llms, snapshot);
    try {
      assert.deepEqual(await writeLlms({ root: odd, date: DAY }), { ok: false, message: "llms.txt prices not written: kept the committed file" }, label);
      assert.equal(readFileSync(join(odd, "llms.txt"), "utf8"), llms, label);
    } finally {
      rmSync(odd, { recursive: true, force: true });
    }
  }
  const main = BUILD.slice(BUILD.indexOf("if (process.argv[1] === fileURLToPath(import.meta.url))"));
  assert.ok(main.indexOf("await renderPages(") < main.indexOf("await writeLlms()") && main.indexOf("await writeLlms()") < main.indexOf("publish()"), "the block is written after the page prices and before the files are published");
});

await test("the block says Newark to JFK has its own price and other trips go by distance, links /rates, and keeps the plain copy rules", () => {
  const block = blockOf(TXT);
  const last = block.trim().split("\n").at(-1);
  assert.equal(last, `Newark Airport (EWR) to JFK, in either direction, has its own price. Other one-way trips are priced by distance. Every price: ${ORIGIN}/rates`);
  assert.doesNotMatch(block, /\$(218\.54|377\.36|286)\b/, "no Newark and JFK price is listed as an airport price");
  const prose = block.replace(/https?:\/\/\S+/g, " ");
  assert.doesNotMatch(prose, /[—–;!]/);
  const fail = WORDS.fail.map(([name, source, flags]) => [name, new RegExp(source, flags || "i")]);
  assert.deepEqual(fail.filter(([, re]) => re.test(prose)).map(([name]) => name), []);
  assert.doesNotMatch(prose, /\d+-hour|minimum|, which\b/i);
  assert.deepEqual(outside, []);
});

if (failures) {
  console.error(`\n${failures} llms-prices test(s) failed`);
  process.exit(1);
}
console.log("\nAll llms-prices tests passed");
process.exit(0);
