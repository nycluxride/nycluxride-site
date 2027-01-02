import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CHILD_SEAT_CENTS, SMALL_DOG_CENTS, LARGE_DOG_CENTS, CLASSES } from "../api/_rates.mjs";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const BASELINE = JSON.parse(readFileSync(join(ROOT, "test/fixtures/seo-baseline.json"), "utf8")).pages;
const SEAT = `$${CHILD_SEAT_CENTS / 100} per seat`;

const AREAS = { "locations/manhattan.html": "Manhattan", "locations/brooklyn.html": "Brooklyn", "locations/queens.html": "Queens", "locations/bronx.html": "The Bronx", "locations/staten-island.html": "Staten Island", "locations/financial-district.html": "Financial District", "locations/soho.html": "SoHo", "locations/upper-east-side.html": "Upper East Side", "locations/upper-west-side.html": "Upper West Side", "locations/long-island-city.html": "Long Island City", "locations/midtown-manhattan.html": "Midtown" };
const AIRPORTS = { "locations/jfk-airport.html": "JFK Airport", "locations/laguardia-airport.html": "LaGuardia Airport", "locations/newark-airport.html": "Newark Airport", "locations/teterboro-airport.html": "Teterboro Airport" };
const AIRPORT_DISTANCE = { "locations/westchester-airport.html": "Westchester Airport", "locations/philadelphia-airport.html": "Philadelphia Airport", "locations/long-island-macarthur-airport.html": "MacArthur Airport", "locations/stewart-airport.html": "Stewart Airport", "locations/morristown-airport.html": "Morristown Airport", "locations/republic-airport.html": "Republic Airport", "locations/bradley-airport.html": "Bradley Airport" };
const OUTSIDE = {
  "locations/hoboken.html": "Hoboken", "locations/long-island.html": "Long Island", "locations/hamptons.html": "The Hamptons", "locations/westchester-county.html": "Westchester County", "locations/greenwich-ct.html": "Greenwich", "locations/stamford-ct.html": "Stamford",
  "locations/new-jersey.html": "New Jersey", "locations/jersey-city.html": "Jersey City", "locations/weehawken-north-bergen.html": "Weehawken and North Bergen", "locations/secaucus.html": "Secaucus", "locations/newark-nj.html": "Newark",
  "locations/fort-lee.html": "Fort Lee", "locations/edgewater.html": "Edgewater", "locations/englewood.html": "Englewood", "locations/paramus.html": "Paramus", "locations/alpine-tenafly.html": "Alpine and Tenafly",
  "locations/short-hills-livingston.html": "Short Hills and Livingston", "locations/morristown.html": "Morristown", "locations/summit.html": "Summit", "locations/princeton.html": "Princeton",
};
const COUNTIES = { "locations/hudson-county-nj.html": "Hudson County", "locations/bergen-county-nj.html": "Bergen County", "locations/essex-county-nj.html": "Essex County", "locations/morris-county-nj.html": "Morris County", "locations/passaic-county-nj.html": "Passaic County", "locations/union-county-nj.html": "Union County", "locations/middlesex-county-nj.html": "Middlesex County", "locations/somerset-county-nj.html": "Somerset County", "locations/monmouth-county-nj.html": "Monmouth County", "locations/ocean-county-nj.html": "Ocean County", "locations/mercer-county-nj.html": "Mercer County", "locations/hunterdon-county-nj.html": "Hunterdon County", "locations/sussex-county-nj.html": "Sussex County", "locations/warren-county-nj.html": "Warren County", "locations/burlington-county-nj.html": "Burlington County", "locations/camden-county-nj.html": "Camden County", "locations/gloucester-county-nj.html": "Gloucester County", "locations/salem-county-nj.html": "Salem County", "locations/cumberland-county-nj.html": "Cumberland County", "locations/atlantic-county-nj.html": "Atlantic County", "locations/cape-may-county-nj.html": "Cape May County" };
Object.assign(OUTSIDE, COUNTIES);
const ROUTES = { "long-distance-car-service/nyc-to-philadelphia.html": "NYC to Philadelphia", "long-distance-car-service/nyc-to-boston.html": "NYC to Boston", "long-distance-car-service/nyc-to-washington-dc.html": "NYC to Washington, DC", "long-distance-car-service/nyc-to-atlantic-city.html": "NYC to Atlantic City", "long-distance-car-service/nyc-to-connecticut.html": "NYC to Connecticut", "long-distance-car-service/nyc-to-niagara-falls.html": "NYC to Niagara Falls", "long-distance-car-service/nyc-to-toronto.html": "NYC to Toronto", "long-distance-car-service/nyc-to-montreal.html": "NYC to Montreal", "long-distance-car-service/nyc-to-baltimore.html": "NYC to Baltimore", "long-distance-car-service/nyc-to-virginia.html": "NYC to Virginia" };
const MONEY = { "chauffeur-service-nyc.html": ["/services", "Services", "Chauffeur service"], "limousine-service-nyc.html": ["/services", "Services", "Limousine service"], "black-car-service-brooklyn.html": ["/locations", "Service areas", "Black car service, Brooklyn"], "car-service-with-car-seat-nyc.html": ["/services", "Services", "Car seats"], "long-distance-car-service.html": ["/services", "Services", "Long-distance car service"],
  "pet-friendly-car-service-nyc.html": ["/services", "Services", "Pet friendly car service"], "extra-luggage-car-service-nyc.html": ["/services", "Services", "Extra luggage car service"], "family-airport-transportation-nyc.html": ["/services", "Services", "Family airport transportation"], "holiday-car-service-nyc.html": ["/services", "Services", "Holiday car service"], "hotel-car-service-nyc.html": ["/services", "Services", "Hotel car service"],
  "black-car-service-nyc.html": ["/services", "Services", "Black car service"], "sightseeing-car-service-nyc.html": ["/services", "Services", "Sightseeing car service"], "luxury-shopping-car-service-nyc.html": ["/services", "Services", "Shopping car service"], "vip-transportation-nyc.html": ["/services", "Services", "VIP transportation"], "cadillac-escalade-chauffeur-service-nyc.html": ["/services", "Services", "Cadillac Escalade service"], "conference-transportation-nyc.html": ["/services", "Services", "Conference transportation"], "travel-agency-car-service-nyc.html": ["/services", "Services", "Travel agency car service"], "concert-sporting-event-transportation-nyc.html": ["/services", "Services", "Concert and event transportation"],
  "private-jet-car-service-nyc.html": ["/services", "Services", "Private jet car service"], "roadshow-transportation-nyc.html": ["/services", "Services", "Roadshow transportation"],
  "sprinter-van-service-nyc.html": ["/services", "Services", "Sprinter van service"], "cruise-terminal-car-service-nyc.html": ["/services", "Services", "Cruise terminal car service"], "wedding-car-service-nyc.html": ["/services", "Services", "Wedding car service"] };

const PHOTO = {
  "services.html": "/fleet/page-services-900.webp",
  "chauffeur-service-nyc.html": "/fleet/page-chauffeur-service-nyc-900.webp",
  "limousine-service-nyc.html": "/fleet/page-limousine-service-nyc-900.webp",
  "black-car-service-brooklyn.html": "/fleet/page-black-car-service-brooklyn-900.webp",
  "car-service-with-car-seat-nyc.html": "/fleet/page-services-900.webp",
  "locations/manhattan.html": "/fleet/page-manhattan-900.webp",
  "locations/brooklyn.html": "/fleet/page-brooklyn-900.webp",
  "locations/queens.html": "/fleet/page-queens-900.webp",
  "locations/bronx.html": "/fleet/page-bronx-900.webp",
  "locations/staten-island.html": "/fleet/page-staten-island-900.webp",
  "locations/financial-district.html": "/fleet/page-financial-district-900.webp",
  "locations/soho.html": "/fleet/page-soho-900.webp",
  "locations/upper-east-side.html": "/fleet/page-upper-east-side-900.webp",
  "locations/upper-west-side.html": "/fleet/page-upper-west-side-900.webp",
  "locations/long-island-city.html": "/fleet/page-long-island-city-900.webp",
  "locations/jfk-airport.html": "/fleet/page-jfk-airport-900.webp",
  "locations/laguardia-airport.html": "/fleet/page-laguardia-airport-900.webp",
  "locations/newark-airport.html": "/fleet/page-jfk-airport-900.webp",
  "locations/teterboro-airport.html": "/fleet/page-teterboro-airport-900.webp",
  "locations/westchester-airport.html": "/fleet/page-jfk-airport-900.webp",
  "locations/hoboken.html": "/fleet/page-staten-island-900.webp",
  "long-distance-car-service.html": "/fleet/page-schedule-900.webp",
  "long-distance-car-service/nyc-to-philadelphia.html": "/fleet/page-contact-900.webp",
  "cruise-terminal-car-service-nyc.html": "/fleet/page-long-island-city-900.webp",
  "locations/alpine-tenafly.html": "/fleet/page-queens-900.webp",
  "locations/bradley-airport.html": "/fleet/page-laguardia-airport-900.webp",
  "locations/edgewater.html": "/fleet/page-long-island-city-900.webp",
  "locations/englewood.html": "/fleet/page-contact-900.webp",
  "locations/fort-lee.html": "/fleet/page-bronx-900.webp",
  "locations/greenwich-ct.html": "/fleet/page-queens-900.webp",
  "locations/hamptons.html": "/fleet/page-queens-900.webp",
  "locations/jersey-city.html": "/fleet/page-long-island-city-900.webp",
  "locations/long-island-macarthur-airport.html": "/fleet/page-laguardia-airport-900.webp",
  "locations/long-island.html": "/fleet/page-contact-900.webp",
  "locations/midtown-manhattan.html": "/fleet/page-chauffeur-service-nyc-900.webp",
  "locations/morristown-airport.html": "/fleet/page-schedule-900.webp",
  "locations/morristown.html": "/fleet/page-rates-900.webp",
  "locations/new-jersey.html": "/fleet/page-staten-island-900.webp",
  "locations/newark-nj.html": "/fleet/page-manhattan-900.webp",
  "locations/paramus.html": "/fleet/page-contact-900.webp",
  "locations/philadelphia-airport.html": "/fleet/page-jfk-airport-900.webp",
  "locations/princeton.html": "/fleet/page-about-900.webp",
  "locations/hudson-county-nj.html": "/fleet/page-long-island-city-900.webp",
  "locations/bergen-county-nj.html": "/fleet/page-bronx-900.webp",
  "locations/essex-county-nj.html": "/fleet/page-manhattan-900.webp",
  "locations/morris-county-nj.html": "/fleet/page-rates-900.webp",
  "locations/passaic-county-nj.html": "/fleet/page-contact-900.webp",
  "locations/union-county-nj.html": "/fleet/page-upper-west-side-900.webp",
  "locations/middlesex-county-nj.html": "/fleet/page-about-900.webp",
  "locations/somerset-county-nj.html": "/fleet/page-queens-900.webp",
  "locations/monmouth-county-nj.html": "/fleet/page-staten-island-900.webp",
  "locations/ocean-county-nj.html": "/fleet/page-schedule-900.webp",
  "locations/mercer-county-nj.html": "/fleet/page-financial-district-900.webp",
  "locations/hunterdon-county-nj.html": "/fleet/page-bronx-900.webp",
  "locations/sussex-county-nj.html": "/fleet/page-jfk-airport-900.webp",
  "locations/warren-county-nj.html": "/fleet/page-laguardia-airport-900.webp",
  "locations/burlington-county-nj.html": "/fleet/page-contact-900.webp",
  "locations/camden-county-nj.html": "/fleet/page-financial-district-900.webp",
  "locations/gloucester-county-nj.html": "/fleet/page-rates-900.webp",
  "locations/salem-county-nj.html": "/fleet/page-about-900.webp",
  "locations/cumberland-county-nj.html": "/fleet/page-jfk-airport-900.webp",
  "locations/atlantic-county-nj.html": "/fleet/page-queens-900.webp",
  "locations/cape-may-county-nj.html": "/fleet/page-staten-island-900.webp",
  "locations/republic-airport.html": "/fleet/page-laguardia-airport-900.webp",
  "locations/secaucus.html": "/fleet/page-about-900.webp",
  "locations/short-hills-livingston.html": "/fleet/page-queens-900.webp",
  "locations/stamford-ct.html": "/fleet/page-financial-district-900.webp",
  "locations/stewart-airport.html": "/fleet/page-jfk-airport-900.webp",
  "locations/summit.html": "/fleet/page-upper-west-side-900.webp",
  "locations/weehawken-north-bergen.html": "/fleet/page-staten-island-900.webp",
  "locations/westchester-county.html": "/fleet/page-queens-900.webp",
  "long-distance-car-service/nyc-to-atlantic-city.html": "/fleet/page-rates-900.webp",
  "long-distance-car-service/nyc-to-boston.html": "/fleet/page-404-900.webp",
  "long-distance-car-service/nyc-to-connecticut.html": "/fleet/page-queens-900.webp",
  "long-distance-car-service/nyc-to-niagara-falls.html": "/fleet/page-schedule-900.webp",
  "long-distance-car-service/nyc-to-toronto.html": "/fleet/page-contact-900.webp",
  "long-distance-car-service/nyc-to-montreal.html": "/fleet/page-rates-900.webp",
  "long-distance-car-service/nyc-to-baltimore.html": "/fleet/page-long-island-city-900.webp",
  "long-distance-car-service/nyc-to-virginia.html": "/fleet/page-staten-island-900.webp",
  "long-distance-car-service/nyc-to-washington-dc.html": "/fleet/page-about-900.webp",
  "pet-friendly-car-service-nyc.html": "/fleet/page-contact-900.webp",
  "extra-luggage-car-service-nyc.html": "/fleet/page-schedule-900.webp",
  "family-airport-transportation-nyc.html": "/fleet/page-jfk-airport-900.webp",
  "holiday-car-service-nyc.html": "/fleet/page-contact-900.webp",
  "hotel-car-service-nyc.html": "/fleet/page-about-900.webp",
  "black-car-service-nyc.html": "/fleet/page-upper-east-side-900.webp",
  "sightseeing-car-service-nyc.html": "/fleet/page-locations-900.webp",
  "luxury-shopping-car-service-nyc.html": "/fleet/page-soho-900.webp",
  "vip-transportation-nyc.html": "/fleet/page-teterboro-airport-900.webp",
  "cadillac-escalade-chauffeur-service-nyc.html": "/fleet/page-brooklyn-900.webp",
  "conference-transportation-nyc.html": "/fleet/page-financial-district-900.webp",
  "travel-agency-car-service-nyc.html": "/fleet/page-services-900.webp",
  "concert-sporting-event-transportation-nyc.html": "/fleet/page-manhattan-900.webp",
  "private-jet-car-service-nyc.html": "/fleet/page-laguardia-airport-900.webp",
  "roadshow-transportation-nyc.html": "/fleet/page-manhattan-900.webp",
  "sprinter-van-service-nyc.html": "/fleet/page-fleet-900.webp",
  "wedding-car-service-nyc.html": "/fleet/page-about-900.webp",
};
const BANNERS = Object.keys(PHOTO);
const GOLD = {
  "services.html": "New York City",
  "chauffeur-service-nyc.html": "assigned to your day",
  "limousine-service-nyc.html": "weddings, prom and group travel",
  "black-car-service-brooklyn.html": "Brooklyn",
  "car-service-with-car-seat-nyc.html": "car seats",
  "locations/manhattan.html": "Manhattan",
  "locations/brooklyn.html": "Brooklyn",
  "locations/queens.html": "Queens",
  "locations/bronx.html": "Bronx",
  "locations/staten-island.html": "Staten Island",
  "locations/financial-district.html": "Financial District",
  "locations/soho.html": "SoHo",
  "locations/upper-east-side.html": "Upper East Side",
  "locations/upper-west-side.html": "Upper West Side",
  "locations/long-island-city.html": "Long Island City",
  "locations/jfk-airport.html": "JFK Airport",
  "locations/laguardia-airport.html": "LaGuardia Airport",
  "locations/newark-airport.html": "Newark Airport",
  "locations/teterboro-airport.html": "Teterboro Airport",
  "locations/westchester-airport.html": "Westchester Airport",
  "locations/hoboken.html": "Hoboken",
  "long-distance-car-service.html": "Long distance car service",
  "long-distance-car-service/nyc-to-philadelphia.html": "NYC to Philadelphia",
  "cruise-terminal-car-service-nyc.html": "Cruise terminal car service",
  "locations/alpine-tenafly.html": "Alpine and Tenafly",
  "locations/bradley-airport.html": "Bradley Airport",
  "locations/edgewater.html": "Edgewater",
  "locations/englewood.html": "Englewood",
  "locations/fort-lee.html": "Fort Lee",
  "locations/greenwich-ct.html": "Greenwich",
  "locations/hamptons.html": "Hamptons",
  "locations/jersey-city.html": "Jersey City",
  "locations/long-island-macarthur-airport.html": "MacArthur Airport",
  "locations/long-island.html": "Long Island",
  "locations/midtown-manhattan.html": "Midtown",
  "locations/morristown-airport.html": "Morristown Airport",
  "locations/morristown.html": "Morristown",
  "locations/new-jersey.html": "New Jersey",
  "locations/newark-nj.html": "Newark",
  "locations/paramus.html": "Paramus",
  "locations/philadelphia-airport.html": "Philadelphia Airport",
  "locations/princeton.html": "Princeton",
  "locations/hudson-county-nj.html": "Hudson County",
  "locations/bergen-county-nj.html": "Bergen County",
  "locations/essex-county-nj.html": "Essex County",
  "locations/morris-county-nj.html": "Morris County",
  "locations/passaic-county-nj.html": "Passaic County",
  "locations/union-county-nj.html": "Union County",
  "locations/middlesex-county-nj.html": "Middlesex County",
  "locations/somerset-county-nj.html": "Somerset County",
  "locations/monmouth-county-nj.html": "Monmouth County",
  "locations/ocean-county-nj.html": "Ocean County",
  "locations/mercer-county-nj.html": "Mercer County",
  "locations/hunterdon-county-nj.html": "Hunterdon County",
  "locations/sussex-county-nj.html": "Sussex County",
  "locations/warren-county-nj.html": "Warren County",
  "locations/burlington-county-nj.html": "Burlington County",
  "locations/camden-county-nj.html": "Camden County",
  "locations/gloucester-county-nj.html": "Gloucester County",
  "locations/salem-county-nj.html": "Salem County",
  "locations/cumberland-county-nj.html": "Cumberland County",
  "locations/atlantic-county-nj.html": "Atlantic County",
  "locations/cape-may-county-nj.html": "Cape May County",
  "locations/republic-airport.html": "Republic Airport",
  "locations/secaucus.html": "Secaucus",
  "locations/short-hills-livingston.html": "Short Hills and Livingston",
  "locations/stamford-ct.html": "Stamford",
  "locations/stewart-airport.html": "Stewart Airport",
  "locations/summit.html": "Summit",
  "locations/weehawken-north-bergen.html": "Weehawken and North Bergen",
  "locations/westchester-county.html": "Westchester County",
  "long-distance-car-service/nyc-to-atlantic-city.html": "NYC to Atlantic City",
  "long-distance-car-service/nyc-to-boston.html": "NYC to Boston",
  "long-distance-car-service/nyc-to-connecticut.html": "NYC to Connecticut",
  "long-distance-car-service/nyc-to-niagara-falls.html": "NYC to Niagara Falls",
  "long-distance-car-service/nyc-to-toronto.html": "NYC to Toronto",
  "long-distance-car-service/nyc-to-montreal.html": "NYC to Montreal",
  "long-distance-car-service/nyc-to-baltimore.html": "NYC to Baltimore",
  "long-distance-car-service/nyc-to-virginia.html": "NYC to Virginia",
  "long-distance-car-service/nyc-to-washington-dc.html": "NYC to Washington, DC",
  "pet-friendly-car-service-nyc.html": "Pet friendly",
  "extra-luggage-car-service-nyc.html": "extra luggage",
  "family-airport-transportation-nyc.html": "Family",
  "holiday-car-service-nyc.html": "Holiday car service",
  "hotel-car-service-nyc.html": "Hotel car service",
  "black-car-service-nyc.html": "black car service",
  "sightseeing-car-service-nyc.html": "Sightseeing car",
  "luxury-shopping-car-service-nyc.html": "Luxury shopping transportation",
  "vip-transportation-nyc.html": "VIP transportation",
  "cadillac-escalade-chauffeur-service-nyc.html": "Cadillac Escalade",
  "conference-transportation-nyc.html": "Conference and convention",
  "travel-agency-car-service-nyc.html": "travel agencies and hotels",
  "concert-sporting-event-transportation-nyc.html": "Concert and sporting event",
  "private-jet-car-service-nyc.html": "Private jet",
  "roadshow-transportation-nyc.html": "Roadshow transportation",
  "sprinter-van-service-nyc.html": "Sprinter airport transfers",
  "wedding-car-service-nyc.html": "Wedding car service",
};
const LUX = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((n) => /^lux\..+\.css$/.test(n))), "utf8");
const ZOOM = (slug) => {
  const [, k] = /\.banner\{--z:calc\(([.\d]+) \/ min\(var\(--cx\),1 - var\(--cx\)\)\)\}/.exec(LUX);
  const [, cl, cw] = new RegExp(`\\[data-photo=${slug}\\]\\{[^}]*--cl:([.\\d]+);--cw:([.\\d]+)\\}`).exec(LUX);
  const cx = +cl + cw / 2;
  return Math.ceil(Math.max(1, k / Math.min(cx, 1 - cx)) * 100) / 100;
};
const BANNER_SIZES = (src) => {
  const z = ZOOM(/^\/fleet\/([a-z0-9-]+?)-900\.webp$/.exec(src)[1]);
  return `(max-width: 1023px) ${z > 1 ? `calc((100vw - 48px) * ${z})` : "calc(100vw - 48px)"}, (max-width: 1234px) calc(54vw - 35px), 632px`;
};
const SERVICES_JUMPS = [["#airport-transfers", "Airport transfers"], ["#hourly", "Hourly and as directed"], ["#roadshow", "Roadshows"], ["#corporate", "Corporate travel"], ["#private-jet", "Private jets"], ["#weddings", "Events"], ["#prom", "Prom"], ["#sprinter", "Sprinter vans"], ["#cruise", "Cruise terminals"], ["#dogs", "Dogs"], ["#long-distance", "Long distance"]];
const POSTS = readdirSync(join(ROOT, "blog")).filter((f) => f.endsWith(".html")).sort().map((f) => `blog/${f}`);

const CRUMBS = {};
for (const [file, name] of Object.entries({ ...AREAS, ...AIRPORTS, ...AIRPORT_DISTANCE, ...OUTSIDE })) CRUMBS[file] = [["/locations", "Service areas"], [null, name]];
for (const [file, name] of Object.entries(COUNTIES)) CRUMBS[file] = [["/locations", "Service areas"], ["/locations/new-jersey", "New Jersey"], [null, name]];
const TOWN_COUNTY = { "locations/alpine-tenafly.html": "bergen", "locations/edgewater.html": "bergen", "locations/englewood.html": "bergen", "locations/fort-lee.html": "bergen", "locations/paramus.html": "bergen", "locations/hoboken.html": "hudson", "locations/jersey-city.html": "hudson", "locations/secaucus.html": "hudson", "locations/weehawken-north-bergen.html": "hudson", "locations/newark-nj.html": "essex", "locations/short-hills-livingston.html": "essex", "locations/morristown.html": "morris", "locations/princeton.html": "mercer", "locations/summit.html": "union" };
for (const [file, county] of Object.entries(TOWN_COUNTY)) CRUMBS[file] = [["/locations", "Service areas"], ["/locations/new-jersey", "New Jersey"], [`/locations/${county}-county-nj`, COUNTIES[`locations/${county}-county-nj.html`]], [null, OUTSIDE[file]]];
for (const [file, name] of Object.entries(ROUTES)) CRUMBS[file] = [["/services", "Services"], ["/long-distance-car-service", "Long-distance car service"], [null, name]];
for (const [file, [href, text, name]] of Object.entries(MONEY)) CRUMBS[file] = [[href, text], [null, name]];
CRUMBS["services.html"] = [["/", "Home"], [null, "Services"]];
for (const file of Object.keys(CRUMBS)) if (CRUMBS[file][0][0] !== "/") CRUMBS[file] = [["/", "Home"], ...CRUMBS[file]];

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const TRUST_PAGES = new Set(["jfk-airport", "laguardia-airport", "newark-airport", "teterboro-airport"].map((s) => `locations/${s}.html`));
const kids = (el) => [...el.children];
const tagOf = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${[...el.classList].map((c) => `.${c}`).join("")}`;

const READ = new Map();
function read(file) {
  if (READ.has(file)) return READ.get(file);
  const html = readFileSync(join(ROOT, file), "utf8");
  const page = { html, lines: html.split("\n"), document: new JSDOM(html).window.document };
  READ.set(file, page);
  return page;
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

check("the SEO baseline lists every page this test reads", () => {
  for (const file of [...BANNERS, "locations.html", "blog.html", ...POSTS]) assert.ok(BASELINE[file], `${file} is not in the baseline`);
  assert.equal(POSTS.length, 17);
});

for (const file of BANNERS) {
  const { lines, document } = read(file);
  const main = document.querySelector("main");
  const banner = main.firstElementChild;
  const isServices = file === "services.html";
  check(`${file}: main starts with section.banner.banner--book labelled by its h1`, () => {
    assert.equal(tagOf(banner), ["black-car-service-brooklyn.html", "chauffeur-service-nyc.html", "limousine-service-nyc.html"].includes(file) ? "section.banner.banner--book.banner--l3" : "section.banner.banner--book");
    assert.equal(banner.getAttribute("aria-labelledby"), "page-h");
    assert.deepEqual(kids(banner).map(tagOf), ["figure.banner__photo", "div.banner__body"]);
  });
  check(`${file}: figure.banner__photo holds the twin, the page's eager photo at the banner sizes, then its caption`, () => {
    const fig = banner.querySelector(":scope>figure.banner__photo");
    assert.deepEqual(kids(fig).map(tagOf), ["img.plate__twin", "picture", "figcaption.slate"]);
    const img = fig.querySelector("picture>img");
    assert.equal(img.getAttribute("src"), PHOTO[file]);
    for (const [k, v] of [["loading", "eager"], ["decoding", "sync"], ["fetchpriority", "high"]]) assert.equal(img.getAttribute(k), v, k);
    for (const k of ["width", "height", "alt"]) assert.ok(img.getAttribute(k), `img has no ${k}`);
    const sources = [...fig.querySelectorAll("picture>source")];
    assert.deepEqual(sources.map((s) => s.getAttribute("type")), ["image/avif", "image/webp"]);
    for (const s of sources) assert.equal(s.getAttribute("sizes"), BANNER_SIZES(PHOTO[file]));
    assert.equal(document.querySelectorAll('img[loading="eager"]').length, 1, "more than one eager image");
  });
  check(`${file}: banner body order is h1#page-h, div.banner__book, ${TRUST_PAGES.has(file) ? "the trust section, " : ""}the lede, with no eyebrow on any Hero B banner`, () => {
    const body = banner.querySelector(":scope>div.banner__body");
    assert.deepEqual(kids(body).map(tagOf), ["h1#page-h", "div.banner__book", ...(TRUST_PAGES.has(file) ? ["section.trust"] : []), "p.lede"]);
    assert.deepEqual([...document.querySelectorAll("h1")].map((h) => norm(h.textContent)), BASELINE[file].h1);
  });
  check(`${file}: the H1 sets its key words, ${GOLD[file]}, in one span.h-gold and holds no other markup`, () => {
    const h1 = banner.querySelector("h1");
    assert.deepEqual([...h1.children].map((c) => [c.tagName, c.className, norm(c.textContent), c.children.length]), [["SPAN", "h-gold", GOLD[file], 0]]);
  });
  check(`${file}: the banner__book wrapper lines sit as 5.8 places them`, () => {
    const at = lines.flatMap((l, i) => (l === '<div class="banner__book">' ? [i] : []));
    assert.equal(at.length, 1, `${at.length} wrapper lines`);
    assert.equal(lines.filter((l) => l.includes("banner__book")).length, 1, "banner__book on a line with other markup");
    const i = at[0];
    if (lines[i + 1].startsWith("<form")) {
      assert.match(lines[i + 1], /^<form id="book-form" /);
      const j = lines.indexOf("</form>", i);
      assert.ok(j > i, "no </form> line after the form");
      assert.equal(lines[j + 1], "</div>");
    } else assert.equal(lines[i + 1], "</div>", "the wrapper holds something other than the form");
  });
  check(`${file}: div.banner__book holds form#book-form as its only child`, () => {
    const slot = banner.querySelector("div.banner__book");
    assert.deepEqual(kids(slot).map((k) => `${k.tagName.toLowerCase()}#${k.id}`), ["form#book-form"]);
  });
  check(`${file}: the crumbs block follows the banner${isServices ? ", then the jumps nav" : ""}`, () => {
    const next = banner.nextElementSibling;
    assert.equal(tagOf(next), "div.frame");
    assert.equal(next.children.length, isServices ? 2 : 1);
    const nav = next.firstElementChild;
    if (isServices) {
      const jumps = nav.nextElementSibling;
      assert.equal(tagOf(jumps), "nav");
      assert.deepEqual([...jumps.attributes].map((x) => [x.name, x.value]), [["aria-label", "Services on this page"]]);
      const ul = jumps.querySelector(":scope>ul.jumps[role=list]");
      assert.ok(ul, "no ul.jumps");
      assert.deepEqual([...ul.querySelectorAll(":scope>li>a")].map((a) => [a.getAttribute("href"), norm(a.textContent)]), SERVICES_JUMPS);
      for (const [href] of SERVICES_JUMPS) assert.ok(document.getElementById(href.slice(1)), `no target ${href}`);
    }
    assert.equal(nav.tagName, "NAV");
    assert.equal(nav.getAttribute("class"), "crumbs");
    assert.equal(nav.getAttribute("aria-label"), "Breadcrumb");
    const ol = nav.querySelector(":scope>ol[role=list]");
    assert.ok(ol, "no ol[role=list]");
    const items = [...ol.children].map((li) => {
      const a = li.querySelector(":scope>a");
      return [a ? a.getAttribute("href") : null, norm(li.textContent)];
    });
    assert.deepEqual(items, CRUMBS[file]);
    assert.equal(ol.lastElementChild.getAttribute("aria-current"), "page");
  });
  check(`${file}: no booking button row or photo strip left from the old hero`, () => {
    assert.equal([...banner.querySelectorAll(".btn-row")].filter((el) => !el.closest("#book-form")).length, 0, "btn-row in the banner");
    assert.equal(main.querySelectorAll(":scope>div.frame>figure, :scope>div.frame>.plate").length, 0, "photo strip block");
    assert.equal(main.querySelectorAll(":scope>section.section--tight").length, 0, "old section--tight hero");
  });
  check(`${file}: the head image preload equals the banner's AVIF source`, () => {
    const pre = [...document.querySelectorAll('head link[rel="preload"][as="image"]')];
    assert.equal(pre.length, 1);
    const avif = banner.querySelector('figure.banner__photo source[type="image/avif"]').getAttribute("srcset");
    assert.equal(pre[0].getAttribute("type"), "image/avif");
    assert.equal(pre[0].getAttribute("imagesrcset"), avif);
    assert.equal(pre[0].getAttribute("imagesizes"), BANNER_SIZES(PHOTO[file]));
    assert.equal(pre[0].getAttribute("fetchpriority"), "high");
    assert.equal(pre[0].hasAttribute("media"), false, "preload has a media attribute");
    assert.ok(avif.split(",").map((c) => c.trim().split(/\s+/)[0]).includes(pre[0].getAttribute("href")), "href is not a candidate");
  });
}

{
  const { document } = read("locations.html");
  check("locations.html: main starts with section.band holding the eyebrow, h1, lede and the eager header photo, and the next section pairs the borough map with the airport text and the cards of the five fixed price airports", () => {
    const band = document.querySelector("main").firstElementChild;
    assert.equal(tagOf(band), "section.band");
    assert.deepEqual(kids(band).map(tagOf), ["div.frame"]);
    const grid = band.querySelector(":scope>div.frame>div.grid12");
    assert.ok(grid, "no div.frame>div.grid12");
    const text = grid.querySelector(":scope>div.prose");
    assert.deepEqual(kids(text).slice(0, 3).map(tagOf), ["p.eyebrow.eyebrow--lead", "h1", "p.lede"]);
    assert.deepEqual([tagOf(band.nextElementSibling), kids(band.nextElementSibling).map(tagOf)], ["div.frame", ["nav.crumbs"]]);
    assert.deepEqual([...document.querySelectorAll("h1")].map((h) => norm(h.textContent)), BASELINE["locations.html"].h1);
    assert.ok(grid.querySelector(":scope>figure.banner__photo.c7-12>img.plate__twin+picture>img[loading=eager][fetchpriority=high]"), "no header photo");
    assert.equal(band.getAttribute("data-photo"), "page-locations");
    const pair = band.nextElementSibling.nextElementSibling.querySelector(":scope>div.frame>div.grid12.cm-pair.cm-pair--air");
    assert.ok(pair, "no map pairing after the band");
    assert.deepEqual(kids(pair).map(tagOf), ["div.prose.c7-12", "figure.citymap.c1-6", "ul.c7-12"]);
    assert.deepEqual(kids(kids(pair)[0]).slice(0, 2).map((n) => norm(n.textContent)), ["Airports", "New York area airports"]);
    assert.ok(pair.querySelector(":scope>figure.citymap>svg"), "no borough map after the band");
    assert.deepEqual([...pair.querySelectorAll(":scope>ul>li>a.loc-card")].map((a) => a.getAttribute("href")), ["/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/locations/teterboro-airport", "/locations/westchester-airport"]);
    assert.equal(document.querySelectorAll("main figure.citymap").length, 1);
    assert.equal(document.querySelectorAll('main a.loc-card[href="/locations/westchester-airport"]').length, 1, "Westchester has one card, with the fixed price airports");
  });
  check("locations.html: the H1 sets its key words, New York City, in one span.h-gold and holds no other markup", () => {
    assert.deepEqual([...document.querySelector("main h1").children].map((c) => [c.tagName, c.className, norm(c.textContent), c.children.length]), [["SPAN", "h-gold", "New York City", 0]]);
  });
}

{
  const { document } = read("blog.html");
  check("blog.html: main starts with div.band.frame holding the eyebrow, h1 and lede", () => {
    const band = document.querySelector("main").firstElementChild;
    assert.equal(tagOf(band), "div.band.frame");
    assert.deepEqual(kids(band.querySelector(".prose")).map(tagOf), ["p.eyebrow.eyebrow--lead", "h1"]);
    assert.deepEqual([tagOf(band.nextElementSibling), kids(band.nextElementSibling).map(tagOf)], ["div.frame", ["nav.crumbs"]]);
    assert.ok(band.querySelector(".eyebrow"), "no eyebrow");
    assert.ok(band.querySelector("p.lede"), "no lede");
    assert.equal(band.querySelector("h1"), document.querySelector("h1"));
    assert.deepEqual([...document.querySelectorAll("h1")].map((h) => norm(h.textContent)), BASELINE["blog.html"].h1);
    assert.equal(tagOf(band.nextElementSibling.nextElementSibling), "div.frame");
    assert.ok(band.nextElementSibling.nextElementSibling.querySelector("article"), "the featured post does not follow the crumbs");
  });
}

for (const file of POSTS) {
  const { document } = read(file);
  check(`${file}: the article starts with section.band.frame holding the h1, dates line and lede, then the crumbs, then the lead photo`, () => {
    const article = document.querySelector("main>article");
    assert.ok(article, "no main>article");
    const band = article.firstElementChild;
    assert.equal(tagOf(band), "section.band.frame");
    const rail = band.querySelector(":scope>div.rail");
    assert.deepEqual(kids(rail).map(tagOf), ["h1", "p", "p.lede"]);
    assert.deepEqual(kids(article).slice(0, 3).map(tagOf), ["section.band.frame", "div.frame", "section.section--tight.frame"]);
    assert.deepEqual(kids(article.children[1]).map(tagOf), ["nav.crumbs"]);
    assert.ok(rail.children[1].querySelector("time.note__date[datetime]"), "no dates line");
    assert.deepEqual([...document.querySelectorAll("h1")].map((h) => norm(h.textContent)), BASELINE[file].h1);
  });
}

for (const file of [...BANNERS, "locations.html", "blog.html", ...POSTS]) {
  const { document } = read(file);
  check(`${file}: every crumbs nav has class="crumbs" only`, () => {
    const navs = new Set([...document.querySelectorAll('nav.crumbs, nav[aria-label="Breadcrumb"], [class*="crumbs"]')]);
    for (const nav of navs) {
      assert.equal(nav.tagName, "NAV");
      assert.equal(nav.getAttribute("class"), "crumbs");
      assert.equal(nav.getAttribute("aria-label"), "Breadcrumb");
    }
    assert.equal(navs.size, 1);
  });
}

check("every page with a trail has it in one place, the first thing in the frame right under the page's banner or band, and no banner or band holds one", () => {
  const pages = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (["test", "node_modules", "portal", "assets", "fleet", "api", "scripts"].includes(e.name) || e.name.startsWith(".") ? [] : pages(join(dir, e.name))) : e.name.endsWith(".html") ? [join(dir, e.name)] : []));
  const seen = [];
  for (const file of pages(".")) {
    const { document } = read(file);
    const nav = document.querySelector("main nav.crumbs");
    if (!nav) continue;
    const box = nav.parentElement, head = box.previousElementSibling;
    assert.deepEqual([tagOf(box), box.firstElementChild === nav, Boolean(head?.matches(".banner, .band")), document.querySelectorAll(":is(.banner, .band) nav.crumbs").length], ["div.frame", true, true, 0], file);
    seen.push(file);
  }
  assert.equal(seen.length, 127);
});

const BREAD = (document) => {
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    const j = JSON.parse(s.textContent);
    for (const n of j["@graph"] || [j]) if (n["@type"] === "BreadcrumbList") return n.itemListElement.map((i) => [i.item.replace("https://www.nycluxride.com", "") || "/", i.name]);
  }
  return null;
};
for (const file of ["services.html", "locations.html", "blog.html"]) {
  const { document } = read(file);
  check(`${file}: the crumbs equal the BreadcrumbList, the last item the current page`, () => {
    const items = [...document.querySelectorAll("main nav.crumbs ol[role=list]>li")];
    const want = BREAD(document);
    assert.deepEqual(items.map((li) => [li.querySelector("a")?.getAttribute("href") ?? want[items.indexOf(li)][0], norm(li.textContent)]), want);
    assert.equal(items.at(-1).getAttribute("aria-current"), "page");
    assert.equal(items.at(-1).querySelector("a"), null);
    for (const li of items.slice(0, -1)) assert.ok(li.querySelector("a"), "an earlier item is not a link");
  });
}

const FREE = ["Free waiting", "45 minutes after a domestic landing, 60 after an international landing, 15 at any other pickup."];
const HOUR = ["By the hour", "Any class, with a 3-hour minimum, or 4 hours in a Sprinter."];
const CHILD = ["Child seats", `Child, infant and booster seats, ${SEAT}, charged at booking.`];
const AHEAD = ["Booking ahead", "30 minutes online, 90 for First Class, 3 hours for a Sprinter. Sooner by email or WhatsApp if a car is free."];
const PRICE = () => ["Airport price", "A fixed total, shown before you book, with tolls, airport fees and the service fee included."];
const IN_AREA = { "midtown-manhattan": "in Midtown", manhattan: "in Manhattan", brooklyn: "in Brooklyn", queens: "in Queens", bronx: "in the Bronx", "staten-island": "on Staten Island", "financial-district": "in the Financial District", soho: "in SoHo", "upper-east-side": "on the Upper East Side", "upper-west-side": "on the Upper West Side", "long-island-city": "in Long Island City" };
const RAILS = {};
for (const [slug, area] of Object.entries(IN_AREA)) RAILS[`locations/${slug}.html`] = [PRICE(`address ${area}`), FREE, HOUR, CHILD, AHEAD];
for (const [slug, at] of [["jfk-airport", "JFK"], ["laguardia-airport", "LaGuardia"], ["newark-airport", "Newark"]]) RAILS[`locations/${slug}.html`] = [["Where we meet you", `How we meet you at ${at}`], ["Flight tracking", "We move the pickup if your flight lands early or late."], PRICE("New York City address"), FREE, CHILD, AHEAD];
RAILS["locations/newark-airport.html"][2] = PRICE();
RAILS["chauffeur-service-nyc.html"] = [["By the hour", "3 to 12 hours online, with a 3-hour minimum. A Sprinter by the hour has a 4-hour minimum."], ["Between stops", "The same car and chauffeur wait for you."], PRICE("New York City address"), CHILD, AHEAD];
RAILS["limousine-service-nyc.html"] = [["Seats", "Up to 14 in a Luxury Sprinter, with up to 10 large and 2 small bags."], HOUR, ["No smoking", "In any of our vehicles."], AHEAD];
RAILS["black-car-service-brooklyn.html"] = [PRICE("address in Brooklyn"), FREE, HOUR, CHILD, AHEAD];
const DISTANCE = ["Your price", "You see the price when you book, and you can pay online."];
const DOGS = ["Dogs", "Small and large dogs, charged once per booking. Service animals ride free."];
const STOPS = ["Stops", "Up to 2 stops on the way, added when you book."];
const QUOTE = ["Your price", "You see the price when you book, and you can pay online."];
RAILS["locations/teterboro-airport.html"] = [["Your FBO", "The FBOs at Teterboro"], PRICE("New York City address"), CHILD, DOGS, AHEAD];
for (const [file, name] of Object.entries(AIRPORT_DISTANCE)) RAILS[file] = [["Where we meet you", `How we meet you at ${name.replace(/ Airport$/, "")}`], ["Flight tracking", "We move the pickup if your flight lands early or late."], QUOTE, FREE, CHILD, AHEAD];
for (const file of Object.keys(OUTSIDE)) RAILS[file] = [DISTANCE, FREE, CHILD, DOGS, AHEAD];
RAILS["long-distance-car-service.html"] = [["How far", "No distance limit, Toronto and Montreal included, booked online."], DISTANCE, STOPS, ["Coming back", "Add the return trip to the same booking."], CHILD];
RAILS["long-distance-car-service/nyc-to-philadelphia.html"] = [["Distance", "About 97 miles from Midtown to Center City."], ["Drive", "Close to 2 hours with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
const DOG_PRICE = `$${SMALL_DOG_CENTS / 100} per small dog and $${LARGE_DOG_CENTS / 100} per large dog`;
const FBO = (field) => [["Your FBO", `The FBOs at ${field}`], QUOTE, CHILD, DOGS, AHEAD];
const UNLISTED = (at) => [["Where we meet you", `How we meet you at ${at}`], ["Flight tracking", "We move the pickup if your flight lands early or late."], QUOTE, FREE, CHILD, AHEAD];
RAILS["locations/westchester-airport.html"] = [["Where we meet you", "How we meet you at Westchester"], ["Flight tracking", "For airline flights, we move the pickup if your flight lands early or late."], QUOTE, ["Free waiting", "45 minutes after a domestic airline landing and 60 after an international one."], CHILD, AHEAD];
RAILS["locations/morristown-airport.html"] = FBO("Morristown");
RAILS["locations/republic-airport.html"] = FBO("Republic");
RAILS["locations/philadelphia-airport.html"] = UNLISTED("PHL");
RAILS["locations/bradley-airport.html"] = UNLISTED("Bradley");
RAILS["long-distance-car-service/nyc-to-boston.html"] = [["Distance", "About 210 miles from Midtown to Back Bay."], ["Drive", "About 4 hours 30 minutes with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-washington-dc.html"] = [["Distance", "About 228 miles from Midtown to Capitol Hill."], ["Drive", "Close to 4 hours 50 minutes with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-atlantic-city.html"] = [["Distance", "About 128 miles from Midtown to the Boardwalk."], ["Drive", "Close to 2 hours 45 minutes with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-connecticut.html"] = [["Distance", "About 31 miles to Greenwich, 78 miles to New Haven and 138 miles to Foxwoods."], ["Drive", "About 50 minutes to Greenwich and close to 2 hours to New Haven with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-niagara-falls.html"] = [["Distance", "About 400 miles from Midtown to the falls."], ["Drive", "About 8 hours with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-toronto.html"] = [["Distance", "About 480 miles from Midtown to downtown Toronto."], ["Drive", "About 9 to 10 hours with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-montreal.html"] = [["Distance", "About 367 miles from Midtown to downtown Montreal."], ["Drive", "About 7 hours with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-baltimore.html"] = [["Distance", "About 190 miles from Midtown to the Inner Harbor."], ["Drive", "About 3 hours 30 minutes to 4 hours with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["long-distance-car-service/nyc-to-virginia.html"] = [["Distance", "About 235 miles to Alexandria, 335 to Richmond and 355 to Virginia Beach."], ["Drive", "About 5 hours to Alexandria, and 7 to 8 hours to Virginia Beach with light traffic."], DISTANCE, STOPS, CHILD, DOGS];
RAILS["pet-friendly-car-service-nyc.html"] = [["Dogs", "Up to 3 small and 3 large dogs on one booking, in any class."], ["Dog price", `${DOG_PRICE}, charged once per booking.`], ["Service animals", "Free on every trip, as the law requires."], CHILD, AHEAD];
RAILS["extra-luggage-car-service-nyc.html"] = [["Bags", "Free. Up to 14 of each size on one booking."], ["Cars", "Executive Sedan, Electric Class and First Class: 3 passengers with 2 large and 1 small bag."], ["SUVs", "Business SUV and Business Premium SUV: 6 passengers with 3 large and 2 small bags."], ["Sprinters", "Luxury Sprinter: up to 14 passengers with 10 large and 2 small bags, or fewer in a Jet or Limo Sprinter."], AHEAD];
RAILS["private-jet-car-service-nyc.html"] = [["Airfields", "Six private airfields around New York"], ["Teterboro price", PRICE("New York City address")[1]], ["Other airfields", "Cars at Westchester have a fixed price. For a Sprinter there and at the others, you see the price when you book."], ["For a passenger", "Add their name and mobile number, and the receipt comes to you."], CHILD, AHEAD];
RAILS["roadshow-transportation-nyc.html"] = [["By the hour", "3 to 12 hours online, with a 3-hour minimum. A Sprinter by the hour has a 4-hour minimum."], ["Where it starts", "Any address in the five boroughs, JFK or LaGuardia."], ["Between meetings", "The same car and chauffeur stay with you all day."], ["For a guest", "Book with the passenger's name and mobile."], AHEAD];
RAILS["sprinter-van-service-nyc.html"] = [["Seats", "Up to 14 passengers in one van."], ["Bags", "10 large and 2 small bags, or fewer in a Jet or Limo Sprinter."], ["Your price", "Airport transfers have a flat price. Other Sprinter trips show their price when you book."], ["By the hour", "A Sprinter by the hour has a 4-hour minimum."], ["Booking ahead", "Book a Sprinter at least 3 hours ahead."]];
RAILS["cruise-terminal-car-service-nyc.html"] = [["Terminals", "Manhattan, Brooklyn and Cape Liberty in Bayonne."], DISTANCE, ["Pier to airport", PRICE("New York City address")[1]], CHILD, AHEAD];
RAILS["wedding-car-service-nyc.html"] = [["By the hour", "3 to 12 hours online, with a 3-hour minimum. A Sprinter by the hour has a 4-hour minimum."], ["Wedding party", "Up to 14 guests in one Luxury Sprinter."], ["Outside the city", DISTANCE[1]], CHILD, AHEAD];
RAILS["family-airport-transportation-nyc.html"] = [CHILD, ["Passengers", "Count children and infants as passengers."], PRICE("New York City address"), FREE, AHEAD];
RAILS["holiday-car-service-nyc.html"] = [["By the hour", "3 to 12 hours online, with a 3-hour minimum. A Sprinter by the hour has a 4-hour minimum."], ["Between stops", "The same car and chauffeur wait for you."], ["Prices", "Hourly bookings have set prices with no surge, shown before you pay."], CHILD, AHEAD];
RAILS["hotel-car-service-nyc.html"] = [PRICE("New York City address"), ["For a guest", "Add their name and mobile number, and the receipt comes to you."], FREE, HOUR, AHEAD];
RAILS["black-car-service-nyc.html"] = [DISTANCE, STOPS, ["Tolls", "In the price of a ride between two addresses. By the hour, they're charged after the ride."], FREE, AHEAD];
RAILS["sightseeing-car-service-nyc.html"] = [["By the hour", "3 to 12 hours online, with a 3-hour minimum."], ["Between stops", "The same car and chauffeur wait for you."], ["Tour guide", "None in the car. You can bring your own."], ["Seats", "Up to 6 in an SUV, or 3 in a sedan."], CHILD];
RAILS["luxury-shopping-car-service-nyc.html"] = [["By the hour", "3 to 12 hours online, with a 3-hour minimum. A Sprinter by the hour has a 4-hour minimum."], ["Between stops", "The same car and chauffeur wait for you."], ["Bags", "2 large and 1 small in a sedan, 3 large and 2 small in an SUV."], AHEAD];
RAILS["vip-transportation-nyc.html"] = [["The car", "2026 or 2027 Cadillac Escalade ESV, up to 6 passengers."], ["Markings", "No company name and no roof sign."], ["For a guest", "Add their name and mobile number, and the receipt comes to you."], ["Private flights", "Pickup in the lobby or at the aircraft, subject to airport access and rules."], AHEAD];
RAILS["cadillac-escalade-chauffeur-service-nyc.html"] = [["Seats", "Up to 6 passengers."], ["Bags", "3 large and 2 small bags."], CHILD, ["By the hour", "3 to 12 hours online, with a 3-hour minimum."], AHEAD];
RAILS["conference-transportation-nyc.html"] = [["Javits Center", "655 West 34th Street, on Eleventh Avenue."], HOUR, ["For a guest", "Add their name and mobile number, and the receipt comes to you."], ["Bookings", "One for each car and each day."], AHEAD];
RAILS["travel-agency-car-service-nyc.html"] = [["For a guest", "Add their name and mobile number, and the receipt comes to you."], ["Payment", "By card online, or by a secure payment link."], ["Reference", "Add yours to the notes when you book."], ["Changes", "By email or WhatsApp, with our booking reference."], AHEAD];
RAILS["concert-sporting-event-transportation-nyc.html"] = [["Meeting place", "A corner we agree on when you book."], HOUR, FREE, DISTANCE, AHEAD];
RAILS["car-service-with-car-seat-nyc.html"] = [CHILD, ["Your chauffeur", "Always helps with the luggage and the car seat, and opens the door for you."], ["How to ask", "Choose the seats when you book online, or tell us by phone, email or WhatsApp."], ["Passengers", "Count children and infants as passengers."], PRICE("New York City address"), FREE];

for (const [file, rows] of Object.entries(RAILS)) {
  const { document } = read(file);
  const main = document.querySelector("main");
  check(`${file}: the rider facts box comes first in its grid, before the prose, with the exact labels and values`, () => {
    const aside = main.querySelector("aside.rail.c9-12");
    assert.ok(aside, "no aside.rail.c9-12");
    assert.equal(aside.getAttribute("aria-labelledby"), "lf-h");
    assert.equal(aside.hasAttribute("aria-label"), false);
    assert.ok(aside.parentElement.matches("div.grid12") && aside.parentElement.firstElementChild === aside, "the box is not the first child of its grid");
    assert.ok(aside.nextElementSibling.matches("div.prose.c1-8"), "no div.prose.c1-8 after the box");
    const crumbs = main.querySelector(":scope>div.frame>nav.crumbs").parentElement;
    assert.ok(crumbs.compareDocumentPosition(aside) & 4, "the box is not after the crumbs");
    assert.deepEqual(kids(aside).slice(0, 2).map(tagOf), ["h2#lf-h.rail__h", "dl.facts.facts--lead"]);
    assert.equal(norm(aside.firstElementChild.textContent), "Before you book");
    const got = [...aside.querySelectorAll("dl.facts--lead>div")].map((d) => [norm(d.querySelector("dt").textContent), norm(d.querySelector("dd").textContent)]);
    assert.deepEqual(got, rows);
    for (const dt of aside.querySelectorAll("dl.facts--lead dt")) assert.ok(dt.firstElementChild?.matches("svg.icon[aria-hidden=true]"), "a label has no icon first");
    assert.deepEqual([...aside.querySelectorAll(":scope>a")].map((a) => a.getAttribute("href")), ["/rates", "tel:+16467750556", "/book"]);
    assert.deepEqual([aside.querySelector("ul.jumps"), aside.querySelector("p.eyebrow")], [null, null], "the box keeps no nearby chips, the Nearby areas section has them");
    if (file.startsWith("locations/")) assert.equal(main.querySelectorAll("a.loc-card").length, 3);
  });
}

for (const [file, at, paragraphs] of [["locations/jfk-airport.html", "JFK", ["JFK doesn't let cars wait at the curb. Your chauffeur waits nearby, and once you have your bags, they call or message you with the exact spot at the curb or the car service pickup area. Our guide to meeting your driver at the airport lists the messages that help.","To skip the curb, add meet and greet. Your chauffeur waits inside the terminal near baggage claim with a name sign and takes your bags. There's an extra charge, plus any airport parking. We track your flight. You get 45 minutes of free waiting after a domestic landing and 60 minutes after an international landing."]], ["locations/laguardia-airport.html", "LaGuardia", ["Your flight number is enough for us to find your terminal. LaGuardia doesn't let cars wait at the curb. Your chauffeur waits nearby, and once you have your bags, they call or message you with the door to use at the arrivals curb or the car service pickup area.","With meet and greet, your chauffeur waits inside with a name sign and helps with your bags. There's an extra charge, plus any airport parking. We track your flight. You get 45 minutes of free waiting after a domestic landing and 60 minutes after an international landing."]]]) {
  const { document } = read(file);
  check(`${file}: section#arrival opens the prose right after the rider facts box, with its heading`, () => {
    const s = document.getElementById("arrival");
    assert.ok(s && s.tagName === "SECTION", "no section#arrival");
    assert.ok(s.parentElement.matches("div.prose.c1-8") && s.parentElement.firstElementChild === s, "section#arrival is not first in the prose");
    assert.ok(s.parentElement.previousElementSibling.matches("aside.rail"), "the rider facts box does not come before it");
    assert.equal(s.getAttribute("aria-labelledby"), "arrival-h");
    assert.equal(norm(document.getElementById("arrival-h").textContent), `How we meet you at ${at}`);
    assert.equal(document.querySelector('main aside.rail a[href="#arrival"]')?.textContent, `How we meet you at ${at}`);
  });
  check(`${file}: How we meet you is its heading, the two paragraphs that hold at every terminal and the safety tip, with no terminal picker, line or table, like Newark`, () => {
    const s = document.getElementById("arrival");
    assert.deepEqual([...s.children].map(tagOf), ["h2#arrival-h", "p", "p", "aside.tip"]);
    assert.deepEqual([...s.querySelectorAll(":scope>p")].map((p) => norm(p.textContent)), paragraphs);
    assert.deepEqual([...document.querySelectorAll("main .tpick, main .pick-say, main [data-t], main table, #pickup-caption")].filter((n) => !n.closest("#book-form")).map((n) => n.outerHTML.slice(0, 80)), []);
  });
  check(`${file}: the safety tip${at === "JFK" ? ", and no For now line, Howard Beach note or ride-share source in How we meet you" : ""}`, () => {
    const s = document.getElementById("arrival");
    const tip = s.querySelector(":scope>aside.tip");
    assert.ok(tip, "no aside.tip");
    assert.ok(tip.firstElementChild.matches("svg.icon") && tip.firstElementChild.querySelector("use").getAttribute("href") === "#i-shield", "the tip does not start with the i-shield icon");
    assert.equal(norm(tip.querySelector("h3").textContent), "Only go with your chauffeur");
    const ps = [...tip.querySelectorAll(":scope>p")].map((p) => norm(p.textContent));
    assert.deepEqual(ps.slice(0, 3), ["Say no to anyone in the terminal who offers you a ride. The Port Authority warns that they may be unlicensed.", "Your chauffeur calls or messages you, or waits with a name sign if you booked meet and greet.", "Licensed cars show T&LC on the plate and a Taxi and Limousine Commission (TLC) decal."]);
    const src = tip.querySelector('a[href="https://www.jfkairport.com/transportation/van-shuttle-service"]');
    if (at === "JFK") {
      assert.ok(src && src.target === "_blank" && src.rel === "noopener", "no source link in a new tab");
      assert.equal(norm(src.textContent), "Port Authority advice on rides at JFK (opens in a new tab)");
      assert.deepEqual([...s.querySelectorAll(":scope>p")].filter((p) => /for now|checked october/i.test(p.textContent)).map((p) => norm(p.textContent)), [], "a dated For now line");
      assert.equal(s.querySelector('a[href="https://www.jfkairport.com/transportation/ride-share-services"]'), null, "the ride-share source link");
      assert.doesNotMatch(norm(s.textContent), /Howard Beach|AirTrain|for now/i);
      assert.equal(s.querySelectorAll(":scope>p")[1].nextElementSibling, tip, "the safety tip follows the two paragraphs");
      assert.equal(document.querySelector("caption"), null, "a dated caption");
    } else assert.equal(src, null, "LaGuardia carries the JFK source link");
  });
}

check("locations/jfk-airport.html: nothing on the page or in its JSON-LD is dated September 2026, Getting to JFK says its passenger terminals are all on one loop road, and the terminals answer asks for the flight number, the same words in its FAQPage", () => {
  const html = readFileSync(join(ROOT, "locations/jfk-airport.html"), "utf8");
  assert.doesNotMatch(html, /September|Terminals 1, 4, 5, 7/);
  const { document } = read("locations/jfk-airport.html");
  assert.ok([...document.querySelectorAll("main p")].some((p) => norm(p.textContent) === "JFK is in Jamaica, on Jamaica Bay in southeast Queens, about 16 miles from Midtown Manhattan. Its passenger terminals are all on one loop road. The Van Wyck Expressway comes in from the north and the JFK Expressway from the west, off the Belt Parkway. The AirTrain runs around the same loop to Jamaica Station and Howard Beach. That helps if your group splits up when you land."));
  const want = "All of them. Give us your flight number when you book and we'll find your terminal.";
  const shown = [...document.querySelectorAll("main details")].find((d) => norm(d.querySelector("summary").textContent) === "Which terminals do you cover?");
  assert.equal(norm(shown.querySelector(".acc__body").textContent), want);
  const faq = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((el) => JSON.parse(el.textContent)["@graph"] || []).find((n) => n["@type"] === "FAQPage");
  assert.equal(faq.mainEntity.find((q) => q.name === "Which terminals do you cover?").acceptedAnswer.text, want);
});

check("the pages that send riders to the JFK, LaGuardia and Newark guides promise how we meet them, never a list for each terminal, and keep their links", () => {
  const SAID = [
    ["hotel-car-service-nyc.html", "Our JFK, LaGuardia and Newark pages show how your chauffeur meets you.", ["/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/locations/teterboro-airport", "/private-jet-car-service-nyc"]],
    ["sprinter-van-service-nyc.html", "Our JFK page explains where cars meet passengers.", ["/locations/jfk-airport"]],
    ["locations/staten-island.html", "Our JFK Airport page shows how your chauffeur meets you.", ["/locations/jfk-airport"]],
    ["locations/soho.html", "For arrivals, see JFK terminal pickups and LaGuardia terminal pickups.", ["/locations/jfk-airport", "/locations/laguardia-airport"]],
    ["locations/financial-district.html", "If you're arriving by plane, see JFK terminal pickups and LaGuardia terminal pickups.", ["/locations/jfk-airport", "/locations/laguardia-airport"]],
    ["pet-friendly-car-service-nyc.html", "At JFK, the spot depends on your terminal.", null],
    ["blog/jfk-lga-ewr-airport-transfer-guide-april-17.html", "Our JFK chauffeur service and LaGuardia arrivals pages show how we meet you.", ["/rates#add-ons", "/locations/jfk-airport", "/locations/laguardia-airport"]],
    ["blog/whatsapp-airport-pickup-coordination-nyc-april-24.html", "For more on each airport, see JFK terminal pickups and LaGuardia arrivals.", ["/locations/jfk-airport", "/locations/laguardia-airport"]],
  ];
  for (const [file, sentence, links] of SAID) {
    const p = [...read(file).document.querySelectorAll("main p")].filter((n) => norm(n.textContent).includes(sentence));
    assert.equal(p.length, 1, `${file}: ${sentence}`);
    if (links) assert.deepEqual([...p[0].querySelectorAll("a")].map((a) => a.getAttribute("href")), links, file);
  }
  for (const file of ["index.html", ...Object.keys(BASELINE).filter((f) => f !== "index.html")]) assert.doesNotMatch(norm(read(file).document.querySelector("main")?.textContent), /meets you at each terminal|passengers at each terminal|details (?:for|on|about) (?:each|every) terminal|spot for every terminal|for (?:each|every) terminal, see/i, file);
});

const HOURLY_POSTS = ["manhattan-hourly-chauffeur-service-april-10", "roadshow-day-manhattan-planning-november-19", "corporate-black-car-nyc-april-3", "wedding-event-limo-nyc-march-27", "nyc-prom-limo-booking-guide-march-13", "nyc-limo-service-comparison-guide-april-29"].map((s) => `blog/${s}.html`);
const AIRPORT_POSTS = ["jfk-lga-ewr-airport-transfer-guide-april-17", "whatsapp-airport-pickup-coordination-nyc-april-24", "best-black-car-service-brooklyn-queens-march-20"].map((s) => `blog/${s}.html`);
const POST_H2_IDS = {"blog/best-black-car-service-brooklyn-queens-march-20.html": ["which-airport-is-nearer-from-where", "the-bqe-and-its-narrow-middle", "over-newtown-creek-on-the-kosciuszko-bridge", "the-belt-the-jackie-robinson-and-the-van-wyck", "tolls-on-the-way-and-where-they-start", "when-a-train-is-the-simpler-answer"], "blog/car-seats-nyc-car-service-parents-november-19.html": ["do-car-services-have-car-seats", "car-seats-and-new-york-law", "which-seat-for-which-age", "booking-a-seat", "airport-pickups-with-children", "seats-on-long-trips", "visits-outside-the-city", "hourly-days-with-children"], "blog/chauffeur-service-nyc-booking-guide-april-30.html": ["three-licenses-behind-every-ride", "look-up-the-base-on-nyc-open-data", "check-the-car-and-the-driver", "where-illegal-rides-find-passengers", "questions-to-ask-before-you-pay", "what-a-written-quote-should-list"], "blog/corporate-black-car-nyc-april-3.html": ["what-a-black-car-base-is-in-new-york", "four-checks-before-signing", "line-items-on-a-new-york-invoice", "booking-with-us"], "blog/dog-nyc-to-boston-or-dc-november-19.html": ["the-train-with-a-dog", "flying-with-a-dog", "the-drive-to-boston", "the-drive-to-washington", "stops-for-your-dog", "which-car-suits-a-large-dog", "what-to-pack-for-the-drive"], "blog/flying-from-new-jersey-jfk-laguardia-november-19.html": ["which-airport-your-flight-uses", "the-crossing-the-car-takes", "rush-hour-at-the-river", "drive-times-to-jfk-and-laguardia", "private-flights-teterboro-and-morristown", "booking-the-ride-from-new-jersey"], "blog/jfk-lga-ewr-airport-transfer-guide-april-17.html": ["three-airports-three-different-trips", "which-airport-a-flight-uses", "curb-rules-that-set-pickup-timing", "how-early-to-leave", "rail-links-and-when-a-car-is-simpler", "arriving-from-abroad", "when-hourly-service-is-the-better-option"], "blog/manhattan-hourly-chauffeur-service-april-10.html": ["how-three-hours-are-billed-by-class", "why-the-car-waits-nearby-not-at-the-door", "charges-below-60th-street-and-below-96th-street", "three-manhattan-days-written-out", "the-days-midtown-locks-up", "when-point-to-point-is-still-the-answer"], "blog/nyc-cruise-terminal-black-car-service-guide-march-6.html": ["which-terminal-your-ship-uses", "reaching-piers-88-and-90", "reaching-red-hook", "embarkation-morning-bags-pick-the-vehicle", "return-day-and-customs"], "blog/nyc-limo-service-comparison-guide-april-29.html": ["stretch-sprinter-or-suv", "when-the-clock-starts", "gratuity-waiting-time-and-extras", "surcharges-set-by-the-state-and-the-mta", "surge-pricing-and-a-quoted-rate", "questions-to-ask-before-you-book"], "blog/nyc-prom-limo-booking-guide-march-13.html": ["when-the-2027-prom-season-falls", "what-a-parent-can-check-before-the-night", "alcohol-and-new-york-law", "photo-stops-and-curb-rules", "a-prom-night-hour-by-hour", "what-to-send-dispatch-the-day-before", "one-sprinter-or-two-suvs"], "blog/nyc-to-philadelphia-kids-car-or-amtrak-november-19.html": ["door-to-door-time", "when-to-leave", "bags-and-strollers", "car-seats-for-the-drive", "groups-of-three-to-five", "where-in-philadelphia", "the-trip-home"], "blog/roadshow-day-manhattan-planning-november-19.html": ["what-to-send-before-the-day", "a-sample-schedule", "how-the-car-waits-between-meetings", "starting-at-an-airport-or-teterboro", "adding-stamford-or-greenwich", "more-people-or-a-second-car", "paying-for-the-day"], "blog/stewart-westchester-macarthur-airports-by-car-november-19.html": ["who-flies-from-each-airport", "where-each-airport-is", "the-drive-from-midtown", "when-a-smaller-airport-is-closer", "a-car-against-the-bus-and-the-train", "private-flights", "booking-the-ride"], "blog/teterboro-airport-fbos-manhattan-november-19.html": ["five-fbos-and-no-airline-terminal", "which-fbo-your-flight-uses", "lincoln-tunnel-or-george-washington-bridge", "how-long-the-drive-takes", "booking-a-car-to-your-fbo", "families-and-dogs-on-a-private-flight", "trips-beyond-manhattan"], "blog/wedding-event-limo-nyc-march-27.html": ["start-from-the-times-that-cannot-move", "a-wedding-day-timeline-template", "city-hall-ceremonies", "where-a-car-can-wait-at-a-venue", "dates-that-change-the-plan", "one-sprinter-several-cars-or-a-guest-shuttle"], "blog/whatsapp-airport-pickup-coordination-nyc-april-24.html": ["why-the-car-cannot-wait-at-the-door", "where-drivers-wait-for-your-message", "where-you-are-met", "four-messages-worth-sending", "when-the-flight-changes", "international-arrivals", "if-someone-offers-you-a-ride"]};
for (const file of POSTS) {
  const { document, html } = read(file);
  const body = document.querySelector("main>article>section.section.frame>div.grid12>div.prose.c1-8");
  check(`${file}: In short opens the body, then In this guide links every body h2 by its id`, () => {
    assert.ok(body, "no body prose");
    assert.deepEqual(kids(body).slice(0, 2).map(tagOf), ["section.in-short", "nav.toc-post"]);
    const box = body.firstElementChild;
    assert.equal(norm(box.querySelector(":scope>h2").textContent), "In short");
    assert.ok(box.querySelectorAll(":scope>ul>li").length >= 3, "In short holds fewer than 3 points");
    const heads = [...body.querySelectorAll(":scope>h2")];
    assert.ok(heads.length >= 4, `${heads.length} body h2`);
    assert.deepEqual(heads.map((h) => h.id), POST_H2_IDS[file], "the body h2 ids changed");
    const want = heads.map((h) => [`#${h.id}`, norm(h.textContent)]);
    const toc = body.children[1];
    assert.equal(norm(toc.firstElementChild.textContent), "In this guide");
    assert.equal(toc.getAttribute("aria-labelledby"), toc.firstElementChild.id);
    assert.deepEqual([...toc.querySelectorAll(":scope>ol>li>a")].map((a) => [a.getAttribute("href"), norm(a.textContent)]), want);
    const rail = document.querySelector("main>article aside.rail.c9-12");
    const copy = rail.firstElementChild;
    assert.ok(copy.matches("nav.toc-post.toc-post--rail"), "the post rail does not start with nav.toc-post--rail");
    assert.equal(norm(copy.firstElementChild.textContent), "In this guide");
    assert.deepEqual([...copy.querySelectorAll(":scope>ol>li>a")].map((a) => [a.getAttribute("href"), norm(a.textContent)]), want);
    assert.doesNotMatch(document.body.textContent, /Key points/);
  });
  check(`${file}: the date line ends with the reading time from the body word count`, () => {
    const line = norm(document.querySelector("main>article>section.band .rail>p:not(.lede)").textContent);
    const clone = body.cloneNode(true);
    clone.querySelector("nav.toc-post").remove();
    const words = norm(clone.textContent).split(" ").filter(Boolean).length;
    assert.ok(line.endsWith(`, ${Math.max(1, Math.round(words / 230))} min read`), line);
  });
  check(`${file}: the rail Book a car is secondary, so the closing card holds the one gold Book a car`, () => {
    const main = document.querySelector("main");
    assert.equal(main.querySelector("aside.rail a.btn:not(.btn--ghost)"), null, "the rail has a gold button");
    assert.ok(main.querySelector('aside.rail a.btn.btn--ghost[href^="/book"]'), "the rail lost its Book a car");
    assert.ok(main.querySelector(".section--close a.btn:not(.btn--ghost)"), "the closing card has no gold button");
  });
  if (HOURLY_POSTS.includes(file)) check(`${file}: the closing and rail Book a car buttons open By the hour`, () => {
    const main = document.querySelector("main");
    assert.equal(main.querySelectorAll('a[href="/book"]').length, 0, "a plain /book link is left in main");
    assert.equal(main.querySelector(".section--close a.btn").getAttribute("href"), "/book?trip-type=hour&hours=3");
    assert.equal(main.querySelector('aside.rail a.btn[href^="/book"]').getAttribute("href"), "/book?trip-type=hour&hours=3");
  });
  if (AIRPORT_POSTS.includes(file)) check(`${file}: the closing paragraph links Book a JFK transfer and Book a LaGuardia transfer inside a sentence`, () => {
    const close = document.querySelector("main .section--close");
    const p = [...close.querySelectorAll("p")].find((x) => !x.querySelector("a.lnk, a.btn, a.tel") && !x.classList.contains("eyebrow"));
    assert.deepEqual([...p.querySelectorAll("a")].map((a) => [a.getAttribute("href"), norm(a.textContent), a.className]), [["/locations/jfk-airport", "Book a JFK transfer", ""], ["/locations/laguardia-airport", "Book a LaGuardia transfer", ""]]);
  });
}

{
  const { document } = read("blog.html");
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  check("blog.html: every card prints Updated Mon D, YYYY from its post's dateModified, and the featured card has one link in the Tab order", () => {
    const cards = [...document.querySelectorAll("main article")];
    assert.equal(cards.length, 17);
    for (const c of cards) {
      const href = c.querySelector("h2 a").getAttribute("href");
      const post = read(`${href.slice(1)}.html`).document;
      const dm = [...post.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => { const j = JSON.parse(s.textContent); return j["@graph"] || [j]; }).find((n) => n["@type"] === "BlogPosting").dateModified.slice(0, 10);
      const [y, m, d] = dm.split("-").map(Number);
      const t = c.querySelector("time.note__date");
      assert.equal(t.getAttribute("datetime"), dm, href);
      assert.equal(norm(t.textContent), `Updated ${MON[m - 1]} ${d}, ${y}`, href);
    }
    const second = cards[0].querySelector("p a.lnk");
    assert.equal(second.getAttribute("tabindex"), "-1");
    assert.equal(second.getAttribute("aria-hidden"), "true");
  });
  check("blog.html: every Blog.blogPost entry in the JSON-LD has its card's title as the headline and its card's text as the description", () => {
    const blog = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []).find((n) => n["@type"] === "Blog");
    const cards = [...document.querySelectorAll("main article")].map((c) => [`https://www.nycluxride.com${c.querySelector("h2 a").getAttribute("href")}`, norm(c.querySelector("h2").textContent), norm(c.querySelector("h2 ~ p").textContent)]);
    assert.deepEqual(blog.blogPost.map((post) => [post.url, norm(post.headline), norm(post.description)]).sort(), cards.sort());
  });
}

{
  const { document } = read("faq.html");
  check("faq.html: the lede under the H1 lists the topics and does not repeat the H1", () => {
    const h1 = norm(document.querySelector("main h1").textContent);
    const lede = norm(document.querySelector("main h1 ~ p.lede, main .lede").textContent);
    assert.equal(lede, "What to know about booking, airports, trains, waiting time, our cars and payment.");
    assert.ok(!lede.toLowerCase().includes(h1.toLowerCase()), lede);
  });
}

{
  const fix = [
    ["locations/bronx.html", "On board", "Free Wi-Fi in every class, charging ports in the executive fleet"],
    ["locations/upper-west-side.html", "On board", "Free Wi-Fi in every class, charging ports in the executive fleet"],
    ["locations/laguardia-airport.html", "On board", "Free Wi-Fi in every class, charging ports in the executive fleet"],
    ["locations/soho.html", "Confirmation", "In writing before your ride"],
    ["locations/financial-district.html", "Early rides", "Pickups at any hour, including before the markets open"],
    ["locations/upper-east-side.html", "Regular bookings", "Repeat pickups, set up once"],
  ];
  for (const [file, b, span] of fix) {
    const { document } = read(file);
    check(`${file}: the honesty fix "${b} / ${span}" holds`, () => {
      assert.ok([...document.querySelectorAll("main ul.assure>li")].some((li) => norm(li.querySelector("b")?.textContent) === b && norm(li.querySelector("span")?.textContent) === span));
    });
  }
  check("locations/soho.html and locations/upper-east-side.html: the rewritten blocks are word for word", () => {
    const soho = read("locations/soho.html").document;
    assert.ok([...soho.querySelectorAll("main p")].some((p) => norm(p.textContent) === "The most common mix-up is West Broadway, a different street from Broadway, four short blocks to the west past Mercer, Greene and Wooster Streets. Another is the same house number on two streets. 100 Greene Street and 100 Wooster Street are one block apart and look almost the same from a car. Give us the cross street with the number, and neither is a problem."));
    const ues = read("locations/upper-east-side.html").document;
    assert.ok([...ues.querySelectorAll("main p")].some((p) => norm(p.textContent) === "If you have rides that repeat, like a weekly appointment on York Avenue or a school run, ask us to set them up as regular bookings. Then you don't book each one. You can book any class by the hour, with a 3-hour minimum, or 4 hours in a Sprinter. See hourly rates."));
  });
  check("the strings the honesty fixes removed appear on no page", () => {
    const gone = ["Wireless internet", "which is why every booking in this area asks for one", "Evening bookings acknowledged the day before", "Pre-market departures accepted", "household account", "Route knowledge is the last piece", "A chauffeur who has driven the same district for years"];
    const hits = [];
    for (const file of [...BANNERS, "locations.html", "blog.html", ...POSTS]) for (const s of gone) if (read(file).html.includes(s)) hits.push(`${file}: ${s}`);
    assert.deepEqual(hits, []);
  });
}

for (const file of Object.keys(AREAS).concat("locations/laguardia-airport.html")) {
  const { document } = read(file);
  check(`${file}: the hourly band ends with Book by the hour`, () => {
    const text = document.querySelector("main .section--band .svc__text");
    const last = text.lastElementChild.querySelector("a.lnk");
    assert.ok(last, "the band does not end with a .lnk");
    assert.deepEqual([last.getAttribute("href"), norm(last.textContent)], ["/book?trip-type=hour&hours=3", "Book by the hour"]);
  });
}

{
  const { document } = read("services.html");
  const ENDS = { "airport-transfers": [["/book", "Book an airport transfer"]], hourly: [["/book?trip-type=hour&hours=3", "Book by the hour"]], corporate: [["https://wa.me/16467750556?text=Hi%20NYC%20LUX%20RIDE%2C%20I%27d%20like%20to%20book%20a%20car%20for%20my%20company.", "Book a car for your team on WhatsApp (opens in a new tab)"]], weddings: [["/book?trip-type=hour&class=sprinter", "Book a Sprinter by the hour"]], prom: [["/book?trip-type=hour&class=sprinter", "Book a Sprinter by the hour"]], cruise: [["/book", "Book a cruise transfer"]], "long-distance": [["/book", "Book a long distance trip"]], roadshow: [["/book?trip-type=hour&hours=3", "Book a roadshow day"]], "private-jet": [["/book", "Book a car to your FBO"]], sprinter: [["/book?class=sprinter", "Book the Sprinter"]], dogs: [["/book", "Book a ride with your dog"]] };
  check("services.html: each of the eleven sections ends with its one booking link, the Sprinter ones with the 4-hour minimum line", () => {
    for (const [id, want] of Object.entries(ENDS)) {
      const text = document.getElementById(id).querySelector(".svc__text");
      const lnks = [...text.querySelectorAll("a.lnk")];
      assert.deepEqual(lnks.map((a) => [a.getAttribute("href"), norm(a.textContent)]), want, id);
      const sprinter = want[0][0].includes("class=sprinter");
      const end = text.lastElementChild;
      assert.ok(end.contains(lnks[0]), `${id}: the link is not at the end`);
      if (sprinter) {
        assert.deepEqual([...end.children].map((e) => e.tagName), ["P", "P"], `${id}: the link and its line share one block`);
        assert.ok(end.firstElementChild.contains(lnks[0]));
        assert.equal(norm(end.lastElementChild.textContent), "A Sprinter by the hour has a 4-hour minimum.");
      }
    }
    const wa = document.querySelector("#corporate a.lnk");
    assert.deepEqual([wa.target, wa.rel], ["_blank", "noopener"]);
    assert.doesNotMatch(document.querySelector("main").textContent.replace(/<form[\s\S]*<\/form>/, "").split(SEAT).join(" "), /\$\s*\d/);
  });
}

check("chauffeur-service-nyc.html: Where hourly bookings go says once that the chauffeur waits nearby and gives no curb rules, Airport stops on an hourly booking has its heading alone on the left and three short paragraphs on the right, and the JFK sentence says how we meet you", () => {
  const doc = read("chauffeur-service-nyc.html").document;
  const text = norm(doc.querySelector("main").textContent);
  const legs = [...doc.querySelectorAll("main h2")].find((h) => norm(h.textContent) === "Airport stops on an hourly booking").closest("section");
  const [left, right] = legs.querySelectorAll(":scope .grid12 > .prose");
  assert.deepEqual([left.className, left.children.length, left.firstElementChild.tagName, right.className], ["prose c1-5", 1, "H2", "prose c7-12"]);
  assert.equal(norm(right.firstElementChild.textContent), "If the airport is the last stop of your hourly booking, it's part of the hours you booked.");
  assert.ok(right.children[1].textContent.startsWith("If you're arriving by plane,"));
  assert.equal(norm([...doc.querySelectorAll("main p")].map((p) => p.textContent).find((t) => t.startsWith("In the busy parts of the city"))), "In the busy parts of the city, your chauffeur waits nearby and comes back when you message. See all our service areas.");
  assert.ok(text.includes("Our JFK chauffeur service page explains how we meet you."));
  for (const gone of ["NYC DOT", "No Standing", "double parking", "idling", "you can book it two ways", "costs nothing more", "pickup spot for every terminal"]) assert.ok(!text.includes(gone), gone);
  assert.deepEqual([...legs.querySelectorAll("a")].filter((a) => a.getAttribute("href") === "/locations/jfk-airport").length, 1);
});

for (const [file, prefix, classes] of [["chauffeur-service-nyc.html", "/book?trip-type=hour&hours=3&class=", ["suv", "premium", "first", "sedan"]], ["limousine-service-nyc.html", "/book?class=", ["suv", "premium", "first", "sprinter"]], ["black-car-service-brooklyn.html", "/book?class=", ["premium", "first", "sedan", "electric"]]]) {
  const { document } = read(file);
  check(`${file}: the fleet card Book links carry their class and the seat glyph is #i-user`, () => {
    const links = [...document.querySelectorAll("main .fleet-card a.lnk")].filter((a) => norm(a.textContent) === "Book a car");
    assert.deepEqual(links.map((a) => a.getAttribute("href")), classes.map((c) => (file === "limousine-service-nyc.html" && c === "sprinter" ? "/book?trip-type=hour&class=" : prefix) + c + (file === "limousine-service-nyc.html" && c === "sprinter" ? "&sprinter=sprinter-white-limo" : "")));
    for (const a of links) assert.match(a.getAttribute("aria-label"), /^Book a car \(/);
    assert.equal(document.querySelectorAll('main use[href="#i-seat"]').length, 0);
    assert.ok(document.querySelectorAll('main .fleet-card use[href="#i-user"]').length >= 4);
  });
  check(`${file}: the First Class fleet card shows the Mercedes-Benz S-Class as on /fleet`, () => {
    const card = document.querySelector('main .fleet-card a.lnk[href$="class=first"]').closest(".fleet-card");
    assert.equal(norm(card.querySelector(".fleet-card__name").textContent), "Mercedes-Benz S-Class");
    assert.equal(card.querySelector("picture img").getAttribute("src"), "/fleet/mercedes-s-class-600.webp");
    assert.equal(card.querySelector("picture img").getAttribute("alt"), "Black Mercedes-Benz S-Class in a courtyard at night");
    assert.equal(norm(card.querySelector("figcaption").textContent), "S-Class First Class");
    assert.deepEqual([...card.querySelectorAll("a.lnk")].map((a) => a.getAttribute("aria-label").replace(/^.*\(/, "(")), ["(First Class, Mercedes-Benz S-Class)", "(First Class, Mercedes-Benz S-Class)"]);
    assert.doesNotMatch([...document.querySelectorAll("main .fleet-card")].map((c) => c.innerHTML).join(""), /bmw-7-series|BMW 7 Series/);
  });
}

{
  const s = read("locations/staten-island.html").document;
  const c = read("blog/nyc-limo-service-comparison-guide-april-29.html").document;
  check("the comparison guide shows the Luxury Sprinter cabin and locations/staten-island.html its waterfront photo, each with its alt and caption", () => {
    for (const [doc, sel, slug, alt, cap] of [[c, "main>article>section.section--tight figure", "sprinter-jet", "Inside a Luxury Sprinter: two leather captain's chairs facing a screen", "Mercedes-Benz Sprinter Luxury Sprinter"], [s, "figure.banner__photo", "page-staten-island", "Chauffeur opening the door of a black Mercedes-Benz S-Class for a passenger on a waterfront at sunset, with the city skyline across the water", "Mercedes-Benz S-Class First Class"]]) {
      const img = doc.querySelector(`${sel} picture img`);
      assert.equal(img.getAttribute("src"), `/fleet/${slug}-900.webp`);
      assert.equal(img.getAttribute("alt"), alt);
      assert.equal(norm(doc.querySelector(`${sel} figcaption`).textContent), cap);
      for (const src of doc.querySelectorAll(`${sel} source`)) assert.doesNotMatch(src.getAttribute("srcset"), /sprinter-limo/);
      assert.ok(doc.querySelector('head link[rel="preload"][as="image"]').getAttribute("imagesrcset").startsWith(`/fleet/${slug}-300.avif`));
    }
  });
}

{
  const { document } = read("fleet.html");
  check("fleet.html: the Mercedes-Benz S-Class row header keeps S-Class in one nowrap span, so it does not split at its hyphen", () => {
    const th = [...document.querySelectorAll('th[scope="row"]')].find((t) => norm([...t.childNodes].filter((n) => !n.matches?.(".rate-table__class")).map((n) => n.textContent).join("")) === "Mercedes-Benz S-Class");
    assert.ok(th, "no Mercedes-Benz S-Class row header");
    assert.deepEqual([...th.querySelectorAll("span.nowrap")].map((n) => n.textContent), ["S-Class"]);
  });
}


{
  const { document } = read("locations/newark-airport.html");
  check("locations/newark-airport.html: section#arrival opens the prose right after the rider facts box, with its heading, the curb rule, the Ride App line for every terminal and no terminal picker until each terminal has its own pickup point", () => {
    const s = document.getElementById("arrival");
    assert.ok(s && s.tagName === "SECTION" && s.parentElement.matches("div.prose.c1-8") && s.parentElement.firstElementChild === s, "section#arrival is not first in the prose");
    assert.ok(s.parentElement.previousElementSibling.matches("aside.rail"), "the rider facts box does not come before it");
    assert.equal(norm(document.getElementById("arrival-h").textContent), "How we meet you at Newark");
    assert.equal(document.querySelector('main aside.rail a[href="#arrival"]')?.textContent, "How we meet you at Newark");
    const ps = [...s.querySelectorAll(":scope>p")].map((p) => norm(p.textContent));
    assert.ok(ps[0].startsWith("At Newark, a driver can't wait at the curb unless the passenger and bags are already there."), ps[0]);
    assert.ok(ps[1].endsWith("Don't follow the Ride App Pick Up signs. They lead to the rideshare pickup areas, like floor 3 of the Terminal C garage."), ps[1]);
    assert.equal(s.querySelector("fieldset.tpick, table"), null, "a terminal picker or table before each terminal has its own pickup point");
  });
  check("locations/newark-airport.html: the price answer says any taxes, never plain taxes, in the page and in its JSON-LD", () => {
    const answer = "It depends on the class you book. Each class has its own fixed price at Newark and at JFK, to or from any Manhattan address, with tolls, airport fees and the service fee included. See both airports side by side.";
    assert.ok([...document.querySelectorAll("main p")].some((p) => norm(p.textContent) === answer), "the FAQ answer");
    const graph = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((el) => JSON.parse(el.textContent)["@graph"] || []);
    const faq = graph.find((node) => node["@type"] === "FAQPage");
    assert.ok(faq.mainEntity.some((q) => q.acceptedAnswer.text === answer), "the JSON-LD answer");
    assert.doesNotMatch(document.querySelector("main").textContent, /airport fees and taxes included|airport fees and taxes\./);
  });
  check("locations/newark-airport.html: the safety tip says no to offered rides and names no New York City rule or JFK source", () => {
    const tip = document.querySelector("#arrival > aside.tip");
    assert.ok(tip && tip.firstElementChild.matches("svg.icon") && tip.firstElementChild.querySelector("use").getAttribute("href") === "#i-shield");
    assert.equal(norm(tip.querySelector("h3").textContent), "Only go with your chauffeur");
    assert.deepEqual([...tip.querySelectorAll(":scope>p")].map((p) => norm(p.textContent)), ["Say no to anyone in the terminal who offers you a ride.", "Your chauffeur calls or messages you, or waits with a name sign if you booked meet and greet."]);
    assert.doesNotMatch(document.querySelector("main").textContent, /TLC drivers may not|jfkairport\.com/);
    assert.equal(document.querySelector('main a[href^="https://www.jfkairport.com"]'), null);
  });
  check("locations/newark-airport.html: the international arrivals line says who can use Mobile Passport Control, and the map marks Newark as this page", () => {
    assert.ok([...document.querySelectorAll("main p")].some((p) => norm(p.textContent).endsWith("It's for U.S. citizens, lawful permanent residents, Canadian citizen visitors and returning Visa Waiver Program travelers with an approved ESTA.")));
    assert.ok(document.querySelector('main .citymap a.cm-port[href="/locations/newark-airport"][aria-current="page"]'), "the EWR marker is not the current page");
    assert.equal(document.querySelectorAll("main .citymap a[aria-current]").length, 1);
  });
}

{
  const { document } = read("car-service-with-car-seat-nyc.html");
  check("car-service-with-car-seat-nyc.html: the sections run How to ask, Our seats with the three seats on the owner's sheet, Car seats in taxis and car services, Count children as passengers, Two car seats in one car, Infant seats for newborns, the four airports, Hourly days and big groups, long trips, families outside the city, dogs and kids, then the questions", () => {
    const h2 = [...document.querySelectorAll("main h2")].filter((h) => !h.closest("form, aside")).map((h) => [h.id, norm(h.textContent)]);
    assert.deepEqual(h2, [["ask", "How to ask for a car seat"], ["seats", "Our seats"], ["taxis-and-the-law", "Car seats in taxis and car services"], ["passengers", "Count children as passengers"], ["two-car-seats-h", "Two car seats in one car"], ["newborns-h", "Infant seats for newborns"], ["seat-airports-h", "Car seats at JFK, LaGuardia, Newark and Teterboro"], ["groups-h", "Hourly days and big groups"], ["long-trips-h", "Long trips with kids"], ["families-h", "Families in New Jersey, Long Island and Westchester"], ["dogs-kids-h", "Dogs and kids in one car"], ["", "Questions about car seats"], ["close-h", "Book a car with a car seat"]]);
    assert.doesNotMatch(document.querySelector("main").textContent, /\[|NHTSA|American Academy of Pediatrics|certified|trained/);
    assert.deepEqual([...document.querySelectorAll("main details summary")].map((x) => norm(x.textContent)), ["Do car services in NYC have car seats?", "Do I need a car seat in a New York taxi?", "Do you install the car seat?", "Can I ride with a newborn?", "Can I book a car with two car seats?", "How do we count children when we book?", "Can I get a car seat to JFK?", "Can my dog ride with the children?"]);
  });
}

const SEAT_LINKS = [
  ["faq.html", "our car seat page"],
  ["index.html", "Car service with car seats"],
  ["rates.html", "Child, infant and booster seats"],
  ["services.html", `Child, infant and booster seats, ${SEAT}, charged at booking.`],
  ["about.html", `Child, infant and booster seats, ${SEAT}, charged at booking.`],
  ["limousine-service-nyc.html", `Child, infant and booster seats, ${SEAT}, charged at booking.`],
  ["fleet.html", `Child, infant and booster seats are ${SEAT}, charged at booking.`],
  ["chauffeur-service-nyc.html", `Child, infant and booster seats, ${SEAT}, charged at booking.`],
  ["black-car-service-brooklyn.html", `Child, infant and booster seats, ${SEAT}, charged at booking.`],
  ...[...Object.keys(AREAS), ...Object.keys(AIRPORTS), ...Object.keys(AIRPORT_DISTANCE), ...Object.keys(OUTSIDE), ...Object.keys(ROUTES), "long-distance-car-service.html"].map((f) => [f, `Child, infant and booster seats, ${SEAT}, charged at booking.`]),
  ["locations/jfk-airport.html", "our car seat page"],
  ["blog/jfk-lga-ewr-airport-transfer-guide-april-17.html", `Child, infant and booster seats are ${SEAT}, charged at booking.`],
  ["blog/best-black-car-service-brooklyn-queens-march-20.html", `Child, infant and booster seats are ${SEAT}, charged at booking.`],
  ["blog/whatsapp-airport-pickup-coordination-nyc-april-24.html", "book car seats with your ride"],
];
check("the pages that state the child seat charge link that line, word for word, to the car seat page, and no page says child seats are free or included", () => {
  const miss = SEAT_LINKS.filter(([file, text]) => ![...read(file).document.querySelectorAll('main a[href="/car-service-with-car-seat-nyc"]')].some((a) => norm(a.textContent) === text));
  assert.deepEqual(miss, []);
  const free = SEAT_LINKS.filter(([file]) => /(child|car|infant|toddler|booster) seats?[^.]{0,40}\b(free|included|no charge|nothing to your fare)\b|\bfree (child|car) seats?/i.test(norm(read(file).document.querySelector("main").textContent)));
  assert.deepEqual(free, []);
});
check("the airport guide, the pickup guide and the Staten Island page link Newark Liberty to the Newark Airport page in context", () => {
  const want = [["blog/jfk-lga-ewr-airport-transfer-guide-april-17.html", "/locations/newark-airport", "Newark Liberty"], ["blog/whatsapp-airport-pickup-coordination-nyc-april-24.html", "/locations/newark-airport#arrival", "Our Newark Airport page"], ["locations/staten-island.html", "/locations/newark-airport", "Newark Liberty"]];
  assert.deepEqual(want.filter(([file, href, text]) => ![...read(file).document.querySelectorAll(`main .prose a[href="${href}"]`)].some((a) => norm(a.textContent) === text)), []);
});

check("rates.html, services.html and corporate-car-service-nyc.html: the airport text links the JFK, LaGuardia and Newark pages in one sentence that names those three airports, and services.html links meet and greet to the add-ons where it says how airport pickups work", () => {
  const line = "Pickup details for JFK, LaGuardia and Newark are on their airport pages.";
  for (const [file, scope] of [["rates.html", (d) => d.getElementById("airport-h").closest(".prose")], ["services.html", (d) => d.getElementById("airport-transfers")], ["corporate-car-service-nyc.html", (d) => d.getElementById("airports")]]) {
    const p = [...scope(read(file).document).querySelectorAll("p")].find((x) => norm(x.textContent) === line);
    assert.ok(p, `${file}: no airport pages sentence in the airport section`);
    assert.deepEqual([...p.querySelectorAll("a")].map((a) => [a.getAttribute("href"), norm(a.textContent)]), [["/locations/jfk-airport", "JFK"], ["/locations/laguardia-airport", "LaGuardia"], ["/locations/newark-airport", "Newark"]], file);
  }
  const at = [...read("services.html").document.querySelectorAll("#airport-transfers p")].find((p) => norm(p.textContent).startsWith("At JFK and the other airports, your chauffeur meets you at the curb or the car service pickup area"));
  assert.deepEqual([...at.querySelectorAll("a")].map((a) => [a.getAttribute("href"), norm(a.textContent)]), [["/locations/jfk-airport", "JFK"], ["/rates#add-ons", "meet and greet"]]);
});
check("corporate-car-service-nyc.html: the car list has every class of api/_rates.mjs once, in its order, each with its seats", () => {
  const rows = [...read("corporate-car-service-nyc.html").document.querySelectorAll("#fleet ul.assure li")].map((li) => [norm(li.querySelector("b").textContent), Number(/up to (\d+) passengers/i.exec(norm(li.querySelector(":scope > span").textContent))?.[1])]);
  assert.deepEqual(rows, Object.values(CLASSES).map((c) => [c.name, c.seats]));
});

check("every Child seats row has the child icon, never the shield of Licensed and insured, on each page that has one", () => {
  const found = {};
  for (const dir of ["", "blog/", "locations/", "long-distance-car-service/"]) for (const file of readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".html")).map((f) => dir + f)) for (const name of [...read(file).document.querySelectorAll("main li > b, main dt")].filter((n) => norm(n.textContent) === "Child seats")) {
    const icon = (name.matches("dt") ? name : name.parentNode).querySelector("svg use");
    if (icon) (found[icon.getAttribute("href")] ||= []).push(file);
  }
  assert.deepEqual(Object.keys(found), ["#i-child"], JSON.stringify({ ...found, "#i-child": undefined }));
  assert.ok(found["#i-child"].length >= 70, String(found["#i-child"].length));
});

check("corporate-car-service-nyc.html: services.html #corporate and the corporate checklist post link the page in their copy, and the page leaves out the executive fleet Wi-Fi line until the owner confirms it", () => {
  const svc = [...read("services.html").document.querySelectorAll('#corporate .prose a[href="/corporate-car-service-nyc"]')].map((a) => norm(a.textContent));
  assert.deepEqual(svc, ["corporate car service"]);
  const post = [...read("blog/corporate-black-car-nyc-april-3.html").document.querySelectorAll('main .prose a[href="/corporate-car-service-nyc"]')].map((a) => norm(a.textContent));
  assert.deepEqual(post, ["corporate car service"]);
  const { document } = read("corporate-car-service-nyc.html");
  assert.doesNotMatch(document.querySelector("main").textContent, /Wi-Fi|executive fleet/i);
  assert.equal(norm(document.querySelector("main h1").textContent), "Corporate and executive car service in New York City");
});

const ldNodes = (document) => [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => { const j = JSON.parse(s.textContent); return j["@graph"] || [j]; });
const ldAnswer = (document, name) => ldNodes(document).filter((n) => n["@type"] === "FAQPage").flatMap((n) => n.mainEntity).find((q) => q.name === name)?.acceptedAnswer.text;
check(`car-service-with-car-seat-nyc.html and faq.html: child seats are offered on one-way trips too at ${SEAT}, the price of api/_rates.mjs, charged at booking, in the lede, the answers, their JSON-LD and the Service description, and the first answer and How to ask say charged for each ride, with a round trip as two rides, with the price`, () => {
  const seat = read("car-service-with-car-seat-nyc.html").document;
  const faq = read("faq.html").document;
  const answer = `Yes. Child, infant and booster seats are available on airport transfers, one-way trips and hourly bookings. They are ${SEAT} for each ride, charged at booking. A round trip counts as two rides.`;
  assert.equal(norm(seat.querySelector("main .lede").textContent), `Child, infant and booster seats are ${SEAT}, charged at booking, on airport transfers, one-way trips and by the hour. You choose the seats when you book, and we fit them before the car leaves.`);
  assert.deepEqual([norm(seat.querySelector("#q-car-seats .acc__body").textContent), ldAnswer(seat, "Do car services in NYC have car seats?")], [answer, answer]);
  assert.equal(ldNodes(seat).find((n) => n["@type"] === "Service").description, `Child, infant and booster seats are ${SEAT}, charged at booking, on airport transfers, one-way trips and by the hour. You choose the seats when you book, and we fit them before the car leaves.`);
  assert.deepEqual([...seat.querySelectorAll("#q-car-seats a")], []);
  const install = "Yes, in every car. Choose the seats when you book, and we install them before pickup.";
  assert.deepEqual([norm(seat.querySelector("#q-install .acc__body").textContent), ldAnswer(seat, "Do you install the car seat?")], [install, install]);
  const airport = "Yes, at JFK, LaGuardia, Newark and Teterboro. Each seat is added to your price when you book.";
  assert.deepEqual([norm(seat.querySelector("#q-airport-seat .acc__body").textContent), ldAnswer(seat, "Can I get a car seat to JFK?")], [airport, airport]);
  const ask = [...seat.querySelectorAll("#ask ~ p")].map((p) => norm(p.textContent));
  assert.equal(ask[0], `When you book online, choose the seats you need and add each child's age, weight and height in the notes. The price is ${SEAT} for each ride, and a round trip counts as two rides. Our seats are the Nuna RAVA, the Safety 1st Grow and Go and a backless booster.`);
  assert.doesNotMatch(norm(seat.querySelector("main").textContent), /step 3/i, "the seat counts show at step 3 for a priced trip and beside the request for a trip our dispatch team prices, so the page names no step");
  assert.ok(ask[1].endsWith("Tell us which seats you need, with each child's age, weight and height. If you've already booked, add your reference and travel date."), ask[1]);
  assert.deepEqual([seat.title, seat.querySelector('meta[name="description"]').getAttribute("content")], ["Car Service with Car Seats NYC, $20 per seat | NYC LUX RIDE", "Child, infant and booster seats on airport rides, trips and hourly bookings in NYC. $20 per seat for each ride, charged at booking."]);
  const q = [...faq.querySelectorAll("main details")].find((d) => norm(d.querySelector("summary").textContent) === "Do your cars have car seats?");
  const tail = "See our car seat page for more.";
  assert.deepEqual([norm(q.querySelector(".acc__body").textContent).endsWith(tail), ldAnswer(faq, "Do your cars have car seats?").endsWith(tail)], [true, true]);
});
check(`child seats are charged for each ride, as api/_trip.mjs prices them: the car seat page, the family page and the two blog posts with children say so, and no page, description or JSON-LD says a seat is charged once`, () => {
  const blocks = (document) => [...document.body.querySelectorAll("p, li, dd, dt, td, th, summary, figcaption, h1, h2, h3, h4")].map((e) => norm(e.textContent));
  const starting = (file, start) => blocks(read(file).document).filter((text) => text.startsWith(start));
  assert.deepEqual(starting("car-service-with-car-seat-nyc.html", "The seats can be a mix"), [`The seats can be a mix, such as an infant seat for the baby and a booster seat for an older child. Each is charged at booking, at ${SEAT} for each ride.`]);
  assert.deepEqual(starting("car-service-with-car-seat-nyc.html", "If you book the ride home"), ["If you book the ride home on the same booking, the seats are charged for both rides."]);
  assert.deepEqual(starting("family-airport-transportation-nyc.html", "Child, infant and booster seats are"), [`Child, infant and booster seats are ${SEAT}, charged at booking. With the ride home on the same booking, each seat is charged for both rides.`]);
  const parents = "blog/car-seats-nyc-car-service-parents-november-19.html";
  assert.deepEqual([...read(parents).document.querySelectorAll(".in-short li")].slice(0, 2).map((li) => norm(li.textContent)), [`Child, infant and booster seats are ${SEAT}, charged at booking.`, "A round trip charges each seat on both rides."]);
  assert.ok(norm(read(parents).document.querySelector("#booking-a-seat + p").textContent).includes(" A seat is charged for each ride, and a round trip counts as two rides. "));
  assert.deepEqual(starting(parents, "For a weekend away"), ["For a weekend away, add the ride home when you book. The seats stay on the booking for both rides, and you pay for them on each ride."]);
  assert.ok(norm(read("blog/nyc-to-philadelphia-kids-car-or-amtrak-november-19.html").document.querySelector("#car-seats-for-the-drive + p").textContent).endsWith(`Child, infant and booster seats are ${SEAT}, charged at booking. With the trip home, each one is charged for both rides.`));
  const strings = (node) => (typeof node === "string" ? [node] : Array.isArray(node) ? node.flatMap(strings) : node && typeof node === "object" ? Object.values(node).flatMap(strings) : []);
  const once = Object.keys(BASELINE).flatMap((file) => {
    const { document } = read(file);
    const texts = [...blocks(document), ...[...document.querySelectorAll('meta[name="description"], meta[property="og:description"]')].map((m) => m.getAttribute("content")), ...strings(ldNodes(document))];
    return texts.filter((text) => /\bseats?\b/i.test(text)).flatMap((text) => text.split(/(?<=[.!?])\s+/)).filter((s) => /\b(once|one charge)\b/i.test(s) && /\b(charg\w*|pay\w*)\b/i.test(s) && !/\b(dogs?|pets?)\b/i.test(s)).map((s) => `${file}: ${s}`);
  });
  assert.deepEqual(once, []);
  assert.ok(Object.keys(BASELINE).length > 100 && Object.keys(BASELINE).includes("rates.html") && Object.keys(BASELINE).includes("book.html"));
});
check("car-service-with-car-seat-nyc.html: the owner's answers of 2026-12-07 are where a parent looks first, the chauffeur who always helps with the luggage and the car seat and opens the door second in the rider facts box, and the seats installed before pickup in every car with newborns welcome right after it in the questions, the same in the page and in JSON-LD, with no word on who buckles the child in", () => {
  const { document } = read("car-service-with-car-seat-nyc.html");
  const facts = [...document.querySelectorAll("main aside.rail dl.facts--lead > div")].map((d) => [d.querySelector("dt use").getAttribute("href"), norm(d.querySelector("dt").textContent), norm(d.querySelector("dd").textContent)]);
  assert.deepEqual(facts[1], ["#i-chauffeur", "Your chauffeur", "Always helps with the luggage and the car seat, and opens the door for you."]);
  const want = [["q-install", "Do you install the car seat?", "Yes, in every car. Choose the seats when you book, and we install them before pickup."], ["q-newborn", "Can I ride with a newborn?", "Yes, newborns are welcome."]];
  const shown = [...document.querySelectorAll("main details")].map((d) => [d.id, norm(d.querySelector("summary").textContent), norm(d.querySelector(".acc__body").textContent)]);
  assert.deepEqual(shown.slice(2, 4), want);
  const ld = ldNodes(document).find((n) => n["@type"] === "FAQPage").mainEntity.map((q) => [q.name, q.acceptedAnswer.text]);
  assert.deepEqual(ld.slice(2, 4), want.map(([, q, a]) => [q, a]));
  assert.doesNotMatch(norm(document.querySelector("main").textContent), /\bbuckl/i);
});
check("locations/staten-island.html and black-car-service-brooklyn.html: the toll answers say tolls are in the price on one-way trips and charged after the ride on hourly trips, and the cost answer covers every trip, visible and in JSON-LD", () => {
  const si = read("locations/staten-island.html").document;
  const bk = read("black-car-service-brooklyn.html").document;
  assert.ok([...si.querySelectorAll("main p")].some((p) => norm(p.textContent).endsWith("Tolls are in the price on one-way trips. On hourly trips, they are charged after the ride.")), "the route paragraph");
  const toll = "Yes, both ways. Tolls are in the price on one-way trips, and on hourly trips they are charged after the ride. A round trip over the bridge means two tolls.";
  assert.deepEqual([norm(si.querySelector("#q-toll .acc__body").textContent), ldAnswer(si, "Is the Verrazzano toll charged both ways?")], [toll, toll]);
  const cost = "Airport rides to or from JFK, LaGuardia, Newark and Teterboro show their fixed total by vehicle class before you book, with tolls, airport fees and the service fee included. Cars between New York City and Westchester Airport have a fixed total too. Other one-way trips, long ones too, show their total on the booking page. We price hourly bookings by vehicle class, with a 3-hour minimum, or 4 hours in a Sprinter, for days with several stops. See all rates.";
  assert.deepEqual([norm(bk.querySelector("#q-brooklyn-cost .acc__body").textContent), ldAnswer(bk, "How much does black car service in Brooklyn cost?")], [cost, cost]);
});
check("corporate-car-service-nyc.html: the busy times answer keeps the no surge claim to airport rides to or from New York City and hourly bookings, and says other one-way trips, long ones too, show their total before you pay, visible and in JSON-LD", () => {
  const { document } = read("corporate-car-service-nyc.html");
  const answer = "Not on airport rides to or from New York City or on hourly bookings. Those have set prices with no surge. Other one-way trips, long ones too, show their total before you pay. See all rates.";
  assert.deepEqual([norm(document.querySelector("#q-busy-times .acc__body").textContent), ldAnswer(document, "Do busy times change the price?")], [answer, answer]);
});

check("about.html: the vehicle count in At a glance equals the vehicles listed on fleet.html", () => {
  const fleet = read("fleet.html").document.querySelectorAll("h3.fleet-card__name").length;
  const dt = [...read("about.html").document.querySelectorAll("dt")].find((d) => d.textContent.trim() === "Vehicles");
  assert.deepEqual([fleet, dt.nextElementSibling.textContent.trim()], [15, "15"]);
});

const SUV_SEATS = CLASSES.suv.seats;
const PAGE_FILES = (dir = "") => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (["test", "node_modules", "assets", "fleet", "scripts", "api"].includes(e.name) || e.name.startsWith(".") ? [] : PAGE_FILES(join(dir, e.name))) : e.name.endsWith(".html") ? [join(dir, e.name)] : []));
const pageText = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;|\s+/g, " ");

check(`every page and its structured data seats ${SUV_SEATS} in a Business SUV, Business Premium SUV or VIP First Class SUV, as CLASSES says, and no sentence still gives an SUV 5 seats`, () => {
  assert.deepEqual([CLASSES.suv.seats, CLASSES.premium.seats, CLASSES.vip.seats], [6, 6, 6]);
  const SUV = /\b(SUVs?|Escalade|Suburban|Denali|Navigator)\b/;
  const FIVE = [/\b(seats?|takes?|carr(y|ies)|holds?|fits?|room for|up to)\s+(up to\s+)?5\b(?!\s*(minutes|miles|hours|stops|days|AM|PM|:|,\d))/i, /\b5 (passengers|people|seats|each|in an? SUV)\b/i, /\bfour or five\b/i];
  const found = [];
  for (const file of PAGE_FILES()) {
    for (const sentence of pageText(read(file).html).split(/(?<=[.!?"])\s+/)) if (SUV.test(sentence) && FIVE.some((re) => re.test(sentence))) found.push(`${file}: ${sentence.trim().slice(0, 160)}`);
    if (/\b(more than 5|6 to 14)\b/.test(pageText(read(file).html))) found.push(`${file}: a group size bucket still ends an SUV at 5`);
  }
  assert.deepEqual(found, []);
  const has = (file, text) => assert.ok(norm(pageText(read(file).html)).includes(text), `${file}: ${text}`);
  has("about.html", `3 in a sedan, ${SUV_SEATS} in an SUV, 14 in a Sprinter.`);
  has("blog/nyc-prom-limo-booking-guide-march-13.html", `Two Business SUVs carry ${2 * SUV_SEATS} between them, ${SUV_SEATS} each with 3 large and 2 small bags, and they arrive as two groups at two times.`);
  has("blog/wedding-event-limo-nyc-march-27.html", `A Business SUV carries ${SUV_SEATS} with room for luggage`);
  has("blog/wedding-event-limo-nyc-march-27.html", `For a wedding party of ${SUV_SEATS + 1} to 14, one Sprinter works better than several cars`);
  has("chauffeur-service-nyc.html", `Groups of more than ${SUV_SEATS} ride in the Luxury Sprinter class`);
  has("long-distance-car-service/nyc-to-atlantic-city.html", "For four to six, the Business SUV or Business Premium SUV keeps everyone in one car.");
  for (const file of ["locations/upper-west-side.html", "locations/long-island-city.html"]) has(file, `Business SUV ${SUV_SEATS} seats , 3 large and 2 small bags`);
  const boston = read("long-distance-car-service/nyc-to-boston.html").document;
  const answer = `A Business SUV or Business Premium SUV. Both seat ${SUV_SEATS} and take 3 large and 2 small bags.`;
  assert.deepEqual([norm(boston.querySelector("#q-bos-four .acc__body").textContent), ldAnswer(boston, "Which car fits four people and bags?")], [answer, answer]);
  const philly = read("blog/nyc-to-philadelphia-kids-car-or-amtrak-november-19.html").document;
  assert.deepEqual([...philly.querySelectorAll('a[href="#groups-of-three-to-five"], h2#groups-of-three-to-five')].map((e) => norm(e.textContent)), Array(3).fill("Groups of three to six"));
  assert.deepEqual([...read("schedule.html").document.querySelectorAll("#s-passengers option")].map((o) => o.textContent), ["Select a number", "1", "2", "3", "4", "5", "6", "7 to 14"]);
});

check("no page books a Sprinter by the hour at a set number of hours, so /book opens Duration at the live Sprinter minimum, apart from rates.html, whose rows the live minimum renders, and /services and /limousine-service-nyc keep their three links", () => {
  const found = [], kept = [];
  for (const file of PAGE_FILES()) {
    for (const a of read(file).document.querySelectorAll('a[href^="/book?"]')) {
      const q = new URLSearchParams(a.getAttribute("href").slice(6));
      if (q.get("trip-type") !== "hour" || q.get("class") !== "sprinter") continue;
      if (file === "rates.html") continue;
      kept.push(`${file} ${a.getAttribute("href")}`);
      if (q.has("hours")) found.push(`${file}: ${a.getAttribute("href")}`);
    }
  }
  assert.deepEqual(found, []);
  assert.deepEqual(kept.sort(), ["limousine-service-nyc.html /book?trip-type=hour&class=sprinter&sprinter=sprinter-white-limo", "services.html /book?trip-type=hour&class=sprinter", "services.html /book?trip-type=hour&class=sprinter"]);
});

if (failures) {
  console.error(`\n${failures} pages-content assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll pages-content tests passed");
process.exit(0);
