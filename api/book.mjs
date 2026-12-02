import { CLASSES, VEHICLES, TIP_PERCENTS, TIP_CUSTOM, STRIPE_MAX_CENTS, SITE_ORIGIN, CHECKOUT_ORIGINS, CONSENT_TERMS_LIVE, MEET_AND_GREET, CHILD_SEAT_CENTS, SMALL_DOG_CENTS, LARGE_DOG_CENTS, STOP_FEE_CENTS } from "./_rates.mjs";
import { HEADINGS, REASONS, ERROR_BLOCK, ERRORS, BUSY_NOTES } from "./_copy.mjs";
import { json, redirect, readBody, originAllowed, clientBudget, instanceBudget, wantsJson, production } from "./_http.mjs";
import { readInput, readSettings, resolveTrip, checkTrip, checkDetails, priceTrip, requestRef, contactLinks, receipt, shownLines, classReason, classTotal, firstSlot, serviceOf, chargedTrip, hourlyStart, noticeReason, sprinterFrom, sessionNote, busyNote, canadaNote, nycToUtc, bookingData, vehicleName } from "./_trip.mjs";
import { sessionParams, createSession, retrieveSession, expireSession, secretKey, liveKey, keyProblem, stripeKey } from "./_stripe.mjs";
import { googleUp, mapSize, routeMap } from "./_google.mjs";
import { mailBooking, mailSoon } from "./_mail.mjs";

const MAX_BODY = 12288;
const MOCK_LIMIT = 100;
const STRIPE_CALLS_PER_WINDOW = 1200;
const READ_CALLS_PER_WINDOW = 1200;
const UNKNOWN_LIMIT = 500;
const CLIENT_CALLS_PER_WINDOW = 10;
const MAIL_WAIT_MS = 1500;
const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
const MOCK_ID = /^cs_mock_[1-9]\d{7}$/;
const TYPES = ["application/json", "application/x-www-form-urlencoded"];
const TIP_RANGE = { min_cents: TIP_CUSTOM.min, max_cents: TIP_CUSTOM.max };
const mockSessions = new Map();
const unknownIds = new Set();

const previewDemo = () => process.env.VERCEL_ENV === "preview" && !secretKey();
const mockMode = () => (process.env.BOOK_MOCK === "true" || previewDemo()) && !production() && !liveKey();

function stripeBudget(kind, limit) {
  if (instanceBudget(kind, limit)) return true;
  console.error("stripe-budget");
  return false;
}

const checkoutUrl = (url) => typeof url === "string" && CHECKOUT_ORIGINS.some((origin) => url.startsWith(`${origin}/`));

function errorBody(code, links, action) {
  return { kind: "error", code, group: ERROR_BLOCK.group, heading: HEADINGS[ERROR_BLOCK.group], text: code === "busy" ? ERROR_BLOCK.busy : action && action !== "pay" ? ERROR_BLOCK.options : ERROR_BLOCK.text, ...links };
}

function mapOf(text) {
  try {
    return mapSize(JSON.parse(text));
  } catch {
    return null;
  }
}

function rideBody(trip, size, draw) {
  const legs = trip.trip_type === "one" && Array.isArray(trip.legs) ? trip.legs : [];
  if (!legs.length || !legs.every((item) => item.ride)) return {};
  const leg = (item) => {
    const path = draw && Array.isArray(trip.paths) && trip.paths[legs.indexOf(item)];
    return { minutes: item.ride.minutes, miles: item.ride.tenths / 10, ...(path && path.polyline && { path: path.polyline }), ...(path && item.stops && Array.isArray(path.points) && path.points.every(Array.isArray) && { points: path.points }) };
  };
  const back = legs.find((item) => item.back);
  const map = Array.isArray(trip.paths) && trip.paths.every(Boolean) ? routeMap(trip.paths, size) : null;
  return { ride: { kind: "ok", ...leg(legs.find((item) => !item.back)), ...(back && { back: leg(back) }), ...(map ? { map } : { attribution: "Google Maps" }) } };
}

const rideOnly = (trip) => ({ ...trip, tip: 0, tip_amount: "", meet: false });

function classList(trip, tripReason, now) {
  const pickup = nycToUtc(trip.date, trip.time).getTime();
  return Object.keys(CLASSES).map((cls) => {
    const reason = tripReason || noticeReason(trip, cls, now) || classReason(trip, cls);
    const busy = reason ? "" : busyNote(cls, pickup, now) ? BUSY_NOTES[cls] : canadaNote(trip, cls);
    return { class: cls, name: CLASSES[cls].name, seats: CLASSES[cls].seats, total_cents: !reason || reason === "first-notice" ? classTotal(rideOnly(trip), cls) : null, reason, ...(busy && { busy }) };
  });
}

function vehicleList(trip, now) {
  const hourly = trip.trip_type === "hour";
  return Object.keys(VEHICLES)
    .filter((key) => VEHICLES[key].cls === "sprinter" || (hourly && VEHICLES[key].cls === "suv"))
    .map((key) => {
      const priced = { ...trip, class: VEHICLES[key].cls, vehicle: key };
      const late = noticeReason(priced, priced.class, now);
      return { vehicle: key, label: VEHICLES[key].name || VEHICLES[key].model, seats: VEHICLES[key].seats || CLASSES[VEHICLES[key].cls].seats, total_cents: classReason(priced, priced.class) ? null : priceTrip(rideOnly(priced)).total, ...(late && { reason: late }) };
    });
}

function quoteBody(trip, ref, reason, now, { field = "", scope = "trip", total, size = null, draw = false, cause = reason } = {}) {
  const { group, text, google, map, short } = REASONS[reason];
  const hourly = hourlyStart(trip);
  return {
    kind: "quote",
    ref,
    reason,
    group,
    heading: HEADINGS[group],
    text: map && draw && googleUp() ? map : google && googleUp() ? google : short && !hourly ? short : text,
    hourly,
    field: ["unplaced", "county", "airport-zip"].includes(reason) ? field : "",
    classes: classList(trip, scope === "trip" ? cause : "", now),
    tips: TIP_PERCENTS,
    tip_custom: TIP_RANGE,
    seat_cents: CHILD_SEAT_CENTS,
    small_dog_cents: SMALL_DOG_CENTS,
    large_dog_cents: LARGE_DOG_CENTS,
    stop_cents: STOP_FEE_CENTS,
    earliest: firstSlot(now),
    sprinter_from: sprinterFrom(now),
    ...(trip.route && { route: trip.route }),
    ...rideBody(trip, size, draw),
    ...contactLinks(trip, ref, total),
  };
}

function optionsBody(trip, ref, check, now, size, draw) {
  const hourly = trip.trip_type === "hour";
  const price = check.reason ? null : priceTrip(trip);
  return {
    kind: "options",
    ref,
    service: serviceOf(chargedTrip(trip)),
    legs: hourly ? 0 : trip.legs.length,
    classes: classList(trip, "", now),
    vehicles: vehicleList(trip, now),
    tips: TIP_PERCENTS,
    tip_custom: TIP_RANGE,
    meet: trip.meetOffered,
    meet_cents: trip.meetOffered ? MEET_AND_GREET : null,
    seat_cents: CHILD_SEAT_CENTS,
    small_dog_cents: SMALL_DOG_CENTS,
    large_dog_cents: LARGE_DOG_CENTS,
    stop_cents: STOP_FEE_CENTS,
    selected: { class: trip.class, vehicle: hourly || trip.class === "sprinter" ? trip.vehicle : "", tip: trip.tip, tip_amount: trip.tip === "custom" ? Number(trip.tip_amount) : 0, meet: trip.meet },
    price: price ? { lines: shownLines(price.lines), total_cents: price.total, currency: "usd", notes: price.notes } : null,
    reason: check.reason,
    pay: Boolean(price) && !check.hold && !check.reason,
    hold: check.hold,
    earliest: firstSlot(now),
    sprinter_from: sprinterFrom(now),
    ...(trip.route && { route: trip.route }),
    ...rideBody(trip, size, draw),
    ...contactLinks(trip, ref, price ? price.total : undefined),
  };
}

function parseFields(type, text) {
  if (type === "application/x-www-form-urlencoded") return Object.fromEntries(new URLSearchParams(text));
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const fields = {};
    for (const [name, value] of Object.entries(data)) if (typeof value === "string" || typeof value === "number") fields[name] = String(value);
    return fields;
  } catch {
    return null;
  }
}

function rememberMock(params) {
  const metadata = {};
  for (const [key, value] of params) {
    const match = /^metadata\[(.+)\]$/.exec(key);
    if (match) metadata[match[1]] = value;
  }
  const id = `cs_mock_${metadata.ref}`;
  mockSessions.delete(id);
  mockSessions.set(id, {
    id,
    status: "complete",
    payment_status: "paid",
    amount_total: Number(metadata.total_cents),
    currency: params.get("line_items[0][price_data][currency]"),
    client_reference_id: params.get("client_reference_id"),
    created: Math.floor(Date.now() / 1000),
    custom_text: { submit: { message: params.get("custom_text[submit][message]") } },
    metadata,
  });
  while (mockSessions.size > MOCK_LIMIT) mockSessions.delete(mockSessions.keys().next().value);
  return id;
}

const TRIP_FIELDS = ["from_text", "to_text", "stop1_text", "stop2_text", "date", "time", "return_date", "return_time", "hours", "meet", "large_bags", "medium_bags", "small_bags"];

function tripView(metadata) {
  const data = bookingData(metadata);
  const text = (key) => (typeof data[key] === "string" ? data[key] : "");
  if (!text("from_text") || !text("date") || !text("time")) return null;
  const fields = Object.fromEntries(TRIP_FIELDS.filter((key) => text(key)).map((key) => [key, text(key)]));
  fields.trip_type = text("service") === "hourly" ? "hour" : "one";
  if (fields.return_date && fields.return_time) fields.return = "1";
  if (text("from_place")) fields.from_id = text("from_place");
  if (text("to_place")) fields.to_id = text("to_place");
  if (text("rider") === "other") fields.rider = "other";
  const cls = text("class");
  const own = Object.hasOwn(VEHICLES, text("vehicle")) && VEHICLES[text("vehicle")].cls === cls ? VEHICLES[text("vehicle")] : null;
  const model = own ? own.model || (own.name && Object.hasOwn(CLASSES, cls) ? CLASSES[cls].name : "") : (Object.values(VEHICLES).find((vehicle) => vehicle.cls === cls) || {}).model || "";
  return {
    fields,
    stops: ["stop1_text", "stop2_text"].filter((key) => text(key)).length,
    fl: [text("flight"), text("return_flight")],
    cn: [vehicleName(cls, text("vehicle"), text("event") === "1"), model],
    zf: text("from_zone"),
    zt: text("to_zone"),
    ...(text("legs") === "1" && /^\d{1,4}$/.test(text("minutes")) && { dm: Number(text("minutes")) }),
  };
}

function sessionBody(session) {
  const { status, payment_status } = session;
  if (payment_status !== "paid") return { kind: "session", status, payment_status };
  const metadata = session.metadata || {};
  const stripeTax = session.total_details && Number.isInteger(session.total_details.amount_tax) ? session.total_details.amount_tax : undefined;
  const { summary, lines, value, notes } = receipt(metadata, readSettings(process.env), stripeTax);
  if (lines.length && lines.reduce((sum, item) => sum + item.cents, 0) !== session.amount_total) console.error("receipt-mismatch", metadata.ref || "");
  const busy = sessionNote(session, metadata.class, metadata.pickup_at);
  return {
    kind: "session",
    status,
    payment_status,
    ref: metadata.ref || session.client_reference_id || "",
    summary,
    lines: shownLines(lines),
    total_cents: session.amount_total,
    value_cents: value,
    currency: session.currency || "usd",
    notes: [busy, ...notes].filter(Boolean),
    ...(busy && { busy: true }),
    ...(metadata.short_notice === "1" && { short_notice: true }),
    ...(tripView(metadata) && { trip: tripView(metadata) }),
  };
}

async function handlePost(request, seen) {
  const asJson = wantsJson(request);
  const reply = (status, body, location) => (asJson ? json(status, body) : redirect(location));
  const fail = (status, code, links) => reply(status, errorBody(code, links, seen.action), code === "busy" ? "/book#q-busy" : "/book#q-error");
  if (!originAllowed(request)) return fail(403, "origin", contactLinks());
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return fail(413, "too-large", contactLinks());
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!TYPES.includes(type)) return fail(415, "type", contactLinks());
  const text = await readBody(request, MAX_BODY);
  if (text === null) return fail(413, "too-large", contactLinks());
  const invalid = (code) => reply(422, { kind: "invalid", code, field: ERRORS[code].field, text: ERRORS[code].text }, `/book#e-${code}`);
  const fields = parseFields(type, text);
  if (!fields) return invalid("form");
  const input = readInput(asJson ? fields : { ...fields, action: "pay", ...(fields.action === "options" && { meet: "" }) });
  seen.action = input.action;
  const ref = requestRef({ ...input, action: "options" });
  const settings = readSettings(process.env);
  if (previewDemo()) settings.paymentsEnabled = true;
  if (production() && !CONSENT_TERMS_LIVE) settings.paymentsEnabled = false;
  const keyIssue = mockMode() ? "" : keyProblem();
  if (keyIssue) {
    if (settings.paymentsEnabled && input.action === "pay") console.error(keyIssue);
    settings.paymentsEnabled = false;
  }
  if (settings.blackoutBad) console.error("blackout-config");
  const now = new Date();
  const size = input.action === "options" ? mapOf(fields.map) : null;
  const draw = fields.draw === "1";
  const trip = await resolveTrip(input, { env: process.env, request, now, map: size });
  if (trip.busy) return fail(503, "busy", contactLinks(trip, ref));
  const check = checkTrip(trip, now, settings);
  if (check.kind === "invalid") return invalid(check.code);
  const late = noticeReason(trip, trip.class, now);
  if (late && trip.action === "pay") return invalid(late);
  if (check.kind === "quote") return reply(200, quoteBody(trip, ref, late || check.reason, now, { field: check.field, size, draw, cause: check.reason }), `/book#q-${check.reason}${REASONS[check.reason].short && !hourlyStart(trip) ? "-short" : ""}`);
  if (trip.action !== "pay") return json(200, optionsBody(trip, ref, check, now, size, draw));
  if (check.reason) return reply(200, quoteBody(trip, ref, check.reason, now, { scope: "class" }), `/book#q-${check.reason}`);
  const price = priceTrip(trip, settings);
  if (price.total > STRIPE_MAX_CENTS) return invalid("tip_amount");
  if (check.hold) return reply(200, quoteBody(trip, ref, check.hold, now, { scope: "hold", total: price.total }), `/book#q-${check.hold}`);
  const detail = checkDetails(trip, asJson);
  if (detail) return invalid(detail.code);
  const origin = production() ? SITE_ORIGIN : new URL(request.url).origin;
  const paid = requestRef(input);
  const ask = classReason(trip, trip.class);
  if (ask) return reply(200, quoteBody(trip, ref, ask, now, { scope: "class" }), `/book#q-${ask}`);
  const params = sessionParams(trip, price, paid, settings, now, origin);
  if (mockMode()) {
    const url = `/booking-confirmed?session_id=${rememberMock(params)}`;
    return reply(200, { kind: "pay", ref: paid, url }, url);
  }
  const key = stripeKey();
  if (!key || !clientBudget(request, "create", CLIENT_CALLS_PER_WINDOW) || !stripeBudget("stripe-create", STRIPE_CALLS_PER_WINDOW)) {
    return fail(503, "unavailable", contactLinks(trip, ref, price.total));
  }
  const result = await createSession(params, key);
  if (!result.ok || !result.body || !checkoutUrl(result.body.url)) {
    console.error("stripe", result.status, result.requestId, ref);
    return fail(502, "stripe", contactLinks(trip, ref, price.total));
  }
  if (result.body.amount_total !== price.total) {
    console.error("amount-mismatch", result.body.amount_total, price.total, paid);
    if (typeof result.body.id === "string") await expireSession(result.body.id, key);
    return fail(502, "stripe", contactLinks(trip, ref, price.total));
  }
  return reply(200, { kind: "pay", ref: paid, url: result.body.url }, result.body.url);
}

async function handleGet(request) {
  const id = new URL(request.url).searchParams.get("session_id") || "";
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return json(404, { kind: "unknown" });
  if (mockMode() && MOCK_ID.test(id)) {
    const session = mockSessions.get(id);
    return json(200, session ? sessionBody(session) : { kind: "unknown" });
  }
  if (!SESSION_ID.test(id) || unknownIds.has(id)) return json(200, { kind: "unknown" });
  const key = stripeKey();
  if (!key || !clientBudget(request, "read", CLIENT_CALLS_PER_WINDOW) || !stripeBudget("stripe-read", READ_CALLS_PER_WINDOW)) return json(503, errorBody("unavailable", contactLinks()));
  const result = await retrieveSession(id, key);
  if (result.status === 404) {
    unknownIds.add(id);
    if (unknownIds.size > UNKNOWN_LIMIT) unknownIds.delete(unknownIds.values().next().value);
    return json(200, { kind: "unknown" });
  }
  if (!result.ok || !result.body) {
    console.error("stripe", result.status, result.requestId);
    return json(502, errorBody("stripe", contactLinks()));
  }
  const body = sessionBody(result.body);
  if (body.payment_status === "paid") await mailSoon(mailBooking(result.body, key, { oidc: request.headers.get("x-vercel-oidc-token") || "", untrusted: true }), MAIL_WAIT_MS);
  return json(200, body);
}

export async function POST(request) {
  const seen = {};
  try {
    return await handlePost(request, seen);
  } catch {
    console.error("handler");
    return wantsJson(request) ? json(503, errorBody("unavailable", contactLinks(), seen.action)) : redirect("/book#q-error");
  }
}

export async function GET(request) {
  try {
    return await handleGet(request);
  } catch {
    console.error("handler");
    return json(503, errorBody("unavailable", contactLinks()));
  }
}
