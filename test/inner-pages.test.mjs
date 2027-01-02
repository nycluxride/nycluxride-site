import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const isBook = (a) => /^\/book([?#]|$)/.test(a.getAttribute("href"));
const WHATSAPP = /^https:\/\/wa\.me\/16467750556/;
const CLOSES = [
  "services.html", "fleet.html", "chauffeur-service-nyc.html", "limousine-service-nyc.html", "black-car-service-brooklyn.html",
  "about.html", "faq.html", "locations.html", "blog.html", "schedule.html", "rates.html",
  ...["manhattan", "brooklyn", "queens", "bronx", "staten-island", "financial-district", "soho", "upper-east-side", "upper-west-side", "long-island-city", "jfk-airport", "laguardia-airport", "newark-airport"].map((a) => `locations/${a}.html`),
  "car-service-with-car-seat-nyc.html",
  "corporate-car-service-nyc.html",
  ...["teterboro-airport", "westchester-airport", "hoboken"].map((a) => `locations/${a}.html`),
  "long-distance-car-service.html",
  ...["nyc-to-philadelphia", "nyc-to-boston", "nyc-to-washington-dc", "nyc-to-atlantic-city", "nyc-to-connecticut", "nyc-to-niagara-falls", "nyc-to-toronto", "nyc-to-montreal", "nyc-to-baltimore", "nyc-to-virginia"].map((r) => `long-distance-car-service/${r}.html`),
  "pet-friendly-car-service-nyc.html", "extra-luggage-car-service-nyc.html", "family-airport-transportation-nyc.html", "holiday-car-service-nyc.html", "hotel-car-service-nyc.html", "black-car-service-nyc.html", "sightseeing-car-service-nyc.html", "luxury-shopping-car-service-nyc.html", "vip-transportation-nyc.html", "cadillac-escalade-chauffeur-service-nyc.html", "conference-transportation-nyc.html", "travel-agency-car-service-nyc.html", "concert-sporting-event-transportation-nyc.html", "private-jet-car-service-nyc.html", "roadshow-transportation-nyc.html", "sprinter-van-service-nyc.html", "cruise-terminal-car-service-nyc.html", "wedding-car-service-nyc.html", "sprinters-and-coach-buses-nyc.html",
  ...["philadelphia-airport", "long-island-macarthur-airport", "stewart-airport", "morristown-airport", "republic-airport", "bradley-airport", "midtown-manhattan"].map((a) => `locations/${a}.html`),
];
const AIRPORT_DISTANCE = ["westchester-airport", "philadelphia-airport", "long-island-macarthur-airport", "stewart-airport", "morristown-airport", "republic-airport", "bradley-airport"].map((a) => `locations/${a}.html`);
const OUTSIDE = [
  "hoboken", "long-island", "hamptons", "westchester-county", "greenwich-ct", "stamford-ct",
  "new-jersey", "jersey-city", "weehawken-north-bergen", "secaucus", "newark-nj", "fort-lee", "edgewater", "englewood", "paramus", "alpine-tenafly", "short-hills-livingston", "morristown", "summit", "princeton",
  "hudson-county-nj", "bergen-county-nj", "essex-county-nj", "morris-county-nj", "passaic-county-nj", "union-county-nj", "middlesex-county-nj", "somerset-county-nj", "monmouth-county-nj", "ocean-county-nj", "mercer-county-nj", "hunterdon-county-nj", "sussex-county-nj", "warren-county-nj", "burlington-county-nj", "camden-county-nj", "gloucester-county-nj", "salem-county-nj", "cumberland-county-nj", "atlantic-county-nj", "cape-may-county-nj",
].map((a) => `locations/${a}.html`);
CLOSES.push(...OUTSIDE.filter((f) => !CLOSES.includes(f)));

function htmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".git", "scripts", "test", "assets", "fleet", "cdn-cgi"].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...htmlFiles(full));
    else if (name.endsWith(".html")) out.push(relative(ROOT, full));
  }
  return out.sort();
}

const norm = (s) => s.replace(/\s+/g, " ").trim();
const sentences = (s) => (norm(s).match(/[^.!?]+[.!?]+(?=\s|$)/g) || []).length;

function read(file) {
  const { document } = new JSDOM(readFileSync(join(ROOT, file), "utf8")).window;
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((n) => JSON.parse(n.textContent))
    .flatMap((b) => b["@graph"] || [b]);
  return { document, ld };
}

function visibleFaq(document) {
  return [...document.querySelectorAll("main details")].filter((d) => !d.closest("#book-form")).map((d) => {
    const body = d.cloneNode(true);
    const q = norm(body.querySelector("summary").textContent);
    body.querySelector("summary").remove();
    return [q, norm(body.textContent)];
  });
}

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

const files = htmlFiles(ROOT);
const pages = new Map(files.map((f) => [f, read(f)]));
const locations = files.filter((f) => f.startsWith("locations/"));
const posts = files.filter((f) => f.startsWith("blog/"));

check("there are 63 location pages and 17 blog posts", () => {
  assert.equal(locations.length, 63);
  assert.equal(posts.length, 17);
});

for (const [file, { document, ld }] of pages) {
  const faq = ld.filter((n) => [].concat(n["@type"]).includes("FAQPage"));
  if (!faq.length && !file.startsWith("locations/")) continue;
  check(`${file}: FAQPage questions and answers equal the visible questions, in order`, () => {
    assert.equal(faq.length, 1, `${faq.length} FAQPage nodes`);
    const marked = faq[0].mainEntity.map((q) => [q.name, q.acceptedAnswer.text]);
    const shown = visibleFaq(document);
    assert.ok(shown.length >= 4, `only ${shown.length} visible questions`);
    assert.deepEqual(marked, shown);
  });
}

check("no page uses the retired rate board component", () => {
  const hits = files.filter((f) => pages.get(f).document.querySelector(".rate-board, .rate-row"));
  assert.deepEqual(hits, []);
});

const AIRPORT_HOME = { "locations/jfk-airport.html": "jfk", "locations/laguardia-airport.html": "lga", "locations/newark-airport.html": "ewr", "locations/teterboro-airport.html": "teb" };
const AIRPORT_LABELS = { jfk: "John F. Kennedy (JFK)", lga: "LaGuardia (LGA)", ewr: "Newark Liberty (EWR)", teb: "Teterboro (TEB)" };
const ROUTE_HREF = (name) => {
  const [from, to] = norm(name).split(" to ");
  const side = AIRPORT_OF(from) ? ["pickup", AIRPORT_OF(from)] : ["dropoff", AIRPORT_OF(to)];
  return `/book?${side[0]}=${encodeURIComponent(AIRPORT_LABELS[side[1]])}`;
};
const AIRPORT_OF = (name) => (/\bJFK\b/.test(name) ? "jfk" : /LaGuardia/.test(name) ? "lga" : /Newark/.test(name) ? "ewr" : /Teterboro/.test(name) ? "teb" : null);
const T1_LABELS = ["Airport price", "Free waiting", "By the hour", "Child seats", "Booking ahead"];
const T1_AIRPORT = ["Where we meet you", "Flight tracking", "Airport price", "Free waiting", "Child seats", "Booking ahead"];
const T1_PRIVATE = ["Your FBO", "Airport price", "Child seats", "Dogs", "Booking ahead"];
const T1_DISTANCE_AIRPORT = ["Where we meet you", "Flight tracking", "Your price", "Free waiting", "Child seats", "Booking ahead"];
const T1_OUTSIDE = ["Your price", "Free waiting", "Child seats", "Dogs", "Booking ahead"];
const T1_PRIVATE_DISTANCE = ["Your FBO", "Your price", "Child seats", "Dogs", "Booking ahead"];
const T1_UNLISTED_AIRPORT = T1_DISTANCE_AIRPORT;
const T1_OWN = {
  "locations/morristown-airport.html": T1_PRIVATE_DISTANCE,
  "locations/republic-airport.html": T1_PRIVATE_DISTANCE,
  "locations/philadelphia-airport.html": T1_UNLISTED_AIRPORT,
  "locations/bradley-airport.html": T1_UNLISTED_AIRPORT,
};
const T1_FOR = (file, home) => (home === "teb" ? T1_PRIVATE : home ? T1_AIRPORT : T1_OWN[file] || (AIRPORT_DISTANCE.includes(file) ? T1_DISTANCE_AIRPORT : OUTSIDE.includes(file) ? T1_OUTSIDE : T1_LABELS));

const FIXED_ROWS = { "locations/westchester-airport.html": { "Westchester Airport to Midtown Manhattan rates": "/rates#airport-hpn" } };
for (const file of locations.filter((f) => AIRPORT_DISTANCE.includes(f) || OUTSIDE.includes(f))) {
  const { document } = pages.get(file);
  const fixed = FIXED_ROWS[file] || {};
  check(`${file}: one trips list, each row to the distance rates with no figures${Object.keys(fixed).length ? ", apart from the trip to Manhattan at the Westchester price" : ""}, and no other flat airport row`, () => {
    const h = [...document.querySelectorAll("main h2")].find((n) => /^(Trips from|To the airports from)/.test(n.textContent.trim()));
    assert.ok(h, "no trips heading");
    let n = h.nextElementSibling;
    while (n && !n.matches("ul.ledger")) n = n.nextElementSibling;
    assert.ok(n, "no trips list after the heading");
    const rows = [...n.querySelectorAll("a.ledger__row")];
    assert.ok(rows.length >= 4, `${rows.length} rows`);
    for (const r of rows) {
      assert.doesNotMatch(r.textContent, /\$\s*\d/);
      assert.equal(norm(r.querySelector(".ledger__name .sr-only")?.textContent || ""), "rates", `${norm(r.textContent)}: no sr-only rates`);
      assert.equal(r.getAttribute("href"), fixed[norm(r.querySelector(".ledger__name").textContent)] || "/rates#distance", norm(r.textContent));
    }
    assert.deepEqual(rows.filter((r) => r.getAttribute("href") !== "/rates#distance").map((r) => norm(r.querySelector(".ledger__name").textContent)), Object.keys(fixed));
    assert.equal(document.querySelectorAll(`main a[href^="/rates#"]:not([href="/rates#distance"]):not([href="/rates#add-ons"])${Object.values(fixed).map((href) => `:not([href="${href}"])`).join("")}`).length, 0, "a flat rate link on a distance priced page");
  });
}

for (const file of locations.filter((f) => !AIRPORT_DISTANCE.includes(f) && !OUTSIDE.includes(f))) {
  const { document } = pages.get(file);
  const home = AIRPORT_HOME[file];
  check(`${file}: ${home === "ewr" ? "one routes list of six trips from the city to this airport" : home ? "one routes list of six trips from this airport" : "airport routes cover the four airports"}, each row to the booking page that prices it, never the Times Square table, with no figures`, () => {
    const h = [...document.querySelectorAll("main h2")].find((n) => /^(Airport routes from|Routes into the city|Routes from LaGuardia|Routes from Teterboro|Routes to Newark from the city)/.test(n.textContent.trim()));
    assert.ok(h, "no airport routes heading");
    let n = h.nextElementSibling;
    while (n && !n.matches("ul.ledger")) n = n.nextElementSibling;
    assert.ok(n, "no route list after the heading");
    const rows = [...n.querySelectorAll("a.ledger__row")];
    for (const r of rows) {
      assert.doesNotMatch(r.textContent, /\$\s*\d/);
      assert.equal(norm(r.querySelector(".ledger__name .sr-only")?.textContent || ""), ", see your price", `${norm(r.textContent)}: no sr-only see your price`);
      assert.ok(home || AIRPORT_OF(r.querySelector(".ledger__name").textContent), `${norm(r.textContent)}: no airport`);
      assert.equal(r.getAttribute("href"), ROUTE_HREF(r.querySelector(".ledger__name").textContent), norm(r.textContent));
    }
    if (home) {
      assert.equal(rows.length, 6);
      if (home === "ewr") for (const r of rows) assert.match(norm(r.querySelector(".ledger__name").textContent), /^\S.* to Newark Liberty, see your price$/, "a row does not run from the city to Newark Liberty");
      else for (const r of rows) assert.ok(norm(r.querySelector(".ledger__name").textContent).startsWith({ jfk: "JFK to ", lga: "LaGuardia to ", teb: "Teterboro to " }[home]), "a row starts at another airport");
      assert.equal(document.querySelectorAll("main ul.ledger").length, 1, "more than one routes list");
    } else {
      assert.ok(rows.length >= 4 && rows.length <= 5, `${rows.length} rows`);
      assert.deepEqual([...new Set(rows.map((r) => new URL(r.getAttribute("href"), "https://www.nycluxride.com").pathname))], ["/book"]);
      assert.deepEqual([...new Set(rows.map((r) => AIRPORT_OF(r.querySelector(".ledger__name").textContent)))].sort(), ["ewr", "jfk", "lga", "teb"]);
      for (const other of document.querySelectorAll("main ul.ledger")) {
        if (other === n) continue;
        for (const r of other.querySelectorAll("a.ledger__row")) assert.equal(AIRPORT_OF(r.querySelector(".ledger__name").textContent), null, `airport row left in the second list: ${norm(r.textContent)}`);
      }
    }
  });
}

for (const file of locations) {
  const { document } = pages.get(file);
  const home = AIRPORT_HOME[file];
  check(`${file}: the sidebar is the rider facts box, first in its grid`, () => {
    const aside = document.querySelector("main aside:not(#bk-side)");
    assert.equal(aside.parentElement.firstElementChild, aside, "the box is not first in its grid");
    assert.ok(aside.nextElementSibling.matches(".prose"), "the prose does not follow the box");
    const h = aside.firstElementChild;
    assert.ok(h.matches("h2.rail__h#lf-h"), "no h2.rail__h first");
    assert.equal(norm(h.textContent), "Before you book");
    assert.equal(aside.getAttribute("aria-labelledby"), "lf-h");
    assert.equal(h.nextElementSibling.tagName, "DL");
    assert.deepEqual([...aside.querySelectorAll(".facts--lead dt")].map((d) => norm(d.textContent)), T1_FOR(file, home));
    assert.equal(aside.querySelector(".eyebrow, .jumps"), null, "the compact box has no Nearby chips");
    assert.ok(aside.querySelector('a[href="/rates"]'), "no See all rates link");
    assert.ok(aside.querySelector('a[href="tel:+16467750556"]'), "no phone link");
    assert.ok([...aside.querySelectorAll("a[href]")].some(isBook), "no Book a car link");
  });
}

check("locations/jfk-airport.html: no table or picker says where each terminal's pickup point is, no paragraph lists the terminals in use, and the page prose still says both pickup points, the curb or the car service pickup area and inside the terminal with meet and greet", () => {
  const { document } = pages.get("locations/jfk-airport.html");
  assert.deepEqual([...document.querySelectorAll("main table, main .tpick, main .pick-say, #pickup-caption")].filter((n) => !n.closest("#book-form")).map((n) => n.outerHTML.slice(0, 80)), []);
  const flat = (s) => norm(s).toLowerCase().replace(/,/g, "");
  const prose = flat([...document.querySelectorAll("main .prose > p, main details p")].map((p) => p.textContent).join(" "));
  assert.doesNotMatch(prose, /terminals 1 4 5 7 and 8/);
  for (const said of ["the exact spot at the curb or the car service pickup area", "Your chauffeur waits inside the terminal near baggage claim with a name sign and takes your bags"]) assert.ok(prose.includes(flat(said)), `"${said}" is not stated in the page prose`);
});

for (const file of posts) {
  const { document } = pages.get(file);
  check(`${file}: no trip form, close block is one paragraph and one rates link`, () => {
    assert.equal(document.querySelectorAll("main form, main input, main select").length, 0, "trip form on a blog post");
    const close = document.querySelector("main .section--close");
    const text = [...close.querySelectorAll("p")].filter((p) => !p.querySelector("a.lnk, a.btn, a.tel") && !p.classList.contains("eyebrow"));
    assert.equal(text.length, 1, `${text.length} text paragraphs`);
    assert.ok(sentences(text[0].textContent) <= 4, "more than four sentences");
    assert.doesNotMatch(text[0].textContent, /moovs\.app/);
    const lnks = [...close.querySelectorAll("a.lnk")];
    assert.deepEqual(lnks.map((a) => [a.getAttribute("href"), norm(a.textContent)]), [["/rates", "See all rates"]]);
    assert.ok(close.querySelector('a[href="tel:+16467750556"]'), "no phone link");
    assert.ok([...close.querySelectorAll("a[href]")].some(isBook), "no Book a car link");
  });
}

for (const file of CLOSES) {
  const { document } = pages.get(file);
  check(`${file}: close block is eyebrow, heading, phone, one line, Book a car and WhatsApp`, () => {
    const close = document.querySelector("main .section--close");
    assert.ok(close, "no close block");
    assert.ok(close.querySelector(".eyebrow"), "no eyebrow");
    assert.equal(close.querySelectorAll("h2").length, 1);
    assert.equal(close.querySelectorAll('a[href="tel:+16467750556"]').length, 1);
    const lines = [...close.querySelectorAll("p")].filter((p) => !p.querySelector("a") && !p.classList.contains("eyebrow"));
    assert.equal(lines.length, 1, `${lines.length} text lines`);
    assert.equal(sentences(lines[0].textContent), file.startsWith("locations") ? 2 : 1);
    const links = [...close.querySelectorAll("a[href]")].filter((a) => !a.href.startsWith("tel:"));
    const reviews = file === "rates.html" || file === "about.html" ? ["Read the reviews on Google Maps (opens in a new tab)"] : [];
    assert.deepEqual(links.map((a) => norm(a.textContent)), ["Book a car", "WhatsApp us", ...reviews]);
    assert.ok(isBook(links[0]), `first link is ${links[0].getAttribute("href")}`);
    assert.match(links[1].href, WHATSAPP);
    assert.equal(close.querySelectorAll("dl").length, 0, "facts list in the close");
  });
}

check("no route row on any page opens an airport column of the Times Square price table: every airport route row goes to the booking page with its airport filled in and says see your price", () => {
  let rows = 0;
  for (const file of htmlFiles(ROOT)) {
    const html = readFileSync(join(ROOT, file), "utf8");
    assert.doesNotMatch(html, /class="ledger__row" href="\/rates#(jfk|lga|ewr|teb)"/, file);
    rows += (html.match(/class="ledger__row" href="\/book\?(pickup|dropoff)=[^"]+"><span class="ledger__name">[^<]*<span class="sr-only">, see your price<\/span>/g) || []).length;
  }
  assert.equal(rows, 70);
});

check("no link opens an airport column of the Times Square price table, whose header row is hidden on phones, so the nine links to the airport prices on the airport, private jet, hotel and Teterboro post pages open the Airport transfers section", () => {
  const hits = [], airport = [];
  for (const file of htmlFiles(ROOT)) {
    const { document } = pages.get(file);
    for (const a of document.querySelectorAll("a[href^='/rates#']")) {
      const hash = a.getAttribute("href").slice(7);
      if (/^(jfk|lga|ewr|teb)$/.test(hash)) hits.push(`${file}: ${hash}`);
      if (hash === "airport" && ["fixed prices by class", "See Newark rates", "See both airports side by side", "Teterboro rates", "rates page"].includes(norm(a.textContent))) airport.push(`${file}: ${norm(a.textContent)}`);
    }
  }
  assert.deepEqual(hits, []);
  assert.deepEqual(airport.filter((x) => !x.startsWith("family-airport-transportation-nyc.html")).sort(), ["blog/teterboro-airport-fbos-manhattan-november-19.html: Teterboro rates", "hotel-car-service-nyc.html: rates page", "locations/jfk-airport.html: fixed prices by class", "locations/laguardia-airport.html: fixed prices by class", "locations/newark-airport.html: See Newark rates", "locations/newark-airport.html: See both airports side by side", "locations/newark-airport.html: fixed prices by class", "locations/teterboro-airport.html: fixed prices by class", "private-jet-car-service-nyc.html: Teterboro rates"]);
  assert.deepEqual(["jfk", "ewr", "teb", "lga"].map((id) => pages.get("rates.html").document.getElementById(id)?.closest("#airport")?.id), ["airport", "airport", "airport", "airport"], "the airport ids stay inside the Airport transfers section");
});

check("family-airport-transportation-nyc.html: each bag count in the cars table stays on one line, as on the fleet page", () => {
  const cells = [...pages.get("family-airport-transportation-nyc.html").document.querySelectorAll("table.rate-table--text tbody td:last-child")];
  assert.deepEqual(cells.map((td) => td.innerHTML), ["2 large", "3 large", "10 large"].map((l, i) => `${i === 2 ? "Up to " : ""}<span class="nowrap">${l}</span>, <span class="nowrap">${["1 small", "2 small", "2 small"][i]}</span>`));
});

if (failures) {
  console.error(`\n${failures} inner page assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll inner page tests passed");
process.exit(0);
