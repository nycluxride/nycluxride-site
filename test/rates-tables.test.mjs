import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CLASSES, VEHICLES, AIRPORT_TOTALS } from "../api/_rates.mjs";
import * as P from "../api/_prices.mjs";
import { renderRates, rateModel, money } from "../api/_rates-page.mjs";
import { TEMPLATE } from "../api/_rates-template.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const RATES_HTML = readFileSync(join(ROOT, "rates.html"), "utf8");
const LUX = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((n) => /^lux\..+\.css$/.test(n))), "utf8");
const DATE = "2027-01-15";
const squash = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const parse = (html) => new JSDOM(html).window.document;
const render = (changes) => renderRates(TEMPLATE, P.tablesOf({ ...P.FACTORY_BOOK, ...changes }), DATE);
const NAMES = ["JFK", "Newark", "Teterboro", "LaGuardia"];
const KEYS = ["jfk", "ewr", "teb", "lga"];
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const CARS = Object.keys(CLASSES).filter((key) => key !== "sprinter");
const an = (name) => (/^[AEIOU]/.test(name) ? "an" : "a");
const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const label = (hours) => `${words[hours][0].toUpperCase()}${words[hours].slice(1)} hours`;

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

const lede = (doc) => squash(doc.querySelector("main .lede").textContent);
const LEDE = (low, hours = 3) => `Airport rides from ${low}, with tolls and fees included. Trips show their total before you pay. Hourly minimums start at ${hours} hours. There's no meter and no surge pricing.`;
const figures = (doc) => ({
  title: /^Car Service Rates and Airport Cost from (\$[\d,.]+) \| NYC LUX RIDE$/.exec(doc.title)?.[1],
  og: /^Car Service Rates and Airport Cost from (\$[\d,.]+) \| NYC LUX RIDE$/.exec(doc.querySelector('meta[property="og:title"]').content)?.[1],
  description: /^Airport car service to or from Times Square from (\$[\d,]+(?:\.\d\d)?) for /.exec(doc.querySelector('meta[name="description"]').content)?.[1],
  lede: /^Airport rides from (\$[\d,]+(?:\.\d\d)?), with tolls and fees included\. /.exec(lede(doc))?.[1],
});

await test("the lede starts with the lowest airport price, the same figure as the title and the description, with the factory book, with a lowest price in cents and with a lowest price of its own in each group, and the rest of the lede stays", async () => {
  const cases = [[{}, "$143", 3], [{ "air.sedan.lga": 14250 }, "$142.50", 3], [{ "air.sedan.lga": 9005, "hours.car": 4 }, "$90.05", 4], [{ "nyc.electric.teb": 12000 }, "$120", 3], [{ "air.first.ewr": 13199 }, "$131.99", 3], [Object.fromEntries(P.KEYS.filter((k) => k.group === "air" || /^nyc\.electric\./.test(k.key)).map((k) => [k.key, 100000])), null, 3]];
  for (const [changes, want, hours] of cases) {
    const doc = parse(await render(changes));
    const got = figures(doc);
    const model = await rateModel(P.tablesOf({ ...P.FACTORY_BOOK, ...changes }), DATE);
    const low = money(Math.min(...KEYS.flatMap((a) => [...["suv", "premium", "first", "sedan"].map((cls) => model.air[cls][a]), model.nyc.electric[a], ...SPRINTERS.map((key) => model.nyc[key][a])])));
    if (want) assert.equal(low, want);
    assert.deepEqual(got, { title: low, og: low, description: low, lede: low });
    assert.equal(lede(doc), LEDE(low, hours));
  }
  assert.equal(lede(parse(RATES_HTML)), LEDE("$143"));
});

function sprinterTable(doc, total) {
  const table = doc.getElementById("sprinter-airport");
  assert.deepEqual([...table.classList], ["rate-table"]);
  assert.deepEqual([...table.querySelectorAll("thead th")].map((th) => [th.getAttribute("scope"), th.id, squash(th.textContent)]), ["Sprinter", ...NAMES].map((name) => ["col", "", name]));
  const rows = [...table.querySelectorAll("tbody tr")];
  assert.deepEqual(rows.map((tr) => tr.id), SPRINTERS.map((key) => key.replace("sprinter-", "sprinter-airport-")));
  for (const [i, key] of SPRINTERS.entries()) {
    const { name, seats } = VEHICLES[key];
    assert.deepEqual([...rows[i].children].map((cell) => cell.tagName), ["TH", "TD", "TD", "TD", "TD"], key);
    assert.equal(rows[i].firstElementChild.outerHTML, `<th scope="row">${name}<span class="fits-yes">Fits your group</span><span class="fits-no">Seats ${seats}</span><a class="lnk lnk--row" href="/book?class=sprinter&amp;sprinter=${key}">Book<span class="sr-only"> ${an(name)} ${name}</span></a></th>`);
    assert.deepEqual([...rows[i].querySelectorAll("td")].map((td) => td.outerHTML), NAMES.map((airport, n) => `<td class="num" data-label="${airport}">${total(key, KEYS[n])}</td>`), key);
  }
  assert.deepEqual([...table.querySelectorAll("tfoot td")].map((td) => [td.getAttribute("colspan"), squash(td.textContent)]), [["5", "One-way totals in either direction, with tolls, airport fees and the service fee included."]]);
}

await test("the Sprinter airport table has a column for each airport like the class table, every price names its airport, and Book sits in the row header", async () => {
  sprinterTable(parse(RATES_HTML), (key, airport) => money(AIRPORT_TOTALS[key][airport]));
  const moved = { "nyc.sprinter-limo-10.teb": 61050, "nyc.sprinter-white-limo.lga": 70714, "nyc.sprinter-luxury-jet.jfk": 57600 };
  const model = await rateModel(P.tablesOf({ ...P.FACTORY_BOOK, ...moved }), DATE);
  sprinterTable(parse(await render(moved)), (key, airport) => money(model.nyc[key][airport]));
  assert.deepEqual([model.nyc["sprinter-limo-10"].teb, model.nyc["sprinter-white-limo"].lga, model.nyc["sprinter-luxury-jet"].jfk], [61050, 70714, 57600]);
});

const hourly = (doc) => [...doc.querySelectorAll("#hourly table")].map((table) => ({
  heads: [...table.querySelectorAll("thead th")].slice(1).map((th) => squash(th.textContent)),
  labels: [...table.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.dataset.label)),
  roles: [...table.querySelectorAll("tbody td")].every((td) => td.getAttribute("role") === "cell"),
}));

for (const [car, sprinter] of [[3, 4], [4, 5], [4, 3], [3, 3], [5, 5], [8, 3]]) {
  await test(`with minimums of ${car} hours for cars and ${sprinter} for Sprinters every hourly cell names its own column, ${label(car)} on the ${CARS.length} car rows and ${label(sprinter)} on the ${SPRINTERS.length} Sprinter rows, the same words as the column heads`, async () => {
    const doc = parse(await render({ "hours.car": car, "hours.sprinter": sprinter }));
    const want = (hours, count) => ({ heads: ["Seats", "Per hour", label(hours)], labels: Array(count).fill(["Seats", "Per hour", label(hours)]), roles: true });
    assert.deepEqual(hourly(doc), [want(car, CARS.length), want(sprinter, SPRINTERS.length)]);
    if (car === 3 && sprinter === 4) assert.deepEqual(hourly(parse(RATES_HTML)), hourly(doc));
  });
}

await test("lux.css gives the Sprinter airport table the class table's columns and phone grid, names each price and hourly cell above it under 600 px, hides the head rows there and no longer stacks the old text table", () => {
  const both = ":is(#airport-rates,#sprinter-airport)";
  for (const rule of [
    `${both} tr>:nth-child(n+2){text-align:end;font-variant-numeric:tabular-nums}`,
    `@media (max-width:519px){${both} :is(thead,tbody) tr{display:grid;grid-template-columns:repeat(auto-fit,minmax(max(4.2em,25%),1fr));padding:0 12px;border-block-end:1px solid var(--line)}${both} :is(thead,tbody) tr>*{padding-inline:0 12px;border-block-end:0}${both} thead th:first-child,${both} tbody th[scope=row]{grid-column:1/-1;position:static}${both} :is(td,thead th:not(:first-child)){text-align:start}${both} tbody tr{padding-block:4px 12px}${both} td.num{white-space:normal;font-size:clamp(14px,4.2vw,18px);letter-spacing:0}}`,
    `@media (min-width:520px){${both} th[scope=row]{inline-size:36%}}`,
    `@media (max-width:599px){:is(#airport-rates,#sprinter-airport,#hourly .rate-table) thead tr:last-child{display:none}${both} td.num::before,#hourly .rate-table td[data-label]::before{content:attr(data-label);display:block;font:500 var(--type-caption) var(--font-sans);color:var(--muted)}}`,
  ]) assert.equal(LUX.split(rule).length - 1, 1, rule.slice(0, 90));
  assert.ok(!LUX.includes("@media (max-width:319px){#sprinter-airport"));
  assert.deepEqual((LUX.match(/#(?:airport-rates|sprinter-airport)\b/g) || []).length, 22);
});

console.log(failures ? `\n${failures} rates tables assertion(s) failed` : "\nAll rates tables tests passed");
process.exitCode = failures ? 1 : 0;
