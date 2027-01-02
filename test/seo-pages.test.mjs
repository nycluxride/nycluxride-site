import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CHILD_LIMITS } from "../api/_copy.mjs";
import { CHILD_SEAT_CENTS } from "../api/_rates.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const SUFFIX = " | NYC LUX RIDE";
const TITLE_MAX = 65;
const META = [120, 160];
const ANSWER_WORDS = 45;

const PAGES = {
  "holiday-car-service-nyc.html": ["Christmas Lights and NYE Car Service NYC | NYC LUX RIDE", "Holiday car service in NYC", "See the Christmas lights, shop all day or go out on New Year's Eve with your own chauffeur, by the hour, from 3 hours, with no surge pricing."],
  "family-airport-transportation-nyc.html": ["Family Airport Transportation in NYC with Kids | NYC LUX RIDE", "Family airport transportation in NYC", "Airport rides for families to and from JFK, LaGuardia and Newark. Pick a car by seats and bags, add car seats and see your total before you book."],
  "car-service-with-car-seat-nyc.html": ["Car Service with Car Seats NYC, $20 per seat | NYC LUX RIDE", "Car service with car seats in NYC", "Child, infant and booster seats on airport rides, trips and hourly bookings in NYC. $20 per seat for each ride, charged at booking."],
  "locations/jfk-airport.html": ["JFK Chauffeur and Car Service, Fixed Prices | NYC LUX RIDE", "Car service with a chauffeur at JFK Airport", "Chauffeur pickups at every JFK terminal, timed to your flight. Fixed prices by class, hourly bookings, car seats and dogs. Extra luggage welcome."],
  "locations/newark-airport.html": ["Newark Airport Car Service, Fixed Prices | NYC LUX RIDE", "Car service with a chauffeur at Newark Airport", "Pickups at Newark Liberty Terminals A, B and C, timed to your flight, with the total shown before you book. Add child seats. Extra luggage welcome."],
  "locations/laguardia-airport.html": ["LaGuardia Airport Car Service, Fixed Prices | NYC LUX RIDE", "Car service with a chauffeur at LaGuardia Airport", "LaGuardia black car service at a fixed price by class, with curbside pickups, meet and greet, car seats and dogs. Extra luggage welcome."],
  "pet-friendly-car-service-nyc.html": ["Pet Friendly Car Service NYC to JFK, LGA and EWR | NYC LUX RIDE", "Pet friendly car service in NYC", "Ride with your dog to JFK, LaGuardia or Newark in any class. Small and large dogs, service animals free, each dog charged once per booking. Book online."],
  "extra-luggage-car-service-nyc.html": ["Airport Car Service with Extra Luggage NYC | NYC LUX RIDE", "Car service with extra luggage in NYC", "Bags are free. See which car takes your suitcases to JFK, LaGuardia or Newark, from 2 large bags in a sedan to 10 in a Sprinter. Book online."],
  "sprinter-van-service-nyc.html": ["Sprinter Van Airport Transfers NYC for 8 to 14 | NYC LUX RIDE", "Sprinter airport transfers for large families", "A Luxury Sprinter with a chauffeur for large families and groups to JFK, LaGuardia, Newark and Teterboro, with room for up to 10 large bags. Book online."],
  "hotel-car-service-nyc.html": ["Luxury Hotel Car Service NYC and Times Square | NYC LUX RIDE", "Hotel car service in NYC", "A chauffeur from your hotel to the airport, dinner or a day of meetings. Fixed airport prices from the hotel door. Concierges can book for guests."],
  "black-car-service-nyc.html": ["Local Black Car Service NYC, Point to Point | NYC LUX RIDE", "Local black car service in NYC", "A black car and chauffeur between any two addresses in New York City. Your total shows before you pay, with tolls in the price. Book one way or a return."],
  "sightseeing-car-service-nyc.html": ["Sightseeing Car and Driver for a Private NYC Tour | NYC LUX RIDE", "Sightseeing car with a driver in NYC", "Plan your own private city tour. A car or SUV with a chauffeur, by the hour, takes you to the sights you choose and waits. There is no tour guide."],
  "luxury-shopping-car-service-nyc.html": ["Luxury Shopping Transportation NYC by the Hour | NYC LUX RIDE", "Luxury shopping transportation in NYC", "A car and chauffeur by the hour for Madison Avenue, Fifth Avenue and SoHo, or a day at Woodbury Common. Your shopping stays in the trunk between stores."],
  "vip-transportation-nyc.html": ["VIP Transportation NYC in an Unmarked Escalade | NYC LUX RIDE", "VIP transportation in NYC", "Private rides for a guest who wants quiet and good timing. Unmarked cars, a name sign at the airport and a 2026 or 2027 Cadillac Escalade ESV by the hour."],
  "cadillac-escalade-chauffeur-service-nyc.html": ["Cadillac Escalade Chauffeur Service NYC | NYC LUX RIDE", "Cadillac Escalade chauffeur service in NYC", "Book a Cadillac Escalade with a chauffeur in New York City, for an airport ride or by the hour. Two Escalade classes side by side, each for up to 6."],
  "conference-transportation-nyc.html": ["Conference and Convention Transportation NYC | NYC LUX RIDE", "Conference and convention transportation in NYC", "Cars for conferences and trade shows in New York City. Airport rides, a car by the hour on show days and room for sample cases. Book each guest online."],
  "travel-agency-car-service-nyc.html": ["NYC Car Service for Travel Agencies and Hotels | NYC LUX RIDE", "NYC car service for travel agencies and hotels", "Book airport rides and cars by the hour in New York City for your clients. Add the guest's name and mobile, and the confirmation and receipt come to you."],
  "concert-sporting-event-transportation-nyc.html": ["Concert and Sporting Event Transportation NYC | NYC LUX RIDE", "Concert and sporting event transportation in NYC", "A car to the concert or the game and a corner to meet it after. Drop-off points for Barclays Center, MetLife Stadium, UBS Arena and more. Book online."],
  "long-distance-car-service/nyc-to-niagara-falls.html": ["NYC to Niagara Falls Car Service | NYC LUX RIDE", "NYC to Niagara Falls car service", "A private car from New York City to Niagara Falls, on the New York side or the Ontario side. About 400 miles. See your price and book each way online."],
  "long-distance-car-service/nyc-to-toronto.html": ["NYC to Toronto Car Service | NYC LUX RIDE", "NYC to Toronto car service", "A private car from New York City to Toronto, door to door, about 480 miles. Where you cross the border, what papers to check and a stop at the falls."],
  "long-distance-car-service/nyc-to-montreal.html": ["NYC to Montreal Car Service | NYC LUX RIDE", "NYC to Montreal car service", "A private car from New York City to Montreal, about 367 miles and mostly one road. Where to stop, where you cross and how it compares with the train."],
  "long-distance-car-service/nyc-to-baltimore.html": ["NYC to Baltimore Car Service | NYC LUX RIDE", "NYC to Baltimore car service", "A private car from New York City to Baltimore, about 190 miles. Rides to the cruise terminal, Johns Hopkins Hospital and the Inner Harbor. Book online."],
  "long-distance-car-service/nyc-to-virginia.html": ["NYC to Virginia Car Service | NYC LUX RIDE", "NYC to Virginia car service", "Private cars from New York City to Richmond, Williamsburg, Virginia Beach and more. Miles and drive times for each town, and the shorter road to the beach."],
};
const META_SERVICE = ["locations/jfk-airport.html", "locations/newark-airport.html", "locations/laguardia-airport.html"];
const SEAT = `$${CHILD_SEAT_CENTS / 100} per seat`;

const LINKS = [
  ["services.html", "/holiday-car-service-nyc", "holiday car service"],
  ["chauffeur-service-nyc.html", "/holiday-car-service-nyc", "holiday car service"],
  ["locations/brooklyn.html", "/holiday-car-service-nyc", "holiday car service"],
  ["locations/midtown-manhattan.html", "/holiday-car-service-nyc", "holiday car service"],
  ["car-service-with-car-seat-nyc.html", "/family-airport-transportation-nyc", "family airport transportation"],
  ["car-service-with-car-seat-nyc.html", "/family-airport-transportation-nyc#meeting", "family airport transportation"],
  ["locations/jfk-airport.html", "/family-airport-transportation-nyc", "family airport transportation"],
  ["locations/newark-airport.html", "/family-airport-transportation-nyc", "family airport transportation"],
  ["locations/laguardia-airport.html", "/family-airport-transportation-nyc", "family airport transportation"],
  ["extra-luggage-car-service-nyc.html", "/family-airport-transportation-nyc", "family airport transportation"],
  ["sprinter-van-service-nyc.html", "/family-airport-transportation-nyc", "family airport transportation"],
  ["family-airport-transportation-nyc.html", "/car-service-with-car-seat-nyc#two-car-seats", "two car seats in one car"],
  ["family-airport-transportation-nyc.html", "/car-service-with-car-seat-nyc#newborns", "infant seats for newborns"],
  ["family-airport-transportation-nyc.html", "/car-service-with-car-seat-nyc#dogs-kids", "dogs and kids in one car"],
  ["locations/jfk-airport.html", "/car-service-with-car-seat-nyc#two-car-seats", "two car seats in one car"],
  ["locations/newark-airport.html", "/car-service-with-car-seat-nyc#two-car-seats", "two car seats in one car"],
  ["locations/laguardia-airport.html", "/car-service-with-car-seat-nyc#two-car-seats", "two car seats in one car"],
  ["pet-friendly-car-service-nyc.html", "/car-service-with-car-seat-nyc#dogs-kids", "dogs and kids in one car"],
  ["car-service-with-car-seat-nyc.html", "/locations/jfk-airport#seats-h", "JFK"],
  ["car-service-with-car-seat-nyc.html", "/locations/laguardia-airport#seats-h", "LaGuardia"],
  ["car-service-with-car-seat-nyc.html", "/locations/newark-airport#seats-h", "Newark"],
  ["family-airport-transportation-nyc.html", "/locations/jfk-airport#seats-h", "JFK car service with car seats"],
  ["family-airport-transportation-nyc.html", "/locations/laguardia-airport#seats-h", "LaGuardia car service with car seats"],
  ["family-airport-transportation-nyc.html", "/locations/newark-airport#seats-h", "Newark Airport car service with car seats"],
  ["locations/jfk-airport.html", "/pet-friendly-car-service-nyc#crates", "a crate"],
  ["locations/newark-airport.html", "/pet-friendly-car-service-nyc#large-dogs", "A large dog"],
  ["locations/laguardia-airport.html", "/pet-friendly-car-service-nyc", "car service with your dog"],
  ["long-distance-car-service.html", "/pet-friendly-car-service-nyc#long-trips", "riding with a dog"],
  ["sprinter-van-service-nyc.html", "/pet-friendly-car-service-nyc#large-dogs", "pet friendly car service"],
  ["locations/jfk-airport.html", "/extra-luggage-car-service-nyc", "airport car service with extra luggage"],
  ["locations/newark-airport.html", "/extra-luggage-car-service-nyc", "extra luggage"],
  ["fleet.html", "/extra-luggage-car-service-nyc", "extra luggage"],
  ["family-airport-transportation-nyc.html", "/extra-luggage-car-service-nyc", "car service with extra luggage"],
  ["pet-friendly-car-service-nyc.html", "/extra-luggage-car-service-nyc", "car service with extra luggage"],
  ["family-airport-transportation-nyc.html", "/sprinter-van-service-nyc", "Sprinter airport transfers"],
  ["extra-luggage-car-service-nyc.html", "/sprinter-van-service-nyc", "Sprinter airport transfers"],
  ["faq.html", "/sprinter-van-service-nyc", "Luxury Sprinter"],
  ["pet-friendly-car-service-nyc.html", "/sprinter-van-service-nyc", "Luxury Sprinter"],
  ["corporate-car-service-nyc.html", "/hotel-car-service-nyc", "hotel car service"],
  ["locations/midtown-manhattan.html", "/hotel-car-service-nyc", "hotel car service"],
  ["holiday-car-service-nyc.html", "/hotel-car-service-nyc#times-square", "hotel car service"],
  ["hotel-car-service-nyc.html", "/holiday-car-service-nyc#new-years-eve", "holiday car service"],
  ["locations/newark-airport.html", "/rates#airport", "See both airports side by side"],
  ["sprinter-van-service-nyc.html", "/rates#sprinter-airport", "Sprinter airport prices"],
  ["hotel-car-service-nyc.html", "/rates#airport", "rates page"],
  ["locations/jfk-airport.html", "/sprinter-van-service-nyc", "14-seat Sprinter"],
  ["locations/newark-airport.html", "/sprinter-van-service-nyc", "14-seat Sprinter"],
  ["vip-transportation-nyc.html", "/rates#add-ons", "extra charge"],
  ["vip-transportation-nyc.html", "/private-jet-car-service-nyc", "private jet car service"],
  ["vip-transportation-nyc.html", "/private-jet-car-service-nyc#changes", "what to do when the plane's time changes"],
  ["vip-transportation-nyc.html", "/fleet#vip-first-class-suv", "see it on our fleet page"],
  ["vip-transportation-nyc.html", "/cadillac-escalade-chauffeur-service-nyc", "Cadillac Escalade"],
  ["vip-transportation-nyc.html", "/chauffeur-service-nyc", "how we treat privacy in the car"],
  ["vip-transportation-nyc.html", "/rates#hourly", "hourly rates"],
  ["vip-transportation-nyc.html", "/black-car-service-nyc", "black car service"],
  ["vip-transportation-nyc.html", "/concert-sporting-event-transportation-nyc", "concerts and games"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/vip-transportation-nyc", "VIP transportation"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/rates#airport", "airport prices"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/rates#hourly", "hourly rates"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/extra-luggage-car-service-nyc#sizes", "how we measure a bag"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/extra-luggage-car-service-nyc", "car service with extra luggage"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/car-service-with-car-seat-nyc", "car seat"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/wedding-car-service-nyc", "wedding car service"],
  ["cadillac-escalade-chauffeur-service-nyc.html", "/black-car-service-nyc", "black car service"],
  ["sightseeing-car-service-nyc.html", "/black-car-service-nyc", "black car service"],
  ["luxury-shopping-car-service-nyc.html", "/black-car-service-nyc", "black car service"],
  ["conference-transportation-nyc.html", "/black-car-service-nyc", "black car service"],
  ["travel-agency-car-service-nyc.html", "/black-car-service-nyc", "black car service"],
  ["concert-sporting-event-transportation-nyc.html", "/black-car-service-nyc", "black car service"],
  ["black-car-service-nyc.html", "/long-distance-car-service/nyc-to-toronto", "NYC to Toronto"],
  ["black-car-service-nyc.html", "/long-distance-car-service/nyc-to-montreal", "NYC to Montreal"],
  ["long-distance-car-service/nyc-to-niagara-falls.html", "/long-distance-car-service/nyc-to-toronto#border", "papers for the border"],
  ["long-distance-car-service/nyc-to-toronto.html", "/long-distance-car-service/nyc-to-niagara-falls", "car service to Niagara Falls"],
  ["long-distance-car-service/nyc-to-montreal.html", "/long-distance-car-service/nyc-to-toronto#border", "a longer section on papers"],
  ["long-distance-car-service/nyc-to-baltimore.html", "/long-distance-car-service/nyc-to-washington-dc#airports", "the three Washington airports"],
  ["long-distance-car-service/nyc-to-virginia.html", "/long-distance-car-service/nyc-to-baltimore", "New York to Baltimore page"],
];
const IDS = {
  "holiday-car-service-nyc.html": ["lights", "shopping", "new-years-eve", "hours", "faq"],
  "hotel-car-service-nyc.html": ["airports", "times-square", "concierges", "evenings", "faq"],
  "family-airport-transportation-nyc.html": ["which-car", "car-seats", "meeting", "strollers", "groups", "faq"],
  "car-service-with-car-seat-nyc.html": ["two-car-seats", "newborns", "dogs-kids", "faq"],
  "pet-friendly-car-service-nyc.html": ["airports", "large-dogs", "crates", "long-trips", "faq"],
  "sprinter-van-service-nyc.html": ["airports", "families", "faq"],
  "locations/jfk-airport.html": ["seats-h"],
  "locations/newark-airport.html": ["seats-h"],
  "locations/laguardia-airport.html": ["seats-h"],
};
const SEATS_MEET = {
  "locations/jfk-airport.html": "With small children, wait inside until your chauffeur calls or messages you with the pickup spot for your terminal. Or add meet and greet, and your chauffeur meets you inside near baggage claim with a name sign and carries the bags. Read car seats on airport rides before a flight with children. To choose a car for the whole family, see family airport transportation.",
  "locations/newark-airport.html": "Cars can't wait at the Newark curb, and that matters most with small children. At Terminal A, B or C, stay inside with the kids until your chauffeur calls from the cell phone lot, then go out together when the car is at the door. To choose a car for the whole family, see family airport transportation.",
  "locations/laguardia-airport.html": "A car can stop at the LaGuardia curb only once you and your bags are there. Wait inside with the children until your chauffeur calls or messages you with the door to use at Terminal B or C. To choose a car for the whole family, see family airport transportation.",
};
const TSQ = "https://www.timessquarenyc.org/nye/nye-faq";

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const cache = new Map();
const load = (f) => cache.get(f) || cache.set(f, new JSDOM(read(f)).window.document).get(f);
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const meta = (d, sel) => d.querySelector(sel)?.getAttribute("content") ?? null;
const nodes = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => { const j = JSON.parse(s.textContent); return j["@graph"] || [j]; });
const mainOf = (d) => { const m = d.querySelector("main").cloneNode(true); for (const n of m.querySelectorAll("#book-form, script, style, svg")) n.remove(); return m; };
const fileOf = (path) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);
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

for (const [file, [title, h1, description]] of Object.entries(PAGES)) {
  const d = load(file);
  const url = `${ORIGIN}/${file.replace(/\.html$/, "")}`;
  check(`${file}: the title ends with${SUFFIX} within ${TITLE_MAX} characters, the description is ${META[0]} to ${META[1]} characters, both are the planned text and the Open Graph copies match`, () => {
    const t = norm(d.title), desc = meta(d, 'meta[name="description"]');
    assert.equal(t, title);
    assert.equal(desc, description);
    assert.ok(t.endsWith(SUFFIX) && t.length <= TITLE_MAX, `${t.length}: ${t}`);
    assert.ok(desc.length >= META[0] && desc.length <= META[1], `${desc.length}: ${desc}`);
    assert.deepEqual([meta(d, 'meta[property="og:title"]'), meta(d, 'meta[property="og:description"]'), meta(d, 'meta[property="og:url"]')], [t, desc, url]);
    assert.deepEqual([...d.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")), [url]);
  });
  check(`${file}: one H1, in the banner, with the planned text`, () => {
    const all = [...d.querySelectorAll("h1")];
    assert.equal(all.length, 1);
    assert.ok(all[0].closest("main > section.banner"), "the H1 is not in the banner");
    assert.equal(norm(all[0].textContent), h1);
  });
  check(`${file}: the JSON-LD equals the page: the trail, the questions and answers in order, each answer under ${ANSWER_WORDS} words, the Service of this URL named by the H1 and described by the ${META_SERVICE.includes(file) ? "meta description, as owner-points asks of the airport pages" : "lede"}, and no Offer, price or rating`, () => {
    const g = nodes(d);
    const crumbs = [...d.querySelectorAll("nav.crumbs li")].map((li, i, all) => [norm(li.textContent), li.querySelector("a") ? `${ORIGIN}${li.querySelector("a").getAttribute("href").replace(/^\/$/, "/")}` : i === all.length - 1 ? url : null]);
    assert.deepEqual(g.find((n) => n["@type"] === "BreadcrumbList").itemListElement.map((x) => [x.name, x.item]), crumbs);
    const shown = [...d.querySelectorAll("main details.acc")].map((x) => [norm(x.querySelector("summary").textContent), norm(x.querySelector(".acc__body").textContent)]);
    assert.ok(shown.length >= 4, `${shown.length} questions`);
    assert.deepEqual(g.find((n) => n["@type"] === "FAQPage").mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
    assert.deepEqual(shown.filter(([, a]) => a.split(" ").length >= ANSWER_WORDS).map(([q, a]) => `${q} (${a.split(" ").length})`), []);
    const service = g.filter((n) => n["@type"] === "Service");
    assert.equal(service.length, 1);
    assert.deepEqual([service[0].url, service[0].provider?.["@id"]], [url, `${ORIGIN}/#organization`]);
    assert.deepEqual([service[0].name, service[0].description], [norm(d.querySelector("h1").textContent), META_SERVICE.includes(file) ? meta(d, 'meta[name="description"]') : norm(d.querySelector("main .lede").textContent)]);
    const ld = [...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent).join("\n");
    assert.doesNotMatch(ld, /"(offers?|price[A-Za-z]*|aggregateRating|reviews?|ratingValue)"\s*:|"@type"\s*:\s*"(Offer|AggregateOffer|PriceSpecification|AggregateRating|Review)"/);
  });
  if (IDS[file]) check(`${file}: the planned sections are on the page: ${IDS[file].map((i) => `#${i}`).join(", ")}`, () => {
    assert.deepEqual(IDS[file].filter((id) => !d.getElementById(id) || !d.getElementById(id).closest("main")), []);
  });
}

for (const [file, meet] of Object.entries(SEATS_MEET)) check(`${file}: the #seats-h section, up to the next heading, gives the seat price, the rule as CHILD_LIMITS.sedan then CHILD_LIMITS.suv in one paragraph, meeting the chauffeur with children, and links to two car seats in one car and family airport transportation`, () => {
  const part = [];
  for (let n = load(file).getElementById("seats-h").nextElementSibling; n && !/^H[12]$/.test(n.tagName); n = n.nextElementSibling) part.push(n);
  const paras = part.filter((n) => n.tagName === "P").map((n) => norm(n.textContent));
  assert.ok(paras.some((t) => t.includes(SEAT)), "the seat price");
  assert.equal(paras.filter((t) => t.includes(`${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`)).length, 1, "the rule");
  assert.ok(paras.includes(meet), "meeting the chauffeur with children");
  const links = part.flatMap((n) => [...n.querySelectorAll("a[href]")]).map((a) => `${a.getAttribute("href")} ${norm(a.textContent)}`);
  assert.deepEqual(["/car-service-with-car-seat-nyc#two-car-seats two car seats in one car", "/family-airport-transportation-nyc family airport transportation"].filter((l) => !links.includes(l)), []);
});

check("a question these pages ask has the same answer word for word on every page of the site that asks it", () => {
  const qa = (f) => [...load(f).querySelectorAll("main details")].filter((x) => x.querySelector("summary") && x.querySelector(".acc__body")).map((x) => [norm(x.querySelector("summary").textContent).toLowerCase(), norm(x.querySelector(".acc__body").textContent)]);
  const asked = new Map();
  for (const f of htmlFiles(ROOT)) for (const [q, a] of qa(f)) asked.set(q, (asked.get(q) || new Map()).set(f, a));
  const ours = new Set(Object.keys(PAGES).flatMap((f) => qa(f).map(([q]) => q)));
  assert.deepEqual([...ours].filter((q) => new Set(asked.get(q).values()).size > 1).map((q) => `${q}: ${[...asked.get(q).keys()].join(", ")}`), []);
  assert.ok([...ours].filter((q) => asked.get(q).size > 1).length >= 2, "some questions are asked on more than one page");
});

check(`every planned link is in the main copy of its page with its words, and lands on a page on disk and an id on it (${LINKS.length})`, () => {
  const missing = LINKS.filter(([from, href, text]) => ![...mainOf(load(from)).querySelectorAll(`a[href="${href}"]`)].some((a) => norm(a.textContent) === text));
  assert.deepEqual(missing, []);
  const broken = LINKS.filter(([, href]) => {
    const u = new URL(href, ORIGIN);
    if (!existsSync(join(ROOT, fileOf(u.pathname)))) return true;
    return u.hash && !load(fileOf(u.pathname)).getElementById(u.hash.slice(1));
  });
  assert.deepEqual(broken, []);
});

check("the holiday page links the Times Square Alliance New Year's Eve FAQ in a new tab from its New Year's Eve section, and no answer carries the link", () => {
  const d = load("holiday-car-service-nyc.html");
  const links = [...d.querySelectorAll(`main a[href="${TSQ}"]`)];
  assert.equal(links.length, 1);
  assert.deepEqual([links[0].getAttribute("target"), links[0].getAttribute("rel"), norm(links[0].querySelector(".sr-only")?.textContent)], ["_blank", "noopener", "(opens in a new tab)"]);
  const h2 = [...d.querySelectorAll("main h2")].filter((h) => h.compareDocumentPosition(links[0]) & 4).at(-1);
  assert.equal(h2.id, "new-years-eve");
  assert.equal(links[0].closest("details"), null);
});

check("the holiday page is about Christmas and New Year's Eve only, with no year, no other holiday and no Sprinter in the Christmas lights section", () => {
  const d = load("holiday-car-service-nyc.html");
  const text = [d.title, meta(d, 'meta[name="description"]'), norm(mainOf(d).textContent), ...nodes(d).slice(2).map((n) => JSON.stringify(n))].join(" ");
  assert.match(text, /Christmas/);
  assert.match(text, /New Year's Eve/);
  assert.doesNotMatch(text, /\b(19|20)\d\d\b/);
  assert.doesNotMatch(text, /Hanukkah|Chanukah|Diwali|Easter|Passover|Kwanzaa|Rosh Hashanah|Yom Kippur|Lunar New Year|Thanksgiving|Holi\b|Vaisakhi|Eid|Ramadan/i);
  const lights = [];
  for (let n = d.getElementById("lights").nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) lights.push(norm(n.textContent));
  assert.ok(lights.length >= 3, "the lights section is empty");
  assert.doesNotMatch(lights.join(" "), /Sprinter/i);
});

check("the New Year's Eve text of the holiday page, the hotel page and llms.txt says where the chauffeur drops riders and gives no notice of closed streets, in the pages, their JSON-LD and llms.txt", () => {
  const holiday = load("holiday-car-service-nyc.html");
  const night = [];
  for (let n = holiday.getElementById("new-years-eve").nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) night.push(norm(n.textContent));
  assert.equal(night[1], "For Times Square, your chauffeur drops you a short walk away.");
  assert.equal(night[2], "The Times Square Alliance New Year's Eve FAQ (opens in a new tab) lists the ways in. Our hotel car service page covers pickups at the hotels around Times Square.");
  assert.equal(norm(holiday.querySelector("#q-hol-times-square .acc__body").textContent), "Close by. Your chauffeur drops you a short walk away. The Times Square Alliance lists the ways in on its website.");
  const hotel = [...load("hotel-car-service-nyc.html").querySelectorAll("main p")].map((p) => norm(p.textContent)).filter((t) => t.includes("New Year"));
  assert.deepEqual(hotel, ["For New Year's Eve, see our holiday car service page."]);
  for (const file of ["holiday-car-service-nyc.html", "hotel-car-service-nyc.html", "llms.txt"]) assert.doesNotMatch(read(file), /\bclosed\b|closure|close to cars|\bblocked\b/i, file);
  assert.equal(read("llms.txt").split("\n").filter((l) => l.includes("New Year's Eve")).length, 1);
});

if (failures) {
  console.error(`\n${failures} SEO page test(s) failed`);
  process.exit(1);
}
console.log("\nAll SEO page tests passed");
process.exit(0);
