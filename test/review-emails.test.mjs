import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, getCACertificates, setDefaultCACertificates } from "node:tls";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readInput, resolveTrip, priceTrip, readSettings } from "../api/_trip.mjs";
import { metadataFor } from "../api/_stripe.mjs";
import { CALENDAR } from "../api/_copy.mjs";
import { bookingEvents, reviewLetter, REVIEW_URL, BOOK_URL, LATER } from "../api/_mail.mjs";
import { MARK, REVIEW } from "../api/_remind.mjs";
import { GET } from "../api/ride-reminders.mjs";

const RealDate = Date;
const RUN = "2026-11-21T21:30:00.000Z";
const CATCH_UP = "2026-11-21T22:30:00.000Z";
const NEXT_DAY = "2026-11-22T21:30:00.000Z";
const YESTERDAY = "2026-11-20";
const BOOKED = new RealDate("2026-11-05T15:00:00.000Z");
const CREATED = Math.floor(BOOKED.getTime() / 1000);
const REF = "83558982";
const KEY = ["rk", "live", "51NlrReviewTestKeyOnly"].join("_");
const CRON = `cron-${createHash("sha256").update("review emails cron").digest("hex").slice(0, 32)}`;
const USER = "info@nycluxride.com";
const PASS = `pw-${createHash("sha256").update("review smtp").digest("hex").slice(0, 16)}`;
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const OIDC = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://oidc.vercel.com/nlr", sub: "owner:nlr:project:site:environment:production" })}.${Buffer.from("review test signature").toString("base64url")}`;
const GCAL = { GCAL_CALENDAR_ID: "c_0a1b2c3d4e5f@group.calendar.google.com", GCAL_SERVICE_ACCOUNT: "nlr-calendar@nlr-test-000000.iam.gserviceaccount.com", GCAL_WIF_AUDIENCE: "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/nycluxride" };
const ENV_KEYS = ["CRON_SECRET", "STRIPE_SECRET_KEY", "SMTP_USER", "SMTP_PASS", "SMTP_HOST", "SMTP_PORT", "MAIL_FROM", "OWNER_EMAILS", "VERCEL_ENV", "GOOGLE_MOCK", "VERCEL_OIDC_TOKEN", "REVIEW_EMAILS", "RIDE_BACK_LINK", ...Object.keys(GCAL)];
const ANA = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const BEN = { name: "Ben Ortiz", email: "ben.ortiz@example.com", phone: "+1 718 555 0142" };
const MANHATTAN = "350 5th Ave, New York, NY 10118";

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    process.stdout.write(`  ok   ${name}\n`);
  } catch (err) {
    failures++;
    process.stderr.write(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 16).join("\n       ")}\n`);
  }
}

const lines = [];
console.error = (...args) => lines.push(args.map(String).join(" "));
console.log = (...args) => lines.push(args.map(String).join(" "));

const certDir = mkdtempSync(join(tmpdir(), "nlr-review-test-"));
let TLS_KEY;
let TLS_CERT;
try {
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(certDir, "key.pem"), "-out", join(certDir, "cert.pem"), "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
  if (made.status !== 0) throw new Error("openssl could not make the throwaway test certificate");
  TLS_KEY = readFileSync(join(certDir, "key.pem"));
  TLS_CERT = readFileSync(join(certDir, "cert.pem"), "utf8");
} finally {
  rmSync(certDir, { recursive: true, force: true });
}
setDefaultCACertificates([...getCACertificates("default"), TLS_CERT]);

function fakeSmtp() {
  const state = { messages: [], behavior: {}, sessions: 0 };
  const server = createServer({ key: TLS_KEY, cert: TLS_CERT }, (socket) => {
    state.sessions++;
    socket.on("error", () => {});
    socket.setEncoding("latin1");
    const b = state.behavior;
    const say = (line) => socket.write(`${line}\r\n`);
    let buffer = "";
    let mail = null;
    let data = null;
    say("220 fake.test ESMTP ready");
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (let at = buffer.indexOf("\r\n"); at >= 0; at = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (data) {
          if (line === ".") {
            mail.data = data.join("\r\n");
            state.messages.push(mail);
            data = null;
            mail = null;
            say("250 2.0.0 OK queued");
          } else data.push(line.startsWith(".") ? line.slice(1) : line);
          continue;
        }
        const verb = line.split(" ")[0].toUpperCase();
        if (verb === "EHLO") {
          say("250-fake.test");
          say("250-AUTH LOGIN PLAIN");
          say("250 SMTPUTF8");
        } else if (verb === "AUTH") say(b.auth ? b.auth() : "235 2.7.0 Accepted");
        else if (verb === "MAIL") {
          mail = { from: /<([^>]*)>/.exec(line)[1], to: [] };
          say("250 2.1.0 OK");
        } else if (verb === "RCPT") {
          mail.to.push(/<([^>]*)>/.exec(line)[1]);
          say("250 2.1.5 OK");
        } else if (verb === "DATA") {
          data = [];
          say("354 Go ahead");
        } else if (verb === "RSET") {
          mail = null;
          say("250 2.0.0 OK");
        } else if (verb === "QUIT") {
          say("221 2.0.0 Bye");
          socket.end();
        } else say("502 5.5.1 Unrecognized command");
      }
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(Object.assign(state, { server, port: server.address().port }))));
}

const stripe = { sessions: new Map(), keys: new Map(), calls: [] };
const google = { calls: [], events: new Map() };
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "request-id": "req_fake0001" } });

function apply(metadata, body) {
  for (const [name, value] of new URLSearchParams(body)) {
    const match = /^metadata\[(.+)\]$/.exec(name);
    if (!match) continue;
    if (value === "") delete metadata[match[1]];
    else metadata[match[1]] = value;
  }
}

function listed(search) {
  const created = (name) => Number(search.get(`created[${name}]`));
  const all = [...stripe.sessions.values()].filter((s) => s.status === search.get("status") && s.created >= created("gte") && s.created <= created("lte")).sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1));
  const after = search.get("starting_after");
  const start = after ? all.findIndex((s) => s.id === after) + 1 : 0;
  const limit = Number(search.get("limit") || 10);
  return { object: "list", data: structuredClone(all.slice(start, start + limit)), has_more: start + limit < all.length, url: "/v1/checkout/sessions" };
}

function update(session, key, body) {
  const saved = stripe.keys.get(key);
  if (saved && saved.body !== body) return answer(400, { error: { type: "idempotency_error", message: "Keys for idempotent requests can only be used with the same parameters they were first used with." } });
  if (saved) return answer(saved.status, saved.result);
  const next = { ...session.metadata };
  apply(next, body);
  const [status, result] = Object.keys(next).length > 50 ? [400, { error: { type: "invalid_request_error", message: "Metadata can have up to 50 keys." } }] : [200, null];
  if (status === 200) apply(session.metadata, body);
  stripe.keys.set(key, { body, status, result: result || structuredClone(session) });
  return answer(status, result || structuredClone(session));
}

globalThis.fetch = async (url, init = {}) => {
  const target = new URL(String(url));
  const method = init.method || "GET";
  const headers = new Headers(init.headers);
  const body = String(init.body || "");
  if (/(^|\.)googleapis\.com$/.test(target.hostname)) {
    const stage = target.origin === "https://sts.googleapis.com" ? "sts" : target.origin === "https://iamcredentials.googleapis.com" ? "iam" : "events";
    google.calls.push({ stage, method, path: target.pathname });
    if (stage === "sts") return answer(200, { access_token: "ya29.sts-review", token_type: "Bearer", expires_in: 3599 });
    if (stage === "iam") return answer(200, { accessToken: "ya29.sa-review", expireTime: "2026-11-21T23:05:00Z" });
    const id = decodeURIComponent(/\/events\/([^/]+)$/.exec(target.pathname)[1]);
    const held = google.events.get(id);
    if (!held) return answer(404, { error: { code: 404, message: "Not Found" } });
    return answer(200, { kind: "calendar#event", status: "confirmed", ...held });
  }
  if (target.origin !== "https://api.stripe.com") throw new Error(`a request went to ${target.origin}`);
  stripe.calls.push({ method, path: target.pathname, search: target.search, idempotency: headers.get("idempotency-key") || "", body });
  if (target.pathname === "/v1/checkout/sessions" && method === "GET") return answer(200, listed(target.searchParams));
  const match = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(target.pathname);
  const session = match && stripe.sessions.get(decodeURIComponent(match[1]));
  if (!session) return answer(404, { error: { type: "invalid_request_error", code: "resource_missing" } });
  if (method === "GET") return answer(200, structuredClone(session));
  return update(session, headers.get("idempotency-key"), body);
};

const smtp = await fakeSmtp();
function setEnv(vars = {}) {
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, vars);
  lines.length = 0;
  stripe.sessions.clear();
  stripe.keys.clear();
  stripe.calls.length = 0;
  google.calls.length = 0;
  google.events.clear();
  smtp.messages.length = 0;
  smtp.behavior = {};
  smtp.sessions = 0;
}
const liveEnv = (extra = {}) => ({ CRON_SECRET: CRON, VERCEL_ENV: "production", STRIPE_SECRET_KEY: KEY, SMTP_USER: USER, SMTP_PASS: PASS, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), REVIEW_EMAILS: "on", ...extra });

async function booked(fields) {
  const trip = await resolveTrip(readInput(fields), { now: BOOKED });
  const price = priceTrip(trip, readSettings({ PAYMENTS_ENABLED: "true" }));
  return { metadata: metadataFor(trip, price, REF), total: price.total };
}
setEnv({ GOOGLE_MOCK: "true" });
const arrival = (who, date, time = "15:30") => booked({ trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MANHATTAN, date, time, flight: "DL 401", passengers: "2", class: "suv", tip: "0", rider: "me", ...who, reach: "phone" });
const ARRIVED = await arrival(ANA, YESTERDAY);
const ARRIVED_LATE = await arrival(ANA, YESTERDAY, "21:00");
const BEN_ARRIVED = await arrival(BEN, YESTERDAY);
const EARLIER = await arrival(ANA, "2026-11-12");
const TODAY = await arrival(ANA, "2026-11-21", "09:00");
const TOMORROW_RIDE = await arrival(ANA, "2026-11-22");
const ROUND_ENDED = await booked({ trip_type: "one", from_text: MANHATTAN, to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: "2026-11-15", time: "07:30", return: "1", return_date: YESTERDAY, return_time: "18:00", return_flight: "DL 402", passengers: "2", class: "suv", tip: "0", rider: "me", ...ANA, reach: "phone" });
const ROUND_OPEN = await booked({ trip_type: "one", from_text: MANHATTAN, to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: YESTERDAY, time: "07:30", return: "1", return_date: "2026-11-25", return_time: "18:00", return_flight: "DL 402", passengers: "2", class: "suv", tip: "0", rider: "me", ...ANA, reach: "phone" });
const HOURLY = await booked({ trip_type: "hour", from_text: "1 Main Street, Brooklyn, NY 11201", date: YESTERDAY, time: "15:30", passengers: "1", hours: "4", class: "premium", vehicle: "premium", tip: "0", rider: "me", ...ANA, reach: "phone" });
setEnv();

let serial = 0;
function paid(fix, { live = true, metadata = {}, created = CREATED, status = "complete", payment = "paid", customer = {} } = {}) {
  serial++;
  const tag = `ReviewTest${String(serial).padStart(4, "0")}`;
  const id = `cs_${live ? "live" : "test"}_${tag}a1B2c3D4e5F6`;
  const data = Object.fromEntries(Object.entries({ ...fix.metadata, ...metadata }).filter(([, value]) => value !== undefined));
  const session = { id, object: "checkout.session", livemode: live, created: created + serial, status, payment_status: payment, amount_total: fix.total, currency: "usd", client_reference_id: data.ref, payment_intent: `pi_${tag}Q7r8S9`, customer_details: { email: data.email, name: data.name, phone: data.phone ? `+${data.phone.replace(/\D/g, "")}` : null, ...customer }, metadata: data };
  stripe.sessions.set(id, session);
  return session;
}
const stored = (session) => stripe.sessions.get(session.id).metadata;
const marks = (session) => JSON.parse(stored(session)[MARK] || "{}");
const refund = (session, cents) => (stripe.sessions.get(session.id).payment_intent = { id: session.payment_intent, object: "payment_intent", latest_charge: { id: `ch_${session.id.slice(8, 24)}`, object: "charge", amount: session.amount_total, amount_refunded: cents } });

async function at(iso, fn) {
  const fixed = RealDate.parse(iso);
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return fixed;
    }
  };
  try {
    return await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}
const run = (iso = RUN) => at(iso, () => GET(new Request("https://www.nycluxride.com/api/ride-reminders", { headers: { authorization: `Bearer ${CRON}`, "x-vercel-oidc-token": OIDC } })));

function parse(raw) {
  const split = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, split);
  const fields = [];
  for (const line of head.split("\r\n")) {
    if (/^[ \t]/.test(line)) fields[fields.length - 1][1] += line;
    else fields.push([line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]);
  }
  const decode = (value) => value.replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=/gi, (match, data) => Buffer.from(data, "base64").toString("utf8"));
  const headers = new Map(fields.map(([name, value]) => [name.toLowerCase(), decode(value)]));
  const boundary = /boundary="([^"]+)"/.exec(headers.get("content-type"))[1];
  const parts = raw.slice(split + 4).split(`--${boundary}`).slice(1, -1).map((part) => {
    const cut = part.indexOf("\r\n\r\n");
    return { type: /Content-Type: ([^;\r\n]+)/i.exec(part.slice(0, cut))[1], text: Buffer.from(part.slice(cut + 4).replace(/\r\n/g, ""), "base64").toString("utf8").replace(/\r\n/g, "\n") };
  });
  return { headers, text: parts.find((p) => p.type === "text/plain").text, html: parts.find((p) => p.type === "text/html").text };
}
const sent = () => smtp.messages.map((m) => ({ to: m.to, ...parse(m.data) }));
const reads = (session) => stripe.calls.filter((c) => c.path === `/v1/checkout/sessions/${session.id}`);
const writes = () => stripe.calls.filter((c) => c.method === "POST");

const EXPECTED_TEXT = [
  "Thank you for choosing NYC LUX RIDE",
  "",
  "We hope your ride on Fri, Nov 20 went well.",
  "",
  "If you have a minute, please share how it went in a Google review. It helps other riders find us.",
  "",
  "Leave a Google review: https://search.google.com/local/writereview?placeid=ChIJd2fKeAwPQKYRUi7uSFuSzNY",
  "",
  "Call +1 (646) 775-0556 or message us on WhatsApp. We answer calls and messages 24 hours a day, every day.",
  "",
  "NYC LUX RIDE",
  "+1 (646) 775-0556",
  "https://www.nycluxride.com",
  "",
].join("\n");

await test("with the switch off nothing new happens: unset, off, ON, true, 1 and yes send no review, read no extra session, write no mark and log the same line as before", async () => {
  for (const value of [undefined, "off", "ON", "true", "1", "yes", ""]) {
    setEnv(liveEnv({ REVIEW_EMAILS: value }));
    if (value === undefined) delete process.env.REVIEW_EMAILS;
    const ride = paid(ARRIVED);
    paid(BEN_ARRIVED);
    assert.equal((await run()).status, 200, String(value));
    assert.equal(smtp.sessions, 0, String(value));
    assert.deepEqual(stripe.calls.map((c) => `${c.method} ${c.path}`), ["GET /v1/checkout/sessions"], String(value));
    assert.equal(stored(ride)[MARK], undefined, String(value));
    assert.deepEqual(lines, ["reminders 2026-11-22 none"], String(value));
  }
});

await test("with the switch on, a rider's first finished ride gets one review email the day after, with the exact text, the Google review link and no booking link", async () => {
  setEnv(liveEnv());
  const ride = paid(ARRIVED);
  assert.equal((await run()).status, 200);
  const mails = sent();
  assert.equal(mails.length, 1);
  const [mail] = mails;
  assert.deepEqual(mail.to, [ANA.email]);
  assert.equal(mail.headers.get("subject"), "How was your ride with NYC LUX RIDE?");
  assert.equal(mail.headers.get("reply-to"), "\"NYC LUX RIDE\" <info@nycluxride.com>");
  assert.equal(mail.text, EXPECTED_TEXT);
  const { document } = new JSDOM(mail.html).window;
  assert.equal(document.title, "How was your ride with NYC LUX RIDE?");
  assert.equal(document.querySelector("h1").textContent, "Thank you for choosing NYC LUX RIDE");
  assert.deepEqual([...document.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]), [
    ["Leave a Google review", REVIEW_URL],
    ["+1 (646) 775-0556", "tel:+16467750556"],
    ["WhatsApp", "https://wa.me/16467750556"],
    ["+1 (646) 775-0556", "tel:+16467750556"],
    ["www.nycluxride.com", "https://www.nycluxride.com"],
  ]);
  assert.equal(REVIEW_URL, "https://search.google.com/local/writereview?placeid=ChIJd2fKeAwPQKYRUi7uSFuSzNY");
  assert.equal(BOOK_URL, "https://www.nycluxride.com/book");
  assert.ok(!mail.html.includes(BOOK_URL) && !mail.text.includes(BOOK_URL), "no booking link");
  assert.doesNotMatch(`${mail.headers.get("subject")}\n${mail.text}`, /\bbook/i, "no booking words");
  assert.deepEqual(Object.keys(LATER.review), ["subject", "preheader", "heading", "lead", "ask", "leave"]);
  assert.equal(document.querySelectorAll("img, script, form, iframe, style").length, 0);
  assert.doesNotMatch(`${mail.headers.get("subject")}\n${mail.text}`, /[—–;]/, "no dash or semicolon");
  assert.doesNotMatch(mail.text, /\b(star|stars|5|five|reward|discount|coupon|gift)\b/i, "no reward and no asking for stars or words");
  assert.ok(marks(ride)[REVIEW].sent, "the mark says sent");
  assert.deepEqual(lines, ["reminders 2026-11-22 review-sent 1"]);
  const posts = writes();
  assert.deepEqual(posts.map((c) => c.idempotency), [`nlr-review-${ride.id}-1`, `nlr-review-${ride.id}-1-sent`]);
});

await test("never twice: the 5 PM catch-up run, the next day's run and a later finished ride of the same rider send nothing more", async () => {
  setEnv(liveEnv());
  const ride = paid(ARRIVED);
  await run();
  assert.equal(smtp.messages.length, 1);
  await run(CATCH_UP);
  assert.equal(smtp.messages.length, 1, "catch-up run");
  assert.equal(lines.at(-1), "reminders 2026-11-22 review-done 1");
  paid(TODAY, { created: CREATED + 1000 });
  await run(NEXT_DAY);
  assert.equal(smtp.messages.length, 1, "next day, a second ride of the same rider");
  assert.equal(lines.at(-1), "reminders 2026-11-23 review-done 1");
  assert.ok(marks(ride)[REVIEW].sent);
});

await test("only the first finished ride: a rider with an earlier finished ride that was not refunded gets no review email, one whose earlier ride was refunded does", async () => {
  setEnv(liveEnv());
  paid(EARLIER);
  const ride = paid(ARRIVED);
  await run();
  assert.equal(smtp.messages.length, 0);
  assert.equal(stored(ride)[MARK], undefined);
  assert.deepEqual(lines, ["reminders 2026-11-22 review-repeat 1"]);
  setEnv(liveEnv());
  const before = paid(EARLIER);
  refund(before, before.amount_total);
  const first = paid(ARRIVED);
  await run();
  assert.equal(smtp.messages.length, 1);
  assert.ok(marks(first)[REVIEW].sent);
  assert.equal(stored(before)[MARK], undefined);
});

await test("the same rider is matched by email or by phone: two rides yesterday get one email for the earlier ride, and a different email with the same phone is the same rider", async () => {
  setEnv(liveEnv());
  const early = paid(ARRIVED);
  const late = paid(ARRIVED_LATE);
  await run();
  assert.equal(smtp.messages.length, 1);
  assert.ok(marks(early)[REVIEW].sent);
  assert.equal(stored(late)[MARK], undefined);
  assert.deepEqual(lines, ["reminders 2026-11-22 review-sent 1 review-repeat 1"]);
  setEnv(liveEnv());
  paid(EARLIER, { metadata: { email: "ana.work@example.com" }, customer: { email: "ana.work@example.com" } });
  paid(ARRIVED);
  await run();
  assert.equal(smtp.messages.length, 0, "same phone, other email");
  setEnv(liveEnv());
  paid(ARRIVED);
  paid(BEN_ARRIVED);
  await run();
  assert.deepEqual(sent().map((m) => m.to[0]).sort(), [ANA.email, BEN.email], "two riders get one each");
});

await test("which rides: a round trip whose return was yesterday is asked, one whose return is still ahead, an hourly ride yesterday counts by its day, and rides of today, tomorrow and two days ago are not", async () => {
  setEnv(liveEnv());
  const round = paid(ROUND_ENDED);
  await run();
  assert.equal(smtp.messages.length, 1);
  assert.ok(marks(round)[REVIEW].sent);
  setEnv(liveEnv());
  for (const fix of [ROUND_OPEN, TODAY, TOMORROW_RIDE]) paid(fix, { metadata: { email: `${serial}.x@example.com`, phone: `+1 646 555 ${String(1000 + serial)}` }, customer: { email: `${serial}.x@example.com` } });
  paid(EARLIER, { metadata: { date: "2026-11-19", email: "two.days@example.com", phone: "+1 646 555 2000" }, customer: { email: "two.days@example.com" } });
  await run();
  assert.equal(smtp.messages.length, 1, "only the reminder for tomorrow");
  assert.match(sent()[0].headers.get("subject"), /^Your ride tomorrow/);
  assert.ok(!writes().some((c) => c.idempotency.startsWith("nlr-review-")));
  setEnv(liveEnv());
  const hourly = paid(HOURLY);
  await run();
  assert.equal(smtp.messages.length, 1);
  assert.ok(marks(hourly)[REVIEW].sent);
});

await test("never to test bookings, unpaid sessions, refunded rides, cancelled rides or the owner's own address", async () => {
  setEnv(liveEnv());
  const testMode = paid(ARRIVED, { live: false });
  const notLive = paid(ARRIVED, { metadata: { email: "not.live@example.com", phone: "+1 646 555 3001" }, customer: { email: "not.live@example.com" } });
  stripe.sessions.get(notLive.id).livemode = false;
  const unpaid = paid(ARRIVED, { payment: "unpaid", metadata: { email: "unpaid@example.com", phone: "+1 646 555 3002" }, customer: { email: "unpaid@example.com" } });
  const full = paid(ARRIVED, { metadata: { email: "full@example.com", phone: "+1 646 555 3003" }, customer: { email: "full@example.com" } });
  refund(full, full.amount_total);
  const half = paid(ARRIVED, { metadata: { email: "half@example.com", phone: "+1 646 555 3004" }, customer: { email: "half@example.com" } });
  refund(half, Math.ceil(half.amount_total / 2));
  const owner = paid(ARRIVED, { metadata: { email: "nycluxride@gmail.com", phone: "+1 646 555 3005" }, customer: { email: "nycluxride@gmail.com" } });
  await run();
  assert.equal(smtp.messages.length, 0);
  for (const session of [testMode, notLive, unpaid, full, half, owner]) assert.equal(stored(session)[MARK], undefined, session.id);
  for (const session of [testMode, notLive, unpaid]) assert.equal(reads(session).length, 0, session.id);
  assert.deepEqual(lines, ["reminders 2026-11-22 review-refunded 2 review-owner 1"]);
  setEnv(liveEnv(GCAL));
  const cancelled = paid(ARRIVED);
  const event = bookingEvents(stripe.sessions.get(cancelled.id))[0];
  google.events.set(event.id, { ...event, summary: `${CALENDAR.cancelled}${event.summary}` });
  await run();
  assert.equal(smtp.messages.length, 0);
  assert.deepEqual(lines, ["reminders 2026-11-22 review-cancelled 1"]);
  setEnv(liveEnv(GCAL));
  const kept = paid(ARRIVED);
  const live = bookingEvents(stripe.sessions.get(kept.id))[0];
  google.events.set(live.id, live);
  await run();
  assert.equal(smtp.messages.length, 1, "a ride whose event stands is asked");
});

await test("never when mail is off or set up wrong: no SMTP user or password means a quiet 204 with no Stripe call", async () => {
  for (const drop of ["SMTP_USER", "SMTP_PASS"]) {
    setEnv(liveEnv());
    delete process.env[drop];
    const ride = paid(ARRIVED);
    const res = await run();
    assert.equal(res.status, 204);
    assert.deepEqual([stripe.calls.length, smtp.sessions], [0, 0]);
    assert.equal(stored(ride)[MARK], undefined);
    assert.deepEqual(lines, ["reminders-off mail"]);
  }
  setEnv(liveEnv({ MAIL_FROM: "not an address" }));
  paid(ARRIVED);
  assert.equal((await run()).status, 500);
  assert.equal(smtp.sessions, 0);
});

await test("a failed send is retried by the catch-up run and lands once, a mark that cannot be saved sends nothing, and a reminder for tomorrow keeps its own mark", async () => {
  setEnv(liveEnv());
  const ride = paid(ARRIVED);
  smtp.behavior.auth = () => "535 5.7.8 Bad credentials";
  await run();
  assert.equal(smtp.messages.length, 0);
  assert.equal(marks(ride)[REVIEW].failed, 1);
  assert.deepEqual(lines, ["reminders 2026-11-22 review-failed 1"]);
  smtp.behavior = {};
  await run(CATCH_UP);
  assert.equal(smtp.messages.length, 1);
  assert.equal(marks(ride)[REVIEW].n, 2);
  assert.ok(marks(ride)[REVIEW].sent);
  setEnv(liveEnv());
  const filler = Object.fromEntries(Array.from({ length: 50 - Object.keys(ARRIVED.metadata).length }, (_, i) => [`x${i}`, "1"]));
  const full = paid(ARRIVED, { metadata: filler });
  assert.equal(Object.keys(stored(full)).length, 50);
  await run();
  assert.equal(smtp.messages.length, 0);
  assert.equal(stored(full)[MARK], undefined);
  assert.deepEqual(lines, ["reminders 2026-11-22 review-unmarked 1"]);
  setEnv(liveEnv());
  const done = paid(ROUND_ENDED, { metadata: { [MARK]: JSON.stringify({ a: { n: 1, at: "2026-11-14T21:30:00.000Z", sent: "2026-11-14T21:30:01.000Z", day: "2026-11-15" }, b: { n: 1, at: "2026-11-19T21:30:00.000Z", sent: "2026-11-19T21:30:01.000Z", day: YESTERDAY } }) } });
  const next = paid(TOMORROW_RIDE, { metadata: { email: "next@example.com", phone: "+1 646 555 4001" }, customer: { email: "next@example.com" } });
  await run();
  assert.equal(smtp.messages.length, 2);
  assert.deepEqual(Object.keys(marks(done)), ["a", "b", REVIEW]);
  assert.equal(marks(done).b.sent, "2026-11-19T21:30:01.000Z");
  assert.deepEqual(Object.keys(marks(next)), ["a"]);
  assert.ok(JSON.stringify(marks(done)).length < 500);
});

await test("the letter itself: a plain text and HTML pair with one heading, the brand band, no test notice, and the ride day of the last leg", () => {
  const letter = reviewLetter({ id: "cs_live_ReviewLetter0001a1B2c3D4e5F6", livemode: true, metadata: ROUND_ENDED.metadata, customer_details: { email: ANA.email, name: ANA.name } }, YESTERDAY);
  assert.equal(letter.kind, "review");
  assert.deepEqual(letter.to, [{ name: ANA.name, address: ANA.email }]);
  assert.equal(letter.subject, LATER.review.subject);
  assert.equal(letter.text, EXPECTED_TEXT);
  const { document } = new JSDOM(letter.html).window;
  assert.equal(document.querySelectorAll("h1").length, 1);
  assert.doesNotMatch(letter.html, /\[TEST\]|Test booking/);
  assert.match(letter.id, /^review\.[0-9a-f]{32}$/);
});

smtp.server.close();
if (failures) {
  process.stdout.write(`\n${failures} review email test(s) failed\n`);
  process.exit(1);
}
process.stdout.write("\nAll review email tests passed\n");
process.exit(0);
