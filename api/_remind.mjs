import { randomBytes } from "node:crypto";
import { MAIL, CALENDAR } from "./_copy.mjs";
import { CONTACT } from "./_rates.mjs";
import { bookingData, nycToUtc, validDate, returnRide } from "./_trip.mjs";
import { listSessions, retrieveSession, updateMetadata, listRefunds } from "./_stripe.mjs";
import { reminderLetter, reviewLetter, bookingEvents, switchOn } from "./_mail.mjs";
import { buildMessage, smtpSend, addressOk } from "./_smtp.mjs";
import { readToken, readEvent } from "./_calendar.mjs";
import { portalSettings, rpc } from "./_portal.mjs";
import { overlay } from "./_edits.mjs";

export const SEND_HOURS = [16, 17];
export const MARK = "reminded";
export const REVIEW = "r";
const ZONE = "America/New_York";
const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const RECENT_S = 43200;
const LOOKBACK_S = 366 * 86400;
const PAGE = 100;
const MAX_PAGES = 100;
const MAX_TRIES = 3;
const STRIPE_MS = 5000;
const SMTP_MS = 8000;
const SETTLE_MS = 2000;
const CONFLICT_MS = 3 * STRIPE_MS + SETTLE_MS + 3000;
const RUN_MS = 200000;
const REFUNDED_SHARE = 0.5;
const EXPAND = ["payment_intent.latest_charge"];
const PRICE_CHANGE = "price-change";
const PORTAL_MS = 8000;
const MAX_CARS = 1000;
const DATA_STAGES = ["data", "message"];
const NEW_YORK = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
const literal = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CANCELLED = new RegExp(`^(?:${literal(MAIL.test)})?${literal(CALENDAR.cancelled)}`);

const text = (value) => (typeof value === "string" ? value.trim() : "");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tries = (mark) => (mark && Number.isInteger(mark.n) && mark.n > 0 ? mark.n : 0);
const markOf = (session) => (session && session.metadata ? session.metadata[MARK] : undefined);
const chargeOf = (session) => (session.payment_intent && typeof session.payment_intent === "object" && session.payment_intent.latest_charge && typeof session.payment_intent.latest_charge === "object" ? session.payment_intent.latest_charge : null);
const intentOf = (session) => (typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent && typeof session.payment_intent.id === "string" ? session.payment_intent.id : "");
async function changeRefunds(session, key) {
  const intent = intentOf(session);
  if (!intent) return 0;
  const listed = await listRefunds(intent, key, STRIPE_MS);
  const list = listed.ok && listed.body && Array.isArray(listed.body.data) ? listed.body.data : [];
  const live = list.filter((r) => r && !["failed", "canceled"].includes(r.status) && Number.isInteger(r.amount) && r.amount > 0);
  const change = (r) => r.metadata && r.metadata.kind === PRICE_CHANGE;
  const all = live.reduce((sum, r) => sum + r.amount, 0);
  return live.length && change(live[0]) && all >= session.amount_total ? all : live.filter(change).reduce((sum, r) => sum + r.amount, 0);
}
function agreedOf(session, row) {
  const total = Number.isInteger(session.amount_total) ? session.amount_total : 0;
  if (!row) return total;
  if (Number.isInteger(row.price_cents) && row.price_cents > 0) return row.price_cents;
  const data = session.metadata || {};
  const booked = text(data.return_date) && text(data.service) !== "hourly" ? 2 : 1;
  const kept = row.return_at ? 2 : 1;
  const back = kept < booked ? returnRide(data) : null;
  if (back) return Math.max(0, total - back.fare - back.fee - back.tolls - back.tip);
  return kept < booked ? Math.round((total * kept) / booked) : total;
}
const unexplained = (session, agreed, cents, change = 0) => cents - Math.max(change, session.amount_total - agreed, 0);
async function refunded(session, key, agreed) {
  const charge = chargeOf(session);
  const total = Number.isInteger(session.amount_total) ? session.amount_total : 0;
  if (!charge || total <= 0 || !Number.isInteger(charge.amount_refunded) || unexplained(session, agreed, charge.amount_refunded) < agreed * REFUNDED_SHARE) return false;
  return unexplained(session, agreed, charge.amount_refunded, await changeRefunds(session, key)) >= agreed * REFUNDED_SHARE;
}
const dayOfLeg = (session, leg) => text(session && session.metadata && session.metadata[leg === "b" ? "return_date" : "date"]);
const markDay = (mark) => (typeof mark.day === "string" ? mark.day : typeof mark.at === "string" && Number.isFinite(Date.parse(mark.at)) ? newYork(new Date(mark.at)).tomorrow : "");

export function newYork(now) {
  const parts = Object.fromEntries(NEW_YORK.formatToParts(now).map(({ type, value }) => [type, value]));
  const next = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + 1));
  return { hour: Number(parts.hour), today: `${parts.year}-${parts.month}-${parts.day}`, tomorrow: next.toISOString().slice(0, 10) };
}

export function dueLegs(session, tomorrow) {
  const data = bookingData(session && session.metadata);
  if (!text(data.ref) && !text(session && session.client_reference_id)) return [];
  const legs = [];
  if (text(data.date) === tomorrow && TIME.test(text(data.time))) legs.push("a");
  if (text(data.service) !== "hourly" && text(data.return_date) === tomorrow && TIME.test(text(data.return_time))) legs.push("b");
  return legs;
}

function marksOf(session) {
  const raw = text(markOf(session));
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function legState(mark, day = "") {
  if (!mark) return "open";
  if (typeof mark !== "object") return "done";
  if (day && markDay(mark) && markDay(mark) !== day) return "open";
  if (mark.sent || mark.reached) return "done";
  if (mark.failed === 1) return tries(mark) >= MAX_TRIES ? "done" : "open";
  return "claimed";
}

async function landed(id, value, key) {
  await pause(SETTLE_MS);
  const fresh = await retrieveSession(id, key, STRIPE_MS);
  return fresh.ok && markOf(fresh.body) === value ? "won" : "transient";
}

async function claim(id, values, key, idempotency) {
  let unanswered = false;
  for (let round = 0; round < 2; round++) {
    const result = await updateMetadata("checkout/sessions", id, values, key, idempotency, STRIPE_MS);
    if (result.ok) return markOf(result.body) === values[MARK] ? "won" : "lost";
    const type = result.body && result.body.error && result.body.error.type;
    if (result.status === 409) return unanswered ? landed(id, values[MARK], key) : "lost";
    if (result.status === 400 && type === "idempotency_error") return "conflict";
    if (result.status >= 400 && result.status < 500 && result.status !== 429) return "refused";
    unanswered = unanswered || !result.status;
  }
  return unanswered ? landed(id, values[MARK], key) : "transient";
}

async function mark(id, values, key, idempotency) {
  for (let round = 0; round < 2; round++) {
    const result = await updateMetadata("checkout/sessions", id, values, key, round ? idempotency.replace(/-(\w+)$/, "-2-$1") : idempotency, STRIPE_MS);
    if (result.ok) return true;
    if (result.status >= 400 && result.status < 500 && result.status !== 409 && result.status !== 429) break;
  }
  return false;
}

async function cancelledLegs(session, legs, ctx, agreed) {
  if (ctx.calendar.off) return [];
  if (ctx.calendar.bad) return null;
  const token = await ctx.token();
  if (!token) return null;
  const events = bookingEvents(session);
  const total = Number.isInteger(session.amount_total) ? session.amount_total : 0;
  const cancelled = [];
  let changed = null;
  const half = async (cents) => total > 0 && unexplained(session, agreed, cents) >= agreed * REFUNDED_SHARE && unexplained(session, agreed, cents, changed === null ? (changed = await changeRefunds(session, ctx.key)) : changed) >= agreed * REFUNDED_SHARE;
  for (const leg of legs) {
    const event = events[leg === "b" ? 1 : 0];
    if (!event) continue;
    const found = await readEvent(ctx.calendar, token, event.id);
    if (found.state === "unknown") return null;
    if (found.state === "deleted" || (found.state === "found" && (CANCELLED.test(found.summary) || (await half(found.refunded))))) cancelled.push(leg);
  }
  return cancelled;
}

const cancelledRow = (ctx, id) => Boolean(ctx.row(id) && ctx.row(id).state === "cancelled");

async function remind(listed, legs, ctx) {
  if (cancelledRow(ctx, listed.id)) return "cancelled";
  const read = await retrieveSession(listed.id, ctx.key, STRIPE_MS, EXPAND);
  const session = read.ok && read.body && read.body.id === listed.id ? ctx.view(read.body) : null;
  if (!session) return "failed";
  if (session.payment_status !== "paid") return "skipped";
  const agreed = agreedOf(read.body, ctx.row(listed.id));
  if (await refunded(session, ctx.key, agreed)) return "refunded";
  const marks = marksOf(session);
  if (!marks) return "done";
  const open = legs.filter((leg) => legState(marks[leg], dayOfLeg(session, leg)) === "open");
  if (!open.length) return legs.some((leg) => legState(marks[leg], dayOfLeg(session, leg)) === "claimed") ? "claimed" : "done";
  const cancelled = await cancelledLegs(session, open, ctx, agreed);
  if (!cancelled) return "unchecked";
  const due = open.filter((leg) => !cancelled.includes(leg));
  if (!due.length) return "cancelled";
  const letter = reminderLetter(session, due, ctx.cars.has(session.id));
  if (!letter.to[0].address) return "skipped";
  const at = new Date().toISOString();
  const nonce = randomBytes(6).toString("hex");
  const data = session.metadata;
  const extra = text(data.emailed_at) && text(data.email_attempt) ? { email_attempt: "" } : {};
  const first = Math.max(...due.map((leg) => tries(marks[leg]))) + 1;
  let n, claimed, tag, won;
  for (n = first; n < first + MAX_TRIES; n++) {
    claimed = { ...marks, ...Object.fromEntries(due.map((leg) => [leg, { n, at, id: nonce, day: dayOfLeg(session, leg) }])) };
    tag = `nlr-remind-${session.id}-${due.join("")}-${n}`;
    won = await claim(session.id, { [MARK]: JSON.stringify(claimed), ...extra }, ctx.key, tag);
    if (won !== "conflict") break;
    await pause(CONFLICT_MS);
    const fresh = await retrieveSession(session.id, ctx.key, STRIPE_MS);
    if (!fresh.ok || !fresh.body) return "failed";
    if (markOf(fresh.body) !== markOf(session)) return "claimed";
  }
  if (won !== "won") return won === "lost" || won === "conflict" ? "claimed" : won === "refused" ? "unmarked" : "failed";
  const [result] = await smtpSend(ctx.mail, [{ from: ctx.mail.from.address, to: letter.to.map((box) => box.address), data: buildMessage({ ...letter, from: ctx.mail.from }) }], SMTP_MS);
  const outcome = result.ok ? "sent" : DATA_STAGES.includes(result.stage) ? "reached" : "failed";
  const final = result.ok ? { sent: new Date().toISOString() } : outcome === "reached" ? { reached: 1 } : { failed: 1 };
  await mark(session.id, { [MARK]: JSON.stringify({ ...claimed, ...Object.fromEntries(due.map((leg) => [leg, { n, at, ...final, day: dayOfLeg(session, leg) }])) }) }, ctx.key, `${tag}-${outcome}`);
  return outcome;
}

const backOf = (data) => text(data.service) !== "hourly" && validDate(text(data.return_date)) && TIME.test(text(data.return_time));
function endOf(session) {
  const data = bookingData(session && session.metadata);
  const [date, time] = backOf(data) ? [text(data.return_date), text(data.return_time)] : [text(data.date), text(data.time)];
  return validDate(date) && TIME.test(time) ? `${date} ${time}` : "";
}
function riderOf(session) {
  const data = bookingData(session.metadata);
  const who = session.customer_details || {};
  const emails = [who.email, data.email].map(text).filter(addressOk).map((address) => `e:${address.toLowerCase()}`);
  const phones = [who.phone, data.phone].map((value) => text(value).replace(/\D/g, "")).filter((digits) => digits.length >= 10).map((digits) => `p:${digits.slice(-10)}`);
  return new Set([...emails, ...phones]);
}
const dayBefore = (day) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) - 1)).toISOString().slice(0, 10);
const dayOf = (at) => (typeof at === "string" && Number.isFinite(Date.parse(at)) ? newYork(new Date(at)).today : "");
const order = (x, y) => (x.end < y.end ? -1 : x.end > y.end ? 1 : x.session.created - y.session.created || (x.session.id < y.session.id ? -1 : x.session.id > y.session.id ? 1 : 0));

async function settled(listed, ctx) {
  if (cancelledRow(ctx, listed.id)) return false;
  const read = await retrieveSession(listed.id, ctx.key, STRIPE_MS, EXPAND);
  const session = read.ok && read.body && read.body.id === listed.id ? ctx.view(read.body) : null;
  if (!session) return null;
  return session.payment_status === "paid" && !(await refunded(session, ctx.key, agreedOf(read.body, ctx.row(listed.id))));
}

async function review(listed, ctx, day) {
  if (cancelledRow(ctx, listed.id)) return "cancelled";
  const read = await retrieveSession(listed.id, ctx.key, STRIPE_MS, EXPAND);
  const session = read.ok && read.body && read.body.id === listed.id ? ctx.view(read.body) : null;
  if (!session) return "failed";
  if (session.payment_status !== "paid" || endOf(session).slice(0, 10) !== day) return "skipped";
  const agreed = agreedOf(read.body, ctx.row(listed.id));
  if (await refunded(session, ctx.key, agreed)) return "refunded";
  const marks = marksOf(session);
  if (!marks) return "done";
  const state = legState(marks[REVIEW]);
  if (state !== "open") return state;
  const cancelled = await cancelledLegs(session, backOf(bookingData(session.metadata)) ? ["a", "b"] : ["a"], ctx, agreed);
  if (!cancelled) return "unchecked";
  if (cancelled.length) return "cancelled";
  const letter = reviewLetter(session, day);
  const address = letter.to[0].address.toLowerCase();
  if (!address) return "skipped";
  if ([CONTACT.email, ...ctx.mail.owners].some((owner) => owner.toLowerCase() === address)) return "owner";
  const at = new Date().toISOString();
  const nonce = randomBytes(6).toString("hex");
  const data = session.metadata;
  const extra = text(data.emailed_at) && text(data.email_attempt) ? { email_attempt: "" } : {};
  const first = tries(marks[REVIEW]) + 1;
  let n, claimed, tag, won;
  for (n = first; n < first + MAX_TRIES; n++) {
    claimed = { ...marks, [REVIEW]: { n, at, id: nonce } };
    tag = `nlr-review-${session.id}-${n}`;
    won = await claim(session.id, { [MARK]: JSON.stringify(claimed), ...extra }, ctx.key, tag);
    if (won !== "conflict") break;
    await pause(CONFLICT_MS);
    const fresh = await retrieveSession(session.id, ctx.key, STRIPE_MS);
    if (!fresh.ok || !fresh.body) return "failed";
    if (markOf(fresh.body) !== markOf(session)) return "claimed";
  }
  if (won !== "won") return won === "lost" || won === "conflict" ? "claimed" : won === "refused" ? "unmarked" : "failed";
  const [result] = await smtpSend(ctx.mail, [{ from: ctx.mail.from.address, to: letter.to.map((box) => box.address), data: buildMessage({ ...letter, from: ctx.mail.from }) }], SMTP_MS);
  const outcome = result.ok ? "sent" : DATA_STAGES.includes(result.stage) ? "reached" : "failed";
  const final = result.ok ? { sent: new Date().toISOString() } : outcome === "reached" ? { reached: 1 } : { failed: 1 };
  await mark(session.id, { [MARK]: JSON.stringify({ ...claimed, [REVIEW]: { n, at, ...final } }) }, ctx.key, `${tag}-${outcome}`);
  return outcome;
}

async function reviews(pool, ctx, today, started, count) {
  const day = dayBefore(today);
  const live = pool.filter(({ session }) => !/^cs_test_/.test(session.id) && session.livemode !== false && session.payment_status === "paid" && (text(bookingData(session.metadata).ref) || text(session.client_reference_id))).map((entry) => ({ ...entry, end: endOf(entry.session), rider: riderOf(entry.session) }));
  const finished = live.filter((entry) => entry.end && entry.end.slice(0, 10) < today).sort(order);
  const shares = (x, y) => [...x.rider].some((key) => y.rider.has(key));
  const asked = (entry) => {
    const marks = marksOf(entry.session);
    return !marks || legState(marks[REVIEW]) !== "open";
  };
  for (const entry of finished) {
    if (entry.stale || entry.end.slice(0, 10) !== day || ![...entry.rider].some((key) => key.startsWith("e:"))) continue;
    if (Date.now() - started > RUN_MS) {
      count("review-deferred");
      continue;
    }
    const outcome = await (async () => {
      if (live.some((other) => (other === entry || shares(entry, other)) && asked(other))) return "done";
      for (const other of finished) {
        if (other === entry) break;
        if (!shares(entry, other)) continue;
        const kept = await settled(other.session, ctx);
        if (kept === null) return "unchecked";
        if (kept) return "repeat";
      }
      return review(entry.session, ctx, day);
    })().catch(() => "failed");
    count(`review-${outcome}`);
  }
}

async function overlays(portal) {
  if (!portal || portal.off || portal.bad) return null;
  const result = await rpc(portal, "ride_overlay", {}, null, PORTAL_MS);
  if (!result.ok || !Array.isArray(result.body)) {
    console.error("reminders-overlay", result.status);
    return null;
  }
  return new Map(result.body.filter((row) => row && SESSION_ID.test(text(row.session))).map((row) => [row.session, row]));
}

async function carLinks(portal, ids) {
  if (!portal || portal.off || portal.bad || !ids.length) return new Set();
  const result = await rpc(portal, "car_links", { p_sessions: `{${ids.slice(0, MAX_CARS).join(",")}}` }, null, PORTAL_MS);
  if (result.ok && Array.isArray(result.body)) return new Set(result.body);
  console.error("reminders-cars", result.status);
  return new Set();
}

export async function sendReminders({ now, key, mail, calendar, oidc, portal = portalSettings() }) {
  const started = Date.now();
  const rows = await overlays(portal);
  const view = (session) => (rows && rows.has(session.id) && rows.get(session.id).v > 0 ? overlay(session, rows.get(session.id)) : session);
  const { today, tomorrow } = newYork(now);
  const seconds = Math.floor(now.getTime() / 1000);
  const recent = Math.floor(nycToUtc(today, `${SEND_HOURS[0]}:00`).getTime() / 1000) - RECENT_S;
  const counts = {};
  const count = (name) => (counts[name] = (counts[name] || 0) + 1);
  const query = { status: "complete", "created[gte]": String(seconds - LOOKBACK_S), "created[lte]": String(seconds), limit: String(PAGE) };
  const due = [];
  const reviewing = switchOn(process.env.REVIEW_EMAILS);
  const pool = [];
  const seen = new Set();
  const take = (listed) => {
    const edited = Boolean(listed && listed.metadata && listed.metadata.edited === "1");
    if (listed) seen.add(text(listed.id));
    if (reviewing && listed && SESSION_ID.test(text(listed.id))) pool.push({ session: edited && rows && rows.has(listed.id) ? view(listed) : listed, stale: edited && !(rows && rows.has(listed.id)) });
    if (edited && !rows) {
      count("unchecked");
      return;
    }
    if (edited && !rows.has(listed.id)) return;
    const session = listed && SESSION_ID.test(text(listed.id)) ? view(listed) : listed;
    const legs = session && SESSION_ID.test(text(session.id)) && session.payment_status === "paid" ? dueLegs(session, tomorrow) : [];
    if (!legs.length) return;
    if (/^cs_test_/.test(session.id) || session.livemode === false) count("test");
    else if (!Number.isInteger(session.created) || session.created > recent) count("recent");
    else due.push([session, legs]);
  };
  let after = "";
  for (let page = 0; ; page++) {
    if (page === MAX_PAGES) {
      count("capped");
      break;
    }
    const result = await listSessions(after ? { ...query, starting_after: after } : query, key, STRIPE_MS);
    const list = result.ok && result.body && Array.isArray(result.body.data) ? result.body.data : null;
    if (!list) return { failed: result.status, counts };
    for (const listed of list) take(listed);
    after = list.length ? text(list.at(-1) && list.at(-1).id) : "";
    if (result.body.has_more !== true || !after) break;
  }
  const dueRow = (row) => [row.pickup_at, row.return_at].map(dayOf).includes(tomorrow) || (reviewing && dayOf(row.return_at || row.pickup_at) === dayBefore(today));
  for (const [id, row] of rows || []) {
    if (seen.has(id) || !(row.v > 0) || row.livemode !== true || !dueRow(row)) continue;
    const read = await retrieveSession(id, key, STRIPE_MS);
    if (read.ok && read.body && read.body.id === id && read.body.status === "complete") take(read.body);
    else count("unread");
  }
  let token = null;
  const cars = await carLinks(portal, due.map(([session]) => session.id));
  const ctx = { key, mail, calendar, view, cars, row: (id) => (rows && rows.get(id)) || null, token: () => (token = token || readToken(calendar, oidc).catch(() => "")) };
  for (const [session, legs] of due) {
    if (Date.now() - started > RUN_MS) count("deferred");
    else count(await remind(session, legs, ctx).catch(() => "failed"));
  }
  if (reviewing) await reviews(pool, ctx, today, started, count);
  return { counts };
}
