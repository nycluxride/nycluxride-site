import { planEdit, EditRefusal, changeRows, pairsOf, rideWarnings, overlay, wallOf, MANUAL_BACK_MS } from "./_edits.mjs";
import { nycToUtc, validDate, clockChange, money } from "./_trip.mjs";
import { AIRPORT_ZONES, norm } from "./_places.mjs";
import { PAID_NOTICE_MINUTES } from "./_rates.mjs";
import { MAIL, TRACKING } from "./_copy.mjs";
import { overnight } from "./_mail.mjs";

export const manualOn = (env = process.env) => String(env.MANUAL_BOOKINGS || "").trim() === "on";
export const PAY_METHODS = ["cash", "square", "zelle", "link", "other"];

const ZONE = "America/New_York";
const MINUTE_MS = 60000;
const HOUR_MS = 3600000;
const SOON_MS = 2 * HOUR_MS;
const TWIN_MS = HOUR_MS;
const NIGHT_HOUR = 6;
const PRICE_MIN = 100;
const PRICE_LOW = 5000;
const PRICE_HIGH = 300000;
const PRICE_MAX = 99999999;
const NOTE_MAX = 200;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const E164 = /^\+[1-9]\d{7,14}$/;
const TRIPS = { one: "distance", round: "distance", hour: "hourly" };
const FIELDS = ["date", "time", "flight", "from", "stop1", "stop2", "to", "return_date", "return_time", "return_flight", "return_from", "return_to", "same_route", "hours", "class", "vehicle", "passengers", "bags", "seats", "dogs",
  "meet", "sign_name", "notes", "rider_name", "rider_phone", "rider_email", "contact_by", "passenger_name", "passenger_phone"];
const RETURN_FIELDS = ["return_date", "return_time", "return_flight", "return_from", "return_to", "same_route"];
const KEYS = ["pickup_at", "return_at", "from_text", "to_text", "stop1_text", "stop2_text", "flight", "return_flight", "service", "direction", "airport", "car_class", "vehicle",
  "vehicle_name", "hours", "passengers", "bags", "child_seats", "dogs", "meet_greet", "sign_name", "rider_name", "rider_phone", "rider_email", "passenger_name", "passenger_phone", "contact_by", "notes"];
const PAY_NAMES = { cash: "Cash", square: "Square", zelle: "Zelle", link: "Card pay link", other: "Other" };
const PAY_WORDS = { cash: "cash", square: "Square", zelle: "Zelle", link: "card pay link" };
const HOUR_OF = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", hourCycle: "h23" });
const CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
const RIDE_WHEN = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const bad = (code, extra) => new EditRefusal(400, code, extra);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const place = (text) => String(text || "").replace(/, USA$/, "");
const nyTime = (iso) => `${RIDE_WHEN.format(new Date(iso))}, New York time`;
const night = (iso, line) => (iso ? overnight(...wallOf(iso), line) : "");

function agoText(ms) {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? [plural(hours, "hour"), rest ? plural(rest, "minute") : ""].filter(Boolean).join(" ") : plural(minutes, "minute");
}

function blank(trip, now) {
  return {
    id: null, state: "confirmed", source: "manual", service: TRIPS[trip], booked_at: new Date(now).toISOString(), legs: [], ends: {}, edit_version: 0,
    pickup_at: null, return_at: null, from_text: "", to_text: "", stop1_text: null, stop2_text: null, flight: null, return_flight: null, direction: null, airport: null,
    car_class: null, vehicle: null, vehicle_name: "", hours: null, passengers: null, bags: null, child_seats: null, dogs: null, meet_greet: false, sign_name: null,
    rider_name: "", rider_phone: null, rider_email: null, passenger_name: null, passenger_phone: null, contact_by: null, notes: null,
    return_from_text: null, return_to_text: null, return_direction: null, return_airport: null,
  };
}

export function planNew(input, now = Date.now()) {
  const trip = input && typeof input.trip === "string" && has(TRIPS, input.trip) ? input.trip : "";
  const f = input && input.fields && typeof input.fields === "object" && !Array.isArray(input.fields) ? input.fields : null;
  if (!trip || !f || Object.keys(f).some((key) => !FIELDS.includes(key))) throw bad("new-bad");
  const hourly = trip === "hour";
  const date = typeof f.date === "string" ? f.date : "";
  const time = typeof f.time === "string" ? f.time : "";
  if (!validDate(date) || !TIME.test(time) || clockChange(date, time)) throw bad("bad-date", { field: "time" });
  if (nycToUtc(date, time).getTime() < now - MANUAL_BACK_MS) throw bad("new-past", { field: "time" });
  if (!has(f, "class")) throw bad("new-bad", { field: "class" });
  if (hourly && !has(f, "hours")) throw bad("new-bad", { field: "hours" });
  const fields = Object.fromEntries(Object.entries(f).filter(([key]) => (trip === "round" || !RETURN_FIELDS.includes(key)) && (hourly ? key !== "stop1" && key !== "stop2" : key !== "hours")));
  if (trip === "round") fields.return = true;
  const base = blank(trip, now);
  const plan = planEdit(base, { fields }, now);
  const n = plan.next;
  if (!n.from_text) throw bad("place-pick", { field: "from" });
  if (!hourly && !n.to_text) throw bad("place-pick", { field: "to" });
  if (Array.from(String(n.rider_name || "").trim()).length < 2) throw bad("edit-invalid", { field: "rider_name" });
  const booking = Object.fromEntries(KEYS.map((key) => [key, n[key] ?? null]));
  if (n.return_at && n.return_from_text) Object.assign(booking, { return_from_text: n.return_from_text, return_to_text: n.return_to_text, return_direction: n.return_direction, return_airport: n.return_airport });
  booking.short_notice = Date.parse(n.pickup_at) < now + PAID_NOTICE_MINUTES * MINUTE_MS;
  return { trip, base, plan, booking, ends: plan.ends, legs: n.return_at ? [1, 2] : [1] };
}

export function payOf(input, owner) {
  const p = input && input.pay && typeof input.pay === "object" && !Array.isArray(input.pay) ? input.pay : {};
  const method = PAY_METHODS.includes(p.method) ? p.method : "";
  if (!method) throw bad("new-bad", { field: "method" });
  if (!owner) {
    if (["cents", "paid_cents", "note"].some((key) => has(p, key))) throw new EditRefusal(403, "forbidden");
    return { method, cents: null, paid: null, note: null };
  }
  const cents = p.cents === undefined || p.cents === null ? null : Number.isInteger(p.cents) && p.cents >= PRICE_MIN && p.cents <= PRICE_MAX ? p.cents : 0;
  if (cents === 0) throw bad("price-bad", { field: "price" });
  const paid = p.paid_cents === undefined || p.paid_cents === null ? 0 : Number.isInteger(p.paid_cents) && p.paid_cents >= 0 ? p.paid_cents : -1;
  if (paid < 0) throw bad("price-bad", { field: "paid" });
  const note = typeof p.note === "string" ? p.note.replace(/\s+/g, " ").trim() : "";
  if (Array.from(note).length > NOTE_MAX) throw bad("edit-invalid", { field: "note" });
  if (note && !paid) throw bad("new-bad", { field: "note" });
  return { method, cents, paid, note: note || null };
}

export function priceFor(pay, website) {
  const cents = pay.cents || (website && website.cents >= PRICE_MIN && website.cents <= PRICE_MAX ? website.cents : null);
  if (pay.paid > (cents || 0)) throw bad("paid-high", { field: "paid" });
  return cents;
}

export function newWarnings({ base, plan }, now = Date.now(), minutes = null) {
  const at = Date.parse(plan.next.pickup_at);
  const out = [];
  if (at < now) out.push(`The pickup was ${agoText(now - at)} ago. Check AM or PM.`);
  else if (at < now + SOON_MS) out.push("The pickup is less than 2 hours away.");
  if (at >= now && Number(HOUR_OF.format(new Date(at))) < NIGHT_HOUR) out.push(`Pickup at ${CLOCK.format(new Date(at))}. Check AM or PM.`);
  const back = plan.next.return_at ? Date.parse(plan.next.return_at) : NaN;
  if (back >= now && Number(HOUR_OF.format(new Date(back))) < NIGHT_HOUR) out.push(`Return at ${CLOCK.format(new Date(back))}. Check AM or PM.`);
  return [...out, ...rideWarnings(base, plan, now, { times: false, minutes })];
}

export function notInPrice(later, price = "this price") {
  const found = /^(.+) (is|are) charged to your card after the ride\.$/.exec(typeof later === "string" ? later : "");
  return found ? `${found[1]} ${found[2]} not in ${price}.` : "";
}

const phoneKey = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  const key = digits.length === 11 && digits[0] === "1" ? digits.slice(1) : digits;
  return key.length >= 7 ? key : "";
};
const nameKey = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function possibleTwins(rows, { plan }, livemode) {
  const n = plan.next;
  const ends = plan.ends || {};
  const legs = [{ at: Date.parse(n.pickup_at), place: n.from_text, zone: (ends.from && ends.from.zone) || "" },
    ...(n.return_at ? [{ at: Date.parse(n.return_at), place: n.to_text, zone: (ends.to && ends.to.zone) || "" }] : [])];
  const phone = phoneKey(n.rider_phone);
  const name = nameKey(n.rider_name);
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.state !== "confirmed" || Boolean(row.livemode) !== Boolean(livemode) || out.some((twin) => twin.booking_id === row.booking_id)) continue;
    const when = Date.parse(row.starts_at);
    for (const leg of legs) {
      if (!(Math.abs(when - leg.at) <= TWIN_MS)) continue;
      const why = phone && phoneKey(row.rider_phone) === phone ? "mobile" : name && nameKey(row.rider) === name ? "name"
        : !AIRPORT_ZONES.includes(leg.zone) && leg.place && norm(row.from || "") === norm(leg.place) ? "place" : "";
      if (!why) continue;
      out.push({ booking_id: row.booking_id, ref: row.ref, why, starts_at: row.starts_at });
      break;
    }
  }
  return out;
}

export const priceFar = (website, cents) => (website && website.cents > 0 ? cents < website.cents / 2 || cents > website.cents * 2 : cents < PRICE_LOW || cents > PRICE_HIGH);

export function reviewRows({ base, plan }, pay, owner, cents = null) {
  const rows = changeRows(pairsOf(base, plan.fields)).map((row) => ({ label: row.label, value: row.new }));
  return [...rows, { label: "Pays by", value: PAY_NAMES[pay.method] },
    ...(owner ? [{ label: "Price", value: cents ? money(cents) : "Set it after you save" }, { label: "Paid already", value: money(pay.paid) }] : [])];
}

export function manualView(row) {
  const words = PAY_WORDS[row.pay_method];
  const line = words ? `Manual booking. The rider pays by ${words}.` : "Manual booking.";
  return overlay(null, { ...row, rider_email: null, notes: [row.notes, line].filter(Boolean).join("\n") });
}

export const riderWhatsApp = (phone, message) => (E164.test(String(phone || "")) ? `https://wa.me/${String(phone).slice(1)}?text=${encodeURIComponent(message)}` : "");

export function paidLine(p) {
  if (p.paid_cents > 0 && p.owed_cents <= 0) return "Paid in full";
  if (p.paid_cents > 0) return `${money(p.paid_cents)} paid, ${money(p.owed_cents)} to pay`;
  return "Not paid yet";
}

export function confirmMessage(b) {
  const p = b.money && b.money.price;
  const priced = Boolean(p && p.set && p.agreed_cents > 0);
  return [
    `NYC LUX RIDE trip ${b.ref}`,
    `Pickup: ${nyTime(b.pickup_at)}`,
    night(b.pickup_at),
    `From: ${place(b.from_text)}`,
    b.to_text ? `To: ${place(b.to_text)}` : "",
    b.service === "hourly" && b.hours ? `Hours: ${b.hours}` : "",
    b.return_at ? `Return: ${nyTime(b.return_at)}` : "",
    night(b.return_at, MAIL.changed.overnightReturn),
    b.return_at && b.return_from_text ? `Return from: ${place(b.return_from_text)}` : "",
    b.return_at && b.return_to_text ? `Return to: ${place(b.return_to_text)}` : "",
    `Car: ${b.vehicle_name}`,
    priced ? `Price: ${money(p.agreed_cents)}` : "",
    priced ? `Payment: ${paidLine(p)}` : "",
    b.tracking === true ? TRACKING.manual : "",
  ].filter(Boolean).join("\n");
}

export function payMessage(b, link) {
  return [`NYC LUX RIDE trip ${b.ref}`, `Pickup: ${nyTime(b.pickup_at)}`, `Pay ${money(link.cents)} by card: ${link.url}`, `The link works until ${nyTime(link.expires_at)}.`].join("\n");
}

export function riderTexts(b) {
  if (!b || typeof b !== "object" || b.source !== "manual" || b.state !== "confirmed") return b;
  const phone = b.rider_phone || b.passenger_phone || "";
  const confirm = confirmMessage(b);
  const p = b.money && b.money.price;
  const link = p && p.link && p.link.state === "open" && p.link.url ? p.link : null;
  const pay = link ? payMessage(b, link) : "";
  return { ...b, rider_texts: { confirm, confirm_whatsapp: riderWhatsApp(phone, confirm), ...(pay && { pay, pay_whatsapp: riderWhatsApp(phone, pay) }) } };
}
