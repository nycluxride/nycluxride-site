import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const FILE = "extra-luggage-car-service-nyc.html";
const ROUTE = "/extra-luggage-car-service-nyc";
const URL_ = `${ORIGIN}${ROUTE}`;
const TODAY = "2027-01-01";
const LUGGAGE = "We accommodate and help with extra luggage.";
const { LUGGAGE_FITS, CLASSES, VEHICLES, BAG_INCHES, MAX_BAGS } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const { bodyBlocks, measure } = await import(pathToFileURL(join(ROOT, "test", "uniqueness-lib.mjs")).href);
const WORDS = JSON.parse(readFileSync(join(ROOT, "test/fixtures/prose-words.json"), "utf8"));

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const load = (f) => new JSDOM(read(f)).window.document;
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const HTML = read(FILE);
const doc = load(FILE);
const pet = load("pet-friendly-car-service-nyc.html");
const graphs = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent));
const nodes = (d) => graphs(d).flatMap((g) => g["@graph"] || [g]);
const meta = (d, sel) => d.querySelector(sel)?.getAttribute("content");

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

function copyText(d) {
  const body = d.body.cloneNode(true);
  for (const n of body.querySelectorAll("script, style, svg, #book-form")) n.remove();
  return body;
}
const mainCopy = copyText(doc).querySelector("main");
const blocks = [...mainCopy.querySelectorAll("p, li, dd, dt, summary, h1, h2, h3")].filter((el) => !el.querySelector("p, li, dd, dt, h2, h3")).map((el) => norm(el.textContent)).filter(Boolean);
const sentences = (t) => norm(t).split(/(?<=[.?!])\s+(?=[A-Z0-9"])/).filter((s) => s.split(" ").length >= 2);
const ldStrings = [];
(function walk(v) {
  if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === "object") Object.values(v).forEach(walk);
  else if (typeof v === "string" && /\s/.test(v) && !/^https?:/.test(v)) ldStrings.push(v);
})(graphs(doc));
const metas = [...doc.querySelectorAll('meta[name="description"], meta[property^="og:"]')].map((m) => m.getAttribute("content")).filter((v) => /\s/.test(v));
const allCopy = [doc.title, ...metas, ...ldStrings, ...blocks];

check("the page has one canonical to its own route, is indexable and keeps the title, description and Open Graph copies in step", () => {
  assert.deepEqual([...doc.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")), [URL_]);
  assert.equal(meta(doc, 'meta[name="robots"]'), "max-image-preview:large");
  assert.equal(doc.title, "Airport Car Service with Extra Luggage NYC | NYC LUX RIDE");
  assert.equal(meta(doc, 'meta[property="og:title"]'), doc.title);
  assert.equal(meta(doc, 'meta[property="og:description"]'), meta(doc, 'meta[name="description"]'));
  assert.equal(meta(doc, 'meta[property="og:url"]'), URL_);
  assert.ok(meta(doc, 'meta[name="description"]').length <= 160);
  assert.ok(existsSync(join(ROOT, new URL(meta(doc, 'meta[property="og:image"]')).pathname)), "share image on disk");
  assert.deepEqual([...doc.querySelectorAll("h1")].map((h) => norm(h.textContent)), ["Car service with extra luggage in NYC"]);
});

check("the head loads the same fonts, styles, scripts and icons as the pet page, and the header, footer, action bar and booking form are the pet page's word for word", () => {
  const strip = (d) => [...d.head.querySelectorAll('link[rel="preload"]:not([as="image"]), link[rel="stylesheet"], script[src], link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"], meta[name="theme-color"], meta[name="viewport"]')].map((n) => n.outerHTML);
  assert.deepEqual(strip(doc), strip(pet));
  for (const sel of ["header.site-header", "footer.site-footer", "nav.actionbar", "#book-form", "body > svg"]) assert.equal(doc.querySelector(sel).outerHTML, pet.querySelector(sel).outerHTML, sel);
  assert.equal(doc.querySelector('.site-nav a[aria-current="true"]').getAttribute("href"), "/services");
  assert.equal(graphs(doc)[0] && JSON.stringify(graphs(doc)[0]), JSON.stringify(graphs(pet)[0]), "the WebSite and LocalBusiness block");
});

check("the only image preload is the banner photo itself, at high priority, with the banner's own AVIF srcset and sizes", () => {
  const preloads = [...doc.head.querySelectorAll('link[rel="preload"][as="image"]')];
  assert.equal(preloads.length, 1);
  const [link] = preloads;
  const source = doc.querySelector("section.banner.banner--book picture source[type=\"image/avif\"]");
  assert.equal(link.getAttribute("type"), "image/avif");
  assert.equal(link.getAttribute("fetchpriority"), "high");
  assert.equal(link.getAttribute("imagesrcset"), source.getAttribute("srcset"));
  assert.equal(link.getAttribute("imagesizes"), source.getAttribute("sizes"));
  assert.ok(source.getAttribute("srcset").split(", ").some((c) => c.startsWith(`${link.getAttribute("href")} `)), "href is one of the banner candidates");
  assert.ok(!doc.head.innerHTML.includes("page-contact"), "no unused photo is fetched");
});

check("the banner reuses the page-schedule photo with its twin, alt text and Business Premium SUV caption", () => {
  const banner = doc.querySelector("section.banner.banner--book");
  assert.equal(banner.dataset.photo, "page-schedule");
  const img = banner.querySelector("picture img");
  assert.equal(img.getAttribute("src"), "/fleet/page-schedule-900.webp");
  assert.ok(existsSync(join(ROOT, "fleet/page-schedule-900.webp")));
  assert.match(img.getAttribute("alt"), /luggage/);
  assert.ok(banner.querySelector("img.plate__twin").getAttribute("src").startsWith("data:image/webp;base64,"));
  assert.equal(norm(banner.querySelector("figcaption").textContent), "Cadillac Escalade ESV Business Premium SUV");
});

check("the breadcrumb trail and its JSON-LD are Home, Services, Extra luggage car service", () => {
  const visible = [...doc.querySelectorAll("nav.crumbs li")].map((li) => [norm(li.textContent), li.querySelector("a")?.getAttribute("href") ?? null]);
  assert.deepEqual(visible, [["Home", "/"], ["Services", "/services"], ["Extra luggage car service", null]]);
  const crumbs = nodes(doc).find((n) => n["@type"] === "BreadcrumbList");
  assert.deepEqual(crumbs.itemListElement.map((x) => [x.name, x.item]), [["Home", `${ORIGIN}/`], ["Services", `${ORIGIN}/services`], ["Extra luggage car service", URL_]]);
  const service = nodes(doc).find((n) => n["@type"] === "Service");
  assert.equal(service.url, URL_);
  assert.equal(service.provider["@id"], `${ORIGIN}/#organization`);
});

check("the FAQPage JSON-LD equals the visible questions and answers, in order", () => {
  const faq = nodes(doc).find((n) => n["@type"] === "FAQPage");
  assert.equal(faq.url, URL_);
  const ld = faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]);
  const seen = [...doc.querySelectorAll("#faq details.acc")].map((d) => [norm(d.querySelector("summary").textContent), norm(d.querySelector(".acc__body").textContent)]);
  assert.equal(seen.length, 6);
  assert.deepEqual(ld, seen);
});

const listOf = (fits) => fits.map(({ large, medium, small }) => {
  const parts = [large && `${large} large`, medium && `${medium} medium`, small && `${small} small`].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
});

check("what fits in each car comes from LUGGAGE_FITS: the sedan list, the SUV list and the Sprinter line, with the seats of CLASSES", () => {
  const lists = [...doc.querySelectorAll("#which-car ~ ul")].slice(0, 2).map((ul) => [...ul.querySelectorAll("li")].map((li) => norm(li.textContent)));
  assert.deepEqual(lists, [listOf(LUGGAGE_FITS.sedan), listOf(LUGGAGE_FITS.suv)]);
  assert.deepEqual(LUGGAGE_FITS.first, LUGGAGE_FITS.sedan);
  assert.deepEqual(LUGGAGE_FITS.electric, LUGGAGE_FITS.sedan);
  assert.deepEqual(LUGGAGE_FITS.premium, LUGGAGE_FITS.suv);
  assert.deepEqual(LUGGAGE_FITS.vip, LUGGAGE_FITS.suv);
  const text = norm(mainCopy.textContent);
  const [van] = LUGGAGE_FITS.sprinter;
  const [limo, jet] = ["sprinter-limo", "sprinter-luxury-jet"].map((k) => LUGGAGE_FITS[k][0].large);
  assert.ok(text.includes(`In the Luxury Sprinter class, the Presidential Sprinter and the Executive Luxury Sprinter take ${van.large} large and ${van.small} small bags, or one small bag for each seat. The three Limo Sprinters take ${limo} bags, and the Jet Sprinter has room for ${jet}.`));
  assert.ok(text.includes(`car takes up to ${CLASSES.sedan.seats} passengers and one of these mixes of bags:`));
  assert.ok(text.includes(`takes up to ${CLASSES.suv.seats} passengers and one of these:`));
  for (const key of Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter")) assert.deepEqual(LUGGAGE_FITS[key], ["sprinter-presidential", "sprinter-executive"].includes(key) ? [van, { large: 0, medium: 0, small: VEHICLES[key].seats }] : [{ large: key === "sprinter-luxury-jet" ? jet : limo, medium: 0, small: 0 }], key);
});

check("the Suburban, Escalade and Sprinter answers and the large suitcase line come from LUGGAGE_FITS, CLASSES and VEHICLES", () => {
  const ans = (id) => norm(doc.getElementById(id).querySelector(".acc__body").textContent);
  const [suv] = LUGGAGE_FITS.suv;
  const [van] = LUGGAGE_FITS.sprinter;
  assert.equal(ans("q-suv-bags"), `${suv.large} large and ${suv.small} small bags, with up to ${CLASSES.suv.seats} passengers. That is the ${CLASSES.suv.name}, a ${VEHICLES["suv-suburban"].model}, and the ${CLASSES.premium.name}, a ${VEHICLES.premium.model}. The list on this page gives the other mixes.`);
  const seats = [...new Set(Object.values(VEHICLES).filter((v) => v.cls === "sprinter").map((v) => v.seats))].sort((a, b) => a - b);
  assert.equal(ans("q-sprinter-bags"), `${van.large} large and ${van.small} small bags, or one small bag for each seat, in the Presidential and Executive Luxury Sprinters. A Limo Sprinter takes ${LUGGAGE_FITS["sprinter-limo"][0].large} bags, and the Jet Sprinter has room for ${LUGGAGE_FITS["sprinter-luxury-jet"][0].large}. Our Sprinters seat ${seats.slice(0, -1).join(", ")} or ${seats.at(-1)} passengers, by model.`);
  const most = Math.max(...["sedan", "electric", "first", "suv", "premium", "vip"].flatMap((k) => LUGGAGE_FITS[k].map((r) => r.large)));
  assert.equal(most, 3);
  assert.ok(norm(mainCopy.textContent).includes(`Four or more large suitcases need one, since no car or SUV takes more than ${most}.`));
});

check("the Sprinter seats and SUV models match VEHICLES", () => {
  const text = norm(mainCopy.textContent);
  const seats = Object.fromEntries(Object.values(VEHICLES).filter((v) => v.cls === "sprinter").map((v) => [v.name, v.seats]));
  assert.equal(seats["Jet Sprinter"], 8);
  assert.ok(text.includes("The Jet Sprinter has 8 seats."));
  assert.deepEqual([seats["Limo Sprinter, 10 passengers"], seats["White Limo Sprinter"]], [10, 10]);
  assert.ok(text.includes("The Limo Sprinter for 10 passengers and the White Limo Sprinter have 10."));
  assert.deepEqual([seats["Presidential Sprinter"], seats["Executive Luxury Sprinter"], seats["Limo Sprinter, 14 passengers"]], [14, 14, 14]);
  assert.ok(text.includes("The Presidential Sprinter, the Executive Luxury Sprinter and the Limo Sprinter for 14 passengers have 14."));
  const suvs = Object.values(VEHICLES).filter((v) => v.cls === "suv").map((v) => v.model);
  assert.deepEqual(suvs, ["Chevrolet Suburban or similar", "GMC Denali", "Lincoln Navigator"]);
  assert.ok(text.includes(`the Business SUV can be a ${suvs[0]}, a ${suvs[1]} or a ${suvs[2]}, and you choose which one.`));
  assert.ok(text.includes(`The Business Premium SUV is a ${VEHICLES.premium.model}.`));
});

check("the bag sizes, the per-size limit and the rail facts come from BAG_INCHES, MAX_BAGS and CLASSES", () => {
  const text = norm(mainCopy.textContent);
  const [l, m, s] = ["large", "medium", "small"].map((k) => BAG_INCHES[k].join(" x "));
  assert.ok(text.includes(`A large suitcase is up to ${l} inches. A medium one is up to ${m} inches, and a small one is up to ${s} inches.`));
  assert.ok(text.includes(`You can choose up to ${MAX_BAGS} of each size.`));
  const rail = Object.fromEntries([...doc.querySelectorAll("aside.rail dt")].map((dt) => [norm(dt.textContent), norm(dt.nextElementSibling.textContent)]));
  const first = (k) => LUGGAGE_FITS[k][0];
  assert.deepEqual(rail, {
    Bags: `Free. Up to ${MAX_BAGS} of each size on one booking.`,
    Cars: `${CLASSES.sedan.name}, ${CLASSES.electric.name} and ${CLASSES.first.name}: ${CLASSES.sedan.seats} passengers with ${first("sedan").large} large and ${first("sedan").small} small bag.`,
    SUVs: `${CLASSES.suv.name} and ${CLASSES.premium.name}: ${CLASSES.suv.seats} passengers with ${first("suv").large} large and ${first("suv").small} small bags.`,
    Sprinters: `${CLASSES.sprinter.name}: up to ${CLASSES.sprinter.seats} passengers with ${first("sprinter").large} large and ${first("sprinter").small} small bags, or fewer in a Jet or Limo Sprinter.`,
    "Booking ahead": "30 minutes online, 90 for First Class, 3 hours for a Sprinter. Sooner by email or WhatsApp if a car is free.",
  });
  assert.equal(rail["Booking ahead"], norm([...pet.querySelectorAll("aside.rail dt")].find((dt) => norm(dt.textContent) === "Booking ahead").nextElementSibling.textContent));
});

check("the booking form on the page asks the same bag sizes the FAQ answer and the booking page name", () => {
  const book = load("book.html");
  assert.deepEqual([...book.querySelectorAll("#bk-bags label")].map((x) => norm(x.textContent)), ["Large suitcase", "Medium suitcase", "Small suitcase or hand carry"]);
  assert.equal(book.getElementById("bk-bags-large").options.length - 1, MAX_BAGS);
  assert.equal(norm(book.getElementById("bk-party").querySelector("h3").textContent), "Passengers and luggage");
  assert.equal(norm(book.getElementById("bk-view").textContent), "View prices");
  assert.ok(norm(book.getElementById("bk-meet-h").textContent).includes("Your driver waits inside near baggage claim with a name sign."));
  assert.ok(norm(book.getElementById("bk-meet-no").parentNode.textContent).includes("Your driver confirms the exact spot by phone or WhatsApp once you have your bags."));
  assert.ok(norm(book.getElementById("bk-notes-h").textContent).includes("large luggage"));
});

check("no dollar figure on the page outside the booking form: prices live on /rates, and the page links there", () => {
  assert.deepEqual(allCopy.filter((t) => /\$\s*\d/.test(t)), []);
  assert.ok(doc.querySelector('main a[href="/rates#add-ons"]') && doc.querySelector('aside.rail a[href="/rates"]'));
  const rates = load("rates.html");
  assert.ok(rates.getElementById("add-ons"));
  assert.equal(norm([...rates.querySelectorAll("#add-ons dt")].find((dt) => norm(dt.textContent) === "Bags").nextElementSibling.textContent), "Free. We accommodate and help with extra luggage");
});

check("the owner's luggage line is said once outside the booking form, plus once in its FAQ answer", () => {
  const text = norm(mainCopy.textContent);
  assert.equal(text.split(LUGGAGE).length - 1, 2);
  assert.ok(norm(doc.getElementById("q-bag-help").querySelector(".acc__body").textContent).startsWith(`Yes. ${LUGGAGE}`));
});

check("plain copy: no em dash, en dash or semicolon in the title, metas, JSON-LD, visible copy or copy attributes", () => {
  const attrs = [...mainCopy.querySelectorAll("[alt], [aria-label], [title], [placeholder]")].flatMap((el) => ["alt", "aria-label", "title", "placeholder"].map((a) => el.getAttribute(a)).filter(Boolean));
  assert.deepEqual([...allCopy, ...attrs].filter((t) => /[—–;]/.test(t)), []);
});

check("plain copy: no word of the fail list, outside the owner's luggage line", () => {
  const fail = WORDS.fail.map(([name, source, flags]) => [name, new RegExp(source, flags || "i")]);
  const hits = allCopy.flatMap((t) => fail.filter(([, re]) => re.test(t.split(LUGGAGE.slice(0, -1)).join(" "))).map(([name]) => `${name}: ${t.slice(0, 80)}`));
  assert.deepEqual(hits, []);
});

check("plain copy: no X, not Y, no comma so or comma which, no paragraph with every twice and at most one rather than or instead", () => {
  assert.deepEqual(allCopy.filter((t) => /, not (a |an |the |by |from |at |on )?[a-z]+/i.test(t) || /, so (?!that\b)[a-z]+/i.test(t) || /, which\b/i.test(t)), []);
  assert.deepEqual(allCopy.filter((t) => (t.match(/\bevery\b/gi) || []).length > 1), []);
  assert.ok((norm(mainCopy.textContent).match(/\b(rather than|instead)\b/gi) || []).length <= 1);
  assert.deepEqual(allCopy.filter((t) => /\b(sits|stands|holds|fills|closes|decides?|behaves?|settles?)\b/i.test(t)), []);
});

check("the free waiting and flight tracking sentences use the site's approved forms", () => {
  const free = ["You get 45 minutes of free waiting after a domestic landing and 60 minutes after an international landing."];
  const track = ["We track your flight and move the pickup if it lands early or late."];
  const all = blocks.flatMap(sentences);
  assert.deepEqual(all.filter((s) => /\bfree\b/i.test(s) && /\bminutes\b/i.test(s) && !free.includes(s) && !/^30 minutes online/.test(s)), []);
  assert.deepEqual(all.filter((s) => /\btrack\b/i.test(s) && /\bflight\b/i.test(s) && !track.includes(s)), []);
  assert.ok(all.includes(free[0]) && all.includes(track[0]));
});

check("no sentence of 8 or more words is said twice in the visible copy of the main content", () => {
  const seen = new Map();
  for (const s of blocks.flatMap(sentences).filter((x) => x.split(" ").length >= 8)) seen.set(s, (seen.get(s) || 0) + 1);
  assert.deepEqual([...seen].filter(([, n]) => n > 1), []);
});

check("the static WhatsApp button in the closing card reads WhatsApp us and the card ends with Book a car and WhatsApp us", () => {
  const close = doc.querySelector("section.section--close");
  assert.equal(norm(close.querySelector("h2").textContent), "Book a car for you and your bags");
  assert.deepEqual([...close.querySelectorAll(".btn-row a")].map((a) => norm(a.textContent)), ["Book a car", "WhatsApp us"]);
  assert.ok(norm(close.textContent).includes("We answer calls and messages 24 hours a day, every day."));
});

check("every internal link of the page goes to a page on disk, and every hash link to an id on that page", () => {
  const bad = [];
  for (const a of doc.querySelectorAll('a[href^="/"]')) {
    const u = new URL(a.getAttribute("href"), ORIGIN);
    if (u.pathname.startsWith("/assets/")) continue;
    const file = u.pathname === "/" ? "index.html" : `${u.pathname.slice(1)}.html`;
    if (!existsSync(join(ROOT, file))) bad.push(a.getAttribute("href"));
    else if (u.hash && !load(file).getElementById(u.hash.slice(1))) bad.push(a.getAttribute("href"));
  }
  assert.deepEqual(bad, []);
  for (const href of ["/book", "/rates#add-ons", "/fleet", "/sprinters-and-coach-buses-nyc", "/long-distance-car-service", "/cruise-terminal-car-service-nyc", "/car-service-with-car-seat-nyc", "/pet-friendly-car-service-nyc", "/locations/jfk-airport", "/sprinter-van-service-nyc", "/family-airport-transportation-nyc"]) assert.ok(doc.querySelector(`main a[href="${href}"]`), href);
});

check("the cruise terminal line names the terminals that page covers", () => {
  assert.match(meta(load("cruise-terminal-car-service-nyc.html"), 'meta[name="description"]'), /Manhattan, Brooklyn and Cape Liberty cruise terminals/);
  assert.ok(norm(mainCopy.textContent).includes("covers the Manhattan, Brooklyn and Cape Liberty terminals."));
});

const sitemap = read("sitemap.xml");
const entries = [...sitemap.matchAll(/<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>\s*<\/url>/g)].map((m) => [m[1], m[2]]);
check(`sitemap.xml lists the page once with lastmod ${TODAY}, in path order, and every entry keeps a lastmod`, () => {
  assert.deepEqual(entries.filter(([loc]) => loc === URL_), [[URL_, TODAY]]);
  assert.equal(entries.length, sitemap.split("<url>").length - 1);
  const paths = entries.map(([loc]) => loc.slice(ORIGIN.length) || "/");
  assert.deepEqual(paths, [...paths].sort((a, b) => (a === "/" ? -1 : b === "/" ? 1 : a < b ? -1 : a > b ? 1 : 0)));
  assert.equal(new Set(paths).size, paths.length);
});

check("the FAQ answer on extra luggage links the new page from its own words, and its text and JSON-LD stay the same", () => {
  const faq = load("faq.html");
  const body = faq.getElementById("q-extra-luggage").querySelector(".acc__body");
  const link = body.querySelector(`a[href="${ROUTE}"]`);
  assert.ok(link, "no link to the luggage page");
  assert.equal(norm(link.textContent), "extra luggage");
  const answer = norm(body.textContent);
  assert.equal(answer, "Yes. We accommodate and help with extra luggage. Each class lists the bags it takes, and the SUVs take more than the sedans. If your bags don't fit, the booking form offers a bigger car, or you can send us the trip.");
  const ld = nodes(faq).find((n) => n["@type"] === "FAQPage").mainEntity.find((q) => q.name === "Do you help with extra luggage?");
  assert.equal(ld.acceptedAnswer.text, answer);
});

check("uniqueness: at least 500 words of body text no other service page shares and at most 30% of its 8-word phrases on any one, and the other service pages keep theirs", () => {
  const SERVICES = ["chauffeur-service-nyc.html", "limousine-service-nyc.html", "black-car-service-brooklyn.html", "car-service-with-car-seat-nyc.html", "corporate-car-service-nyc.html", "long-distance-car-service.html", "pet-friendly-car-service-nyc.html", "private-jet-car-service-nyc.html", "roadshow-transportation-nyc.html", "sprinter-van-service-nyc.html", "cruise-terminal-car-service-nyc.html", "wedding-car-service-nyc.html", "sprinters-and-coach-buses-nyc.html", "family-airport-transportation-nyc.html", "holiday-car-service-nyc.html", "hotel-car-service-nyc.html", "black-car-service-nyc.html", "sightseeing-car-service-nyc.html", "luxury-shopping-car-service-nyc.html", "vip-transportation-nyc.html", "cadillac-escalade-chauffeur-service-nyc.html", "conference-transportation-nyc.html", "travel-agency-car-service-nyc.html", "concert-sporting-event-transportation-nyc.html", FILE];
  const all = new Map(SERVICES.map((f) => [f, bodyBlocks(read(f))]));
  for (const f of SERVICES) {
    const r = measure(f, all.get(f), [...all].filter(([o]) => o !== f));
    assert.ok(r.unique >= 500, `${f}: ${r.unique} unique words`);
    assert.ok(r.shared[0][1] <= 0.3, `${f}: ${(r.shared[0][1] * 100).toFixed(1)}% with ${r.shared[0][0]}`);
  }
});

check("no page gives the 10 large bags of the roomiest Sprinters to every Sprinter: each line says up to, names the Presidential or the Executive Luxury Sprinter or adds fewer in a Jet or Limo Sprinter, and the cards, lists and tables of one van are counted", () => {
  const walk = (dir) => readdirSync(dir).flatMap((name) => {
    if (["node_modules", "test", "assets", "fleet", "portal", "api", "scripts", "dist"].includes(name)) return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name.endsWith(".html") ? [relative(ROOT, full)] : [];
  });
  const roomy = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter" && LUGGAGE_FITS[k][0].large === 10).map((k) => VEHICLES[k].model);
  assert.deepEqual(roomy.length, 2, roomy.join());
  const OWN = { "faq.html": 1, "fleet.html": 4, "index.html": 1, "sprinters-and-coach-buses-nyc.html": 2 };
  const LEAF = "p, li, dd, td, th, figcaption, h1, h2, h3, summary";
  const bad = [], own = {};
  let seen = 0;
  for (const f of walk(ROOT)) {
    const d = load(f), body = copyText(d), strings = [];
    (function dig(v) {
      if (Array.isArray(v)) v.forEach(dig);
      else if (v && typeof v === "object") Object.values(v).forEach(dig);
      else if (typeof v === "string") strings.push(v);
    })(graphs(d));
    const lines = [...[...body.querySelectorAll(LEAF)].filter((el) => !el.querySelector(LEAF)).map((el) => el.textContent), ...[...d.querySelectorAll("title, meta[content]")].map((m) => m.getAttribute("content") || m.textContent), ...strings].map(norm).filter((t) => /\b10 large\b/.test(t));
    for (const t of lines) {
      seen++;
      if (/^10 large(,| and) 2 small( bags)?(, or)?$/.test(t)) own[f] = (own[f] || 0) + 1;
      else for (const s of t.split(/(?<=[.?!])\s+(?=[A-Z])/).filter((x) => /\b10 large\b/.test(x))) if (!/\bup to 10 large\b|Up to 10 large\b/.test(s) && !/or fewer in a Jet or Limo Sprinter/.test(s) && !/Presidential/.test(t)) bad.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(own, OWN);
  assert.ok(seen > 60, String(seen));
});

if (failures) {
  console.error(`\n${failures} luggage page test(s) failed`);
  process.exit(1);
}
console.log("\nAll luggage page tests passed");
process.exit(0);
