import { jsonRequest, clientBudget, clientKey, instanceBudget, production } from "./_http.mjs";
import {
  portalSettings, authCall, adminCall, rpc, verifyAccess, roleOf, resolveSession, sessionCookies, sessionShape, clearCookies, readCookies, deviceOf, deviceCookie, newDevice, tryHash,
  endGuests, guestEmail, guestEmails, isUuid, GUEST_DOMAIN, signOut, portalWave, dispatchContact, staffOff, heldGuests, STAFF, STAFF_DAYS, CODE_HOURS, DRIVER_HOURS, SHEET_HOURS,
} from "./_portal.mjs";
import { addressesFor, placesOf } from "./_addresses.mjs";
import { CLASSES, VEHICLES, CLASS_DEFAULT_VEHICLE, OWNER_PLACES, FLAT_TOWNS, CODE_AMOUNT, CODE_MINIMUM, LONG_EXAMPLE, LONG_PREVIEWS, TRIP_AIRPORT_PREVIEW, HAMPTONS_EXAMPLE, PAIR_EXAMPLE, HPN_EXAMPLE, HOURS, PASSENGERS, MAX_DOGS, ELECTRIC_RANGE_MILES, NOTICE_MINUTES, MIN_NOTICE_MINUTES, SPRINTER_NOTICE_HOURS, FREE_WAIT_MINUTES, CANCEL_TIERS, TIP_PERCENTS, PA_TOLLS, TOLL_CLASS, CONTACT } from "./_rates.mjs";
import { FACTORY, withTables } from "./_book.mjs";
import {
  KEYS, KEY_NAMES, FACTORY_BOOK, FACTORY_EXAMPLES, SECTIONS, pricingDay, checkBook, diffBooks, fillBook, tablesOf, timesSquare, exampleFigures, keySpec, keyLabel, valueText, shownValue, autoFigures, changeLine, boundsText, pricesLive, dropBook, hourRate,
  rowName, rateName, routeName, routeNote, pairName, exampleName, exampleCard, sectionKeys, PAGES_TEXT, PAGES_SOON,
  AIRPORTS, AIRPORT_LABELS, CARD_KEYS, SPRINTERS, TIMES_SQUARE, lineKeys, loadState, boroughFigures, BOROUGH_TOWNS, hpnFigures, HPN_RATES, HPN_LABEL,
} from "./_prices.mjs";
import { deploySoon, pagesFollow } from "./_deploy.mjs";
import { rateModel, llmsBlock } from "./_rates-page.mjs";
import { mailOwners, mailRider, mailLetter, changeLetter, moveChanges, mailSoon, cancelChanges } from "./_mail.mjs";
import { tellRider, riderMails } from "./_details.mjs";
import { tellStep, placePickups, arriveAsk } from "./_notices.mjs";
import { calendarSettings, moveEvents, updateEvents } from "./_calendar.mjs";
import { keyProblem, secretKey, retrieveSession, updateMetadata } from "./_stripe.mjs";
import { editsOn, planEdit, EditRefusal, changeRows, changeLines, pairsOf, driverLines, driverLegs, rideWarnings, driveWanted, driveMinutes, reuseOf, overlay, viewLegs, letterId, websitePrice, zipUnknown, wallOf, terminalsOf, PRICE_KEYS, RIDER_KEYS, later, phoneOf } from "./_edits.mjs";
import { pricesOn, readiness, descriptorOf, rideLine, sendPlan, closeLink, probe } from "./_price-steps.mjs";
import { addressOk } from "./_smtp.mjs";
import { CODE_SHAPE, CODE_TRIPS, codesOn } from "./_codes.mjs";
import { CODE_CLASSES, readInput, resolveTrip, checkTrip, classReason, noticeReason, priceTrip, legBasis, rateKey, hourlyStart, minHoursOf } from "./_trip.mjs";
import { REASONS } from "./_copy.mjs";
import { localById } from "./_places.mjs";
import { googleUp } from "./_google.mjs";
import { RESUME, STOP_WORD, stopSettings, stopUsers, listed, mayStop, stopTry, mailStop, pauseSite } from "./_site-stop.mjs";
import { DRIVER_OPS as HOST_OPS, DRIVER_GUEST, DRIVER_ORIGIN, driverOn, onDriverHost } from "./_driver-host.mjs";
import { manualOn, planNew, payOf, priceFor, newWarnings, possibleTwins, priceFar, reviewRows, manualView, riderTexts, notInPrice } from "./_manual.mjs";
import { TRACK_TOKEN, trackKey, trackOk } from "./_tracking.mjs";
import { riderCar } from "./_car.mjs";
import { LOCATION_OPS, LOCATION_CODES, locationRun, routeMaps, pointsOf } from "./_location.mjs";
import { watchView, tellOwner } from "./_watch.mjs";
import { TRACKER_OPS, TRACKER_PATH, TRACKER_CODES, trackerRun, otherRun, withTracker } from "./_tracker.mjs";

const MAX_BODY = 16384;
const SIGNINS_PER_MINUTE = 10;
const PASSWORDS_PER_MINUTE = 10;
const PASSWORD_MIN = 12;
const PASSWORD_MAX_BYTES = 72;
const TEMP_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const LINK_CHECKS_PER_MINUTE = 30;
const MAX_PAIRS = 40;
const KEEP_PAIRS = 16;
const LINK_STATES = ["open", "locked", "code-expired", "ended"];
const CHANGED = ["reassigned", "unassigned", "driver-off", "refunded", "replaced", "reset", "ride-changed", "cancelled"];
const STRIPE_READ_MS = 5000;
const PRICE_CHOICES = ["keep", "website", "set"];
const SETTLE_KINDS = ["paid-outside", "refunded-outside", "not-collected"];
const NEW_PER_MINUTE = 10;
const STUCK_LINK_MS = 60000;
const BAN = "876000h";
const WHEN = ["upcoming", "today", "soon", "week", "past", "all"];
const FILTERS = ["any", "unassigned", "assigned", "live", "completed", "refunded"];
const STATUSES = ["on_the_way", "arrived", "onboard", "completed"];
const RESET_TO = ["assigned", "on_the_way", "arrived", "onboard"];
const SENT_BY = ["text", "whatsapp", "email", "call"];
const SENT_TO = ["rider", "passenger"];
const DETAILS_MAILS_PER_MINUTE = 5;
const DETAILS_MAIL_GAP_MS = 600000;
const DETAILS_WAIT_MS = 2500;
const STEP_WAIT_MS = 2500;
const TOLD_STEPS = ["on_the_way", "arrived"];
const TRACKING_PER_MINUTE = 10;
const TRACKING_PER_INSTANCE = 300;
const TRACKING_SHUT = ["tracking-closed", "tracking-limit"];
const SITE = "https://www.nycluxride.com";
const CODE = /^\d{6,10}$/;
const ALL = ["owner", "dispatcher", "driver"];
const DRIVER_OPS = ["ride", "ride-status", ...LOCATION_OPS, ...TRACKER_OPS];
const WAVE_2_OPS = ["link", "link-code", "driver-signin", "link-state", "sheet-unlock", ...DRIVER_OPS];
const PICKUP = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const NY_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const TWIN_MS = 3600000;
const TWIN_WINDOWS = 8;
const DRIVER_APP = "Dispatch & Booking";
const TRIP_COMPANY = { name: "NYC LUX RIDE", phone: phoneShown(CONTACT.tel), email: CONTACT.email, website: new URL(SITE).host };
const PASSENGER_TEXT = { way: "This is your driver for NYC LUX RIDE. I'm on my way.", there: "This is your driver for NYC LUX RIDE. I'm at the pickup." };
const MESSAGE_STEPS = ["assigned", "on_the_way", "arrived"];
const passengerText = (status, said) => (MESSAGE_STEPS.includes(status) ? { passenger_message: PASSENGER_TEXT[status === "arrived" || said === true ? "there" : "way"] } : {});

class Refusal extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function respond(status, body, cookies = []) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(JSON.stringify(body), { status, headers });
}

const fail = (status, code, cookies, extra = {}) => respond(status, { kind: "error", code, ...extra }, cookies);
const str = (value, max) => (typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, max) : "");
const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);
const whole = (value, low, high, fallback) => (Number.isInteger(value) && value >= low && value <= high ? value : fallback);

function isoDay(value) {
  const text = typeof value === "string" ? value : "";
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text) throw new Refusal(400, "bad-date");
  return text;
}

function needId(value) {
  if (!isUuid(value)) throw new Refusal(400, "bad-id");
  return value;
}

export function phoneE164(value) {
  const raw = str(value, 40);
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return `+${digits}`;
  if (raw.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

const DB_CODES = { "42501": [403, "forbidden"], P0002: [404, "not-found"], "23505": [409, "tlc-taken"], "23514": [400, "invalid"], "22P02": [400, "invalid"], "22007": [400, "invalid"], "22008": [400, "invalid"], "22021": [400, "invalid"], "22P05": [400, "invalid"] };
const KNOWN = ["bad-leg", "booking-closed", "driver-unavailable", "leg-completed", "leg-closed", "bad-status", "bad-filter", "self", "email-taken", "own-password", "prices-changed", "prices-bad", "no-change", "prices-busy", "code-changed", "code-taken", "code-locked", "codes-busy", "code-used", "code-bad", "leg-changed", "bad-channel",
  "booking-changed", "edit-bad", "place-pick", "return-before", "price-changed", "price-bad", "price-busy", "settings-changed", "bad-date", "refund-high", "no-link", "already-sent", "link-locked", "link-used", "new-bad", "new-busy", "no-sheet", ...TRACKING_SHUT, ...LOCATION_CODES, ...TRACKER_CODES];
const ENDED = { "access-off": "access-off", "session-ended": "signed-out" };
const ended = (body) => (body && body.code === "42501" && Object.hasOwn(ENDED, body.message) ? ENDED[body.message] : "");

async function data(settings, fn, args, token) {
  const result = await rpc(settings, fn, args, token);
  if (result.ok) return result.body;
  const body = result.body || {};
  if (result.status === 401) throw new Refusal(401, "signed-out");
  if (ended(body)) throw new Refusal(401, ended(body));
  if (body.code === "42501" && body.message === "set-password") throw new Refusal(403, "set-password");
  if (body.code === "22023" && body.hint === "leg-changed") throw new Refusal(409, "leg-changed");
  if (body.code === "22023" && body.hint === "leg-old") throw new Refusal(409, "leg-old");
  if (body.code === "22023" && KNOWN.includes(body.message)) throw new Refusal(409, body.message);
  const mapped = DB_CODES[body.code];
  if (mapped) throw new Refusal(mapped[0], mapped[1]);
  if (result.status === 403) throw new Refusal(403, "forbidden");
  console.error("portal-rpc", fn, result.status, body.code || "");
  throw new Refusal(502, "database");
}

const user = (ctx, fn, args) => data(ctx.settings, fn, args, ctx.token);
const getBooking = async (ctx, id) => routeMaps(await user(ctx, "get_booking", { p_id: id }));
const service = (ctx, fn, args) => data(ctx.settings, fn, args, null);
const unknown = (cookies) => fail(404, "unknown", cookies);
const caller = (claims) => ({ id: claims.sub, email: claims.email });
const stopFlag = (me, claims, stop = stopSettings()) => (me && me.set_password === false && me.id === claims.sub && mayStop(stop, me, me.role) && mayStop(stop, caller(claims), roleOf(claims)) ? { site_stop: true } : {});
const meOf = ({ manual, ...me }) => ({ ...me, ...(manual === true && manualOn() && pricesOn() && STAFF.includes(me.role) && { manual: true }) });
const flagsOf = (me) => (me && STAFF.includes(me.role) ? { ...(editsOn() && { edits: true }), ...(pricesOn() && (editsOn() || me.role === "owner") && { prices: true }), ...(riderMails() && { rider_mail: true }) } : {});

function keepFor(ctx, seconds) {
  const refresh = ctx.refresh || readCookies(ctx.request, ctx.guest).refresh;
  if (ctx.token && refresh && seconds > 0) ctx.cookies = sessionCookies({ access_token: ctx.token, refresh_token: refresh }, seconds, ctx.guest);
}

const sheetOf = (ride) => ({ ...ride, terminals: rideTerminals(ride) });
const appHome = (request) => (onDriverHost(request.url) ? DRIVER_ORIGIN : origin(request));
function carInput(car) {
  if (car === null) return null;
  if (typeof car !== "object" || Array.isArray(car)) throw new Refusal(400, "invalid");
  const [year, make, model, color] = [["year", 10], ["make", 60], ["model", 60], ["color", 60]].map(([key, max]) => str(car[key], max));
  if (year && !/^\d{4}$/.test(year)) throw new Refusal(400, "invalid");
  return year || make || model || color ? { year, make, model, color } : null;
}

const driverSheet = ({ state, ride, said }, home) => ({
  ...sheetOf(ride), ...(Date.parse(ride.sheet_unlocked_until) > Date.now() && { company: TRIP_COMPANY }),
  ...(state === "live" && passengerText(ride.status, said)),
  ...(ride.location && ride.location.tracker && { track_url: `${home}${TRACKER_PATH}` }),
});

async function sameStep(ctx, from) {
  const mine = await user(ctx, "my_ride");
  if (mine && mine.state === "live" && STATUSES.indexOf(mine.ride.status) < STATUSES.indexOf(from)) throw new Refusal(409, "step-changed");
}

async function tripRecord(ctx, d) {
  const assignment = needId(d.assignment);
  const found = await user(ctx, "trip_record", { p_assignment: assignment });
  return sheetOf((await addressesFor(ctx.settings, { assignment })) ? await user(ctx, "trip_record", { p_assignment: assignment }) : found);
}

async function revokeFrom(ctx, result, reason) {
  const ids = Array.isArray(result && result.revoke) ? result.revoke : [];
  if (ids.length) await endGuests(ctx.settings, ids, reason);
  return result;
}

function origin(request) {
  return production() ? SITE : new URL(request.url).origin;
}

function rideMessage(link, url) {
  const when = PICKUP.format(new Date(link.starts_at));
  return [`${DRIVER_APP} trip ${link.ref}${link.leg === 2 ? " (return)" : ""}`, `Pickup ${when}`, `Open ${url}`, "The code comes in a separate message.", "After Ride Completed the link shows only the trip sheet, for 48 hours."].join("\n");
}

const codeMessage = (code) => `${DRIVER_APP} code for your ride link: ${code}`;
const waUrl = (number, message) => (number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "");

export function phoneShown(value) {
  const d = String(value || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return d ? `+${d}` : "";
}

const detailsRows = (d) => [["Trip", `${d.ref}${d.leg === 2 ? " (return)" : ""}`], ["Pickup", PICKUP.format(new Date(d.starts_at))], ["Driver", d.driver],
  ["Driver phone", phoneShown(phoneE164(d.driver_phone))], ["Car", d.car_line], ["License plate", d.plate]].filter(([, value]) => value);

export function detailsMessage(d) {
  const words = { Trip: "NYC LUX RIDE trip", Pickup: "Pickup", Driver: "Your driver:", "Driver phone": "Driver phone:", Car: "Car:", "License plate": "License plate:" };
  return detailsRows(d).map(([name, value]) => `${words[name]} ${value}`).join("\n");
}

export const smsUrl = (phone, message) => (phone ? `sms:${phone}?&body=${encodeURIComponent(message)}` : "");

function detailsOf(d) {
  const message = detailsMessage(d);
  const riderPhone = phoneE164(d.rider_phone);
  const passengerPhone = phoneE164(d.passenger_phone);
  const separate = Boolean(d.passenger) && d.passenger !== d.rider;
  const person = (to, name, phone) => ({ to, name: name || "", phone, sms: smsUrl(phone, message), whatsapp: waUrl(phone.replace(/\D/g, ""), message) });
  const recipients = [
    ...(separate && passengerPhone && passengerPhone !== riderPhone ? [person("passenger", d.passenger, passengerPhone)] : []),
    { ...person("rider", d.rider, riderPhone), email: addressOk(d.rider_email) ? d.rider_email : "" },
  ];
  return { assignment: d.assignment_id, leg: d.leg, driver: d.driver, plate: Boolean(d.plate), car: Boolean(d.car_line), message, recipients, passenger_without_phone: separate && !passengerPhone };
}

async function sendDetails(ctx, d) {
  const channel = oneOf(d.channel, SENT_BY, "");
  const to = oneOf(d.to, SENT_TO, "");
  if (!channel || !to || (["email", "call"].includes(channel) && to !== "rider")) throw new Refusal(400, "bad-channel");
  const found = await user(ctx, "driver_details", { p_assignment: needId(d.assignment) });
  const details = detailsOf(found);
  const person = details.recipients.find((entry) => entry.to === to);
  if (!person || (["text", "whatsapp"].includes(channel) && !person.phone)) throw new Refusal(400, "bad-channel");
  const log = () => user(ctx, "log_details", { p_assignment: details.assignment, p_channel: channel, p_to: to });
  if (channel !== "email") return log();
  if (found.emailed_at && Date.now() - Date.parse(found.emailed_at) < DETAILS_MAIL_GAP_MS) throw new Refusal(409, "already-sent");
  if (!clientBudget(ctx.request, "portal-details", DETAILS_MAILS_PER_MINUTE)) throw new Refusal(429, "slow-down");
  if (!person.email) throw new Refusal(409, "no-email");
  const claimed = await service(ctx, "details_claim", { p_assignment: details.assignment });
  if (!claimed || claimed.ok !== true) throw new Refusal(409, "already-sent");
  let mailed = "failed";
  try {
    mailed = await mailRider({
      kind: "details", to: { name: person.name, address: person.email }, subject: `Your NYC LUX RIDE driver, trip ${found.ref}`,
      preheader: [found.driver, found.car_line, found.plate && `license plate ${found.plate}`].filter(Boolean).join(", "), heading: "Your driver", rows: detailsRows(found), test: found.livemode === false, ref: `details-${details.assignment}`,
    });
    if (mailed === "sent") {
      try {
        await log();
      } catch (error) {
        if (error instanceof Refusal && error.status === 401) throw error;
        console.error("portal-details-log");
      }
    }
  } finally {
    await claimDone(ctx, claimed.claim, mailed === "sent");
  }
  return { mailed };
}

async function assignDriver(ctx, d) {
  const expected = Object.hasOwn(d, "expected") ? { p_expected: d.expected === null ? null : needId(d.expected) } : {};
  const result = await revokeFrom(ctx, await user(ctx, "assign_driver", { p_booking: needId(d.booking), p_leg: whole(d.leg, 1, 2, 0), p_driver: needId(d.driver), ...expected }), "reassigned");
  const owner = roleOf(ctx.claims) === "owner";
  const self = owner && d.self === true;
  if (self && result.unchanged) await user(ctx, "take_ride", { p_assignment: result.assignment_id });
  if (self && d.over === true) {
    await revokeFrom(ctx, await user(ctx, "staff_status", { p_assignment: result.assignment_id, p_status: "completed" }), "completed");
    return { ...result, rider: { plan: "closed" } };
  }
  if (!owner && !result.unchanged) keep(tellOwner(ctx.settings, result.assignment_id));
  const rider = await mailSoon(tellRider(ctx.settings, result.assignment_id), DETAILS_WAIT_MS);
  return { ...result, rider: rider && rider.plan ? rider : { plan: rider === "waiting" ? "sending" : "error" } };
}

async function tellSoon(ctx, assignment, step) {
  const told = await mailSoon(tellStep(ctx.settings, assignment), STEP_WAIT_MS);
  return { told: told && typeof told === "object" ? told : { [step]: { state: "sending" } } };
}

const claimDone = (ctx, claim, sent) => service(ctx, "claim_done", { p_claim: claim, p_sent: sent }).catch(() => console.error("portal-mail-claim"));

async function guestCode(ctx, email) {
  const generated = await adminCall(ctx.settings, "POST", "generate_link", { type: "magiclink", email });
  const props = generated.body && (generated.body.properties || generated.body);
  const code = props && typeof props.email_otp === "string" ? props.email_otp : "";
  if (generated.ok && CODE.test(code)) return code;
  console.error("portal-guest-code", generated.status);
  return "";
}

function linkReply(ctx, link, code, driverLink) {
  const url = `${driverLink ? DRIVER_ORIGIN : origin(ctx.request)}/portal/ride#g=${link.guest_id}`;
  const issued = Date.now();
  const codeEnds = Math.min(issued + CODE_HOURS * 3600000, new Date(link.ends_at).getTime());
  const message = rideMessage(link, url);
  const wa = String(link.driver_whatsapp || link.driver_phone || "").replace(/\D/g, "");
  const backupUrl = `${SITE}/portal/ride#g=${link.guest_id}`;
  const backupMessage = rideMessage(link, backupUrl);
  const owner = roleOf(ctx.claims) === "owner";
  return {
    url, code, message, code_message: codeMessage(code), ends_at: link.ends_at, code_ends_at: new Date(codeEnds).toISOString(), starts_at: link.starts_at, driver: link.driver,
    whatsapp: waUrl(wa, message), whatsapp_code: waUrl(wa, codeMessage(code)), ...(link.previous && { replaced: true }),
    ...(driverLink && owner && { backup: { url: backupUrl, message: backupMessage, whatsapp: waUrl(wa, backupMessage) } }),
    ...(driverLink && !owner && { backup_owner: true }),
  };
}

async function issueLink(ctx, input) {
  if (input.host === "www" && roleOf(ctx.claims) !== "owner") throw new Refusal(403, "forbidden");
  const assignment = needId(input.assignment);
  await user(ctx, "link_check", { p_assignment: assignment });
  const driverLink = driverOn(production(), process.env.DRIVER_HOST) && input.host !== "www";
  const guest = crypto.randomUUID();
  const email = guestEmail(guest, driverLink ? DRIVER_GUEST : GUEST_DOMAIN);
  const made = await adminCall(ctx.settings, "POST", "users", { id: guest, email, email_confirm: true, app_metadata: { portal_role: "driver" } });
  if (!made.ok) {
    console.error("portal-guest-create", made.status);
    await endGuests(ctx.settings, [guest], "failed");
    throw new Refusal(502, "auth");
  }
  const code = await guestCode(ctx, email);
  if (!code) {
    await endGuests(ctx.settings, [guest], "failed");
    throw new Refusal(502, "auth");
  }
  let link;
  try {
    link = await user(ctx, "attach_link", { p_assignment: assignment, p_guest: guest });
  } catch (error) {
    await endGuests(ctx.settings, [guest], "failed");
    throw error;
  }
  if (link.previous) await endGuests(ctx.settings, [link.previous], "replaced");
  await addressesFor(ctx.settings, { assignment });
  return linkReply(ctx, link, code, driverLink);
}

async function codeAgain(ctx, input) {
  const assignment = needId(input.assignment);
  const found = await user(ctx, "code_again_check", { p_assignment: assignment });
  const guest = found && isUuid(found.guest) ? found.guest : "";
  if (!guest || !guestEmails(guest).includes(found.email)) throw new Refusal(409, "no-link");
  const used = await usedAtAuth(ctx.settings, guest);
  if (used === null) throw new Refusal(502, "auth");
  if (used) throw new Refusal(409, "link-used");
  const code = await guestCode(ctx, found.email);
  if (!code) throw new Refusal(502, "auth");
  const link = await user(ctx, "code_again", { p_assignment: assignment, p_guest: guest });
  return { ...linkReply(ctx, link, code, found.email === guestEmail(guest, DRIVER_GUEST)), again: true };
}

function tempPassword() {
  const groups = [];
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(40));
    const picked = [...bytes].filter((b) => b < 224).slice(0, 20).map((b) => TEMP_LETTERS[b % TEMP_LETTERS.length]).join("");
    if (picked.length === 20 && /[A-Z]/.test(picked) && /[a-z]/.test(picked) && /\d/.test(picked)) {
      for (let i = 0; i < 20; i += 5) groups.push(picked.slice(i, i + 5));
      return groups.join("-");
    }
  }
}

const CHECKS = { "locked-out": [429, "locked-out"], "wrong-password": [400, "wrong-password"], "same-password": [400, "same-password"] };

function newPassword(value) {
  const password = typeof value === "string" ? value : "";
  if (password.length < PASSWORD_MIN) throw new Refusal(400, "password-short");
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) throw new Refusal(400, "password-long");
  return password;
}

async function setPassword(ctx, id, password) {
  const result = await adminCall(ctx.settings, "PUT", `users/${id}`, { password });
  if (result.ok) return;
  const code = result.body && typeof result.body.error_code === "string" ? result.body.error_code : "";
  if (result.status === 422 && code === "weak_password") throw new Refusal(400, "weak-password");
  if (result.status === 422 && code === "same_password") throw new Refusal(400, "same-password");
  console.error("portal-password", result.status);
  throw new Refusal(502, "auth");
}

function stopGuard(ctx, person) {
  const users = stopUsers();
  if (listed(users, person) && !(roleOf(ctx.claims) === "owner" && listed(users, caller(ctx.claims)))) throw new Refusal(403, "forbidden");
}

async function addStaff(ctx, d) {
  const input = { p_email: str(d.email, 254).toLowerCase(), p_name: str(d.name, 80), p_role: str(d.role, 20) };
  await user(ctx, "check_new_staff", input);
  stopGuard(ctx, { email: input.p_email });
  const password = tempPassword();
  const made = await adminCall(ctx.settings, "POST", "users", { email: input.p_email, password, email_confirm: true, app_metadata: { portal_role: input.p_role } });
  if (!made.ok || !made.body || !isUuid(made.body.id)) {
    if (made.status === 422 && made.body && made.body.error_code === "email_exists") throw new Refusal(409, "email-taken");
    console.error("portal-staff-create", made.status);
    throw new Refusal(502, "auth");
  }
  try {
    return { ...(await user(ctx, "add_staff", { p_id: made.body.id, ...input })), password };
  } catch (error) {
    const gone = await adminCall(ctx.settings, "DELETE", `users/${made.body.id}`);
    if (!gone.ok) console.error("portal-staff-undo", gone.status);
    throw error;
  }
}

async function resetStaff(ctx, d) {
  const id = needId(d.id);
  const target = (await user(ctx, "list_staff")).find((p) => p.id === id);
  if (!target) throw new Refusal(404, "not-found");
  if (target.self) throw new Refusal(409, "own-password");
  stopGuard(ctx, target);
  const password = tempPassword();
  await setPassword(ctx, id, password);
  return { ...(await user(ctx, "reset_staff", { p_id: id })), password };
}

async function changePassword(ctx, d) {
  if (!clientBudget(ctx.request, "portal-password", PASSWORDS_PER_MINUTE)) throw new Refusal(429, "slow-down");
  const password = newPassword(d.password);
  const current = typeof d.current === "string" ? d.current.slice(0, 200) : "";
  if (current && current === password) throw new Refusal(400, "same-password");
  const check = await user(ctx, "password_check", { p_current: current, p_new: password });
  if (!check || check.ok !== true) throw new Refusal(...CHECKS[check && Object.hasOwn(CHECKS, check.reason) ? check.reason : "wrong-password"]);
  await setPassword(ctx, ctx.claims.sub, password);
  try {
    await service(ctx, "password_saved", { p_user: ctx.claims.sub, p_password: password });
  } catch (error) {
    if (error instanceof Refusal && error.status === 401) throw error;
    throw new Refusal(401, "password-saved");
  }
  const back = typeof ctx.claims.email === "string" ? await authCall(ctx.settings, "token?grant_type=password", { email: ctx.claims.email, password }) : null;
  const session = back && back.ok ? sessionShape(back.body) : null;
  const claims = session ? await verifyAccess(session.access_token, ctx.settings) : null;
  const me = claims && claims.sub === ctx.claims.sub && STAFF.includes(roleOf(claims)) ? await rpc(ctx.settings, "me", {}, session.access_token) : null;
  if (!me || !me.ok || !me.body || me.body.id !== ctx.claims.sub || !STAFF.includes(me.body.role) || me.body.set_password !== false) {
    if (session) await signOut(ctx.settings, session.access_token);
    else console.error("portal-password-signin", back ? back.status : 0);
    throw new Refusal(401, me && me.ok ? "signed-out" : (me && ended(me.body)) || "password-saved");
  }
  ctx.cookies = sessionCookies(session, STAFF_DAYS * 86400);
  return { ...meOf(me.body), wave: ctx.wave, ...flagsOf(me.body), ...stopFlag(me.body, claims) };
}

const LADDER = ["sedan", "suv", "premium", "first"];
const CLASS_NAMES = { sedan: "Executive Sedan", suv: "Business SUV", premium: "Business Premium SUV", first: "First Class" };
const PRICE_KINDS = ["edit", "reset", "undo"];
const SECTION_IDS = SECTIONS.map((section) => section.id);
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
const LARGE_CHANGE = 0.25;
const LONG_SHOWN = [LONG_EXAMPLE, ...LONG_PREVIEWS].map((example) => example.id);
const TRIP_SHOWN = [...LONG_SHOWN, TRIP_AIRPORT_PREVIEW.id];
const BOROUGH_NAMES = { brooklyn: "Brooklyn", queens: "Queens", bronx: "The Bronx", "staten-island": "Staten Island" };
const EXAMPLE_SPRINTER = CLASS_DEFAULT_VEHICLE.sprinter;
const cents = (value) => `$${(value / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const HELD = { route: "Fixed route", north: "True North is lower, so customers pay this." };
const TRIPS_HELD = "True North is lower on some of these trips, so customers pay less than your price there. To charge your price, turn off Stay under True North in Rules.";

async function viewOf(book) {
  const table = tablesOf(book);
  const day = pricingDay();
  const [figures, examples, boro, hpn] = await Promise.all([timesSquare(table, day), exampleFigures(table, day), boroughFigures(table, day), hpnFigures(table, day)]);
  return { ...figures, examples, boro, hpn };
}

const cleared = (book, groups) => ({ ...book, ...Object.fromEntries(KEYS.filter((spec) => groups.includes(spec.group)).map((spec) => [spec.key, null])) });
async function openFigures(book) {
  const day = pricingDay();
  const [figures, boro] = await Promise.all([timesSquare(tablesOf(cleared(book, ["air", "boro"])), day), boroughFigures(tablesOf(cleared(book, ["boro"])), day)]);
  return { air: figures.air, boro };
}

const exampleAt = (view, id, key) => (view.examples[id] && view.examples[id][key]) || null;
const cheapest = (view, cls) => AIRPORTS.reduce((low, airport) => (view.air[cls][airport] < view.air[cls][low] ? airport : low), AIRPORTS[0]);
const HPN_NAME = `${exampleName(HPN_EXAMPLE.id)}, ${rateName("suv")}`;

function figureOf(view, spec, book = null) {
  if (spec.group === "air") return view.air[spec.cls][spec.airport];
  if (spec.group === "nyc") return view.nyc[spec.rate][spec.airport];
  if (spec.group === "boro") return view.boro[spec.cls][spec.airport][spec.zone];
  if (spec.group === "low") return view.low[spec.rate];
  if (spec.group === "airlow") return view.air[spec.cls][cheapest(view, spec.cls)];
  if (spec.group === "hpn") return view.hpn.suv;
  if (spec.group === "hour") return view.hour[spec.vehicle].total;
  if (spec.group === "long" || spec.group === "trip") return exampleAt(view, LONG_EXAMPLE.id, spec.rate || spec.cls).total;
  if (spec.group === "pair" && exampleAt(view, spec.pair, spec.rate)) return exampleAt(view, spec.pair, spec.rate).total;
  if (spec.group === "hours") return view.hour[spec.kind === "sprinter" ? EXAMPLE_SPRINTER : "sedan"].total;
  if (spec.rule === "hamptons" || spec.rule === "hamptons-long") return exampleAt(view, HAMPTONS_EXAMPLE.id, spec.rule === "hamptons" ? "sedan" : "electric").total;
  if (spec.rule === "fee") return view.hour.sedan.total;
  if (spec.rule === "north" || spec.rule === "north-less") return exampleAt(view, LONG_EXAMPLE.id, "sedan").total;
  return book ? book[spec.key] : null;
}

function noteOf(view, spec, book) {
  const held = (example) => (example && example.held === "north" ? `True North is lower. Customers pay ${cents(example.total)}.` : example && example.held === "route" ? `Fixed route. Customers pay ${cents(example.total)}.` : "");
  if (spec.group === "long") return `Customers pay ${cents(exampleAt(view, LONG_EXAMPLE.id, spec.rate).total)} plus tolls.`;
  if (spec.group === "trip") return held(exampleAt(view, LONG_EXAMPLE.id, spec.cls));
  if (spec.group === "pair") return held(exampleAt(view, spec.pair, spec.rate));
  if (spec.group === "nyc" && Object.hasOwn(FLAT_TOWNS, spec.rate)) return `The same price from ${FLAT_TOWNS[spec.rate].towns.join(", ").replace(/, ([^,]+)$/, " and $1")}.`;
  if (spec.group === "hours") return spec.kind === "sprinter" ? "Every Sprinter" : "Every car except Sprinters";
  if (spec.rule === "north") return "Sedan, SUV, Premium and First Class trips with no stops, airport rides without your own price, Airport to airport, Fixed routes and First Class by the hour.";
  if (spec.group === "hour" && spec.vehicle === "first" && book["rule.north"] === 1) return `Automatic includes your True North dollars off (${cents(book["rule.north-less"]).replace(/\.00$/, "")}) while Stay under True North is on.`;
  if (spec.rule === "north-less") return book["rule.north"] === 0 ? "Not used while off" : "";
  if (spec.rule === "hamptons") return `${exampleName(HAMPTONS_EXAMPLE.id)}, ${rateName("sedan")}: ${cents(figureOf(view, spec))}.`;
  if (spec.rule === "hamptons-long") return `${exampleName(HAMPTONS_EXAMPLE.id)}, ${rateName("electric")}: ${cents(figureOf(view, spec))}.`;
  if (spec.rule === "fee") return "Added to hourly rides and to Electric Class and Sprinter trips by distance. Your airport, sedan and SUV trip and fixed route prices stay the same.";
  if (spec.group === "hpn") return `${HPN_NAME}, about ${shortCents(view.hpn.suv)}.`;
  if (spec.group === "airlow") return `Cheapest from Times Square: ${AIRPORT_LABELS[cheapest(view, spec.cls)]}, about ${shortCents(figureOf(view, spec))}.`;
  if (spec.rule === "nynj") return "Added inside Sedan, SUV, Premium, VIP and First Class trips by distance between New York and New Jersey. Fixed prices do not add it.";
  return "";
}

const CARD_NOTES = {
  hpn: "When on, a trip between Westchester and a place outside New York City costs at least your Westchester price for that car. The VIP First Class SUV always does. Sprinters stay by distance.",
  airlow: "A trip to or from any airport never costs less than this for that car, tolls and fees included. Empty means no lowest price.",
  low: "Short trips never cost less than this, before the service fee and tolls.", wait: "After the free waiting. Shown on the rates page and at checkout. Nothing is charged online." };

function cardOf(spec) {
  if (spec.group === "air" || spec.group === "nyc" || spec.group === "boro") return spec.airport;
  if (spec.group === "low") return "Lowest fare";
  if (spec.group === "airlow") return "Lowest airport price";
  if (spec.group === "hpn") return "Outside New York City";
  if (spec.group === "wait") return "Extra waiting, each minute";
  if (spec.group === "hour") return "Every vehicle";
  if (spec.group === "hours") return "Shortest booking";
  if (spec.group === "long" || spec.group === "trip") return exampleCard();
  if (spec.group === "pair") return pairName(spec.pair);
  if (spec.group === "route") return routeName(spec.route);
  return "";
}

const feeText = (book) => valueText(book["rule.fee"], "rule.fee");
const sectionsOf = (book) => SECTIONS.map((section) => ({ ...section, line: section.line.replace("{fee}", feeText(book)) }));

async function priceRows(book) {
  const [view, open] = await Promise.all([viewOf(book), openFigures(book)]);
  return KEYS.map((spec) => {
    const row = { key: spec.key, group: spec.group, section: spec.section, card: cardOf(spec), name: rowName(spec), label: keyLabel(spec.key), unit: spec.unit, value: book[spec.key] };
    const hours = spec.group === "hour" ? { hours: view.hour[spec.vehicle].hours, rate: hourRate(view.hour[spec.vehicle]), fare: view.hour[spec.vehicle].fare } : {};
    const note = noteOf(view, spec, book);
    return {
      ...row, min: spec.min, max: spec.max, nullable: spec.nullable, figure: figureOf(view, spec, book), ...hours,
      ...(note && { note }), ...(spec.pages && { pages: true, ...(pagesFollow() && { pages_soon: true }) }), ...(spec.group === "route" && { card_note: routeNote(spec.route) }), ...(CARD_NOTES[spec.group] && { card_note: CARD_NOTES[spec.group] }),
      ...(spec.group === "air" && { cls: spec.cls, airport: spec.airport, airport_name: AIRPORT_LABELS[spec.airport], auto: open.air[spec.cls][spec.airport] }), ...(spec.group === "nyc" && { rate: spec.rate, airport: spec.airport, airport_name: AIRPORT_LABELS[spec.airport] }), ...(spec.group === "hour" && { vehicle: spec.vehicle }),
      ...(spec.group === "boro" && { cls: spec.cls, airport: spec.airport, airport_name: AIRPORT_LABELS[spec.airport], auto: open.boro[spec.cls][spec.airport][spec.zone], zone: spec.zone, zone_name: BOROUGH_NAMES[spec.zone], place: BOROUGH_TOWNS[spec.zone], ...(OWNER_PLACES[spec.airport].includes(spec.zone) && { follows: `air.${spec.cls}.${spec.airport}`, follows_set: book[`air.${spec.cls}.${spec.airport}`] !== null }) }),
      ...(spec.group === "low" && { rate: spec.rate }), ...(spec.group === "wait" && { cls: spec.cls }),
      ...(spec.group === "airlow" && { cls: spec.cls, cheapest: AIRPORT_LABELS[cheapest(view, spec.cls)] }),
    };
  });
}

const noticeText = (minutes) => (minutes % 60 === 0 && minutes > 60 ? `${minutes / 60} hours` : `${minutes} minutes`);
const tierText = (tier) => (tier.percent === 100 ? "the full price" : `${tier.percent} percent`);
const tipText = (list) => [list[0] === 0 ? "None" : String(list[0]), ...list.slice(1)].join(", ").replace(/, (\d+)$/, " or $1");

function fixedRules() {
  const pa = PA_TOLLS[TOLL_CLASS.sedan];
  const [free, ...paid] = CANCEL_TIERS;
  return [
    { name: "Tolls", text: `What the bridge and tunnel agencies charge, for example ${cents(pa.offPeak)} for a Port Authority crossing, ${cents(pa.peak)} at peak hours.` },
    { name: "Free waiting", text: `${FREE_WAIT_MINUTES.domestic} minutes after a domestic landing, ${FREE_WAIT_MINUTES.international} after an international landing, ${FREE_WAIT_MINUTES.local} at other pickups.` },
    { name: "Cancelling", text: `Free ${free.hours} hours or more before pickup. ${paid.map((tier, i) => `${i ? "under" : "Under"} ${(i ? paid[i - 1] : free).hours} hours ${tierText(tier)}`).join(", ")}.` },
    { name: "Booking ahead", text: `${noticeText(NOTICE_MINUTES.sedan)}, First Class ${noticeText(NOTICE_MINUTES.first)}, Sprinters ${noticeText(NOTICE_MINUTES.sprinter)}.` },
    { name: "Tips", text: `${tipText(TIP_PERCENTS)} percent, or the customer's own amount.` },
    { name: "Discount codes", text: "Never more than half the ride." },
    { name: "True North prices", text: "The competitor's own prices. You choose to stay under them in Rules." },
    { name: "Sales tax", text: "Not added to rides." },
    { name: "Longest online hourly booking", text: `${HOURS.max} hours.` },
    { name: "Prices by date", text: "Not offered. The rates page promises no surge pricing." },
  ];
}

async function historyOf(list, book) {
  const books = [book];
  for (const entry of list) books.push({ ...books.at(-1), ...Object.fromEntries(entry.changes.map((change) => [change.key, change.old])) });
  const nulls = (i, side) => Boolean(list[i]) && list[i].changes.some((change) => change[side] === null);
  const figures = await Promise.all(books.map((at, i) => (nulls(i, "new") || nulls(i - 1, "old") ? autoFigures(at).catch(() => null) : null)));
  return list.map((entry, i) => ({ ...entry, lines: entry.changes.map((change) => changeLine(change, figures[i + 1], figures[i])) }));
}

const pricesNow = async (ctx, limit) => {
  const data = await user(ctx, "get_prices", { p_limit: limit });
  return { ...data, book: fillBook(data.book) };
};

async function loadPrices(ctx) {
  const live = pricesLive();
  const data = live ? await pricesNow(ctx, 50) : { version: 0, book: FACTORY_BOOK, history: [] };
  const { book } = data;
  return { live, version: data.version, rows: await priceRows(book), sections: sectionsOf(book), history: await historyOf(data.history, book), factory: FACTORY_BOOK, fixed: fixedRules() };
}

function bookFrom(value) {
  const book = value && typeof value === "object" && !Array.isArray(value) ? value : null;
  if (book && KEY_NAMES.some((key) => !Object.hasOwn(book, key))) throw new Refusal(409, "portal-updated");
  const problems = checkBook(book);
  if (problems.length) throw new Refusal(400, "prices-bad", { problems: problems.map((p) => ({ key: p.key, code: p.code, text: p.code === "bounds" ? boundsText(keySpec(p.key)) : "" })) });
  return Object.fromEntries(KEY_NAMES.map((key) => [key, book[key]]));
}

async function staged(ctx, kind, d, base) {
  if (!pricesLive()) throw new Refusal(409, "prices-off");
  if (!PRICE_KINDS.includes(kind)) throw new Refusal(400, "prices-bad");
  if (kind === "reset" && d.section !== undefined && !SECTION_IDS.includes(d.section)) throw new Refusal(400, "prices-bad");
  const typed = kind === "edit" ? bookFrom(d.book) : null;
  const now = await pricesNow(ctx, kind === "undo" ? 100 : 1);
  if (base !== undefined && base !== now.version) throw new Refusal(409, "prices-changed");
  if (kind === "edit") return { now, book: typed };
  if (kind === "reset") return { now, book: d.section === undefined ? { ...FACTORY_BOOK } : { ...now.book, ...Object.fromEntries(sectionKeys(d.section).map((key) => [key, FACTORY_BOOK[key]])) } };
  const entry = now.history.find((item) => item.id === d.id);
  if (!entry) throw new Refusal(404, "not-found");
  const book = { ...now.book };
  for (const change of entry.changes) if (keySpec(change.key)) book[change.key] = change.old;
  return { now, book: bookFrom(book), entry };
}

function familyOf(spec) {
  if (spec.group === "long") return { keys: KEYS.filter((k) => k.group === "long"), pay: (view, k) => exampleAt(view, LONG_EXAMPLE.id, k.rate).total };
  if (spec.group === "trip") return { keys: KEYS.filter((k) => k.group === "trip"), pay: (view, k) => exampleAt(view, LONG_EXAMPLE.id, k.cls).total };
  if (spec.group === "pair") return { keys: KEYS.filter((k) => k.group === "pair" && k.pair === spec.pair), pay: (view, k, book) => figureOf(view, k, book) };
  if (spec.group === "route") return { keys: KEYS.filter((k) => k.group === "route" && k.route === spec.route), pay: (view, k, book) => book[k.key] };
  if (spec.group === "hour" || spec.group === "nyc") return { keys: KEYS.filter((k) => k.group === spec.group && k.airport === spec.airport), pay: (view, k) => figureOf(view, k) };
  const pairs = [["dog-small", "dog-large"], ["meet", "meet-sprinter"]];
  const found = spec.group === "extra" ? pairs.find((pair) => pair.includes(spec.extra)) : null;
  return found ? { keys: KEYS.filter((k) => k.group === "extra" && found.includes(k.extra)), pay: (view, k, book) => book[k.key] } : null;
}

function orderWarnings(spec, will, book) {
  const family = familyOf(spec);
  if (!family) return [];
  const out = [];
  for (const other of family.keys) {
    if (other.key === spec.key) continue;
    const factory = [family.pay(FACTORY_VIEW, spec, FACTORY_BOOK), family.pay(FACTORY_VIEW, other, FACTORY_BOOK)];
    const now = [family.pay(will, spec, book), family.pay(will, other, book)];
    if (factory[0] < factory[1] && now[0] > now[1]) out.push(`${rowName(other)} costs less than ${rowName(spec)} here.`);
    if (factory[0] > factory[1] && now[0] < now[1]) out.push(`${rowName(spec)} costs less than ${rowName(other)} here.`);
  }
  return out;
}

const CARD_LIMITS = CARD_KEYS.flatMap((key) => [
  ...Object.entries(FACTORY.ROUTE_CAPS).flatMap(([route, rule]) => rule.from.filter((zone) => AIRPORTS.includes(zone)).map((airport) => [`route.${route}.${key}`, `nyc.${key}.${airport}`])),
  ...Object.keys(FACTORY.AIRPORT_PAIRS).flatMap((pair) => pair.split("-").map((airport) => [`pair.${pair}.${key}`, `nyc.${key}.${airport}`])),
]);
const underAirport = (spec, book) => CARD_LIMITS.filter(([most, airport]) => [most, airport].includes(spec.key) && book[most] < book[airport]).map(([most, airport]) => `${keyLabel(most)} costs less than ${keyLabel(airport)} here.`);

function warningsOf(change, spec, was, will, book) {
  if (change.new === null) return [];
  const out = [];
  const totals = change.old === null && spec.group === "hour";
  const reference = change.old === null ? figureOf(was, spec) : change.old;
  const moved = reference > 0 ? ((totals ? figureOf(will, spec) : change.new) - reference) / reference : 0;
  if (spec.unit !== "switch" && Math.abs(moved) > LARGE_CHANGE) out.push(`This is ${Math.round(Math.abs(moved) * 100)}% ${moved < 0 ? "lower" : "higher"} than now.`);
  if (spec.group === "air") {
    const at = (cls) => will.air[cls][spec.airport];
    for (let low = 0; low < LADDER.length; low++) {
      for (let high = low + 1; high < LADDER.length; high++) {
        if ([LADDER[low], LADDER[high]].includes(spec.cls) && at(LADDER[high]) < at(LADDER[low])) out.push(`${CLASS_NAMES[LADDER[high]]} costs less than ${CLASS_NAMES[LADDER[low]]} here.`);
      }
    }
  }
  out.push(...orderWarnings(spec, will, book), ...underAirport(spec, book));
  if (spec.rule === "fee") out.push("The service fee changes many prices. Check the examples.");
  if (spec.rule === "north" && change.new === 0) out.push("Sedan, SUV, Premium and First Class trips can now cost more than True North.");
  if (spec.group === "trip" && TRIP_SHOWN.some((id) => (exampleAt(will, id, spec.cls) || {}).held === "north")) out.push(TRIPS_HELD);
  return out;
}

const example = (name, was, will, note = "") => ({ name, now: was, new: will, ...(note && { note }) });
const airMoved = (was, will) => {
  const [cls, airport] = LADDER.flatMap((c) => Object.keys(will.air[c]).map((at) => [c, at])).find(([c, at]) => was.air[c][at] !== will.air[c][at]) || ["sedan", "lga"];
  return example(keyLabel(`air.${cls}.${airport}`), cents(was.air[cls][airport]), cents(will.air[cls][airport]));
};
const tripText = (found, tolls) => `${cents(found.total)}${tolls && found.held !== "route" ? " plus tolls" : ""}`;

function examplesOf(spec, was, will, book) {
  const trips = (ids, key, tolls) => ids.filter((id) => exampleAt(will, id, key)).map((id) => {
    const after = exampleAt(will, id, key);
    return example(exampleName(id), tripText(exampleAt(was, id, key), tolls), tripText(after, tolls), HELD[after.held] || "");
  });
  const hourly = (view, vehicle) => `${view.hour[vehicle].hours} hours ${cents(view.hour[vehicle].total)}`;
  const boroughs = (zones, note) => zones.map((zone) => example(`${CLASS_NAMES[spec.cls]}, ${BOROUGH_TOWNS[zone]} to ${AIRPORT_LABELS[spec.airport]}`, cents(was.boro[spec.cls][spec.airport][zone]), cents(will.boro[spec.cls][spec.airport][zone]), note(zone)));
  const byHour = (name, vehicle) => (was.hour[vehicle].hours === will.hour[vehicle].hours
    ? example(`${name} by the hour, ${was.hour[vehicle].hours} hours`, cents(was.hour[vehicle].total), cents(will.hour[vehicle].total))
    : example(`${name} by the hour, shortest booking`, hourly(was, vehicle), hourly(will, vehicle)));
  if (spec.group === "air") return boroughs(Object.keys(BOROUGH_NAMES).filter((zone) => !OWNER_PLACES[spec.airport].includes(zone)), (zone) => (book[`boro.${spec.cls}.${spec.airport}.${zone}`] === null ? "By distance. Your airport price does not change it." : "Your borough price. Your airport price does not change it."));
  if (spec.group === "boro") return boroughs([spec.zone], () => "");
  const ardsley = (key) => example(`${rateName(key)}, ${exampleName(HPN_EXAMPLE.id)}`, cents(was.hpn[key]), cents(will.hpn[key]));
  if (spec.group === "hpn") return HPN_RATES.map(ardsley);
  if (spec.group === "airlow") return [...AIRPORTS.map((airport) => example(`${CLASS_NAMES[spec.cls]}, Times Square to ${AIRPORT_LABELS[airport]}`, cents(was.air[spec.cls][airport]), cents(will.air[spec.cls][airport]))), ardsley(spec.cls)];
  if (spec.group === "long") return trips(LONG_SHOWN, spec.rate, true);
  if (spec.group === "trip") return trips(TRIP_SHOWN, spec.cls, false);
  if (spec.group === "hours") {
    const vehicle = spec.kind === "sprinter" ? EXAMPLE_SPRINTER : "sedan";
    return [example(`${rateName(VEHICLES[vehicle].cls === "sprinter" ? vehicle : "sedan")}, shortest booking`, hourly(was, vehicle), hourly(will, vehicle))];
  }
  if (spec.rule === "north" || spec.rule === "north-less") {
    return [
      ...trips([LONG_EXAMPLE.id, PAIR_EXAMPLE.id], "sedan", false).map((item) => ({ ...item, name: `${rateName("sedan")}, ${item.name}` })),
      airMoved(was, will),
      byHour(rateName("first"), "first"),
    ];
  }
  if (spec.rule === "hamptons") return trips([HAMPTONS_EXAMPLE.id], "sedan", false).map((item) => ({ ...item, name: `${rateName("sedan")}, ${item.name}` }));
  if (spec.rule === "hamptons-long") return trips([HAMPTONS_EXAMPLE.id], "electric", true).map((item) => ({ ...item, name: `${rateName("electric")}, ${item.name}` }));
  if (spec.rule === "fee") {
    return [
      byHour(rateName("sedan"), "sedan"),
      ...trips([LONG_EXAMPLE.id], "electric", true).map((item) => ({ ...item, name: `${rateName("electric")}, ${item.name}` })),
      example(`${rateName("sedan")}, JFK and Manhattan`, cents(was.air.sedan.jfk), cents(will.air.sedan.jfk)),
    ];
  }
  return [];
}

const pagesNote = () => (pagesFollow() ? PAGES_SOON : PAGES_TEXT);
const reviewText = (spec, value, view) => `${shownValue(spec.key, value, view)}${spec.group === "hour" && value !== null ? " an hour" : ""}`;

const HOURS_KEYS = KEYS.filter((spec) => spec.group === "hours").map((spec) => spec.key);

async function reviewOf({ now, book, entry }) {
  const changes = diffBooks(now.book, book);
  if (!changes.length) throw new Refusal(409, "no-change");
  const hoursMoved = HOURS_KEYS.some((key) => now.book[key] !== book[key]) && changes.some((change) => keySpec(change.key).group === "hour");
  const [was, will, wasAtNewHours] = await Promise.all([viewOf(now.book), viewOf(book), hoursMoved ? viewOf({ ...now.book, ...Object.fromEntries(HOURS_KEYS.map((key) => [key, book[key]])) }) : null]);
  const later = entry ? now.history.filter((item) => item.id > entry.id) : [];
  const rows = changes.map((change) => {
    const spec = keySpec(change.key);
    const again = entry && entry.changes.some((c) => c.key === change.key && c.new !== now.book[change.key]) ? later.find((item) => item.changes.some((c) => c.key === change.key)) : null;
    const shown = examplesOf(spec, was, will, book);
    const before = spec.group === "hour" && wasAtNewHours ? wasAtNewHours : was;
    return {
      key: change.key, label: keyLabel(change.key), old: change.old, new: change.new, old_text: reviewText(spec, change.old, was), new_text: reviewText(spec, change.new, will),
      figure: [figureOf(before, spec, now.book), figureOf(will, spec, book)],
      ...(spec.group === "hour" && { hours: will.hour[spec.vehicle].hours }),
      ...(again && { again: `Changed again on ${DAY.format(new Date(again.at))}` }),
      warnings: warningsOf(change, spec, before, will, book),
      ...(shown.length && { examples: shown }),
      ...(spec.pages && { pages: pagesNote() }),
    };
  });
  return { version: now.version, rows };
}

function baseOf(d) {
  const base = whole(d.base, 0, Number.MAX_SAFE_INTEGER, -1);
  if (base < 0) throw new Refusal(400, "prices-bad");
  return base;
}

const llmsOf = async (book) => llmsBlock(await rateModel(tablesOf(book)));

async function savePrices(ctx, d, kind) {
  const base = baseOf(d);
  const plan = await staged(ctx, kind, d);
  const section = kind === "reset" ? { p_section: d.section === undefined ? "all" : d.section } : {};
  const saved = await user(ctx, "save_prices", { p_base: base, p_book: plan.book, p_kind: kind, p_undoes: plan.entry ? plan.entry.id : null, ...section });
  dropBook();
  const [was, will] = await Promise.all([autoFigures(plan.now.book), autoFigures(plan.book)]);
  const lines = saved.changes.map((change) => changeLine(change, was, will));
  const pages = saved.changes.some((change) => keySpec(change.key) && keySpec(change.key).pages);
  const follow = pages || (await llmsOf(plan.now.book)) !== (await llmsOf(plan.book));
  const [mailed] = await Promise.all([
    mailOwners({ kind: "prices", subject: "Website prices changed", who: saved.actor_name, at: saved.at, lines: pages ? [...lines, pagesNote()] : lines, ref: `prices-${saved.version}-${saved.at}` }),
    follow ? deploySoon("prices") : null,
  ]);
  return { version: saved.version, at: saved.at, changes: saved.changes, lines, mailed };
}

const FACTORY_VIEW = { ...(await timesSquare(FACTORY, pricingDay())), examples: FACTORY_EXAMPLES, boro: await boroughFigures(FACTORY, pricingDay()), hpn: await hpnFigures(FACTORY, pricingDay()) };

const CHECK_TRIPS = ["one", "round", "hour"];
const CHECKS_PER_MINUTE = 20;
const CHECKS_PER_INSTANCE = 200;
const CHECK_COUNTS = ["passengers", "infant_seats", "toddler_seats", "booster_seats", "small_dogs", "large_dogs"];
const QUICK_PLACES = [{ id: "times-square", label: "Times Square", text: TIMES_SQUARE }, ...AIRPORTS.map((id) => ({ id, label: AIRPORT_LABELS[id], text: localById(id).label }))];
const SUV_VEHICLES = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "suv");
const CHECK_LADDER = ["sedan", "suv", "premium", "vip", "first"];
const CHECK_LINES = {
  trip_type: ["trip", "Pick One way, Round trip or By the hour."],
  from: ["from", "Add where the trip starts."],
  to: ["to", "Add where the trip ends."],
  stops: ["stops", "Use at most 2 stops."],
  date: ["date", "Add a date and a time."],
  "date-past": ["date", "Pick a time from now on."],
  "return-date": ["return", "Pick a return time after the pickup."],
  passengers: ["passengers", `Use ${PASSENGERS.min} to ${PASSENGERS.max} passengers.`],
  child_seats: ["more", "Use at most one child seat for each passenger."],
  dogs: ["more", `Use up to ${MAX_DOGS} small dogs and ${MAX_DOGS} large dogs.`],
  hours: ["hours", `Use ${HOURS.min} to ${HOURS.max} hours.`],
};
const CAR_REASONS = {
  seats: "Not offered. Too many passengers for this car.",
  "too-many-bags": "Not offered. Too many bags for this car.",
  "electric-range": `Not offered. Electric Class is for trips under ${ELECTRIC_RANGE_MILES} miles.`,
  "child-seats": "Not offered. Too many child seats for this car.",
  adult: "Not offered. The car needs an adult on board.",
  "one-adult": "Not offered. Too many child seats with one adult.",
  "street-address": "Not offered until the customer adds a street address.",
  "no-airport": "Not priced online. The website asks the customer to send this trip.",
  "first-notice": `The website hides this car for pickups in the next ${NOTICE_MINUTES.first} minutes.`,
  "sprinter-notice": `The website hides this car for pickups in the next ${SPRINTER_NOTICE_HOURS} hours.`,
};
const HOLDS = {
  paused: "Online payment is off for this trip.",
  "clock-change": "The clocks change at this time, so the website asks the customer to send the trip.",
  "short-notice": `Pickups in the next ${MIN_NOTICE_MINUTES} minutes are sent to you, not booked online.`,
  "far-ahead": "Pickups more than a year ahead are sent to you, not booked online.",
};
const CHECK_TAGS = { "own-airport": "Your price", "borough-airport": "Your borough price", "lowest-fare": "Lowest fare", "city-airport": "Your price", pair: "Airport to airport", route: "Fixed route", north: "True North limit", distance: "By distance", "airport-floor": "Lowest airport price", westchester: "Westchester price", "airport-lowest": "Your lowest airport price", "no-route": "No route found", hourly: "By the hour", other: "Website price" };
const shortCents = (value) => cents(value).replace(/\.00$/, "");

function checkBad(code) {
  const [field, text] = CHECK_LINES[code] || ["", "Check the trip and try again."];
  return new Refusal(400, "check-bad", { field, text });
}

function checkEnd(value, name, code) {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw checkBad(code);
  if (value.id !== undefined) {
    const quick = QUICK_PLACES.find((item) => item.id === value.id);
    if (!quick) throw checkBad(code);
    return { [`${name}_text`]: quick.text, ...(quick.id !== "times-square" && { [`${name}_id`]: quick.id }) };
  }
  return { [`${name}_text`]: str(value.text, 200), ...(typeof value.ticket === "string" && { [`${name}_ticket`]: value.ticket.slice(0, 600) }) };
}

const endName = (value, text) => (value && typeof value === "object" && (QUICK_PLACES.find((item) => item.id === value.id) || {}).label) || text;

function checkFields(d) {
  const trip = oneOf(d.trip, CHECK_TRIPS, "");
  if (!trip) throw checkBad("trip_type");
  const hour = trip === "hour";
  const stops = d.stops === undefined ? [] : d.stops;
  if (!Array.isArray(stops) || stops.length > 2 || (hour && stops.length)) throw checkBad("stops");
  if (hour && !(Number.isInteger(d.hours) && d.hours >= HOURS.min && d.hours <= HOURS.max)) throw checkBad("hours");
  const counts = {};
  for (const name of CHECK_COUNTS) {
    const value = d[name] === undefined ? (name === "passengers" ? 2 : 0) : d[name];
    if (!Number.isInteger(value) || value < 0 || value > 99) throw checkBad(name === "passengers" ? "passengers" : name.endsWith("_dogs") ? "dogs" : "child_seats");
    counts[name] = String(value);
  }
  return {
    trip_type: hour ? "hour" : "one",
    ...checkEnd(d.from, "from", "from"),
    ...(!hour && checkEnd(d.to, "to", "to")),
    ...Object.assign({}, ...stops.map((stop, i) => checkEnd(stop, `stop${i + 1}`, "stops"))),
    date: str(d.date, 10),
    time: str(d.time, 5),
    ...(trip === "round" && { return: "1", return_date: str(d.return_date, 10), return_time: str(d.return_time, 5) }),
    ...(hour && { hours: String(d.hours) }),
    ...counts,
    meet: d.meet === true ? "1" : "",
    class: "suv",
    tip: "0",
    action: "options",
  };
}

async function checkTables(ctx) {
  if (!pricesLive()) return { live: false, version: 0, published_at: null, table: FACTORY, note: "Prices are not on yet. The website uses the starting prices." };
  const now = await pricesNow(ctx, 1);
  if (checkBook(now.book).length) {
    const state = await loadState();
    return { live: true, version: state.version, latest: now.version, book: state.book, published_at: null, table: state.tables, note: "The saved prices could not be read, so the website uses its last good prices." };
  }
  return { live: true, version: now.version, latest: now.version, book: now.book, published_at: now.version && now.history.length ? now.history[0].at : null, table: now.version === 0 ? FACTORY : tablesOf(now.book) };
}

function checkChanges(d) {
  if (d.changes === undefined) return null;
  const { changes } = d;
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || Object.keys(changes).some((key) => !keySpec(key))) throw new Refusal(400, "prices-bad");
  const base = baseOf(d);
  if (!pricesLive()) throw new Refusal(409, "prices-off");
  return { changes, base };
}

function stagedTables(books, asked) {
  if (!asked) return { count: 0, table: null };
  if (asked.base !== books.latest) throw new Refusal(409, "prices-changed");
  const book = bookFrom({ ...books.book, ...asked.changes });
  const count = diffBooks(books.book, book).length;
  return { count, table: count ? tablesOf(book) : null };
}

function checkCars(hour) {
  const cars = CHECK_LADDER.flatMap((cls) => (hour && cls === "suv" ? SUV_VEHICLES.map((vehicle) => [cls, vehicle]) : [[cls, hour ? CLASS_DEFAULT_VEHICLE[cls] : ""]]));
  return [...cars, ["electric", hour ? "electric" : ""], ...SPRINTERS.map((vehicle) => ["sprinter", vehicle])];
}

function basisLine(item) {
  if (["own-airport", "borough-airport", "city-airport", "pair"].includes(item.basis)) return `Your price for ${keyLabel(item.key)}.`;
  if (item.basis === "lowest-fare") return item.key.startsWith("low.") ? `Your lowest fare for ${rateName(item.rate)}. Short trips never cost less.` : `Lowest fare for ${rateName(item.rate)}. It moves with ${keyLabel(item.key)}.`;
  if (item.basis === "route") return `Fixed route price for ${keyLabel(item.key)}. The trip never costs more.`;
  if (item.basis === "distance") return `Priced by distance from ${keyLabel(item.key)}.`;
  if (item.basis === "westchester") return `Your price for ${keyLabel(item.key)}. A trip between Westchester and a place outside New York City never costs less.`;
  if (item.basis === "airport-lowest") return `Your lowest airport price for ${rateName(item.rate)}. A trip to or from an airport never costs less.`;
  if (item.basis === "airport-floor") return `Lowest airport price from ${keyLabel(item.key)}. A trip by distance never costs less.`;
  if (item.basis === "no-route") return "No route was found, so this is the standard airport price.";
  if (item.basis === "hourly") return item.key ? `${keyLabel(item.key)}, ${item.hours} hours.` : `By the hour, ${item.hours} hours.`;
  return "This is the website price.";
}

function howLines(item) {
  const out = item.basis === "north"
    ? [{ text: `True North charges ${cents(item.north_total)} for this trip. Customers pay ${shortCents(item.north_total - item.total)} less.`, key: item.key }, ...(item.held.key ? [{ text: `${keyLabel(item.held.key)} is ${cents(item.held.total)}. True North is lower.`, key: item.held.key }] : [])]
    : [{ text: basisLine(item), key: item.key }];
  for (const step of item.how) {
    if (step.kind === "peak") out.push({ text: `Peak date. The price is True North's hourly price less ${shortCents(step.cents)}.`, key: null });
    if (step.kind === "hamptons") out.push({ text: "Includes the Hamptons extra.", key: step.key });
    if (step.kind === "nynj") out.push({ text: `Includes ${shortCents(step.cents)} for a trip between New York and New Jersey.`, key: step.key });
    if (step.kind === "westchester") out.push({ text: `${HPN_LABEL} is on.`, key: step.key });
    if (step.kind === "stops") out.push({ text: step.count === 1 ? "The stop is added at the extra stop price." : "Each stop is added at the extra stop price.", key: step.key });
    if (step.kind === "shortest") out.push({ text: `${step.hours} hours is the shortest booking for ${step.key === "hours.sprinter" ? "Sprinters" : "cars"}.`, key: step.key });
    if (step.kind === "credit") out.push({ text: `Automatic includes your True North dollars off (${shortCents(step.cents)}).`, key: step.key });
  }
  return out;
}

const OFFERS = {
  manhattan: (offer, item) => `Set a ${AIRPORT_LABELS[offer.airport]} and ${OWNER_PLACES[offer.airport].length > 1 ? "New York City" : "Manhattan"} price for ${CLASSES[item.cls].name}.`,
  borough: (offer, item) => `Set a ${BOROUGH_NAMES[offer.zone].replace(/^The /, "")} and ${AIRPORT_LABELS[offer.airport]} price for ${CLASSES[item.cls].name}.`,
  lowest: (offer, item) => `Set a lowest fare for ${rateName(item.rate)}.`,
  westchester: (offer, item) => `Turn on ${HPN_LABEL} to charge at least ${shortCents(offer.cents)} for ${rateName(item.rate)}.`,
};
const offerLines = (item) => item.offers.map((offer) => ({ text: OFFERS[offer.kind] ? OFFERS[offer.kind](offer, item) : "No fixed price for this airport. Priced by distance.", key: offer.key }));

function legLines(basis, lines) {
  const going = new Set(basis.filter((item) => !item.back).flatMap((item) => lines(item).map((line) => line.text)));
  const seen = new Set();
  return basis.flatMap((item) => lines(item).map((line) => (item.back && !going.has(line.text) ? { ...line, text: `Return: ${line.text}` } : line))).filter((line) => !seen.has(line.text) && seen.add(line.text));
}

function checkCar(trip, cls, vehicle, now) {
  const hour = trip.trip_type === "hour";
  const car = { ...trip, class: cls, vehicle };
  const rate = rateKey(cls, vehicle);
  const shown = { rate, vehicle, name: hour ? rowName(keySpec(`hour.${vehicle}`)) : rateName(rate) };
  const reason = classReason(car, cls);
  if (reason) return { ...shown, total_cents: null, tag: "", reason_text: reason === "min-hours" ? `Not offered. This car needs at least ${minHoursOf(vehicle)} hours.` : CAR_REASONS[reason] || "Not offered for this trip.", notes: [], lines: [], how: [], offers: [] };
  const late = noticeReason(car, cls, now);
  const price = priceTrip(car);
  const basis = legBasis(car, rate);
  return { ...shown, total_cents: price.total, tag: CHECK_TAGS[basis[0].basis], ...(late && { reason_text: CAR_REASONS[late] }), notes: price.notes.map((note) => note.replace("charged to your card", "charged to the rider's card")), lines: lineKeys(price, basis), how: legLines(basis, howLines), offers: legLines(basis, offerLines) };
}

async function priceCheck(ctx, d) {
  if (!clientBudget(ctx.request, "portal-price-check", CHECKS_PER_MINUTE) || !instanceBudget("portal-price-check", CHECKS_PER_INSTANCE)) throw new Refusal(429, "checks-busy");
  const fields = checkFields(d);
  const asked = checkChanges(d);
  const books = await checkTables(ctx);
  const stage = stagedTables(books, asked);
  const now = Date.now();
  return withTables(books.table, async () => {
    const trip = await resolveTrip(readInput(fields), { env: process.env, request: ctx.request, now });
    if (trip.busy) throw new Refusal(503, "busy");
    const check = checkTrip(trip, now, { paymentsEnabled: true, blackout: [], blackoutBad: false });
    if (check.kind === "invalid") throw checkBad(check.code);
    const hour = trip.trip_type === "hour";
    const [from, to] = [endName(d.from, fields.from_text), hour ? "" : endName(d.to, fields.to_text)];
    const head = {
      live: books.live,
      version: books.version,
      published_at: books.published_at,
      staged: stage.count,
      ...(books.note && { note: books.note }),
      trip: {
        from_name: from,
        to_name: to,
        stops: ["stop1", "stop2"].filter((name) => fields[`${name}_text`]).map((name, i) => endName((d.stops || [])[i], fields[`${name}_text`])),
        date: trip.date,
        time: trip.time,
        back: trip.return ? { date: trip.return_date, time: trip.return_time } : null,
        hours: hour ? Number(trip.hours) : null,
        legs: hour ? [] : trip.legs.map((item) => ({ from_name: item.back ? to : from, to_name: item.back ? from : to, back: Boolean(item.back), ...(item.ride && { miles: item.ride.tenths / 10, minutes: item.ride.minutes }) })),
      },
    };
    const cars = checkCars(hour);
    if (check.kind === "quote") {
      const { text, google, short } = REASONS[check.reason];
      return {
        ...head,
        quote_only: true,
        reason_text: google && googleUp() ? google : short && !hourlyStart(trip) ? short : text,
        cars: cars.map(([cls, vehicle]) => {
          const reason = classReason({ ...trip, class: cls, vehicle }, cls);
          const rate = rateKey(cls, vehicle);
          return { rate, vehicle, name: hour ? rowName(keySpec(`hour.${vehicle}`)) : rateName(rate), total_cents: null, ...(reason && reason !== "no-airport" && { reason_text: CAR_REASONS[reason] || "Not offered for this trip." }) };
        }),
      };
    }
    const carOf = ([cls, vehicle]) => {
      const car = checkCar(trip, cls, vehicle, now);
      if (!stage.table) return car;
      const will = withTables(stage.table, () => checkCar(trip, cls, vehicle, now));
      return { ...will, total_cents: car.total_cents, staged_cents: will.total_cents, ...(car.reason_text && { now_reason_text: car.reason_text }) };
    };
    return { ...head, quote_only: false, ...(check.hold && { hold_text: HOLDS[check.hold] }), cars: cars.map(carOf) };
  });
}

const checkForm = () => ({ live: pricesLive(), places: QUICK_PLACES.map(({ id, label }) => ({ id, label })), hours: Array.from({ length: HOURS.max - HOURS.min + 1 }, (_, i) => HOURS.min + i), date: pricingDay(new Date(Date.now() + 86400000)), time: "10:00", passengers: 2 });

const CODE_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const TRIP_NAMES = { airport: "Airport rides", city: "City rides", hourly: "By the hour" };
const CODE_FIELDS = ["code", "kind", "percent", "amount_cents", "ends_on", "max_uses", "max_per_customer", "classes", "trips", "min_cents", "note"];
const CODE_VERBS = { created: "created", changed: "changed", paused: "paused", resumed: "turned on", deleted: "deleted" };
const FIELD_NAMES = { code: "Code", discount: "Discount", ends_on: "Last day to book", max_uses: "Total uses", max_per_customer: "Uses per customer", classes: "Cars", trips: "Trips", min_cents: "Minimum price", note: "Note", paused: "Status" };
const nyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const dollars = (cents) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const offText = (c) => (c.kind === "percent" ? `${c.percent}% off` : `${dollars(c.amount_cents).replace(".00", "")} off`);
const listOf = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

function fieldText(field, c) {
  if (field === "discount") return offText(c);
  if (field === "code") return c.code;
  if (field === "ends_on") return c.ends_on ? CODE_DAY.format(new Date(`${c.ends_on}T12:00:00Z`)) : "None";
  if (field === "max_uses" || field === "max_per_customer") return c[field] === null ? "No limit" : String(c[field]);
  if (field === "classes") return c.classes.length === CODE_CLASSES.length ? "All cars" : listOf(c.classes.map((cls) => CLASSES[cls].name));
  if (field === "trips") return c.trips.length === CODE_TRIPS.length ? "All trips" : listOf(c.trips.map((trip) => TRIP_NAMES[trip]));
  if (field === "min_cents") return c.min_cents === null ? "None" : dollars(c.min_cents);
  if (field === "note") return c.note || "None";
  return c.paused ? "Paused" : "On";
}

const shownFields = (detail) => Object.keys(FIELD_NAMES).filter((field) => (field === "discount" ? ["kind", "percent", "amount_cents"].some((key) => Object.hasOwn(detail, key)) : Object.hasOwn(detail, field)));

export function codeLines(kind, detail, now = {}) {
  const was = { ...now, ...Object.fromEntries(Object.entries(detail).map(([key, pair]) => [key, pair[0]])) };
  const will = { ...now, ...Object.fromEntries(Object.entries(detail).map(([key, pair]) => [key, pair[1]])) };
  const fields = shownFields(detail);
  if (kind === "created") return fields.filter((field) => field !== "code" && (field !== "note" || will.note)).map((field) => `${FIELD_NAMES[field]}, ${fieldText(field, will)}.`);
  if (kind === "deleted") return fields.filter((field) => field !== "code").map((field) => `${FIELD_NAMES[field]} was ${fieldText(field, was)}.`);
  return fields.map((field) => `${FIELD_NAMES[field]}, ${fieldText(field, was)} to ${fieldText(field, will)}.`);
}

function codeInput(d, id) {
  const f = d.fields && typeof d.fields === "object" && !Array.isArray(d.fields) ? d.fields : {};
  const int = (value, low, high) => (value === null || value === undefined || value === "" ? null : Number.isInteger(value) && value >= low && value <= high ? value : NaN);
  const set = (value, all) => (Array.isArray(value) && value.length && new Set(value).size === value.length && value.every((item) => all.includes(item)) ? all.filter((item) => value.includes(item)) : null);
  const day = (value) => {
    try {
      return isoDay(value);
    } catch {
      return "";
    }
  };
  const fields = {
    code: typeof f.code === "string" ? f.code.trim().toUpperCase() : "",
    kind: ["percent", "amount"].includes(f.kind) ? f.kind : "",
    percent: f.kind === "percent" ? int(f.percent, 1, 50) : null,
    amount_cents: f.kind === "amount" ? int(f.amount_cents, CODE_AMOUNT.min, CODE_AMOUNT.max) : null,
    ends_on: f.ends_on === null || f.ends_on === undefined || f.ends_on === "" ? null : day(f.ends_on),
    max_uses: int(f.max_uses, 1, 10000),
    max_per_customer: int(f.max_per_customer, 1, 100),
    classes: set(f.classes, CODE_CLASSES),
    trips: set(f.trips, CODE_TRIPS),
    min_cents: int(f.min_cents, CODE_MINIMUM.min, CODE_MINIMUM.max),
    note: typeof f.note === "string" ? f.note.replace(/\u0000/g, "").trim() : "",
  };
  const problems = [];
  if (!CODE_SHAPE.test(fields.code)) problems.push("code");
  if (fields.kind === "percent" ? !Number.isInteger(fields.percent) : fields.kind === "amount" ? !Number.isInteger(fields.amount_cents) || fields.amount_cents % 100 !== 0 : true) problems.push("discount");
  if (fields.ends_on === "" || (!id && fields.ends_on && fields.ends_on < nyToday())) problems.push("ends_on");
  for (const name of ["max_uses", "max_per_customer", "min_cents"]) if (Number.isNaN(fields[name])) problems.push(name);
  if (!fields.classes) problems.push("classes");
  if (!fields.trips) problems.push("trips");
  if (Array.from(fields.note).length > 200) problems.push("note");
  if (problems.length) throw new Refusal(400, "code-bad", { problems });
  return Object.fromEntries(CODE_FIELDS.map((name) => [name, fields[name]]));
}

function versionOf(d) {
  const version = whole(d.version, 1, Number.MAX_SAFE_INTEGER, 0);
  if (!version) throw new Refusal(400, "code-bad");
  return version;
}

async function codeMail(saved) {
  const change = saved.change;
  const now = Object.fromEntries(CODE_FIELDS.filter((name) => saved[name] !== undefined).map((name) => [name, saved[name]]));
  const lines = codeLines(change.kind, change.detail, now);
  const mailed = await mailOwners({ kind: "codes", subject: `Discount code ${saved.code} ${CODE_VERBS[change.kind]}`, who: change.actor_name, at: change.at, lines, ref: `code-${saved.id}-${change.at}` });
  return { ...saved, lines, mailed };
}

const logLines = (code) => (entry) => ({ ...entry, lines: codeLines(entry.kind, entry.detail, code) });

const keep = (run) => mailSoon(run, 0);
const priceRelevant = (plan) => plan.added || plan.removed || plan.changed.some((key) => PRICE_KEYS.includes(key));
const priceShown = (plan) => plan.added || plan.removed || plan.changed.some((key) => PRICE_KEYS.includes(key) && !plan.kept.includes(key));
const withTerminals = (b) => (b && typeof b === "object" ? { ...b, terminals: terminalsOf(b, true) } : b);
function nyDay(ms) {
  const part = Object.fromEntries(NY_DAY.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day}`;
}

const dayAfter = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function phoneKey(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const key = digits.length === 11 && digits[0] === "1" ? digits.slice(1) : digits;
  return key.length >= 7 ? key : "";
}

const twinable = (leg) => Boolean(leg && leg.state === "confirmed" && leg.booking_id && phoneKey(leg.rider_phone) && Number.isFinite(Date.parse(leg.starts_at)));

async function twinsOf(ctx, legs) {
  const mine = legs.filter(twinable);
  const found = new Map();
  if (!mine.length) return found;
  const windows = [];
  for (const day of [...new Set(mine.map((leg) => nyDay(Date.parse(leg.starts_at))))].sort()) {
    if (!windows.length || day >= dayAfter(windows[windows.length - 1], 7)) windows.push(day);
  }
  const near = await Promise.all(windows.slice(0, TWIN_WINDOWS).map((start) => user(ctx, "calendar_rides", { p_start: start, p_days: 7, p_q: "", p_status: "any" })
    .then((result) => (result && Array.isArray(result.rows) ? result.rows : []), (error) => {
      if (error instanceof Refusal && error.status === 401) throw error;
      return [];
    })));
  const pool = [...legs, ...near.flat()].filter(twinable);
  for (const leg of mine) {
    const at = Date.parse(leg.starts_at);
    const phone = phoneKey(leg.rider_phone);
    const day = nyDay(at);
    const twins = [];
    for (const other of pool) {
      const when = Date.parse(other.starts_at);
      if (other.booking_id === leg.booking_id || other.leg !== leg.leg || Boolean(other.livemode) !== Boolean(leg.livemode)) continue;
      if (phoneKey(other.rider_phone) !== phone || Math.abs(when - at) > TWIN_MS || nyDay(when) !== day) continue;
      if (!twins.some((twin) => twin.booking_id === other.booking_id)) twins.push({ booking_id: other.booking_id, ref: other.ref });
    }
    if (twins.length) found.set(`${leg.booking_id}:${leg.leg}`, twins);
  }
  return found;
}

async function bookingList(ctx, d) {
  const list = await user(ctx, "list_bookings", { p_q: str(d.q, 80), p_when: oneOf(d.when, WHEN, "upcoming"), p_status: oneOf(d.status, FILTERS, "any"), p_limit: whole(d.limit, 1, 200, 50), p_offset: whole(d.offset, 0, 100000, 0) });
  const rows = list && Array.isArray(list.rows) ? list.rows : [];
  const twins = await twinsOf(ctx, rows);
  if (!twins.size) return list;
  return { ...list, rows: rows.map((row) => (twins.has(`${row.booking_id}:${row.leg}`) ? { ...row, twins: twins.get(`${row.booking_id}:${row.leg}`) } : row)) };
}

async function bookingWithTwins(ctx, id) {
  const b = await bookingView(ctx, id);
  const twins = await twinsOf(ctx, Array.isArray(b.legs) ? b.legs : []);
  const all = [];
  for (const list of twins.values()) for (const twin of list) if (!all.some((seen) => seen.booking_id === twin.booking_id)) all.push(twin);
  return all.length ? { ...b, twins: all } : b;
}

const keptOf = (b) => {
  const p = b.money && b.money.price;
  return { source: b.source, ...(p && Number.isInteger(p.paid_cents) && { kept_cents: p.paid_cents }) };
};
const withKept = (b) => (b && Array.isArray(b.events) ? { ...b, events: b.events.map((e) => (e.kind === "cancelled" ? { ...e, detail: { ...(e.detail || {}), ...keptOf(b) } } : e)) } : b);
const bookingView = async (ctx, id) => riderTexts(withTerminals(withKept(await getBooking(ctx, id))));
const SWAPPED = { "from-airport": "to-airport", "to-airport": "from-airport" };
const rideTerminals = (ride) => terminalsOf({ from_text: ride.from, to_text: ride.to, direction: Object.hasOwn(ride, "leg_direction") ? ride.leg_direction : ride.leg === 2 ? SWAPPED[ride.direction] || ride.direction : ride.direction,
  airport: Object.hasOwn(ride, "leg_airport") ? ride.leg_airport : ride.airport });
const legOf = (b, n) => (b.legs || []).find((leg) => leg.leg === n) || {};
const allDone = (b) => (b.legs || []).length > 0 && b.legs.every((leg) => leg.status === "completed");

function editVersion(d) {
  const version = whole(d.version, 0, Number.MAX_SAFE_INTEGER, -1);
  if (version < 0) throw new Refusal(400, "edit-bad");
  return version;
}

async function stripeSession(id) {
  if (keyProblem() || !id) return null;
  const read = await retrieveSession(id, secretKey(), STRIPE_READ_MS);
  if (!read.ok || !read.body || read.body.id !== id) {
    console.error("ride-edit", "stripe", read.status);
    return null;
  }
  return read.body;
}

async function overlayRow(ctx, id) {
  const [row] = await service(ctx, "ride_overlay", { p_ids: `{${id}}` });
  return row || null;
}

async function editPlan(ctx, d) {
  if (!editsOn()) throw new Refusal(404, "edits-off");
  const b = await getBooking(ctx, needId(d.id));
  if (b.state !== "confirmed") throw new Refusal(409, "booking-closed");
  if (b.edit_version !== editVersion(d)) throw new Refusal(409, "booking-changed");
  return { b, plan: planEdit(b, d) };
}

async function busyOf(ctx, b, plan) {
  if (!plan.changed.some((key) => ["pickup_at", "return_at", "hours"].includes(key)) || !(b.legs || []).some((leg) => leg.driver_id)) return {};
  const list = await user(ctx, "list_drivers", { p_q: "", p_all: false });
  return Object.fromEntries((Array.isArray(list) ? list : []).map((driver) => [driver.id, driver.busy || []]));
}

function priceBox(b, website, owner) {
  const p = b.money && b.money.price;
  if (!owner || !p) return null;
  const ready = readiness(b);
  return {
    version: p.version, paid_cents: p.paid_cents, agreed_cents: p.agreed_cents, owed_cents: p.owed_cents, auto: p.auto && b.source !== "manual", ready, card_cents: p.card_cents, site_cents: p.site_cents,
    website_cents: website ? website.cents : null, ...(website && website.code && { code: website.code, saving: website.saving }), route: website ? website.route : "",
    ...(b.source === "manual" && website && notInPrice(website.later) && { website_note: notInPrice(website.later) }),
    completed: allDone(b), email: Boolean(b.rider_email), link: p.link, check: p.check, set: p.set, manual: b.source === "manual",
  };
}

const zipsFor = (row, next) => Object.fromEntries(Object.entries(row.zips || {}).filter(([end]) => !Object.hasOwn(next, `${end}_text`) || (next[`${end}_text`] || "") === (row[`${end}_text`] || "")));

async function viewNow(ctx, b, next) {
  let row = await overlayRow(ctx, b.id);
  if (!row) return null;
  const session = b.source === "manual" ? null : await stripeSession(row.session);
  if (b.source !== "manual" && !session) return null;
  const viewOf = (found) => {
    const merged = { ...found, ...next, zips: zipsFor(found, next), ends: { ...(found.ends || {}), ...(next.ends || {}) } };
    return b.source === "manual" ? manualView({ ...merged, pay_method: b.pay_method }) : overlay(session, { ...merged, session: found.session, ref: found.ref, livemode: found.livemode });
  };
  if (zipUnknown(viewOf(row)) && (await addressesFor(ctx.settings, { booking: b.id, places: session ? placesOf(session.metadata) : null, stripe: false }))) row = (await overlayRow(ctx, b.id).catch(() => null)) || row;
  return viewOf(row);
}

async function websiteNow(ctx, b, next, route) {
  const view = await viewNow(ctx, b, next);
  return view ? websitePrice(view, { route }) : null;
}

async function checkEdit(ctx, d) {
  const { b, plan } = await editPlan(ctx, d);
  const owner = roleOf(ctx.claims) === "owner";
  const busy = await busyOf(ctx, b, plan);
  const prices = pricesOn() && !plan.record && priceShown(plan);
  const drive = driveWanted(b, plan);
  const route = str(d.route, 600);
  const next = { ...plan.next, ends: { ...(b.ends || {}), ...(plan.ends || {}) } };
  const view = owner && prices ? await viewNow(ctx, b, next) : drive ? await viewNow(ctx, b, next).catch(() => null) : null;
  const website = owner && prices && view ? await websitePrice(view, { route }) : null;
  const minutes = drive && view ? await driveMinutes(view, { route }) : null;
  return {
    version: b.edit_version, record: plan.record, legs: plan.legs, removed: plan.removed, added: plan.added, changed: plan.changed,
    rows: changeRows(pairsOf(b, plan.fields)), warnings: rideWarnings(b, plan, Date.now(), { minutes }), reuse: reuseOf(b, plan), drivers: driverLines(b, plan, busy),
    email: !plan.record && b.source !== "manual" && Boolean(plan.next.rider_email), notify: plan.changed.some((key) => RIDER_KEYS.includes(key)), ...(b.source === "manual" && { manual: true }),
    ...(prices && owner && { price: priceBox(b, website, true) }),
    ...(prices && !owner && { owner_check: true }),
  };
}

const newPickup = ({ leg, starts }) => (starts ? ` New ${leg === 2 ? "return pickup" : "pickup"} ${PICKUP.format(new Date(starts))}.` : "");
const tellMessage = (ref, parts) => (parts.length > 1 ? `${DRIVER_APP} trip ${ref} changed, the ride out and the return.${parts.map(newPickup).join("")} Open both ride links to see the new details.`
  : `${DRIVER_APP} trip ${ref}${parts[0].leg === 2 ? " (return)" : ""} changed.${newPickup(parts[0])} Open your ride link to see the new details.`);
const mailedAt = (b) => Math.max(0, ...(b.events || []).filter((e) => e.kind === "updated" && e.detail && e.detail.rider === "sent").map((e) => Date.parse(e.at)).filter(Number.isFinite));
const mailedSoon = (b) => Date.now() - mailedAt(b) < DETAILS_MAIL_GAP_MS;
const unread = (session, id) => !session && !keyProblem() && Boolean(id);
const offMessage = (ref) => `${DRIVER_APP} trip ${ref} return ride is cancelled. You are off this ride.`;
const removedAt = (b) => {
  const event = (b.events || []).find((e) => e.kind === "updated" && e.detail && e.detail.n === b.edit_version && e.detail.fields);
  const pair = event && event.detail.fields && event.detail.fields.return_at;
  return Array.isArray(pair) && pair[0] && !pair[1] ? pair[0] : null;
};

async function offDriver(ctx, leg, ref) {
  const list = await user(ctx, "list_drivers", { p_q: "", p_all: true }).catch(() => []);
  const found = (Array.isArray(list) ? list : []).find((driver) => driver.id === leg.driver_id) || {};
  const message = offMessage(ref);
  return { leg: 2, legs: [2], driver: leg.driver, message, whatsapp: waUrl(String(found.whatsapp || found.phone || leg.driver_phone || "").replace(/\D/g, ""), message), off: true };
}

async function afterEdit(ctx, { b, plan, result, view, session, owner }) {
  const lines = changeLines(result.fields);
  const at = result.at || new Date().toISOString();
  const step = (name, run) => Promise.resolve().then(run).catch(() => console.error("ride-edit", name));
  if (!owner && !result.record && pricesOn() && priceRelevant(plan)) {
    await step("check", async () => {
      const website = session || b.source === "manual" ? await websitePrice(view) : null;
      const check = await service(ctx, "price_check", { p_booking: b.id, p_edit: result.edit_version, p_website: website ? website.cents : null, p_lines: website ? website.lines : null, p_who: { id: ctx.claims.sub, role: "dispatcher", name: result.actor } });
      if (check && check.made) await mailOwners({ kind: "price-check", subject: `Trip ${result.ref} changed, check the price`, who: result.actor, at, lines: [...lines, "Open the booking in the portal and set the price."], ref: `check-${b.id}-${result.edit_version}` });
    });
  }
  let flagged = result.record || b.source === "manual" || Boolean(session && session.metadata && session.metadata.edited === "1");
  if (!flagged && session && !keyProblem()) {
    await step("flag", async () => {
      const marked = await updateMetadata("checkout/sessions", result.session, { edited: "1" }, secretKey(), `nlr-edited-${result.session}`, STRIPE_READ_MS);
      flagged = marked.ok;
      if (!marked.ok) console.error("ride-edit", "flag", marked.status);
    });
  }
  const calendar = calendarSettings();
  const moved = calendar.off ? "done" : calendar.bad || unread(session, result.session) ? "failed" : await step("calendar", () => moveEvents(calendar, moveChanges(view, result.edit_version), ctx.request.headers.get("x-vercel-oidc-token") || "", result.ref));
  console.log("ride-edit-calendar", result.ref, moved || "failed");
  if (flagged && ["done", "permanent"].includes(moved)) await step("synced", () => service(ctx, "edit_synced", { p_booking: b.id, p_version: result.edit_version }));
  if (!owner && result.record) await step("record", () => mailOwners({ kind: "record", subject: `Trip ${result.ref} record fixed by ${result.actor}`, who: result.actor, at, lines, ref: `record-${b.id}-${result.edit_version}` }));
}

async function saveEdit(ctx, d) {
  const { b, plan } = await editPlan(ctx, d);
  const owner = roleOf(ctx.claims) === "owner";
  const stored = owner || b.source === "manual" ? null : await overlayRow(ctx, b.id);
  const saved = await user(ctx, "edit_booking", { p_id: b.id, p_version: b.edit_version, p_fields: plan.fields, p_ends: plan.ends });
  const result = owner ? saved : { ...saved, session: stored ? stored.session : null };
  if (Array.isArray(result.revoke) && result.revoke.length) await endGuests(ctx.settings, result.revoke, "ride-changed");
  console.log("ride-edit", result.ref, result.edit_version, result.record ? "record" : "live");
  const session = await stripeSession(result.session);
  const filled = await addressesFor(ctx.settings, { booking: b.id, places: session ? placesOf(session.metadata) : null, stripe: false });
  const fresh = filled ? await overlayRow(ctx, b.id).catch(() => null) : null;
  const row = { ...plan.next, ...(fresh && { zips: fresh.zips }), ends: { ...(b.ends || {}), ...(plan.ends || {}) }, session: result.session, ref: result.ref, livemode: result.livemode };
  const view = b.source === "manual" ? manualView({ ...row, pay_method: b.pay_method }) : overlay(session, row);
  const live = result.record ? [] : result.legs.filter((n) => legOf(b, n).status !== "completed" && (n === 1 || row.return_at));
  const gone = legOf(b, 2);
  const cancelled = !result.record && plan.removed && gone.status !== "completed";
  let rider = "none";
  if (d.notify === true && b.source !== "manual" && (live.length || cancelled) && row.rider_email) {
    const held = unread(session, result.session) ? "failed" : mailedSoon(b) ? "already-sent" : !clientBudget(ctx.request, "portal-change-mail", DETAILS_MAILS_PER_MINUTE) ? "slow-down" : "";
    const claimed = held ? null : await service(ctx, "followup_claim", { p_booking: b.id }).catch(() => null);
    rider = held || (!claimed ? "failed" : claimed.ok !== true ? "already-sent" : "");
    if (!rider) {
      rider = "failed";
      try {
        rider = await mailLetter(changeLetter(view, viewLegs(live), letterId(b.id, result.edit_version), cancelled ? wallOf(b.return_at) : null), `changed-${result.ref}`);
      } finally {
        await claimDone(ctx, claimed.claim, rider === "sent");
      }
    }
    if (rider !== "off") await service(ctx, "edit_followup", { p_booking: b.id, p_version: result.edit_version, p_rider: rider === "sent" ? "sent" : "failed" }).catch(() => console.error("ride-edit", "followup"));
  }
  const seen = driverLegs(plan);
  const told = new Map();
  for (const x of result.record ? [] : (result.drivers || []).filter((x) => x.link && live.includes(x.leg) && seen.includes(x.leg))) {
    const key = x.leg === 2 ? "return_at" : "pickup_at";
    const who = `${x.driver}\n${x.driver_whatsapp || x.driver_phone || ""}`;
    told.set(who, [...(told.get(who) || []), { x, leg: x.leg, starts: plan.changed.includes(key) ? row[key] : "" }]);
  }
  const drivers = [...told.values()].map((parts) => {
    const { x } = parts[0];
    const message = tellMessage(result.ref, parts);
    return { leg: x.leg, legs: parts.map((part) => part.leg), driver: x.driver, message, whatsapp: waUrl(String(x.driver_whatsapp || x.driver_phone || "").replace(/\D/g, ""), message) };
  });
  if (cancelled && gone.assignment_id && !["completed", "cancelled"].includes(gone.status)) drivers.push(await offDriver(ctx, gone, result.ref));
  later(() => afterEdit(ctx, { b, plan, result, view, session, owner }), keep);
  const booking = await bookingView(ctx, b.id);
  const check = !owner && pricesOn() && !result.record && priceShown(plan);
  let price = null;
  if (owner && pricesOn() && !result.record && d.price && typeof d.price === "object") {
    try {
      price = await setPrice(ctx, booking, d.price, view);
    } catch (error) {
      if (!(error instanceof Refusal) || error.status === 401) throw error;
      price = { refused: error.code };
    }
  }
  return { booking: price && price.booking ? price.booking : booking, saved: { rider, record: result.record, drivers, check, edit_version: result.edit_version }, ...(price && { price: { ...price, booking: undefined } }) };
}

async function mailAgain(ctx, d) {
  if (!editsOn()) throw new Refusal(404, "edits-off");
  const b = await getBooking(ctx, needId(d.id));
  if (b.state !== "confirmed") throw new Refusal(409, "booking-closed");
  if (b.edit_version !== editVersion(d) || !b.edit_version) throw new Refusal(409, "booking-changed");
  if (!b.rider_email || b.source === "manual") throw new Refusal(409, "no-email");
  if (mailedSoon(b)) throw new Refusal(409, "already-sent");
  if (!clientBudget(ctx.request, "portal-change-mail", DETAILS_MAILS_PER_MINUTE)) throw new Refusal(429, "slow-down");
  const row = await overlayRow(ctx, b.id);
  const live = [1, 2].filter((n) => (n === 1 || b.return_at) && legOf(b, n).status !== "completed");
  const removed = b.return_at ? null : removedAt(b);
  if (!row || (!live.length && !removed)) throw new Refusal(409, "leg-completed");
  const session = await stripeSession(row.session);
  if (unread(session, row.session)) throw new Refusal(502, "stripe");
  const view = overlay(session, row);
  const claimed = await service(ctx, "followup_claim", { p_booking: b.id });
  if (!claimed || claimed.ok !== true) throw new Refusal(409, "already-sent");
  let rider = "failed";
  try {
    rider = await mailLetter(changeLetter(view, viewLegs(live), letterId(b.id, `${b.edit_version} again ${Date.now()}`), removed ? wallOf(removed) : null), `changed-${b.ref}`);
    if (rider === "sent" || rider === "failed") await service(ctx, "edit_followup", { p_booking: b.id, p_version: b.edit_version, p_rider: rider });
  } finally {
    await claimDone(ctx, claimed.claim, rider === "sent");
  }
  return { rider };
}

async function priceBooking(ctx, id) {
  if (!pricesOn()) throw new Refusal(404, "prices-off");
  const b = await getBooking(ctx, needId(id));
  if (!b.money || !b.money.price) throw new Refusal(403, "forbidden");
  return b;
}

const planOf = (b, result) => ({ ...result, suffix: descriptorOf(b), ride: rideLine(b), ...(b.source === "manual" && { manual: true }) });
const priceAnswer = async (ctx, id, extra = {}) => {
  const booking = await bookingView(ctx, id);
  return { booking, price: booking.money.price, ...extra };
};

const stuck = (link) => Boolean(link && link.state === "sending" && !link.session && Date.now() - Date.parse(link.created_at) > STUCK_LINK_MS);
const stopLink = (ctx, payment) => service(ctx, "price_link_closed", { p_payment: payment, p_state: "replaced" });

async function clearLink(ctx, b) {
  const link = b.money.price.link;
  if (!link || link.state === "expired") return "";
  if (stuck(link)) {
    await stopLink(ctx, link.id);
    return "";
  }
  if (link.state === "sending") throw new Refusal(409, "price-busy");
  const closed = await closeLink(ctx.settings, { id: link.id, stripe_id: link.session });
  if (closed === "busy") throw new Refusal(409, "price-busy");
  return closed;
}

async function setPrice(ctx, b, d, view = null) {
  const p = b.money.price;
  if (whole(d.version, 0, Number.MAX_SAFE_INTEGER, -1) !== p.version) throw new Refusal(409, "price-changed");
  const choice = oneOf(d.choice, PRICE_CHOICES, "");
  if (!choice) throw new Refusal(400, "price-bad");
  if (choice === "keep" && b.source === "manual" && !p.set) throw new Refusal(400, "price-bad");
  if (choice === "keep") {
    if (p.check) await user(ctx, "price_keep", { p_booking: b.id, p_version: p.version });
    return priceAnswer(ctx, b.id, { kept: true, sent: [] });
  }
  if (allDone(b) && d.confirm !== true) throw new Refusal(409, "confirm-needed");
  let website = null;
  if (choice === "website" || d.website !== undefined) {
    website = await websiteNow(ctx, b, {}, str(d.route, 600));
    if (choice === "website" && (!website || website.cents !== d.website)) throw new Refusal(409, "price-changed");
  }
  const cents = choice === "website" ? website.cents : whole(d.cents, 100, 99999999, 0);
  if (!cents || cents < 100) throw new Refusal(400, "price-bad");
  const closed = (await clearLink(ctx, b)) === "closed";
  const fresh = await getBooking(ctx, b.id);
  const why = readiness(fresh);
  const result = await user(ctx, "set_price", {
    p_booking: b.id, p_version: fresh.money.price.version, p_cents: cents, p_website: website ? website.cents : null, p_lines: website ? website.lines : null,
    p_auto: !why, p_why: why || null,
  });
  const sent = await sendPlan(ctx.settings, planOf(fresh, result), { origin: origin(ctx.request) });
  const stopped = closed && !(result.send || []).some((x, at) => x.kind === "link" && sent[at] && sent[at].state === "open");
  console.log("price-set", result.ref, result.step, result.auto ? "auto" : result.why || "manual");
  return priceAnswer(ctx, b.id, { step: result.step, owed: result.owed, auto: result.auto, why: result.why, sent: sent.map(({ payment, state, code, mailed }) => ({ payment, state, code, mailed })), mailed: sent.mailed || "", ...(stopped && { stopped: true }) });
}

async function relink(ctx, d) {
  const b = await priceBooking(ctx, d.id);
  if (readiness(b)) throw new Refusal(409, "no-key");
  if (stuck(b.money.price.link)) await stopLink(ctx, b.money.price.link.id);
  const result = await user(ctx, "price_relink", { p_booking: b.id, p_version: whole(d.version, 0, Number.MAX_SAFE_INTEGER, -1) });
  const sent = await sendPlan(ctx.settings, planOf(b, result), { origin: origin(ctx.request) });
  if (b.source === "manual") for (const item of sent) if (item.state === "sending" && (await stopLink(ctx, item.payment).catch(() => false)) === true) item.state = "replaced";
  return priceAnswer(ctx, b.id, { sent: sent.map(({ payment, state, code, mailed }) => ({ payment, state, code, mailed })) });
}

async function settle(ctx, d) {
  const b = await priceBooking(ctx, d.id);
  const kind = oneOf(d.kind, SETTLE_KINDS, "");
  const cents = whole(d.cents, 1, 99999999, 0);
  if (!kind || !cents) throw new Refusal(400, "price-bad");
  const version = whole(d.version, 0, Number.MAX_SAFE_INTEGER, -1);
  if (version !== b.money.price.version) throw new Refusal(409, "price-changed");
  if (kind === "refunded-outside" && cents > b.money.price.paid_cents) throw new Refusal(409, "refund-high");
  if (kind === "not-collected" && cents !== b.money.price.owed_cents) throw new Refusal(409, "price-changed");
  await clearLink(ctx, b);
  await user(ctx, "price_settle", { p_booking: b.id, p_version: version, p_kind: kind, p_cents: cents, p_note: str(d.note, 200) || null });
  return priceAnswer(ctx, b.id);
}

async function autoState(ctx) {
  if (!pricesOn()) throw new Refusal(404, "prices-off");
  const settings = await user(ctx, "get_settings");
  return { ...settings, ready: keyProblem() ? "no-key" : "" };
}

async function autoSave(ctx, d) {
  if (!pricesOn()) throw new Refusal(404, "prices-off");
  const on = d.auto === true;
  if (on) {
    if (keyProblem()) throw new Refusal(409, "no-key");
    const found = await probe(secretKey());
    if (found === "no-refunds") throw new Refusal(409, "no-refunds");
    if (found) throw new Refusal(502, "stripe");
  }
  await user(ctx, "save_settings", { p_version: whole(d.version, 0, Number.MAX_SAFE_INTEGER, -1), p_auto: on });
  return autoState(ctx);
}

async function cancelBooking(ctx, d) {
  const result = await user(ctx, "cancel_booking", { p_id: needId(d.id) });
  await revokeFrom(ctx, result, "cancelled");
  for (const link of result.close) await closeLink(ctx.settings, link);
  const view = result.session ? await stripeSession(result.session) : manualView(await getBooking(ctx, result.id));
  const calendar = calendarSettings();
  const renamed = calendar.off ? "done" : calendar.bad || !view ? "failed" : await updateEvents(calendar, cancelChanges(view, result.refunded_cents), ctx.request.headers.get("x-vercel-oidc-token") || "", result.ref);
  console.log("booking-cancel", result.ref, renamed);
  return { state: result.state, calendar: renamed === "done" ? "done" : "failed" };
}

async function newGate(ctx) {
  const owner = roleOf(ctx.claims) === "owner";
  const me = owner ? null : await user(ctx, "me");
  if (!owner && (!me || me.manual !== true)) throw new Refusal(403, "forbidden");
  if (!manualOn() || !pricesOn()) throw new Refusal(404, "manual-off");
  return { owner, name: me ? me.name || "" : "" };
}

async function twinRows(ctx, times) {
  const asks = new Map();
  for (const at of times) {
    const start = nyDay(at - TWIN_MS);
    asks.set(start, Math.max(asks.get(start) || 1, nyDay(at + TWIN_MS) === start ? 1 : 2));
  }
  const found = await Promise.all([...asks].map(([start, days]) => user(ctx, "calendar_rides", { p_start: start, p_days: days, p_q: "", p_status: "any" })
    .then((result) => (result && Array.isArray(result.rows) ? result.rows : []), (error) => {
      if (error instanceof Refusal && error.status === 401) throw error;
      return [];
    })));
  return found.flat();
}

async function newPlan(ctx, d, gate) {
  if (!clientBudget(ctx.request, "portal-new-booking", NEW_PER_MINUTE)) throw new Refusal(429, "slow-down");
  const draft = planNew(d);
  const pay = payOf(d, gate.owner);
  const livemode = production();
  const times = [draft.booking.pickup_at, draft.booking.return_at].filter(Boolean).map((value) => Date.parse(value));
  const twins = possibleTwins(await twinRows(ctx, times), draft, livemode);
  const view = manualView({ ...draft.booking, ends: draft.ends || {}, livemode, pay_method: pay.method });
  const route = gate.owner ? str(d.route, 600) : "";
  const website = await websitePrice(view, { route });
  const cents = gate.owner ? priceFor(pay, website) : null;
  const needs = [...(times[0] < Date.now() ? ["past"] : []), ...(twins.length ? ["twins"] : []), ...(gate.owner && pay.cents && priceFar(website, pay.cents) ? ["price"] : [])];
  return { draft, pay, livemode, twins, website, cents, needs, view, route };
}

async function checkNew(ctx, d) {
  const gate = await newGate(ctx);
  const x = await newPlan(ctx, d, gate);
  const minutes = driveWanted(x.draft.base, x.draft.plan) ? await driveMinutes(x.view, { route: x.route }) : null;
  return {
    rows: reviewRows(x.draft, x.pay, gate.owner, x.cents), warnings: newWarnings(x.draft, Date.now(), minutes), twins: x.twins, needs: x.needs, legs: x.draft.legs,
    ...(gate.owner && { price: { website_cents: x.website ? x.website.cents : null, route: x.website ? x.website.route : "", far: x.needs.includes("price"), cents: x.cents, typed: Boolean(x.pay.cents),
      ...(x.website && notInPrice(x.website.later) && { website_note: notInPrice(x.website.later) }) } }),
    ...(!gate.owner && x.website && notInPrice(x.website.later) && { website_note: notInPrice(x.website.later, "the website price") }),
  };
}

async function quoteNew(ctx, id, website) {
  try {
    const done = await service(ctx, "manual_quote", { p_booking: id, p_version: 0, p_cents: website.cents, p_lines: website.lines });
    if (done && done.made && notInPrice(website.later)) await service(ctx, "quote_note", { p_step: done.step, p_note: notInPrice(website.later) }).catch(() => console.error("manual-booking", "quote-note"));
    return Boolean(done && done.made);
  } catch {
    console.error("manual-booking", "quote");
    return false;
  }
}

async function afterNew(ctx, id, gate, quoted) {
  const step = (label, run) => Promise.resolve().then(run).catch(() => console.error("manual-booking", label));
  const b = await getBooking(ctx, id);
  const view = manualView(b);
  const calendar = calendarSettings();
  const written = calendar.off ? "done" : calendar.bad ? "failed" : await step("calendar", () => moveEvents(calendar, moveChanges(view, 0), ctx.request.headers.get("x-vercel-oidc-token") || "", b.ref));
  console.log("manual-calendar", b.ref, written || "failed");
  if (["done", "permanent"].includes(written)) await step("calendar-done", () => service(ctx, "calendar_done", { p_booking: id }));
  await step("addresses", () => addressesFor(ctx.settings, { booking: id, stripe: false }));
  if (gate.owner || quoted) return;
  await step("owner-mail", () => mailOwners({ kind: "new-booking", subject: `New booking ${b.ref} by ${gate.name}, set the price`, who: gate.name, at: b.booked_at,
    lines: [`Pickup ${PICKUP.format(new Date(b.pickup_at))}, from ${b.from_text}${b.to_text ? ` to ${b.to_text}` : ""}.`, "There is no website price for this trip.", "Open the booking in the portal and set the price."], ref: `new-${id}` }));
}

async function saveNew(ctx, d) {
  const key = isUuid(d.key) ? d.key : "";
  if (!key) throw new Refusal(400, "new-bad");
  const gate = await newGate(ctx);
  const known = await user(ctx, "manual_saved", { p_key: key });
  if (known) return { saved: { id: known.id, ref: known.ref, created: false } };
  const x = await newPlan(ctx, d, gate);
  const ticked = Array.isArray(d.confirm) ? d.confirm : [];
  const missing = x.needs.filter((need) => !ticked.includes(need));
  if (missing.length) throw new Refusal(409, "ticks-needed", { needs: missing });
  const saved = await user(ctx, "new_booking", {
    p_key: key, p_booking: { ...x.draft.booking, livemode: x.livemode }, p_ends: x.draft.ends, p_price: x.cents, p_paid: x.pay.paid, p_method: x.pay.method, p_note: x.pay.note,
    p_website: gate.owner && x.website ? x.website.cents : null,
  });
  const quoted = saved.created && !gate.owner && x.website ? await quoteNew(ctx, saved.id, x.website) : false;
  console.log("manual-booking", saved.ref, !saved.created ? "again" : quoted ? "quoted" : "created");
  if (saved.created) later(() => afterNew(ctx, saved.id, gate, quoted), keep);
  return { saved: { id: saved.id, ref: saved.ref, created: saved.created } };
}

async function setStaffManual(ctx, d) {
  if (!manualOn()) throw new Refusal(404, "manual-off");
  return user(ctx, "set_staff_manual", { p_id: needId(d.id), p_allowed: d.allowed === true });
}

const OPS = {
  codes: { roles: ["owner"], run: async (ctx) => ({ live: codesOn(), ...(await user(ctx, "list_codes")) }) },
  code: {
    roles: ["owner"],
    run: async (ctx, d) => {
      const found = await user(ctx, "get_code", { p_id: needId(d.id) });
      return { live: codesOn(), ...found, log: found.log.map(logLines(found.code)) };
    },
  },
  "code-save": {
    roles: ["owner"],
    run: async (ctx, d) => {
      const id = d.id === undefined || d.id === null ? null : needId(d.id);
      const fields = codeInput(d, id);
      return codeMail(await user(ctx, "save_code", { p_id: id, p_version: id ? versionOf(d) : null, p_fields: fields }));
    },
  },
  "code-pause": { roles: ["owner"], run: async (ctx, d) => codeMail(await user(ctx, "set_code_paused", { p_id: needId(d.id), p_version: versionOf(d), p_paused: d.paused === true })) },
  "code-delete": {
    roles: ["owner"],
    run: async (ctx, d) => {
      const gone = await user(ctx, "delete_code", { p_id: needId(d.id), p_version: versionOf(d) });
      const was = Object.fromEntries(Object.entries(gone.change.detail).map(([key, pair]) => [key, pair[0]]));
      return { ...(await codeMail({ ...was, id: gone.id, code: gone.code, change: gone.change })), deleted: true };
    },
  },
  prices: { roles: ["owner"], run: (ctx) => loadPrices(ctx) },
  "prices-preview": { roles: ["owner"], run: async (ctx, d) => reviewOf(await staged(ctx, oneOf(d.kind, PRICE_KINDS, "edit"), d, d.base === undefined ? undefined : baseOf(d))) },
  "prices-save": { roles: ["owner"], run: (ctx, d) => savePrices(ctx, d, d.kind === "reset" ? "reset" : "edit") },
  "prices-undo": { roles: ["owner"], run: (ctx, d) => savePrices(ctx, d, "undo") },
  "prices-check-form": { roles: ["owner"], run: () => checkForm() },
  "prices-check": { roles: ["owner"], run: (ctx, d) => priceCheck(ctx, d) },
  me: {
    roles: ALL,
    run: async (ctx) => {
      const me = await user(ctx, "me");
      return { ...meOf(me), wave: ctx.wave, ...flagsOf(me), ...stopFlag(me, ctx.claims) };
    },
  },
  dashboard: { roles: STAFF, run: (ctx) => user(ctx, "dashboard") },
  watch: { roles: STAFF, run: async (ctx) => watchView(await user(ctx, "watch_board")) },
  "watch-setting": { roles: ["owner"], run: (ctx) => user(ctx, "watch_setting") },
  "watch-setting-save": {
    roles: ["owner"],
    run: (ctx, d) => {
      const drives = Object.hasOwn(d, "driver");
      if (drives === Object.hasOwn(d, "mail") || (!drives && typeof d.mail !== "boolean")) throw new Refusal(400, "edit-bad");
      return drives ? user(ctx, "save_owner_driver", { p_driver: d.driver === null ? null : needId(d.driver) }) : user(ctx, "save_watch_mail", { p_on: d.mail });
    },
  },
  bookings: {
    roles: STAFF,
    run: (ctx, d) => bookingList(ctx, d),
  },
  calendar: {
    roles: STAFF,
    run: (ctx, d) => user(ctx, "calendar_counts", { p_start: isoDay(d.start), p_days: whole(d.days, 1, 42, 42), p_q: str(d.q, 80), p_status: oneOf(d.status, FILTERS, "any") }),
  },
  "calendar-rides": {
    roles: STAFF,
    run: (ctx, d) => user(ctx, "calendar_rides", { p_start: isoDay(d.start), p_days: whole(d.days, 1, 7, 7), p_q: str(d.q, 80), p_status: oneOf(d.status, FILTERS, "any") }),
  },
  booking: { roles: STAFF, run: (ctx, d) => bookingWithTwins(ctx, needId(d.id)) },
  drivers: { roles: STAFF, run: (ctx, d) => user(ctx, "list_drivers", { p_q: str(d.q, 80), p_all: d.all === true }) },
  driver: { roles: STAFF, run: (ctx, d) => user(ctx, "get_driver", { p_id: needId(d.id) }) },
  "driver-tracker": { roles: STAFF, run: (ctx, d) => user(ctx, "driver_tracker", { p_driver: needId(d.id) }) },
  "driver-tracker-end": { roles: STAFF, run: (ctx, d) => user(ctx, "tracker_end", { p_driver: needId(d.id) }) },
  "driver-tracker-offer": { roles: ["owner"], run: (ctx, d) => user(ctx, "tracker_offer", { p_driver: needId(d.id), p_on: d.on === true }) },
  "tracker-setting": { roles: ["owner"], run: (ctx) => user(ctx, "tracker_setting") },
  "tracker-setting-save": { roles: ["owner"], run: (ctx, d) => user(ctx, "save_tracker_setting", { p_on: d.on === true }) },
  "tracker-required-save": { roles: ["owner"], run: (ctx, d) => user(ctx, "save_tracker_required", { p_on: typeof d.on === "boolean" ? d.on : null }) },
  "tracker-free": { roles: STAFF, run: (ctx, d) => user(ctx, "tracker_free", { p_assignment: needId(d.assignment), p_on: typeof d.on === "boolean" ? d.on : null }) },
  "driver-save": {
    roles: STAFF,
    run: async (ctx, d) => {
      const pdf = Object.hasOwn(d, "pdf_allowed");
      if (pdf && roleOf(ctx.claims) !== "owner") throw new Refusal(403, "forbidden");
      const expires = str(d.tlc_expires, 10);
      if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw new Refusal(400, "invalid");
      const car = Object.hasOwn(d, "car");
      if ((pdf || car) && !Object.hasOwn(d, "plate")) throw new Refusal(400, "invalid");
      return revokeFrom(ctx, await user(ctx, "save_driver", {
        p_id: d.id === undefined || d.id === null ? null : needId(d.id), p_full_name: str(d.name, 80), p_phone: phoneOf(d.phone, "phone") || "",
        p_whatsapp: phoneOf(d.whatsapp, "whatsapp"), p_tlc_license: str(d.tlc_license, 20), p_tlc_expires: expires || null,
        p_notes: str(d.notes, 500), p_active: d.active !== false, ...(Object.hasOwn(d, "plate") ? { p_plate: str(d.plate, 20) } : {}),
        ...(car ? { p_car: carInput(d.car) } : {}), ...(pdf ? { p_pdf_allowed: d.pdf_allowed === true } : {}),
      }), "driver-off");
    },
  },
  assign: { roles: STAFF, run: (ctx, d) => assignDriver(ctx, d) },
  unassign: { roles: STAFF, run: async (ctx, d) => revokeFrom(ctx, await user(ctx, "unassign", { p_assignment: needId(d.assignment) }), "unassigned") },
  link: { roles: STAFF, run: (ctx, d) => issueLink(ctx, d) },
  "link-code": { roles: STAFF, run: (ctx, d) => codeAgain(ctx, d) },
  status: {
    roles: STAFF,
    run: async (ctx, d) => {
      const status = oneOf(d.status, STATUSES, "");
      if (!status) throw new Refusal(400, "bad-status");
      const result = await revokeFrom(ctx, await user(ctx, "staff_status", { p_assignment: needId(d.assignment), p_status: status, p_tell: d.quiet !== true }), "completed");
      return TOLD_STEPS.includes(status) && !result.unchanged ? { ...result, ...(await tellSoon(ctx, d.assignment, status)) } : result;
    },
  },
  reset: {
    roles: STAFF,
    run: async (ctx, d) => {
      const to = oneOf(d.to, RESET_TO, "");
      const expected = oneOf(d.expected, STATUSES, "");
      if (!to || !expected) throw new Refusal(400, "bad-status");
      return revokeFrom(ctx, await user(ctx, "reset_status", { p_assignment: needId(d.assignment), p_to: to, p_expected: expected }), "completed");
    },
  },
  details: { roles: STAFF, run: async (ctx, d) => detailsOf(await user(ctx, "driver_details", { p_assignment: needId(d.assignment) })) },
  "notice-send": {
    roles: STAFF,
    run: async (ctx, d) => {
      const step = oneOf(d.step, TOLD_STEPS, "");
      if (!step) throw new Refusal(400, "bad-status");
      const result = await user(ctx, "notice_send", { p_assignment: needId(d.assignment), p_step: step, p_told: d.told === true });
      return d.told === true ? result : { ...result, ...(await tellSoon(ctx, d.assignment, step)) };
    },
  },
  "trip-record": { roles: STAFF, run: (ctx, d) => tripRecord(ctx, d) },
  "sheet-unlock": { roles: ["owner"], run: (ctx, d) => user(ctx, "set_sheet_unlocked", { p_assignment: needId(d.assignment), p_on: d.on === true }) },
  "details-send": { roles: STAFF, run: (ctx, d) => sendDetails(ctx, d) },
  "booking-check": { roles: STAFF, run: (ctx, d) => checkEdit(ctx, d) },
  "booking-save": { roles: STAFF, run: (ctx, d) => saveEdit(ctx, d) },
  "booking-mail": { roles: STAFF, run: (ctx, d) => mailAgain(ctx, d) },
  "booking-new-check": { roles: STAFF, run: (ctx, d) => checkNew(ctx, d) },
  "booking-new": { roles: STAFF, run: (ctx, d) => saveNew(ctx, d) },
  "booking-cancel": { roles: ["owner"], run: (ctx, d) => cancelBooking(ctx, d) },
  "tracking-off": { roles: STAFF, run: (ctx, d) => user(ctx, "staff_tracking_off", { p_booking: needId(d.id) }) },
  "price-set": { roles: ["owner"], run: async (ctx, d) => setPrice(ctx, await priceBooking(ctx, d.id), d) },
  "price-quote": {
    roles: ["owner"],
    run: async (ctx, d) => {
      const b = await priceBooking(ctx, d.id);
      return priceBox(b, await websiteNow(ctx, b, {}, ""), true);
    },
  },
  "price-settle": { roles: ["owner"], run: (ctx, d) => settle(ctx, d) },
  "price-link": { roles: ["owner"], run: (ctx, d) => relink(ctx, d) },
  "price-auto": { roles: ["owner"], run: (ctx) => autoState(ctx) },
  "price-auto-save": { roles: ["owner"], run: (ctx, d) => autoSave(ctx, d) },
  "gps-setting": { roles: ["owner"], run: (ctx) => user(ctx, "gps_setting") },
  "gps-setting-save": { roles: ["owner"], run: (ctx, d) => user(ctx, "save_gps_setting", { p_version: whole(d.version, 0, Number.MAX_SAFE_INTEGER, -1), p_on: d.on === true }) },
  staff: { roles: ["owner"], run: (ctx) => user(ctx, "list_staff") },
  "staff-active": {
    roles: ["owner"],
    run: async (ctx, d) => {
      const active = d.active === true;
      const result = await user(ctx, "set_staff_active", { p_id: needId(d.id), p_active: active });
      const banned = await adminCall(ctx.settings, "PUT", `users/${result.id}`, { ban_duration: active ? "none" : BAN });
      if (banned.ok) return result;
      console.error("portal-staff-ban", banned.status);
      if (!active) return result;
      await user(ctx, "set_staff_active", { p_id: result.id, p_active: false }).catch(() => console.error("portal-staff-off"));
      throw new Refusal(502, "auth");
    },
  },
  "staff-add": { roles: ["owner"], run: (ctx, d) => addStaff(ctx, d) },
  "staff-reset": { roles: ["owner"], run: (ctx, d) => resetStaff(ctx, d) },
  "staff-manual": { roles: ["owner"], run: (ctx, d) => setStaffManual(ctx, d) },
  password: { roles: STAFF, run: (ctx, d) => changePassword(ctx, d) },
  ride: {
    roles: ["driver"],
    run: async (ctx, d) => {
      if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
      const mine = await user(ctx, "my_ride");
      if (mine && mine.state === "finished") keepFor(ctx, (Date.parse(mine.sheet_ends_at) - Date.now()) / 1000);
      if (mine && mine.state === "ended") ctx.cookies = clearCookies(ctx.guest);
      if (!mine || !["live", "finished"].includes(mine.state)) return mine;
      const dispatch = dispatchContact();
      return { ...mine, ride: driverSheet(mine, appHome(ctx.request)), ...(dispatch && { dispatch }) };
    },
  },
  "ride-status": {
    roles: ["driver"],
    run: async (ctx, d) => {
      if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
      const status = oneOf(d.status, STATUSES, "");
      if (!status) throw new Refusal(400, "bad-status");
      const [fix] = pointsOf(status === "arrived" && d.at ? [d.at] : []) || [];
      if (status === "arrived") await mailSoon(placePickups(ctx.settings, ctx.claims.sub), STEP_WAIT_MS);
      if (status === "completed" && STATUSES.includes(d.from)) await sameStep(ctx, d.from);
      const { assignment_id: assignment, ...result } = await revokeFrom(ctx, await user(ctx, "driver_status", { p_status: status, p_ask: withTracker(status === "arrived" ? arriveAsk(fix, d.sure === true) : null) }), "completed");
      if (result.status === "completed") keepFor(ctx, SHEET_HOURS * 3600);
      return { ...result, ...passengerText(result.status, result.said), ...(TOLD_STEPS.includes(result.status) && result.far === undefined && (await tellSoon(ctx, assignment, result.status))) };
    },
  },
  "ride-tracker": { roles: ["driver"], run: (ctx, d) => trackerRun(ctx, d, { user, Refusal, origin: appHome(ctx.request) }) },
  "ride-tracker-other": { roles: ["driver"], run: (ctx, d) => otherRun(ctx, d, { user, Refusal }) },
  ...Object.fromEntries(LOCATION_OPS.map((op) => [op, { roles: ["driver"], run: (ctx, d) => locationRun(op, ctx, d, { user, Refusal }) }])),
};

async function staffSignin(request, settings, d) {
  if (!clientBudget(request, "portal-signin", SIGNINS_PER_MINUTE)) return fail(429, "slow-down");
  const email = str(d.email, 254).toLowerCase();
  const password = typeof d.password === "string" ? d.password.slice(0, 200) : "";
  if (!email.includes("@") || password.length < 6) return fail(401, "wrong-login");
  const device = deviceOf(request) || newDevice();
  const gate = await rpc(settings, "signin_check", { p_email: email, p_address: tryHash(settings, "address", clientKey(request)), p_device: tryHash(settings, "device", device) });
  if (!gate.ok || !gate.body) return fail(502, "database");
  if (!gate.body.ok) return fail(429, "locked-out");
  const done = (ok) => rpc(settings, "signin_done", { p_try: gate.body.try, p_ok: ok });
  const result = await authCall(settings, "token?grant_type=password", { email, password });
  if (result.status === 429) {
    await done(null);
    return fail(429, "slow-down");
  }
  if (result.status === 0 || result.status >= 500) {
    await done(null);
    return fail(502, "auth");
  }
  const session = result.ok ? sessionShape(result.body) : null;
  if (!session) {
    if (result.status !== 400 || !result.body || result.body.error_code !== "user_banned") return fail(401, "wrong-login");
    const off = await rpc(settings, "signin_off", { p_email: email, p_password: password });
    return off.ok && off.body === true ? fail(401, "access-off", clearCookies()) : fail(401, "wrong-login");
  }
  await done(true);
  const claims = await verifyAccess(session.access_token, settings);
  const me = claims && STAFF.includes(roleOf(claims)) ? await rpc(settings, "me", {}, session.access_token) : null;
  if (!me || !me.ok || !me.body || !STAFF.includes(me.body.role)) {
    await signOut(settings, session.access_token);
    const off = me && !me.ok && ended(me.body) === "access-off";
    return off ? fail(401, "access-off", clearCookies()) : fail(403, "not-staff", clearCookies());
  }
  const known = await rpc(settings, "signin_device", { p_email: email, p_device: tryHash(settings, "device", device) });
  const cookies = [...sessionCookies(session, STAFF_DAYS * 86400), ...(known.ok ? [deviceCookie(device)] : [])];
  return respond(200, { kind: "ok", data: { ...meOf(me.body), wave: portalWave(), ...flagsOf(me.body), ...stopFlag(me.body, claims) } }, cookies);
}

async function driverSignin(request, settings, d) {
  if (!clientBudget(request, "portal-code", SIGNINS_PER_MINUTE)) return fail(429, "slow-down");
  const guest = isUuid(d.guest) ? d.guest : "";
  const code = typeof d.code === "string" ? d.code.replace(/\s/g, "") : "";
  if (!guest) return fail(410, "ended");
  if (!CODE.test(code)) return fail(400, "wrong-code");
  const gate = await rpc(settings, "guest_gate", { p_guest: guest });
  if (!gate.ok || !gate.body) return fail(502, "database");
  if (!gate.body.ok) {
    if (["locked", "code-expired"].includes(gate.body.reason)) return fail(gate.body.reason === "locked" ? 423 : 410, gate.body.reason);
    return fail(410, "ended", dropGuest(request, guest), await endedWhy(settings, guest));
  }
  const untried = async (status, reason, cookies = []) => {
    await rpc(settings, "guest_result", { p_guest: guest, p_ok: null });
    return fail(status, reason, cookies);
  };
  const { email } = gate.body;
  const lifetime = (new Date(gate.body.ends_at).getTime() - Date.now()) / 1000;
  if (!guestEmails(guest).includes(email) || !(lifetime > 0)) return untried(410, "ended", dropGuest(request, guest));
  if (gate.body.used === true) return untried(409, "code-used");
  const result = await authCall(settings, "verify", { type: "email", email, token: code });
  if (result.status === 429) return untried(429, "slow-down");
  if (result.ok) {
    const session = sessionShape(result.body);
    const claims = session ? await verifyAccess(session.access_token, settings) : null;
    if (!claims || claims.sub !== guest || roleOf(claims) !== "driver") {
      if (session) await signOut(settings, session.access_token);
      console.error("portal-driver-session");
      return untried(502, "auth");
    }
    await rpc(settings, "guest_result", { p_guest: guest, p_ok: true });
    return respond(200, { kind: "ok", data: { role: "driver" } }, sessionCookies(session, DRIVER_HOURS * 3600, guest));
  }
  if (result.status === 0 || result.status >= 500) return untried(502, "auth");
  const issued = Date.parse(gate.body.issued_at);
  if (Number.isFinite(issued) && Date.now() >= issued + CODE_HOURS * 3600000) return untried(410, "code-expired");
  if (await usedAtAuth(settings, guest)) return untried(409, "code-used");
  const marked = await rpc(settings, "guest_result", { p_guest: guest, p_ok: false });
  if (!marked.ok || !marked.body) return fail(401, "wrong-code");
  const left = Number(marked.body.left) || 0;
  if (left > 0) return fail(401, "wrong-code", [], { left });
  const state = await rpc(settings, "guest_state", { p_guest: guest });
  if (state.ok && state.body === "ended") return fail(410, "ended", dropGuest(request, guest), await endedWhy(settings, guest));
  if (state.ok && state.body === "code-expired") return fail(410, "code-expired");
  return state.ok && state.body === "locked" ? fail(423, "locked", [], { left: 0 }) : fail(401, "wrong-code");
}

function dropGuest(request, guest) {
  const held = readCookies(request, guest);
  return held.access || held.refresh ? clearCookies(guest) : [];
}

async function endedWhy(settings, guest) {
  const why = await rpc(settings, "guest_reason", { p_guest: guest });
  return why.ok && CHANGED.includes(why.body) ? { reason: why.body } : {};
}

async function usedAtAuth(settings, guest) {
  const found = await adminCall(settings, "GET", `users/${guest}`);
  return found.ok ? Boolean(found.body && found.body.last_sign_in_at) : null;
}

async function linkState(request, settings, d) {
  if (!clientBudget(request, "portal-link", LINK_CHECKS_PER_MINUTE)) return fail(429, "slow-down");
  if (!isUuid(d.guest)) return respond(200, { kind: "ok", data: { state: "ended" } });
  const result = await rpc(settings, "guest_state", { p_guest: d.guest });
  if (!result.ok || !LINK_STATES.includes(result.body)) return fail(502, "database");
  if (result.body === "open") {
    const used = await rpc(settings, "guest_used", { p_guest: d.guest });
    return respond(200, { kind: "ok", data: { state: used.ok && used.body === true ? "used" : "open" } });
  }
  if (result.body !== "ended") return respond(200, { kind: "ok", data: { state: result.body } });
  const why = await rpc(settings, "guest_reason", { p_guest: d.guest });
  const reason = why.ok && CHANGED.includes(why.body) ? why.body : "";
  const done = why.ok && why.body === "completed";
  return respond(200, { kind: "ok", data: { state: "ended", ...(reason && { reason }), ...(done && { done: true }) } }, done || !why.ok ? [] : dropGuest(request, d.guest));
}

async function riderTracking(request, settings, d) {
  const answer = (status, body) => {
    (status < 400 ? console.log : console.error)("rider-tracking", status, body.kind === "ok" ? "ok" : body.code);
    return respond(status, body);
  };
  const refuse = (status, code) => answer(status, { kind: "error", code });
  if (!clientBudget(request, "rider-tracking", TRACKING_PER_MINUTE) || !instanceBudget("rider-tracking", TRACKING_PER_INSTANCE)) return refuse(429, "slow-down");
  const token = typeof d.token === "string" ? d.token : "";
  if (!TRACK_TOKEN.test(token)) return refuse(400, "bad-token");
  const write = Object.hasOwn(d, "on");
  if (write && typeof d.on !== "boolean") return refuse(400, "bad-tracking");
  if (!trackKey()) return refuse(503, "tracking-off");
  const ref = token.split(".")[1];
  const found = await rpc(settings, "tracking_find", { p_ref: ref });
  if (!found.ok || !Array.isArray(found.body)) return refuse(502, "database");
  const booking = found.body.find((row) => row && trackOk(token, ref, row.session));
  if (!booking) return refuse(404, "unknown");
  if (!write) return answer(200, { kind: "ok", data: { ref, on: booking.on === true, open: booking.open === true } });
  const saved = await rpc(settings, "set_tracking", { p_booking: booking.id, p_on: d.on });
  const shut = !saved.ok && saved.body && saved.body.code === "22023" && TRACKING_SHUT.includes(saved.body.message) ? saved.body.message : "";
  if (shut) return refuse(409, shut);
  if (!saved.ok || !saved.body) return refuse(502, "database");
  return answer(200, { kind: "ok", data: { ref, ...saved.body } });
}

async function pairState(settings, guest) {
  const state = await rpc(settings, "guest_state", { p_guest: guest });
  if (!state.ok || state.body !== "ended") return "live";
  const why = await rpc(settings, "guest_reason", { p_guest: guest });
  return !why.ok ? "live" : why.body === "completed" ? "finished" : "gone";
}

async function endedPairs(request, settings, guest, keep = MAX_PAIRS) {
  const others = heldGuests(request).filter((id) => id !== guest).slice(0, MAX_PAIRS);
  const held = await Promise.all(others.map(async (id) => {
    const { access } = readCookies(request, id);
    const claims = access ? await verifyAccess(access, settings, Date.now(), { lapsed: true }) : null;
    const driver = Boolean(claims) && claims.sub === id && roleOf(claims) === "driver";
    return { id, at: driver ? Number(claims.iat) || 0 : 0, state: driver ? await pairState(settings, id) : "" };
  }));
  const left = held.filter((pair) => pair.state !== "gone");
  const spare = left.filter((pair) => pair.state === "finished").sort((a, b) => a.at - b.at).slice(0, Math.max(0, left.length - keep));
  return [...held.filter((pair) => pair.state === "gone"), ...spare].flatMap((pair) => clearCookies(pair.id));
}

async function withCookies(response, cookies) {
  if (!cookies.length) return response;
  const headers = new Headers(response.headers);
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(await response.text(), { status: response.status, headers });
}

async function driverFailure(request, op, d, response) {
  let body = null;
  try {
    body = await response.clone().json();
  } catch {}
  let code = "";
  if (response.status >= 400) code = (body && typeof body.code === "string" && body.code) || "no-body";
  else if (op === "link-state" && body && body.data && body.data.state !== "open" && !body.data.done) code = body.data.reason || body.data.state || "";
  if (!code) return;
  if (op === "ride" && code === "signed-out") {
    const held = readCookies(request, isUuid(d.guest) ? d.guest : null);
    code = held.access || held.refresh ? "signed-out" : "no-cookie";
  }
  console.error("driver-op", op, response.status, String(code).slice(0, 40));
}

async function passwordAgain(ctx, email, password) {
  if (!email || !password) throw new Refusal(400, "wrong-password");
  const gate = await rpc(ctx.settings, "password_gate", { p_email: email });
  if (!gate.ok || !gate.body) throw new Refusal(502, "database");
  if (!gate.body.ok) throw new Refusal(429, "locked-out");
  const done = (ok) => rpc(ctx.settings, "signin_done", { p_try: gate.body.try, p_ok: ok });
  const result = await authCall(ctx.settings, "token?grant_type=password", { email, password });
  if (result.status === 429) {
    await done(null);
    throw new Refusal(429, "slow-down");
  }
  if (result.status === 0 || result.status >= 500) {
    await done(null);
    throw new Refusal(502, "auth");
  }
  const session = result.ok ? sessionShape(result.body) : null;
  if (!session) throw new Refusal(400, "wrong-password");
  const claims = await verifyAccess(session.access_token, ctx.settings);
  await signOut(ctx.settings, session.access_token);
  if (!claims || claims.sub !== ctx.claims.sub) throw new Refusal(400, "wrong-password");
  await done(true);
}

async function stopNow(ctx, stop, me, d) {
  const who = ctx.claims.sub;
  const email = typeof ctx.claims.email === "string" ? ctx.claims.email.toLowerCase() : "";
  try {
    if (!stopTry(who)) throw new Refusal(429, "stop-wait");
    if (str(d.confirm, 20) !== STOP_WORD) throw new Refusal(400, "type-stop");
    await passwordAgain(ctx, email, typeof d.password === "string" ? d.password.slice(0, 200) : "");
  } catch (error) {
    if (error instanceof Refusal) console.log("site-stop", who, error.code);
    throw error;
  }
  const at = new Date().toISOString();
  console.log("site-stop", who, "pressed");
  const result = await pauseSite(stop);
  const mailed = await mailStop(email, me.name || email, at, result);
  console.log("site-stop", who, result, `mail-${mailed}`);
  if (result !== "paused") throw new Refusal(502, "stop-failed", { resume: RESUME });
  return { at, resume: RESUME, mailed };
}

async function siteStop(request, settings, d) {
  const stop = stopSettings();
  if (!stop) return unknown();
  const session = await resolveSession(request, settings);
  if (session && session.transient) return fail(503, "auth", session.cookies);
  if (!session || !mayStop(stop, caller(session.claims), roleOf(session.claims))) return unknown(session ? session.cookies : []);
  const ctx = { request, settings, guest: null, wave: portalWave(), token: session.token, claims: session.claims, cookies: [...session.cookies] };
  try {
    const me = await user(ctx, "me");
    if (!me || !stopFlag(me, ctx.claims, stop).site_stop) return unknown(ctx.cookies);
    return respond(200, { kind: "ok", data: await stopNow(ctx, stop, me, d) }, ctx.cookies);
  } catch (error) {
    if (error instanceof Refusal) return fail(error.status, error.code, error.status === 401 ? clearCookies() : ctx.cookies, error.extra);
    throw error;
  }
}

async function signout(request, settings) {
  const session = await resolveSession(request, settings);
  if (session && session.token) await signOut(settings, session.token);
  return respond(200, { kind: "ok" }, clearCookies());
}

async function handle(request) {
  const settings = portalSettings();
  if (settings.off) return fail(503, "off");
  if (settings.bad) {
    console.error("portal-config");
    return fail(503, "config");
  }
  const parsed = await jsonRequest(request, MAX_BODY);
  if (parsed.response) return parsed.response;
  const d = parsed.data;
  const op = typeof d.op === "string" ? d.op : "";
  if (!HOST_OPS.includes(op)) return route(request, settings, d, op);
  let response;
  try {
    response = await route(request, settings, d, op);
    if (op !== "ride-location" && response.status !== 429 && response.status < 500) response = await withCookies(response, await endedPairs(request, settings, isUuid(d.guest) ? d.guest : "", op === "driver-signin" && response.status === 200 ? KEEP_PAIRS : MAX_PAIRS));
  } catch {
    console.error("driver-op", op, 500, "server");
    return fail(500, "server");
  }
  await driverFailure(request, op, d, response);
  return response;
}

async function route(request, settings, d, op) {
  if (onDriverHost(request.url) && !HOST_OPS.includes(op)) return unknown();
  const wave = portalWave();
  if (wave < 2 && WAVE_2_OPS.includes(op)) return fail(404, "drivers-off");
  if (op === "signin") return staffSignin(request, settings, d);
  if (op === "driver-signin") return driverSignin(request, settings, d);
  if (op === "link-state") return linkState(request, settings, d);
  if (op === "rider-tracking") return riderTracking(request, settings, d);
  if (op === "rider-car") return riderCar(request, settings, d, respond);
  if (op === "signout") return signout(request, settings);
  if (op === "site-stop") return siteStop(request, settings, d);
  const spec = Object.hasOwn(OPS, op) ? OPS[op] : null;
  if (!spec) return unknown();
  const guest = DRIVER_OPS.includes(op) ? (isUuid(d.guest) ? d.guest : "") : null;
  if (guest === "") return fail(400, "bad-id");
  const session = await resolveSession(request, settings, guest);
  if (session && session.transient) return fail(503, "auth", session.cookies);
  if (!session) return fail(401, !guest && (await staffOff(request, settings)) ? "access-off" : "signed-out", clearCookies(guest));
  const ctx = { request, settings, guest, wave, token: session.token, refresh: session.refresh, claims: session.claims, cookies: [...session.cookies] };
  const role = roleOf(session.claims);
  if (!spec.roles.includes(role) || (wave < 2 && !STAFF.includes(role))) return fail(403, "forbidden", ctx.cookies);
  try {
    const result = await spec.run(ctx, d);
    return respond(200, { kind: "ok", data: result }, ctx.cookies);
  } catch (error) {
    if (error instanceof Refusal || error instanceof EditRefusal) {
      const cookies = error.status === 401 || (op === "ride" && error.status === 403) ? clearCookies(guest) : ctx.cookies;
      return fail(error.status, error.code, cookies, error.extra);
    }
    throw error;
  }
}

export async function POST(request) {
  try {
    return await handle(request);
  } catch {
    console.error("portal-handler");
    return fail(500, "server");
  }
}

export function GET() {
  return fail(405, "method");
}
