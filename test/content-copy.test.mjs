import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CHECKOUT as CHECKOUT_COPY, ERRORS } from "../api/_copy.mjs";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");

const BANNED = [
  "Airport rides to and from Manhattan, or by the hour.",
  "for every Manhattan address, and we send a price for other addresses",
  "books online for airport rides to and from Manhattan",
  "We send a price for its other trips.",
  "standard gratuity",
  "Standard 20%",
  "20% gratuity",
  "gratuity is charged at booking",
  "exclude taxes, tolls",
  "exclude tolls",
  "before taxes, tolls and gratuity",
  "quoted at booking",
  "the class the airport flat rates are quoted against",
  "government trip charges",
  "Address, airport, hotel, ...",
  "Wireless internet and charging at every seat",
  "Wireless internet and a charger on board",
  "Wireless internet and power at each of the seats",
  "which is why every booking in this area asks for one",
  "Evening bookings acknowledged the day before",
  "Pre-market departures accepted from four in the morning",
  "household account",
  "Repeat pickups kept on a single household account",
  "Route knowledge is the last piece",
  "A chauffeur who has driven the same district for years",
  "start and end outside New York City",
  "priced by distance and time, to or from any address in the five boroughs",
  "Other one-way trips to or from a New York City address",
  "A one-way trip to or from a New York City address is priced",
  "For long trips and other places",
  "free on request",
  "seats are free",
  "Child seats are free",
  "seat adds nothing",
  "free car seat",
  "free child seat",
  "in the booking notes",
  "Tell us which one you need",
  "charged per seat at booking",
  "price per seat is listed",
  "the price is listed with our add-ons",
  "Priced per seat",
  "the Black Car Fund and any sales tax",
  "card saved at booking",
  "dispatch team prices",
  "beyond the free window",
  "bag figure",
  "whichever is higher",
  "also on a round trip",
  "Every route has a fixed price",
  "Each of these trips has a fixed total",
  "Every trip shows its total",
  "fixed price for your class",
  "price for your class",
  "fixed total for the class you choose",
  "Each airport shows its fixed total",
  "each have a fixed price",
  "Each one has a fixed price",
  "Book it by the hour, or as a fixed price airport ride between Manhattan and JFK, LaGuardia, Newark Liberty, Teterboro or Westchester.",
];

const A = {
  A1: "Airport rides to or from JFK, LaGuardia, Newark and Teterboro show their fixed total by vehicle class before you book, with tolls, airport fees and the service fee included. Cars between New York City and Westchester Airport have a fixed total too.",
  A2: "With us, a tip is optional, 100% to your chauffeur.",
  A3: "After an airport transfer, only true extras are charged to the card saved at booking: waiting beyond the free window, extra stops and parking, each with an itemized receipt.",
  A4: "Hourly bookings are charged the hourly fare with the service fee at booking. Tolls and parking are charged after the ride to the card saved at booking, each with an itemized receipt.",
  A5: "Airport rides to or from New York City include tolls, airport fees and the service fee, and the tip is optional, with 100% to your chauffeur. Tolls are in the price on one-way trips, and parking, plus tolls on hourly trips, is charged after the ride.",
  A6: "Airport transfer prices for New York City addresses include tolls, airport fees and the service fee, and the gratuity is optional.",
  A7: "Airport transfer prices for New York City addresses include tolls, airport fees and the service fee. Hourly rates and rates by distance and time are before the service fee, tolls and parking, and the gratuity is optional.",
  A8: "Airport prices from NYC LUX RIDE include tolls and airport fees, so the route does not change the price.",
  A9: "Chauffeured luxury black cars across New York City, with fixed prices to JFK, LaGuardia, Newark and Teterboro.",
};

const PREFIX = {
  A1: "Airport rides to or from JFK, LaGuardia, Newark and Teterboro are one flat price",
  A2: "A gratuity for your chauffeur is optional and",
  A3: "After an airport transfer, only",
  A4: "Hourly bookings are charged the hourly fare",
  A5: "Airport rides to or from New York City include tolls, airport fees and the service fee, and",
  A6: "Airport transfer prices for New York City addresses include tolls, airport fees and the service fee, and",
  A7: "Airport transfer prices for New York City addresses include tolls, airport fees and the service fee. ",
  A8: "Flat airport rates from NYC LUX RIDE include",
  A9: "Chauffeured luxury black cars across New York City",
};

const USED = {
  A1: ["black-car-service-brooklyn.html", "faq.html"],
  A2: ["blog/nyc-limo-service-comparison-guide-april-29.html"],
  A5: [
    "about.html",
    "blog/best-black-car-service-brooklyn-queens-march-20.html",
    "blog/corporate-black-car-nyc-april-3.html",
    "blog/jfk-lga-ewr-airport-transfer-guide-april-17.html",
    "blog/manhattan-hourly-chauffeur-service-april-10.html",
    "blog/nyc-cruise-terminal-black-car-service-guide-march-6.html",
    "blog/nyc-limo-service-comparison-guide-april-29.html",
    "blog/whatsapp-airport-pickup-coordination-nyc-april-24.html",
    "contact.html",
    "schedule.html",
  ],
  A8: ["blog/best-black-car-service-brooklyn-queens-march-20.html"],
};

const FAQ_TOLLS = "Airport rides to or from New York City include tolls, airport fees and the service fee. Tolls are in the price on one-way trips. Parking, and tolls on hourly trips, are charged to your card after the ride, with a receipt. Tips are optional, and 100% goes to your chauffeur.";
const TERMS_PAYMENTS = "Booking, pricing, invoicing and payments may be handled by third-party providers. Online bookings are paid on a Stripe payment page. The total shown at checkout is charged when you book. It includes the fare, the service fee, tolls and airport fees on airport rides to or from New York City, tolls on distance trips, and any stop fees, meet and greet, child seats, pets and tip you chose. Service animals ride free and are never charged as pets. Prices for each kind of trip are on our rates page. The card you pay with is saved for charges we only know after the ride, like extra waiting, stops added during the ride, parking and any tolls not in the price. Each charge comes with an itemized receipt.";
const FAQ_OUTSIDE = "Yes. Outside New York City, one-way trips are priced when you book, with no distance limit, and you can pay online. Each stop adds a fee, or more if it takes the car out of the way. Canada trips book online too.";
const FAQ_CANADA = "Yes. We drive to Toronto, Montreal and the rest of Ontario and Quebec. Electric Class takes trips under 400 miles. You see the price when you book, and you can pay online. We drive to Canada 24/7 in the Executive Sedan, Business SUV and Business Premium SUV. For a last-minute call, a car can be with you within an hour.";

const RATES_TITLE = "Car Service Rates and Airport Cost from $143 | NYC LUX RIDE";
const RATES_DESCRIPTION = "Airport car service to or from Times Square from $143 for LaGuardia, $170 for JFK, $172 for Teterboro and $175 for Newark, tolls and fees included.";
const RATES_LEDE = "Airport rides from $143, with tolls and fees included. Trips show their total before you pay. Hourly minimums start at 3 hours. There's no meter and no surge pricing.";
const RATES_HOURLY_CAPTION = "A 12% service fee is added at booking. Tolls and parking are charged after the ride.";
const RATES_FACTS = {
  "Meet and greet": "Inside the terminal with a name sign, $25, or $80 in a Sprinter, charged at booking, plus any airport parking charged after the ride",
  Tip: "Optional, and 100% goes to your chauffeur. Choose 10%, 15%, 20% or 25% of the fare, or your own amount, before you pay",
  "Tolls and airport fees": "Included on airport rides to or from New York City and on other one-way trips. On hourly trips, they are charged to your card after the ride",
  "Service fee": "12% of the fare. Every price on this page includes it, apart from the hourly rates, where it is added at booking",
  "Extra stops": "$20 per stop, charged at booking, or more if the stop takes the car out of the way. A stop added during an airport ride is charged after the ride",
  "Child seats": "Child, infant and booster seats are $20 per seat for each ride, charged at booking. A round trip counts as two rides",
  Pets: "$20 per small dog and $45 per large dog, charged once at booking, even on a round trip. Service animals ride free",
  Bags: "Free. We accommodate and help with extra luggage",
};
const RATES_FOOTNOTE = "All prices in USD. Hourly prices do not include tolls or parking.";
const RATES_CANCELLATION = "You pay the total at checkout when you book. After the ride, we only charge the same card for extra waiting, stops added during the ride, parking, and tolls not in your price. Each charge comes with an itemized receipt.";
const RATES_FAQ = [
  ["How much does a car service to the airport cost?", "It's $143 from Times Square to LaGuardia, $170 to JFK, $172 to Teterboro and $175 to Newark in an Executive Sedan. Tolls, airport fees and the service fee are included, and the price stays the same in any traffic. Other addresses show their total before you pay."],
  ["How much is a car from Manhattan to JFK?", "It's $185 in a Business SUV, $170 in an Executive Sedan and $310 in First Class from anywhere in Manhattan, with tolls, airport fees and the service fee included. From Times Square, Business Premium SUV is $228, Electric Class $250 and Luxury Sprinter from $450. A tip is optional and 100% goes to your chauffeur."],
  ["How much is a car to LaGuardia?", "It's $167 in a Business SUV from Times Square, with tolls, airport fees and the service fee included. Executive Sedan is $143, Business Premium SUV $198, Electric Class $215, First Class $257 and Luxury Sprinter from $450."],
  ["How much is a car service by the hour in NYC?", "It's $85 per hour in an Executive Sedan and from $95 in a Business SUV, with a 3-hour minimum, or 4 hours in a Sprinter. A 12% service fee is added at booking, and tolls and parking are charged after the ride."],
  ["What is the shortest hourly booking?", "Three hours, or four in a Sprinter. For an Executive Sedan that's $255 plus the service fee, with tolls and parking after the ride."],
  ["When is my fare confirmed?", "Your car, class and fare are confirmed when you pay, and the confirmation email has them in writing."],
];
const RATES_CLASSES = [
  ["airport-suv", "Business SUV", "Chevrolet Suburban or similar, GMC Denali, Lincoln Navigator", "185", "190", "197", "167"],
  ["airport-premium", "Business Premium SUV", "Cadillac Escalade ESV", "228", "225", "230", "198"],
  ["airport-vip", "VIP First Class SUV", "2026 or 2027 Cadillac Escalade ESV", "350", "350", "350", "350"],
  ["airport-first", "First Class", "Mercedes-Benz S-Class, BMW 7 Series", "310", "304.52", "293", "257"],
  ["airport-sedan", "Executive Sedan", "Mercedes-Benz E-Class or similar", "170", "175", "172", "143"],
  ["airport-electric", "Electric Class", "Cadillac Lyriq or similar", "250", "250", "250", "215"],
  ["airport-sprinter", "Luxury Sprinter", "Six kinds of Sprinter, lowest prices shown", "450", "485", "475", "450"],
];
const RATES_AIRPORT_OFFERS = RATES_CLASSES.filter(([id]) => id !== "airport-sprinter").flatMap(([id, name, , jfk, ewr, teb, lga]) => [
  [`Airport transfer, JFK, ${name}`, id, jfk, ["JFK"]],
  [`Airport transfer, Newark, ${name}`, id, ewr, ["EWR"]],
  [`Airport transfer, Teterboro, ${name}`, id, teb, ["TEB"]],
  [`Airport transfer, LaGuardia, ${name}`, id, lga, ["LGA"]],
]).concat([["Business SUV", "290"], ["Business Premium SUV", "325"], ["VIP First Class SUV", "400"], ["First Class", "420"], ["Executive Sedan", "250"], ["Electric Class", "350"]].map(([name, price]) => [`Airport transfer, Westchester, ${name}`, "airport-hpn", price, ["HPN"]]), [["Airport transfer, Morristown, VIP First Class SUV", "airport-mmu", "400", ["MMU"]]]);
const RATES_SPRINTER_OFFERS = [
  ["Jet Sprinter", "550", "605", ["JFK", "EWR", "TEB", "LGA"]],
  ["Limo Sprinter, 10 passengers", "550", "605", ["JFK", "EWR", "TEB", "LGA"]],
  ["Presidential Sprinter", "625", "685", ["JFK", "EWR", "TEB", "LGA"]],
  ["Executive Luxury Sprinter", "450", "485", ["JFK", "EWR", "TEB", "LGA"]],
  ["Limo Sprinter, 14 passengers", "675", "735", ["JFK", "EWR", "TEB", "LGA"]],
  ["White Limo Sprinter", "707.14", "785", ["JFK", "EWR", "TEB", "LGA"]],
];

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

const squash = (s) => String(s).replace(/\s+/g, " ").trim();
const COPY_ATTRS = new Set(["alt", "aria-label", "title", "placeholder", "value"]);
const COPY_METAS = 'meta[name="description"][content], meta[property^="og:"][content], meta[name^="twitter:"][content]';
const BLOCKS = "p, li, dd, dt, td, th, caption, summary, h1, h2, h3, h4, figcaption, legend, label, option";

function read(file) {
  const { document } = new JSDOM(readFileSync(join(ROOT, file), "utf8")).window;
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((n) => JSON.parse(n.textContent));
  const strings = [];
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
    else if (typeof v === "string") strings.push(v);
  };
  ld.forEach(walk);
  const body = document.body.cloneNode(true);
  for (const n of body.querySelectorAll("script, style")) n.remove();
  const parts = [];
  const w = document.createTreeWalker(body, 4);
  while (w.nextNode()) parts.push(w.currentNode.nodeValue);
  const attrs = [...document.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => [a.name, a.value]));
  const metas = [...document.querySelectorAll(COPY_METAS)].map((m) => m.getAttribute("content"));
  const copy = [
    ...[...document.querySelectorAll("*")].flatMap((el) => [...el.attributes].filter((a) => COPY_ATTRS.has(a.name)).map((a) => [a.name, a.value])),
    ...metas.map((v) => ["content", v]),
  ];
  const blocks = [...body.querySelectorAll(BLOCKS)].map((el) => squash(el.textContent));
  return {
    document,
    graph: ld.flatMap((b) => b["@graph"] || [b]),
    strings,
    attrs,
    copy,
    title: document.title,
    text: squash(parts.join(" ")),
    blocks: [...blocks, ...metas.map(squash), ...strings.map(squash), squash(document.title)],
  };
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

const FILES = htmlFiles(ROOT);
const pages = new Map(FILES.map((f) => [f, read(f)]));

check("page discovery found the site, the rates page, the faq and the terms", () => {
  assert.ok(FILES.length >= 30, `only ${FILES.length} html files`);
  for (const f of ["rates.html", "faq.html", "terms-of-service.html", "blog.html", "index.html"]) assert.ok(FILES.includes(f), `${f} is missing`);
});

const banned = (haystack) => {
  const low = haystack.toLowerCase();
  return BANNED.filter((s) => (s.startsWith("$") ? new RegExp(`\\$\\s*${s.slice(1)}(?!\\d)`).test(haystack) : low.includes(s.toLowerCase())));
};

for (const [file, p] of pages) {
  check(`${file}: none of the retired pricing phrases in text, attributes or json-ld`, () => {
    const hits = [];
    for (const s of banned(p.title)) hits.push(`title: ${s}`);
    for (const s of banned(p.text)) hits.push(`text: ${s}`);
    for (const [name, value] of p.attrs) for (const s of banned(value)) hits.push(`${name}=: ${s}`);
    for (const v of p.strings) for (const s of banned(v)) hits.push(`json-ld: ${s}`);
    assert.deepEqual([...new Set(hits)], []);
  });

  check(`${file}: no em dash, en dash or semicolon in visible copy, copy attributes or json-ld`, () => {
    const bad = /[—–;]/;
    const hits = [];
    if (bad.test(p.title)) hits.push(`title: ${p.title}`);
    const m = bad.exec(p.text);
    if (m) hits.push(`text: ...${p.text.slice(Math.max(0, m.index - 50), m.index + 20)}...`);
    for (const [name, value] of p.copy) if (bad.test(value)) hits.push(`${name}=${value.slice(0, 80)}`);
    for (const v of p.strings) if (bad.test(v)) hits.push(`json-ld: ${v.slice(0, 80)}`);
    assert.deepEqual(hits, []);
  });

  check(`${file}: no NYC sales tax or Black Car Fund percentage in text, attributes or json-ld`, () => {
    const tax = /\b(?:8\.875|2\.25)\s*(?:%|percent)|(?:sales tax|Black Car Fund)\s*\(\s*\d/i;
    const hits = [p.title, p.text, ...p.attrs.map(([, v]) => v), ...p.strings].filter((v) => tax.test(v)).map((v) => v.slice(Math.max(0, v.search(tax) - 40), v.search(tax) + 40));
    assert.deepEqual(hits, []);
  });

  check(`${file}: the fleet size is never written as a word in text, attributes or json-ld (seat counts stay)`, () => {
    const fleet = /\btwelve (vehicles|cars)\b|\ball twelve\b(?! service areas)|\b(four )?of the twelve\b/i;
    const hits = [p.title, p.text, ...p.attrs.map(([, v]) => v), ...p.strings].filter((v) => fleet.test(v)).map((v) => v.slice(Math.max(0, v.search(fleet) - 40), v.search(fleet) + 40));
    assert.deepEqual(hits, []);
  });

  check(`${file}: a text link that opens a new tab carries the external icon and says so, apart from WhatsApp links and icon-only links`, () => {
    const bad = [...p.document.querySelectorAll('a[target="_blank"]')].filter((a) => {
      if (/^https:\/\/wa\.me\//.test(a.getAttribute("href")) || a.querySelector("svg") && !a.querySelector('use[href="#i-external"]') && !squash([...a.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(""))) return false;
      return !(a.querySelector('svg[aria-hidden="true"] use[href="#i-external"]') && /\(opens in a new tab\)$/.test(squash(a.textContent)));
    }).map((a) => `${squash(a.textContent).slice(0, 60)} -> ${a.getAttribute("href")}`);
    assert.deepEqual(bad, []);
  });

  check(`${file}: every approved sentence that is used is byte exact`, () => {
    const bad = [];
    for (const [id, prefix] of Object.entries(PREFIX)) {
      for (const block of p.blocks) if (block.includes(prefix) && !block.includes(A[id])) bad.push(`${id}: "${block.slice(Math.max(0, block.indexOf(prefix)), block.indexOf(prefix) + 160)}"`);
    }
    assert.deepEqual([...new Set(bad)], []);
  });
}

for (const [id, files] of Object.entries(USED)) {
  for (const file of files) {
    check(`${file}: carries approved sentence ${id}`, () => {
      const p = pages.get(file);
      assert.ok(p, `${file} is missing`);
      assert.ok(p.blocks.some((b) => b.includes(A[id])), `${id} not found`);
    });
  }
}

const faqAnswer = (p, question) => {
  const node = p.graph.find((n) => [].concat(n["@type"]).includes("FAQPage"));
  const q = node && node.mainEntity.find((e) => e.name === question);
  return q ? q.acceptedAnswer.text : undefined;
};
const visibleAnswer = (p, question) => {
  const d = [...p.document.querySelectorAll("main details")].find((x) => squash(x.querySelector("summary").textContent) === question);
  if (!d) return undefined;
  const body = d.cloneNode(true);
  body.querySelector("summary").remove();
  return squash(body.textContent);
};

check("faq.html: the tolls and gratuity answer is exact, visible and in json-ld, with tolls included only on airport transfers to or from a New York City address", () => {
  const p = pages.get("faq.html");
  const question = "Are tolls and tips included in the rate?";
  assert.equal(visibleAnswer(p, question), FAQ_TOLLS);
  assert.equal(faqAnswer(p, question), FAQ_TOLLS);
});

check("faq.html: the outside New York City answer prices one-way trips when you book with no distance limit and online payment, each stop at the stop fee or more, and says Canada trips book online too, exact, visible and in json-ld, and the next answer says we drive to Toronto, Montreal and the rest of Ontario and Quebec, Electric Class takes trips under 400 miles, shows the price when you book and pays online, and the Executive Sedan, Business SUV and Business Premium SUV run 24/7 with a car within an hour for a last-minute call", () => {
  const p = pages.get("faq.html");
  const question = "Do you drive outside New York City?";
  assert.equal(visibleAnswer(p, question), FAQ_OUTSIDE);
  assert.equal(faqAnswer(p, question), FAQ_OUTSIDE);
  assert.doesNotMatch(FAQ_OUTSIDE, /\$/);
  assert.deepEqual([...p.document.querySelectorAll("#q-outside-city a")].map((a) => [a.getAttribute("href"), squash(a.textContent)]), [["/rates#distance", "priced when you book"]]);
  assert.equal(visibleAnswer(p, "Do you drive to Canada?"), FAQ_CANADA);
  assert.equal(faqAnswer(p, "Do you drive to Canada?"), FAQ_CANADA);
  assert.equal(p.document.getElementById("q-outside-city").nextElementSibling.id, "q-canada");
  assert.doesNotMatch(FAQ_CANADA + FAQ_OUTSIDE, /quote|every vehicle|Sprinter|WhatsApp|[\u2013\u2014;]/);
  assert.deepEqual([...p.document.querySelectorAll("#q-canada a")].map((a) => a.getAttribute("href")), []);
});

check("faq.html: the pets answer is exact, visible and in json-ld, right after the family answer, says the dog is chosen under Dogs, the row of the booking form, charged once even on a round trip at the price on the rates page, and that service animals ride free, links the pet page, with no price of its own on the page", () => {
  const p = pages.get("faq.html");
  const question = "Can I bring my dog?";
  const want = "Yes. Choose a small or large dog under Dogs when you book and tell us about your dog in the notes. Each dog is charged once, even on a round trip, at the price on our rates page. Our page on pet friendly car service covers airports and long trips with a dog. Service animals ride free.";
  assert.equal(visibleAnswer(p, question), want);
  assert.equal(faqAnswer(p, question), want);
  const q = p.document.getElementById("q-pets");
  assert.ok(q && q.matches("details.acc") && q.previousElementSibling.id === "q-family-car" && q.nextElementSibling.id === "q-wifi");
  assert.equal(q.querySelector('a[href="/rates#add-ons"]').textContent, "rates page");
  assert.equal(q.querySelector('a[href="/pet-friendly-car-service-nyc"]').textContent, "pet friendly car service");
  const faq = p.graph.find((n) => n["@type"] === "FAQPage").mainEntity.map((x) => x.name);
  assert.equal(faq[faq.indexOf("Which car fits a family of 7 or more?") + 1], question);
  assert.doesNotMatch(want, /[\u2013\u2014;$]/);
});

check("the pets copy is plain: no em dash, en dash or semicolon in the booking form group, its error, the rates fact, the FAQ answer, the terms list, the reserve hint or the Checkout texts", () => {
  const book = pages.get("book.html").document;
  const texts = [book.getElementById("bk-pets").textContent, ERRORS.dogs.text, RATES_FACTS.Pets, TERMS_PAYMENTS, RATES_CANCELLATION, ...Object.values(CHECKOUT_COPY)];
  for (const text of texts) assert.doesNotMatch(text, /[\u2013\u2014;]/, text);
  assert.ok(TERMS_PAYMENTS.includes("meet and greet, child seats, pets and tip you chose"));
  assert.ok(TERMS_PAYMENTS.includes("you chose. Service animals ride free and are never charged as pets. Prices"));
  assert.ok(RATES_FACTS.Pets.includes("Service animals ride free"), RATES_FACTS.Pets);
});

check("services.html: the Rates list names the three bookable extras, with pets and no pet price, schedule.html asks for pets in the notes, and the FAQ pets keywords do not promise emotional support animals ride free", () => {
  const items = [...pages.get("services.html").document.querySelectorAll("#rates ul.assure li")].map((li) => [li.querySelector("use").getAttribute("href"), squash(li.querySelector("b").textContent), squash(li.querySelector("span").textContent)]);
  assert.deepEqual(items, [
    ["#i-plane-arrive", "Meet and greet", "Your chauffeur waits inside the terminal with a name sign, for an extra charge, plus any airport parking"],
    ["#i-child", "Child seats", "Child, infant and booster seats, $20 per seat, charged at booking."],
    ["#i-check", "Pets", "Small and large dogs, for an extra charge per booking. Service animals ride free"],
  ]);
  assert.equal(squash(pages.get("schedule.html").document.getElementById("s-notes-hint").textContent), "The seat you'd like and each child's age, weight and height for child seats, pets, extra stops, a car waiting between meetings, or anything your chauffeur should know.");
  assert.equal(pages.get("faq.html").document.getElementById("q-pets").getAttribute("data-k"), "pet pets puppy animal service guide");
});

check("faq.html: the family answer gives the Luxury Sprinter its 14 seats, says the price shows when you book and fits a family of 6 in a Business SUV, exact, visible and in json-ld", () => {
  const p = pages.get("faq.html");
  const question = "Which car fits a family of 7 or more?";
  const want = "Book a Luxury Sprinter. It seats up to 14, and you see the price when you book. A family of 6 fits a Business SUV, or a Sprinter when a child needs a car seat.";
  assert.equal(visibleAnswer(p, question), want);
  assert.equal(faqAnswer(p, question), want);
});

check("about.html: What we do says other one-way trips are priced when you book and paid online, linked to the quotes on the rates page", () => {
  const p = pages.get("about.html");
  const para = [...p.document.querySelectorAll("main p")].find((x) => squash(x.textContent).startsWith("Airport rides to JFK, LaGuardia, Newark and Teterboro, and cars to Westchester Airport, have a fixed price, shown before you book."));
  assert.ok(para, "no What we do paragraph");
  assert.ok(squash(para.textContent).endsWith("with a 3-hour minimum, or 4 hours in a Sprinter. Other one-way trips are priced when you book, and you can pay online."), squash(para.textContent));
  assert.deepEqual([...para.querySelectorAll('a[href="/rates#distance"]')].map((a) => squash(a.textContent)), ["priced when you book"]);
});

check("faq.html: the airport rates answer names every airport and every class, visible and in json-ld", () => {
  const p = pages.get("faq.html");
  const question = "What are the airport rates?";
  const want = `${A.A1} All our rates are on the rates page.`;
  assert.equal(visibleAnswer(p, question), want);
  assert.equal(faqAnswer(p, question), want);
});

const WESTCHESTER = [
  ["index.html", "A fixed total to or from JFK, LaGuardia, Newark and Teterboro, and for cars at Westchester Airport, shown before you book.", ["A fixed total to or from JFK, LaGuardia, Newark and Teterboro, shown before you book.", "A fixed total to or from JFK, LaGuardia, Newark, Teterboro and Westchester, shown before you book."]],
  ["services.html", "Our chauffeur and black car services in New York City include fixed price rides to JFK, LaGuardia, Newark, Teterboro and Westchester, and cars by the hour.", "include fixed price rides to JFK, LaGuardia, Newark and Teterboro,"],
  ["services.html", "JFK, LaGuardia, Newark, Teterboro and Westchester", "JFK, LaGuardia, Newark and Teterboro"],
  ["fleet.html", "Book it by the hour or as a fixed price airport ride to JFK, LaGuardia, Newark Liberty, Teterboro or Westchester.", "airport ride to JFK, LaGuardia, Newark Liberty or Teterboro."],
  ["fleet.html", "Book them by the hour or as a fixed price airport ride to JFK, LaGuardia, Newark, Teterboro or Westchester.", "airport ride to JFK, LaGuardia, Newark or Teterboro."],
  ["corporate-car-service-nyc.html", "by the hour for meeting days or one way to JFK, LaGuardia, Newark, Teterboro and Westchester at a fixed price.", "one way to JFK, LaGuardia, Newark and Teterboro at a fixed price."],
  ["corporate-car-service-nyc.html", "Fixed airport prices", ["Fixed prices to JFK, LaGuardia, Newark and Teterboro", "Fixed prices to JFK, LaGuardia, Newark, Teterboro and Westchester"]],
  ["corporate-car-service-nyc.html", "A fixed total to or from JFK, LaGuardia, Newark and Teterboro, and for cars at Westchester Airport, shown before you book.", ["A fixed total to or from JFK, LaGuardia, Newark and Teterboro, shown before you book.", "A fixed total to or from JFK, LaGuardia, Newark, Teterboro and Westchester, shown before you book."]],
  ["corporate-car-service-nyc.html", "A hotel concierge or front desk can send a guest by car to JFK, LaGuardia, Newark, Teterboro or Westchester Airport at a fixed price from the hotel door, or book a car by the hour for an evening out.", "send a guest to JFK, LaGuardia, Newark or Teterboro at a fixed price"],
  ["chauffeur-service-nyc.html", "We also offer fixed airport prices to JFK, LaGuardia, Newark, Teterboro and Westchester.", "fixed airport prices to JFK, LaGuardia, Newark and Teterboro."],
  ["wedding-car-service-nyc.html", "Guests flying in for the weekend can book their own ride from JFK, LaGuardia, Newark, Teterboro or Westchester at a fixed airport price.", "from JFK, LaGuardia, Newark or Teterboro at a fixed airport price."],
  ["car-service-with-car-seat-nyc.html", "Rides between New York City and these four airports have a fixed price, shown before you book. Cars between New York City and Westchester Airport have a fixed price too.", "any of the four airports"],
  ["locations.html", "Airport rides have fixed prices from all five boroughs to JFK, LaGuardia, Newark Liberty and Teterboro, and for cars to Westchester Airport.", ["from all five boroughs to JFK, LaGuardia, Newark Liberty and Teterboro.", "Newark Liberty, Teterboro and Westchester."]],
  ["locations.html", "Outside the city, we drive to and from four more airports with airline flights, from MacArthur on Long Island and Stewart in the Hudson Valley to Philadelphia and Bradley in Connecticut. For these airports, you see the price when you book.", "five more airports"],
  ["locations/manhattan.html", "Chauffeur and black car service from Inwood to Battery Park City, with fixed airport prices and hourly service by vehicle class.", "all four airports"],
  ["blog/car-seats-nyc-car-service-parents-november-19.html", "the seats are added to it when you book. Cars between New York City and Westchester Airport have a fixed price too.", "the seats are added to it when you book. For terminal details"],
  ["blog/corporate-black-car-nyc-april-3.html", "Airport rides to JFK, LaGuardia, Newark or Teterboro, and cars between New York City and Westchester Airport, show their fixed total by class before you book.", "Airport rides to JFK, LaGuardia, Newark or Teterboro show"],
  ["blog/corporate-black-car-nyc-april-3.html", "Cars between New York City and JFK, LaGuardia, Newark, Teterboro or Westchester Airport have a fixed price by class, with tolls and fees included.", "Newark and Teterboro have a fixed price by class"],
  ["blog/manhattan-hourly-chauffeur-service-april-10.html", "A single airport ride has a fixed price to JFK, LaGuardia, Newark or Teterboro, and for cars to Westchester Airport.", ["fixed price to JFK, LaGuardia, Newark or Teterboro.", "fixed price to JFK, LaGuardia, Newark, Teterboro or Westchester."]],
  ["blog/nyc-limo-service-comparison-guide-april-29.html", "Airport rides to JFK, LaGuardia, Newark and Teterboro, and cars between New York City and Westchester Airport, show their fixed total by class before you book, and hourly bookings use the published rate for the class.", "Airport rides to JFK, LaGuardia, Newark and Teterboro show"],
  ["blog/nyc-limo-service-comparison-guide-april-29.html", "Our airport rides to JFK, LaGuardia, Newark or Teterboro, and cars to Westchester Airport, show their fixed total by class before you book.", "Our airport rides to JFK, LaGuardia, Newark or Teterboro show"],
  ["about.html", "Airport rides to JFK, LaGuardia, Newark and Teterboro, and cars to Westchester Airport, have a fixed price, shown before you book.", ["Airport rides to JFK, LaGuardia, Newark and Teterboro have a fixed price", "Airport rides to JFK, LaGuardia, Newark, Teterboro and Westchester have a fixed price"]],
  ["pet-friendly-car-service-nyc.html", "with tolls, airport fees and the service fee included. Cars between New York City and Westchester Airport have a fixed price too. The dog is added to that total when you book.", "Dogs also ride to Westchester,"],
  ["extra-luggage-car-service-nyc.html", "Your bags add nothing to it, on rides to or from JFK, LaGuardia, Newark and Teterboro, and for cars at Westchester Airport.", "on rides to or from JFK, LaGuardia, Newark and Teterboro."],
  ["blog/wedding-event-limo-nyc-march-27.html", "Guests flying in the day before can use our fixed airport prices from JFK, LaGuardia, Newark, Teterboro and Westchester.", "fixed airport prices from JFK, LaGuardia, Newark and Teterboro."],
];
check("the pages that give the fixed airport prices name Westchester too, for cars wherever a sentence speaks of every vehicle, and none keeps its four airport wording or the wording that gave a Sprinter the Westchester price", () => {
  const missing = [];
  const kept = [];
  for (const [file, now, old] of WESTCHESTER) {
    const p = pages.get(file);
    if (!p.blocks.some((b) => b.includes(now))) missing.push(`${file}: ${now}`);
    for (const was of [].concat(old)) if (p.blocks.some((b) => b.includes(was)) || p.copy.some(([, v]) => squash(v).includes(was))) kept.push(`${file}: ${was}`);
  }
  assert.deepEqual([missing, kept], [[], []]);
  const manhattan = pages.get("locations/manhattan.html");
  const said = [...manhattan.document.querySelectorAll('meta[name="description"], meta[property="og:description"]')].map((m) => m.getAttribute("content"));
  const service = manhattan.graph.find((n) => n["@type"] === "Service" || n.serviceType);
  assert.deepEqual([...said, service && service.description], Array(3).fill(WESTCHESTER.find(([file]) => file === "locations/manhattan.html")[1]));
});

check("corporate-car-service-nyc.html: the airport section heading names no airport, so it never gives a Sprinter the Westchester price, and its card says the Westchester price is for cars", () => {
  const h = pages.get("corporate-car-service-nyc.html").document.getElementById("airports-h");
  assert.equal(squash(h.textContent), "Fixed airport prices");
  assert.equal(squash(h.nextElementSibling.textContent), "A fixed total to or from JFK, LaGuardia, Newark and Teterboro, and for cars at Westchester Airport, shown before you book. Tolls, airport fees and the service fee are included.");
});

const LEAF = "p, li, dd, dt, td, th, caption, summary, h1, h2, h3, h4, figcaption";
const leaves = (p) => {
  const main = p.document.querySelector("main");
  return main ? [...main.querySelectorAll(LEAF)].filter((el) => !el.closest("form, datalist, select") && !el.querySelector(LEAF)) : [];
};
const sentencesOf = (text) => squash(text).split(/(?<=[.?!])\s+/).filter(Boolean);
const HPN = /Westchester(?! County)/;
const WESTCHESTER_FIXED = {
  "about.html": ["Airport rides to JFK, LaGuardia, Newark and Teterboro, and cars to Westchester Airport, have a fixed price, shown before you book."],
  "black-car-service-brooklyn.html": ["Cars between New York City and Westchester Airport have a fixed total too."],
  "blog/car-seats-nyc-car-service-parents-november-19.html": ["Cars between New York City and Westchester Airport have a fixed price too."],
  "blog/corporate-black-car-nyc-april-3.html": [
    "Cars between New York City and JFK, LaGuardia, Newark, Teterboro or Westchester Airport have a fixed price by class, with tolls and fees included.",
    "Airport rides to JFK, LaGuardia, Newark or Teterboro, and cars between New York City and Westchester Airport, show their fixed total by class before you book.",
  ],
  "blog/manhattan-hourly-chauffeur-service-april-10.html": ["A single airport ride has a fixed price to JFK, LaGuardia, Newark or Teterboro, and for cars to Westchester Airport."],
  "blog/nyc-limo-service-comparison-guide-april-29.html": [
    "Airport rides to JFK, LaGuardia, Newark and Teterboro, and cars between New York City and Westchester Airport, show their fixed total by class before you book, and hourly bookings use the published rate for the class.",
    "Our airport rides to JFK, LaGuardia, Newark or Teterboro, and cars to Westchester Airport, show their fixed total by class before you book.",
  ],
  "blog/wedding-event-limo-nyc-march-27.html": ["Guests flying in the day before can use our fixed airport prices from JFK, LaGuardia, Newark, Teterboro and Westchester."],
  "car-service-with-car-seat-nyc.html": ["Cars between New York City and Westchester Airport have a fixed price too."],
  "chauffeur-service-nyc.html": ["We also offer fixed airport prices to JFK, LaGuardia, Newark, Teterboro and Westchester."],
  "corporate-car-service-nyc.html": [
    "A car and chauffeur for your team in New York City, by the hour for meeting days or one way to JFK, LaGuardia, Newark, Teterboro and Westchester at a fixed price.",
    "A fixed total to or from JFK, LaGuardia, Newark and Teterboro, and for cars at Westchester Airport, shown before you book.",
    "A hotel concierge or front desk can send a guest by car to JFK, LaGuardia, Newark, Teterboro or Westchester Airport at a fixed price from the hotel door, or book a car by the hour for an evening out.",
  ],
  "faq.html": ["Cars between New York City and Westchester Airport have a fixed total too."],
  "fleet.html": [
    "Book it by the hour or as a fixed price airport ride to JFK, LaGuardia, Newark Liberty, Teterboro or Westchester.",
    "Book them by the hour or as a fixed price airport ride to JFK, LaGuardia, Newark, Teterboro or Westchester.",
  ],
  "index.html": ["A fixed total to or from JFK, LaGuardia, Newark and Teterboro, and for cars at Westchester Airport, shown before you book."],
  "locations.html": ["Airport rides have fixed prices from all five boroughs to JFK, LaGuardia, Newark Liberty and Teterboro, and for cars to Westchester Airport.", "At Westchester the fixed price is for cars."],
  "pet-friendly-car-service-nyc.html": ["Cars between New York City and Westchester Airport have a fixed price too."],
  "private-jet-car-service-nyc.html": [
    "Cars between Westchester Airport and New York City have a fixed price too.",
    "Cars at Westchester have a fixed price.",
    "A car between a Westchester FBO and an address in the five boroughs has a fixed total too.",
    "A car between a Westchester FBO and the five boroughs has a fixed total.",
  ],
  "services.html": [
    "Our chauffeur and black car services in New York City include fixed price rides to JFK, LaGuardia, Newark, Teterboro and Westchester, and cars by the hour.",
    "At Westchester the fixed price is for cars.",
    "Cars between Westchester Airport and New York City have a fixed price too.",
  ],
  "wedding-car-service-nyc.html": ["Guests flying in for the weekend can book their own ride from JFK, LaGuardia, Newark, Teterboro or Westchester at a fixed airport price."],
};
check("every sentence that gives Westchester Airport a fixed price, visible, in a meta or in json-ld, is one of the approved sentences, which say cars wherever they speak of every vehicle, so a Sprinter is never promised the Westchester price", () => {
  const found = [];
  for (const [file, p] of pages) {
    const metas = p.copy.filter(([name]) => name === "content").map(([, v]) => v);
    const seen = new Set();
    for (const text of [...leaves(p).map((el) => el.textContent), ...metas, ...p.strings]) for (const s of sentencesOf(text)) if (HPN.test(s) && /\bfixed\b/i.test(s)) seen.add(s);
    if (seen.size) found.push([file, [...seen].sort()]);
  }
  assert.deepEqual(found, Object.entries(WESTCHESTER_FIXED).map(([file, list]) => [file, [...list].sort()]).sort(([a], [b]) => (a < b ? -1 : 1)));
});

check("every paragraph that gives JFK, LaGuardia, Newark and Teterboro a fixed price names Westchester Airport too, apart from the 10 location and Brooklyn ledes, the 11 map captions and the We pick up sentences left as they were", () => {
  const flagged = [];
  const left = [];
  for (const [file, p] of pages) for (const el of leaves(p)) {
    const text = sentencesOf(el.textContent).filter((s) => !s.startsWith("We pick up ")).join(" ");
    if (!/\bfixed\b/i.test(text) || !["JFK", "LaGuardia", "Newark", "Teterboro"].every((name) => text.includes(name)) || HPN.test(text)) continue;
    const lede = el.matches("p.lede") && (file.startsWith("locations/") || file === "black-car-service-brooklyn.html");
    const caption = el.matches("figcaption") && file.startsWith("locations/") && /^Fixed prices from .+ to JFK, LaGuardia, Newark and Teterboro\. Lines mark destinations, not road routes\.$/.test(text);
    if (lede || caption) left.push(`${el.tagName} ${file}`);
    else flagged.push(`${file}: ${text.slice(0, 160)}`);
  }
  assert.deepEqual(flagged, []);
  assert.deepEqual([left.filter((x) => x.startsWith("P ")).length, left.filter((x) => x.startsWith("FIGCAPTION ")).length], [10, 11]);
});

check("terms-of-service.html: the #payments section is exact and dated, with tolls at booking only on airport transfers to or from a New York City address and airport transfers to or from an address outside New York City priced by distance and time at no less than the airport fare", () => {
  const p = pages.get("terms-of-service.html");
  const h = p.document.getElementById("payments");
  assert.ok(h, "no #payments");
  const parts = [];
  for (let n = h.nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) parts.push(squash(n.textContent));
  const text = parts.join(" ");
  assert.ok(text.includes(TERMS_PAYMENTS), text);
  const page = p.graph.find((n) => n["@type"] === "WebPage");
  assert.equal(page.dateModified, "2026-12-23");
  assert.ok(p.text.includes("Last Updated: December 23, 2026"));
  assert.ok(!p.text.includes("November 21, 2026"));
  assert.ok(!p.text.includes("November 17, 2026"));
  assert.ok(!p.text.includes("October 30, 2026"));
});

const rates = pages.get("rates.html");
const meta = (selector) => rates.document.querySelector(selector)?.getAttribute("content");

check("rates.html: title, description, og copies and the WebPage description are exact", () => {
  assert.equal(rates.title, RATES_TITLE);
  assert.equal(meta('meta[property="og:title"]'), RATES_TITLE);
  assert.equal(meta('meta[name="description"]'), RATES_DESCRIPTION);
  assert.equal(meta('meta[property="og:description"]'), RATES_DESCRIPTION);
  assert.equal(rates.graph.find((n) => n["@type"] === "WebPage").description, RATES_DESCRIPTION);
});

check("rates.html: the lede is exact", () => {
  assert.equal(squash(rates.document.querySelector("main .lede").textContent), RATES_LEDE);
  assert.ok(RATES_LEDE.split(/\s+/).length <= 35, "the rates lede stays short");
});

check("rates.html: the airport table rows, columns and footer are exact", () => {
  const table = rates.document.getElementById("jfk").closest("table");
  assert.equal(table.id, "airport-rates");
  assert.equal(squash(table.querySelector("caption").textContent), "One way airport transfers to or from Times Square in Manhattan, per car, by vehicle class.");
  assert.deepEqual([...table.querySelectorAll("thead th")].map((th) => squash(th.textContent)), ["Class and vehicles", "JFK", "Newark", "Teterboro", "LaGuardia"]);
  const firstText = (el) => [...el.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim())?.nodeValue;
  const rows = [...table.querySelectorAll("tbody tr")].map((tr) => [tr.id, squash(tr.querySelector("th").firstChild.textContent), squash(tr.querySelector("th small").textContent), ...[...tr.querySelectorAll("td")].map((td) => squash(firstText(td)))]);
  assert.deepEqual(rows, RATES_CLASSES.map(([id, name, vehicles, ...prices]) => [id, name, vehicles, ...prices.map((price) => `$${Number(price).toFixed(2)}`)]), "every price in the table shows its cents, as /book does");
  assert.deepEqual([...table.querySelectorAll("tfoot td")].map((td) => squash(td.textContent)), ["One-way totals in either direction, with tolls, airport fees and the service fee included. Other addresses show their total before you pay. The Business SUV and Executive Sedan between Manhattan and JFK or Newark, First Class between Manhattan and JFK and the Business Premium SUV between Manhattan and Newark have one flat price for every address. Electric Class and Luxury Sprinter have one flat price anywhere in New York City. The VIP First Class SUV has one flat price anywhere in New York City, Hoboken, Jersey City and Bayonne."]);
});

check("rates.html: both First Class model lines keep S-Class in one nowrap span and join BMW 7 Series with no-break spaces", () => {
  for (const id of ["airport-first", "first-class"]) {
    const m = rates.document.getElementById(id).querySelector("th small");
    assert.deepEqual([[...m.querySelectorAll("span.nowrap")].map((n) => n.textContent), m.textContent.includes("BMW\u00a07\u00a0Series")], [["S-Class"], true], id);
  }
});

check("rates.html: #airport-total is one line after the airport table with no fare split, and the rates page has no fare, service fee or toll figure", () => {
  const line = rates.document.getElementById("airport-total");
  assert.ok(line && line.matches("p"), "no p#airport-total");
  assert.equal(rates.document.getElementById("jfk").closest(".table-scroll").nextElementSibling, line, "#airport-total does not follow the airport table");
  assert.equal(squash(line.textContent), "Every airport price includes tolls, airport fees and the 12% service fee. Any meet and greet, child seats, pets and your tip are added when you book.");
  assert.doesNotMatch(squash(rates.document.querySelector("main").textContent), /What a Business SUV total includes|\$(?:153\.79|153\.75|154\.00|18\.45|18\.48|12\.76|22\.80)/);
});

check("rates.html: the hourly caption says the service fee is added at booking and tolls and parking come after the ride", () => {
  const caption = squash(rates.document.getElementById("hourly-caption").textContent);
  assert.ok(caption.endsWith(RATES_HOURLY_CAPTION), caption);
  assert.ok(caption.startsWith("Hourly rates by vehicle class, with the cost of the 3-hour minimum."), caption);
  assert.deepEqual([...rates.document.querySelectorAll("#hourly-caption ~ thead th")].map((th) => squash(th.textContent)), ["Class and vehicles", "Seats", "Per hour", "Three hours"]);
});

check("rates.html: the add-ons facts and the footnote are exact", () => {
  const facts = Object.fromEntries([...rates.document.querySelectorAll("#add-ons dl.facts dt")].map((dt) => [squash(dt.textContent), squash(dt.nextElementSibling.textContent)]));
  for (const [dt, dd] of Object.entries(RATES_FACTS)) assert.equal(facts[dt], dd, dt);
  assert.deepEqual(Object.keys(facts), ["Meet and greet", "Tip", "Tolls and airport fees", "Service fee", "Free waiting at airports", "Other pickups", "Extra waiting", "Extra stops", "Child seats", "Pets", "Bags", "Cancellation"]);
  const note = squash(rates.document.querySelector("#add-ons dl.facts").nextElementSibling.textContent);
  assert.equal(note, RATES_FOOTNOTE);
});

check("rates.html: the paragraph on charges after the ride is exact and closes the waiting part of the policies", () => {
  const ps = [...rates.document.querySelectorAll("#waiting > p")].map((x) => squash(x.textContent));
  assert.equal(ps.at(-1), RATES_CANCELLATION);
  assert.ok(ps.includes(RATES_CANCELLATION), ps.join(" | "));
});

check("rates.html: the Extra waiting and Cancellation facts link to their policies, with no written-terms wording left", () => {
  const facts = Object.fromEntries([...rates.document.querySelectorAll("#add-ons dl.facts dt")].map((dt) => [squash(dt.textContent), dt.nextElementSibling]));
  assert.equal(squash(facts["Extra waiting"].textContent), "$1.20 to $4.00 a minute after the free waiting, by vehicle class");
  assert.equal(facts["Extra waiting"].querySelector("a").getAttribute("href"), "#waiting");
  assert.equal(squash(facts.Cancellation.textContent), "Free cancellation up to 24 hours before pickup");
  assert.equal(facts.Cancellation.querySelector("a").getAttribute("href"), "#cancellation");
  assert.doesNotMatch(squash(rates.document.querySelector("main").textContent), /in writing with the reservation|written confirmation includes/);
});

check("rates.html: the rate questions are exact and equal in the page and in json-ld", () => {
  const node = rates.graph.find((n) => n["@type"] === "FAQPage");
  assert.deepEqual(node.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), RATES_FAQ);
  assert.deepEqual(RATES_FAQ.map(([q]) => [q, visibleAnswer(rates, q)]), RATES_FAQ);
});

check("rates.html: the OfferCatalog has an airport offer per car class for JFK, Newark, Teterboro and LaGuardia, one per car class for Westchester and one per Sprinter with its lowest and highest total, tolls and fees included, then the hourly offers in class order with the Luxury Sprinter last, the fixed-price routes, the Newark and JFK route, meet and greet and the child seat at its price per seat", () => {
  const catalog = rates.graph.find((n) => n["@type"] === "OfferCatalog");
  const airport = catalog.itemListElement.filter((o) => o.name.startsWith("Airport transfer"));
  assert.deepEqual(airport.map((o) => [o.name, o.url]), [...RATES_AIRPORT_OFFERS.map(([name, id]) => [name, `https://www.nycluxride.com/rates#${id}`]), ...RATES_SPRINTER_OFFERS.map(([name]) => [`Airport transfer, ${name}`, "https://www.nycluxride.com/rates#sprinter-airport"])]);
  airport.slice(RATES_AIRPORT_OFFERS.length).forEach((o, i) => {
    const [, min, max, iata] = RATES_SPRINTER_OFFERS[i];
    assert.deepEqual([o.price, o.priceCurrency], [undefined, "USD"], o.name);
    assert.deepEqual(o.priceSpecification, { "@type": "PriceSpecification", priceCurrency: "USD", minPrice: min, maxPrice: max }, o.name);
    assert.deepEqual([].concat(o.areaServed).map((a) => [a["@type"], a.iataCode]), iata.map((c) => ["Airport", c]), o.name);
  });
  airport.slice(0, RATES_AIRPORT_OFFERS.length).forEach((o, i) => {
    const [, , price, iata] = RATES_AIRPORT_OFFERS[i];
    assert.equal(o.price, price, o.name);
    assert.equal(o.priceCurrency, "USD", o.name);
    assert.deepEqual(o.priceSpecification, { "@type": "PriceSpecification", priceCurrency: "USD", price }, o.name);
    assert.deepEqual([].concat(o.areaServed).map((a) => [a["@type"], a.iataCode]), iata.map((c) => ["Airport", c]), o.name);
  });
  assert.equal(catalog.itemListElement.length, 61);
  assert.deepEqual(catalog.itemListElement.slice(0, 37), airport);
  const hourly = catalog.itemListElement.slice(37);
  const ROUTE = "Fixed-price route, JFK, LaGuardia, Queens or Brooklyn and Jersey City, Hoboken, Bayonne, North Bergen or Union City, ";
  assert.deepEqual(hourly.map((o) => o.name), ["Hourly and as directed, Business SUV", "Hourly and as directed, Business Premium SUV", "Hourly and as directed, VIP First Class SUV", "Hourly and as directed, First Class", "Hourly and as directed, Executive Sedan", "Hourly and as directed, Electric Class", "Hourly and as directed, Luxury Sprinter", ...["Business SUV", "Business Premium SUV", "VIP First Class SUV", "First Class", "Executive Sedan", "Electric Class"].map((c) => ROUTE + c), ...["Business SUV", "Business Premium SUV", "VIP First Class SUV", "First Class", "Executive Sedan", "Electric Class", "Luxury Sprinter"].map((c) => `Fixed-price route, Newark Airport (EWR) to JFK, either direction, ${c}`), "Meet and greet", "Child seat", "Small dog", "Large dog"]);
  assert.deepEqual(hourly.slice(13, 20).map((o) => { const s = o.priceSpecification; return [o.url, s.price, s.minPrice, s.maxPrice]; }), [["suv", "250"], ["premium", "290"], ["vip", "457"], ["first", "377.36"], ["sedan", "218.54"], ["electric", "286"]].map(([id, price]) => [`https://www.nycluxride.com/rates#pair-${id}`, price, undefined, undefined]).concat([["https://www.nycluxride.com/rates#pair-sprinter", undefined, "443", "686"]]));
  assert.deepEqual(hourly.slice(7, 13).map((o) => o.priceSpecification.maxPrice), ["211.43", "251.43", "396", "354.29", "194.28", "285.72"]);
  assert.deepEqual(hourly.at(-3), { "@type": "Offer", name: "Child seat", description: "Child, infant or booster seat, charged for each ride", url: "https://www.nycluxride.com/rates#add-ons", priceCurrency: "USD", price: "20", priceSpecification: { "@type": "PriceSpecification", priceCurrency: "USD", price: "20" } });
  assert.deepEqual(Object.keys(hourly.at(-2)), Object.keys(hourly.at(-1)));
  const dog = (name, price) => ({ "@type": "Offer", name, description: "Charged once per booking. Service animals ride free", url: "https://www.nycluxride.com/rates#add-ons", priceCurrency: "USD", price, priceSpecification: { "@type": "PriceSpecification", priceCurrency: "USD", price } });
  assert.deepEqual(hourly.slice(-2), [dog("Small dog", "20"), dog("Large dog", "45")]);
  assert.deepEqual(hourly.slice(0, 6).map((o) => { const s = o.priceSpecification; return [s["@type"], s.price, s.minPrice, s.maxPrice, s.unitCode]; }), [["UnitPriceSpecification", undefined, "95", "100", "HUR"], ["UnitPriceSpecification", "105", undefined, undefined, "HUR"], ["UnitPriceSpecification", "150", undefined, undefined, "HUR"], ["UnitPriceSpecification", "157.74", undefined, undefined, "HUR"], ["UnitPriceSpecification", "85", undefined, undefined, "HUR"], ["UnitPriceSpecification", "125", undefined, undefined, "HUR"]]);
  assert.deepEqual(hourly[0].priceSpecification.eligibleQuantity, { "@type": "QuantitativeValue", minValue: 3, unitCode: "HUR" });
  assert.deepEqual(hourly.slice(0, 6).map((o) => o.description), Array(6).fill("A 12% service fee is added at booking."));
  assert.deepEqual(hourly[4].priceSpecification.eligibleQuantity, hourly[5].priceSpecification.eligibleQuantity);
  assert.deepEqual(hourly[2].priceSpecification.eligibleQuantity, hourly[0].priceSpecification.eligibleQuantity);
  assert.deepEqual(hourly[5].url, "https://www.nycluxride.com/rates#electric-class");
  assert.deepEqual(hourly[2].url, "https://www.nycluxride.com/rates#vip-first-class-suv");
});

const { MIN_NOTICE_MINUTES, NOTICE_MINUTES, SPRINTER_NOTICE_HOURS, CLASSES } = await import(join(ROOT, "api/_rates.mjs"));
const COPY = await import(join(ROOT, "api/_copy.mjs"));
const BY_CLASS = `for the ${CLASSES.sedan.name}, ${CLASSES.suv.name}, ${CLASSES.premium.name} and ${CLASSES.electric.name}, ${NOTICE_MINUTES.first} minutes for ${CLASSES.first.name} and ${SPRINTER_NOTICE_HOURS} hours for a Sprinter`;
const BY_CLASS_VIP = `for the ${CLASSES.sedan.name}, ${CLASSES.suv.name}, ${CLASSES.premium.name}, ${CLASSES.vip.name} and ${CLASSES.electric.name}, ${NOTICE_MINUTES.first} minutes for ${CLASSES.first.name} and ${SPRINTER_NOTICE_HOURS} hours for a Sprinter`;
const NOTICE = {
  N1: `Book online at least ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS}.`,
  N2: "For a pickup sooner than that, email or WhatsApp us.",
  N3: `Online at least ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS}. Sooner by email or WhatsApp when a car is free.`,
  N4: `For a pickup within the next ${MIN_NOTICE_MINUTES} minutes, email info@nycluxride.com or message us on WhatsApp.`,
  N5: "For a pickup sooner than that, message us on WhatsApp.",
  N6: `Send the trip at least ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS}. For a pickup sooner than that, message us on WhatsApp.`,
  N7: `For a pickup before the markets open, book online at least ${MIN_NOTICE_MINUTES} minutes ahead ${BY_CLASS}.`,
  N8: `Send us the trip at least ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS}.`,
  N9: "For a pickup sooner than that, email info@nycluxride.com or message us on WhatsApp.",
  N10: `Online booking stays open until ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS}.`,
  N11: COPY.FIRST_AHEAD,
  N12: `Book online ${MIN_NOTICE_MINUTES} minutes ahead, ${NOTICE_MINUTES.first} for First Class, ${SPRINTER_NOTICE_HOURS} hours for a Sprinter.`,
  N13: `${MIN_NOTICE_MINUTES} minutes online, ${NOTICE_MINUTES.first} for First Class, ${SPRINTER_NOTICE_HOURS} hours for a Sprinter. Sooner by email or WhatsApp if a car is free.`,
  N14: "For a pickup sooner than the times above, message us on WhatsApp.",
  N15: `Book online at least ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS_VIP}.`,
};
const NOTICE_USED = {
  N1: ["blog/corporate-black-car-nyc-april-3.html", "blog/teterboro-airport-fbos-manhattan-november-19.html"],
  N2: ["about.html", "index.html", "blog/teterboro-airport-fbos-manhattan-november-19.html"],
  N4: ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"],
  N5: ["corporate-car-service-nyc.html"],
  N9: ["faq.html"],
  N11: ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"],
  N12: ["about.html", "corporate-car-service-nyc.html", "index.html"],
  N13: ["contact.html", "schedule.html", "limousine-service-nyc.html", "wedding-car-service-nyc.html", "chauffeur-service-nyc.html", "black-car-service-brooklyn.html", "locations/jfk-airport.html", "locations/queens.html", "locations/manhattan.html", "locations/bronx.html", "locations/staten-island.html", "locations/republic-airport.html", "cruise-terminal-car-service-nyc.html"],
  N14: ["schedule.html"],
  N15: ["faq.html"],
};
const OLD_NOTICE = [/\b(at least|within|less than|under)( the next)? (an?|one|1)[ -]hours?\b/i, /\bnext hour\b/i, /\b(an?|one|1)[ -]hours? (before|ahead of) (the |your )?pickup\b/i, /\b(an?|one|1)[ -]hours? away\b/i];
const HOUR_ELSEWHERE = [
  "Too many codes tried. Try again in an hour.",
  "A message an hour ahead gives us time to keep the car for you.",
  "If your day might run long, message us an hour ahead so we can keep the car for you.",
  "If your day might run late, tell us an hour ahead and we'll try to keep the car longer.",
  "If you'll spend an hour or more at one address, keeping the car by the hour usually costs less than two one-way bookings.",
  "An hour in the park with the photographer, and the Sprinter comes back to the same gate at the end.",
];
const CANADA_HOUR = ["For a last-minute call, a car can be with you within an hour.", "with a car within an hour for a last-minute call."];
const CANADA_PAGES = ["faq.html", "long-distance-car-service.html", "rates.html"];
const TRACK_HOUR = "If you turn tracking off, the car's locations for that booking are deleted within an hour.";
const unCanada = (value) => [...CANADA_HOUR, TRACK_HOUR].reduce((rest, s) => rest.split(s).join(" "), String(value));
const HOUR = /\b(an?|one|1)[ -]hours?\b(?!-)/gi;
const hourHits = (value) => {
  let rest = unCanada(value);
  for (const s of HOUR_ELSEWHERE) rest = rest.split(s).join(" ");
  return [...rest.matchAll(HOUR)].map((m) => rest.slice(Math.max(0, m.index - 50), m.index + 40));
};
const copyStrings = [];
const walkCopy = (v) => (Array.isArray(v) ? v.forEach(walkCopy) : v && typeof v === "object" ? Object.values(v).forEach(walkCopy) : typeof v === "string" && copyStrings.push(v));
walkCopy({ ...COPY });

check(`the online cutoff is MIN_NOTICE_MINUTES, ${MIN_NOTICE_MINUTES} minutes, with ${NOTICE_MINUTES.first} for First Class and ${SPRINTER_NOTICE_HOURS} hours for a Sprinter, and api/_copy.mjs has no hour notice wording`, () => {
  assert.equal(MIN_NOTICE_MINUTES, 30);
  assert.deepEqual([NOTICE_MINUTES.suv, NOTICE_MINUTES.premium, NOTICE_MINUTES.vip, NOTICE_MINUTES.sedan, NOTICE_MINUTES.electric, NOTICE_MINUTES.first, NOTICE_MINUTES.sprinter], [30, 30, 30, 30, 30, 90, 180]);
  assert.equal(COPY.REASONS["short-notice"].text, NOTICE.N4);
  assert.equal(NOTICE.N1, "Book online at least 30 minutes before pickup for the Executive Sedan, Business SUV, Business Premium SUV and Electric Class, 90 minutes for First Class and 3 hours for a Sprinter.");
  assert.equal(NOTICE.N15, "Book online at least 30 minutes before pickup for the Executive Sedan, Business SUV, Business Premium SUV, VIP First Class SUV and Electric Class, 90 minutes for First Class and 3 hours for a Sprinter.");
  assert.deepEqual(copyStrings.filter((v) => OLD_NOTICE.some((re) => re.test(v))), []);
  assert.deepEqual(copyStrings.flatMap(hourHits), []);
});

for (const [file, p] of pages) {
  check(`${file}: no "1 hour" or "within the next hour" notice wording in text, attributes or json-ld, and an hour appears only about extending an hourly booking, waiting at one address, a wedding photo stop or the delete after a turn off of tracking`, () => {
    const all = [p.title, p.text, ...p.attrs.map(([, v]) => v), ...p.strings];
    assert.equal(all.some((v) => CANADA_HOUR.some((s) => String(v).includes(s))), CANADA_PAGES.includes(file), "the car within an hour for a last-minute call is said only about Canada");
    assert.equal(all.some((v) => String(v).includes(TRACK_HOUR)), file === "privacy-policy.html", "the delete within an hour is said only in the privacy policy");
    assert.deepEqual(all.filter((v) => OLD_NOTICE.some((re) => re.test(unCanada(v)))).map((v) => v.slice(0, 160)), []);
    assert.deepEqual(all.flatMap(hourHits), []);
  });
  check(`${file}: every online notice sentence says ${MIN_NOTICE_MINUTES} minutes with ${NOTICE_MINUTES.first} for First Class and ${SPRINTER_NOTICE_HOURS} hours for a Sprinter, or ${SPRINTER_NOTICE_HOURS} hours in the one Sprinter sentence, and is an approved form`, () => {
    const notice = /\b(at least|within the next) (\d+) (minutes|hours?)\b(?= before pickup| ahead|,)/g;
    for (const v of [p.text, ...p.strings]) {
      for (const m of v.matchAll(notice)) {
        const near = v.slice(Math.max(0, m.index - 60), m.index + 60);
        if (v.slice(0, m.index).endsWith("Book a Sprinter ")) assert.ok(v.startsWith(COPY.SPRINTER_AHEAD, m.index - "Book a Sprinter ".length) && Number(m[2]) === SPRINTER_NOTICE_HOURS && m[3] === "hours", near);
        else if (v.slice(0, m.index).endsWith("Book First Class ")) assert.ok(v.startsWith(COPY.FIRST_AHEAD, m.index - "Book First Class ".length) && Number(m[2]) === NOTICE_MINUTES.first, near);
        else assert.equal(Number(m[2]), MIN_NOTICE_MINUTES, near);
      }
    }
    const forms = Object.values(NOTICE);
    for (const b of p.blocks.filter((x) => /at least \d+ minutes (before pickup|ahead)|within the next \d+ minutes|until \d+ minutes before pickup|\d+ minutes (online|ahead), \d+ for First Class/.test(x))) assert.ok(forms.some((f) => b.includes(f)), b.slice(0, 200));
    for (const v of [p.text, ...p.strings]) assert.doesNotMatch(v, /(within the next|in the next|until|sooner than) 90 minutes|(?<!Book First Class )at least 90 minutes/, "no page keeps the old 90 minute notice");
  });
}

for (const [file, p] of pages) {
  if (["faq.html", "rates.html"].includes(file) || file.startsWith("blog/")) continue;
  check(`${file}: the online booking times are said at most once, in short words`, () => {
    const said = [p.text, ...p.strings].join(" ").match(/\b90 (minutes )?for First Class\b/g) || [];
    assert.ok(said.length <= (p.strings.some((v) => /\b90 (minutes )?for First Class\b/.test(v)) ? 2 : 1), `${said.length} times`);
    assert.doesNotMatch(p.text, /30 minutes before pickup for the Executive Sedan, Business SUV, Business Premium SUV(?:, VIP First Class SUV)? and Electric Class/);
  });
}

for (const [id, files] of Object.entries(NOTICE_USED)) {
  for (const file of files) {
    check(`${file}: carries the notice sentence ${id}`, () => {
      const p = pages.get(file);
      assert.ok(p, `${file} is missing`);
      assert.ok(p.blocks.some((b) => b.includes(NOTICE[id])), `${id} not found`);
    });
  }
}

const listing = pages.get("blog.html");
const listed = new Map();
for (const s of listing.document.querySelectorAll('script[type="application/ld+json"]')) {
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      if (typeof v.url === "string" && v.url.includes("/blog/") && v.dateModified) listed.set(v.url, v.dateModified);
      Object.values(v).forEach(walk);
    }
  };
  walk(JSON.parse(s.textContent));
}

for (const file of FILES.filter((f) => f.startsWith("blog/"))) {
  check(`${file}: dateModified equals the blog.html entry and the visible updated date`, () => {
    const p = pages.get(file);
    const post = p.graph.find((n) => n.dateModified && [].concat(n["@type"]).some((t) => /Posting|Article/.test(t)));
    assert.ok(post, "no BlogPosting with dateModified");
    const url = `https://www.nycluxride.com/${file.replace(/\.html$/, "")}`;
    assert.equal(listed.get(url), post.dateModified, `blog.html lists ${listed.get(url)}`);
    const once = post.datePublished === post.dateModified ? p.document.querySelector("main time.note__date[datetime]") : null;
    const shown = p.document.querySelector(".note__date time:not(.note__date)") || once || [...p.document.querySelectorAll("main time")][1];
    assert.ok(shown, "no visible updated date");
    assert.equal(shown.getAttribute("datetime"), post.dateModified.slice(0, 10));
    assert.equal(squash(shown.textContent), new Date(`${post.dateModified.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }));
  });
}

check("rates.html: the policies section has the waiting, cancellation, no-show and changes parts in order, each POLICY text word for word", () => {
  const parts = [...rates.document.querySelectorAll("#policies section")].map((x) => [x.id, squash(x.querySelector("h3").textContent)]);
  assert.deepEqual(parts, [["waiting", "Waiting"], ["cancellation", "Cancellation"], ["no-show", "No-shows"], ["changes", "Changes and special bookings"]]);
  assert.equal(squash(rates.document.querySelector("#cancellation > p").textContent), COPY.POLICY.howTo);
  assert.equal(squash(rates.document.querySelector("#no-show > p").textContent), COPY.POLICY.noShow);
  assert.equal(squash(rates.document.querySelector("#changes > p").textContent), COPY.POLICY.changes);
  assert.equal(squash(rates.document.querySelector("h1").textContent), "Car service rates and policies in New York City");
  assert.deepEqual([...rates.document.querySelectorAll(".jumps a")].map((a) => [a.getAttribute("href"), squash(a.textContent)]).at(-1), ["#policies", "Policies"]);
});

const SAME_AS_JFK = /same as JFK|JFK, Newark and Teterboro cost the same|cost the same to JFK|is the same for both/i;
const CAR_OR_SUV = /\bcars? (?:and|or) SUVs?\b/i;
check("no page says Newark or Teterboro costs the same as JFK, since each airport ride shows its own fixed total", () => {
  const wrong = [];
  let seen = 0;
  for (const [file, p] of pages) {
    for (const block of p.blocks) {
      for (const t of block.split(/(?<=[.!])\s+/)) {
        if (t.endsWith("?") || !SAME_AS_JFK.test(t)) continue;
        seen++;
        if (!CAR_OR_SUV.test(block)) wrong.push(`${file}: ${t}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.equal(seen, 0, "no page says Newark or Teterboro costs the same as JFK");
});

check("the JFK, LaGuardia, Newark, Teterboro, Staten Island, Midtown, private jet, services, locations and Brooklyn pages give the car and SUV price rule in plain sentences, in the page and in json-ld", () => {
  const SAID = [
    ["locations/jfk-airport.html", "Routes have a fixed price, set when you book, with tolls, airport fees and the service fee included. See all rates.", false],
    ["locations/laguardia-airport.html", "Routes have a fixed price, set when you book, with tolls, airport fees and the service fee included. See all rates.", false],
    ["locations/teterboro-airport.html", "These trips have a fixed total by class, set when you book. Tunnel and bridge traffic can change the drive time. It never changes the price. See all rates.", false],
    ["locations/staten-island.html", "Car service with a chauffeur anywhere on Staten Island, from St. George and the North Shore down to Tottenville. Newark Liberty is the closest airport. JFK, LaGuardia, Newark and Teterboro have fixed prices.", false],
    ["locations/newark-airport.html", "It depends on the class you book. Each class has its own fixed price at Newark and at JFK, to or from any Manhattan address, with tolls, airport fees and the service fee included. See both airports side by side.", true],
    ["locations/teterboro-airport.html", "Trips between Teterboro and the five boroughs show their fixed total by class before you book, with tolls, airport fees and the service fee included. See all rates.", true],
    ["locations/staten-island.html", "Yes, from almost the whole island. Newark Liberty is over the Goethals Bridge and down the Turnpike. JFK means crossing the Verrazzano-Narrows Bridge and most of Brooklyn. Airport rides have a fixed total, shown before you book. Choose the airport that suits your flight. LaGuardia uses the same Verrazzano crossing as JFK.", true],
    ["locations/midtown-manhattan.html", "Each class shows its fixed total for Teterboro before you book. It is about 12 miles away through the Lincoln Tunnel.", true],
    ["locations/staten-island.html", "Airport prices stay the same in any traffic. Airport rides show their fixed total before you book. Tolls are in the price on one-way trips. On hourly trips, they are charged after the ride.", false],
    ["private-jet-car-service-nyc.html", "Rides between the Teterboro FBOs and the five boroughs have a fixed total, shown before you book. See the Teterboro rates. A car between a Westchester FBO and an address in the five boroughs has a fixed total too. For a Sprinter at Westchester and for Morristown, Republic, MacArthur and Stewart, you see the price when you book.", false],
    ["private-jet-car-service-nyc.html", "Yes, and to Westchester, MacArthur and Stewart as well. A car between a Westchester FBO and the five boroughs has a fixed total. For a Sprinter there and for the other airports, you see the price when you book.", true],
    ["services.html", "Teterboro has a fixed price from the city, shown before you book. Cars between Westchester Airport and New York City have a fixed price too. For a Sprinter there and for the other airfields, you see the price when you book. Our private jet car service page lists the FBOs at each one.", false],
    ["locations.html", "JFK is in Jamaica, Queens. LaGuardia is in East Elmhurst, the closest commercial airport to Manhattan. Newark Liberty and Teterboro are in New Jersey, and Westchester is in White Plains. These airports have fixed prices from the city, shown before you book. At Westchester the fixed price is for cars. Sprinters see their price when they book.", false],
    ["black-car-service-brooklyn.html", "Newark and Teterboro mean crossing Manhattan or Staten Island first. Newark costs a little more in most cars and SUVs.", false],
    ["blog/teterboro-airport-fbos-manhattan-november-19.html", "The price doesn't change with traffic. Airport rides from any New York City address show their fixed total before you book, with tolls, airport fees and the service fee included. See the Teterboro rates.", false],
    ["private-jet-car-service-nyc.html", "Cars to and from the FBOs at six private airfields around New York City. Teterboro has a fixed price from the city, shown before you book. Cars between Westchester Airport and New York City have a fixed price too. For a Sprinter there and for the other airfields, you see the price when you book.", false],
    ["services.html", "The airport price is the same in any traffic. Busy times don't change the price. At Westchester the fixed price is for cars. Sprinters see their price when they book.", false],
  ];
  for (const [file, text, ld] of SAID) {
    const p = pages.get(file);
    assert.ok([...p.document.querySelectorAll("main p")].some((n) => squash(n.textContent) === text), `${file}: ${text}`);
    if (ld) assert.ok(p.strings.includes(text), `${file} json-ld: ${text}`);
  }
});

const SUV_SEATS = [
  ["blog/car-seats-nyc-car-service-parents-november-19.html", "A First Class sedan takes up to 3 passengers. The Business SUV and Business Premium SUV take up to 6."],
  ["blog/teterboro-airport-fbos-manhattan-november-19.html", "The Business SUV and Business Premium SUV take up to 6 passengers with 3 large and 2 small bags."],
  ["locations/teterboro-airport.html", "The Business SUV and Business Premium SUV take up to 6 passengers and 3 large plus 2 small bags."],
  ["long-distance-car-service/nyc-to-philadelphia.html", "The Business SUV and Business Premium SUV take up to 6 passengers."],
  ["private-jet-car-service-nyc.html", "The Business SUV and Business Premium SUV take up to 6 with 3 large plus 2 small bags."],
];
check("no page, meta or json-ld says both SUV classes, since the VIP First Class SUV is a third, and the five pages that gave the seats of both name the Business SUV and Business Premium SUV", () => {
  assert.deepEqual(FILES.filter((f) => [pages.get(f).text, ...pages.get(f).blocks].some((t) => /\bboth SUV classes\b/i.test(t))), []);
  assert.deepEqual(SUV_SEATS.filter(([file, text]) => ![...pages.get(file).document.querySelectorAll("main p")].some((n) => squash(n.textContent).includes(text))).map(([file]) => file), []);
});

const wordCount = (s) => squash(s).split(" ").filter(Boolean).length;
const after = (doc, id, n) => {
  let el = doc.getElementById(id);
  for (let i = 0; i < n; i++) el = el.nextElementSibling;
  return el.textContent;
};
const startsWith = (file, start) => [...pages.get(file).document.querySelectorAll("main p")].map((p) => p.textContent).find((t) => squash(t).startsWith(start)) || "";
const CAPS = [
  ["faq.html: Do you drive outside New York City?", visibleAnswer(pages.get("faq.html"), "Do you drive outside New York City?"), 70],
  ["faq.html: Are tolls and tips included in the rate?", visibleAnswer(pages.get("faq.html"), "Are tolls and tips included in the rate?"), 50],
  ["faq.html: Where will I meet my chauffeur at JFK?", visibleAnswer(pages.get("faq.html"), "Where will I meet my chauffeur at JFK?"), 75],
  ["terms-of-service.html: #payments first paragraph", after(pages.get("terms-of-service.html").document, "payments", 1), 90],
  ["terms-of-service.html: #payments second paragraph", after(pages.get("terms-of-service.html").document, "payments", 2), 50],
  ["privacy-policy.html: section 2 first paragraph", after(pages.get("privacy-policy.html").document, "information-we-collect", 1), 140],
  ["privacy-policy.html: section 3 second paragraph", after(pages.get("privacy-policy.html").document, "how-we-collect", 2), 140],
  ["rates.html: #airport-total line", rates.document.getElementById("airport-total").textContent, 40],
  ["rates.html: add-ons footnote", rates.document.querySelector("#add-ons dl.facts").nextElementSibling.textContent, 15],
  ...[...rates.document.querySelectorAll("#add-ons dl.facts dd")].map((dd) => [`rates.html: add-on ${squash(dd.previousElementSibling.textContent)}`, dd.textContent, 30]),
  ...[...rates.document.querySelectorAll("#policies p")].map((p, i) => [`rates.html: #policies paragraph ${i + 1}`, p.textContent, 45]),
  ["about.html: What the price covers, seats and billing", startsWith("about.html", "Child, infant and booster seats are"), 60],
  ["blog/chauffeur-service-nyc-booking-guide-april-30.html: our answers paragraph", startsWith("blog/chauffeur-service-nyc-booking-guide-april-30.html", "Airport rides to or from New York City have a fixed price by class"), 85],
  ["blog/corporate-black-car-nyc-april-3.html: published rates paragraph", startsWith("blog/corporate-black-car-nyc-april-3.html", "Check our written confirmation"), 70],
  ...Object.entries(COPY.REASONS).map(([k, r]) => [`REASONS.${k}`, r.text, 30]),
  ...["submit", "submitHourly", "submitDistance", "submitOutside", "submitReturnFlat", "submitOutFlat"].map((k) => [`CHECKOUT.${k}`, COPY.CHECKOUT[k], 35]),
  ["CHECKOUT.terms", COPY.CHECKOUT.terms, 40],
  ["POLICY.cancel", COPY.POLICY.cancel, 30],
  ["POLICY.waiting", COPY.POLICY.waiting, 40],
  ["POLICY.noShow", COPY.POLICY.noShow, 45],
  ["POLICY.changes", COPY.POLICY.changes, 35],
  ["POLICY.howTo", COPY.POLICY.howTo, 20],
  ["SEATS.line", COPY.SEATS.line, 20],
  ["SEATS.mail", COPY.SEATS.mail, 30],
  ...Object.entries(COPY.POLICY.later).map(([k, v]) => [`POLICY.later.${k}`, v, 20]),
];
check("the owner's seat names: no page, meta, json-ld or site copy offers a toddler seat, the seats read child, infant and booster in that order, and the car seat page says which seat is which", () => {
  const toddler = /\btoddler\b/i;
  const hits = [...pages].flatMap(([file, p]) => [p.text, p.title, ...p.copy.map(([, v]) => v), ...p.strings].filter((v) => toddler.test(v)).map((v) => `${file}: ${v.slice(Math.max(0, v.search(toddler) - 40), v.search(toddler) + 40)}`));
  assert.deepEqual(hits, []);
  const values = (v) => (v && typeof v === "object" ? Object.values(v).flatMap(values) : [String(v)]);
  assert.deepEqual(values([COPY.LABELS, COPY.MAIL, COPY.SEATS, COPY.ERRORS, COPY.CHECKOUT, COPY.MESSAGE]).filter((v) => toddler.test(v)), [], "api/_copy.mjs names a toddler seat");
  assert.deepEqual(Object.values(COPY.LABELS.seatTypes), ["Child seats", "Infant seats", "Booster seats"]);
  const order = [...pages].flatMap(([file, p]) => p.blocks.filter((b) => /\b(infant|child), (infant|child)(,| and| or) booster seats?\b/i.test(b) && !/\bchild, infant (and|or) booster seats?\b/i.test(b)).map((b) => `${file}: ${b.slice(0, 120)}`));
  assert.deepEqual(order, []);
  const seatPage = pages.get("car-service-with-car-seat-nyc.html").blocks;
  assert.ok(seatPage.includes("When you book, choose an infant seat for a baby, a child seat for a young child or a booster seat for an older child. The infant seat faces the rear and the child seat faces forward or rear. Both are the Nuna RAVA or the Safety 1st Grow and Go. The booster seat is the backless booster. Tell us which seat you'd like. We check it suits each child's age, weight and height."));
});

check("the SUV child seat rule is CHILD_LIMITS.suv word for word: the FAQ answer, its json-ld and llms.txt end with CHILD_LIMITS.sedan then CHILD_LIMITS.suv, the booking forms say only the REASONS lines, and no page, meta, json-ld or llms.txt line gives an SUV another child seat count, names only the two Business SUVs in it, says it takes only 2 or keeps the old passenger table", () => {
  const { CHILD_LIMITS, REASONS } = COPY;
  assert.equal(CHILD_LIMITS.suv, "An SUV takes up to 3 child seats, or 2 with only 1 adult. It takes none with 6 passengers. Every car needs at least 1 adult.");
  const rule = `${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`;
  const llms = readFileSync(join(ROOT, "llms.txt"), "utf8");
  const faq = pages.get("faq.html");
  const answer = faq.graph.filter((n) => n["@type"] === "FAQPage").flatMap((n) => n.mainEntity).find((q) => q.name === "Do children count as passengers?").acceptedAnswer.text;
  assert.ok(squash(faq.document.getElementById("q-children-passengers").querySelector(".acc__body").textContent).endsWith(rule) && answer.endsWith(rule), "the FAQ answer and its json-ld");
  assert.equal(llms.split("\n").filter((l) => l.startsWith("- Child seats: ") && l.endsWith(rule)).length, 1, "llms.txt");
  const allowed = [rule, CHILD_LIMITS.suv, REASONS["child-seats"].text, REASONS["child-seats"].text.replace(/ Choose another car or send the trip\.$/, ""), REASONS["one-adult"].text, "A family of 6 fits a Business SUV, or a Sprinter when a child needs a car seat."];
  const SUV = /\b(SUVs?|Suburban|Escalade|Navigator|Denali)\b/;
  const SEAT = /\b(child|car|infant|booster|toddler) seats?\b/i;
  const COUNT = /\b(\d+|one|two|three|four|five|six|both|none|no)\s+(more\s+)?(child|car|infant|booster|toddler)\s+seats?\b|\b(\d+|one|two|three|both)\s+fits?\b/i;
  const UP_TO = /\bup to (\d+|two|three)\b(?!\s+passengers)/i;
  const OLD = /fewer with \d+ or more passengers|\b\d+ with \d+ passengers, \d+ with \d+|\b(\d+|two|three) (child |car )?seats fit\b|\b(takes?|fits?|holds?) (only|at most) (\d+|two)\b|\bSUVs?\b[^.?!]*\bup to 4 passengers\b/i;
  const found = [];
  const scan = (where, text) => {
    const rest = allowed.reduce((t, s) => t.split(s).join(" "), squash(text));
    if (!SEAT.test(rest) && !OLD.test(rest)) return;
    for (const s of sentencesOf(rest)) if ((SUV.test(s) && (COUNT.test(s) || (SEAT.test(s) && UP_TO.test(s)))) || OLD.test(s)) found.push(`${where}: ${s}`);
  };
  for (const [file, p] of pages) for (const v of [...p.blocks, ...p.copy.map(([, v]) => v), ...p.strings]) scan(file, v);
  for (const l of llms.split("\n")) scan("llms.txt", l);
  assert.deepEqual([...new Set(found)], []);
});

const SEAT_RULE_PAGES = {
  "car-service-with-car-seat-nyc.html": "Can I book a car with two car seats?",
  "family-airport-transportation-nyc.html": "Which car fits a family of five?",
  "holiday-car-service-nyc.html": null,
  "locations/jfk-airport.html": "Can we get two car seats for a JFK pickup?",
  "locations/newark-airport.html": "Can we get two car seats for a Newark pickup?",
  "locations/laguardia-airport.html": "Can we get two car seats for a LaGuardia pickup?",
};
check("the pages that state the SUV child seat rule say CHILD_LIMITS.sedan then CHILD_LIMITS.suv in one paragraph of their copy, their seat question answers with CHILD_LIMITS.suv in the page and in its json-ld, their main text says CHILD_LIMITS.suv twice with a seat question and once without, the FAQ once, and only these pages and the FAQ state it", () => {
  const { CHILD_LIMITS } = COPY;
  const rule = `${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`;
  const said = (p) => { const main = p.document.querySelector("main").cloneNode(true); for (const n of main.querySelectorAll("#book-form, script")) n.remove(); return squash(main.textContent).split(CHILD_LIMITS.suv).length - 1; };
  assert.equal(said(pages.get("faq.html")), 1, "faq.html");
  for (const [file, q] of Object.entries(SEAT_RULE_PAGES)) {
    const p = pages.get(file);
    assert.equal(said(p), q ? 2 : 1, `${file}: CHILD_LIMITS.suv in the main text`);
    assert.equal([...p.document.querySelectorAll("main p")].filter((n) => !n.closest("details, #book-form") && squash(n.textContent).includes(rule)).length, 1, file);
    if (!q) continue;
    const shown = [...p.document.querySelectorAll("main details")].find((d) => squash(d.querySelector("summary").textContent) === q);
    assert.ok(shown && squash(shown.querySelector(".acc__body").textContent).includes(CHILD_LIMITS.suv), `${file}: ${q}`);
    const ld = p.graph.filter((n) => n["@type"] === "FAQPage").flatMap((n) => n.mainEntity).find((x) => x.name === q);
    assert.ok(ld && ld.acceptedAnswer.text.includes(CHILD_LIMITS.suv), `${file} json-ld: ${q}`);
  }
  const stating = [...pages].filter(([, p]) => squash(p.document.body.textContent).includes(CHILD_LIMITS.suv)).map(([file]) => file);
  assert.deepEqual(stating, [...Object.keys(SEAT_RULE_PAGES), "faq.html"].sort());
});

check("the pages name the booking form's dog row as the form names it, Dogs, in their text and json-ld, and never Pets", () => {
  const row = squash(pages.get("book.html").document.getElementById("bk-xr-pets-h").textContent);
  assert.equal(row, "Dogs");
  const ROW = /\b(?:under|Under|open|Leave) (Pets|Dogs)\b/g;
  const named = [...pages].flatMap(([file, p]) => [p.text, ...p.strings].flatMap((t) => [...t.matchAll(ROW)].map((m) => [file, m[1]])));
  assert.ok(new Set(named.map(([file]) => file)).size >= 22, "the scan finds the pages that name the row");
  assert.deepEqual([...new Set(named.filter(([, name]) => name !== row).map(([file, name]) => `${file}: ${name}`))], []);
});

check("no page says guided, narrated, fully insured or DOT registered, in its text, copy attributes, metas or json-ld", () => {
  const WORDS = [/\bguided\b/i, /\bnarrated\b/i, /\bfully insured\b/i, /\bDOT registered\b/i];
  const hits = [...pages].flatMap(([file, p]) => [p.title, squash(p.document.body.textContent), ...p.copy.map(([, v]) => v), ...p.strings].flatMap((t) => WORDS.filter((re) => re.test(t)).map((re) => `${file}: ${re.source}`)));
  assert.deepEqual([...new Set(hits)], []);
  assert.ok(WORDS.every((re) => re.test(re.source.replace(/\\b/g, ""))), "the words match themselves");
});

check("the owner's bag sizes: the booking forms ask Large suitcase, Medium suitcase and Small suitcase or hand carry in that order, and the bags error and the privacy policy name the medium size", () => {
  for (const [file, p] of pages) {
    const labels = [...p.document.querySelectorAll("#bk-bags label")].map((l) => squash(l.textContent));
    if (labels.length) assert.deepEqual(labels, ["Large suitcase", "Medium suitcase", "Small suitcase or hand carry"], file);
  }
  assert.equal([...pages.values()].filter((p) => p.document.getElementById("bk-bags")).length, 6);
  assert.equal(ERRORS.bags.text, "Choose up to 14 suitcases of each size. For more bags, tell us in the notes.");
  assert.ok(pages.get("privacy-policy.html").text.includes("the number of passengers and large, medium and small suitcases"));
});

check("prices are told true: no page says an airport ride has no distance surcharge or that a car's hourly price includes the service fee, the hourly guides say the fee is added when you book, and the about page says airport rides show their fixed total", () => {
  const all = FILES.map((f) => [f, squash(pages.get(f).document.body.textContent)]);
  for (const [f, text] of all) {
    assert.ok(!/no distance surcharge/i.test(text), f);
    assert.ok(!/hourly prices?( for cars)? includes? the service fee/i.test(text), f);
    assert.ok(!/Hourly and other trips add a service fee/i.test(text), f);
  }
  const about = squash(pages.get("about.html").document.body.textContent);
  assert.ok(about.includes("There's no meter, and airport rides show their fixed total before you book.") && about.includes("Hourly and other trips show their total, service fee included, before you pay."));
  assert.ok(squash(pages.get("blog/manhattan-hourly-chauffeur-service-april-10.html").document.body.textContent).includes("A service fee is added when you book, and tolls and parking are charged after the ride"));
  assert.ok(squash(pages.get("blog/nyc-limo-service-comparison-guide-april-29.html").document.body.textContent).includes("Our hourly rates add a service fee when you book, and tolls and parking are charged after the ride."));
  const wedding = squash(pages.get("blog/wedding-event-limo-nyc-march-27.html").document.body.textContent);
  assert.ok(wedding.includes("A service fee is added when you book, and tolls and parking come after the ride.") && wedding.includes("Hourly bookings add a service fee when you book."));
  assert.ok(squash(pages.get("blog/nyc-prom-limo-booking-guide-march-13.html").document.body.textContent).includes("A service fee is added when you book, and tolls and parking after the ride."));
});

check("one hourly minimum on the services page, 3 hours or 4 in a Sprinter, in the paragraph and the fact row", () => {
  const doc = pages.get("services.html").document;
  const row = [...doc.querySelectorAll("li")].find((li) => squash(li.querySelector("b")?.textContent || "") === "Minimum");
  assert.equal(squash(row.querySelector("b + span").textContent), "3 hours, or 4 in a Sprinter");
  assert.ok(!squash(doc.body.textContent).includes("on any hourly booking"));
});

check("the FAQ sends a family of 7 or more to a Sprinter and a family of 6 to a Business SUV, the same words in the page and the FAQPage JSON-LD", () => {
  const p = pages.get("faq.html");
  const q = p.document.getElementById("q-family-car");
  const answer = "Book a Luxury Sprinter. It seats up to 14, and you see the price when you book. A family of 6 fits a Business SUV, or a Sprinter when a child needs a car seat.";
  assert.deepEqual([squash(q.querySelector("summary").textContent), squash(q.querySelector(".acc__body").textContent)], ["Which car fits a family of 7 or more?", answer]);
  const ld = p.graph.find((n) => n["@type"] === "FAQPage").mainEntity.find((e) => /family/.test(e.name));
  assert.deepEqual([ld.name, ld.acceptedAnswer.text], ["Which car fits a family of 7 or more?", answer]);
});

check("no blog photo, caption, share image or alt text names a car the fleet does not have, and the sedan posts show the Mercedes-Benz E-Class", () => {
  for (const f of FILES) {
    const doc = pages.get(f).document;
    const named = [...doc.querySelectorAll("img[alt], figcaption, meta[property='og:image:alt'], meta[property='og:image']")].map((e) => e.getAttribute("alt") || e.getAttribute("content") || e.textContent).join(" ");
    assert.doesNotMatch(named, /Continental|CT5|CT6|XT6|ct5|xt6\.webp|lincoln-continental/, f);
  }
  for (const f of ["blog/wedding-event-limo-nyc-march-27.html", "blog/manhattan-hourly-chauffeur-service-april-10.html"]) {
    const doc = pages.get(f).document;
    assert.equal(squash(doc.querySelector("main figure figcaption").textContent), "Mercedes-Benz E-Class Executive Sedan", f);
    const img = doc.querySelector("main figure img");
    assert.deepEqual([img.getAttribute("alt"), img.getAttribute("width"), img.getAttribute("height")], ["Black Mercedes-Benz E-Class in a white studio", "1800", "1200"], f);
    assert.equal(doc.querySelector("meta[property='og:image']").getAttribute("content"), "https://www.nycluxride.com/fleet/mercedes-e-class-studio-1400.webp", f);
  }
  assert.equal(squash(pages.get("blog/flying-from-new-jersey-jfk-laguardia-november-19.html").document.querySelector("main figure figcaption").textContent), "GMC Denali Business SUV");
});

check("no page loads, preloads or shares a photo of a car outside the fleet, the homepage closing panel shows the Escalade ESV, and the blog cards of the three changed posts show the photos of their posts", () => {
  const OFF = /\/fleet\/(cadillac-xt6|lincoln-continental|cadillac-ct5-ct6)[-.]/;
  for (const f of FILES) {
    const doc = pages.get(f).document;
    const urls = [...doc.querySelectorAll("img, source, link[rel=preload][as=image], meta[property='og:image'], meta[name='twitter:image']")].flatMap((e) => ["src", "srcset", "href", "imagesrcset", "content"].map((a) => e.getAttribute(a) || ""));
    assert.deepEqual(urls.filter((u) => OFF.test(u)), [], f);
  }
  const close = pages.get("index.html").document.querySelector(".cta-panel picture img");
  assert.deepEqual([close.getAttribute("src"), close.getAttribute("alt")], ["/fleet/cadillac-escalade-esv-600.webp", "Black Cadillac Escalade ESV in a showroom with the Cadillac crest on the wall"]);
  const blog = pages.get("blog.html").document;
  for (const slug of ["wedding-event-limo-nyc-march-27", "manhattan-hourly-chauffeur-service-april-10", "flying-from-new-jersey-jfk-laguardia-november-19"]) {
    const card = [...blog.querySelectorAll(`a[href="/blog/${slug}"]`)].map((a) => a.closest("article, li") || a.parentElement).find((c) => c.querySelector("picture"));
    const post = pages.get(`blog/${slug}.html`).document.querySelector("main figure img").getAttribute("src").replace(/-\d+\.webp$/, "");
    assert.equal(card.querySelector("picture img").getAttribute("src").replace(/-\d+\.webp$/, ""), post, slug);
  }
});

check("every image a page preloads is an image that page shows, with the same type and srcset as one of its picture sources", () => {
  for (const f of FILES) {
    const doc = pages.get(f).document;
    for (const link of doc.querySelectorAll("link[rel=preload][as=image]")) {
      const set = link.getAttribute("imagesrcset");
      const shown = [...doc.querySelectorAll("source, img")].filter((e) => (set ? e.getAttribute("srcset") === set : e.getAttribute("src") === link.getAttribute("href") || (e.getAttribute("srcset") || "").split(/,\s*/).some((x) => x.split(" ")[0] === link.getAttribute("href"))));
      assert.ok(shown.length, `${f}: ${link.getAttribute("href")} is preloaded but not shown`);
      if (set && link.getAttribute("href")) assert.ok((shown[0].getAttribute("srcset") || "").split(/,\s*/).some((x) => x.split(" ")[0] === link.getAttribute("href")), `${f}: the preload href is not in its srcset`);
      if (set && link.getAttribute("type")) assert.ok(shown.some((e) => e.getAttribute("type") === link.getAttribute("type")), `${f}: the preload type matches no source`);
    }
  }
});

check("every meta description is at most 160 characters, and fleet and the Brooklyn page use the shorter ones", () => {
  for (const f of FILES) {
    const m = pages.get(f).document.querySelector('meta[name="description"]');
    if (m) assert.ok(m.getAttribute("content").length <= 160, `${f}: ${m.getAttribute("content").length}`);
  }
  assert.equal(pages.get("fleet.html").document.querySelector('meta[name="description"]').getAttribute("content"), "Seven classes with a chauffeur, from the Executive Sedan to the Luxury Sprinter, with the passengers and bags each one takes.");
  assert.ok(pages.get("black-car-service-brooklyn.html").document.querySelector('meta[name="description"]').getAttribute("content").endsWith(" and hourly service by vehicle class."));
});

check("the homepage names every landmark once, and its coverage block has no Beyond the city block, with the airfield and long-distance links in its closing row", () => {
  const doc = pages.get("index.html").document;
  const names = [...doc.querySelectorAll("[role=region],section[aria-labelledby],section[aria-label]")].map((e) => e.getAttribute("aria-label") || squash(doc.getElementById(e.getAttribute("aria-labelledby"))?.textContent || ""));
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  assert.equal(doc.querySelector(".rev-scroll").getAttribute("aria-label"), "Review cards");
  assert.ok(![...doc.querySelectorAll("h3")].some((h) => squash(h.textContent) === "Beyond the city"));
  const end = doc.querySelector('main section[aria-labelledby="areas-h"]').lastElementChild;
  assert.deepEqual([...end.querySelectorAll("a")].map((a) => a.getAttribute("href")), ["/locations", "/private-jet-car-service-nyc", "/long-distance-car-service"]);
  assert.equal(doc.querySelectorAll('main section[aria-labelledby="areas-h"] .prose a').length, 0);
});

check("the longest rewritten customer blocks stay under their word caps, like the 90 word cap on the rates distance prose", () => {
  for (const [name, text] of CAPS) assert.ok(wordCount(text) > 0, `${name} is empty`);
  assert.deepEqual(CAPS.filter(([, text, cap]) => wordCount(text) > cap).map(([name, text, cap]) => `${name}: ${wordCount(text)} words, cap ${cap}`), []);
});

check("the Executive Sedan and Electric Class give their bag room, 2 large and 1 small bag, as /faq and the booking cards do: the fleet table, cards and class lines, the chauffeur, Brooklyn, limo guide and pet pages, and no page holds the figure back", () => {
  const fleet = pages.get("fleet.html").document;
  const rows = [...fleet.querySelectorAll("table tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => squash(td.textContent)));
  for (const cls of ["Executive Sedan", "Electric Class", "First Class"]) {
    const found = rows.filter((cells) => cells[0] === cls);
    assert.ok(found.length > 0, cls);
    assert.deepEqual(found.map((cells) => cells[2]), found.map(() => "2 large, 1 small"), cls);
  }
  assert.equal(fleet.getElementById("fleet-note-bags"), null);
  assert.equal(fleet.querySelectorAll("table sup").length, 0);
  assert.equal(squash(fleet.querySelector("#h-executive-sedan").nextElementSibling.textContent), "Sedans for up to 3 passengers with 2 large and 1 small bag, at our lowest hourly rate.");
  assert.equal(squash(fleet.querySelector("#h-electric-class").nextElementSibling.textContent), "All-electric cars for up to 3 passengers with 2 large and 1 small bag.");
  const cards = [];
  for (const [file, p] of pages) {
    for (const article of p.document.querySelectorAll("article.fleet-card")) {
      const cls = squash(article.querySelector("figcaption.slate")?.textContent || "").replace(/^\S+ /, "");
      if (!/(Executive Sedan|Electric Class)$/.test(cls)) continue;
      cards.push([file, cls, [...article.querySelectorAll(".fleet-card__specs li")].map((li) => squash(li.textContent))]);
    }
  }
  assert.ok(cards.length >= 5, JSON.stringify(cards));
  assert.deepEqual(cards.filter(([, , specs]) => !specs.includes("2 large and 1 small bag")), []);
  const said = {
    "chauffeur-service-nyc.html": "The Executive Sedan and Electric Class each take 2 large and 1 small bag.",
    "black-car-service-brooklyn.html": "An Executive Sedan or Electric Class car takes 2 large and 1 small bag.",
    "blog/nyc-limo-service-comparison-guide-april-29.html": "An Executive Sedan or Electric Class car seats 3 with 2 large and 1 small too.",
    "pet-friendly-car-service-nyc.html": "The Executive Sedan, Electric Class and First Class cars each take up to 3 passengers with 2 large bags and 1 small bag.",
  };
  for (const [file, sentence] of Object.entries(said)) assert.ok(pages.get(file).blocks.some((block) => block.includes(sentence)), `${file}: ${sentence}`);
  const held = [...pages].filter(([, p]) => /tell us your bags/i.test(p.text)).map(([file]) => file);
  assert.deepEqual(held, []);
});

check("privacy-policy.html: section 3 names the flight data provider by role and ends with one sentence that names the website host and the database by role, a web hosting service and a cloud provider, the lede no longer says the policy names every third-party service, and section 6 links its 5 policies", () => {
  const doc = pages.get("privacy-policy.html").document;
  const sentence = "This site runs on a web hosting service, and NYC LUX RIDE keeps your booking and contact details in a database at a cloud provider.";
  const last = doc.getElementById("how-we-use").previousElementSibling;
  assert.equal(last.tagName, "P");
  assert.equal(squash(last.textContent), sentence);
  const sent = squash(last.previousElementSibling.textContent);
  assert.ok(sent.startsWith("Your trip and contact details are sent to NYC LUX RIDE to prepare the booking."));
  assert.ok(sent.includes(" A flight number is sent with the pickup date to a flight data provider to show the flight's status. "), sent);
  const text = pages.get("privacy-policy.html").text;
  assert.equal(text.split("web hosting service").length, 2);
  assert.equal(text.split("cloud provider").length, 2);
  assert.doesNotMatch(text, /supabase|vercel|aerodatabox|api\.market/i);
  const lede = squash(doc.querySelector("main .lede").textContent);
  assert.equal(lede, "This policy covers the ride details entered on this site, the messages sent to dispatch, and the Google Ads tag that measures ad results such as Book a car, call, WhatsApp and email clicks.");
  assert.ok(!text.includes("names every third-party service") && !text.includes("each provider policy"));
  const links = [...doc.getElementById("third-party-links").nextElementSibling.nextElementSibling.querySelectorAll("li > a")].map((a) => [squash(a.textContent), a.getAttribute("href")]);
  assert.deepEqual(links, [
    ["Google Privacy Policy (Google Ads, Google Analytics, Gmail, Maps) (opens in a new tab)", "https://policies.google.com/privacy"],
    ["WhatsApp Privacy Policy (opens in a new tab)", "https://www.whatsapp.com/legal/privacy-policy"],
    ["Stripe Privacy Policy (opens in a new tab)", "https://stripe.com/privacy"],
    ["Meta Privacy Policy (Facebook, Instagram) (opens in a new tab)", "https://www.facebook.com/privacy/policy/"],
    ["TikTok Privacy Policy (opens in a new tab)", "https://www.tiktok.com/legal/page/us/privacy-policy/en"],
  ]);
});

check("privacy-policy.html: section 5 links its two opt-out addresses, each opening in a new tab like the policy links, the TikTok link opens TikTok's US policy, and the page still names no hosting or database vendor", () => {
  const doc = pages.get("privacy-policy.html").document;
  const p = [...doc.querySelectorAll("main p")].find((x) => squash(x.textContent).startsWith("You can turn off personalized ads"));
  assert.equal(squash(p.textContent), "You can turn off personalized ads from Google at adssettings.google.com (opens in a new tab), opt out of personalized ads from other vendors at optout.networkadvertising.org (opens in a new tab), and block or delete cookies in your browser settings.");
  assert.deepEqual([...p.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.target, a.rel, squash(a.textContent), !!a.querySelector('.nowrap > svg.icon[aria-hidden="true"] > use[href="#i-external"]'), a.querySelector(".sr-only")?.textContent]), [
    ["https://adssettings.google.com", "_blank", "noopener", "adssettings.google.com (opens in a new tab)", true, " (opens in a new tab)"],
    ["https://optout.networkadvertising.org", "_blank", "noopener", "optout.networkadvertising.org (opens in a new tab)", true, " (opens in a new tab)"],
  ]);
  assert.equal(p.previousElementSibling.previousElementSibling.id, "cookies");
  assert.deepEqual([...doc.querySelectorAll('a[href*="tiktok.com/legal"]')].map((a) => a.getAttribute("href")), ["https://www.tiktok.com/legal/page/us/privacy-policy/en"]);
  assert.doesNotMatch(pages.get("privacy-policy.html").text, /supabase|vercel|netlify|cloudflare|amazon web services|\baws\b|google cloud|firebase|heroku|postgres/i);
});

const CANADA_PLACE = /\b(?:canada|ontario|qu[eé]bec|toronto|montr[eé]al|ottawa|cn tower|london,? (?:on|ontario)\b)|\bniagara falls,? (?:on|ontario|canada)\b/i;
const NOT_PLACES = [/\bAir Canada\b/g];
const BILLING = /billed monthly|monthly billing|monthly invoice|invoice (?:a|each) month|bill (?:us|you|them) monthly|(?:on )?one invoice|corporate accounts?\b|account holders?|priority scheduling|(?:enters?|entering) a card (?:each time|for each ride)|no payment per ride|open an account|on the account\b|accounts? (?:are |is )?billed/i;
const CANADA_COPY = ["black-car-service-nyc.html", "blog/flying-from-new-jersey-jfk-laguardia-november-19.html", "blog/jfk-lga-ewr-airport-transfer-guide-april-17.html", "book.html", "extra-luggage-car-service-nyc.html", "faq.html", "index.html", "locations.html", "locations/bradley-airport.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html", "long-distance-car-service.html", "long-distance-car-service/nyc-to-niagara-falls.html", "long-distance-car-service/nyc-to-toronto.html", "long-distance-car-service/nyc-to-montreal.html", "pet-friendly-car-service-nyc.html", "rates.html", "services.html", "sprinter-van-service-nyc.html"];
const llmsText = readFileSync(join(ROOT, "llms.txt"), "utf8");

check("the place and billing bans catch what they should: Canada places, Niagara Falls on the Canadian side and every monthly billing or account promise, while Air Canada, Niagara Falls, New York and the receipt or invoice lines of the corporate checklist pass", () => {
  for (const t of ["We drive to Toronto.", "Montréal", "Quebec City", "Ottawa, ON", "the CN Tower", "London, Ontario", "London, ON", "Niagara Falls, Ontario", "Niagara Falls, ON", "Niagara Falls, Canada", "Ontario or Quebec", "Canada trips book online too."]) assert.match(t, CANADA_PLACE, t);
  for (const t of ["Niagara Falls, New York", "Niagara Falls, NY 14303", "a trip to Niagara Falls", "London, KY", "Mexico City"]) assert.doesNotMatch(t, CANADA_PLACE, t);
  assert.doesNotMatch(NOT_PLACES.reduce((rest, re) => rest.replace(re, " "), "Terminal B serves American, Air Canada and United."), CANADA_PLACE);
  for (const t of ["corporate accounts billed monthly", "Monthly billing for companies", "One monthly invoice, no payment per ride", "Can you bill us monthly?", "a month of rides on one invoice", "Corporate accounts get priority scheduling.", "Your team books without entering a card each time.", "nobody enters a card for each ride", "Can my company open an account?", "Can my whole team book rides on the account?", "Account holders get priority scheduling", "what each fare includes and how accounts are billed", "Your account is billed"]) assert.match(t, BILLING, t);
  for (const t of ["the receipt goes to your email", "A New York black car invoice includes public charges", "Check every invoice line against its confirmation.", "A 2-hour dinner trip is billed as 3.", "Corporate travel"]) assert.doesNotMatch(t, BILLING, t);
});

for (const [file, p] of pages) {
  check(`${file}: names a place in Canada in text, copy attributes, metas or json-ld, apart from the airline Air Canada, if and only if it is a CANADA_COPY page`, () => {
    const body = p.document.body.cloneNode(true);
    for (const el of body.querySelectorAll("script, style, template")) el.remove();
    const clean = (v) => NOT_PLACES.reduce((rest, re) => rest.replace(re, " "), String(v));
    const hits = [p.title, squash(body.textContent), ...p.copy.map(([, v]) => v), ...p.strings].map(clean).filter((v) => CANADA_PLACE.test(v)).map((v) => v.slice(Math.max(0, v.search(CANADA_PLACE) - 60), v.search(CANADA_PLACE) + 60));
    assert.equal(hits.length > 0, CANADA_COPY.includes(file), hits.join(" | "));
  });
  check(`${file}: no monthly billing, invoice or corporate account promise in text, attributes or json-ld`, () => {
    const hits = [p.title, p.text, ...p.attrs.map(([, v]) => v), ...p.strings].filter((v) => BILLING.test(v)).map((v) => v.slice(Math.max(0, v.search(BILLING) - 60), v.search(BILLING) + 60));
    assert.deepEqual(hits, []);
  });
}

check("llms.txt names a place in Canada only in its long distance line, makes no monthly billing or corporate account promise, and its long distance and corporate lines are exact", () => {
  assert.deepEqual(llmsText.split("\n").filter((l) => CANADA_PLACE.test(l)), ["- Long distance: one-way trips anywhere in the US, Ontario or Quebec, priced when you book and paid online."]);
  assert.deepEqual(llmsText.split("\n").filter((l) => BILLING.test(l)), []);
  assert.equal(llmsText.split("\n").filter((l) => l === "- Corporate travel, roadshows, weddings, proms and events, cruise terminals and private jet FBOs.").length, 1);
});

const VENDORS = /\b(?:supabase|vercel|aerodatabox|api\.market)\b/i;
check("the vendor ban catches Supabase, Vercel, AeroDataBox and API.Market in any case and in addresses, while the privacy policy's role words pass", () => {
  for (const t of ["This site runs on Vercel.", "a database at Supabase", "SUPABASE", "nycluxride-site.vercel.app", "https://abc.supabase.co", "a flight data provider, AeroDataBox through API.Market,", "https://aerodatabox.com/privacy/", "https://api.market/privacy_policy"]) assert.match(t, VENDORS, t);
  for (const t of ["This site runs on a web hosting service, and NYC LUX RIDE keeps your booking and contact details in a database at a cloud provider.", "A flight number is sent with the pickup date to a flight data provider to show the flight's status.", "Supa base", "Vercelli"]) assert.doesNotMatch(t, VENDORS, t);
});
for (const [file, p] of pages) {
  check(`${file}: names none of Supabase, Vercel, AeroDataBox and API.Market in text, attributes, metas or json-ld`, () => {
    const hits = [p.title, p.text, ...p.attrs.map(([, v]) => v), ...p.strings].filter((v) => VENDORS.test(v)).map((v) => v.slice(Math.max(0, v.search(VENDORS) - 60), v.search(VENDORS) + 60));
    assert.deepEqual(hits, []);
  });
}
check("llms.txt names none of Supabase, Vercel, AeroDataBox and API.Market", () => {
  assert.deepEqual(llmsText.split("\n").filter((l) => VENDORS.test(l)), []);
});

const TERMINAL_NOTES = /Terminals 5 and(?: |&nbsp;|\u00a0)7|lot at the Howard Beach|Howard Beach AirTrain station lot|New Terminal One|Terminal One and|being built|being upgraded|construction (?:has|will)|terminal work|What changes at JFK/i;
check("the terminal note ban catches the Howard Beach lot rule and the JFK construction notes, while Howard Beach as a place and the AirTrain fares pass", () => {
  for (const t of ["For now, JFK pickups at Terminals 5 and 7 are at the Howard Beach AirTrain station lot, a free AirTrain ride from your terminal.", "Terminal 5: for now, a lot at the Howard Beach AirTrain station, a free AirTrain ride from the terminal.", "Terminals 5 and\u00a07", "The new Terminal One and Terminal 6 join the list when they open.", "A new Terminal One and a new Terminal 6 are being built.", "At JFK, construction has moved some pickups away from the terminals.", "the JFK terminal work running into 2027", "What changes at JFK in 2026 and 2027", "The system is being upgraded."]) assert.match(t, TERMINAL_NOTES, t);
  for (const t of ["In the south: Jamaica, Ozone Park, Howard Beach, Broad Channel and the Rockaways.", "The A train goes to the Howard Beach AirTrain station.", "The Cell Phone Lot near the JFK Expressway is closest to Terminals 5, 6 and 8.", "Terminal 5: the curb or the car service pickup area for your terminal."]) assert.doesNotMatch(t, TERMINAL_NOTES, t);
});
for (const [file, p] of pages) {
  check(`${file}: no Howard Beach lot rule for JFK Terminals 5 and 7 and none of the listed airport construction phrases in text, attributes, metas or json-ld`, () => {
    const hits = [p.title, p.text, ...p.attrs.map(([, v]) => v), ...p.strings].filter((v) => TERMINAL_NOTES.test(v)).map((v) => v.slice(Math.max(0, v.search(TERMINAL_NOTES) - 60), v.search(TERMINAL_NOTES) + 60));
    assert.deepEqual(hits, []);
  });
}
check("llms.txt has no Howard Beach lot rule for JFK Terminals 5 and 7 and none of the listed airport construction phrases", () => {
  assert.deepEqual(llmsText.split("\n").filter((l) => TERMINAL_NOTES.test(l)), []);
});

check("blog/jfk-lga-ewr-airport-transfer-guide-april-17.html: the JFK paragraph puts the passenger terminals on one loop road with no count or list of them, and names terminals only in its lines as of December 2026, each with the airlines the airport's own list has there", () => {
  const block = pages.get("blog/jfk-lga-ewr-airport-transfer-guide-april-17.html").blocks.filter((b) => b.startsWith("JFK is in Jamaica, Queens, on Jamaica Bay."));
  assert.equal(block.length, 1);
  const [lead, ...dated] = block[0].split(" As of December 2026, ");
  assert.equal(lead, "JFK is in Jamaica, Queens, on Jamaica Bay. Cars come in from the north on the Van Wyck Expressway (I-678) and from the west on the JFK Expressway off the Belt Parkway. Its passenger terminals are on one loop road, linked by the AirTrain.");
  assert.equal(dated.length, 1);
  assert.equal(dated[0], "Terminal 1 serves international airlines including Air France, Lufthansa, Korean Air and Turkish Airlines. Terminal 4 is Delta, with Virgin Atlantic, Emirates and others. Terminal 5 is JetBlue. Terminal 6 carries Aer Lingus, ANA, Cathay Pacific and Icelandair, and Terminal 8 is American Airlines with British Airways, Iberia and Qatar Airways.");
});

check("blog/whatsapp-airport-pickup-coordination-nyc-april-24.html: the JFK Cell Phone Lot is closest to Terminals 5, 6 and 8, as the airport's page has it", () => {
  const block = pages.get("blog/whatsapp-airport-pickup-coordination-nyc-april-24.html").blocks.filter((b) => b.startsWith("JFK has two waiting lots."));
  assert.equal(block.length, 1);
  assert.ok(block[0].startsWith("JFK has two waiting lots. The Cell Phone Lot near the JFK Expressway is closest to Terminals 5, 6 and 8, and less than 5 minutes from each terminal."), block[0]);
});

const CLOSED_JFK = /\bTerminals? (?:\d(?:, | and |, and | or ))*[237]\b/;
const said = (p) => { const kept = new Set([...p.document.querySelectorAll("#bk-places option:disabled")].map((o) => o.value)); const body = p.document.body.cloneNode(true); for (const el of body.querySelectorAll("script, style, template, datalist")) el.remove(); return [p.title, squash(body.textContent), ...p.copy.map(([, v]) => v).filter((v) => !kept.has(v)), ...p.strings]; };
check("the closed terminal ban catches JFK Terminals 2, 3 and 7 alone and in a list, while the open ones pass", () => {
  for (const t of ["Terminal 7 carries Aer Lingus", "Terminals 5, 7 and 8", "Terminals 1, 4 and 7", "Terminal 2", "Terminals 2 and 3"]) assert.match(t, CLOSED_JFK, t);
  for (const t of ["Terminals 5, 6 and 8", "Terminal 1", "Terminals 1 and 4", "Terminal 4 to JFK in 20 minutes", "Terminals B and C"]) assert.doesNotMatch(t, CLOSED_JFK, t);
});
for (const [file, p] of pages) check(`${file}: names no JFK terminal the airport does not list, in text, copy attributes, metas or json-ld`, () => assert.deepEqual(said(p).filter((v) => CLOSED_JFK.test(v)).map((v) => v.slice(Math.max(0, v.search(CLOSED_JFK) - 60), v.search(CLOSED_JFK) + 60)), []));
check("llms.txt names no JFK terminal the airport does not list", () => assert.doesNotMatch(llmsText, CLOSED_JFK));

check("the 21 CANADA_COPY pages are pages of the site", () => {
  assert.equal(new Set(CANADA_COPY).size, 21);
  assert.deepEqual(CANADA_COPY.filter((file) => !pages.has(file)), []);
});

if (failures) {
  console.error(`\n${failures} content copy assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll content copy tests passed");
process.exit(0);
