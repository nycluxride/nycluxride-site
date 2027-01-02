import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CLASSES, HOURS, LUGGAGE_FITS, MAX_STOPS, VEHICLES, CHILD_SEAT_CENTS } from "../api/_rates.mjs";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const SUFFIX = " | NYC LUX RIDE";
const BLACK = "black-car-service-nyc.html", SIGHT = "sightseeing-car-service-nyc.html", SHOP = "luxury-shopping-car-service-nyc.html";
const ONE = "/book?trip-type=one", FOUR = "/book?trip-type=hour&hours=4&class=", SEVEN = "/book?trip-type=hour&hours=7&class=suv";
const PAGES = {
  [BLACK]: {
    title: "Local Black Car Service NYC, Point to Point | NYC LUX RIDE",
    description: "A black car and chauffeur between any two addresses in New York City. Your total shows before you pay, with tolls in the price. Book one way or a return.",
    h1: "Local black car service in NYC",
    lede: "A private car from one address in the city to another. Type both, see your total with tolls in it, then book and pay online.",
    crumb: "Black car service",
    sibling: "hotel-car-service-nyc.html",
    sections: [["what", "What a black car is"], ["point-to-point", "Point to point rides"], ["curb", "Where the car waits"], ["city-rides", "City rides in miles and minutes"], ["which-car", "Which car to book"], ["all-services", "All our services"]],
    questions: ["Can I hail a black car on the street?", "Do you take short rides in the city?", "Can I add a stop to a one way ride?", "How long does the car wait at a city pickup?", "Which boroughs does your black car service cover?"],
    booking: [["/book", "Book a car"], [ONE, "Book a one way ride"], [ONE, "Book a car"]],
    cards: [],
    outside: ["https://www.nyc.gov/site/tlc/passengers/your-ride.page", "https://www.nyc.gov/html/dot/html/motorist/parking-regulations.shtml"],
  },
  [SIGHT]: {
    title: "Sightseeing Car and Driver for a Private NYC Tour | NYC LUX RIDE",
    description: "Plan your own private city tour. A car or SUV with a chauffeur, by the hour, takes you to the sights you choose and waits. There is no tour guide.",
    h1: "Sightseeing car with a driver in NYC",
    lede: "Plan a private city tour of your own. Book a car or SUV with a chauffeur by the hour. You choose the stops, and the car waits while you look around.",
    crumb: "Sightseeing car service",
    sibling: "holiday-car-service-nyc.html",
    sections: [["your-stops", "Your stops in your order"], ["four-hours", "An example of 4 hours"], ["on-foot", "Sights you reach on foot"], ["luggage", "Between checkout and your flight"], ["hours", "How the hours work"]],
    questions: ["Is there a tour guide in the car?", "Can our suitcases stay in the car while we look around?", "How many sights can we see in 4 hours?", "Can we drive through Central Park?"],
    booking: [["/book", "Book a car"], [`${FOUR}premium`, "Book a car for 4 hours"], [`${FOUR}premium`, "Book a car"]],
    cards: ["/luxury-shopping-car-service-nyc", "/chauffeur-service-nyc", "/holiday-car-service-nyc"],
    outside: ["https://www.nps.gov/stli/planyourvisit/directions.htm", "https://www.nps.gov/stli/planyourvisit/safety.htm"],
  },
  [SHOP]: {
    title: "Luxury Shopping Transportation NYC by the Hour | NYC LUX RIDE",
    description: "A car and chauffeur by the hour for Madison Avenue, Fifth Avenue and SoHo, or a day at Woodbury Common. Your shopping stays in the trunk between stores.",
    h1: "Luxury shopping transportation in NYC",
    lede: "One car and chauffeur for the whole day, from store to store or out to Woodbury Common. Your shopping stays in the trunk until you're home.",
    crumb: "Shopping car service",
    sibling: "holiday-car-service-nyc.html",
    sections: [["city-day", "A day in the city"], ["at-the-door", "While you're in the store"], ["trunk", "What fits in the trunk"], ["woodbury", "A day at Woodbury Common"], ["hours", "How the day is priced"]],
    questions: ["How many hours should we book for Woodbury Common?", "Will the car wait outside the store?", "Can we shop first and finish at the airport?", "Which car is best for a day of shopping?"],
    booking: [["/book", "Book a car"], [`${FOUR}suv`, "Book a car for 4 hours"], [SEVEN, "Book a car for 7 hours"], [`${FOUR}suv`, "Book a car"]],
    cards: ["/sightseeing-car-service-nyc", "/vip-transportation-nyc", "/holiday-car-service-nyc#shopping"],
    outside: [],
  },
};
const HUB = [
  ["local", "Local rides", ["/hotel-car-service-nyc", "/sightseeing-car-service-nyc", "/luxury-shopping-car-service-nyc", "/chauffeur-service-nyc", "/holiday-car-service-nyc", "/black-car-service-brooklyn", "/locations"]],
  ["airport-family", "Airport and family rides", ["/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/family-airport-transportation-nyc", "/car-service-with-car-seat-nyc", "/extra-luggage-car-service-nyc", "/pet-friendly-car-service-nyc"]],
  ["vip-groups", "VIP and groups", ["/vip-transportation-nyc", "/cadillac-escalade-chauffeur-service-nyc", "/private-jet-car-service-nyc", "/wedding-car-service-nyc", "/limousine-service-nyc", "/sprinter-van-service-nyc", "/sprinters-and-coach-buses-nyc", "/fleet"]],
  ["business-events", "Business and events", ["/conference-transportation-nyc", "/travel-agency-car-service-nyc", "/concert-sporting-event-transportation-nyc", "/corporate-car-service-nyc", "/roadshow-transportation-nyc", "/cruise-terminal-car-service-nyc"]],
  ["long-distance", "Long distance", [...["boston", "washington-dc", "philadelphia", "atlantic-city", "connecticut", "niagara-falls", "toronto", "montreal", "baltimore", "virginia"].map((s) => `/long-distance-car-service/nyc-to-${s}`), "/long-distance-car-service"]],
];
const NOTE_WORDS = 8;
const ANSWER_WORDS = 45;
const STAY = 30;

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const cache = new Map();
const load = (f) => cache.get(f) || cache.set(f, new JSDOM(read(f)).window.document).get(f);
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const meta = (d, sel) => d.querySelector(sel)?.getAttribute("content") ?? null;
const nodes = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => { const j = JSON.parse(s.textContent); return j["@graph"] || [j]; });
const own = (d) => nodes(d).filter((n) => ["BreadcrumbList", "Service", "FAQPage"].includes(n["@type"]));
const mainOf = (d) => { const m = d.querySelector("main").cloneNode(true); for (const n of m.querySelectorAll("#book-form, script, style, svg")) n.remove(); return m; };
const copyOf = (d) => [norm(d.title), meta(d, 'meta[name="description"]'), norm(mainOf(d).textContent), JSON.stringify(own(d))].join(" ");
const fileOf = (path) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);
const section = (d, id) => { const part = []; for (let n = d.getElementById(id)?.nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) part.push(n); return part; };
const paras = (d, id) => section(d, id).filter((n) => n.tagName === "P").map((n) => norm(n.textContent));
const minutes = (s) => +(/(\d+) minutes/.exec(s)?.[1] ?? NaN);
const between = (html, from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} to ${to}`); return html.slice(a, b + to.length); };
const bags = (cls) => LUGGAGE_FITS[cls][0];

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

for (const [file, want] of Object.entries(PAGES)) {
  const d = load(file), main = mainOf(d), url = `${ORIGIN}/${file.replace(/\.html$/, "")}`;
  check(`${file}: the title, description, canonical and Open Graph copies are the planned ones, the title within 65 characters and the description 120 to 160`, () => {
    assert.deepEqual([norm(d.title), meta(d, 'meta[name="description"]')], [want.title, want.description]);
    assert.ok(want.title.endsWith(SUFFIX) && want.title.length <= 65 && want.description.length >= 120 && want.description.length <= 160);
    assert.deepEqual(["title", "description", "url"].map((k) => meta(d, `meta[property="og:${k}"]`)), [want.title, want.description, url]);
    assert.deepEqual([...d.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute("href")), [url]);
    assert.ok(existsSync(join(ROOT, new URL(meta(d, 'meta[property="og:image"]')).pathname)), "share image on disk");
  });
  check(`${file}: the H1, the lede and the trail are the planned ones, and the sections and the questions come in the planned order`, () => {
    assert.deepEqual([...d.querySelectorAll("h1")].map((h) => norm(h.textContent)), [want.h1]);
    assert.equal(norm(d.querySelector("main .lede").textContent), want.lede);
    assert.deepEqual([...d.querySelectorAll("nav.crumbs li")].map((li) => norm(li.textContent)), ["Home", "Services", want.crumb]);
    assert.deepEqual([...main.querySelectorAll(".prose.c1-8 > h2")].map((h) => [h.id, norm(h.textContent)]), want.sections);
    assert.deepEqual([...main.querySelectorAll("details.acc summary")].map((s) => norm(s.textContent)), want.questions);
  });
  check(`${file}: the JSON-LD says what the page says: the trail, the questions with their answers under ${ANSWER_WORDS} words, and one Service of this URL named by the H1 and described by the lede, with no Offer, price or rating`, () => {
    const g = own(d);
    assert.deepEqual(g.map((n) => n["@type"]), ["BreadcrumbList", "Service", "FAQPage"]);
    assert.deepEqual(g[0].itemListElement.map((x) => [x.position, x.name, x.item]), [[1, "Home", `${ORIGIN}/`], [2, "Services", `${ORIGIN}/services`], [3, want.crumb, url]]);
    assert.deepEqual([g[1].name, g[1].description, g[1].url, g[1].provider["@id"]], [want.h1, want.lede, url, `${ORIGIN}/#organization`]);
    const shown = [...main.querySelectorAll("details.acc")].map((x) => [norm(x.querySelector("summary").textContent), norm(x.querySelector(".acc__body").textContent)]);
    assert.deepEqual(g[2].mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
    assert.deepEqual(shown.filter(([, a]) => a.split(" ").length >= ANSWER_WORDS), []);
    assert.doesNotMatch(JSON.stringify(g), /"(offers?|price[A-Za-z]*|aggregateRating|reviews?|ratingValue)"\s*:/);
  });
  check(`${file}: the booking links are the planned ones, with a class and hours the form takes and the hours the link names`, () => {
    const got = [...main.querySelectorAll('a[href^="/book"]')].map((a) => [a.getAttribute("href"), norm(a.textContent)]);
    assert.deepEqual(got, want.booking);
    for (const [href, text] of got) {
      const q = new URL(href, ORIGIN).searchParams;
      assert.ok([...q.keys()].every((k) => ["trip-type", "hours", "class"].includes(k)), href);
      if (q.has("class")) assert.ok(CLASSES[q.get("class")], href);
      if (q.has("hours")) assert.ok(+q.get("hours") >= HOURS.min && +q.get("hours") <= HOURS.max, href);
      const named = /for (\d+) hours/.exec(text);
      if (named) assert.equal(q.get("hours"), named[1], text);
    }
  });
  check(`${file}: the links out are the planned ones, each in a new tab with the icon and its words, and none is in an answer`, () => {
    const links = [...d.querySelectorAll('main a[href^="http"]')].filter((a) => !/^https:\/\/wa\.me\//.test(a.getAttribute("href")) && !a.closest("#book-form"));
    assert.deepEqual(links.map((a) => a.getAttribute("href")), want.outside);
    for (const a of links) assert.deepEqual([a.getAttribute("target"), a.getAttribute("rel"), norm(a.querySelector(".sr-only")?.textContent), a.querySelector("use")?.getAttribute("href"), a.closest("details")], ["_blank", "noopener", "(opens in a new tab)", "#i-external", null]);
  });
  check(`${file}: every link inside the site lands on a page on disk and on an id of that page`, () => {
    const bad = [...main.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute("href")).filter((href) => {
      const u = new URL(href, ORIGIN), f = fileOf(u.pathname);
      return !existsSync(join(ROOT, f)) || (u.hash && !load(f).getElementById(u.hash.slice(1)));
    });
    assert.deepEqual(bad, []);
  });
  check(`${file}: ${want.cards.length ? "three cards link the planned pages" : "no cards, since the list of services does that job"}`, () => {
    assert.deepEqual([...main.querySelectorAll("a.loc-card")].map((a) => a.getAttribute("href")), want.cards);
  });
  check(`${file}: the header, the booking form, the footer, the action bar and the shared WebSite and LocalBusiness data equal those of ${want.sibling} byte for byte`, () => {
    const here = read(file), there = read(want.sibling);
    for (const [from, to] of [["<body>", '<main id="main"'], ['<form id="book-form"', "</form>"], ["</main>", "</html>"]]) assert.ok(between(here, from, to) === between(there, from, to), `${from} to ${to}`);
    assert.deepEqual(nodes(d).slice(0, 2), nodes(load(want.sibling)).slice(0, 2));
  });
  check(`${file}: no review, rating, years, license of ours, insurance, authority, partner or surge claim, and no price but the child seat's`, () => {
    const text = copyOf(d);
    assert.doesNotMatch(text, /\breviews?\b|\brat(ed|ing)\b|\d+ years|\binsur|\bauthority\b|\bwe(?:'re| are) licensed\b|\bour licen[sc]e|\bpartner|\bsurge\b|\bguarantee/i);
    assert.deepEqual([...new Set(text.match(/\$\s*[\d.,]+\d/g) || [])], file === SIGHT ? [`$${CHILD_SEAT_CENTS / 100}`] : []);
  });
}

check("the three local pages give seats, bags and stops as the code has them", () => {
  const sedan = ["sedan", "electric", "first"], suv = ["suv", "premium", "vip"];
  for (const c of sedan) assert.deepEqual([CLASSES[c].seats, bags(c).large, bags(c).small], [3, 2, 1], c);
  for (const c of suv) assert.deepEqual([CLASSES[c].seats, bags(c).large, bags(c).small], [6, 3, 2], c);
  const seats = Object.values(VEHICLES).filter((v) => v.cls === "sprinter").map((v) => v.seats);
  const room = paras(load(BLACK), "which-car").join(" ");
  for (const s of ["For up to 3 people", "2 large bags and 1 small bag", "For up to 6 people", "3 large and 2 small bags", `For 7 to ${Math.max(...seats)} people, book a Sprinter.`]) assert.ok(room.includes(s), s);
  assert.ok(paras(load(SIGHT), "luggage").includes("An SUV takes 3 large and 2 small bags with up to 6 passengers. A sedan takes 2 large bags and 1 small bag with up to 3 passengers. If there are more than 6 of you, book a second car."));
  assert.ok(paras(load(SHOP), "trunk").includes("A sedan takes 2 large bags and 1 small bag. A Business SUV or an Escalade takes 3 large and 2 small. Boxes count like suitcases of their size."));
  assert.ok(norm(load(BLACK).querySelector("main").textContent).includes(`Add up to ${MAX_STOPS} stops when you book.`));
});

check("the black car page lists the services in five groups, each link with at most eight words after it, and links no page twice in the list", () => {
  const d = load(BLACK);
  const groups = section(d, "all-services").filter((n) => n.tagName === "H3").map((h) => [h.id, norm(h.textContent), [...h.nextElementSibling.querySelectorAll("li > a:first-child")].map((a) => a.getAttribute("href"))]);
  assert.deepEqual(groups, HUB);
  const rows = section(d, "all-services").flatMap((n) => [...n.querySelectorAll("li")]);
  assert.equal(rows.length, HUB.reduce((n, g) => n + g[2].length, 0));
  assert.deepEqual(rows.map((li) => norm(li.textContent).slice(norm(li.firstElementChild.textContent).length).replace(/^,/, "").trim()).filter((t) => !t || t.split(" ").length > NOTE_WORDS), []);
  assert.equal(new Set(groups.flatMap((g) => g[2])).size, rows.length);
});

check("the list under All our services names every service page and every long distance route on disk, and links the rates in its first lines and not as a service", () => {
  const html = (dir) => readdirSync(join(ROOT, dir)).filter((n) => n.endsWith(".html")).map((n) => `${dir ? `/${dir}` : ""}/${n.slice(0, -5)}`);
  const services = [...html("").filter((p) => /-nyc$|^\/black-car-service-brooklyn$|^\/long-distance-car-service$/.test(p) && p !== "/black-car-service-nyc"), ...html("long-distance-car-service")];
  const listed = new Set(HUB.flatMap((g) => g[2]));
  assert.ok(services.length > 30, String(services.length));
  assert.deepEqual(services.filter((p) => !listed.has(p)), []);
  const d = load(BLACK);
  assert.deepEqual([...section(d, "all-services")[0].querySelectorAll("a")].map((a) => a.getAttribute("href")), ["/rates"]);
});

check("the black car box says that tolls are in the price of a ride between two addresses and are charged after the ride by the hour, as the rates page says of hourly prices", () => {
  const toll = [...load(BLACK).querySelectorAll("aside.rail dl.facts > div")].filter((x) => norm(x.querySelector("dt").textContent) === "Tolls").map((x) => norm(x.querySelector("dd").textContent));
  assert.deepEqual(toll, ["In the price of a ride between two addresses. By the hour, they're charged after the ride."]);
  assert.ok(norm(load("rates.html").querySelector("main").textContent).includes("Hourly prices do not include tolls or parking"));
});

check("the sightseeing page sells a car and a driver and says in the page, its description and its JSON-LD that there is no guide", () => {
  const d = load(SIGHT), text = copyOf(d);
  assert.ok(paras(d, "your-stops").includes("You choose the stops and the order. Your chauffeur drives and waits. There is no tour guide and no commentary."));
  assert.ok(paras(d, "your-stops").includes("If you want someone to tell you about the sights, hire a licensed guide and bring them along. Count them as one of your passengers."));
  assert.match(meta(d, 'meta[name="description"]'), /There is no tour guide\.$/);
  assert.match(own(d)[2].mainEntity[0].acceptedAnswer.text, /^No\. Your chauffeur drives and waits, and doesn't describe the sights\./);
  assert.deepEqual([...d.querySelectorAll("aside.rail dl.facts > div")].filter((x) => norm(x.querySelector("dt").textContent) === "Tour guide").map((x) => norm(x.querySelector("dd").textContent)), ["None in the car. You can bring your own."]);
  for (const s of text.match(/[^.?!]*\bguides?\b[^.?!]*[.?!]/gi) || []) assert.match(s, /no tour guide|Is there a tour guide|hire a licensed guide|Tour guide\s*None|bring your own/i, s);
  assert.doesNotMatch(text, /\bour (guides?|tours?)\b|\bwe (show|guide|recommend)\b|chauffeur (shows?|tells?|explains?|recommends?|points)|\bskip the line\b|\btickets?\b|\bnarrat|\bguided\b/i);
});

check("the sightseeing page offers cars and SUVs only, with no Sprinter, coach or group of 7 or more outside the booking form", () => {
  const text = copyOf(load(SIGHT));
  assert.doesNotMatch(text, /\bSprinters?\b|\bcoach(es)?\b|\bbus(es)?\b|\bvans?\b/i);
  assert.deepEqual([...text.matchAll(/(\d+) (?:passengers|people)/g)].map((m) => +m[1]).filter((n) => n > 6), []);
});

check("the 4 hour example adds up: the drives come to about 80 minutes, and with 30 minutes at each of the five stops the loop ends inside 4 hours", () => {
  const d = load(SIGHT), rows = [...d.querySelectorAll('[aria-labelledby="four-hours-caption"] tbody tr')].map((tr) => [norm(tr.querySelector("th").textContent), minutes(norm(tr.querySelector("td").textContent))]);
  assert.deepEqual(rows.map(([n]) => n), ["Metropolitan Museum", "Grant's Tomb", "Lincoln Center", "The Battery", "DUMBO", "Times Square"]);
  const drive = rows.reduce((n, [, m]) => n + m, 0);
  assert.ok(Math.abs(drive - 80) <= 5, `${drive} minutes`);
  const all = drive + STAY * (rows.length - 1);
  assert.ok(all <= 240 && all >= 210, `${all} minutes`);
  assert.ok(paras(d, "four-hours")[0].includes("about 80 minutes of driving in light traffic"));
  assert.match(d.querySelector("#q-see-four .acc__body").textContent, /About five, with 30 minutes at each one\. The driving between them takes about 80 minutes/);
});

check("the Woodbury Common example adds up: two drives of 70 minutes and more than 4 hours at the stores inside 7 hours, and the page never uses the outlet center's full name", () => {
  const d = load(SHOP), at = [...d.querySelectorAll('[aria-labelledby="woodbury-caption"] tbody th')].map((th) => { const [, h, m, half] = /^(\d+):(\d\d) (am|pm)$/.exec(norm(th.textContent)); return ((h % 12) + (half === "pm" ? 12 : 0)) * 60 + +m; });
  assert.equal(at.length, 4);
  const [out, arrive, leave, home] = at;
  assert.deepEqual([arrive - out, home - leave], [70, 70]);
  assert.ok(leave - arrive > 240 && home - out <= 420, `${leave - arrive} at the stores, ${home - out} in all`);
  assert.doesNotMatch(copyOf(d), /premium/i);
});

check("no question of the three local pages is asked on another page of the site", () => {
  const mine = new Set(Object.values(PAGES).flatMap((p) => p.questions.map((q) => q.toLowerCase())));
  const map = [...read("sitemap.xml").matchAll(/<loc>https:\/\/www\.nycluxride\.com([^<]*)<\/loc>/g)].map((m) => fileOf(m[1] || "/"));
  assert.ok(map.length > 100);
  const twice = map.filter((f) => !PAGES[f]).flatMap((f) => [...read(f).matchAll(/"@type":"Question","name":"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`).toLowerCase()).filter((q) => mine.has(q)).map((q) => `${f}: ${q}`));
  assert.deepEqual(twice, []);
});

if (failures) {
  console.error(`\n${failures} local SEO page test(s) failed`);
  process.exit(1);
}
console.log("\nAll local SEO page tests passed");
process.exit(0);
