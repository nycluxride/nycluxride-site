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
const { renderRates } = await import("../api/_rates-page.mjs");
const P = await import("../api/_prices.mjs");
const RATES_HTML = readFileSync(join(ROOT, "rates.html"), "utf8");
const DATES = ["2026-12-09", "2026-12-23", "2027-06-01"];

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

const render = (changes, date) => renderRates(TEMPLATE, P.tablesOf({ ...P.FACTORY_BOOK, ...changes }), date);
const squash = (text) => text.replace(/\s+/g, " ").trim();
const LD = 30;

function changedLines(before, after) {
  const a = before.split("\n");
  const b = after.split("\n");
  assert.equal(b.length, a.length, "the page keeps its shape");
  return b.map((line, i) => [i, line]).filter(([i, line]) => line !== a[i]);
}

function graphOf(html) {
  const { document } = new JSDOM(html).window;
  const nodes = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
    const data = JSON.parse(s.textContent);
    return data["@graph"] || [data];
  });
  return { document, nodes, text: squash(document.body.textContent) };
}

function offersOf(nodes) {
  const out = [];
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(walk);
    if (value["@type"] === "Offer") out.push(value);
    Object.values(value).forEach(walk);
  };
  walk(nodes);
  return out;
}

function answersOf(nodes) {
  return nodes.filter((n) => n["@type"] === "FAQPage").flatMap((n) => n.mainEntity.map((q) => squash(q.acceptedAnswer.text.replace(/<[^>]+>/g, ""))));
}

const CASES = [
  { key: "extra.stop", value: 2500, shows: ["Each stop adds $25,", "<dd>$25 per stop"], gone: ["Each stop adds $20,", "<dd>$20 per stop"], lines: [587, 611] },
  { key: "extra.meet", value: 3000, shows: ["with a name sign, $30, or $80 in a Sprinter"], gone: ["with a name sign, $25, or $80 in a Sprinter"], lines: [LD, 604], offer: ["Meet and greet", (o) => o.priceSpecification.minPrice === "30" && o.priceSpecification.maxPrice === "80" && o.description.includes("$30, or $80 in a Sprinter")] },
  { key: "extra.meet-sprinter", value: 9000, shows: ["with a name sign, $25, or $90 in a Sprinter"], lines: [LD, 604], offer: ["Meet and greet", (o) => o.priceSpecification.minPrice === "25" && o.priceSpecification.maxPrice === "90" && o.description.includes("$25, or $90 in a Sprinter")] },
  { key: "extra.seat", value: 2500, shows: ["booster seats</a> are $25 per seat"], lines: [LD, 612], offer: ["Child seat", (o) => o.price === "25" && o.priceSpecification.price === "25"] },
  { key: "extra.dog-small", value: 2200, shows: ["$22 per small dog and $45 per large dog"], lines: [LD, 613], offer: ["Small dog", (o) => o.price === "22" && o.priceSpecification.price === "22"] },
  { key: "extra.dog-large", value: 5000, shows: ["$20 per small dog and $50 per large dog"], lines: [LD, 613], offer: ["Large dog", (o) => o.price === "50" && o.priceSpecification.price === "50"] },
  { key: "route.hudson.sedan", value: 20000, shows: ['<td class="num">$200.00</td>'], lines: [LD, 519] },
  { key: "pair.ewr-jfk.premium", value: 27000, shows: ['<td class="num">$270</td>'], lines: [LD, 549] },
  { key: "pair.ewr-jfk.sprinter-limo-10", value: 80000, shows: ['<td class="num">$443 <small class="unit">to</small> $800</td>'], lines: [LD, 569] },
  { key: "long.electric", value: 60000, lines: [] },
  { key: "trip.sedan", value: 50000, lines: [] },
  { key: "route.boston.sedan", value: 70000, lines: [] },
  { key: "rule.hamptons", value: 120000, lines: [] },
  { key: "rule.hamptons-long", value: 130000, lines: [] },
];

await test("with the factory book the render is rates.html byte for byte on Dec 9, Dec 23 and 2027-06-01, with no call outside", async () => {
  for (const date of DATES) assert.equal(await render({}, date), RATES_HTML, date);
  assert.deepEqual(outside, []);
});

await test("each extra, route, pair and distance key changes only its own words and offers on /rates, and a key /rates never states changes nothing", async () => {
  const base = await render({}, DATES[0]);
  for (const item of CASES) {
    const html = await render({ [item.key]: item.value }, DATES[0]);
    const lines = changedLines(base, html);
    assert.deepEqual(lines.map(([i]) => i), item.lines, item.key);
    for (const text of item.shows || []) assert.ok(html.includes(text), `${item.key} shows ${text}`);
    for (const text of item.gone || []) assert.ok(!html.includes(text), `${item.key} no longer shows ${text}`);
    if (item.offer) {
      const [name, ok] = item.offer;
      const found = offersOf(graphOf(html).nodes).filter((o) => o.name === name || (o.itemOffered && o.itemOffered.name === name));
      assert.ok(found.length > 0 && found.every(ok), `${item.key} offer ${name} ${JSON.stringify(found).slice(0, 300)}`);
    }
  }
});

await test("each of the 13 VIP First Class SUV keys changes only its own cell, Westchester or Morristown price, hourly, waiting, route or Newark and JFK row on /rates, and its offer, and its trips by distance and its Westfield and Boston routes change nothing there", async () => {
  const base = await render({}, DATES[0]);
  const baseOffers = offersOf(graphOf(base).nodes);
  const VIP = [
    { key: "nyc.vip.jfk", value: 36000, shows: ['<td class="num" data-label="JFK">$360.00</td>'], lines: [LD, 214], offer: ["Airport transfer, JFK, VIP First Class SUV", "360"] },
    { key: "nyc.vip.lga", value: 34000, shows: ['<td class="num" data-label="LaGuardia">$340.00</td>'], lines: [LD, 217], offer: ["Airport transfer, LaGuardia, VIP First Class SUV", "340"] },
    { key: "nyc.vip.ewr", value: 37500, shows: ['<td class="num" data-label="Newark">$375.00</td>'], lines: [LD, 215], offer: ["Airport transfer, Newark, VIP First Class SUV", "375"] },
    { key: "nyc.vip.teb", value: 39900, shows: ['<td class="num" data-label="Teterboro">$399.00</td>'], lines: [LD, 216], offer: ["Airport transfer, Teterboro, VIP First Class SUV", "399"] },
    { key: "nyc.vip.hpn", value: 30000, shows: ['<tr id="hpn-vip" data-seats="6">\n<th scope="row">VIP First Class SUV<span class="fits-yes">Fits your group</span><span class="fits-no">Seats 6</span></th>\n<td class="num">$300</td>\n</tr>'], lines: [LD, 276], offer: ["Airport transfer, Westchester, VIP First Class SUV", "300"] },
    { key: "hour.vip", value: 16000, shows: ['<td class="num" role="cell" data-label="Per hour">$160</td>', '<td class="num" role="cell" data-label="Three hours">$480<a class="lnk lnk--row" href="/book?trip-type=hour&amp;hours=3&amp;class=vip">'], lines: [LD, 400, 401], offer: ["Hourly and as directed, VIP First Class SUV", "160"] },
    { key: "wait.vip", value: 200, shows: ['<tr id="waiting-vip"><th scope="row">VIP First Class SUV</th><td class="num">$2.00</td></tr>'], lines: [643] },
    { key: "nyc.vip.mmu", value: 45000, shows: ['Hoboken, Jersey City or Bayonne, one way: <span class="nowrap">VIP First Class SUV</span> $450, with tolls'], lines: [LD, 298], offer: ["Airport transfer, Morristown, VIP First Class SUV", "450"] },
    { key: "pair.ewr-jfk.vip", value: 48000, shows: ['<td class="num">$480</td>'], lines: [LD, 553], offer: ["Fixed-price route, Newark Airport (EWR) to JFK, either direction, VIP First Class SUV", "480"] },
    { key: "route.hudson.vip", value: 42000, shows: ['<td class="num">$420.00</td>'], lines: [LD, 511], most: ["Fixed-price route, JFK, LaGuardia, Queens or Brooklyn and Jersey City, Hoboken, Bayonne, North Bergen or Union City, VIP First Class SUV", "420"] },
    { key: "trip.vip", value: 100000, lines: [] },
    { key: "route.westfield.vip", value: 50000, lines: [] },
    { key: "route.boston.vip", value: 160000, lines: [] },
  ];
  for (const item of VIP) {
    const html = await render({ [item.key]: item.value }, DATES[0]);
    assert.deepEqual(changedLines(base, html).map(([i]) => i), item.lines, item.key);
    for (const text of item.shows || []) assert.ok(html.includes(text), `${item.key} shows ${text}`);
    const changed = offersOf(graphOf(html).nodes).filter((o, i) => JSON.stringify(o) !== JSON.stringify(baseOffers[i]));
    assert.deepEqual(changed.map((o) => [o.name, o.price, o.priceSpecification.price, o.priceSpecification.maxPrice]), item.offer ? [[item.offer[0], item.offer[1], item.offer[1], undefined]] : item.most ? [[item.most[0], undefined, undefined, item.most[1]]] : [], item.key);
  }
});

await test("the shortest bookings change the lede, the hourly lines, the column heads, the cost of the minimum, the booking links and both FAQ answers, and the JSON-LD minimum", async () => {
  const base = await render({}, DATES[1]);
  const cars = await render({ "hours.car": 4 }, DATES[1]);
  for (const text of ["Hourly minimums start at 4 hours", 'with a <span class="nowrap">4-hour</span> minimum. Sprinters have a <span class="nowrap">4-hour</span> minimum', '<th scope="col" role="columnheader">Four hours</th>', "For example, four hours of Executive Sedan is $340, or $380.80 with the service fee.", "Four hours, or four in a Sprinter.", 'href="/book?trip-type=hour&amp;hours=4&amp;class=sedan"']) assert.ok(cars.includes(text), text);
  assert.ok(!cars.includes("hours=3&amp;class="), "no booking link asks for 3 hours");
  assert.ok(changedLines(base, cars).length > 5);
  const vans = await render({ "hours.sprinter": 5 }, DATES[1]);
  for (const text of ['Every Sprinter has a <span class="nowrap">5-hour</span> minimum', '<th scope="col" role="columnheader">Five hours</th>', "Three hours, or five in a Sprinter.", "or 5 hours in a Sprinter", 'href="/book?trip-type=hour&amp;hours=5&amp;class=sprinter&amp;sprinter=sprinter-executive"']) assert.ok(vans.includes(text), text);
  assert.ok(vans.includes("Book a Sprinter at least <span class=\"nowrap\">3 hours</span> ahead"), "the lead time is not a price and stays");
  for (const [html, car, van] of [[cars, 4, 4], [vans, 3, 5]]) {
    const offers = offersOf(graphOf(html).nodes).filter((o) => /^Hourly and as directed/.test(o.name || ""));
    assert.ok(offers.length >= 6);
    for (const o of offers) assert.equal(o.priceSpecification.eligibleQuantity.minValue, /Sprinter/.test(o.name) ? van : car, o.name);
  }
});

await test("the service fee changes every fee sentence and the hourly figures, and the airport table keeps its totals", async () => {
  const base = await render({}, DATES[2]);
  const html = await render({ "rule.fee": 1300 }, DATES[2]);
  assert.ok(!/12% service fee|<dd>12% of the fare/.test(html));
  for (const text of ["the 13% service fee", "A 13% service fee is added at booking", "<dd>13% of the fare", "or $288.15 with the service fee"]) assert.ok(html.includes(text), text);
  const { document: was } = new JSDOM(base).window;
  const { document: now } = new JSDOM(html).window;
  assert.equal(now.querySelector("#airport-rates").textContent.replace(/13%/g, "12%"), was.querySelector("#airport-rates").textContent);
  assert.equal(now.querySelector("#sprinter-airport").textContent, was.querySelector("#sprinter-airport").textContent);
});

await test("for books that change every new key at once, on each date, every FAQ answer in the JSON-LD is on the page word for word and every priced offer names a price shown on the page", async () => {
  const books = [
    Object.fromEntries(P.KEYS.map((k) => [k.key, k.min])),
    Object.fromEntries(P.KEYS.map((k) => [k.key, k.max])),
    { ...P.FACTORY_BOOK, "extra.seat": 2500, "extra.dog-small": 2200, "extra.dog-large": 5000, "extra.stop": 2500, "extra.meet": 3000, "extra.meet-sprinter": 9000, "hours.car": 4, "hours.sprinter": 5, "rule.fee": 1350, "route.hudson.suv": 23000, "pair.ewr-jfk.electric": 30000 },
  ];
  for (const book of books) {
    assert.deepEqual(P.checkBook(book), []);
    for (const date of DATES) {
      const { nodes, text } = graphOf(await renderRates(TEMPLATE, P.tablesOf(book), date));
      for (const answer of answersOf(nodes)) assert.ok(text.includes(answer), `${date} answer: ${answer.slice(0, 120)}`);
      const shown = new Set([...text.matchAll(/\$[\d,]+(?:\.\d\d)?/g)].map((m) => Number(m[0].replace(/[$,]/g, ""))));
      for (const offer of offersOf(nodes)) {
        const spec = offer.priceSpecification || {};
        for (const price of [offer.price, spec.price, spec.minPrice, spec.maxPrice].filter((p) => p !== undefined)) assert.ok(shown.has(Number(price)), `${date} ${offer.name} ${price}`);
      }
    }
  }
  assert.deepEqual(outside, []);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll rates page price book tests passed");
