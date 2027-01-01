import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { PLACE_LIST, TERMINALS, terminalOf, ZONES, AIRPORT_ZONES, AREA_LABELS, NEIGHBORHOODS, norm, lite, zipBorough, classifyText, classifyPlace, placeRegion, placeFits, textRegion, textProvince, zipRegion, zoneRegion, inNewYork, localById, areaText, routeText, placeLevel, clearMatch, textState } from "../api/_places.mjs";
import { mockDetails, mockLocate } from "../api/_mock.mjs";
import { TICKET, TICKET_TTL, ticketKey, labelHash, signTicket, verifyTicket, placeProof, proofOk } from "../api/_ticket.mjs";
import { PLACES, AIRPORT_FARES, AIRPORT_TOTALS, NYC_TAX_AREA, ALL_IN_RATES, NY_NJ_CENTS } from "../api/_rates.mjs";
import { POST } from "../api/places.mjs";
import { readInput, readSettings, resolveTrip, resolveEnd, checkTrip, priceTrip } from "../api/_trip.mjs";
import { LABELS, REASONS } from "../api/_copy.mjs";

const SITE = "https://www.nycluxride.com";
const SERVER_KEY = "test-server-key-SENTINEL";
const SESSION = "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b";
const NOW = Date.parse("2026-10-01T16:00:00.000Z");
const ENV_KEYS = ["GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "PLACE_TICKET_SECRET", "GOOGLE_MOCK", "FLIGHT_MOCK", "VERCEL_ENV"];
const DASHES = /[\u2013\u2014;]/;
const IDS = [
  "jfk", "jfk-t1", "jfk-t4", "jfk-t5", "jfk-t6", "jfk-t7", "jfk-t8", "lga", "lga-ta", "lga-tb", "lga-tc", "ewr", "ewr-ta", "ewr-tb", "ewr-tc",
  "teb", "teb-atlantic", "teb-jet", "teb-sig-east", "teb-sig-south", "teb-sig-west", "hpn", "hpn-million", "hpn-atlantic", "hpn-signature",
  "isp", "swf", "swf-atlantic", "swf-signature", "frg", "frg-main", "frg-atlantic", "frg-modern",
];
const DENYLIST = [
  "inwood", "kensington", "chelsea", "floral park", "bellerose", "new hyde park", "brookville", "eastchester", "huguenot", "madison", "charleston",
  "arlington", "schuylerville", "park hill", "belmont", "clifton", "melrose", "woodlawn", "oakwood", "silver lake", "concourse", "bruckner", "erasmus",
  "farragut", "rugby", "utopia", "wingate", "travis", "steinway", "ditmars", "red hook", "norwood", "hillcrest", "washington heights", "mount hope",
  "yorkville", "shore acres", "murray hill",
];
const MODZCTA_CITY_ZIPS = [
  "10001 10002 10003 10004 10005 10006 10007 10009 10010 10011 10012 10013 10014 10016 10017 10018 10019 10020 10021 10022 10023 10024 10025 10026",
  "10027 10028 10029 10030 10031 10032 10033 10034 10035 10036 10037 10038 10039 10040 10044 10065 10069 10075 10103 10110 10111 10112 10115 10118",
  "10119 10128 10152 10153 10154 10162 10165 10167 10168 10169 10170 10171 10172 10173 10174 10177 10199 10271 10278 10279 10280 10282 10301 10302",
  "10303 10304 10305 10306 10307 10308 10309 10310 10311 10312 10314 10451 10452 10453 10454 10455 10456 10457 10458 10459 10460 10461 10462 10463",
  "10464 10465 10466 10467 10468 10469 10470 10471 10472 10473 10474 10475 11004 11005 11101 11102 11103 11104 11105 11106 11109 11201 11203 11204",
  "11205 11206 11207 11208 11209 11210 11211 11212 11213 11214 11215 11216 11217 11218 11219 11220 11221 11222 11223 11224 11225 11226 11228 11229",
  "11230 11231 11232 11233 11234 11235 11236 11237 11238 11239 11243 11249 11351 11354 11355 11356 11357 11358 11359 11360 11361 11362 11363 11364",
  "11365 11366 11367 11368 11369 11370 11372 11373 11374 11375 11377 11378 11379 11385 11411 11412 11413 11414 11415 11416 11417 11418 11419 11420",
  "11421 11422 11423 11424 11425 11426 11427 11428 11429 11432 11433 11434 11435 11436 11451 11691 11692 11693 11694 11697",
].join(" ").split(" ");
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
const bodies = [];

let failures = 0;
async function test(name, fn) {
  for (const key of ENV_KEYS) delete process.env[key];
  calls.length = 0;
  try {
    await fn();
    print(`  ok   ${name}`);
  } catch (err) {
    failures++;
    printError(`  FAIL ${name}\n       ${err.message.split("\n").join("\n       ")}`);
  }
}

const answer = (status, body) => () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function request(body, { origin = SITE, type = "application/json", ip, site, raw, length } = {}) {
  const headers = { "content-type": type, origin };
  if (ip) headers["x-real-ip"] = ip;
  if (site) headers["sec-fetch-site"] = site;
  if (length) headers["content-length"] = String(length);
  return new Request(`${SITE}/api/places`, { method: "POST", headers, body: raw ?? JSON.stringify(body) });
}

async function call(body, options) {
  const res = await POST(request(body, options));
  const text = await res.text();
  bodies.push(text);
  return { status: res.status, headers: res.headers, body: JSON.parse(text) };
}

const suggest = (input, extra = {}) => ({ action: "suggest", input, session: SESSION, ...extra });
const pick = (id, label, extra = {}) => ({ action: "pick", id, session: SESSION, label, proof: placeProof(id, label), ...extra });
const labelOf = (item) => (item.main + (item.secondary ? `, ${item.secondary}` : "")).replace(/, USA$/, "");
const proofed = (items) => items.map((item) => ({ ...item, proof: createHmac("sha256", ticketKey()).update(`p1.${item.id}.${labelHash(labelOf(item))}`).digest("base64url") }));
const component = (types, longText, shortText = longText) => ({ longText, shortText, types });
const COUNTRY_NAMES = { US: "United States", CA: "Canada", MX: "Mexico", PR: "Puerto Rico" };
const details = ({ state, county, sub, city, zip, country, types = ["street_address"], address = "" }) => ({
  id: "ChIJtest",
  formattedAddress: address,
  shortFormattedAddress: address.split(",")[0],
  addressComponents: [
    state && component(["administrative_area_level_1", "political"], state === "NY" ? "New York" : state, state),
    county && component(["administrative_area_level_2", "political"], county),
    sub && component(["sublocality_level_1", "sublocality", "political"], sub),
    city && component(["locality", "political"], city),
    zip && component(["postal_code"], zip),
    country && component(["country", "political"], COUNTRY_NAMES[country], country),
  ].filter(Boolean),
  types,
});

await test("PLACE_LIST holds the 33 rows of the table in order, frozen, with the record shape", () => {
  assert.deepEqual(PLACE_LIST.map((row) => row.id), IDS);
  assert.ok(Object.isFrozen(PLACE_LIST) && PLACE_LIST.every((row) => Object.isFrozen(row) && Object.isFrozen(row.aliases) && Object.isFrozen(row.keys)));
  for (const row of PLACE_LIST) {
    assert.deepEqual(Object.keys(row), ["id", "label", "sub", "zone", "iata", "kind", "parent", "aliases", "keys", "addr", "gid"]);
    assert.equal(row.gid, "");
    assert.ok(row.label && row.sub && row.addr && row.keys.length, row.id);
  }
});

await test("ids are unique, zones are airport zones, kinds and parents are valid, iata matches the parent", () => {
  assert.equal(new Set(IDS).size, IDS.length);
  for (const row of PLACE_LIST) {
    assert.ok(AIRPORT_ZONES.includes(row.zone), row.id);
    assert.ok(["airport", "terminal", "fbo"].includes(row.kind), row.id);
    if (row.kind === "airport") assert.equal(row.parent, "", row.id);
    else {
      const parent = localById(row.parent);
      assert.ok(parent && parent.kind === "airport", row.id);
      assert.equal(parent.zone, row.zone, row.id);
      assert.equal(parent.iata, row.iata, row.id);
      assert.ok(row.label.startsWith(`${parent.label}, `), row.id);
    }
  }
  assert.deepEqual(PLACE_LIST.filter((row) => row.zone !== "airport-other").map((row) => row.zone).filter((zone, i, all) => all.indexOf(zone) === i), ["jfk", "lga", "ewr", "teb", "hpn"]);
});

await test("labels and aliases are unique across rows after norm, and keys are never server aliases", () => {
  const seen = new Map();
  for (const row of PLACE_LIST) {
    for (const name of [row.label, ...row.aliases]) {
      const key = norm(name);
      assert.ok(!seen.has(key) || seen.get(key) === row.id, `${name} in ${row.id} and ${seen.get(key)}`);
      seen.set(key, row.id);
    }
    assert.ok(!row.aliases.map(norm).includes(norm(row.label)), `${row.id} repeats its label`);
  }
  assert.equal(classifyText("John F. Kennedy").zone, "unknown");
  assert.equal(classifyText("terminal 4").zone, "unknown");
});

await test("no em dash, en dash or semicolon in any label, sub, addr, alias or key", () => {
  for (const row of PLACE_LIST) for (const text of [row.label, row.sub, row.addr, ...row.aliases, ...row.keys]) assert.ok(!DASHES.test(text), `${row.id}: ${text}`);
});

await test("the labels of the owner examples exist", () => {
  assert.equal(localById("jfk-t5").label, "John F. Kennedy (JFK), Terminal 5");
  assert.equal(localById("ewr-tb").label, "Newark Liberty (EWR), Terminal B");
  assert.equal(localById("lga").sub, "LaGuardia Airport, East Elmhurst, NY 11371");
  assert.equal(localById("nope"), null);
  assert.equal(localById(undefined), null);
});

await test("each terminal the airports list has a row, JFK Terminal 6 typed in any form is the airport and no street in Queens, and the two the airports do not list, JFK Terminal 7 and LaGuardia Terminal A, keep their rows for typed text and old links", () => {
  for (const [zone, open] of Object.entries(TERMINALS)) for (const t of open) assert.equal(localById(`${zone}-t${t.toLowerCase()}`)?.label, `${localById(zone).label}, Terminal ${t}`);
  assert.equal(localById("jfk-t6").addr, "John F. Kennedy International Airport Terminal 6, Queens, NY 11430");
  for (const text of ["John F. Kennedy (JFK), Terminal 6", "JFK Terminal 6", "jfk t6", "Terminal 6 JFK", "JFK Airport Terminal 6", "Kennedy Airport Terminal 6", "JFK Terminal 6, Queens, NY", "JFK Terminal 6, Jamaica, NY 11430"]) assert.deepEqual(classifyText(text), { zone: "jfk", id: "jfk-t6" }, text);
  for (const text of ["John F. Kennedy (JFK), Terminal 7", "JFK Terminal 7", "jfk t7", "JFK Terminal 7, Queens, NY"]) assert.deepEqual(classifyText(text), { zone: "jfk", id: "jfk-t7" }, text);
  for (const text of ["LaGuardia (LGA), Terminal A", "LGA Terminal A"]) assert.deepEqual(classifyText(text), { zone: "lga", id: "lga-ta" }, text);
  assert.deepEqual(PLACE_LIST.filter((row) => row.kind === "terminal" && TERMINALS[row.zone] && !TERMINALS[row.zone].includes(terminalOf(row.label))).map((row) => row.id), ["jfk-t7", "lga-ta"]);
});

await test("norm and lite follow 4.2", () => {
  assert.equal(norm("John F. Kennedy (JFK), Terminal 4"), "john f kennedy jfk terminal 4");
  assert.equal(norm("  Hell\u2019s   Kitchen\u2014NYC "), "hell's kitchen nyc");
  assert.equal(norm("\uFF2A\uFF46\uFF4B"), "jfk");
  assert.equal(lite("  350 5th Ave,  New York, NY 10118, USA "), "350 5th ave, new york, ny 10118");
  assert.equal(lite("Hoboken, NJ, United States"), "hoboken, nj");
  assert.equal(lite("Hoboken, NJ, US"), "hoboken, nj");
});

const EXAMPLES = [
  ["JFK", "jfk", "jfk"], ["jfk airport", "jfk", "jfk"], ["John F. Kennedy (JFK), Terminal 4", "jfk", "jfk-t4"], ["JFK Airport, Queens, NY 11430", "jfk", "jfk"],
  ["LaGuardia", "lga", "lga"], ["LaGuardia Place, New York, NY", "manhattan", ""], ["John F. Kennedy Blvd, Jersey City, NJ", "outside", ""],
  ["John F Kennedy Blvd", "unknown", ""], ["Kennedy", "unknown", ""], ["Newark", "unknown", ""], ["Newark airport", "ewr", "ewr"], ["Teterboro", "teb", "teb"],
  ["HPN", "hpn", "hpn"], ["350 5th Ave, New York, NY 10118", "manhattan", ""], ["350 5th Ave, 10118", "manhattan", ""], ["350 5th Ave", "unknown", ""],
  ["The Plaza Hotel", "unknown", ""], ["The Plaza Hotel, 10019", "manhattan", ""], ["277 Bedford Ave, Brooklyn, NY 11211", "brooklyn", ""],
  ["Queens Blvd", "unknown", ""], ["Manhattan Ave, Brooklyn", "brooklyn", ""], ["Brooklyn, MI", "outside", ""], ["Hoboken, NJ 07030", "outside", ""],
  ["07030", "outside", ""], ["Great Neck, NY", "unknown", ""], ["Floral Park, NY 11001", "outside", ""], ["11005", "queens", ""], ["Flushing, NY", "queens", ""],
  ["Astoria, NY 11102", "queens", ""], ["Williamsburg", "unknown", ""], ["Williamsburg, VA", "outside", ""], ["SoHo, New York", "manhattan", ""],
  ["Upper East Side, NYC", "manhattan", ""], ["Inwood, NY", "unknown", ""], ["Murray Hill, NY", "unknown", ""], ["Yankee Stadium, Bronx", "bronx", ""],
  ["St. George, Staten Island", "staten-island", ""], ["Pennsylvania Ave, Brooklyn", "brooklyn", ""],
  ["Little Italy, Baltimore", "unknown", ""], ["Port Richmond, Philadelphia", "unknown", ""], ["Financial District, Boston", "unknown", ""], ["Union Square, San Francisco", "unknown", ""],
  ["South Beach, Miami", "unknown", ""], ["Clinton Hill, Newark", "unknown", ""], ["Coney Island, Cincinnati", "unknown", ""], ["Richmond Hill, ON", "outside", ""],
  ["Little Italy", "manhattan", ""], ["Union Square, New York", "manhattan", ""], ["Clinton Hill, Brooklyn", "brooklyn", ""],
  ["JFK Airport, Queens", "jfk", "jfk"], ["LaGuardia Airport, Queens, NY", "lga", "lga"], ["Newark Liberty International Airport, Newark, NJ 07114", "ewr", "ewr"],
  ["Teterboro Airport, Teterboro, NJ 07608", "teb", "teb"], ["123 Frelinghuysen Ave, Newark, NJ 07114", "outside", ""], ["100 Main St, Teterboro, NJ 07608", "outside", ""],
  ["123 Main St, Flushing, NY 11354 USA", "queens", ""], ["123 Main St, Flushing, NY 11354, USA", "queens", ""],
  ["LGA Airport", "lga", "lga"], ["EWR Airport", "ewr", "ewr"], ["TEB Airport", "teb", "teb"], ["JFK International", "jfk", "jfk"], ["JFK airport terminal 4", "jfk", "jfk-t4"],
  ["LGA Airport, Queens, NY", "lga", "lga"], ["EWR Airport, Newark, NJ", "ewr", "ewr"], ["Newark Liberty Terminal C", "ewr", "ewr-tc"],
];

await test(`classifyText gives every example of 4.3 (${EXAMPLES.length})`, () => {
  for (const [text, zone, id] of EXAMPLES) assert.deepEqual(classifyText(text), { zone, id }, text);
});

await test("classifyText: more state, ZIP, borough and city rules", () => {
  const cases = [
    ["Hoboken NJ 07030", "outside"], ["Portland, OR 97201", "outside"], ["Stamford, Connecticut", "outside"], ["1 Main St, Greenwich, CT, USA", "outside"],
    ["pick me up in front", "unknown"], ["Vermont St, Brooklyn", "brooklyn"], ["pick me up in 10001", "manhattan"], ["Queens, NY 11430", "unknown"],
    ["LaGuardia Airport, East Elmhurst, NY 11371", "lga"], ["350 5th Ave, New York, NY 10118-0110", "manhattan"], ["1 Main St, New York, NY, USA", "manhattan"],
    ["East New York, NY", "brooklyn"], ["Brooklyn Bridge", "unknown"], ["Brooklyn Bridge Park, Brooklyn", "brooklyn"], ["the bronx", "bronx"],
    ["Staten Island Mall", "unknown"], ["10550", "outside"], ["Manhattan, KS", "outside"], ["Red Hook, NY", "unknown"], ["Red Hook, Brooklyn", "brooklyn"],
    ["Bedford-Stuyvesant, NY", "brooklyn"], ["Co-op City, New York City", "bronx"], ["Hell's Kitchen, NYC", "manhattan"], ["Kingston, Jamaica", "unknown"],
  ];
  for (const [text, zone] of cases) assert.equal(classifyText(text).zone, zone, text);
});

await test("classifyText: an airport typed with its code, or named after a terminal in a later part, is that airport, and look-alike streets, places and other codes are not", () => {
  const cases = [
    ["LaGuardia Airport (LGA)", "lga", "lga"], ["JFK Airport (JFK)", "jfk", "jfk"], ["Newark Liberty International Airport (EWR)", "ewr", "ewr"], ["Teterboro Airport (TEB)", "teb", "teb"],
    ["Terminal 4, JFK Airport, Queens, NY", "jfk", "jfk"], ["Terminal B, LaGuardia Airport, Queens, NY", "lga", "lga"], ["LaGuardia Airport (LGA), Queens, NY", "lga", "lga"],
    ["Terminal C, Newark Liberty International Airport, Newark, NJ", "ewr", "ewr"], ["Arrivals, JFK Airport Terminal 4, Queens", "jfk", "jfk-t4"],
    ["LaGuardia Airport (JFK)", "unknown", ""], ["New York (LGA)", "unknown", ""], ["Hilton, JFK, Queens", "queens", ""], ["LaGuardia Pl, New York, NY 10012", "manhattan", ""],
    ["LaGuardia Community College, Long Island City, NY", "queens", ""], ["JFK Blvd, Philadelphia, PA", "outside", ""], ["100 Main St, Teterboro, NJ 07608", "outside", ""], ["Newark, NJ", "outside", ""],
  ];
  for (const [text, zone, id] of cases) assert.deepEqual(classifyText(text), { zone, id }, text);
});

await test("classifyText reads a ZIP code typed before New York, NY, NYC or New York City at the end of the text, and a house number or an airport ZIP code there stays unknown", () => {
  const cases = [
    ["1535 Broadway, 10036 New York", "manhattan"], ["Empire State Building, 10118, NYC", "manhattan"], ["Times Square, 10036 New York, USA", "manhattan"], ["Flushing, 11354 New York", "queens"],
    ["277 Bedford Ave, 11211 NY", "brooklyn"], ["1 Richmond Terrace, 10301 New York City", "staten-island"], ["Yankee Stadium, 10451-2100, New York, NY", "bronx"], ["123 Main St, 10601, New York, NY", "unknown"], ["123 Main St, 10601 New York", "outside"],
    ["10036 Broadway, New York", "unknown"], ["TWA Hotel, 11430 New York", "unknown"], ["Terminal B, 11371 NYC", "unknown"],
  ];
  for (const [text, zone] of cases) assert.deepEqual(classifyText(text), { zone, id: "" }, text);
  assert.deepEqual(["1535 Broadway, 10036 New York", "Empire State Building, 10118, NYC"].map(areaText), [false, false]);
});

await test("areaText marks text that names only a borough, New York, a ZIP code or a state, and never a street address, a place, a neighborhood or a town", () => {
  for (const text of ["Manhattan", "Brooklyn 11201", "Brooklyn NY", "The Bronx", "Staten Island, NY", "New York, NY", "10001", "New York, NY 10001", "Queens, USA", "Manhattan, New York City, NY 10001, USA", "07030", "07030, NJ", "NJ 07094", "07094-1234", "New Jersey 07030"]) assert.equal(areaText(text), true, text);
  for (const text of ["Times Square, New York, NY", "Upper East Side, New York, NY", "Williamsburg, Brooklyn, NY", "350 5th Ave, New York, NY 10118", "The Plaza Hotel, New York, NY", "Bronx Zoo", "Staten Island Ferry", "Brooklyn Bridge Park, Brooklyn, NY", "Manhattan Ave, Brooklyn, NY", "JFK Airport, Queens, NY", "pick me up in 10001", "Hoboken, NJ", "Hoboken, NJ 07030", "Secaucus, NJ 07094", "Greenwich, CT 06830", "12 Washington St, Hoboken, NJ 07030"]) assert.equal(areaText(text), false, text);
});

await test("areaText also marks a county and a borough named with its designator, and never a place, a building or a road that carries the word county or borough", () => {
  for (const text of ["Bergen County, NJ", "Bergen County, NJ, USA", "Morris County, NJ 07960", "Fairfield County, CT", "Hudson County, NJ", "Westchester County, NY 10601", "St. Lawrence County, NY", "Queens County", "Bronx County", "Kings County, NY", "Borough of Manhattan", "Manhattan Borough", "Borough of Queens, NY"]) assert.equal(areaText(text), true, text);
  for (const text of ["Kings County Hospital, 451 Clarkson Ave, Brooklyn, NY 11203", "Bergen County Courthouse, 10 Main St, Hackensack, NJ 07601", "Galloping Hill Golf Course, Union County, NJ", "Orange County Choppers, Newburgh, NY", "County Line Rd, Westbury, NY 11590", "1 County Rd, Secaucus, NJ 07094", "Brooklyn Borough Hall", "Queens County Farm Museum, Floral Park, NY", "Union County College, Cranford, NJ", "Secaucus, NJ 07094", "Hoboken, NJ"]) assert.equal(areaText(text), false, text);
});

await test("classifyText: text that names a New York City ZIP code or New York, NY and also another state or a ZIP code outside the city is unknown, so it asks for the ZIP code or a pick, while an address outside the city with neither stays outside", () => {
  for (const text of ["350 5th Ave, New York, NY 10118, NJ", "350 5th Ave, New York, NY 10118, CT", "350 5th Ave, New York, NY, NJ 07030", "350 5th Ave, 07030, New York, NY", "1 Main St, New York, NY 10701", "350 5th Ave, New York, NY 10118 07030"]) assert.deepEqual(classifyText(text), { zone: "unknown", id: "" }, text);
  for (const text of ["New York Ave, Union City, NJ 07087", "100 Manhattan Ave, Union City, NJ", "10020 Kennedy Blvd, North Bergen, NJ 07047", "West New York, NJ 07093", "1 Main St, White Plains, NY 10601", "Yonkers, New York 10701", "Secaucus, NJ 07094", "Greenwich, CT 06830"]) assert.deepEqual(classifyText(text), { zone: "outside", id: "" }, text);
  assert.deepEqual(classifyText("350 5th Ave, New York, NY 10118"), { zone: "manhattan", id: "" });
});

await test("classifyText and textRegion read a New York City address typed with NY, NY or N.Y. for the city, or with Bklyn, as that borough, while a town outside the city in a city ZIP code stays outside", () => {
  const cases = [
    ["200 E 42nd St, NY, NY 10017", "manhattan"], ["350 5th Ave., New York, N.Y. 10118", "manhattan"], ["350 5th Ave, N.Y., N.Y. 10118", "manhattan"], ["100 Court St, Bklyn, NY 11201", "brooklyn"],
    ["100 Court St., Bklyn., N.Y. 11201", "brooklyn"], ["77 Bklyn Ave, Bklyn, NY 11225", "brooklyn"], ["100 Court St, Bklyn, NY", "brooklyn"], ["100 Court St, Bklyn", "brooklyn"],
  ];
  for (const [text, zone] of cases) assert.deepEqual(classifyText(text), { zone, id: "" }, text);
  for (const text of ["200 E 42nd St, NY, NY 10017", "350 5th Ave., New York, N.Y. 10118", "100 Court St, Bklyn, NY 11201"]) assert.equal(textRegion(text), NYC_TAX_AREA, text);
  for (const text of ["100 Main St, Yonkers, NY 10470", "12 Main St, Mount Vernon, NY 10466", "5 Main St, Valley Stream, NY 11422"]) assert.deepEqual([classifyText(text).zone, textRegion(text)], ["outside", ""], text);
  assert.equal(classifyText("1 Bklyn Ave, Brooklyn, NY 11225").zone, "brooklyn");
});

await test("routeText gives a typed New York City name its borough and NY, so Google routes it inside the city, and leaves an address with a ZIP code, NY, New York or NYC and every other zone as typed", () => {
  const cases = [
    ["Civic Center", "Civic Center, Manhattan, NY"], ["Manhattan Beach", "Manhattan Beach, Brooklyn, NY"], ["South Beach", "South Beach, Staten Island, NY"], ["Castle Hill", "Castle Hill, The Bronx, NY"],
    ["Union Square", "Union Square, Manhattan, NY"], ["Vermont St, Brooklyn", "Vermont St, Brooklyn, NY"], ["Yankee Stadium, Bronx", "Yankee Stadium, Bronx, NY"], ["Manhattan", "Manhattan, NY"],
    ["350 5th Ave, New York, NY 10118", "350 5th Ave, New York, NY 10118"], ["Times Square, New York", "Times Square, New York"], ["Upper East Side, NYC", "Upper East Side, NYC"],
    ["pick me up in 10001", "pick me up in 10001"], ["Hoboken, NJ", "Hoboken, NJ"], ["Secaucus, NJ 07094", "Secaucus, NJ 07094"],
  ];
  for (const [text, sent] of cases) assert.equal(routeText(text, classifyText(text).zone), sent, text);
  for (const zone of ["outside", "unknown", "jfk", "airport-other"]) assert.equal(routeText("Civic Center", zone), "Civic Center", zone);
  assert.equal(classifyText("Vermont St, Brooklyn").zone, "brooklyn", "the borough pattern keeps no state between calls");
});

await test(`zipBorough gives a borough for every MODZCTA ZIP (${MODZCTA_CITY_ZIPS.length}) and not New York City for the listed ZIPs`, () => {
  assert.ok(MODZCTA_CITY_ZIPS.length > 200);
  const boroughs = ["manhattan", "brooklyn", "queens", "bronx", "staten-island"];
  for (const zip of MODZCTA_CITY_ZIPS) assert.ok(boroughs.includes(zipBorough(zip)), zip);
  for (const zip of ["10550", "07030", "06830", "11550", "11001", "11003", "11040"]) assert.equal(zipBorough(zip), "outside", zip);
  for (const zip of ["11430", "11371", "1001", "100011", "", "abcde", undefined]) assert.equal(zipBorough(zip), "", String(zip));
  assert.deepEqual(["10118", "10301", "10451", "11211", "11101", "11004", "11005", "11691"].map(zipBorough), ["manhattan", "staten-island", "bronx", "brooklyn", "queens", "queens", "queens", "queens"]);
});

await test("NEIGHBORHOODS holds normalized names, no denylisted or multi-borough name, and borough zones only", () => {
  const names = Object.keys(NEIGHBORHOODS);
  assert.ok(names.length > 200);
  assert.ok(Object.isFrozen(NEIGHBORHOODS));
  for (const name of names) assert.equal(norm(name), name);
  for (const name of DENYLIST) assert.ok(!(name in NEIGHBORHOODS), name);
  for (const zone of Object.values(NEIGHBORHOODS)) assert.ok(["manhattan", "brooklyn", "queens", "bronx", "staten-island"].includes(zone), zone);
  assert.deepEqual([NEIGHBORHOODS.astoria, NEIGHBORHOODS.soho, NEIGHBORHOODS["bedford stuyvesant"], NEIGHBORHOODS["co op city"], NEIGHBORHOODS["st george"]], ["queens", "manhattan", "brooklyn", "bronx", "staten-island"]);
});

await test("ZONES, AIRPORT_ZONES and AREA_LABELS", () => {
  assert.deepEqual(ZONES, ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk", "lga", "ewr", "teb", "hpn", "airport-other", "outside", "abroad", "unknown"]);
  assert.deepEqual(AIRPORT_ZONES, ["jfk", "lga", "ewr", "teb", "hpn", "airport-other"]);
  assert.deepEqual(AREA_LABELS, { ...PLACES, "airport-other": "Other airport", abroad: "Outside the United States", unknown: "ZIP code needed" });
  assert.deepEqual(ZONES.map((zone) => AREA_LABELS[zone]), ["Manhattan", "Brooklyn", "Queens", "The Bronx", "Staten Island", "JFK", "LaGuardia (LGA)", "Newark Liberty (EWR)", "Teterboro (TEB)", "Westchester (HPN)", "Other airport", "Outside New York City", "Outside the United States", "ZIP code needed"]);
});

await test("classifyPlace on synthetic Place Details objects", () => {
  const cases = [
    [details({ state: "NY", county: "Kings County", sub: "Brooklyn", zip: "11211", address: "277 Bedford Ave, Brooklyn, NY 11211, USA" }), "277 Bedford Avenue, Brooklyn, NY, USA", "brooklyn"],
    [details({ state: "NY", county: "Queens County", sub: "Queens", zip: "11430", types: ["airport"], address: "JFK Terminal 4, Jamaica, NY 11430, USA" }), "JFK Terminal 4, Queens, NY, USA", "jfk"],
    [details({ state: "NY", county: "Queens County", zip: "11371", types: ["airport", "international_airport"], address: "LaGuardia Airport, Queens, NY 11371, USA" }), "LaGuardia Airport", "lga"],
    [details({ state: "NJ", county: "Essex County", zip: "07114", types: ["international_airport", "airport"], address: "3 Brewster Rd, Newark, NJ 07114, USA" }), "Newark Liberty International Airport, Newark, NJ, USA", "ewr"],
    [details({ state: "NJ", county: "Bergen County", zip: "07608", types: ["point_of_interest"], address: "200 Fred Wehran Dr, Teterboro, NJ 07608, USA" }), "Signature Aviation, Fred Wehran Drive, Teterboro, NJ, USA", "teb"],
    [details({ state: "NY", county: "Westchester County", zip: "10604", types: ["airport"], address: "240 Airport Rd, White Plains, NY 10604, USA" }), "Westchester County Airport", "hpn"],
    [details({ state: "NY", county: "Westchester County", types: ["airport"], address: "Westchester County Airport, NY, USA" }), "Westchester County Airport", "airport-other"],
    [details({ state: "NY", county: "Westchester County", zip: "10604", types: ["establishment"], address: "11 New King St, White Plains, NY 10604, USA" }), "11 New King St", "outside"],
    [details({ state: "NJ", county: "Hudson County", zip: "07030", types: ["locality", "political"], address: "Hoboken, NJ 07030, USA" }), "Hoboken, NJ, USA", "outside"],
    [details({ state: "NY", county: "Nassau County", zip: "11001", types: ["locality", "political"], address: "Floral Park, NY 11001, USA" }), "Floral Park, NY, USA", "outside"],
    [details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10010", types: ["lodging"] }), "The New York EDITION", "manhattan"],
    [details({ state: "NY", county: "Richmond County", zip: "10301" }), "1 Bay St", "staten-island"],
    [details({ state: "NY", county: "Bronx County", zip: "10451" }), "1 E 161st St", "bronx"],
    [details({ state: "NY", sub: "Queens", zip: "11101" }), "Long Island City", "queens"],
    [details({ state: "NY", zip: "11201" }), "Brooklyn Heights", "brooklyn"],
    [details({ state: "NJ", zip: "07608", types: ["point_of_interest"] }), "Some office, Teterboro, NJ", "outside"],
    [details({ state: "NJ", zip: "07114", types: ["airport"], address: "Somewhere, NJ 07114" }), "Cargo airport", "airport-other"],
    [details({ state: "NJ", county: "Essex County", zip: "07114", types: ["premise"], address: "Terminal B, Newark, NJ 07114, USA" }), "Terminal B, Brewster Road, Newark, NJ", "ewr"],
    [details({ state: "NJ", county: "Essex County", zip: "07114", types: ["lodging"], address: "1 Hotel Rd, Newark, NJ 07114, USA" }), "Newark Liberty International Airport Marriott, Hotel Road, Newark, NJ", "ewr"],
    [details({ state: "NJ", county: "Bergen County", zip: "07608", types: ["point_of_interest"], address: "111 Fred Wehran Dr, Teterboro, NJ 07608, USA" }), "Flexjet Teterboro Private Terminal, Fred Wehran Drive, Teterboro, NJ", "teb"],
    [details({ state: "NJ", county: "Bergen County", zip: "07608", types: ["street_address"], address: "485 Industrial Ave, Teterboro, NJ 07608, USA" }), "485 Industrial Ave, Teterboro, NJ", "teb"],
    [details({ state: "NJ", county: "Bergen County", zip: "07608", types: ["shopping_mall"], address: "1 Teterboro Landing Dr, Teterboro, NJ 07608, USA" }), "Teterboro Landing, Industrial Avenue, Teterboro, NJ", "outside"],
    [details({ state: "NJ", county: "Essex County", zip: "07114", types: ["premise", "geocode"], address: "Terminal C, Newark, NJ 07114, USA" }), "Terminal C, Newark Liberty International Airport (EWR), Brewster Road, Newark, NJ", "ewr"],
    [details({ state: "NY", types: ["locality", "political"] }), "New York, NY", "manhattan"],
    [details({ state: "NY", types: ["locality", "political"] }), "New York City, NY", "manhattan"],
    [details({ state: "NY", types: ["locality", "political"] }), "New York, NY, USA", "manhattan"],
    [details({ state: "NY", types: ["administrative_area_level_1", "political"] }), "New York, USA", "outside"],
    [details({ state: "NY", county: "Westchester County", types: ["locality", "political"] }), "Yonkers, NY", "outside"],
    [details({ state: "NY", types: ["locality", "political"] }), "New York Mills, NY", "outside"],
    [details({ state: "NJ", types: ["locality", "political"] }), "New York, NY", "outside"],
    [details({ state: "NJ", county: "Essex County", zip: "07114", types: ["premise"], address: "123 Frelinghuysen Ave, Newark, NJ 07114, USA" }), "123 Frelinghuysen Avenue, Newark, NJ, USA", "outside"],
    [{}, "", "outside"],
    [null, "", "outside"],
  ];
  for (const [place, label, zone] of cases) assert.equal(classifyPlace(place, label), zone, label);
});

await test("classifyPlace reads the country of Place Details: a place in Ontario or Quebec is outside New York City, or another airport when Google calls it an airport, a place elsewhere in Canada, in Mexico or another country is abroad before any airport, state or ZIP code rule, a place in the United States or a US territory keeps its zone, and details with no country keep the rules of today", () => {
  const cases = [
    [details({ state: "ON", zip: "M5V 3L9", country: "CA", types: ["tourist_attraction", "point_of_interest"], address: "290 Bremner Blvd, Toronto, ON M5V 3L9, Canada" }), "CN Tower, Bremner Boulevard, Toronto, ON, Canada", "outside"],
    [details({ state: "ON", zip: "L5P 1B2", country: "CA", types: ["airport", "international_airport"], address: "6301 Silver Dart Dr, Mississauga, ON L5P 1B2, Canada" }), "Toronto Pearson International Airport", "airport-other"],
    [details({ state: "ON", country: "CA", types: ["locality", "political"] }), "Niagara Falls, ON, Canada", "outside"],
    [details({ state: "QC", zip: "H3B 2B6", country: "CA", types: ["point_of_interest", "establishment"], address: "1 Place Ville Marie, Montréal, QC H3B 2B6, Canada" }), "Place Ville Marie, Montreal, QC, Canada", "outside"],
    [details({ state: "BC", zip: "V6C 3T4", country: "CA", types: ["point_of_interest"], address: "999 Canada Pl, Vancouver, BC V6C 3T4, Canada" }), "Canada Place, Vancouver, BC, Canada", "abroad"],
    [details({ state: "NB", country: "CA", types: ["locality", "political"] }), "Saint John, NB, Canada", "abroad"],
    [details({ zip: "M5V 3L9", country: "CA", types: ["point_of_interest"] }), "CN Tower", "abroad"],
    [details({ state: "BC", zip: "22000", country: "MX", types: ["locality", "political"] }), "Tijuana, Baja California, Mexico", "abroad"],
    [details({ state: "NY", county: "Queens County", zip: "11430", country: "CA", types: ["airport"] }), "JFK Terminal 4, Queens, NY, USA", "abroad"],
    [details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10010", country: "GB", types: ["lodging"] }), "The New York EDITION", "abroad"],
    [details({ state: "NY", county: "Kings County", sub: "Brooklyn", zip: "11211", country: "US", address: "277 Bedford Ave, Brooklyn, NY 11211, USA" }), "277 Bedford Avenue, Brooklyn, NY, USA", "brooklyn"],
    [details({ state: "NY", county: "Queens County", zip: "11430", country: "US", types: ["airport"], address: "JFK Terminal 4, Jamaica, NY 11430, USA" }), "JFK Terminal 4, Queens, NY, USA", "jfk"],
    [details({ state: "NY", county: "Niagara County", zip: "14303", country: "US", types: ["park", "point_of_interest"] }), "Niagara Falls State Park, Niagara Falls, NY, USA", "outside"],
    [details({ state: "PA", county: "Philadelphia County", zip: "19102", country: "US" }), "1500 Market St, Philadelphia, PA, USA", "outside"],
    [details({ state: "CA", county: "San Bernardino County", zip: "91761", country: "US", types: ["locality", "political"] }), "Ontario, CA, USA", "outside"],
    [details({ zip: "00901", country: "PR", types: ["locality", "political"] }), "San Juan, Puerto Rico", "outside"],
    [details({ state: "NJ", county: "Hudson County", zip: "07030", types: ["locality", "political"] }), "Hoboken, NJ, USA", "outside"],
  ];
  for (const [place, label, zone] of cases) assert.equal(classifyPlace(place, label), zone, label);
  const canada = details({ state: "ON", zip: "M5V 3L9", country: "CA" });
  canada.addressComponents.reverse();
  assert.equal(classifyPlace(canada, "x"), "outside");
  const west = details({ state: "BC", zip: "V6C 3T4", country: "CA" });
  west.addressComponents.reverse();
  assert.equal(classifyPlace(west, "x"), "abroad");
});

await test("classifyText reads Canada and Mexico from clear signs: Ontario or Quebec by its code or name after a comma, with or without dots or a postal code of that province, or a postal code of that province before Canada or the country code CA, is outside New York City with that province as its region, while a postal code alone, another province, a postal code of another province, Canada with no province, Mexico or a US country code after the province stays abroad, look-alike places in the United States keep their zones and other text stays unknown", () => {
  const road = [
    ["Toronto, ON", "ON"], ["Toronto, ON M5V 3L9", "ON"], ["Toronto ON M5V 3L9", "ON"], ["290 Bremner Blvd, Toronto, ON M5V 3L9, Canada", "ON"], ["Niagara Falls, Ontario", "ON"], ["Niagara Falls, ON L2E 6T2", "ON"],
    ["Montréal, QC H3B 4W8", "QC"], ["Quebec City, Quebec", "QC"], ["Québec, Québec", "QC"],
    ["1 Place Ville Marie, Montreal, QC H3B 2B6, CA", "QC"], ["Montreal, QC, CA", "QC"], ["Toronto, ON M5V 3L9, CA", "ON"], ["Niagara Falls, ON, CA", "ON"], ["Montreal QC H3B 2B6 CA", "QC"], ["H3B 2B6, CA", "QC"],
    ["Toronto, Ontario M5V 3L9, CA", "ON"], ["Montreal, Quebec, CA", "QC"], ["K1A 0A9, Canada", "ON"], ["Ottawa, ON K1A 0A9, Canada", "ON"],
  ];
  for (const [text, region] of road) {
    assert.deepEqual(classifyText(text), { zone: "outside", id: "" }, text);
    assert.equal(textRegion(text), region, text);
    assert.equal(textProvince(text), region, text);
  }
  assert.deepEqual(classifyText("Toronto Pearson International Airport, Mississauga, ON L5P 1B2"), { zone: "airport-other", id: "" });
  assert.deepEqual(classifyText("Hilton Toronto Airport Hotel, Mississauga, ON L4V 1N1"), { zone: "outside", id: "" });
  const abroad = [
    "M5V 3L9", "m5v3l9", "Vancouver, B.C.", "Vancouver, BC V6B 1A1", "Halifax, N.S.", "Calgary, Alberta", "St. John's, Newfoundland and Labrador",
    "Charlottetown, Prince Edward Island", "Ottawa, Canada", "Mexico City, Mexico", "Cancún, Quintana Roo, México", "Toronto, ON, USA", "Toronto, ON, US", "Toronto, ON H3B 2B6", "Montreal, QC M5V 3L9, CA",
    "Vancouver, BC, CA", "Calgary, Alberta T2P 1J9, CA", "Halifax, N.S., CA", "Tijuana, B.C. 22000", "Monterrey, N.L. 64000", "Toronto, ON 14303",
  ];
  for (const text of abroad) {
    assert.deepEqual(classifyText(text), { zone: "abroad", id: "" }, text);
    assert.ok(!["ON", "QC"].includes(textRegion(text)), text);
  }
  const home = [
    ["Santa Fe, New Mexico", "outside"], ["Mexico, NY 13114", "outside"], ["Mexico, ME", "outside"], ["Ontario, CA 91761", "outside"], ["123 Main St, Ontario, CA", "outside"],
    ["Toronto, OH 43964", "outside"], ["Canada, KY", "outside"], ["La Canada, CA 91011", "outside"], ["London, KY", "outside"], ["Windsor, CT", "outside"],
    ["806 6th Street, Secaucus, NJ", "outside"], ["Niagara Falls, NY 14303", "outside"], ["1500 Market St, Philadelphia, PA 19102", "outside"], ["1 Beacon St, Boston, MA 02108", "outside"],
    ["Richmond Hill, NY 11418", "queens"], ["350 5th Ave, New York, NY 10118", "manhattan"], ["JFK Airport, Queens, NY 11430", "jfk"],
    ["Niagara Falls, NY", "unknown"], ["Toronto", "unknown"], ["La Canada", "unknown"], ["London, UK", "unknown"], ["Kingston, Jamaica", "unknown"],
    ["Ontario, CA", "outside"], ["1 Civic Center Dr, Ontario, CA 91764", "outside"], ["Ontario, CA, USA", "outside"], ["Ontario, OR 97914", "outside"], ["Toronto, Ontario, CA", "outside"], ["Vancouver, WA 98660", "outside"],
    ["Yukon, OK 73099", "outside"], ["123 Main St, Yukon 73099", "outside"], ["New Brunswick, NJ 08901", "outside"], ["College Ave, New Brunswick 08901", "outside"], ["Tijuana, B.C., MX", "unknown"],
  ];
  for (const [text, zone] of home) assert.equal(classifyText(text).zone, zone, text);
});

await test("classifyPlace looks components up by type, never by position", () => {
  const place = details({ state: "NY", county: "Kings County", zip: "11211" });
  place.addressComponents.reverse();
  assert.equal(classifyPlace(place, "x"), "brooklyn");
});

await test("tickets: a round trip gives the id and zone back, the label hash is the first 16 base64url characters of sha256(norm(label))", () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const label = "The New York EDITION, Madison Avenue, New York, NY, USA";
  assert.equal(labelHash(label), createHash("sha256").update(norm(label)).digest("base64url").slice(0, 16));
  const ticket = signTicket("ChIJabc123", "manhattan", label, NOW);
  assert.match(ticket, TICKET);
  assert.ok(!ticket.includes(SERVER_KEY));
  const [, payload, mac] = ticket.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(payload, "base64url").toString()), { v: 1, id: "ChIJabc123", z: "manhattan", h: labelHash(label), t: NOW / 1000 });
  const key = createHmac("sha256", SERVER_KEY).update("nlr place ticket v1").digest();
  assert.equal(mac, createHmac("sha256", key).update(`v1.${payload}`).digest("base64url"));
  assert.deepEqual(verifyTicket(ticket, label, NOW + 1000), { id: "ChIJabc123", zone: "manhattan", expired: false });
  assert.deepEqual(verifyTicket(ticket, "  the new york edition madison avenue new york ny usa ", NOW), { id: "ChIJabc123", zone: "manhattan", expired: false });
  assert.deepEqual(verifyTicket(ticket, null, NOW), { id: "ChIJabc123", zone: "manhattan", expired: false });
});

await test("tickets: a tampered payload or mac, another label, a wrong key and a bad shape are refused, an old one is expired", () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const label = "277 Bedford Avenue, Brooklyn, NY, USA";
  const ticket = signTicket("ChIJbedford", "brooklyn", label, NOW);
  const [, payload, mac] = ticket.split(".");
  const forged = Buffer.from(JSON.stringify({ v: 1, id: "ChIJbedford", z: "jfk", h: labelHash(label), t: NOW / 1000 })).toString("base64url");
  assert.equal(verifyTicket(`v1.${forged}.${mac}`, label, NOW), null);
  assert.equal(verifyTicket(`v1.${payload}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`, label, NOW), null);
  assert.equal(verifyTicket(ticket, "Hoboken, NJ, USA", NOW), null);
  assert.equal(verifyTicket(`v2.${payload}.${mac}`, label, NOW), null);
  assert.equal(verifyTicket("", label, NOW), null);
  assert.equal(verifyTicket(12, label, NOW), null);
  assert.deepEqual(verifyTicket(ticket, label, NOW + TICKET_TTL * 1000), { id: "ChIJbedford", zone: "brooklyn", expired: false });
  assert.deepEqual(verifyTicket(ticket, label, NOW + (TICKET_TTL + 1) * 1000), { id: "ChIJbedford", zone: "brooklyn", expired: true });
  process.env.GOOGLE_MAPS_SERVER_KEY = "another-server-key";
  assert.equal(verifyTicket(ticket, label, NOW), null);
});

await test("tickets: no key means none are issued or accepted, PLACE_TICKET_SECRET of 32 characters wins, the mock key only outside production", () => {
  assert.equal(ticketKey(), null);
  assert.equal(signTicket("ChIJx", "queens", "x", NOW), "");
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const ticket = signTicket("ChIJx", "queens", "x", NOW);
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  assert.equal(verifyTicket(ticket, "x", NOW), null);
  process.env.PLACE_TICKET_SECRET = "short-secret";
  assert.equal(ticketKey(), null);
  process.env.PLACE_TICKET_SECRET = "s".repeat(32);
  assert.deepEqual(ticketKey(), Buffer.from("s".repeat(32)));
  const own = signTicket("ChIJx", "queens", "x", NOW);
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  assert.deepEqual(verifyTicket(own, "x", NOW), { id: "ChIJx", zone: "queens", expired: false });
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.GOOGLE_MOCK = "true";
  assert.deepEqual(ticketKey(), createHmac("sha256", "nlr-mock-ticket").update("nlr place ticket v1").digest());
  process.env.VERCEL_ENV = "production";
  assert.equal(ticketKey(), null);
});

const AUTOCOMPLETE = {
  suggestions: [
    {
      placePrediction: {
        placeId: "ChIJedition",
        text: { text: "The New York EDITION, Madison Avenue, New York, NY, USA" },
        structuredFormat: { mainText: { text: "The New York EDITION", matches: [{ startOffset: 13, endOffset: 20 }] }, secondaryText: { text: "Madison Avenue, New York, NY, USA" } },
        types: ["lodging", "point_of_interest", "establishment", "hotel"],
      },
    },
    { queryPrediction: { text: { text: "edition hotels" } } },
    { placePrediction: { placeId: "ChIJtimes", structuredFormat: { mainText: { text: "EDITION Times Square", matches: [{ endOffset: 7 }] } }, types: ["lodging"] } },
    { placePrediction: { placeId: "ChIJplain", text: { text: "Edison, NJ, USA" } } },
    { placePrediction: { placeId: "ChIJ4", structuredFormat: { mainText: { text: "Four" } } } },
    { placePrediction: { placeId: "ChIJ5", structuredFormat: { mainText: { text: "Five" } } } },
    { placePrediction: { placeId: "ChIJ6", structuredFormat: { mainText: { text: "Six" } } } },
  ],
};

await test("suggest with a key: the exact request, field mask and body, the key only in the header, at most 5 items in Google's order", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  reply = answer(200, AUTOCOMPLETE);
  const res = await call(suggest("edition"));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls;
  assert.equal(url, "https://places.googleapis.com/v1/places:autocomplete");
  assert.equal(init.method, "POST");
  assert.deepEqual(init.headers, {
    "Content-Type": "application/json",
    "X-Goog-Api-Key": SERVER_KEY,
    "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types",
  });
  assert.deepEqual(JSON.parse(init.body), {
    input: "edition",
    sessionToken: SESSION,
    includedRegionCodes: ["us", "ca"],
    languageCode: "en",
    regionCode: "us",
    locationBias: { circle: { center: { latitude: 40.758, longitude: -73.9855 }, radius: 50000 } },
  });
  assert.ok(init.signal instanceof AbortSignal);
  assert.ok(!url.includes(SERVER_KEY) && !init.body.includes(SERVER_KEY));
  assert.deepEqual(res.body, {
    kind: "ok",
    google: true,
    items: proofed([
      { id: "ChIJedition", main: "The New York EDITION", mainMatches: [[13, 20]], secondary: "Madison Avenue, New York, NY, USA", types: ["lodging", "point_of_interest", "establishment", "hotel"] },
      { id: "ChIJtimes", main: "EDITION Times Square", mainMatches: [[0, 7]], secondary: "", types: ["lodging"] },
      { id: "ChIJplain", main: "Edison, NJ, USA", mainMatches: [], secondary: "", types: [] },
      { id: "ChIJ4", main: "Four", mainMatches: [], secondary: "", types: [] },
      { id: "ChIJ5", main: "Five", mainMatches: [], secondary: "", types: [] },
    ]),
    typed: { zone: "unknown", area: "ZIP code needed", ask: true },
  });
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
  assert.ok(![...res.headers.keys()].some((name) => name.startsWith("access-control")));
});

const row = (placeId, main, secondary, types = ["street_address"]) => ({ placePrediction: { placeId, structuredFormat: { mainText: { text: main, matches: [{ endOffset: 3 }] }, secondaryText: { text: secondary } }, types } });
await test("suggest drops a row whose address is an earlier row's once case, punctuation, the country and the street words are the same, and keeps the first one in Google's order with its own id, proof and match, while another unit, house number, city or state is a row of its own", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const ask = async (input, rows) => {
    reply = answer(200, { suggestions: rows });
    return (await call(suggest(input))).body.items;
  };
  const twice = await ask("350 5th Ave", [row("ChIJbk", "350 5th Avenue", "Brooklyn, NY, USA"), row("ChIJny1", "350 5th Avenue", "New York, NY, USA", ["premise"]), row("ChIJny2", "350 5th Ave", "New York, NY, USA"), row("ChIJpel", "350 5th Avenue", "Pelham, NY, USA"), row("ChIJnj", "350 5th Avenue", "Newark, NJ, USA")]);
  assert.deepEqual(twice.map((item) => [item.id, item.main, item.secondary]), [["ChIJbk", "350 5th Avenue", "Brooklyn, NY, USA"], ["ChIJny1", "350 5th Avenue", "New York, NY, USA"], ["ChIJpel", "350 5th Avenue", "Pelham, NY, USA"], ["ChIJnj", "350 5th Avenue", "Newark, NJ, USA"]]);
  assert.deepEqual(twice, proofed(twice.map(({ proof, ...item }) => item)), "each row that stays carries the proof of its own id and words");
  assert.deepEqual(twice.map((item) => Boolean(item.match)), [true, false, false, false], "the match stays on the first row");
  const same = [["12 Main St", "Fort Lee, NJ, USA", "12 MAIN STREET", "Fort Lee NJ"], ["1 W. 57th St.", "New York, NY, USA", "1 West 57th Street", "New York, NY"], ["9 Ocean Pkwy", "Brooklyn, NY", "9 Ocean Parkway", "Brooklyn, NY, USA"], ["20 Hudson Blvd E", "Weehawken, NJ", "20 Hudson Boulevard East", "Weehawken, NJ"], ["5 Sutton Pl", "New York, NY", "5 Sutton Place", "New York, NY"], ["3 Shore Rd", "Bronx, NY", "3 Shore Road", "Bronx, NY"], ["7 Oak Dr", "Alpine, NJ", "7 Oak Drive", "Alpine, NJ"], ["8 Elm Ln", "Rye, NY", "8 Elm Lane", "Rye, NY"], ["2 Tudor City Ct", "New York, NY", "2 Tudor City Court", "New York, NY"], ["St. Regis New York", "New York, NY", "St Regis New York", "New York, NY"]];
  for (const [main, secondary, other, next] of same) for (const pair of [[main, secondary, other, next], [other, next, main, secondary]]) {
    const items = await ask("zzz", [row("ChIJone", pair[0], pair[1]), row("ChIJtwo", pair[2], pair[3])]);
    assert.deepEqual(items.map((item) => [item.id, item.main]), [["ChIJone", pair[0]]], pair.join(" | "));
  }
  const apart = [["350 5th Ave #5", "New York, NY", "350 5th Ave", "New York, NY"], ["350 5th Ave Apt 5", "New York, NY", "350 5th Ave Apt 6", "New York, NY"], ["10-50 Jackson Ave", "Queens, NY", "1050 Jackson Ave", "Queens, NY"], ["350 5th Ave", "New York, NY", "350 5th St", "New York, NY"], ["350 5th Ave", "Brooklyn, NY", "350 5th Ave", "New York, NY"], ["1 Main St", "Springfield, NJ", "1 Main St", "Springfield, NY"], ["1 E 57th St", "New York, NY", "1 W 57th St", "New York, NY"], ["東京", "New York, NY", "大阪", "New York, NY"]];
  for (const [main, secondary, other, next] of apart) assert.deepEqual((await ask("zzz", [row("ChIJone", main, secondary), row("ChIJtwo", other, next)])).map((item) => item.id), ["ChIJone", "ChIJtwo"], `${main} | ${other}`);
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  process.env.GOOGLE_MOCK = "true";
  assert.deepEqual((await call(suggest("twin rows"))).body.items.map((item) => [item.id, item.main, item.secondary]), [["mock-twin-bk", "350 5th Avenue", "Brooklyn, NY, USA"], ["mock-twin-ny", "350 5th Avenue", "New York, NY, USA"]], "the mock's twin row goes too");
});

await test("suggest without a key answers google false with the typed area and never calls fetch", async () => {
  const res = await call(suggest("350 5th Ave, 10118"));
  assert.deepEqual(res.body, { kind: "ok", google: false, items: [], typed: { zone: "manhattan", area: "Manhattan" } });
  assert.equal(calls.length, 0);
  assert.deepEqual((await call(suggest("350 5th Ave"))).body.typed, { zone: "unknown", area: "ZIP code needed" });
  assert.deepEqual((await call(suggest("Hoboken, NJ"))).body.typed, { zone: "outside", area: "Outside New York City" });
  assert.deepEqual((await call(suggest("HPN"))).body.typed, { zone: "hpn", area: "Westchester (HPN)" });
  assert.deepEqual((await call(suggest("Toronto, ON M5V 3L9"))).body.typed, { zone: "outside", area: "Outside New York City" });
  assert.deepEqual((await call(suggest("Vancouver, BC V6B 1A1"))).body.typed, { zone: "abroad", area: "Outside the United States" });
  assert.deepEqual((await call(suggest("Niagara Falls, NY 14303"))).body.typed, { zone: "outside", area: "Outside New York City" });
});

await test("suggest: an address typed in the JFK or LaGuardia ZIP code without the airport's name answers its typed area as an airport ZIP code with the text of the airport ZIP code request as its hint, and no other typed answer has a hint but Canadian text that names a province with no comma", async () => {
  for (const text of ["TWA Hotel, One Idlewild Dr, Jamaica, NY 11430", "Terminal B, East Elmhurst, NY 11371", "TWA Hotel, 11430 New York"]) assert.deepEqual((await call(suggest(text))).body.typed, { zone: "unknown", area: LABELS.airportZip, hint: REASONS["airport-zip"].text }, text);
  assert.equal(LABELS.airportZip, "Airport ZIP code");
  assert.deepEqual((await call(suggest("TWA Hotel at JFK, Jamaica, NY 11430"))).body.typed, { zone: "jfk", area: AREA_LABELS.jfk });
  assert.deepEqual((await call(suggest("3 Brewster Rd, Newark, NJ 07114"))).body.typed, { zone: "outside", area: "Outside New York City" });
  assert.deepEqual((await call(suggest("The Plaza Hotel"))).body.typed, { zone: "unknown", area: "ZIP code needed" });
  assert.equal(calls.length, 0);
});

await test("suggest: Canada typed with no province answers Province needed, a province with no comma has no ZIP code label and the province hint, and a priced Canadian or US place keeps its own area", async () => {
  assert.equal(LABELS.province, "Province needed");
  assert.deepEqual(REASONS["canada-province"], { group: "price", text: "Add the province after a comma to see the price, like this: Toronto, ON.", google: "Add the province after a comma, like Toronto, ON, or pick the place from the list, to see the price." });
  for (const text of ["Toronto, Canada", "Ottawa, Canada", "CN Tower, Toronto, Canada"]) assert.deepEqual((await call(suggest(text))).body.typed, { zone: "abroad", area: LABELS.province }, text);
  for (const text of ["Toronto ON", "Montreal Quebec", "Ottawa Ontario"]) assert.deepEqual((await call(suggest(text))).body.typed, { zone: "unknown", area: "", hint: REASONS["canada-province"].google }, text);
  assert.deepEqual((await call(suggest("Vancouver, BC, Canada"))).body.typed, { zone: "abroad", area: "Outside the United States" });
  assert.deepEqual((await call(suggest("Mexico City, Mexico"))).body.typed, { zone: "abroad", area: "Outside the United States" });
  assert.deepEqual((await call(suggest("Toronto, ON, Canada"))).body.typed, { zone: "outside", area: "Outside New York City" });
  assert.deepEqual((await call(suggest("10 Main St, Springfield"))).body.typed, { zone: "unknown", area: "ZIP code needed" });
  assert.equal(calls.length, 0);
});

await test("suggest: a Google error or timeout answers kind error with google true and the typed area, logs only the code", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  logs.length = 0;
  reply = answer(429, { error: { message: `quota for ${SERVER_KEY}` } });
  assert.deepEqual((await call(suggest("edition"))).body, { kind: "error", google: true, items: [], typed: { zone: "unknown", area: "ZIP code needed", ask: true } });
  reply = () => {
    throw new Error("timeout");
  };
  assert.equal((await call(suggest("edition"))).body.kind, "error");
  assert.deepEqual(logs, ["places-suggest 429", "places-suggest 0"]);
});

await test("bad requests: a wrong action, input, session, id or label answers 400 bad, without a call", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const cases = [
    { action: "other", input: "edition", session: SESSION },
    suggest("ed"),
    suggest("x".repeat(201)),
    suggest(12),
    suggest("edition", { session: SESSION.toUpperCase() }),
    suggest("edition", { session: "3f2b8c1e-4a5d-3e6f-9a7b-1c2d3e4f5a6b" }),
    suggest("edition", { session: "" }),
    pick("abc", "The label"),
    pick("ChIJ space", "The label"),
    pick("ChIJedition", ""),
    pick("ChIJedition", "x".repeat(201)),
    pick("ChIJedition", "The label", { session: "nope" }),
  ];
  for (const body of cases) assert.deepEqual(await call(body).then((res) => [res.status, res.body]), [400, { kind: "error", code: "bad" }], JSON.stringify(body).slice(0, 80));
  for (const raw of ["[]", "null", "\"text\"", "{bad json"]) assert.deepEqual(await call(null, { raw }).then((res) => [res.status, res.body]), [400, { kind: "error", code: "bad" }], raw);
  assert.equal(calls.length, 0);
});

await test("a cross-site request is 403, another type 415, a large body 413, and only POST is exported", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  assert.deepEqual(await call(suggest("edition"), { site: "cross-site" }).then((res) => [res.status, res.body]), [403, { kind: "error", code: "origin" }]);
  assert.deepEqual(await call(suggest("edition"), { site: "same-site" }).then((res) => [res.status, res.body]), [403, { kind: "error", code: "origin" }]);
  assert.deepEqual(await call(suggest("edition"), { origin: "https://evil.example" }).then((res) => [res.status, res.body]), [403, { kind: "error", code: "origin" }]);
  assert.deepEqual(await call(suggest("edition"), { type: "text/plain" }).then((res) => [res.status, res.body]), [415, { kind: "error", code: "type" }]);
  assert.deepEqual(await call(suggest("edition"), { type: "application/x-www-form-urlencoded" }).then((res) => [res.status, res.body]), [415, { kind: "error", code: "type" }]);
  assert.deepEqual(await call(suggest("edition"), { length: 1025 }).then((res) => [res.status, res.body]), [413, { kind: "error", code: "too-large" }]);
  assert.deepEqual(await call(null, { raw: JSON.stringify(suggest("edition", { pad: "x".repeat(1100) })) }).then((res) => [res.status, res.body]), [413, { kind: "error", code: "too-large" }]);
  assert.equal(calls.length, 0);
  const module = await import("../api/places.mjs");
  assert.deepEqual(Object.keys(module), ["POST"]);
});

await test("pick with a key: Place Details with the Essentials mask, the zone, area and airport flag, a ticket that verifies, and the map flag only with the browser key and signing secret", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  reply = answer(200, details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10010", types: ["lodging", "hotel"], address: "Madison Ave, New York, NY 10010, USA" }));
  const label = "The New York EDITION, Madison Avenue, New York, NY, USA";
  const res = await call(pick("ChIJedition", label));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://places.googleapis.com/v1/places/ChIJedition?sessionToken=${SESSION}&languageCode=en&regionCode=us`);
  assert.equal(calls[0].init.method, "GET");
  assert.deepEqual(calls[0].init.headers, { "X-Goog-Api-Key": SERVER_KEY, "X-Goog-FieldMask": "id,formattedAddress,shortFormattedAddress,addressComponents,types,location" });
  assert.deepEqual(Object.keys(res.body), ["kind", "zone", "area", "airport", "ticket", "map"]);
  assert.deepEqual([res.body.kind, res.body.zone, res.body.area, res.body.airport, res.body.map], ["ok", "manhattan", "Manhattan", false, false]);
  assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: "ChIJedition", zone: "manhattan", expired: false, zip: "10010" });
  assert.ok(!JSON.stringify(res.body).includes("Madison Ave, New York, NY 10010"));
  reply = answer(200, details({ state: "NY", county: "Queens County", zip: "11430", types: ["airport"], address: "JFK Terminal 4, Jamaica, NY 11430, USA" }));
  process.env.GOOGLE_MAPS_BROWSER_KEY = "test-browser-key";
  const airport = await call(pick("ChIJjfkt4", "JFK Terminal 4, Queens, NY, USA"));
  assert.deepEqual([airport.body.zone, airport.body.area, airport.body.airport, airport.body.map], ["jfk", "JFK", true, false]);
  process.env.GOOGLE_MAPS_SIGNING_SECRET = "dGVzdC1zZWNyZXQ=";
  assert.equal((await call(pick("ChIJjfkt4", "JFK Terminal 4, Queens, NY, USA"))).body.map, true);
  delete process.env.GOOGLE_MAPS_BROWSER_KEY;
  assert.equal((await call(pick("ChIJjfkt4", "JFK Terminal 4, Queens, NY, USA"))).body.map, false);
});

await test("pick: the New York City entry of Google has no county, borough or ZIP and still prices as Manhattan at the airport rates as a drop-off, the Business SUV's $185, its ticket marks it as an area that gets no distance price and is no exact pickup, and the New York State entry stays outside", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const city = { id: "ChIJOwg_06VPwokRYv534QaPC8g", formattedAddress: "New York, NY, USA", shortFormattedAddress: "New York", addressComponents: [component(["locality", "political"], "New York"), component(["administrative_area_level_1", "political"], "New York", "NY"), component(["country", "political"], "United States", "US")], types: ["locality", "political", "geocode"] };
  reply = answer(200, city);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 10 * 86400000));
  for (const label of ["New York, NY", "New York City, NY"]) {
    const res = await call(pick(city.id, label));
    assert.deepEqual([res.body.kind, res.body.zone, res.body.area, res.body.airport], ["ok", "manhattan", "Manhattan", false], label);
    assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: city.id, zone: "manhattan", expired: false, area: true });
    const fields = { trip_type: "one", from_text: label, from_ticket: res.body.ticket, to_text: "John F. Kennedy (JFK)", to_id: "jfk", date: day, time: "14:00", passengers: "1", class: "suv", action: "options" };
    const flat = AIRPORT_TOTALS.suv.jfk;
    const airport = await resolveTrip(readInput(fields), { now: Date.now() });
    assert.deepEqual([airport.from, checkTrip(airport, Date.now(), readSettings({ PAYMENTS_ENABLED: "true" })).reason, priceTrip(airport).total], ["manhattan", "pickup-address", flat], label);
    const back = await resolveTrip(readInput({ ...fields, from_text: "John F. Kennedy (JFK)", from_id: "jfk", from_ticket: "", to_text: label, to_ticket: res.body.ticket, to_id: "" }), { now: Date.now() });
    assert.deepEqual([back.to, checkTrip(back, Date.now(), readSettings({ PAYMENTS_ENABLED: "true" })), priceTrip(back).total], ["manhattan", { kind: "price", reason: "", hold: "" }, flat], label);
    const before = calls.length;
    const ride = await resolveTrip(readInput({ ...fields, to_text: "277 Bedford Ave, Brooklyn, NY 11211", to_id: "" }), { now: Date.now() });
    assert.deepEqual([checkTrip(ride, Date.now(), readSettings({ PAYMENTS_ENABLED: "true" })), calls.length], [{ kind: "quote", reason: "pickup-address", field: "" }, before], label);
    const drop = await resolveTrip(readInput({ ...fields, from_text: "277 Bedford Ave, Brooklyn, NY 11211", from_ticket: "", to_text: label, to_ticket: res.body.ticket, to_id: "" }), { now: Date.now() });
    assert.deepEqual([checkTrip(drop, Date.now(), readSettings({ PAYMENTS_ENABLED: "true" })), calls.length], [{ kind: "quote", reason: "street-address", field: "" }, before], label);
  }
  reply = answer(200, { ...city, id: "ChIJstate", formattedAddress: "New York, USA", addressComponents: city.addressComponents.slice(1), types: ["administrative_area_level_1", "political", "geocode"] });
  const state = await call(pick("ChIJstate", "New York, USA"));
  assert.deepEqual([state.body.zone, state.body.exact, verifyTicket(state.body.ticket, "New York, USA", Date.now()).area], ["outside", false, true]);
});

await test("pick marks a New York City borough, New York City, a ZIP code, a county or a state as a broad area (a: 1) and a city, a town, a neighborhood, a colloquial area or a street with no number anywhere as a town (a: 2), both no exact pickup, and never a street address, a premise, a hotel, an airport, an intersection or a place that is also a point of interest", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const cases = [
    [details({ state: "NY", county: "New York County", sub: "Manhattan", types: ["sublocality_level_1", "sublocality", "political"] }), "Manhattan, New York, NY", "manhattan", 1],
    [details({ state: "NY", county: "Kings County", sub: "Brooklyn", types: ["locality", "political"] }), "Brooklyn, NY", "brooklyn", 1],
    [details({ state: "NJ", county: "Hudson County", zip: "07030", types: ["locality", "political"] }), "Hoboken, NJ", "outside", 2],
    [details({ state: "NY", county: "Niagara County", types: ["locality", "political"] }), "Niagara Falls, NY", "outside", 2],
    [details({ state: "PA", county: "Philadelphia County", types: ["locality", "political"] }), "Philadelphia, PA", "outside", 2],
    [details({ state: "NY", sub: "Brooklyn", zip: "11201", types: ["postal_code"] }), "11201, Brooklyn Heights, NY", "brooklyn", 1],
    [details({ state: "NJ", zip: "07030", types: ["postal_code"] }), "Hoboken, NJ 07030", "outside", 1],
    [details({ state: "NJ", county: "Bergen County", types: ["administrative_area_level_2", "political"] }), "Bergen County, NJ", "outside", 1],
    [details({ state: "NJ", types: ["administrative_area_level_1", "political"] }), "New Jersey", "outside", 1],
    [details({ state: "NY", county: "Westchester County", types: ["administrative_area_level_3", "political"] }), "Greenburgh, NY", "outside", 1],
    [details({ state: "NY", country: "US", types: ["country", "political"] }), "United States", "outside", 1],
    [details({ state: "NY", county: "Kings County", sub: "Brooklyn", zip: "11211", types: ["street_address"] }), "277 Bedford Avenue, Brooklyn, NY", "brooklyn", 0],
    [details({ state: "NJ", county: "Hudson County", zip: "07094", types: ["premise"] }), "1 Meadowlands Pkwy, Secaucus, NJ", "outside", 0],
    [details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10010", types: ["lodging", "point_of_interest", "establishment"] }), "The New York EDITION, Madison Avenue, New York, NY", "manhattan", 0],
    [details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10010", types: ["lodging", "hotel"] }), "A hotel with no place type, New York, NY", "manhattan", 0],
    [details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10075", types: ["neighborhood", "political"] }), "Upper East Side, New York, NY", "manhattan", 2],
    [details({ state: "NY", county: "Queens County", sub: "Queens", types: ["sublocality_level_2", "sublocality", "political"] }), "Flushing, Queens, NY", "queens", 2],
    [details({ state: "NJ", county: "Bergen County", types: ["colloquial_area", "political"] }), "North Jersey, NJ", "outside", 2],
    [details({ state: "NY", county: "New York County", sub: "Manhattan", types: ["route"] }), "Broadway, New York, NY", "manhattan", 2],
    [details({ state: "NY", county: "Queens County", zip: "11430", types: ["airport", "point_of_interest", "establishment"] }), "JFK Terminal 4, Queens, NY", "jfk", 0],
    [details({ state: "NJ", county: "Hudson County", zip: "07030", types: ["locality", "political", "point_of_interest"] }), "Hoboken Terminal, Hoboken, NJ", "outside", 0],
    [details({ state: "NY", county: "New York County", types: ["intersection", "geocode"] }), "5th Ave & W 42nd St, New York, NY", "manhattan", 0],
  ];
  for (const [place, label, zone, level] of cases) {
    reply = answer(200, place);
    const res = await call(pick("ChIJarea", label));
    assert.deepEqual([res.body.kind, res.body.zone, res.body.exact], ["ok", zone, level ? false : undefined], label);
    const zip = (place.addressComponents.find((part) => part.types.includes("postal_code")) || {}).shortText;
    assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: "ChIJarea", zone, expired: false, ...(zone === "outside" && !level && { region: "NJ" }), ...(level === 1 && { area: true }), ...(level === 2 && { town: true }), ...(zip && { zip }) }, label);
    assert.equal(JSON.parse(Buffer.from(res.body.ticket.split(".")[1], "base64url").toString()).a, level || undefined, label);
    assert.equal(placeLevel(place.types, zone), level, label);
  }
});

await test("old tickets with a: 1 verify as before, a: 2 verifies as a town, any other mark is no mark, and a ticket of the longest ID with either mark fits the ticket pattern", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const label = "Hoboken, NJ, USA";
  const payload = (a) => Buffer.from(JSON.stringify({ v: 1, id: "ChIJold", z: "outside", h: labelHash(label), t: Math.floor(NOW / 1000), ...(a !== undefined && { a }) })).toString("base64url");
  const signed = (a) => `v1.${payload(a)}.${createHmac("sha256", ticketKey()).update(`v1.${payload(a)}`).digest("base64url")}`;
  assert.deepEqual(verifyTicket(signed(1), label, NOW), { id: "ChIJold", zone: "outside", expired: false, area: true });
  assert.deepEqual(verifyTicket(signed(2), label, NOW), { id: "ChIJold", zone: "outside", expired: false, town: true });
  for (const a of [undefined, 0, 3, true, "1"]) assert.deepEqual(verifyTicket(signed(a), label, NOW), { id: "ChIJold", zone: "outside", expired: false }, String(a));
  assert.equal(signTicket("ChIJold", "outside", label, NOW, true), signed(1));
  assert.equal(signTicket("ChIJold", "outside", label, NOW, 1), signed(1));
  assert.equal(signTicket("ChIJold", "outside", label, NOW, 2), signed(2));
  assert.equal(signTicket("ChIJold", "outside", label, NOW, false), signed());
  assert.equal(signTicket("ChIJold", "outside", label, NOW, 0), signed());
  const id = `Ei${"x".repeat(298)}`;
  for (const level of [1, 2]) assert.equal(signTicket(id, "staten-island", label, NOW, level).length, 553);
  const end = await resolveEnd("from", readInput({ trip_type: "one", from_text: label, from_ticket: signed(1) }), { now: NOW });
  assert.deepEqual(end, { text: label, zone: "outside", place: "ChIJold", id: "", region: "US", area: true });
  assert.deepEqual(await resolveEnd("from", readInput({ trip_type: "one", from_text: label, from_ticket: signed(2) }), { now: NOW }), { text: label, zone: "outside", place: "ChIJold", id: "", region: "US", town: true });
});

await test("suggest marks a place that is no exact spot with exact false, and the first suggestion with match true only when it clearly matches typed text that would get a request by itself: same start and the same place", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const prediction = (placeId, main, secondary, types) => ({ placePrediction: { placeId, structuredFormat: { mainText: { text: main }, secondaryText: { text: secondary } }, types } });
  const LIST = { suggestions: [prediction("ChIJphl", "Philadelphia", "PA, USA", ["locality", "political"]), prediction("ChIJphlair", "Philadelphia International Airport", "Philadelphia, PA, USA", ["airport", "point_of_interest", "establishment"]), prediction("ChIJzip", "19107", "Philadelphia, PA, USA", ["postal_code"]), prediction("ChIJues", "Upper East Side", "New York, NY, USA", ["neighborhood", "political"]), prediction("ChIJbway", "Broadway", "New York, NY, USA", ["route"])] };
  reply = answer(200, LIST);
  const res = await call(suggest("philadelphia"));
  assert.deepEqual(res.body.items.map((item) => [item.id, item.exact, item.match]), [["ChIJphl", false, true], ["ChIJphlair", undefined, undefined], ["ChIJzip", false, undefined], ["ChIJues", false, undefined], ["ChIJbway", false, undefined]]);
  assert.deepEqual(res.body.typed, { zone: "unknown", area: "ZIP code needed", ask: true });
  for (const [input, match, typed] of [["Philadelphia, PA, USA", true, { zone: "outside", area: "Outside New York City" }], ["Phila", true, { zone: "unknown", area: "ZIP code needed", ask: true }], ["philadelphia pa", true, { zone: "outside", area: "Outside New York City" }], ["philadelphia airport", undefined, { zone: "unknown", area: "ZIP code needed", ask: true }], ["philadelphia nj", undefined, { zone: "outside", area: "Outside New York City" }], ["Philadelphia, NJ", undefined, { zone: "outside", area: "Outside New York City" }]]) {
    const body = (await call(suggest(input))).body;
    assert.deepEqual([body.items[0].match, body.typed], [typed.ask ? match : undefined, typed], input);
  }
  reply = answer(200, { suggestions: [prediction("ChIJbed", "277 Bedford Avenue", "Brooklyn, NY, USA", ["street_address"])] });
  for (const [input, match] of [["277 Bedford", true], ["277 bedford ave", true], ["277 Bedford Ave, Brooklyn", undefined], ["277 Bedford Ave, Brooklyn, NY 11211", undefined], ["277 Bedford Ave, Hoboken", undefined], ["Bedford 277", undefined], ["Manhattan", undefined], ["Brooklyn", undefined], ["27 Bedford", undefined]]) assert.equal((await call(suggest(input))).body.items[0].match, match, input);
  reply = answer(200, { suggestions: [prediction("ChIJgarden", "300 Garden Street", "Hoboken, NJ, USA", ["street_address"])] });
  for (const [input, match] of [["300 garden", true], ["3 hoboken", undefined], ["30 Garden", undefined], ["300 hoboken", undefined]]) {
    const body = (await call(suggest(input))).body;
    assert.deepEqual([body.items[0].match, body.typed.ask], [match, true], input);
  }
  reply = answer(200, { suggestions: [prediction("ChIJbk", "Brooklyn", "NY, USA", ["sublocality_level_1", "sublocality", "political"])] });
  const borough = (await call(suggest("Brooklyn"))).body;
  assert.deepEqual([borough.items[0].exact, borough.items[0].match, borough.typed], [false, true, { zone: "brooklyn", area: "Brooklyn", ask: true }]);
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  assert.deepEqual((await call(suggest("philadelphia"))).body, { kind: "ok", google: false, items: [], typed: { zone: "unknown", area: "ZIP code needed" } });
});

await test("clearMatch: the typed words start the main text with at least one word that is not a number, each the same word and the last of them at least its start unless it begins with a digit, and every later typed word is a word of the secondary text, the last of them at least its start, or a ZIP code, with or without commas", () => {
  const item = { main: "350 5th Avenue", secondary: "New York, NY, USA" };
  for (const text of ["350 5th Avenue", "350 5th ave", "350 5th av", "350 5TH AVE", "350 5th Ave, New York", "350 5th Ave, New York, NY 10118", "350 5th Ave, NY, USA", "350 5th Ave, New York, US", "350 5th av new york", "350 5th Ave New York NY 10118"]) assert.equal(clearMatch(text, item), true, text);
  for (const text of ["5th Ave 350", "350 Fifth Avenue", "350 5th Ave, Brooklyn", "350 5th Ave, New York, NJ", "350 5th Avenue Building", "350 5th Ave Brooklyn", "", ", New York", "   ", "350 5", "350 57 new york", "35 5th Avenue", "350 5th av n york", "350 5th Ave, New York 101", "350 5th"]) assert.equal(clearMatch(text, item), false, text);
  const garden = { main: "300 Garden Street", secondary: "Hoboken, NJ, USA" };
  for (const text of ["300 garden", "300 Garden St, Hoboken", "300 garden st hoboken nj 07030"]) assert.equal(clearMatch(text, garden), true, text);
  for (const text of ["3 hoboken", "30 garden", "300 hoboken"]) assert.equal(clearMatch(text, garden), false, text);
  assert.equal(clearMatch("12 hoboken", { main: "1200 Washington Street", secondary: "Hoboken, NJ, USA" }), false);
  assert.equal(clearMatch("27 bedford", { main: "277 Main Street", secondary: "Bedford, NY, USA" }), false);
  const hoboken = { main: "Hoboken", secondary: "NJ, USA" };
  for (const text of ["hoboken", "hobo", "Hoboken, NJ", "hoboken nj", "Hoboken NJ USA", "hoboken nj 07030"]) assert.equal(clearMatch(text, hoboken), true, text);
  for (const text of ["hoboken terminal", "hoboken ny", "boken nj", "nj hoboken", "hoboken 0703", "hoboken n usa"]) assert.equal(clearMatch(text, hoboken), false, text);
  const falls = { main: "Niagara Falls", secondary: "NY, USA" };
  for (const text of ["niagara falls ny", "Niagara Falls, NY 14303", "niagara fa"]) assert.equal(clearMatch(text, falls), true, text);
  for (const text of ["niagara falls nj", "falls ny", "niagara falls park"]) assert.equal(clearMatch(text, falls), false, text);
  assert.equal(clearMatch("Phila", { main: "Philadelphia", secondary: "PA, USA" }), true);
  assert.equal(clearMatch("brooklyn bridge", { main: "Brooklyn", secondary: "NY, USA" }), false);
  assert.equal(clearMatch("edition hotel", { main: "The New York EDITION", secondary: "Madison Avenue, New York, NY, USA" }), false);
  assert.equal(clearMatch("x", null), false);
});

await test("pick signs a ticket for the longest place ID of 300 characters, as Google gives for some intersections, and the ticket of that ID with the longest zone and the area mark still passes the ticket pattern, verifies and reaches the trip", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const id = `Ei${"x".repeat(298)}`;
  const label = "Adam Clayton Powell Jr Blvd & Dr Martin Luther King Jr Blvd, New York, NY";
  reply = answer(200, { ...details({ state: "NY", county: "New York County", types: ["intersection", "geocode"], address: `${label}, USA` }), id });
  const res = await call(pick(id, label));
  assert.deepEqual([res.body.kind, res.body.zone], ["ok", "manhattan"]);
  assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id, zone: "manhattan", expired: false });
  assert.equal(readInput({ trip_type: "one", from_ticket: res.body.ticket }).from_ticket, res.body.ticket);
  for (const [zone, area] of [["staten-island", true], ["airport-other", true], ["outside", false]]) {
    const ticket = signTicket(id, zone, label, NOW, area);
    assert.match(ticket, TICKET, `${zone} ${ticket.length}`);
    assert.deepEqual(verifyTicket(ticket, label, NOW), { id, zone, expired: false, ...(area && { area: true }) }, zone);
    assert.equal(readInput({ trip_type: "one", to_ticket: ticket }).to_ticket, ticket, zone);
  }
  assert.equal(signTicket(id, "staten-island", label, NOW, true).length, 553);
  assert.equal((await resolveEnd("from", { from_text: label, from_ticket: res.body.ticket }, { now: Date.now() })).place, id);
  assert.equal(calls.length, 1);
});

await test("pick signs the region and the spot of an address outside New York City from Place Details, with no distance mark: 1332 Clinton Street in Hoboken, Jersey City, Newark, Yonkers, Scarsdale, Stamford and Princeton", async () => {
  process.env.GOOGLE_MOCK = "true";
  const picks = [["mock-clinton", "1332 Clinton Street, Hoboken, NJ", "NJ", "07030"], ["mock-jersey-city", "30 Hudson Street, Jersey City, NJ", "NJ", "07302"], ["mock-newark", "1 Gateway Center, Newark, NJ", "NJ", "07102"], ["mock-yonkers", "40 South Broadway, Yonkers, NY", "6511", "10701"], ["mock-scarsdale", "2 Popham Road, Scarsdale, NY", "5581", "10583"], ["mock-stamford", "30 Station Place, Stamford, CT", "CT", "06902"], ["mock-princeton", "Nassau Hall, Princeton, NJ", "NJ", "08544"]];
  for (const [id, label, region, zip] of picks) {
    const res = await call(pick(id, label));
    assert.deepEqual([res.body.kind, res.body.zone, res.body.area], ["ok", "outside", "Outside New York City"], label);
    const at = { lat: mockDetails(id).location.latitude, lng: mockDetails(id).location.longitude };
    assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id, zone: "outside", expired: false, region, zip, at }, label);
    assert.ok(!JSON.parse(Buffer.from(res.body.ticket.split(".")[1], "base64url").toString("utf8")).n, label);
    assert.ok(!("near" in res.body), label);
  }
  assert.equal(calls.length, 0);
});

await test("pick signs the region and the spot of another airport too, so Westchester County Airport picked from the list prices by the hour with the 12% service fee, while JFK and Newark keep the region of their zone", async () => {
  process.env.GOOGLE_MOCK = "true";
  const label = "Westchester County Airport, White Plains, NY";
  const res = await call(pick("mock-hpn", label));
  assert.deepEqual([res.body.kind, res.body.zone, res.body.airport], ["ok", "hpn", true]);
  assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: "mock-hpn", zone: "hpn", expired: false, region: "5581", zip: "10604", at: { lat: 41.06696, lng: -73.70758 } });
  const trip = await resolveTrip(readInput({ trip_type: "hour", from_text: label, from_ticket: res.body.ticket, date: "2026-10-14", time: "07:30", passengers: "2", hours: "3", class: "sedan", tip: "0" }), { now: Date.now() });
  assert.deepEqual([checkTrip(trip, NOW, readSettings({ PAYMENTS_ENABLED: "true" })), trip.ends.from.region, priceTrip(trip).fee], [{ kind: "price", reason: "", hold: "" }, "5581", 3060]);
  const one = await resolveTrip(readInput({ trip_type: "one", from_text: label, from_ticket: res.body.ticket, to_text: "John F. Kennedy (JFK)", to_id: "jfk", date: "2026-10-14", time: "07:30", passengers: "2", class: "sedan", tip: "0" }), { now: Date.now() });
  assert.deepEqual(checkTrip(one, NOW, readSettings({ PAYMENTS_ENABLED: "true" })), { kind: "quote", reason: "airport-to-airport", field: "" });
  for (const zone of ["jfk", "ewr", "teb", "manhattan"]) assert.equal(verifyTicket(signTicket("ChIJairport", zone, label, NOW, 0, "NJ"), label, NOW).region, undefined, zone);
  assert.equal(calls.length, 0);
});

await test("pick of an address outside the city prices by the hour with its region at 24.98 and 25.03 miles north of Midtown alike, 131 miles north is past the 120 miles and gets the outside-hourly request, and the longest place ID with a region at another airport still fits the ticket pattern, with or without its spot", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const label = "1 Main Street, Valley Cottage, NY";
  for (const latitude of [41.1165, 41.1171, 42.6526]) {
    reply = answer(200, { ...details({ state: "NY", county: "Rockland County", city: "Valley Cottage", zip: "10989", address: `${label} 10989, USA` }), location: { latitude, longitude: -73.984 } });
    const res = await call(pick("ChIJvalley", label));
    assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: "ChIJvalley", zone: "outside", expired: false, region: "3921", zip: "10989", at: { lat: latitude, lng: -73.984 } }, String(latitude));
    const trip = await resolveTrip(readInput({ trip_type: "hour", from_text: label, from_ticket: res.body.ticket, date: "2026-10-14", time: "07:30", passengers: "2", hours: "3", class: "sedan", tip: "0" }), { now: Date.now() });
    if (latitude > 42) {
      assert.deepEqual(checkTrip(trip, NOW, readSettings({ PAYMENTS_ENABLED: "true" })), { kind: "quote", reason: "outside-hourly", field: "" }, String(latitude));
      continue;
    }
    assert.deepEqual(checkTrip(trip, NOW, readSettings({ PAYMENTS_ENABLED: "true" })), { kind: "price", reason: "", hold: "" }, String(latitude));
    assert.deepEqual([priceTrip(trip).fare, priceTrip(trip).fee], [25500, 3060]);
  }
  const id = `Ei${"x".repeat(298)}`;
  for (const [zone, region] of [["airport-other", "6511"], ["outside", "6511"], ["airport-other", "NJ"]]) {
    const ticket = signTicket(id, zone, label, NOW, 0, region);
    assert.equal(ticket.length, zone === "outside" ? 551 : region === "NJ" ? 557 : 559, zone);
    assert.match(ticket, TICKET);
    assert.deepEqual(verifyTicket(ticket, label, NOW), { id, zone, expired: false, region }, zone);
    assert.equal(readInput({ trip_type: "hour", from_ticket: ticket }).from_ticket, ticket, zone);
    assert.equal(signTicket(id, zone, label, NOW, 0, region, "", { lat: 41.1165, lng: -73.984 }), ticket, zone);
    const spotted = signTicket("ChIJvalley", zone, label, NOW, 0, region, "10989", { lat: 41.116523, lng: -73.984011 });
    assert.deepEqual(verifyTicket(spotted, label, NOW), { id: "ChIJvalley", zone, expired: false, region, zip: "10989", at: { lat: 41.11652, lng: -73.98401 } }, zone);
  }
  assert.equal(readInput({ trip_type: "hour", from_ticket: `v1.${"a".repeat(513)}.${"b".repeat(43)}` }).from_ticket, "");
});

await test("pick: no key answers off without a call, a Details failure answers error and logs places-pick with the status", async () => {
  assert.deepEqual((await call(pick("ChIJedition", "The label"))).body, { kind: "off" });
  assert.equal(calls.length, 0);
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  logs.length = 0;
  reply = answer(404, { error: "NOT_FOUND" });
  assert.deepEqual((await call(pick("ChIJgone", "The label"))).body, { kind: "error" });
  reply = () => {
    throw new Error("timeout");
  };
  assert.deepEqual((await call(pick("ChIJgone", "The label"))).body, { kind: "error" });
  assert.deepEqual(logs, ["places-pick 404", "places-pick 0"]);
});

await test("GOOGLE_MOCK: the fixtures of 13.6, prefix and contains matching, picks classified by classifyPlace, never fetch", async () => {
  process.env.GOOGLE_MOCK = "true";
  for (const input of ["edi", "edition", "the edition hotel", "EDITION"]) {
    const res = await call(suggest(input));
    assert.equal(res.body.google, true, input);
    assert.deepEqual(res.body.items.map((item) => item.id), ["mock-edition"], input);
  }
  assert.deepEqual((await call(suggest("edition"))).body.items, proofed([{ id: "mock-edition", main: "The New York EDITION", secondary: "Madison Avenue, New York, NY, USA", types: ["lodging", "hotel"], mainMatches: [[13, 20]] }]));
  assert.deepEqual((await call(suggest("the edition hotel"))).body.items[0].mainMatches, []);
  assert.deepEqual((await call(suggest("zzz"))).body.items, []);
  const zones = {};
  for (const [input, id, label] of [["edition", "mock-edition", "The New York EDITION, Madison Avenue, New York, NY, USA"], ["bedford", "mock-bedford", "277 Bedford Avenue, Brooklyn, NY, USA"], ["hoboken", "mock-hoboken", "Hoboken, NJ, USA"], ["westchester", "mock-hpn", "Westchester County Airport, White Plains, NY, USA"], ["terminal 4", "mock-jfk-t4", "JFK Terminal 4, Queens, NY, USA"], ["cn tower", "mock-cn-tower", "CN Tower, Bremner Boulevard, Toronto, ON, Canada"]]) {
    assert.deepEqual((await call(suggest(input))).body.items.map((item) => item.id), [id], input);
    const res = await call(pick(id, label));
    zones[id] = res.body.zone;
    assert.equal(res.body.map, true, id);
    assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()).zone, res.body.zone);
  }
  assert.deepEqual(zones, { "mock-edition": "manhattan", "mock-bedford": "brooklyn", "mock-hoboken": "outside", "mock-hpn": "hpn", "mock-jfk-t4": "jfk", "mock-cn-tower": "outside" });
  assert.deepEqual((await call(pick("mock-unknown", "x"))).body, { kind: "error" });
  assert.equal(calls.length, 0);
});

await test("placeFits: a zone's pin must sit inside its box, so the Manhattan record whose pin is in Harrison fails, the Empire State Building, every city and airport fixture and every airport point pass, and a place with no location or a zone with no box always passes", () => {
  const at = ([latitude, longitude]) => ({ latitude, longitude });
  assert.equal(placeFits("manhattan", at([41.01182, -73.69933])), false);
  assert.equal(placeFits("manhattan", at([40.748441, -73.985664])), true);
  for (const [id, zone] of [["mock-edition", "manhattan"], ["mock-bedford", "brooklyn"], ["mock-williamsburg", "brooklyn"], ["mock-bronx", "bronx"], ["mock-arthur", "bronx"], ["mock-jfk-t4", "jfk"], ["mock-hoboken", "outside"], ["mock-hpn", "hpn"], ["mock-faneuil", "outside"]]) {
    assert.equal(classifyPlace(mockDetails(id), ""), zone, id);
    assert.equal(placeFits(zone, mockDetails(id).location), true, id);
  }
  for (const [text, zone] of [["John F. Kennedy International Airport, Queens, NY 11430", "jfk"], ["John F. Kennedy International Airport Terminal 1, Queens, NY 11430", "jfk"], ["John F. Kennedy International Airport Terminal 8, Queens, NY 11430", "jfk"], ["LaGuardia Airport, East Elmhurst, NY 11371", "lga"], ["Newark Liberty International Airport, Newark, NJ 07114", "ewr"], ["Teterboro Airport, Teterboro, NJ 07608", "teb"], ["350 5th Ave, New York, NY 10118", "manhattan"], ["277 Bedford Ave, Brooklyn, NY 11211", "brooklyn"], ["200 Park Ave, New York, NY 10166", "manhattan"]]) {
    const { location } = mockLocate(text);
    assert.equal(placeFits(zone, { latitude: location.lat, longitude: location.lng }), true, text);
  }
  for (const zone of ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk", "lga", "ewr", "teb"]) {
    assert.equal(placeFits(zone, at([41.01182, -73.69933])), false, zone);
    assert.equal(placeFits(zone, undefined), true, zone);
    assert.equal(placeFits(zone, {}), true, zone);
    assert.equal(placeFits(zone, { latitude: NaN, longitude: -73.9 }), true, zone);
  }
  for (const zone of ["outside", "airport-other", "abroad", "unknown"]) assert.equal(placeFits(zone, at([41.01182, -73.69933])), true, zone);
  assert.deepEqual([placeFits("staten-island", at([40.5795, -74.1502])), placeFits("queens", at([40.7282, -73.7949])), placeFits("bronx", at([40.8448, -73.8648])), placeFits("brooklyn", at([40.6782, -73.9442]))], [true, true, true, true]);
});

await test("placeFits by address state and the Manhattan shape: a pin outside the coarse NY, NJ, CT or PA box of its address state fails, a New Jersey, Connecticut or Pennsylvania address pinned in Manhattan fails, and Manhattan refuses the New Jersey waterfront, Long Island City, Williamsburg and DUMBO while keeping every part of the borough, Liberty and Ellis Islands included", () => {
  const at = ([latitude, longitude]) => ({ latitude, longitude });
  const cases = [
    ["outside", [41.03234, -73.58183], "CT", true],
    ["outside", [40.748441, -73.985664], "CT", false],
    ["outside", [40.85, -73.97], "CT", false],
    ["outside", [40.743991, -74.032363], "NJ", true],
    ["outside", [40.748441, -73.985664], "NJ", false],
    ["outside", [41.5, -73.5], "NJ", false],
    ["outside", [39.952584, -75.165953], "PA", true],
    ["outside", [40.735, -74.172], "PA", false],
    ["outside", [40.748441, -73.985664], "PA", false],
    ["outside", [41.066959, -73.707575], "NY", true],
    ["outside", [42.360083, -71.05888], "NY", false],
    ["outside", [39.952584, -75.165953], NYC_TAX_AREA, false],
    ["outside", [40.748441, -73.985664], "MA", false],
    ["outside", [42.360083, -71.05888], "MA", true],
    ["outside", [41.03234, -73.58183], "US", true],
    ["outside", [41.03234, -73.58183], "", true],
    ["abroad", [43.642566, -79.387057], "", true],
    ["ewr", [40.688484, -74.176864], "NJ", true],
    ["jfk", [40.644166, -73.782425], NYC_TAX_AREA, true],
    ["manhattan", [40.748441, -73.985664], NYC_TAX_AREA, true],
  ];
  for (const [zone, point, region, fits] of cases) assert.equal(placeFits(zone, at(point), region), fits, `${zone} ${point} ${region}`);
  const inside = { "Empire State Building": [40.748441, -73.985664], "The Battery": [40.7033, -74.017], "Inwood Hill Park": [40.8723, -73.9266], "Marble Hill": [40.876, -73.91], "Roosevelt Island": [40.7615, -73.9505], "Randalls Island": [40.7932, -73.9212], "Governors Island": [40.6895, -74.0168], "Statue of Liberty": [40.689249, -74.0445], "Ellis Island": [40.699475, -74.039559], "Harlem": [40.8116, -73.9465], "Washington Heights": [40.8417, -73.9394], "Battery Park City": [40.7116, -74.0158], "Stuyvesant Cove": [40.7343, -73.9745], "Hudson Yards": [40.7536, -74.0017], "The New York EDITION": [40.741389, -73.987193] };
  for (const [name, point] of Object.entries(inside)) assert.equal(placeFits("manhattan", at(point), NYC_TAX_AREA), true, name);
  const outside = { "Fort Lee": [40.8517, -73.9692], "Edgewater": [40.8115, -73.9788], "Port Imperial, Weehawken": [40.776, -74.0155], "Lincoln Harbor, Weehawken": [40.7598, -74.0213], "Hoboken": [40.743991, -74.032363], "Sinatra Drive, Hoboken": [40.7445, -74.0262], "Exchange Place, Jersey City": [40.7163, -74.0327], "Hunters Point, Long Island City": [40.7447, -73.9573], "Kent Avenue, Williamsburg": [40.7135, -73.9665], "DUMBO": [40.7033, -73.9881], "Astoria Park": [40.779, -73.922], "Spuyten Duyvil": [40.881, -73.917], "Port Morris": [40.801, -73.915], "Harrison": [41.01182, -73.69933] };
  for (const [name, point] of Object.entries(outside)) assert.equal(placeFits("manhattan", at(point), NYC_TAX_AREA), false, name);
});

await test("placeFits on the zone edges, with the pins the live site returned on November 20, 2026: the four Teterboro FBOs, Newark Liberty, a Tottenville and a Glen Oaks address fit, and points just inside the widened Teterboro, Staten Island, Queens and Bronx edges fit", () => {
  const at = ([latitude, longitude]) => ({ latitude, longitude });
  const live = [
    ["teb", [40.856026, -74.063547], "NJ", "Atlantic Aviation TEB, Industrial Avenue"],
    ["teb", [40.854115, -74.054731], "NJ", "Signature Aviation TEB East, Fred Wehran Drive"],
    ["teb", [40.841902, -74.066215], "NJ", "Jet Aviation Teterboro, Lindbergh Drive"],
    ["teb", [40.851191, -74.068843], "NJ", "Signature Aviation (formerly Meridian), Industrial Avenue"],
    ["ewr", [40.688484, -74.176864], "NJ", "Newark Liberty International Airport (EWR)"],
    ["staten-island", [40.509612, -74.245043], NYC_TAX_AREA, "7455 Amboy Rd, Staten Island"],
    ["queens", [40.749475, -73.711316], NYC_TAX_AREA, "263-07 76th Ave, Glen Oaks"],
  ];
  for (const [zone, point, region, name] of live) assert.equal(placeFits(zone, at(point), region), true, name);
  const edges = [["teb", [40.836, -74.084], "NJ"], ["teb", [40.874, -74.046], "NJ"], ["staten-island", [40.5, -74.265], NYC_TAX_AREA], ["queens", [40.808, -73.8], NYC_TAX_AREA], ["queens", [40.74, -73.692], NYC_TAX_AREA], ["bronx", [40.922, -73.85], NYC_TAX_AREA], ["ewr", [40.657, -74.2], "NJ"], ["lga", [40.79, -73.888], NYC_TAX_AREA], ["jfk", [40.618, -73.83], NYC_TAX_AREA]];
  for (const [zone, point, region] of edges) assert.equal(placeFits(zone, at(point), region), true, `${zone} ${point}`);
  const beyond = [["teb", [40.834, -74.06], "NJ"], ["teb", [40.85, -74.044], "NJ"], ["staten-island", [40.5, -74.275], NYC_TAX_AREA], ["queens", [40.812, -73.8], NYC_TAX_AREA], ["bronx", [40.927, -73.85], NYC_TAX_AREA]];
  for (const [zone, point, region] of beyond) assert.equal(placeFits(zone, at(point), region), false, `${zone} ${point}`);
});

await test("pick and the expired ticket lookup check the pin against the address state: a Connecticut record pinned in Manhattan and a Manhattan record pinned in Fort Lee answer the lookup error and log places-pick spot, the same records with their own pins pick as usual, and an expired ticket for the Connecticut record pinned in Manhattan resolves to the ZIP code request", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  logs.length = 0;
  const riverside = details({ state: "CT", county: "Fairfield County", city: "Greenwich", zip: "06878", country: "US", address: "19 Coventry Ln, Riverside, CT 06878, USA" });
  const plaza = details({ state: "NY", county: "New York County", sub: "Manhattan", city: "New York", zip: "10019", country: "US", address: "768 5th Ave, New York, NY 10019, USA" });
  const located = (record, [latitude, longitude]) => answer(200, { ...record, location: { latitude, longitude } });
  const cases = [
    [riverside, [40.748441, -73.985664], "19 Coventry Ln, Riverside, CT", "203.0.113.81", null],
    [riverside, [41.03234, -73.58183], "19 Coventry Ln, Riverside, CT", "203.0.113.82", "outside"],
    [plaza, [40.8517, -73.9692], "768 5th Ave, New York, NY", "203.0.113.83", null],
    [plaza, [40.764533, -73.974507], "768 5th Ave, New York, NY", "203.0.113.84", "manhattan"],
  ];
  for (const [record, point, label, ip, zone] of cases) {
    reply = located(record, point);
    const res = await call(pick("ChIJtest", label), { ip });
    assert.deepEqual([res.status, res.body.kind, res.body.zone], [200, zone ? "ok" : "error", zone || undefined], `${label} ${point}`);
  }
  assert.deepEqual(logs, ["places-pick spot", "places-pick spot"]);
  logs.length = 0;
  calls.length = 0;
  const label = "19 Coventry Ln, Riverside, CT";
  const old = signTicket("ChIJfarstate", "outside", label, NOW - (TICKET_TTL + 60) * 1000);
  reply = located(riverside, [40.748441, -73.985664]);
  const end = await resolveEnd("to", { to_text: label, to_ticket: old }, { now: NOW });
  assert.deepEqual([end.zone, end.place, calls.length, logs], ["unknown", "", 1, ["places-pick spot"]]);
});

await test("GOOGLE_MOCK: a Google record with Manhattan text and components but a pin in Westchester, 350 5th Ave, New York, NY at 41.01182, -73.69933, is listed but its pick answers the lookup error with no ticket, logs places-pick spot and fetches nothing, while The New York EDITION and 277 Bedford Avenue still pick Manhattan and Brooklyn", async () => {
  process.env.GOOGLE_MOCK = "true";
  logs.length = 0;
  const ip = "203.0.113.77";
  const listed = (await call(suggest("far pin"), { ip })).body.items;
  assert.deepEqual(listed.map((item) => [item.id, item.main, item.secondary, item.types]), [["mock-far-pin", "350 5th Ave", "New York, NY", ["subpremise", "geocode"]]]);
  assert.equal(classifyPlace(mockDetails("mock-far-pin"), "350 5th Ave, New York, NY"), "manhattan");
  assert.equal(classifyText("350 5th Ave, New York, NY").zone, "manhattan");
  const res = await call(pick("mock-far-pin", "350 5th Ave, New York, NY"), { ip });
  assert.deepEqual([res.status, res.body], [200, { kind: "error" }]);
  assert.deepEqual(logs, ["places-pick spot"]);
  assert.equal((await call(suggest("350 5th Ave", { session: SESSION }), { ip })).body.items.some((item) => item.id === "mock-far-pin"), false);
  const edition = await call(pick("mock-edition", "The New York EDITION, Madison Avenue, New York, NY, USA"), { ip });
  const bedford = await call(pick("mock-bedford", "277 Bedford Avenue, Brooklyn, NY, USA"), { ip });
  assert.deepEqual([edition.body.kind, edition.body.zone, bedford.body.kind, bedford.body.zone], ["ok", "manhattan", "ok", "brooklyn"]);
  assert.deepEqual(edition.body.location, { lat: 40.741389, lng: -73.987193 });
  assert.deepEqual(logs, ["places-pick spot"]);
  assert.equal(calls.length, 0);
});

await test("GOOGLE_MOCK: an expired ticket for the record with the Westchester pin is looked up again and resolves to the ZIP code request, never Manhattan, also from the zone cache, so the trip is never priced or routed to that pin", async () => {
  process.env.GOOGLE_MOCK = "true";
  logs.length = 0;
  const label = "350 5th Ave, New York, NY";
  const now = Date.parse("2026-11-01T16:00:00.000Z");
  const old = signTicket("mock-far-pin", "manhattan", label, now - (TICKET_TTL + 60) * 1000);
  assert.equal(verifyTicket(old, label, now).expired, true);
  const fields = { trip_type: "one", from_text: "277 Bedford Ave, Brooklyn, NY 11211", to_text: label, to_ticket: old, date: "2026-11-10", time: "14:00", passengers: "2", class: "suv", action: "options" };
  for (let i = 0; i < 2; i++) {
    const trip = readInput(fields);
    const end = await resolveEnd("to", trip, { now });
    assert.deepEqual([end.zone, end.place, end.region], ["unknown", "", undefined], `try ${i + 1}`);
    const resolved = await resolveTrip(trip, { now });
    const check = checkTrip(resolved, now, readSettings({ PAYMENTS_ENABLED: "true" }));
    assert.deepEqual([check.kind, check.reason, check.field, resolved.route, resolved.ends.to.zone], ["quote", "unplaced", "to_text", "", "unknown"], `try ${i + 1}`);
  }
  assert.deepEqual(logs, ["places-pick spot"]);
  assert.equal(calls.length, 0);
});

await test("GOOGLE_MOCK is refused in production: suggest answers google false, pick off", async () => {
  process.env.GOOGLE_MOCK = "true";
  process.env.VERCEL_ENV = "production";
  assert.deepEqual((await call(suggest("edition"))).body, { kind: "ok", google: false, items: [], typed: { zone: "unknown", area: "ZIP code needed" } });
  assert.deepEqual((await call(pick("mock-edition", "The New York EDITION"))).body, { kind: "off" });
  assert.equal(calls.length, 0);
});

await test("the server resolves a pick itself: a fresh ticket needs no call, an expired one is refreshed with Place Details and keeps its area or town mark, also from the zone cache, a bad one falls back to text rules", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  const label = "277 Bedford Avenue, Brooklyn, NY, USA";
  const fresh = signTicket("ChIJbedford", "brooklyn", label, Date.now());
  const fields = { trip_type: "one", from_text: label, from_ticket: fresh, to_text: "LaGuardia (LGA)", to_id: "lga" };
  const trip = await resolveTrip(readInput(fields), { now: Date.now() });
  assert.deepEqual(trip.ends.from, { text: label, zone: "brooklyn", place: "ChIJbedford", id: "", region: "8081" });
  assert.deepEqual(trip.ends.to, { text: "LaGuardia (LGA)", zone: "lga", place: "lga", id: "lga", region: "8081" });
  assert.equal(calls.length, 0);
  const old = signTicket("ChIJbedford", "jfk", label, Date.now() - (TICKET_TTL + 60) * 1000);
  reply = answer(200, details({ state: "NY", county: "Kings County", zip: "11211" }));
  const refreshed = await resolveEnd("from", readInput({ ...fields, from_ticket: old }), { now: Date.now() });
  assert.deepEqual(refreshed, { text: label, zone: "brooklyn", place: "ChIJbedford", id: "", region: "8081", zip: "11211" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://places.googleapis.com/v1/places/ChIJbedford?languageCode=en&regionCode=us");
  const other = await resolveEnd("from", readInput({ ...fields, from_text: "Hoboken, NJ" }), { now: Date.now() });
  assert.deepEqual(other, { text: "Hoboken, NJ", zone: "outside", place: "", id: "", region: "US" });
  const claimed = await resolveEnd("from", readInput({ ...fields, from_ticket: "", from_id: "jfk" }), { now: Date.now() });
  assert.equal(claimed.zone, "brooklyn");
  const stale = signTicket("ChIJhoboken", "outside", "Hoboken, NJ, USA", Date.now() - (TICKET_TTL + 60) * 1000, true);
  reply = answer(200, details({ state: "NJ", county: "Hudson County", zip: "07030", types: ["locality", "political"] }));
  const before = calls.length;
  for (let i = 0; i < 2; i++) assert.deepEqual(await resolveEnd("from", readInput({ ...fields, from_text: "Hoboken, NJ, USA", from_ticket: stale }), { now: Date.now() }), { text: "Hoboken, NJ, USA", zone: "outside", place: "ChIJhoboken", id: "", region: "NJ", area: true, zip: "07030" }, `request ${i + 1}`);
  assert.equal(calls.length, before + 1);
  const town = signTicket("ChIJhobokentown", "outside", "Hoboken, NJ, USA", Date.now() - (TICKET_TTL + 60) * 1000, 2);
  const once = calls.length;
  for (let i = 0; i < 2; i++) assert.deepEqual(await resolveEnd("from", readInput({ ...fields, from_text: "Hoboken, NJ, USA", from_ticket: town }), { now: Date.now() }), { text: "Hoboken, NJ, USA", zone: "outside", place: "ChIJhobokentown", id: "", region: "NJ", town: true, zip: "07030" }, `town request ${i + 1}`);
  assert.equal(calls.length, once + 1, "the town mark survives the Place Details refresh and the zone cache, with one call");
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  calls.length = 0;
  process.env.PLACE_TICKET_SECRET = "p".repeat(40);
  const kept = signTicket("ChIJbedford", "jfk", "The Plaza Hotel", Date.now() - (TICKET_TTL + 60) * 1000);
  const offline = await resolveEnd("from", readInput({ ...fields, from_text: "The Plaza Hotel", from_ticket: kept }), { now: Date.now() });
  assert.deepEqual(offline, { text: "The Plaza Hotel", zone: "unknown", place: "", id: "" });
  assert.equal(calls.length, 0);
});

await test("pick refuses an id and label pair that suggest did not return, before Place Details is called", async () => {
  process.env.GOOGLE_MOCK = "true";
  logs.length = 0;
  const [item] = (await call(suggest("edition"))).body.items;
  const [other] = (await call(suggest("bedford"))).body.items;
  const label = labelOf(item);
  assert.ok(proofOk(item.id, label, item.proof) && !proofOk(item.id, "12 Washington St, Hoboken, NJ 07030", item.proof));
  const good = await call({ action: "pick", id: item.id, session: SESSION, label, proof: item.proof });
  assert.deepEqual([good.body.kind, good.body.zone], ["ok", "manhattan"]);
  for (const body of [
    { action: "pick", id: item.id, session: SESSION, label: "12 Washington St, Hoboken, NJ 07030", proof: item.proof },
    { action: "pick", id: item.id, session: SESSION, label },
    { action: "pick", id: item.id, session: SESSION, label, proof: other.proof },
    { action: "pick", id: item.id, session: SESSION, label, proof: "A".repeat(43) },
    { action: "pick", id: item.id, session: SESSION, label, proof: `${item.proof}x` },
    { action: "pick", id: item.id, session: SESSION, label, proof: 42 },
  ]) assert.deepEqual(await call(body).then((res) => [res.status, res.body]), [200, { kind: "error" }], JSON.stringify(body).slice(0, 90));
  assert.deepEqual(logs, Array(6).fill("places-pick proof"));
  delete process.env.GOOGLE_MOCK;
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  calls.length = 0;
  assert.deepEqual((await call({ action: "pick", id: "ChIJedition", session: SESSION, label: "1500 Market St, Philadelphia, PA 19102", proof: placeProof("ChIJedition", "The New York EDITION, Madison Avenue, New York, NY, USA") })).body, { kind: "error" });
  assert.equal(calls.length, 0);
});

await test("a Manhattan place labeled Hoboken, NJ never yields a ticket, and JFK to that text is priced as an address outside New York City, never at the Manhattan rate", async () => {
  process.env.GOOGLE_MOCK = "true";
  const [item] = (await call(suggest("edition"))).body.items;
  const forged = await call({ action: "pick", id: item.id, session: SESSION, label: "12 Washington St, Hoboken, NJ 07030", proof: item.proof });
  assert.deepEqual(forged.body, { kind: "error" });
  const fields = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "12 Washington St, Hoboken, NJ 07030", to_ticket: forged.body.ticket || "", date: "2026-10-14", time: "07:30", passengers: "1", class: "suv", action: "options" };
  const trip = await resolveTrip(readInput(fields), { now: NOW });
  assert.deepEqual([trip.to, trip.ends.to.place], ["outside", ""]);
  assert.deepEqual(checkTrip(trip, NOW, readSettings({ PAYMENTS_ENABLED: "true" })), { kind: "price", reason: "", hold: "" });
  assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.reason, leg.ride]), [["jfk", "outside", "", { tenths: 168, minutes: 43 }]]);
  const price = priceTrip(trip);
  assert.deepEqual([price.service, price.lines.map(({ label, cents }) => [label, cents]), price.total], ["distance", [["Fare", 18696], ["Service fee", 2244]], 20940], "JFK to New Jersey is priced by distance with the same service fee");
  assert.equal(price.total, ALL_IN_RATES.suv.start + ((168 - 20) * ALL_IN_RATES.suv.near) / 10 + NY_NJ_CENTS, "the all-in Business SUV price at 16.8 miles with the New York to New Jersey amount, on the typed New Jersey address");
});

await test("pick refuses a label whose own words contradict Place Details, and keeps genuine airport and FBO labels", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  logs.length = 0;
  const manhattan = details({ state: "NY", county: "New York County", sub: "Manhattan", zip: "10010", types: ["lodging"] });
  for (const label of ["Newark Liberty (EWR), Terminal B", "Westchester County (HPN)", "1 Main St, Greenwich, CT 06830", "Hoboken, NJ 07030"]) {
    reply = answer(200, manhattan);
    assert.deepEqual((await call(pick("ChIJforged", label))).body, { kind: "error" }, label);
  }
  assert.deepEqual(logs, Array(4).fill("places-pick label"));
  reply = answer(200, details({ state: "NJ", county: "Essex County", zip: "07114", types: ["airport"], address: "3 Brewster Rd, Newark, NJ 07114, USA" }));
  assert.equal((await call(pick("ChIJewr", "Newark Liberty International Airport, Newark, NJ, USA"))).body.zone, "ewr");
  reply = answer(200, details({ state: "NJ", county: "Bergen County", zip: "07608", types: ["point_of_interest"], address: "200 Fred Wehran Dr, Teterboro, NJ 07608, USA" }));
  assert.equal((await call(pick("ChIJsig", "Signature Aviation, Fred Wehran Drive, Teterboro, NJ, USA"))).body.zone, "teb");
  reply = answer(200, details({ state: "NY", county: "Queens County", zip: "11430", types: ["airport"] }));
  assert.equal((await call(pick("ChIJt4", "JFK Terminal 4, Queens, NY, USA"))).body.zone, "jfk");
});

await test("pick: a place Google puts outside the United States, Ontario and Quebec is abroad whatever its label says, with its area label and ticket, a label in Ontario, Quebec or Mexico on Place Details in the United States is refused, and the trip to it asks dispatch with the outside the United States text", async () => {
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  logs.length = 0;
  const canada = details({ state: "BC", zip: "V6C 3T4", country: "CA", types: ["tourist_attraction", "point_of_interest"], address: "999 Canada Pl, Vancouver, BC V6C 3T4, Canada" });
  for (const label of ["Canada Place, Vancouver, BC, Canada", "1 Main St, Greenwich, CT 06830", "Niagara Falls, NY, USA"]) {
    reply = answer(200, canada);
    const res = await call(pick("ChIJcntower", label));
    assert.deepEqual([res.body.kind, res.body.zone, res.body.area, res.body.airport], ["ok", "abroad", "Outside the United States", false], label);
    assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: "ChIJcntower", zone: "abroad", expired: false }, label);
  }
  for (const label of ["CN Tower, Bremner Boulevard, Toronto, ON, Canada", "Mexico City, Mexico"]) {
    reply = answer(200, details({ state: "NY", county: "Niagara County", zip: "14303", country: "US" }));
    assert.deepEqual((await call(pick("ChIJforged", label))).body, { kind: "error" }, label);
  }
  assert.deepEqual(logs, Array(2).fill("places-pick label"));
  const label = "Canada Place, Vancouver, BC, Canada";
  reply = answer(200, canada);
  const { body } = await call(pick("ChIJcntower", label));
  const fields = { trip_type: "one", from_text: "806 6th Street, Secaucus, NJ", to_text: label, to_ticket: body.ticket, date: "2026-10-14", time: "07:30", passengers: "2", class: "suv", action: "options" };
  const before = calls.length;
  const trip = await resolveTrip(readInput(fields), { now: Date.now() });
  assert.deepEqual([trip.to, trip.ends.to.place, trip.route, trip.legs.map((leg) => [leg.reason, leg.ride])], ["abroad", "ChIJcntower", "", [["outside-us", undefined]]]);
  assert.deepEqual(checkTrip(trip, NOW, readSettings({ PAYMENTS_ENABLED: "true" })), { kind: "quote", reason: "outside-us", field: "" });
  assert.equal(calls.length, before, "no Place Details or route call");
  assert.equal(REASONS["outside-us"].text, "For trips that start or end outside the United States, we'll send you a price.");
  const stale = signTicket("ChIJcntower", "outside", label, Date.now() - (TICKET_TTL + 60) * 1000);
  reply = answer(200, canada);
  assert.deepEqual(await resolveEnd("to", readInput({ ...fields, to_ticket: stale }), { now: Date.now() }), { text: label, zone: "abroad", place: "ChIJcntower", id: "" });
});

await test("sales tax regions: Place Details give the state, the county and Yonkers, typed text gives the state and a county from the ZIP code, zones give New York City and New Jersey, and nothing is guessed", async () => {
  const cases = [
    [details({ state: "NY", county: "Nassau County", city: "Mineola", zip: "11501" }), "2811"],
    [details({ state: "NY", county: "Westchester County", city: "Yonkers", zip: "10701" }), "6511"],
    [details({ state: "NY", county: "Westchester County", city: "White Plains", zip: "10601" }), "5581"],
    [details({ state: "NY", county: "Suffolk County", city: "Montauk", zip: "11954" }), "4711"],
    [details({ state: "NY", county: "Kings County", sub: "Brooklyn", zip: "11211" }), "8081"],
    [details({ state: "NY", zip: "11501" }), "2811"],
    [details({ state: "NY", zip: "11001" }), "NY"],
    [details({ state: "NY" }), "NY"],
    [details({ state: "NJ", county: "Hudson County", zip: "07030" }), "NJ"],
    [details({ state: "CT", county: "Fairfield County", zip: "06830" }), "CT"],
    [details({ state: "ON", country: "CA" }), "ON"],
    [details({ state: "QC", zip: "H3B 2B6", country: "CA" }), "QC"],
    [details({ state: "BC", country: "CA" }), ""],
    [details({ state: "ON", country: "MX" }), ""],
  ];
  for (const [place, region] of cases) assert.equal(placeRegion(place), region, JSON.stringify(place.addressComponents.map((c) => c.longText)));
  assert.deepEqual(["manhattan", "staten-island", "jfk", "lga", "ewr", "teb", "outside", "abroad", "unknown"].map(zoneRegion), ["8081", "8081", "8081", "8081", "NJ", "NJ", "", "", ""]);
  assert.deepEqual(["11501", "10705", "10701", "11430", "10001", "11001", "07030", "06830", "1150"].map(zipRegion), ["2811", "6511", "5581", "8081", "8081", "NY", "US", "US", ""]);
  assert.deepEqual(["1 Old Country Rd, Mineola, NY 11501", "Hoboken, NJ 07030", "10 Elm St, Greenwich, CT", "Scarsdale, NY", "somewhere quiet", "Main St, NJ 11501"].map(textRegion), ["2811", "US", "US", "NY", "", ""]);
  assert.deepEqual(["8081", "2811", "NY", "NJ", "US", ""].map(inNewYork), [true, true, true, false, false, false]);
  process.env.GOOGLE_MAPS_SERVER_KEY = SERVER_KEY;
  reply = answer(200, details({ state: "NY", county: "Nassau County", city: "Mineola", zip: "11501" }));
  const label = "1 Old Country Rd, Mineola, NY";
  const res = await call(pick("ChIJmineola", label));
  assert.deepEqual(verifyTicket(res.body.ticket, label, Date.now()), { id: "ChIJmineola", zone: "outside", region: "2811", expired: false, zip: "11501" });
  const end = await resolveEnd("from", readInput({ trip_type: "one", from_text: label, from_ticket: res.body.ticket }), { now: Date.now() });
  assert.deepEqual([end.zone, end.region], ["outside", "2811"], "the county comes from the signed ticket, never from the browser");
  assert.equal(JSON.parse(Buffer.from(signTicket("ChIJx", "manhattan", "x", NOW, 0, "8081").split(".")[1], "base64url").toString()).j, undefined, "a zone that names its own region signs no region");
  assert.equal(JSON.parse(Buffer.from(signTicket("ChIJx", "outside", "x", NOW, 2, "2811").split(".")[1], "base64url").toString()).j, undefined, "an area that is no exact spot signs no region");
  assert.equal(signTicket(`Ei${"x".repeat(298)}`, "outside", label, NOW, 0, "2811").length <= 553, true, "the longest place ID with a region still fits the ticket");
  const forged = readInput({ trip_type: "one", from_text: label, from_region: "8081", region: "8081" });
  assert.equal((await resolveEnd("from", forged, { now: Date.now() })).region, "NY", "a region sent by the browser is ignored");
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
});

await test("sales tax regions: typed text that names Yonkers in a Westchester ZIP code partly in the city gets the Yonkers rate, as a Google pick does, other named places in those ZIP codes keep the Westchester rate, and an address that names no place is not guessed", () => {
  const yonkers = ["1 Larkin Plaza, Yonkers, NY 10701", "Ridge Hill, Yonkers, NY 10710", "1 Larkin Plaza Yonkers NY 10701", "1 Getty Sq, Yonkers, NY 10701-1234", "1 Getty Sq, Yonkers, 10701, New York", "40 Warburton Ave, Yonkers, NY 10705"];
  assert.deepEqual(yonkers.map(textRegion), ["6511", "6511", "6511", "6511", "6511", "6511"]);
  const county = ["Yonkers Ave, Tuckahoe, NY 10707", "100 Main St, Tuckahoe, NY 10707", "2 Popham Rd, Scarsdale, NY 10583", "1 Pondfield Rd W, Bronxville, NY 10708"];
  assert.deepEqual(county.map(textRegion), ["5581", "5581", "5581", "5581"]);
  const unnamed = ["1 Main St, NY 10701", "10701", "40 S Broadway, NY 10701", "Ridge Hill 10710"];
  assert.deepEqual(unnamed.map(textRegion), ["NY", "NY", "NY", "NY"]);
  assert.equal(textRegion("1 Larkin Plaza, Yonkers, NY 10701"), placeRegion(details({ state: "NY", county: "Westchester County", city: "Yonkers", zip: "10701" })));
  const picks = [
    [details({ state: "NY", city: "Yonkers", zip: "10701" }), "6511"],
    [details({ city: "Yonkers", zip: "10710" }), "6511"],
    [details({ state: "NY", county: "Westchester County", city: "Bronxville", zip: "10708" }), "5581"],
    [details({ state: "NY", county: "Westchester County", zip: "10710" }), "NY"],
    [details({ state: "NY", zip: "10701" }), "NY"],
    [details({ state: "NY", county: "Westchester County", city: "Yonkers" }), "6511"],
  ];
  for (const [place, region] of picks) assert.equal(placeRegion(place), region, JSON.stringify(place.addressComponents.map((c) => c.longText)));
});

await test("sales tax regions: typed text that names New York State with a ZIP code outside it, or another state with a New York ZIP code or a New York City name, is not priced as either", () => {
  const conflicts = ["1 Main St, Mineola, NY 07030", "1 Main St, Mineola, New York 06830", "1 Old Country Rd, Mineola NY 07030", "1 Main St, Mineola, 07030, NY", "350 5th Ave, Manhattan, NY 07030", "350 5th Ave, NYC 07030", "1 Main St, Greenwich, CT 11501", "Main St, NJ 11501", "350 5th Ave, New York, NJ", "350 5th Ave, New York, NJ 07030"];
  assert.deepEqual(conflicts.map(textRegion), Array(conflicts.length).fill(""));
  const outside = ["12 Washington St, Hoboken, NJ 07030", "1 Main St, West New York, NJ 07093", "100 New York Ave, Jersey City, NJ 07307", "10 Elm St, Greenwich, CT 06830", "10 Elm St, Greenwich, CT"];
  assert.deepEqual(outside.map(textRegion), Array(outside.length).fill("US"));
  assert.deepEqual(["1 Old Country Rd, Mineola, NY 11501", "1 Old Country Rd, Mineola, New York 11501", "350 5th Ave, New York, NY 10118"].map(textRegion), ["2811", "2811", "8081"]);
});

await test("budgets: 120 suggests and 15 picks per address a minute, then 429 busy without typed, another address still answers", async () => {
  process.env.GOOGLE_MOCK = "true";
  const ip = "203.0.113.7";
  const suggests = [];
  for (let i = 0; i < 120; i++) suggests.push((await call(suggest("edition"), { ip })).status);
  assert.deepEqual(suggests, Array(120).fill(200));
  const over = await call(suggest("edition"), { ip });
  assert.deepEqual([over.status, over.body], [429, { kind: "busy" }]);
  assert.equal((await call(suggest("edition"), { ip: "203.0.113.8" })).status, 200);
  const picks = [];
  for (let i = 0; i < 16; i++) picks.push((await call(pick("mock-edition", "The New York EDITION"), { ip: "198.51.100.4" })).status);
  assert.deepEqual(picks, [...Array(15).fill(200), 429]);
  assert.equal((await call(suggest("ed"), { ip })).status, 400);
});

await test("budgets: one instance answers at most 100 picks a minute, then 429 busy for everyone", async () => {
  process.env.GOOGLE_MOCK = "true";
  const statuses = [];
  for (let i = 0; i < 101; i++) statuses.push((await call(pick("mock-edition", "The New York EDITION"))).status);
  const first = statuses.indexOf(429);
  assert.ok(first > 0 && first <= 100, String(first));
  assert.ok(statuses.slice(first).every((status) => status === 429));
  assert.deepEqual((await call(pick("mock-edition", "The New York EDITION"), { ip: "192.0.2.50" })).body, { kind: "busy" });
});

await test("a town typed with its state after a space and no ZIP code, Montclair NJ, 12 Church St, Montclair NJ or Greenwich CT, is outside New York City in that state and priced, Montclair NJ with the $20 New York to New Jersey amount, while 15 Hillside Ct and 350 5th Ave still ask for the ZIP code", async () => {
  for (const [text, state] of [["Montclair NJ", "NJ"], ["12 Church St, Montclair NJ", "NJ"], ["Greenwich CT", "CT"], ["Stamford ct", "CT"], ["Montclair, NJ", "NJ"]]) {
    assert.deepEqual([classifyText(text), textRegion(text), textState(text)], [{ zone: "outside", id: "" }, "US", state], text);
  }
  for (const text of ["15 Hillside Ct", "350 5th Ave", "Brooklyn NY"]) assert.notEqual(classifyText(text).zone, "outside", text);
  process.env.GOOGLE_MOCK = "true";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 10 * 86400000));
  const at = async (to_text) => {
    const trip = await resolveTrip(readInput({ trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", to_text, date: day, time: "14:00", passengers: "1", class: "suv", action: "options" }), { now: Date.now() });
    return [trip.to, checkTrip(trip, Date.now(), readSettings({ PAYMENTS_ENABLED: "true" })), priceTrip(trip).total];
  };
  const ok = { kind: "price", reason: "", hold: "" };
  const nj = await at("Montclair NJ");
  assert.deepEqual(nj, ["outside", ok, nj[2]]);
  assert.deepEqual(await at("12 Church St, Montclair NJ"), ["outside", ok, nj[2]]);
  assert.equal((await at("Montclair, NJ"))[2], nj[2], "with or without the comma");
  const ct = (await at("Greenwich CT"))[2];
  assert.equal(nj[2] - ct, NY_NJ_CENTS, "the same mock miles, plus the New York to New Jersey amount");
  delete process.env.GOOGLE_MOCK;
});

await test("the sentinel key never appears in a response body or a log line, and logs carry codes only", () => {
  assert.ok(bodies.length > 100);
  for (const text of bodies) assert.ok(!text.includes("SENTINEL") && !text.includes(SERVER_KEY), text.slice(0, 80));
  for (const entry of logs) {
    assert.ok(!entry.includes("SENTINEL"), entry);
    assert.match(entry, /^(places-suggest|places-pick|client-budget|handler)( [\w-]+)?$/, entry);
  }
});

console.error = printError;
if (failures) {
  printError(`\n${failures} failing`);
  process.exit(1);
}
print("\nall places tests pass");
