import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { VEHICLES, LUGGAGE_FITS, MEET_AND_GREET_SPRINTER } from "../api/_rates.mjs";
import { SPRINTER_AHEAD, TIP_SHARE } from "../api/_copy.mjs";
import { build, FILE, SLUG, TITLE, FAQ, NOTES, COACHES, coachMessage, fleetPictures, fleetRates, sprinterList } from "../scripts/sprinter-pages.mjs";
import { TEMPLATE } from "../api/_rates-template.mjs";
import { renderRates } from "../api/_rates-page.mjs";
import { FACTORY } from "../api/_book.mjs";
import { pricingDay } from "../api/_prices.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const URL_ = `${ORIGIN}/${SLUG}`;
const LASTMOD = "2027-01-01";
const LINKED = "2027-01-01";
const RATES_DAY = "2027-01-01";
const SEE_ALL = "See every Sprinter on our Sprinters and coach buses page.";
const served = new JSDOM(await renderRates(TEMPLATE, FACTORY, pricingDay())).window.document;
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const html = readFileSync(join(ROOT, FILE), "utf8");
const doc = new JSDOM(html).window.document;
const load = (file) => new JSDOM(readFileSync(join(ROOT, file), "utf8")).window.document;
const graph = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"]);
const meta = (sel) => doc.querySelector(sel)?.getAttribute("content");
const KEYS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven"];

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

check("the page is what scripts/sprinter-pages.mjs builds from this tree, so a second run changes nothing", () => {
  assert.equal(build(), html);
});

check("title, description and Open Graph fit the site's budgets, equal each other and name the lineup from VEHICLES", () => {
  const description = meta('meta[name="description"]');
  assert.equal(norm(doc.title), TITLE);
  assert.equal(TITLE, "Coach Buses and Sprinters for Groups in NYC | NYC LUX RIDE");
  const van = load("sprinter-van-service-nyc.html");
  assert.notEqual(norm(van.title), TITLE);
  assert.ok(!norm(van.title).startsWith("Coach Buses and Sprinters"), "the title leads with what the Sprinter van page lacks");
  assert.ok(TITLE.endsWith(" | NYC LUX RIDE") && TITLE.length <= 59, `${TITLE.length}`);
  assert.ok(description.length <= 154, `${description.length}`);
  assert.equal(description, `${COUNT[KEYS.length]} Sprinters with a chauffeur for 8 to 14 passengers, booked online, and coach buses for 24 to 60 passengers, quote only.`);
  assert.deepEqual([meta('meta[property="og:title"]'), meta('meta[property="og:description"]'), meta('meta[property="og:url"]')], [TITLE, description, URL_]);
  assert.deepEqual([...doc.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")), [URL_]);
  const og = meta('meta[property="og:image"]');
  assert.ok(og.startsWith(`${ORIGIN}/fleet/`) && existsSync(join(ROOT, og.slice(ORIGIN.length + 1))), og);
  assert.equal(meta('meta[property="og:image:alt"]'), doc.querySelector("#sprinter-white-limo img").getAttribute("alt"));
  assert.deepEqual([...doc.querySelectorAll("h1")].map((h) => norm(h.textContent)), ["Luxury Sprinters and coach buses"]);
});

check("every Sprinter of VEHICLES has a card in its order, with its name, seats, its bags, the 4-hour minimum, the fleet card's rates link and a Book button that opens /book with that Sprinter", () => {
  const rates = fleetRates(readFileSync(join(ROOT, "fleet.html"), "utf8"));
  const ratesDoc = load("rates.html");
  const cards = [...doc.querySelectorAll("main article.fleet-card")];
  assert.deepEqual(cards.map((c) => c.id), [...KEYS.filter((k) => VEHICLES[k].seats <= 10), ...KEYS.filter((k) => VEHICLES[k].seats > 10)]);
  const few = { "sprinter-luxury-jet": "3 bags", "sprinter-limo-10": "4 bags", "sprinter-limo": "4 bags", "sprinter-white-limo": "4 bags" };
  for (const card of cards) {
    const v = VEHICLES[card.id];
    const [fits] = LUGGAGE_FITS[card.id];
    assert.equal(fits.small ? "" : `${fits.large} bags`, few[card.id] || "", card.id);
    assert.equal(norm(card.querySelector("h3").textContent), v.name);
    assert.equal(card.dataset.seats, String(v.seats));
    assert.deepEqual([...card.querySelectorAll(".fleet-card__specs li")].map((li) => norm(li.textContent)), [`Up to ${v.seats} passengers`, few[card.id] || `${fits.large} large and ${fits.small} small bags`]);
    assert.equal(v.minHours, 4, card.id);
    assert.deepEqual([...card.querySelectorAll(".fleet-card__feats li")].map((li) => norm(li.textContent)), [`Hourly, ${v.minHours}-hour minimum`]);
    const [rate, ...book] = [...card.querySelectorAll("a")];
    assert.equal(book.length, 1, card.id);
    assert.equal(book[0].getAttribute("href"), `/book?class=sprinter&sprinter=${card.id}`);
    assert.equal(norm(book[0].textContent), `Book the ${v.name}`);
    assert.equal(norm(book[0].querySelector(".sr-only").textContent), `the ${v.name}`);
    assert.equal(rate.getAttribute("href"), rates[card.id], card.id);
    assert.match(rate.getAttribute("href"), new RegExp(`^/rates#sprinter-airport-${card.id.replace(/^sprinter-/, "")}$`));
    assert.ok(ratesDoc.getElementById(rate.getAttribute("href").split("#")[1]), `${rate.getAttribute("href")} exists on /rates`);
    assert.equal(norm(rate.textContent), `See rates for the ${v.name}`);
  }
});

check("each card shows the photo that the fleet page's card for that Sprinter shows, with the first card eager and every file on disk", () => {
  const pictures = fleetPictures(readFileSync(join(ROOT, "fleet.html"), "utf8"));
  const cards = [...doc.querySelectorAll("main article.fleet-card")];
  cards.forEach((card, i) => {
    const pic = card.querySelector("picture");
    const want = new JSDOM(`<div>${pictures[card.id]}</div>`).window.document.querySelector("picture");
    assert.deepEqual([...pic.querySelectorAll("source")].map((s) => [s.type, s.srcset, s.sizes]), [...want.querySelectorAll("source")].map((s) => [s.type, s.srcset, s.sizes]), card.id);
    const [img, ref] = [pic.querySelector("img"), want.querySelector("img")];
    assert.deepEqual(["src", "width", "height", "alt"].map((a) => img.getAttribute(a)), ["src", "width", "height", "alt"].map((a) => ref.getAttribute(a)), card.id);
    assert.equal(img.getAttribute("fetchpriority"), i === 0 ? "high" : ref.getAttribute("fetchpriority"), card.id);
    assert.equal(img.getAttribute("loading"), i === 0 ? null : ref.getAttribute("loading"), card.id);
    for (const src of [img.getAttribute("src"), ...[...pic.querySelectorAll("source")].flatMap((s) => s.srcset.split(", ").map((x) => x.split(" ")[0]))]) assert.ok(existsSync(join(ROOT, src.slice(1))), src);
  });
});

check("the 8 and 10 seat Sprinters carry the two SUVs note, the 14 seat Sprinters the three SUVs note, once in each group and in the FAQ", () => {
  const said = (id) => [...doc.getElementById(id).closest("section").querySelectorAll("p")].map((p) => p.textContent.replace(/\s+/g, " ").trim());
  assert.ok(said("seats-10").includes("The Jet Sprinter seats 8. The 10 passenger Limo Sprinter and the White Limo Sprinter seat 10. If a Sprinter is not available, we will send two SUVs."));
  assert.ok(said("seats-14").includes("The Presidential Sprinter, the Executive Luxury Sprinter and the 14 passenger Limo Sprinter seat 14 each. If a Sprinter is not available, we will send three SUVs."));
  const small = doc.getElementById("seats-10");
  const big = doc.getElementById("seats-14");
  assert.deepEqual([...small.querySelectorAll("article")].map((a) => VEHICLES[a.id].seats).filter((n) => n > 10), []);
  assert.deepEqual([...big.querySelectorAll("article")].map((a) => VEHICLES[a.id].seats).filter((n) => n < 12), []);
  assert.equal(NOTES.two, "If a Sprinter is not available, we will send two SUVs.");
  assert.equal(NOTES.three, "If a Sprinter is not available, we will send three SUVs.");
  const lead = (s) => norm(s.querySelector(".prose p").textContent);
  assert.ok(lead(small).endsWith(NOTES.two) && !lead(small).includes(NOTES.three), lead(small));
  assert.ok(lead(big).endsWith(NOTES.three) && !lead(big).includes(NOTES.two), lead(big));
  const inWords = (name) => name.replace(/^Limo Sprinter, (10|14) passengers$/, "$1 passenger Limo Sprinter");
  for (const s of sprinterList()) assert.ok(lead(s.seats <= 10 ? small : big).includes(`the ${inWords(s.name)}`) || lead(s.seats <= 10 ? small : big).includes(`The ${inWords(s.name)}`), s.name);
  assert.deepEqual([lead(small), lead(big)].filter((t) => /Limo Sprinter, 1\d passengers/.test(t)), [], "a name that reads as a list of two inside a sentence");
  assert.equal(norm(doc.body.textContent).split(NOTES.two).length - 1, 1);
  assert.equal(norm(doc.body.textContent).split(NOTES.three).length - 1, 1);
  assert.deepEqual(FAQ.find(([q]) => q === "What if no Sprinter is available?"), ["What if no Sprinter is available?", "For an 8 or 10 seat Sprinter, we will send two SUVs. For a 14 seat Sprinter, we will send three SUVs."]);
});

check("the facts are the owner's: 3 hours ahead, a 4-hour minimum, the bags rule, extra luggage, meet and greet $80 in a Sprinter and tips optional with 100% to the chauffeur", () => {
  const facts = [...doc.querySelectorAll("aside.rail .facts > div")].map((d) => [norm(d.querySelector("dt").textContent), norm(d.querySelector("dd").textContent)]);
  assert.deepEqual(facts, [["Booking ahead", SPRINTER_AHEAD], ["By the hour", "A Sprinter by the hour has a 4-hour minimum."], ["Meet and greet", `$${MEET_AND_GREET_SPRINTER / 100} in a Sprinter`], ["Tips", `Optional, with ${TIP_SHARE.short}`]]);
  assert.equal(MEET_AND_GREET_SPRINTER, 8000);
  const bags = norm(doc.getElementById("h-bags").nextElementSibling.textContent);
  assert.equal(bags, "The Presidential Sprinter and the Executive Luxury Sprinter take 10 large and 2 small bags, or one small bag per seat for a full group. The three Limo Sprinters take 4 bags, and the Jet Sprinter has room for 3. Extra luggage is welcome. Tell us about it in the notes when you book.");
  const text = norm(doc.querySelector("main").textContent);
  const prices = [...text.matchAll(/\$\s*[\d,.]+/g)].map((m) => m[0]);
  assert.deepEqual(prices, ["$80", "$80"], "no price besides meet and greet");
  assert.ok(!/\$\s*\d/.test(JSON.stringify(graph(doc).filter((n) => n["@type"] !== "FAQPage"))));
});

check("no Sprinter price is typed into the page: prices are on /rates and the booking page, both linked", () => {
  const p = norm(doc.getElementById("prices").nextElementSibling.textContent);
  assert.ok(!/\$/.test(p), p);
  assert.equal(p, "The rates page lists the airport and hourly prices of each Sprinter. The booking page shows the total for your trip before you pay.");
  assert.ok(!/own price|different price|same price/i.test(norm(doc.querySelector("main").textContent)), "no claim about how Sprinter prices compare");
  const links = [...doc.getElementById("prices").nextElementSibling.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  assert.deepEqual(links, ["/rates#sprinter-airport", "/book?class=sprinter"]);
  assert.ok(load("rates.html").getElementById("sprinter-airport"), "the rates anchor exists");
});

check("the three coach sizes are listed with Email us and WhatsApp us links whose messages name the size, quote only, with the Mini coach photo", () => {
  const rows = [...doc.querySelectorAll("#coach-sizes > li")];
  assert.deepEqual(rows.map((r) => [r.id, norm(r.querySelector("h3").textContent), norm(r.querySelector(".ledger__note").textContent)]), [
    ["coach-mini", "Mini coach", "24 to 35 passengers"],
    ["coach-standard", "Standard coach bus", "47 to 56 passengers"],
    ["coach-large", "Large coach bus", "55 to 60 passengers"],
  ]);
  rows.forEach((row, i) => {
    const c = COACHES[i];
    const [mail, wa] = row.querySelectorAll("a");
    assert.deepEqual([norm(mail.childNodes[1].textContent), norm(wa.childNodes[1].textContent)], ["Email us", "WhatsApp us"]);
    const m = new URL(mail.getAttribute("href"));
    assert.equal(m.protocol + m.pathname, "mailto:info@nycluxride.com");
    assert.deepEqual([m.searchParams.get("subject"), m.searchParams.get("body")], [`${c.name} quote`, coachMessage(c)]);
    const w = new URL(wa.getAttribute("href"));
    assert.equal(w.origin + w.pathname, "https://wa.me/16467750556");
    assert.equal(w.searchParams.get("text"), coachMessage(c));
    assert.ok(coachMessage(c).includes(c.range) && coachMessage(c).toLowerCase().includes(c.name.toLowerCase()), coachMessage(c));
    assert.deepEqual([wa.getAttribute("target"), wa.getAttribute("rel")], ["_blank", "noopener"]);
  });
  const sec = doc.getElementById("coach-buses");
  assert.equal(sec.querySelectorAll('a[href^="/book"]').length, 0, "no booking link for a coach");
  assert.ok(!/\$/.test(sec.textContent));
  assert.ok(norm(sec.querySelector(".prose p").textContent).startsWith("Coach buses are quote only, with no price and no online payment."));
  const after = [...sec.querySelectorAll(".prose > p")].at(-1);
  assert.equal(norm(after.textContent), "For 14 or fewer passengers, book one of the Sprinters above. For group airport transfers and long trips, see our Sprinter van service page.");
  assert.deepEqual([...after.querySelectorAll("a")].map((a) => [a.getAttribute("href"), norm(a.textContent)]), [["/sprinter-van-service-nyc", "Sprinter van service"]]);
  assert.ok(norm(load("fleet.html").getElementById("luxury-sprinter").textContent).includes("For group airport transfers and long trips, see our Sprinter van service page."), "the van sentence is the fleet page's own");
  const img = sec.querySelector("figure img");
  assert.deepEqual([img.getAttribute("alt"), norm(sec.querySelector("figcaption").textContent)], ["Our black Mini coach", "Mini coach"]);
  for (const f of ["coach-bus-card-300.avif", "coach-bus-card-300.webp", "coach-bus-card-400.avif", "coach-bus-card-400.webp"]) assert.ok(existsSync(join(ROOT, "fleet", f)), f);
});

check("the Mini coach photo is capped at 260 px by the lux CSS, so its 400 px file stays sharp at 1.5x, and its sizes say 260px", () => {
  const fig = doc.querySelector("#coach-buses figure");
  assert.ok(fig.classList.contains("plate--coach"), fig.className);
  assert.equal(fig.getAttribute("style"), null);
  const sizes = [...fig.querySelectorAll("source")].map((s) => s.getAttribute("sizes"));
  assert.deepEqual(sizes, ["260px", "260px"]);
  const href = doc.querySelector('link[rel="stylesheet"][href^="/assets/lux."]').getAttribute("href");
  const css = readFileSync(join(ROOT, href.slice(1)), "utf8");
  assert.equal(css.split(".plate--coach{max-inline-size:260px}").length - 1, 1, href);
  assert.ok(Math.max(...[...fig.querySelectorAll("source")].flatMap((s) => s.srcset.split(", ").map((x) => parseInt(x.split(" ")[1], 10)))) >= 260 * 1.5);
});

check("the JSON-LD says what the page shows: breadcrumb, service and FAQ, with no offer or price", () => {
  const g = graph(doc).filter((n) => n["@type"] !== "WebSite" && n["@type"] !== "LocalBusiness");
  assert.deepEqual(g.map((n) => n["@type"]), ["BreadcrumbList", "Service", "FAQPage"]);
  const crumbs = [...doc.querySelectorAll("nav.crumbs li")].map((li) => [norm(li.textContent), li.querySelector("a")?.getAttribute("href") ?? null]);
  assert.deepEqual(g[0].itemListElement.map((x) => [x.name, x.item]), crumbs.map(([n, h], i) => [n, h ? `${ORIGIN}${h === "/" ? "/" : h}` : URL_]));
  assert.deepEqual([g[1].name, g[1].description, g[1].url], [norm(doc.querySelector("h1").textContent), norm(doc.querySelector(".lede").textContent), URL_]);
  const shown = [...doc.querySelectorAll("main details")].map((d) => [norm(d.querySelector("summary").textContent), norm(d.querySelector(".acc__body").textContent)]);
  assert.deepEqual(g[2].mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
  assert.deepEqual(shown, FAQ);
  assert.ok(!/"(offers?|price|priceSpecification)"/.test(JSON.stringify(g)));
});

check(`sitemap.xml lists the page with lastmod ${LASTMOD}, and the fleet page, the homepage and the Sprinter van page link it`, () => {
  const xml = readFileSync(join(ROOT, "sitemap.xml"), "utf8");
  assert.match(xml, new RegExp(`<url>\\s*<loc>${URL_}</loc>\\s*<lastmod>${LASTMOD}</lastmod>\\s*</url>`));
  for (const [file, where] of [["fleet.html", "#luxury-sprinter"], ["index.html", 'section[aria-labelledby="fleet-h"]'], ["sprinter-van-service-nyc.html", "main"]]) {
    const links = [...load(file).querySelector(where).querySelectorAll(`a[href^="/${SLUG}"]`)];
    assert.ok(links.length >= 1, file);
  }
  const van = [...load("sprinter-van-service-nyc.html").querySelectorAll(`main a[href="/${SLUG}#coach-buses"]`)];
  assert.equal(van.length, 1);
  assert.equal(doc.querySelectorAll('main a[href="/sprinter-van-service-nyc"]').length, 1, "the page links the Sprinter van page back");
});

check(`the rates page, in its file and as the rates function serves it, links the page once in one short line right after the Sprinter airport table, the limousine page links it once at the end of its Sprinter paragraph, and the limousine page carries lastmod ${LINKED} and the rates page ${RATES_DAY}, when their menu and footer gained the new service pages`, () => {
  const linkIn = (d, label) => {
    const links = [...d.querySelectorAll(`main a[href^="/${SLUG}"]`)];
    assert.deepEqual(links.map((a) => [a.getAttribute("href"), norm(a.textContent)]), [[`/${SLUG}`, "Sprinters and coach buses"]], label);
    return links[0];
  };
  for (const [label, d] of [["rates.html", load("rates.html")], ["/rates", served]]) {
    const line = d.getElementById("sprinter-airport").closest(".table-scroll").nextElementSibling;
    assert.equal(linkIn(d, label).parentElement, line, label);
    assert.deepEqual([line.tagName, line.className, norm(line.textContent)], ["P", "prose", SEE_ALL], label);
    assert.ok(line.closest("#airport"), label);
  }
  const limo = load("limousine-service-nyc.html");
  const p = linkIn(limo, "limousine-service-nyc.html").parentElement;
  assert.equal(norm(p.textContent), `You choose the Sprinter when you book, with 8 to 14 seats. The White Limo Sprinter is a white 2026 model with air suspension. ${SEE_ALL}`);
  assert.equal(norm(p.closest("div.prose").querySelector("h2").textContent), "One vehicle for the whole group");
  const xml = readFileSync(join(ROOT, "sitemap.xml"), "utf8");
  for (const [page, day] of [["rates", RATES_DAY], ["limousine-service-nyc", LINKED]]) assert.match(xml, new RegExp(`<url>\\s*<loc>${ORIGIN}/${page}</loc>\\s*<lastmod>${day}</lastmod>\\s*</url>`), page);
});

if (failures) {
  console.error(`\n${failures} sprinters page test(s) failed`);
  process.exit(1);
}
console.log("\nAll sprinters page tests passed");
process.exit(0);
