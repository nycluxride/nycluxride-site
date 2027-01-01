import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { CLASSES, VEHICLES, CLASS_DEFAULT_VEHICLE, BAG_SIZES, CHILD_SEATS, DOG_SIZES, MAX_BAGS, MAX_DOGS, AIRPORT_PLACES, AIRPORT_TOTALS, TIP_PERCENTS, ALL_IN_RATES, TRUE_NORTH_AREAS, HAMPTONS_ZIPS } from "./_rates.mjs";
import { FLIGHT, nycToUtc, clockChange, validDate, vehicleName, minHoursOf, classReason, rateKey, emailOk, bookingData, readInput, resolveTrip, checkTrip, priceTrip, dogParts, shownLines, applyCode, CODE_CLASSES, ZIP_ZONES, returnRide, returnEnds } from "./_trip.mjs";
import { CODE_TRIPS } from "./_codes.mjs";
import { classifyText, localById, norm, typedZip, AIRPORT_ZONES, TERMINALS, terminalOf, terminalFree, groundLabel, groundSaved, samePlace } from "./_places.mjs";
import { placeTicket, signTicket, sealKeys } from "./_ticket.mjs";
import { withTables, tables } from "./_book.mjs";
import { loadBook } from "./_prices.mjs";
import { readPhone } from "./_phone.mjs";
import { POLICY, LABELS as SITE_LABELS } from "./_copy.mjs";

export const editsOn = (env = process.env) => String(env.RIDE_EDITS || "").trim() === "on";

export class EditRefusal extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const ZONE = "America/New_York";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MINUTE_MS = 60000;
const AHEAD_DAYS = 400;
const BEFORE_BOOKED_DAYS = 2;
const SOON_MS = 2 * HOUR_MS;
const MOVE_MS = 3 * HOUR_MS;
const FAR_MS = 12 * HOUR_MS;
const NIGHT_HOUR = 6;
export const MANUAL_BACK_MS = 2 * HOUR_MS;
const LINK_DAYS = 6;
const PLACE_MIN = 3;
const PLACE_MAX = 200;
const NAME_MIN = 2;
const NAME_MAX = 80;
const SIGN_MAX = 45;
const NOTES_MAX = 500;
const PASSENGERS_MAX = 60;
const HOURS_MAX = 24;
const CONTACTS = ["whatsapp", "text", "call", "email", "phone"];
const ENDS = ["from", "stop1", "stop2", "to"];
const RETURN_ENDS = ["return_from", "return_to"];
const PARTNER = { return_from: "to", return_to: "from" };
const BOROUGHS = ["manhattan", "brooklyn", "queens", "bronx", "staten-island"];
const LEG_ONE = ["pickup_at", "stop1_text", "stop2_text", "flight", "sign_name", "meet_greet"];
const LEG_TWO = ["return_at", "return_flight", "return_from_text", "return_to_text", "return_direction", "return_airport"];
const DRIVE_KEYS = ["pickup_at", "return_at", "from_text", "stop1_text", "stop2_text", "to_text"];
const LIVE = ["on_the_way", "arrived", "onboard"];
const OLDER = ["from_zone", "stop1_zone", "stop2_zone", "to_zone", "from_place", "to_place", "infant_seats", "toddler_seats", "booster_seats", "child_seats"];
const ZIP = /^\d{5}$/;
const RIDE_HEAD = /^\d{1,9} \d{1,9} \d{1,9} \d{1,9} \d{1,9} \d{1,5} [ftx][ftx]$/;
const META_MAX = 500;
const zipOk = (zip) => ZIP.test(String(zip || "")) || zip === "none";
export const PRICE_KEYS = ["pickup_at", "return_at", "from_text", "to_text", "stop1_text", "stop2_text", "hours", "car_class", "vehicle", "meet_greet", "child_seats", "dogs", "return_from_text", "return_to_text"];
export const RIDER_KEYS = ["pickup_at", "return_at", "from_text", "to_text", "stop1_text", "stop2_text", "flight", "return_flight", "hours", "car_class", "vehicle", "vehicle_name", "passengers", "bags",
  "child_seats", "dogs", "meet_greet", "sign_name", "passenger_name", "passenger_phone", "return_from_text", "return_to_text"];
export const DRIVER_KEYS = ["pickup_at", "return_at", "from_text", "to_text", "stop1_text", "stop2_text", "flight", "return_flight", "hours", "passengers", "bags", "child_seats", "dogs",
  "meet_greet", "sign_name", "rider_name", "rider_phone", "passenger_name", "passenger_phone", "notes", "vehicle_name", "return_from_text", "return_to_text"];
export const driverLegs = (plan) => plan.legs.filter((n) => plan.changed.some((k) => DRIVER_KEYS.includes(k) && !(n === 1 ? LEG_TWO : LEG_ONE).includes(k)));
const SHOWN = ["pickup_at", "return_at", "from_text", "stop1_text", "stop2_text", "to_text", "return_from_text", "return_to_text", "flight", "return_flight", "hours", "vehicle_name", "passengers", "bags", "child_seats", "dogs",
  "meet_greet", "sign_name", "passenger_name", "passenger_phone", "rider_name", "rider_phone", "rider_email", "contact_by", "notes"];
const LABELS = {
  pickup_at: "Pickup time", return_at: "Return time", from_text: "Pickup", stop1_text: "Stop 1", stop2_text: "Stop 2", to_text: "Drop-off", flight: "Flight",
  return_flight: "Return flight", return_from_text: "Return pickup", return_to_text: "Return drop-off", hours: "Hours", vehicle_name: "Car", passengers: "Passengers", bags: "Bags", child_seats: "Child seats", dogs: "Pets",
  meet_greet: "Meet and greet", sign_name: "Name on the sign", passenger_name: "Passenger name", passenger_phone: "Passenger mobile", rider_name: "Rider name",
  rider_phone: "Rider mobile", rider_email: "Rider email", contact_by: "Contact by", notes: "Notes",
};
const CONTACT_WORDS = { whatsapp: "WhatsApp", text: "Text", call: "Call", email: "Email", phone: "Phone" };
const BAG_WORDS = { large: ["large bag", "large bags"], medium: ["medium bag", "medium bags"], small: ["small bag", "small bags"] };
const CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const WALL = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const HOUR_OF = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", hourCycle: "h23" });
const DAY_WORDS = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric" });

const has = (object, key) => object && typeof object === "object" && Object.prototype.hasOwnProperty.call(object, key);
const bad = (code = "edit-bad", extra) => new EditRefusal(400, code, extra);
const clean = (value, max) => (typeof value === "string" ? Array.from(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim()).slice(0, max + 1).join("") : "");
const count = (value, low, high) => (Number.isInteger(value) && value >= low && value <= high ? value : NaN);
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "The driver";
export const dayOf = (iso) => (iso ? DAY.format(new Date(iso)) : "");
export const wallOf = (iso) => {
  if (!iso) return ["", ""];
  const parts = Object.fromEntries(WALL.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return [`${parts.year}-${parts.month}-${parts.day}`, `${parts.hour}:${parts.minute}`];
};
const iso = (date, time) => nycToUtc(date, time).toISOString();
const night = (at) => Number(HOUR_OF.format(new Date(at))) < NIGHT_HOUR;
const far = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) >= FAR_MS;
const span = (ms) => (ms < 2 * DAY_MS ? `${Math.round(ms / HOUR_MS)} hours` : `${Math.round(ms / DAY_MS)} days`);
const sealWith = (key, end, place, zone, text, zip = "") => createHmac("sha256", key).update(JSON.stringify(["nlr ride end v1", end, place, zone, text, ...(zip ? [zip] : [])])).digest("base64url");
const sealOf = (end, place, zone, text, zip = "") => {
  const [key] = sealKeys();
  return key ? sealWith(key, end, place, zone, text, zip) : "";
};
const sealAge = (end, value, text) => {
  if (!value || typeof value !== "object" || typeof value.seal !== "string") return -1;
  const given = Buffer.from(value.seal);
  return sealKeys().findIndex((key) => {
    const want = Buffer.from(sealWith(key, end, value.place, value.zone, text, value.zip));
    return want.length === given.length && timingSafeEqual(want, given);
  });
};
const sealed = (end, value, text) => sealAge(end, value, text) >= 0;
const same = (a, b) => (a ?? null) === (b ?? null) || (a && b && typeof a === "string" && typeof b === "string" && Date.parse(a) === Date.parse(b) && /T/.test(a) && /T/.test(b));

export function countsOf(text, sizes) {
  const out = Object.fromEntries(sizes.map((k) => [k, 0]));
  if (!text) return out;
  for (const part of String(text).split(/, | and /)) {
    const m = new RegExp(`^([1-9]\\d*) (${sizes.join("|")})(?: (?:bags?|seats?|dogs?))?(?: \\d+)?$`).exec(part.trim());
    if (!m) return null;
    out[m[2]] += Number(m[1]);
  }
  return out;
}

export function countsText(counts, sizes, words) {
  return sizes.filter((k) => counts[k] > 0).map((k) => (words ? `${counts[k]} ${words[k][counts[k] === 1 ? 0 : 1]}` : `${counts[k]} ${k}`)).join(", ") || null;
}

function countsInput(value, sizes, most, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw bad();
  const out = {};
  for (const k of sizes) {
    const n = value[k] === undefined || value[k] === "" ? 0 : count(Number(value[k]), 0, most);
    if (Number.isNaN(n)) throw bad("edit-bad", { field: `${name}_${k}` });
    out[k] = n;
  }
  return out;
}

export function phoneOf(value, field) {
  const raw = clean(value, 40);
  if (!raw) return null;
  const read = readPhone(raw, "US");
  const e164 = read.ok ? `+${read.text.replace(/\D/g, "")}` : "";
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) throw bad("phone-bad", { field });
  return e164;
}

export function zoneOf(b, end, saved) {
  if (has(saved, end) && saved[end] && saved[end].zone) return saved[end].zone;
  if (end === "from" && b.direction === "from-airport" && b.airport) return b.airport;
  if (end === "to" && b.direction === "to-airport" && b.airport) return b.airport;
  const text = b[`${end}_text`];
  return text ? classifyText(text).zone : "";
}

const terminalOnly = (text, current) => Boolean(current) && norm(text) !== norm(current) && terminalFree(text) === terminalFree(current) && (terminalOf(text) || terminalOf(current)) !== "";

export function terminalsOf(b, open = false) {
  const out = {};
  for (const end of ["from", "to"]) {
    const zone = b[`${end}_text`] ? zoneOf(b, end, (b.ends && typeof b.ends === "object" && b.ends) || {}) : "";
    if (Object.hasOwn(TERMINALS, zone)) out[end] = { airport: zone, terminal: terminalOf(b[`${end}_text`]), ...(open && { open: [...TERMINALS[zone]] }) };
  }
  return out;
}

export function placeOf(value, current, now = Date.now(), zone = "") {
  if (value === null) return { text: null };
  if (!value || typeof value !== "object") throw bad();
  const text = clean(value.text, PLACE_MAX);
  if (!text) return { text: null };
  if (Array.from(text).length < PLACE_MIN || Array.from(text).length > PLACE_MAX) throw bad("place-pick");
  if (Object.hasOwn(TERMINALS, zone) && terminalOnly(text, current) && !(typeof value.ticket === "string" && value.ticket)) return { text, kept: true };
  if (typeof value.ticket === "string" && value.ticket) {
    const ticket = placeTicket(value.ticket, text, now);
    if (!ticket || ticket.expired) throw bad("place-pick");
    return { text: groundLabel(text, ticket.ground), end: { zone: ticket.zone, place: ticket.id, ...(ticket.region && { region: ticket.region }), ...(ticket.zip ? { zip: ticket.zip } : !typedZip(text) && { zip: "none" }) } };
  }
  const known = typeof value.id === "string" ? localById(value.id) : null;
  if (known && norm(known.label) === norm(text)) return { text, end: { zone: known.zone, place: known.id } };
  const named = classifyText(text);
  if (named.id && localById(named.id) && [localById(named.id).label, ...localById(named.id).aliases].some((name) => norm(name) === norm(text))) return { text, end: { zone: named.zone, place: named.id } };
  if (current && norm(current) === norm(text)) return { text: current };
  throw bad("place-pick");
}

export function planEdit(b, input, now = Date.now()) {
  if (b.state !== "confirmed") throw new EditRefusal(409, "booking-closed");
  const f = input && input.fields && typeof input.fields === "object" && !Array.isArray(input.fields) ? input.fields : null;
  if (!f) throw bad();
  const hourly = b.service === "hourly";
  const next = { ...b };
  const ends = {};
  const placed = {};
  const kept = [];
  if (has(f, "date") || has(f, "time")) {
    const [day, clock] = wallOf(b.pickup_at);
    const date = has(f, "date") ? clean(f.date, 10) : day;
    const time = has(f, "time") ? clean(f.time, 5) : clock;
    if (!validDate(date) || !TIME.test(time) || clockChange(date, time)) throw bad("bad-date", { field: "time" });
    next.pickup_at = iso(date, time);
  }
  if (has(f, "return")) {
    if (f.return === false) {
      next.return_at = null;
      next.return_flight = null;
    } else if (f.return !== true || hourly) throw bad();
  }
  if (has(f, "return_date") || has(f, "return_time")) {
    if (hourly || f.return === false) throw bad();
    const [day, clock] = wallOf(b.return_at);
    const date = has(f, "return_date") ? clean(f.return_date, 10) : day;
    const time = has(f, "return_time") ? clean(f.return_time, 5) : clock;
    if (!validDate(date) || !TIME.test(time) || clockChange(date, time)) throw bad("bad-date", { field: "return_time" });
    next.return_at = iso(date, time);
  }
  if (f.return === true && !next.return_at) throw bad("bad-date", { field: "return_time" });
  for (const end of ENDS) {
    if (!has(f, end)) continue;
    if (hourly && (end === "stop1" || end === "stop2")) throw bad();
    let found;
    try {
      found = placeOf(f[end], b[`${end}_text`], now, b[`${end}_text`] ? zoneOf(b, end, b.ends || {}) : "");
    } catch (error) {
      throw error.code === "place-pick" ? bad("place-pick", { field: end }) : error;
    }
    if (!found.text && end === "from") throw bad("place-pick");
    if (!found.text && end === "to" && !hourly) throw bad("place-pick");
    next[`${end}_text`] = end === "from" || end === "to" ? found.text || "" : found.text;
    if (found.kept) {
      kept.push(`${end}_text`);
      const saved = b.ends && b.ends[end];
      if (saved && sealed(end, saved, b[`${end}_text`])) ends[end] = { ...saved, seal: sealOf(end, saved.place, saved.zone, found.text, saved.zip) };
      continue;
    }
    placed[end] = true;
    if (found.end) ends[end] = { ...found.end, seal: sealOf(end, found.end.place, found.end.zone, found.text, found.end.zip) };
    else if (!found.text) ends[end] = null;
  }
  returnRoute(b, f, next, ends, now);
  for (const end of [...ENDS, ...RETURN_ENDS]) {
    const saved = b.ends && b.ends[end];
    const text = b[`${end}_text`] || "";
    if (has(ends, end) || !saved || !same(b[`${end}_text`], next[`${end}_text`]) || sealAge(end, saved, text) < 1) continue;
    ends[end] = { ...saved, seal: sealOf(end, saved.place, saved.zone, text, saved.zip) };
  }
  next.zips = Object.fromEntries(Object.entries(b.zips && typeof b.zips === "object" ? b.zips : {}).filter(([end, zip]) => [...ENDS, ...RETURN_ENDS].includes(end) && zipOk(zip) && same(b[`${end}_text`], next[`${end}_text`])));
  if (has(f, "flight")) next.flight = flightOf(f.flight, "flight");
  if (has(f, "return_flight")) next.return_flight = flightOf(f.return_flight, "return_flight");
  if (has(f, "hours")) {
    if (!hourly) throw bad();
    next.hours = count(Number(f.hours), 1, HOURS_MAX);
    if (Number.isNaN(next.hours)) throw bad("edit-bad", { field: "hours" });
  }
  if (has(f, "class") || has(f, "vehicle")) {
    const cls = has(f, "class") ? f.class : b.car_class;
    if (!has(CLASSES, cls)) throw bad();
    const wanted = has(f, "vehicle") ? f.vehicle : b.vehicle;
    const fits = (key) => has(VEHICLES, key) && VEHICLES[key].cls === cls;
    const vehicle = cls === "sprinter" || hourly ? (fits(wanted) ? wanted : CLASS_DEFAULT_VEHICLE[cls]) : null;
    if (has(f, "vehicle") && f.vehicle && !fits(f.vehicle)) throw bad();
    next.car_class = cls;
    next.vehicle = vehicle;
    next.vehicle_name = vehicleName(cls, vehicle || "") || CLASSES[cls].name;
  }
  if (has(f, "passengers")) {
    next.passengers = count(Number(f.passengers), 1, PASSENGERS_MAX);
    if (Number.isNaN(next.passengers)) throw bad("edit-bad", { field: "passengers" });
  }
  if (has(f, "bags")) next.bags = countsText(countsInput(f.bags, BAG_SIZES, MAX_BAGS, "bags"), BAG_SIZES, BAG_WORDS);
  if (has(f, "seats")) next.child_seats = countsText(countsInput(f.seats, CHILD_SEATS, PASSENGERS_MAX, "seats"), CHILD_SEATS);
  if (has(f, "dogs")) next.dogs = countsText(countsInput(f.dogs, DOG_SIZES, MAX_DOGS, "dogs"), DOG_SIZES);
  const seats = countsOf(next.child_seats, CHILD_SEATS);
  if (seats && Object.values(seats).reduce((sum, n) => sum + n, 0) > next.passengers) throw bad("seats-many", { field: "passengers" });
  if (has(f, "meet")) {
    if (typeof f.meet !== "boolean") throw bad();
    next.meet_greet = f.meet;
  }
  if (has(f, "sign_name")) next.sign_name = textOf(f.sign_name, SIGN_MAX);
  if (has(f, "notes")) next.notes = notesOf(f.notes);
  for (const name of ["rider_name", "passenger_name"]) {
    if (!has(f, name)) continue;
    const value = clean(f[name], NAME_MAX);
    if (value && (Array.from(value).length < NAME_MIN || Array.from(value).length > NAME_MAX)) throw bad("edit-invalid", { field: name });
    if (!value && name === "rider_name") throw bad("edit-invalid", { field: name });
    next[name] = value || (name === "rider_name" ? "" : null);
  }
  for (const name of ["rider_phone", "passenger_phone"]) if (has(f, name)) next[name] = phoneOf(f[name], name);
  if (has(f, "rider_email")) {
    const value = clean(f.rider_email, 254).toLowerCase();
    if (value && !emailOk(value)) throw bad("edit-invalid", { field: "rider_email" });
    next.rider_email = value || null;
  }
  if (has(f, "contact_by")) {
    if (f.contact_by !== null && !CONTACTS.includes(f.contact_by)) throw bad();
    next.contact_by = f.contact_by || null;
  }
  const pickup = Date.parse(next.pickup_at);
  if (pickup > now + AHEAD_DAYS * DAY_MS || pickup < Date.parse(b.booked_at) - (b.source === "manual" ? MANUAL_BACK_MS : BEFORE_BOOKED_DAYS * DAY_MS)) throw bad("bad-date", { field: "time" });
  const finished = (n) => ((b.legs || []).find((item) => item.leg === n) || {}).status === "completed";
  if (b.source === "manual" && !same(b.pickup_at, next.pickup_at) && pickup < now - MANUAL_BACK_MS && !finished(1)) throw bad("manual-past", { field: "time" });
  if (b.source === "manual" && next.return_at && !same(b.return_at, next.return_at) && Date.parse(next.return_at) < now - MANUAL_BACK_MS && !finished(2)) throw bad("manual-past", { field: "return_time" });
  if (next.return_at && Date.parse(next.return_at) <= pickup) throw bad("return-before", { field: "return_time" });
  if (next.return_at && Date.parse(next.return_at) > now + AHEAD_DAYS * DAY_MS) throw bad("bad-date", { field: "return_time" });
  const flatCar = (row) => Boolean(has(AIRPORT_TOTALS[rateKey(row.car_class, row.vehicle)], row.airport));
  if (!hourly && (Object.keys(placed).length || flatCar(b) !== flatCar(next))) {
    const saved = { ...(b.ends || {}), ...ends };
    const from = zoneOf(next, "from", saved);
    const to = zoneOf(next, "to", saved);
    const fromAirport = AIRPORT_ZONES.includes(from);
    const toAirport = AIRPORT_ZONES.includes(to);
    next.direction = fromAirport && !toAirport ? "from-airport" : toAirport && !fromAirport ? "to-airport" : null;
    next.airport = fromAirport ? from : toAirport ? to : null;
    const other = fromAirport ? to : from;
    const flat = next.direction && AIRPORT_PLACES.includes(next.airport) && flatCar(next) && !next.stop1_text && !next.stop2_text;
    next.service = flat && BOROUGHS.includes(other) ? "airport" : flat && !other ? b.service : "distance";
  }
  if (!next.return_at) Object.assign(next, { return_from_text: null, return_to_text: null, return_direction: null, return_airport: null });
  const fields = {};
  for (const key of ["pickup_at", "return_at", "from_text", "to_text", "stop1_text", "stop2_text", "flight", "return_flight", "service", "direction", "airport", "car_class", "vehicle",
    "vehicle_name", "hours", "passengers", "bags", "child_seats", "dogs", "meet_greet", "sign_name", "rider_name", "rider_phone", "rider_email", "passenger_name", "passenger_phone", "contact_by", "notes",
    "return_from_text", "return_to_text", "return_direction", "return_airport"]) {
    if (!same(b[key], next[key])) fields[key] = next[key] ?? null;
  }
  const changed = Object.keys(fields);
  if (!changed.length) throw new EditRefusal(409, "no-change");
  const hadReturn = Boolean(b.return_at) || Boolean(next.return_at);
  const legOne = changed.some((key) => !LEG_TWO.includes(key));
  const legTwo = hadReturn && changed.some((key) => !LEG_ONE.includes(key) && !(key === "from_text" && next.return_to_text) && !(key === "to_text" && next.return_from_text));
  const legs = [legOne ? 1 : 0, legTwo ? 2 : 0].filter(Boolean);
  const leg = (n) => (b.legs || []).find((item) => item.leg === n) || {};
  const record = legs.every((n) => leg(n).status === "completed");
  const changedEnds = Object.keys(ends).length ? ends : null;
  return { fields, ends: changedEnds, changed, kept: kept.filter((key) => changed.includes(key)), legs, record, next, removed: Boolean(b.return_at) && !next.return_at, added: !b.return_at && Boolean(next.return_at) };
}

function returnRoute(b, f, next, ends, now) {
  const asked = RETURN_ENDS.filter((end) => has(f, end));
  if (!asked.length && f.same_route !== true) return;
  if (b.service === "hourly" || !next.return_at || (asked.length && f.same_route === true)) throw bad();
  const route = { return_from: b.return_from_text || "", return_to: b.return_to_text || "" };
  for (const end of asked) {
    const current = b[`${end}_text`] || next[`${PARTNER[end]}_text`] || "";
    let found;
    try {
      found = placeOf(f[end], current, now, current ? zoneOf({ ...b, [`${end}_text`]: current }, end, b.ends || {}) : "");
    } catch (error) {
      throw error.code === "place-pick" ? bad("place-pick", { field: end }) : error;
    }
    if (!found.text) throw bad("place-pick", { field: end });
    route[end] = found.text;
    if (found.kept) {
      const saved = b.ends && b.ends[end];
      if (saved && sealed(end, saved, b[`${end}_text`] || "")) ends[end] = { ...saved, seal: sealOf(end, saved.place, saved.zone, found.text, saved.zip) };
      continue;
    }
    ends[end] = found.end ? { ...found.end, seal: sealOf(end, found.end.place, found.end.zone, found.text, found.end.zip) } : null;
  }
  const from = route.return_from || next.to_text || "";
  const to = route.return_to || next.from_text || "";
  if (f.same_route === true || (norm(from) === norm(next.to_text || "") && norm(to) === norm(next.from_text || ""))) {
    Object.assign(next, { return_from_text: null, return_to_text: null, return_direction: null, return_airport: null });
    for (const end of RETURN_ENDS) if (b.ends && b.ends[end]) ends[end] = null;
    return;
  }
  const saved = { ...(b.ends || {}), ...ends };
  const stored = (end) => (b.return_airport && b.return_direction === (end === "return_from" ? "from-airport" : "to-airport") ? b.return_airport : "");
  const zone = (end, text) => (has(saved, end) && saved[end] && saved[end].zone ? saved[end].zone : (!asked.includes(end) && stored(end)) || classifyText(text).zone);
  const fromZone = route.return_from ? zone("return_from", from) : zoneOf(next, "to", saved);
  const toZone = route.return_to ? zone("return_to", to) : zoneOf(next, "from", saved);
  const fromAirport = AIRPORT_ZONES.includes(fromZone);
  const toAirport = AIRPORT_ZONES.includes(toZone);
  Object.assign(next, {
    return_from_text: from, return_to_text: to,
    return_direction: fromAirport && !toAirport ? "from-airport" : toAirport && !fromAirport ? "to-airport" : null,
    return_airport: fromAirport ? fromZone : toAirport ? toZone : null,
  });
}

function flightOf(value, field) {
  const text = clean(value, 12).toUpperCase();
  if (!text) return null;
  if (!FLIGHT.test(text)) throw bad("flight", { field });
  return text;
}

function textOf(value, max) {
  const text = clean(value, max);
  if (Array.from(text).length > max) throw bad("edit-invalid");
  return text || null;
}

function notesOf(value) {
  if (typeof value !== "string") throw bad();
  const text = value.replace(/\r\n?/g, "\n").split("\n").map((line) => clean(line, NOTES_MAX)).filter(Boolean).join("\n");
  if (Array.from(text).length > NOTES_MAX) throw bad("edit-invalid");
  return text || null;
}

export function valueText(key, value, other) {
  if (value === null || value === undefined || value === "") return key === "return_at" ? "No return" : key === "to_text" ? "As directed" : "None";
  if (key === "pickup_at" || key === "return_at") return other && dayOf(other) === dayOf(value) && !night(value) && !night(other) && !far(value, other) ? CLOCK.format(new Date(value)) : WHEN.format(new Date(value));
  if (key === "meet_greet") return value ? "Yes" : "No";
  if (key === "contact_by") return CONTACT_WORDS[value] || String(value);
  if (key === "passenger_phone" || key === "rider_phone") return phoneShown(value);
  return String(value).replace(/, USA$/, "");
}

export function phoneShown(value) {
  const d = String(value || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return d ? `+${d}` : "";
}

export function changeRows(pairs) {
  return SHOWN.filter((key) => has(pairs, key)).map((key) => {
    const [was, now] = pairs[key];
    const moved = (key === "pickup_at" || key === "return_at") && was && now && dayOf(was) !== dayOf(now);
    const ride = key === "return_at" && !(was && now);
    const label = moved ? `${LABELS[key].replace(/ time$/, "")} day and time` : ride ? "Return ride" : LABELS[key];
    return { key, label, old: ride && !was ? "None" : valueText(key, was, now), new: ride && !now ? "None" : valueText(key, now, was) };
  });
}

const PARTNER_TEXT = { return_from_text: "to_text", return_to_text: "from_text" };
const routeOf = (row, key) => row[key] ?? (row.return_at ? row[PARTNER_TEXT[key]] ?? null : null);
export const pairsOf = (b, fields) => Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => {
  if (!has(PARTNER_TEXT, key)) return [[key, [b[key] ?? null, value]]];
  const pair = [routeOf(b, key), routeOf({ ...b, ...fields }, key)];
  return pair[0] === pair[1] ? [] : [[key, pair]];
}));
export const changeLines = (pairs) => changeRows(pairs).map((row) => `${row.label} ${row.old} to ${row.new}`);

export function driverLines(b, plan, busy = {}, now = Date.now()) {
  const out = [];
  const carMoved = plan.changed.includes("car_class") || plan.changed.includes("vehicle");
  const seen = driverLegs(plan);
  for (const leg of b.legs || []) {
    if (!leg.assignment_id || ["completed", "cancelled"].includes(leg.status)) continue;
    const first = firstName(leg.driver);
    const call = leg.driver_phone ? { call: leg.driver_phone } : {};
    if (plan.removed && leg.leg === 2) {
      out.push({ leg: 2, text: `${first} comes off the return ride${leg.link_issued_at ? " and his link stops" : ""}. Tell him after you save.`, tone: "warn" });
      continue;
    }
    if (!seen.includes(leg.leg)) continue;
    if (LIVE.includes(leg.status)) out.push({ leg: leg.leg, text: `${first} is on this ride now. Call him after you save.`, tone: "warn", ...call });
    else if (leg.link_issued_at) out.push({ leg: leg.leg, text: `${first} sees it when he opens his ride link. Send him the message after you save.` });
    else out.push({ leg: leg.leg, text: `${first} has no link yet. A new link shows the new details.` });
    if (carMoved) out.push({ leg: leg.leg, text: `Check ${first} has this car.`, tone: "warn" });
    for (const [key, words] of [["return_from_text", "New return pickup"], ["return_to_text", "New return drop-off"]]) {
      if (leg.leg === 2 && plan.changed.includes(key) && routeOf(b, key) !== routeOf(plan.next, key)) out.push({ leg: 2, text: `${words}: ${routeOf(plan.next, key)}` });
    }
    const start = Date.parse(leg.leg === 1 ? plan.next.pickup_at : plan.next.return_at);
    const hours = plan.next.hours || 2;
    const clash = (busy[leg.driver_id] || []).some((ride) => !(ride.booking_id === b.id && ride.leg === leg.leg) && Date.parse(ride.starts_at) < start + hours * HOUR_MS && Date.parse(ride.ends_at) > start);
    const moved = plan.changed.includes(leg.leg === 1 ? "pickup_at" : "return_at");
    if (clash && (moved || plan.changed.includes("hours"))) out.push({ leg: leg.leg, text: `${first} has another ride at this time.`, tone: "warn" });
    if (moved && leg.link_issued_at && start > Date.parse(leg.link_issued_at) + LINK_DAYS * DAY_MS) out.push({ leg: leg.leg, text: `If the code runs out before ${first} opens the link, press Send code again. If the link then goes 7 days without being opened, make a new link.`, tone: "warn" });
  }
  return out;
}

export function driveWanted(b, plan) {
  const n = plan.next;
  if (!n.return_at || (b.legs || []).some((item) => item.status === "completed")) return false;
  if (!plan.added && !plan.changed.some((key) => DRIVE_KEYS.includes(key))) return false;
  return Date.parse(n.return_at) - Date.parse(n.pickup_at) < DAY_MS;
}

export function rideWarnings(b, plan, now = Date.now(), { times = true, minutes = null } = {}) {
  const n = plan.next;
  const out = [];
  const live = (leg) => {
    const found = (b.legs || []).find((item) => item.leg === leg);
    return !found || found.status !== "completed";
  };
  for (const [key, leg, word] of times ? [["pickup_at", 1, "pickup"], ["return_at", 2, "return"]] : []) {
    if (!plan.changed.includes(key) || !n[key]) continue;
    const at = Date.parse(n[key]);
    if (!live(leg)) {
      if (at < now && b[key] && Math.abs(at - Date.parse(b[key])) > SOON_MS) out.push(`The new ${word} time is in the past. Check AM or PM.`);
      continue;
    }
    if (at < now) out.push(`The new ${word} time is in the past.`);
    else if (at < now + SOON_MS) out.push(`The new ${word} is less than 2 hours away.`);
    if (at >= now && night(at)) out.push(`The new ${word} is at ${CLOCK.format(new Date(at))} on ${DAY_WORDS.format(new Date(at))}. Check the day and AM or PM.`);
    if (b[key] && far(n[key], b[key])) out.push(`The ${word} moves ${span(Math.abs(at - Date.parse(b[key])))} ${at < Date.parse(b[key]) ? "earlier" : "later"}.`);
  }
  if (Number.isFinite(minutes) && driveWanted(b, plan) && Date.parse(n.return_at) < Date.parse(n.pickup_at) + minutes * MINUTE_MS) out.push("The return pickup is before the first ride arrives. Check the return time.");
  if (plan.added || plan.changed.some((key) => ["from_text", "to_text"].includes(key))) if (n.return_at) out.push(`The return goes from ${String(n.to_text || "").replace(/, USA$/, "")} to ${String(n.from_text || "").replace(/, USA$/, "")}.`);
  const spot = (end) => {
    const found = plan.ends && has(plan.ends, end) ? plan.ends[end] : (b.ends || {})[end];
    return { text: n[`${end}_text`] || "", place: (found && found.place) || "" };
  };
  if (n.service !== "hourly" && !n.stop1_text && !n.stop2_text && plan.changed.some((key) => ["from_text", "to_text", "stop1_text", "stop2_text"].includes(key)) && samePlace(spot("from"), spot("to"))) out.push("Pickup and drop-off are the same place.");
  const trip = {
    trip_type: n.service === "hourly" ? "hour" : "one", passengers: String(n.passengers || 1), hours: String(n.hours || ""), class: n.car_class, vehicle: n.vehicle || CLASS_DEFAULT_VEHICLE[n.car_class] || "",
    bags: Object.fromEntries(Object.entries(countsOf(n.bags, BAG_SIZES) || {}).map(([k, v]) => [k, String(v)])),
    seats: Object.fromEntries(Object.entries(countsOf(n.child_seats, CHILD_SEATS) || {}).map(([k, v]) => [k, String(v)])), legs: [],
  };
  const fits = ["passengers", "bags", "child_seats", "car_class", "vehicle", "hours"].some((key) => plan.changed.includes(key));
  if (fits && has(CLASSES, n.car_class)) {
    const why = classReason(trip, n.car_class);
    if (why === "seats") out.push(`${n.passengers} passengers may not fit in this car.`);
    if (why === "too-many-bags") out.push("The bags may not fit in this car.");
    if (why === "min-hours") out.push(`This car is booked for at least ${minHoursOf(trip.vehicle)} hours.`);
    if (["child-seats", "adult", "one-adult"].includes(why)) out.push("Check the child seats fit with the passengers.");
  }
  return out;
}

export function reuseOf(b, plan) {
  const rider = plan.changed.some((key) => ["rider_name", "rider_phone"].includes(key));
  const done = (b.legs || []).some((leg) => leg.status === "completed");
  const moved = plan.changed.some((key) => ["service", "from_text", "to_text"].includes(key))
    || (plan.changed.includes("pickup_at") && Math.abs(Date.parse(plan.next.pickup_at) - Date.parse(b.pickup_at)) >= MOVE_MS);
  return [rider, done, moved].filter(Boolean).length >= 2;
}

const metaWall = (iso, key) => (iso ? wallOf(iso)[key === "date" ? 0 : 1] : "");
const mergeParts = (text, saved, key, pattern) => {
  const parts = new Map((typeof text === "string" && text ? text.split(", ") : []).map((part) => pattern.exec(part)).filter(Boolean).map((m) => [m[1], m[2]]));
  for (const [end, value] of Object.entries(saved || {})) {
    if (value && value[key]) parts.set(end, value[key]);
    else parts.delete(end);
  }
  return ENDS.filter((end) => parts.has(end)).map((end) => `${end} ${parts.get(end)}`).join(", ");
};

const partsOf = (data, key) => ENDS.filter((end) => data[`${end}_${key}`]).map((end) => `${end} ${data[`${end}_${key}`]}`).join(", ");

function placeParts(data, ends, zips) {
  const places = [];
  const coded = [];
  for (const end of ENDS) {
    const saved = has(ends, end) ? ends[end] : undefined;
    const place = saved === undefined ? data[`${end}_place`] : saved && saved.place;
    if (!place) continue;
    places.push(`${end} ${place}`);
    const zip = [saved === undefined ? data[`${end}_zip`] : saved.zip, zips && zips[end]].find(zipOk);
    if (zip) coded.push(`${end} zip ${zip}`);
  }
  return [...places, ...coded].join(", ");
}

function trustedEnds(base, row) {
  const saved = row.ends && typeof row.ends === "object" ? row.ends : {};
  const out = {};
  for (const end of ENDS) {
    const text = row[`${end}_text`] || "";
    if (has(saved, end)) out[end] = saved[end] && sealed(end, saved[end], text) ? saved[end] : null;
    else if (text.trim() !== String(base[`${end}_text`] || "").trim() && !terminalOnly(text, String(base[`${end}_text`] || ""))) out[end] = null;
  }
  return out;
}

const within = (head, parts) => parts.reduce((text, part) => (text && `${text}, ${part}`.length <= META_MAX ? `${text}, ${part}` : text || (part.length <= META_MAX ? part : "")), head);

function returnParts(base, row) {
  const head = String(base.return_ride || "").split("\n")[0];
  const line = RIDE_HEAD.test(head) ? head : "";
  const own = Boolean(row.return_at && row.return_from_text && row.return_to_text);
  if (!own) return { ride: line, zones: [], places: [] };
  const was = returnEnds(base);
  const saved = row.ends && typeof row.ends === "object" ? row.ends : {};
  const zips = row.zips && typeof row.zips === "object" ? row.zips : {};
  const zones = [];
  const places = [];
  for (const [end, text, old] of [["return_from", row.return_from_text, was && was.own ? was.from : null], ["return_to", row.return_to_text, was && was.own ? was.to : null]]) {
    const kept = has(saved, end) ? (saved[end] && sealed(end, saved[end], text) ? saved[end] : null) : old && old.text.trim() === String(text).trim() ? old : null;
    if (!kept) continue;
    if (kept.zone) zones.push(`${end} ${kept.zone}`);
    if (kept.place) {
      places.push(`${end} ${kept.place}`);
      const zip = [kept.zip, zips[end]].find(zipOk);
      if (zip) places.push(`${end} zip ${zip}`);
    }
  }
  return { ride: `${line || "0 0 0 0 0 0 xx"}\n${row.return_from_text}\n${row.return_to_text}`, zones, places };
}

export function overlay(session, row) {
  const base = session && session.metadata && typeof session.metadata === "object" ? session.metadata : {};
  const ends = trustedEnds(base, row);
  const data = bookingData(base);
  const back = returnParts(base, row);
  const perDog = Object.fromEntries(dogParts(base.dogs).map((dog) => [dog.size, dog.count ? Math.round(dog.cents / dog.count) : 0]));
  const dogs = countsOf(row.dogs, DOG_SIZES) || {};
  const other = Boolean(row.passenger_name) && row.passenger_name !== row.rider_name;
  const view = {
    ...Object.fromEntries(Object.entries(base).filter(([key]) => !OLDER.includes(key))),
    service: row.service || base.service || "",
    direction: row.direction || "",
    airport: row.airport || "",
    class: row.car_class || "",
    vehicle: row.vehicle || "",
    hours: row.hours ? String(row.hours) : "",
    from_text: row.from_text || "",
    to_text: row.to_text || "",
    stop1_text: row.stop1_text || "",
    stop2_text: row.stop2_text || "",
    zones: within(mergeParts(partsOf(data, "zone"), ends, "zone", /^(from|stop1|stop2|to) ([a-z0-9-]+)$/), back.zones),
    places: within(placeParts(data, ends, row.zips), back.places),
    return_ride: back.ride,
    date: metaWall(row.pickup_at, "date"),
    time: metaWall(row.pickup_at, "time"),
    pickup_at: row.pickup_at ? new Date(row.pickup_at).toISOString() : "",
    return_date: metaWall(row.return_at, "date"),
    return_time: metaWall(row.return_at, "time"),
    return_at: row.return_at ? new Date(row.return_at).toISOString() : "",
    passengers: [String(row.passengers || data.passengers || 1), row.bags].filter(Boolean).join(", "),
    flight: row.flight || "",
    return_flight: row.return_at ? row.return_flight || "" : "",
    meet: row.meet_greet ? "1" : "0",
    sign_name: row.sign_name || "",
    seats: row.child_seats || "",
    ...(row.child_seats && !bookingData({ seats: row.child_seats }).child_seats && { child_seats: row.child_seats }),
    dogs: DOG_SIZES.filter((k) => dogs[k] > 0).map((k) => `${dogs[k]} ${k} ${dogs[k] * (perDog[k] || 0)}`).join(", "),
    rider: other ? "other" : base.rider === "other" ? "me" : base.rider || "",
    name: row.rider_name || "",
    email: row.rider_email || "",
    phone: row.rider_phone || "",
    passenger_name: other ? row.passenger_name || "" : "",
    passenger_phone: other ? row.passenger_phone || "" : "",
    reach: row.contact_by || "",
    notes: row.notes || "",
    edited: "1",
  };
  const metadata = Object.fromEntries(Object.entries(view).filter(([, value]) => value !== "" && value !== null && value !== undefined).map(([key, value]) => [key, String(value)]));
  const who = session && session.customer_details && typeof session.customer_details === "object" ? session.customer_details : {};
  return {
    ...(session || {}),
    id: (session && session.id) || row.session || row.stripe_session_id,
    livemode: session && typeof session.livemode === "boolean" ? session.livemode : row.livemode === true,
    client_reference_id: (session && session.client_reference_id) || row.ref,
    metadata: { ref: row.ref || base.ref, ...metadata },
    customer_details: { ...who, email: row.rider_email || null, name: row.rider_name || who.name || null, phone: row.rider_phone || who.phone || null },
  };
}

export const viewLegs = (legs) => legs.map((n) => (n === 2 ? "b" : "a"));
export const letterId = (bookingId, n) => `changed.${createHash("sha256").update(`${bookingId} changed ${n}`).digest("hex").slice(0, 32)}`;

function endFields(view, end, now) {
  const data = bookingData(view.metadata);
  const text = data[`${end}_text`] || "";
  if (!text) return {};
  const place = data[`${end}_place`] || "";
  const zone = data[`${end}_zone`] || "";
  if (place && localById(place)) return { [`${end}_text`]: text, [`${end}_id`]: place };
  if (place && zone) {
    const ticket = signTicket(place, zone, text, now, 0, "", data[`${end}_zip`] || "", null, groundSaved(zone, text));
    if (ticket) return { [`${end}_text`]: text, [`${end}_ticket`]: ticket };
  }
  return { [`${end}_text`]: text };
}

function returnFields(view, now) {
  const route = returnEnds(view.metadata);
  if (!route || !route.own) return {};
  const one = (name, end) => {
    if (end.place && localById(end.place)) return { [`${name}_text`]: end.text, [`${name}_id`]: end.place };
    if (end.place && end.zone) {
      const ticket = signTicket(end.place, end.zone, end.text, now, 0, "", end.zip || "", null, groundSaved(end.zone, end.text));
      if (ticket) return { [`${name}_text`]: end.text, [`${name}_ticket`]: ticket };
    }
    return { [`${name}_text`]: end.text };
  };
  return { ...one("return_from", route.from), ...one("return_to", route.to) };
}

export function tripFields(view, now = Date.now(), route = "") {
  const data = bookingData(view.metadata);
  const hourly = data.service === "hourly";
  const tip = Number(data.tip_percent);
  const tipCents = Number(data.tip_cents);
  const fields = {
    trip_type: hourly ? "hour" : "one",
    ...endFields(view, "from", now),
    ...(hourly ? {} : { ...endFields(view, "stop1", now), ...endFields(view, "stop2", now), ...endFields(view, "to", now) }),
    date: data.date || "",
    time: data.time || "",
    ...(data.return_date && data.return_time && !hourly ? { return: "1", return_date: data.return_date, return_time: data.return_time, return_flight: data.return_flight || "", ...returnFields(view, now) } : {}),
    flight: data.flight || "",
    passengers: data.passengers || "1",
    ...Object.fromEntries(BAG_SIZES.map((k) => [`${k}_bags`, data[`${k}_bags`] || ""])),
    ...Object.fromEntries(CHILD_SEATS.map((k) => [`${k}_seats`, data[`${k}_seats`] || ""])),
    ...Object.fromEntries(dogParts(data.dogs).map((dog) => [`${dog.size}_dogs`, String(dog.count)])),
    hours: hourly ? data.hours || "" : "",
    class: data.class || "",
    vehicle: data.vehicle || "",
    sprinter: data.class === "sprinter" ? data.vehicle || "" : "",
    meet: data.meet === "1" ? "1" : "",
    tip: TIP_PERCENTS.includes(tip) && (tip > 0 || !(tipCents > 0)) ? String(tip) : tipCents > 0 && tipCents % 100 === 0 ? "custom" : "",
    tip_amount: !(tip > 0) && tipCents > 0 && tipCents % 100 === 0 ? String(tipCents / 100) : "",
    action: "pay",
    route,
  };
  return fields;
}

const lostEnds = (data) => (data.service === "hourly" ? [] : ENDS.filter((end) => {
  const place = data[`${end}_place`] || "";
  return Boolean(data[`${end}_text`]) && Boolean(place) && !localById(place) && ZIP_ZONES.includes(data[`${end}_zone`]) && !data[`${end}_zip`] && !typedZip(data[`${end}_text`]);
}));

const lostReturn = (view) => {
  const route = returnEnds(view.metadata);
  if (!route || !route.own) return [];
  return [["return_from", route.from], ["return_to", route.to]].filter(([, end]) => Boolean(end.text) && Boolean(end.place) && !localById(end.place) && ZIP_ZONES.includes(end.zone) && !end.zip && !typedZip(end.text)).map(([name]) => name);
};
const lostAll = (view) => [...lostEnds(bookingData(view.metadata)), ...lostReturn(view)];

export const zipUnknown = (view) => lostAll(view).length > 0;

function zipFree(trip, lost, total) {
  if (!lost.length) return true;
  if (lost.length > 1 && has(ALL_IN_RATES, rateKey(trip.class, trip.vehicle)) && tables().NORTH.on) return false;
  const zips = [...new Set([...Object.values(TRUE_NORTH_AREAS), ...Object.values(tables().ROUTE_CAPS)].flatMap((area) => area.zips || []).concat(Object.keys(HAMPTONS_ZIPS)))];
  return lost.every((end) => !trip.ends[end] || zips.every((zip) => priceTrip({ ...trip, ends: { ...trip.ends, [end]: { ...trip.ends[end], zip } } }).total === total));
}

export async function websitePrice(view, { now = Date.now(), route = "", context = {} } = {}) {
  try {
    const data = bookingData(view.metadata);
    const ride = !data.return_date ? returnRide(view.metadata) : null;
    const custom = ride && !(Number(data.tip_percent) > 0) && Number(data.tip_cents) > 0 ? Math.max(0, Number(data.tip_cents) - ride.tip) : 0;
    const fields = { ...tripFields(view, now, route), ...(ride && custom && { tip: "0", tip_amount: "" }) };
    const input = readInput(fields);
    const book = await loadBook();
    return await withTables(book, async () => {
      const trip = await resolveTrip(input, { env: process.env, now, ...context });
      if (trip.busy) return null;
      const pickup = Date.parse(view.metadata.pickup_at || "");
      const check = checkTrip(trip, Number.isFinite(pickup) ? Math.min(now, pickup - 14 * DAY_MS) : now, { paymentsEnabled: true, blackout: [], blackoutBad: false });
      if (check.kind !== "price" || check.reason) return null;
      const plain = priceTrip(trip);
      if (!zipFree(trip, lostAll(view), plain.total)) return null;
      const coded = /^([A-Z0-9]{3,20}) ([1-9][0-9]{0,6})$/.exec(typeof data.discount === "string" ? data.discount : "");
      const saving = coded ? Number(coded[2]) - (ride ? ride.saving : 0) : 0;
      const done = coded && saving > 0 ? applyCode(plain, trip, { code: coded[1], kind: "amount", amount_cents: saving, classes: CODE_CLASSES, trips: CODE_TRIPS, min_cents: null, version: 0 }) : null;
      const priced = done && done.price ? done.price : plain;
      const price = custom ? { ...priced, total: priced.total + custom, lines: [...priced.lines, { label: SITE_LABELS.gratuityAmount, cents: custom }] } : priced;
      const after = (plain.notes || []).find((note) => Object.values(POLICY.later).includes(note));
      return {
        cents: price.total,
        lines: shownLines(price.lines).map((line) => ({ label: line.label, cents: line.cents })),
        ...(done && done.price && { code: coded[1], saving: done.cents }),
        route: trip.route || route || "",
        ...(after && { later: after }),
      };
    });
  } catch {
    console.error("ride-price", "handler");
    return null;
  }
}

export async function driveMinutes(view, { now = Date.now(), route = "", context = {} } = {}) {
  try {
    const fields = Object.fromEntries(Object.entries(tripFields(view, now, route)).filter(([key]) => !key.startsWith("return")));
    const book = await loadBook();
    return await withTables(book, async () => {
      const trip = await resolveTrip(readInput(fields), { env: process.env, now, ...context });
      const out = !trip.busy && Array.isArray(trip.legs) ? trip.legs.filter((item) => !item.back) : [];
      return out.length && out.every((item) => item.ride && Number.isFinite(item.ride.minutes)) ? out.reduce((sum, item) => sum + item.ride.minutes, 0) : null;
    });
  } catch {
    console.error("ride-drive", "handler");
    return null;
  }
}

const pending = new Set();

export function later(work, keep = () => {}) {
  const run = Promise.resolve().then(work).catch(() => console.error("ride-edit", "later")).finally(() => pending.delete(run));
  pending.add(run);
  keep(run);
  return run;
}

export async function settled() {
  while (pending.size) await Promise.all([...pending]);
}
