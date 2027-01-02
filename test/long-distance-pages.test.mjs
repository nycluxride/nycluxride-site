import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const SUFFIX = " | NYC LUX RIDE";
const DIR = "long-distance-car-service";
const CBSA = "https://www.cbsa-asfc.gc.ca/travel-voyage/td-dv-eng.html";
const CBP = "https://www.cbp.gov/travel/us-citizens/western-hemisphere-travel-initiative";
const WAITS = "https://www.cbsa-asfc.gc.ca/bwt-taf/menu-eng.html";
const EXACT = "Add your street address to see the exact price.";
const BORDER = "Drive times leave out the wait at the border.";
const SWAP = "On Canada trips, we may send a similar vehicle if this one isn't available.";
const PRICE = "You see the price when you book, and you can pay online.";

const PAGES = {
  "nyc-to-niagara-falls": {
    title: "NYC to Niagara Falls Car Service | NYC LUX RIDE",
    h1: "NYC to Niagara Falls car service",
    description: "A private car from New York City to Niagara Falls, on the New York side or the Ontario side. About 400 miles. See your price and book each way online.",
    lede: "A private car from your door in New York City to either side of the falls. It's about 400 miles each way. Plan to stay at least one night.",
    ids: ["two-sides", "drive", "one-night", "car-or-flight", "papers"],
    box: ["About 400 miles from Midtown to the falls.", "About 8 hours with light traffic."],
    main: "Niagara Falls, NY 14303",
    drops: [["Niagara Falls, NY 14303", "Book a car to the New York side"], ["Niagara Falls, ON", "Book a car to the Ontario side"]],
    miles: ["400", "120", "25", "80"],
    out: ["https://www.niagarafallsstatepark.com/", "https://www.niagarafallsusa.com/planning-tools/border-information/", CBSA, CBP],
    cards: [`/${DIR}/nyc-to-toronto`, `/${DIR}/nyc-to-montreal`, `/${DIR}`],
    canada: true,
  },
  "nyc-to-toronto": {
    title: "NYC to Toronto Car Service | NYC LUX RIDE",
    h1: "NYC to Toronto car service",
    description: "A private car from New York City to Toronto, door to door, about 480 miles. Where you cross the border, what papers to check and a stop at the falls.",
    lede: "One car from your door in New York City to an address in Toronto. Your bags, child seats and dog stay with you the whole way.",
    ids: ["border", "crossings", "falls", "arriving", "car-or-flight", "back"],
    box: ["About 480 miles from Midtown to downtown Toronto.", "About 9 to 10 hours with light traffic."],
    main: "Toronto, ON",
    drops: [["Toronto, ON", "Book a car to Toronto"]],
    miles: ["480", "80"],
    out: [CBSA, CBP, "https://www.cbp.gov/travel/international-visitors/i-94", WAITS, "https://www.cntower.ca/plan-your-visit/getting-here", "https://www.amtrak.com/maple-leaf-train"],
    cards: [`/${DIR}/nyc-to-niagara-falls`, `/${DIR}/nyc-to-montreal`, `/${DIR}`],
    canada: true,
  },
  "nyc-to-montreal": {
    title: "NYC to Montreal Car Service | NYC LUX RIDE",
    h1: "NYC to Montreal car service",
    description: "A private car from New York City to Montreal, about 367 miles and mostly one road. Where to stop, where you cross and how it compares with the train.",
    lede: "It's almost one road from New York City to Montreal, and a car is faster than the train. Ride from your door to your hotel in Old Montreal.",
    ids: ["one-road", "stops", "train", "arriving", "car", "papers"],
    box: ["About 367 miles from Midtown to downtown Montreal.", "About 7 hours with light traffic."],
    main: "Montreal, QC",
    drops: [["Montreal, QC", "Book a car to Montreal"]],
    miles: ["367", "40", "147", "206", "400"],
    out: ["https://www.cbp.gov/about/contact/ports/champlain-new-york-0712", WAITS, "https://www.amtrak.com/adirondack-train", "https://www.basiliquenotredame.ca/en", CBSA, CBP],
    cards: [`/${DIR}/nyc-to-toronto`, `/${DIR}/nyc-to-niagara-falls`, `/${DIR}`],
    canada: true,
  },
  "nyc-to-baltimore": {
    title: "NYC to Baltimore Car Service | NYC LUX RIDE",
    h1: "NYC to Baltimore car service",
    description: "A private car from New York City to Baltimore, about 190 miles. Rides to the cruise terminal, Johns Hopkins Hospital and the Inner Harbor. Book online.",
    lede: "A private car to your ship, your hospital visit or your hotel on the Inner Harbor. Put everyone and all the bags in one car at your door in New York.",
    ids: ["cruise", "hopkins", "harbor", "drive", "train"],
    box: ["About 190 miles from Midtown to the Inner Harbor.", "About 3 hours 30 minutes to 4 hours with light traffic."],
    main: "Baltimore, MD",
    drops: [["2001 East McComas Street, Baltimore, MD 21230", "Book a car to the cruise terminal"], ["Baltimore, MD", "Book a car to Baltimore"]],
    miles: ["190", "195", "188", "40"],
    out: ["https://cruise.maryland.gov/Pages/default.aspx", "https://www.bccenter.org/"],
    cards: [`/${DIR}/nyc-to-virginia`, `/${DIR}/nyc-to-washington-dc`, `/${DIR}`],
    canada: false,
  },
  "nyc-to-virginia": {
    title: "NYC to Virginia Car Service | NYC LUX RIDE",
    h1: "NYC to Virginia car service",
    description: "Private cars from New York City to Richmond, Williamsburg, Virginia Beach and more. Miles and drive times for each town, and the shorter road to the beach.",
    lede: "A private car from New York City to any town in Virginia. Find yours in the table, with the miles, the drive time and a link to book it.",
    ids: ["towns", "beach", "richmond", "northern", "group"],
    box: ["About 235 miles to Alexandria, 335 to Richmond and 355 to Virginia Beach.", "About 5 hours to Alexandria, and 7 to 8 hours to Virginia Beach with light traffic."],
    main: null,
    drops: [["Richmond, VA", "Richmond"], ["Virginia Beach, VA", "Virginia Beach"], ["Williamsburg, VA", "Williamsburg"], ["Norfolk, VA", "Norfolk"], ["Charlottesville, VA", "Charlottesville"], ["Alexandria, VA", "Alexandria"], ["Richmond, VA", "Book a car to Richmond"]],
    miles: ["235", "335", "355", "380", "358", "343", "17.6", "85"],
    out: ["https://www.cbbt.com/", "https://www.amtrak.com/northeast-regional-train"],
    cards: [`/${DIR}/nyc-to-baltimore`, `/${DIR}/nyc-to-washington-dc`, `/${DIR}`],
    canada: false,
  },
};
const ROUTES = { "Niagara Falls, NY 14303": [405, 500], "Niagara Falls, ON": [410, 510], "Toronto, ON": [490, 590], "Montreal, QC": [367.7, 430], "Baltimore, MD": [190, 230], "2001 East McComas Street, Baltimore, MD 21230": [195, 240], "Richmond, VA": [336, 400], "Virginia Beach, VA": [358, 460], "Williamsburg, VA": [380, 465], "Norfolk, VA": [358, 465], "Charlottesville, VA": [343, 430], "Alexandria, VA": [235, 290] };
const NO_ELECTRIC = ["Niagara Falls, NY 14303", "Niagara Falls, ON", "Toronto, ON"];

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const cache = new Map();
const load = (f) => cache.get(f) || cache.set(f, new JSDOM(read(f)).window.document).get(f);
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const meta = (d, sel) => d.querySelector(sel)?.getAttribute("content") ?? null;
const nodes = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"]);
const fileOf = (path) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);
const own = (d) => { const m = d.querySelector("main").cloneNode(true); for (const n of m.querySelectorAll("#book-form, script, style, svg")) n.remove(); return m; };
const textOf = (d) => norm([...own(d).querySelectorAll("h1, h2, h3, p, dt, dd, th, td, caption, summary, figcaption")].filter((n) => !n.querySelector("p")).map((n) => n.textContent).join(" \n "));
const qa = (d) => [...d.querySelectorAll("main details")].filter((x) => x.querySelector("summary") && x.querySelector(".acc__body")).map((x) => [norm(x.querySelector("summary").textContent), norm(x.querySelector(".acc__body").textContent)]);
const sentences = (t) => norm(t).split(/(?<=[.?!])\s+(?=[A-Z0-9])/);
const htmlFiles = (dir) => readdirSync(dir).flatMap((name) => {
  if (["node_modules", "test", "assets", "fleet", "portal", "api", "scripts", "dist"].includes(name)) return [];
  const full = join(dir, name);
  return statSync(full).isDirectory() ? htmlFiles(full) : name.endsWith(".html") ? [relative(ROOT, full)] : [];
});

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

for (const [slug, want] of Object.entries(PAGES)) {
  const file = `${DIR}/${slug}.html`;
  const url = `${ORIGIN}/${DIR}/${slug}`;
  const d = load(file);
  await check(`${file}: the planned title within 65 characters, the planned description of 120 to 160, their Open Graph copies, the address, one H1 and the planned lede`, () => {
    assert.deepEqual([norm(d.title), meta(d, 'meta[name="description"]')], [want.title, want.description]);
    assert.ok(want.title.endsWith(SUFFIX) && want.title.length <= 65);
    assert.ok(want.description.length >= 120 && want.description.length <= 160, String(want.description.length));
    assert.deepEqual(["title", "description", "url"].map((k) => meta(d, `meta[property="og:${k}"]`)), [want.title, want.description, url]);
    assert.deepEqual([...d.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")), [url]);
    assert.deepEqual([...d.querySelectorAll("h1")].map((h) => norm(h.textContent)), [want.h1]);
    assert.equal(norm(d.querySelector("main .lede").textContent), want.lede);
  });
  await check(`${file}: the JSON-LD equals the page: the trail, four questions or more in order with each answer under 45 words, and one Service named by the H1 and described by the lede, with no Offer, price or rating`, () => {
    const g = nodes(d);
    assert.deepEqual(g.find((n) => n["@type"] === "BreadcrumbList").itemListElement.map((x) => [x.name, x.item]), [["Home", `${ORIGIN}/`], ["Services", `${ORIGIN}/services`], ["Long-distance car service", `${ORIGIN}/${DIR}`], [want.h1.replace(/ car service$/, ""), url]]);
    assert.deepEqual([...d.querySelectorAll("nav.crumbs li")].map((li) => norm(li.textContent)), ["Home", "Services", "Long-distance car service", want.h1.replace(/ car service$/, "")]);
    const shown = qa(d);
    assert.ok(shown.length >= 4);
    assert.deepEqual(g.find((n) => n["@type"] === "FAQPage").mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
    assert.deepEqual(shown.filter(([, a]) => a.split(" ").length >= 45), []);
    const service = g.filter((n) => n["@type"] === "Service");
    assert.deepEqual(service.map((s) => [s.name, s.description, s.url, s.provider["@id"]]), [[want.h1, want.lede, url, `${ORIGIN}/#organization`]]);
    assert.doesNotMatch([...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent).join("\n"), /"(offers?|price[A-Za-z]*|aggregateRating|reviews?|ratingValue)"\s*:|"@type"\s*:\s*"(Offer|AggregateRating|Review)"/);
  });
  await check(`${file}: the sections in order, the distance and drive of the plan in the box and the three cards`, () => {
    assert.deepEqual([...d.querySelectorAll("main .prose.c1-8 > h2")].map((h) => h.id), want.ids);
    const rows = [...d.querySelectorAll("main aside.rail dl > div")].map((r) => [norm(r.querySelector("dt").textContent), norm(r.querySelector("dd").textContent)]);
    assert.deepEqual(rows.slice(0, 3), [["Distance", want.box[0]], ["Drive", want.box[1]], ["Your price", PRICE]]);
    assert.deepEqual([...d.querySelectorAll("main a.loc-card")].map((a) => a.getAttribute("href")), want.cards);
  });
  await check(`${file}: every booking link of the copy is one way with the place of the plan, each link that fills in a town has the street address line in its section once, the closing button is the main link, or one way with no town on the page of several towns, and the box keeps /book`, () => {
    const links = [...d.querySelectorAll('main .prose.c1-8 a[href^="/book"]')];
    const href = (place) => `/book?trip-type=one${place === null ? "" : `&dropoff=${encodeURIComponent(place)}`}`;
    assert.deepEqual(links.map((a) => [a.getAttribute("href"), norm(a.textContent)]), want.drops.map(([place, text]) => [href(place), text]));
    assert.equal(d.querySelector("main .section--close .btn-row a.btn").getAttribute("href"), href(want.main));
    assert.equal(d.querySelector("main aside.rail a.btn").getAttribute("href"), "/book");
    const said = [...d.querySelectorAll("main .prose.c1-8 > p")].filter((p) => norm(p.textContent).includes(EXACT));
    assert.equal(said.length, 1);
    const section = (n) => { while (n && n.tagName !== "H2") n = n.previousElementSibling; return n?.id; };
    const top = (n) => { while (!n.parentElement.matches(".prose.c1-8")) n = n.parentElement; return n; };
    for (const a of links) if (!/^\d/.test(new URL(a.getAttribute("href"), ORIGIN).searchParams.get("dropoff"))) assert.equal(section(top(a)), section(said[0]), norm(a.textContent));
  });
  await check(`${file}: every figure in miles is one of the plan, and no other unit or dollar figure but the child seat price`, () => {
    const text = textOf(d).replace("New York side to", "");
    const found = [...new Set([...text.matchAll(/\b([\d.]+) miles\b/g)].map((m) => m[1]))];
    assert.deepEqual(found.filter((m) => !want.miles.includes(m)), []);
    assert.deepEqual(text.match(/\$\d+[^ ]*(?: per seat)?/g), ["$20 per seat"]);
    assert.doesNotMatch(text, /\bkm\b|kilomet/i);
  });
  await check(`${file}: the outside links are the pages of the plan, each in a new tab with its icon and its note`, () => {
    const links = [...d.querySelectorAll('main .prose.c1-8 a[href^="http"]')];
    assert.deepEqual(links.map((a) => a.getAttribute("href")), want.out);
    for (const a of links) assert.deepEqual([a.target, a.rel, norm(a.querySelector(".sr-only")?.textContent), a.querySelector(".nowrap > svg use")?.getAttribute("href")], ["_blank", "noopener", "(opens in a new tab)", "#i-external"], a.href);
    assert.equal(d.querySelectorAll('main details a').length, 0);
  });
  await check(`${file}: every link of the copy lands on a page on disk and an id on it`, () => {
    const broken = [...own(d).querySelectorAll('a[href^="/"]')].map((a) => new URL(a.getAttribute("href"), ORIGIN)).filter((u) => !existsSync(join(ROOT, fileOf(u.pathname))) || (u.hash && !load(fileOf(u.pathname)).getElementById(u.hash.slice(1))));
    assert.deepEqual(broken.map(String), []);
  });
  await check(`${file}: ${want.canada ? "the border wait is left out of the drive times in those words once, and both official pages on papers are linked" : "nothing is said about a border, and no place in Canada is named"}`, () => {
    const text = textOf(d);
    assert.equal(text.split(BORDER).length - 1, want.canada ? 1 : 0);
    if (want.canada) for (const href of [CBSA, CBP]) assert.ok(want.out.includes(href), href);
    else assert.doesNotMatch(text, /\bborder\b|Canad|Ontario|Quebec|Toronto|Montreal/);
  });
  await check(`${file}: no promise the business can't back: no fixed or capped price, insurance, license or authority, same driver, wait at the falls, airport pickup in Virginia or Maryland, or who may cross`, () => {
    const text = textOf(d);
    for (const re of [/\bfixed\b|\bflat\b|never more than|\bcheaper\b|guarantee/i, /\binsur|\blicen[sc]e|\bauthori[sz]|\bDOT\b/i, /same (car|driver|chauffeur)/i, /Dulles|Reagan/, /15 years|80\+|\breviews?\b/i, /will be (refused|turned away|let in)|who pays/i, /\btoll\b|\bconstruction\b|\bclosed\b|\bclosure/i, /\bwithin an hour\b/i, /\bpartner/i]) assert.doesNotMatch(text, re);
  });
}

await check("the Niagara Falls and Toronto pages name only the Executive Sedan, Business SUV and Business Premium SUV and send more than 6 people to dispatch, since Electric Class stops at 400 miles and no Sprinter is offered there", () => {
  for (const slug of ["nyc-to-niagara-falls", "nyc-to-toronto"]) {
    const d = load(`${DIR}/${slug}.html`);
    const prose = norm([...d.querySelectorAll("main .prose.c1-8 > p")].map((p) => p.textContent).join(" "));
    for (const name of ["Executive Sedan", "Business SUV", "Business Premium SUV"]) assert.ok(prose.includes(name), `${slug}: ${name}`);
    assert.doesNotMatch(prose, /Sprinter|Electric|First Class|VIP|S-Class|Lyriq/, slug);
    assert.ok(prose.includes("For more than 6 people, email or WhatsApp us before you book."), slug);
  }
});
await check("the Montreal page says Electric Class takes trips under 400 miles, and the similar vehicle sentence follows First Class in the same paragraph", () => {
  const p = [...load(`${DIR}/nyc-to-montreal.html`).querySelectorAll("#car ~ p")].map((n) => norm(n.textContent)).find((t) => t.includes(SWAP));
  const said = sentences(p);
  assert.ok(said.includes("Electric Class takes trips under 400 miles."));
  assert.match(said[said.indexOf(SWAP) - 1], /^First Class is /);
  assert.doesNotMatch(textOf(load(`${DIR}/nyc-to-montreal.html`)), /Sprinter/);
});
await check("the Niagara Falls page advises against a day trip and says the car leaves, in its copy and in its answers", () => {
  const d = load(`${DIR}/nyc-to-niagara-falls.html`);
  const night = norm(d.getElementById("one-night").nextElementSibling.textContent + " " + d.getElementById("one-night").nextElementSibling.nextElementSibling.textContent);
  assert.match(night, /We advise against a day trip/);
  assert.match(night, /The car drops you at your hotel and leaves\./);
  assert.ok(qa(d).some(([q, a]) => /in one day/.test(q) && a.startsWith("We don't advise it.")) && qa(d).some(([q, a]) => /car stay/.test(q) && a.startsWith("No.")));
});
await check("the Virginia table lists its six towns with miles and drive, Richmond first, and its figures equal the box and the answers", () => {
  const d = load(`${DIR}/nyc-to-virginia.html`);
  const rows = [...d.querySelectorAll("main table tbody tr")].map((tr) => [...tr.children].map((c) => norm(c.textContent)));
  assert.deepEqual(rows, [["Richmond", "About 335 miles", "6 to 7 hours"], ["Virginia Beach", "About 355 miles", "7 to 8 hours"], ["Williamsburg", "About 380 miles", "Close to 8 hours"], ["Norfolk", "About 358 miles", "Close to 8 hours"], ["Charlottesville", "About 343 miles", "About 7 hours"], ["Alexandria", "About 235 miles", "About 5 hours"]]);
  assert.ok(qa(d).some(([, a]) => a.startsWith("About 335 miles, 6 to 7 hours with light traffic.")));
});

await check("the five pages share no sentence of 8 or more words in their own copy, apart from the closing line, the box and the lines the plan repeats", () => {
  const SAME = new Set([EXACT, BORDER, "We answer calls and messages 24 hours a day, every day.", "For more than 6 people, email or WhatsApp us before you book.", PRICE, "Distance by road from Midtown Manhattan and the drive with light traffic."]);
  const seen = new Map();
  for (const slug of Object.keys(PAGES)) for (const el of load(`${DIR}/${slug}.html`).querySelectorAll("main .prose p, main .lede, main .loc-card__fact, main caption")) for (const s of sentences(el.textContent)) if (s.split(" ").length >= 8 && !SAME.has(s)) seen.set(s, (seen.get(s) || new Set()).add(slug));
  assert.deepEqual([...seen].filter(([, on]) => on.size > 1).map(([s, on]) => `${[...on].join(", ")}: ${s}`), []);
});
await check("a question these pages ask has the same answer word for word on every page of the site that asks it", () => {
  const asked = new Map();
  for (const f of htmlFiles(ROOT)) for (const [q, a] of qa(load(f))) asked.set(q.toLowerCase(), (asked.get(q.toLowerCase()) || new Set()).add(a));
  assert.deepEqual(Object.keys(PAGES).flatMap((s) => qa(load(`${DIR}/${s}.html`)).map(([q]) => q)).filter((q) => asked.get(q.toLowerCase()).size > 1), []);
});

globalThis.fetch = async () => { throw new Error("network off"); };
Object.assign(process.env, { GOOGLE_MOCK: "true", BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
const { POST } = await import("../api/book.mjs");
const { routeKey, freeKey, signRoute } = await import("../api/_ticket.mjs");
const { nycToUtc } = await import("../api/_trip.mjs");
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 9 * 86400000));
const FROM = "277 Bedford Ave, Brooklyn, NY 11211";
let nonce = 0;
await check("each place a booking link fills in shows a price online through the booking handler with the network off, in every class but Electric Class at Niagara Falls and Toronto, and can be paid online", async () => {
  const places = new Set(Object.keys(PAGES).flatMap((s) => [...load(`${DIR}/${s}.html`).querySelectorAll('main a[href^="/book?"]')].map((a) => new URL(a.getAttribute("href"), ORIGIN).searchParams.get("dropoff")).filter((place) => place !== null)));
  assert.deepEqual([...places].sort(), Object.keys(ROUTES).sort());
  for (const place of places) {
    const [miles, minutes] = ROUTES[place];
    const key = routeKey({ address: FROM }, { address: place }, nycToUtc(DAY, "10:00").toISOString());
    const free = freeKey([{ address: FROM }, { address: place }]);
    const tenths = Math.round(miles * 10);
    const body = { trip_type: "one", date: DAY, time: "10:00", passengers: "2", class: "suv", tip: "0", action: "options", nonce: `nonce-long-pages-${String(++nonce).padStart(5, "0")}`, from_text: FROM, to_text: place, route: signRoute([[key, tenths, minutes, 2000], [free, tenths, minutes]], Date.now()) };
    const got = await (await POST(new Request(`${ORIGIN}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: ORIGIN }, body: JSON.stringify(body) }))).json();
    assert.deepEqual([got.kind, got.pay], ["options", true], `${place}: ${got.reason}`);
    assert.deepEqual(got.classes.filter((c) => c.total_cents === null).map((c) => c.class), NO_ELECTRIC.includes(place) ? ["electric"] : [], place);
  }
});

await check("a pickup in each town of the Virginia page to New York City shows a price online and can be paid, as its answer on rides from Virginia says", async () => {
  const d = load(`${DIR}/nyc-to-virginia.html`);
  assert.ok(qa(d).some(([q, a]) => q === "Can you pick us up in Virginia?" && a === "Yes, for a ride to New York City. Type the Virginia address as the pickup and your New York address as the drop-off. You see the price before you pay."));
  const towns = Object.keys(ROUTES).filter((place) => place.endsWith(", VA"));
  assert.equal(towns.length, 6);
  for (const town of towns) {
    const [miles, minutes] = ROUTES[town], from = `100 Main Street, ${town} 23219`, tenths = Math.round(miles * 10);
    const key = routeKey({ address: from }, { address: FROM }, nycToUtc(DAY, "10:00").toISOString()), free = freeKey([{ address: from }, { address: FROM }]);
    const body = { trip_type: "one", date: DAY, time: "10:00", passengers: "2", class: "suv", tip: "0", action: "options", nonce: `nonce-long-pages-${String(++nonce).padStart(5, "0")}`, from_text: from, to_text: FROM, route: signRoute([[key, tenths, minutes, 2000], [free, tenths, minutes]], Date.now()) };
    const got = await (await POST(new Request(`${ORIGIN}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: ORIGIN }, body: JSON.stringify(body) }))).json();
    assert.deepEqual([got.kind, got.pay], ["options", true], `${town}: ${got.reason}`);
  }
});

if (failures) {
  console.error(`\n${failures} long distance page test(s) failed`);
  process.exit(1);
}
console.log("\nAll long distance page tests passed");
process.exit(0);
