import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const load = (f) => import(pathToFileURL(join(ROOT, "api", f)).href);
const { CLASSES, VEHICLES, HOURS, PASSENGERS, MAX_DOGS, MAX_BAGS, BAG_SIZES, LUGGAGE_FITS, BAG_INCHES, SEATS_BY_PASSENGERS, CHILD_SEAT_LIMITS, TIP_PERCENTS, TIP_DEFAULT, TIP_CUSTOM, CLASS_DEFAULT_VEHICLE } = await load("_rates.mjs");
const { HEADINGS, REASONS, ERROR_BLOCK, ERRORS, NOTES, POLICY, LABELS, SEATS, SPRINTER_NOTES, CHILD_LIMITS, TIP_SHARE, TIP_ASK, VIP_NOTE } = await load("_copy.mjs");
const OLD_BUSY = "Due to high demand, if no Sprinter is free, we send two SUVs.";
const { PLACE_LIST, TERMINALS, terminalOf, norm } = await load("_places.mjs");
const { COUNTRIES, MAIN_BY_DIAL, TRUNK } = await load("_phone.mjs");

const VANS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const HOSTS = ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const AREAS = ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "financial-district", "soho", "upper-east-side", "upper-west-side", "long-island-city"];
const SEARCH_HOSTS = ["services.html", "chauffeur-service-nyc.html", "limousine-service-nyc.html", "black-car-service-brooklyn.html", "car-service-with-car-seat-nyc.html", ...AREAS.map((a) => `locations/${a}.html`), "locations/westchester-airport.html", "locations/hoboken.html", "long-distance-car-service.html", "long-distance-car-service/nyc-to-philadelphia.html", ...["pet-friendly-car-service-nyc", "extra-luggage-car-service-nyc", "family-airport-transportation-nyc", "holiday-car-service-nyc", "hotel-car-service-nyc", "black-car-service-nyc", "sightseeing-car-service-nyc", "luxury-shopping-car-service-nyc", "vip-transportation-nyc", "cadillac-escalade-chauffeur-service-nyc", "conference-transportation-nyc", "travel-agency-car-service-nyc", "concert-sporting-event-transportation-nyc", "private-jet-car-service-nyc", "roadshow-transportation-nyc", "sprinter-van-service-nyc", "cruise-terminal-car-service-nyc", "wedding-car-service-nyc"].map((s) => `${s}.html`), ...["philadelphia-airport", "long-island-macarthur-airport", "stewart-airport", "morristown-airport", "republic-airport", "bradley-airport", "midtown-manhattan", "long-island", "hamptons", "westchester-county", "greenwich-ct", "stamford-ct", "new-jersey", "jersey-city", "weehawken-north-bergen", "secaucus", "newark-nj", "fort-lee", "edgewater", "englewood", "paramus", "alpine-tenafly", "short-hills-livingston", "morristown", "summit", "princeton", "hudson-county-nj", "bergen-county-nj", "essex-county-nj", "morris-county-nj", "passaic-county-nj", "union-county-nj", "middlesex-county-nj", "somerset-county-nj", "monmouth-county-nj", "ocean-county-nj", "mercer-county-nj", "hunterdon-county-nj", "sussex-county-nj", "warren-county-nj", "burlington-county-nj", "camden-county-nj", "gloucester-county-nj", "salem-county-nj", "cumberland-county-nj", "atlantic-county-nj", "cape-may-county-nj"].map((a) => `locations/${a}.html`), ...["nyc-to-boston", "nyc-to-washington-dc", "nyc-to-atlantic-city", "nyc-to-connecticut", "nyc-to-niagara-falls", "nyc-to-toronto", "nyc-to-montreal", "nyc-to-baltimore", "nyc-to-virginia"].map((r) => `long-distance-car-service/${r}.html`)];
const WIDGET = [...HOSTS, ...SEARCH_HOSTS];
const BANNER_PAGES = [...SEARCH_HOSTS, "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const AIRPORT_PAGES = { "locations/jfk-airport.html": ["John F. Kennedy (JFK)", "jfk"], "locations/laguardia-airport.html": ["LaGuardia (LGA)", "lga"], "locations/newark-airport.html": ["Newark Liberty (EWR)", "ewr"], "locations/teterboro-airport.html": ["Teterboro (TEB)", "teb"] };
const START = '<form id="book-form" class="bk" method="post" action="/api/book" data-step="search" aria-label="Book a car">';
const SEARCH_START = '<form id="book-form" class="bk bk--go" method="get" action="/book#from-search" data-step="search" aria-label="Book a car">';
const VIEW = '<button class="btn bk-js-only" id="bk-view" type="submit" name="action" value="options">View prices<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow"></use></svg></button>';
const SEARCH_VIEW = '<button class="btn" id="bk-view" type="submit" name="action" value="options">View prices<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow"></use></svg></button>';
const CUT_FROM = '<div class="bk-sum" id="bk-sum" data-show="side">';
const CUT_TO = '<input type="hidden" id="bk-nonce" name="nonce">';
const PH = "Airport, hotel or address";
const WA_DEFAULT = "https://wa.me/16467750556?text=Hi%20NYC%20LUX%20RIDE%2C%20I%27d%20like%20to%20book%20a%20ride.";
const DETAILS = ["rider", "name", "email", "phone", "phone_cc", "reach", "pname", "pphone", "pphone_cc", "sign", "notes"];
const FIELDS = ["trip_type", "from_text", "from_id", "from_ticket", "stop1_text", "stop1_id", "stop1_ticket", "stop2_text", "stop2_id", "stop2_ticket", "to_text", "to_id", "to_ticket", "return_from_text", "return_from_id", "return_from_ticket", "return_to_text", "return_to_id", "return_to_ticket", "date", "time", "flight", "return", "return_date", "return_time", "return_flight", "passengers", "child_seats", "infant_seats", "toddler_seats", "booster_seats", "dogs", "small_dogs", "large_dogs", "bags", "large_bags", "medium_bags", "small_bags", "hours", "class", "vehicle", "sprinter", "event", "meet", "tip", "tip_amount", "code", "action", "nonce", "nlr_hp", ...DETAILS];
const SHOW = ["one", "hour", "stop1", "stop2", "return", "from-airport", "from-airline", "from-priced", "ret-airport", "hour-suv", "options", "details", "side", "other", "meet", "from-term", "to-term"];
const ENDS = { from: "Pickup location", stop1: "Stop 1", stop2: "Stop 2", to: "Drop-off location" };
const NOJS = ["(one way)", "(return or one way)", "(leave blank to go back the same way)", "(by the hour)", " for airport pickups", " (airport pickups)", "(return trip)", " for the return trip", "(by the hour, Business SUV)", "(Luxury Sprinter)", "(Executive or Limo Sprinter by the hour)", "(airport pickups)", "(one way, optional)", "(if someone else is riding)", "(meet and greet)", "(custom amount)", "By email or WhatsApp. Put the pickup, drop-off, date, time and any child seats or pets in the message.", "If someone else is riding, your driver contacts them on the day of the ride."];
const STEP1_IDS = ["bk-search", "bk-mode", "bk-return", "bk-one", "bk-hour", "e-trip_type", "bk-adds", "bk-addstop", "bk-hours-f", "bk-hours", "bk-date-f", "bk-date-l", "bk-date", "bk-date-btn", "bk-cal", "bk-flight-f", "bk-flight", "bk-flight-status", "bk-time-f", "bk-time-l", "bk-time", "bk-time-btn", "bk-tm", "bk-time-h", "bk-ret-f", "bk-ret-top", "bk-ret-h", "bk-ret-sum", "bk-ret-line", "bk-ret-edit", "bk-rdate-f", "bk-rdate-l", "bk-rdate", "bk-rdate-btn", "bk-rtime-f", "bk-rtime", "bk-ret-ends", "bk-ret-rev", "bk-rflight-f", "bk-rflight", "bk-rflight-status", "bk-view", "bk-status", "bk-assure", "bk-stop1-h", "bk-stop2-h"];
const END_IDS = Object.keys(ENDS).flatMap((e) => ["-f", "", "-id", "-ticket", "-area", "-x", "-pop", "-list"].map((s) => `bk-${e}${s}`)).concat(["bk-stop1-rm", "bk-stop2-rm"]);
const RETURN_ENDS = { rfrom: ["return_from", "Return pickup"], rto: ["return_to", "Return drop-off"] };
const RETURN_IDS = Object.keys(RETURN_ENDS).flatMap((e) => ["-f", "", "-id", "-ticket", "-area", "-x", "-pop", "-list"].map((s) => `bk-${e}${s}`).concat(`e-${e}-zip`));
const CARD_CLASSES = Object.keys(CLASSES).filter((c) => c !== "sprinter");
const STEP2_IDS = ["bk-opts", "bk-sum", "bk-edit", "bk-opt-h", "bk-wait", "bk-map", "bk-drive", "bk-pax-f", "bk-pax", "bk-pax-h", "bk-party", "bk-xr-bags", "bk-xr-bags-b", "bk-xr-bags-d", "bk-xr-bags-v", "bk-xr-bags-h", "bk-xr-kids", "bk-xr-kids-b", "bk-xr-kids-d", "bk-xr-kids-v", "bk-xr-kids-h", "bk-xr-pets", "bk-xr-pets-b", "bk-xr-pets-d", "bk-xr-pets-v", "bk-xr-pets-h", "bk-bags", "bk-bags-large", "bk-bags-medium", "bk-bags-small", "bk-bags-h", "e-bags", "bk-bagfit", "bk-cards", ...CARD_CLASSES.flatMap((c) => [`bk-c-${c}`, `bk-p-${c}`]), ...VANS.flatMap((v) => ["c", "p", "n", "m", "s", "b"].map((x) => `bk-${x}-${v}`)), ...CARD_CLASSES.flatMap((c) => [`bk-n-${c}`, `bk-m-${c}`, `bk-s-${c}`]), "bk-coach-mini", "bk-n-coach-mini", "bk-m-coach-mini", "bk-coach-mini-mail", "bk-coach-mini-wa", "bk-coach-standard", "bk-n-coach-standard", "bk-m-coach-standard", "bk-coach-standard-mail", "bk-coach-standard-wa", "bk-coach-large", "bk-n-coach-large", "bk-m-coach-large", "bk-coach-large-mail", "bk-coach-large-wa", "bk-qline", "bk-arrive", "bk-vehicle-f", "bk-vehicle", "bk-sprinter-f", "bk-sprinter", "bk-kids", "bk-kids-p", "bk-k-toddler", "bk-k-infant", "bk-k-booster", "bk-kids-h", "bk-kids-n", "e-child_seats", "bk-pets", "bk-pets-p", "bk-d-small", "bk-d-large", "bk-pets-h", "bk-pets-n", "e-dogs", "bk-meet-f", "bk-meet-no", "bk-meet", "bk-meet-p", "bk-meet-h", "bk-tip-f", "bk-tip-opts", "bk-tip-amt-f", "bk-tip-amt", "bk-tip-amt-h", "e-tip-amt", "bk-tip-h", "bk-code", "bk-code-add", "bk-code-in", "bk-code-t", "bk-code-go", "bk-code-m", "bk-code-x", "e-code", "bk-result", "price", "price-h", "price-lines", "price-total", "price-save", "price-chg", "price-notes", "bk-act", "bk-tot", "bk-tot-l", "bk-tot-v", "quote", "bk-qnotes-f", "bk-qnotes", "bk-qnotes-h", "q-body", "q-wa", "q-mail", "q-fix", "q-retry", "q-sent", "bk-route", "bk-route-n", "bk-policy", "bk-go", "bk-nopay", "bk-terms", "bk-submit", "e-form", "bk-hp", "bk-nonce", "bk-places", "bk-more", "bk-incl-h", "bk-incl", "bk-pills", ...Object.keys(CLASSES).map((c) => `bk-pp-${c}`), "bk-side", "bk-choice", "bk-consent", "bk-next", "bk-bar", "bk-bar-name", "bk-bar-total", "bk-bar-q", "bk-bar-go", "bk-bar-mail"];
const STEP3_IDS = ["bk-det", "bk-back", "bk-det-h", "bk-who", "bk-r-other", "e-rider", "bk-name-f", "bk-name", "e-name", "bk-email-f", "bk-email", "e-email", "bk-phone-f", "bk-phone-cc", "bk-phone-face", "bk-phone", "bk-phone-h", "e-phone", "bk-reach", "bk-reach-opts", "bk-reach-phone", "bk-reach-wa", "e-reach", "bk-pname-f", "bk-pname", "e-pname", "bk-pphone-f", "bk-pphone-cc", "bk-pphone-face", "bk-pphone", "e-pphone", "bk-dflight-f", "bk-dflight", "bk-from-term-f", "bk-from-term", "bk-to-term-f", "bk-to-term", "bk-sign-f", "bk-sign", "bk-sign-h", "bk-notes-f", "bk-notes", "bk-notes-h", "bk-check", "bk-check-h", "bk-check-edit", "bk-check-route", "bk-check-rows", "bk-errs", "bk-email-s", "bk-phone-s", "bk-pphone-s", "bk-signcard", "bk-signname", "bk-notes-add", "bk-tipd", "bk-tipd-h", "bk-tipd-p", "bk-tip", "bk-t-0", "bk-t-25", "bk-t-20", "bk-t-15", "bk-t-10", "bk-t-custom", "bk-tipamt-f", "bk-tipamt", "bk-tipamt-h", "e-tip_amount", "e-tip", "bk-tipd-s", "bk-tipd-t", "bk-tipd-n", "bk-tipd-go", "bk-tipd-x"];
const OWNER_TIPS = [25, 20, 15, 10];
const REMOVED_IDS = ["bk-addret", "bk-ret-c", "bk-ret", "bk-rmret", "bk-sret", "bk-tc-10", "bk-tc-15", "bk-tc-20", "bk-tc-25", "bk-c-sprinter", "bk-p-sprinter", "bk-n-sprinter", "bk-m-sprinter", "bk-s-sprinter", "bk-b-sprinter", "bk-event-f", "bk-event", "e-event", "e-sprinter", "bk-help", "bk-wa", "bk-helpline", "bk-hl-wa", "bk-hl-h", "bk-noflight", "bk-addflight", "bk-from-address", "bk-to-address", "e-from_address", "e-to_address", "bk-class", "bk-estimate", "q-switch", "q-switch-fare", "q-class-airport", "q-first-lga", "q-call", "bk-bar-wa", "bk-bar-tel", "bk-msg", "bk-steps", "bk-r-me", "bk-email-h", "bk-notes-add-h", "bk-under", "bk-next3", "bk-meet-t57"];
const ICON = (id) => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#${id}"></use></svg>`;
const MEET = ['<fieldset class="bk-meet" id="bk-meet-f" data-show="from-priced">', '<legend>Where we meet<span class="bk-nojs"> (airport pickups)</span></legend>', '<label class="bk-mrow" for="bk-meet"><input type="radio" id="bk-meet" name="meet" value="1"><span class="bk-mrow__t">Inside pickup</span><span class="bk-mrow__p" id="bk-meet-p"></span><span class="bk-mrow__s" id="bk-meet-h">Meet and greet. <span class="bk-mrow__m" id="bk-meet-bc">Your driver waits inside near baggage claim with a name sign. </span>Airport parking is charged after the ride.</span></label>', '<label class="bk-mrow" for="bk-meet-no"><input type="radio" id="bk-meet-no" name="meet" value="" checked><span class="bk-mrow__t">Curbside pickup</span><span class="bk-mrow__p">Included</span><span class="bk-mrow__s bk-mrow__m" id="bk-meet-cb">Your driver confirms the exact spot by phone or WhatsApp once you have your bags.</span></label>', "</fieldset>"].join("\n");
const INCL = `<ul class="incl" id="bk-incl" role="list" aria-labelledby="bk-incl-h"><li data-show="from-airline">${ICON("i-plane-arrive")}<span>Free waiting</span> <small>after you land</small></li><li>${ICON("i-clock")}<span>15 minutes of free waiting</span> <small>at other pickups</small></li><li data-show="from-airline">${ICON("i-shield")}<span>Live flight tracking</span></li><li>${ICON("i-wifi")}<span>Free Wi-Fi</span> <small>in every class</small></li><li>${ICON("i-phone")}<span>We answer</span> <small>24 hours a&nbsp;day, every day</small></li></ul>`;
const INCL_FACTS = ["Free waiting after you land", "15 minutes of free waiting at other pickups", "Live flight tracking", "Free Wi-Fi in every class", "We answer 24 hours a day, every day"];
const PILLS = '<div class="bk-pills bk-js-only" id="bk-pills" aria-hidden="true"><button class="bk-pill" type="button" tabindex="-1" data-c="suv"><span>Business SUV</span><span id="bk-pp-suv"></span></button><button class="bk-pill" type="button" tabindex="-1" data-c="premium"><span>Business Premium SUV</span><span id="bk-pp-premium"></span></button><button class="bk-pill" type="button" tabindex="-1" data-c="vip"><span>VIP First Class SUV</span><span id="bk-pp-vip"></span></button><button class="bk-pill" type="button" tabindex="-1" data-c="first"><span>First Class</span><span id="bk-pp-first"></span></button><button class="bk-pill" type="button" tabindex="-1" data-c="sedan"><span>Executive Sedan</span><span id="bk-pp-sedan"></span></button><button class="bk-pill" type="button" tabindex="-1" data-c="electric"><span>Electric Class</span><span id="bk-pp-electric"></span></button><button class="bk-pill" type="button" tabindex="-1" data-c="sprinter"><span>Luxury Sprinter</span><span id="bk-pp-sprinter"></span></button></div>';
const BAR = `<div class="bk-bar bk-js-only" id="bk-bar" data-show="side"><button class="bk-bar__sum" id="bk-bar-sum" type="button" aria-haspopup="dialog" aria-describedby="price-h price-total"><span id="bk-bar-name"></span>${ICON("i-chevron")}<span id="bk-bar-total"></span></button><p class="bk-bar__q" id="bk-bar-q"></p><button class="btn" id="bk-bar-go" type="button" aria-describedby="bk-nopay">Continue</button><a class="btn" id="bk-bar-mail" href="mailto:info@nycluxride.com">Email us</a><button class="btn" id="bk-bar-fix" type="button"></button></div>`;
const EXT = `${ICON("i-external")}<span class="sr-only"> (opens in a new tab)</span>`;
const CONSENT = `<p class="bk-consent" id="bk-consent" data-show="details">${ICON("i-lock")}You pay on Stripe and accept the <a href="/terms-of-service#payments" target="_blank" rel="noopener">terms of service${EXT}</a> and the <a href="/rates#policies" target="_blank" rel="noopener">cancellation, no-show and waiting <span class="nowrap">terms${ICON("i-external")}</span><span class="sr-only"> (opens in a new tab)</span></a>.</p>`;
const ASSURE = `<ul class="assure-row" id="bk-assure" role="list"><li>${ICON("i-check")}Airport prices include tolls, airport fees and the service fee</li><li>${ICON("i-clock")}Free waiting after you land</li><li>${ICON("i-check")}Free cancellation up to 24 hours before pickup</li><li>${ICON("i-phone")}We answer 24 hours a day, every day</li></ul>`;
const ASSURE_PRIVATE = ASSURE.replace("Free waiting after you land", "Free waiting after airline landings");
const PRIVATE_PAGES = ["locations/teterboro-airport.html", "private-jet-car-service-nyc.html", "locations/morristown-airport.html", "locations/republic-airport.html", "locations/westchester-airport.html"];
const MONITOR = "Set the pickup time to your scheduled landing time. We track your flight.";
const MONITOR_TEB = "For a private flight, add the details as a note in the Details step.";
const P1_TERMS = POLICY.cancelShort;
const VAN_PHOTOS = { "sprinter-luxury-jet": ["sprinter-luxury-jet-street-card", "The black Jet Sprinter with its side door open"], "sprinter-limo-10": ["sprinter-limo-card", "Black Mercedes-Benz Sprinter van in a white studio"], "sprinter-presidential": ["sprinter-presidential-night-card", "The black Presidential Sprinter at night with its steps lit"], "sprinter-executive": ["sprinter-executive-sunset-card", "The black Executive Luxury Sprinter at sunset"], "sprinter-limo": ["sprinter-limo-black-front-card", "The black 14 passenger Limo Sprinter seen from the front"], "sprinter-white-limo": ["sprinter-white-limo-castle-card", "The White Limo Sprinter with its side door open"] };
const MODELS = { suv: "Chevrolet Suburban or similar", premium: "Cadillac Escalade ESV", vip: "2026 or 2027 Cadillac Escalade ESV", first: "Mercedes-Benz S-Class or BMW 7 Series", sedan: "Mercedes-Benz E-Class or similar", electric: "Cadillac Lyriq or similar", sprinter: "Five kinds of Sprinter" };

const nt = (s) => s.replace(/\s+/g, " ").trim();
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const region = (html) => {
  const a = html.indexOf('<form id="book-form"');
  return a < 0 ? "" : html.slice(a, html.indexOf("</form>", a) + 7);
};
const unprivate = (f, part) => (PRIVATE_PAGES.includes(f) ? part.replace(ASSURE_PRIVATE, ASSURE) : part);
const revert = (f, part) => {
  part = unprivate(f, part);
  if (f === "locations/teterboro-airport.html") part = part.replace(`aria-live="polite">${MONITOR_TEB}</p>`, `aria-live="polite">${MONITOR}</p>`);
  if (!AIRPORT_PAGES[f]) return part;
  const [label, id] = AIRPORT_PAGES[f];
  return part
    .replace(`enterkeyhint="next" required value="${label}">`, `enterkeyhint="next" required>`)
    .replace(`id="bk-from-id" name="from_id" value="${id}"`, 'id="bk-from-id" name="from_id" value=""')
    .replace('class="field bk-flight is-shown" id="bk-flight-f"', 'class="field bk-flight" id="bk-flight-f"')
    .replace('class="bk-meet is-shown" id="bk-meet-f"', 'class="bk-meet" id="bk-meet-f"');
};
const HOURLY = [
  ['<input type="radio" id="bk-return" name="trip_type" value="return">', '<input type="radio" id="bk-return" name="trip_type" value="return" checked>'],
  ['<input type="radio" id="bk-hour" name="trip_type" value="hour" checked>', '<input type="radio" id="bk-hour" name="trip_type" value="hour">'],
  ['class="field bk-place" id="bk-to-f"', 'class="field bk-place is-shown" id="bk-to-f"'],
  ['class="bk-adds bk-js-only" id="bk-adds"', 'class="bk-adds bk-js-only is-shown" id="bk-adds"'],
  ['class="field is-shown" id="bk-hours-f"', 'class="field" id="bk-hours-f"'],
];
const HOURLY_HOSTS = ["chauffeur-service-nyc.html", "limousine-service-nyc.html", "roadshow-transportation-nyc.html", "wedding-car-service-nyc.html", "holiday-car-service-nyc.html", "sightseeing-car-service-nyc.html", "luxury-shopping-car-service-nyc.html"];
const revertSearch = (f, part) => (HOURLY_HOSTS.includes(f) ? HOURLY.reduce((t, [a, b]) => (t.split(a).length === 2 ? t.replace(a, b) : t + "\nmissing " + a), unprivate(f, part)) : unprivate(f, part));
const derive = (full) => {
  const t = full.replace(START, SEARCH_START).replace(VIEW, SEARCH_VIEW);
  return t.slice(0, t.indexOf(CUT_FROM)) + t.slice(t.indexOf(CUT_TO) + CUT_TO.length);
};
function pages(dir = ROOT) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".git", "test", "scripts", "assets", "fleet"].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...pages(full));
    else if (name.endsWith(".html")) out.push(relative(ROOT, full));
  }
  return out.sort();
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

const all = pages();
check("exactly one form#book-form on the 61 widget pages and on no other page, and no old trip form anywhere", () => {
  const withForm = all.filter((f) => read(f).includes('id="book-form"'));
  assert.deepEqual(withForm, [...WIDGET].sort());
  for (const f of WIDGET) assert.equal(read(f).split('<form id="book-form"').length - 1, 1, f);
  assert.deepEqual(all.filter((f) => /<form[^>]*class="trip"|(?<!bk-)trip__/.test(read(f))), []);
});

const parts = Object.fromEntries(WIDGET.map((f) => [f, region(read(f))]));
check("the start tags are exact and carry no novalidate", () => {
  for (const f of HOSTS) assert.ok(parts[f].startsWith(START), f);
  for (const f of SEARCH_HOSTS) assert.ok(parts[f].startsWith(SEARCH_START), f);
  for (const f of WIDGET) assert.doesNotMatch(parts[f], /novalidate/i, f);
  const lux = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^lux\.[A-Za-z0-9_-]+\.js$/.test(n))}`);
  assert.equal(lux.split('bf&&bf.method=="post"&&($("bk-view").formNoValidate=!0);').length, 2, "while scripts run, lux.js lets View prices on the six full forms skip the checks, so a hidden tip choice never holds its post, and without JavaScript Enter in a field is still checked");
});

check("the five FULL copies are byte identical after reverting the allowed airport page differences", () => {
  for (const f of HOSTS) assert.equal(revert(f, parts[f]), parts["book.html"], f);
  for (const [f, [label, id]] of Object.entries(AIRPORT_PAGES)) {
    assert.ok(parts[f].includes(`enterkeyhint="next" required value="${label}">`), `${f} pickup value`);
    assert.ok(parts[f].includes(`id="bk-from-id" name="from_id" value="${id}"`), `${f} from_id`);
    assert.ok(parts[f].includes('class="bk-meet is-shown" id="bk-meet-f"'), `${f} meet`);
  }
  assert.doesNotMatch(parts["book.html"], /id="bk-from"[^>]* value=/);
});

check("each coach quote link on the six full forms names its coach for screen readers, as on the Sprinters page, so a links list tells the six apart", () => {
  const want = [["mini", "the mini coach"], ["standard", "the standard coach bus"], ["large", "the large coach bus"]].flatMap(([k, n]) => [[`bk-coach-${k}-mail`, `Email us about ${n}`], [`bk-coach-${k}-wa`, `WhatsApp us about ${n}`]]);
  for (const f of HOSTS) {
    const page = new JSDOM(parts[f]).window.document;
    assert.deepEqual([...page.querySelectorAll(".bk-coach a")].map((a) => [a.id, nt(a.textContent), nt([...a.childNodes].filter((n) => !n.classList?.contains("sr-only")).map((n) => n.textContent).join(""))]), want.map(([id, name]) => [id, name, name.split(" about ")[0]]), f);
    assert.equal(new Set([...page.querySelectorAll(".bk-coach a")].map((a) => nt(a.textContent))).size, 6, f);
  }
});

check("the six full forms open on the owner's defaults, no tip chosen and Curbside pickup, with the six tip choices in the owner's order No tip, 25%, 20%, 15%, 10% and Custom amount, each required, and Inside pickup above Curbside pickup", () => {
  assert.equal(HOSTS.length, 6);
  for (const f of HOSTS) {
    const p = parts[f];
    assert.deepEqual([...p.matchAll(/<input type="radio" id="bk-t-([^"]+)" name="tip" value="([^"]+)"([^>]*)>/g)].map((m) => [m[1], m[2], m[3]]), ["0", ...OWNER_TIPS.map(String), "custom"].map((v) => [v, v, ' required autocomplete="off"']), `${f} tip`);
    assert.doesNotMatch(p, /name="tip"[^>]*checked/, `${f} no tip chosen`);
    assert.equal(p.split('id="bk-meet-no" name="meet" value="" checked>').length - 1, 1, `${f} curbside`);
    assert.equal(p.split('id="bk-meet" name="meet" value="1">').length - 1, 1, `${f} inside`);
    assert.ok(p.indexOf('id="bk-meet"') < p.indexOf('id="bk-meet-no"'), `${f} order`);
    assert.doesNotMatch(p, /name="meet" value="1" checked/, f);
  }
});

check("the 15 SEARCH copies equal the markup derived from book.html, after reverting the hourly start of chauffeur-service-nyc.html", () => {
  const want = derive(parts["book.html"]);
  assert.ok(!want.includes('id="bk-sum"') && !want.includes('id="bk-nonce"') && !want.includes("bk-hp") && want.includes('<datalist id="bk-places">') && want.includes('id="bk-assure"') && !want.includes('id="bk-help"'));
  for (const f of SEARCH_HOSTS) assert.equal(revertSearch(f, parts[f]), want, f);
  assert.ok(HOURLY_HOSTS.every((f) => parts[f] !== want && parts[f].includes('<input type="radio" id="bk-hour" name="trip_type" value="hour" checked>')) && parts["services.html"] === want);
});

check("the homepage hero shows the owner's four promises right under the service line and right above the booking card, Instant booking and Upfront fixed pricing. No surprises., each with a gold icon and one short line, then Tips optional, 100% to your chauffeur and Extra luggage welcome, each in its bold label alone, and no other page carries them", () => {
  const doc = new JSDOM(read("index.html")).window.document;
  const list = doc.querySelector("section.hero > ul.hero__promise[role=list]");
  assert.ok(list && list.previousElementSibling.matches("ul.hero__tags--svc") && list.nextElementSibling.matches("div.hero__book") && list.nextElementSibling.firstElementChild === doc.getElementById("book-form"));
  assert.deepEqual([...list.children].map((li) => [li.querySelector("use").getAttribute("href"), li.querySelector("b").textContent, li.querySelector("p > span")?.textContent ?? null, li.textContent]), [
    ["#i-check", "Instant booking", "Pay online and get your booking reference right away.", "Instant booking Pay online and get your booking reference right away."],
    ["#i-shield", "Upfront fixed pricing. No surprises.", "Compare car prices before you book.", "Upfront fixed pricing. No surprises. Compare car prices before you book."],
    ["#i-check", "Tips optional, 100% to your chauffeur", null, "Tips optional, 100% to your chauffeur"],
    ["#i-check", "Extra luggage welcome", null, "Extra luggage welcome"],
  ]);
  assert.ok(!/[\u2013\u2014;]/.test(list.textContent));
  for (const f of HOSTS.filter((h) => h !== "index.html")) assert.ok(!read(f).includes("hero__promise"), f);
});

check("index.html keeps the component directly inside the hero slot right after the four homepage promises, the 18 banner pages inside div.banner__book", () => {
  const slot = (f, open) => {
    const html = read(f), a = html.indexOf('<form id="book-form"');
    assert.ok(html.slice(0, a).endsWith(`${open}\n`), `${f}: wrapper start tag on the line before the form`);
    assert.ok(html.slice(a + parts[f].length).startsWith("\n</div>\n"), `${f}: wrapper end tag on the line after the form`);
  };
  const promise = read("index.html").match(/\n(<ul class="hero__promise" role="list">.*<\/ul>)\n<div class="hero__book">\n<form id="book-form"/);
  assert.ok(promise && promise[1].split("<li>").length === 5, "index.html: the four homepage promises, then the hero slot with the form");
  slot("index.html", '<div class="hero__book">');
  for (const f of BANNER_PAGES) slot(f, '<div class="banner__book">');
});

const doc = new JSDOM(read("book.html")).window.document;
const $ = (id) => doc.getElementById(id);
const form = $("book-form");
check("every id of the contract is present, the removed ids are gone, the notes sit outside the form", () => {
  assert.deepEqual([...STEP1_IDS, ...END_IDS, ...RETURN_IDS, ...STEP2_IDS, ...STEP3_IDS].filter((id) => !$(id)), []);
  assert.deepEqual(REMOVED_IDS.filter((id) => $(id)), []);
  for (const id of ["resume", "restored", "retnote"]) assert.ok($(id) && !form.contains($(id)) && $(id).matches("div.notice.bk-note[role=status]"), id);
  assert.ok($("from-search") && !form.contains($("from-search")) && $("from-search").matches("p.bk-note"));
  assert.equal(nt($("resume").textContent), "Payment not completed. Nothing was charged. Your details are still here. Book and pay online when you're ready.Book and pay online");
  assert.equal(nt($("from-search").textContent), "JavaScript is off in your browser, and your trip didn't carry over. Please enter it again below.");
});

check("document order of the form, step 1 with the passengers and luggage card, step 2 with Your trip on top, the information blocks and the summary card with the route map first in it, above the price, then the three ways to finish and the policy line", () => {
  const ids = (el) => [...el.children].map((e) => e.id || e.className);
  assert.deepEqual(ids(form), ["bk-search", "bk-assure", "bk-sum", "bk-edit", "bk-opts", "bk-det", "bk-act", "bk-side", "bk-drive", "bk-more", "bk-hp", "bk-nonce", "bk-places"]);
  assert.ok(!!($("bk-side").compareDocumentPosition($("bk-more")) & 4), "the information follows the total and the three ways to finish (owner changes 2 and 3)");
  assert.deepEqual(ids($("bk-search")), ["bk-mode", "e-trip_type", "bk-from-f", "bk-stop1-f", "bk-stop2-f", "bk-to-f", "bk-adds", "bk-hours-f", "bk-date-f", "bk-time-f", "bk-flight-f", "bk-ret-f", "bk-view", "bk-status"]);
  assert.deepEqual(ids($("bk-ret-f")), ["bk-ret-top", "bk-rdate-f", "bk-rtime-f", "bk-ret-ends", "bk-rflight-f"]);
  assert.deepEqual(ids($("bk-ret-top")), ["bk-ret-h", "bk-ret-sum"]);
  assert.deepEqual(ids($("bk-ret-ends")), ["bk-rfrom-f", "bk-rto-f", "bk-ret-rev"]);
  assert.deepEqual(ids($("bk-opts")), ["bk-opt-h", "bk-party", "bk-cards", "bk-sprinter-f", "bk-tip-f", "bk-meet-f", "bk-sign-f", "bk-pills", "bk-code"]);
  assert.deepEqual(ids($("bk-party")), ["bk-party__h", "bk-pax-f", "bk-pax-h", "bk-pax-x", "bk-xr-bags", "bk-xr-kids", "bk-xr-pets"]);
  for (const [k, f] of [["bags", "bk-bags"], ["kids", "bk-kids"], ["pets", "bk-pets"]]) {
    assert.deepEqual(ids($(`bk-xr-${k}`)), [`bk-xr-${k}-b`, `bk-xr-${k}-d`], k);
    assert.deepEqual(ids($(`bk-xr-${k}-d`)), [f, "bk-xr__f bk-js-only"], k);
    assert.equal($(`bk-xr-${k}-d`).querySelector(".bk-xr__f > .bk-xr__tot").getAttribute("aria-live"), "polite", `${k}: the open sheet speaks its total or request reason`);
  }
  for (const h of HOSTS) assert.equal((parts[h].match(/<p class="bk-xr__tot" aria-live="polite">/g) || []).length, 3, `${h}: every sheet speaks its total`);
  assert.deepEqual(ids($("bk-act")), ["bk-tot", "quote", "q-body"]);
  assert.deepEqual(ids($("bk-more")), ["bk-arrive", "bk-incl-h", "bk-incl"]);
  assert.deepEqual(ids($("bk-det")), ["bk-back", "bk-det-h", "bk-check", "bk-errs", "bk-who", "e-rider", "bk-pname-f", "bk-pphone-f", "bk-other-h", "bk-name-f", "bk-email-f", "bk-phone-f", "bk-reach", "e-reach", "bk-dflight-f", "bk-from-term-f", "bk-to-term-f", "bk-notes-add", "bk-notes-f", "bk-tipd"]);
  assert.deepEqual(ids($("bk-tipd")), ["bk-tipd-h", "bk-tipd-p", "e-tip", "bk-tip", "bk-tipamt-f", "bk-tipd-s", "bk-tipd-g", "bk-tipd-t", "bk-tipd-n", "bk-xr__f bk-tipd__go bk-js-only"]);
  const pay = $("bk-side").querySelector(":scope > .bk-pay");
  assert.deepEqual(ids($("bk-side")), ["bk-map", "bk-pay"]);
  assert.deepEqual(ids(pay), ["bk-wait", "bk-rev-h", "bk-choice", "bk-route", "bk-route-n", "bk-qline", "bk-result", "bk-go", "bk-policy", "bk-bar"]);
  assert.deepEqual(ids($("bk-result")), ["price"]);
  assert.deepEqual(ids($("bk-go")), ["bk-next", "bk-submit", "bk-fix", "bk-alt", "bk-nopay", "bk-consent", "bk-terms", "q-sent", "e-form"]);
  assert.deepEqual(ids($("bk-go").querySelector(".bk-alt")), ["q-mail", "q-wa"]);
  assert.deepEqual(ids($("quote")).slice(-4), ["q-error", "q-busy", "q-fix", "bk-qnotes-f"]);
  assert.deepEqual([$("bk-sum").dataset.show, $("bk-edit").dataset.show, $("bk-side").dataset.show, $("bk-det").dataset.show, $("bk-tip").dataset.show, $("bk-submit").dataset.show, $("bk-next").dataset.show, $("bk-bar").dataset.show, $("bk-policy").dataset.show, $("bk-nopay").dataset.show, $("bk-terms").dataset.show, $("bk-act").dataset.show, $("bk-more").dataset.show, $("bk-meet-f").dataset.show, $("bk-check").dataset.show], ["side", "side", "side", "details", undefined, "details", "options", "side", "options", "options", "details", "side", "options", "from-priced", "details"]);
  assert.deepEqual([...$("bk-incl").children].map((li) => li.dataset.show || ""), ["from-airline", "", "from-airline", "", ""], "free waiting after you land and live flight tracking show for airline pickups only, not Teterboro or an FBO");
  assert.equal($("bk-flight-f").dataset.show, "from-airport", "the flight field still shows for every airport pickup");
  assert.deepEqual([...$("bk-incl").children].map((li) => nt(li.textContent)), INCL_FACTS, "each tile still reads as the fact it stated as a list line");
  assert.deepEqual([...$("bk-incl").children].map((li) => [...li.children].map((c) => c.tagName.toLowerCase()).join(" ")), ["svg span small", "svg span small", "svg span", "svg span small", "svg span small"], "an icon, a caption and the small second line of the tile language");
  assert.doesNotMatch($("bk-incl").textContent, /seat/i, "child seats are charged per seat, so they are not in What is included");
  for (const f of WIDGET) assert.ok(parts[f].includes(' data-step="search" '), f);
});

check("every named control sends a request field of the contract, the flight mirror sends nothing", () => {
  const names = [...form.querySelectorAll("[name]")].map((c) => c.getAttribute("name"));
  assert.deepEqual([...new Set(names.filter((n) => !FIELDS.includes(n)))], []);
  assert.deepEqual(DETAILS.filter((n) => !names.includes(n)), []);
  assert.deepEqual([...new doc.defaultView.FormData(form).keys()].filter((k) => /seat/.test(k)), ["toddler_seats", "infant_seats", "booster_seats"], "the seat fieldset is named for its error and sends nothing itself");
  assert.deepEqual([...new doc.defaultView.FormData(form)].filter(([k]) => /dog/.test(k)), [["small_dogs", "0"], ["large_dogs", "0"]], "the pets fieldset is named for its error and sends nothing itself, and without javascript each size sends 0 unless chosen");
  assert.deepEqual([...new doc.defaultView.FormData(form)].filter(([k]) => /bag/.test(k)), [["large_bags", "0"], ["medium_bags", "0"], ["small_bags", "0"]], "the bags fieldset is named for its error and sends nothing itself, and without javascript each size sends 0 unless chosen");
  assert.deepEqual([...form.querySelectorAll("button[type=submit]")].map((b) => [b.id, b.name, b.value]), [["bk-view", "action", "options"], ["bk-submit", "action", "pay"]]);
  assert.equal($("bk-dflight").hasAttribute("name"), false);
});

check("each place box has its label, input, hidden fields, badge, clear button and listbox", () => {
  for (const [end, label] of Object.entries(ENDS)) {
    const box = $(`bk-${end}-f`), input = $(`bk-${end}`);
    assert.ok(box.matches(`div.field.bk-place[data-end="${end}"]`), end);
    assert.equal(nt(box.querySelector(`label[for="bk-${end}"]`).firstChild.textContent), label, end);
    assert.deepEqual(["type", "maxlength", "autocomplete", "list", "placeholder"].map((a) => input.getAttribute(a)), ["text", "200", null, "bk-places", PH], end);
    assert.equal(input.name, `${end}_text`);
    assert.equal(input.hasAttribute("required"), end === "from", end);
    for (const s of ["id", "ticket"]) assert.ok($(`bk-${end}-${s}`).matches(`input[type=hidden][name="${end}_${s}"][value=""]`), `${end} ${s}`);
    assert.ok($(`bk-${end}-area`).matches("span.bk-badge.bk-js-only:not([aria-hidden])") && $(`bk-${end}-area`).textContent === "");
    assert.ok($(`bk-${end}-x`).matches("button.bk-x[type=button][hidden]") && $(`bk-${end}-x`).querySelector('use[href="#i-close"]'));
    assert.equal(nt($(`bk-${end}-x`).querySelector(".sr-only").textContent), `Clear ${label}`);
    assert.ok($(`bk-${end}-pop`).matches("div.bk-pop[hidden]") && $(`bk-${end}-list`).parentElement === $(`bk-${end}-pop`));
    assert.equal($(`bk-${end}-list`).getAttribute("role"), "listbox");
    assert.equal($(`bk-${end}-list`).getAttribute("aria-label"), `${label} suggestions`);
    assert.deepEqual([box.lastElementChild.previousElementSibling.id, box.lastElementChild.id], [`e-${end}`, `e-${end}-zip`]);
    assert.ok($(`e-${end}-zip`).matches("p.bk-e.field__hint") && nt($(`e-${end}-zip`).textContent) === "Add the ZIP code after the name, like this: The New York EDITION, 10010.", end);
  }
  assert.equal($("bk-stop1-f").dataset.show, "stop1");
  assert.ok($("bk-stop2-f").matches('.bk-js-only[data-show="stop2"]'));
  assert.ok($("bk-to-f").matches('.is-shown[data-show="one"]'));
  assert.equal(nt($("bk-stop1-rm").textContent), "Remove stop 1");
  assert.equal(nt($("bk-stop2-rm").textContent), "Remove stop 2");
  for (const [end, [name, label]] of Object.entries(RETURN_ENDS)) {
    const box = $(`bk-${end}-f`), input = $(`bk-${end}`);
    assert.ok(box.matches(`div.field.bk-place[data-end="${end}"]`) && box.parentElement === $("bk-ret-ends"), end);
    assert.equal(nt(box.querySelector(`label[for="bk-${end}"]`).textContent), `${label} (leave blank to go back the same way)`, end);
    assert.deepEqual(["type", "maxlength", "autocomplete", "list", "placeholder", "name"].map((a) => input.getAttribute(a)), ["text", "200", null, "bk-places", PH, `${name}_text`], end);
    assert.equal(input.hasAttribute("required"), false, end);
    for (const s of ["id", "ticket"]) assert.ok($(`bk-${end}-${s}`).matches(`input[type=hidden][name="${name}_${s}"][value=""]`), `${end} ${s}`);
    assert.ok($(`bk-${end}-area`).matches("span.bk-badge.bk-js-only:not([aria-hidden])") && $(`bk-${end}-area`).textContent === "");
    assert.ok($(`bk-${end}-x`).matches("button.bk-x[type=button][hidden]") && $(`bk-${end}-x`).querySelector('use[href="#i-close"]'));
    assert.equal(nt($(`bk-${end}-x`).querySelector(".sr-only").textContent), `Clear ${label}`);
    assert.ok($(`bk-${end}-pop`).matches("div.bk-pop[hidden]") && $(`bk-${end}-list`).parentElement === $(`bk-${end}-pop`));
    assert.deepEqual([$(`bk-${end}-list`).getAttribute("role"), $(`bk-${end}-list`).getAttribute("aria-label")], ["listbox", `${label} suggestions`]);
    assert.equal(box.lastElementChild.id, `e-${end}-zip`);
    assert.ok($(`e-${end}-zip`).matches("p.bk-e.field__hint") && nt($(`e-${end}-zip`).textContent) === "Add the ZIP code after the name, like this: The New York EDITION, 10010.", end);
  }
  assert.ok($("bk-ret-rev").matches("button.bk-link.bk-js-only[type=button]") && nt($("bk-ret-rev").textContent) === "Same route back");
  for (const id of ["bk-stop1-rm", "bk-stop2-rm"]) assert.ok($(id).firstElementChild.matches('svg.icon[aria-hidden="true"]') && $(id).querySelector('use[href="#i-close"]'), id);
});

check("labels, qualifiers and texts of step 1 are exact", () => {
  const label = (id) => nt(form.querySelector(`label[for="${id}"]`).textContent);
  assert.deepEqual(["bk-stop1", "bk-to", "bk-hours", "bk-date", "bk-flight", "bk-time", "bk-rdate", "bk-rtime", "bk-rfrom", "bk-rto", "bk-rflight"].map(label), ["Stop 1 (one way, optional)", "Drop-off location (return or one way)", "Duration (by the hour)", "Date", "Flight number (optional) for airport pickups", "Pickup time", "Return date (return trip)", "Return pickup time (return trip)", "Return pickup (leave blank to go back the same way)", "Return drop-off (leave blank to go back the same way)", "Return flight number (optional) for the return trip"]);
  assert.equal($("bk-flight").labels[0].innerHTML, 'Flight number <span class="bk-opt">(optional)</span><span class="bk-nojs"> for airport pickups</span>');
  assert.equal($("bk-rflight").labels[0].innerHTML, 'Return flight number <span class="bk-opt">(optional)</span><span class="bk-nojs"> for the return trip</span>');
  assert.deepEqual([...form.querySelectorAll(".bk-nojs")].filter((e) => e.tagName === "SPAN").map((e) => e.textContent).filter((t) => !NOJS.includes(t.replace(/^ \(/, "(").replace(/^\((.*)\)$/, "($1)")) && !NOJS.includes(t)), []);
  assert.deepEqual([...$("bk-mode").querySelectorAll("input")].map((i) => [i.id, i.value, nt(i.parentElement.textContent)]), [["bk-return", "return", "Return"], ["bk-one", "one", "One way"], ["bk-hour", "hour", "By the hour"]]);
  assert.ok($("bk-return").checked && !$("bk-one").checked && !$("bk-hour").checked);
  assert.equal(nt($("bk-mode").querySelector("legend.sr-only").textContent), "Trip type");
  assert.equal($("e-trip_type").previousElementSibling, $("bk-mode"));
  assert.deepEqual([...$("bk-adds").children].map((b) => [b.id, nt(b.textContent)]), [["bk-addstop", "Add stop"]]);
  assert.ok($("bk-addstop").querySelector('use[href="#i-plus"]'));
  assert.ok($("bk-ret-f").matches('div.bk-ret[data-show="return"][role="group"][aria-labelledby="bk-ret-h"]') && $("bk-ret-h").matches("p.bk-ret__h") && nt($("bk-ret-h").textContent) === "Return ride");
  assert.ok($("bk-ret-sum").matches("p.bk-note.bk-js-only") && $("bk-ret-line").textContent === "" && $("bk-ret-line").nextElementSibling === $("bk-ret-edit"));
  assert.deepEqual(["type", "aria-expanded", "aria-controls"].map((a) => $("bk-ret-edit").getAttribute(a)).concat(nt($("bk-ret-edit").textContent), nt($("bk-ret-edit").querySelector(".sr-only").textContent)), ["button", "false", "bk-ret-ends", "Change the return pickup and drop-off", "the return pickup and drop-off"]);
  assert.ok($("bk-ret-ends").matches("div.bk-ret__ends:not([hidden]):not([data-show])"));
  assert.ok($("bk-adds").matches('.bk-js-only.is-shown[data-show="one"]'));
  assert.equal($("bk-hours-f").dataset.show, "hour");
  assert.equal(nt($("bk-date-btn").textContent), "Select a date");
  assert.deepEqual(["type", "aria-haspopup", "aria-expanded", "aria-labelledby"].map((a) => $("bk-date-btn").getAttribute(a)), ["button", "dialog", "false", "bk-date-l bk-date-btn"]);
  assert.deepEqual(["type", "aria-haspopup", "aria-expanded", "aria-labelledby"].map((a) => $("bk-rdate-btn").getAttribute(a)), ["button", "dialog", "false", "bk-rdate-l bk-rdate-btn"]);
  assert.ok($("bk-date-btn").matches(".bk-pick.bk-js-only") && $("bk-date-btn").querySelector('use[href="#i-calendar"]'));
  assert.ok($("bk-cal").matches('div.bk-cal[role=dialog][aria-label="Choose a date"][hidden]'));
  assert.equal(nt($("bk-time-btn").textContent), "Select a time");
  for (const id of ["bk-time", "bk-rtime"]) {
    assert.deepEqual(["type", "aria-haspopup", "aria-labelledby", "aria-expanded"].map((a) => $(`${id}-btn`).getAttribute(a)), ["button", "dialog", `${id}-l ${id}-btn`, "false"], id);
    assert.ok($(`${id}-f`).matches("div.field.bk-time") && $(`${id}-l`).matches(`label[for="${id}"]`) && $(`${id}-btn`).matches("button.bk-pick.bk-js-only") && $(`${id}-btn`).querySelector('use[href="#i-clock"]') && $(`${id}-btn`).previousElementSibling === $(id) && $(id).matches("select"), id);
    assert.deepEqual([...$(id).options].map((o) => [o.value, o.textContent]).slice(0, 3).concat([...$(id).querySelectorAll("optgroup")].map((g) => [g.label, g.children.length])), [["", "Select a time"], ["00:00", "12:00 AM"], ["00:10", "12:10 AM"], ["Night", 36], ["Morning", 36], ["Afternoon", 36], ["Evening", 36]], id);
  }
  assert.ok($("bk-tm").matches('div.bk-pop.bk-tm[role=dialog][aria-label="Choose a time"][hidden]') && $("bk-tm").previousElementSibling === $("bk-time-btn") && $("bk-tm").innerHTML === "", "one empty time popover, filled by the script");
  assert.ok($("bk-time").matches("select[name=time][required]") && !$("bk-rtime").required);
  assert.ok($("bk-date").matches("input[type=date][name=date][required]") && $("bk-rdate").matches("input[type=date][name=return_date]"));
  assert.equal($("bk-flight-f").dataset.show, "from-airport");
  assert.equal($("bk-rflight-f").dataset.show, "ret-airport");
  for (const id of ["bk-flight", "bk-rflight", "bk-dflight"]) assert.deepEqual(["type", "maxlength", "autocomplete", "autocapitalize", "spellcheck", "placeholder", "enterkeyhint"].map((a) => $(id).getAttribute(a)), ["text", "20", null, "characters", "false", "For example DL 1234", "next"], id);
  for (const id of ["bk-flight-status", "bk-rflight-status"]) assert.ok($(id).matches('p.bk-fl[aria-live="polite"]'), id);
  assert.deepEqual([nt($("bk-flight-status").textContent), $("bk-rflight-status").textContent], [MONITOR, ""]);
  for (const e of Object.keys(ENDS)) assert.deepEqual(["spellcheck", "autocorrect", "enterkeyhint"].map((a) => $(`bk-${e}`).getAttribute(a)), ["false", "off", "next"], e);
  assert.ok($("bk-time-h").matches("p.field__hint.bk-js-only[hidden]") && $("bk-time-h").previousElementSibling === $("bk-tm") && $("bk-time-h").nextElementSibling === $("e-time") && $("bk-time-h").textContent === "");
  for (const n of [1, 2]) assert.ok($(`bk-stop${n}-rm`).matches("button.bk-rm.bk-js-only[type=button]") && $(`bk-stop${n}-rm`).previousElementSibling === $(`bk-stop${n}`) && $(`bk-stop${n}-h`).matches("p.field__hint[hidden]") && $(`bk-stop${n}-h`).previousElementSibling === $(`bk-stop${n}-pop`), `stop ${n}`);
  assert.ok(!$("bk-ret-c") && !$("bk-ret") && !form.querySelector('input[type=checkbox][name=return]'), "the Return tab sends the return, so the old checkbox is gone");
  assert.ok($("bk-ret-f").matches('div.bk-ret[data-show="return"]') && $("bk-ret-sum").matches("p.bk-note"));
  assert.equal($("bk-rmret"), null);
  assert.ok($("bk-view").matches("button.btn.bk-js-only[type=submit]") && nt($("bk-view").textContent) === "View prices");
  assert.ok($("bk-status").matches('p.bk-status.sr-only[role="status"]'));
  assert.ok(parts["book.html"].includes(`${VIEW}\n<p class="bk-status sr-only" id="bk-status" role="status"></p>`));
  assert.equal($("bk-assure").outerHTML, ASSURE);
  assert.equal($("bk-assure").previousElementSibling, $("bk-search"));
});

check("the five private aviation pages scope free waiting to airline landings, Teterboro asks for private flight details as a note, and no other form changes", () => {
  for (const f of WIDGET) {
    const d = new JSDOM(read(f)).window.document;
    assert.equal(d.getElementById("bk-assure").outerHTML, PRIVATE_PAGES.includes(f) ? ASSURE_PRIVATE : ASSURE, f);
    assert.equal(nt(d.getElementById("bk-flight-status").textContent), f === "locations/teterboro-airport.html" ? MONITOR_TEB : MONITOR, f);
  }
  assert.ok(PRIVATE_PAGES.every((f) => WIDGET.includes(f)) && !ASSURE_PRIVATE.includes("after you land"));
});

check("the flow carries no help row, call button or call line: WhatsApp and email live only in the Coach bus card, the three ways to finish, the request bar and the form error (owner changes 1 and 3)", () => {
  for (const id of ["bk-help", "bk-wa", "bk-helpline", "bk-hl-wa", "q-call", "bk-bar-wa", "bk-bar-tel"]) assert.equal($(id), null, id);
  assert.doesNotMatch(parts["book.html"], /No US phone|Book on WhatsApp/);
  const where = (a) => (a.closest("#e-form") ? "e-form" : a.closest("#bk-go") ? "go" : a.closest("#bk-bar") ? "bar" : a.closest(".bk-coach") ? "coach" : "flow");
  assert.deepEqual([...form.querySelectorAll('a[href^="https://wa.me/"], a[href^="mailto:"], a[href^="tel:"]')].map((a) => (a.id || a.getAttribute("href")) + "@" + where(a)), ["bk-coach-mini-mail@coach", "bk-coach-mini-wa@coach", "bk-coach-standard-mail@coach", "bk-coach-standard-wa@coach", "bk-coach-large-mail@coach", "bk-coach-large-wa@coach", "q-mail@go", "q-wa@go", "mailto:info@nycluxride.com@e-form", "https://wa.me/16467750556@e-form", "bk-bar-mail@bar"]);
  for (const f of WIDGET) assert.doesNotMatch(parts[f], /tel:|Or call|>Call |775-0556|\bcall\b/i, f);
  for (const f of SEARCH_HOSTS) assert.doesNotMatch(parts[f], /wa\.me|mailto:/, f);
  for (const f of HOSTS) assert.equal(parts[f].match(/wa\.me|mailto:/g).length, 11, f);
  assert.ok(!$("bk-bar-mail").hidden && $("bk-bar").classList.contains("bk-js-only"), "the request bar's email button shows by the is-q class, the whole bar is script-only");
});


check("step 2: trip chips, Edit trip, heading, passengers, the request line, rows, vehicle, the total and the three ways to finish, then the arrival card and what is included, the pills and the bar, with the gratuity, Where we meet and the sign name after the cards of step 1", () => {
  assert.ok($("bk-opts").matches('section.bk-opts[data-show="options"][aria-labelledby="bk-opt-h"]'));
  assert.ok($("bk-sum").matches('div.bk-sum[data-show="side"]') && $("bk-sum").textContent === "");
  assert.equal($("bk-edit").outerHTML, '<button class="lnk-btn bk-js-only" id="bk-edit" type="button" data-show="side">Edit trip</button>', "Edit trip is a link button beside the trip line, no pill");
  assert.ok($("bk-opt-h").matches('h2[tabindex="-1"]') && $("bk-opt-h").innerHTML === '<span class="bk-stepno">Step 1 of 2</span><span class="bk-stepq">Send us the trip</span> Choose your vehicle', "the step count opens the heading");
  assert.ok($("bk-wait").matches('p.bk-wait[role="status"]') && $("bk-wait").textContent === "");
  assert.ok($("bk-map").matches("figure.bk-map[hidden]") && !$("bk-map").children.length);
  assert.ok($("bk-drive").matches("p.bk-drive[hidden]"));
  assert.equal(nt(form.querySelector('label[for="bk-pax"]').textContent), "Passengers");
  assert.ok($("bk-qline").matches("p.bk-qline[hidden]") && $("bk-qline").nextElementSibling === $("bk-result") && $("bk-qline").textContent === "");
  assert.ok($("bk-cards").matches("fieldset.bk-cards") && nt($("bk-cards").querySelector("legend").textContent) === "Vehicle class");
  assert.ok($("bk-vehicle-f").matches('[data-show="hour-suv"]') && nt(form.querySelector('label[for="bk-vehicle"]').textContent) === "Vehicle (by the hour, Business SUV)");
  assert.deepEqual([...$("bk-vehicle").options].map((o) => [o.value, o.textContent, o.selected]), Object.entries(VEHICLES).filter(([, v]) => v.cls === "suv").map(([k, v], i) => [k, v.model, i === 0]));
  assert.ok($("bk-sprinter-f").matches("div.field[hidden]:not(.bk-nojs,[data-show])") && $("bk-c-suv").parentNode.nextElementSibling === $("bk-vehicle-f") && $("bk-cards").nextElementSibling === $("bk-sprinter-f") && nt(form.querySelector('label[for="bk-sprinter"]').textContent) === "Vehicle (Luxury Sprinter)", "the Sprinter select is never shown: it only holds the Sprinter for pay.js, and the Sprinter cards show with and without JavaScript");
  assert.deepEqual([...$("bk-sprinter").options].map((o) => [o.value, o.textContent, o.selected, [...o.attributes].map((a) => a.name).sort().join(" ")]), Object.entries(VEHICLES).filter(([, v]) => v.cls === "sprinter").map(([k, v]) => [k, v.name, k === CLASS_DEFAULT_VEHICLE.sprinter, ["value", "data-suvs", ...(k === CLASS_DEFAULT_VEHICLE.sprinter ? ["selected"] : [])].sort().join(" ")]));
  assert.deepEqual([...$("bk-sprinter").options].map((o) => o.value), ["sprinter-luxury-jet", "sprinter-limo-10", "sprinter-presidential", "sprinter-executive", "sprinter-limo", "sprinter-white-limo"]);
  assert.ok($("bk-sprinter-f").nextElementSibling === $("bk-tip-f") && !$("bk-sprinter-f").querySelector(".bk-e"), "the Sprinter field has no message of its own and the wedding, prom or event question is gone");
  assert.equal(form.querySelector('[name="event"], [data-show="hour-event"], [data-ev], [data-hour]'), null);
  assert.equal($("bk-c-sprinter"), null, "no Luxury Sprinter class card");
  for (const v of VANS) assert.equal($(`bk-c-${v}`).parentElement.dataset.min, String(VEHICLES[v].minHours), v);
  assert.ok($("bk-arrive").matches("div.bk-arrive[hidden]") && $("bk-arrive").parentElement === $("bk-more") && $("bk-arrive").nextElementSibling === $("bk-incl-h") && $("bk-arrive").textContent === "");
  assert.ok($("bk-act").matches('div.bk-act[data-show="side"]') && $("bk-det").nextElementSibling === $("bk-act") && $("bk-act").firstElementChild === $("bk-tot"), "the actions follow the step and open with the hidden total");
  assert.ok($("bk-tip").parentElement === $("bk-tipd") && $("bk-det").lastElementChild === $("bk-tipd") && $("bk-cards").compareDocumentPosition($("bk-tipd")) & 4 && $("bk-sprinter-f").nextElementSibling === $("bk-tip-f"), "the tip choice sits in the dialog at the end of step 2, and the optional tip follows the cards on step 1");
  assert.ok($("bk-tip-f").parentElement === $("bk-opts") && $("bk-tip-f").nextElementSibling === $("bk-meet-f") && $("bk-cards").compareDocumentPosition($("bk-tip-f")) & 4, "the optional tip sits on step 1 after the cards, Where we meet right after it");
  assert.ok($("bk-meet-f").nextElementSibling === $("bk-sign-f") && !$("bk-meet-f").contains($("bk-sign-f")) && $("bk-sign-f").nextElementSibling === $("bk-pills"), "the sign name field comes right under the meet and greet row, outside its fieldset, still on step 1");
  assert.ok(!$("bk-det").querySelector("#bk-meet-f, #bk-sign-f, [name=meet], [name=sign]") && [...form.querySelectorAll("[name=tip], [name=tip_amount]")].every((x) => $("bk-tipd").contains(x)) && form.querySelectorAll("[name=tip]").length === 6, "step 2 holds the rider's details and, in its dialog only, the tip choice: no pickup or sign name, and no tip anywhere else");
  assert.ok(!$("bk-act").querySelector("#bk-kids, #bk-pets, #bk-check, #bk-go, #bk-tip, #bk-tip-f, #bk-meet-f"), "the child seats and dogs sit in the passengers and luggage card, Your trip opens step 2 and the buttons sit in the summary card");
  assert.ok($("bk-tot").matches("p.bk-tot.bk-js-only") && nt($("bk-tot-l").textContent) === "Total" && $("bk-tot-v").matches("b") && $("bk-tot-v").textContent === "" && $("bk-tot").nextElementSibling === $("quote"));
  assert.ok($("bk-more").matches('section.bk-more[data-show="options"][aria-labelledby="bk-incl-h"]'));
  assert.ok(parts["book.html"].includes(MEET), "Where we meet, Inside pickup first, then Curbside pickup with the empty curb value, chosen");
  assert.deepEqual([...$("bk-meet-f").querySelectorAll("input")].map((i) => [i.id, i.name, i.value, i.checked]), [["bk-meet", "meet", "1", false], ["bk-meet-no", "meet", "", true]]);
  assert.ok($("bk-incl-h").matches("h3.sr-only") && nt($("bk-incl-h").textContent) === "What is included", "the included list keeps its heading for screen readers and shows as one quiet row");
  assert.ok(parts["book.html"].includes(INCL), "the included list");
  assert.ok(parts["book.html"].includes(PILLS), "the pills");
  assert.ok(parts["book.html"].includes(BAR), "the bar");
  assert.ok($("bk-tip-f").matches("fieldset.bk-tip.bk-js-only:not([data-show])") && nt($("bk-tip-f").querySelector("legend").textContent) === TIP_ASK.heading && TIP_ASK.heading === "Add a tip?", "the step 1 card asks the owner's question");
  assert.equal($("bk-tip-f").querySelector("legend").innerHTML, '<svg class="icon bk-tip__ic" aria-hidden="true" focusable="false"><use href="#i-chauffeur"></use></svg>Add a tip?', "the question opens with the driver icon, hidden from screen readers");
  assert.equal($("bk-tip-opts").outerHTML, '<div class="bk-chips" id="bk-tip-opts"></div>', "the form's own tip choices are drawn at run time from the dialog's, with none chosen");
  assert.ok($("bk-tip-h").matches("p.field__hint.bk-tip__lead") && $("bk-tip-h").previousElementSibling === $("bk-tip-f").querySelector("legend") && $("bk-tip-h").nextElementSibling === $("bk-tip-opts") && $("bk-tip-amt-f").previousElementSibling === $("bk-tip-opts") && $("bk-tip-amt-f").nextElementSibling === null && $("bk-tip-f").getAttribute("aria-describedby") === "bk-tip-h" && nt($("bk-tip-h").textContent) === TIP_ASK.lead && LABELS.gratuityDescription === "Paid in full to your driver.", "the step 1 card says first that the tip is optional and 100% goes to the driver, before the choices");
  assert.equal($("bk-tip-amt-f").outerHTML, '<div class="field bk-tipamt" id="bk-tip-amt-f" hidden=""><label for="bk-tip-amt">Amount in dollars</label><span class="bk-row bk-tipamt__in"><input id="bk-tip-amt" type="text" inputmode="numeric" maxlength="9" enterkeyhint="done" autocomplete="off" aria-describedby="bk-tip-amt-h"></span><p class="field__hint" id="bk-tip-amt-h"></p><p class="bk-e field__hint" id="e-tip-amt">Type the tip in whole dollars, or choose No tip.</p></div>', "Custom amount opens a whole dollar amount with a number keypad, its hint taken from the dialog at run time and its own message, and the amount has no name or pattern, so it never posts and never holds a post");
  assert.deepEqual([TIP_ASK.amount, ERRORS.tip_amount.text], ["Amount in dollars", nt($("e-tip-amt").textContent)]);
  assert.ok($("bk-tipd").matches('dialog.bk-xr__d.bk-tipd[aria-labelledby="bk-tipd-h"][aria-describedby="bk-tipd-p"]:not([open])'), "the tip choice is a closed native dialog named by its heading and described by the owner's sentence");
  assert.ok($("bk-tipd-h").matches('h2[tabindex="-1"]') && $("bk-tipd-h").textContent === TIP_ASK.heading && TIP_ASK.heading === "Add a tip?", "the heading asks the owner's question");
  assert.ok($("bk-tipd-p").matches("p.bk-tipd__p") && $("bk-tipd-p").textContent === TIP_ASK.lead && TIP_ASK.lead === `Optional, ${TIP_SHARE.form}.` && `${TIP_ASK.heading} ${TIP_ASK.lead}` === "Add a tip? Optional, 100% goes to your driver.", "the owner's sentence exactly, in plain words");
  assert.ok($("bk-tip").matches('fieldset.bk-tip.bk-chips[tabindex="-1"][aria-labelledby="bk-tipd-h"]:not([data-show],[aria-describedby])') && !$("bk-tip").querySelector("legend"), "the choices are one group named by the question, which takes focus when nothing is chosen, and the message describes it only while it shows");
  assert.deepEqual([...$("bk-tip").children].map((l) => [l.tagName, l.htmlFor, nt(l.textContent), l.querySelector("input").id, l.querySelector("input").name, l.querySelector("input").value, l.querySelector("input").checked, l.querySelector("input").required, l.children.length]), [["LABEL", "bk-t-0", TIP_ASK.none, "bk-t-0", "tip", "0", false, true, 1], ...OWNER_TIPS.map((n) => ["LABEL", `bk-t-${n}`, `${n}%`, `bk-t-${n}`, "tip", String(n), false, true, 1]), ["LABEL", "bk-t-custom", TIP_ASK.custom, "bk-t-custom", "tip", "custom", false, true, 1]], "No tip, the four percents with no dollar figure, highest first, and Custom amount, in the owner's order, none chosen, each required");
  assert.deepEqual([[...OWNER_TIPS].sort((a, b) => a - b), TIP_ASK.none], [TIP_PERCENTS.filter(Boolean), "No tip"], "the owner's four percents are TIP_PERCENTS, shown from the highest");
  assert.ok(TIP_PERCENTS.includes(TIP_DEFAULT) && TIP_DEFAULT === 0 && !form.querySelector("[name=tip]:checked"), "no tip is chosen for the rider, and TIP_DEFAULT 0 means exactly that");
  assert.ok($("bk-tipd-p").nextElementSibling === $("e-tip") && $("e-tip").nextElementSibling === $("bk-tip") && $("bk-tip").nextElementSibling === $("bk-tipamt-f") && $("bk-tipamt-f").nextElementSibling === $("bk-tipd-s") && LABELS.gratuityDescription === "Paid in full to your driver.", "the dialog says first that 100% goes to the driver, then the message right above the choices, then the choices and the amount");
  assert.ok($("e-tip").matches("p.bk-e.field__hint") && $("e-tip").textContent === ERRORS.tip.text && ERRORS.tip.text === "Choose a tip or No tip to continue.");
  assert.ok($("bk-tipd-s").matches('p.sr-only[role="status"]') && $("bk-tipd-g").matches("p.bk-mrow__x[hidden]:not([aria-live],[role])") && $("bk-tipd-s").nextElementSibling === $("bk-tipd-g") && $("bk-tipd-g").nextElementSibling === $("bk-tipd-t") && $("bk-tipd-t").matches("p.bk-tipd__t.bk-js-only:not([aria-live],[role])") && $("bk-tipd-n").matches("p.field__hint[hidden]") && ["bk-tipd-s", "bk-tipd-g", "bk-tipd-t", "bk-tipd-n"].every((i) => $(i).textContent === ""), "one status line in the dialog, the price change line above the total, the total and the code note filled at run time and read through it");
  assert.equal(form.querySelector(".bk-tipd__go").outerHTML, '<div class="bk-xr__f bk-tipd__go bk-js-only"><button class="btn" id="bk-tipd-go" type="button"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-lock"></use></svg>Continue to payment</button><button class="lnk-btn" id="bk-tipd-x" type="button">Back</button></div>');
  assert.deepEqual([TIP_ASK.go, TIP_ASK.back], ["Continue to payment", "Back"]);
  assert.equal($("bk-tipamt-f").outerHTML, '<div class="field bk-tipamt" id="bk-tipamt-f"><label for="bk-tipamt">Amount in dollars <span class="bk-nojs">(custom amount)</span></label><span class="bk-row bk-tipamt__in"><input id="bk-tipamt" name="tip_amount" type="text" inputmode="numeric" pattern="[0-9,]*" maxlength="9" enterkeyhint="done" aria-describedby="bk-tipamt-h"></span><p class="field__hint" id="bk-tipamt-h">Whole dollars, $1 or more.</p><p class="bk-e field__hint" id="e-tip_amount">Type the tip in whole dollars, or choose No tip.</p></div>', "Custom amount opens a whole dollar amount with a number keypad, its hint and its own message, shown in place without javascript");
  assert.deepEqual([nt($("bk-tipamt-h").textContent), TIP_ASK.hint, TIP_ASK.amount], [`Whole dollars, $${TIP_CUSTOM.min / 100} or more.`, `Whole dollars, $${TIP_CUSTOM.min / 100} or more.`, "Amount in dollars"], "the hint is built from TIP_CUSTOM.min");
});


check("step 1: the child seats fieldset sits in its own sheet behind the Child seats row of the passengers and luggage card, between the bags and the dogs, names its error field, asks a count per seat type the car seat page names, 0 to 12 each, says each seat is charged for each ride and where the ages go, and gives the price per seat from the answer or, without javascript, a link to it", () => {
  const f = $("bk-kids");
  assert.ok(f.matches('fieldset.bk-kids[name="child_seats"]:not([data-show])') && f.parentElement === $("bk-xr-kids-d") && !f.previousElementSibling && f.nextElementSibling.matches("div.bk-xr__f.bk-js-only"));
  assert.ok($("bk-xr-kids").parentElement === $("bk-party") && $("bk-xr-kids").previousElementSibling === $("bk-xr-bags") && $("bk-xr-kids").nextElementSibling === $("bk-xr-pets") && $("bk-opts").contains(f) && !$("bk-act").contains(f) && !$("bk-det").contains(f), "the child seats sit on step 1, right under the bags and above the first car");
  assert.ok($("bk-xr-kids-d").matches('dialog.bk-xr__d[aria-labelledby="bk-xr-kids-h"]:not([open])') && $("bk-xr-kids-h") === f.querySelector("legend"));
  assert.ok($("bk-xr-kids-b").matches('button.bk-xr__row.bk-js-only[type=button][aria-haspopup=dialog][aria-expanded=false][aria-controls="bk-xr-kids-d"]') && $("bk-xr-kids-b").querySelector('use[href="#i-seat-toddler"]') && $("bk-xr-kids-b").querySelector('svg.bk-xr__c use[href="#i-chevron"]') && nt($("bk-xr-kids-b").textContent) === "Child seats, None" && $("bk-xr-kids-v").textContent === "None");
  assert.deepEqual([...$("bk-xr-kids-d").querySelectorAll(".bk-xr__f > *")].map((e) => e.outerHTML), ['<p class="bk-xr__tot" aria-live="polite"><span class="bk-xr__car"></span><b class="bk-xr__sum"></b></p>', '<button class="btn bk-xr__done" type="button">Done</button>'], "the sheet ends with the live car and total and Done");
  assert.equal(f.querySelector("legend").innerHTML, 'Child seats <span class="bk-scope" id="bk-kids-p"></span>');
  assert.equal(ERRORS.child_seats.field, f.getAttribute("name"));
  assert.deepEqual([...f.querySelectorAll(":scope > div.field")].map((d) => [d.querySelector("label").getAttribute("for"), nt(d.querySelector("label").textContent), d.querySelector("select").id, d.querySelector("select").name, d.querySelector("select").getAttribute("aria-describedby")]), [["bk-k-toddler", "Child seat, Forward or rear-facing", "bk-k-toddler", "toddler_seats", "bk-kids-h bk-kids-l"], ["bk-k-infant", "Infant seat, Rear-facing", "bk-k-infant", "infant_seats", "bk-kids-h bk-kids-l"], ["bk-k-booster", "Booster seat", "bk-k-booster", "booster_seats", "bk-kids-h bk-kids-l"]]);
  assert.deepEqual([...f.querySelectorAll(":scope > div.field > label")].map((l) => l.innerHTML), ['Child seat<span class="sr-only">,</span> <span class="bk-sub">Forward or rear-facing</span>', 'Infant seat<span class="sr-only">,</span> <span class="bk-sub">Rear-facing</span>', "Booster seat"], "the owner's three seats in his order, with which way each one faces");
  assert.deepEqual([...f.querySelectorAll(":scope > div.field > label")].map((l) => l.firstChild.data.trim() + "s"), Object.values(LABELS.seatTypes), "the messages name each seat as the server does");
  for (const s of f.querySelectorAll("select")) assert.deepEqual([...s.options].map((o) => [o.value, o.textContent, o.defaultSelected]), Array.from({ length: PASSENGERS.max + 1 }, (_, n) => [String(n), String(n), n === 0]), s.id);
  assert.deepEqual([...f.children].map((c) => c.id || c.tagName.toLowerCase() + "." + c.className), ["bk-xr-kids-h", "div.field", "div.field", "div.field", "bk-kids-h", "bk-kids-l", "bk-kids-n", "e-child_seats"]);
  assert.ok($("bk-kids-l").matches("p.field__hint:not(.bk-e,.bk-js-only)") && nt($("bk-kids-l").textContent) === "An Executive Sedan, Electric Class or First Class takes 1 child seat, an SUV up to 3, none with 6 passengers." && REASONS["child-seats"].text === `${nt($("bk-kids-l").textContent)} Choose another car or send the trip.`, "the short seat line, the adult rules stay in q-adult and q-one-adult");
  assert.deepEqual([CHILD_LIMITS.sedan, CHILD_LIMITS.suv], ["An Executive Sedan, Electric Class or First Class car takes 1 child seat.", "An SUV takes up to 3 child seats, or 2 with only 1 adult. It takes none with 6 passengers. Every car needs at least 1 adult."]);
  for (const h of HOSTS) assert.ok(parts[h].includes('<p class="field__hint" id="bk-kids-l">An Executive Sedan, Electric Class or First Class takes 1 child seat, an SUV up to 3, none with 6 passengers.</p>'), h);
  for (const h of HOSTS) assert.ok(parts[h].includes(`<div class="bk-q" id="q-child-seats"><h3>${HEADINGS[REASONS["child-seats"].group]}</h3><p>${REASONS["child-seats"].text}</p></div>`), `${h}: the request block without JavaScript states the limits`);
  assert.ok(nt(new JSDOM(readFileSync(join(ROOT, "faq.html"), "utf8")).window.document.querySelector("#q-children-passengers").textContent).includes(`${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`), "the FAQ states the same limits");
  assert.ok(nt(new JSDOM(readFileSync(join(ROOT, "car-service-with-car-seat-nyc.html"), "utf8")).window.document.querySelector("main").textContent).includes(`${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`), "the car seat page states the same limits");
  assert.ok(REASONS["child-seats"].text.includes("an SUV up to 3, none with 6 passengers") && REASONS["child-seats"].text.includes("or First Class takes 1 child seat") && REASONS.adult.text.includes("needs at least 1 adult") && REASONS["one-adult"].text === "With only 1 adult, an SUV takes up to 2 child seats. With 2 adults, choose 5 passengers. Otherwise choose another car, or send us the trip.", "the full seat rules show when they apply");
  assert.ok($("bk-kids-h").matches("p.field__hint:not(.bk-e,.bk-js-only)") && nt($("bk-kids-h").textContent) === SEATS.hint && SEATS.hint === "Charged for each ride. Add ages and the seat you'd like in the notes." && SEATS.notes.includes("age, weight and height"));
  assert.equal($("bk-kids-n").outerHTML, `<p class="bk-nj" id="bk-kids-n"><a class="lnk" href="/rates#add-ons" target="_blank" rel="noopener">See the child seat price${EXT}</a></p>`);
  assert.ok($("e-child_seats").matches("p.bk-e.field__hint") && nt($("e-child_seats").textContent) === ERRORS.child_seats.text);
  assert.doesNotMatch(f.textContent, /\$|\bfree\b|included/i);
  assert.equal($("bk-kids-p").textContent, "");
  const bookCss = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((f) => /^book\..*\.css$/.test(f))), "utf8");
  assert.ok(bookCss.includes(".bk:has(#q-error.is-on) #bk-kids:has(#bk-kids-p:empty) #bk-kids-n{display:block}"), "when prices fail and the seat price is missing, the See the child seat price link shows");
  const at = parts["book.html"].indexOf('<fieldset class="bk-kids"');
  const src = parts["book.html"].slice(at, parts["book.html"].indexOf("</fieldset>", at) + 11);
  assert.ok(at > 0 && src.endsWith("</fieldset>") && src.includes("e-child_seats"));
  for (const h of HOSTS) assert.ok(parts[h].includes(src), h);
  for (const h of SEARCH_HOSTS) assert.ok(!parts[h].includes("bk-kids") && !parts[h].includes("_seats"), h);
});

check("step 1: the dogs fieldset sits in its own sheet behind the Dogs row, after the child seats, names its error field, asks a count of small dogs and of large dogs, 0 to MAX_DOGS each, says each dog is charged once per booking, that service animals ride free and where to tell us about the dog, and gives the prices from the answer or, without javascript, a link to them", () => {
  const f = $("bk-pets");
  assert.ok(f.matches('fieldset.bk-kids.bk-pets[name="dogs"]:not([data-show])') && f.parentElement === $("bk-xr-pets-d") && !f.previousElementSibling && f.nextElementSibling.matches("div.bk-xr__f.bk-js-only"));
  assert.ok($("bk-xr-pets").previousElementSibling === $("bk-xr-kids") && !$("bk-xr-pets").nextElementSibling && $("bk-party").nextElementSibling === $("bk-cards"), "the dogs row closes the card, right above the first car");
  assert.ok($("bk-xr-pets-b").matches('button.bk-xr__row.bk-js-only[aria-controls="bk-xr-pets-d"]') && $("bk-xr-pets-b").querySelector('use[href="#i-paw"]') && nt($("bk-xr-pets-b").textContent) === "Dogs, None" && $("bk-xr-pets-d").getAttribute("aria-labelledby") === "bk-xr-pets-h");
  assert.equal(f.querySelector("legend").innerHTML, 'Dogs <span class="bk-scope" id="bk-pets-p"></span>');
  assert.equal(ERRORS.dogs.field, f.getAttribute("name"));
  assert.deepEqual([...f.querySelectorAll(":scope > div.field")].map((d) => [d.querySelector("label").getAttribute("for"), nt(d.querySelector("label").textContent), d.querySelector("select").id, d.querySelector("select").name, d.querySelector("select").getAttribute("aria-describedby")]), [["bk-d-small", "Small dog", "bk-d-small", "small_dogs", "bk-pets-h"], ["bk-d-large", "Large dog", "bk-d-large", "large_dogs", "bk-pets-h"]]);
  assert.equal(MAX_DOGS, 3);
  for (const s of f.querySelectorAll("select")) assert.deepEqual([...s.options].map((o) => [o.value, o.textContent, o.defaultSelected]), Array.from({ length: MAX_DOGS + 1 }, (_, n) => [String(n), String(n), n === 0]), s.id);
  assert.deepEqual([...f.children].map((c) => c.id || c.tagName.toLowerCase() + "." + c.className), ["bk-xr-pets-h", "div.field", "div.field", "bk-pets-h", "bk-pets-n", "e-dogs"]);
  assert.ok($("bk-pets-h").matches("p.field__hint:not(.bk-e,.bk-js-only)") && nt($("bk-pets-h").textContent) === "Charged once per trip. Service animals ride free.");
  assert.equal($("bk-pets-n").outerHTML, `<p class="bk-nj" id="bk-pets-n"><a class="lnk" href="/rates#add-ons" target="_blank" rel="noopener">See the pet price${EXT}</a></p>`);
  assert.ok($("e-dogs").matches("p.bk-e.field__hint") && nt($("e-dogs").textContent) === ERRORS.dogs.text);
  assert.doesNotMatch(f.textContent, /\$|included/i);
  assert.equal($("bk-pets-p").textContent, "");
  const bookCss = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((f) => /^book\..*\.css$/.test(f))), "utf8");
  assert.ok(bookCss.includes(".bk:has(#q-error.is-on) #bk-pets:has(#bk-pets-p:empty) #bk-pets-n{display:block}"), "when prices fail and the pet price is missing, the See the pet price link shows");
  assert.ok(bookCss.includes(".bk-opts>:is(#bk-tip-f,#bk-meet-f){margin-top:8px}") && !bookCss.includes("#bk-meet-f,#bk-sign-f){display:none}") && bookCss.includes(".bk:not(.is-js) .bk-xr__d{display:block;position:static;width:auto}") && $("bk-tipd").classList.contains("bk-xr__d"), "without javascript the sheets and the tip dialog show in place");
  const at = parts["book.html"].indexOf('<fieldset class="bk-kids bk-pets"');
  const src = parts["book.html"].slice(at, parts["book.html"].indexOf("</fieldset>", at) + 11);
  assert.ok(at > 0 && src.endsWith("</fieldset>") && src.includes("e-dogs"));
  for (const h of HOSTS) assert.ok(parts[h].includes(src), h);
  for (const h of SEARCH_HOSTS) assert.ok(!parts[h].includes("bk-pets") && !parts[h].includes("_dogs"), h);
});

check("step 2: the Passengers hint, its own row between the passengers and the bags so the heading keeps its width, asks to count children and infants, describes the select and, with scripting, joins the stepper's name, while a seat count's stepper is named by its own label", () => {
  assert.equal($("bk-pax").getAttribute("aria-describedby"), "bk-pax-h");
  assert.ok($("bk-pax-h").matches("p.field__hint:not(.bk-e,.bk-js-only)") && $("bk-pax-h").previousElementSibling === $("bk-pax-f") && $("bk-pax-h").nextElementSibling === $("bk-pax-x") && $("bk-pax-x").nextElementSibling === $("bk-xr-bags") && $("bk-party").nextElementSibling === $("bk-cards"));
  assert.ok($("bk-pax-x").matches("p.field__hint[hidden]:not(.bk-e,.bk-js-only)") && nt($("bk-pax-x").textContent) === "For more than 14, ask for a coach below." && $("bk-pax-x").querySelector("a.lnk").getAttribute("href") === "#bk-coach-mini" && $("bk-coach-mini"), "the coach hint under the stepper, hidden until the passenger limit");
  assert.ok($("bk-party").matches("div.bk-party") && $("bk-party").firstElementChild.matches("h3.bk-party__h") && nt($("bk-party").firstElementChild.textContent) === "Passengers and luggage" && $("bk-pax-f").previousElementSibling === $("bk-party").firstElementChild);
  assert.equal(nt($("bk-pax-h").textContent), "Count children and infants as passengers.");
  const pay = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^pay\.[A-Za-z0-9_-]+\.js$/.test(n))}`);
  assert.ok(pay.includes('x.setAttribute("aria-labelledby",(s.labels[0].id=s.id+"-l")+(s==PA?" bk-pax-h":""));s==PA||x.setAttribute(D,s.getAttribute(D));') && pay.includes('SX=mS(PA,"passengers");') && $("bk-pax").id + "-l" === "bk-pax-l", "the stepper does not read the hint with its name");
});

check("step 1: the bags, three counts in the sheet behind the Bags row, right under the Passengers hint and above the child seats, Large suitcase, Medium suitcase and Small suitcase or hand carry from 0 to MAX_BAGS with 0 chosen, one hint that bags are free, the bags message, and the over-capacity note hidden until the browser shows it, on every page with the full form and on no search-only page", () => {
  const f = $("bk-bags");
  assert.ok(f.matches('fieldset.bk-kids.bk-bags[name="bags"]') && !f.hasAttribute("data-show") && f.parentElement === $("bk-xr-bags-d") && !f.previousElementSibling && f.nextElementSibling.matches("div.bk-xr__f.bk-js-only") && $("bk-xr-bags").previousElementSibling === $("bk-pax-x") && $("bk-pax-x").previousElementSibling === $("bk-pax-h"));
  assert.ok(f.querySelector("legend").matches("legend#bk-xr-bags-h:not(.sr-only)") && nt(f.querySelector("legend").textContent) === "Bags");
  assert.ok($("bk-xr-bags-b").matches('button.bk-xr__row.bk-js-only[aria-haspopup=dialog][aria-controls="bk-xr-bags-d"]') && $("bk-xr-bags-b").querySelector('use[href="#i-case"]') && nt($("bk-xr-bags-b").textContent) === "Bags, None");
  const counts = Array.from({ length: MAX_BAGS + 1 }, (_, i) => String(i));
  assert.deepEqual([...f.querySelectorAll(":scope > div.field")].map((d) => [d.querySelector("label").getAttribute("for"), nt(d.querySelector("label").textContent), d.querySelector("select").id, d.querySelector("select").name, d.querySelector("select").getAttribute("aria-describedby"), [...d.querySelector("select").options].map((o) => o.value), d.querySelector("select").value]), [["bk-bags-large", "Large suitcase", "bk-bags-large", "large_bags", "bk-bags-h", counts, "0"], ["bk-bags-medium", "Medium suitcase", "bk-bags-medium", "medium_bags", "bk-bags-h", counts, "0"], ["bk-bags-small", "Small suitcase or hand carry", "bk-bags-small", "small_bags", "bk-bags-h", counts, "0"]]);
  assert.deepEqual([...f.querySelectorAll(":scope > div.field > label")].map((l) => l.textContent), BAG_SIZES.map((k) => LABELS.bagTypes[k]), "the messages name each size as the server does");
  assert.deepEqual([...f.children].map((c) => c.id || c.tagName.toLowerCase() + "." + c.className), ["bk-xr-bags-h", "div.field", "div.field", "div.field", "bk-bags-h", "e-bags", "bk-bagfit"]);
  assert.ok($("bk-bags-h").matches("p.field__hint:not(.bk-e,.bk-js-only)") && nt($("bk-bags-h").textContent) === "Bags are free. We accommodate and help with extra luggage. See what fits in each car (opens in a new tab)" && nt($("bk-bags-h").querySelector(".bk-lug").textContent) === "We accommodate and help with extra luggage.");
  assert.equal($("bk-bags-h").innerHTML, `Bags are free. <span class="bk-lug">We accommodate and help with extra luggage.</span> <a class="lnk" href="/faq#q-passengers-and-bags" target="_blank" rel="noopener">See what fits in each car${EXT}</a>`, "the hint links the FAQ answer that lists the luggage chart");
  const faq = new JSDOM(readFileSync(join(ROOT, "faq.html"), "utf8")).window.document;
  const answer = nt(faq.querySelector("#q-passengers-and-bags .acc__body").textContent);
  const phrase = (r) => [r.large && `${r.large} large`, r.medium && `${r.medium} medium`, r.small && `${r.small} small`].filter(Boolean).join(", ").replace(/, (?=[^,]*$)/, " and ");
  const ROOM = Math.max(...VANS.map((v) => VEHICLES[v].seats));
  const PER_SEAT = [`${phrase(LUGGAGE_FITS.sprinter[0])} bags, or`, `one small bag per seat, so ${ROOM} small.`];
  const ROOMY = ["sprinter-presidential", "sprinter-executive"];
  for (const v of VANS) assert.deepEqual(LUGGAGE_FITS[v].slice(1), ROOMY.includes(v) ? [{ large: 0, medium: 0, small: VEHICLES[v].seats }] : [], `${v}: one small bag per seat in the two roomy ones only`);
  assert.ok(answer.includes(`with ${PER_SEAT.join(" ")} The three Limo Sprinters take ${LUGGAGE_FITS["sprinter-limo"][0].large} bags, and the Jet Sprinter has room for ${LUGGAGE_FITS["sprinter-luxury-jet"][0].large}.`), "the FAQ lists both Sprinter rows, then the Limo and the Jet count");
  for (const k of ["sedan", "suv"]) assert.ok(answer.includes(`with ${LUGGAGE_FITS[k].map((r, i) => phrase(r) + (i ? "" : r.small === 1 ? " bag" : " bags")).join(", or ")}.`), `the FAQ lists every row of the ${k} chart`);
  const lists = [...faq.querySelectorAll("#q-passengers-and-bags .acc__body > ul")].map((ul) => [nt(ul.previousElementSibling.textContent), [...ul.children].map((li) => [li.tagName, nt(li.textContent)])]);
  const rows = (k) => LUGGAGE_FITS[k].map((r, i, all) => ["LI", phrase(r) + (i ? "" : r.small === 1 ? " bag" : " bags") + (i < all.length - 1 ? ", or" : ".")]);
  assert.deepEqual(lists, [["An Executive Sedan, Electric Class or First Class car takes up to 3 passengers with", rows("sedan")], ["A Business SUV, Business Premium SUV or VIP First Class SUV takes up to 6 passengers with", rows("suv")], [`In the Luxury Sprinter class, the Presidential Sprinter or the Executive Luxury Sprinter takes up to ${ROOM} passengers with`, PER_SEAT.map((t) => ["LI", t])]], "each car with more than one luggage row lists one row a line");
  for (const [k, d] of Object.entries(BAG_INCHES)) assert.ok(answer.includes(d.join(" x ")), `the FAQ gives the ${k} size`);
  assert.ok(!answer.includes("counts as a large one") && !faq.querySelector("main").textContent.includes("counts as a large one"), "a medium suitcase no longer counts as a large one");
  const ld = JSON.parse([...faq.querySelectorAll('script[type="application/ld+json"]')].map((x) => x.textContent).find((t) => t.includes("FAQPage")));
  const graph = ld["@graph"] || [ld];
  assert.equal(graph.find((g) => g["@type"] === "FAQPage").mainEntity.find((q) => q.name === "How many passengers and bags fit in each class?").acceptedAnswer.text, answer, "the structured data says what the page says");
  assert.ok($("bk-bagfit").matches("p.bk-mrow__x.bk-js-only[hidden]") && nt($("bk-bagfit").textContent) === "Too many bags for this car. We accommodate and help with extra luggage. Choose a bigger car.");
  assert.ok(!f.querySelector(".bk-scope") && !/\$|price/i.test(f.textContent), "the bags are free, so they show no price");
  const at = parts["book.html"].indexOf('<fieldset class="bk-kids bk-bags"');
  const src = parts["book.html"].slice(at, parts["book.html"].indexOf("</fieldset>", at) + 11);
  assert.ok(at > 0 && src.endsWith("</fieldset>") && src.includes("e-bags"));
  for (const h of HOSTS) assert.ok(parts[h].includes(src), h);
  for (const h of SEARCH_HOSTS) assert.ok(!parts[h].includes("bk-bags") && !parts[h].includes("_bags"), h);
});

check("every class card states its luggage chart as data-fits from LUGGAGE_FITS, one large,medium,small row after another, its first row the same as CLASSES bags, so pay.js turns off a card that cannot fit the bags", () => {
  const rows = (k) => LUGGAGE_FITS[k].map((r) => [r.large, r.medium, r.small].join(",")).join(" ");
  for (const [k, c] of Object.entries(CLASSES)) {
    const card = form.querySelector(`label[for="bk-c-${k === "sprinter" ? CLASS_DEFAULT_VEHICLE.sprinter : k}"]`);
    const m = /^(\d+) large plus (\d+) small bags?$/.exec(c.bags);
    assert.ok(m, `${k}: ${c.bags}`);
    assert.deepEqual([m[1], m[2]], [String(LUGGAGE_FITS[k][0].large), String(LUGGAGE_FITS[k][0].small)], k);
    assert.equal(card.dataset.fits, rows(k === "sprinter" ? CLASS_DEFAULT_VEHICLE.sprinter : k), k);
    assert.ok(!("large" in card.dataset) && !("small" in card.dataset), k);
  }
  const SEDAN = "2,0,1 1,1,1 0,2,2 0,0,4";
  const SUV = "3,0,2 2,1,2 2,2,0 1,3,1 0,4,2 0,0,6";
  assert.deepEqual([...$("bk-cards").querySelectorAll("label.bk-card")].map((c) => c.dataset.fits), [SUV, SUV, SUV, SEDAN, SEDAN, SEDAN, "3,0,0", "4,0,0", "10,0,2 0,0,14", "10,0,2 0,0,14", "4,0,0", "4,0,0"]);
  for (const h of HOSTS) for (const k of ["suv", "premium", "vip", "first", "sedan", "electric", ...VANS]) assert.ok(new RegExp(`for="bk-c-${k}" data-seats="\\d+"( data-kids="\\d+"( data-adults="\\d+")?( data-kids1="\\d+")?( data-kidsp="[\\d,]+")?)?( data-min="\\d+")? data-fits="${rows(k)}">`).test(parts[h]), `${h} ${k}`);
});

check("step 2: trips our dispatch team prices show the notes field before Email to reserve and WhatsApp to reserve, it mirrors the details notes and adds a Notes line to both messages", () => {
  const f = $("bk-qnotes-f");
  assert.ok(f.matches('div.field.bk-js-only[data-show="options"]') && f.parentElement === $("quote") && f.previousElementSibling === $("q-fix") && !!($("quote").compareDocumentPosition($("bk-go")) & 4));
  assert.deepEqual([nt(f.querySelector('label[for="bk-qnotes"]').textContent), $("bk-qnotes").tagName, $("bk-qnotes").getAttribute("maxlength"), $("bk-qnotes").getAttribute("rows"), $("bk-qnotes").getAttribute("aria-describedby"), $("bk-qnotes").hasAttribute("name")], [nt(form.querySelector('label[for="bk-notes"]').textContent), "TEXTAREA", "500", "3", "bk-qnotes-h", false]);
  assert.deepEqual([nt($("bk-qnotes-h").textContent), nt($("bk-notes-h").textContent)], [SEATS.notes, SEATS.notes], "a trip our dispatch team prices shows the seat counts above its notes, as the payment step does");
  const css = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^book\.[A-Za-z0-9_-]+\.css$/.test(n))}`);
  assert.ok(css.includes(".bk-quote:not(:has(.bk-q:target,.bk-q.is-on)){display:none}"), "the request block, and the notes field in it, show without a dispatch quote");
  const pay = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^pay\.[A-Za-z0-9_-]+\.js$/.test(n))}`);
  assert.ok(pay.includes('let q=$("bk-qnotes"),a='), "the message builder does not read the step 2 notes");
  assert.ok(pay.includes('a.concat(P2>0&&ab()<"e"?dw():(x=(d.activeElement==q?E.notes.value=q.value:q.value=E.notes.value).trim())?"Notes: "+x:[])'), "the step 2 messages carry no Notes line, or the two notes fields do not mirror each other");
});

check("six class rows, a row for each Sprinter in the order of VEHICLES with and without JavaScript, then the quote-only Coach bus card, and seven pills, in the order Business SUV, Business Premium SUV, VIP First Class SUV, First Class, Executive Sedan, Electric Class, each row with its own photo, the Sprinters with the owner's photos", () => {
  const order = ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"];
  const names = ["Business SUV", "Business Premium SUV", "VIP First Class SUV", "First Class", "Executive Sedan", "Electric Class", "Luxury Sprinter"];
  assert.deepEqual(Object.keys(CLASSES), order);
  assert.deepEqual(VANS, ["sprinter-luxury-jet", "sprinter-limo-10", "sprinter-presidential", "sprinter-executive", "sprinter-limo", "sprinter-white-limo"]);
  assert.deepEqual([...$("bk-cards").querySelectorAll("input[name=class]")].map((r) => [r.value, r.dataset.v || ""]), [...order.filter((c) => c !== "sprinter").map((c) => [c, ""]), ...VANS.map((v) => [v, v])]);
  assert.deepEqual([...$("bk-cards").querySelectorAll(".bk-card__name")].map((n) => nt(n.textContent)), [...names.slice(0, 6), "Jet Sprinter", "Limo Sprinter, 10 passengers", "Presidential Sprinter", "Executive Luxury Sprinter", "Limo Sprinter, 14 passengers", "White Limo Sprinter"]);
  assert.deepEqual([...$("bk-cards").children].filter((c) => !c.matches("legend, p.bk-e, #bk-vehicle-f")).map((c) => c.id || c.getAttribute("for")).slice(-4), ["bk-c-sprinter-white-limo", "bk-coach-mini", "bk-coach-standard", "bk-coach-large"], "the three coach cards end the list");
  assert.deepEqual([...$("bk-pills").querySelectorAll(".bk-pill")].map((b) => [b.dataset.c, nt(b.firstElementChild.textContent)]), order.map((c, i) => [c, names[i]]));
  assert.deepEqual([...$("bk-cards").querySelectorAll("label.bk-card")].map((c) => c.dataset.seats), ["6", "6", "6", "3", "3", "3", "8", "10", "14", "14", "14", "10"]);
  assert.deepEqual([...$("bk-cards").querySelectorAll("label.bk-card")].map((c) => [c.dataset.kids, c.dataset.adults, c.dataset.kids1, c.dataset.kidsp]), [["3", "1", "2", "3,3,3,3,3,0"], ["3", "1", "2", "3,3,3,3,3,0"], ["3", "1", "2", "3,3,3,3,3,0"], ["1", "1", undefined, undefined], ["1", "1", undefined, undefined], ["1", "1", undefined, undefined], ...Array(6).fill(["14", "1", undefined, undefined])]);
  const cardOf = (k) => form.querySelector(`label[for="bk-c-${k === "sprinter" ? CLASS_DEFAULT_VEHICLE.sprinter : k}"]`);
  for (const [k, l] of Object.entries(CHILD_SEAT_LIMITS)) assert.equal(cardOf(k).dataset.kidsp, l.byPassengers && Object.keys(l.byPassengers).map((p, i) => (assert.equal(Number(p), i + 1), l.byPassengers[p])).join(","), k);
  assert.equal(CHILD_SEAT_LIMITS.suv.byPassengers, SEATS_BY_PASSENGERS);
  for (const [k, l] of Object.entries(CHILD_SEAT_LIMITS)) assert.deepEqual([cardOf(k).dataset.kids, cardOf(k).dataset.adults, cardOf(k).dataset.kids1], [String(l.seats), l.adults && String(l.adults), l.oneAdult === undefined ? undefined : String(l.oneAdult)], k);
  for (const k of Object.keys(CLASSES)) assert.equal(cardOf(k).dataset.seats, String(CLASSES[k].seats), k);
  for (const h of HOSTS) for (const k of ["suv", "premium", "vip"]) assert.ok(parts[h].includes(`id="bk-s-${k}"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-user"></use></svg><span aria-hidden="true">6</span><span class="sr-only">Up to 6 passengers</span>`), `${h} ${k}`);
  assert.deepEqual([$("bk-busy"), $("price-busy").outerHTML, $("price-busy").previousElementSibling.id], [null, '<p class="bk-mrow__x" id="price-busy" hidden=""></p>', "price-notes"], "the price box has an empty busy line that pay.js fills from the server for a Sprinter or First Class booked at short notice");
  for (const h of HOSTS) assert.equal(parts[h].split(OLD_BUSY).length - 1, 0, h);
  assert.deepEqual([...$("bk-cards").querySelectorAll("label.bk-card")].slice(6, 12).map((c) => c.dataset.seats), VANS.map((v) => String(VEHICLES[v].seats)));
  assert.deepEqual([...$("bk-cards").querySelectorAll("picture > img")].map((i) => i.getAttribute("src")), ["/fleet/chevrolet-suburban-card-300.webp", "/fleet/cadillac-escalade-card-300.webp", "/fleet/vip-escalade-card-300.webp", "/fleet/mercedes-s-class-card-300.webp", "/fleet/mercedes-e-class-studio-card-300.webp", "/fleet/cadillac-lyriq-card-300.webp", ...Object.values(VAN_PHOTOS).map(([slug]) => `/fleet/${slug}-300.webp`), "/fleet/coach-bus-card-300.webp"]);
  const plain = form.querySelector('label[for="bk-c-sprinter-presidential"]');
  assert.deepEqual([plain.children[1].tagName, plain.querySelectorAll("picture > img").length, $("bk-cards").querySelector(".bk-ph")], ["PICTURE", 1, null], "the Presidential Sprinter has its photo and no card keeps the plain panel");
  const first = form.querySelector('label[for="bk-c-first"] picture > img');
  assert.deepEqual([first.getAttribute("width"), first.getAttribute("height")], ["960", "1192"]);
  assert.match(first.getAttribute("alt"), /^Black Mercedes-Benz S-Class /);
  const alts = ["Black Chevrolet Suburban in a white studio", "Black Cadillac Escalade ESV in a white studio", "Black 2026 Cadillac Escalade ESV in a white studio", "Black Mercedes-Benz S-Class in a white studio", "Black Cadillac Lyriq in a white studio", "Our black coach bus at Teterboro Airport"];
  assert.deepEqual([...$("bk-cards").querySelectorAll("picture > img")].map((i) => [i.getAttribute("width"), i.getAttribute("height"), i.getAttribute("alt")]), [...alts.slice(0, 4).map((a) => ["960", "1192", a]), ["960", "1192", "Black Mercedes-Benz E-Class in a white studio"], ["960", "1192", alts[4]], ...Object.values(VAN_PHOTOS).map(([, a]) => ["960", "1192", a]), ["960", "1192", alts[5]]]);
  const sizes = "(min-width: 600px) 128px, 96px";
  assert.deepEqual([...$("bk-cards").querySelectorAll("picture")].map((p) => [...p.querySelectorAll("source")].map((s) => s.getAttribute("sizes"))), [...order.slice(0, 6), ...Object.keys(VAN_PHOTOS), "coach"].map(() => [sizes, sizes]));
});

check("the First Class model line keeps S-Class in one nowrap span and joins BMW 7 Series with no-break spaces, so neither splits on a phone, on Check your trip or on the confirmation", () => {
  const m = $("bk-m-first");
  assert.deepEqual([[...m.querySelectorAll("span.nowrap")].map((n) => n.textContent), m.textContent.includes("BMW\u00a07\u00a0Series")], [["S-Class"], true], m.innerHTML);
});

check("class rows follow CLASSES with photo, name, model line, seats and bags with their spoken forms, each bag count in its own nowrap span, empty price and check", () => {
  const cards = [...$("bk-cards").querySelectorAll("label.bk-card")];
  assert.deepEqual(cards.map((c) => c.getAttribute("for")), [...Object.keys(CLASSES).filter((k) => k !== "sprinter"), ...VANS].map((k) => `bk-c-${k}`));
  const BAGS = { suv: ["3 large, 2 small", "3 large and 2 small bags"], premium: ["3 large, 2 small", "3 large and 2 small bags"], vip: ["3 large, 2 small", "3 large and 2 small bags"], first: ["2 large, 1 small", "2 large and 1 small bag"], sedan: ["2 large, 1 small", "2 large and 1 small bag"], electric: ["2 large, 1 small", "2 large and 1 small bag"], sprinter: ["10 large, 2 small", "10 large and 2 small bags"] };
  for (const [k, c] of Object.entries(CLASSES).filter(([k]) => k !== "sprinter")) {
    const card = form.querySelector(`label[for="bk-c-${k}"]`), radio = $(`bk-c-${k}`);
    assert.ok(card.contains(radio) && radio.matches(`input[type=radio][name=class][value="${k}"]`), k);
    assert.equal(radio.checked, k === "suv", k);
    assert.equal(card.dataset.seats, String(c.seats), k);
    assert.equal(radio.getAttribute("aria-labelledby"), `bk-n-${k} bk-p-${k}`, k);
    assert.equal(radio.getAttribute("aria-describedby"), `bk-m-${k} bk-s-${k}${c.bags ? ` bk-b-${k}` : ""}${k === "vip" ? " bk-o-vip" : ""}`, k);
    assert.equal(nt(card.querySelector(".bk-card__name").textContent), c.name, k);
    assert.ok($(`bk-m-${k}`).matches("span.bk-card__model") && $(`bk-m-${k}`).previousElementSibling === $(`bk-n-${k}`) && nt($(`bk-m-${k}`).textContent) === MODELS[k], k);
    const cap = $(`bk-s-${k}`);
    assert.ok(cap.matches("span.bk-card__cap") && cap.querySelector('use[href="#i-user"]'), k);
    assert.deepEqual([nt(cap.querySelector('[aria-hidden="true"]:not(svg)').textContent), nt(cap.querySelector(".sr-only").textContent)], [String(c.seats), `Up to ${c.seats} passengers`], k);
    const bags = card.querySelector(".bk-card__bags");
    if (c.bags) assert.deepEqual([bags.id, !!bags.querySelector('use[href="#i-case"]'), nt(bags.querySelector('[aria-hidden="true"]:not(svg)').textContent), nt(bags.querySelector(".sr-only").textContent), [...bags.querySelectorAll('[aria-hidden="true"]:not(svg) > span.nowrap')].map((n) => n.textContent)], [`bk-b-${k}`, true, ...BAGS[k], BAGS[k][0].split(/(?<=,) /)], k);
    else assert.ok(bags === null && ["sedan", "electric"].includes(k), k);
    assert.equal($(`bk-p-${k}`).textContent, "", k);
    assert.ok(card.querySelector('svg.bk-card__check use[href="#i-check"]'), k);
    const img = card.querySelector("picture > img");
    assert.ok(img.getAttribute("width") && img.getAttribute("height") && img.getAttribute("alt"), k);
    assert.deepEqual([img.getAttribute("loading"), img.getAttribute("decoding")], ["lazy", "async"], k);
    assert.deepEqual([...card.querySelectorAll("picture source")].map((s) => s.type), ["image/avif", "image/webp"], k);
    for (const s of card.querySelectorAll("picture source")) assert.match(s.getAttribute("srcset"), /-300\.\w+ 300w, \/fleet\/.+-400\.\w+ 400w$/, k);
  }
});

check("the VIP First Class SUV card follows the Business Premium SUV card with its seats, bags and child seat limits, its name, model line, VIP_NOTE, an empty price and its own studio photo, a New tag right before the name span and outside it, which book.css draws above the name or, in a desktop window 800 px tall or less, on the photo, and its pill third, the same on the six full forms, and a /book?class=vip link chooses it", () => {
  const card = form.querySelector('label[for="bk-c-vip"]'), premium = form.querySelector('label[for="bk-c-premium"]');
  assert.ok(card.previousElementSibling === premium && card.nextElementSibling === form.querySelector('label[for="bk-c-first"]'), "right after the Business Premium SUV card, before First Class");
  assert.deepEqual({ ...card.dataset }, { ...premium.dataset }, "the seats, luggage chart and child seat limits of the Business Premium SUV");
  assert.deepEqual([CLASSES.vip.seats, CLASSES.vip.bags, LUGGAGE_FITS.vip, CHILD_SEAT_LIMITS.vip], [CLASSES.premium.seats, CLASSES.premium.bags, LUGGAGE_FITS.premium, CHILD_SEAT_LIMITS.premium]);
  assert.ok(card.firstElementChild === $("bk-c-vip") && $("bk-c-vip").matches('input[type=radio][name=class][value="vip"]:not([data-v])') && !$("bk-c-vip").checked);
  assert.deepEqual([...card.children].map((c) => `${c.tagName.toLowerCase()} ${c.getAttribute("class") || ""}`.trim()), ["input", "picture", "span bk-card__tag", "span bk-card__name", "span bk-card__model", "span bk-card__cap", "span bk-card__bags", "span bk-card__note", "span bk-card__price", "svg icon bk-card__check"]);
  const tag = card.querySelector(".bk-card__tag");
  assert.equal(tag.outerHTML, '<span class="bk-card__tag" aria-hidden="true">New</span>');
  assert.ok(tag.previousElementSibling.tagName === "PICTURE" && tag.nextElementSibling === $("bk-n-vip") && !$("bk-n-vip").contains(tag), "pay.js reads the name span for Changed to ..., so the tag stays outside it");
  assert.deepEqual([$("bk-n-vip").textContent, $("bk-m-vip").textContent, card.querySelector(".bk-card__note").textContent], [CLASSES.vip.name, VEHICLES[CLASS_DEFAULT_VEHICLE.vip].model, VIP_NOTE]);
  assert.deepEqual([CLASSES.vip.name, VEHICLES.vip.model, VIP_NOTE], ["VIP First Class SUV", "2026 or 2027 Cadillac Escalade ESV", "The latest model."]);
  assert.equal($("bk-p-vip").textContent, "", "no static price, the live total comes after a search");
  const img = card.querySelector("picture > img");
  assert.deepEqual(["src", "width", "height", "alt", "loading", "decoding"].map((a) => img.getAttribute(a)), ["/fleet/vip-escalade-card-300.webp", "960", "1192", "Black 2026 Cadillac Escalade ESV in a white studio", "lazy", "async"]);
  assert.deepEqual([...card.querySelectorAll("picture source")].map((x) => [x.type, x.getAttribute("srcset"), x.getAttribute("sizes")]), ["avif", "webp"].map((f) => [`image/${f}`, `/fleet/vip-escalade-card-300.${f} 300w, /fleet/vip-escalade-card-400.${f} 400w`, "(min-width: 600px) 128px, 96px"]));
  for (const w of [300, 400]) for (const f of ["avif", "webp"]) assert.ok(statSync(join(ROOT, "fleet", `vip-escalade-card-${w}.${f}`)).size > 0, `vip-escalade-card-${w}.${f}`);
  assert.equal(premium.querySelector("picture > img").getAttribute("src"), "/fleet/cadillac-escalade-card-300.webp", "the Business Premium SUV keeps its photo");
  assert.deepEqual([...$("bk-pills").children].slice(1, 4).map((b) => [b.dataset.c, b.firstElementChild.textContent, b.lastElementChild.id, b.lastElementChild.textContent]), [["premium", "Business Premium SUV", "bk-pp-premium", ""], ["vip", "VIP First Class SUV", "bk-pp-vip", ""], ["first", "First Class", "bk-pp-first", ""]]);
  assert.doesNotMatch([card.textContent, img.alt, $("bk-pills").textContent].join(" "), /[\u2013\u2014;]|2026-2027/);
  const src = parts["book.html"].slice(parts["book.html"].indexOf('<label class="bk-card" for="bk-c-vip"'), parts["book.html"].indexOf("</label>", parts["book.html"].indexOf('for="bk-c-vip"')) + 8);
  assert.ok(src.endsWith("</label>") && src.includes("bk-card__tag"));
  for (const h of HOSTS) assert.deepEqual([parts[h].split(src).length - 1, parts[h].split('data-c="vip"').length - 1], [1, 1], h);
  const css = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^book\.[A-Za-z0-9_-]+\.css$/.test(n))}`);
  assert.ok(css.includes(".bk-card__tag{grid-area:1/2/2/-2;place-self:start;padding:2px 8px;border-radius:999px;background:var(--gold-100);font:var(--c5);color:var(--ink-2);pointer-events:none}\n.bk-card__tag+.bk-card__name{padding-top:26px}"), "the tag sits above the name in the name's own columns at every width");
  assert.ok(css.includes("@media (min-width:1024px) and (max-height:800px){.bk-cards{gap:6px}.bk[data-step$=s]{row-gap:12px}.bk-card__tag{grid-area:1/1/4/2;place-self:end start;z-index:1;margin:0 0 6px 10px}.bk-card__tag+.bk-card__name{padding-top:0}.bk-card__tag~.bk-card__price>*{grid-area:auto;align-self:auto}.bk-card>.bk-card__note{margin-top:0}}"), "in a desktop window 800 px tall or less the tag sits on the photo, the price and its scope take their own rows again and the card lines close up, so the first four class prices stay in the first screen");
  assert.ok(css.includes("@media (min-width:1024px){.bk-card__tag~.bk-card__price>*{grid-area:1/1}.bk-card__tag~.bk-card__price>.bk-scope{align-self:end}}"), "on desktop the price and its scope share the name row of a card with a tag, the scope at its foot, so both rides sits right under the price");
  assert.deepEqual([...css.matchAll(/\.bk\[data-step=options\] \.bk-pills\{position:fixed;[^}]*\}/g)].map((m) => [/;display:flex;gap:12px;/.test(m[0]), /grid-template/.test(m[0])]), [[true, false], [true, false]], "both pill bar rules hold the seven pills on one flex row, with no grid columns to outgrow");
  assert.equal(css.split(".bk-pill{display:flex;flex:1 1 auto;align-items:center;justify-content:center;min-width:0;min-height:40px;padding:2px 8px;").length - 1, 2, "each pill takes its share of the bar by the length of its name");
  assert.ok(css.includes("@media (min-width:1366px){.bk[data-step=options] .bk-pills{gap:6px}.bk-pill{flex-direction:column;padding-inline:3px;font-size:12px}"), "from 1366 px the seven names and prices fit one line each");
  const pay = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^pay\.[A-Za-z0-9_-]+\.js$/.test(n))}`);
  const link = /\/\^\(([a-z|]+)\)\$\/\.test\(q\.class\)&&\(QC=q\.class\)/.exec(pay);
  assert.deepEqual(link && link[1].split("|"), Object.keys(CLASSES), "a /book?class= link may choose every class, the VIP First Class SUV third");
});

check("each Sprinter row follows VEHICLES like a class row: a radio whose value is its Sprinter, the seats of that Sprinter, its 4-hour minimum, its own luggage with its spoken form, 3 bags in the Jet Sprinter, 4 in each Limo Sprinter and the class luggage or one small bag per seat in the other two, the owner's photo of it, an empty price and the check, shown with and without JavaScript, with no Luxury Sprinter row and no picker to show", () => {
  const FEW = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };
  for (const v of VANS) {
    const card = form.querySelector(`label[for="bk-c-${v}"]`), radio = $(`bk-c-${v}`), seats = VEHICLES[v].seats;
    assert.ok(card.matches("label.bk-card:not(.bk-js-only)") && card.firstElementChild === radio && radio.matches(`input[type=radio][name=class][value="${v}"][data-v="${v}"]`) && !radio.checked, v);
    assert.deepEqual([card.dataset.seats, card.dataset.min, card.dataset.fits], [String(seats), String(VEHICLES[v].minHours), FEW[v] ? `${FEW[v]},0,0` : `10,0,2 0,0,${seats}`], v);
    assert.deepEqual([radio.getAttribute("aria-labelledby"), radio.getAttribute("aria-describedby")], [`bk-n-${v} bk-p-${v}`, `bk-m-${v} bk-s-${v} bk-b-${v} bk-o-${v}`], v);
    assert.deepEqual([nt($(`bk-n-${v}`).textContent), nt($(`bk-m-${v}`).textContent), $(`bk-m-${v}`).previousElementSibling === $(`bk-n-${v}`)], [VEHICLES[v].name, CLASSES.sprinter.name, true], v);
    const cap = $(`bk-s-${v}`), bags = $(`bk-b-${v}`);
    assert.deepEqual([nt(cap.querySelector('[aria-hidden="true"]:not(svg)').textContent), nt(cap.querySelector(".sr-only").textContent), !!cap.querySelector('use[href="#i-user"]')], [String(seats), `Up to ${seats} passengers`, true], v);
    assert.deepEqual([nt(bags.querySelector('[aria-hidden="true"]:not(svg)').textContent), nt(bags.querySelector(".sr-only").textContent), [...bags.querySelectorAll('[aria-hidden="true"]:not(svg) > span.nowrap')].map((n) => n.textContent)], FEW[v] ? [`${FEW[v]} bags`, `${FEW[v]} bags`, [`${FEW[v]} bags`]] : ["10 large, 2 small", "10 large and 2 small bags", ["10 large,", "2 small"]], v);
    assert.deepEqual([$(`bk-p-${v}`).matches("span.bk-card__price"), $(`bk-p-${v}`).textContent, !!card.querySelector('svg.bk-card__check use[href="#i-check"]')], [true, "", true], v);
    const img = card.querySelector("picture > img");
    assert.ok(VAN_PHOTOS[v] && card.querySelectorAll(".bk-ph").length === 0, v);
    const [slug, alt] = VAN_PHOTOS[v];
    assert.deepEqual([img.getAttribute("src"), img.getAttribute("width"), img.getAttribute("height"), img.getAttribute("alt"), img.getAttribute("loading"), img.getAttribute("decoding")], [`/fleet/${slug}-300.webp`, "960", "1192", alt, "lazy", "async"], v);
    assert.deepEqual([...card.querySelectorAll("picture source")].map((s) => [s.type, s.getAttribute("srcset")]), ["avif", "webp"].map((f) => [`image/${f}`, `/fleet/${slug}-300.${f} 300w, /fleet/${slug}-400.${f} 400w`]), v);
    for (const w of [300, 400]) for (const f of ["avif", "webp"]) assert.ok(statSync(join(ROOT, "fleet", `${slug}-${w}.${f}`)).size > 0, `${slug}-${w}.${f}`);
  }
  assert.equal(form.querySelector('label[for="bk-c-sprinter"]'), null, "no Luxury Sprinter row");
  assert.ok(form.querySelector('label[for="bk-c-sprinter-white-limo"]').nextElementSibling === $("bk-coach-mini") && $("bk-coach-mini").nextElementSibling === $("bk-coach-standard") && $("bk-coach-standard").nextElementSibling === $("bk-coach-large") && $("bk-coach-large").nextElementSibling === $("e-class"));
  const pay = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^pay\.[A-Za-z0-9_-]+\.js$/.test(n))}`);
  assert.ok(pay.includes('tg(F,"is-js",1);N("c-sprinter")?.parentNode.remove();Z("[name=class][data-v]",i=>i.value="sprinter",F);'), "with JavaScript each Sprinter radio posts class=sprinter again, with its key in the hidden select");
  const css = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^book\.[A-Za-z0-9_-]+\.css$/.test(n))}`);
  assert.ok(css.includes(".bk-card :is(picture,.bk-ph){position:relative;grid-area:1/1/4/2;") && /@media \(forced-colors:active\)\{\n(?:[^@]|@supports not selector\(:has\(\*\)\)\{)*\n\.bk-ph\{border:1px solid CanvasText\}\n/.test(css) && css.includes("@media (scripting:none){\n.bk .bk-js-only,") && css.includes("@media (scripting:enabled){\n.bk.bk [data-show]:not(.is-shown),.bk.bk .bk-nojs,"), "the plain panel takes the place of a photo and keeps an outline in forced colors, the Sprinter rows hide without JavaScript and the picker hides with it");
  for (const h of HOSTS) assert.equal(parts[h].split('data-v="').length - 1, VANS.length, h);
  for (const h of HOSTS) assert.equal([...parts[h].slice(parts[h].indexOf('id="bk-cards"'), parts[h].indexOf("</fieldset>", parts[h].indexOf('id="bk-cards"'))).matchAll(/<input type="radio" id="([^"]+)" name="class"/g)].map((m) => m[1]).at(-1), "bk-c-sprinter-white-limo", `${h}: no radio is removed at start, so restored radio states keep their order`);
});

check("the summary card: wait line, choice, route list, price section with the later-charges list and the policy line, then the request blocks in REASONS order, the three ways to finish, the T6 list and the form error", () => {
  assert.ok($("bk-side").matches('aside.bk-side[aria-label="Your booking"]'));
  assert.ok($("bk-choice").matches("p.bk-choice") && $("bk-choice").textContent === "");
  assert.ok($("bk-route").matches("ol.bk-route[hidden]") && $("bk-route-n").matches("p.bk-route__note[hidden]"));
  assert.ok($("bk-result").matches("div.bk-result:not([aria-live])") && $("bk-result").contains($("price")) && !$("bk-side").contains($("quote")) && $("bk-act").contains($("quote")));
  assert.ok($("q-edit").matches("button.bk-link.bk-js-only[type=button]") && $("q-edit").parentElement === $("q-unplaced") && nt($("q-edit").textContent) === "Edit trip");
  assert.ok($("price").matches('section.bk-price[hidden][aria-labelledby="price-h"]') && nt($("price-h").textContent) === "Your price" && $("price-h").tagName === "H3");
  assert.ok($("price-h").parentElement.matches("div.bk-prh") && $("price-h").parentElement.contains($("price-more")), "the Your price heading row has its own class, so the photo tile rules never style it");
  for (const h of HOSTS) assert.doesNotMatch(parts[h], /class="bk-ph"/, h);
  assert.ok($("price-lines").matches("table.bk-lines > tbody") && $("price-lines").children.length === 0);
  assert.equal(nt($("price-total").closest("tr").querySelector("th[scope=row]").textContent), "Total");
  assert.ok($("price-total").closest("tfoot"));
  assert.ok($("price-notes").matches("ul.bk-later"));
  assert.deepEqual([$("price-notes").dataset.airport, $("price-notes").dataset.hourly, $("price-notes").dataset.outside, $("price-notes").textContent], [NOTES.included + "|" + POLICY.later.airport, POLICY.later.hourly, POLICY.later.outside, ""]);
  assert.deepEqual([$("price-notes").dataset.returnFlat, $("price-notes").dataset.outFlat], [NOTES.returnFlat + "|" + POLICY.later.returnFlat, NOTES.outFlat + "|" + POLICY.later.outFlat], "the notes of a round trip with stops whose return, or whose ride out, is at the flat airport rate");
  assert.deepEqual([$("price-notes").dataset.distance, $("price-notes").dataset.waiting], [POLICY.later.distance, POLICY.later.waiting], "while a trip priced by distance loads, the note leaves tolls out until the answer says whether they are in the price");
  assert.equal($("price-notes").dataset.allIn, NOTES.flatTolled + "|" + POLICY.later.waiting, "a one-way trip in the Executive Sedan, a Business SUV, the Business Premium SUV or First Class loads with the notes of an all-in price");
  assert.equal($("quote").getAttribute("aria-label"), "Booking request");
  const blocks = [...$("quote").querySelectorAll("div.bk-q")];
  assert.deepEqual(blocks.map((b) => b.id), [...Object.keys(REASONS).flatMap((r) => (REASONS[r].short ? [`q-${r}`, `q-${r}-short`] : [`q-${r}`])), "q-error", "q-busy"]);
  for (const [r, { group, text, short }] of Object.entries(REASONS)) {
    assert.equal(nt($(`q-${r}`).querySelector("h3").textContent), HEADINGS[group], r);
    assert.equal(nt($(`q-${r}`).querySelector("p").textContent), text, r);
    if (short) assert.deepEqual([nt($(`q-${r}-short`).querySelector("h3").textContent), nt($(`q-${r}-short`).querySelector("p").textContent), $(`q-${r}-short`).children.length], [HEADINGS[group], short, 2], `${r} without the hourly sentence, for a pickup outside New York City without javascript`);
  }
  assert.deepEqual(Object.keys(REASONS).filter((r) => REASONS[r].short), ["no-airport"]);
  assert.equal(nt($("q-error").querySelector("h3").textContent), HEADINGS[ERROR_BLOCK.group]);
  assert.equal(nt($("q-error").querySelector("p").textContent), ERROR_BLOCK.text);
  assert.deepEqual([nt($("q-busy").querySelector("h3").textContent), nt($("q-busy").querySelector("p").textContent), $("q-busy").children.length, $("q-busy").previousElementSibling.id], [HEADINGS[ERROR_BLOCK.group], ERROR_BLOCK.busy, 2, "q-error"], "a busy answer without javascript lands on its own block that says to try again in a minute");
  assert.ok($("q-retry").matches("button.btn.btn--sm.bk-js-only[type=button]") && $("q-retry").parentElement === $("q-error") && nt($("q-retry").textContent) === "Try again");
  assert.ok($("q-fix").matches("button.btn.btn--sm.btn--ghost.bk-js-only[type=button][hidden]") && $("q-fix").nextElementSibling === $("bk-qnotes-f") && $("bk-qnotes-f").nextElementSibling === null && $("q-fix").textContent === "");
  assert.ok($("quote").nextElementSibling === $("q-body") && $("bk-result").nextElementSibling === $("bk-go") && $("bk-go").nextElementSibling === $("bk-policy") && $("bk-side").contains($("bk-go")), "the request steps follow the request blocks, the buttons follow the price in the summary card");
  assert.ok($("q-body").matches('ol.next[role="list"]'));
  assert.deepEqual([...$("q-body").children].map((li) => [nt(li.querySelector("b").textContent), nt([...li.querySelector("span").childNodes].filter((n) => !(n.classList && n.classList.contains("bk-nojs"))).map((n) => n.textContent).join(""))]), [["Send us the trip", "By email or WhatsApp, with everything you entered."], ["We reply with the fare and a payment link", "We answer 24 hours a day, every day."], ["Pay when you're ready", "Nothing is booked until you pay."]]);
  assert.deepEqual([...$("q-body").children[0].querySelectorAll("span > span")].map((s) => [s.className, nt(s.textContent)]), [["bk-js-only", "By email or WhatsApp, with everything you entered."], ["bk-nojs", "By email or WhatsApp. Put the pickup, drop-off, date, time and any child seats or pets in the message."]]);
  assert.ok($("q-retry").matches("button.btn.btn--sm.btn--ghost.bk-js-only"), "Try again is the outline button, so Email to reserve stays the one gold control of the block");
  assert.deepEqual([$("q-mail").className, $("q-mail").getAttribute("href"), !!$("q-mail").querySelector('use[href="#i-mail"]'), nt($("q-mail").textContent)], ["btn btn--ghost", "mailto:info@nycluxride.com", true, "Email us"]);
  assert.deepEqual([$("q-mail"), $("q-wa")].map((a) => [a.parentElement.className, a.querySelector(":scope > span.sr-only").textContent]), [["bk-alt", " us"], ["bk-alt", " us"]], "the two half-width buttons read Email and WhatsApp and keep their full names");
  assert.ok($("q-mail").parentElement.previousElementSibling === $("bk-fix") && $("bk-fix").previousElementSibling === $("bk-submit") && !/reserve|without paying/i.test($("bk-go").textContent), "no reserve without paying line or buttons under Book and pay online");
  assert.ok($("bk-fix").matches("button.btn.bk-js-only[type=button][hidden]:not(.btn--ghost)") && $("bk-fix").textContent === "" && $("bk-bar-fix").matches("#bk-bar > button.btn[type=button]:not(.btn--ghost)") && $("bk-bar-fix").previousElementSibling === $("bk-bar-mail") && $("bk-bar-fix").textContent === "", "the fix of a car that cannot take the trip is the gold button by the price and in the bar, empty until a reason has one");
  assert.deepEqual([$("q-wa").className, $("q-wa").getAttribute("href"), $("q-wa").hasAttribute("data-wa"), $("q-wa").getAttribute("target"), $("q-wa").getAttribute("rel"), !!$("q-wa").querySelector('use[href="#i-whatsapp"]'), nt($("q-wa").textContent)], ["btn btn--ghost", "https://wa.me/16467750556", false, "_blank", "noopener", true, "WhatsApp us"]);
  assert.equal($("q-call"), null);
  assert.ok($("q-sent").matches('div.notice.bk-js-only[role="status"][hidden]') && $("q-sent").textContent === "");
  assert.equal($("bk-policy").innerHTML, `${P1_TERMS} <a class="lnk" href="/rates#policies" target="_blank" rel="noopener">Cancellation, <span class="nowrap">no-show</span> and waiting <span class="nowrap">terms${ICON("i-external")}</span><span class="sr-only"> (opens in a new tab)</span></a>`);
  assert.equal(P1_TERMS, "Free cancellation up to 24 hours before pickup.");
  assert.equal(nt($("bk-policy").querySelector("a").textContent), `${POLICY.link} (opens in a new tab)`);
  assert.ok(parts["book.html"].includes(CONSENT), "the consent line and its two links in a new tab");
  assert.ok($("bk-next").matches('button.btn.bk-js-only[type=button][aria-describedby="bk-nopay"]') && nt($("bk-next").textContent) === "Continue" && !$("bk-next").querySelector("svg"));
  assert.ok($("bk-nopay").matches("p.bk-nopay.sr-only") && nt($("bk-nopay").textContent) === "Next you add your details. Then you pay on a Stripe payment page.");
  assert.ok($("bk-submit").matches('button.btn[type=submit][aria-describedby="bk-consent"]') && nt($("bk-submit").textContent) === "Book and pay online" && $("bk-submit").firstElementChild.matches("svg.icon") && $("bk-submit").querySelector('use[href="#i-lock"]'));
  assert.ok($("bk-terms").matches('details.bk-terms[data-show="details"]:not([open])') && $("bk-terms").previousElementSibling === $("bk-consent") && nt($("bk-terms").querySelector(":scope > summary").textContent) === "Free cancellation up to 24 hours before pickup");
  assert.deepEqual([...$("bk-terms").querySelectorAll(":scope > p")].map((p) => nt(p.textContent)), [`${POLICY.cancel} ${POLICY.howTo}`, "Stripe emails your receipt with your reference. We confirm your car and driver in writing before your ride."], "the full cancellation charges, how to change and what happens after payment stay word for word next to the pay button");
  assert.ok($("bk-hp").parentElement.matches('div.bk-hp[aria-hidden="true"]'));
  assert.deepEqual(["name", "type", "tabindex", "autocomplete"].map((a) => $("bk-hp").getAttribute(a)), ["nlr_hp", "text", "-1", "off"]);
  assert.ok($("bk-nonce").matches("input[type=hidden][name=nonce]"));
});

check("step 2: the step count, Your trip with Edit trip on top, the error summary, Someone else is riding, passenger fields first, labels, one hint on the mobile number, helper slots, the sign card and the notes toggle", () => {
  assert.ok($("bk-det").matches('section.bk-det[data-show="details"][aria-labelledby="bk-det-h"]'));
  assert.ok($("bk-back").matches("button.bk-link.bk-js-only[type=button]") && nt($("bk-back").textContent) === "Back to vehicles" && $("bk-back").querySelector('use[href="#i-arrow"]'));
  assert.ok($("bk-det-h").matches('h2[tabindex="-1"]') && $("bk-det-h").innerHTML === '<span class="bk-stepno">Step 2 of 2</span><span class="bk-stepq">Send us the trip</span> Details and payment' && $("bk-check").previousElementSibling === $("bk-det-h"));
  assert.equal($("bk-check").outerHTML, '<section class="bk-trip bk-js-only" id="bk-check" data-show="details" aria-labelledby="bk-check-h"><h3 id="bk-check-h">Your trip</h3><button class="lnk-btn" id="bk-check-edit" type="button" data-c="trip">Edit trip</button><ol class="bk-trip__route" id="bk-check-route"></ol><dl class="bk-trip__rows" id="bk-check-rows"></dl></section>');
  assert.ok($("bk-errs").matches("div.bk-errs[hidden]") && $("bk-errs").textContent === "");
  assert.equal($("bk-who").outerHTML, '<div class="field bk-who" id="bk-who"><input type="checkbox" id="bk-r-other" name="rider" value="other"><label for="bk-r-other">Someone else is riding</label></div>', "one checkbox, unchecked: the booker rides unless it is checked");
  assert.ok($("bk-who").nextElementSibling === $("e-rider") && $("e-rider").nextElementSibling === $("bk-pname-f"));
  assert.equal($("bk-who").querySelector(".bk-tile, .bk-tile__s"), null);
  assert.ok($("bk-reach").matches("fieldset.bk-seg") && nt($("bk-reach").querySelector("legend").textContent) === "How should we contact you?");
  assert.deepEqual([...$("bk-reach").querySelectorAll("input")].map((i) => [i.id, i.name, i.value, i.checked, nt(i.parentElement.textContent)]), [["bk-reach-phone", "reach", "phone", true, "Phone"], ["bk-reach-wa", "reach", "whatsapp", false, "WhatsApp"]]);
  const f = (id) => { const c = $(id); return [nt(form.querySelector(`label[for="${id}"]`).textContent), c.getAttribute("type"), c.getAttribute("maxlength"), c.getAttribute("autocomplete"), c.getAttribute("placeholder"), c.getAttribute("aria-describedby"), c.getAttribute("enterkeyhint"), c.getAttribute("autocapitalize")]; };
  assert.deepEqual(f("bk-name"), ["Your full name", "text", "80", "name", "", null, "next", "words"]);
  assert.deepEqual(f("bk-email"), ["Your email", "email", "254", "email", "name@example.com", null, "next", null]);
  assert.deepEqual([$("bk-email").getAttribute("inputmode"), $("bk-email").getAttribute("spellcheck")], ["email", "false"]);
  assert.deepEqual(f("bk-phone"), ["Your mobile number", "tel", "32", "tel", "For example 212 555 0100", "bk-phone-h", "next", null]);
  const mail = new RegExp(`^(?:${$("bk-email").getAttribute("pattern")})$`, "v");
  for (const [text, ok] of [["a.b+c@mail.example.co", true], ["o'neil@example.ie", true], ["a_b-c.d%e@example.com", true], ["john..doe@example.com", false], [".john@example.com", false], ["john.@example.com", false], ["ana@example", false]]) assert.equal(mail.test(text), ok, text);
  assert.deepEqual(["bk-phone", "bk-pphone"].map((id) => $(id).getAttribute("pattern")), ["[+ \\(\\).\\-]*(?:[0-9][+ \\(\\).\\-]*){4,15}", "[+ \\(\\).\\-]*(?:[0-9][+ \\(\\).\\-]*){4,15}"]);
  assert.equal($("bk-phone").getAttribute("inputmode"), "tel");
  assert.deepEqual(f("bk-pname"), ["Passenger's full name (if someone else is riding)", "text", "80", null, "", null, "next", "words"]);
  assert.deepEqual(f("bk-pphone"), ["Passenger's mobile number (if someone else is riding)", "tel", "32", null, "For example 212 555 0100", "bk-other-h", "next", null]);
  assert.ok($("bk-other-h").matches('p.bk-mrow__x[data-show="other"]') && $("bk-other-h").previousElementSibling === $("bk-pphone-f"));
  assert.deepEqual([...$("bk-other-h").children].map((e) => [e.className, nt(e.textContent)]).concat([[nt($("bk-other-h").lastChild.previousSibling.textContent)], [$("bk-other-n").textContent]]), [["bk-nojs", "If someone else is riding, your driver contacts them on the day of the ride."], ["bk-js-only", "Your driver contacts the passenger on the day of the ride."], ["bk-cc-h", "Outside the US, start their number with + and the country code."], ["Your confirmation, receipt and any changes go to your email."], ["the passenger"]]);
  assert.ok($("bk-other-h").lastChild === $("bk-other-h").querySelector(".bk-cc-h"), "the passenger note ends with how to type a number from another country");
  assert.deepEqual([...$("bk-phone-h").childNodes].map((n) => [n.nodeName, n.className, n.textContent]), [["SPAN", "", "We use this number to arrange your pickup."], ["SPAN", "bk-cc-h", " Outside the US, start with + and the country code."]], "the first sentence hides when someone else rides, the second shows only without the picker");
  assert.deepEqual(f("bk-dflight"), ["Flight number (optional)", "text", "20", null, "For example DL 1234", null, "next", "characters"]);
  assert.deepEqual(f("bk-sign"), ["Name for the sign (meet and greet)", "text", "45", null, "", "bk-sign-h", "next", "words"]);
  assert.deepEqual([nt(form.querySelector('label[for="bk-notes"]').textContent), $("bk-notes").tagName, $("bk-notes").getAttribute("maxlength"), $("bk-notes").getAttribute("rows"), $("bk-notes").getAttribute("aria-describedby"), $("bk-notes").getAttribute("enterkeyhint")], ["Notes for your driver (optional)", "TEXTAREA", "500", "3", "bk-notes-h", "done"]);
  assert.deepEqual(["bk-phone-h", "bk-sign-h", "bk-notes-h"].map((id) => $(id).matches("p.field__hint:not(.bk-e)") && nt($(id).textContent)), ["We use this number to arrange your pickup. Outside the US, start with + and the country code.", "Your driver holds a sign with this name inside the terminal. Leave it blank to use the rider's name.", "For example each child's age, weight and height, your dog's size or large luggage."]);
  assert.deepEqual([...$("bk-det").querySelectorAll("p.field__hint:not(.bk-e,.bk-js-only)")].filter((h) => !$("bk-tipd").contains(h)).map((h) => h.id), ["bk-phone-h", "bk-notes-h"], "the details hold one hint before the notes open");
  assert.deepEqual([...$("bk-tipd").querySelectorAll("p.field__hint:not(.bk-e,.bk-js-only)")].map((h) => h.id), ["bk-tipamt-h", "bk-tipd-n"], "the tip dialog holds the amount hint and the code note");
  assert.deepEqual([["bk-email-s", $("bk-email")], ["bk-phone-s", $("bk-phone-h")], ["bk-pphone-s", $("bk-pphone").parentElement]].map(([s, p]) => $(s).matches("p.field__hint.bk-js-only[hidden]") && $(s).previousElementSibling === p && $(s).textContent === ""), [true, true, true]);
  assert.ok($("bk-pphone").parentElement.matches("div.bk-row.bk-tel"), "the passenger hint slot follows the number row");
  assert.equal($("bk-signcard").outerHTML, '<div class="bk-signcard bk-js-only" id="bk-signcard" aria-hidden="true"><span id="bk-signname"></span></div>');
  assert.equal($("bk-signcard").previousElementSibling, $("bk-sign-h"));
  assert.deepEqual(["type", "aria-expanded", "aria-controls", "aria-describedby"].map((a) => $("bk-notes-add").getAttribute(a)).concat(nt($("bk-notes-add").textContent), $("bk-notes-add").className), ["button", "false", "bk-notes-f", null, "Add a note", "lnk-btn bk-js-only"]);
  assert.ok(!$("bk-det").contains($("bk-terms")) && $("bk-go").contains($("bk-terms")), "the fine print sits with the pay button");
  assert.deepEqual([$("bk-pname-f").dataset.show, $("bk-pphone-f").dataset.show, $("bk-dflight-f").dataset.show, $("bk-sign-f").dataset.show], ["other", "other", "from-airport", "meet"]);
  assert.ok($("bk-dflight-f").matches(".field.bk-js-only"));
  for (const [end, label, leg] of [["from", "Pickup terminal", "drop-off"], ["to", "Drop-off terminal", "pickup"]]) assert.equal($(`bk-${end}-term-f`).outerHTML, `<div class="field bk-js-only" id="bk-${end}-term-f" data-show="${end}-term"><label for="bk-${end}-term">${label}</label><select id="bk-${end}-term"></select><p class="field__hint bk-js-only" data-show="return">Your return ${leg} uses this terminal too.</p></div>`, "the terminal choice has no name, so it adds no form field and its choice goes into the place text, and on a round trip it says the return uses the same terminal");
  assert.deepEqual([...$("bk-det").querySelectorAll("[required]")].filter((c) => !$("bk-tip").contains(c)), [], "no rider detail is required by the browser, only the tip choice in the dialog");
});

check("both mobile numbers have a country select that ships with only United States +1, named for screen readers, and book.html alone holds the 244 countries in a template right after the form (owner request 3)", () => {
  for (const [id, name, label, face] of [["bk-phone-cc", "phone_cc", "Country code", "bk-phone-face"], ["bk-pphone-cc", "pphone_cc", "Passenger's country code", "bk-pphone-face"]]) {
    const s = $(id), l = form.querySelector(`label[for="${id}"]`);
    assert.ok(s.matches(`select[name="${name}"]`) && s.parentElement.matches("span.bk-cc") && s.parentElement.parentElement.matches("div.bk-row.bk-tel"), id);
    assert.deepEqual([...s.options].map((o) => [o.value, o.textContent, o.selected]), [["US", "United States +1", true]], id);
    assert.ok(l.matches("label.sr-only") && l.parentElement === s.parentElement && nt(l.textContent) === label, id);
    assert.equal($(face).outerHTML, `<span class="bk-cc__face" id="${face}" aria-hidden="true"><span class="bk-cc__flag">\u{1F1FA}\u{1F1F8}</span><span>+1</span></span>`);
    assert.ok(s.nextElementSibling === $(face) && s.parentElement.nextElementSibling === $(id.replace("-cc", "")), "the select comes right before its number, so it is the tab stop before it");
    assert.equal(s.hasAttribute("autocomplete"), false, "no tel-country-code autofill, which would pick the first +1 country");
  }
  const t = $("bk-cc");
  assert.ok(t && t.tagName === "TEMPLATE" && t.previousElementSibling === form && doc.querySelectorAll("template").length === 1, "one template right after the form");
  const want = COUNTRIES.map(([iso, n, dial]) => [iso, `${n} +${dial}`, MAIN_BY_DIAL[dial] === iso, iso in TRUNK ? TRUNK[iso] : null, iso === "US"]);
  assert.deepEqual([...t.content.children].map((o) => [o.tagName, o.value, o.textContent, o.hasAttribute("data-main"), o.hasAttribute("data-t") ? o.getAttribute("data-t") : null, o.hasAttribute("selected")]), want.map((w) => ["OPTION", ...w]));
  assert.equal(want.length, 244);
  assert.ok(!doc.body.textContent.includes("Afghanistan") && !doc.body.textContent.includes("United Kingdom +44"), "the country names are not page text");
  assert.deepEqual(all.filter((f) => f !== "book.html" && read(f).includes('id="bk-cc"')), []);
});

check("every ERRORS code has its message with the exact text in the place of its control, plus the browser-only messages", () => {
  const after = (id, prev) => () => $(id).previousElementSibling === $(prev);
  const where = { code: "bk-code-in", tip_amount: "bk-tipamt-f", trip_type: after("e-trip_type", "bk-mode"), from: "bk-from-f", to: "bk-to-f", "same-place": after("e-same-place", "bk-to-pop"), date: "bk-date-f", "date-past": "bk-date-f", "return-date": "bk-rdate-f", passengers: "bk-pax-f", hours: "bk-hours-f", class: "bk-cards", "sprinter-notice": after("e-sprinter-notice", "e-class"), "first-notice": after("e-first-notice", "e-sprinter-notice"), vehicle: "bk-vehicle-f", "sprinter-hours": "bk-hours-f", child_seats: "bk-kids", dogs: "bk-pets", bags: "bk-bags", flight: "bk-flight-f", return_flight: "bk-rflight-f", tip: () => $("bk-tipd").contains($("e-tip")) && $("e-tip").nextElementSibling === $("bk-tip"), form: after("e-form", "q-sent"), rider: after("e-rider", "bk-who"), reach: after("e-reach", "bk-reach"), name: "bk-name-f", email: "bk-email-f", phone: "bk-phone-f", pname: "bk-pname-f", pphone: "bk-pphone-f" };
  assert.deepEqual(Object.keys(where).sort(), Object.keys(ERRORS).sort());
  for (const [code, { text }] of Object.entries(ERRORS)) {
    const p = $(`e-${code}`);
    assert.ok(p && p.matches("p.bk-e.field__hint"), code);
    assert.equal(nt(p.textContent), text, code);
    const w = where[code];
    assert.ok(typeof w === "function" ? w() : $(w).contains(p), `${code} placement`);
  }
  assert.ok($("e-form").querySelector('a[href="mailto:info@nycluxride.com"]') && $("e-form").querySelector('a[href="https://wa.me/16467750556"]') && !$("e-form").querySelector('a[href^="tel:"]') && $("bk-go").contains($("e-form")));
  assert.equal(nt($("e-stop1").textContent), "Add the address of stop 1, or remove the stop.");
  assert.equal(nt($("e-stop2").textContent), "Add the address of stop 2, or remove the stop.");
  assert.ok($("e-time").matches("p.bk-e.field__hint") && $("bk-time-f").contains($("e-time")) && nt($("e-time").textContent) === "Add a pickup time.");
  assert.equal(Object.keys(ERRORS).length, 30);
  assert.deepEqual([ERRORS["same-place"].field, ERRORS["same-place"].text], ["to_text", "The drop-off is the same as the pickup. Change one, or choose By the hour."]);
  const forms = all.filter((f) => read(f).includes('id="e-to"'));
  assert.equal(forms.length, 99);
  for (const f of forms) assert.equal(read(f).split(`<p class="bk-e field__hint" id="e-same-place">${ERRORS["same-place"].text}</p><p class="bk-e field__hint" id="e-to">${ERRORS.to.text}</p>`).length, 2, f);
  assert.ok($("bk-cards").contains($("e-sprinter-notice")) && $("e-sprinter-notice").nextElementSibling === $("e-first-notice") && $("e-first-notice").nextElementSibling === null, "the Sprinter and First Class notice messages close the vehicle cards");
  assert.ok($("e-dflight").matches("p.bk-e.field__hint") && $("e-dflight").previousElementSibling === $("bk-dflight") && nt($("e-dflight").textContent) === ERRORS.flight.text, "the step 3 flight number has its own message");
  assert.ok($("e-tip-amt").matches("p.bk-e.field__hint") && $("bk-tip-amt-f").contains($("e-tip-amt")) && nt($("e-tip-amt").textContent) === ERRORS.tip_amount.text, "the form's own amount has its own message, the text of the dialog's");
  for (const end of Object.keys(RETURN_ENDS)) assert.ok($(`bk-${end}-f`).contains($(`e-${end}-zip`)), end);
  assert.equal(form.querySelectorAll(".bk-e").length, Object.keys(ERRORS).length + 11);
});

check("without javascript the sign field opens with a link to the meet and greet price and ends with the name it needs, and the request blocks end with how to change the trip", () => {
  assert.equal($("bk-meet-n").outerHTML, `<p class="bk-nj" id="bk-meet-n"><a class="lnk" href="/rates#add-ons" target="_blank" rel="noopener">See the meet and greet price${EXT}</a></p>`);
  assert.equal($("bk-sign-n").outerHTML, '<p class="field__hint bk-nj" id="bk-sign-n">Add a name here or in Your full name.</p>');
  assert.ok($("bk-sign-f").firstElementChild === $("bk-meet-n") && $("bk-sign-f").lastElementChild === $("bk-sign-n") && $("bk-signcard").nextElementSibling === $("bk-sign-n"));
  assert.ok($("bk-goback").matches("p.bk-nojs") && $("bk-goback").parentElement === $("quote") && [...$("quote").children].indexOf($("bk-goback")) < [...$("quote").children].indexOf($("q-error")) && nt($("bk-goback").textContent) === "Press Back to change your trip.");
  for (const f of HOSTS) for (const id of ["bk-meet-n", "bk-sign-n", "bk-goback", "e-dflight"]) assert.equal(parts[f].split(`id="${id}"`).length, 2, `${f} ${id}`);
});

check("every input, select and textarea has a label, and the time selects hold four optgroups", () => {
  for (const id of ["bk-time", "bk-rtime"]) assert.deepEqual([...$(id).children].map((c) => c.tagName === "OPTGROUP" ? [c.label, c.children.length, c.firstElementChild.value, c.lastElementChild.value] : c.value), ["", ["Night", 36, "00:00", "05:50"], ["Morning", 36, "06:00", "11:50"], ["Afternoon", 36, "12:00", "17:50"], ["Evening", 36, "18:00", "23:50"]], id);
  const bad = [...form.querySelectorAll("input:not([type=hidden]), select, textarea")].filter((c) => !form.querySelector(`label[for="${c.id}"]`)).map((c) => c.id);
  assert.deepEqual(bad, []);
});

check("time selects: a placeholder then 144 times from 12:00 AM to 11:50 PM", () => {
  const want = [["", "Select a time"]];
  for (let m = 0; m < 1440; m += 10) {
    const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
    want.push([`${String(h).padStart(2, "0")}:${mm}`, `${h % 12 || 12}:${mm} ${h < 12 ? "AM" : "PM"}`]);
  }
  for (const id of ["bk-time", "bk-rtime"]) {
    assert.deepEqual([...$(id).options].map((o) => [o.value, o.textContent]), want, id);
    assert.equal($(id).value, "", id);
  }
  assert.equal(want.length, 145);
});

check("only the pickup, the date, the pickup time and the six tip choices are required", () => assert.deepEqual([...form.querySelectorAll("[required]")].map((c) => c.id), ["bk-from", "bk-date", "bk-time", "bk-t-0", "bk-t-25", "bk-t-20", "bk-t-15", "bk-t-10", "bk-t-custom"]));

check("every data-show token is one of the contract", () => {
  const vals = [...form.querySelectorAll("[data-show]")].map((w) => w.dataset.show);
  assert.deepEqual([...new Set(vals.filter((v) => !SHOW.includes(v)))], []);
  assert.deepEqual(SHOW.filter((v) => !vals.includes(v)), []);
  assert.deepEqual([...form.querySelectorAll(".is-shown")].map((e) => e.id), ["bk-to-f", "bk-adds"]);
  for (const f of HOURLY_HOSTS) assert.deepEqual([...new JSDOM(read(f)).window.document.querySelectorAll("#book-form .is-shown")].map((e) => e.id), ["bk-hours-f"], f);
});

for (const f of WIDGET) {
  const d = new JSDOM(read(f)).window.document;
  const fm = d.getElementById("book-form");
  check(`${f}: hours run from ${HOURS.min} to ${HOURS.max}${HOSTS.includes(f) ? ` and passengers from ${PASSENGERS.min} to ${PASSENGERS.max}` : ""}`, () => {
    assert.deepEqual([...d.getElementById("bk-hours").options].map((o) => [o.value, o.textContent]), Array.from({ length: HOURS.max - HOURS.min + 1 }, (_, i) => [`${HOURS.min + i}`, `${HOURS.min + i} hours`]));
    assert.equal(d.getElementById("bk-hours").value, `${HOURS.min}`);
    if (!HOSTS.includes(f)) return assert.equal(d.getElementById("bk-pax"), null);
    assert.deepEqual([...d.getElementById("bk-pax").options].map((o) => [o.value, o.textContent]), Array.from({ length: PASSENGERS.max - PASSENGERS.min + 1 }, (_, i) => [`${PASSENGERS.min + i}`, `${PASSENGERS.min + i}`]));
    assert.equal(d.getElementById("bk-pax").value, "1");
  });
  check(`${f}: no dollar figure, percent figure or USD in the static component, apart from the cancellation charges of POLICY.cancel once in #bk-terms and TIP_SHARE.form once in #bk-tip-h on a full booking form and, in the tip dialog, TIP_SHARE.form once in #bk-tipd-p, the four percent labels of TIP_PERCENTS in the owner's order and the hint built from TIP_CUSTOM.min, and never TIP_SHARE.field`, () => {
    const attrs = [...fm.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.value));
    const tipd = fm.querySelector("#bk-tipd");
    const text = nt(fm.textContent), next3 = fm.querySelector("#bk-terms"), tips = tipd ? nt(tipd.textContent) : "";
    assert.equal(text.split(POLICY.cancel).length, next3 ? 2 : 1);
    if (next3) assert.ok(nt(next3.textContent).includes(POLICY.cancel));
    const lead = fm.querySelector("#bk-tip-h");
    assert.equal(text.split(TIP_SHARE.form).length, (tipd ? 2 : 1) + (lead ? 1 : 0));
    assert.equal(text.split(TIP_SHARE.field).length, 1);
    assert.ok(!lead || nt(lead.textContent) === TIP_ASK.lead);
    assert.ok(!tipd || (text.includes(tips) && nt(tipd.querySelector("#bk-tipd-p").textContent).includes(TIP_SHARE.form)));
    const labels = tipd ? [...tipd.querySelectorAll("#bk-tip label")].map((l) => nt(l.textContent)).filter((t) => /\d/.test(t)) : [];
    assert.deepEqual(labels, tipd ? OWNER_TIPS.map((n) => `${n}%`) : []);
    const choices = tipd ? nt(tipd.querySelector("#bk-tip").textContent) : "";
    assert.equal(choices, tipd ? [TIP_ASK.none, ...labels, TIP_ASK.custom].join("") : "");
    const rest = tips.split(choices).join(" ").split(TIP_SHARE.form).join(" ").split(TIP_ASK.hint).join(" ");
    assert.equal(tips.split(TIP_ASK.hint).length, tipd ? 2 : 1);
    assert.equal([text.split(POLICY.cancel).join(" ").split(tips).join(" ").split(TIP_SHARE.form).join(" "), rest, ...attrs].join(" ").match(/\$\s*\d|\d\s*%|\bUSD\b/), null);
  });
  check(`${f}: no em dash, en dash or semicolon in the visible copy of the component`, () => {
    const attrs = [...fm.querySelectorAll("*")].flatMap((el) => ["alt", "aria-label", "placeholder", "title", "value"].map((a) => el.getAttribute(a) || ""));
    assert.equal([fm.textContent, ...attrs].join(" ").match(/[–—;]/), null);
  });
  check(`${f}: no inline script, style or handler and no comment inside the component`, () => {
    assert.doesNotMatch(parts[f], /<script|<style|\sstyle=|\son[a-z]+=|<!--/i);
  });
  check(`${f}: every a[data-wa] starts with https://wa.me/16467750556`, () => {
    const bad = [...d.querySelectorAll("a[data-wa]")].map((a) => a.getAttribute("href")).filter((h) => !h.startsWith("https://wa.me/16467750556"));
    assert.deepEqual(bad, []);
    assert.ok(d.querySelectorAll("a[data-wa]").length >= 2);
  });
}

const SCRIPT_PAGES = [...WIDGET, "booking-confirmed.html"];
const BLOCKING = ["book.html", "booking-confirmed.html"];
for (const f of SCRIPT_PAGES) {
  const d = new JSDOM(read(f)).window.document;
  const lazy = SEARCH_HOSTS.includes(f);
  check(`${f}: ${lazy ? "lux, gtag and tracking load deferred and lux.js brings pay" : f === "booking-confirmed.html" ? "lux, done, gtag and tracking load deferred in that order" : "lux, pay, gtag and tracking load deferred in that order"}, render blocking only on /book and /booking-confirmed`, () => {
    const s = [...d.head.querySelectorAll("script[src]")];
    assert.deepEqual(s.map((x) => x.getAttribute("src").replace(/\.[A-Za-z0-9_-]{6,}\.js$/, ".js")), lazy ? ["/assets/lux.js", "/assets/gtag.js", "/assets/tracking.js"] : ["/assets/lux.js", f === "booking-confirmed.html" ? "/assets/done.js" : "/assets/pay.js", "/assets/gtag.js", "/assets/tracking.js"]);
    assert.ok(s.every((x) => x.defer));
    lazy || assert.equal(s[1].getAttribute("blocking"), BLOCKING.includes(f) ? "render" : null);
    assert.equal(s.filter((x) => x.hasAttribute("blocking")).length, BLOCKING.includes(f) ? 1 : 0);
  });
}
check("no other page loads the pay script, and only booking-confirmed.html loads the done script", () => {
  assert.deepEqual(all.filter((f) => (!SCRIPT_PAGES.includes(f) || SEARCH_HOSTS.includes(f) || f === "booking-confirmed.html") && read(f).includes("/assets/pay.")), []);
  assert.deepEqual(all.filter((f) => read(f).includes("/assets/done.")), ["booking-confirmed.html"]);
});
{
  const assets = readdirSync(join(ROOT, "assets"));
  const lux = read(`assets/${assets.find((n) => /^lux\..+\.js$/.test(n))}`);
  const pay = assets.find((n) => /^pay\..+\.js$/.test(n));
  check("lux.js loads the current pay script only for the SEARCH form, after load when idle or at the first focus, pointerdown or keydown in it", () => {
    assert.ok(lux.includes(`s.src="/assets/${pay}"`), "lux.js does not point at the current pay file");
    assert.ok(lux.includes('d.querySelector("#book-form.bk--go")'));
    assert.ok(lux.includes('["focusin","pointerdown","keydown"]') && lux.includes("requestIdleCallback") && lux.includes('addEventListener("load",idle)'));
  });
  check("pay.js asks for the route of a trip only while the request body fits the body limit of /api/route", () => {
    const limit = Number(/\nconst LIMIT = (\d+);\n/.exec(read("api/route.mjs"))[1]);
    assert.ok(read(`assets/${pay}`).includes(`return JSON.stringify(o).length<${limit + 1}&&o}`), String(limit));
  });
}

const OPTION = (p) => {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const uniq = (list) => [...new Set(list.map(norm))].join("|");
  const closed = p.kind === "terminal" && TERMINALS[p.zone] && !TERMINALS[p.zone].includes(terminalOf(p.label));
  return `<option${closed ? " disabled" : ""} value="${esc(p.label)}" data-id="${p.id}" data-zone="${p.zone}" data-iata="${p.iata}" data-kind="${p.kind}"${p.parent ? ` data-parent="${p.parent}"` : ""}${p.aliases.length ? ` data-alias="${esc(uniq(p.aliases))}"` : ""} data-keys="${esc(uniq(p.keys))}">${p.sub.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</option>`;
};
check("the datalist holds one option per PLACE_LIST row, in order, one per line, built from api/_places.mjs, in every copy, and only a terminal its airport does not list is disabled, so no browser offers it", () => {
  const want = ['<datalist id="bk-places">', ...PLACE_LIST.map(OPTION), "</datalist>"].join("\n");
  for (const f of WIDGET) assert.ok(parts[f].includes(`\n${want}\n</form>`), f);
  assert.equal(doc.querySelectorAll("#bk-places option").length, PLACE_LIST.length);
  assert.deepEqual([...doc.querySelectorAll("#bk-places option:disabled")].map((o) => o.dataset.id), ["jfk-t7", "lga-ta"]);
  assert.doesNotMatch(parts["book.html"], /data-addr|data-gid/);
});

check("the old booking code is gone from the scripts and the two stylesheets, the booking layer lives in book.css", () => {
  const assets = readdirSync(join(ROOT, "assets"));
  const lux = assets.find((n) => /^lux\..+\.js$/.test(n));
  assert.doesNotMatch(read(`assets/${lux}`), /\.trip|trip__/);
  const lcss = read(`assets/${assets.find((n) => /^lux\..+\.css$/.test(n))}`), bcss = read(`assets/${assets.find((n) => /^book\..+\.css$/.test(n))}`);
  for (const sheet of [lcss, bcss]) assert.doesNotMatch(sheet, /\.trip\b|\.book\b|\.bk-f\b|\.bk-cols\b|#q-switch|#bk-estimate|\.bk-help\b|#bk-wa\b|#bk-hl/);
  assert.match(lcss + bcss, /\n\.bk\{[^}]*container:bk\/inline-size/);
  assert.ok(bcss.startsWith("@layer booking{") && !lcss.includes("@layer booking{"));
});

check("every one of the six Sprinter cards, which also show without JavaScript, ends its text with the swap note of its size, two SUVs for 8 and 10 seats and three SUVs for 12 to 14, no other car or coach has one, and the price box carries both notes in spans the stylesheet shows only for the size of the chosen Sprinter, the same on every page with the form", () => {
  assert.deepEqual(SPRINTER_NOTES, { 2: "If a Sprinter is not available, we will send two SUVs.", 3: "If a Sprinter is not available, we will send three SUVs." });
  const noteOf = (v) => SPRINTER_NOTES[VEHICLES[v].seats <= 10 ? 2 : 3];
  assert.deepEqual(VANS.map(noteOf), [2, 2, 3, 3, 3, 2].map((n) => SPRINTER_NOTES[n]));
  for (const h of HOSTS) {
    const page = new JSDOM(parts[h]).window.document;
    const cards = [...page.querySelectorAll("#bk-cards label.bk-card")];
    assert.equal(cards.length, 12, h);
    for (const card of cards) {
      const v = card.querySelector("[name=class]").value;
      const van = VANS.includes(v);
      assert.equal(card.classList.contains("bk-js-only"), false, `${h} ${card.htmlFor} shows without JavaScript`);
      const notes = [...card.querySelectorAll(".bk-card__note")];
      assert.deepEqual(notes.map((n) => [n.tagName, n.textContent, n.id, n.nextElementSibling && n.nextElementSibling.className]), van ? [["SPAN", noteOf(v), `bk-o-${v}`, "bk-card__price"]] : v === "vip" ? [["SPAN", VIP_NOTE, "bk-o-vip", "bk-card__price"]] : [], `${h} ${card.htmlFor}`);
      if (notes.length) assert.deepEqual([card.querySelector("[name=class]").getAttribute("aria-describedby").split(" ").at(-1), page.querySelectorAll(`[id="${notes[0].id}"]`).length], [notes[0].id, 1], `${h} ${card.htmlFor}: the radio is described by its card line, so the line is read with the car`);
      for (const note of Object.values(SPRINTER_NOTES)) assert.equal(card.textContent.includes(note), van && note === noteOf(v), `${h} ${card.htmlFor}`);
    }
    assert.deepEqual(cards.filter((c) => c.querySelector(".bk-card__note")).map((c) => c.htmlFor), ["bk-c-vip", ...VANS.map((v) => `bk-c-${v}`)], h);
    assert.deepEqual(cards.filter((c) => Object.values(SPRINTER_NOTES).some((n) => c.textContent.includes(n))).map((c) => c.htmlFor), VANS.map((v) => `bk-c-${v}`), h);
    for (const coach of page.querySelectorAll(".bk-coach")) assert.ok(!/SUVs/.test(coach.textContent), `${h}: the coach cards have no such line`);
    assert.deepEqual([...page.querySelectorAll("#bk-sprinter option")].map((o) => [o.value, o.dataset.suvs]), VANS.map((v) => [v, VEHICLES[v].seats <= 10 ? "2" : "3"]), h);
    const box = page.getElementById("price-spn");
    assert.ok(box && box.matches("#price > p.bk-mrow__x:not([hidden])") && box.previousElementSibling.id === "price-busy", h);
    assert.deepEqual([...box.children].map((n) => [n.tagName, n.dataset.suvs, n.textContent]), [["SPAN", "2", SPRINTER_NOTES[2]], ["SPAN", "3", SPRINTER_NOTES[3]]], h);
    assert.equal(parts[h].split(SPRINTER_NOTES[2]).length - 1, 4, `${h}: three cards and the price box`);
    assert.equal(parts[h].split(SPRINTER_NOTES[3]).length - 1, 4, `${h}: three cards and the price box`);
  }
  const css = read(`assets/${readdirSync(join(ROOT, "assets")).find((n) => /^book\.[A-Za-z0-9_-]+\.css$/.test(n))}`);
  assert.ok(css.includes("#price-spn{display:none}.bk:has([value=sprinter]:checked) #price-spn{display:block}"), "the price box line shows only with a Sprinter radio checked");
  assert.ok(css.includes('#price-spn>[data-suvs]{display:none}.bk:has(#bk-sprinter [data-suvs="2"]:checked) #price-spn>[data-suvs="2"],.bk:has(#bk-sprinter [data-suvs="3"]:checked) #price-spn>[data-suvs="3"]{display:block}'), "the price box shows only the note of the chosen Sprinter's size");
  assert.ok(css.includes(".bk-card__note{grid-area:5/2/6/-1;"), "the card line takes its own row under the seats and bags");
  for (const note of Object.values(SPRINTER_NOTES)) assert.doesNotMatch(note, /[\u2013\u2014;]/);
});

check("the removed codes, reasons and the retired placeholder appear in no shipped file", () => {
  const shipped = [...all, ...readdirSync(join(ROOT, "assets")).filter((n) => /\.(js|css)$/.test(n)).map((n) => `assets/${n}`), ...readdirSync(join(ROOT, "api")).map((n) => `api/${n}`)];
  assert.deepEqual(shipped.filter((f) => /from_address|to_address|class-airport|first-lga|Address, airport, hotel/.test(read(f))), []);
});

if (failures) {
  console.error(`\n${failures} booking component assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll booking component tests passed");
process.exit(0);
