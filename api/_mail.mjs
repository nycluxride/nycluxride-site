import { createHash, randomBytes } from "node:crypto";
import { CONTACT, SITE_ORIGIN, CHILD_SEATS, BAG_SIZES, CANCEL_TIERS } from "./_rates.mjs";
import { MAIL, CALENDAR, LABELS, POLICY, SEATS, TRACKING } from "./_copy.mjs";
import { receipt, shownLines, readSettings, formatDate, formatTime, money, vehicleLabel, vehicleName, knownVehicle, sprinterNote, fill, validDate, nycToUtc, seatText, dogText, dogParts, bagText, bookingData, placeText, pickupWhen, pickupDay, shortPlace, routeSummary, ownerSubject, subjectParts, sessionNote, pickupAt, returnEnds, returnRide } from "./_trip.mjs";
import { instanceBudget } from "./_http.mjs";
import { retrieveSession, updateMetadata } from "./_stripe.mjs";
import { buildMessage, smtpSend, addressOk } from "./_smtp.mjs";
import { smsSettings, sendText, fitText } from "./_sms.mjs";
import { calendarSettings, addEvents, updateEvents } from "./_calendar.mjs";
import { localById, privateTerminal } from "./_places.mjs";
import { trackLink, carLink } from "./_tracking.mjs";

const POLICIES_URL = `${SITE_ORIGIN}/rates#policies`;
export const REVIEW_URL = "https://search.google.com/local/writereview?placeid=ChIJd2fKeAwPQKYRUi7uSFuSzNY";
export const BOOK_URL = `${SITE_ORIGIN}/book`;
export const LATER = {
  rideBack: "Book your ride back to the airport",
  review: {
    subject: "How was your ride with NYC LUX RIDE?",
    preheader: "A short Google review helps other riders find us.",
    heading: "Thank you for choosing NYC LUX RIDE",
    lead: "We hope your ride on {day} went well.",
    ask: "If you have a minute, please share how it went in a Google review. It helps other riders find us.",
    leave: "Leave a Google review",
  },
};
const BOOK_CLASS = /^(suv|premium|vip|first|sedan|electric|sprinter)$/;
const SPRINTER_ID = /^sprinter-[a-z0-9-]{1,40}$/;
const DEFAULTS = { host: "smtp.gmail.com", port: "465", from: "NYC LUX RIDE <info@nycluxride.com>", owners: "info@nycluxride.com,nycluxride@gmail.com" };
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const INTENT = /^pi_[A-Za-z0-9]{6,200}$/;
const AIRPORT_ZONE = /^(jfk|lga|ewr|teb|hpn|airport-other)$/;
const AIRPORT_PLACE = /^(jfk|lga|ewr|teb|hpn)(-|$)/;
const KINDS = ["customer", "owner"];
const SIGN_AIRPORTS = ["lga", "ewr"];
const LANDING_AIRPORTS = ["jfk", "lga", "ewr"];
const NIGHT_BEFORE = "05:00";
const DATA_STAGES = ["data", "message"];
const SMTP_MS = 8000;
const STRIPE_MS = 5000;
const STALE_MS = 120000;
const CALENDAR_WAIT_MS = 60000;
const SETTLE_MS = 2000;
const MAX_TRIES = 5;
const RUNS_PER_WINDOW = 300;
const REQUEST_CONTEXT = Symbol.for("@vercel/request-context");
const ZONE = "America/New_York";
const EVENT_MINUTES = 60;
const REMINDERS = [1440, 120];
const REFUND_DAY = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "short", day: "numeric", year: "numeric" });
const literal = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NOTE_LINE = new RegExp(`^(?:${[CALENDAR.refunded, CALENDAR.partlyRefunded].map((copy) => literal(copy.slice(0, copy.indexOf("{")))).join("|")})[^\\n]*(?:\\n|$)`);
const PREFIXES = new RegExp(`^(?:${literal(MAIL.test)}|${literal(CALENDAR.cancelled)})*`);
const STYLE = {
  body: "margin:0;padding:0;background-color:#ffffff;color:#14181f",
  wrap: "max-width:600px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#14181f;background-color:#ffffff",
  notice: "margin:0 0 16px;padding:12px 16px;border:2px solid #14181f",
  h1: "margin:0 0 16px;font-size:24px;line-height:1.25",
  h2: "margin:28px 0 8px;font-size:18px;line-height:1.3",
  table: "width:100%;border-collapse:collapse",
  th: "width:40%;padding:6px 16px 6px 0;text-align:left;vertical-align:top;font-weight:bold",
  td: "padding:6px 0;text-align:left;vertical-align:top;word-break:break-word;overflow-wrap:anywhere",
  amount: "padding:6px 0;text-align:right;vertical-align:top;white-space:nowrap",
  rule: "border-top:1px solid #14181f",
  p: "margin:12px 0",
  list: "margin:12px 0;padding:0 0 0 24px",
  item: "margin:0 0 10px",
  link: "color:#0b4fa8;text-decoration:underline",
  button: "margin:20px 0;border-spacing:0",
  buttonCell: "padding:0;background-color:#0F1319;border-radius:999px;mso-padding-alt:12px 24px",
  buttonLink: "display:inline-block;padding:12px 24px;font-size:16px;line-height:20px;font-weight:bold;color:#FBF8F2;text-decoration:none",
  preheader: "display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#ffffff",
  band: "margin:0 0 24px;padding:18px 16px;background-color:#0F1319;border-bottom:3px solid #C9A227;color:#FBF8F2;text-align:center;font-size:14px;line-height:1.2;font-weight:bold;letter-spacing:4px",
  lead: "margin:0 0 16px;font-size:18px;line-height:1.4",
  foot: "margin:28px 0 12px;padding:16px 0 0;border-top:1px solid #E6DFD2",
};

const text = (value) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const has = (object, key) => typeof key === "string" && Object.prototype.hasOwnProperty.call(object, key);
const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const metadataOf = (object) => bookingData(object && object.metadata);
const intentOf = (session) => {
  const id = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent && session.payment_intent.id;
  return INTENT.test(id || "") ? id : "";
};
const refOf = (session) => (session ? text(metadataOf(session).ref) || text(session.client_reference_id) : "");
const read = (store, key) => retrieveSession(store.id, key, STRIPE_MS);
export const switchOn = (value) => text(value) === "on";

function parseFrom(value) {
  const match = /^(.*)<([^<>]*)>$/.exec(value);
  const address = (match ? match[2] : value).trim();
  return addressOk(address) ? { name: match ? match[1].trim().replace(/^"(.*)"$/, "$1").trim() : "", address } : null;
}

export function mailSettings() {
  const user = text(process.env.SMTP_USER);
  const pass = text(process.env.SMTP_PASS);
  if (!user || !pass) return { off: true };
  const host = text(process.env.SMTP_HOST) || DEFAULTS.host;
  const port = Number(text(process.env.SMTP_PORT) || DEFAULTS.port);
  const from = parseFrom(text(process.env.MAIL_FROM) || DEFAULTS.from);
  const seen = new Set();
  const owners = (text(process.env.OWNER_EMAILS) || DEFAULTS.owners).split(/[\s,;]+/).filter((address) => addressOk(address) && !seen.has(address.toLowerCase()) && seen.add(address.toLowerCase()));
  if (!from || !HOST.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return { bad: true };
  return { host, port, user, pass, from, owners, helo: from.address.split("@")[1] };
}

function bookingOf(session) {
  const data = metadataOf(session);
  const who = session.customer_details || {};
  const field = (name) => text(data[name]);
  const tax = session.total_details && Number.isInteger(session.total_details.amount_tax) ? session.total_details.amount_tax : undefined;
  const hourly = field("service") === "hourly";
  return {
    field,
    data,
    hourly,
    back: !hourly && validDate(field("return_date")) && TIME.test(field("return_time")),
    other: field("rider") === "other",
    ref: refOf(session),
    test: /^cs_test_/.test(text(session.id)) || session.livemode === false,
    email: [text(who.email), field("email")].find(addressOk) || "",
    name: field("name") || text(who.name),
    phone: field("phone") || text(who.phone),
    total: Number.isInteger(session.amount_total) ? session.amount_total : null,
    intent: intentOf(session),
    receipt: receipt(data, readSettings(process.env), tax, session.created),
    busy: sessionNote(session, field("class"), pickupAt(data)),
    ends: hourly ? null : returnEnds(data),
  };
}

function eventOf(b) {
  const f = b.field;
  return b.hourly && f("event") === "1" && knownVehicle(f("vehicle")) && f("class") === "sprinter";
}

function vehicleOf(b, event) {
  const f = b.field;
  return b.hourly && knownVehicle(f("vehicle")) ? vehicleLabel(f("vehicle"), event) : vehicleName(f("class"), f("vehicle"));
}

function seatsOf(b) {
  const f = b.field;
  return seatText({ seats: Object.fromEntries(CHILD_SEATS.map((k) => [k, f(`${k}_seats`)])) }) || f("child_seats");
}

function dogsOf(b) {
  return dogText({ dogs: Object.fromEntries(dogParts(b.field("dogs")).map((part) => [part.size, String(part.count)])) });
}

function bagsOf(b) {
  return bagText({ bags: Object.fromEntries(BAG_SIZES.map((k) => [k, b.field(`${k}_bags`)])) });
}

function tripRows(b) {
  const L = MAIL.labels;
  const f = b.field;
  const dated = validDate(f("date")) && TIME.test(f("time"));
  const meet = f("meet") === "1";
  const vehicle = vehicleOf(b);
  const rows = [
    [L.ref, b.ref],
    [L.trip, b.hourly ? (/^\d+$/.test(f("hours")) ? fill(L.hourly, { hours: f("hours") }) : "") : b.back ? L.roundTrip : L.oneWay],
    [L.from, placeText(f("from_text"))],
    ...(b.hourly ? [] : [[L.stop1, placeText(f("stop1_text"))], [L.stop2, placeText(f("stop2_text"))], [L.to, placeText(f("to_text"))]]),
    [L.date, dated ? formatDate(f("date")) : ""],
    [L.time, dated ? fill(L.clock, { time: formatTime(f("time")) }) : ""],
    [L.back, b.back ? fill(placeText(backFrom(b).text) ? L.backFrom : L.clock, { time: `${formatDate(f("return_date"))}, ${formatTime(f("return_time"))}`, place: placeText(backFrom(b).text) }) : ""],
    [L.backTo, b.back && b.ends && b.ends.own ? placeText(b.ends.to.text) : ""],
    [L.backFlight, b.back ? f("return_flight") : ""],
    [L.passengers, f("passengers")],
    [L.bags, bagsOf(b)],
    [L.vehicle, vehicle],
    [L.occasion, eventOf(b) ? LABELS.event : ""],
    [L.flight, f("flight")],
    [L.meet, meet ? L.yes : ""],
    [L.sign, meet ? f("sign_name") : ""],
    [L.seats, seatsOf(b)],
    [L.dogs, dogsOf(b)],
    [L.notes, f("notes")],
  ];
  return rows.filter(([, value]) => value);
}

const backFrom = (b) => (b.ends ? b.ends.from : { text: b.field("to_text"), zone: b.field("to_zone"), place: b.field("to_place") });

function airportOf(spot, zone) {
  const code = (AIRPORT_PLACE.exec(spot) || AIRPORT_ZONE.exec(zone) || [])[1] || "";
  return code === "airport-other" ? "other" : code;
}

export function whereText(b, leg) {
  const W = MAIL.where;
  const D = MAIL.day;
  const f = b.field;
  const back = leg === "b";
  const start = back ? backFrom(b) : { text: f("from_text"), zone: f("from_zone"), place: f("from_place") };
  const spot = start.place;
  const zone = start.zone;
  const airport = airportOf(spot, zone);
  const flight = back ? f("return_flight") : f("flight");
  const o = b.other;
  const fbo = airport === "teb" || (localById(spot) || {}).kind === "fbo" || privateTerminal(start.text);
  const parts = [];
  if (fbo) parts.push(!back && f("meet") === "1" ? (o ? W.lobbySignOther : W.lobbySign) : o ? W.lobbyOther : W.lobby);
  else if (airport && !back && f("meet") === "1") parts.push(o ? W.insideOther : W.inside);
  else if (airport) parts.push(...(LANDING_AIRPORTS.includes(airport) ? [o ? W.curbOther : W.curb] : []), o ? D.bagsOther : D.bags, ...(SIGN_AIRPORTS.includes(airport) ? [W.signs] : []));
  else parts.push(back && placeText(start.text) ? fill(W.returnAddress, { place: placeText(start.text) }) : back || b.hourly ? W.address : D.pickup);
  if (airport && flight) parts.push(D.tracked, ...(b.hourly || !LANDING_AIRPORTS.includes(airport) ? [] : [W.landing]));
  if (b.hourly) parts.push(fill(D.hourly, { who: o ? D.them : D.you }), D.long);
  return parts.join(" ");
}

function flightMissing(b, leg) {
  const start = leg === "b" ? backFrom(b) : { zone: b.field("from_zone"), place: b.field("from_place") };
  return Boolean(airportOf(start.place, start.zone)) && !b.field(leg === "b" ? "return_flight" : "flight");
}

function whereBlocks(b, legs, ask) {
  const found = legs.map((leg) => [leg, whereText(b, leg)]).filter(([, value]) => value);
  const both = found.length > 1;
  const texts = found.map(([leg, value]) => [both ? (leg === "b" ? MAIL.reminder.returnLeg : MAIL.where.outLeg) : "", value]);
  const missing = ask ? legs.filter((leg) => flightMissing(b, leg)) : [];
  if (missing.length) texts.push(["", fill(missing.join("") === "b" ? MAIL.where.askReturn : MAIL.day.askFlight, { ref: b.ref })]);
  return texts.length ? [{ h2: MAIL.where.heading }, { where: texts }] : [];
}

function told(b) {
  return [
    { steps: b.field("short_notice") === "1" ? MAIL.stepsSoon : MAIL.steps },
    ...(b.busy ? [{ p: b.busy }] : []),
    ...whereBlocks(b, b.back ? ["a", "b"] : ["a"], true),
    ...(b.other ? [{ p: fill(MAIL.other, { name: b.field("passenger_name") || MAIL.thePassenger }) }] : []),
    ...(seatsOf(b) ? [{ p: fill(SEATS.mail, { ref: b.ref }) }] : []),
    { p: POLICY.cancel },
    { change: fill(MAIL.change, { ref: b.ref }) },
    { links: [[MAIL.terms, `${SITE_ORIGIN}/terms-of-service`], [MAIL.rates, POLICIES_URL]] },
  ];
}

const tipLine = (label) => (label.startsWith(LABELS.gratuityAmount) ? MAIL.tipLine + label.slice(LABELS.gratuityAmount.length) : label);

function payment(b, summary = true, label = (x) => x) {
  return [{ prices: shownLines(b.receipt.lines).map((line) => [label(line.label), money(line.cents)]), total: b.total === null ? null : [MAIL.paid, money(b.total)] }, ...b.receipt.notes.map((note) => ({ p: note })), ...(summary && b.receipt.summary ? [{ p: b.receipt.summary }] : [])];
}

export function textOf(blocks) {
  const out = [];
  const row = ([label, value]) => `${label}: ${String(value).replace(/\n/g, "\n  ")}`;
  for (const block of blocks) {
    if (block.notice) out.push(block.notice.join(" "), "");
    else if (block.h1) out.push(block.h1, "");
    else if (block.h2) out.push(block.h2);
    else if (block.rows) out.push(...block.rows.map(row), "");
    else if (block.prices) out.push(...[...block.prices, ...(block.total ? [block.total] : [])].map(row), "");
    else if (block.steps) out.push(...block.steps.map(row), "");
    else if (block.where) out.push(...block.where.map(([label, value]) => (label ? row([label, value]) : value)), "");
    else if (block.help) out.push(fill(MAIL.reminder.help, { phone: CONTACT.phone }), "");
    else if (block.p || block.lead) out.push(block.p || block.lead, "");
    else if (block.change) out.push(block.change, `WhatsApp: ${CONTACT.whatsapp}`);
    else if (block.links) out.push(...block.links.map(row), "");
    else if (block.go || block.button) out.push(row(block.go || block.button), "");
    else if (block.list) out.push(...block.list.map(([label, value], i) => `${i + 1}. ${label}\n   ${value}`), "");
    else if (block.footer) out.push(...(out.at(-1) === "" ? [] : [""]), MAIL.brand, CONTACT.phone, SITE_ORIGIN);
  }
  return `${out.join("\n").trim()}\n`;
}

export function htmlOf(title, blocks) {
  const link = (href, label) => `<a href="${esc(href)}" style="${STYLE.link}">${esc(label)}</a>`;
  const whatsapp = (html) => html.replace("WhatsApp", link(CONTACT.whatsapp, "WhatsApp"));
  const cells = (label, value, style = STYLE.td, href = "") => `<tr><th scope="row" style="${STYLE.th}">${esc(label)}</th><td style="${style}">${href ? link(href, value) : esc(value).replace(/\n/g, "<br>")}</td></tr>`;
  const parts = [];
  const pre = blocks.find((block) => block.preheader);
  if (pre) parts.push(`<div style="${STYLE.preheader}">${esc(pre.preheader)}${"&#847;&zwnj;&nbsp;".repeat(90)}</div>`);
  parts.push(`<div style="${STYLE.band}">${esc(MAIL.brand)}</div>`);
  for (const block of blocks) {
    if (block.notice) parts.push(`<p style="${STYLE.notice}"><strong>${esc(block.notice[0])}</strong> ${esc(block.notice[1])}</p>`);
    else if (block.h1) parts.push(`<h1 style="${STYLE.h1}">${esc(block.h1)}</h1>`);
    else if (block.h2) parts.push(`<h2 style="${STYLE.h2}">${esc(block.h2)}</h2>`);
    else if (block.rows) parts.push(`<table style="${STYLE.table}">${block.rows.map(([label, value, href]) => cells(label, value, STYLE.td, href)).join("")}</table>`);
    else if (block.prices) {
      const total = block.total ? `<tr><th scope="row" style="${STYLE.th};${STYLE.rule}">${esc(block.total[0])}</th><td style="${STYLE.amount};${STYLE.rule};font-weight:bold">${esc(block.total[1])}</td></tr>` : "";
      parts.push(`<table style="${STYLE.table}">${block.prices.map(([label, value]) => cells(label, value, STYLE.amount)).join("")}${total}</table>`);
    } else if (block.steps) parts.push(`<ol style="${STYLE.list}">${block.steps.map(([label, value]) => `<li style="${STYLE.item}"><strong>${esc(label)}</strong><br>${whatsapp(esc(value))}</li>`).join("")}</ol>`);
    else if (block.where) parts.push(...block.where.map(([label, value]) => `<p style="${STYLE.p}">${label ? `<strong>${esc(label)}</strong><br>` : ""}${whatsapp(esc(value))}</p>`));
    else if (block.help) parts.push(`<p style="${STYLE.p}">${whatsapp(esc(fill(MAIL.reminder.help, { phone: CONTACT.phone })).replace(esc(CONTACT.phone), link(CONTACT.tel, CONTACT.phone)))}</p>`);
    else if (block.lead) parts.push(`<p style="${STYLE.lead}">${esc(block.lead)}</p>`);
    else if (block.p) parts.push(`<p style="${STYLE.p}">${esc(block.p)}</p>`);
    else if (block.change) parts.push(`<p style="${STYLE.p}">${whatsapp(esc(block.change).replace(CONTACT.email, link(`mailto:${CONTACT.email}`, CONTACT.email)))}</p>`);
    else if (block.links) parts.push(`<ul style="${STYLE.list}">${block.links.map(([label, href]) => `<li style="${STYLE.item}">${link(href, label)}</li>`).join("")}</ul>`);
    else if (block.go) parts.push(`<p style="${STYLE.p}">${link(block.go[1], block.go[0])}</p>`);
    else if (block.button) parts.push(`<table role="presentation" style="${STYLE.button}"><tr><td style="${STYLE.buttonCell}"><a href="${esc(block.button[1])}" style="${STYLE.buttonLink}">${esc(block.button[0])}</a></td></tr></table>`);
    else if (block.list) parts.push(`<ol style="${STYLE.list}">${block.list.map(([label, value]) => `<li style="${STYLE.item}"><strong>${esc(label)}</strong><br>${esc(value)}</li>`).join("")}</ol>`);
    else if (block.footer) parts.push(`<p style="${STYLE.foot}">${esc(MAIL.brand)}<br>${link(CONTACT.tel, CONTACT.phone)}<br>${link(SITE_ORIGIN, SITE_ORIGIN.replace("https://", ""))}</p>`);
  }
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n</head>\n<body style="${STYLE.body}">\n<div style="${STYLE.wrap}">\n${parts.join("\n")}\n</div>\n</body>\n</html>\n`;
}

function trackingBlocks(b, session) {
  const id = text(session.id);
  const [car, tracking] = [carLink(b.ref, id), trackLink(b.ref, id)];
  return car && tracking ? [{ p: TRACKING.mail }, { links: [[TRACKING.car, car], [TRACKING.mailLink, tracking]] }] : [];
}

export function bookingLetters(session, settings, now = Date.now()) {
  const b = bookingOf(session);
  const f = b.field;
  const L = MAIL.labels;
  const [lastDate, lastTime] = b.back ? [f("return_date"), f("return_time")] : [f("date"), f("time")];
  const ahead = !validDate(lastDate) || !TIME.test(lastTime) || nycToUtc(lastDate, lastTime).getTime() > now;
  const notice = b.test ? [{ notice: MAIL.testNote }] : [];
  const prefix = b.test ? MAIL.test : "";
  const pickup = pickupWhen(f("date"), f("time"));
  const trip = tripRows(b);
  const id = (kind) => `${kind}.${createHash("sha256").update(`${session.id} ${kind}`).digest("hex").slice(0, 32)}`;
  const letters = [];
  if (b.email) {
    const data = metadataOf(session);
    const { from, to } = subjectParts(data);
    const subject = `${prefix}${fill(MAIL.subject, { details: [pickup, routeSummary(data, from, to), fill(MAIL.subjectRef, { ref: b.ref })].filter(Boolean).join(", ") })}`;
    const day = pickupDay(f("date"), f("time"));
    const lead = day && from ? fill(MAIL.lead, { when: day, from, ref: b.ref }) : fill(MAIL.leadRef, { ref: b.ref });
    const nights = [overnight(f("date"), f("time")), b.back ? overnight(f("return_date"), f("return_time"), MAIL.changed.overnightReturn) : ""].filter(Boolean);
    const free = f("event") !== "1" && validDate(f("date")) && TIME.test(f("time")) && nycToUtc(f("date"), f("time")).getTime() - now > CANCEL_TIERS[0].hours * 3600000;
    const again = switchOn(process.env.RIDE_BACK_LINK) ? rideBackLink(session) : "";
    const preheader = [b.total === null ? "" : fill(MAIL.preheaderPaid, { total: money(b.total) }), free ? POLICY.cancelShort : ""].filter(Boolean).join(" ") || lead;
    const blocks = [{ preheader }, ...notice, { h1: MAIL.heading }, { lead }, ...nights.map((night) => ({ p: night })), { h2: MAIL.trip }, { rows: trip }, ...trackingBlocks(b, session), ...(!b.busy && sprinterNote(f("class"), f("vehicle")) ? [{ p: sprinterNote(f("class"), f("vehicle")) }] : []), { h2: MAIL.payment }, ...payment(b, false, tipLine), { p: MAIL.tip }, ...(ahead ? [{ h2: MAIL.next }, ...told(b)] : []), ...(again ? [{ go: [LATER.rideBack, again] }] : []), { footer: true }];
    letters.push({ kind: "customer", to: [{ name: b.name, address: b.email }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id: id("customer") });
  }
  if (settings.owners.length) {
    const subject = `${prefix}${f("short_notice") === "1" ? MAIL.ownerSoon : ""}${ownerSubject(metadataOf(session), b.ref)}`;
    const customer = [[L.name, b.name], [L.email, b.email], [L.phone, b.phone], [L.reach, has(L.reaches, f("reach")) ? L.reaches[f("reach")] : ""]].filter(([, value]) => value);
    const passenger = b.other ? [[L.name, f("passenger_name")], [L.phone, f("passenger_phone")]].filter(([, value]) => value) : [];
    const stripe = b.intent ? [{ links: [[MAIL.stripe, `https://dashboard.stripe.com/${b.test ? "test/" : ""}payments/${b.intent}`]] }] : [];
    const blocks = [
      ...notice,
      { h1: fill(MAIL.ownerHeading, { ref: b.ref }) },
      ...(b.email ? [] : [{ p: MAIL.noCustomer }]),
      { h2: MAIL.customer },
      { rows: customer },
      ...(passenger.length ? [{ h2: MAIL.passenger }, { rows: passenger }] : []),
      { h2: MAIL.ownerTrip },
      { rows: trip },
      { h2: MAIL.ownerPayment },
      ...payment(b),
      ...stripe,
      ...(b.email && ahead ? [{ h2: MAIL.ownerNext }, ...told(b)] : []),
    ];
    letters.push({ kind: "owner", to: settings.owners.map((address) => ({ name: "", address })), replyTo: b.email ? { name: b.name, address: b.email } : null, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id: id("owner") });
  }
  return letters;
}

function airportName(spot, words) {
  const place = localById(spot);
  const top = place && place.kind === "terminal" ? localById(place.parent) : place;
  return top ? top.label : placeText(words);
}

export function rideBackLink(session) {
  const b = bookingOf(session);
  const f = b.field;
  if (b.hourly || b.back || !airportOf(f("from_place"), f("from_zone")) || airportOf(f("to_place"), f("to_zone"))) return "";
  const pickup = placeText(f("to_text"));
  const dropoff = airportName(f("from_place"), f("from_text"));
  if (!pickup || !dropoff) return "";
  const people = /^\d{1,2}(?!\d)/.exec(f("passengers"));
  const params = [
    ["pickup", pickup],
    ["dropoff", dropoff],
    ...(people && Number(people[0]) > 0 ? [["passengers", people[0]]] : []),
    ...(BOOK_CLASS.test(f("class")) ? [["class", f("class")]] : []),
    ...(f("class") === "sprinter" && SPRINTER_ID.test(f("vehicle")) ? [["sprinter", f("vehicle")]] : []),
    ["trip-type", "one"],
  ];
  return `${BOOK_URL}?${params.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&")}`;
}

export function reviewLetter(session, day) {
  const b = bookingOf(session);
  const R = LATER.review;
  const when = validDate(day) ? formatDate(day).split(", ").slice(0, 2).join(", ") : "";
  const blocks = [
    { preheader: R.preheader },
    { h1: R.heading },
    ...(when ? [{ p: fill(R.lead, { day: when }) }] : []),
    { p: R.ask },
    { links: [[R.leave, REVIEW_URL]] },
    { help: true },
    { footer: true },
  ];
  const id = `review.${createHash("sha256").update(`${session.id} review`).digest("hex").slice(0, 32)}`;
  return { kind: "review", to: [{ name: b.name, address: b.email }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject: R.subject, text: textOf(blocks), html: htmlOf(R.subject, blocks), id };
}

export function overnight(date, time, line = MAIL.reminder.overnight) {
  if (!validDate(date) || !TIME.test(time) || time >= NIGHT_BEFORE) return "";
  const eve = formatDate(new Date(nycToUtc(date, "00:00").getTime() - 43200000).toISOString().slice(0, 10)).split(", ").slice(0, 2).join(", ");
  return fill(line, { time: formatTime(time), eve });
}

function reminderRows(b, legs) {
  const L = MAIL.labels;
  const f = b.field;
  const back = legs[0] === "b";
  const both = legs.length > 1;
  const [date, time, from, to, flight] = back ? [f("return_date"), f("return_time"), backFrom(b).text, b.ends ? b.ends.to.text : f("from_text"), f("return_flight")] : [f("date"), f("time"), f("from_text"), f("to_text"), f("flight")];
  const rows = [
    [L.ref, b.ref],
    [L.trip, b.hourly ? (/^\d+$/.test(f("hours")) ? fill(L.hourly, { hours: f("hours") }) : "") : back ? MAIL.reminder.returnLeg : ""],
    [L.date, formatDate(date)],
    [L.time, fill(L.clock, { time: formatTime(time) })],
    [L.from, placeText(from)],
    ...(b.hourly ? [] : [...(back ? [] : [[L.stop1, placeText(f("stop1_text"))], [L.stop2, placeText(f("stop2_text"))]]), [L.to, placeText(to)]]),
    [L.back, both ? fill(L.clock, { time: `${formatDate(f("return_date"))}, ${formatTime(f("return_time"))}` }) : ""],
    [L.flight, flight],
    [L.backFlight, both ? f("return_flight") : ""],
    [L.sign, !back && f("meet") === "1" ? f("sign_name") : ""],
    [L.vehicle, vehicleOf(b)],
    [L.passengers, f("passengers")],
    [L.bags, bagsOf(b)],
    [MAIL.passenger, b.other ? f("passenger_name") : ""],
  ];
  return rows.filter(([, value]) => value);
}

export function reminderLetter(session, legs, car = false) {
  const b = bookingOf(session);
  const f = b.field;
  const R = MAIL.reminder;
  const [date, time] = legs[0] === "b" ? [f("return_date"), f("return_time")] : [f("date"), f("time")];
  const night = overnight(date, time);
  const subject = `${b.test ? MAIL.test : ""}${fill(night ? R.subjectNight : R.subject, { when: pickupWhen(date, time), ref: b.ref })}`;
  const { from, to } = subjectParts(metadataOf(session));
  const start = legs[0] === "b" ? (b.ends && b.ends.own ? shortPlace(b.ends.from.text, b.ends.from.zone) : to) : from;
  const blocks = [
    ...(start && TIME.test(time) ? [{ preheader: fill(night ? R.preheaderNight : R.preheader, { time: formatTime(time), from: start }) }] : []),
    ...(b.test ? [{ notice: MAIL.testNote }] : []),
    { h1: night ? R.headingNight : R.heading },
    ...(night ? [{ p: night }] : []),
    ...whereBlocks(b, legs, false),
    ...(b.other ? [{ p: fill(R.other, { name: f("passenger_name") || MAIL.thePassenger }) }] : []),
    { p: R.driver },
    { h2: MAIL.trip },
    { rows: reminderRows(b, legs) },
    ...(car ? trackingBlocks(b, session) : []),
    { help: true },
    { change: fill(MAIL.change, { ref: b.ref }) },
    { links: [[MAIL.rates, POLICIES_URL]] },
    { footer: true },
  ];
  const moved = f("edited") === "1" ? ` ${date}` : "";
  const id = `reminder.${createHash("sha256").update(`${session.id} reminder ${legs.join("")}${moved}`).digest("hex").slice(0, 32)}`;
  return { kind: "reminder", to: [{ name: b.name, address: b.email }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id };
}

export function changeLetter(session, legs, id, removed = null) {
  const b = bookingOf(session);
  const f = b.field;
  const C = MAIL.changed;
  const [date, time] = legs[0] === "b" ? [f("return_date"), f("return_time")] : [f("date"), f("time")];
  const subject = `${b.test ? MAIL.test : ""}${legs.length ? fill(C.subject, { when: pickupWhen(date, time), ref: b.ref }) : fill(C.removedSubject, { ref: b.ref })}`;
  const nights = [...new Set(legs.map((leg) => (leg === "b" ? overnight(f("return_date"), f("return_time"), legs.length > 1 ? C.overnightReturn : undefined) : overnight(f("date"), f("time")))).filter(Boolean))];
  const blocks = [
    { preheader: fill(C.preheader, { ref: b.ref }) },
    ...(b.test ? [{ notice: MAIL.testNote }] : []),
    { h1: C.heading },
    { p: fill(C.lead, { ref: b.ref }) },
    ...nights.map((night) => ({ p: night })),
    ...(removed ? [{ p: fill(C.removed, { when: pickupWhen(...removed) }) }] : []),
    ...(legs.length ? [
      ...whereBlocks(b, legs, false),
      ...(b.other ? [{ p: fill(MAIL.reminder.other, { name: f("passenger_name") || MAIL.thePassenger }) }] : []),
      { h2: MAIL.trip },
      { rows: [...reminderRows(b, legs), [MAIL.labels.seats, seatsOf(b)], [MAIL.labels.dogs, dogsOf(b)]].filter(([, value]) => value) },
    ] : []),
    { p: fill(C.help, { phone: CONTACT.phone }) },
    { footer: true },
  ];
  return { kind: "changed", to: [{ name: b.name, address: b.email }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id };
}

export function moveChanges(session, n) {
  const events = bookingEvents(session);
  const keep = (current) => {
    const note = NOTE_LINE.exec(typeof current.description === "string" ? current.description : "");
    return note ? note[0] : "";
  };
  const changes = events.map((event) => ({
    id: event.id, n, event,
    edit: (current) => ({ summary: event.summary, location: event.location || "", description: `${keep(current)}${event.description}`, start: event.start, end: event.end }),
  }));
  if (events.length === 1) {
    const cancelled = (summary) => {
      const lead = PREFIXES.exec(summary)[0];
      return `${lead.includes(MAIL.test) ? MAIL.test : ""}${CALENDAR.cancelled}${summary.slice(lead.length)}`;
    };
    changes.push({ id: events[0].id.replace(/^(nlr[0-9a-v]*)a([0-9a-f]{16})$/, "$1b$2"), n, event: null, edit: (current) => ({ summary: cancelled(typeof current.summary === "string" ? current.summary : "") }) });
  }
  return changes;
}

export async function mailLetter(letter, ref) {
  const settings = mailSettings();
  if (settings.off || settings.bad) {
    console.error("mail-letter", letter.kind, settings.off ? "off" : "config");
    return "off";
  }
  if (!letter.to.length || !letter.to.every((box) => addressOk(box.address))) return "failed";
  try {
    const { sent } = await deliver(settings, [letter], ref);
    return sent.length ? "sent" : "failed";
  } catch {
    console.error("mail-fail", ref, letter.kind);
    return "failed";
  }
}

export function bookingText(session) {
  const b = bookingOf(session);
  const f = b.field;
  const L = MAIL.labels;
  const seats = seatsOf(b);
  const dogs = dogsOf(b);
  const bags = BAG_SIZES.filter((k) => Number(f(`${k}_bags`)) > 0).map((k) => `${f(`${k}_bags`)} ${k}`).join(", ");
  return fitText((clipPlace, clipName) => [
    `${b.test ? MAIL.test : ""}${MAIL.textHeading}`,
    [clipName(b.name), b.phone].filter(Boolean).join(", "),
    pickupWhen(f("date"), f("time")),
    routeSummary(metadataOf(session), clipPlace(shortPlace(f("from_text"), f("from_zone"))), clipPlace(shortPlace(f("to_text"), f("to_zone"))), clipPlace),
    vehicleOf(b, eventOf(b)),
    bags ? `${L.bags}: ${bags}` : "",
    seats ? `${L.seats}: ${seats}` : "",
    dogs ? `${L.dogs}: ${dogs}` : "",
    b.total === null ? "" : `${MAIL.paid} ${money(b.total)}`,
    `${L.ref} ${b.ref}`,
  ]);
}

function legMinutes(b) {
  const f = b.field;
  const whole = (value) => (/^\d{1,5}$/.test(value) && Number(value) > 0 ? Number(value) : 0);
  if (b.hourly) return [whole(f("hours")) * 60 || EVENT_MINUTES];
  const drive = f("service") === "distance" ? whole(f("minutes")) : 0;
  if (!b.back) return [drive || EVENT_MINUTES];
  if (!drive) return [EVENT_MINUTES, EVENT_MINUTES];
  const second = b.ends && b.ends.own ? returnRide(b.data) : null;
  if (second) {
    const [out, back] = second.states.map((state) => state === "f");
    const left = Math.max(0, drive - second.minutes);
    return [out || !left ? EVENT_MINUTES : left, back || !second.minutes ? EVENT_MINUTES : second.minutes];
  }
  const legs = whole(f("legs")) || 2;
  const rides = f("class") === "vip" ? returnRide(b.data) : null;
  const flat = rides ? (rides.states[1] === "f" ? "return" : rides.states[0] === "f" ? "out" : "") : whole(f("tolls_cents")) > whole(f("tolls_est_cents")) ? (legs === 2 ? "return" : "out") : "";
  if (flat === "return") return [drive, EVENT_MINUTES];
  if (flat === "out") return [EVENT_MINUTES, drive];
  const back = Math.max(1, Math.round(drive / legs));
  return [Math.max(1, drive - back), back];
}

export function bookingEvents(session) {
  const b = bookingOf(session);
  const f = b.field;
  const data = metadataOf(session);
  const L = MAIL.labels;
  const { car, from, to } = subjectParts(data);
  const [reference, ...trip] = tripRows(b);
  const customer = [[MAIL.customer, b.name], [L.phone, b.phone], [L.email, b.email], ...(b.other ? [[MAIL.passenger, f("passenger_name")], [CALENDAR.passengerPhone, f("passenger_phone")]] : [])];
  const rows = [reference, ...customer.filter(([, value]) => value), ...trip, ...(b.total === null ? [] : [[MAIL.paid, money(b.total)]])];
  const description = [...(b.test ? [MAIL.testNote.join(" ")] : []), ...rows.map(([label, value]) => `${label}: ${String(value).replace(/\n/g, "\n  ")}`)].join("\n");
  const tag = createHash("sha256").update(text(session.id)).digest("hex").slice(0, 16);
  const ref = b.ref.toLowerCase().replace(/[^0-9a-v]/g, "");
  const minutes = legMinutes(b);
  const route = b.hourly ? routeSummary(data, from, to) : from && to ? fill(MAIL.route, { from, to }) : from || to;
  const legs = [{ leg: "a", date: f("date"), time: f("time"), place: f("from_text"), route, title: "" }];
  const own = b.ends && b.ends.own ? [shortPlace(b.ends.from.text, b.ends.from.zone), shortPlace(b.ends.to.text, b.ends.to.zone)] : null;
  if (b.back) legs.push({ leg: "b", date: f("return_date"), time: f("return_time"), place: backFrom(b).text, route: own ? (own[0] && own[1] ? fill(MAIL.route, { from: own[0], to: own[1] }) : own[0] || own[1]) : from && to ? fill(MAIL.route, { from: to, to: from }) : "", title: CALENDAR.back });
  return legs.map((leg, i) => {
    const start = nycToUtc(leg.date, leg.time);
    const end = new Date(start.getTime() + minutes[i] * 60000);
    return {
      id: `nlr${ref}${leg.leg}${tag}`,
      summary: `${b.test ? MAIL.test : ""}${leg.title}${[b.ref, car].filter(Boolean).join(" ")}${leg.route ? `: ${leg.route}` : ""}`,
      ...(placeText(leg.place) && { location: placeText(leg.place) }),
      description,
      start: { dateTime: start.toISOString(), timeZone: ZONE },
      end: { dateTime: end.toISOString(), timeZone: ZONE },
      reminders: { useDefault: false, overrides: REMINDERS.map((before) => ({ method: "popup", minutes: before })) },
    };
  });
}

export function refundChanges(session, charge, created, change = 0) {
  const data = metadataOf(session);
  if (!refOf(session) || !validDate(text(data.date)) || !TIME.test(text(data.time))) return [];
  const refunded = charge.amount_refunded;
  const full = (charge.refunded === true || refunded === charge.amount) && refunded > change;
  const date = REFUND_DAY.format(new Date(created * 1000));
  const note = full ? fill(CALENDAR.refunded, { amount: money(refunded), date }) : fill(CALENDAR.partlyRefunded, { amount: money(refunded), total: money(charge.amount), date });
  const cancelled = (summary) => {
    const lead = PREFIXES.exec(summary)[0];
    return `${lead.includes(MAIL.test) ? MAIL.test : ""}${CALENDAR.cancelled}${summary.slice(lead.length)}`;
  };
  const edit = (current) => {
    const summary = typeof current.summary === "string" ? current.summary : "";
    const rest = (typeof current.description === "string" ? current.description : "").replace(NOTE_LINE, "");
    return { summary: full ? cancelled(summary) : summary, description: rest ? `${note}\n${rest}` : note };
  };
  const renames = (current) => full && !PREFIXES.exec(typeof current.summary === "string" ? current.summary : "")[0].includes(CALENDAR.cancelled);
  const events = bookingEvents(session);
  const back = events.length === 1 && session.metadata && session.metadata.edited === "1" ? [{ id: events[0].id.replace(/^(nlr[0-9a-v]*)a([0-9a-f]{16})$/, "$1b$2"), refunded, event: null, edit, renames }] : [];
  return [...events.map((event) => ({ id: event.id, refunded, event, edit, renames })), ...back];
}

const cancelledTitle = (summary) => {
  const lead = PREFIXES.exec(summary)[0];
  return `${lead.includes(MAIL.test) ? MAIL.test : ""}${CALENDAR.cancelled}${summary.slice(lead.length)}`;
};

export function cancelChanges(session, refunded) {
  const summaryOf = (current) => (typeof current.summary === "string" ? current.summary : "");
  const edit = (current) => ({ summary: cancelledTitle(summaryOf(current)) });
  const renames = (current) => !PREFIXES.exec(summaryOf(current))[0].includes(CALENDAR.cancelled);
  const [first] = bookingEvents(session);
  return [first.id, first.id.replace(/^(nlr[0-9a-v]*)a([0-9a-f]{16})$/, "$1b$2")].map((id) => ({ id, refunded, event: null, edit, renames }));
}

export async function refundBooking(session, charge, created, oidc, change = 0) {
  const ref = refOf(session);
  try {
    const changes = refundChanges(session, charge, created, change);
    if (!changes.length) return "skip";
    const calendar = calendarSettings();
    if (calendar.off) return "off";
    if (calendar.bad) {
      console.error("calendar-config", ref);
      return "off";
    }
    const state = await updateEvents(calendar, changes, oidc, ref);
    if (state === "permanent") console.error("calendar-gave-up", ref);
    return state;
  } catch {
    console.error("calendar-fail", ref, "handler");
    return "failed";
  }
}

function attemptOf(metadata) {
  try {
    const attempt = JSON.parse(text(metadata.email_attempt) || "null");
    const at = Date.parse(attempt && attempt.at);
    if (!attempt || !Number.isInteger(attempt.n) || attempt.n < 1 || !Number.isFinite(at)) return null;
    return { n: attempt.n, at, sent: Array.isArray(attempt.sent) ? attempt.sent.filter((kind) => KINDS.includes(kind)) : [], failed: attempt.failed === true, tries: Number.isInteger(attempt.tries) && attempt.tries > 0 ? attempt.tries : 0, texted: text(attempt.texted_at), booked: attempt.booked === 1 };
  } catch {
    return null;
  }
}

async function taken(store, n, key) {
  for (let round = 0; ; round++) {
    const result = await read(store, key);
    if (!result.ok || !result.body) return { transient: result.status };
    const metadata = metadataOf(result.body);
    const attempt = attemptOf(metadata);
    if (text(metadata.emailed_at) || (attempt && attempt.n >= n)) return { lost: true };
    if (round) return { refused: 400 };
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  }
}

async function landed(store, value, key, otherwise) {
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  const result = await read(store, key);
  return result.ok && result.body && metadataOf(result.body).email_attempt === value ? { won: true } : otherwise;
}

async function claim(store, attempt, key) {
  const value = JSON.stringify(attempt);
  let unanswered = false;
  for (let round = 0; ; round++) {
    const result = await updateMetadata(store.object, store.id, { email_attempt: value }, key, `nlr-mail-${store.id}-${attempt.n}`, STRIPE_MS);
    if (result.ok) return metadataOf(result.body).email_attempt === value ? { won: true } : { lost: true };
    const type = result.body && result.body.error && result.body.error.type;
    if (result.status === 400 && type === "idempotency_error") return taken(store, attempt.n, key);
    if ([400, 403, 404].includes(result.status)) return { refused: result.status };
    if (result.status === 409 || round) {
      const answer = result.status === 409 ? { lost: true } : { transient: result.status };
      return unanswered ? landed(store, value, key, answer) : answer;
    }
    unanswered = !result.status;
  }
}

async function mark(store, values, key, idempotency, ref) {
  let result;
  for (let round = 0; round < 2; round++) {
    result = await updateMetadata(store.object, store.id, values, key, idempotency, STRIPE_MS);
    if (result.ok) return;
    if (result.status >= 400 && result.status < 500 && result.status !== 409 && result.status !== 429) break;
  }
  console.error("mail-mark", ref, result.status);
}

async function deliver(settings, letters, ref) {
  const mails = letters.map((letter) => ({ from: settings.from.address, to: letter.to.map((box) => box.address), data: buildMessage({ ...letter, from: settings.from }) }));
  const results = await smtpSend(settings, mails, SMTP_MS);
  letters.forEach((letter, i) => {
    if (!results[i].ok) console.error("mail-fail", ref, letter.kind, results[i].stage, results[i].code);
    else if (results[i].rejected) console.error("mail-rcpt", ref, letter.kind, results[i].rejected);
  });
  const sent = letters.filter((letter, i) => results[i].ok).map((letter) => letter.kind);
  if (sent.length) console.log("mail-sent", ref, sent.join(" "));
  const late = results.filter((result) => !result.ok && DATA_STAGES.includes(result.stage));
  return { sent, reached: late.length > 0, unsure: late.some((result) => typeof result.code !== "number") };
}

function leftOf(metadata) {
  const match = /^(\S+) calendar (\d{1,2}) (\S+)$/.exec(text(metadata.emailed_at));
  const at = match ? Date.parse(match[3]) : NaN;
  return match ? { stamp: match[1], tries: Number(match[2]), at: Number.isFinite(at) ? at : 0 } : null;
}

function eventsFor(session, oidc, ref, untrusted) {
  const calendar = calendarSettings();
  if (calendar.off) return null;
  if (calendar.bad) {
    console.error("calendar-config", ref);
    return null;
  }
  return Promise.resolve()
    .then(() => addEvents(calendar, bookingEvents(session), oidc, ref, untrusted))
    .then((state) => {
      if (state === "permanent") console.error("calendar-gave-up", ref);
      return state;
    })
    .catch(() => {
      console.error("calendar-fail", ref, "handler");
      return "failed";
    });
}

const waitingFor = (stamp, tries, at = Date.now()) => `${stamp} calendar ${tries} ${new Date(at).toISOString()}`;

async function settleEvents(store, state, { stamp, tries, at }, key, ref) {
  const was = `${tries}-${at}`;
  if (state === "done") {
    await mark(store, { emailed_at: stamp }, key, `nlr-cal-${store.id}-done-${was}`, ref);
    return "done";
  }
  const counted = state !== "rejected";
  if (state === "permanent" || (counted && tries + 1 >= MAX_TRIES)) {
    if (state !== "permanent") console.error("calendar-gave-up", ref);
    await mark(store, { emailed_at: stamp }, key, `nlr-cal-${store.id}-gave-up-${was}`, ref);
    return "gave-up";
  }
  const next = counted ? tries + 1 : tries;
  await mark(store, { emailed_at: waitingFor(stamp, next) }, key, `nlr-cal-${store.id}-${next}-${Date.now()}`, ref);
  return "calendar";
}

async function eventsLeft(session, data, key, oidc, ref, untrusted) {
  const left = leftOf(data);
  const calendar = calendarSettings();
  if (left === null || calendar.off || calendar.bad) return "done";
  if (Math.abs(Date.now() - left.at) < CALENDAR_WAIT_MS) return "calendar";
  if (!instanceBudget("stripe-mail", RUNS_PER_WINDOW)) {
    console.error("stripe-budget");
    return "calendar";
  }
  return settleEvents({ object: "checkout/sessions", id: session.id }, await eventsFor(session, oidc, ref, untrusted), left, key, ref);
}

async function textOwner(phone, session, ref) {
  try {
    return await sendText(phone, bookingText(session), ref);
  } catch {
    console.error("sms-fail", ref, "handler");
    return "unknown";
  }
}

export async function mailBooking(session, key, { unmarked = false, oidc = "", untrusted = false } = {}) {
  const ref = refOf(session);
  try {
    if (!session || session.payment_status !== "paid") return "unpaid";
    const data = metadataOf(session);
    if (!ref || !validDate(text(data.date)) || !TIME.test(text(data.time))) return "skip";
    if (text(data.emailed_at)) return await eventsLeft(session, data, key, oidc, ref, untrusted);
    const events = () => eventsFor(session, oidc, ref, untrusted);
    const settings = mailSettings();
    if (settings.off) {
      console.log("mail-off", ref);
      await events();
      return "off";
    }
    if (settings.bad) {
      console.error("mail-config", ref);
      await events();
      return "failed";
    }
    const letters = bookingLetters(session, settings, Date.now());
    if (!letters.length) {
      console.error("mail-none", ref);
      await events();
      return "off";
    }
    if (!instanceBudget("stripe-mail", RUNS_PER_WINDOW)) {
      console.error("stripe-budget");
      return "failed";
    }
    const store = { object: "checkout/sessions", id: session.id };
    const now = Date.now();
    const previous = attemptOf(data);
    if (previous && !previous.failed && Math.abs(now - previous.at) < STALE_MS) return "busy";
    const sent = previous ? previous.sent : [];
    const texted = previous ? previous.texted : "";
    const phone = texted ? {} : smsSettings();
    const texting = !texted && !phone.off && !phone.bad;
    const todo = letters.filter((letter) => !sent.includes(letter.kind));
    const n = (previous ? previous.n : 0) + 1;
    const tries = previous ? previous.tries + (previous.failed ? 0 : 1) : 0;
    const booked = Boolean(previous && previous.booked);
    if (tries >= MAX_TRIES) {
      console.error("mail-gave-up", ref);
      if (!booked) await events();
      return "gave-up";
    }
    const at = new Date(now).toISOString();
    const marker = texted || (texting ? at : "");
    const attempt = { n, at, id: randomBytes(6).toString("hex"), sent, tries, ...(marker && { texted_at: marker }), ...(booked && { booked: 1 }) };
    const result = await claim(store, attempt, key);
    if (result.lost) return "busy";
    if (result.transient !== undefined) {
      console.error("mail-stripe", ref, result.transient);
      return "failed";
    }
    if (result.refused !== undefined) {
      console.error("mail-marker", ref, store.object, result.refused);
      if (!unmarked) {
        console.error("mail-unmarked", ref);
        return "unmarked";
      }
      if (texting) console.error("sms-unmarked", ref);
      const adding = events();
      const { sent: done } = await deliver(settings, todo, ref);
      await adding;
      return done.length === todo.length ? "sent" : done.length ? "partial" : "failed";
    }
    if (phone.off) console.log("sms-off", ref);
    if (phone.bad) console.error("sms-config", ref);
    if (texted && !previous.failed) console.error("sms-inherited", ref);
    let textState = "";
    let eventState = "";
    const texts = texting ? textOwner(phone, session, ref).then((state) => (textState = state)) : null;
    const adding = booked ? null : events();
    const added = adding ? adding.then((state) => (eventState = state)) : null;
    const { sent: done, reached } = await deliver(settings, todo, ref);
    if (done.length === todo.length) {
      const waiting = Boolean(added) && !["done", "permanent"].includes(eventState);
      const stamp = new Date().toISOString();
      const since = Date.now();
      await mark(store, { emailed_at: waiting ? waitingFor(stamp, 0, since) : stamp, email_attempt: "" }, key, `nlr-mail-${store.id}-${n}-done`, ref);
      await texts;
      if (!waiting) return "sent";
      await added;
      const state = await settleEvents(store, eventState, { stamp, tries: 0, at: since }, key, ref);
      return state === "done" ? "sent" : state;
    }
    const failed = { ...attempt, sent: [...sent, ...done], failed: true, tries: tries + (reached ? 1 : 0), ...(["done", "permanent"].includes(eventState) && { booked: 1 }) };
    await mark(store, { email_attempt: JSON.stringify(textState === "unsent" ? { ...failed, texted_at: undefined } : failed) }, key, `nlr-mail-${store.id}-${n}-failed`, ref);
    await texts;
    await added;
    return "failed";
  } catch {
    console.error("mail-fail", ref, "handler");
    return "failed";
  }
}

function keepAlive(work) {
  try {
    const context = globalThis[REQUEST_CONTEXT] && typeof globalThis[REQUEST_CONTEXT].get === "function" ? globalThis[REQUEST_CONTEXT].get() : null;
    if (context && typeof context.waitUntil === "function") context.waitUntil(work);
  } catch {
    console.error("mail-context");
  }
}

export function mailSoon(promise, ms) {
  const safe = Promise.resolve(promise).catch(() => "failed");
  keepAlive(safe);
  let timer;
  const pause = new Promise((resolve) => {
    timer = setTimeout(resolve, ms, "waiting");
  });
  return Promise.race([safe, pause]).finally(() => clearTimeout(timer));
}

const CHANGED_AT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export async function mailOwners({ kind, subject, who, at, lines, ref, rows = null, foot = "" }) {
  const settings = mailSettings();
  if (settings.off || settings.bad || !settings.owners.length) {
    console.error("mail-owners", kind, settings.off ? "off" : "config");
    return "off";
  }
  const said = lines.map((line) => (Array.isArray(line) ? { go: line } : { p: line }));
  const blocks = [{ h1: subject }, ...(rows ? [...said, { rows }, { p: foot }] : [{ rows: [["Who", who], ["When", CHANGED_AT.format(new Date(at))]] }, ...said]), { footer: true }];
  const id = `${kind}.${createHash("sha256").update(`${kind} ${ref}`).digest("hex").slice(0, 32)}`;
  const letter = { kind, to: settings.owners.map((address) => ({ name: "", address })), replyTo: null, subject, text: textOf(blocks), html: htmlOf(subject, blocks), id };
  try {
    const { sent, unsure } = await deliver(settings, [letter], ref);
    return sent.length ? "sent" : unsure ? "unsure" : "failed";
  } catch {
    console.error("mail-fail", ref, kind);
    return "failed";
  }
}

export async function mailRider({ kind, to, subject, preheader, heading, rows, test, ref }) {
  const settings = mailSettings();
  if (settings.off || settings.bad) {
    console.error("mail-rider", kind, settings.off ? "off" : "config");
    return "off";
  }
  if (!to || !addressOk(to.address)) return "failed";
  const title = `${test ? MAIL.test : ""}${subject}`;
  const blocks = [{ preheader }, ...(test ? [{ notice: MAIL.testNote }] : []), { h1: heading }, { rows }, { help: true }, { footer: true }];
  const id = `${kind}.${createHash("sha256").update(`${kind} ${ref} ${randomBytes(8).toString("hex")}`).digest("hex").slice(0, 32)}`;
  const letter = { kind, to: [to], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject: title, text: textOf(blocks), html: htmlOf(title, blocks), id };
  try {
    const { sent } = await deliver(settings, [letter], ref);
    return sent.length ? "sent" : "failed";
  } catch {
    console.error("mail-fail", ref, kind);
    return "failed";
  }
}
