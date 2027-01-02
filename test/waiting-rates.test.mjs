import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54396";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_waitingWaitingWaiting01", SUPABASE_SECRET_KEY: "sb_secret_testwaitingWaitingWaiting01" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "waiting-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "waiting-ticket-secret-0123456789abcdef", ...SUPABASE });
delete process.env.PRICES_LIVE;
delete process.env.DISCOUNT_CODES;

const REL3 = `${baseTree("1f0773e")}/api`;
const db = { version: 0, book: null };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${BASE}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    sent.push(new URLSearchParams(init.body));
    return new Response(JSON.stringify({ id: "cs_test_w1A2b3C4d5E6f7G8h9I0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_w1A2b3C4d5E6f7G8h9I0", amount_total: 1 }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const R = await import("../api/_rates.mjs");
const P = await import("../api/_prices.mjs");
const { FACTORY, withTables, tables } = await import("../api/_book.mjs");
const { waitPrice, POLICY } = await import("../api/_copy.mjs");
const { renderRates } = await import("../api/_rates-page.mjs");
const { TEMPLATE } = await import("../api/_rates-template.mjs");
const BOOK = await import("../api/book.mjs");
const LIVE_RATES = await import(`${REL3}/_rates-page.mjs`);
const LIVE_BOOK = await import(`${REL3}/_book.mjs`);
const FARE_CONFIRMED = ["We confirm your car, class and fare in writing before the day of your ride.", "Your car, class and fare are confirmed when you pay, and the confirmation email has them in writing."];
const LUX = /assets\/lux\.[A-Za-z0-9_-]+\.js/g;
const LUX_CSS = /assets\/lux\.[A-Za-z0-9_-]+\.css/g;
const FOOTER = ["Fixed airport prices, cars by the hour across the five boroughs, and corporate accounts billed monthly.", "Fixed airport prices and cars by the hour across the five boroughs."];
const COPYRIGHT = ['<p>Copyright 2026 <span class="nowrap">NYC LUX RIDE,</span>', '<p>Copyright 2027 <span class="nowrap">NYC LUX RIDE,</span>'];
const CANADA_LINE = '<dt>Canada</dt><dd><a href="/long-distance-car-service#canada">We drive to Canada</a>, to Toronto, Montreal and the rest of Ontario and Quebec. Electric Class takes trips under 400 miles. Canada trips run 24/7 in the Executive Sedan, Business SUV and Business Premium SUV, with a car within an hour for a last-minute call. The price shows when you book and you can pay online</dd>\n';
const LIVE_RAW = (await import(`${REL3}/_rates-template.mjs`)).TEMPLATE;
const H_FONT = '<link rel="preload" href="/assets/fonts/archivo-wordmark.QzNMtliG.woff2" as="font" type="font/woff2" crossorigin>';
const H_MARK = /<svg class="wordmark-foot"[^\n]*?<\/svg>/;
const H_AREAS = '<li><a href="/locations/newark-airport">Newark Airport</a></li>\n<li><a href="/locations/soho">';
const H_NEW = ['<span aria-hidden="true">NYC <span>LUX</span> RIDE</span>', H_AREAS.replace("\n", '\n<li><a href="/locations/teterboro-airport">Teterboro Airport</a></li>\n')];
const MENU_TOP = '<ul class="nav-panel__list" role="list">\n', H_MENU = `${MENU_TOP}<li><a href="/services">Services</a></li>\n`;
const between = (from, to) => TEMPLATE.slice(TEMPLATE.indexOf(from), TEMPLATE.indexOf(to, TEMPLATE.indexOf(from)));
const MENU = between(MENU_TOP, '<li><a href="/fleet">Fleet</a></li>\n'), MORE = between('<nav class="site-footer__more"', '<div class="site-footer__bottom">');
const H_LINKS = '<li><a href="/services">Services</a></li>\n<li><a href="/chauffeur-service-nyc">', LINKS = H_LINKS.replace("\n", '\n<li><a href="/black-car-service-nyc">Black car service NYC</a></li>\n'), H_BOTTOM = '<div class="site-footer__bottom">';
const LIVE_TEMPLATE = LIVE_RAW.replace(H_MENU, () => MENU).replace(H_LINKS, LINKS).replace(H_BOTTOM, () => MORE + H_BOTTOM).replace(H_FONT, "").replace(H_MARK, H_NEW[0]).replace(H_AREAS, H_NEW[1]).replaceAll(...FARE_CONFIRMED).replaceAll(...FOOTER).replace(...COPYRIGHT).replace(LUX, TEMPLATE.match(LUX)[0]).replace(LUX_CSS, TEMPLATE.match(LUX_CSS)[0]);
const unlabel = (node) => (Array.isArray(node) ? node.map(unlabel) : node && typeof node === "object" ? Object.fromEntries(Object.entries(node).filter(([key]) => node["@type"] !== "Offer" || !["name", "description"].includes(key)).map(([key, value]) => [key, unlabel(value)])) : node);
const G_HEADS = ["JFK", "Newark", "Teterboro", "LaGuardia"];
const H_CITY = /<div class="table-scroll" role="region" tabindex="0" aria-labelledby="hpn-caption">\n<table class="rate-table" id="airport-hpn">\n<caption id="hpn-caption">Westchester \(HPN\) to or from any address in <span class="nowrap">New York City<\/span>, one way\.<\/caption>\n<thead>\n<tr>\n<th scope="col">Class<\/th>\n<th scope="col">Price<\/th>\n<\/tr>\n<\/thead>\n<tbody>\n((?:<tr id="hpn-[a-z]+" data-seats="[36]">\n<th scope="row">[A-Za-z ]+<span class="fits-yes">Fits your group<\/span><span class="fits-no">Seats [36]<\/span><\/th>\n<td class="num">\$\d+<\/td>\n<\/tr>\n){6})<\/tbody>\n<tfoot>\n<tr>\n<td colspan="2">Tolls, airport fees and the service fee included\. Sprinters show their total before you pay\.<\/td>\n<\/tr>\n<\/tfoot>\n<\/table>\n<\/div>/g;
const cityLine = (rows) => {
  const cells = [...rows.matchAll(/<th scope="row">([A-Za-z ]+)<[\s\S]*?<td class="num">\$(\d+)<\/td>/g)].map((m) => [m[1], Number(m[2])]).sort((a, b) => a[1] - b[1]).map(([name, price]) => `<span class="nowrap">${name}</span> $${price}`);
  return `<p class="prose" id="airport-hpn">Westchester (HPN) to or from any address in <span class="nowrap">New York City</span>, one way: ${cells.slice(0, -1).join(", ")} and ${cells.at(-1)}, with tolls, airport fees and the service fee included. Sprinters show their total before you pay.</p>`;
};
const fold = (html) => {
  const count = { heads: 0, rows: 0, foot: 0, labels: 0, city: 0, seats: 0 };
  const seen = (name, value) => {
    count[name] += 1;
    return value;
  };
  const out = html
    .replace(`<table class="rate-table" id="sprinter-airport">`, () => `<table class="rate-table rate-table--text" id="sprinter-airport">`)
    .replace(`<th scope="col">Sprinter</th>\n${G_HEADS.map((name) => `<th scope="col">${name}</th>\n`).join("")}`, () => seen("heads", '<th scope="col">Sprinter</th>\n<th scope="col">One-way totals</th>\n'))
    .replace(/(<tr id="sprinter-airport-[^\n]*>\n<th scope="row">[^\n]*?)(<a class="lnk lnk--row"[^\n]*?<\/a>)<\/th>\n((?:<td class="num" data-label="[A-Za-z]+">\$[\d,.]+<\/td>\n){4})<\/tr>/g, (_, head, link, cells) => seen("rows", `${head}</th>\n<td>${[...cells.matchAll(/data-label="([A-Za-z]+)">(\$[\d,.]+)</g)].map((m) => `<span class="nowrap">${m[1]} ${m[2]}</span>`).join(", ")}${link}</td>\n</tr>`))
    .replace('<td colspan="5">One-way totals in either direction, with tolls, airport fees and the service fee included.</td>', () => seen("foot", '<td colspan="2">One-way totals in either direction, with tolls, airport fees and the service fee included.</td>'))
    .replace(/(<td(?: class="num")? role="cell") data-label="(?:Seats|Per hour|Three hours|Four hours)"/g, (_, cell) => seen("labels", cell))
    .replace(/(<tr id="(?:airport|pair)-sprinter" data-seats="14">\n<th scope="row">Luxury Sprinter<span class="fits-yes">Fits your group<\/span><span class="fits-no">Seats )8 to 14(<\/span>)/g, (_, a, b) => seen("seats", `${a}14${b}`))
    .replace(H_CITY, (_, rows) => seen("city", cityLine(rows)));
  assert.deepEqual(count, { heads: 1, rows: 6, foot: 1, labels: 36, city: 1, seats: 2 });
  return out;
};
const moneyOf = (line) => line.match(/\$[\d,]+(\.\d\d)?|"(price|minPrice|maxPrice)":"[^"]*"/g) || [];
const VIP_ROWS = ["airport-vip", "vip-first-class-suv", "route-vip", "pair-vip", "waiting-vip"];
const VIP_LINE = '<p class="prose" id="airport-mmu">Morristown (MMU) to or from any address in <span class="nowrap">New York City</span>, Hoboken, Jersey City or Bayonne, one way: <span class="nowrap">VIP First Class SUV</span> $400, with tolls, airport fees and the service fee included. Other classes show their total before you pay.</p>';
const VIP_TEXT = [' The VIP First Class SUV has one flat price anywhere in <span class="nowrap">New York City</span>, Hoboken, Jersey City and Bayonne.', ', <span class="nowrap">VIP First Class SUV</span> $400'];
const vipRows = (lines) => new Set(VIP_ROWS.flatMap((id) => {
  const start = lines.findIndex((line) => line.startsWith(`<tr id="${id}"`));
  const end = lines.findIndex((line, i) => i >= start && line.endsWith("</tr>"));
  assert.ok(start >= 0 && end >= start, id);
  return Array.from({ length: end - start + 1 }, (_, n) => start + n);
}).concat(lines.indexOf(VIP_LINE)));
const vipOffer = (node) => Boolean(node) && node["@type"] === "Offer" && / VIP First Class SUV$/.test(node.name);
const unvip = (node) => (Array.isArray(node) ? node.filter((item) => !vipOffer(item)).map(unvip) : node && typeof node === "object" ? Object.fromEntries(Object.entries(node).map(([key, value]) => [key, unvip(value)])) : node);
const vipOffers = (node) => (Array.isArray(node) ? node.flatMap(vipOffers) : node && typeof node === "object" ? (vipOffer(node) ? [node] : Object.values(node).flatMap(vipOffers)) : []);
const vipless = (html, skip) => html.split("\n").filter((_, i) => !skip.has(i)).map((line) => (line.startsWith("{") && line.includes("VIP First Class SUV") ? JSON.stringify(unvip(JSON.parse(line))) : VIP_TEXT.reduce((text, part) => text.replace(part, () => ""), line))).join("\n");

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

const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 9 * 86400000));
const MAN = "1535 Broadway, New York, NY 10036";
const book = (changes) => P.tablesOf({ ...P.FACTORY_BOOK, ...changes });
const rows = (html) => {
  const { document } = new JSDOM(html).window;
  return {
    cells: Object.fromEntries([...document.querySelectorAll("#waiting-rates tbody tr")].map((tr) => [tr.id.replace("waiting-", ""), tr.querySelector("td").textContent])),
    line: document.querySelector('a[href="#waiting"]').textContent,
  };
};
let n = 0;
async function pay(fields) {
  n += 1;
  const body = { trip_type: "one", from_text: MAN, to_text: "350 5th Ave, New York, NY 10118", date: DATE, time: "10:00", passengers: "2", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", ...fields, action: "pay", nonce: `nonce-waiting-${String(n).padStart(12, "0")}` };
  const before = sent.length;
  const res = await BOOK.POST(new Request("http://127.0.0.1:4173/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "http://127.0.0.1:4173", "x-real-ip": `10.7.0.${n % 250}` }, body: JSON.stringify(body) }));
  await res.json();
  assert.ok(sent.length > before, "a payment reached Stripe");
  return [...sent[before].entries()].filter(([key]) => /description/.test(key)).map(([, value]) => value).join(" ");
}

await test("with the starting values the rendered rates page is byte for byte the page the live release renders apart from the airport labels of the template, the reworded fare confirmed answer, the footer line with no monthly billing, the footer's year, its serif name and its Teterboro Airport link with no third font, the services of the menu and of the footer, the lede with no every trip and with the lowest airport price, the Sprinter airport table with a column for each airport and the hourly cells with their labels, the Westchester table and the Seats 8 to 14 of the two Luxury Sprinter rows, all folded back, and the Child seats line with no comma after its link and the seats charged for each ride, with the same prices on those lines and the Canada line in both, and the VIP First Class SUV's five rows, its table foot sentence, its Westchester price, its Morristown line and its nine offers, checked on their own, and every waiting row and the range line show today's rates", async () => {
  assert.equal(TEMPLATE.split(FARE_CONFIRMED[1]).length - 1, 2);
  assert.deepEqual([H_FONT, H_MARK, H_AREAS].map((part) => LIVE_RAW.split(part).length - 1), [1, 1, 1]);
  assert.deepEqual([H_FONT, H_MARK, H_AREAS, ...H_NEW].map((part) => TEMPLATE.split(part).length - 1), [0, 0, 0, 1, 1]);
  assert.deepEqual([H_MENU, H_LINKS, H_BOTTOM].map((part) => LIVE_RAW.split(part).length - 1), [1, 1, 1]);
  assert.deepEqual([H_MENU, H_LINKS, MENU, LINKS, MORE].map((part) => TEMPLATE.split(part).length - 1), [0, 0, 1, 1, 1]);
  assert.deepEqual([MENU, MORE].map((part) => [part.split("<a href=").length - 1, moneyOf(part).length]), [[15, 0], [14, 0]]);
  assert.deepEqual([LIVE_RAW.split(FOOTER[0]).length - 1, LIVE_RAW.split(CANADA_LINE).length - 1, TEMPLATE.split(FOOTER[1]).length - 1, TEMPLATE.includes(FOOTER[0]), TEMPLATE.split(CANADA_LINE).length - 1], [2, 1, 2, false, 1]);
  assert.deepEqual([LIVE_RAW, TEMPLATE].map((page) => COPYRIGHT.map((part) => page.split(part).length - 1)), [[1, 0], [0, 1]]);
  const page = fold(TEMPLATE);
  const rendered = fold(await renderRates(TEMPLATE, P.tablesOf(P.FACTORY_BOOK)));
  const skip = vipRows(page.split("\n"));
  assert.deepEqual([rendered.split("\n").length, skip.size, page.split("\n").filter((line) => line === VIP_LINE).length], [page.split("\n").length, 23, 1]);
  const lines = rendered.split("\n");
  assert.deepEqual([...skip].sort((a, b) => a - b).flatMap((i) => moneyOf(lines[i])), ["$350.00", "$350.00", "$350.00", "$350.00", "$400,", "$150", "$450", "$396.00", "$457", "$1.80"]);
  assert.deepEqual(VIP_TEXT.map((part) => rendered.split(part).length - 1), [1, 1]);
  assert.deepEqual(lines.filter((line) => line.startsWith("{")).flatMap((line) => vipOffers(JSON.parse(line))).map((offer) => [offer.name, offer.price || offer.priceSpecification.maxPrice]), [...["JFK", "Newark", "Teterboro", "LaGuardia"].map((name) => [`Airport transfer, ${name}, VIP First Class SUV`, "350"]), ...["Westchester", "Morristown"].map((name) => [`Airport transfer, ${name}, VIP First Class SUV`, "400"]), ["Hourly and as directed, VIP First Class SUV", "150"], ["Fixed-price route, JFK, LaGuardia, Queens or Brooklyn and Jersey City, Hoboken, Bayonne, North Bergen or Union City, VIP First Class SUV", "396"], ["Fixed-price route, Newark Airport (EWR) to JFK, either direction, VIP First Class SUV", "457"]]);
  const now = vipless(rendered, skip);
  const live = (await LIVE_RATES.renderRates(LIVE_TEMPLATE, LIVE_BOOK.FACTORY)).split("\n");
  const template = vipless(page, skip).split("\n");
  const labelled = template.map((line, i) => line !== LIVE_TEMPLATE.split("\n")[i]);
  assert.equal(now.split("\n").length, live.length);
  assert.ok(labelled.filter(Boolean).length > 0 && labelled.filter(Boolean).length <= 12);
  const lede = template.findIndex((line) => line.startsWith('<p class="lede">'));
  assert.deepEqual([labelled[lede], template[lede], LIVE_TEMPLATE.split("\n")[lede]], [true, '<p class="lede">Airport rides from $143, with tolls and fees included. Trips show their total before you pay. Hourly minimums start at 3 hours. There\'s no meter and no surge pricing.</p>', '<p class="lede">Every trip shows its total before you pay, and airport prices include tolls and fees. Hourly minimums start at 3 hours. There\'s no meter and no surge pricing.</p>']);
  const seats = template.findIndex((line) => line.startsWith("<dt>Child seats</dt>"));
  assert.deepEqual([labelled[seats], template[seats], LIVE_TEMPLATE.split("\n")[seats]], [true, '<dt>Child seats</dt><dd><a href="/car-service-with-car-seat-nyc">Child, infant and booster seats</a> are $20 per seat for each ride, charged at booking. A round trip counts as two rides</dd>', '<dt>Child seats</dt><dd><a href="/car-service-with-car-seat-nyc">Child, infant and booster seats</a>, $20 per seat, charged once at booking, even on a round trip</dd>']);
  for (const [i, line] of now.split("\n").entries()) {
    if (!labelled[i]) assert.equal(line, live[i], `line ${i + 1}`);
    else if (line.startsWith("{")) assert.deepEqual(unlabel(JSON.parse(line)), unlabel(JSON.parse(live[i])), `line ${i + 1}`);
    else assert.equal(line, template[i], `line ${i + 1}`);
    assert.deepEqual(moneyOf(line), i === lede ? ["$143,"] : moneyOf(live[i]), `line ${i + 1} prices`);
  }
  assert.equal(rendered, fold(await renderRates(TEMPLATE, FACTORY)));
  assert.deepEqual(rows(rendered), { cells: { suv: "$1.50", premium: "$1.80", vip: "$1.80", first: "$2.80", sedan: "$1.20", electric: "$1.20", sprinter: "$4.00" }, line: "$1.20 to $4.00 a minute after the free waiting, by vehicle class" });
});

await test("with wait.suv at $1.75 the rates page row waiting-suv shows $1.75, the other rows stay, and the range line follows the lowest and highest rates, the VIP First Class SUV's among them", async () => {
  assert.deepEqual(rows(await renderRates(TEMPLATE, book({ "wait.suv": 175 }))).cells, { suv: "$1.75", premium: "$1.80", vip: "$1.80", first: "$2.80", sedan: "$1.20", electric: "$1.20", sprinter: "$4.00" });
  assert.equal(rows(await renderRates(TEMPLATE, book({ "wait.sedan": 90, "wait.electric": 95, "wait.sprinter": 525 }))).line, "$0.90 to $5.25 a minute after the free waiting, by vehicle class");
  const same = Object.fromEntries([...P.WAIT_KEYS, "wait.vip"].map((key) => [key, 200]));
  assert.equal(rows(await renderRates(TEMPLATE, book(same))).line, "$2.00 a minute after the free waiting, by vehicle class");
  const vip = rows(await renderRates(TEMPLATE, book({ "wait.vip": 500 })));
  assert.deepEqual(vip, { cells: { suv: "$1.50", premium: "$1.80", vip: "$5.00", first: "$2.80", sedan: "$1.20", electric: "$1.20", sprinter: "$4.00" }, line: "$1.20 to $5.00 a minute after the free waiting, by vehicle class" });
  const other = await renderRates(TEMPLATE, book({ "wait.suv": 175 }));
  const base = await renderRates(TEMPLATE, FACTORY);
  assert.equal(other.replace('<td class="num">$1.75</td>', '<td class="num">$1.50</td>'), base);
});

await test("waitPrice reads the price book: today's rates outside a request, the book's rate inside one, and the Stripe fare description says Extra waiting is $1.75 a minute", async () => {
  assert.deepEqual(Object.fromEntries(Object.keys(R.WAIT_CENTS_PER_MINUTE).map((cls) => [cls, waitPrice(cls)])), { sedan: "$1.20", electric: "$1.20", suv: "$1.50", premium: "$1.80", vip: "$1.80", first: "$2.80", sprinter: "$4.00" });
  assert.equal(withTables(book({ "wait.suv": 175 }), () => waitPrice("suv")), "$1.75");
  assert.equal(withTables(book({ "wait.vip": 200 }), () => waitPrice("vip")), "$2.00");
  assert.equal(Object.hasOwn(POLICY, "waitPrices"), false);
  process.env.PRICES_LIVE = "on";
  try {
    Object.assign(db, { version: 7, book: { ...P.FACTORY_BOOK, "wait.suv": 175 } });
    assert.match(await pay({ class: "suv" }), /Extra waiting is \$1\.75 a minute\./);
    assert.match(await pay({ class: "sedan" }), /Extra waiting is \$1\.20 a minute\./);
    Object.assign(db, { version: 8, book: { ...P.FACTORY_BOOK, "wait.sprinter": 450 } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    P.dropBook();
    assert.match(await pay({ class: "sprinter", sprinter: "sprinter-executive" }), /Extra waiting is \$4\.50 a minute\./);
    assert.doesNotMatch(await pay({ trip_type: "hour", hours: "3", class: "suv", to_text: "" }), /Extra waiting/);
  } finally {
    delete process.env.PRICES_LIVE;
    Object.assign(db, { version: 0, book: null });
  }
  assert.equal(tables(), FACTORY);
});

await test("the six waiting keys and the VIP First Class SUV's are $0.50 to $10.00 a minute, start at today's rates, are not page keys, and sit in Extras on their own card", () => {
  assert.deepEqual(P.WAIT_KEYS, ["wait.sedan", "wait.electric", "wait.suv", "wait.premium", "wait.first", "wait.sprinter"]);
  for (const key of [...P.WAIT_KEYS, "wait.vip"]) {
    const spec = P.keySpec(key);
    assert.deepEqual([spec.min, spec.max, spec.nullable, spec.section, spec.unit, Boolean(spec.pages), P.FACTORY_BOOK[key]], [50, 1000, false, "extras", "money", false, R.WAIT_CENTS_PER_MINUTE[spec.cls]], key);
    assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [key]: 1001 }).map((p) => p.code), ["bounds"], key);
    assert.deepEqual(P.checkBook({ ...P.FACTORY_BOOK, [key]: null }).map((p) => p.code), ["type"], key);
  }
  assert.deepEqual(P.tablesOf(P.FACTORY_BOOK).WAIT, R.WAIT_CENTS_PER_MINUTE);
  assert.equal(P.valueText(175, "wait.suv"), "$1.75 a minute");
  assert.equal(P.keyLabel("wait.sprinter"), "Sprinters, extra waiting");
  assert.equal(P.keyLabel("wait.vip"), "VIP First Class SUV, extra waiting");
  assert.equal(P.changeLine({ key: "wait.suv", old: 150, new: 175 }), "Business SUV, extra waiting, $1.50 a minute to $1.75 a minute.");
  assert.equal(P.boundsText(P.keySpec("wait.suv")), "Use a price between $0.50 and $10.");
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll waiting rate tests passed");
process.exit(0);
