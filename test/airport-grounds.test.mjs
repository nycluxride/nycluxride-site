import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { baseTree } from "./bases.mjs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const DB = "http://127.0.0.1:54433";
Object.assign(process.env, { GOOGLE_MAPS_SERVER_KEY: "grounds-test-not-a-key", PAYMENTS_ENABLED: "true", PRICES_LIVE: "on", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "grounds-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "grounds-ticket-secret-0123456789abcdef", SUPABASE_URL: DB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_groundsGroundsGrounds01", SUPABASE_SECRET_KEY: "sb_secret_testgroundsGroundsGround001" });
for (const name of ["GOOGLE_MOCK", "MAP_MOCK", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "GOOGLE_MAPS_JS", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK", "TRACK_DEV_KEY", "VERCEL_ENV"]) delete process.env[name];

const BASE = `${baseTree("8e6dfb8")}/api`;
const RealDate = Date;
const started = Date.now();
let shift = 0;
globalThis.Date = class extends RealDate {
  constructor(...given) {
    if (given.length) super(...given);
    else super(started + shift);
  }
  static now() {
    return started + shift;
  }
};

const MAIN = {
  hpn: "Westchester County Airport, 240 Airport Road, White Plains, NY 10604",
  teb: "Teterboro Airport, Teterboro, NJ 07608",
  mmu: "Morristown Municipal Airport, 8 Airport Road, Morristown, NJ 07960",
  jfk: "John F. Kennedy International Airport, Queens, NY 11430",
  lga: "LaGuardia Airport, East Elmhurst, NY 11371",
  ewr: "Newark Liberty International Airport, Newark, NJ 07114",
};
const POINT = { hpn: [41.066959, -73.707575], teb: [40.850103, -74.060837], mmu: [40.795712, -74.421269], jfk: [40.641311, -73.778139], lga: [40.776927, -73.873966], ewr: [40.688484, -74.176864] };
const NAME = { hpn: "Westchester County Airport", teb: "Teterboro Airport", mmu: "Morristown Airport", jfk: "JFK Airport", lga: "LaGuardia Airport", ewr: "Newark Liberty International Airport" };
const ZONE = { hpn: "hpn", teb: "teb", mmu: "airport-other", jfk: "jfk", lga: "lga", ewr: "ewr" };
const FIELDS = Object.keys(MAIN);

const ON = {
  hpn: [
    ["67 Tower Road", "West Harrison", "NY", "10604", [41.06376, -73.71464]],
    ["73 Tower Road", "West Harrison", "NY", "10604", [41.06355, -73.71352]],
    ["79 Tower Road", "West Harrison", "NY", "10604", [41.06338, -73.71261]],
    ["85 Tower Road", "West Harrison", "NY", "10604", [41.06324, -73.7118]],
    ["136 Tower Road", "West Harrison", "NY", "10604", [41.06287, -73.71025]],
    ["184 Airport Road", "White Plains", "NY", "10604", [41.07032, -73.70546]],
    ["2 Hangar Road", "White Plains", "NY", "10604", [41.06717, -73.70359]],
    ["240 Airport Road", "White Plains", "NY", "10604", [41.06864, -73.70425]],
  ],
  teb: [
    ["485 Industrial Avenue", "Teterboro", "NJ", "07608", [40.85128, -74.06847]],
    ["233 Industrial Avenue", "Teterboro", "NJ", "07608", [40.85496, -74.06482]],
    ["111 Fred Wehran Drive", "Teterboro", "NJ", "07608", [40.85234, -74.0554]],
    ["101 Charles A Lindbergh Drive", "Teterboro", "NJ", "07608", [40.8445, -74.0685]],
    ["112 Charles A. Lindbergh Drive", "Teterboro", "NJ", "07608", [40.841902, -74.066215]],
    ["200 Fred Wehran Drive", "Teterboro", "NJ", "07608", [40.854115, -74.054731]],
  ],
  mmu: [
    ["1 Airport Road", "Morristown", "NJ", "07960", [40.795247, -74.425297]],
    ["50 Airport Road", "Morristown", "NJ", "07960", [40.794165, -74.426051]],
    ["8 Airport Road", "Morristown", "NJ", "07960", [40.795712, -74.421269]],
  ],
  jfk: [],
  lga: [],
  ewr: [["15 Brewster Road", "Newark", "NJ", "07114", [40.70708, -74.17008]]],
};
const ON_PICKED = {
  hpn: [["NetJets", "White Plains", "NY", "10604", [41.07616, -73.71019]], ["Signature Flight Support HPN - Westchester County Airport", "White Plains", "NY", "10604", [41.06324, -73.7118]], ["Performance Flight", "White Plains", "NY", "10604", [41.07014, -73.70549]], ["Hangar 26", "White Plains", "NY", "10577", [41.07647, -73.70942]]],
  teb: [["Jet Aviation", "Teterboro", "NJ", "07608", [40.841902, -74.066215]], ["FBO Office", "Teterboro", "NJ", "07608", [40.85336, -74.06605]], ["Tradewind Aviation", "Moonachie", "NJ", "07074", [40.84552, -74.06769]], ["Hangar 112", "Hasbrouck Heights", "NJ", "07604", [40.84436, -74.0658]], ["Signature Aviation TEB South, Charles A Lindbergh Drive", "Teterboro", "NJ", "07608", [40.8445, -74.0685], "101 Charles A Lindbergh Dr"], ["Signature Flight Support, Industrial Avenue", "Teterboro", "NJ", "07608", [40.85128, -74.06847], "485 Industrial Ave"], ["Signature Aviation", "Teterboro", "NJ", "07608", [40.854115, -74.054731], "200 Fred Wehran Dr"], ["Atlantic Aviation TEB", "Teterboro", "NJ", "07608", [40.85496, -74.06482], "233 Industrial Ave"]],
  mmu: [["Hangar D8", "Morristown", "NJ", "07960", [40.7952, -74.4269]], ["Hangar 9", "Whippany", "NJ", "07981", [40.795247, -74.425297]], ["Aviation Office", "Florham Park", "NJ", "07932", [40.794165, -74.426051]]],
  jfk: [["Modern Aviation JFK", "Jamaica", "NY", "11430", [40.6602, -73.7895]], ["Hangar 19", "South Ozone Park", "NY", "11420", [40.65502, -73.8202]], ["Hangar 17", "Jamaica", "NY", "11434", [40.65531, -73.81187]]],
  lga: [["Sheltair LGA", "East Elmhurst", "NY", "11371", [40.77357, -73.88582]], ["Hangar 7", "East Elmhurst", "NY", "11370", [40.77229, -73.88653]]],
  ewr: [["Signature Aviation EWR", "Newark", "NJ", "07114", [40.70708, -74.17008]], ["1 Conrad Road", "Newark", "NJ", "07114", [40.70445, -74.17004]], ["132 Carson Road", "Newark", "NJ", "07114", [40.68464, -74.19086]], ["FedEx Hangar", "Elizabeth", "NJ", "07201", [40.675, -74.18438]]],
};
const KEPT = {
  jfk: [["TWA Hotel", "Jamaica", "NY", "11430", [40.64577, -73.77767]]],
  ewr: [["Terminal C, Newark Liberty International Airport", "Newark", "NJ", "07114", [40.69632, -74.17659]], ["Newark Liberty International Airport Marriott", "Newark", "NJ", "07114", [40.6905, -74.1745]]],
};
const OFF = {
  hpn: [
    ["55 New King Street", "West Harrison", "NY", "10604", [41.06882, -73.71558]],
    ["Highway Yard", "West Harrison", "NY", "10604", [41.0694, -73.7153]],
    ["4441 Purchase Street", "West Harrison", "NY", "10604", [41.06494, -73.71669]],
    ["8 Wolfe Lane", "Purchase", "NY", "10577", [41.06032, -73.71778]],
    ["38 Wolfe Lane", "West Harrison", "NY", "10604", [41.06136, -73.7089]],
    ["4300 Purchase Street", "Purchase", "NY", "10577", [41.06073, -73.71972]],
    ["4455 Purchase Street", "West Harrison", "NY", "10604", [41.06541, -73.7186]],
    ["12 Stone Ridge Road", "West Harrison", "NY", "10604", [41.05978, -73.70757]],
    ["1194 King Street", "Greenwich", "CT", "06831", [41.06328, -73.69637]],
    ["Brunswick School", "Greenwich", "CT", "06830", [41.06885, -73.70053]],
    ["20 New King Street", "West Harrison", "NY", "10604", [41.08143, -73.71296]],
    ["11 New King Street", "White Plains", "NY", "10604", [41.08175, -73.7151]],
    ["83 Belle Fair Road", "Port Chester", "NY", "10573", [41.05782, -73.69611]],
    ["67 Tower Hill Drive", "Port Chester", "NY", "10573", [41.01913, -73.66452]],
    ["Renaissance Westchester Hotel", "White Plains", "NY", "10604", [41.02651, -73.72262]],
    ["Doral Arrowwood", "Rye Brook", "NY", "10573", [41.04483, -73.68913]],
  ],
  teb: [
    ["101 Industrial Avenue", "Hasbrouck Heights", "NJ", "07604", [40.85092, -74.06988]],
    ["100 Moonachie Avenue", "Moonachie", "NJ", "07074", [40.83811, -74.06307]],
    ["359 Route 17 South", "Wood-Ridge", "NJ", "07075", [40.84817, -74.07678]],
    ["Element New York Wood Ridge", "Wood-Ridge", "NJ", "07075", [40.84875, -74.07644]],
    ["Travelodge South Hackensack", "South Hackensack", "NJ", "07606", [40.8584, -74.05084]],
    ["Teterboro Landing", "Teterboro", "NJ", "07608", [40.86258, -74.06263]],
    ["19 Teterboro Landing Drive", "Teterboro", "NJ", "07608", [40.85957, -74.0613]],
    ["Hilton Hasbrouck Heights Meadowlands", "Hasbrouck Heights", "NJ", "07604", [40.87151, -74.06178]],
  ],
  mmu: [
    ["21 Airport Road", "Morristown", "NJ", "07960", [40.79545, -74.42979]],
    ["25 Airport Road", "Morristown", "NJ", "07960", [40.79635, -74.42964]],
    ["45 Airport Road", "Morristown", "NJ", "07960", [40.79915, -74.42904]],
    ["Hyatt House Morristown", "Morris Township", "NJ", "07960", [40.79232, -74.43324]],
    ["230 Park Avenue", "Florham Park", "NJ", "07932", [40.79043, -74.43082]],
    ["325 Columbia Turnpike", "Florham Park", "NJ", "07932", [40.78913, -74.41003]],
    ["Archer Hotel", "Florham Park", "NJ", "07932", [40.77989, -74.42697]],
    ["Sonesta Select Whippany Hanover", "Whippany", "NJ", "07981", [40.81466, -74.40064]],
    ["The Westin Governor Morris", "Morristown", "NJ", "07960", [40.79758, -74.45872]],
  ],
  jfk: [
    ["182-11 Eastern Road", "Jamaica", "NY", "11430", [40.65273, -73.76433]],
    ["Marriott New York JFK Airport", "Jamaica", "NY", "11436", [40.66731, -73.79666]],
    ["Hampton Inn", "Jamaica", "NY", "11436", [40.66741, -73.7949]],
    ["135-30 140th Street", "Jamaica", "NY", "11436", [40.66733, -73.7986]],
    ["JFK Inn", "Jamaica", "NY", "11434", [40.66615, -73.78195]],
    ["145-72 159th Street", "Jamaica", "NY", "11434", [40.66289, -73.78036]],
    ["177-25 Rockaway Boulevard", "Jamaica", "NY", "11434", [40.65677, -73.76768]],
    ["JFK Long Term Parking", "South Ozone Park", "NY", "11420", [40.66391, -73.81772]],
    ["150-46 182nd Street", "Springfield Gardens", "NY", "11413", [40.65583, -73.76605]],
  ],
  lga: [
    ["19-06 81st Street", "East Elmhurst", "NY", "11370", [40.77283, -73.88965]],
    ["21-44 81st Street", "East Elmhurst", "NY", "11370", [40.76971, -73.88912]],
    ["New York LaGuardia Airport Marriott", "East Elmhurst", "NY", "11369", [40.76901, -73.86761]],
    ["Aloft New York LaGuardia Airport", "East Elmhurst", "NY", "11369", [40.77035, -73.86992]],
    ["Courtyard Marriott", "East Elmhurst", "NY", "11369", [40.76915, -73.87946]],
    ["National Car Rental", "East Elmhurst", "NY", "11369", [40.76959, -73.87464]],
    ["107-02 Grand Central Parkway", "East Elmhurst", "NY", "11369", [40.76738, -73.86499]],
  ],
  ewr: [
    ["Hilton Newark Airport", "Elizabeth", "NJ", "07201", [40.6868, -74.19385]],
    ["Renaissance Newark Airport Hotel", "Elizabeth", "NJ", "07201", [40.68355, -74.19427]],
    ["Holiday Inn Express", "Elizabeth", "NJ", "07201", [40.68457, -74.19408]],
    ["Hampton Inn & Suites", "Newark", "NJ", "07114", [40.69906, -74.18771]],
    ["DoubleTree by Hilton Newark Airport", "Newark", "NJ", "07114", [40.71295, -74.16435]],
    ["14 Port Street", "Newark", "NJ", "07114", [40.70729, -74.15603]],
    ["The Parking Spot 2", "Newark", "NJ", "07114", [40.69721, -74.18864]],
    ["1210 Corbin Street", "Elizabeth", "NJ", "07201", [40.68389, -74.16315]],
  ],
};
const COUNTY = { hpn: "Westchester County", teb: "Bergen County", mmu: "Morris County", jfk: "Queens County", lga: "Queens County", ewr: "Essex County" };
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const typedText = ([main, city, state, zip]) => `${main}, ${city}, ${state} ${zip}`;
const pickText = ([main, city, state]) => `${main}, ${city}, ${state}`;
const places = new Map();
const spots = new Map(FIELDS.map((field) => [MAIN[field], POINT[field]]));
const part = (types, longText, shortText = longText) => ({ types, longText, shortText });
const STATES = { NY: "New York", NJ: "New Jersey", CT: "Connecticut" };
function detailsOf([main, city, state, zip, [latitude, longitude], street], county, types) {
  const queens = county === "Queens County";
  return {
    id: `ChIJ${slug(main)}`,
    formattedAddress: `${street || (/^\d/.test(main) ? main : "1 Main Street")}, ${city}, ${state} ${zip}, USA`,
    addressComponents: [part(["locality", "political"], city), ...(queens ? [part(["sublocality_level_1", "political"], "Queens")] : []), part(["administrative_area_level_2", "political"], state === "CT" ? "Fairfield County" : county), part(["administrative_area_level_1", "political"], STATES[state], state), part(["postal_code"], zip), part(["country", "political"], "United States", "US")],
    types: types || (/^\d/.test(main) ? ["street_address"] : ["point_of_interest", "establishment"]),
    location: { latitude, longitude },
  };
}
for (const field of FIELDS) {
  for (const row of [...ON[field], ...ON_PICKED[field], ...(KEPT[field] || []), ...OFF[field]]) {
    places.set(`ChIJ${slug(row[0])}`, detailsOf(row, COUNTY[field]));
    spots.set(typedText(row), row[4]);
    spots.set(pickText(row), row[4]);
    spots.set(typedText([`${row[0]}, ${NAME[field]}`, ...row.slice(1)]), row[4]);
  }
}

const TOWNS = {
  "1535 Broadway, New York, NY 10036": [40.7585, -73.9862],
  "100 Court St, Brooklyn, NY 11201": [40.6906, -73.9917],
  "Pelham, NY 10803": [40.9098, -73.8079],
  "12 Washington St, Hoboken, NJ 07030": [40.7371, -74.0309],
  "10 Elm St, Greenwich, CT 06830": [41.0262, -73.6282],
  "1500 Market St, Philadelphia, PA 19102": [39.952584, -75.165953],
  "14 Main St, East Hampton, NY 11937": [40.9634, -72.1848],
};
for (const [text, at] of Object.entries(TOWNS)) spots.set(text, at);

const db = { version: 0, book: null };
const sent = [];
const routes = [];
const looked = [];
const RAD = Math.PI / 180;
const drive = ([a, b], [c, d]) => {
  const x = (d - b) * RAD * Math.cos(((a + c) / 2) * RAD);
  return Math.max(0.3, (Math.hypot(x, (c - a) * RAD) * 6371 * 1.27) / 1.609344);
};
const spotOf = (waypoint) => {
  const at = waypoint.placeId ? (places.has(waypoint.placeId) ? [places.get(waypoint.placeId).location.latitude, places.get(waypoint.placeId).location.longitude] : null) : spots.get(waypoint.address);
  if (!at) throw new Error(`no point for ${JSON.stringify(waypoint)}`);
  return at;
};
const BOOKED = { "67 Tower Road, West Harrison, NY 10604": 15.2, [MAIN.hpn]: 18.2 };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u === `${DB}/rest/v1/rpc/price_book`) return Response.json({ version: db.version, book: db.book });
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push(form);
    return Response.json({ id: "cs_test_g1r2o3u4n5d6s7G8r9O0", url: "https://checkout.stripe.com/c/pay/cs_test_g1r2o3u4n5d6s7G8r9O0", amount_total: total });
  }
  const place = /^https:\/\/places\.googleapis\.com\/v1\/places\/(ChIJ[\w-]+)\?/.exec(u);
  if (place) return places.has(place[1]) ? Response.json(places.get(place[1])) : new Response("{}", { status: 404 });
  const located = /^https:\/\/geocode\.googleapis\.com\/v4\/geocode\/(places|address)\/([^?]+)\?/.exec(u);
  if (located) {
    const text = decodeURIComponent(located[2]);
    looked.push(text);
    const [latitude, longitude] = spotOf(located[1] === "places" ? { placeId: text } : { address: text });
    return Response.json(located[1] === "places" ? { location: { latitude, longitude } } : { results: [{ location: { latitude, longitude } }] });
  }
  if (u.startsWith("https://routes.googleapis.com/")) {
    const body = JSON.parse(init.body);
    const points = [body.origin, ...(body.intermediates || []), body.destination];
    routes.push(points);
    const at = points.map(spotOf);
    if (at.every((point) => String(point) === String(at[0]))) return Response.json({ routes: [{ duration: "0s" }] });
    const booked = body.destination.address === "Pelham, NY 10803" && BOOKED[body.origin.address];
    const miles = booked || at.slice(1).reduce((sum, to, i) => sum + drive(at[i], to), 0);
    const spot = ([latitude, longitude]) => ({ latLng: { latitude, longitude } });
    return Response.json({ routes: [{ duration: `${Math.round(miles * 100)}s`, distanceMeters: Math.round(miles * 1609.344), polyline: { encodedPolyline: "" }, legs: at.slice(1).map((to, i) => ({ startLocation: spot(at[i]), endLocation: spot(to), travelAdvisory: {} })), travelAdvisory: {} }] });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-|receipt-|places-)/.test(String(args[0]))) quiet(...args);
};

const R = await import("../api/_rates.mjs");
const P = await import("../api/_prices.mjs");
const T = await import("../api/_trip.mjs");
const PL = await import("../api/_places.mjs");
const K = await import("../api/_ticket.mjs");
const G = await import("../api/_grounds.mjs");
const MAIL = await import("../api/_mail.mjs");
const { LABELS } = await import("../api/_copy.mjs");
const EDITS = await import("../api/_edits.mjs");
const DETAILS = await import("../api/_details.mjs");
const NOTICES = await import("../api/_notices.mjs");
const NEW = { book: await import("../api/book.mjs"), places: await import("../api/places.mjs"), route: await import("../api/route.mjs") };
const OLD_PL = await import(`${BASE}/_places.mjs`);
const OLD_P = await import(`${BASE}/_prices.mjs`);
const OLD = { book: await import(`${BASE}/book.mjs`), places: await import(`${BASE}/places.mjs`) };
const { SNAPSHOT: OWNER } = await import(`${BASE}/_prices-snapshot.mjs`);

let failures = 0;
async function test(name, fn) {
  const only = process.env.ONLY;
  if (only && !new RegExp(only).test(name)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 16).join("\n       ")}`);
  }
}

const LOCAL = "http://127.0.0.1:4173";
const SESSION = "0f0e0d0c-0b0a-4a0b-8c0d-0e0f10111213";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(started + n * 86400000));
const DATE = ["2027-01-20", day(3)].sort().at(-1);
const BACK = new Date(Date.parse(`${DATE}T12:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10);
let asked = 0;
let rested = 0;
let nonces = 0;
function rest(calls = 1) {
  if (asked + calls - rested <= 20) return;
  rested = asked;
  shift += 61000;
}
function post(path, body) {
  rest();
  asked += 1;
  return new Request(`${LOCAL}/api/${path}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.${(asked >> 16) & 255}.${(asked >> 8) & 255}.${asked & 255}` }, body: JSON.stringify(body) });
}
const nonceOf = () => `nonce-grounds-${String(++nonces).padStart(10, "0")}`;
async function ask(M, fields, action = "options", nonce = nonceOf()) {
  const before = sent.length;
  const body = { trip_type: "one", date: DATE, time: "10:00", passengers: "2", class: "premium", tip: "0", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", ...fields, action, nonce };
  const answer = await (await M.book.POST(post("book", body))).json();
  return { answer, form: sent.length > before ? [...sent[before]] : null };
}
async function pick(M, row) {
  const [id, label] = [`ChIJ${slug(row[0])}`, pickText(row)];
  return (await M.places.POST(post("places", { action: "pick", id, session: SESSION, label, proof: K.placeProof(id, label) }))).json();
}
const typedEnd = (name, text) => ({ [`${name}_text`]: text });
const pickedEnd = async (M, name, row) => {
  const got = await pick(M, row);
  assert.equal(got.kind, "ok", `${pickText(row)} ${JSON.stringify(got)}`);
  return { [`${name}_text`]: got.label || pickText(row), [`${name}_ticket`]: got.ticket };
};
const airportEnd = (name, field) => (PL.localById(field) ? { [`${name}_text`]: PL.localById(field).label, [`${name}_id`]: field } : { [`${name}_text`]: MAIN[field] });
const shares = ({ answer }) => ({ kind: answer.kind, service: answer.service, classes: answer.classes, vehicles: answer.vehicles, meet: answer.meet, meet_cents: answer.meet_cents, price: answer.price, ride: answer.ride, pay: answer.pay });
const totals = ({ answer }) => Object.fromEntries((answer.classes || []).map((item) => [item.class, item.total_cents]));
const ridesIn = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url")).l;
const noRef = ({ answer, form }) => {
  const same = { form, answer: { ...answer, ...(answer.route && { route: ridesIn(answer.route) }) } };
  return answer.ref ? JSON.parse(JSON.stringify(same).split(answer.ref).join("REF")) : same;
};
async function useBook(book, version) {
  Object.assign(db, { version, book });
  shift += 400000;
  for (const load of [P.loadState, OLD_P.loadState]) assert.equal((await load()).version, version);
}
const ownerBook = (changes = {}) => ({ ...P.fillBook(OWNER.book), ...changes });
const FLOORS = { "airlow.sedan": 30000, "airlow.suv": 33000, "airlow.premium": 36000, "airlow.first": 44000 };

await test("AG1 the six shapes hold the terminals and private terminals of their airport and none of the homes, hotels, rental lots and businesses just outside the line", () => {
  assert.deepEqual(Object.keys(G.GROUNDS), FIELDS);
  const at = ([latitude, longitude]) => G.groundAt({ latitude, longitude });
  for (const field of FIELDS) {
    const { shape, name, zone } = G.GROUNDS[field];
    assert.deepEqual([name, zone], [NAME[field], ZONE[field]]);
    assert.ok(shape.length >= 12 && shape.every(([lat, lng]) => Math.abs(lat - POINT[field][0]) < 0.04 && Math.abs(lng - POINT[field][1]) < 0.05), field);
    assert.equal(at(POINT[field]), field, field);
    for (const row of [...ON[field], ...ON_PICKED[field]]) assert.equal(at(row[4]), field, row[0]);
    for (const row of OFF[field]) assert.equal(at(row[4]), "", row[0]);
  }
  for (const [name, point] of [["Atlantic Aviation TEB", [40.856026, -74.063547]], ["Signature TEB East", [40.854115, -74.054731]], ["Jet Aviation", [40.841902, -74.066215]], ["Signature TEB West", [40.851191, -74.068843]]]) assert.equal(at(point), "teb", name);
  for (const [name, field, point] of [["Terminal 1", "jfk", [40.64266, -73.79135]], ["Terminal 4", "jfk", [40.63982, -73.78089]], ["Terminal 5", "jfk", [40.64655, -73.77559]], ["Terminal 8", "jfk", [40.64773, -73.79207]], ["Marine Air Terminal", "lga", [40.77357, -73.88582]], ["Terminal B", "lga", [40.77291, -73.87163]], ["Terminal C", "lga", [40.77015, -73.86214]], ["Terminal A", "ewr", [40.68397, -74.18553]], ["Terminal B", "ewr", [40.69002, -74.17598]], ["Terminal C", "ewr", [40.69632, -74.17659]]]) assert.equal(at(point), field, name);
  for (const bad of [null, {}, { latitude: 41.06 }, { latitude: "41.06376", longitude: "-73.71464" }, { latitude: NaN, longitude: -73.7 }]) assert.equal(G.groundAt(bad), "");
});

await test("AG2 a picked place on the grounds is the airport by its point or its address, and a town, a road, a place without a number, a point with another state's address and every place outside keep the answer of release 36", () => {
  for (const field of FIELDS) {
    for (const row of [...ON[field], ...ON_PICKED[field]]) assert.equal(PL.classifyPlace(places.get(`ChIJ${slug(row[0])}`), pickText(row)), ZONE[field], row[0]);
    for (const row of ON[field]) assert.equal(PL.classifyPlace({ ...places.get(`ChIJ${slug(row[0])}`), location: undefined }, pickText(row)), ZONE[field], `${row[0]} with no point`);
    for (const row of OFF[field]) assert.equal(PL.classifyPlace(places.get(`ChIJ${slug(row[0])}`), pickText(row)), OLD_PL.classifyPlace(places.get(`ChIJ${slug(row[0])}`), pickText(row)), row[0]);
  }
  const wide = [
    [detailsOf(["Teterboro", "Teterboro", "NJ", "07608", [40.8492, -74.0643]], "Bergen County", ["locality", "political"]), "Teterboro, NJ"],
    [detailsOf(["Tower Road", "West Harrison", "NY", "10604", [41.0632, -73.7118]], "Westchester County", ["route"]), "Tower Road, West Harrison, NY"],
    [detailsOf(["11430", "Jamaica", "NY", "11434", [40.6455, -73.7845]], "Queens County", ["postal_code"]), "11434, Jamaica, NY"],
    [detailsOf(["10604", "West Harrison", "NY", "10604", [41.066, -73.7075]], "Westchester County", ["postal_code", "political"]), "West Harrison, NY 10604"],
    [detailsOf(["67 Tower Road", "Greenwich", "CT", "06831", [41.06376, -73.71464]], "Westchester County"), "67 Tower Road, Greenwich, CT"],
    [detailsOf(["1 Airport Road", "Lakewood", "NJ", "08701", [40.0668, -74.1777]], "Ocean County"), "1 Airport Road, Lakewood, NJ"],
  ];
  for (const [details, label] of wide) assert.equal(PL.classifyPlace(details, label), OLD_PL.classifyPlace(details, label), label);
  const airfield = ["airport", "establishment", "point_of_interest"];
  for (const [row, county, want] of [
    [["Westchester County Airport", "White Plains", "NY", "10604", POINT.hpn], "Westchester County", ""],
    [["Newark Liberty International Airport", "Newark", "NJ", "07114", POINT.ewr], "Essex County", ""],
    [["Teterboro Airport", "Teterboro", "NJ", "07608", POINT.teb], "Bergen County", ""],
    [["Million Air", "White Plains", "NY", "10604", [41.06287, -73.71025]], "Westchester County", "hpn"],
    [["Atlantic Aviation", "Morristown", "NJ", "07960", [40.794165, -74.426051]], "Morris County", "mmu"],
    [["485 Industrial Avenue", "Teterboro", "NJ", "07608", [40.85128, -74.06847]], "Bergen County", "teb-sig-west"],
    [["Tower Road Deli", "White Plains", "NY", "10604", [41.03, -73.76]], "Westchester County", ""],
  ]) assert.equal(PL.placeGround(detailsOf(row, county, airfield), pickText(row)), want, `${row[0]}, called an airport by Google`);
  assert.equal(PL.classifyPlace(detailsOf(["TWA Hotel", "Jamaica", "NY", "11430", [40.64577, -73.77767]], "Queens County"), "TWA Hotel, Jamaica, NY"), "jfk");
});

await test("AG3 typed with its town or ZIP code, a private terminal's address or name is the airport, and the same words elsewhere, without a number or without a town are what they were", () => {
  const hit = (text, zone, id = "") => assert.deepEqual(PL.classifyText(text), { zone, id }, text);
  for (const field of FIELDS) for (const row of ON[field]) assert.equal(PL.classifyText(typedText(row)).zone, ZONE[field], typedText(row));
  for (const text of ["67 Tower Road, West Harrison, NY 10604", "67 Tower Rd, West Harrison, NY 10604, USA", "67 tower rd west harrison ny 10604", "67 Tower Road, West Harrison, NY", "67 Tower Road, White Plains, New York", "Atlantic Aviation, 67 Tower Road, West Harrison, NY 10604", "Million Air, 240 Airport Road, White Plains, NY 10604", "Million Air, White Plains, NY 10604", "Signature Aviation, White Plains, NY", "NetJets, White Plains, NY 10604", "Ross Aviation, White Plains, NY 10604", "Signature East, White Plains, NY 10604", "Signature HPN West, White Plains, NY", "Tower Road, West Harrison, NY 10604", "tower rd west harrison ny 10604", "Tower Road, Westchester County Airport, White Plains, NY", "Hangar Rd, White Plains, NY 10604", "Loop Road, White Plains, NY", "67 Tower Road, Westchester County Airport", "67 Tower Road, Westchester County Airport, West Harrison, NY 10604", "55 New King Street, Westchester County Airport, West Harrison, NY", "Westchester County Airport, 67 Tower Road, West Harrison, NY 10604"]) hit(text, "hpn");
  hit("240 Airport Road, White Plains, NY 10604", "hpn", "hpn");
  hit("Westchester County Airport, 240 Airport Rd, White Plains, NY 10604", "hpn", "hpn");
  for (const [text, id] of [["485 Industrial Ave, Teterboro, NJ 07608", "teb-sig-west"], ["233 Industrial Avenue, Teterboro, NJ", "teb-atlantic"], ["112 Charles A. Lindbergh Drive, Teterboro, NJ 07608", "teb-jet"], ["200 Fred Wehran Dr, Teterboro, NJ 07608", "teb-sig-east"], ["101 Charles A Lindbergh Dr, Teterboro, NJ 07608", "teb-sig-south"], ["111 Fred Wehran Dr, Teterboro, NJ 07608", ""], ["Signature East, Teterboro, NJ 07608", "teb-sig-east"], ["Signature TEB South, Teterboro, NJ", "teb-sig-south"], ["Signature Aviation, Teterboro, NJ", ""], ["Signature Flight Support, Teterboro, NJ 07608", ""], ["Flexjet, Teterboro, NJ", ""]]) hit(text, "teb", id);
  for (const text of ["1 Airport Rd, Morristown, NJ 07960", "50 Airport Road, Morristown, NJ", "Atlantic Aviation, Morristown, NJ 07960", "Signature Aviation, 1 Airport Road, Morristown, NJ 07960"]) hit(text, "airport-other");
  hit("15 Brewster Road, Newark, NJ 07114", "ewr");
  hit("Modern Aviation, Jamaica, NY 11430", "jfk");
  hit("Modern Aviation, East Elmhurst, NY 11371", "lga");
  const same = ["67 Tower Road", "Tower Road", "Tower Road, Albany, NY 12207", "Stone Tower Road, White Plains, NY 10604", "Tower Road Deli, White Plains, NY 10604", "Loop Road Grill, Harrison, NY", "Tower Road, Greenwich, CT 06831", "Signature East, New York, NY 10017", "NetJets, Columbus, OH 43219", "67 Tower Road, Albany, NY 12207", "67 Tower Road, Harrison, NJ 07029", "67 Tower Road, Columbus, OH 10604", "67 Tower Hill Road, White Plains, NY 10604", "10 Airport Road, White Plains, NY 10604", "Airport Road, White Plains, NY 10604", "1 Airport Road, Lakewood, NJ 08701", "11 Airport Road, Morristown, NJ 07960", "240 Airport Road, Concord, NH 03301", "11 New King St, White Plains, NY 10604", "Westchester County Airport Hilton, White Plains, NY 10604", "111 Industrial Ave, Teterboro, NJ 07608", "101 Industrial Avenue, Hasbrouck Heights, NJ 07604", "3 Brewster Rd, Newark, NJ 07114", "1 Hotel Rd, Newark, NJ 07114", "15 Brewster Road, Hopatcong, NJ 07843", "Atlantic Aviation, Farmingdale, NY 11735", "Signature Aviation, White Plains, MD 20695", "TWA Hotel, JFK Airport, Queens, NY", "Terminal 4, JFK Airport, Queens, NY", ...FIELDS.flatMap((field) => OFF[field].flatMap((row) => [typedText(row), pickText(row)])), ...Object.keys(TOWNS), ...OLD_PL.PLACE_LIST.flatMap((row) => [row.label, ...row.aliases])];
  for (const text of same) assert.deepEqual(PL.classifyText(text), OLD_PL.classifyText(text), text);
  const added = PL.PLACE_LIST.filter((row) => !OLD_PL.localById(row.id));
  assert.deepEqual([added.map((row) => row.id), PL.PLACE_LIST.length - OLD_PL.PLACE_LIST.length], [["jfk-t6"], 1], "the one new row is JFK Terminal 6");
  for (const row of added) for (const text of [row.label, ...row.aliases]) assert.deepEqual(PL.classifyText(text), { zone: "jfk", id: "jfk-t6" }, text);
});

const rowOf = { "485 Industrial Avenue": "teb-sig-west", "233 Industrial Avenue": "teb-atlantic", "101 Charles A Lindbergh Drive": "teb-sig-south", "112 Charles A. Lindbergh Drive": "teb-jet", "200 Fred Wehran Drive": "teb-sig-east", "Jet Aviation": "teb-jet", "Signature Aviation TEB South, Charles A Lindbergh Drive": "teb-sig-south", "Signature Flight Support, Industrial Avenue": "teb-sig-west", "Signature Aviation": "teb-sig-east", "Atlantic Aviation TEB": "teb-atlantic" };
for (const row of ON.teb) if (rowOf[row[0]]) spots.set(PL.localById(rowOf[row[0]]).addr, row[4]);
const others = ["1535 Broadway, New York, NY 10036", "Pelham, NY 10803", "100 Court St, Brooklyn, NY 11201", "12 Washington St, Hoboken, NJ 07030", "10 Elm St, Greenwich, CT 06830", "1500 Market St, Philadelphia, PA 19102", "14 Main St, East Hampton, NY 11937"];

await test("AG4 frozen: every home, hotel, rental lot and business just outside an airport is priced exactly as release 36, typed and picked, both ways, one way, with a return, with a stop and by the hour, to towns and to airports, on the factory prices, on the owner's and on his with both Westchester and Lowest airport price on, word for word and to the Stripe line", async () => {
  let compared = 0;
  const refused = [];
  const books = [[null, 0], [ownerBook(), 92], [ownerBook({ ...FLOORS, "hpn.outside": 1 }), 93]];
  for (const [i, [book, version]] of books.entries()) {
    await useBook(book, version);
    for (const field of FIELDS) {
      for (const [n, row] of OFF[field].entries()) {
        const [was, now] = [await pick(OLD, row), await pick(NEW, row)];
        assert.deepEqual({ ...now, ticket: "" }, { ...was, ticket: "" }, row[0]);
        const forms = [typedEnd("from", typedText(row)), ...(was.kind === "ok" ? [{ from_text: pickText(row), from_ticket: now.ticket }] : [])];
        refused.push(...(was.kind === "ok" ? [] : [row[0]]));
        const swap = (end) => Object.fromEntries(Object.entries(end).map(([key, value]) => [key.replace("from", "to"), value]));
        for (const [f, from] of forms.entries()) {
          const ends = [...others.filter((_, k) => (k + n + i + f) % 3 === 0).map((text) => typedEnd("to", text)), airportEnd("to", ["jfk", "hpn", "ewr", "lga", "teb"][(n + i + f) % 5])];
          const trips = [
            ...ends.map((to) => ({ ...from, ...to })),
            { ...swap(from), ...Object.fromEntries(Object.entries(ends[0]).map(([key, value]) => [key.replace("to", "from"), value])) },
            { ...from, ...ends[0], return: "1", return_date: BACK, return_time: "18:00" },
            { ...from, ...ends[0], stop1_text: others[(n + 1) % 3] },
            { ...from, trip_type: "hour", hours: "4" },
          ];
          for (const trip of trips) {
            const nonce = nonceOf();
            const action = compared % 5 === 0 ? "pay" : "options";
            rest(2);
            const [before, after] = [await ask(OLD, trip, action, nonce), await ask(NEW, trip, action, nonce)];
            assert.deepEqual(noRef(after), noRef(before), `${JSON.stringify(trip)} ${version}`);
            compared += 1;
          }
        }
      }
    }
  }
  assert.deepEqual([...new Set(refused)], ["Aloft New York LaGuardia Airport"]);
  assert.ok(compared > 1500, `${compared}`);
  console.log(`       ${compared} trips compared with release 36`);
});

await test("AG5 every trip from or to a place on the grounds costs what the airport picked from the list costs, in every car, typed and picked, both ways, with a return, with a stop and by the hour, a Teterboro private terminal's address costs what that terminal costs, and a terminal or a hotel of the airport answers as in release 36", async () => {
  let compared = 0;
  const books = [[null, 0], [ownerBook({ ...FLOORS, "hpn.outside": 1 }), 94]];
  for (const [book, version] of books) {
    await useBook(book, version);
    for (const field of FIELDS) {
      const rows = [...ON[field].map((row) => [row, false]), ...[...ON[field], ...ON_PICKED[field], ...(KEPT[field] || [])].map((row) => [row, true])];
      for (const [n, [row, picked]] of rows.entries()) {
        const terminal = rowOf[row[0]];
        const own = (KEPT[field] || []).includes(row);
        const from = picked ? await pickedEnd(NEW, "from", row) : typedEnd("from", typedText(row));
        const as = (name) => Object.fromEntries(Object.entries(from).map(([key, value]) => [key.replace("from", name), value]));
        const to = as("to");
        const air = (name) => (terminal ? { [`${name}_text`]: PL.localById(terminal).label, [`${name}_id`]: terminal } : airportEnd(name, field));
        const town = others[n % others.length];
        for (const [mine, theirs] of [
          [{ ...from, to_text: others[0] }, { ...air("from"), to_text: others[0] }],
          [{ ...from, to_text: others[1] }, { ...air("from"), to_text: others[1] }],
          [{ ...to, from_text: town }, { ...air("to"), from_text: town }],
          [{ ...from, to_text: others[1], return: "1", return_date: BACK, return_time: "18:00" }, { ...air("from"), to_text: others[1], return: "1", return_date: BACK, return_time: "18:00" }],
          [{ ...from, to_text: others[1], stop1_text: others[2] }, { ...air("from"), to_text: others[1], stop1_text: others[2] }],
          [{ from_text: others[0], to_text: others[1], ...as("stop1") }, { from_text: others[0], to_text: others[1], ...air("stop1") }],
          [{ from_text: others[0], to_text: others[2], return: "1", return_date: BACK, return_time: "18:00", ...as("return_from"), return_to_text: others[0] }, { from_text: others[0], to_text: others[2], return: "1", return_date: BACK, return_time: "18:00", ...air("return_from"), return_to_text: others[0] }],
          [{ ...from, trip_type: "hour", hours: "4" }, { ...air("from"), trip_type: "hour", hours: "4" }],
        ]) {
          const [got, want] = [await ask(NEW, mine), await ask(NEW, theirs)];
          assert.equal(want.answer.kind, "options", JSON.stringify(theirs));
          if (own) {
            const nonce = nonceOf();
            rest(2);
            assert.deepEqual(noRef(await ask(NEW, mine, "options", nonce)), noRef(await ask(OLD, mine, "options", nonce)), `${JSON.stringify(mine)} as release 36`);
          }
          if (own) assert.deepEqual([got.answer.kind, got.answer.meet, got.answer.classes.map((item) => item.reason)], [want.answer.kind, want.answer.meet, want.answer.classes.map((item) => item.reason)], JSON.stringify(mine));
          else assert.deepEqual(shares(got), shares(want), `${JSON.stringify(mine)} ${version}`);
          compared += 1;
        }
      }
    }
  }
  assert.ok(compared >= 400, `${compared}`);
  console.log(`       ${compared} trips compared with the airport`);
  const lounge = await ask(NEW, { from_text: "67 Tower Road, West Harrison, NY 10604", ...airportEnd("to", "hpn") });
  assert.deepEqual([lounge.answer.kind, lounge.answer.reason, lounge.answer.price.total_cents > 0, totals(lounge).vip], ["options", "", true, 40000], "from a private terminal to the main one");
  const pickup = await pickedEnd(NEW, "from", ON_PICKED.ewr[0]);
  const [bare, gate] = [await ask(NEW, { ...pickup, to_text: others[0] }), await ask(NEW, { ...pickup, from_text: `${pickup.from_text}, Terminal B`, to_text: others[0] })];
  assert.deepEqual(shares(gate), shares(bare), "a terminal chosen in the form");
});

await test("AG5 the place itself carries the airport's zone, tax region, ZIP code and route, also typed with no ZIP code, and keeps its own Google id", async () => {
  for (const field of FIELDS) {
    const home = await T.resolveEnd("from", T.readInput({ trip_type: "one", ...airportEnd("from", field) }));
    const texts = [...ON[field].filter((row) => row[0] !== "240 Airport Road" && !rowOf[row[0]]).flatMap((row) => [typedText(row), pickText(row)])];
    for (const text of texts) {
      const end = await T.resolveEnd("from", T.readInput({ trip_type: "one", from_text: text }));
      assert.deepEqual([end.zone, end.region, end.zip, end.ground, end.place, end.id], [ZONE[field], home.region, G.GROUNDS[field].zip, field, "", ""], text);
    }
    for (const row of ON_PICKED[field]) {
      const end = await T.resolveEnd("from", T.readInput({ trip_type: "one", ...(await pickedEnd(NEW, "from", row)) }));
      assert.deepEqual([end.zone, end.region, end.zip, end.ground, end.place], [ZONE[field], home.region, G.GROUNDS[field].zip, rowOf[row[0]] || field, `ChIJ${slug(row[0])}`], row[0]);
    }
    for (const row of ON[field].filter((item) => rowOf[item[0]])) {
      const end = await T.resolveEnd("from", T.readInput({ trip_type: "one", ...(await pickedEnd(NEW, "from", row)) }));
      assert.deepEqual([end.zone, end.region, end.zip, end.ground, end.place], [ZONE[field], home.region, G.GROUNDS[field].zip, rowOf[row[0]], `ChIJ${slug(row[0])}`], row[0]);
    }
    for (const row of KEPT[field] || []) {
      const end = await T.resolveEnd("from", T.readInput({ trip_type: "one", ...(await pickedEnd(NEW, "from", row)) }));
      assert.deepEqual([end.zone, end.text, end.ground, end.place], [ZONE[field], pickText(row), undefined, `ChIJ${slug(row[0])}`], row[0]);
    }
  }
});

await test("AG6 booking 27909636, 67 Tower Road to Pelham: release 36 asked $217.90 and $343.58 for the VIP, and now it is $227.65 and $400.00, the price of Westchester picked from the list, typed as he typed it and picked", async () => {
  await useBook(ownerBook(), 95);
  const row = ON.hpn[0];
  const typed = { from_text: "67 Tower Road, West Harrison, NY 10604", to_text: "Pelham, NY 10803" };
  const old = totals(await ask(OLD, typed));
  assert.deepEqual([old.premium, old.vip], [21790, 34358]);
  const list = totals(await ask(NEW, { ...airportEnd("from", "hpn"), to_text: "Pelham, NY 10803" }));
  assert.deepEqual([list.premium, list.vip], [22765, 40000]);
  assert.deepEqual(totals(await ask(NEW, typed)), list);
  assert.deepEqual(totals(await ask(NEW, { ...(await pickedEnd(NEW, "from", row)), to_text: "Pelham, NY 10803" })), list);
  const paid = await ask(NEW, typed, "pay");
  const meta = Object.fromEntries(paid.form.filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value]));
  assert.deepEqual([meta.total_cents, meta.from_text, meta.airport, meta.direction, meta.zones], ["22765", "67 Tower Road, Westchester County Airport, West Harrison, NY 10604", "hpn", "from-airport", "from hpn, to outside"]);
});

await test("AG7 the owner's Lowest airport price and Westchester prices outside NYC reach these trips, typed and picked, and leave the houses next door alone", async () => {
  const typed = { from_text: "67 Tower Road, West Harrison, NY 10604", to_text: "Pelham, NY 10803" };
  const next = { from_text: "38 Wolfe Lane, West Harrison, NY 10604", to_text: "Pelham, NY 10803" };
  await useBook(ownerBook(), 96);
  const home = totals(await ask(NEW, next));
  await useBook(ownerBook({ "airlow.premium": 36000 }), 97);
  assert.equal(totals(await ask(NEW, typed)).premium, 36000);
  assert.equal(totals(await ask(NEW, { from_text: "1 Airport Rd, Morristown, NJ 07960", to_text: "325 Columbia Turnpike, Florham Park, NJ 07932" })).premium, 36000);
  assert.equal(totals(await ask(NEW, { ...(await pickedEnd(NEW, "to", ON_PICKED.lga[0])), from_text: "100 Court St, Brooklyn, NY 11201" })).premium, 36000);
  assert.equal(totals(await ask(NEW, next)).premium, home.premium);
  await useBook(ownerBook({ "hpn.outside": 1 }), 98);
  const book = ownerBook();
  const { premium, suv, sedan, first, electric } = totals(await ask(NEW, typed));
  assert.deepEqual([premium, suv, sedan, first, electric], [book["air.premium.hpn"], book["air.suv.hpn"], book["air.sedan.hpn"], book["air.first.hpn"], book["nyc.electric.hpn"]]);
  assert.deepEqual(totals(await ask(NEW, next)), home);
});

await test("AG8 the place keeps its own words and gains the airport's name once: in the answer to a pick, on the ticket, in the booking, the email subject and the trip rows, and an older page that sends the words without the name is understood", async () => {
  await useBook(ownerBook(), 99);
  const got = await pick(NEW, ON.hpn[0]);
  assert.deepEqual([got.zone, got.area, got.airport, got.label], ["hpn", "Westchester County Airport", true, "67 Tower Road, Westchester County Airport, West Harrison, NY"]);
  const ticket = K.verifyTicket(got.ticket, got.label, Date.now());
  assert.deepEqual([ticket.zone, ticket.ground, ticket.id], ["hpn", "hpn", "ChIJ67-tower-road"]);
  assert.equal(K.verifyTicket(got.ticket, "67 Tower Road, West Harrison, NY", Date.now()), null);
  const older = await ask(NEW, { from_text: "67 Tower Road, West Harrison, NY", from_ticket: got.ticket, to_text: "Pelham, NY 10803" }, "pay");
  const meta = (form) => Object.fromEntries(form.filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value]));
  assert.deepEqual([meta(older.form).from_text, meta(older.form).places, meta(older.form).total_cents], ["67 Tower Road, Westchester County Airport, West Harrison, NY", "from ChIJ67-tower-road, from zip 10604", "22765"]);
  for (const [field, row, label] of [["hpn", ON_PICKED.hpn[2], "Performance Flight, Westchester County Airport, White Plains, NY"], ["mmu", ON.mmu[0], "1 Airport Road, Morristown Airport, Morristown, NJ"], ["jfk", ON_PICKED.jfk[1], "Hangar 19, JFK Airport, South Ozone Park, NY"], ["lga", ON_PICKED.lga[1], "Hangar 7, LaGuardia Airport, East Elmhurst, NY"], ["ewr", ON_PICKED.ewr[1], "1 Conrad Road, Newark Liberty International Airport, Newark, NJ"], ["ewr", ON.ewr[0], "15 Brewster Road, Newark Liberty International Airport, Newark, NJ"], ["teb", ON.teb[0], "485 Industrial Avenue, Teterboro Airport, Teterboro, NJ"], ["teb", ON_PICKED.teb[0], "Jet Aviation, Teterboro Airport, Teterboro, NJ"], ["jfk", ON_PICKED.jfk[0], "Modern Aviation JFK, JFK Airport, Jamaica, NY"], ["lga", ON_PICKED.lga[0], "Sheltair LGA, LaGuardia Airport, East Elmhurst, NY"]]) {
    const one = await pick(NEW, row);
    assert.deepEqual([one.kind, one.zone, one.label], ["ok", ZONE[field], label], row[0]);
    assert.equal(PL.groundLabel(label, field), label);
  }
  for (const field of FIELDS) for (const row of [...OFF[field], ...(KEPT[field] || [])]) assert.ok(!Object.hasOwn(await pick(NEW, row), "label"), row[0]);
  const [named, words] = [await pick(NEW, ON_PICKED.hpn[1]), pickText(ON_PICKED.hpn[1])];
  assert.deepEqual([named.area, named.label, K.verifyTicket(named.ticket, words, Date.now()).ground], ["Westchester County Airport", undefined, "hpn"], "the name is there already");
  const long = `67 Tower Road, ${"x".repeat(170)}, West Harrison, NY 10604`;
  assert.equal(PL.groundLabel(long, "hpn"), long);
  const session = { id: "cs_test_groundsMail0001", payment_status: "paid", livemode: false, amount_total: 22765, metadata: meta(older.form), customer_details: { email: "pat.rider@example.com", name: "Pat Rider" }, created: 1797900000 };
  const [customer, owner] = MAIL.bookingLetters(session, { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } });
  assert.match(customer.subject, /Westchester \(HPN\) to Pelham/);
  for (const letter of [customer, owner]) assert.ok(letter.text.includes("67 Tower Road, Westchester County Airport, West Harrison, NY\n"), letter.kind);
  assert.ok(customer.text.includes("Your driver meets you in the lobby or at the aircraft, subject to airport access and rules."), "a private terminal's lobby");
  const inside = await ask(NEW, { from_text: "67 Tower Road, West Harrison, NY 10604", to_text: "Pelham, NY 10803", meet: "1" }, "pay");
  const lines = Object.fromEntries(inside.form);
  assert.deepEqual([lines["line_items[2][price_data][product_data][name]"], lines["line_items[2][price_data][product_data][description]"]], [LABELS.meet, LABELS.meetFbo]);
  const message = decodeURIComponent((await ask(NEW, { from_text: "67 Tower Road, West Harrison, NY 10604", to_text: "Pelham, NY 10803" })).answer.whatsapp);
  assert.ok(message.includes("\nPickup: 67 Tower Road, Westchester County Airport, West Harrison, NY 10604\n"), message);
  looked.length = 0;
  assert.equal((await ask(NEW, { from_text: "1 Airport Rd, Morristown, NJ 07960", trip_type: "hour", hours: "4" })).answer.kind, "options");
  assert.deepEqual(looked, [], "no lookup of a place it already knows");
  const suggest = await (await NEW.places.POST(post("places", { action: "suggest", input: "1 Airport Rd, Morristown, NJ 07960", session: SESSION }))).json();
  assert.deepEqual(suggest.typed, { zone: "airport-other", area: "Morristown Airport", label: "1 Airport Rd, Morristown Airport, Morristown, NJ 07960" });
});

await test("AG11 a private terminal at Teterboro costs what its row of the place list costs, to the line and in every car, however its address is typed and under every name and address Google gives for it, one way, back, with a return and with a stop, and an edited booking says the same", async () => {
  const lindbergh = ["Charles A Lindbergh Drive", "Charles A. Lindbergh Dr", "Charles Lindbergh Drive", "Lindbergh Dr", "Charles A Lindberg Drive"], wehran = ["Fred Wehran Drive", "Fred Wehran Dr"], industrial = ["Industrial Avenue", "Industrial Ave", "Industrial Ave."];
  const TERMINALS = [["teb-sig-south", "101", lindbergh, ["Signature Aviation TEB South", "Signature Flight Support TEB South", "Signature Aviation"]], ["teb-jet", "112", lindbergh, ["Jet Aviation", "Jet Aviation Teterboro"]], ["teb-sig-east", "200", wehran, ["Signature Aviation TEB East", "Signature Aviation"]], ["teb-sig-west", "485", industrial, ["Signature Aviation TEB West", "Signature Flight Support"]], ["teb-atlantic", "233", industrial, ["Atlantic Aviation", "Atlantic Aviation TEB"]]];
  const towns = ["Pelham, NY 10803", "1500 Market St, Philadelphia, PA 19102"];
  let compared = 0;
  for (const [book, version] of [[null, 0], [ownerBook(), 111]]) {
    await useBook(book, version);
    for (const [id, number, streets, names] of TERMINALS) {
      const list = PL.localById(id);
      const trips = (end) => [...towns.map((to) => ({ ...end("from"), to_text: to })), { from_text: towns[0], ...end("to") }, { ...end("from"), to_text: towns[0], return: "1", return_date: BACK, return_time: "18:00" }, { ...end("from"), to_text: towns[0], stop1_text: "12 Washington St, Hoboken, NJ 07030" }];
      const wants = [];
      for (const trip of trips((name) => ({ [`${name}_text`]: list.label, [`${name}_id`]: id }))) wants.push(shares(await ask(NEW, trip)));
      assert.ok(wants.every((want) => want.kind === "options"), id);
      const typed = [...streets.flatMap((street) => [`${number} ${street}, Teterboro, NJ 07608`, `${number} ${street}, Teterboro, NJ`]), `${number} ${streets[0]} Teterboro NJ 07608`, `${names[0]}, ${number} ${streets[0]}, Teterboro, NJ 07608`, `${names[0]}, ${streets[0]}, Teterboro, NJ`];
      const forms = typed.map((text) => [text, (name) => ({ [`${name}_text`]: text })]);
      for (const [n, label] of [...streets.map((street) => `${number} ${street}`), ...names.flatMap((name) => [name, `${name}, ${streets[0]}`, `${name}, ${number} ${streets[0]}`])].entries()) {
        const row = [label, "Teterboro", "NJ", "07608", [40.8492, -74.0643], `${number} ${streets[n % streets.length]}`], key = `ChIJ${slug(label)}`, kept = places.get(key);
        places.set(key, detailsOf(row, COUNTY.teb));
        const got = await pickedEnd(NEW, "from", row);
        if (kept) places.set(key, kept);
        else places.delete(key);
        assert.equal(PL.groundSaved("teb", got.from_text), id, `${got.from_text} read back from a booking`);
        forms.push([`${label} picked`, (name) => ({ [`${name}_text`]: got.from_text, [`${name}_ticket`]: got.from_ticket })]);
      }
      for (const [text, end] of forms) for (const [k, trip] of trips(end).entries()) {
        const got = await ask(NEW, trip);
        assert.deepEqual(shares(got), wants[k], `${text} ${k} ${book ? "owner" : "factory"}`);
        compared += 1;
      }
    }
  }
  const other = async (end) => totals(await ask(NEW, { ...end, to_text: towns[0] }));
  assert.deepEqual(await other(typedEnd("from", "111 Fred Wehran Drive, Teterboro, NJ 07608")), await other(airportEnd("from", "teb")), "a number that no private terminal has costs what Teterboro costs");
  console.log(`       ${compared} trips compared with the place list`);
});

await test("AG15 a private terminal typed with no commas, in small letters or with the state written out costs what the same place picked costs, to the line, in every car and at Stripe, to New York City, Pelham and Philadelphia, one way, back, with a return and with a stop, and an edited booking says the same", async () => {
  const STATE = { NY: "New York", NJ: "New Jersey" };
  const forms = ([main, city, state, zip]) => [`${main} ${city} ${state} ${zip}`, `${main} ${city} ${state}`, `${main} ${city}, ${state} ${zip}`, `${main}, ${city} ${state}`, `${main} ${city} ${STATE[state]}`, `${main.replace(/Road$/, "Rd")} ${city} ${state} ${zip}, USA`.toLowerCase()];
  const named = (row, names) => names.map((name) => [name, ...row.slice(1)]);
  const [ONE, FIFTY, EIGHT] = ON.mmu;
  const cases = [
    [ONE, [ONE, ...named(ONE, ["Signature Aviation", "Signature Flight Support", "Signature Aviation, 1 Airport Road"])]],
    [FIFTY, [FIFTY, ...named(FIFTY, ["Atlantic Aviation", "Atlantic Aviation 50 Airport Road"])]],
    [EIGHT, [EIGHT]],
    [ON.hpn[4], [ON.hpn[4], ...named(ON.hpn[4], ["Million Air"])]],
    [ON.ewr[0], [ON.ewr[0], ...named(ON.ewr[0], ["Signature Aviation"])]],
  ];
  const towns = [others[0], "Pelham, NY 10803", "1500 Market St, Philadelphia, PA 19102"];
  let compared = 0;
  for (const [book, version] of [[null, 0], [ownerBook(), 112]]) {
    await useBook(book, version);
    for (const [row, rows] of cases) {
      const got = await pickedEnd(NEW, "from", row);
      const trips = (end) => [...towns.map((to) => ({ ...end("from"), to_text: to })), ...towns.map((from) => ({ from_text: from, ...end("to") })), { ...end("from"), to_text: towns[0], return: "1", return_date: BACK, return_time: "18:00" }, { ...end("from"), to_text: towns[2], stop1_text: "12 Washington St, Hoboken, NJ 07030" }];
      const wants = [];
      for (const trip of trips((name) => ({ [`${name}_text`]: got.from_text, [`${name}_ticket`]: got.from_ticket }))) wants.push(await ask(NEW, trip));
      assert.ok(wants.every((want) => want.answer.kind === "options" && Object.values(totals(want)).every((cents) => cents > 0)), row[0]);
      for (const text of rows.flatMap(forms)) {
        for (const [k, trip] of trips((name) => typedEnd(name, text)).entries()) {
          assert.deepEqual(shares(await ask(NEW, trip)), shares(wants[k]), `${text} ${k} ${book ? "owner" : "factory"}`);
          compared += 1;
        }
        const { form } = await ask(NEW, { ...typedEnd("from", text), to_text: towns[2] }, "pay");
        const metadata = Object.fromEntries(form.filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value]));
        assert.equal(Number(metadata.total_cents), totals(wants[2]).premium, `${text} at Stripe`);
        assert.equal((await EDITS.websitePrice({ metadata })).cents, totals(wants[2]).premium, `${text} read back from a booking`);
      }
    }
  }
  assert.ok(compared > 900, `${compared}`);
  console.log(`       ${compared} trips compared with the picked place`);
});

await test("AG12 an answer names each end whose text gained the airport, typed or picked before this release, for the trip summary, and no other answer has the key", async () => {
  await useBook(ownerBook(), 120);
  const named = async (trip) => (await ask(NEW, trip)).answer.named;
  const TOWER = "67 Tower Road, West Harrison, NY 10604", AT = "67 Tower Road, Westchester County Airport, West Harrison, NY 10604", SOUTH = "101 Charles A Lindbergh Drive, Teterboro Airport, Teterboro, NJ 07608";
  assert.deepEqual(await named({ from_text: TOWER, to_text: "Pelham, NY 10803" }), { from: AT });
  assert.deepEqual(await named({ from_text: "Pelham, NY 10803", to_text: "101 Charles A Lindbergh Drive, Teterboro, NJ 07608", stop1_text: TOWER }), { to: SOUTH, stop1: AT });
  assert.deepEqual(await named({ from_text: "Pelham, NY 10803", to_text: others[0], return: "1", return_date: BACK, return_time: "18:00", return_from_text: others[0], return_to_text: TOWER }), { return_to: AT });
  assert.deepEqual(await named({ from_text: TOWER, trip_type: "hour", hours: "4" }), { from: AT });
  assert.deepEqual(await named({ from_text: TOWER, to_text: "350 5th Ave" }), { from: AT }, "an answer with no price");
  for (const trip of [{ from_text: AT, to_text: "Pelham, NY 10803" }, { ...airportEnd("from", "hpn"), to_text: "Pelham, NY 10803" }, { from_text: "38 Wolfe Lane, West Harrison, NY 10604", to_text: "Pelham, NY 10803" }, { ...(await pickedEnd(NEW, "from", ON.hpn[0])), to_text: "Pelham, NY 10803" }]) assert.ok(!("named" in (await ask(NEW, trip)).answer), JSON.stringify(trip));
});

await test("AG13 what Stripe shows for a typed private terminal: no line of the page the rider pays on names a place on a ride priced by the mile, the airport is named on a flat airport fare as from the list, and the payment's description and its details have the address with the airport", async () => {
  await useBook(ownerBook(), 121);
  const page = ({ form }) => form.filter(([key]) => /^(line_items|custom_text)/.test(key)).map(([, value]) => value).join("\n");
  const [mile, list] = [await ask(NEW, { from_text: "67 Tower Road, West Harrison, NY 10604", to_text: "Pelham, NY 10803" }, "pay"), await ask(NEW, { ...airportEnd("from", "hpn"), to_text: "Pelham, NY 10803" }, "pay")];
  assert.doesNotMatch(page(mile), /Tower Road|Westchester|HPN|Pelham/);
  const blank = (text) => text.replace(/\b\d{8}\b/g, "REF");
  assert.equal(blank(page(mile)), blank(page(list)), "the same page as for the airport from the list");
  const [flat, flatList] = [await ask(NEW, { from_text: "67 Tower Road, West Harrison, NY 10604", to_text: others[0] }, "pay"), await ask(NEW, { ...airportEnd("from", "hpn"), to_text: others[0] }, "pay")];
  assert.equal(blank(page(flat)), blank(page(flatList)));
  assert.match(page(flat), /^From Westchester \(HPN\), Business Premium SUV\. /m);
  assert.doesNotMatch(page(flat), /Tower Road/);
  for (const { form } of [mile, flat]) {
    const got = Object.fromEntries(form);
    assert.match(got["payment_intent_data[description]"], /Pickup "67 Tower Road, Westchester County Airport, West Harrison, NY 10604"/);
    assert.equal(got["metadata[from_text]"], "67 Tower Road, Westchester County Airport, West Harrison, NY 10604");
  }
});

await test("AG14 the page puts the airport into a typed address by itself, so the trip summary does not wait for the price, in the words the server uses and never where the server has none", () => {
  const assets = new URL("../assets/", import.meta.url), pay = readFileSync(new URL(readdirSync(assets).find((name) => /^pay\.\w+\.js$/.test(name)), assets), "utf8");
  const plain = (text) => text.replace(/, USA$/, ""), named = new Function("UR", `return ${/AN=(t=>\{.+?:t\}),UA=/.exec(pay)[1]}`)(plain);
  const server = (text) => plain(PL.groundLabel(text, PL.groundText(text)));
  for (const [text, want] of [
    ["67 Tower Road, West Harrison, NY 10604", "67 Tower Road, Westchester County Airport, West Harrison, NY 10604"],
    ["1 Airport Rd, Morristown, NJ 07960, USA", "1 Airport Rd, Morristown Airport, Morristown, NJ 07960"],
    ["101 Charles A Lindbergh Drive, Teterboro, NJ 07608", "101 Charles A Lindbergh Drive, Teterboro Airport, Teterboro, NJ 07608"],
    ["485 industrial ave teterboro nj", "485 industrial ave teterboro nj, Teterboro Airport"],
    ["15 Brewster Road, Newark, NJ", "15 Brewster Road, Newark Liberty International Airport, Newark, NJ"],
    ["240 Airport Road, White Plains, NY 10604", "240 Airport Road, Westchester County Airport, White Plains, NY 10604"],
  ]) assert.deepEqual([named(text), server(text)], [want, want], text);
  const streets = ["Tower Road", "Tower Rd", "Hangar Road", "Loop Road", "Airport Road", "Airport Rd", "Fred Wehran Drive", "Wehran Drive", "Charles A. Lindbergh Dr", "Charles A Lindberg Drive", "Lindbergh Dr", "Industrial Avenue", "Industrial Ave", "Brewster Road", "Tower Hill Drive", "Stone Tower Road"];
  const towns = ["West Harrison, NY 10604", "West Harrison, NY", "White Plains, NY 10604", "white plains ny", "White Plains, NY 10601", "White Plains", "Purchase, New York", "Harrison, NJ 07029", "Westchester County Airport, White Plains, NY 10604", "10604", "Albany, NY 12207", "Morristown, NJ 07960", "Morristown, NJ", "Morristown, NY 13664", "Morrisville, NC 27560", "Lakewood, NJ 08701", "Teterboro, NJ 07608", "Teterboro", "Teterboro Airport, Teterboro, NJ 07608", "Moonachie, NJ 07074", "Newark, NJ 07114", "Newark, NJ 07102", "Newark, DE 19711", "Plainsboro, NJ 08536"];
  let given = 0;
  const texts = [...["", "1 ", "8 ", "15 ", "50 ", "67 ", "67B ", "101 ", "112 ", "184 ", "200 ", "233 ", "240 ", "485 ", "12345 ", "Million Air, 136 ", "Suite 4, 67 ", "Tower Road Deli, 5 "].flatMap((number) => streets.flatMap((street) => towns.flatMap((town) => [", ", " "].map((gap) => `${number}${street}${gap}${town}`)))), ...FIELDS.flatMap((field) => [...ON[field], ...OFF[field]].flatMap((row) => [typedText(row), pickText(row)])), ...others];
  for (const text of texts) {
    const got = named(text);
    if (got === text) continue;
    given += 1;
    assert.equal(got, server(text), text);
  }
  assert.ok(given > 900, `${given}`);
  for (const text of FIELDS.flatMap((field) => OFF[field].map(typedText))) assert.equal(named(text), text, text);
});

await test("AG16 the chip of the trip summary names the airport after a private terminal's street or name, and keeps the first words of every other place", async () => {
  const assets = new URL("../assets/", import.meta.url), pay = readFileSync(new URL(readdirSync(assets).find((name) => /^pay\.\w+\.js$/.test(name)), assets), "utf8");
  const chip = new Function("EX", `return ${/[,;]ZN=(t=>.+?),sm=\(\)=>/.exec(pay)[1]}`)((text) => (text === "Terminal 4, JFK" ? {} : null));
  const names = { hpn: "Million Air", teb: "Signature Aviation TEB South", mmu: "Atlantic Aviation", jfk: "Modern Aviation", lga: "Sheltair", ewr: "Signature Flight Support" };
  for (const field of FIELDS) {
    const [, city, state] = (ON[field][0] || ON_PICKED[field][0]), { zip, name } = G.GROUNDS[field];
    for (const text of [`${names[field]}, ${city}, ${state} ${zip}`, `${names[field]}, ${city}, ${state} ${zip}, USA`]) {
      const whole = PL.groundLabel(text, PL.groundText(text));
      assert.ok(whole.includes(name), text);
      assert.equal(chip(whole), `${names[field]}, ${name}`, whole);
    }
  }
  for (const [text, want] of [
    ["Signature Aviation, 200 Fred Wehran Dr, Teterboro Airport, Teterboro, NJ", "Signature Aviation, Teterboro Airport"],
    ["67 Tower Road, Westchester County Airport, West Harrison, NY 10604", "67 Tower Road, Westchester County Airport"],
    ["38 Wolfe Lane, West Harrison, NY 10604", "38 Wolfe Lane, West Harrison"],
    ["Terminal 4, JFK", "Terminal 4, JFK"],
    ["The Plaza, 768 5th Ave, New York, NY", "The Plaza"],
    ["Boston Logan International Airport, Boston, MA", "Boston Logan International Airport"],
    ["Hyatt House, Morristown Airport Road, Morristown, NJ", "Hyatt House"],
    ["Diner, My Teterboro Airport, NJ", "Diner"],
    ["Pelham, NY 10803", "Pelham"],
  ]) assert.equal(chip(text), want, text);
});

await test("AG9 the map's route, the quote and a later look at the booking use one route, from the airport, and an edited booking is priced again to the cent", async () => {
  await useBook(ownerBook(), 101);
  for (const from of [{ text: "67 Tower Road, West Harrison, NY 10604" }, { ticket: (await pick(NEW, ON.hpn[0])).ticket }]) {
    routes.length = 0;
    const drawn = await (await NEW.route.POST(post("route", { from, to: { text: "Pelham, NY 10803" }, date: DATE, time: "10:00", draw: 1 }))).json();
    assert.equal(drawn.kind, "ok");
    assert.ok(routes.length && routes.every((points) => points[0].address === MAIN.hpn), JSON.stringify(routes));
    const calls = routes.length;
    const fields = from.text ? { from_text: from.text } : { from_text: "67 Tower Road, Westchester County Airport, West Harrison, NY", from_ticket: from.ticket };
    const quote = await ask(NEW, { ...fields, to_text: "Pelham, NY 10803", route: drawn.route });
    assert.deepEqual([totals(quote).premium, routes.length], [22765, calls], "the signed route is enough");
  }
  for (const row of [ON.hpn[0], ...ON_PICKED.hpn, ON.mmu[0], ...ON_PICKED.mmu, ...ON_PICKED.jfk, ...ON_PICKED.lga, ON.ewr[0], ...ON_PICKED.ewr, ...ON.teb, ...ON_PICKED.teb, ...KEPT.jfk, ...KEPT.ewr]) {
    const { form } = await ask(NEW, { ...(await pickedEnd(NEW, "from", row)), to_text: "1500 Market St, Philadelphia, PA 19102" }, "pay");
    const metadata = Object.fromEntries(form.filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value]));
    const again = await EDITS.websitePrice({ metadata });
    assert.equal(again && again.cents, Number(metadata.total_cents), row[0]);
  }
  for (const text of ["TWA Hotel, JFK Airport, Jamaica, NY", "Terminal C, Newark Liberty International Airport, Newark, NJ", "Modern Aviation JFK, JFK Airport, Jamaica, NY, Terminal 1", "Hangar 19, JFK Airport, South Ozone Park, NY"]) {
    const zone = /Newark/.test(text) ? "ewr" : "jfk";
    assert.equal(PL.groundSaved(zone, text), /^(?:Modern|Hangar)/.test(text) ? zone : "", text);
  }
  const before = { service: "distance", from_text: "67 Tower Road, West Harrison, NY 10604", to_text: "Pelham, NY 10803", date: DATE, time: "10:00", passengers: "2", class: "premium", tip_percent: "0" };
  assert.equal((await EDITS.websitePrice({ metadata: before })).cents, 22765, "a booking made before this release");
});

await test("AG9 between two places of one airport, also with a stop or a return, the map is drawn and the quote uses its route", async () => {
  await useBook(ownerBook(), 102);
  const lone = (text) => ({ map: { text }, form: (name) => typedEnd(name, text) });
  const listed = (field) => ({ map: { id: field }, form: (name) => airportEnd(name, field) });
  const chosen = async (row) => ({ map: { ticket: (await pick(NEW, row)).ticket }, form: (name) => pickedEnd(NEW, name, row) });
  const main = listed("hpn");
  for (const [from, to] of [[lone("67 Tower Road, West Harrison, NY 10604"), main], [main, lone("67 Tower Road, West Harrison, NY 10604")], [lone("67 Tower Road, West Harrison, NY 10604"), lone("136 Tower Road, West Harrison, NY 10604")], [await chosen(ON.hpn[0]), await chosen(ON.hpn[4])], [await chosen(ON.ewr[0]), listed("ewr")], [await chosen(ON_PICKED.teb[0]), listed("teb")]]) {
    for (const [stops, back] of [[[], false], [[], true], [["Pelham, NY 10803"], false], [["Pelham, NY 10803"], true]]) {
      const at = JSON.stringify([from.map, to.map, stops, back]);
      const drawn = await (await NEW.route.POST(post("route", { from: from.map, to: to.map, date: DATE, time: "10:00", draw: 1, ...(stops.length && { stops: stops.map((text) => ({ text })) }), ...(back && { back: { date: BACK, time: "18:00" } }) }))).json();
      assert.equal(drawn.kind, "ok", at);
      const calls = routes.length;
      const quote = await ask(NEW, { ...(await from.form("from")), ...(await to.form("to")), ...(stops.length && { stop1_text: stops[0] }), ...(back && { return: "1", return_date: BACK, return_time: "18:00" }), route: drawn.route });
      assert.deepEqual([quote.answer.kind, quote.answer.reason, quote.answer.price.total_cents > 0], ["options", "", true], at);
      if (!stops.length) assert.equal(routes.length, calls, `the signed route is enough ${at}`);
    }
  }
});

await test("AG9 a page left open for days, with a ticket too old to use, still has the airport's name and price, and so does one opened before this release", async () => {
  await useBook(ownerBook(), 103);
  const pages = [];
  for (const row of [ON.hpn[0], ON_PICKED.hpn[1], ON.mmu[0], ON_PICKED.jfk[1], ON_PICKED.ewr[1], ON.ewr[0], ON.teb[0], ON_PICKED.teb[0]]) {
    const form = { ...(await pickedEnd(NEW, "from", row)), to_text: others[1] };
    pages.push([form, shares(await ask(NEW, form)), row[0]]);
  }
  shift += (K.TICKET_TTL + 60) * 1000;
  for (const [form, fresh, name] of pages) {
    assert.ok(K.verifyTicket(form.from_ticket, form.from_text, Date.now()).expired);
    assert.deepEqual(shares(await ask(NEW, form)), fresh, name);
  }
  for (const [field, row] of [["hpn", ON.hpn[0]], ["hpn", ON.hpn[4]], ["hpn", ON_PICKED.hpn[0]], ["mmu", ON.mmu[0]]]) {
    const old = await pick(OLD, row);
    assert.deepEqual(shares(await ask(NEW, { from_text: pickText(row), from_ticket: old.ticket, to_text: others[1] })), shares(await ask(NEW, { ...airportEnd("from", field), to_text: others[1] })), row[0]);
  }
});

await test("AG10 the driver details and the arrival email of a private terminal say its lobby, On location is measured at its own address, and the main terminal keeps the airport's words", async () => {
  const ride = { from: "67 Tower Road, Westchester County Airport, West Harrison, NY 10604", direction: "from-airport", airport: "hpn", meet: false, step: "arrived", starts_at: `${DATE}T15:00:00Z`, arrived_at: `${DATE}T14:50:00Z`, driver: "Sam Lee", driver_phone: "+12125550100", rider: "Pat Rider", rider_email: "pat.rider@example.com", vehicle: "Business Premium SUV", plate: "T1", ref: "27909636", assignment_id: "a1", tap: 1, livemode: true };
  const lobby = "Your driver meets you in the lobby or at the aircraft, subject to airport access and rules.";
  assert.equal(DETAILS.meetText(ride, false), lobby);
  const letter = NOTICES.stepLetter(ride, 1);
  assert.match(letter.subject, /Westchester County Airport/);
  assert.ok(letter.text.includes(lobby), letter.text);
  assert.equal(DETAILS.meetText({ ...ride, from: "240 Airport Road, Westchester County Airport, White Plains, NY 10604" }, false), DETAILS.meetText({ ...ride, from: "Westchester County (HPN)" }, false));
  for (const [from, airport, name] of [["Million Air White Plains, Westchester County Airport, Tower Road, White Plains, NY", "hpn", "Westchester County Airport"], ["485 Industrial Ave, Teterboro Airport, Teterboro, NJ 07608", "teb", "Teterboro Airport"], ["15 Brewster Road, Newark Liberty International Airport, Newark, NJ 07114", "ewr", "Newark Airport"], ["Modern Aviation JFK, JFK Airport, Jamaica, NY", "jfk", "JFK"], ["Sheltair LGA, LaGuardia Airport, East Elmhurst, NY", "lga", "LaGuardia"]]) {
    const told = NOTICES.stepLetter({ ...ride, from, airport }, 1);
    assert.ok(told.subject.includes(name) && told.text.includes(lobby), told.text);
    assert.equal(DETAILS.meetText({ ...ride, from, airport }, false), lobby, from);
    assert.equal(NOTICES.airportOf(from), "", from);
  }
  assert.ok(NOTICES.stepLetter({ ...ride, from: "1 Airport Road, Morristown Airport, Morristown, NJ 07960", airport: "airport-other" }, 1).text.includes(lobby));
  const house = { ...ride, from: "38 Wolfe Lane, West Harrison, NY 10604", direction: null, airport: null };
  assert.ok(!NOTICES.stepLetter(house, 1).text.includes(lobby));
  assert.equal(NOTICES.airportOf(ride.from), "");
  assert.equal(NOTICES.airportOf("Westchester County (HPN)"), "hpn");
  assert.equal(R.AIRPORT_TOTALS.vip.hpn, 40000);
});

console.log(failures ? `\n${failures} failed` : "\nAirport grounds: all passed");
process.exit(failures ? 1 : 0);
