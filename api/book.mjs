import { CLASSES, VEHICLES, TIP_PERCENTS, TIP_CUSTOM, STRIPE_MAX_CENTS, SITE_ORIGIN, CHECKOUT_ORIGINS, CONSENT_TERMS_LIVE, percentCents } from "./_rates.mjs";
import { HEADINGS, REASONS, ERROR_BLOCK, ERRORS, BUSY_NOTES, CODE_COPY, SPRINTER_HOURS_TEXT } from "./_copy.mjs";
import { json, redirect, readBody, originAllowed, clientBudget, instanceBudget, wantsJson, production } from "./_http.mjs";
import { readInput, readSettings, resolveTrip, checkTrip, checkDetails, priceTrip, requestRef, contactLinks, receipt, shownLines, classReason, firstSlot, serviceOf, chargedTrip, hourlyStart, noticeReason, sprinterFrom, sessionNote, sprinterNote, busyNote, canadaNote, nycToUtc, bookingData, vehicleName, classPrice, applyCode, fill, money, meetFor, minHoursOf, pickupAt, returnEnds, legSides, sameEnds } from "./_trip.mjs";
import { sessionParams, createSession, retrieveSession, expireSession, secretKey, liveKey, keyProblem, stripeKey, EXPIRES_AFTER_S } from "./_stripe.mjs";
import { googleUp, mapSize, routeMap } from "./_google.mjs";
import { mailBooking, mailSoon } from "./_mail.mjs";
import { lobbyAt } from "./_places.mjs";
import { withTables, tables } from "./_book.mjs";
import { loadBook } from "./_prices.mjs";
import { trackToken, carToken } from "./_tracking.mjs";
import { codeStore, codeText, clientHash, customerOf, CODE_SHAPE, CHECKS_PER_MINUTE, KEPT_CODE_MS, KEPT_CODE_LIMIT } from "./_codes.mjs";

const MAX_BODY = 12288;
const MOCK_LIMIT = 100;
const STRIPE_CALLS_PER_WINDOW = 1200;
const READ_CALLS_PER_WINDOW = 1200;
const UNKNOWN_LIMIT = 500;
const CLIENT_CALLS_PER_WINDOW = 10;
const MAIL_WAIT_MS = 1500;
const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
const CENTS = /^\d{1,9}$/;
const MOCK_ID = /^cs_mock_[1-9]\d{7}$/;
const TYPES = ["application/json", "application/x-www-form-urlencoded"];
const TIP_RANGE = { min_cents: TIP_CUSTOM.min, max_cents: TIP_CUSTOM.max };
const HANDOFF = /^(trip_type|(from|stop[12]|to|return_from|return_to)_(text|id|ticket)|hours|date|time|flight|return(_date|_time|_flight)?|passengers|(large|medium|small)_bags)$/;
const mockSessions = new Map();
const SPRINTER_VEHICLE = Object.keys(VEHICLES).find((key) => VEHICLES[key].cls === "sprinter");
const CAR_VEHICLE = Object.keys(VEHICLES).find((key) => VEHICLES[key].cls !== "sprinter");
const extrasBody = () => {
  const extras = tables().EXTRAS;
  return { seat_cents: extras.seat, small_dog_cents: extras["dog-small"], large_dog_cents: extras["dog-large"], stop_cents: extras.stop, min_hours: { car: minHoursOf(CAR_VEHICLE), sprinter: minHoursOf(SPRINTER_VEHICLE) } };
};
const errorText = (code) => (code === "sprinter-hours" ? fill(SPRINTER_HOURS_TEXT, { hours: minHoursOf(SPRINTER_VEHICLE) }) : ERRORS[code].text);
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
const tipsOf = (price) => Object.fromEntries(TIP_PERCENTS.filter(Boolean).map((rate) => [rate, percentCents(price.fare, String(rate))]));

const ridesOf = (trip, price) => {
  const sides = price ? legSides(trip, price) : null;
  if (!sides) return null;
  const ride = (back) => {
    const [fare, fee, tolls] = ["fare", "fee", "tolls"].map((part) => price.legs.reduce((sum, item, i) => sum + (sides[i] === back ? item[part] : 0), 0));
    return { cents: fare + fee + tolls, fare, fee, tolls };
  };
  return [ride(false), ride(true)];
};
const rideCents = (trip, price) => {
  const rides = ridesOf(trip, price);
  return rides ? { rides_cents: rides.map((item, i) => item.cents + price.seats / 2 + (i ? 0 : price.stops + price.meet + price.dogs)) } : {};
};

const withCode = (price, trip, rule) => {
  const done = price && rule ? applyCode(price, trip, rule) : null;
  return done && done.price ? { total_cents: done.price.total, code: rule.code, regular_cents: price.total, ...rideCents(trip, done.price) } : null;
};

function classList(trip, tripReason, now, rule = null) {
  const pickup = nycToUtc(trip.date, trip.time).getTime();
  return Object.keys(CLASSES).map((cls) => {
    const reason = tripReason || noticeReason(trip, cls, now) || classReason(trip, cls);
    const busy = reason ? "" : busyNote(cls, pickup, now) ? BUSY_NOTES[cls] : canadaNote(trip, cls);
    const priced = !reason || reason === "first-notice" ? classPrice(rideOnly(trip), cls) : null;
    const coded = rule && (!reason || reason === "first-notice") ? withCode(priced, { ...trip, class: cls }, rule) : null;
    return { class: cls, name: CLASSES[cls].name, seats: CLASSES[cls].seats, total_cents: priced ? priced.total : null, reason, ...(busy && { busy }), ...rideCents(trip, priced), ...coded };
  });
}

function vehicleList(trip, now, rule = null) {
  const hourly = trip.trip_type === "hour";
  return Object.keys(VEHICLES)
    .filter((key) => VEHICLES[key].cls === "sprinter" || (hourly && VEHICLES[key].cls === "suv"))
    .map((key) => {
      const priced = { ...trip, class: VEHICLES[key].cls, vehicle: key };
      const late = noticeReason(priced, priced.class, now);
      const plain = classReason(priced, priced.class) ? null : priceTrip(rideOnly(priced));
      const coded = rule ? withCode(plain, priced, rule) : null;
      return { vehicle: key, label: VEHICLES[key].name || VEHICLES[key].model, seats: VEHICLES[key].seats || CLASSES[VEHICLES[key].cls].seats, total_cents: plain ? plain.total : null, ...rideCents(trip, plain), ...(late && { reason: late }), ...coded };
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
    field: ["unplaced", "county", "airport-zip", "stop-address"].includes(reason) ? field : "",
    classes: classList(trip, scope === "trip" ? cause : "", now),
    tips: TIP_PERCENTS,
    tip_custom: TIP_RANGE,
    ...extrasBody(),
    earliest: firstSlot(now),
    sprinter_from: sprinterFrom(now),
    ...(trip.route && { route: trip.route }),
    ...(trip.named && { named: trip.named }),
    ...rideBody(trip, size, draw),
    ...contactLinks(trip, ref, total),
  };
}

function codeAnswer(coded, done) {
  if (!coded) return {};
  if (coded.down) return { code_error: { reason: "down", text: codeText("down") } };
  const reason = coded.reason || (done && done.reason);
  if (reason) return { code_error: { reason, text: codeText(reason, coded.rule) } };
  if (!done) return {};
  const values = { code: coded.code, saving: money(done.cents), regular: money(done.price.discount.regular) };
  return { discount: { code: coded.code, cents: done.cents, version: coded.rule.version, regular_cents: done.price.discount.regular - done.price.tip, text: fill(CODE_COPY.saved, values), saved: fill(CODE_COPY.saved, { code: coded.code, saving: values.saving }), tip_note: CODE_COPY.tipNote, message: fill(CODE_COPY.applied, values) } };
}

function optionsBody(trip, ref, check, now, size, draw, coded = null, codes = false) {
  const hourly = trip.trip_type === "hour";
  const plain = check.reason ? null : priceTrip(trip);
  const rule = coded && coded.rule ? coded.rule : null;
  const done = plain && rule ? applyCode(plain, trip, rule) : null;
  const price = done && done.price ? done.price : plain;
  return {
    kind: "options",
    ref,
    service: serviceOf(chargedTrip(trip)),
    legs: hourly ? 0 : trip.legs.length,
    classes: classList(trip, "", now, rule),
    vehicles: vehicleList(trip, now, rule),
    tips: TIP_PERCENTS,
    tip_custom: TIP_RANGE,
    meet: trip.meetOffered,
    meet_cents: trip.meetOffered ? meetFor(trip.class) : null,
    ...extrasBody(),
    selected: { class: trip.class, vehicle: hourly || trip.class === "sprinter" ? trip.vehicle : "", tip: trip.tip, tip_amount: trip.tip === "custom" ? Number(trip.tip_amount) : 0, meet: trip.meet },
    price: price ? { lines: shownLines(price.lines), total_cents: price.total, untipped_cents: price.total - price.tip, tips_cents: tipsOf(plain), currency: "usd", notes: price.notes, ...(ridesOf(trip, price) && { rides: ridesOf(trip, price) }) } : null,
    reason: check.reason,
    pay: Boolean(price) && !check.hold && !check.reason,
    hold: check.hold,
    earliest: firstSlot(now),
    sprinter_from: sprinterFrom(now),
    ...(trip.route && { route: trip.route }),
    ...(trip.named && { named: trip.named }),
    ...lobbies(trip.ends.from),
    ...rideBody(trip, size, draw),
    ...contactLinks(done && done.price ? { ...trip, codeShown: coded.code } : trip, ref, price ? price.total : undefined),
    ...(codes && { codes: true }),
    ...codeAnswer(coded, done),
  };
}

const keptCodes = new Map();

async function codeFor(trip, request, store) {
  if (!store || !trip.code) return null;
  if (!CODE_SHAPE.test(trip.code)) return { code: trip.code, reason: "invalid" };
  const client = clientHash(request);
  const kept = `${client} ${trip.code}`;
  if (!(keptCodes.get(kept) > Date.now()) && !clientBudget(request, "code", CHECKS_PER_MINUTE)) return { code: trip.code, reason: "wait" };
  const customer = customerOf(trip.details);
  const answer = await store.check(trip.code, { client, live: liveKey(), ...customer });
  keptCodes.delete(kept);
  if (answer.rule) {
    keptCodes.set(kept, Date.now() + KEPT_CODE_MS);
    if (keptCodes.size > KEPT_CODE_LIMIT) keptCodes.delete(keptCodes.keys().next().value);
  }
  return { code: trip.code, customer, client, ...answer };
}

async function closeSession(id, key) {
  if (MOCK_ID.test(id)) return mockSessions.has(id) ? "complete" : "expired";
  const ended = await expireSession(id, key);
  if (ended.ok && ended.body && ended.body.status === "expired") return "expired";
  const found = await retrieveSession(id, key);
  return found.ok && found.body && ["expired", "complete"].includes(found.body.status) ? found.body.status : "open";
}

async function holdCode(store, coded, done, input, first, live, until, key) {
  let ref = first;
  let renamed = false;
  let replaced = false;
  for (;;) {
    const held = await store.hold(coded.rule, { ref, cents: done.cents, email: coded.customer.email, phone: coded.customer.phone, client: coded.client, live, until });
    if (held.ok || held.down) return held.ok ? { ref } : { down: true };
    if (held.reason === "ref-taken" && !renamed) {
      renamed = true;
      ref = requestRef(input);
      continue;
    }
    if (held.reason === "ref-taken") return { down: true };
    if (held.reason !== "customer-open" || replaced || !held.open.length) return { reason: held.reason };
    replaced = true;
    for (const open of held.open) {
      if (!open.session_id) return { reason: "customer-open" };
      const state = await closeSession(open.session_id, key);
      if (state === "complete") return { reason: "customer" };
      if (state !== "expired") return { reason: "customer-open" };
      await store.release(open.ref, open.session_id, "replaced");
    }
  }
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

const lobbies = (from, back) => ({ ...(from && lobbyAt(from) && { lobby: true }), ...(back && lobbyAt(back) && { lobby_back: true }) });

function ownView(ends) {
  if (!ends || !ends.own) return {};
  const id = (end) => (end.place && /^[a-z0-9-]{2,24}$/.test(end.place) ? end.place : "");
  return { rt: { from_text: ends.from.text, from_id: id(ends.from), to_text: ends.to.text, to_id: id(ends.to), zf: ends.from.zone, zt: ends.to.zone } };
}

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
  const ends = returnEnds(data);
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
    ...ownView(ends),
    ...lobbies({ zone: text("from_zone"), place: text("from_place"), text: text("from_text") }, ends && ends.from),
    ...(text("legs") === "1" && /^\d{1,4}$/.test(text("minutes")) && { dm: Number(text("minutes")) }),
  };
}

function sessionBody(session) {
  const { status, payment_status } = session;
  if (payment_status !== "paid") return { kind: "session", status, payment_status };
  const metadata = session.metadata || {};
  const stripeTax = session.total_details && Number.isInteger(session.total_details.amount_tax) ? session.total_details.amount_tax : undefined;
  const { summary, lines, value, notes } = receipt(metadata, readSettings(process.env), stripeTax, session.created);
  if (lines.length && lines.reduce((sum, item) => sum + item.cents, 0) !== session.amount_total) console.error("receipt-mismatch", metadata.ref || "");
  const busy = sessionNote(session, metadata.class, pickupAt(metadata));
  const swap = busy ? "" : sprinterNote(metadata.class, metadata.vehicle);
  const signed = [metadata.ref || session.client_reference_id || "", typeof session.id === "string" ? session.id : ""];
  const [tracking, car] = [trackToken(...signed), carToken(...signed)];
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
    ...(swap && { sprinter_note: swap }),
    ...(metadata.short_notice === "1" && { short_notice: true }),
    ...(tripView(metadata) && { trip: tripView(metadata) }),
    ...(tracking && { tracking }),
    ...(car && { car }),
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
  const invalid = (code) => reply(422, { kind: "invalid", code, field: ERRORS[code].field, text: errorText(code) }, `/book#e-${code}`);
  const fields = parseFields(type, text);
  if (!fields) return invalid("form");
  const handoff = !asJson && fields.action === "options" && !String(fields.tip ?? "").trim();
  const input = readInput(asJson ? fields : { ...fields, action: "pay", ...(handoff && { meet: "" }) });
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
  if (sameEnds(trip)) return invalid("same-place");
  const late = noticeReason(trip, trip.class, now);
  if (late && trip.action === "pay") return invalid(late);
  const store = codeStore({ mock: mockMode() });
  const typed = store && trip.code && CODE_SHAPE.test(trip.code) ? { ...trip, codeShown: trip.code } : trip;
  if (check.kind === "quote") return reply(200, quoteBody(typed, ref, late || check.reason, now, { field: check.field, size, draw, cause: check.reason }), `/book#q-${check.reason}${REASONS[check.reason].short && !hourlyStart(trip) ? "-short" : ""}`);
  if (trip.action !== "pay") return json(200, optionsBody(trip, ref, check, now, size, draw, check.reason ? null : await codeFor(trip, request, store), Boolean(store)));
  if (check.reason) return reply(200, quoteBody(typed, ref, check.reason, now, { scope: "class" }), `/book#q-${check.reason}`);
  if (handoff) return redirect(`/book?${new URLSearchParams([...Object.entries(fields).filter(([name, value]) => HANDOFF.test(name) && value), ["action", "options"]])}`);
  if (!String(fields.tip ?? "").trim()) return invalid("tip");
  const plain = priceTrip(trip, settings);
  if (plain.total > STRIPE_MAX_CENTS) return invalid("tip_amount");
  const coded = await codeFor(trip, request, store);
  const done = coded && coded.rule ? applyCode(plain, trip, coded.rule) : null;
  const price = done && done.price ? done.price : plain;
  const shownTrip = done && done.price ? { ...trip, codeShown: coded.code } : coded && coded.down ? typed : trip;
  if (check.hold) return reply(200, quoteBody(shownTrip, ref, check.hold, now, { scope: "hold", total: price.total }), `/book#q-${check.hold}`);
  if (coded && coded.down) return reply(503, { ...errorBody("codes", contactLinks(typed, ref, plain.total), "pay"), text: CODE_COPY.reasons.down }, "/book#q-error");
  const refused = coded && (coded.reason || (done && done.reason));
  const codeInvalid = (reason) => reply(422, { kind: "invalid", code: "code", field: "code", reason, text: codeText(reason, coded.rule) }, "/book#e-code");
  if (refused) return codeInvalid(refused);
  const detail = checkDetails(trip, asJson);
  if (detail) return invalid(detail.code);
  if (done && coded.rule.per_customer && !(coded.customer.email && coded.customer.phone)) return codeInvalid("details");
  const origin = production() ? SITE_ORIGIN : new URL(request.url).origin;
  let paid = requestRef(input);
  const ask = classReason(trip, trip.class);
  if (ask) return reply(200, quoteBody(shownTrip, ref, ask, now, { scope: "class" }), `/book#q-${ask}`);
  const shown = asJson && CENTS.test(fields.shown_cents || "") ? Number(fields.shown_cents) : null;
  if (shown !== null && shown !== price.total) {
    const saving = done && done.price ? done.cents : 0;
    const showed = CENTS.test(fields.code_cents || "") ? Number(fields.code_cents) : 0;
    const changed = trip.code && (saving !== showed || (done && done.price && String(coded.rule.version) !== String(fields.code_version || ""))) ? "code" : "price";
    const untipped = { ...trip, tip: 0, tip_amount: "" };
    return json(409, { ...optionsBody(trip, ref, check, now, null, false, coded, Boolean(store)), ...contactLinks(done && done.price ? { ...untipped, codeShown: coded.code } : untipped, ref, price.total - price.tip), changed, text: CODE_COPY.guard[changed].replace("{from}", money(shown)).replace("{to}", money(price.total)) });
  }
  const stands = lobbies(trip.ends.from, trip.ends.return_from);
  const until = new Date((Math.floor(Number(now) / 1000) + EXPIRES_AFTER_S) * 1000).toISOString();
  const hold = async (key) => {
    if (!done || !done.price) return { ref: paid };
    const held = await holdCode(store, coded, done, input, paid, liveKey(), until, key);
    if (held.ref) paid = held.ref;
    return held;
  };
  const holdFailed = (held) => (held.down ? reply(503, { ...errorBody("codes", contactLinks(shownTrip, ref, price.total), "pay"), text: CODE_COPY.reasons.down }, "/book#q-error") : codeInvalid(held.reason));
  if (mockMode()) {
    const held = await hold("");
    if (!held.ref) return holdFailed(held);
    const url = `/booking-confirmed?session_id=${rememberMock(sessionParams(trip, price, paid, settings, now, origin))}`;
    if (done && done.price) store.paid(paid);
    return reply(200, { kind: "pay", ref: paid, url, ...stands }, url);
  }
  const key = stripeKey();
  if (!key || !clientBudget(request, "create", CLIENT_CALLS_PER_WINDOW) || !stripeBudget("stripe-create", STRIPE_CALLS_PER_WINDOW)) {
    return fail(503, "unavailable", contactLinks(shownTrip, ref, price.total));
  }
  const held = await hold(key);
  if (!held.ref) return holdFailed(held);
  const release = () => (done && done.price ? store.release(paid, null, "failed") : null);
  const params = sessionParams(trip, price, paid, settings, now, origin);
  const result = await createSession(params, key);
  if (!result.ok || !result.body || !checkoutUrl(result.body.url)) {
    console.error("stripe", result.status, result.requestId, ref);
    await release();
    return fail(502, "stripe", contactLinks(shownTrip, ref, price.total));
  }
  if (result.body.amount_total !== price.total) {
    console.error("amount-mismatch", result.body.amount_total, price.total, paid);
    if (typeof result.body.id === "string") await expireSession(result.body.id, key);
    await release();
    return fail(502, "stripe", contactLinks(shownTrip, ref, price.total));
  }
  if (done && done.price && typeof result.body.id === "string") await store.session(paid, result.body.id);
  return reply(200, { kind: "pay", ref: paid, url: result.body.url, ...stands }, result.body.url);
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
  if (result.body.metadata && result.body.metadata.kind === "difference") return json(200, { kind: "unknown" });
  const body = sessionBody(result.body);
  if (body.payment_status === "paid") await mailSoon(mailBooking(result.body, key, { oidc: request.headers.get("x-vercel-oidc-token") || "", untrusted: true }), MAIL_WAIT_MS);
  return json(200, body);
}

export async function POST(request) {
  const seen = {};
  try {
    const book = await loadBook();
    return await withTables(book, () => handlePost(request, seen));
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
