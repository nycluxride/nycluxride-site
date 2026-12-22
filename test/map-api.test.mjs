import assert from "node:assert/strict";
import { POST as placesPost } from "../api/places.mjs";
import { POST as routePost } from "../api/route.mjs";
import { POST as flightPost } from "../api/flight.mjs";
import { POST as bookPost } from "../api/book.mjs";
import { classifyPlace, placeLevel } from "../api/_places.mjs";
import { googleUp, reverseGeocode, mapJs } from "../api/_google.mjs";
import { signTicket, verifyTicket, readRoute, TICKET, TICKET_TTL } from "../api/_ticket.mjs";
import { readInput, resolveTrip, priceDistance } from "../api/_trip.mjs";
import { REASONS } from "../api/_copy.mjs";
import { ALL_IN_RATES, STOP_FEE_CENTS } from "../api/_rates.mjs";

const allIn = (key, tenths) => ALL_IN_RATES[key].start + Math.round((ALL_IN_RATES[key].near * (Math.max(tenths, 20) - 20)) / 10);

const SITE = "https://www.nycluxride.com";
const SERVER_KEY = "test-server-key-SENTINEL";
const BROWSER_KEY = "test-browser-key";
const TICKET_SECRET = "test-place-ticket-secret-of-at-least-32-chars";
const ENV_KEYS = ["GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_MAP_ID", "PLACE_TICKET_SECRET", "GOOGLE_MOCK", "MAP_MOCK", "FLIGHT_MOCK", "FLIGHT_API_KEY", "VERCEL_ENV", "BOOK_MOCK", "PAYMENTS_ENABLED"];
const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const DATE = NY_DATE.format(new Date(Date.now() + 10 * 86400000));
const RDATE = NY_DATE.format(new Date(Date.now() + 12 * 86400000));
const PREMIUM_4 = [47040, 42000, 5040];
const BEDFORD = { lat: 40.714224, lng: -73.961452 };
const JFK_T4 = { lat: 40.644166, lng: -73.782425 };
const EDITION_LABEL = "The New York EDITION, Madison Avenue, New York, NY";
const BEDFORD_LABEL = "277 Bedford Avenue, Brooklyn, NY";
const REVERSE_FIELDS = ["placeId", "location", "granularity", "formattedAddress", "addressComponents", "types"];
const GEOCODE_RESULT = ["place", "placeId", "location", "granularity", "viewport", "bounds", "formattedAddress", "postalAddress", "addressComponents", "postalCodeLocalities", "types", "plusCode"];

const logs = [];
const print = console.log.bind(console);
const printError = console.error.bind(console);
console.error = (...args) => logs.push(args.map(String).join(" "));
const calls = [];
let reply = () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  return reply(String(url), init);
};
const answer = (status, body) => () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let failures = 0;
let ip = 0;
async function test(name, fn) {
  for (const key of ENV_KEYS) delete process.env[key];
  calls.length = 0;
  reply = answer(200, {});
  ip++;
  try {
    await fn();
    print(`  ok   ${name}`);
  } catch (err) {
    failures++;
    printError(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`);
  }
}

async function send(handler, path, body, { raw, from = `10.1.${ip}.1` } = {}) {
  const headers = { "content-type": "application/json", accept: "application/json", origin: SITE, "x-real-ip": from };
  const res = await handler(new Request(`${SITE}${path}`, { method: "POST", headers, body: raw ?? JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
const places = (body, options) => send(placesPost, "/api/places", body, options);
const route = (body, options) => send(routePost, "/api/route", body, options);
const flight = (body, options) => send(flightPost, "/api/flight", body, options);
const book = (body, options) => send(bookPost, "/api/book", body, options);
const mock = () => Object.assign(process.env, { GOOGLE_MOCK: "true", MAP_MOCK: "true", PLACE_TICKET_SECRET: TICKET_SECRET });
const live = () => Object.assign(process.env, { GOOGLE_MAPS_SERVER_KEY: SERVER_KEY, GOOGLE_MAPS_BROWSER_KEY: BROWSER_KEY, GOOGLE_MAPS_JS: "on", PLACE_TICKET_SECRET: TICKET_SECRET });
const part = (types, longText, shortText = longText) => ({ longText, shortText, types });
const v4 = (formattedAddress, components, types = ["street_address"], placeId = "ChIJtest") => ({ placeId, location: { latitude: 40.7, longitude: -73.9 }, granularity: "ROOFTOP", formattedAddress, addressComponents: components, types });
const state = (code, name) => part(["administrative_area_level_1", "political"], name, code);
const county = (name) => part(["administrative_area_level_2", "political"], name);
const zip = (code) => part(["postal_code"], code);
const routes = (minutes, meters, line = "_p~iF~ps|U_ulLnnqC") => ({ routes: [{ duration: `${minutes * 60}s`, staticDuration: `${minutes * 60}s`, distanceMeters: meters, polyline: { encodedPolyline: line }, legs: [{ startLocation: { latLng: { latitude: 40.7414, longitude: -73.9872 } }, endLocation: { latLng: { latitude: 40.7142, longitude: -73.9615 } } }] }] });
const fields = (extra = {}) => ({ trip_type: "one", from_text: EDITION_LABEL, to_text: BEDFORD_LABEL, date: DATE, time: "14:30", passengers: "1", class: "suv", action: "options", ...extra });

async function pickTickets() {
  const a = await places({ action: "pick", id: "mock-edition", session: "6f1c8a52-1b0e-4c1a-9d2e-3f4a5b6c7d8e", label: EDITION_LABEL, proof: await proof("mock-edition", EDITION_LABEL) });
  const b = await places({ action: "pick", id: "mock-bedford", session: "6f1c8a52-1b0e-4c1a-9d2e-3f4a5b6c7d8e", label: BEDFORD_LABEL, proof: await proof("mock-bedford", BEDFORD_LABEL) });
  return [a.body.ticket, b.body.ticket];
}
async function proof(id, label) {
  const { placeProof } = await import("../api/_ticket.mjs");
  return placeProof(id, label);
}

await test("U1 probe: the mock map script only under GOOGLE_MOCK and MAP_MOCK, the Maps JavaScript URL with the browser key only after GOOGLE_MAPS_JS=on, the switch, and never a map ID", async () => {
  Object.assign(process.env, { GOOGLE_MOCK: "true", MAP_MOCK: "true" });
  assert.deepEqual((await flight({ probe: true })).body.js, { src: "/__maps-mock.js?callback=nlrMap" });
  delete process.env.MAP_MOCK;
  assert.equal((await flight({ probe: true })).body.js, undefined);
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { GOOGLE_MAPS_SERVER_KEY: "test-server-key", GOOGLE_MAPS_BROWSER_KEY: BROWSER_KEY });
  assert.equal((await flight({ probe: true })).body.js, undefined, "the interactive map stays off until GOOGLE_MAPS_JS=on");
  process.env.GOOGLE_MAPS_JS = "on";
  const js = (await flight({ probe: true })).body.js, { src } = js;
  assert.ok(src.startsWith(`https://maps.googleapis.com/maps/api/js?key=${BROWSER_KEY}&v=weekly&loading=async&libraries=maps`), src);
  assert.ok(src.includes("callback=nlrMap") && src.includes("language=en") && src.includes("region=US"), src);
  assert.deepEqual(Object.keys(js), ["src"]);
  process.env.GOOGLE_MAPS_JS = "off";
  assert.equal((await flight({ probe: true })).body.js, undefined);
  process.env.GOOGLE_MAPS_JS = "on";
  delete process.env.GOOGLE_MAPS_BROWSER_KEY;
  assert.equal((await flight({ probe: true })).body.js, undefined, "no browser key, no map");
  process.env.GOOGLE_MAPS_BROWSER_KEY = BROWSER_KEY;
  process.env.GOOGLE_MAPS_MAP_ID = "abc";
  assert.deepEqual((await flight({ probe: true })).body.js, js, "no map ID, the styled raster map");
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { GOOGLE_MOCK: "true", MAP_MOCK: "true", VERCEL_ENV: "production" });
  assert.equal(JSON.stringify((await flight({ probe: true })).body).includes("__maps-mock"), false);
  Object.assign(process.env, { GOOGLE_MAPS_BROWSER_KEY: BROWSER_KEY, GOOGLE_MAPS_SERVER_KEY: SERVER_KEY, GOOGLE_MAPS_JS: "on" });
  assert.ok((await flight({ probe: true })).body.js.src.startsWith("https://maps.googleapis.com/maps/api/js?"));
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { GOOGLE_MOCK: "true", MAP_MOCK: "auth" });
  assert.equal(mapJs().src, "/__maps-mock.js?callback=nlrMap&fail=auth");
  process.env.MAP_MOCK = "load";
  assert.equal(mapJs().src, "/__maps-mock-missing.js?callback=nlrMap");
});

await test("U2 here: the Bedford fixture gives its label, Brooklyn and a ticket for that label, JFK Terminal 4 gives jfk, water gives none, a spot anywhere in the United States is looked up, Boston gives its street address, a spot outside the United States gives far with no lookup, a place Google puts in Ontario gives its address outside New York City and a place Google puts in British Columbia gives far, bad input gives 400, the 21st call in a minute gives 429", async () => {
  mock();
  const a = await places({ action: "here", ...BEDFORD });
  assert.equal(a.status, 200);
  assert.deepEqual([a.body.kind, a.body.label, a.body.zone, a.body.area, a.body.airport], ["ok", "277 Bedford Ave, Brooklyn, NY 11211", "brooklyn", "Brooklyn", false]);
  assert.deepEqual(a.body.location, BEDFORD);
  assert.deepEqual(verifyTicket(a.body.ticket, a.body.label, Date.now()), { id: "mock-bedford", zone: "brooklyn", expired: false });
  const j = await places({ action: "here", lat: 40.6442, lng: -73.7826 });
  assert.deepEqual([j.body.kind, j.body.zone, j.body.airport, j.body.area], ["ok", "jfk", true, "JFK"]);
  assert.deepEqual((await places({ action: "here", lat: 40.68, lng: -74.04 })).body, { kind: "none" });
  for (const far of [{ lat: 30, lng: -60 }, { lat: 51.5072, lng: -0.1276 }, { lat: 19.4326, lng: -99.1332 }, { lat: -33.9, lng: 151.2 }, { lat: 49.51, lng: -100 }, { lat: 24.29, lng: -81.8 }, { lat: 40.7, lng: -66.79 }, { lat: 40.7, lng: -125.01 }, { lat: 60, lng: -120 }, { lat: 10, lng: -150 }]) {
    const r = await places({ action: "here", ...far }, { from: "10.9.9.8" });
    assert.deepEqual([r.status, r.body], [200, { kind: "far" }], JSON.stringify(far));
  }
  const boston = await places({ action: "here", lat: 42.3601, lng: -71.0589 });
  assert.deepEqual([boston.body.kind, boston.body.label, boston.body.zone, boston.body.area, boston.body.airport], ["ok", "4 S Market St, Boston, MA 02109", "outside", "Outside New York City", false]);
  assert.deepEqual(verifyTicket(boston.body.ticket, boston.body.label, Date.now()), { id: "mock-faneuil", zone: "outside", region: "MA", expired: false, at: { lat: 42.36008, lng: -71.05888 } });
  const tower = await places({ action: "here", lat: 43.642566, lng: -79.387057 });
  assert.deepEqual([tower.body.kind, tower.body.label, tower.body.zone, tower.body.area, tower.body.airport], ["ok", "290 Bremner Blvd, Toronto, ON M5V 3L9, Canada", "outside", "Outside New York City", false], "the CN Tower spot is inside the box, and Google puts it in Ontario");
  assert.deepEqual(verifyTicket(tower.body.ticket, tower.body.label, Date.now()), { id: "mock-cn-tower", zone: "outside", region: "ON", expired: false, at: { lat: 43.64257, lng: -79.38706 } });
  assert.deepEqual((await places({ action: "here", lat: 49.288826, lng: -123.111396 })).body, { kind: "far" }, "the Canada Place spot is inside the box, and Google puts it in British Columbia");
  for (const spot of [{ lat: 43.0962, lng: -79.0377 }, { lat: 42.1001, lng: -73.9 }, { lat: 39.4999, lng: -74.5 }, { lat: 40.7, lng: -75.6001 }, { lat: 40.7, lng: -71.6999 }, { lat: 30, lng: -73.9 }, { lat: 61.2, lng: -149.9 }, { lat: 21.3, lng: -157.85 }, { lat: 18.45, lng: -66.1 }]) assert.deepEqual((await places({ action: "here", ...spot }, { from: "10.9.9.7" })).body, { kind: "none" }, JSON.stringify(spot));
  for (const bad of [{ lat: "40.7", lng: -73.9 }, { lat: 40.7 }, { lat: null, lng: -73.9 }, {}, { lat: 91, lng: -73.9 }, { lat: 40.7, lng: -181 }, { lat: 40.7, lng: "x" }, { lat: Infinity, lng: -73.9 }]) {
    const r = await places({ action: "here", ...bad });
    assert.deepEqual([r.status, r.body], [400, { kind: "error", code: "bad" }], JSON.stringify(bad));
  }
  assert.equal((await places(null, { raw: '{"action":"here","lat":NaN,"lng":-73.9}' })).status, 400);
  const from = "10.9.9.9";
  for (let i = 0; i < 20; i++) assert.equal((await places({ action: "here", ...BEDFORD }, { from })).status, 200, `call ${i + 1}`);
  const busy = await places({ action: "here", ...BEDFORD }, { from });
  assert.deepEqual([busy.status, busy.body], [429, { kind: "busy" }]);
  delete process.env.GOOGLE_MOCK;
  assert.deepEqual((await places({ action: "here", ...BEDFORD })).body, { kind: "off" });
});

await test("U2 here: a spot whose nearest Google record says 350 5th Ave, New York, NY with Manhattan parts while its pin sits in Westchester gives the lookup error and no ticket, and logs places-here label", async () => {
  live();
  logs.length = 0;
  reply = answer(200, { results: [{ ...v4("350 5th Ave, New York, NY 10118, USA", [state("NY", "New York"), county("New York County"), zip("10118")], ["premise"], "ChIJfarpin"), location: { latitude: 41.01182, longitude: -73.69933 } }] });
  const r = await places({ action: "here", lat: 41.01182, lng: -73.69933 });
  assert.deepEqual([r.status, r.body], [200, { kind: "error" }]);
  assert.deepEqual(logs, ["places-here label"]);
  for (const key of ENV_KEYS) delete process.env[key];
  mock();
  const near = await places({ action: "here", ...BEDFORD });
  assert.deepEqual([near.body.kind, near.body.zone], ["ok", "brooklyn"]);
  assert.equal(calls.length, 1, "the mock answers the second spot with no Google request");
});

await test("U2c here: Use my current location never puts a suite in the pickup: in an office building whose nearest record is a suite the pickup is the building's address, a suite beside an intersection gives the intersection, a suite alone gives none, the mock's suite record gives none with no lookup error, and a picked suite is still an exact address", async () => {
  live();
  logs.length = 0;
  const parts = [state("NY", "New York"), county("New York County"), zip("10036")];
  const at = (types, text, id) => ({ ...v4(text, parts, types, id), location: { latitude: 40.757975, longitude: -73.985543 } });
  const suite = at(["subpremise"], "1501 Broadway STE 2505, New York, NY 10036, USA", "ChIJsuite");
  const spot = { lat: 40.758, lng: -73.9855 };
  reply = answer(200, { results: [suite, at(["premise"], "1501 Broadway, New York, NY 10036, USA", "ChIJbuilding"), at(["route"], "Broadway, New York, NY 10036, USA", "ChIJroute")] });
  const a = await places({ action: "here", ...spot });
  assert.deepEqual([a.body.kind, a.body.label, a.body.zone, verifyTicket(a.body.ticket, a.body.label, Date.now()).id], ["ok", "1501 Broadway, New York, NY 10036", "manhattan", "ChIJbuilding"]);
  reply = answer(200, { results: [suite, at(["street_address"], "1501 Broadway, New York, NY 10036, USA", "ChIJstreet")] });
  assert.deepEqual((await places({ action: "here", ...spot })).body.label, "1501 Broadway, New York, NY 10036");
  reply = answer(200, { results: [suite, at(["intersection"], "Broadway & W 43rd St, New York, NY 10036, USA", "ChIJcross")] });
  assert.deepEqual((await places({ action: "here", ...spot })).body.label, "Broadway & W 43rd St, New York, NY 10036");
  reply = answer(200, { results: [suite, at(["postal_code"], "New York, NY 10036, USA", "ChIJzip")] });
  assert.deepEqual((await places({ action: "here", ...spot })).body, { kind: "none" });
  assert.deepEqual(logs, []);
  for (const key of ENV_KEYS) delete process.env[key];
  mock();
  const far = await places({ action: "here", lat: 41.01182, lng: -73.69933 });
  assert.deepEqual([far.status, far.body, logs, calls.length], [200, { kind: "none" }, [], 4]);
  assert.deepEqual([placeLevel(["subpremise"], "manhattan"), placeLevel(["subpremise", "geocode"], "manhattan"), placeLevel(["subpremise", "locality"], "manhattan"), placeLevel(["premise"], "outside")], [0, 0, 0, 0], "a suite picked from the list is still an exact address");
});

await test("U2b here: a spot at 1332 Clinton Street in Hoboken gets its street address with a ticket and region that price 4 hours by the hour at the owner's $105 an hour plus the 12% service fee on any date, while a spot in Boston, past 120 miles of Midtown, gets its ticket and the outside-hourly request", async () => {
  mock();
  const r = await places({ action: "here", lat: 40.753, lng: -74.0343 });
  assert.deepEqual([r.body.kind, r.body.label, r.body.zone, r.body.area], ["ok", "1332 Clinton St, Hoboken, NJ 07030", "outside", "Outside New York City"]);
  assert.deepEqual(verifyTicket(r.body.ticket, r.body.label, Date.now()), { id: "mock-clinton", zone: "outside", region: "NJ", expired: false, at: { lat: 40.753, lng: -74.0343 } });
  const o = await book({ trip_type: "hour", from_text: r.body.label, from_ticket: r.body.ticket, date: DATE, time: "17:40", passengers: "5", hours: "4", class: "premium", tip: "0", action: "options" });
  assert.deepEqual([o.body.kind, o.body.reason, o.body.price.total_cents, o.body.price.lines], ["options", "", PREMIUM_4[0], [{ label: "Fare, 4 hours", cents: PREMIUM_4[1] }, { label: "Service fee", cents: PREMIUM_4[2] }]]);
  const boston = await places({ action: "here", lat: 42.3601, lng: -71.0589 });
  assert.deepEqual([boston.body.kind, verifyTicket(boston.body.ticket, boston.body.label, Date.now()).region, verifyTicket(boston.body.ticket, boston.body.label, Date.now()).near], ["ok", "MA", undefined]);
  const b = await book({ trip_type: "hour", from_text: boston.body.label, from_ticket: boston.body.ticket, date: DATE, time: "17:40", passengers: "5", hours: "4", class: "premium", tip: "0", action: "options" });
  assert.deepEqual([b.body.kind, b.body.reason, "price" in b.body], ["quote", "outside-hourly", false]);
});

await test("U3 classifyPlace reads Geocoding v4 results like Place Details: airports by ZIP and grounds, boroughs by county, outside otherwise", () => {
  const ny = [state("NY", "New York")];
  const nj = [state("NJ", "New Jersey")];
  assert.equal(classifyPlace(v4("JFK Terminal 4, Jamaica, NY 11430, USA", [...ny, county("Queens County"), zip("11430")], ["airport"]), "JFK Terminal 4, Jamaica, NY 11430"), "jfk");
  assert.equal(classifyPlace(v4("LaGuardia Airport, Queens, NY 11371, USA", [...ny, county("Queens County"), zip("11371")]), "LaGuardia Airport, Queens, NY 11371"), "lga");
  assert.equal(classifyPlace(v4("3 Brewster Rd, Newark, NJ 07114, USA", [...nj, county("Essex County"), zip("07114")], ["premise"]), "3 Brewster Rd, Newark, NJ 07114"), "ewr");
  assert.equal(classifyPlace(v4("400 Frelinghuysen Ave, Newark, NJ 07114, USA", [...nj, county("Essex County"), zip("07114")]), "400 Frelinghuysen Ave, Newark, NJ 07114"), "outside");
  assert.equal(classifyPlace(v4("Teterboro Airport, Teterboro, NJ 07608, USA", [...nj, county("Bergen County"), zip("07608")], ["airport", "establishment"]), "Teterboro Airport, Teterboro, NJ 07608"), "teb");
  assert.equal(classifyPlace(v4("240 Airport Rd, White Plains, NY 10604, USA", [...ny, county("Westchester County"), zip("10604")], ["airport", "establishment"]), "240 Airport Rd, White Plains, NY 10604"), "hpn");
  assert.equal(classifyPlace(v4("277 Bedford Ave, Brooklyn, NY 11211, USA", [...ny, county("Kings County"), zip("11211")]), "277 Bedford Ave, Brooklyn, NY 11211"), "brooklyn");
  assert.equal(classifyPlace(v4("1 Washington St, Hoboken, NJ 07030, USA", [...nj, county("Hudson County"), zip("07030")]), "1 Washington St, Hoboken, NJ 07030"), "outside");
});

await test("U4 here with Google: the v4 reverse request, the key in the header, the exact field mask, premise before route, intersection last, plus code never, a spot outside the United States sends no request, a result in Ontario gives its address, a result in British Columbia gives far, errors set the down window", async () => {
  live();
  const result = (types, formattedAddress, placeId) => ({ ...v4(formattedAddress, [state("NY", "New York"), county("Kings County"), zip("11211")], types, placeId) });
  reply = answer(200, { results: [result(["route"], "Bedford Ave, Brooklyn, NY 11211, USA", "ChIJroute"), result(["premise"], "277 Bedford Ave, Brooklyn, NY 11211, USA", "ChIJpremise"), result(["plus_code"], "PX7Q+P8 Brooklyn, NY, USA", "ChIJplus")] });
  const a = await places({ action: "here", ...BEDFORD });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://geocode.googleapis.com/v4/geocode/location/40.714224,-73.961452?languageCode=en&regionCode=us");
  assert.equal(calls[0].init.method, "GET");
  assert.deepEqual(calls[0].init.headers, { "X-Goog-Api-Key": SERVER_KEY, "X-Goog-FieldMask": "results.placeId,results.location,results.granularity,results.formattedAddress,results.addressComponents,results.types" });
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.deepEqual([a.body.kind, a.body.label, verifyTicket(a.body.ticket, a.body.label, Date.now()).id], ["ok", "277 Bedford Ave, Brooklyn, NY 11211", "ChIJpremise"]);
  assert.ok(!JSON.stringify(a.body).includes(SERVER_KEY));
  assert.deepEqual((await places({ action: "here", lat: 51.5072, lng: -0.1276 })).body, { kind: "far" });
  assert.equal(calls.length, 1, "a spot outside the United States sends no Geocoding request");
  reply = answer(200, { results: [v4("1 Beacon St, Boston, MA 02108, USA", [state("MA", "Massachusetts"), county("Suffolk County"), zip("02108")], ["premise"], "ChIJboston")] });
  const boston = await places({ action: "here", lat: 42.3585, lng: -71.0618 });
  assert.deepEqual([boston.body.kind, boston.body.label, boston.body.zone, calls.length], ["ok", "1 Beacon St, Boston, MA 02108", "outside", 2]);
  assert.equal(calls[1].url, "https://geocode.googleapis.com/v4/geocode/location/42.3585,-71.0618?languageCode=en&regionCode=us");
  const cn = v4("290 Bremner Blvd, Toronto, ON M5V 3L9, Canada", [state("ON", "Ontario"), zip("M5V 3L9"), part(["country", "political"], "Canada", "CA")], ["premise"], "ChIJcn");
  reply = answer(200, { results: [{ ...cn, location: { latitude: 43.642566, longitude: -79.387057 } }] });
  const tower = await places({ action: "here", lat: 43.642566, lng: -79.387057 });
  assert.deepEqual([tower.body.kind, tower.body.label, tower.body.zone, verifyTicket(tower.body.ticket, tower.body.label, Date.now()).region, calls.length], ["ok", "290 Bremner Blvd, Toronto, ON M5V 3L9, Canada", "outside", "ON", 3]);
  reply = answer(200, { results: [cn] });
  assert.deepEqual([(await places({ action: "here", lat: 43.642566, lng: -79.387057 })).body, calls.length], [{ kind: "error" }, 4], "an Ontario result pinned in Brooklyn is refused");
  reply = answer(200, { results: [{ ...v4("999 Canada Pl, Vancouver, BC V6C 3T4, Canada", [state("BC", "British Columbia"), zip("V6C 3T4"), part(["country", "political"], "Canada", "CA")], ["premise"], "ChIJvan"), location: { latitude: 49.288826, longitude: -123.111396 } }] });
  assert.deepEqual([(await places({ action: "here", lat: 49.288826, lng: -123.111396 })).body, calls.length], [{ kind: "far" }, 5]);
  reply = answer(200, { results: [result(["route"], "Bedford Ave, Brooklyn, NY 11211, USA", "ChIJroute"), result(["intersection"], "Bedford Ave & N 6th St, Brooklyn, NY 11211, USA", "ChIJcross"), result(["neighborhood", "political"], "Williamsburg, Brooklyn, NY, USA", "ChIJhood")] });
  const b = await places({ action: "here", ...BEDFORD });
  assert.deepEqual([b.body.kind, b.body.label], ["ok", "Bedford Ave & N 6th St, Brooklyn, NY 11211"]);
  reply = answer(200, { results: [result(["plus_code"], "PX7Q+P8 Brooklyn, NY, USA", "ChIJplus"), result(["route"], "Bedford Ave, Brooklyn, NY 11211, USA", "ChIJroute"), result(["postal_code"], "Brooklyn, NY 11211, USA", "ChIJzip")] });
  assert.deepEqual((await places({ action: "here", ...BEDFORD })).body, { kind: "none" });
  reply = answer(200, { results: [result(["street_address", "political"], "Brooklyn, NY, USA", "ChIJmixed")] });
  assert.deepEqual((await places({ action: "here", ...BEDFORD })).body, { kind: "none" });
  assert.ok(REVERSE_FIELDS.every((name) => GEOCODE_RESULT.includes(name)));
  reply = answer(503, { error: { status: "UNAVAILABLE" } });
  assert.deepEqual((await places({ action: "here", ...BEDFORD })).body, { kind: "error" });
  assert.equal(googleUp(), false);
  assert.ok(logs.some((l) => l === "places-here 503"), logs.join(" | "));
  reply = () => Promise.reject(new DOMException("timed out", "TimeoutError"));
  assert.deepEqual(await reverseGeocode(40.7, -73.9), { ok: false, status: 0 });
});

await test("U5 a Geocoding place ID of 300 characters, the longest the places API takes, signs a ticket with the longest zone and the area mark that passes the ticket pattern and verifyTicket, the here answer signs it, and a longer ID gives the error answer", async () => {
  live();
  const id = "Ei" + "x".repeat(298);
  const ticket = signTicket(id, "staten-island", "1 Very Long Street Name, Staten Island, NY 10314", Date.now(), true);
  assert.ok(TICKET.test(ticket), String(ticket.length));
  assert.deepEqual([verifyTicket(ticket, "1 Very Long Street Name, Staten Island, NY 10314", Date.now()).id, readInput({ trip_type: "one", from_ticket: ticket }).from_ticket], [id, ticket]);
  const long = "Ei" + "y".repeat(298);
  reply = answer(200, { results: [v4("277 Bedford Ave, Brooklyn, NY 11211, USA", [state("NY", "New York"), county("Kings County"), zip("11211")], ["street_address"], long)] });
  const here = (await places({ action: "here", ...BEDFORD })).body;
  assert.deepEqual([here.kind, here.zone, verifyTicket(here.ticket, here.label, Date.now()).id], ["ok", "brooklyn", long]);
  reply = answer(200, { results: [v4("277 Bedford Ave, Brooklyn, NY 11211, USA", [state("NY", "New York"), county("Kings County"), zip("11211")], ["street_address"], `${long}y`)] });
  assert.deepEqual((await places({ action: "here", ...BEDFORD })).body, { kind: "error" });
});

await test("U6 locate: a local row answers a location and is cached, an unknown id gives 400, a restored ticket uses place geocoding, an expired ticket gives error", async () => {
  live();
  reply = answer(200, { results: [{ location: { latitude: 40.6441, longitude: -73.7822 } }] });
  const a = await places({ action: "locate", id: "jfk-t4" });
  assert.deepEqual(a.body, { kind: "ok", location: { lat: 40.6441, lng: -73.7822 } });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith(`https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent("John F. Kennedy International Airport Terminal 4, Queens, NY 11430")}?`), calls[0].url);
  assert.equal(calls[0].init.headers["X-Goog-FieldMask"], "results.location");
  assert.deepEqual((await places({ action: "locate", id: "jfk-t4" })).body, a.body);
  assert.equal(calls.length, 1, "the second call for the same row is cached");
  assert.equal((await places({ action: "locate", id: "nowhere" })).status, 400);
  assert.equal((await places({ action: "locate", ticket: "v1.bad" })).status, 400);
  reply = answer(200, { location: { latitude: 40.7414, longitude: -73.9872 } });
  const ticket = signTicket("ChIJedition", "manhattan", EDITION_LABEL, Date.now());
  assert.deepEqual((await places({ action: "locate", ticket })).body, { kind: "ok", location: { lat: 40.7414, lng: -73.9872 } });
  assert.equal(calls[1].url, "https://geocode.googleapis.com/v4/geocode/places/ChIJedition?languageCode=en&regionCode=us");
  assert.equal(calls[1].init.headers["X-Goog-FieldMask"], "location");
  const old = signTicket("ChIJold", "manhattan", EDITION_LABEL, Date.now() - (TICKET_TTL + 60) * 1000);
  assert.deepEqual((await places({ action: "locate", ticket: old })).body, { kind: "error" });
  assert.equal(calls.length, 2);
});

await test("U7b a drawn route whose two ends are past 120 miles of Midtown answers its path with no token, so the options of that trip look the route up again and get the outside-area request, while a drawn route with one end in Manhattan keeps its token and its price", async () => {
  mock();
  const [chicago, atlanta, manhattan] = ["233 S Wacker Dr, Chicago, IL 60606", "225 Baker St NW, Atlanta, GA 30313", "350 5th Ave, New York, NY 10118"];
  const far = await route({ from: { text: chicago }, to: { text: atlanta }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.deepEqual([far.body.kind, typeof far.body.path, "route" in far.body], ["ok", "string", false]);
  const o = await book(fields({ from_text: chicago, to_text: atlanta, route: far.body.route || "", draw: "1" }));
  assert.deepEqual([o.body.kind, o.body.reason, o.body.classes.every((c) => c.total_cents === null)], ["quote", "outside-area", true]);
  const near = await route({ from: { text: manhattan }, to: { text: chicago }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.equal(readRoute(near.body.route, Date.now()).size, 2);
  const priced = await book(fields({ from_text: manhattan, to_text: chicago, route: near.body.route, draw: "1" }));
  assert.deepEqual([priced.body.kind, priced.body.reason, Number.isInteger(priced.body.classes.find((c) => c.class === "suv").total_cents)], ["options", "", true]);
});

await test("U7 one route: the drawn route answers path, points and a token whose ride the options price reuses with no Routes call, for one way and return trips, and a stop is part of the key of its token", async () => {
  mock();
  const [from, to] = await pickTickets();
  const r = await route({ from: { ticket: from }, to: { ticket: to }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.equal(r.body.kind, "ok");
  assert.deepEqual([r.body.minutes, r.body.miles], [27, 4.6]);
  assert.ok(typeof r.body.path === "string" && r.body.path.length > 4);
  assert.deepEqual(r.body.points, [[40.741389, -73.987193], [40.714224, -73.961452]]);
  const rides = [...readRoute(r.body.route, Date.now())];
  assert.equal(rides.length, 2, "the ride and its traffic-ignoring distance");
  assert.deepEqual(rides.map(([, ride]) => [ride.tenths, ride.minutes]), [[46, 27], [46, 27]]);
  const trip = await resolveTrip(readInput(fields({ from_ticket: from, to_ticket: to, route: r.body.route })), { now: Date.now() });
  assert.deepEqual([...readRoute(trip.route, Date.now())].map(([k]) => k), rides.map(([k]) => k), "the options trip finds the ride and its traffic-ignoring distance by the same keys");
  for (const key of ENV_KEYS) delete process.env[key];
  live();
  reply = answer(500, {});
  const o = await book(fields({ from_ticket: from, to_ticket: to, route: r.body.route, draw: "1" }));
  assert.equal(calls.filter((c) => c.url.startsWith("https://routes.googleapis.com")).length, 0, "no Routes call");
  assert.deepEqual(o.body.ride, { kind: "ok", minutes: 27, miles: 4.6, attribution: "Google Maps" });
  assert.equal(o.body.classes.find((c) => c.class === "suv").total_cents, allIn("suv", 46));
  assert.equal(o.body.classes.find((c) => c.class === "electric").total_cents, priceDistance("electric", { tenths: 46, minutes: 27 }).total);
  assert.ok(o.body.route && readRoute(o.body.route, Date.now()).size === 2);
  for (const key of ENV_KEYS) delete process.env[key];
  mock();
  const back = await route({ from: { ticket: from }, to: { ticket: to }, stops: [], date: DATE, time: "14:30", back: { date: RDATE, time: "18:00" }, draw: 1 });
  assert.deepEqual([back.body.back.minutes, back.body.back.miles, typeof back.body.back.path], [31, 4.8, "string"]);
  assert.equal(readRoute(back.body.route, Date.now()).size, 4);
  for (const key of ENV_KEYS) delete process.env[key];
  live();
  const ob = await book(fields({ from_ticket: from, to_ticket: to, route: back.body.route, return: "1", return_date: RDATE, return_time: "18:00", draw: "1" }));
  assert.equal(calls.filter((c) => c.url.startsWith("https://routes.googleapis.com")).length, 0);
  assert.equal(ob.body.classes.find((c) => c.class === "suv").total_cents, allIn("suv", 46) + allIn("suv", 48));
  assert.equal(ob.body.classes.find((c) => c.class === "electric").total_cents, priceDistance("electric", { tenths: 46, minutes: 27 }).total + priceDistance("electric", { tenths: 48, minutes: 31 }).total);
  for (const key of ENV_KEYS) delete process.env[key];
  mock();
  const stop = await route({ from: { ticket: from }, to: { ticket: to }, stops: [{ id: "lga" }], date: DATE, time: "14:30", draw: 1 });
  assert.equal(stop.body.kind, "ok");
  const stopRides = [...readRoute(stop.body.route, Date.now())];
  assert.deepEqual([stopRides.length, stopRides[0][0] === rides[0][0], stopRides[1][0] === rides[1][0]], [2, false, false], "the stop is part of both route keys");
  assert.equal(stop.body.points.length, 3);
  const plain = await route({ from: { ticket: from }, to: { ticket: to }, stops: [], date: DATE, time: "14:30" });
  assert.deepEqual(plain.body, { kind: "ok", minutes: 27, miles: 4.6, attribution: "Google Maps" }, "without the draw flag the answer keeps the release shape");
});

await test("U13 a trip with a stop priced by distance: the drawn route through the stop signs a token the options price reuses with no Routes call, the drawn options answer carries the path and a point for each end, and another stop or order computes afresh and answers busy while Google fails", async () => {
  mock();
  const [from, to] = await pickTickets();
  const PARK = "200 Park Ave, New York, NY 10166";
  const r = await route({ from: { ticket: from }, to: { ticket: to }, stops: [{ text: PARK }], date: DATE, time: "14:30", draw: 1 });
  assert.deepEqual([r.body.kind, r.body.minutes, r.body.miles, r.body.points.length, readRoute(r.body.route, Date.now()).size], ["ok", 43, 16.8, 3, 2]);
  const drawn = await book(fields({ from_ticket: from, to_ticket: to, stop1_text: PARK, draw: "1" }));
  assert.deepEqual([drawn.body.kind, drawn.body.service, drawn.body.legs, drawn.body.ride.minutes, drawn.body.ride.miles, typeof drawn.body.ride.path, drawn.body.ride.points.length], ["options", "distance", 1, 43, 16.8, "string", 3]);
  const plain = await book(fields({ from_ticket: from, to_ticket: to, draw: "1" }));
  assert.ok(typeof plain.body.ride.path === "string" && !("points" in plain.body.ride), "a trip with no stop keeps the release shape");
  for (const key of ENV_KEYS) delete process.env[key];
  live();
  reply = answer(500, {});
  const o = await book(fields({ from_ticket: from, to_ticket: to, stop1_text: PARK, route: r.body.route }));
  assert.equal(calls.filter((c) => c.url.startsWith("https://routes.googleapis.com")).length, 0, "no Routes call");
  assert.deepEqual([o.body.kind, o.body.classes.find((c) => c.class === "suv").total_cents], ["options", allIn("suv", 168) + STOP_FEE_CENTS]);
  const moved = await book(fields({ from_ticket: from, to_ticket: to, stop1_text: "350 5th Ave, New York, NY 10118", route: r.body.route }));
  assert.deepEqual([moved.status, moved.body.kind, moved.body.code, calls.filter((c) => c.url.startsWith("https://routes.googleapis.com")).length], [503, "error", "busy", 2], "the ride and its traffic-ignoring distance are asked afresh, and with Google failing the answer is busy, never the stop-leg request");
  assert.equal(JSON.parse(calls.at(-1).init.body).intermediates[0].address, "350 5th Ave, New York, NY 10118");
});

await test("U8 a token for another time is not reused for the ride: the options request computes the ride once and answers its path, while the price stays on the traffic-ignoring miles the token holds, which no departure time changes", async () => {
  mock();
  const [from, to] = await pickTickets();
  const r = await route({ from: { ticket: from }, to: { ticket: to }, stops: [], date: DATE, time: "14:30", draw: 1 });
  for (const key of ENV_KEYS) delete process.env[key];
  live();
  reply = (url) => (url.startsWith("https://routes.googleapis.com") ? answer(200, routes(33, 9000, "_ibE_seK_seK_seK"))() : answer(404, {})());
  const o = await book(fields({ from_ticket: from, to_ticket: to, route: r.body.route, time: "15:00", draw: "1" }));
  assert.equal(calls.filter((c) => c.url.startsWith("https://routes.googleapis.com")).length, 1);
  assert.deepEqual(o.body.ride, { kind: "ok", minutes: 33, miles: 5.6, path: "_ibE_seK_seK_seK", attribution: "Google Maps" });
  assert.equal(o.body.classes.find((c) => c.class === "suv").total_cents, allIn("suv", 46));
  assert.equal(o.body.classes.find((c) => c.class === "electric").total_cents, priceDistance("electric", { tenths: 56, minutes: 33 }).total);
  calls.length = 0;
  const without = await book(fields({ from_ticket: from, to_ticket: to, route: r.body.route, time: "15:10" }));
  assert.deepEqual(without.body.ride, { kind: "ok", minutes: 33, miles: 5.6, attribution: "Google Maps" }, "the static flow gets no path");
});

await test("U9 cost guards: Place Details asks Essentials fields only, the reverse mask stays inside GeocodeResult, routes stay traffic aware", async () => {
  live();
  reply = answer(200, { id: "ChIJedition", formattedAddress: "Madison Ave, New York, NY 10010, USA", addressComponents: [state("NY", "New York"), county("New York County"), zip("10010")], types: ["lodging"], location: { latitude: 40.7414, longitude: -73.9872 } });
  const { placeProof } = await import("../api/_ticket.mjs");
  const p = await places({ action: "pick", id: "ChIJedition", session: "6f1c8a52-1b0e-4c1a-9d2e-3f4a5b6c7d8e", label: EDITION_LABEL, proof: placeProof("ChIJedition", EDITION_LABEL) });
  assert.equal(p.body.kind, "ok");
  assert.equal(calls[0].init.headers["X-Goog-FieldMask"], "id,formattedAddress,shortFormattedAddress,addressComponents,types,location");
  reply = answer(200, { results: [] });
  await places({ action: "here", ...BEDFORD });
  assert.ok(calls[1].init.headers["X-Goog-FieldMask"].split(",").every((f) => f.startsWith("results.") && GEOCODE_RESULT.includes(f.slice(8))));
  reply = answer(200, routes(27, 7400));
  const ticket = signTicket("ChIJedition", "manhattan", EDITION_LABEL, Date.now());
  await route({ from: { ticket }, to: { id: "jfk-t4" }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.equal(JSON.parse(calls[2].init.body).routingPreference, "TRAFFIC_AWARE");
});

await test("U10 pick answers the place location from Place Details", async () => {
  mock();
  const { placeProof } = await import("../api/_ticket.mjs");
  const p = await places({ action: "pick", id: "mock-bedford", session: "6f1c8a52-1b0e-4c1a-9d2e-3f4a5b6c7d8e", label: BEDFORD_LABEL, proof: placeProof("mock-bedford", BEDFORD_LABEL) });
  assert.deepEqual([p.body.kind, p.body.zone, p.body.location], ["ok", "brooklyn", BEDFORD]);
  const t = await places({ action: "here", ...JFK_T4 });
  assert.deepEqual(t.body.location, JFK_T4);
});

await test("U11 while the interactive map is off, here and locate answer off and send no Geocoding request: the mock without MAP_MOCK, Google without GOOGLE_MAPS_JS=on, with GOOGLE_MAPS_JS=off and with no browser key", async () => {
  const both = async (why) => {
    const ticket = signTicket("ChIJedition", "manhattan", EDITION_LABEL, Date.now());
    assert.deepEqual((await places({ action: "here", ...BEDFORD })).body, { kind: "off" }, `here ${why}`);
    assert.deepEqual((await places({ action: "locate", id: "jfk-t4" })).body, { kind: "off" }, `locate a row ${why}`);
    assert.deepEqual((await places({ action: "locate", ticket })).body, { kind: "off" }, `locate a ticket ${why}`);
  };
  Object.assign(process.env, { GOOGLE_MOCK: "true", PLACE_TICKET_SECRET: TICKET_SECRET });
  await both("under GOOGLE_MOCK without MAP_MOCK");
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { GOOGLE_MAPS_SERVER_KEY: SERVER_KEY, GOOGLE_MAPS_BROWSER_KEY: BROWSER_KEY, PLACE_TICKET_SECRET: TICKET_SECRET });
  reply = answer(200, { results: [v4("277 Bedford Ave, Brooklyn, NY 11211, USA", [state("NY", "New York"), county("Kings County"), zip("11211")])] });
  await both("without GOOGLE_MAPS_JS");
  process.env.GOOGLE_MAPS_JS = "off";
  await both("with GOOGLE_MAPS_JS=off");
  process.env.GOOGLE_MAPS_JS = "on";
  delete process.env.GOOGLE_MAPS_BROWSER_KEY;
  await both("without a browser key");
  assert.equal(calls.length, 0, "no Geocoding request while the map is off");
  process.env.GOOGLE_MAPS_BROWSER_KEY = BROWSER_KEY;
  assert.equal((await places({ action: "here", ...BEDFORD })).body.kind, "ok", "the switch on answers again");
  assert.equal(calls.length, 1);
});

await test("U12 a typed New York City name is drawn and priced on one route, the options price reuses its token with no Routes call, an area pick drawn on the map gets no distance price from its token, as a pickup it asks for the pickup street address, offering the map only to a request sent from a page with the map, and a town drop-off drawn on the map is priced from its token and as a round trip asks for the return pickup", async () => {
  mock();
  const r = await route({ from: { text: "Civic Center" }, to: { text: BEDFORD_LABEL }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.deepEqual([r.body.kind, typeof r.body.route], ["ok", "string"]);
  for (const key of ENV_KEYS) delete process.env[key];
  live();
  reply = answer(500, {});
  const o = await book(fields({ from_text: "Civic Center", route: r.body.route, draw: "1" }));
  assert.equal(calls.filter((c) => c.url.startsWith("https://routes.googleapis.com")).length, 0, "no Routes call");
  assert.deepEqual([o.body.kind, o.body.service, o.body.ride.minutes, o.body.ride.miles], ["options", "distance", r.body.minutes, r.body.miles]);
  for (const key of ENV_KEYS) delete process.env[key];
  mock();
  const label = "Manhattan, New York, NY";
  const area = signTicket("ChIJmanhattan", "manhattan", label, Date.now(), true);
  const drawn = await route({ from: { ticket: area }, to: { text: BEDFORD_LABEL }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.deepEqual([drawn.body.kind, typeof drawn.body.route], ["ok", "string"]);
  const q = await book(fields({ from_text: label, from_ticket: area, route: drawn.body.route, draw: "1" }));
  assert.deepEqual([q.body.kind, q.body.reason, q.body.classes.every((c) => c.total_cents === null && c.reason === "pickup-address"), "route" in q.body, q.body.text], ["quote", "pickup-address", true, false, "Add the pickup street address, or choose the spot on the map, to see the price."]);
  const plain = await book(fields({ from_text: label, from_ticket: area, route: drawn.body.route }));
  assert.deepEqual([plain.body.reason, plain.body.text], ["pickup-address", REASONS["pickup-address"].text], "a page whose map failed gets no map text");
  const dropped = await route({ from: { text: BEDFORD_LABEL }, to: { ticket: area }, stops: [], date: DATE, time: "14:30", draw: 1 });
  const d = await book(fields({ from_text: BEDFORD_LABEL, to_text: label, to_ticket: area, route: dropped.body.route }));
  assert.deepEqual([d.body.kind, d.body.reason, d.body.classes.every((c) => c.total_cents === null && c.reason === "street-address"), "route" in d.body], ["quote", "street-address", true, false]);
  const city = "Hoboken, NJ, USA";
  const town = signTicket("mock-hoboken", "outside", city, Date.now(), 2);
  const there = await route({ from: { text: BEDFORD_LABEL }, to: { ticket: town }, stops: [], date: DATE, time: "14:30", draw: 1 });
  assert.deepEqual([there.body.kind, typeof there.body.route], ["ok", "string"]);
  const t = await book(fields({ from_text: BEDFORD_LABEL, to_text: city, to_ticket: town, route: there.body.route }));
  assert.deepEqual([t.body.kind, t.body.service, t.body.reason, t.body.ride.minutes, t.body.ride.miles], ["options", "distance", "", there.body.minutes, there.body.miles]);
  for (const [draw, text] of [["1", REASONS["return-address"].map], ["", REASONS["return-address"].text]]) {
    const back = await book(fields({ from_text: BEDFORD_LABEL, to_text: city, to_ticket: town, return: "1", return_date: RDATE, return_time: "18:00", ...(draw && { draw }) }));
    assert.deepEqual([back.body.kind, back.body.reason, back.body.text], ["quote", "return-address", text], draw ? "drawn" : "not drawn");
  }
  const from = await route({ from: { ticket: town }, to: { text: BEDFORD_LABEL }, stops: [], date: DATE, time: "14:30", draw: 1 });
  const f = await book(fields({ from_text: city, from_ticket: town, route: from.body.route }));
  assert.deepEqual([f.body.kind, f.body.reason, "route" in f.body], ["quote", "pickup-address", false]);
});

if (failures) {
  printError(`\n${failures} test(s) failed`);
  process.exit(1);
}
print("\nAll map API tests passed");
process.exit(0);
