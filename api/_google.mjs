import { createHmac } from "node:crypto";
import { googleMock, mapMock, instanceBudget } from "./_http.mjs";
import { mockSuggest, mockDetails, mockRoute, mockFree, mockSplit, mockReverse, mockLocate } from "./_mock.mjs";
import { tollCents, decodePath, tollPlan, priceSplit, returnCents } from "./_tolls.mjs";

const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";
const DETAILS_URL = "https://places.googleapis.com/v1/places/";
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const STATIC_URL = "https://maps.googleapis.com/maps/api/staticmap";
const MAPS_JS_URL = "https://maps.googleapis.com/maps/api/js";
const GEOCODE_URL = "https://geocode.googleapis.com/v4/geocode/";
const SUGGEST_MASK = "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types";
const DETAILS_MASK = "id,formattedAddress,shortFormattedAddress,addressComponents,types,location";
const REVERSE_MASK = "results.placeId,results.location,results.granularity,results.formattedAddress,results.addressComponents,results.types";
const ROUTE_MASK = "routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.startLocation,routes.legs.endLocation";
const FREE_MASK = "routes.duration,routes.distanceMeters";
const TOLL_MASK = "routes.travelAdvisory.tollInfo,routes.legs.travelAdvisory.tollInfo";
const SPLIT_MASK = "routes.distanceMeters,routes.legs.distanceMeters,routes.legs.duration,routes.legs.travelAdvisory.tollInfo";
export const TOLL_PASSES = ["US_NY_EZPASSNY"];
const BIAS = { circle: { center: { latitude: 40.758, longitude: -73.9855 }, radius: 50000 } };
const PLACES_TIMEOUT_MS = 2500;
const ROUTES_TIMEOUT_MS = 3000;
const SPLIT_INSTANCE = 120;
const MAX_ITEMS = 5;
const MAX_URL = 16000;
const MAP_W = [120, 640];
const MAP_H = [80, 640];
const within = (n, [min, max]) => Number.isInteger(n) && n >= min && n <= max;
export const mapSize = (map) => (map && typeof map === "object" && within(map.width, MAP_W) && within(map.height, MAP_H) ? { width: map.width, height: map.height } : null);

const serverKey = () => String(process.env.GOOGLE_MAPS_SERVER_KEY || "").trim();
export const googleOn = () => Boolean(serverKey()) || googleMock();
const browserKey = () => String(process.env.GOOGLE_MAPS_BROWSER_KEY || "").trim();
const signingSecret = () => String(process.env.GOOGLE_MAPS_SIGNING_SECRET || "").trim();
export const mapOn = () => googleMock() || Boolean(browserKey() && signingSecret());
export const mapJsOn = () => mapMock() || (process.env.GOOGLE_MAPS_JS === "on" && Boolean(browserKey()));

export function mapJs() {
  if (mapMock()) return { src: `/__maps-mock${process.env.MAP_MOCK === "load" ? "-missing" : ""}.js?callback=nlrMap${process.env.MAP_MOCK === "auth" ? "&fail=auth" : ""}` };
  return { src: `${MAPS_JS_URL}?${new URLSearchParams({ key: browserKey(), v: "weekly", loading: "async", libraries: "maps", language: "en", region: "US", callback: "nlrMap" })}` };
}
const DOWN_MS = 300000;
let downUntil = 0;
export const googleUp = () => googleOn() && Date.now() > downUntil;

async function call(url, init, timeout, mark = true) {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) {
      if (mark && (res.status >= 500 || res.status === 403 || res.status === 429)) downUntil = Date.now() + DOWN_MS;
      return { ok: false, status: res.status };
    }
    if (mark) downUntil = 0;
    return { ok: true, body: await res.json() };
  } catch {
    if (mark) downUntil = Date.now() + DOWN_MS;
    return { ok: false, status: 0 };
  }
}

const text = (value) => (value && typeof value.text === "string" ? value.text : "");

function suggestion(prediction) {
  const format = prediction.structuredFormat || {};
  const main = format.mainText ? text(format.mainText) : text(prediction.text);
  const matches = format.mainText && Array.isArray(format.mainText.matches) ? format.mainText.matches : [];
  return {
    id: prediction.placeId,
    main,
    mainMatches: matches.map((match) => [Number(match.startOffset) || 0, Number(match.endOffset) || 0]),
    secondary: text(format.secondaryText),
    types: Array.isArray(prediction.types) ? prediction.types.filter((type) => typeof type === "string") : [],
  };
}

export async function autocomplete(input, session) {
  if (googleMock()) return { ok: true, items: mockSuggest(input) };
  const key = serverKey();
  if (!key) return { ok: false, status: 0 };
  const body = { input, sessionToken: session, includedRegionCodes: ["us", "ca"], languageCode: "en", regionCode: "us", locationBias: BIAS };
  const result = await call(
    AUTOCOMPLETE_URL,
    { method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": SUGGEST_MASK }, body: JSON.stringify(body) },
    PLACES_TIMEOUT_MS,
  );
  if (!result.ok) return result;
  const list = result.body && Array.isArray(result.body.suggestions) ? result.body.suggestions : [];
  const items = list
    .map((entry) => entry && entry.placePrediction)
    .filter((prediction) => prediction && typeof prediction.placeId === "string")
    .slice(0, MAX_ITEMS)
    .map(suggestion);
  return { ok: true, items };
}

export async function placeDetails(id, session) {
  if (googleMock()) {
    const details = mockDetails(id);
    return details ? { ok: true, details } : { ok: false, status: 404 };
  }
  const key = serverKey();
  if (!key) return { ok: false, status: 0 };
  const query = new URLSearchParams(session ? { sessionToken: session, languageCode: "en", regionCode: "us" } : { languageCode: "en", regionCode: "us" });
  const result = await call(
    `${DETAILS_URL}${encodeURIComponent(id)}?${query}`,
    { method: "GET", headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAILS_MASK } },
    PLACES_TIMEOUT_MS,
  );
  if (!result.ok) return result;
  return result.body && typeof result.body === "object" ? { ok: true, details: result.body } : { ok: false, status: 0 };
}

const point = (location) => {
  const lat = location && location.latLng && Number(location.latLng.latitude);
  const lng = location && location.latLng && Number(location.latLng.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};
const round6 = (value) => Math.round(value * 1e6) / 1e6;
export const spot = (location) => (location && [location.latitude, location.longitude].every((n) => typeof n === "number" && Number.isFinite(n)) ? { lat: round6(location.latitude), lng: round6(location.longitude) } : null);

export { tollCents };

const routeBody = (waypoints, intermediates, departure, tolls) => ({
  origin: waypoints[0],
  destination: waypoints[waypoints.length - 1],
  intermediates,
  travelMode: "DRIVE",
  routingPreference: "TRAFFIC_AWARE",
  departureTime: departure.toISOString(),
  languageCode: "en-US",
  units: "IMPERIAL",
  ...(tolls && { extraComputations: ["TOLLS"], routeModifiers: { vehicleInfo: { emissionType: "GASOLINE" }, tollPasses: TOLL_PASSES } }),
});

const SPENT = {};

function missed(reason, spent = false) {
  console.error("route-tolls", reason);
  return spent ? SPENT : null;
}

async function splitTolls(waypoints, departure, first) {
  const path = decodePath(first.polyline);
  if (path.length < 2) return null;
  const stops = waypoints.length > 2 && first.points.length === waypoints.length ? first.points.slice(1, -1) : [];
  if (stops.length !== waypoints.length - 2 || !stops.every(Array.isArray)) return missed("stop");
  const plan = tollPlan(path, stops);
  if (plan.reason) return plan.reason === "none" ? null : missed(plan.reason);
  if (!instanceBudget("route-split", SPLIT_INSTANCE)) return missed("budget", true);
  const intermediates = plan.marks.map((mark) => (mark.cut ? { location: { latLng: { latitude: mark.cut.latitude, longitude: mark.cut.longitude }, heading: mark.cut.heading } } : waypoints[mark.stop + 1]));
  const body = routeBody(waypoints, intermediates, departure, true);
  const key = serverKey();
  const headers = { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": SPLIT_MASK };
  const result = googleMock() ? { ok: true, body: mockSplit(body) } : key ? await call(ROUTES_URL, { method: "POST", headers, body: JSON.stringify(body) }, ROUTES_TIMEOUT_MS, false) : { ok: false, status: 0 };
  if (!result.ok) return missed(`google ${result.status}`, true);
  const route = result.body && Array.isArray(result.body.routes) ? result.body.routes[0] : null;
  const priced = priceSplit(plan, route, departure, first.meters);
  return priced.reason ? missed(priced.detail ? `${priced.reason} ${priced.detail}` : priced.reason) : priced.cents;
}

const fallback = async (waypoints, departure, tolls, first) => (tolls === null ? splitTolls(waypoints, departure, first) : tolls);

function withReturn(cents, polyline, arrival) {
  if (!Number.isInteger(cents)) return cents;
  const extra = returnCents(decodePath(polyline), arrival);
  if (extra === null) console.error("route-tolls", "return stale");
  return cents + (extra || 0);
}

async function freeRoute(waypoints, key) {
  const body = { origin: waypoints[0], destination: waypoints[waypoints.length - 1], intermediates: waypoints.slice(1, -1), travelMode: "DRIVE", routingPreference: "TRAFFIC_UNAWARE", languageCode: "en-US", units: "IMPERIAL" };
  const result = await call(ROUTES_URL, { method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FREE_MASK }, body: JSON.stringify(body) }, ROUTES_TIMEOUT_MS);
  if (!result.ok) return result;
  const route = result.body && Array.isArray(result.body.routes) ? result.body.routes[0] : null;
  const seconds = route ? parseFloat(String(route.duration || "")) : NaN;
  const meters = route ? Number(route.distanceMeters) : NaN;
  if (!Number.isFinite(seconds) || !Number.isFinite(meters)) return { ok: false, status: 0, none: true };
  return { ok: true, minutes: Math.ceil(seconds / 60), miles: Math.round((meters / 1609.344) * 10) / 10 };
}

export async function computeRoute(waypoints, departure, size, tolls = true, unaware = false) {
  if (googleMock() && unaware) return { ok: true, mock: true, ...mockFree(waypoints) };
  if (unaware) {
    const key = serverKey();
    return key && waypoints.length >= 2 ? freeRoute(waypoints, key) : { ok: false, status: 0 };
  }
  if (googleMock()) {
    const { travelAdvisory, ...route } = mockRoute(size, waypoints, departure);
    const arrival = new Date(departure.getTime() + route.minutes * 60000);
    const cents = tolls && withReturn(await fallback(waypoints, departure, tollCents({ travelAdvisory }), { polyline: route.polyline, points: route.points || [], meters: route.miles * 1609.344 }), route.polyline, arrival);
    if (cents === SPENT) return { ok: false, status: 429 };
    return { ok: true, mock: true, ...route, ...(tolls && { tolls: cents }) };
  }
  const key = serverKey();
  if (!key || waypoints.length < 2) return { ok: false, status: 0 };
  const body = routeBody(waypoints, waypoints.slice(1, -1), departure, tolls);
  const result = await call(
    ROUTES_URL,
    { method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": tolls ? `${ROUTE_MASK},${TOLL_MASK}` : ROUTE_MASK }, body: JSON.stringify(body) },
    ROUTES_TIMEOUT_MS,
  );
  if (!result.ok) return result;
  const route = result.body && Array.isArray(result.body.routes) ? result.body.routes[0] : null;
  const seconds = route ? parseFloat(String(route.duration || "")) : NaN;
  const meters = route ? Number(route.distanceMeters) : NaN;
  if (!Number.isFinite(seconds) || !Number.isFinite(meters)) return { ok: false, status: 0, none: true };
  const legs = Array.isArray(route.legs) ? route.legs : [];
  const polyline = route.polyline && typeof route.polyline.encodedPolyline === "string" ? route.polyline.encodedPolyline : "";
  const points = legs.length ? [...legs.map((item) => point(item.startLocation)), point(legs[legs.length - 1].endLocation)].map((item) => item && [round6(item.lat), round6(item.lng)]) : [];
  const cents = tolls && withReturn(await fallback(waypoints, departure, legs.some((item) => tollCents(item) === null) ? null : tollCents(route), { polyline, points, meters }), polyline, new Date(departure.getTime() + seconds * 1000));
  if (cents === SPENT) return { ok: false, status: 429 };
  return {
    ok: true,
    minutes: Math.ceil(seconds / 60),
    miles: Math.round((meters / 1609.344) * 10) / 10,
    ...(tolls && { tolls: cents }),
    polyline,
    start: legs.length ? point(legs[0].startLocation) : null,
    end: legs.length ? point(legs[legs.length - 1].endLocation) : null,
    points,
  };
}

async function geocode(path, mask) {
  const key = serverKey();
  if (!key) return { ok: false, status: 0 };
  return call(`${GEOCODE_URL}${path}?${new URLSearchParams({ languageCode: "en", regionCode: "us" })}`, { method: "GET", headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": mask } }, PLACES_TIMEOUT_MS);
}

export async function reverseGeocode(lat, lng) {
  if (googleMock()) return { ok: true, results: mockReverse(lat, lng) };
  const result = await geocode(`location/${round6(lat)},${round6(lng)}`, REVERSE_MASK);
  if (!result.ok) return result;
  return { ok: true, results: result.body && Array.isArray(result.body.results) ? result.body.results : [] };
}

export async function geocodeAddress(text) {
  if (googleMock()) return mockLocate(text);
  const result = await geocode(`address/${encodeURIComponent(text)}`, "results.location");
  if (!result.ok) return result;
  const first = result.body && Array.isArray(result.body.results) ? result.body.results[0] : null;
  const location = first && spot(first.location);
  return location ? { ok: true, location } : { ok: false, status: 0 };
}

export async function geocodePlace(id) {
  if (googleMock()) return mockLocate(id);
  const result = await geocode(`places/${encodeURIComponent(id)}`, "location");
  if (!result.ok) return result;
  const location = result.body && spot(result.body.location);
  return location ? { ok: true, location } : { ok: false, status: 0 };
}

const SPOT_FIELDS = ["location", "granularity", "types", "viewport", "bounds"];

function boxSize(box) {
  const low = box && spot(box.low);
  const high = box && spot(box.high);
  if (!low || !high) return 0;
  return Math.hypot((high.lat - low.lat) * 111195, (high.lng - low.lng) * 111195 * Math.cos((low.lat * Math.PI) / 180)) / 2;
}

export async function locateSpot(place, text) {
  if (googleMock()) return { ...mockLocate(place || text), granularity: "ROOFTOP", types: [], size: 0 };
  const result = await (place ? geocode(`places/${encodeURIComponent(place)}`, SPOT_FIELDS.join()) : geocode(`address/${encodeURIComponent(text)}`, SPOT_FIELDS.map((name) => `results.${name}`).join()));
  if (!result.ok) return result;
  const found = place ? result.body : result.body && Array.isArray(result.body.results) ? result.body.results[0] : null;
  const location = found && spot(found.location);
  if (!location) return { ok: false, status: 0 };
  return { ok: true, location, granularity: String(found.granularity || ""), types: Array.isArray(found.types) ? found.types.map(String) : [], size: boxSize(found.bounds) || boxSize(found.viewport) };
}

export function signUrl(url, secret) {
  const resource = url.slice(url.indexOf("/", url.indexOf("//") + 2));
  const key = Buffer.from(String(secret).replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const signature = createHmac("sha1", key).update(resource).digest("base64").replace(/\+/g, "-").replace(/\//g, "_");
  return `${url}&signature=${signature}`;
}

const coordinate = (value) => String(Math.round(value * 1e6) / 1e6);

export function staticMapUrl(polyline, start, end, size, scale = 1) {
  const key = browserKey();
  const secret = signingSecret();
  const lines = [].concat(polyline).filter(Boolean);
  if (!key || !secret || !lines.length || !start || !end || !size) return "";
  const marker = (label, { lat, lng }) => `&markers=size:mid%7Clabel:${label}%7C${coordinate(lat)},${coordinate(lng)}`;
  const paths = lines.map((line) => `&path=color:0x111111ff%7Cweight:5%7Cenc:${encodeURIComponent(line)}`).join("");
  const url = `${STATIC_URL}?size=${size.width}x${size.height}&scale=${scale}&format=png${paths}${marker("A", start)}${marker("B", end)}&key=${encodeURIComponent(key)}`;
  return url.length > MAX_URL && lines.length > 1 ? staticMapUrl(lines[0], start, end, size, scale) : signUrl(url, secret);
}

export function pointMapUrl(point, size, scale = 2, zoom = 15) {
  const key = browserKey();
  const secret = signingSecret();
  if (!key || !secret || !point || !size) return "";
  const at = `${coordinate(point.lat)},${coordinate(point.lng)}`;
  return signUrl(`${STATIC_URL}?size=${size.width}x${size.height}&scale=${scale}&format=png&center=${at}&zoom=${zoom}&markers=size:mid%7C${at}&key=${encodeURIComponent(key)}`, secret);
}

export function carMapUrl(car, pickup, size, scale = 2, zoom = 14) {
  const place = String(pickup || "").trim().slice(0, 200);
  if (!place) return pointMapUrl(car, size, scale, zoom);
  const key = browserKey();
  const secret = signingSecret();
  if (!key || !secret || !car || !size) return "";
  const at = `${coordinate(car.lat)},${coordinate(car.lng)}`;
  return signUrl(`${STATIC_URL}?size=${size.width}x${size.height}&scale=${scale}&format=png&markers=size:mid%7Ccolor:blue%7Clabel:P%7C${encodeURIComponent(place)}&markers=size:mid%7C${at}&key=${encodeURIComponent(key)}`, secret);
}

export function routeMap(results, size) {
  const [first] = results;
  if (!size || !first) return null;
  if (first.map) return first.map;
  const lines = results.map((item) => item.polyline);
  const src = staticMapUrl(lines, first.start, first.end, size, 1);
  return src ? { src, src2x: staticMapUrl(lines, first.start, first.end, size, 2), ...size } : null;
}
