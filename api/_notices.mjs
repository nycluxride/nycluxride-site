import { createHash, randomUUID } from "node:crypto";
import { CONTACT } from "./_rates.mjs";
import { MAIL, TEXTS, TRACKING } from "./_copy.mjs";
import { mailSettings, textOf, htmlOf } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";
import { smsSettings, gsmText, textRider, textStatus } from "./_sms.mjs";
import { meetText } from "./_details.mjs";
import { rpc } from "./_portal.mjs";
import { wallOf, phoneShown } from "./_edits.mjs";
import { fill, formatTime, placeText } from "./_trip.mjs";
import { carLink } from "./_tracking.mjs";
import { classifyText, localById, terminalOf, privateTerminal } from "./_places.mjs";
import { googleUp, locateSpot } from "./_google.mjs";

const SMTP_MS = 8000;
const SENDS_MS = 40000;
const SPOTS_MS = 20000;
const REPORTS_MS = 15000;
const REPORTS_AT_ONCE = 5;
const EARLY_MS = 120000;
const NAME_CHARS = 40;
const AFTER_DATA = ["data", "message"];
const OFF = /^off$/i;
const US_PHONE = /^\+1(?!242|246|264|268|284|345|441|473|649|658|664|721|758|767|784|809|829|849|868|869|876)[2-9]\d{2}[2-9]\d{6}$/;
const AIRPORTS = ["jfk", "lga", "ewr", "teb", "hpn", "isp", "swf", "frg"];
const WHOLE = /\b\d{5}\b|,\s*(?:NY|NJ|CT|PA|MA)\b/;
const NEAR_M = { ROOFTOP: 300, RANGE_INTERPOLATED: 300, GEOMETRIC_CENTER: 800 };
const EDGE_M = 100;
const LARGE_M = 1200;
const FIELD_M = 2500;
const PIERS = [
  [/\bmanhattan cruise\b|\bpiers? (?:88|90|92)\b|\b711 (?:12th|twelfth) ave/i, 40.7677, -73.9975, 600],
  [/\bbrooklyn cruise\b|\b72 bowne st/i, 40.6826, -74.0127, 500],
  [/\bcape liberty\b|\b(?:4|14) port terminal bl/i, 40.665, -74.0725, 700],
];
const TEXT_ENDS = { delivered: ["delivered", null], undelivered: ["failed", "not-delivered"], failed: ["failed", "not-delivered"] };

export const stepMails = (mail = mailSettings()) => !mail.off && !mail.bad && !OFF.test(String(process.env.STEP_EMAILS || "").trim());

export function riderTexts() {
  const sms = smsSettings();
  return process.env.RIDER_TEXTS === "on" && !sms.off && !sms.bad ? sms : null;
}

const checkMode = () => String(process.env.ARRIVE_CHECK || "").trim().toLowerCase();
export const arriveAsk = (fix, sure) => (checkMode() === "off" ? null : { fix: fix || null, ...(sure && { sure: true }), ...(checkMode() === "hold" && { hold: true }) });

export function airportOf(text) {
  const { id, zone } = classifyText(text);
  const row = localById(id);
  const code = [zone, row && (row.parent || row.id)].find((name) => AIRPORTS.includes(name)) || "";
  if (!code) return zone === "airport-other" ? "other" : "";
  const [head] = String(text).split(",");
  const known = classifyText(head);
  return localById(known.id) || terminalOf(head) ? code : "";
}

function portOf(ride) {
  const code = airportOf(ride.from);
  return code || ((privateTerminal(ride.from) || !classifyText(ride.from).id) && ride.direction === "from-airport" && AIRPORTS.includes(ride.airport) ? ride.airport : "");
}

const otherOf = (ride) => (ride.passenger && ride.passenger !== ride.rider ? ride.passenger : "");

function e164(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 10 ? `+1${digits}` : digits ? `+${digits}` : "";
}

function airportMeet(ride, code, other) {
  const S = MAIL.step.airport;
  const { id } = classifyText(ride.from);
  if (code === "teb" || (localById(id) || {}).kind === "fbo" || privateTerminal(ride.from)) return meetText(ride, other);
  if (ride.meet) return other ? S.insideOther : S.inside;
  return [other ? S.bagsOther : S.bags, ["lga", "ewr"].includes(code) ? MAIL.where.signs : ""].filter(Boolean).join(" ");
}

export function stepLetter(ride, n, now = Date.now()) {
  const D = MAIL.driver;
  const L = MAIL.labels;
  const T = MAIL.step;
  const there = ride.step === "arrived";
  const port = portOf(ride);
  const S = there && port ? T.airport : T[ride.step];
  const other = otherOf(ride);
  const phone = phoneShown(ride.driver_phone);
  const clock = (at) => formatTime(wallOf(at)[1]);
  const at = there ? ride.arrived_at || new Date(now).toISOString() : "";
  const starts = Date.parse(ride.starts_at);
  const words = { name: ride.driver, phone, time: clock(ride.starts_at), at: at && clock(at), passenger: other, ref: ride.ref, airport: T.airports[port] || "" };
  const map = ride.session ? carLink(ride.ref, ride.session) : "";
  const meet = there && port ? airportMeet(ride, port, Boolean(other)) : port || !classifyText(ride.from).id ? meetText(ride, Boolean(other)) : "";
  const after = there ? (starts - Date.parse(at) >= EARLY_MS ? (other ? T.earlyOther : T.early) : "") : starts > now ? T.pickup : "";
  const subject = `${ride.livemode ? "" : MAIL.test}${fill(other ? S.subjectOther : S.subject, words)}`;
  const blocks = [
    { preheader: fill(there ? T.preheaderThere : T.preheader, words) },
    ...(ride.livemode ? [] : [{ notice: MAIL.testNote }]),
    { h1: fill(other ? S.headingOther : S.heading, words) },
    { lead: fill(`${other ? S.leadOther : S.lead}${after}`, words) },
    ...(map ? [{ go: [TRACKING.car, map] }] : []),
    ...(map && !there ? [{ p: T.soon }] : []),
    ...(meet ? [{ p: meet }] : []),
    { rows: [
      [T.arrivedAt, words.at],
      [T.pickupAt, words.time],
      [D.name, ride.driver],
      [L.phone, phone, `tel:${ride.driver_phone}`],
      [L.vehicle, ride.car_line || ride.vehicle],
      [D.plate, ride.plate],
      [L.trip, ride.both ? (ride.leg === 2 ? MAIL.reminder.returnLeg : MAIL.where.outLeg) : ""],
      [L.from, placeText(ride.from)],
      [MAIL.passenger, other],
      [L.ref, ride.ref],
    ].filter(([, value]) => value) },
    { p: D.call },
    ...(other ? [{ p: fill(D.share, words) }] : []),
    { help: true },
    { footer: true },
  ];
  const id = `step.${createHash("sha256").update(`${ride.assignment_id} ${ride.tap} ${n}`).digest("hex").slice(0, 32)}`;
  return { kind: "step", to: [{ name: ride.rider, address: ride.rider_email }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id };
}

export function stepText(ride, to) {
  const other = to === "rider" ? gsmText(otherOf(ride)).slice(0, NAME_CHARS).trim() : "";
  const map = ride.session ? carLink(ride.ref, ride.session) : "";
  const port = ride.step === "arrived" ? portOf(ride) : "";
  return [`${ride.livemode ? "" : MAIL.test}${fill(TEXTS[port ? "airport" : ride.step][other ? "other" : "self"], { passenger: other, airport: MAIL.step.airports[port] || "" })}`, map ? `${TRACKING.car}: ${map}` : "", TEXTS.stop].filter(Boolean).join("\n");
}

async function sendMail(ride, letter) {
  const mail = mailSettings();
  try {
    const made = stepLetter(ride, letter.n);
    const [result] = await smtpSend(mail, [{ from: mail.from.address, to: [ride.rider_email], data: buildMessage({ ...made, from: mail.from }) }], SMTP_MS);
    if (result.ok) return { state: "sent" };
    return AFTER_DATA.includes(result.stage) && typeof result.code !== "number" ? { state: "unsure", why: "no-answer" } : { state: "failed", why: "refused" };
  } catch {
    return { state: "failed", why: "letter" };
  }
}

async function sendRiderText(ride, letter) {
  const phone = e164(letter.to === "passenger" ? ride.passenger_phone : ride.rider_phone);
  if (!US_PHONE.test(phone)) return { state: "skipped", why: "abroad" };
  const sent = await textRider(riderTexts(), phone, stepText(ride, letter.to), ride.ref);
  return sent.state === "sent" ? { state: "sent", sid: sent.sid } : { state: sent.state, why: sent.why };
}

export async function tellStep(settings, assignment) {
  const key = randomUUID();
  const done = async (id, { state, why = null, sid = null }) => {
    const args = { p_id: id, p_key: key, p_state: state, p_why: why, p_provider: sid };
    const first = await rpc(settings, "notices_done", args);
    return first.ok ? first : rpc(settings, "notices_done", args);
  };
  const taken = await rpc(settings, "notices_take", { p_assignment: assignment, p_key: key, p_email: stepMails(), p_text: Boolean(riderTexts()) });
  if (!taken.ok || !taken.body) {
    console.error("step-notice", "take", taken.status);
    await done(null, { state: "failed", why: "refused" });
    return null;
  }
  const { letters, ride } = taken.body;
  let { told } = taken.body;
  await Promise.all(letters.map(async (letter) => {
    const result = await (letter.channel === "email" ? sendMail(ride, letter) : sendRiderText(ride, letter));
    console[result.state === "sent" || result.state === "skipped" ? "log" : "error"]("step-notice", ride.ref, ride.step, letter.channel, letter.to, result.state, result.why || "");
    const saved = await done(letter.id, result);
    if (saved.ok) told = saved.body;
    else console.error("step-notice", "done", ride.ref, saved.status);
  }));
  return told || {};
}

function reachOf({ granularity, types = [], size = 0 }, airport) {
  if (airport) return FIELD_M;
  const near = types.includes("route") ? 0 : NEAR_M[granularity] || 0;
  if (!near || !size) return near;
  const reach = Math.round(size + EDGE_M);
  return reach > LARGE_M ? 0 : Math.max(NEAR_M.ROOFTOP, reach);
}

export async function spotOf({ text, place }) {
  const none = { p_airport: null, p_lat: null, p_lng: null, p_radius: null };
  const airport = airportOf(text);
  if (AIRPORTS.includes(airport)) return { ...none, p_airport: airport };
  const pier = PIERS.find(([name]) => name.test(text));
  if (pier) return { ...none, p_lat: pier[1], p_lng: pier[2], p_radius: pier[3] };
  if (!googleUp()) return null;
  if (!place && !WHOLE.test(text)) return none;
  const found = await locateSpot(place, text);
  if (!found.ok) return none;
  const reach = reachOf(found, airport === "other");
  return reach ? { ...none, p_lat: found.location.lat, p_lng: found.location.lng, p_radius: reach } : none;
}

export async function placePickups(settings, guest = null) {
  const started = Date.now();
  const due = await rpc(settings, "spots_due", { p_guest: guest });
  if (!due.ok || !Array.isArray(due.body)) {
    console.error("ride-spots", "due", due.status);
    return 0;
  }
  let saved = 0;
  for (const item of due.body) {
    if (Date.now() - started > SPOTS_MS) break;
    const spot = await spotOf(item);
    if (spot && (await rpc(settings, "spot_save", { p_booking: item.booking, p_text: item.text, ...spot })).ok) saved += 1;
  }
  return saved;
}

export async function stepNotices(settings) {
  const started = Date.now();
  const texts = riderTexts();
  const counts = {};
  const due = await rpc(settings, "notices_due", { p_text: Boolean(texts) });
  if (!due.ok || !Array.isArray(due.body)) {
    console.error("step-notice", "due", due.status);
    return { fault: due.status };
  }
  for (const id of due.body) {
    if (Date.now() - started > SENDS_MS) break;
    const told = await tellStep(settings, id).catch(() => null);
    counts[told ? "told" : "error"] = (counts[told ? "told" : "error"] || 0) + 1;
  }
  const spots = await placePickups(settings);
  if (spots) counts.spots = spots;
  const far = await rpc(settings, "far_ends", {});
  if (far.ok && far.body) counts.far = far.body;
  return counts;
}

export async function stepTexts(settings) {
  const texts = riderTexts();
  if (!texts) return {};
  const started = Date.now();
  const open = await rpc(settings, "texts_open", {});
  if (!open.ok || !Array.isArray(open.body)) return { fault: open.status };
  const list = [...open.body];
  let reports = 0;
  while (list.length && Date.now() - started < REPORTS_MS) {
    await Promise.all(list.splice(0, REPORTS_AT_ONCE).map(async ({ id, sid }) => {
      const end = TEXT_ENDS[await textStatus(texts, sid)];
      if (end && (await rpc(settings, "text_state", { p_id: id, p_state: end[0], p_why: end[1] })).ok) reports += 1;
    }));
  }
  return reports ? { reports } : {};
}
