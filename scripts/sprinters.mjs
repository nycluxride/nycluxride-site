import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CLASSES, VEHICLES, LUGGAGE_FITS, CHILD_SEAT_LIMITS, CLASS_DEFAULT_VEHICLE, AIRPORT_TOTALS } from "../api/_rates.mjs";
import { SPRINTER_NOTES, COACHES } from "../api/_copy.mjs";
import { hourlyPrice, swapSuvs } from "../api/_trip.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FORM_PAGES = ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
export const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");

const WIDE = [300, 400, 600, 900, 1100, 1400];
const GENERIC_ALT = "Black Mercedes-Benz Sprinter van in a white studio";
const GENERIC = { card: "sprinter-limo-card", cardAlt: GENERIC_ALT, photo: "sprinter-limo-card", widths: [300, 400], src: 400, width: 960, height: 1192, alt: GENERIC_ALT };
const owner = (photo, cardAlt, alt, widths = WIDE, width = 1800, height = 1200) => ({ card: `${photo}-card`, cardAlt, photo, widths, src: 600, width, height, alt });
export const PHOTOS = {
  "sprinter-luxury-jet": owner("sprinter-luxury-jet-street", "The black Jet Sprinter with its side door open", "The black Jet Sprinter with its side door open on a city street", WIDE, 1600, 1067),
  "sprinter-limo-10": GENERIC,
  "sprinter-presidential": owner("sprinter-presidential-night", "The black Presidential Sprinter at night with its steps lit", "The black Presidential Sprinter at a city curb at night", [300, 400, 600, 900, 1100, 1200], 1200, 800),
  "sprinter-executive": { ...owner("sprinter-executive-lawn", "The black Executive Luxury Sprinter at sunset", "The black Executive Luxury Sprinter parked on a lawn"), card: "sprinter-executive-sunset-card" },
  "sprinter-limo": owner("sprinter-limo-black-front", "The black 14 passenger Limo Sprinter seen from the front", "The black 14 passenger Limo Sprinter from the front on a rainy evening"),
  "sprinter-white-limo": { ...owner("sprinter-white-limo-castle", "The White Limo Sprinter with its side door open", "The White Limo Sprinter with its side door open at a stone castle"), feature: "White 2026 model with air suspension" },
};
export const COACH_PHOTO = { card: "coach-bus-card", alt: "Our black coach bus at Teterboro Airport" };
const WA = "https://wa.me/16467750556";

const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const AIRPORTS = [["jfk", "JFK"], ["ewr", "Newark"], ["teb", "Teterboro"], ["lga", "LaGuardia"]];
const AIRPORT_JSON = [
  { "@type": "Airport", name: "John F. Kennedy International Airport", iataCode: "JFK" },
  { "@type": "Airport", name: "Newark Liberty International Airport", iataCode: "EWR" },
  { "@type": "Airport", name: "Teterboro Airport", iataCode: "TEB" },
  { "@type": "Airport", name: "LaGuardia Airport", iataCode: "LGA" },
];
const ORIGIN = "https://www.nycluxride.com";

export const suvsOf = (key) => swapSuvs(VEHICLES[key].seats);
export const noteOf = (key) => SPRINTER_NOTES[suvsOf(key)];
export const rowId = (key) => key.replace(/^sprinter-/, "");
export const kinds = () => `${WORDS[SPRINTERS.length]} kinds of Sprinter`;
const article = (name) => (/^[AEIOU]/.test(name) ? "an" : "a");
const counts = () => [...new Set(SPRINTERS.map(suvsOf))];
const dollars = (cents) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const plain = (cents) => String(cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
const bagParts = (key) => LUGGAGE_FITS[key].slice(0, 1).flatMap(({ large, small }) => (small ? [`${large} large`, `${small} small`] : [`${large} bags`]));
export const bagText = (key) => `${bagParts(key).join(" and ")}${bagParts(key).length > 1 ? " bags" : ""}`;
const fitsOf = (key) => LUGGAGE_FITS[key].map((fit) => `${fit.large},${fit.medium},${fit.small}`).join(" ");
const seatsRange = () => [Math.min(...SPRINTERS.map((key) => VEHICLES[key].seats)), Math.max(...SPRINTERS.map((key) => VEHICLES[key].seats))];

const icon = (name, extra = "") => `<svg class="icon${extra}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
const sources = (photo, sizes, list) => ["avif", "webp"].map((type) => `<source type="image/${type}" srcset="${list.map((w) => `/fleet/${photo}-${w}.${type} ${w}w`).join(", ")}" sizes="${sizes}">`).join("");

function formCard(key) {
  const v = VEHICLES[key];
  const { card, cardAlt: alt } = PHOTOS[key];
  const id = key;
  const kids = CHILD_SEAT_LIMITS.sprinter;
  const sizes = "(min-width: 600px) 128px, 96px";
  return `<label class="bk-card" for="bk-c-${id}" data-seats="${v.seats}" data-kids="${kids.seats}" data-adults="${kids.adults}" data-min="${v.minHours}" data-fits="${fitsOf(key)}"><input type="radio" id="bk-c-${id}" name="class" value="${key}" data-v="${key}" aria-labelledby="bk-n-${id} bk-p-${id}" aria-describedby="bk-m-${id} bk-s-${id} bk-b-${id} bk-o-${id}"><picture>${sources(card, sizes, [300, 400])}<img src="/fleet/${card}-300.webp" width="960" height="1192" alt="${alt}" loading="lazy" decoding="async"></picture><span class="bk-card__name" id="bk-n-${id}">${v.name}</span><span class="bk-card__model" id="bk-m-${id}">${CLASSES.sprinter.name}</span><span class="bk-card__cap" id="bk-s-${id}">${icon("user")}<span aria-hidden="true">${v.seats}</span><span class="sr-only">Up to ${v.seats} passengers</span></span><span class="bk-card__bags" id="bk-b-${id}">${icon("case")}<span aria-hidden="true">${bagParts(key).map((part, i, all) => `<span class="nowrap">${part}${i < all.length - 1 ? "," : ""}</span>`).join(" ")}</span><span class="sr-only">${bagText(key)}</span></span><span class="bk-card__note" id="bk-o-${id}">${noteOf(key)}</span><span class="bk-card__price" id="bk-p-${id}"></span>${icon("check", " bk-card__check")}</label>`;
}

const quote = (ask) => `Hi NYC LUX RIDE, I would like a ${ask} quote.`;
const cap = (text) => text[0].toUpperCase() + text.slice(1);

export function coachCard({ id, name, ask }, photo) {
  const sizes = "(min-width: 600px) 128px, 96px";
  const pic = photo ? `<picture>${sources(COACH_PHOTO.card, sizes, [300, 400])}<img src="/fleet/${COACH_PHOTO.card}-300.webp" width="960" height="1192" alt="${COACH_PHOTO.alt}" loading="lazy" decoding="async"></picture>` : "";
  return `<div class="bk-coach${photo ? "" : " bk-coach--np"}" id="bk-coach-${id}" role="group" aria-labelledby="bk-n-coach-${id}" aria-describedby="bk-m-coach-${id}" data-q="${ask}">${pic}<span class="bk-coach__name" id="bk-n-coach-${id}">${name}</span><span class="bk-coach__model" id="bk-m-coach-${id}">Quote only. Send us the trip.</span><span class="bk-coach__go"><a class="btn btn--sm btn--ghost" id="bk-coach-${id}-mail" href="mailto:info@nycluxride.com?subject=${encodeURIComponent(`${cap(ask)} quote`)}">${icon("mail")}Email us<span class="sr-only"> about the ${ask}</span></a><a class="btn btn--sm btn--ghost" id="bk-coach-${id}-wa" href="${WA}?text=${encodeURIComponent(quote(ask))}" target="_blank" rel="noopener">${icon("whatsapp", " icon--fill")}WhatsApp us<span class="sr-only"> about the ${ask}</span></a></span></div>`;
}

const notes = (tag, cls = "") => counts().map((n) => `<${tag}${cls} data-suvs="${n}">${SPRINTER_NOTES[n]}</${tag}>`).join("");

function once(source, pattern, to, name) {
  const found = source.match(new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`)) || [];
  if (found.length !== 1) throw new Error(`sprinters ${name}: ${found.length} matches`);
  return source.replace(pattern, to);
}

export function formPage(html) {
  let out = once(html, /(<label class="bk-card" for="bk-c-sprinter-[^"]+"[^\n]*<\/label>\n)+(<div class="bk-coach[^\n]*<\/div>\n)+/, () => `${SPRINTERS.map((key) => `${formCard(key)}\n`).join("")}${COACHES.map((coach, i) => `${coachCard(coach, i === 0)}\n`).join("")}`, "cards");
  out = once(out, /(<select id="bk-sprinter" name="sprinter">)[\s\S]*?(<\/select>)/, (_, a, b) => `${a}${SPRINTERS.map((key) => `<option value="${key}" data-suvs="${suvsOf(key)}"${key === CLASS_DEFAULT_VEHICLE.sprinter ? " selected" : ""}>${VEHICLES[key].name}</option>`).join("")}${b}`, "select");
  out = once(out, /<p class="bk-mrow__x" id="price-spn">[\s\S]*?<\/p>/, () => `<p class="bk-mrow__x" id="price-spn">${notes("span")}</p>`, "price box");
  return out;
}

export function confirmedPage(html) {
  return once(html, /<p class="bk-mrow__x" id="cf-spn" hidden>[^<]*<\/p>/, '<p class="bk-mrow__x" id="cf-spn" hidden></p>', "confirmation");
}

function ratesAirportRow(key) {
  const v = VEHICLES[key];
  const cells = AIRPORTS.map(([airport, name]) => `<td class="num" data-label="${name}">${dollars(AIRPORT_TOTALS[key][airport])}</td>\n`).join("");
  return `<tr id="sprinter-airport-${rowId(key)}" data-seats="${v.seats}">\n<th scope="row">${v.name}<span class="fits-yes">Fits your group</span><span class="fits-no">Seats ${v.seats}</span><a class="lnk lnk--row" href="/book?class=sprinter&amp;sprinter=${key}">Book<span class="sr-only"> ${article(v.name)} ${v.name}</span></a></th>\n${cells}</tr>\n`;
}

function ratesHourlyRow(key) {
  const v = VEHICLES[key];
  const fare = hourlyPrice(key, v.minHours).fare;
  return `<tr id="hourly-${rowId(key)}" role="row" data-seats="${v.seats}">\n<th scope="row" role="rowheader">${v.name}<span class="fits-yes">Fits your group</span><span class="fits-no">Seats ${v.seats}</span></th>\n<td role="cell" data-label="Seats">${v.seats}</td>\n<td class="num" role="cell" data-label="Per hour">${dollars(v.hourly)}</td>\n<td class="num" role="cell" data-label="${WORDS[v.minHours]} hours">${dollars(fare)}<a class="lnk lnk--row" href="/book?trip-type=hour&amp;hours=${v.minHours}&amp;class=sprinter&amp;sprinter=${key}">Book by the hour<span class="sr-only">, ${v.name}</span></a></td>\n</tr>\n`;
}

const PLACES = { jfk: "JFK Airport", ewr: "Newark Airport (EWR)", teb: "Teterboro Airport", lga: "LaGuardia Airport" };
const places = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names.join(""));

const airportOffer = (key) => {
  const totals = AIRPORTS.map(([airport]) => AIRPORT_TOTALS[key][airport]);
  const description = `${places(AIRPORTS.filter(([airport]) => Object.hasOwn(AIRPORT_TOTALS[key], airport)).map(([airport]) => PLACES[airport]))} to or from any New York City address, Manhattan included, one way, with tolls, airport fees and the service fee included.`;
  return { "@type": "Offer", name: `Airport transfer, ${VEHICLES[key].name}`, url: `${ORIGIN}/rates#sprinter-airport`, description, priceCurrency: "USD", priceSpecification: { "@type": "PriceSpecification", priceCurrency: "USD", minPrice: plain(Math.min(...totals)), maxPrice: plain(Math.max(...totals)) }, areaServed: AIRPORT_JSON };
};

function ratesGraph(body) {
  const data = JSON.parse(body);
  const catalog = data["@graph"].find((node) => node["@type"] === "OfferCatalog");
  if (!catalog) return null;
  const list = catalog.itemListElement;
  const at = list.findIndex((offer) => offer.url === `${ORIGIN}/rates#sprinter-airport`);
  const count = list.filter((offer) => offer.url === `${ORIGIN}/rates#sprinter-airport`).length;
  if (at < 0 || list.slice(at, at + count).some((offer) => offer.url !== `${ORIGIN}/rates#sprinter-airport`)) throw new Error("sprinters rates offers");
  list.splice(at, count, ...SPRINTERS.map(airportOffer));
  return JSON.stringify(data);
}

export function ratesPage(html) {
  let out = once(html, /(<tr id="airport-sprinter"[^>]*>\n<th scope="row">[^\n]*<small>)[^<,]*(, lowest prices shown<\/small>)/, (_, a, b) => `${a}${kinds()}${b}`, "airport row");
  out = once(out, /(<tbody>\n)(<tr id="sprinter-airport-[\s\S]*?)(<\/tbody>)/, (_, a, _b, c) => `${a}${SPRINTERS.map(ratesAirportRow).join("")}${c}`, "airport table");
  out = once(out, /(<table class="rate-table" role="table" id="luxury-sprinter">[\s\S]*?<tbody role="rowgroup">\n)([\s\S]*?)(<\/tbody>)/, (_, a, _b, c) => `${a}${SPRINTERS.map(ratesHourlyRow).join("")}${c}`, "hourly table");
  let found = 0;
  out = out.replace(/(<script type="application\/ld\+json">\n)([^\n]*)(\n<\/script>)/g, (whole, a, body, c) => {
    const next = ratesGraph(body);
    if (next === null) return whole;
    found += 1;
    return `${a}${next}${c}`;
  });
  if (found !== 1) throw new Error("sprinters rates graph");
  return out;
}

function fleetCard(key) {
  const v = VEHICLES[key];
  const { photo, alt, feature, widths, src, width, height } = PHOTOS[key];
  const sizes = "(min-width: 1200px) 360px, (min-width: 900px) calc(50vw - 3rem), (min-width: 660px) 48vw, (min-width: 600px) 95vw, 120px";
  const label = `${CLASSES.sprinter.name}, ${v.name}`;
  return `<article class="fleet-card" data-seats="${v.seats}">
<div class="fleet-card__link">
<figure class="plate plate--card plate--product">
<div class="plate__img"><picture>${sources(photo, sizes, widths)}<img src="/fleet/${photo}-${src}.webp" width="${width}" height="${height}" alt="${alt}" loading="lazy" decoding="async" fetchpriority="low"></picture></div>
<figcaption class="slate"><b>${v.name}</b> ${CLASSES.sprinter.name}</figcaption>
</figure>
<h3 class="fleet-card__name">${v.name}</h3><span class="fits-yes">Fits your group</span><span class="fits-no">Seats ${v.seats}</span>
</div>
<ul class="fleet-card__specs" role="list">
<li>${icon("user")}Up to <span class="nowrap">${v.seats} passengers</span></li>
<li>${icon("case")}${bagText(key)}</li>
${feature ? `<li>${icon("sparkle")}${feature}</li>\n` : ""}</ul>
<ul class="fleet-card__feats" role="list">
<li>${icon("clock")}Hourly, <span class="nowrap">${v.minHours}-hour</span> minimum</li>
</ul>
<p class="fleet-card__cta"><a class="lnk" href="/rates#sprinter-airport-${rowId(key)}" aria-label="Rates for this class (${label})">Rates for this class ${icon("arrow")}</a> <a class="lnk" href="/book?class=sprinter&amp;sprinter=${key}" aria-label="Book a car (${label})">Book a car${icon("arrow")}</a></p>
</article>
`;
}

const fitRow = (key) => `<tr>\n<th scope="row">${VEHICLES[key].name}<small class="rate-table__class">${CLASSES.sprinter.name}</small></th>\n<td>${CLASSES.sprinter.name}</td>\n<td>${VEHICLES[key].seats}</td>\n<td>${bagParts(key).map((part) => `<span class="nowrap">${part}</span>`).join(", ")}</td>\n</tr>\n`;

export function seatsLine() {
  const [low, high] = seatsRange();
  return `${kinds()} seating ${low} to ${high}`;
}

export function fleetPage(html) {
  let out = once(html, /(<h2 id="h-luxury-sprinter">Luxury Sprinter<\/h2>\n<p>)[^\n]*?(By the hour)/, (_, a, b) => `${a}${seatsLine()}, for wedding parties, prom groups and cruise terminal transfers. ${b}`, "intro");
  out = once(out, /(<div class="fleet-grid">\n\n)(<article class="fleet-card" data-seats="\d+">\n<div class="fleet-card__link">\n<figure class="plate plate--card plate--product">\n<div class="plate__img"><picture><source type="image\/avif" srcset="\/fleet\/sprinter-[\s\S]*?<\/article>\n\n)(<\/div>\n<div class="fleet-grid fleet-photos")/, (_, a, _b, c) => `${a}${SPRINTERS.map((key) => `${fleetCard(key)}\n`).join("")}${c}`, "fleet cards");
  out = once(out, /(<td>Electric Class<\/td>\n<td>\d+<\/td>\n<td>[^\n]*<\/td>\n<\/tr>\n)((?:<tr>\n<th scope="row">[^\n]*<\/th>\n<td>Luxury Sprinter<\/td>\n[\s\S]*?<\/tr>\n)+)(<\/tbody>)/, (_, a, _b, c) => `${a}${SPRINTERS.map(fitRow).join("")}${c}`, "fit table");
  out = once(out, /(<h2 id="h-coach-bus">)[^<]*(<\/h2>\n<p>[^\n]*<\/p>\n)(?:<ul (?:class="fleet-coaches" )?role="list">\n(?:<li>[^\n]*<\/li>\n)+<\/ul>\n)?/, (_, a, b) => `${a}Coach buses${b}<ul role="list">\n${COACHES.map(({ name }) => `<li>${name}</li>\n`).join("")}</ul>\n`, "coaches");
  return out;
}

export function sprinterPages(read = (file) => readFileSync(join(ROOT, file), "utf8")) {
  const pages = Object.fromEntries(FORM_PAGES.map((file) => [file, formPage(read(file))]));
  pages["booking-confirmed.html"] = confirmedPage(read("booking-confirmed.html"));
  pages["rates.html"] = ratesPage(read("rates.html"));
  pages["fleet.html"] = fleetPage(read("fleet.html"));
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [file, html] of Object.entries(sprinterPages())) {
    if (readFileSync(join(ROOT, file), "utf8") === html) continue;
    writeFileSync(join(ROOT, file), html);
    console.log(`${file} written`);
  }
}
