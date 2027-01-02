import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MEET_AND_GREET_SPRINTER, SPRINTER_NOTICE_HOURS, VEHICLES } from "../api/_rates.mjs";
import { TIP_SHARE } from "../api/_copy.mjs";
import { bagText } from "./sprinters.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://www.nycluxride.com";
const PHONE = "+16467750556";
const MAIL = "info@nycluxride.com";
const WA = "https://wa.me/16467750556?text=";

export const SLUG = "sprinters-and-coach-buses-nyc";
export const FILE = `${SLUG}.html`;
export const NOTES = { two: "If a Sprinter is not available, we will send two SUVs.", three: "If a Sprinter is not available, we will send three SUVs." };
export const noteFor = (seats) => (seats <= 10 ? NOTES.two : NOTES.three);
export const COACHES = [
  { id: "coach-mini", name: "Mini coach", range: "24 to 35 passengers", word: "mini coach" },
  { id: "coach-standard", name: "Standard coach bus", range: "47 to 56 passengers", word: "standard coach bus" },
  { id: "coach-large", name: "Large coach bus", range: "55 to 60 passengers", word: "large coach bus" },
];
export const coachMessage = (c) => `Hi NYC LUX RIDE, I would like a quote for a ${c.word}, ${c.range}.`;
export const coachMail = (c) => `mailto:${MAIL}?subject=${encodeURIComponent(`${c.name} quote`)}&body=${encodeURIComponent(coachMessage(c))}`;
export const coachWhatsApp = (c) => `${WA}${encodeURIComponent(coachMessage(c))}`;
export const COACH_PHOTO = { photo: "coach-bus-card", widths: [300, 400], w: 960, h: 1192, alt: "Our black Mini coach" };
export const MEET = `$${MEET_AND_GREET_SPRINTER / 100} in a Sprinter`;
export const AHEAD = `Book a Sprinter at least ${SPRINTER_NOTICE_HOURS} hours ahead.`;
export const TITLE = "Coach Buses and Sprinters for Groups in NYC | NYC LUX RIDE";
const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
export const SPRINTER_KEYS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
export const sprinterList = () => SPRINTER_KEYS.map((id) => ({ id, name: VEHICLES[id].name, seats: VEHICLES[id].seats }));
const seatRange = (list) => `${Math.min(...list.map((s) => s.seats))} to ${Math.max(...list.map((s) => s.seats))}`;
export const description = (list) => `${COUNT[list.length]} Sprinters with a chauffeur for ${seatRange(list)} passengers, booked online, and coach buses for 24 to 60 passengers, quote only.`;
export const lede = (list) => `${COUNT[list.length]} Sprinters with a chauffeur for groups of ${seatRange(list)}, booked online. Three coach bus sizes for 24 to 60 passengers, quote only.`;
const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]);
const spoken = (name) => name.replace(/^(.+), (\d+) passengers$/, "$2 passenger $1");
export function seatText(list) {
  const counts = [...new Set(list.map((s) => s.seats))].sort((a, b) => a - b);
  return counts.map((n) => {
    const at = list.filter((s) => s.seats === n).map((s) => `the ${spoken(s.name)}`);
    const text = `${names(at)} ${at.length > 1 ? "seat" : "seats"} ${n}${at.length > 2 ? " each" : ""}.`;
    return text[0].toUpperCase() + text.slice(1);
  }).join(" ");
}
export const H1 = "Luxury Sprinters and coach buses";
const SEAT_COUNTS = [...new Set(sprinterList().map((s) => s.seats))].sort((a, b) => a - b);
export const FAQ = [
  ["How many passengers fit in a Sprinter?", "Up to 14. Each card above shows how many seats that Sprinter has."],
  ["How far ahead do I book a Sprinter?", AHEAD],
  ["Is there an hourly minimum?", "Yes, 4 hours in every Sprinter."],
  ["How much luggage fits in a Sprinter?", `10 large and 2 small bags, or one small bag for each seat, in the Presidential and Executive Luxury Sprinters. A Limo Sprinter takes 4 bags, and the Jet Sprinter has room for 3. Our Sprinters seat ${SEAT_COUNTS.slice(0, -1).join(", ")} or ${SEAT_COUNTS.at(-1)} passengers, by model.`],
  ["What if no Sprinter is available?", "For an 8 or 10 seat Sprinter, we will send two SUVs. For a 14 seat Sprinter, we will send three SUVs."],
  ["What does meet and greet cost?", `${MEET}.`],
  ["Do I tip the chauffeur?", `Tips are optional, and ${TIP_SHARE.field}.`],
  ["Which coach bus sizes are there?", COACHES.map((c) => `${c.name}, ${c.range}.`).join(" ")],
  ["How do I book a coach bus?", "Coach buses are quote only. Email or WhatsApp us the trip."],
  ["Can I pay for a coach bus online?", "No. A coach bus has no price or payment online."],
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const icon = (name, fill = false) => `<svg class="icon${fill ? " icon--fill" : ""}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
const ARROW = icon("arrow");
const CHEVRON = '<svg class="icon acc__chev" aria-hidden="true" focusable="false"><use href="#i-chevron"></use></svg>';
export const COACH_SIZES = "260px";
export const COACH_CSS = ".plate--coach{max-inline-size:260px}";
export const VAN_LINK = 'For group airport transfers and long trips, see our <a href="/sprinter-van-service-nyc">Sprinter van service</a> page.';
export const PRICES = 'The <a href="/rates#sprinter-airport">rates page</a> lists the airport and hourly prices of each Sprinter. The <a href="/book?class=sprinter">booking page</a> shows the total for your trip before you pay.';
const srcset = (p, type) => p.widths.map((w) => `/fleet/${p.photo}-${w}.${type} ${w}w`).join(", ");
const mid = (p) => (p.widths.includes(600) ? 600 : Math.max(...p.widths));
const picture = (p, sizes, eager) => `<picture><source type="image/avif" srcset="${srcset(p, "avif")}" sizes="${sizes}"><source type="image/webp" srcset="${srcset(p, "webp")}" sizes="${sizes}"><img src="/fleet/${p.photo}-${mid(p)}.webp" width="${p.w}" height="${p.h}" alt="${esc(p.alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></picture>`;

function fleetCards(html, re) {
  const out = {};
  for (const card of html.split('<article class="fleet-card"').slice(1)) {
    const body = card.slice(0, card.indexOf("</article>"));
    const id = /href="\/book\?class=sprinter&amp;sprinter=([a-z0-9-]+)"/.exec(body);
    const hit = re.exec(body);
    if (id && hit && !out[id[1]]) out[id[1]] = hit[hit.length - 1];
  }
  return out;
}
export const fleetPictures = (html) => fleetCards(html, /<picture>[\s\S]*?<\/picture>/);
export const fleetRates = (html) => fleetCards(html, /<a class="lnk" href="(\/rates#sprinter-airport-[a-z0-9-]+)"/);

const eager = (pic) => pic.replace(/ loading="lazy"/, "").replace(/ fetchpriority="low"/, "").replace(/<img /, '<img fetchpriority="high" ');

function ogOf(pic) {
  const webp = /<source type="image\/webp" srcset="([^"]+)"/.exec(pic)[1].split(", ").map((x) => x.split(" ")).map(([src, w]) => [src, parseInt(w, 10)]);
  const [src, w] = webp.reduce((a, b) => (b[1] > a[1] ? b : a));
  const img = /<img [^>]*width="(\d+)" height="(\d+)" alt="([^"]*)"/.exec(pic);
  return { src, w, h: Math.round((w * Number(img[2])) / Number(img[1])), alt: img[3].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&") };
}

function chrome() {
  const lines = readFileSync(join(ROOT, "fleet.html"), "utf8").split("\n");
  const at = (re) => {
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) throw new Error(`fleet.html has no ${re}`);
    return i;
  };
  return {
    head: lines.slice(0, at(/^<title>/)).join("\n"),
    assets: lines.filter((l) => /^<link rel="preload" href="\/assets\/fonts\/|^<link rel="stylesheet" href="\/assets\/lux\.|^<script defer src="\/assets\/lux\./.test(l)).join("\n"),
    common: lines[at(/^<script type="application\/ld\+json">$/) + 1],
    icons: lines[at(/^<link rel="icon" /)].replace(/<link rel="preload" as="image"[^>]*>/, "").replace(/<\/head>$/, ""),
    top: lines.slice(at(/^<body>$/), at(/^<main id="main"/)).join("\n").replace(/ aria-current="page"/g, ' aria-current="true"'),
    closeButtons: lines[at(/^<p class="btn-row"><a class="btn" href="\/book">Book a car<\/a> /)],
    foot: lines.slice(at(/^<\/main>$/) + 1).join("\n"),
  };
}

const ld = (graph) => `<script type="application/ld+json">\n${JSON.stringify({ "@context": "https://schema.org", "@graph": graph })}\n</script>`;

const sprinterCard = (s, first) => `<article class="fleet-card" data-seats="${s.seats}" id="${s.id}">
<div class="fleet-card__link">
<figure class="plate plate--card plate--product">
<div class="plate__img">${first ? eager(s.picture) : s.picture}</div>
</figure>
<h3 class="fleet-card__name">${esc(s.name)}</h3>
</div>
<ul class="fleet-card__specs" role="list">
<li>${icon("user")}Up to <span class="nowrap">${s.seats} passengers</span></li>
<li>${icon("case")}${bagText(s.id)}</li>
</ul>
<ul class="fleet-card__feats" role="list">
<li>${icon("clock")}Hourly, <span class="nowrap">4-hour</span> minimum</li>
</ul>
<p class="fleet-card__cta"><a class="lnk" href="${s.rates}">See rates<span class="sr-only"> for the ${esc(s.name)}</span> ${ARROW}</a> <a class="btn btn--sm btn--ghost" href="/book?class=sprinter&amp;sprinter=${s.id}">Book<span class="sr-only"> the ${esc(s.name)}</span></a></p>
</article>`;

const group = (id, heading, text, list, first) => `<section class="section frame" id="${id}" aria-labelledby="h-${id}">
<div class="grid12">
<div class="prose c1-8">
<h2 id="h-${id}">${heading}</h2>
<p>${text}</p>
</div>
<div class="fleet-grid">

${list.map((s, i) => sprinterCard(s, first && i === 0)).join("\n\n")}

</div>
</div>
</section>`;

const coachRow = (c) => `<li class="ledger__row" id="${c.id}"><h3 class="ledger__name">${esc(c.name)}</h3><p class="ledger__note">${c.range}</p><p class="btn-row"><a class="btn btn--sm btn--ghost" href="${esc(coachMail(c))}">${icon("mail")}Email us<span class="sr-only"> about the ${esc(c.name.toLowerCase())}</span></a> <a class="btn btn--sm btn--ghost" href="${esc(coachWhatsApp(c))}" target="_blank" rel="noopener">${icon("whatsapp", true)}WhatsApp us<span class="sr-only"> about the ${esc(c.name.toLowerCase())}</span></a></p></li>`;

export function build() {
  const c = chrome();
  const url = `${ORIGIN}/${SLUG}`;
  const fleet = readFileSync(join(ROOT, "fleet.html"), "utf8");
  const [pictures, rates] = [fleetPictures(fleet), fleetRates(fleet)];
  const list = sprinterList().map((s) => {
    if (!pictures[s.id] || !rates[s.id]) throw new Error(`fleet.html has no card photo or rates link for ${s.id}`);
    return { ...s, picture: pictures[s.id], rates: rates[s.id] };
  });
  const small = list.filter((s) => s.seats <= 10);
  const big = list.filter((s) => s.seats > 10);
  const LEDE = lede(list);
  const DESCRIPTION = description(list);
  const graph = [
    { "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`, itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${ORIGIN}/` }, { "@type": "ListItem", position: 2, name: "Fleet", item: `${ORIGIN}/fleet` }, { "@type": "ListItem", position: 3, name: "Sprinters and coach buses", item: url }] },
    { "@type": "Service", "@id": `${url}#service`, name: H1, serviceType: "Sprinter and coach bus service", provider: { "@id": `${ORIGIN}/#organization` }, url, description: LEDE, areaServed: { "@type": "City", name: "New York", address: { "@type": "PostalAddress", addressLocality: "New York", addressRegion: "NY", addressCountry: "US" } } },
    { "@type": "FAQPage", "@id": `${url}#faq`, url, inLanguage: "en-US", isPartOf: { "@id": `${ORIGIN}/#website` }, breadcrumb: { "@id": `${url}#breadcrumb` }, mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ];
  const og = ogOf(list.find((s) => s.id === "sprinter-white-limo").picture);
  return [
    c.head,
    `<title>${esc(TITLE)}</title>`,
    `<meta name="description" content="${esc(DESCRIPTION)}">`,
    `<meta name="robots" content="max-image-preview:large">`,
    `<link rel="canonical" href="${url}">`,
    `<meta name="theme-color" media="(max-width: 1023px)" content="#0F1319">`,
    `<meta name="theme-color" content="#FBF8F2">`,
    c.assets,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="NYC LUX RIDE">`,
    `<meta property="og:title" content="${esc(TITLE)}">`,
    `<meta property="og:description" content="${esc(DESCRIPTION)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${ORIGIN}${og.src}">`,
    `<meta property="og:image:width" content="${og.w}">`,
    `<meta property="og:image:height" content="${og.h}">`,
    `<meta property="og:image:alt" content="${esc(og.alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json">`,
    c.common,
    `</script>`,
    ld(graph),
    `${c.icons}</head>`,
    c.top,
    `<main id="main" tabindex="-1">`,
    ``,
    `<section class="band frame">`,
    `<div class="prose">`,
    `<p class="eyebrow eyebrow--lead">Fleet</p>`,
    `<h1>Luxury Sprinters and <span class="h-gold">coach buses</span></h1>`,
    `<p class="lede">${esc(LEDE)}</p>`,
    `<nav aria-label="On this page">`,
    `<ul class="jumps" role="list">`,
    `<li><a href="#seats-10">Sprinters for up to 10</a></li>`,
    `<li><a href="#seats-14">Sprinters for up to 14</a></li>`,
    `<li><a href="#coach-buses">Coach buses</a></li>`,
    `</ul>`,
    `</nav>`,
    `</div>`,
    `</section>`,
    `<div class="frame"><nav class="crumbs" aria-label="Breadcrumb"><ol role="list"><li><a href="/">Home</a></li><li><a href="/fleet">Fleet</a></li><li aria-current="page">Sprinters and coach buses</li></ol></nav></div>`,
    ``,
    group("seats-10", "Sprinters for up to 10 passengers", `${seatText(small)} ${NOTES.two}`, small, true),
    ``,
    group("seats-14", "Sprinters for up to 14 passengers", `${seatText(big)} ${NOTES.three}`, big, false),
    ``,
    `<section class="section frame" aria-labelledby="h-bags">`,
    `<div class="grid12">`,
    `<aside class="c9-12 rail" aria-labelledby="lf-h">`,
    `<h2 class="rail__h" id="lf-h">Before you book</h2>`,
    `<dl class="facts facts--lead">`,
    `<div><dt>${icon("calendar")}Booking ahead</dt><dd>${esc(AHEAD)}</dd></div>`,
    `<div><dt>${icon("clock")}By the hour</dt><dd>A Sprinter by the hour has a 4-hour minimum.</dd></div>`,
    `<div><dt>${icon("sign")}Meet and greet</dt><dd>${esc(MEET)}</dd></div>`,
    `<div><dt>${icon("check")}Tips</dt><dd>Optional, with ${esc(TIP_SHARE.short)}</dd></div>`,
    `</dl>`,
    `<a class="lnk" href="/rates">See all rates ${ARROW}</a>`,
    `<a class="tel" href="tel:${PHONE}">${icon("phone")}+1 (646) 775-0556</a>`,
    `<a class="btn btn--block" href="/book?class=sprinter">Book a Sprinter</a>`,
    `</aside>`,
    `<div class="prose c1-8">`,
    `<h2 id="h-bags">Sprinter luggage</h2>`,
    `<p>The Presidential Sprinter and the Executive Luxury Sprinter take 10 large and 2 small bags, or one small bag per seat for a full group. The three Limo Sprinters take 4 bags, and the Jet Sprinter has room for 3. Extra luggage is welcome. Tell us about it in the notes when you book.</p>`,
    `<h2 id="prices">Sprinter prices</h2>`,
    `<p>${PRICES}</p>`,
    `</div>`,
    `</div>`,
    `</section>`,
    ``,
    `<section class="section frame" id="coach-buses" aria-labelledby="h-coach-buses">`,
    `<div class="grid12">`,
    `<div class="prose c1-8">`,
    `<h2 id="h-coach-buses">Coach buses for 24 to 60 passengers</h2>`,
    `<p>Coach buses are quote only, with no price and no online payment. Press Email us or WhatsApp us under a size, and the message opens with that size filled in. Add the date, the pickup and the drop-off, then send it.</p>`,
    `<ul class="ledger" role="list" id="coach-sizes">`,
    ...COACHES.map(coachRow),
    `</ul>`,
    `<p>For 14 or fewer passengers, book one of the Sprinters above. ${VAN_LINK}</p>`,
    `</div>`,
    `<figure class="plate plate--coach c9-12">`,
    `<div class="plate__img">${picture(COACH_PHOTO, COACH_SIZES, false)}</div>`,
    `<figcaption class="slate"><b>Mini coach</b></figcaption>`,
    `</figure>`,
    `</div>`,
    `</section>`,
    ``,
    `<section class="section frame" id="faq">`,
    `<div class="grid12">`,
    `<div class="prose c1-4">`,
    `<p class="eyebrow eyebrow--lead">Questions</p>`,
    `<h2>Questions about Sprinters and coach buses</h2>`,
    `</div>`,
    `<div class="c6-12">`,
    `<div class="accordion">`,
    ...FAQ.map(([q, a], i) => `<details class="acc" id="q-group-${i + 1}">\n<summary><span>${esc(q)}</span>${CHEVRON}</summary>\n<div class="acc__body"><p>${esc(a)}</p></div>\n</details>`),
    `</div>`,
    `</div>`,
    `</div>`,
    `</section>`,
    ``,
    `<section class="section section--close">`,
    `<div class="frame">`,
    `<div class="grid12">`,
    `<div class="prose c1-6">`,
    `<p class="eyebrow eyebrow--lead">Book</p>`,
    `<h2>Book your group's ride</h2>`,
    `<p>We answer calls and messages <span class="nowrap">24 hours</span> a day, every day.</p>`,
    `</div>`,
    `<div class="prose c7-12">`,
    `<p><a class="tel tel--display" href="tel:${PHONE}">${icon("phone")}+1 (646) 775-0556</a></p>`,
    c.closeButtons,
    `</div>`,
    `</div>`,
    `</div>`,
    `</section>`,
    ``,
    `</main>`,
    c.foot,
  ].join("\n");
}

export function writePage() {
  const html = build();
  writeFileSync(join(ROOT, FILE), html);
  return html;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`${FILE} ${writePage().length} bytes`);
