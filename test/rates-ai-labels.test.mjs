import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
delete process.env.PRICES_LIVE;
const outside = [];
globalThis.fetch = async (url) => {
  outside.push(String(url));
  throw new Error(`no network in this test: ${url}`);
};

const { TEMPLATE } = await import("../api/_rates-template.mjs");
const { renderRates, rateModel, money } = await import("../api/_rates-page.mjs");
const { FACTORY } = await import("../api/_book.mjs");
const P = await import("../api/_prices.mjs");
const R = await import("../api/_rates.mjs");
const RATES_HTML = readFileSync(join(ROOT, "rates.html"), "utf8");
const DAY = "2026-12-09";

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
const CARS = ["suv", "premium", "first", "sedan"];
const COLUMNS = ["jfk", "ewr", "teb", "lga"];
const NAMES = { jfk: "JFK", ewr: "Newark", teb: "Teterboro", lga: "LaGuardia", hpn: "Westchester" };
const PLACES = { JFK: "JFK Airport", LGA: "LaGuardia Airport", EWR: "Newark Airport (EWR)", TEB: "Teterboro Airport", HPN: "Westchester Airport (HPN)", MMU: "Morristown Airport (MMU)" };
const ALL_IN = ", with tolls, airport fees and the service fee included.";
const ROUTE = "Newark Airport (EWR) to JFK, either direction";
const PAIR_TEXT = `${ROUTE}, one way with no stops${ALL_IN} This price is only for this airport-to-airport trip.`;
const PAIR_ROWS = ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"];
const air = P.KEYS.filter((k) => k.group === "air");
const BOOKS = {
  factory: FACTORY,
  "every cell Automatic": P.tablesOf({ ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, null])) }),
  "every cell a number": P.tablesOf({ ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, k.reference])) }),
  "every value at its lower bound": P.tablesOf(Object.fromEntries(P.KEYS.map((k) => [k.key, k.min]))),
  "every value at its upper bound": P.tablesOf(Object.fromEntries(P.KEYS.map((k) => [k.key, k.max]))),
};

function read(html) {
  const { document } = new JSDOM(html).window;
  const graph = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((n) => JSON.parse(n.textContent)["@graph"]);
  return { document, offers: graph.find((n) => n["@type"] === "OfferCatalog").itemListElement };
}

await test("the page leads with the airport prices per car between Manhattan and each airport, labelled as such, before the Newark and JFK prices and the fixed-price routes", () => {
  const { document } = read(RATES_HTML);
  const sections = [...document.querySelectorAll("main section.section[id], body > section.section[id]")].map((s) => s.id);
  assert.equal(sections[0], "airport", sections.join(" "));
  assert.ok(sections.indexOf("airport") < sections.indexOf("routes"));
  assert.equal(document.querySelector(".jumps a").getAttribute("href"), "#airport");
  const at = (id) => document.getElementById(id);
  for (const later of ["route-rates", "pair-rates"]) assert.ok(at("airport-rates").compareDocumentPosition(at(later)) & 4, later);
  assert.ok(at("airport-hpn").compareDocumentPosition(at("pair-rates")) & 4);
  assert.equal(squash(at("airport-caption").textContent), "One way airport transfers to or from Times Square in Manhattan, per car, by vehicle class.");
  assert.deepEqual([...at("airport-rates").querySelectorAll("thead th")].slice(1).map((th) => squash(th.textContent)), COLUMNS.map((ap) => NAMES[ap]));
  assert.equal(squash(at("airport-hpn").querySelector("caption#hpn-caption").textContent), "Westchester (HPN) to or from any address in New York City, one way.");
  assert.deepEqual([at("airport-hpn").tagName, at("airport-hpn").closest(".table-scroll").getAttribute("aria-labelledby"), ...[...at("airport-hpn").querySelectorAll("thead th")].map((th) => squash(th.textContent))], ["TABLE", "hpn-caption", "Class", "Price"]);
});

await test("the Newark and JFK table names its route in the caption, in every row and in the section text, so no row reads as a price for every trip", () => {
  const { document } = read(RATES_HTML);
  assert.equal(squash(document.getElementById("pair-caption").textContent), `${ROUTE}. One-way airport-to-airport totals per car, by vehicle class.`);
  for (const cls of PAIR_ROWS) {
    const th = document.querySelector(`#pair-${cls} th`);
    assert.equal(squash(th.firstChild.textContent), R.CLASSES[cls].name, cls);
    assert.equal(squash(th.querySelector("small").textContent), ROUTE, cls);
  }
  const prose = [...document.querySelectorAll("#routes .prose p")].map((p) => squash(p.textContent));
  assert.ok(prose.includes("Newark Airport (EWR) to JFK, in either direction with no stops, has its own fixed price. It is only for that trip."), prose.join(" | "));
  assert.doesNotMatch(squash(document.body.textContent), /between Newark and JFK/);
});

await test("in the JSON-LD every Newark and JFK offer names the route and says it is only for that trip, at the price its row shows, for the factory and the edge books", async () => {
  for (const [label, table] of Object.entries(BOOKS)) {
    const model = await rateModel(table, DAY);
    const { document, offers } = read(await renderRates(TEMPLATE, table, DAY));
    const pairs = offers.filter((o) => /#pair-/.test(o.url));
    assert.deepEqual(pairs.map((o) => [o.name, new URL(o.url).hash, o.description]), PAIR_ROWS.map((cls) => [`Fixed-price route, ${ROUTE}, ${R.CLASSES[cls].name}`, `#pair-${cls}`, PAIR_TEXT]), label);
    for (const offer of pairs) {
      const cls = new URL(offer.url).hash.slice(6);
      const cell = squash(document.querySelector(`#pair-${cls} td.num`).textContent);
      const spec = offer.priceSpecification;
      const [low, high] = [spec.minPrice, spec.maxPrice].map((value) => money(Math.round(Number(value) * 100)));
      if (cls === "sprinter") assert.equal(cell, low === high ? low : `${low} to ${high}`, label);
      else assert.deepEqual([cell, offer.price, spec.price], [money(model.pairs[cls]), spec.price, String(model.pairs[cls] % 100 ? (model.pairs[cls] / 100).toFixed(2) : model.pairs[cls] / 100)], `${label} ${cls}`);
    }
    for (const offer of offers.filter((o) => !/#pair-/.test(o.url))) assert.ok(!`${offer.name} ${offer.description || ""}`.includes("Newark Airport (EWR) to JFK"), offer.name);
  }
});

await test("every airport offer names its airport and Manhattan, with any Manhattan address only where the price is flat there and Times Square in Manhattan otherwise, and any address in New York City, Hoboken, Jersey City or Bayonne for the VIP First Class SUV at all five airports and Morristown", async () => {
  for (const [label, table] of Object.entries(BOOKS)) {
    const model = await rateModel(table, DAY);
    const { offers } = read(await renderRates(TEMPLATE, table, DAY));
    const airport = offers.filter((o) => o.name.startsWith("Airport transfer, "));
    assert.equal(airport.length, 5 * 6 + 1 + 6, label);
    const area = "any address in New York City, Hoboken, Jersey City or Bayonne";
    for (const offer of airport) {
      const codes = [].concat(offer.areaServed).map((a) => a.iataCode);
      const where = codes.length > 1 ? `${codes.slice(0, -1).map((c) => PLACES[c]).join(", ")} or ${PLACES[codes.at(-1)]}` : PLACES[codes[0]];
      assert.ok(offer.description.startsWith(`${where} to or from `), `${label} ${offer.name}: ${offer.description}`);
      assert.ok(offer.description.includes(offer.name.endsWith(`, ${R.CLASSES.vip.name}`) ? area : "Manhattan") && offer.description.endsWith(`, one way${ALL_IN}`), `${label} ${offer.name}`);
    }
    const offer = (name) => airport.find((o) => o.name === name);
    for (const ap of [...COLUMNS, "hpn"]) {
      const code = ap.toUpperCase();
      for (const cls of CARS) {
        const to = model.flat(cls, ap) ? (ap === "hpn" ? "any New York City address, Manhattan included" : "any Manhattan address") : "Times Square in Manhattan";
        assert.equal(offer(`Airport transfer, ${NAMES[ap]}, ${R.CLASSES[cls].name}`).description, `${PLACES[code]} to or from ${to}, one way${ALL_IN}`, `${label} ${cls} ${ap}`);
      }
      assert.equal(offer(`Airport transfer, ${NAMES[ap]}, Electric Class`).description, `${PLACES[code]} to or from any New York City address, Manhattan included, one way${ALL_IN}`, `${label} electric ${ap}`);
      assert.equal(offer(`Airport transfer, ${NAMES[ap]}, ${R.CLASSES.vip.name}`).description, `${PLACES[code]} to or from ${area}, one way${ALL_IN}`, `${label} vip ${ap}`);
    }
    assert.equal(offer(`Airport transfer, Morristown, ${R.CLASSES.vip.name}`).description, `${PLACES.MMU} to or from ${area}, one way${ALL_IN}`, `${label} vip Morristown`);
  }
});

await test("every priced trip offer in the JSON-LD names where it goes, so none reads as a from price for every trip", async () => {
  const { offers } = read(RATES_HTML);
  const trips = offers.filter((o) => !/^Hourly and as directed, /.test(o.name) && !/#add-ons$/.test(o.url));
  assert.equal(trips.length, 37 + 6 + 7);
  for (const o of trips) assert.match(`${o.name} ${o.description}`, /Manhattan|New York City, Hoboken, Jersey City or Bayonne|Newark Airport \(EWR\) to JFK, either direction|Jersey City, Hoboken/, o.name);
});

await test("the factory render is rates.html and the new labels carry no dash, semicolon or date, and the renderer makes no outside call", async () => {
  assert.equal(await renderRates(TEMPLATE, FACTORY, DAY), RATES_HTML);
  const { offers } = read(RATES_HTML);
  for (const o of offers) assert.doesNotMatch(`${o.name} ${o.description || ""}`, /[—–;]|December/, o.name);
  const { document } = read(RATES_HTML);
  for (const id of ["airport-caption", "pair-caption"]) assert.doesNotMatch(document.getElementById(id).textContent, /[—–;]|before|December|higher/, id);
  assert.deepEqual(outside, []);
});

if (failures) {
  console.error(`\n${failures} rates-ai-labels test(s) failed`);
  process.exit(1);
}
console.log("\nAll rates-ai-labels tests passed");
process.exit(0);
