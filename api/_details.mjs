import { createHash, randomUUID } from "node:crypto";
import { CONTACT } from "./_rates.mjs";
import { MAIL, TRACKING } from "./_copy.mjs";
import { mailSettings, textOf, htmlOf, whereText } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";
import { rpc } from "./_portal.mjs";
import { wallOf, phoneShown } from "./_edits.mjs";
import { fill, formatDate, formatTime, pickupWhen, placeText } from "./_trip.mjs";
import { carLink } from "./_tracking.mjs";
import { AIRPORT_ZONES, classifyText } from "./_places.mjs";

const SMTP_MS = 8000;
const RUN_MS = 40000;
const AFTER_DATA = ["data", "message"];
const OFF = /^off$/i;

export const riderMails = (mail = mailSettings()) => !mail.off && !mail.bad && !OFF.test(String(process.env.DRIVER_DETAILS_EMAILS || "").trim());

export function meetText(ride, other) {
  const { id, zone } = classifyText(ride.from);
  const airport = AIRPORT_ZONES.includes(zone) ? zone : ride.direction === "from-airport" ? ride.airport : "";
  if (!AIRPORT_ZONES.includes(airport)) return "";
  const known = { from_text: ride.from, from_zone: airport, from_place: id, meet: ride.meet ? "1" : "" };
  return whereText({ field: (name) => known[name] || "", other, ends: null }, "a");
}

export function driverLetter(ride) {
  const D = MAIL.driver;
  const L = MAIL.labels;
  const [date, clock] = wallOf(ride.starts_at);
  const time = formatTime(clock);
  const phone = phoneShown(ride.driver_phone);
  const passenger = ride.passenger && ride.passenger !== ride.rider ? ride.passenger : "";
  const words = { name: ride.driver, phone, time, passenger, when: pickupWhen(date, clock), ref: ride.ref };
  const map = ride.session ? carLink(ride.ref, ride.session) : "";
  const meet = meetText(ride, Boolean(passenger));
  const subject = `${ride.livemode ? "" : MAIL.test}${fill(ride.changed ? D.subjectChanged : D.subject, words)}`;
  const rows = [
    [D.name, ride.driver],
    [L.phone, phone, `tel:${ride.driver_phone}`],
    [L.vehicle, ride.car_line || ride.vehicle],
    [D.plate, ride.plate],
    [L.trip, ride.both ? (ride.leg === 2 ? MAIL.reminder.returnLeg : MAIL.where.outLeg) : ""],
    [L.date, formatDate(date)],
    [L.time, fill(L.clock, { time })],
    [L.from, placeText(ride.from)],
    [L.flight, ride.flight],
    [MAIL.passenger, passenger],
    [L.ref, ride.ref],
  ].filter(([, value]) => value);
  const blocks = [
    { preheader: fill(D.preheader, words) },
    ...(ride.livemode ? [] : [{ notice: MAIL.testNote }]),
    { h1: ride.changed ? D.headingChanged : D.heading },
    { lead: fill(ride.changed ? (passenger ? D.leadChangedOther : D.leadChanged) : passenger ? D.leadOther : D.lead, words) },
    ...(meet ? [{ p: meet }] : []),
    { rows },
    { p: D.call },
    ...(passenger ? [{ p: fill(D.share, words) }] : []),
    ...(map ? [{ p: D.map }, { go: [TRACKING.car, map] }] : []),
    { help: true },
    { footer: true },
  ];
  const id = `driver.${createHash("sha256").update(`${ride.assignment_id} driver ${ride.n}`).digest("hex").slice(0, 32)}`;
  return { kind: "driver", to: [{ name: ride.rider, address: ride.rider_email }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id };
}

async function send(mail, ride) {
  try {
    const letter = driverLetter(ride);
    const [result] = await smtpSend(mail, [{ from: mail.from.address, to: [ride.rider_email], data: buildMessage({ ...letter, from: mail.from }) }], SMTP_MS);
    return result;
  } catch {
    return { ok: false, stage: "letter", code: "" };
  }
}

export async function tellRider(settings, assignment) {
  const mail = mailSettings();
  if (!riderMails(mail)) return { plan: "off" };
  const key = randomUUID();
  const finish = async (state) => {
    const done = { p_assignment: assignment, p_key: key, p_state: state };
    return (await rpc(settings, "details_done", done)).ok || (await rpc(settings, "details_done", done)).ok;
  };
  const taken = await rpc(settings, "details_take", { p_assignment: assignment, p_key: key });
  if (!taken.ok || !taken.body) {
    console.error("driver-details", "take", taken.status);
    await finish("failed");
    return { plan: "error" };
  }
  if (taken.body.ok !== true) return { plan: taken.body.plan, ...(taken.body.at && { at: taken.body.at }) };
  const { ride } = taken.body;
  const result = await send(mail, ride);
  const state = result.ok ? "sent" : AFTER_DATA.includes(result.stage) && typeof result.code !== "number" ? "unsure" : "failed";
  if (result.ok) console.log("mail-sent", ride.ref, ride.changed ? "driver-changed" : "driver");
  else console.error("mail-fail", ride.ref, "driver", result.stage, result.code);
  if (!(await finish(state))) console.error("driver-details", "done", ride.ref, state);
  return { plan: state === "failed" ? "retry" : state, at: new Date().toISOString() };
}

export async function detailsMails(settings) {
  const started = Date.now();
  if (!riderMails()) return { off: true };
  const due = await rpc(settings, "details_due", {});
  if (!due.ok || !Array.isArray(due.body)) {
    console.error("driver-details", "due", due.status);
    return { fault: due.status };
  }
  const counts = {};
  for (const [at, id] of due.body.entries()) {
    if (Date.now() - started > RUN_MS) return { ...counts, left: due.body.length - at };
    const { plan } = await tellRider(settings, id).catch(() => ({ plan: "error" }));
    counts[plan] = (counts[plan] || 0) + 1;
  }
  return counts;
}
