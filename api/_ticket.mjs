import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { norm, ZONES, groundFor, groundLabel } from "./_places.mjs";
import { googleMock } from "./_http.mjs";

export const TICKET = /^v1\.[A-Za-z0-9_-]{20,512}\.[A-Za-z0-9_-]{43}$/;
export const ROUTE = /^r1\.[A-Za-z0-9_-]{20,400}\.[A-Za-z0-9_-]{43}$/;
export const TICKET_TTL = 21600;
const INFO = "nlr place ticket v1";
const SEAL_INFO = "nlr ride end seal v1";
const SKEW_S = 300;
const REGION = /^(?:\d{4}|[A-Z]{2})$/;
const REGIONED = ["outside", "hpn", "airport-other"];
const ZIP = /^\d{5}$/;

export function ticketKey() {
  const secret = String(process.env.PLACE_TICKET_SECRET || "").trim();
  if (secret.length >= 32) return Buffer.from(secret, "utf8");
  const server = String(process.env.GOOGLE_MAPS_SERVER_KEY || "").trim();
  if (server) return createHmac("sha256", server).update(INFO).digest();
  if (googleMock()) return createHmac("sha256", "nlr-mock-ticket").update(INFO).digest();
  return null;
}

export function sealKeys() {
  const stable = String(process.env.BOOKING_REF_SECRET || "").trim();
  const secret = String(process.env.PLACE_TICKET_SECRET || "").trim();
  const server = String(process.env.GOOGLE_MAPS_SERVER_KEY || "").trim();
  const keys = [
    stable ? createHmac("sha256", stable).update(SEAL_INFO).digest() : null,
    secret.length >= 32 ? Buffer.from(secret, "utf8") : null,
    server ? createHmac("sha256", server).update(INFO).digest() : null,
    googleMock() ? createHmac("sha256", "nlr-mock-ticket").update(INFO).digest() : null,
  ].filter(Boolean);
  return keys.filter((key, at) => keys.findIndex((other) => other.equals(key)) === at);
}

export function labelHash(label) {
  return createHash("sha256").update(norm(label)).digest("base64url").slice(0, 16);
}

const mac = (key, payload) => createHmac("sha256", key).update(`v1.${payload}`).digest("base64url");
const proofMac = (key, id, label) => createHmac("sha256", key).update(`p1.${id}.${labelHash(label)}`).digest("base64url");
const PROOF = /^[A-Za-z0-9_-]{43}$/;

export function placeProof(id, label) {
  const key = ticketKey();
  return key ? proofMac(key, id, label) : "";
}

export function proofOk(id, label, proof) {
  const key = ticketKey();
  if (!key || typeof proof !== "string" || !PROOF.test(proof)) return false;
  return timingSafeEqual(Buffer.from(proof), Buffer.from(proofMac(key, id, label)));
}

const spotOk = (spot) => Boolean(spot) && Number.isFinite(spot.lat) && Number.isFinite(spot.lng) && Math.abs(spot.lat) <= 90 && Math.abs(spot.lng) <= 180;
const SPOT_PLACES = 1e5;
const spotOf = (data) => (Array.isArray(data.l) && data.l.length === 2 && spotOk({ lat: data.l[0], lng: data.l[1] }) ? { at: { lat: data.l[0], lng: data.l[1] } } : {});

export function signTicket(id, zone, label, now, area = 0, region = "", zip = "", spot = null, ground = "") {
  const key = ticketKey();
  if (!key) return "";
  const level = area === 2 ? 2 : area ? 1 : 0;
  const data = { v: 1, id, z: zone, h: labelHash(label), t: Math.floor(Number(now) / 1000), ...(ground && { g: ground }), ...(level && { a: level }), ...(REGIONED.includes(zone) && !level && REGION.test(region) && { j: region }) };
  const signed = (fields) => {
    const payload = Buffer.from(JSON.stringify(fields)).toString("base64url");
    return `v1.${payload}.${mac(key, payload)}`;
  };
  const zipped = ZIP.test(zip) ? { p: zip } : {};
  const placed = REGIONED.includes(zone) && spotOk(spot) ? { l: [spot.lat, spot.lng].map((n) => Math.round(n * SPOT_PLACES) / SPOT_PLACES) } : {};
  return [signed({ ...data, ...zipped, ...placed }), signed({ ...data, ...zipped }), signed({ ...data, ...placed }), signed(data)].find((ticket) => TICKET.test(ticket)) || "";
}

export function verifyTicket(ticket, label, now) {
  const key = ticketKey();
  if (!key || typeof ticket !== "string" || !TICKET.test(ticket)) return null;
  const [, payload, given] = ticket.split(".");
  const expected = Buffer.from(mac(key, payload));
  if (!timingSafeEqual(Buffer.from(given), expected)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!data || data.v !== 1 || typeof data.id !== "string" || !data.id || typeof data.h !== "string" || !Number.isInteger(data.t)) return null;
  if (!ZONES.includes(data.z) || data.z === "unknown") return null;
  if (label !== null && data.h !== labelHash(label)) return null;
  const age = Math.floor(Number(now) / 1000) - data.t;
  return { id: data.id, zone: data.z, expired: age > TICKET_TTL || age < -SKEW_S, ...(typeof data.j === "string" && REGION.test(data.j) && { region: data.j }), ...(typeof data.p === "string" && ZIP.test(data.p) && { zip: data.p }), ...(data.a === 1 && { area: true }), ...(data.a === 2 && { town: true }), ...(typeof data.g === "string" && groundFor(data.g) && { ground: data.g }), ...spotOf(data) };
}

export function placeTicket(ticket, text, now) {
  const found = verifyTicket(ticket, text, now);
  const open = found ? null : verifyTicket(ticket, null, now);
  return found || (open && open.ground ? verifyTicket(ticket, groundLabel(text, open.ground), now) : null);
}

const routeMac = (key, payload) => createHmac("sha256", key).update(`r1.${payload}`).digest("base64url");

export function routeKey(from, to, departure, stops = []) {
  return createHash("sha256").update(JSON.stringify([from, ...stops, to, departure])).digest("base64url").slice(0, 22);
}

export const freeKey = (points) => routeKey(points[0], points[points.length - 1], "traffic-unaware", points.slice(1, -1));

export const routeRide = (key, tenths, minutes, tolls) => [key, tenths, minutes, ...(Number.isInteger(tolls) && tolls >= 0 ? [tolls] : [])];

export function signRoute(rides, now) {
  const key = ticketKey();
  if (!key || !rides.length) return "";
  const payload = Buffer.from(JSON.stringify({ t: Math.floor(Number(now) / 1000), l: rides })).toString("base64url");
  const token = `r1.${payload}.${routeMac(key, payload)}`;
  return ROUTE.test(token) ? token : "";
}

export function readRoute(token, now) {
  const rides = new Map();
  const key = ticketKey();
  if (!key || typeof token !== "string" || !ROUTE.test(token)) return rides;
  const [, payload, given] = token.split(".");
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(routeMac(key, payload)))) return rides;
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return rides;
  }
  if (!data || !Number.isInteger(data.t) || !Array.isArray(data.l)) return rides;
  const age = Math.floor(Number(now) / 1000) - data.t;
  if (age > TICKET_TTL || age < -SKEW_S) return rides;
  for (const ride of data.l) {
    if (Array.isArray(ride) && typeof ride[0] === "string" && [ride[1], ride[2]].every((n) => Number.isInteger(n) && n >= 0)) rides.set(ride[0], { tenths: ride[1], minutes: ride[2], at: data.t * 1000, ...(Number.isInteger(ride[3]) && ride[3] >= 0 && { tolls: ride[3] }) });
  }
  return rides;
}
