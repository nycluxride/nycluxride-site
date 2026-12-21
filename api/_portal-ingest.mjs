import { bookingData, dogParts, vehicleName, nycToUtc, validDate, seatMeta, REF, DISCOUNT, returnRide, returnEnds } from "./_trip.mjs";
import { CHILD_SEATS } from "./_rates.mjs";
import { emailHash, phoneHash } from "./_codes.mjs";
import { portalSettings, rpc, endGuests } from "./_portal.mjs";
import { isDifference, differenceExpired, closeLink } from "./_price-steps.mjs";
import { addressesFor, placesOf } from "./_addresses.mjs";

const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
const INTENT = /^pi_[A-Za-z0-9]{6,200}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const SERVICES = ["airport", "distance", "hourly"];
const SOURCES = ["webhook", "import", "sweep"];
const MAX = 500;
const MAX_HOURS = 24;
const MAX_PASSENGERS = 60;
const CENTS = ["fare", "tax", "tolls", "stops", "meet", "seats", "tip"];

const text = (value, max = MAX) => {
  const kept = Array.from(String(value ?? "").replace(CONTROL, "").trim()).slice(0, max).join("").trim();
  return kept || null;
};
const count = (value) => {
  const lead = /^\s*(\d{1,4})(?!\d)/.exec(String(value ?? ""));
  const n = lead ? Number(lead[1]) : 0;
  return n > 0 ? n : null;
};
const cents = (value) => {
  const raw = typeof value === "string" ? value.trim() : value;
  const n = raw === "" || raw === null || raw === undefined ? NaN : Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const iso = (value) => {
  const at = Date.parse(String(value || ""));
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};
const wall = (date, time) => (validDate(String(date || "")) && TIME.test(String(time || "")) ? nycToUtc(date, time).toISOString() : null);

const intentOf = (session) => {
  const intent = session.payment_intent;
  const id = typeof intent === "string" ? intent : intent && typeof intent === "object" ? intent.id : "";
  return INTENT.test(id || "") ? id : null;
};

const refundedOf = (session) => {
  const intent = session.payment_intent;
  const charge = intent && typeof intent === "object" ? intent.latest_charge : null;
  return charge && typeof charge === "object" ? cents(charge.amount_refunded) || 0 : 0;
};

function serviceOf(data) {
  if (SERVICES.includes(data.service)) return data.service;
  if (count(data.hours)) return "hourly";
  return data.airport ? "airport" : "distance";
}

export function bookingRecord(session, refundedCents = 0, changeCents = null) {
  if (!session || typeof session !== "object" || !SESSION_ID.test(String(session.id || "")) || session.payment_status !== "paid" || isDifference(session)) return null;
  const raw = session.metadata && typeof session.metadata === "object" ? session.metadata : {};
  const data = bookingData(raw);
  const ref = String(data.ref || session.client_reference_id || "").trim();
  const pickup = iso(data.pickup_at) || wall(data.date, data.time);
  if (!REF.test(ref) || !pickup) return null;
  const back = iso(data.return_at) || wall(data.return_date, data.return_time);
  const customer = session.customer_details && typeof session.customer_details === "object" ? session.customer_details : {};
  const service = serviceOf(data);
  const bags = typeof raw.passengers === "string" ? raw.passengers.split(", ").slice(1).join(", ") : "";
  const dogs = dogParts(raw.dogs);
  const hours = count(data.hours);
  const ride = returnRide(data);
  const route = ride && ride.from && ride.to ? returnEnds(data) : null;
  const own = Boolean(route && route.own && back && Date.parse(back) > Date.parse(pickup) && text(ride.from) && text(ride.to));
  const booking = {
    ref,
    stripe_session_id: session.id,
    service,
    direction: text(data.direction, 40),
    airport: text(data.airport, 40),
    car_class: text(data.class, 40),
    vehicle: text(data.vehicle, 60),
    vehicle_name: vehicleName(String(data.class || ""), String(data.vehicle || "")) || "",
    hours: service === "hourly" && hours && hours <= MAX_HOURS ? hours : null,
    pickup_at: pickup,
    return_at: back && Date.parse(back) > Date.parse(pickup) ? back : null,
    from_text: text(data.from_text) || "",
    to_text: text(data.to_text) || "",
    stop1_text: text(data.stop1_text),
    stop2_text: text(data.stop2_text),
    flight: text(data.flight, 40),
    return_flight: text(data.return_flight, 40),
    passengers: Math.min(count(data.passengers) || 1, MAX_PASSENGERS),
    bags: text(bags),
    child_seats: text(raw.seats) || text(seatMeta({ seats: Object.fromEntries(CHILD_SEATS.map((kind) => [kind, data[`${kind}_seats`]])) })) || (count(data.child_seats) ? String(count(data.child_seats)) : null),
    dogs: text(dogs.map((dog) => `${dog.count} ${dog.size}`).join(", ")),
    meet_greet: data.meet === "1",
    sign_name: text(data.sign_name, 80),
    rider_name: text(data.name, 120) || text(customer.name, 120) || "",
    rider_phone: text(data.phone, 40) || text(customer.phone, 40),
    rider_email: text(data.email, 254) || text(customer.email, 254),
    passenger_name: text(data.passenger_name, 120),
    passenger_phone: text(data.passenger_phone, 40),
    contact_by: text(data.reach, 20),
    notes: text(data.notes),
    short_notice: data.short_notice === "1",
    livemode: session.livemode === true,
    booked_at: Number.isInteger(session.created) && session.created > 0 ? new Date(session.created * 1000).toISOString() : new Date().toISOString(),
    ...(own && { return_from_text: text(ride.from), return_to_text: text(ride.to), return_direction: text(route.direction, 40), return_airport: text(route.airport, 40) }),
  };
  const money = { currency: text(session.currency, 3) || "usd", payment_intent: intentOf(session) };
  for (const name of CENTS) money[`${name}_cents`] = cents(data[`${name}_cents`]);
  money.tip_cents = money.tip_cents ?? cents(data.gratuity_cents);
  money.service_fee = !Object.hasOwn(data, "bcf_cents") && !Object.hasOwn(data, "gratuity_cents");
  const bcf = cents(data.bcf_cents);
  if (bcf) money.tax_cents = (money.tax_cents || 0) + bcf;
  money.dogs_cents = dogs.length ? dogs.reduce((sum, dog) => sum + dog.cents, 0) : null;
  money.total_cents = cents(session.amount_total) ?? cents(data.total_cents) ?? 0;
  money.refunded_cents = Math.max(cents(refundedCents) || 0, refundedOf(session));
  if (cents(changeCents) !== null) money.change_refunded_cents = cents(changeCents);
  if (ride && booking.return_at) Object.assign(money, { return_fare_cents: ride.fare, return_fee_cents: ride.fee, return_tolls_cents: ride.tolls, return_tip_cents: ride.tip });
  if (raw.discount !== undefined) {
    const coded = DISCOUNT.exec(typeof raw.discount === "string" ? raw.discount : "");
    if (!coded) console.error("discount-bad", ref);
    else Object.assign(money, { discount_code: coded[1], discount_cents: Number(coded[2]), discount_email_hash: emailHash(raw.email), discount_phone_hash: phoneHash(raw.phone) });
  }
  return { booking, money };
}

export async function recordBooking(session, { source = "webhook", refundedCents = 0, changeCents = null, settings = portalSettings() } = {}) {
  try {
    if (settings.off) return "off";
    if (settings.bad) {
      console.error("portal-config");
      return "config";
    }
    const record = bookingRecord(session, refundedCents, changeCents);
    if (!record) {
      if (source === "webhook" && session && session.payment_status === "paid" && !isDifference(session)) console.error("portal-unmapped");
      return "skip";
    }
    const result = await rpc(settings, "ingest_booking", { p_booking: record.booking, p_money: record.money, p_source: SOURCES.includes(source) ? source : "webhook" });
    if (!result.ok) {
      console.error("portal-ingest", result.status, (result.body && result.body.code) || "");
      return result.status >= 400 && result.status < 500 && ![401, 403, 408, 429].includes(result.status) ? "rejected" : "failed";
    }
    if (result.body && ["missing", "other"].includes(result.body.code)) console.error("discount-use", result.body.code, record.booking.ref);
    const revoke = result.body && Array.isArray(result.body.revoke) ? result.body.revoke : [];
    if (revoke.length) await endGuests(settings, revoke, "refunded");
    for (const link of result.body && Array.isArray(result.body.close) ? result.body.close : []) await closeLink(settings, link);
    if (result.body && (result.body.created || source === "sweep") && source !== "import") await addressesFor(settings, { booking: result.body.id, places: placesOf(session.metadata) });
    return result.body && result.body.created ? "created" : "saved";
  } catch {
    console.error("portal-ingest", "handler");
    return "failed";
  }
}

export async function releaseExpired(event, settings = portalSettings()) {
  const session = event && event.data && event.data.object;
  const metadata = session && session.metadata && typeof session.metadata === "object" ? session.metadata : {};
  if (session && SESSION_ID.test(String(session.id || "")) && isDifference(session)) return settings.off || settings.bad ? 503 : differenceExpired(session, settings);
  if (!session || !SESSION_ID.test(String(session.id || "")) || typeof metadata.discount !== "string" || !REF.test(String(metadata.ref || ""))) return 200;
  if (settings.off || settings.bad) return 200;
  const result = await rpc(settings, "code_release", { p_ref: metadata.ref, p_session: session.id, p_why: "expired" });
  if (result.ok) return 200;
  console.error("code-release", result.status, "expired");
  return result.status >= 400 && result.status < 500 && ![401, 403, 408, 429].includes(result.status) ? 200 : 503;
}
