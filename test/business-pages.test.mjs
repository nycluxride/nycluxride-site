import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { LUGGAGE_FITS, CLASSES, VEHICLES, MAX_ADVANCE_DAYS } from "../api/_rates.mjs";
import { MAIL } from "../api/_copy.mjs";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const CONFERENCE = "conference-transportation-nyc.html";
const AGENCY = "travel-agency-car-service-nyc.html";
const EVENTS = "concert-sporting-event-transportation-nyc.html";
const SHOW_DAY = "/book?trip-type=hour&hours=4";
const PAGES = {
  [CONFERENCE]: {
    title: "Conference and Convention Transportation NYC | NYC LUX RIDE",
    description: "Cars for conferences and trade shows in New York City. Airport rides, a car by the hour on show days and room for sample cases. Book each guest online.",
    h1: "Conference and convention transportation in NYC",
    lede: "Airport rides for your speakers, a car by the hour on show days and room for the sample cases. Each guest can have their own booking.",
    ids: ["landing", "javits", "show-days", "cases", "speakers"],
    main: SHOW_DAY,
    book: [["/book?trip-type=one&dropoff=655%20West%2034th%20Street%2C%20New%20York%2C%20NY%2010001", "Book a ride to the Javits Center"], [SHOW_DAY, "Book a car for a show day"], ["/book?trip-type=one&pickup=655%20West%2034th%20Street%2C%20New%20York%2C%20NY%2010001&dropoff=John%20F.%20Kennedy%20(JFK)", "Book a ride to JFK"]],
    links: ["/locations/laguardia-airport", "/locations/newark-airport", "/locations/jfk-airport", "/rates#airport", "/rates#add-ons", "/locations/midtown-manhattan", "/locations/secaucus", "/rates#hourly", "/extra-luggage-car-service-nyc#sizes", "/hotel-car-service-nyc", "/roadshow-transportation-nyc", "/black-car-service-nyc"],
    cards: ["/concert-sporting-event-transportation-nyc", "/travel-agency-car-service-nyc", "/sprinters-and-coach-buses-nyc"],
  },
  [AGENCY]: {
    title: "NYC Car Service for Travel Agencies and Hotels | NYC LUX RIDE",
    description: "Book airport rides and cars by the hour in New York City for your clients. Add the guest's name and mobile, and the confirmation and receipt come to you.",
    h1: "NYC car service for travel agencies and hotels",
    lede: "Book a car in New York City for a client in a few minutes. The driver contacts your client, and the confirmation and the receipt come to you.",
    ids: ["steps", "who-gets-what", "several", "rides", "hotels", "talk"],
    main: "/book",
    book: [["/book", "Book for a client"]],
    links: ["/rates#policies", "/rates#add-ons", "/sightseeing-car-service-nyc", "/vip-transportation-nyc", "/cruise-terminal-car-service-nyc", "/long-distance-car-service", "/corporate-car-service-nyc", "/hotel-car-service-nyc#concierges", "/black-car-service-nyc"],
    cards: ["/conference-transportation-nyc", "/sightseeing-car-service-nyc", "/hotel-car-service-nyc"],
  },
  [EVENTS]: {
    title: "Concert and Sporting Event Transportation NYC | NYC LUX RIDE",
    description: "A car to the concert or the game and a corner to meet it after. Drop-off points for Barclays Center, MetLife Stadium, UBS Arena and more. Book online.",
    h1: "Concert and sporting event transportation in NYC",
    lede: "A car to the concert or the game and a car home when it ends. See where cars drop off at each arena and stadium, and agree on a corner for the ride back.",
    ids: ["venues", "each-way-or-hourly", "bags", "after", "groups"],
    main: SHOW_DAY,
    book: [["/book?trip-type=one&dropoff=4%20Pennsylvania%20Plaza%2C%20New%20York%2C%20NY%2010001", "Book a ride to Madison Square Garden"], [SHOW_DAY, "Book a car for the night"]],
    links: ["/locations/midtown-manhattan", "/locations/brooklyn", "/locations/bronx", "/locations/queens", "/locations/secaucus", "/locations/newark-nj", "/locations/long-island", "/locations/upper-west-side", "/rates#hourly", "/limousine-service-nyc", "/sprinters-and-coach-buses-nyc", "/black-car-service-nyc"],
    cards: ["/vip-transportation-nyc", "/conference-transportation-nyc", "/limousine-service-nyc"],
  },
};
const VENUES = [
  ["Madison Square Garden", "A corner we agree on, close to your gate", "/locations/midtown-manhattan", null],
  ["Radio City Music Hall", "A corner we agree on, near 50th Street", "/locations/midtown-manhattan", null],
  ["Barclays Center", "Two zones on Atlantic Avenue and one on Flatbush Avenue by the main entrance", "/locations/brooklyn", "Barclays Center is where Atlantic and Flatbush Avenues meet"],
  ["Yankee Stadium", "Two or three blocks away, on the Grand Concourse or Jerome Avenue", "/locations/bronx", "Meet your car two or three blocks away on the Concourse or Jerome Avenue."],
  ["Citi Field and the tennis center", "A few blocks from the gates, on Roosevelt Avenue", "/locations/queens", "A corner a few blocks out on Roosevelt Avenue"],
  ["Forest Hills Stadium", "A corner we agree on, since the streets around it are narrow", "/locations/queens", "Forest Hills Stadium is on narrow residential streets."],
  ["MetLife Stadium", "Between Lots D and E, at no charge", "/locations/secaucus", "The stadium puts drop-offs and pickups for limousines and car services between Lots D and E, at no charge"],
  ["Prudential Center", "A corner we agree on, a block or two from the arena", "/locations/newark-nj", "Prudential Center"],
  ["UBS Arena", "The north side, by Exit 26D of the Cross Island Parkway", "/locations/long-island", "UBS Arena"],
];

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const docs = new Map();
const load = (f) => docs.get(f) || docs.set(f, new JSDOM(readFileSync(join(ROOT, f), "utf8")).window.document).get(f);
const fileOf = (path) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);
const meta = (d, sel) => d.querySelector(sel)?.getAttribute("content") ?? null;
const graph = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"]);
const prose = (d) => d.querySelector("main aside.rail + .prose.c1-8");
const copy = (d) => { const m = d.querySelector("main").cloneNode(true); for (const n of m.querySelectorAll("#book-form, svg")) n.remove(); return norm(m.textContent); };
const said = (f) => { const d = load(f); return [d.title, meta(d, 'meta[name="description"]'), copy(d), JSON.stringify(graph(d).slice(2))].join("\n"); };
const section = (d, id) => { const out = []; for (let n = d.getElementById(id).nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) out.push(n); return out; };
const sectionText = (d, id) => norm(section(d, id).map((n) => n.textContent).join(" "));
const faq = (d) => [...d.querySelectorAll("main details.acc")].filter((x) => x.querySelector("summary") && x.querySelector(".acc__body")).map((x) => [norm(x.querySelector("summary").textContent), norm(x.querySelector(".acc__body").textContent)]);
const htmlFiles = (dir) => readdirSync(dir).flatMap((name) => {
  if (["node_modules", "test", "assets", "fleet", "portal", "api", "scripts", "dist"].includes(name)) return [];
  const full = join(dir, name);
  return statSync(full).isDirectory() ? htmlFiles(full) : name.endsWith(".html") ? [relative(ROOT, full)] : [];
});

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

for (const [file, p] of Object.entries(PAGES)) {
  const d = load(file), url = `${ORIGIN}/${file.replace(/\.html$/, "")}`;
  check(`${file}: the planned title, description, H1 and lede, with the Open Graph copies, the canonical and a share photo that ships`, () => {
    assert.deepEqual([d.title, meta(d, 'meta[name="description"]'), [...d.querySelectorAll("h1")].map((h) => norm(h.textContent)), norm(d.querySelector("main .lede").textContent)], [p.title, p.description, [p.h1], p.lede]);
    assert.ok(p.title.length <= 65 && p.description.length >= 120 && p.description.length <= 160, `${p.title.length}, ${p.description.length}`);
    assert.deepEqual(["title", "description", "url"].map((k) => meta(d, `meta[property="og:${k}"]`)), [p.title, p.description, url]);
    assert.deepEqual([...d.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")), [url]);
    const photo = meta(d, 'meta[property="og:image"]').slice(ORIGIN.length + 1);
    assert.match(photo, /^fleet\/[a-z0-9-]+\.webp$/);
    assert.ok(existsSync(join(ROOT, photo)) && !readFileSync(join(ROOT, ".vercelignore"), "utf8").split("\n").includes(photo), `${photo} is not deployed`);
    for (const k of ["width", "height", "alt"]) assert.ok(meta(d, `meta[property="og:image:${k}"]`), k);
  });
  check(`${file}: the planned sections in order, each with text under it, then the questions, three cards and the closing block`, () => {
    assert.deepEqual([...prose(d).querySelectorAll(":scope > h2")].map((h) => h.id), p.ids);
    for (const id of p.ids) assert.ok(sectionText(d, id).split(" ").length >= 30, `#${id}: ${sectionText(d, id).split(" ").length} words`);
    const parts = [...d.querySelectorAll("main > section")].slice(1);
    assert.deepEqual(parts.map((s) => s.id || s.className), ["section frame", "faq", "section section--band frame", "section section--close"]);
    assert.deepEqual([...parts[2].querySelectorAll("a.loc-card")].map((a) => a.getAttribute("href")), p.cards);
  });
  check(`${file}: the JSON-LD equals the page: the trail, one Service named by the H1 and described by the lede, and the questions and answers in order, each under 45 words, with no offer, price or rating`, () => {
    const g = graph(d);
    assert.deepEqual(g.find((n) => n["@type"] === "BreadcrumbList").itemListElement.map((x) => [x.name, x.item]), [["Home", `${ORIGIN}/`], ["Services", `${ORIGIN}/services`], [norm(d.querySelector("nav.crumbs li:last-child").textContent), url]]);
    const services = g.filter((n) => n["@type"] === "Service");
    assert.deepEqual(services.map((s) => [s.name, s.description, s.url, s["@id"], s.provider["@id"]]), [[p.h1, p.lede, url, `${url}#service`, `${ORIGIN}/#organization`]]);
    assert.deepEqual(g.find((n) => n["@type"] === "FAQPage").mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), faq(d));
    assert.ok(faq(d).length >= 4);
    assert.deepEqual(faq(d).filter(([, a]) => a.split(" ").length >= 45), []);
    assert.doesNotMatch(JSON.stringify(g), /"(offers?|price[A-Za-z]*|aggregateRating|reviews?|ratingValue)":/);
  });
  check(`${file}: the booking links are the planned ones, the main one is also the closing button, each opens /book with values the form reads, and an address has its street and ZIP code`, () => {
    const links = [...prose(d).querySelectorAll('a[href^="/book"]')];
    assert.deepEqual(links.map((a) => [a.getAttribute("href"), norm(a.textContent), a.className]), p.book.map((l) => [...l, "lnk"]));
    assert.ok(p.book.some(([href]) => href === p.main));
    assert.equal(d.querySelector(".section--close .btn-row a.btn").getAttribute("href"), p.main);
    assert.equal(d.querySelector("aside.rail a.btn").getAttribute("href"), "/book");
    const airports = [...d.querySelectorAll('#bk-places option[data-kind="airport"]')].map((o) => o.getAttribute("value"));
    for (const [href] of p.book) {
      const q = new URL(href, ORIGIN).searchParams;
      assert.deepEqual([...q.keys()].filter((k) => !["trip-type", "hours", "pickup", "dropoff"].includes(k)), [], href);
      if (q.has("hours")) assert.ok(d.querySelector(`#bk-hours option[value="${q.get("hours")}"]`), href);
      for (const end of ["pickup", "dropoff"]) if (q.has(end)) {
        if (!airports.includes(q.get(end))) assert.match(q.get(end), /^\d+ [A-Z].+, New York, NY \d{5}$/);
        assert.equal(q.get("trip-type"), "one", href);
      }
    }
  });
  check(`${file}: the planned links are in the copy, and each link of the page lands on a page on disk and an id on it`, () => {
    const inCopy = [...prose(d).querySelectorAll("a[href^='/']")].map((a) => a.getAttribute("href"));
    assert.deepEqual(p.links.filter((l) => !inCopy.includes(l)), []);
    const broken = [...new Set([...d.querySelectorAll("main a[href^='/']")].map((a) => a.getAttribute("href")))].filter((href) => {
      const u = new URL(href, ORIGIN);
      return !existsSync(join(ROOT, fileOf(u.pathname))) || (u.hash && !load(fileOf(u.pathname)).getElementById(u.hash.slice(1)));
    });
    assert.deepEqual(broken, []);
  });
  check(`${file}: no claim the business can't back: no license, authority, insurance, reviews, years, guarantee, official partner, tickets for sale, fixed price or vehicle count`, () => {
    assert.doesNotMatch(said(file), /licen[cs]e|insur|authority|\bDOT\b|review|rating|\b15 years|guarante|official|\bsponsor|buy tickets|fixed|cheap|best |#1|our fleet of/i);
    assert.doesNotMatch(said(file), /\$|[—–;!]/);
  });
}

check("the questions of these pages are asked on no other page of the site", () => {
  const ours = new Map(Object.keys(PAGES).flatMap((f) => faq(load(f)).map(([q]) => [q.toLowerCase(), f])));
  assert.equal(ours.size, Object.keys(PAGES).reduce((n, f) => n + faq(load(f)).length, 0), "a question is asked on two of these pages");
  assert.deepEqual(htmlFiles(ROOT).filter((f) => !PAGES[f]).flatMap((f) => faq(load(f)).filter(([q]) => ours.has(q.toLowerCase())).map(([q]) => `${f}: ${q}`)), []);
});

check(`${CONFERENCE}: the bag counts are the ones the booking form works with, for sedans, SUVs and each Sprinter`, () => {
  const text = sectionText(load(CONFERENCE), "cases");
  const two = (key) => `${LUGGAGE_FITS[key][0].large} large and ${LUGGAGE_FITS[key][0].small} small`;
  for (const key of ["sedan", "electric", "first"]) assert.ok(text.includes(`A sedan takes ${two(key)}.`), key);
  for (const key of ["suv", "premium", "vip"]) assert.ok(text.includes(`An SUV takes ${two(key)}, with up to ${CLASSES[key].seats} people.`), key);
  for (const key of ["sprinter-presidential", "sprinter-executive"]) assert.ok(text.includes(`The Presidential Sprinter and the Executive Luxury Sprinter take ${two(key)} bags.`), key);
  for (const key of ["sprinter-limo-10", "sprinter-limo", "sprinter-white-limo"]) assert.ok(text.includes(`A Limo Sprinter takes ${LUGGAGE_FITS[key][0].large} bags,`), key);
  assert.ok(text.includes(`the Jet Sprinter has room for ${LUGGAGE_FITS["sprinter-luxury-jet"][0].large}.`));
  assert.deepEqual(Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter").sort(), ["sprinter-executive", "sprinter-limo", "sprinter-limo-10", "sprinter-luxury-jet", "sprinter-presidential", "sprinter-white-limo"]);
});

check(`${CONFERENCE}: the Javits Center has the address of the Midtown page, in the box, and the airport table gives the three distances of the first answer`, () => {
  const d = load(CONFERENCE);
  assert.equal(norm(d.querySelector("aside.rail dd").textContent), "655 West 34th Street, on Eleventh Avenue.");
  assert.ok(copy(load("locations/midtown-manhattan.html")).includes("The Javits Center is at 655 West 34th Street, on Eleventh Avenue."));
  const rows = [...d.querySelectorAll("#landing ~ .table-scroll tbody tr")].map((tr) => [...tr.children].map((c) => norm(c.textContent)));
  assert.deepEqual(rows, [["LaGuardia", "About 9 miles", "About 21 minutes"], ["Newark", "About 16 miles", "About 31 minutes"], ["JFK", "About 18 miles", "About 36 minutes"]]);
  assert.equal(faq(d)[0][1], "LaGuardia, about 9 miles away and 21 minutes with light traffic. Newark is about 16 miles and JFK about 18.");
});

check(`${AGENCY}: it says nothing about commission, agency rates, accounts, one invoice, priority or a partner program, in its text, metas and JSON-LD`, () => {
  assert.doesNotMatch(said(AGENCY), /commission|\bpartner|\baccounts?\b|invoice|priority|net rate|agency rate|special rate|discount|\bIATA\b|credit terms|billed|billing/i);
});

check(`${AGENCY}: the steps use the words of the booking form, the message table matches what /book says, and the hours before pickup stay on the confirmation page`, () => {
  const d = load(AGENCY), form = load("book.html");
  const label = norm(form.querySelector('label[for="bk-r-other"]').textContent);
  assert.deepEqual([...d.querySelectorAll("ol.steps > li strong")].map((s) => norm(s.textContent)), ["Type the trip.", "Choose the car.", `Choose ${label}.`, "Add your reference.", "Pay by card."]);
  assert.match(norm(form.querySelector('label[for="bk-notes"]').textContent), /^Notes for your driver/);
  assert.ok(norm(form.getElementById("bk-other-h").textContent).includes("Your confirmation, receipt and any changes go to your email."));
  assert.doesNotMatch(said(AGENCY).replace(/Free cancellation up to 24 hours before pickup/g, ""), /\d+ hours before/);
  const rows = [...d.querySelectorAll("#who-gets-what ~ .table-scroll tbody tr")].map((tr) => [...tr.children].map((c) => norm(c.textContent)));
  assert.deepEqual(rows, [["Confirmation with the total", "You, by email", "When you book"], ["Receipt", "You, by email", "When you pay"], ["Reminder", "You, by email", "The day before the ride"], ["Driver's name and number", "You, by email", "Shortly before pickup"], ["Driver on the way and at the pickup", "You, by email", "As it happens"], ["Any change", "You, by email", "When the booking changes"], ["Call or message", "Your client, from the driver", "On the day of the ride"]]);
  assert.match(MAIL.reminder.subject, /^Your ride tomorrow/);
  assert.match(MAIL.step.on_the_way.subjectOther, /^The driver for \{passenger\} is on the way/);
  assert.match(MAIL.step.arrived.subjectOther, /\{passenger\}/);
  assert.doesNotMatch(said(AGENCY), /only hears/);
  assert.ok(sectionText(d, "several").includes(`Booking opens up to ${MAX_ADVANCE_DAYS} days ahead`));
  assert.doesNotMatch(said(AGENCY), /client (?:can't|cannot|never|won't|doesn't) see|hide|price is hidden/i);
});

check(`${AGENCY}: the last section links the email address and WhatsApp number of the site`, () => {
  const links = section(load(AGENCY), "talk").flatMap((n) => [...n.querySelectorAll("a[href]")]).map((a) => a.getAttribute("href"));
  assert.deepEqual(links.slice(0, 2), ["mailto:info@nycluxride.com", "https://wa.me/16467750556"]);
});

check(`${EVENTS}: one row for each venue with its place, and the place agrees with the area page the row links`, () => {
  const d = load(EVENTS);
  const rows = [...d.querySelectorAll("#venues ~ .table-scroll tbody tr")].map((tr) => [norm(tr.children[0].textContent), norm(tr.children[1].textContent).replace(/\. See [A-Z][A-Za-z ]+\.$/, ""), tr.children[1].querySelector("a").getAttribute("href")]);
  assert.deepEqual(rows, VENUES.map((v) => v.slice(0, 3)));
  for (const [name, , href, words] of VENUES) if (words) assert.ok(copy(load(fileOf(href))).includes(words), `${name}: ${href} no longer says "${words}"`);
  for (const tr of d.querySelectorAll("#venues ~ .table-scroll tbody tr")) assert.match(norm(tr.children[2].textContent), /^(Under 1 mile, a few minutes|\d+ miles, \d+ minutes)$/);
  assert.ok(sectionText(d, "venues").includes("For Lincoln Center, use Amsterdam Avenue, one block west."));
  assert.ok(copy(load("locations/upper-west-side.html")).includes("one block west, on Amsterdam Avenue."));
  assert.ok(sectionText(d, "after").includes("For the ride home, meet the car a few blocks away from Atlantic and Flatbush Avenues."));
  assert.ok(sectionText(d, "after").includes("The streets around Barclays Center are packed after an event."));
  assert.ok(copy(load("locations/brooklyn.html")).includes("On event nights the streets around the arena are packed"));
  assert.ok(copy(load("locations/essex-county-nj.html")).includes("After a concert or a game at the Prudential Center, pick a corner a block or two away"));
  assert.ok(copy(load("locations/brooklyn.html")).includes("At a corner a few blocks away from Atlantic and Flatbush Avenues, agreed when you book."));
});

check(`${EVENTS}: the two bag limits link the arenas' own pages in a new tab, and no answer carries an outside link`, () => {
  const d = load(EVENTS);
  const links = [...d.querySelectorAll('main a[target="_blank"]')].filter((a) => !a.getAttribute("href").startsWith("https://wa.me/") && !a.closest("#book-form"));
  assert.deepEqual(links.map((a) => [a.getAttribute("href"), a.getAttribute("rel"), norm(a.querySelector(".sr-only").textContent), a.querySelectorAll("svg.icon").length, Boolean(a.closest("details"))]), [["https://www.barclayscenter.com/center-info/a-z-guide", "noopener", "(opens in a new tab)", 1, false], ["https://ubsarena.com/know-before-you-go/", "noopener", "(opens in a new tab)", 1, false]]);
  const text = sectionText(d, "bags");
  for (const limit of ["nothing larger than 10 by 6 by 2 inches", "up to 12 by 12 by 6 inches"]) assert.ok(text.includes(limit), limit);
});

check(`${EVENTS}: outside the box and the links it makes no claim about Sprinters, and gives no notice of closed streets`, () => {
  const d = load(EVENTS), p = prose(d).cloneNode(true);
  for (const a of p.querySelectorAll("a")) a.remove();
  assert.doesNotMatch(`${norm(p.textContent)} ${faq(d).flat().join(" ")}`, /Sprinter|\bbus/i);
  assert.doesNotMatch(said(EVENTS), /\bclosed\b|closure|construction|\bblocked\b|detour/i);
});

if (failures) {
  console.error(`\n${failures} business page test(s) failed`);
  process.exit(1);
}
console.log("\nAll business page tests passed");
process.exit(0);
