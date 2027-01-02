import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const BOOK = "/book";

const SECTIONS = {
  "/services": (f) => ["chauffeur-service-nyc.html", "corporate-car-service-nyc.html", "limousine-service-nyc.html", "black-car-service-brooklyn.html", "car-service-with-car-seat-nyc.html", "long-distance-car-service.html", "pet-friendly-car-service-nyc.html", "extra-luggage-car-service-nyc.html", "family-airport-transportation-nyc.html", "holiday-car-service-nyc.html", "hotel-car-service-nyc.html", "black-car-service-nyc.html", "sightseeing-car-service-nyc.html", "luxury-shopping-car-service-nyc.html", "vip-transportation-nyc.html", "cadillac-escalade-chauffeur-service-nyc.html", "conference-transportation-nyc.html", "travel-agency-car-service-nyc.html", "concert-sporting-event-transportation-nyc.html", "private-jet-car-service-nyc.html", "roadshow-transportation-nyc.html", "sprinter-van-service-nyc.html", "cruise-terminal-car-service-nyc.html", "wedding-car-service-nyc.html"].includes(f) || f.startsWith("long-distance-car-service/"),
  "/contact": ["schedule.html", "card-authorization.html"],
  "/fleet": ["sprinters-and-coach-buses-nyc.html"],
  "/locations": (f) => f.startsWith("locations/"),
  "/blog": (f) => f.startsWith("blog/"),
};
const HEADER_NAV = ["/services", "/fleet", "/rates", "/locations", "/faq"];
const PANEL_NAV = ["/fleet", "/rates", "/faq", "/blog", "/about", "/contact"];
const SERVICE_GROUPS = [
  ["Local", [["/black-car-service-nyc", "Black car service"], ["/hotel-car-service-nyc", "Hotel transportation"], ["/sightseeing-car-service-nyc", "City sightseeing"], ["/luxury-shopping-car-service-nyc", "Shopping trips"]]],
  ["VIP and groups", [["/vip-transportation-nyc", "VIP transportation"], ["/cadillac-escalade-chauffeur-service-nyc", "Cadillac Escalade"], ["/sprinters-and-coach-buses-nyc", "Groups and coaches"]]],
  ["Business and events", [["/conference-transportation-nyc", "Conferences"], ["/travel-agency-car-service-nyc", "Travel agencies"], ["/concert-sporting-event-transportation-nyc", "Concerts and games"]]],
  ["Long distance", [["/long-distance-car-service/nyc-to-niagara-falls", "NYC to Niagara Falls"], ["/long-distance-car-service/nyc-to-baltimore", "NYC to Baltimore"], ["/long-distance-car-service/nyc-to-virginia", "NYC to Virginia"], ["/black-car-service-nyc#long-distance", "More long trips"]]],
];
const PANEL_ORDER = ["/", "/book", "/services", ...SERVICE_GROUPS.flatMap(([, links]) => links.map(([h]) => h)), "/fleet", "/rates", "/locations"];
const AREAS = [...["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk-airport", "laguardia-airport", "newark-airport", "teterboro-airport", "long-island-city", "soho", "upper-east-side", "upper-west-side", "financial-district", "new-jersey", "long-island", "westchester-county"].map((a) => `/locations/${a}`), "/long-distance-car-service"];
const FOOTER_AREAS = ["/locations", ...["manhattan", "brooklyn", "queens", "bronx", "staten-island", "long-island-city", "jfk-airport", "laguardia-airport", "newark-airport", "teterboro-airport", "soho", "upper-east-side", "upper-west-side", "financial-district"].map((a) => `/locations/${a}`)];
const BOOKING_PAGES = ["index.html", "book.html", "booking-confirmed.html", "services.html", "chauffeur-service-nyc.html", "limousine-service-nyc.html", "black-car-service-brooklyn.html", "car-service-with-car-seat-nyc.html", ...["jfk-airport", "laguardia-airport", "newark-airport", "manhattan", "brooklyn", "queens", "bronx", "staten-island", "financial-district", "soho", "upper-east-side", "upper-west-side", "long-island-city", "teterboro-airport", "westchester-airport", "hoboken"].map((a) => `locations/${a}.html`), "long-distance-car-service.html", "long-distance-car-service/nyc-to-philadelphia.html", ...["pet-friendly-car-service-nyc", "extra-luggage-car-service-nyc", "family-airport-transportation-nyc", "holiday-car-service-nyc", "hotel-car-service-nyc", "black-car-service-nyc", "sightseeing-car-service-nyc", "luxury-shopping-car-service-nyc", "vip-transportation-nyc", "cadillac-escalade-chauffeur-service-nyc", "conference-transportation-nyc", "travel-agency-car-service-nyc", "concert-sporting-event-transportation-nyc", "private-jet-car-service-nyc", "roadshow-transportation-nyc", "sprinter-van-service-nyc", "cruise-terminal-car-service-nyc", "wedding-car-service-nyc"].map((s) => `${s}.html`), ...["philadelphia-airport", "long-island-macarthur-airport", "stewart-airport", "morristown-airport", "republic-airport", "bradley-airport", "midtown-manhattan", "long-island", "hamptons", "westchester-county", "greenwich-ct", "stamford-ct", "new-jersey", "jersey-city", "weehawken-north-bergen", "secaucus", "newark-nj", "fort-lee", "edgewater", "englewood", "paramus", "alpine-tenafly", "short-hills-livingston", "morristown", "summit", "princeton", "hudson-county-nj", "bergen-county-nj", "essex-county-nj", "morris-county-nj", "passaic-county-nj", "union-county-nj", "middlesex-county-nj", "somerset-county-nj", "monmouth-county-nj", "ocean-county-nj", "mercer-county-nj", "hunterdon-county-nj", "sussex-county-nj", "warren-county-nj", "burlington-county-nj", "camden-county-nj", "gloucester-county-nj", "salem-county-nj", "cumberland-county-nj", "atlantic-county-nj", "cape-may-county-nj"].map((a) => `locations/${a}.html`), ...["nyc-to-boston", "nyc-to-washington-dc", "nyc-to-atlantic-city", "nyc-to-connecticut", "nyc-to-niagara-falls", "nyc-to-toronto", "nyc-to-montreal", "nyc-to-baltimore", "nyc-to-virginia"].map((r) => `long-distance-car-service/${r}.html`)];
const FOOTER = {
  Book: [BOOK, "/rates", "/fleet", "/schedule", "/card-authorization", "/car-service-with-car-seat-nyc"],
  Services: ["/services", "/black-car-service-nyc", "/chauffeur-service-nyc", "/corporate-car-service-nyc", "/limousine-service-nyc", "/black-car-service-brooklyn"],
  Company: ["/about", "/contact", "/faq", "/blog", "/privacy-policy", "/terms-of-service"],
};
const WA = "https://wa.me/16467750556?text=Hi%20NYC%20LUX%20RIDE%2C%20I%27d%20like%20to%20book%20a%20ride.";
const FOOTER_ABOUT = "Black car and SUV service with a chauffeur in New York City. Fixed airport prices and cars by the hour across the five boroughs.";
const LINES = [
  '<ul class="site-header__lines" role="list">',
  '<li><a href="tel:+16467750556"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-phone"></use></svg><span>+1 (646) 775-0556</span></a></li>',
  `<li><a href="${WA}" target="_blank" rel="noopener" data-wa><svg class="icon icon--fill" aria-hidden="true" focusable="false"><use href="#i-whatsapp"></use></svg><span>WhatsApp</span></a></li>`,
  '<li><a href="mailto:info@nycluxride.com"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-mail"></use></svg><span>info@nycluxride.com</span></a></li>',
  "</ul>",
].join("\n");
const LOGO_WIDTHS = [64, 96, 128, 192];
const LOGO = (type) => LOGO_WIDTHS.map((w) => `/fleet/logo-${w}.${type} ${w}w`).join(", ");
const NEW_SYMBOLS = [
  '<symbol id="i-building" viewBox="0 0 24 24"><path d="M5 20.5V4.5h9v16M14 9h5v11.5M3.5 20.5h17M8 8h3M8 11.5h3M8 15h3"/></symbol>',
  '<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>',
  '<symbol id="i-user" viewBox="0 0 24 24"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0"/></symbol>',
  '<symbol id="i-users" viewBox="0 0 24 24"><path d="M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M15.5 4.8a3.5 3.5 0 0 1 0 6.4M17.5 14a6.5 6.5 0 0 1 4 6"/></symbol>',
  '<symbol id="i-sign" viewBox="0 0 24 24"><path d="M4 4.5h16v9H4zM8 8h8M8 10.5h5M12 13.5v7M9 20.5h6"/></symbol>',
  '<symbol id="i-child" viewBox="0 0 24 24"><path d="M12 8a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 12 8zM8.5 21l1-6.5h5l1 6.5M7 11.5l5 2 5-2"/></symbol>',
  '<symbol id="i-lock" viewBox="0 0 24 24"><path d="M6 10.5h12v10H6zM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3M12 14.5v2.5"/></symbol>',
  '<symbol id="i-edit" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></symbol>',
  '<symbol id="i-swap" viewBox="0 0 24 24"><path d="M8 4v16M4.5 7.5 8 4l3.5 3.5M16 20V4M12.5 16.5 16 20l3.5-3.5"/></symbol>',
  '<symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>',
].join("\n");
const FONT_PRELOADS = [
  '<link rel="preload" href="/assets/fonts/geist-latin.woff2" as="font" type="font/woff2" crossorigin>',
  '<link rel="preload" href="/assets/fonts/castoro-latin.woff2" as="font" type="font/woff2" crossorigin>',
];
const fontPreload = (href) => href.replace(/\.[A-Za-z0-9_-]{6,}\.woff2$/, ".woff2");
const REVIEWS = "https://www.google.com/maps?cid=15477906940128800338";
const SOCIAL = ["https://www.instagram.com/nycluxride/", "https://www.facebook.com/nycluxride", "https://www.tiktok.com/@nycluxride.com"];
const SPRITE = readFileSync(join(ROOT, "assets/icons.svg.html"), "utf8").trim();
const BOOKING_WA = ["q-wa", "bk-bar-wa"];
const waPlace = (a) =>
  a.closest(".site-header__desk") ? "header" :
  a.closest(".site-header__lines") ? "header lines" :
  a.closest(".nav-panel__foot") ? "menu panel" :
  a.closest(".site-footer") ? "footer" :
  a.closest(".actionbar") ? "action bar" :
  `#${a.id || a.tagName.toLowerCase()}`;

function htmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".git", "scripts", "test", "assets", "fleet", "portal", "cdn-cgi"].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...htmlFiles(full));
    else if (name.endsWith(".html")) out.push(relative(ROOT, full));
  }
  return out.sort();
}

const route = (f) => (f === "index.html" ? "/" : `/${f.replace(/\.html$/, "")}`);
const parentOf = (f) =>
  Object.entries(SECTIONS).find(([, m]) => (typeof m === "function" ? m(f) : m.includes(f)))?.[0] || null;

function block(html, open, close) {
  const starts = html.split(open).length - 1;
  assert.equal(starts, 1, `expected one ${open}, found ${starts}`);
  const s = html.indexOf(open);
  return html.slice(s, html.indexOf(close, s) + close.length);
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
check("page discovery found the site", () => assert.ok(FILES.length >= 30, `only ${FILES.length} html files`));

check("the header logo is exported at 64, 96, 128 and 192 px in AVIF and WebP, each file under 12 KB", () => {
  for (const w of LOGO_WIDTHS) for (const type of ["avif", "webp"]) {
    const file = join(ROOT, `fleet/logo-${w}.${type}`);
    assert.ok(existsSync(file), `fleet/logo-${w}.${type} is missing`);
    assert.ok(statSync(file).size < 12 * 1024, `fleet/logo-${w}.${type} is ${statSync(file).size} bytes`);
  }
});

check("assets/icons.svg.html ends its defs with i-building, i-plus, i-user, i-users, i-sign, i-child, i-lock, i-edit, i-swap and i-minus", () =>
  assert.ok(SPRITE.endsWith(`${NEW_SYMBOLS}\n</defs>\n</svg>`), "the ten symbols are not the last ones in the sprite, byte exact"));

const MANIFEST = readdirSync(join(ROOT, "assets")).filter((name) => /^site\.[A-Za-z0-9_-]{6,}\.webmanifest$/.test(name));
check("assets/site.webmanifest sets id, start_url and scope to the site root, so the app installed from any page opens the homepage and keeps every page in the app", () => {
  assert.equal(MANIFEST.length, 1, MANIFEST.join(", "));
  const app = JSON.parse(readFileSync(join(ROOT, "assets", MANIFEST[0]), "utf8"));
  assert.deepEqual([app.id, app.start_url, app.scope, app.display], ["/", "/", "/", "standalone"]);
});

const SLIM_FOOTER = ["book.html", "booking-confirmed.html"];
const shared = { header: new Map(), footer: new Map(), "slim footer": new Map(), actionbar: new Map(), sprite: new Map() };
for (const file of FILES) {
  const html = readFileSync(join(ROOT, file), "utf8");
  const { document } = new JSDOM(html).window;
  const hrefs = (sel) => [...document.querySelectorAll(sel)].map((a) => a.getAttribute("href"));

  check(`${file}: one header, footer and action bar`, () => {
    shared.header.set(file, block(html, '<header class="site-header">', "</header>").replace(/ aria-current="[^"]*"/g, ""));
    if (SLIM_FOOTER.includes(file)) shared["slim footer"].set(file, block(html, '<footer class="site-footer site-footer--slim">', "</footer>"));
    else shared.footer.set(file, block(html, '<footer class="site-footer">', "</footer>"));
    assert.equal(document.querySelectorAll("footer").length, 1);
    shared.actionbar.set(file, block(html, '<nav class="actionbar"', "</nav>"));
  });

  check(`${file}: the sprite is the first element of the body and equals assets/icons.svg.html`, () => {
    const sprite = block(html, '<svg width="0" height="0"', "</svg>");
    shared.sprite.set(file, sprite);
    assert.equal(document.body.firstElementChild.outerHTML.startsWith('<svg width="0" height="0"'), true, "the sprite is not the first element after <body>");
    assert.equal(sprite, SPRITE);
  });

  check(`${file}: the header opens with the brand, the client's logo in its badge beside NYC LUX RIDE and Luxury transportation, named NYC LUX RIDE, home`, () => {
    assert.ok(html.includes('<header class="site-header">\n<div class="frame">\n<div class="site-header__bar">\n<a class="site-header__brand" href="/"'), "the header does not open with the frame, the bar and the brand");
    assert.equal(document.querySelectorAll(".topbar").length, 0, "the old top bar is still in the header");
    const brand = document.querySelector(".site-header__bar > a.site-header__brand:first-child");
    const img = brand.querySelector(":scope > picture > img.site-header__logo:last-child");
    assert.deepEqual(["src", "width", "height", "alt", "loading", "decoding"].map((k) => img?.getAttribute(k)), ["/fleet/logo-128.webp", "900", "900", "NYC LUX RIDE", null, "async"], "the header logo loads with the page, not after the first paint");
    const menu = document.querySelector(".nav-panel img.site-header__logo");
    if (menu) assert.equal(menu.getAttribute("loading"), "lazy", "the menu copy of the logo stays lazy");
    const sizes = "(min-width: 1440px) 71px, (min-width: 1024px) 57px, (min-width: 600px) 50px, (min-width: 414px) 46px, 39px";
    assert.deepEqual([...brand.querySelectorAll(":scope > picture > source")].map((x) => [x.getAttribute("type"), x.getAttribute("srcset"), x.getAttribute("sizes")]), [["image/avif", LOGO("avif"), sizes], ["image/webp", LOGO("webp"), sizes]]);
    const word = brand.querySelector(':scope > span.site-header__word[aria-hidden="true"]');
    assert.deepEqual([...(word?.children || [])].map((x) => [x.className, x.innerHTML]), [["site-header__name", "NYC <span>LUX</span> RIDE"], ["site-header__tag", "Luxury transportation"]]);
    assert.equal(brand.querySelector(":scope > .sr-only:last-child")?.textContent, ", home");
  });

  check(`${file}: beside the menu button the header lines are phone, WhatsApp and email, byte exact`, () => {
    assert.ok(html.includes(`<div class="site-header__mobile">\n${LINES}\n<button class="icon-btn" type="button" data-nav-toggle`), "the header lines differ or do not sit right before the menu button");
    assert.deepEqual(
      [...document.querySelectorAll(".site-header__mobile a")].map((a) => [a.getAttribute("href"), a.textContent.trim(), a.hasAttribute("data-wa")]),
      [["tel:+16467750556", "+1 (646) 775-0556", false], [WA, "WhatsApp", true], ["mailto:info@nycluxride.com", "info@nycluxride.com", false]]
    );
  });

  check(`${file}: header row is logo, five links, phone, WhatsApp and Book a car`, () => {
    assert.deepEqual(hrefs(".site-nav a"), HEADER_NAV);
    assert.deepEqual(hrefs(".site-header__desk a").map((h) => h.split("?")[0]), ["tel:+16467750556", "https://wa.me/16467750556", BOOK]);
    assert.equal(document.querySelector(".site-header__desk .tel").textContent.trim(), "+1 (646) 775-0556");
    const wa = document.querySelector('.site-header__desk a[href^="https://wa.me/"]');
    assert.ok(wa.matches("a.tel.tel--wa[data-wa]"), "the header WhatsApp link is not a.tel.tel--wa[data-wa]");
    assert.equal(wa.textContent.trim(), "WhatsApp");
    assert.equal(wa.querySelector("span")?.textContent, "WhatsApp");
    assert.equal(wa.getAttribute("aria-label"), null, "the visible label names the link, aria-label must go");
    assert.equal(document.querySelector(".site-header__desk a.btn").textContent.trim(), "Book a car");
  });

  check(`${file}: every chrome WhatsApp link carries data-wa, the default text and opens a new tab`, () => {
    const chrome = [...document.querySelectorAll("[data-wa]")].filter((a) => !BOOKING_WA.includes(a.id));
    assert.deepEqual(chrome.map(waPlace), ["header", "header lines", "menu panel", "footer", "action bar"]);
    for (const a of chrome) {
      assert.equal(a.tagName, "A");
      assert.equal(a.getAttribute("data-wa"), "", `${waPlace(a)}: data-wa must be a boolean attribute`);
      assert.deepEqual([a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")], [WA, "_blank", "noopener"], waPlace(a));
    }
    const unmarked = [...document.querySelectorAll(".site-header a, .site-footer a, .actionbar a")].filter((a) => a.getAttribute("href").startsWith("https://wa.me/") && !a.hasAttribute("data-wa"));
    assert.deepEqual(unmarked.map(waPlace), []);
    assert.ok(document.querySelector(".nav-panel__foot a.btn.btn--ghost[data-wa]").textContent.trim() === "WhatsApp", "menu panel WhatsApp text");
    assert.equal(document.querySelector(".site-footer a.tel[data-wa]").textContent.trim(), "WhatsApp");
  });

  check(`${file}: action bar is Call, a labeled WhatsApp and Book a car`, () => {
    const cells = [...document.querySelectorAll(".actionbar > a")];
    assert.deepEqual(cells.map((a) => a.getAttribute("href")), ["tel:+16467750556", WA, BOOK]);
    assert.ok(cells[1].matches(".actionbar__cell.actionbar__cell--wa[data-wa]"), "the WhatsApp cell is not .actionbar__cell--wa[data-wa]");
    assert.equal(cells[1].querySelector("span")?.textContent, "WhatsApp");
    assert.ok(cells[2].matches(".actionbar__cell--book"));
    assert.equal(cells[2].textContent.trim(), "Book a car");
  });

  check(`${file}: menu panel order is the brand, Book a car, the sections in the desktop order with the services and the areas each in a closed disclosure, then Call and WhatsApp`, () => {
    const panel = document.getElementById("nav-panel");
    const links = [...panel.querySelectorAll("a")];
    assert.deepEqual(links.slice(0, PANEL_ORDER.length).map((a) => a.getAttribute("href")), PANEL_ORDER);
    assert.ok(links[0].matches(".nav-panel__head > a.nav-panel__brand"), "the first menu link is not the brand in the head");
    assert.equal(links[0].innerHTML, document.querySelector(".site-header__brand").innerHTML.replace('alt="NYC LUX RIDE" decoding="async"', 'alt="NYC LUX RIDE" loading="lazy" decoding="async"'), "the menu panel brand is not the header brand, byte exact apart from its lazy logo");
    assert.deepEqual([links[0].querySelector("img.site-header__logo")?.alt, links[0].querySelector(":scope > .sr-only:last-child")?.textContent], ["NYC LUX RIDE", ", home"]);
    assert.ok(panel.querySelector(".nav-panel__head > [data-nav-close]"), "Close is not in the sticky head");
    assert.equal(links[1].textContent.trim(), "Book a car");
    assert.deepEqual(hrefs(".nav-panel__list > li > a"), PANEL_NAV);
    const lists = [...panel.querySelectorAll(".nav-panel__list > li > details.nav-panel__more")];
    assert.deepEqual(lists.map((m) => m.querySelector("summary").textContent.trim()), ["Services", "Service areas"]);
    assert.deepEqual(lists.map((m) => m.hasAttribute("open")), [false, false], "the disclosures must be closed in the markup");
    const [services, more] = lists;
    assert.equal([...panel.querySelectorAll(".nav-panel__list > li")].indexOf(services.parentElement), 0, "Services is not the first row");
    assert.equal(services.querySelector("summary + ul.nav-panel__areas a:only-child").outerHTML.replace(/ aria-current="[^"]*"/, ""), '<a href="/services">All services</a>');
    assert.deepEqual([...services.querySelectorAll(".nav-panel__group")].map((g) => [g.textContent, [...g.nextElementSibling.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.textContent])]), SERVICE_GROUPS);
    assert.ok([...services.querySelectorAll(".nav-panel__group")].every((g) => g.id && g.nextElementSibling.matches("ul.nav-panel__areas[role=list]") && g.nextElementSibling.getAttribute("aria-labelledby") === g.id), "a group's list is not named by its heading");
    assert.equal([...panel.querySelectorAll(".nav-panel__list > li")].indexOf(more.parentElement), 3, "Service areas is not the fourth row");
    assert.deepEqual([...more.querySelectorAll("a")].map((a) => a.getAttribute("href")), ["/locations", ...AREAS]);
    assert.equal(more.querySelector('.nav-panel__areas a[href="/locations"]').textContent.trim(), "All service areas");
    assert.equal(panel.querySelectorAll('.nav-panel__list a use[href="#i-arrow"]').length, 0, "menu rows still carry arrows");
    assert.deepEqual(links.slice(-2).map((a) => a.getAttribute("href").split("?")[0]), ["tel:+16467750556", "https://wa.me/16467750556"]);
  });

  check(`${file}: book.css is linked ${BOOKING_PAGES.includes(file) ? "on the line after lux.css" : "nowhere"}`, () => {
    const head = html.slice(0, html.indexOf("</head>"));
    const book = [...head.matchAll(/<link rel="stylesheet" href="\/assets\/book\.[A-Za-z0-9_-]+\.css">/g)];
    if (!BOOKING_PAGES.includes(file)) return assert.equal(book.length, 0);
    assert.equal(book.length, 1);
    assert.match(head, /<link rel="stylesheet" href="\/assets\/lux\.[A-Za-z0-9_-]+\.css">\n<link rel="stylesheet" href="\/assets\/book\.[A-Za-z0-9_-]+\.css">\n/);
  });

  check(`${file}: aria-current marks the page or its parent section and nothing else`, () => {
    const marked = [...document.querySelectorAll("header [aria-current]")].map((a) => `${a.getAttribute("href")}=${a.getAttribute("aria-current")}`);
    const own = route(file);
    const parent = parentOf(file);
    const expected = [];
    if (own === "/") expected.push("/=page");
    else if ([...PANEL_NAV, "/services", "/locations"].includes(own)) {
      if (HEADER_NAV.includes(own)) expected.push(`${own}=page`);
      expected.push(`${own}=page`);
    } else if (parent) {
      if (HEADER_NAV.includes(parent)) expected.push(`${parent}=true`);
      expected.push(`${parent}=true`);
    }
    assert.deepEqual(marked, expected);
    assert.equal(document.querySelectorAll("footer [aria-current]").length, 0, "footer carries aria-current");
  });

  if (SLIM_FOOTER.includes(file)) check(`${file}: the checkout footer is slim: the full footer's top row with the brand, the line about the company, the phone, the email and WhatsApp, then the copyright, the reviews, Terms of service and Privacy policy, and no columns or social links`, () => {
    const full = new JSDOM(readFileSync(join(ROOT, "index.html"), "utf8")).window.document;
    const foot = document.querySelector("footer.site-footer.site-footer--slim");
    assert.equal(foot.querySelector(".site-footer__top").outerHTML, full.querySelector(".site-footer__top").outerHTML);
    assert.deepEqual([...foot.querySelectorAll("a")].map((a) => [a.getAttribute("href").split("?")[0], (a.querySelector(".sr-only") || a).textContent.trim()]), [["/", "NYC LUX RIDE, home"], ["tel:+16467750556", "+1 (646) 775-0556"], ["mailto:info@nycluxride.com", "info@nycluxride.com"], ["https://wa.me/16467750556", "WhatsApp"], [REVIEWS.split("?")[0], "(opens in a new tab)"], ["/terms-of-service", "Terms of service"], ["/privacy-policy", "Privacy policy"]]);
    assert.equal(foot.querySelector(".site-footer__bottom > p").textContent.trim(), "Copyright 2027 NYC LUX RIDE, New York, NY.");
    assert.equal(foot.querySelectorAll("nav, .social, .site-footer__grid").length, 0);
    assert.equal(foot.querySelector(".site-footer__about").textContent.trim(), FOOTER_ABOUT, "the LocalBusiness description stays visible");
  });

  if (!SLIM_FOOTER.includes(file)) check(`${file}: the footer top row is the brand, the phone, the email and WhatsApp, the bottom row the copyright, the reviews and three social links`, () => {
    const top = document.querySelector(".site-footer__top");
    assert.ok(top, "no .site-footer__top");
    assert.deepEqual([...top.querySelectorAll("a")].map((a) => a.getAttribute("href").split("?")[0]), ["/", "tel:+16467750556", "mailto:info@nycluxride.com", "https://wa.me/16467750556"]);
    const bottom = document.querySelector(".site-footer__bottom");
    assert.ok(bottom, "no .site-footer__bottom");
    assert.equal(bottom.querySelector("p").textContent.trim(), "Copyright 2027 NYC LUX RIDE, New York, NY.");
    assert.deepEqual([...bottom.querySelectorAll("p>.nowrap")].map((s) => s.textContent), ["NYC LUX RIDE,", "New York, NY."]);
    const reviews = [...bottom.querySelectorAll("a")].find((a) => a.getAttribute("href") === REVIEWS);
    assert.ok(reviews, "no reviews link in the bottom row");
    assert.deepEqual([reviews.textContent.trim(), reviews.getAttribute("target"), !!reviews.querySelector('svg[aria-hidden="true"] use[href="#i-external"]')], ["Read the reviews on Google Maps (opens in a new tab)", "_blank", true]);
    assert.deepEqual([...bottom.querySelectorAll(".social a")].map((a) => a.getAttribute("href")), SOCIAL);
    assert.equal(document.querySelectorAll('.site-footer use[href="#i-star"]').length, 0, "the footer still uses i-star");
  });

  check(`${file}: theme-color is #0F1319 under 1024px, as the ink phone header, and #FBF8F2 otherwise, and the head preloads exactly the two fonts in order`, () => {
    assert.deepEqual([...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m.getAttribute("media"), m.getAttribute("content")]), [["(max-width: 1023px)", "#0F1319"], [null, "#FBF8F2"]]);
    const head = html.slice(0, html.indexOf("</head>"));
    const tags = [...head.matchAll(/<link rel="preload"[^>]*as="font"[^>]*>/g)].map((m) => m[0]);
    const fonts = tags.map((t) => t.replace(/href="([^"]+)"/, (_, h) => `href="${fontPreload(h)}"`));
    assert.deepEqual(fonts, FONT_PRELOADS);
    assert.ok(head.includes(tags.join("")), "the font preloads are not one line in this order");
  });

  check(`${file}: right after the viewport the head says the page is light only, with color-scheme only light for the browser and darkreader-lock for Dark Reader night modes such as Brave's, once each`, () => {
    const head = html.slice(0, html.indexOf("</head>"));
    assert.ok(head.includes('\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="color-scheme" content="only light">\n<meta name="darkreader-lock">\n'), "the three lines are not together in this order");
    assert.deepEqual([...document.querySelectorAll('meta[name="color-scheme"]')].map((m) => [m.parentElement.tagName, m.getAttribute("content")]), [["HEAD", "only light"]]);
    assert.deepEqual([...document.querySelectorAll('meta[name="darkreader-lock"]')].map((m) => [m.parentElement.tagName, m.attributes.length]), [["HEAD", 1]]);
  });

  check(`${file}: the head links the one web app manifest`, () => assert.deepEqual(hrefs('link[rel="manifest"]'), MANIFEST.map((name) => `/assets/${name}`)));

  if (!SLIM_FOOTER.includes(file)) check(`${file}: footer columns are Book, Services, Service areas and Company, then More services with the groups and links of the menu`, () => {
    const cols = [...document.querySelectorAll(".site-footer nav")].map((n) => n.querySelector("h2").textContent.trim());
    assert.deepEqual(cols, ["Book", "Services", "Service areas", "Company", "More services"]);
    const more = document.querySelector(".site-footer__grid + nav.site-footer__more:has(+ .site-footer__bottom)");
    assert.deepEqual([...more.querySelectorAll(":scope > div")].map((g) => [g.querySelector("h3").textContent, [...g.querySelectorAll("ul.footer-links[role=list] a")].map((a) => [a.getAttribute("href"), a.textContent])]), SERVICE_GROUPS);
    assert.ok([...more.querySelectorAll(":scope > div")].every((g) => g.querySelector("h3").id && g.querySelector("ul").getAttribute("aria-labelledby") === g.querySelector("h3").id), "a group's list is not named by its heading");
    assert.equal(document.querySelector('.site-footer__grid a[href="/black-car-service-nyc"]').textContent, "Black car service NYC");
    for (const [title, want] of Object.entries(FOOTER)) {
      const nav = [...document.querySelectorAll(".site-footer nav")].find((n) => n.querySelector("h2").textContent.trim() === title);
      assert.deepEqual([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href")), want, title);
    }
    assert.deepEqual(hrefs(".site-footer nav .footer-links--cols a"), FOOTER_AREAS);
    assert.equal(document.querySelector('.site-footer a[href="/locations/teterboro-airport"]').textContent.trim(), "Teterboro Airport");
    assert.equal(document.querySelector('.site-footer a[href="/car-service-with-car-seat-nyc"]').textContent.trim(), "Child car seats");
    assert.equal(document.querySelector('.site-footer a[href="/rates"]').textContent.trim(), "Rates and policies");
    assert.equal(document.querySelector('.site-footer a[href="/locations/newark-airport"]').textContent.trim(), "Newark Airport");
    assert.equal(document.querySelector('.site-footer a[href="/schedule"]').textContent.trim(), "Schedule a chauffeur");
    assert.equal(document.querySelector('.site-footer a[href="/fleet"]').textContent.trim(), "Fleet");
    assert.equal(document.querySelector('.site-footer a[href="/corporate-car-service-nyc"]').textContent.trim(), "Corporate car service NYC");
    assert.equal(document.querySelector(".site-footer__about").textContent.trim(), FOOTER_ABOUT);
    const org = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []).find((n) => n["@id"] === "https://www.nycluxride.com/#organization");
    assert.equal(org.description, FOOTER_ABOUT, "the LocalBusiness description is the footer line");
  });

  check(`${file}: the footer brand is the header's serif NYC LUX RIDE, named NYC LUX RIDE, home, and nothing on the page names the old wordmark font`, () => {
    const brand = document.querySelector("footer.site-footer > .frame > .site-footer__top > a.site-footer__brand:first-child");
    assert.equal(brand.innerHTML, '<span aria-hidden="true">NYC <span>LUX</span> RIDE</span><span class="sr-only">NYC LUX RIDE, home</span>');
    assert.equal(brand.firstElementChild.innerHTML, document.querySelector(".site-header__brand .site-header__name").innerHTML);
    assert.doesNotMatch(html, /archivo|wordmark/i);
  });

  check(`${file}: every booking link in the chrome and every a.btn to /book reads Book a car`, () => {
    const off = [...document.querySelectorAll('header a[href="/book"], footer a[href="/book"], .actionbar a[href="/book"], a.btn[href="/book"]')]
      .map((a) => a.textContent.replace(/\s+/g, " ").trim())
      .filter((t) => t !== "Book a car");
    assert.deepEqual(off, []);
  });
}

for (const [name, map] of Object.entries(shared)) {
  check(`the ${name} is byte-identical on every page${name === "header" ? " apart from aria-current" : ""}`, () => {
    const variants = new Set(map.values());
    assert.equal(map.size, name === "slim footer" ? SLIM_FOOTER.length : name === "footer" ? FILES.length - SLIM_FOOTER.length : FILES.length, `${map.size} of ${FILES.length} pages parsed`);
    assert.equal(variants.size, 1, `${variants.size} variants`);
  });
}

if (failures) {
  console.error(`\n${failures} chrome assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll chrome consistency tests passed");
process.exit(0);
