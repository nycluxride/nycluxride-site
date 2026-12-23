import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { JSDOM } from "jsdom";
import { getTransformedRoutes } from "@vercel/routing-utils";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const BASE = "http://127.0.0.1:54397";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ratesRatesRatesRates01", SUPABASE_SECRET_KEY: "sb_secret_testratesRatesRatesRates01" };
Object.assign(process.env, { GOOGLE_MAPS_SERVER_KEY: "maps-key-that-is-not-real", ...SUPABASE });
delete process.env.GOOGLE_MOCK;
delete process.env.PRICES_LIVE;

const realNow = Date.now;
let shift = 0;
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + shift);
  }
  static now() {
    return RealDate.now() + shift;
  }
};
const db = { mode: "ok", version: 0, book: null, calls: 0 };
const outside = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) {
    db.calls += 1;
    if (db.mode === "down") return new Response('{"message":"down"}', { status: 503 });
    return Response.json({ version: db.version, book: db.book });
  }
  outside.push(u);
  throw new Error(`no network in this test: ${u}`);
};

const { TEMPLATE } = await import("../api/_rates-template.mjs");
const { GET, HEAD } = await import("../api/rates-page.mjs");
const { renderRates, rateModel, llmsBlock, money, money2 } = await import("../api/_rates-page.mjs");
const { FACTORY } = await import("../api/_book.mjs");
const P = await import("../api/_prices.mjs");
const R = await import("../api/_rates.mjs");
const { templateModule } = await import("../scripts/rates-template.mjs");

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

const RATES_HTML = readFileSync(join(ROOT, "rates.html"), "utf8");
const DATES = ["2026-12-09", "2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"];
const DAY = 86400000;
const nyDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const goTo = (date) => {
  shift = 0;
  shift = Date.parse(`${date}T17:00:00Z`) - RealDate.now();
};
const page = async (path = "/rates") => {
  const res = await GET(new Request(`http://127.0.0.1:4173${path}`));
  return { res, body: await res.text() };
};
const factory = () => P.factoryBook();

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
  const book = {};
  for (const spec of P.KEYS) {
    if (spec.nullable && rand() < 0.35) book[spec.key] = null;
    else book[spec.key] = spec.min + Math.floor(rand() * (spec.max - spec.min + 1));
  }
  return book;
}

const air = P.KEYS.filter((k) => k.group === "air");
const EDGE = {
  "every cell Automatic": { ...factory(), ...Object.fromEntries(air.map((k) => [k.key, null])), "hour.first": null },
  "every cell a number": { ...factory(), ...Object.fromEntries(air.map((k) => [k.key, k.reference])), "hour.first": 16071 },
  "every value at its lower bound": Object.fromEntries(P.KEYS.map((k) => [k.key, k.min])),
  "every value at its upper bound": Object.fromEntries(P.KEYS.map((k) => [k.key, k.max])),
  "every cell at its upper bound": { ...factory(), ...Object.fromEntries(air.map((k) => [k.key, k.max])) },
  "every hourly rate at its lower bound": { ...factory(), ...Object.fromEntries(P.KEYS.filter((k) => k.group === "hour").map((k) => [k.key, k.min])) },
};

const CLASSES = ["suv", "premium", "first", "sedan"];
const COLUMNS = ["jfk", "ewr", "teb", "lga"];
const AIRPORT = { jfk: "JFK", ewr: "Newark", teb: "Teterboro", lga: "LaGuardia" };
const PLACE = { jfk: "JFK Airport", ewr: "Newark Airport (EWR)", teb: "Teterboro Airport", lga: "LaGuardia Airport" };
const CLASS_NAMES = { suv: "Business SUV", premium: "Business Premium SUV", first: "First Class", sedan: "Executive Sedan" };
const VIP = "VIP First Class SUV";
const VIP_FOOT = "The VIP First Class SUV has one flat price anywhere in New York City, Hoboken, Jersey City and Bayonne.";
const VIP_AREA = "any address in New York City, Hoboken, Jersey City or Bayonne";
const HUDSON = "Fixed-price route, JFK, LaGuardia, Queens or Brooklyn and Jersey City, Hoboken, Bayonne, North Bergen or Union City";
const NEWARK_JFK = "Fixed-price route, Newark Airport (EWR) to JFK, either direction";
const SPRINTERS = { "luxury-jet": "sprinter-luxury-jet", "limo-10": "sprinter-limo-10", presidential: "sprinter-presidential", executive: "sprinter-executive", limo: "sprinter-limo", "white-limo": "sprinter-white-limo" };
const plain = (cents) => String(cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
const squash = (text) => text.replace(/\s+/g, " ").trim();

const HPN_ROWS = [["suv", "Business SUV", 6], ["premium", "Business Premium SUV", 6], ["vip", VIP, 6], ["first", "First Class", 3], ["sedan", "Executive Sedan", 3], ["electric", "Electric Class", 3]];
const HPN_SMALL = { manhattan: "From any Manhattan address", square: "From Times Square" };
const hpnHtml = (prices, from = {}) => `<div class="table-scroll" role="region" tabindex="0" aria-labelledby="hpn-caption">
<table class="rate-table" id="airport-hpn">
<caption id="hpn-caption">Westchester (HPN) to or from any address in <span class="nowrap">New York City</span>, one way.</caption>
<thead>
<tr>
<th scope="col">Class</th>
<th scope="col">Price</th>
</tr>
</thead>
<tbody>
${HPN_ROWS.map(([cls, name, seats]) => `<tr id="hpn-${cls}" data-seats="${seats}">
<th scope="row">${name}<span class="fits-yes">Fits your group</span><span class="fits-no">Seats ${seats}</span>${from[cls] ? `<small>${HPN_SMALL[from[cls]]}</small>` : ""}</th>
<td class="num">${prices[cls]}</td>
</tr>
`).join("")}</tbody>
<tfoot>
<tr>
<td colspan="2">Tolls, airport fees and the service fee included. Sprinters show their total before you pay.</td>
</tr>
</tfoot>
</table>
</div>
`;
const HPN_FACTORY = { suv: "$290", premium: "$325", vip: "$400", first: "$420", sedan: "$250", electric: "$350" };

function readPage(html) {
  const { document } = new JSDOM(html).window;
  const graph = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((n) => JSON.parse(n.textContent)["@graph"]);
  const body = document.body.cloneNode(true);
  for (const n of body.querySelectorAll("script, style")) n.remove();
  return { document, graph, text: squash(body.textContent) };
}

async function checkPage(table, date, label) {
  await new Promise((resolve) => setImmediate(resolve));
  const model = await rateModel(table, date);
  const html = await renderRates(TEMPLATE, table, date);
  const { document, graph, text } = readPage(html);
  const cells = (id) => [...document.querySelectorAll(`#${id} td.num`)].map((td) => td.firstChild.nodeValue);
  for (const cls of CLASSES) assert.deepEqual(cells(`airport-${cls}`), COLUMNS.map((ap) => money2(model.air[cls][ap])), `${label} ${cls}`);
  assert.deepEqual(cells("airport-electric"), COLUMNS.map((ap) => money2(model.nyc.electric[ap])), `${label} electric`);
  assert.deepEqual(cells("airport-vip"), COLUMNS.map((ap) => money2(model.nyc.vip[ap])), `${label} vip`);
  assert.deepEqual(cells("airport-sprinter"), COLUMNS.map((ap) => money2(Math.min(...Object.values(SPRINTERS).map((key) => model.nyc[key][ap])))), `${label} sprinter row`);
  const trips = Object.fromEntries(await Promise.all(COLUMNS.map(async (ap) => [ap, await P.timesSquare(table, date)])));
  for (const cls of CLASSES) for (const ap of COLUMNS) assert.equal(model.air[cls][ap], trips[ap].air[cls][ap], `${label} ${cls} ${ap}`);
  for (const [id, key] of Object.entries(SPRINTERS)) {
    const shown = [...document.querySelectorAll(`#sprinter-airport-${id} td`)].map((td) => `${td.dataset.label} ${squash(td.textContent)}`);
    assert.deepEqual(shown, COLUMNS.map((ap) => `${AIRPORT[ap]} ${money(model.nyc[key][ap])}`), `${label} ${id}`);
  }
  for (const [id, key] of [["business-premium-suv", "premium"], ["vip-first-class-suv", "vip"], ["first-class", "first"], ["executive-sedan", "sedan"], ["electric-class", "electric"], ...Object.entries(SPRINTERS).map(([id, key]) => [`hourly-${id}`, key])]) {
    const tds = [...document.querySelectorAll(`#${id} td.num`)].map((td) => td.firstChild.nodeValue);
    assert.deepEqual(tds, [money(model.hour[key].rate), money(model.hour[key].fare)], `${label} ${id}`);
  }
  const offers = graph.find((n) => n["@type"] === "OfferCatalog").itemListElement;
  const offer = (name) => offers.find((o) => o.name === name);
  for (const cls of CLASSES) for (const ap of COLUMNS) {
    const o = offer(`Airport transfer, ${AIRPORT[ap]}, ${CLASS_NAMES[cls]}`);
    assert.deepEqual([o.price, o.priceSpecification.price], [plain(model.air[cls][ap]), plain(model.air[cls][ap])], `${label} offer ${cls} ${ap}`);
    assert.equal(o.description, `${PLACE[ap]} to or from ${model.flat(cls, ap) ? "any Manhattan address" : "Times Square in Manhattan"}, one way, with tolls, airport fees and the service fee included.`, `${label} offer ${cls} ${ap}`);
  }
  const answer = (name) => graph.find((n) => n["@type"] === "FAQPage").mainEntity.find((q) => q.name === name).acceptedAnswer.text;
  for (const name of ["How much does a car service to the airport cost?", "How much is a car from Manhattan to JFK?", "How much is a car to LaGuardia?", "How much is a car service by the hour in NYC?"]) assert.ok(answer(name).startsWith("It's $"), `${label} ${name}`);
  assert.ok(answer("How much is a car from Manhattan to JFK?").endsWith(" A tip is optional and 100% goes to your chauffeur."), label);
  for (const [name, ap] of [["How much is a car from Manhattan to JFK?", "jfk"], ["How much is a car to LaGuardia?", "lga"]]) for (const cls of CLASSES) assert.ok(answer(name).includes(money(model.air[cls][ap])), `${label} ${cls} ${ap} answer`);
  for (const ap of COLUMNS) assert.equal(offer(`Airport transfer, ${AIRPORT[ap]}, Electric Class`).price, plain(model.nyc.electric[ap]));
  for (const ap of COLUMNS) {
    const o = offer(`Airport transfer, ${AIRPORT[ap]}, ${VIP}`);
    assert.deepEqual([o.price, o.priceSpecification.price, o.url, o.description], [plain(model.nyc.vip[ap]), plain(model.nyc.vip[ap]), "https://www.nycluxride.com/rates#airport-vip", `${PLACE[ap]} to or from ${VIP_AREA}, one way, with tolls, airport fees and the service fee included.`], `${label} offer vip ${ap}`);
  }
  const from = {};
  for (const cls of CLASSES) {
    const o = offer(`Airport transfer, Westchester, ${CLASS_NAMES[cls]}`);
    const anywhere = model.flat(cls, "hpn") && Object.values((table.ZONE_FLATS[cls] || {}).hpn || {}).every((cents) => cents === model.air[cls].hpn);
    assert.deepEqual([o.price, o.priceSpecification.price, o.description], [plain(model.air[cls].hpn), plain(model.air[cls].hpn), `Westchester Airport (HPN) to or from ${anywhere ? "any New York City address, Manhattan included" : model.flat(cls, "hpn") ? "any Manhattan address" : "Times Square in Manhattan"}, one way, with tolls, airport fees and the service fee included.`], `${label} Westchester offer ${cls}`);
    if (!anywhere) from[cls] = model.flat(cls, "hpn") ? "manhattan" : "square";
  }
  const westchester = hpnHtml({ ...Object.fromEntries(CLASSES.map((cls) => [cls, money(model.air[cls].hpn)])), vip: money(model.nyc.vip.hpn), electric: money(model.nyc.electric.hpn) }, from);
  assert.equal(html.slice(html.indexOf('<div class="table-scroll" role="region" tabindex="0" aria-labelledby="hpn-caption">'), html.indexOf('<p class="prose" id="airport-mmu">')), westchester, `${label} Westchester table, right before the Morristown line`);
  assert.deepEqual([document.querySelectorAll("#airport-hpn, #hpn-caption").length, text.split("Westchester (HPN)").length - 1], [2, 1], `${label} one Westchester table and no line beside it`);
  assert.equal(offer("Airport transfer, Westchester, Electric Class").price, plain(model.nyc.electric.hpn));
  const vipHpn = offer(`Airport transfer, Westchester, ${VIP}`);
  assert.deepEqual([vipHpn.price, vipHpn.priceSpecification.price, vipHpn.url, vipHpn.description], [plain(model.nyc.vip.hpn), plain(model.nyc.vip.hpn), "https://www.nycluxride.com/rates#airport-hpn", `Westchester Airport (HPN) to or from ${VIP_AREA}, one way, with tolls, airport fees and the service fee included.`], `${label} Westchester offer vip`);
  assert.equal(squash(document.getElementById("airport-mmu").textContent), `Morristown (MMU) to or from ${VIP_AREA}, one way: ${VIP} ${money(model.nyc.vip.mmu)}, with tolls, airport fees and the service fee included. Other classes show their total before you pay.`, `${label} Morristown`);
  const vipMmu = offer(`Airport transfer, Morristown, ${VIP}`);
  assert.deepEqual([vipMmu.price, vipMmu.priceSpecification.price, vipMmu.url, vipMmu.description, vipMmu.areaServed], [plain(table.FIELD_TOTALS.vip.mmu), plain(table.FIELD_TOTALS.vip.mmu), "https://www.nycluxride.com/rates#airport-mmu", `Morristown Airport (MMU) to or from ${VIP_AREA}, one way, with tolls, airport fees and the service fee included.`, { "@type": "Airport", name: "Morristown Municipal Airport", iataCode: "MMU" }], `${label} Morristown offer`);
  assert.deepEqual([cells("route-vip"), cells("pair-vip")], [[money2(table.ROUTE_CAPS.hudson.totals.vip)], [money(table.AIRPORT_PAIRS["ewr-jfk"].vip)]], `${label} route and pair rows vip`);
  assert.deepEqual([offer(`${HUDSON}, ${VIP}`).priceSpecification.maxPrice, offer(`${NEWARK_JFK}, ${VIP}`).price, offer(`${NEWARK_JFK}, ${VIP}`).url], [plain(table.ROUTE_CAPS.hudson.totals.vip), plain(table.AIRPORT_PAIRS["ewr-jfk"].vip), "https://www.nycluxride.com/rates#pair-vip"], `${label} route and pair offers vip`);
  for (const key of Object.values(SPRINTERS)) {
    const spec = offer(`Airport transfer, ${R.VEHICLES[key].name}`).priceSpecification;
    const values = COLUMNS.map((ap) => model.nyc[key][ap]);
    assert.deepEqual([spec.minPrice, spec.maxPrice], [plain(Math.min(...values)), plain(Math.max(...values))]);
  }
  for (const [cls, key] of [["premium", "premium"], ["vip", "vip"], ["first", "first"], ["sedan", "sedan"], ["electric", "electric"]]) assert.equal(offer(`Hourly and as directed, ${R.CLASSES[cls].name}`).price, plain(model.hour[key].rate));
  const vipHour = offer(`Hourly and as directed, ${VIP}`);
  assert.deepEqual([vipHour.url, vipHour.priceSpecification.price, vipHour.priceSpecification.eligibleQuantity.minValue], ["https://www.nycluxride.com/rates#vip-first-class-suv", plain(model.hour.vip.rate), model.hours.car], `${label} hourly vip`);
  assert.equal(offers.length, 61, `${label} offers`);
  assert.equal(document.querySelector("#waiting-vip td").textContent, money2(table.WAIT.vip), `${label} waiting vip`);
  const faq = graph.find((n) => n["@type"] === "FAQPage");
  for (const q of faq.mainEntity) {
    const box = [...document.querySelectorAll("details.acc")].find((d) => squash(d.querySelector("summary").textContent) === q.name);
    assert.equal(squash(box.querySelector(".acc__body").textContent), q.acceptedAnswer.text, `${label} ${q.name}`);
    assert.ok(text.includes(q.acceptedAnswer.text), `${label} ${q.name} word for word`);
  }
  const lows = COLUMNS.map((ap) => [ap, Math.min(...CLASSES.map((cls) => model.air[cls][ap]), model.nyc.electric[ap], ...Object.values(SPRINTERS).map((key) => model.nyc[key][ap]))]);
  const low = Math.min(...lows.map(([, c]) => c));
  assert.equal(document.title, `Car Service Rates and Airport Cost from ${money(low)} | NYC LUX RIDE`);
  const description = document.querySelector('meta[name="description"]').getAttribute("content");
  for (const [ap, cents] of lows) assert.ok(description.includes(`${money(cents)} for ${AIRPORT[ap]}`), `${label} description ${ap}`);
  assert.equal(document.querySelector('meta[property="og:description"]').getAttribute("content"), description);
  assert.equal(document.querySelector('meta[property="og:title"]').getAttribute("content"), document.title);
  assert.equal(graph.find((n) => n["@type"] === "WebPage").description, description);
  const foot = squash(document.querySelector("#airport-rates tfoot td").textContent);
  const pairs = new Set();
  const CLS = "Business Premium SUV|Business SUV|First Class|Executive Sedan";
  const APS = "JFK|Newark|Teterboro|LaGuardia";
  for (const m of foot.matchAll(new RegExp(`((?:${CLS})(?:(?:, | and )(?:${CLS}))*) between Manhattan and ((?:${APS})(?:(?:, | or )(?:${APS}))*)`, "g"))) {
    for (const c of m[1].split(/, | and /)) for (const a of m[2].split(/, | or /)) pairs.add(`${c} ${a}`);
  }
  const expected = new Set(CLASSES.flatMap((cls) => COLUMNS.filter((ap) => model.flat(cls, ap)).map((ap) => `${CLASS_NAMES[cls]} ${AIRPORT[ap]}`)));
  assert.deepEqual([...pairs].sort(), [...expected].sort(), `${label} footer: ${foot}`);
  assert.ok(foot.endsWith(` New York City. ${VIP_FOOT}`), `${label} footer vip: ${foot}`);
  for (const cls of CLASSES) for (const ap of COLUMNS) assert.equal(model.flat(cls, ap), table.OWNER_FLATS[cls] ? Object.hasOwn(table.OWNER_FLATS[cls], ap) || (FACTORY === table && cls === "suv" && ap === "jfk") : false, `${label} flat ${cls} ${ap}`);
  const bad = /[—–;]/;
  assert.equal(bad.test(text), false, `${label} dash or semicolon: ${(bad.exec(text) || {}).index}`);
  assert.equal(bad.test(document.title + description), false);
  for (const o of offers) assert.equal(bad.test(`${o.name} ${o.description || ""}`), false);
  for (const q of faq.mainEntity) assert.equal(bad.test(q.acceptedAnswer.text), false);
  assert.doesNotMatch(`${html} ${text}`, /December|Dec 10|12-10|up to \$|up to the price|up to this price/, label);
  const first = await rateModel(table, DATES[0]);
  assert.deepEqual([model.air, model.nyc, model.hour], [first.air, first.nyc, first.hour], `${label} same as on ${DATES[0]}`);
  return { html, model, text, graph };
}

const prices = (text) => new Set([...text.matchAll(/\$\d{1,3}(?:,\d{3})*(?:\.\d\d)?(?!\d)/g)].map((m) => m[0].replace(/\.00$/, "")));

await test("G5: with the factory book the renderer returns rates.html byte for byte on every New York date, Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01 included, and the pricing day is the New York date", async () => {
  for (const date of ["2026-11-30", "2026-12-03", ...DATES, "2026-12-24", "2027-03-01"]) {
    assert.equal(await renderRates(TEMPLATE, FACTORY, date), RATES_HTML, date);
    assert.equal(await renderRates(TEMPLATE, P.tablesOf(factory()), date), RATES_HTML, `saved ${date}`);
  }
  assert.equal(P.pricingDay(new RealDate("2026-12-10T04:59:00Z")), "2026-12-09");
  assert.equal(P.pricingDay(new RealDate("2026-12-10T05:00:00Z")), "2026-12-10");
  assert.equal(Object.hasOwn(P, "BEFORE_PEAK"), false);
});

await test("G5: GET /rates through the function equals rates.html in S1 to S5 on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01, with no call outside the price book", async () => {
  for (const date of DATES) {
    goTo(date);
    assert.equal(nyDay(), date);
    delete process.env.PRICES_LIVE;
    assert.equal((await page()).body, RATES_HTML, `S1 ${date}`);
    process.env.PRICES_LIVE = "on";
    Object.assign(db, { mode: "ok", version: 0, book: null });
    shift += 31000;
    assert.equal((await page()).body, RATES_HTML, `S2 ${date}`);
    Object.assign(db, { version: 1, book: factory() });
    shift += 31000;
    assert.equal((await page()).body, RATES_HTML, `S3 ${date}`);
    process.env.DISCOUNT_CODES = "on";
    assert.equal((await page()).body, RATES_HTML, `S4 ${date}`);
    delete process.env.DISCOUNT_CODES;
    db.mode = "down";
    shift += 31000;
    const stale = await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"));
    assert.equal((await stale.json()).source, "stale");
    assert.equal((await page()).body, RATES_HTML, `S5 stale ${date}`);
    shift += 120000;
    assert.equal((await page()).body, RATES_HTML, `S5 stale later ${date}`);
    db.mode = "ok";
  }
  delete process.env.PRICES_LIVE;
  assert.deepEqual(outside, []);
});

await test("G5: a cold instance during an outage renders from the snapshot and then the defaults, and both equal rates.html", async () => {
  db.mode = "down";
  for (const [snapshot, source] of [[{ version: 4, book: factory() }, "snapshot"], [null, "defaults"]]) {
    const loader = P.priceLoader({ env: () => ({ PRICES_LIVE: "on", ...SUPABASE }), snapshot });
    const state = await loader.load();
    assert.equal(state.source, source);
    for (const date of DATES) assert.equal(await renderRates(TEMPLATE, state.tables, date), RATES_HTML, `${source} ${date}`);
  }
  db.mode = "ok";
});

await test("G5: the factory page lists the VIP First Class SUV third: airport-vip after airport-premium with 6 seats, its fit labels, its model, a Book link read as Book a VIP First Class SUV and four $350.00 cells, the table foot, the Westchester table in the order of the airport table with the VIP at $400 right before the Morristown line, the hourly row after business-premium-suv at $150 and $450, waiting-vip after waiting-premium at $1.80 with the range still $1.20 to $4.00, its route and Newark and JFK rows after the Business Premium SUV's, and its nine offers each after the Business Premium SUV offer of its kind and Morristown after Westchester, 61 in all", async () => {
  const { document, graph, text } = readPage(RATES_HTML);
  const row = document.getElementById("airport-vip");
  assert.equal(row.previousElementSibling.id, "airport-premium");
  assert.equal(row.dataset.seats, String(R.CLASSES.vip.seats));
  const th = row.querySelector("th");
  assert.deepEqual([th.firstChild.textContent, th.querySelector(".fits-yes").textContent, th.querySelector(".fits-no").textContent, th.querySelector("small").textContent], [VIP, "Fits your group", "Seats 6", R.VEHICLES.vip.model]);
  const book = th.querySelector("a.lnk--row");
  assert.deepEqual([book.getAttribute("href"), squash(book.textContent)], ["/book?class=vip", "Book a VIP First Class SUV"]);
  assert.deepEqual([...row.querySelectorAll("td.num")].map((td) => [td.dataset.label, td.textContent]), COLUMNS.map((ap) => [AIRPORT[ap], "$350.00"]));
  assert.ok(squash(document.querySelector("#airport-rates tfoot td").textContent).endsWith(`Electric Class and Luxury Sprinter have one flat price anywhere in New York City. ${VIP_FOOT}`));
  assert.equal(RATES_HTML.split(hpnHtml(HPN_FACTORY)).length - 1, 1, "the Westchester table");
  assert.deepEqual(HPN_ROWS.map(([cls]) => `airport-${cls}`), [...document.querySelectorAll("#airport-rates tbody tr")].map((tr) => tr.id).filter((id) => id !== "airport-sprinter"));
  assert.deepEqual(HPN_ROWS.map(([cls, name, seats]) => [name, seats]), HPN_ROWS.map(([cls]) => [R.CLASSES[cls].name, R.CLASSES[cls].seats]));
  assert.equal(squash(document.getElementById("airport-mmu").textContent), `Morristown (MMU) to or from ${VIP_AREA}, one way: VIP First Class SUV $400, with tolls, airport fees and the service fee included. Other classes show their total before you pay.`);
  assert.equal(document.getElementById("airport-hpn").closest(".table-scroll").nextElementSibling.id, "airport-mmu");
  assert.ok(document.getElementById("airport-hpn").closest(".table-scroll").parentElement.matches("#airport .stack"));
  for (const [id, before, small, price] of [["route-vip", "route-premium", null, "$396.00"], ["pair-vip", "pair-premium", "Newark Airport (EWR) to JFK, either direction", "$457"]]) {
    const added = document.getElementById(id);
    const head = added.querySelector("th");
    assert.deepEqual([added.previousElementSibling.id, added.dataset.seats, head.firstChild.textContent, head.querySelector(".fits-yes").textContent, head.querySelector(".fits-no").textContent, head.querySelector("small") && head.querySelector("small").textContent, added.querySelector("td.num").textContent], [before, "6", VIP, "Fits your group", "Seats 6", small, price], id);
  }
  assert.ok(!text.includes("We send a price for its other trips"));
  const hour = document.getElementById("vip-first-class-suv");
  assert.equal(hour.previousElementSibling.id, "business-premium-suv");
  assert.equal(hour.dataset.seats, "6");
  assert.deepEqual([hour.querySelector("th").firstChild.textContent, hour.querySelector("th small").textContent, ...[...hour.querySelectorAll("td")].map((td) => td.firstChild.nodeValue)], [VIP, R.VEHICLES.vip.model, "6", "$150", "$450"]);
  const link = hour.querySelector("a.lnk--row");
  assert.deepEqual([link.getAttribute("href"), squash(link.textContent)], ["/book?trip-type=hour&hours=3&class=vip", "Book by the hour, VIP First Class SUV"]);
  const wait = document.getElementById("waiting-vip");
  assert.deepEqual([wait.previousElementSibling.id, wait.querySelector("th").textContent, wait.querySelector("td").textContent], ["waiting-premium", VIP, "$1.80"]);
  assert.ok(text.includes("$1.20 to $4.00 a minute after the free waiting, by vehicle class"));
  const names = graph.find((n) => n["@type"] === "OfferCatalog").itemListElement.map((o) => o.name);
  assert.equal(names.length, 61);
  const after = (name) => names[names.indexOf(name) + 1];
  assert.deepEqual(["JFK", "Newark", "Teterboro", "LaGuardia"].map((place, i) => names[names.indexOf("Airport transfer, LaGuardia, Business Premium SUV") + 1 + i]), ["JFK", "Newark", "Teterboro", "LaGuardia"].map((place) => `Airport transfer, ${place}, ${VIP}`));
  assert.equal(after("Airport transfer, Westchester, Business Premium SUV"), `Airport transfer, Westchester, ${VIP}`);
  assert.equal(after("Hourly and as directed, Business Premium SUV"), `Hourly and as directed, ${VIP}`);
  assert.equal(after("Airport transfer, Westchester, Electric Class"), `Airport transfer, Morristown, ${VIP}`);
  for (const start of [HUDSON, NEWARK_JFK]) assert.equal(after(`${start}, Business Premium SUV`), `${start}, ${VIP}`);
  assert.equal(names.filter((name) => name.includes(VIP)).length, 9);
});

await test("R1: a VIP First Class SUV JFK price of $360 moves its JFK cell, its JFK offer and the JFK line of llms.txt together on every date, and nothing else on /rates or in llms.txt", async () => {
  const book = { ...factory(), "nyc.vip.jfk": 36000 };
  assert.deepEqual(P.checkBook(book), []);
  const table = P.tablesOf(book);
  const offersOf = (graph) => graph.find((n) => n["@type"] === "OfferCatalog").itemListElement;
  const before = offersOf(readPage(RATES_HTML).graph);
  const baseBlock = llmsBlock(await rateModel(FACTORY, DATES[0]));
  for (const date of DATES) {
    const { html, graph, model } = await checkPage(table, date, `vip jfk ${date}`);
    const was = RATES_HTML.split("\n");
    const now = html.split("\n");
    assert.equal(now.length, was.length, date);
    const changed = now.map((line, i) => [i, line]).filter(([i, line]) => line !== was[i]);
    assert.deepEqual(changed.map(([i, line]) => (line.startsWith("{") ? "json-ld" : `${was[i]} -> ${line}`)), ["json-ld", '<td class="num" data-label="JFK">$350.00</td> -> <td class="num" data-label="JFK">$360.00</td>'], date);
    assert.equal(now[changed[1][0] - 2], '<tr id="airport-vip" data-seats="6">', date);
    const after = offersOf(graph);
    const moved = after.filter((o, i) => JSON.stringify(o) !== JSON.stringify(before[i]));
    assert.deepEqual(moved.map((o) => [o.name, o.price, o.priceSpecification.price]), [[`Airport transfer, JFK, ${VIP}`, "360", "360"]], date);
    const block = llmsBlock(model);
    const lines = block.split("\n");
    const jfk = lines.findIndex((l) => l.startsWith("- JFK to or from Manhattan: "));
    assert.equal(lines[jfk], "- JFK to or from Manhattan: Executive Sedan $170, Business SUV $185, Business Premium SUV $228, Electric Class $250, First Class $310, VIP First Class SUV $360, Luxury Sprinter from $450.", date);
    assert.deepEqual(lines.filter((l, i) => i !== jfk), baseBlock.split("\n").filter((l, i) => i !== jfk), date);
  }
});

await test("R1: a new VIP First Class SUV price at Westchester and at Morristown, between Newark and JFK and on the Hudson County route each moves its own words, its own offer and, at the two airports, its own line of llms.txt, and nothing else on /rates or in llms.txt", async () => {
  const offersOf = (graph) => graph.find((n) => n["@type"] === "OfferCatalog").itemListElement;
  const before = offersOf(readPage(RATES_HTML).graph);
  const baseBlock = llmsBlock(await rateModel(FACTORY, DATES[0])).split("\n");
  for (const [key, cents, name, shown, line] of [
    ["nyc.vip.hpn", 41000, `Airport transfer, Westchester, ${VIP}`, ["price", "410"], "- Westchester (HPN) to or from Manhattan: Executive Sedan $250, Business SUV $290, Business Premium SUV $325, Electric Class $350, VIP First Class SUV $410, First Class $420."],
    ["nyc.vip.mmu", 45000, `Airport transfer, Morristown, ${VIP}`, ["price", "450"], "- Morristown (MMU) to or from Manhattan: VIP First Class SUV $450."],
    ["pair.ewr-jfk.vip", 48000, `${NEWARK_JFK}, ${VIP}`, ["price", "480"], ""],
    ["route.hudson.vip", 42050, `${HUDSON}, ${VIP}`, ["maxPrice", "420.50"], ""],
  ]) {
    const { html, graph, model } = await checkPage(P.tablesOf({ ...factory(), [key]: cents }), DATES[2], key);
    const was = RATES_HTML.split("\n");
    const changed = html.split("\n").filter((text, i) => text !== was[i]);
    assert.equal(changed.length, 2, `${key} ${changed.map((text) => text.slice(0, 120))}`);
    const moved = offersOf(graph).filter((o, i) => JSON.stringify(o) !== JSON.stringify(before[i]));
    assert.deepEqual(moved.map((o) => [o.name, o.priceSpecification[shown[0]]]), [[name, shown[1]]], key);
    const block = llmsBlock(model).split("\n");
    assert.deepEqual(block.filter((text, i) => text !== baseBlock[i]), line ? [line] : [], key);
  }
});

await test("R1: for the edge books on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01, every figure is the price from Times Square under that book and the same on every date, every offer equals its cell, every FAQ answer is on the page word for word, the head matches the tables, the footer names exactly the flat cells, nothing says December or up to, and the copy has no dash or semicolon", async () => {
  for (const [label, book] of Object.entries(EDGE)) {
    assert.deepEqual(P.checkBook(book), [], label);
    for (const date of DATES) await checkPage(P.tablesOf(book), date, `${label} ${date}`);
  }
  for (const date of DATES) await checkPage(FACTORY, date, `factory ${date}`);
});

await test("R1: the same holds for 200 random valid books, 40 on each of the five dates, and the renderer makes no Google call", async () => {
  for (let i = 0; i < 200; i++) {
    const book = randomBook(1000 + i);
    assert.deepEqual(P.checkBook(book), [], `book ${i}`);
    await checkPage(P.tablesOf(book), DATES[i % DATES.length], `book ${i}`);
  }
  assert.deepEqual(outside, []);
});

await test("R1: a lowered Newark Executive Sedan shows in the table, the offer, both FAQ answers, the title and the descriptions, the same on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01", async () => {
  const book = { ...factory(), "air.sedan.ewr": 13900 };
  const first = await checkPage(P.tablesOf(book), DATES[0], "lowered");
  for (const date of DATES) {
    const { html, graph, text } = await checkPage(P.tablesOf(book), date, `lowered ${date}`);
    assert.equal(html, first.html, date);
    assert.match(html, /<title>Car Service Rates and Airport Cost from \$139 \| NYC LUX RIDE<\/title>/);
    assert.ok(html.includes('content="Airport car service to or from Times Square from $139 for Newark, $143 for LaGuardia, $170 for JFK and $172 for Teterboro, tolls and fees included."'));
    assert.ok(graph.find((n) => n["@type"] === "FAQPage").mainEntity[0].acceptedAnswer.text.startsWith("It's $139 from Times Square to Newark, $143 to LaGuardia"));
    assert.ok(html.includes("<td class=\"num\" data-label=\"Newark\">$139.00</td>"));
    assert.ok(text.includes("Executive Sedan between Manhattan and JFK or Newark"));
  }
});

await test("R1: a Westchester borough price that differs from the Westchester price puts From any Manhattan address under that class in the Westchester table and in its offer, while a borough price equal to it keeps any New York City address and the page as it is", async () => {
  const offer = (graph, cls) => graph.find((n) => n["@type"] === "OfferCatalog").itemListElement.find((o) => o.name === `Airport transfer, Westchester, ${CLASS_NAMES[cls]}`);
  for (const date of DATES) {
    const table = P.tablesOf({ ...factory(), "boro.sedan.hpn.brooklyn": 29900 });
    assert.equal((await P.boroughFigures(table, date)).sedan.hpn.brooklyn, 29900, date);
    const { html, graph } = await checkPage(table, date, `Brooklyn Westchester ${date}`);
    assert.equal(html.split(hpnHtml(HPN_FACTORY, { sedan: "manhattan" })).length - 1, 1, date);
    assert.equal(offer(graph, "sedan").description, "Westchester Airport (HPN) to or from any Manhattan address, one way, with tolls, airport fees and the service fee included.", date);
    assert.equal(offer(graph, "suv").description, "Westchester Airport (HPN) to or from any New York City address, Manhattan included, one way, with tolls, airport fees and the service fee included.", date);
    assert.equal(await renderRates(TEMPLATE, P.tablesOf({ ...factory(), "boro.sedan.hpn.brooklyn": 25000 }), date), RATES_HTML, date);
  }
});

await test("R1: the Westchester table under the owner's prices, under the committed price copy and under a book where one class is flat only from Manhattan and one is priced only from Times Square: each class once, its price, and the address its price is for only when that is not all of New York City, with the page's head, offers and Morristown line unmoved", async () => {
  const { SNAPSHOT } = await import("../api/_prices-snapshot.mjs");
  for (const date of DATES) {
    const owner = { ...factory(), "air.sedan.hpn": 20700, "air.suv.hpn": 24000, "air.premium.hpn": 27000, "air.first.hpn": 36000 };
    const { html } = await checkPage(P.tablesOf(owner), date, `owner ${date}`);
    assert.equal(html.split(hpnHtml({ suv: "$240", premium: "$270", vip: "$400", first: "$360", sedan: "$207", electric: "$350" })).length - 1, 1, date);
    await checkPage(P.tablesOf(SNAPSHOT.book || factory()), date, `committed copy ${date}`);
    const mixed = { ...factory(), "boro.sedan.hpn.brooklyn": 29900, "air.first.hpn": null };
    assert.deepEqual(P.checkBook(mixed), []);
    const table = P.tablesOf(mixed);
    const square = money((await rateModel(table, date)).air.first.hpn);
    const both = (await checkPage(table, date, `mixed ${date}`)).html;
    assert.equal(both.split(hpnHtml({ ...HPN_FACTORY, first: square }, { sedan: "manhattan", first: "square" })).length - 1, 1, date);
    assert.deepEqual([...new JSDOM(both).window.document.querySelectorAll("#airport-hpn small")].map((n) => [n.closest("tr").id, n.textContent]), [["hpn-first", "From Times Square"], ["hpn-sedan", "From any Manhattan address"]], date);
  }
});

await test("R1: the Luxury Sprinter rows of the airport table and the Newark to JFK table say Seats 8 to 14, the smallest and the largest Sprinter, with every book, and carry the seats of the van their lowest price is for, 14 with the starting prices and 8 once the Jet Sprinter is the cheapest, so Who is traveling? never marks an 8 seat price as fitting 11 to 14", async () => {
  const vans = Object.values(R.VEHICLES).filter((v) => v.cls === "sprinter").map((v) => v.seats);
  assert.deepEqual([Math.min(...vans), Math.max(...vans)], [8, 14]);
  const row = (html, id) => {
    const tr = new JSDOM(html).window.document.getElementById(id);
    return [tr.dataset.seats, tr.querySelector(".fits-no").textContent];
  };
  for (const id of ["airport-sprinter", "pair-sprinter"]) assert.deepEqual(row(RATES_HTML, id), ["14", "Seats 8 to 14"], id);
  const book = { ...factory(), "nyc.sprinter-luxury-jet.jfk": 40000, "pair.ewr-jfk.sprinter-luxury-jet": 40000 };
  assert.deepEqual(P.checkBook(book), []);
  for (const date of DATES) {
    const { html } = await checkPage(P.tablesOf(book), date, `jet ${date}`);
    for (const id of ["airport-sprinter", "pair-sprinter"]) assert.deepEqual(row(html, id), ["8", "Seats 8 to 14"], `${id} ${date}`);
    assert.equal(squash(new JSDOM(html).window.document.querySelector('#airport-sprinter td[data-label="JFK"]').textContent), "$400.00", date);
  }
});

await test("R2: the default render carries only today's figures, and every other book's render carries only that book's own figures where the tables and answers print a price", async () => {
  const base = prices(readPage(RATES_HTML).text);
  for (let i = 0; i < 40; i++) {
    const book = randomBook(5000 + i);
    const table = P.tablesOf(book);
    const date = DATES[i % DATES.length];
    const { text, model } = await checkPage(table, date, `own ${i}`);
    const own = new Set();
    for (const cls of CLASSES) for (const ap of [...COLUMNS, "hpn"]) own.add(model.air[cls][ap]);
    for (const key of Object.keys(model.nyc)) for (const ap of [...COLUMNS, "hpn", ...(key === "vip" ? ["mmu"] : [])]) own.add(model.nyc[key][ap]);
    for (const key of Object.keys(model.hour)) for (const field of ["rate", "fare", "total"]) own.add(model.hour[key][field]);
    for (const group of [model.routes, model.pairs, model.extras, model.wait]) for (const cents of Object.values(group)) own.add(cents);
    const allowed = new Set([...[...own].map((c) => money(c)), ...Object.values(model.wait).map((c) => `$${(c / 100).toFixed(2)}`)]);
    const { document } = new JSDOM(await renderRates(TEMPLATE, table, date)).window;
    const area = ["#airport-rates", "#airport-hpn", "#sprinter-airport", "#hourly"].map((sel) => squash(document.querySelector(sel).textContent)).join(" ") + [...document.querySelectorAll("details.acc .acc__body")].slice(0, 5).map((n) => squash(n.textContent)).join(" ");
    for (const shown of prices(area)) assert.ok(allowed.has(shown) || ["$1.20", "$25", "$20"].includes(shown), `book ${i}: ${shown} is not one of its figures`);
    const rest = prices(text);
    for (const shown of rest) assert.ok(allowed.has(shown) || base.has(shown), `book ${i}: ${shown}`);
  }
});

await test("R3: GET /rates answers 200 text/html with a 30 second CDN cache and revalidation in the browser, HEAD answers the same headers, and ?book=1 answers the version, source and full book with no cache anywhere", async () => {
  const { res, body } = await page();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(res.headers.get("vercel-cdn-cache-control"), "max-age=30");
  assert.equal(body, RATES_HTML);
  const head = await HEAD(new Request("http://127.0.0.1:4173/rates"));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal(head.headers.get("vercel-cdn-cache-control"), "max-age=30");
  const json = await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"));
  assert.equal(json.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual([json.headers.get("cache-control"), json.headers.get("vercel-cdn-cache-control")], ["no-store", null]);
  assert.deepEqual(await json.json(), { version: 0, source: "defaults", book: factory() });
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { mode: "ok", version: 7, book: { ...factory(), "hour.electric": 13000 } });
  shift += 2 * DAY;
  assert.deepEqual(await (await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"))).json(), { version: 7, source: "database", book: db.book });
  assert.ok((await page()).body.includes('<td class="num" role="cell" data-label="Per hour">$130</td>'));
  delete process.env.PRICES_LIVE;
});

await test("R3: ?book=1 reads the database again once the instance's book is 5 seconds old, even while /rates holds a fresh book, so a build pulls the published version", async () => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { mode: "ok", version: 7, book: { ...factory(), "hour.electric": 13000 } });
  shift += 2 * DAY;
  assert.ok((await page()).body.includes('<td class="num" role="cell" data-label="Per hour">$130</td>'));
  const calls = db.calls;
  Object.assign(db, { version: 8, book: { ...factory(), "extra.seat": 2500 } });
  shift += 5000;
  assert.ok((await page()).body.includes('<td class="num" role="cell" data-label="Per hour">$130</td>'), "/rates keeps its 30 second book");
  assert.equal(db.calls, calls);
  assert.deepEqual(await (await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"))).json(), { version: 8, source: "database", book: db.book });
  assert.equal(db.calls, calls + 1);
  db.mode = "down";
  shift += 120000;
  const stale = await (await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"))).json();
  assert.deepEqual([stale.source, stale.version], ["stale", 8]);
  const tries = db.calls;
  await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"));
  assert.equal(db.calls, tries, "during an outage ?book=1 waits for the retry gap like every other read");
  db.mode = "ok";
  shift += 120000;
  delete process.env.PRICES_LIVE;
});

await test("R3: ?book=1 reads the database at most once every 5 seconds on one instance, however many requests come, and reads it again once the book is 5 seconds old", async () => {
  process.env.PRICES_LIVE = "on";
  Object.assign(db, { mode: "ok", version: 9, book: { ...factory(), "hour.electric": 13500 } });
  shift += 2 * DAY;
  const book = async () => (await GET(new Request("http://127.0.0.1:4173/api/rates-page?book=1"))).json();
  const calls = db.calls;
  for (let i = 0; i < 50; i += 1) assert.deepEqual(await book(), { version: 9, source: "database", book: db.book });
  assert.equal(db.calls, calls + 1, "50 requests make one database read");
  Object.assign(db, { version: 10, book: { ...factory(), "extra.seat": 2600 } });
  shift += 4000;
  assert.deepEqual([(await book()).version, db.calls], [9, calls + 1]);
  shift += 1000;
  assert.deepEqual(await book(), { version: 10, source: "database", book: db.book });
  assert.equal(db.calls, calls + 2);
  delete process.env.PRICES_LIVE;
});

await test("R3: the generated template module matches rates.html, and rates.html is the template file in git with no marker", () => {
  assert.equal(TEMPLATE, RATES_HTML);
  assert.equal(readFileSync(join(ROOT, "api/_rates-template.mjs"), "utf8"), templateModule(RATES_HTML));
  assert.equal(RATES_HTML.includes("<!--p "), false);
});

await test("R3: vercel.json rewrites /rates to the function, cleanUrls redirects /rates.html to /rates, keeps /pricing and /prices on /rates, gives /rates the security headers the static page has today, and .vercelignore leaves rates.html out", () => {
  const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
  assert.deepEqual(config.rewrites, [{ source: "/rates", destination: "/api/rates-page" }]);
  const { routes } = getTransformedRoutes(config);
  const hit = (path) => routes.filter((r) => !r.has && r.status >= 300 && r.status < 400 && new RegExp(r.src).test(path)).map((r) => [r.status, r.headers.Location]);
  assert.deepEqual(hit("/rates.html")[0], [308, "/$1"]);
  assert.equal(new RegExp(routes.find((r) => r.headers && r.headers.Location === "/$1" && new RegExp(r.src).test("/rates.html")).src).exec("/rates.html")[1], "rates");
  assert.deepEqual(hit("/pricing"), [[301, "/rates"]]);
  assert.deepEqual(hit("/prices"), [[301, "/rates"]]);
  assert.deepEqual(hit("/rates"), []);
  const headers = (path) => Object.assign({}, ...routes.filter((r) => r.continue && r.headers && !r.has && new RegExp(r.src).test(path)).map((r) => r.headers));
  assert.deepEqual(headers("/rates"), { "Speculation-Rules": '"/assets/speculation.json"', "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Frame-Options": "SAMEORIGIN" });
  assert.equal(headers("/api/rates-page")["Cache-Control"], "no-store");
  const ignored = readFileSync(join(ROOT, ".vercelignore"), "utf8").split("\n").map((l) => l.trim());
  assert.ok(ignored.includes("rates.html"));
  assert.ok(!ignored.includes("api/_rates-template.mjs") && !ignored.includes("api/_prices-snapshot.mjs"));
});

await test("R3: scripts/serve.mjs routes /rates through the renderer with the page headers and redirects /rates.html", async () => {
  const port = 41000 + Math.floor(RealDate.now() % 9000);
  const child = spawn(process.execPath, ["scripts/serve.mjs", String(port)], { cwd: ROOT, env: { ...process.env, PRICES_LIVE: "", GOOGLE_MAPS_SERVER_KEY: "" }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await new Promise((resolve, reject) => {
      child.stdout.on("data", (chunk) => String(chunk).includes("dev server") && resolve());
      child.on("exit", () => reject(new Error("serve.mjs exited")));
    });
    const http = await import("node:http");
    const get = (path) => new Promise((resolve, reject) => http.get({ host: "127.0.0.1", port, path }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    }).on("error", reject));
    const rates = await get("/rates");
    assert.equal(rates.status, 200);
    assert.equal(rates.headers["vercel-cdn-cache-control"], "max-age=30");
    assert.equal(rates.headers["speculation-rules"], '"/assets/speculation.json"');
    assert.equal(rates.body, RATES_HTML);
    const old = await get("/rates.html");
    assert.deepEqual([old.status, old.headers.location], [308, "/rates"]);
    assert.equal((await get("/faq")).status, 200);
  } finally {
    child.kill();
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll rates-page tests passed");
process.exit(0);
