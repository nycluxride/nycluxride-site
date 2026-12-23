import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, getCACertificates, setDefaultCACertificates } from "node:tls";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { MAIL, CALENDAR, CHECKOUT, TRACKING } from "../api/_copy.mjs";
import { sendReminders, MARK } from "../api/_remind.mjs";
import { changeLetter, reminderLetter, moveChanges, bookingEvents, refundChanges } from "../api/_mail.mjs";
import { moveEvents, updateEvents } from "../api/_calendar.mjs";
import { overlay, viewLegs, letterId, planEdit, changeLines, changeRows, pairsOf, countsOf, tripFields, driverLines, driverLegs, rideWarnings, reuseOf, websitePrice } from "../api/_edits.mjs";
import { signTicket, signRoute, routeRide, routeKey, freeKey } from "../api/_ticket.mjs";
import { payLetter, refundLetter, rideLine, differenceParams, descriptorOf, refundedNow } from "../api/_price-steps.mjs";
import { FLIGHT, readInput, resolveTrip, priceTrip, readSettings, bookingData, nycToUtc, placeMeta, pickupAt } from "../api/_trip.mjs";
import { payOf, priceFor, confirmMessage, payMessage, riderTexts, planNew, manualView, newWarnings } from "../api/_manual.mjs";
import { sessionParams } from "../api/_stripe.mjs";
import { withTables, FACTORY } from "../api/_book.mjs";
import { localById } from "../api/_places.mjs";

const RUN = new Date("2026-12-10T21:30:00.000Z");
const TOMORROW = "2026-12-11";
const CREATED = Math.floor(Date.parse("2026-12-01T15:00:00.000Z") / 1000);
const KEY = ["rk", "live", "51NlrRideEditsTestKeyOnly"].join("_");
const PORTAL = { url: "https://abcdefghijklmnopqrst.supabase.co", publishable: "sb_publishable_editsediteditsedits01", secret: ["sb", "secret", "editsediteditsedits01"].join("_"), issuer: "" };
const USER = "info@nycluxride.com";
const PASS = `pw-${createHash("sha256").update("ride edits smtp").digest("hex").slice(0, 16)}`;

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

const certDir = mkdtempSync(join(tmpdir(), "nlr-edits-test-"));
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
  const state = { messages: [] };
  const server = createServer({ key: TLS_KEY, cert: TLS_CERT }, (socket) => {
    socket.on("error", () => {});
    socket.setEncoding("latin1");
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
        } else if (verb === "AUTH") say("235 2.7.0 Accepted");
        else if (verb === "MAIL") {
          mail = { from: /<([^>]*)>/.exec(line)[1], to: [] };
          say("250 2.1.0 OK");
        } else if (verb === "RCPT") {
          mail.to.push(/<([^>]*)>/.exec(line)[1]);
          say("250 2.1.5 OK");
        } else if (verb === "DATA") {
          data = [];
          say("354 Go ahead");
        } else if (verb === "QUIT") {
          say("221 2.0.0 Bye");
          socket.end();
        } else say("250 2.0.0 OK");
      }
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(Object.assign(state, { server, port: server.address().port }))));
}

const decoded = (raw) => {
  const split = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, split).replace(/\r\n[ \t]/g, " ").replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=/gi, (m, d) => Buffer.from(d, "base64").toString("utf8"));
  const boundary = /boundary="([^"]+)"/.exec(head)[1];
  const parts = raw.slice(split + 4).split(`--${boundary}`).slice(1, -1).map((part) => {
    const cut = part.indexOf("\r\n\r\n");
    return { type: /Content-Type: ([^;\r\n]+)/i.exec(part.slice(0, cut))[1], text: Buffer.from(part.slice(cut + 4).replace(/\r\n/g, ""), "base64").toString("utf8") };
  });
  return { head, subject: /^Subject: (.*)$/m.exec(head)[1], id: /^Message-ID: (.*)$/mi.exec(head)[1], text: parts.find((p) => p.type === "text/plain").text };
};

const stripe = { sessions: new Map(), calls: [], refunds: new Map(), refunds403: false };
const portal = { rows: [], down: false, calls: 0 };
const google = { events: new Map(), calls: [] };
const answer = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (url, init = {}) => {
  const target = new URL(String(url));
  const method = init.method || "GET";
  const body = String(init.body || "");
  if (target.origin === PORTAL.url) {
    portal.calls += 1;
    if (portal.down) return answer(503, { message: "down" });
    if (target.pathname === "/rest/v1/rpc/ride_overlay") return answer(200, portal.rows);
    if (target.pathname === "/rest/v1/rpc/car_links") return answer(200, []);
    return answer(404, {});
  }
  if (target.hostname.endsWith("googleapis.com")) {
    if (target.origin === "https://sts.googleapis.com") return answer(200, { access_token: "ya29.sts-edits", token_type: "Bearer", expires_in: 3599 });
    if (target.origin === "https://iamcredentials.googleapis.com") return answer(200, { accessToken: "ya29.sa-edits", expireTime: "2026-12-10T23:00:00Z" });
    google.calls.push({ method, path: target.pathname, body: body ? JSON.parse(body) : null, match: new Headers(init.headers).get("if-match") });
    const id = decodeURIComponent((/\/events\/([^/]+)$/.exec(target.pathname) || [])[1] || "");
    if (method === "POST") {
      const event = JSON.parse(body);
      if (google.events.has(event.id)) return answer(409, { error: { code: 409 } });
      google.events.set(event.id, { ...event, etag: '"1"', status: "confirmed" });
      return answer(200, google.events.get(event.id));
    }
    const held = google.events.get(id);
    if (!held) return answer(404, { error: { code: 404 } });
    if (method === "GET") return answer(200, held);
    if (method === "PATCH") {
      const patch = JSON.parse(body);
      const next = { ...held, ...patch, extendedProperties: { private: { ...((held.extendedProperties || {}).private || {}), ...((patch.extendedProperties || {}).private || {}) } }, etag: `"${Number(held.etag.replace(/"/g, "")) + 1}"` };
      google.events.set(id, next);
      return answer(200, next);
    }
  }
  if (target.origin !== "https://api.stripe.com") throw new Error(`a request went to ${target.origin}`);
  stripe.calls.push({ method, path: target.pathname, search: target.search, body });
  if (method === "GET" && target.pathname === "/v1/refunds") {
    if (stripe.refunds403) return answer(403, { error: { type: "invalid_request_error", message: "The provided key does not have the required permissions for this endpoint." } });
    return answer(200, { object: "list", data: structuredClone(stripe.refunds.get(target.searchParams.get("payment_intent")) || []).reverse(), has_more: false });
  }
  if (method === "GET" && target.pathname === "/v1/checkout/sessions") {
    const list = [...stripe.sessions.values()].filter((s) => s.created >= Number(target.searchParams.get("created[gte]")) && s.created <= Number(target.searchParams.get("created[lte]")));
    return answer(200, { object: "list", data: structuredClone(list), has_more: false });
  }
  const one = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(target.pathname);
  if (one && method === "GET" && stripe.refunds403 && target.searchParams.getAll("expand[]").some((path) => /refunds/.test(path))) return answer(403, { error: { type: "invalid_request_error", message: "The provided key does not have the required permissions for this endpoint." } });
  if (one && method === "GET") return stripe.sessions.has(one[1]) ? answer(200, structuredClone(stripe.sessions.get(one[1]))) : answer(404, { error: { type: "invalid_request_error" } });
  if (one && method === "POST") {
    const session = stripe.sessions.get(one[1]);
    for (const [name, value] of new URLSearchParams(body)) {
      const m = /^metadata\[(.+)\]$/.exec(name);
      if (m) session.metadata[m[1]] = value;
    }
    return answer(200, structuredClone(session));
  }
  return answer(404, {});
};

let serial = 0;
function addSession({ date = TOMORROW, time = "14:30", refunds = [], amountRefunded = 0, metadata = {} } = {}) {
  serial += 1;
  const id = `cs_live_edits${String(serial).padStart(6, "0")}abcdef`;
  const ref = String(36000000 + serial);
  const session = {
    id, object: "checkout.session", status: "complete", payment_status: "paid", livemode: true, created: CREATED, amount_total: 25000, currency: "usd", client_reference_id: ref,
    customer_details: { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+12125550100" },
    payment_intent: { id: `pi_edits${serial}abcdef`, latest_charge: { id: `ch_edits${serial}`, amount: 25000, amount_refunded: amountRefunded } },
    metadata: {
      ref, service: "airport", direction: "from-airport", airport: "jfk", class: "suv", vehicle: "", from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118",
      zones: "from jfk, to manhattan", places: "from jfk-t4", date, time, pickup_at: new Date(`${date}T${time}:00-05:00`).toISOString(), passengers: "2, 1 large bag", flight: "DL 401", meet: "1",
      sign_name: "Ana Lopez", name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+12125550100", rider: "me", reach: "whatsapp", fare_cents: "20000", tax_cents: "2000", tip_cents: "3000", total_cents: "25000", tip_percent: "15",
      ...metadata,
    },
  };
  stripe.sessions.set(id, session);
  stripe.refunds.set(session.payment_intent.id, refunds.map((r) => ({ object: "refund", payment_intent: session.payment_intent.id, ...r })));
  return session;
}

const rowOf = (session, changes = {}) => ({
  id: `00000000-0000-4000-8000-${String(serial).padStart(12, "0")}`, session: session.id, ref: session.metadata.ref, v: 1, livemode: true,
  pickup_at: session.metadata.pickup_at, return_at: null, from_text: session.metadata.from_text, to_text: session.metadata.to_text, stop1_text: null, stop2_text: null,
  flight: "DL 401", return_flight: null, service: "airport", direction: "from-airport", airport: "jfk", car_class: "suv", vehicle: null, hours: null, passengers: 2,
  bags: "1 large bag", child_seats: null, dogs: null, meet_greet: true, sign_name: "Ana Lopez", rider_name: "Ana Lopez", rider_phone: "+12125550100",
  rider_email: "ana.lopez@example.com", passenger_name: null, passenger_phone: null, contact_by: "whatsapp", notes: null, ends: null, ...changes,
});

let smtp;
const mail = () => ({ host: "127.0.0.1", port: smtp.port, user: USER, pass: PASS, from: { name: "NYC LUX RIDE", address: USER }, owners: [], helo: "nycluxride.com" });
const run = (now = RUN, options = {}) => sendReminders({ now, key: KEY, mail: mail(), calendar: { off: true }, oidc: "", portal: PORTAL, ...options });
const reset = () => {
  stripe.sessions.clear();
  stripe.calls.length = 0;
  stripe.refunds.clear();
  stripe.refunds403 = false;
  portal.rows = [];
  portal.down = false;
  smtp.messages.length = 0;
  lines.length = 0;
};

smtp = await fakeSmtp();

await test("an edited ride moved into tomorrow is reminded with the new time and drop-off, and one moved away from tomorrow is not", async () => {
  reset();
  const moved = addSession({ date: "2026-12-14", metadata: { edited: "1" } });
  portal.rows.push(rowOf(moved, { pickup_at: "2026-12-11T20:15:00.000Z", to_text: "The Plaza, 768 5th Ave, New York, NY 10019", ends: { to: { zone: "manhattan", place: "ChIJplaza" } } }));
  const away = addSession({ metadata: { edited: "1" } });
  portal.rows.push(rowOf(away, { pickup_at: "2026-12-15T20:15:00.000Z" }));
  const plain = addSession();
  const result = await run();
  assert.deepEqual(result.counts, { sent: 2 });
  const letters = smtp.messages.map((m) => decoded(m.data));
  const mine = letters.find((l) => l.text.includes(moved.metadata.ref));
  assert.match(mine.text, /3:15 PM/);
  assert.match(mine.text, /The Plaza, 768 5th Ave/);
  assert.doesNotMatch(mine.text, /2:30 PM|350 5th Ave/);
  assert.ok(letters.some((l) => l.text.includes(plain.metadata.ref)));
  assert.ok(!letters.some((l) => l.text.includes(away.metadata.ref)));
  assert.equal(JSON.parse(stripe.sessions.get(moved.id).metadata[MARK]).a.day, TOMORROW);
  assert.equal(stripe.sessions.get(away.id).metadata[MARK], undefined);
});

await test("a ride reminded for Dec 9 and moved to Dec 12 is reminded again on the evening of Dec 11, and an unedited ride is never reminded twice", async () => {
  reset();
  const ride = addSession({ date: "2026-12-09", metadata: { edited: "1", [MARK]: JSON.stringify({ a: { n: 1, at: "2026-12-08T21:31:00.000Z", sent: "2026-12-08T21:31:05.000Z" } }) } });
  portal.rows.push(rowOf(ride, { pickup_at: "2026-12-12T19:30:00.000Z" }));
  const plain = addSession({ date: "2026-12-12", metadata: { [MARK]: JSON.stringify({ a: { n: 1, at: "2026-12-11T21:31:00.000Z", sent: "2026-12-11T21:31:05.000Z" } }) } });
  const eve = new Date("2026-12-11T21:30:00.000Z");
  assert.deepEqual((await run(eve)).counts, { sent: 1, done: 1 });
  const [letter] = smtp.messages.map((m) => decoded(m.data));
  assert.ok(letter.text.includes(ride.metadata.ref));
  assert.doesNotMatch(letter.text, new RegExp(plain.metadata.ref));
  const marks = JSON.parse(stripe.sessions.get(ride.id).metadata[MARK]);
  assert.deepEqual([marks.a.n, marks.a.day, Boolean(marks.a.sent)], [2, "2026-12-12", true]);
  assert.deepEqual((await run(eve)).counts, { done: 2 });
  assert.equal(smtp.messages.length, 1);
  const first = decoded(smtp.messages[0].data).id;
  assert.notEqual(first, `<${letterId("x", 1)}@nycluxride.com>`);
});

await test("when the overlay cannot be read, sessions flagged edited wait for the next run and every other session is reminded as today", async () => {
  reset();
  portal.down = true;
  const edited = addSession({ metadata: { edited: "1" } });
  const plain = addSession();
  const result = await run();
  assert.deepEqual(result.counts, { unchecked: 1, sent: 1 });
  assert.equal(stripe.sessions.get(edited.id).metadata[MARK], undefined);
  assert.ok(decoded(smtp.messages[0].data).text.includes(plain.metadata.ref));
  assert.ok(lines.some((line) => line.startsWith("reminders-overlay 503")));
  reset();
  assert.deepEqual((await sendReminders({ now: RUN, key: KEY, mail: mail(), calendar: { off: true }, oidc: "", portal: { off: true } })).counts, {});
  addSession({ metadata: { edited: "1" } });
  assert.deepEqual((await sendReminders({ now: RUN, key: KEY, mail: mail(), calendar: { off: true }, oidc: "", portal: { off: true } })).counts, { unchecked: 1 });
});

await test("a 60 percent refund from a price change still gets its reminder, a 60 percent Dashboard refund does not, and the reminder lists the refunds only for a session refunded by half or more", async () => {
  reset();
  const change = addSession({ amountRefunded: 15000, refunds: [{ id: "re_change1", amount: 15000, status: "succeeded", metadata: { kind: "price-change", ref: "1" } }] });
  const dashboard = addSession({ amountRefunded: 15000, refunds: [{ id: "re_dash1", amount: 15000, status: "succeeded", metadata: {} }] });
  const small = addSession({ amountRefunded: 5000, refunds: [{ id: "re_small1", amount: 5000, status: "succeeded", metadata: {} }] });
  const result = await run();
  assert.deepEqual(result.counts, { sent: 2, refunded: 1 });
  const letters = smtp.messages.map((m) => decoded(m.data).text);
  assert.ok(letters.some((text) => text.includes(change.metadata.ref)) && letters.some((text) => text.includes(small.metadata.ref)));
  assert.equal(stripe.sessions.get(dashboard.id).metadata[MARK], undefined);
  const reads = stripe.calls.filter((c) => c.method === "GET" && c.path.startsWith("/v1/checkout/sessions/"));
  assert.ok(reads.length >= 3 && reads.every((c) => new URLSearchParams(c.search).getAll("expand[]").join() === "payment_intent.latest_charge"));
  assert.deepEqual(stripe.calls.filter((c) => c.path === "/v1/refunds").map((c) => new URLSearchParams(c.search).get("payment_intent")).sort(), [change.payment_intent.id, dashboard.payment_intent.id].sort());
});

await test("with Refunds not readable on the key, a ride with no refund is still reminded and a 60 percent price change refund counts as refunded, the rule of today", async () => {
  reset();
  stripe.refunds403 = true;
  const plain = addSession();
  const change = addSession({ amountRefunded: 15000, refunds: [{ id: "re_change2", amount: 15000, status: "succeeded", metadata: { kind: "price-change", ref: "2" } }] });
  const result = await run();
  assert.deepEqual(result.counts, { sent: 1, refunded: 1 });
  assert.ok(decoded(smtp.messages[0].data).text.includes(plain.metadata.ref));
  assert.equal(stripe.sessions.get(change.id).metadata[MARK], undefined);
  assert.deepEqual(stripe.calls.filter((c) => c.path === "/v1/refunds").map((c) => new URLSearchParams(c.search).get("payment_intent")), [change.payment_intent.id]);
});

await test("a full refund made only of price change refunds keeps its calendar title with the partly refunded note and its reminder, and a full refund with a Dashboard part is renamed CANCELLED as today", async () => {
  reset();
  google.events.clear();
  google.calls.length = 0;
  const settings = { calendar: "c_0a1b2c3d4e5f@group.calendar.google.com", account: "nlr-calendar@nlr-test-000000.iam.gserviceaccount.com", audience: "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/nycluxride" };
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const oidc = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://oidc.vercel.com/nlr", sub: "owner:nlr:project:site:environment:production" })}.${Buffer.from("edits test signature").toString("base64url")}`;
  const change = addSession({ amountRefunded: 25000, refunds: [{ id: "re_changeall", amount: 25000, status: "succeeded", metadata: { kind: "price-change", ref: "3" } }] });
  const mixed = addSession({ amountRefunded: 25000, refunds: [{ id: "re_changepart", amount: 5000, status: "succeeded", metadata: { kind: "price-change", ref: "4" } }, { id: "re_dashrest", amount: 20000, status: "succeeded", metadata: {} }] });
  const dashboard = addSession({ amountRefunded: 25000, refunds: [{ id: "re_dashall", amount: 25000, status: "succeeded", metadata: {} }] });
  const parts = new Map([[change, 25000], [mixed, 5000], [dashboard, 0]]);
  for (const [session, cents] of parts) {
    const [event] = bookingEvents(session);
    google.events.set(event.id, { ...event, etag: '"1"', status: "confirmed" });
    assert.equal(await updateEvents(settings, refundChanges(session, { ...session.payment_intent.latest_charge, refunded: true }, CREATED + 86400, cents), oidc, session.metadata.ref), "done");
  }
  const [kept] = bookingEvents(change);
  assert.equal(google.events.get(kept.id).summary, kept.summary);
  assert.match(google.events.get(kept.id).description, /^Partly refunded \$250\.00 of \$250\.00 on Dec 2, 2026\.\n/);
  for (const session of [mixed, dashboard]) {
    const [event] = bookingEvents(session);
    assert.equal(google.events.get(event.id).summary, `${CALENDAR.cancelled}${event.summary}`);
    assert.match(google.events.get(event.id).description, /^Cancelled and refunded \$250\.00 on Dec 2, 2026\.\n/);
  }
  const result = await run(RUN, { calendar: settings, oidc });
  assert.deepEqual(result.counts, { sent: 1, refunded: 2 });
  assert.equal(smtp.messages.length, 1);
  assert.ok(decoded(smtp.messages[0].data).text.includes(change.metadata.ref));
  assert.equal(JSON.parse(stripe.sessions.get(change.id).metadata[MARK]).a.day, TOMORROW);
  const [plain] = refundChanges(change, { ...change.payment_intent.latest_charge, refunded: true }, CREATED);
  assert.equal(plain.edit({ summary: kept.summary, description: "" }).summary, `${CALENDAR.cancelled}${kept.summary}`);
});

await test("a Dashboard refund of part of the card followed by a price change refund that empties it keeps the calendar title and the reminder, even when the Dashboard part was half or more, and a price change refund followed by a Dashboard refund of the rest is a cancellation", async () => {
  reset();
  google.events.clear();
  google.calls.length = 0;
  const settings = { calendar: "c_0a1b2c3d4e5f@group.calendar.google.com", account: "nlr-calendar@nlr-test-000000.iam.gserviceaccount.com", audience: "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/nycluxride" };
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const oidc = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://oidc.vercel.com/nlr", sub: "owner:nlr:project:site:environment:production" })}.${Buffer.from("edits test signature").toString("base64url")}`;
  const change = { kind: "price-change", ref: "5" };
  const some = addSession({ amountRefunded: 25000, refunds: [{ id: "re_dashsome", amount: 3500, status: "succeeded", metadata: {} }, { id: "re_changerest", amount: 21500, status: "succeeded", metadata: change }] });
  const most = addSession({ amountRefunded: 25000, refunds: [{ id: "re_dashmost", amount: 15000, status: "succeeded", metadata: {} }, { id: "re_changelast", amount: 10000, status: "succeeded", metadata: change }] });
  const cancel = addSession({ amountRefunded: 25000, refunds: [{ id: "re_changefirst", amount: 5000, status: "succeeded", metadata: change }, { id: "re_dashlast", amount: 20000, status: "succeeded", metadata: {} }] });
  for (const [session, part] of [[some, 25000], [most, 25000], [cancel, 5000]]) {
    const charge = { ...session.payment_intent.latest_charge, payment_intent: session.payment_intent.id, refunded: true };
    const counted = await refundedNow(charge, KEY, {});
    assert.deepEqual(counted, { cents: 25000, change: part }, session.metadata.ref);
    const [event] = bookingEvents(session);
    google.events.set(event.id, { ...event, etag: '"1"', status: "confirmed" });
    assert.equal(await updateEvents(settings, refundChanges(session, charge, CREATED + 86400, counted.change), oidc, session.metadata.ref), "done");
  }
  for (const session of [some, most]) {
    const [event] = bookingEvents(session);
    assert.equal(google.events.get(event.id).summary, event.summary);
    assert.match(google.events.get(event.id).description, /^Partly refunded \$250\.00 of \$250\.00 on Dec 2, 2026\.\n/);
  }
  const [gone] = bookingEvents(cancel);
  assert.equal(google.events.get(gone.id).summary, `${CALENDAR.cancelled}${gone.summary}`);
  const result = await run(RUN, { calendar: settings, oidc });
  assert.deepEqual(result.counts, { sent: 2, refunded: 1 });
  const letters = smtp.messages.map((m) => decoded(m.data).text);
  for (const session of [some, most]) assert.ok(letters.some((text) => text.includes(session.metadata.ref)), session.metadata.ref);
  assert.equal(stripe.sessions.get(cancel.id).metadata[MARK], undefined);
});

await test("the change letter carries the new details of the touched legs only, a Message-ID from the booking and the edit number, no money, and plain copy", async () => {
  reset();
  const session = addSession({ date: "2026-12-14", metadata: { return_date: "2026-12-16", return_time: "09:00", return_flight: "DL 402" } });
  const row = rowOf(session, { pickup_at: "2026-12-14T21:00:00.000Z", return_at: "2026-12-16T15:00:00.000Z", return_flight: "DL 402", passenger_name: "Leila Lopez", passenger_phone: "+12125550188" });
  const view = overlay(session, row);
  const out = changeLetter(view, viewLegs([1]), letterId("booking-a", 3));
  assert.equal(out.subject, `Your ride is changed: Mon Dec 14, 4:00 PM, trip ${session.metadata.ref}`);
  assert.equal(out.id, letterId("booking-a", 3));
  assert.notEqual(letterId("booking-a", 3), letterId("booking-a", 4));
  assert.match(out.text, /^Your ride is changed\n\nHere are the new details for trip \d{8}\./m);
  assert.match(out.text, /Questions\? Reply to this email or call \+1 \(646\) 775-0556\./);
  assert.doesNotMatch(out.text, /\$\s?\d|250\.00|Paid/);
  assert.doesNotMatch(out.text, /Return ride/);
  assert.match(out.text, /Leila Lopez/);
  const both = changeLetter(view, viewLegs([1, 2]), letterId("booking-a", 3));
  assert.match(both.text, /Return/);
  for (const copy of [MAIL.changed, MAIL.pay, MAIL.refund]) for (const text of Object.values(copy)) {
    assert.doesNotMatch(text, /[–—]/, text);
    assert.doesNotMatch(text, /[A-Za-z] ?; [A-Za-z]/, text);
  }
});

await test("the pay letter and the refund letter say the new price, what was paid, the Stripe link, when the link stops working and the bank time, with stable Message-IDs and the test notice on test bookings", () => {
  const pay = payLetter({ to: "ana.lopez@example.com", name: "Ana Lopez", test: true, ref: "36000001", price: 29000, paid: 25000, owed: 4000, url: "https://checkout.stripe.com/c/pay/cs_test_abc", payment: 17, until: "2026-12-10T03:30:00.000Z" });
  assert.equal(pay.subject, `${MAIL.test}Pay the difference for trip 36000001`);
  assert.match(pay.text, /Your ride changed\. The new price is \$290\.00\. You paid \$250\.00\./);
  assert.match(pay.text, /Pay \$40\.00: https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_abc/);
  assert.match(pay.text, /This link works until Wed, Dec 9, 10:30 PM New York time\. Stripe emails your receipt\./);
  assert.match(pay.html, /href="https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_abc"/);
  assert.equal(pay.id, payLetter({ to: "x@example.com", ref: "36000001", price: 1, paid: 1, owed: 1, url: "u", payment: 17, until: "2026-12-11T15:00:00.000Z" }).id);
  const back = refundLetter({ to: "ana.lopez@example.com", name: "Ana Lopez", test: false, ref: "36000001", amount: 3000, seed: "refund 9" });
  assert.equal(back.subject, "Refund for trip 36000001");
  assert.match(back.text, /We refunded \$30\.00 to the card you paid with\. Banks take 5 to 10 business days to show it\./);
  assert.doesNotMatch(back.text, new RegExp(MAIL.testNote[0]));
});

await test("the pay letter names the ride and its reference over the new price, its one button is the Stripe link in ink with cream text and 44 px tall, the line under it says the page is Stripe's, and a refund letter has no button", () => {
  const booking = { ref: "36000001", pickup_at: "2026-12-21T17:40:00Z", from_text: "John F. Kennedy (JFK), Terminal 4", direction: "from-airport", airport: "jfk", ends: null };
  assert.deepEqual([
    booking,
    { ...booking, from_text: "350 5th Ave, New York, NY 10118, USA", direction: "to-airport" },
    { ...booking, from_text: "Teterboro (TEB), Signature Flight Support", direction: null, airport: null, ends: { from: { zone: "teb", place: "teb-signature" } } },
    { ...booking, pickup_at: "2026-07-01T04:30:00Z" },
  ].map(rideLine), [
    "Mon, Dec 21, 12:40 PM from JFK. Reference 36000001.",
    "Mon, Dec 21, 12:40 PM from 350 5th Ave. Reference 36000001.",
    "Mon, Dec 21, 12:40 PM from Teterboro (TEB). Reference 36000001.",
    "Wed, Jul 1, 12:30 AM from JFK. Reference 36000001.",
  ]);
  const pay = payLetter({ to: "ana.lopez@example.com", name: "Ana Lopez", test: false, ref: "36000001", ride: rideLine(booking), price: 29000, paid: 25000, owed: 4000, url: "https://checkout.stripe.com/c/pay/cs_test_abc", payment: 17, until: "2026-12-10T03:30:00.000Z" });
  assert.deepEqual(pay.text.split("\n\n").slice(0, 5), [
    "Pay the difference",
    "Mon, Dec 21, 12:40 PM from JFK. Reference 36000001.",
    "Your ride changed. The new price is $290.00. You paid $250.00.",
    "Pay $40.00: https://checkout.stripe.com/c/pay/cs_test_abc",
    "Opens a Stripe payment page. This link works until Wed, Dec 9, 10:30 PM New York time. Stripe emails your receipt.",
  ]);
  const button = /<table role="presentation" style="[^"]*"><tr><td style="([^"]*)"><a href="https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_abc" style="([^"]*)">Pay \$40\.00<\/a><\/td><\/tr><\/table>\n<p style="[^"]*">Opens a Stripe payment page\. This link works until /.exec(pay.html);
  assert.ok(button, pay.html);
  assert.ok(button[1].includes("background-color:#0F1319") && button[2].includes("color:#FBF8F2") && button[2].includes("text-decoration:none"), button.join(" | "));
  assert.ok(button[2].includes("display:inline-block;padding:12px 24px;font-size:16px;line-height:20px"), "12 + 20 + 12 is 44 px");
  assert.equal(pay.html.split("https://checkout.stripe.com/").length, 2, "the link once");
  assert.doesNotMatch(pay.html, /<ul/);
  const typed = payLetter({ to: "ana.lopez@example.com", name: "Ana Lopez", test: false, ref: "36000001", ride: rideLine({ ...booking, from_text: '<a href="https://x.example">5</a> Main St, Queens', direction: null, airport: null }), price: 29000, paid: 25000, owed: 4000, url: 'https://checkout.stripe.com/c/pay/cs_test_abc?a=1&b="><b>', payment: 17, until: "2026-12-10T03:30:00.000Z" }).html;
  const safe = (text) => text.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  assert.ok(typed.includes(safe('from <a href="https://x.example">5</a> Main St. Reference 36000001.')) && typed.includes(`<a href="${safe('https://checkout.stripe.com/c/pay/cs_test_abc?a=1&b="><b>')}" style="`), typed.slice(typed.indexOf("<h1")));
  assert.doesNotMatch(refundLetter({ to: "ana.lopez@example.com", ref: "36000001", amount: 3000, seed: "refund 9" }).html, /role="presentation"/);
});

await test("a difference Checkout Session pays only the difference by card, saves the card for later charges with the terms box of the main Checkout, and carries the booking's descriptor, the payment id in its metadata and a success page under the portal", () => {
  const params = differenceParams({ ref: "36000001", cents: 4000, price: 29000, paid: 25000, email: "ana.lopez@example.com", suffix: descriptorOf({ service: "airport", airport: "jfk", pickup_at: "2026-12-09T20:00:00Z" }), booking: "cs_live_original0001", step: 5, payment: 17, origin: "https://www.nycluxride.com", now: Date.parse("2026-12-08T12:00:00Z") });
  const get = (name) => params.get(name);
  assert.deepEqual([get("mode"), get("ui_mode"), get("submit_type"), get("allowed_payment_method_types[0]"), get("adaptive_pricing[enabled]")], ["payment", "hosted_page", "pay", "card", "false"]);
  assert.deepEqual([get("line_items[0][price_data][unit_amount]"), get("line_items[0][price_data][product_data][name]"), get("line_items[0][price_data][product_data][description]")], ["4000", "Ride change for trip 36000001", "New price $290.00. Paid before $250.00."]);
  assert.equal(get("payment_intent_data[statement_descriptor_suffix]"), "JFK DEC09");
  assert.deepEqual(["kind", "ref", "booking", "step", "payment", "price_cents", "before_cents"].map((k) => get(`metadata[${k}]`)), ["difference", "36000001", "cs_live_original0001", "5", "17", "29000", "25000"]);
  assert.equal(get("payment_intent_data[metadata][payment]"), "17");
  assert.equal(get("success_url"), "https://www.nycluxride.com/portal/paid");
  assert.equal(get("cancel_url"), null);
  assert.equal(get("customer_creation"), "always");
  assert.equal(get("payment_intent_data[setup_future_usage]"), "off_session");
  assert.deepEqual([get("consent_collection[terms_of_service]"), get("consent_collection[payment_method_reuse_agreement][position]"), get("custom_text[terms_of_service_acceptance][message]")], ["required", "auto", CHECKOUT.terms]);
  assert.ok(Number(get("expires_at")) - Date.parse("2026-12-08T12:00:00Z") / 1000 <= 86400);
  const kept = new URLSearchParams([...params].filter(([name]) => !/email/.test(name)));
  assert.doesNotMatch(kept.toString(), /Ana|Lopez|5th|phone|example/i);
  assert.deepEqual([...params].filter(([, value]) => /example/.test(value)).map(([name]) => name), ["customer_email", "payment_intent_data[receipt_email]"]);
});

await test("calendar moves patch the right event with the new start, end and place, add a leg 2 event for a new return, prefix a removed return with Cancelled, skip a second run by its edit number and leave a hand deleted event alone", async () => {
  reset();
  google.events.clear();
  google.calls.length = 0;
  const settings = { calendar: "c_0a1b2c3d4e5f@group.calendar.google.com", account: "nlr-calendar@nlr-test-000000.iam.gserviceaccount.com", audience: "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/nycluxride" };
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const oidc = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://oidc.vercel.com/nlr", sub: "owner:nlr:project:site:environment:production" })}.${Buffer.from("edits test signature").toString("base64url")}`;
  const session = addSession({ date: "2026-12-14", metadata: { return_date: "2026-12-16", return_time: "09:00" } });
  const [out, back] = bookingEvents(session);
  google.events.set(out.id, { ...out, description: `${CALENDAR.partlyRefunded.replace("{amount}", "$10.00").replace("{total}", "$250.00").replace("{date}", "Dec 8, 2026")}\n${out.description}`, etag: '"1"', status: "confirmed" });
  google.events.set(back.id, { ...back, etag: '"1"', status: "confirmed" });
  const view = overlay(session, rowOf(session, { pickup_at: "2026-12-14T22:00:00.000Z", return_at: "2026-12-16T15:00:00.000Z", to_text: "The Plaza, 768 5th Ave, New York, NY 10019" }));
  assert.equal(await moveEvents(settings, moveChanges(view, 2), oidc, "test"), "done");
  const moved = google.events.get(out.id);
  assert.equal(moved.start.dateTime, "2026-12-14T22:00:00.000Z");
  assert.equal(moved.extendedProperties.private.nlrEdit, "2");
  assert.match(moved.description, /^Partly refunded/);
  assert.match(moved.description, /The Plaza/);
  assert.ok(google.calls.some((c) => c.method === "PATCH" && c.match === '"1"'));
  const before = google.calls.length;
  assert.equal(await moveEvents(settings, moveChanges(view, 2), oidc, "test"), "done");
  assert.deepEqual(google.calls.slice(before).filter((c) => c.method === "PATCH").map((c) => c.path), []);
  const removed = overlay(session, rowOf(session, { return_at: null }));
  assert.equal(await moveEvents(settings, moveChanges(removed, 3), oidc, "test"), "done");
  assert.ok(google.events.get(back.id).summary.startsWith(CALENDAR.cancelled));
  const single = addSession({ date: "2026-12-20" });
  const [lone] = bookingEvents(single);
  google.events.set(lone.id, { ...lone, etag: '"1"', status: "confirmed" });
  const added = overlay(single, rowOf(single, { return_at: "2026-12-22T15:00:00.000Z" }));
  assert.equal(await moveEvents(settings, moveChanges(added, 1), oidc, "test"), "done");
  assert.ok(google.events.has(lone.id.replace(/a([0-9a-f]{16})$/, "b$1")));
  google.events.set(lone.id, { ...google.events.get(lone.id), status: "cancelled" });
  const seen = google.calls.length;
  assert.equal(await moveEvents(settings, moveChanges(added, 5), oidc, "test"), "done");
  assert.deepEqual(google.calls.slice(seen).filter((c) => c.method !== "GET" && c.path.endsWith(lone.id)), []);
  assert.equal(google.events.get(lone.id).status, "cancelled");
});

await test("the overlay gives the reminder the portal's ride with the booked money, and edit planning keeps the website's own checks and text forms", () => {
  const session = addSession({ metadata: { discount: "WINTER10 2500", dogs: "1 small 2500" } });
  const view = overlay(session, rowOf(session, { dogs: "2 small", passengers: 4, bags: "2 large bags, 1 small bag", rider_email: "new@example.com" }));
  assert.equal(view.metadata.fare_cents, "20000");
  assert.equal(view.metadata.discount, "WINTER10 2500");
  assert.equal(view.metadata.dogs, "2 small 5000");
  assert.equal(view.metadata.passengers, "4, 2 large bags, 1 small bag");
  assert.equal(view.customer_details.email, "new@example.com");
  assert.equal(view.metadata.edited, "1");
  assert.deepEqual(countsOf("2 large bags, 1 small bag", ["large", "medium", "small"]), { large: 2, medium: 0, small: 1 });
  assert.equal(countsOf("a lot of bags", ["large", "medium", "small"]), null);
  assert.ok(FLIGHT.test("DL 401"));
  const booking = { id: "b1", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: "2026-12-14T19:30:00+00:00", booked_at: "2026-12-01T15:00:00+00:00", return_at: null, from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, legs: [{ leg: 1, status: null }], ends: null, rider_name: "Ana Lopez" };
  const plan = planEdit(booking, { fields: { time: "15:30", to: { text: "LaGuardia Terminal B" } } }, Date.parse("2026-12-08T12:00:00Z"));
  assert.deepEqual(Object.keys(plan.fields).sort(), ["direction", "pickup_at", "service", "to_text"]);
  assert.equal(plan.fields.direction, null);
  assert.equal(plan.fields.service, "distance");
  assert.deepEqual(changeLines(pairsOf(booking, plan.fields)), ["Pickup time 2:30 PM to 3:30 PM", "Drop-off 350 5th Ave, New York, NY 10118 to LaGuardia Terminal B"]);
  assert.throws(() => planEdit(booking, { fields: { to: { text: "Some street I typed" } } }), /place-pick/);
  assert.throws(() => planEdit(booking, { fields: { flight: "not a flight" } }), /flight/);
  assert.throws(() => planEdit(booking, { fields: { notes: "x" }, extra: true }) && planEdit(booking, { fields: {} }), /no-change/);
});

await test("the overlay takes a changed place only with the seal the portal made for it, so a place written straight into the database gets no ticket for the website price", () => {
  process.env.PLACE_TICKET_SECRET = "ride-edits-site-ticket-secret-0123456789ab";
  try {
    const session = addSession();
    const booking = { id: "b2", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: "2026-12-14T19:30:00+00:00", booked_at: "2026-12-01T15:00:00+00:00", return_at: null, from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, legs: [{ leg: 1, status: null }], ends: null, rider_name: "Ana Lopez" };
    const text = "The Plaza, 768 5th Ave, New York, NY 10019";
    const plan = planEdit(booking, { fields: { to: { text, ticket: signTicket("ChIJplazahotel", "manhattan", text, Date.parse("2026-12-08T12:00:00Z")) } } }, Date.parse("2026-12-08T12:00:00Z"));
    assert.match(plan.ends.to.seal, /^[A-Za-z0-9_-]{43}$/);
    const sealed = overlay(session, rowOf(session, { to_text: text, ends: plan.ends }));
    assert.match(sealed.metadata.zones, /\bto manhattan\b/);
    assert.match(sealed.metadata.places, /\bto ChIJplazahotel\b/);
    assert.ok(tripFields(sealed, Date.parse("2026-12-08T12:00:00Z")).to_ticket);
    const forged = overlay(session, rowOf(session, { to_text: "Montauk Point", ends: { to: { zone: "manhattan", place: "anything" } } }));
    assert.doesNotMatch(forged.metadata.zones || "", /\bto /);
    assert.doesNotMatch(forged.metadata.places || "", /\bto /);
    assert.equal(tripFields(forged).to_ticket, undefined);
    const moved = overlay(session, rowOf(session, { to_text: "Montauk Point", ends: plan.ends }));
    assert.doesNotMatch(moved.metadata.zones || "", /\bto /);
    const typed = overlay(session, rowOf(session, { from_text: "Montauk Point" }));
    assert.doesNotMatch(typed.metadata.zones || "", /\bfrom /);
    assert.equal(tripFields(typed).from_id, undefined);
    const kept = overlay(session, rowOf(session));
    assert.match(kept.metadata.zones, /from jfk/);
    assert.equal(tripFields(kept).from_id, "jfk-t4");
  } finally {
    delete process.env.PLACE_TICKET_SECRET;
  }
});

await test("a moved day reads Pickup day and time, and an added or removed return reads Return ride with None", () => {
  const pairs = { pickup_at: ["2026-12-14T19:30:00+00:00", "2026-12-15T19:30:00+00:00"], return_at: [null, "2026-12-17T23:00:00+00:00"] };
  assert.deepEqual(changeRows(pairs).map((row) => `${row.label} ${row.old} to ${row.new}`), ["Pickup day and time Mon, Dec 14, 2:30 PM to Tue, Dec 15, 2:30 PM", "Return ride None to Thu, Dec 17, 6:00 PM"]);
  assert.deepEqual(changeLines({ return_at: ["2026-12-17T23:00:00+00:00", null] }), ["Return ride Thu, Dec 17, 6:00 PM to None"]);
  assert.deepEqual(changeLines({ pickup_at: ["2026-12-14T19:30:00+00:00", "2026-12-14T20:30:00+00:00"] }), ["Pickup time 2:30 PM to 3:30 PM"]);
});

await test("the change letter shows the child seats and pets of the ride", () => {
  const session = addSession();
  const view = overlay(session, rowOf(session, { child_seats: "1 infant", dogs: "1 small" }));
  const out = changeLetter(view, viewLegs([1]), letterId("booking-c", 1));
  assert.match(out.text, /^Child seats: 1 infant seat$/m);
  assert.match(out.text, /^Pets: 1 small dog$/m);
});

await test("a removed return makes a letter that says the return is cancelled, alone with its own subject or under the new outbound details, and a driver gets no line for a rider email or contact change", () => {
  const session = addSession({ date: "2026-12-14" });
  const view = overlay(session, rowOf(session, { pickup_at: "2026-12-14T21:00:00.000Z", return_at: null }));
  const alone = changeLetter(view, viewLegs([]), letterId("booking-d", 2), ["2026-12-16", "09:00"]);
  assert.equal(alone.subject, `Your return ride is cancelled, trip ${session.metadata.ref}`);
  assert.match(alone.text, /^Your return ride on Wed Dec 16, 9:00 AM is cancelled\.$/m);
  assert.doesNotMatch(alone.text, /Your trip|Pickup:/);
  const both = changeLetter(view, viewLegs([1]), letterId("booking-d", 2), ["2026-12-16", "09:00"]);
  assert.equal(both.subject, `Your ride is changed: Mon Dec 14, 4:00 PM, trip ${session.metadata.ref}`);
  assert.match(both.text, /^Your return ride on Wed Dec 16, 9:00 AM is cancelled\.$/m);
  assert.match(both.text, /^Your trip$/m);
  const booking = { id: "b2", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: "2026-12-14T19:30:00+00:00", booked_at: "2026-12-01T15:00:00+00:00", return_at: null, from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, ends: null, rider_name: "Ana Lopez", rider_email: "ana@example.com", contact_by: "whatsapp",
    legs: [{ leg: 1, status: "assigned", assignment_id: "a1", driver_id: "d1", driver: "Omar Haddad", driver_phone: "+13475550101", link_issued_at: "2026-12-10T11:00:00Z" }] };
  const at = Date.parse("2026-12-08T12:00:00Z");
  const contact = planEdit(booking, { fields: { rider_email: "new@example.com", contact_by: "call" } }, at);
  assert.deepEqual([contact.legs, driverLegs(contact), driverLines(booking, contact, {}, at)], [[1], [], []]);
  const notes = planEdit(booking, { fields: { notes: "Gate C" } }, at);
  assert.deepEqual(driverLegs(notes), [1]);
  assert.deepEqual(driverLines(booking, notes, {}, at).map((line) => line.text), ["Omar sees it when he opens his ride link. Send him the message after you save."]);
});

await test("the Edit review gives the far link note, Send code again and a new link once the link goes 7 days without being opened, with no he or his, for a link made more than 6 days before the ride only when that leg's pickup time changed, and never the old note that the link may stop", () => {
  const warn = (name) => `If the code runs out before ${name} opens the link, press Send code again. If the link then goes 7 days without being opened, make a new link.`;
  const far = /Send code again|7 days|may stop|on the day/;
  const leg = (n, made) => ({ leg: n, status: "assigned", assignment_id: `a${n}`, driver_id: `d${n}`, driver: n === 1 ? "Omar Haddad" : "Bilal Noor", driver_phone: "+13475550101", link_issued_at: made });
  const booking = { id: "b9", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: "2026-12-24T19:30:00+00:00", booked_at: "2026-12-01T15:00:00+00:00", return_at: "2026-12-28T15:00:00+00:00",
    from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", flight: "B6 1234", return_flight: "DL 402", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, ends: null, rider_name: "Ana Lopez", rider_email: "ana@example.com", contact_by: "whatsapp",
    legs: [leg(1, "2026-12-09T15:00:00Z"), leg(2, "2026-12-09T15:00:00Z")] };
  const at = Date.parse("2026-12-09T15:01:00Z");
  const texts = (fields) => driverLines(booking, planEdit(booking, { fields }, at), {}, at).map((line) => line.text);
  for (const fields of [{ flight: "B6 9999" }, { notes: "Gate C" }, { passengers: 3 }, { return_flight: "DL 999" }]) assert.ok(!texts(fields).some((text) => far.test(text)), JSON.stringify(fields));
  assert.ok(texts({ time: "16:30" }).includes(warn("Omar")));
  assert.ok(!texts({ time: "16:30" }).includes(warn("Bilal")));
  assert.ok(texts({ return_time: "12:00" }).includes(warn("Bilal")));
  assert.ok(!texts({ return_time: "12:00" }).includes(warn("Omar")));
  assert.deepEqual(texts({ time: "16:30" }).filter((text) => far.test(text)), [warn("Omar")]);
  assert.deepEqual(texts({ return_time: "12:00" }).filter((text) => far.test(text)), [warn("Bilal")]);
  for (const text of [...texts({ time: "16:30" }), ...texts({ return_time: "12:00" })].filter((line) => far.test(line))) assert.doesNotMatch(text, /\b(he|his|him)\b/i);
  const near = { ...booking, legs: [leg(1, "2026-12-22T15:00:00Z"), leg(2, "2026-12-25T15:00:00Z")] };
  assert.ok(!driverLines(near, planEdit(near, { fields: { time: "16:30", return_time: "12:00" } }, at), {}, at).some((line) => far.test(line.text)));
});

await test("Fix the record warns when the new pickup is in the past and more than 2 hours from the old one, and Edit ride asks for the same ride tick when two of the rider, a finished ride and the ride itself change, as the Dec 12 edit did", () => {
  const at = Date.parse("2026-12-12T21:37:00Z");
  const done = { id: "b12", state: "confirmed", service: "distance", direction: null, airport: null, pickup_at: "2026-12-12T08:10:00+00:00", booked_at: "2026-12-11T12:57:00+00:00", return_at: null,
    from_text: "200 Park Ave, New York, NY 10166", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, ends: null,
    rider_name: "Ana Lopez", rider_phone: "+12125550143", rider_email: "ana@example.com", contact_by: "whatsapp", legs: [{ leg: 1, status: "completed" }] };
  const open = { ...done, legs: [{ leg: 1, status: "assigned" }] };
  const round = { ...done, return_at: "2026-12-12T14:00:00+00:00", legs: [{ leg: 1, status: "completed" }, { leg: 2, status: "completed" }] };
  const plan = (b, fields) => planEdit(b, { fields }, at);
  const warns = (b, fields) => rideWarnings(b, plan(b, fields), at);
  const reuse = (b, fields) => reuseOf(b, plan(b, fields));
  const rider = { rider_name: "Grace Park", rider_phone: "+19175550177" };
  assert.deepEqual(warns(done, { time: "07:35" }), ["The new pickup time is in the past. Check AM or PM."]);
  assert.deepEqual(warns(done, { time: "05:11" }), ["The new pickup time is in the past. Check AM or PM."]);
  for (const time of ["05:10", "04:00", "02:00", "19:35"]) assert.deepEqual(warns(done, { time }), [], time);
  assert.deepEqual(warns(done, { notes: "Paid tolls in cash" }), []);
  assert.deepEqual(warns(round, { return_time: "04:00" }), ["The new return time is in the past. Check AM or PM."]);
  assert.deepEqual(warns(open, { time: "07:35" }), ["The new pickup time is in the past."]);
  assert.equal(reuse(done, { time: "07:35", ...rider, to: { text: "LaGuardia Terminal B" }, flight: "B6 1416", passenger_name: "Leo Park", notes: "Child seat" }), true);
  for (const fields of [rider, { rider_name: "Ana M Lopez" }, { rider_phone: "+19175550177" }, { time: "07:35" }, { time: "06:10" }, { to: { text: "LaGuardia Terminal B" } }, { date: "2026-12-13" }]) assert.equal(reuse(done, fields), true, JSON.stringify(fields));
  for (const fields of [{ notes: "Paid tolls in cash" }, { time: "06:09" }, { flight: "B6 1416" }, { rider_email: "grace@example.com" }, { passenger_name: "Leo Park" }]) assert.equal(reuse(done, fields), false, JSON.stringify(fields));
  for (const fields of [{ ...rider, to: { text: "LaGuardia Terminal B" } }, { rider_name: "Grace Park", time: "06:10" }, { rider_phone: "+19175550177", from: { text: "JFK Terminal 4" } }]) assert.equal(reuse(open, fields), true, JSON.stringify(fields));
  for (const fields of [rider, { rider_name: "Grace Park", time: "06:09" }, { time: "07:35", to: { text: "LaGuardia Terminal B" } }, { rider_email: "grace@example.com", to: { text: "LaGuardia Terminal B" } }]) assert.equal(reuse(open, fields), false, JSON.stringify(fields));
});

await test("the confirmed page answers unknown for a difference session and sends no booking email", async () => {
  reset();
  process.env.STRIPE_SECRET_KEY = ["sk", "test", "editsediteditseditsedits"].join("_");
  const id = "cs_test_diffpaid000001abcdef";
  stripe.sessions.set(id, { id, object: "checkout.session", status: "complete", payment_status: "paid", livemode: false, amount_total: 4000, currency: "usd", mode: "payment", created: CREATED, metadata: { kind: "difference", ref: "36000001", payment: "17", booking: "cs_test_original0001" } });
  const { GET } = await import("../api/book.mjs");
  const res = await GET(new Request(`https://www.nycluxride.com/api/book?session_id=${id}`, { headers: { "sec-fetch-site": "same-origin", "x-real-ip": "10.9.9.9" } }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { kind: "unknown" });
  assert.equal(smtp.messages.length, 0);
  assert.deepEqual(stripe.calls.filter((c) => c.method === "POST"), []);
  delete process.env.STRIPE_SECRET_KEY;
});

await test("a Stripe refund the changed ride explains keeps tomorrow's reminder, half after the return was removed or down to the price the owner set, and a refund past that or on an unchanged price is still a cancellation", async () => {
  reset();
  const dash = (id, amount) => [{ id, amount, status: "succeeded", metadata: {} }];
  const back = { edited: "1", return_date: "2026-12-13", return_time: "09:00" };
  const removed = addSession({ amountRefunded: 12500, refunds: dash("re_rmhalf", 12500), metadata: back });
  portal.rows.push(rowOf(removed, { return_at: null }));
  const priced = addSession({ amountRefunded: 15000, refunds: dash("re_priced", 15000), metadata: { edited: "1" } });
  portal.rows.push(rowOf(priced, { car_class: "sedan", price_cents: 10000 }));
  const past = addSession({ amountRefunded: 20000, refunds: dash("re_rmpast", 20000), metadata: back });
  portal.rows.push(rowOf(past, { return_at: null }));
  const goodwill = addSession({ amountRefunded: 15000, refunds: dash("re_goodwill", 15000), metadata: { edited: "1" } });
  portal.rows.push(rowOf(goodwill, { notes: "Late car" }));
  const raised = addSession({ amountRefunded: 12500, refunds: dash("re_raised", 12500), metadata: { edited: "1" } });
  portal.rows.push(rowOf(raised, { price_cents: 30000 }));
  const result = await run();
  assert.deepEqual(result.counts, { sent: 3, refunded: 2 });
  const letters = smtp.messages.map((m) => decoded(m.data).text);
  for (const session of [removed, priced, raised]) assert.ok(letters.some((text) => text.includes(session.metadata.ref)), session.metadata.ref);
  for (const session of [past, goodwill]) assert.equal(stripe.sessions.get(session.id).metadata[MARK], undefined, session.metadata.ref);
});

await test("with the calendar on, a refund note on the event that the changed ride explains keeps the reminder, and one past it cancels that leg", async () => {
  reset();
  google.events.clear();
  google.calls.length = 0;
  const settings = { calendar: "c_0a1b2c3d4e5f@group.calendar.google.com", account: "nlr-calendar@nlr-test-000000.iam.gserviceaccount.com", audience: "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/nycluxride" };
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const oidc = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://oidc.vercel.com/nlr", sub: "owner:nlr:project:site:environment:production" })}.${Buffer.from("edits test signature").toString("base64url")}`;
  const back = { edited: "1", return_date: "2026-12-13", return_time: "09:00" };
  const kept = addSession({ metadata: back });
  portal.rows.push(rowOf(kept, { return_at: null }));
  const gone = addSession({ metadata: back });
  portal.rows.push(rowOf(gone, { return_at: null }));
  for (const [session, cents] of [[kept, 12500], [gone, 20000]]) {
    const [event] = bookingEvents(overlay(session, rowOf(session, { return_at: null })));
    google.events.set(event.id, { ...event, etag: '"1"', status: "confirmed", extendedProperties: { private: { nlrRefundedCents: String(cents) } } });
  }
  const result = await run(RUN, { calendar: settings, oidc });
  assert.deepEqual(result.counts, { sent: 1, cancelled: 1 });
  assert.ok(decoded(smtp.messages[0].data).text.includes(kept.metadata.ref));
});

await test("with Automatic on, the price change refund of a lower price counts once, so a Stripe refund of half the new price on top stops tomorrow's reminder, on the charge and on the calendar note, and the price change refund alone keeps it", async () => {
  reset();
  google.events.clear();
  google.calls.length = 0;
  const change = { id: "re_autodrop", amount: 10000, status: "succeeded", metadata: { kind: "price-change", ref: "3" } };
  const dash = (id, amount) => ({ id, amount, status: "succeeded", metadata: {} });
  const lowered = { edited: "1" };
  const alone = addSession({ amountRefunded: 10000, refunds: [change], metadata: lowered });
  portal.rows.push(rowOf(alone, { price_cents: 15000 }));
  const half = addSession({ amountRefunded: 17500, refunds: [change, dash("re_autohalf", 7500)], metadata: lowered });
  portal.rows.push(rowOf(half, { price_cents: 15000 }));
  const most = addSession({ amountRefunded: 23800, refunds: [change, dash("re_automost", 13800)], metadata: lowered });
  portal.rows.push(rowOf(most, { price_cents: 15000 }));
  const under = addSession({ amountRefunded: 17400, refunds: [change, dash("re_autounder", 7400)], metadata: lowered });
  portal.rows.push(rowOf(under, { price_cents: 15000 }));
  const result = await run();
  assert.deepEqual(result.counts, { sent: 2, refunded: 2 });
  for (const session of [alone, under]) assert.ok(smtp.messages.some((m) => decoded(m.data).text.includes(session.metadata.ref)), session.metadata.ref);
  for (const session of [half, most]) assert.equal(stripe.sessions.get(session.id).metadata[MARK], undefined, session.metadata.ref);
  reset();
  const settings = { calendar: "c_0a1b2c3d4e5f@group.calendar.google.com", account: "nlr-calendar@nlr-test-000000.iam.gserviceaccount.com", audience: "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/nycluxride" };
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const oidc = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: "https://oidc.vercel.com/nlr", sub: "owner:nlr:project:site:environment:production" })}.${Buffer.from("edits test signature").toString("base64url")}`;
  const noted = addSession({ refunds: [change, dash("re_notehalf", 7500)], metadata: lowered });
  portal.rows.push(rowOf(noted, { price_cents: 15000 }));
  const plain = addSession({ refunds: [change], metadata: lowered });
  portal.rows.push(rowOf(plain, { price_cents: 15000 }));
  for (const [session, cents] of [[noted, 17500], [plain, 10000]]) {
    const [event] = bookingEvents(overlay(session, rowOf(session, { price_cents: 15000 })));
    google.events.set(event.id, { ...event, etag: '"1"', status: "confirmed", extendedProperties: { private: { nlrRefundedCents: String(cents) } } });
  }
  const noting = await run(RUN, { calendar: settings, oidc });
  assert.deepEqual(noting.counts, { sent: 1, cancelled: 1 });
  assert.ok(decoded(smtp.messages[0].data).text.includes(plain.metadata.ref));
});

await test("a ride the owner priced with no edit is reminded after a Dashboard refund down to that price, from the booking as Stripe has it, and with no portal row the same refund still stops the reminder", async () => {
  reset();
  const priced = addSession({ amountRefunded: 15000, refunds: [{ id: "re_pricedonly", amount: 15000, status: "succeeded", metadata: {} }] });
  portal.rows.push(rowOf(priced, { v: 0, price_cents: 10000, to_text: "The Plaza, 768 5th Ave, New York, NY 10019" }));
  const plain = addSession({ amountRefunded: 15000, refunds: [{ id: "re_pricednone", amount: 15000, status: "succeeded", metadata: {} }] });
  const result = await run();
  assert.deepEqual(result.counts, { sent: 1, refunded: 1 });
  const [letter] = smtp.messages.map((m) => decoded(m.data));
  assert.ok(letter.text.includes(priced.metadata.ref));
  assert.match(letter.text, /350 5th Ave/);
  assert.doesNotMatch(letter.text, /The Plaza/);
  assert.equal(stripe.sessions.get(plain.id).metadata[MARK], undefined);
});

await test("the change letter for a pickup before 5 AM says it is after midnight on the night before, for the ride out and the return, as the confirmation and the reminder do", () => {
  reset();
  const session = addSession({ date: "2026-12-14", metadata: { return_date: "2026-12-16", return_time: "09:00" } });
  const night = changeLetter(overlay(session, rowOf(session, { pickup_at: "2026-12-15T05:30:00.000Z", return_at: "2026-12-16T14:00:00.000Z" })), viewLegs([1]), letterId("booking-night", 2));
  assert.match(night.text, /^Your pickup is at 12:30 AM, after midnight on the night of Mon, Dec 14\.$/m);
  const day = changeLetter(overlay(session, rowOf(session, { pickup_at: "2026-12-15T15:30:00.000Z", return_at: "2026-12-16T14:00:00.000Z" })), viewLegs([1]), letterId("booking-night", 3));
  assert.doesNotMatch(day.text, /after midnight/);
  const back = changeLetter(overlay(session, rowOf(session, { pickup_at: "2026-12-15T15:30:00.000Z", return_at: "2026-12-17T06:15:00.000Z" })), viewLegs([2]), letterId("booking-night", 4));
  assert.match(back.text, /^Your pickup is at 1:15 AM, after midnight on the night of Wed, Dec 16\.$/m);
  assert.match(back.html, /after midnight on the night of Wed, Dec 16\./);
  const both = changeLetter(overlay(session, rowOf(session, { pickup_at: "2026-12-15T20:30:00.000Z", return_at: "2026-12-17T06:15:00.000Z" })), viewLegs([1, 2]), letterId("booking-night", 5));
  assert.match(both.text, /^Your return pickup is at 1:15 AM, after midnight on the night of Wed, Dec 16\.$/m);
  assert.doesNotMatch(both.text, /^Your pickup is at/m);
  assert.match(both.html, /Your return pickup is at 1:15 AM, after midnight on the night of Wed, Dec 16\./);
  const nights = changeLetter(overlay(session, rowOf(session, { pickup_at: "2026-12-15T05:30:00.000Z", return_at: "2026-12-17T06:15:00.000Z" })), viewLegs([1, 2]), letterId("booking-night", 6));
  assert.deepEqual(nights.text.split("\n").filter((line) => /after midnight/.test(line)), ["Your pickup is at 12:30 AM, after midnight on the night of Mon, Dec 14.", "Your return pickup is at 1:15 AM, after midnight on the night of Wed, Dec 16."]);
});

await test("Edit ride refuses a pickup or a return in the hour the clocks skip or repeat with bad-date, as the booking page does, and takes the hour after", () => {
  const now = Date.parse("2026-10-15T12:00:00Z");
  const booking = { id: "b-dst", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: "2026-10-30T19:30:00+00:00", booked_at: "2026-10-01T15:00:00+00:00", return_at: "2026-10-31T19:30:00+00:00", from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, legs: [{ leg: 1, status: null }, { leg: 2, status: null }], ends: null, rider_name: "Ana Lopez" };
  assert.throws(() => planEdit(booking, { fields: { date: "2027-03-14", time: "02:30", return: false } }, now), /bad-date/);
  assert.throws(() => planEdit(booking, { fields: { date: "2026-10-31", time: "01:30", return_date: "2026-11-01", return_time: "01:15" } }, now), /bad-date/);
  assert.throws(() => planEdit({ ...booking, return_at: null }, { fields: { date: "2026-11-01", time: "01:30" } }, now), /bad-date/);
  assert.equal(planEdit(booking, { fields: { date: "2027-03-14", time: "03:30", return: false } }, now).fields.pickup_at, "2027-03-14T07:30:00.000Z");
  assert.equal(planEdit(booking, { fields: { return_date: "2026-11-01", return_time: "02:15" } }, now).fields.return_at, "2026-11-01T07:15:00.000Z");
});

await test("a ride Edit ride moved to more than 366 days after it was booked is read by its id from the portal list, so it is reminded the evening before and asked for a review the day after, and an edited ride not due and a test booking are never read", async () => {
  reset();
  const booked = Math.floor(RUN.getTime() / 1000) - 400 * 86400;
  const moved = (pickup) => {
    const session = addSession({ date: "2026-11-20", metadata: { edited: "1" } });
    session.created = booked;
    portal.rows.push(rowOf(session, { pickup_at: pickup }));
    return session;
  };
  const soon = moved("2026-12-11T19:30:00.000Z");
  const done = moved("2026-12-09T19:30:00.000Z");
  const later = moved("2026-12-15T19:30:00.000Z");
  const trial = "cs_test_editsTrial000001abcdef";
  portal.rows.push({ ...rowOf(soon, { pickup_at: "2026-12-11T19:30:00.000Z" }), id: "00000000-0000-4000-8000-999999999999", session: trial, livemode: false });
  process.env.REVIEW_EMAILS = "on";
  let result;
  try {
    result = await run();
  } finally {
    delete process.env.REVIEW_EMAILS;
  }
  assert.deepEqual(result.counts, { sent: 1, "review-sent": 1 });
  const letters = smtp.messages.map((m) => decoded(m.data).text);
  assert.ok(letters.some((text) => text.includes(soon.metadata.ref) && /2:30 PM/.test(text)));
  assert.equal(JSON.parse(stripe.sessions.get(soon.id).metadata[MARK]).a.day, TOMORROW);
  assert.ok(JSON.parse(stripe.sessions.get(done.id).metadata[MARK]).r.sent);
  const reads = (id) => stripe.calls.filter((c) => c.method === "GET" && c.path === `/v1/checkout/sessions/${id}`).length;
  assert.ok(reads(soon.id) > 0 && reads(done.id) > 0);
  assert.deepEqual([reads(later.id), reads(trial)], [0, 0]);
});

await test("a ride the owner cancelled with the fee kept gets no reminder and no review from its portal row, with no refund and the calendar off", async () => {
  reset();
  const gone = addSession();
  portal.rows.push(rowOf(gone, { v: 0, state: "cancelled" }));
  const plain = addSession();
  assert.deepEqual((await run()).counts, { cancelled: 1, sent: 1 });
  assert.equal(stripe.sessions.get(gone.id).metadata[MARK], undefined);
  assert.ok(smtp.messages.every((m) => !decoded(m.data).text.includes(gone.metadata.ref)));
  assert.ok(decoded(smtp.messages[0].data).text.includes(plain.metadata.ref));
  reset();
  const past = addSession({ date: "2026-12-09" });
  portal.rows.push(rowOf(past, { v: 0, state: "cancelled" }));
  process.env.REVIEW_EMAILS = "on";
  try {
    assert.deepEqual((await run()).counts, { "review-cancelled": 1 });
  } finally {
    delete process.env.REVIEW_EMAILS;
  }
  assert.equal(stripe.sessions.get(past.id).metadata[MARK], undefined);
  assert.equal(smtp.messages.length, 0);
});

await test("Edit ride on a manual booking refuses a pickup or a return more than 2 hours ago while that leg is not completed, with manual-past and the field, takes a completed leg back to 2 hours before it was entered, and leaves a website booking's 2 days as they are", () => {
  const now = Date.parse("2026-12-13T20:00:00Z");
  const manual = { id: "m1", state: "confirmed", source: "manual", service: "distance", direction: null, airport: null, pickup_at: "2026-12-14T15:00:00+00:00", booked_at: "2026-12-10T15:00:00+00:00", return_at: null,
    from_text: "200 Park Ave, New York, NY 10166", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, ends: null, rider_name: "Ana Lopez",
    rider_phone: "+12125550143", legs: [{ leg: 1, status: "assigned" }] };
  const plan = (b, fields) => planEdit(b, { fields }, now);
  const past = (b, fields, field) => assert.throws(() => plan(b, fields), (error) => error.code === "manual-past" && error.extra.field === field, JSON.stringify(fields));
  past(manual, { date: "2026-12-13", time: "05:00" }, "time");
  assert.equal(plan(manual, { date: "2026-12-13", time: "13:30" }).fields.pickup_at, "2026-12-13T18:30:00.000Z");
  const round = { ...manual, pickup_at: "2026-12-13T08:00:00+00:00", return_at: "2026-12-14T15:00:00+00:00", legs: [{ leg: 1, status: "completed" }, { leg: 2, status: "assigned" }] };
  past(round, { return_date: "2026-12-13", return_time: "05:00" }, "return_time");
  assert.equal(plan(round, { date: "2026-12-13", time: "02:00" }).fields.pickup_at, "2026-12-13T07:00:00.000Z");
  assert.throws(() => plan(round, { date: "2026-12-10", time: "07:00" }), /bad-date/);
  assert.equal(plan({ ...manual, source: "webhook" }, { date: "2026-12-13", time: "05:00" }).fields.pickup_at, "2026-12-13T10:00:00.000Z");
});

await test("a mobile is read with the website's own rules into E.164, a number outside the US needs its country code, and anything else is refused with phone-bad and the field", () => {
  const now = Date.parse("2026-12-13T20:00:00Z");
  const b = { id: "p1", state: "confirmed", source: "webhook", service: "distance", direction: null, airport: null, pickup_at: "2026-12-14T15:00:00+00:00", booked_at: "2026-12-12T15:00:00+00:00", return_at: null,
    from_text: "200 Park Ave, New York, NY 10166", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, ends: null, rider_name: "Ana Lopez",
    rider_phone: "+12125550143", passenger_phone: null, legs: [] };
  const phone = (value, name = "rider_phone") => planEdit(b, { fields: { [name]: value } }, now).fields[name];
  for (const [typed, e164] of [["+44 7700 900123", "+447700900123"], ["0044 7700 900123", "+447700900123"], ["+44 (0)7700 900123", "+447700900123"], ["0033 6 12 34 56 78", "+33612345678"],
    ["011 33 6 12 34 56 78", "+33612345678"], ["(917) 555-0177", "+19175550177"], ["1 917 555 0177", "+19175550177"]]) assert.equal(phone(typed), e164, typed);
  assert.equal(phone("(212) 555-0188", "passenger_phone"), "+12125550188");
  for (const typed of ["07700 900123", "7700 900123", "+1 555 010 1234", "917-555-0111 ext 2", "+999 1234"]) {
    assert.throws(() => phone(typed), (error) => error.code === "phone-bad" && error.extra.field === "rider_phone", typed);
  }
  assert.throws(() => phone("12", "passenger_phone"), (error) => error.code === "phone-bad" && error.extra.field === "passenger_phone");
});

await test("a manual booking's pay link names the trip and its price, says what was paid before only when something was, sends no rider email, keeps the difference metadata the webhook routes, and saves the card with the terms box of the main Checkout", () => {
  const base = { ref: "61234567", cents: 13000, price: 18000, paid: 5000, email: "", suffix: "JFK DEC14", booking: null, step: 7, payment: 21, origin: "https://www.nycluxride.com", manual: true, now: Date.parse("2026-12-13T12:00:00Z") };
  const part = differenceParams(base);
  const get = (params, name) => params.get(name);
  assert.deepEqual([get(part, "line_items[0][price_data][product_data][name]"), get(part, "line_items[0][price_data][product_data][description]"), get(part, "payment_intent_data[description]")],
    ["Ride for trip 61234567", "Price $180.00. Paid before $50.00.", "Ride for trip 61234567"]);
  assert.equal(get(differenceParams({ ...base, cents: 18000, paid: 0 }), "line_items[0][price_data][product_data][description]"), "Price $180.00.");
  assert.deepEqual(["kind", "ref", "step", "payment", "price_cents", "before_cents"].map((k) => get(part, `metadata[${k}]`)), ["difference", "61234567", "7", "21", "18000", "5000"]);
  assert.deepEqual([get(part, "metadata[booking]"), get(part, "customer_email"), get(part, "success_url")], [null, null, "https://www.nycluxride.com/portal/paid"]);
  assert.equal(get(differenceParams({ ...base, manual: false }), "line_items[0][price_data][product_data][name]"), "Ride change for trip 61234567");
  assert.deepEqual(["customer_creation", "consent_collection[terms_of_service]", "consent_collection[payment_method_reuse_agreement][position]", "custom_text[terms_of_service_acceptance][message]", "payment_intent_data[setup_future_usage]"].map((name) => get(part, name)),
    ["always", "required", "auto", CHECKOUT.terms, "off_session"]);
});

await test("the price change link and the manual booking's pay link send exactly these Checkout parameters, the card saving and terms of the main Checkout among them, and nothing else", () => {
  const now = Date.parse("2026-12-20T15:00:00Z");
  const expires = String(Math.floor(now / 1000) + 86400 - 600);
  const meta = (prefix, booking) => [["kind", "difference"], ["ref", "36000002"], ...(booking ? [["booking", booking]] : []), ["step", "9"], ["payment", "31"], ["price_cents", "31000"], ["before_cents", booking ? "25000" : "0"]]
    .map(([name, value]) => [`${prefix}[${name}]`, value]);
  const expected = ({ name, description, email, booking }) => [
    ["mode", "payment"], ["ui_mode", "hosted_page"], ["submit_type", "pay"], ["customer_creation", "always"], ["allowed_payment_method_types[0]", "card"], ["adaptive_pricing[enabled]", "false"],
    ["line_items[0][quantity]", "1"], ["line_items[0][price_data][currency]", "usd"], ["line_items[0][price_data][unit_amount]", booking ? "6000" : "31000"],
    ["line_items[0][price_data][product_data][name]", name], ["line_items[0][price_data][product_data][description]", description], ...(email ? [["customer_email", email]] : []),
    ["consent_collection[terms_of_service]", "required"], ["consent_collection[payment_method_reuse_agreement][position]", "auto"], ["custom_text[terms_of_service_acceptance][message]", CHECKOUT.terms],
    ["payment_intent_data[setup_future_usage]", "off_session"], ...(email ? [["payment_intent_data[receipt_email]", email]] : []), ["payment_intent_data[description]", name],
    ["payment_intent_data[statement_descriptor_suffix]", "JFK DEC21"], ...meta("payment_intent_data[metadata]", booking), ...meta("metadata", booking),
    ["client_reference_id", "36000002"], ["expires_at", expires], ["success_url", "https://www.nycluxride.com/portal/paid"],
  ];
  const change = differenceParams({ ref: "36000002", cents: 6000, price: 31000, paid: 25000, email: "ana.lopez@example.com", suffix: "JFK DEC21", booking: "cs_live_original0002", step: 9, payment: 31, origin: "https://www.nycluxride.com", now });
  assert.deepEqual([...change], expected({ name: "Ride change for trip 36000002", description: "New price $310.00. Paid before $250.00.", email: "ana.lopez@example.com", booking: "cs_live_original0002" }));
  const pay = differenceParams({ ref: "36000002", cents: 31000, price: 31000, paid: 0, email: "", suffix: "JFK DEC21", booking: null, step: 9, payment: 31, origin: "https://www.nycluxride.com", manual: true, now });
  assert.deepEqual([...pay], expected({ name: "Ride for trip 36000002", description: "Price $310.00.", email: "", booking: null }));
});

await test("a manual booking's WhatsApp confirmation reads the trip, the New York time, the places, the car and, for the owner, the price and what is paid, the pay message has the link and its end, a wa.me link opens only for an E.164 mobile, and a website booking gets none", () => {
  const b = { id: "m2", ref: "61234568", source: "manual", state: "confirmed", service: "airport", pickup_at: "2026-12-14T00:35:00Z", return_at: null, hours: null,
    from_text: "The Plaza, 768 5th Ave, New York, NY 10019, USA", to_text: "JFK Terminal 4", vehicle_name: "Business SUV", rider_phone: "+447700900123", passenger_phone: null };
  const trip = ["NYC LUX RIDE trip 61234568", "Pickup: Sun, Dec 13, 7:35 PM, New York time", "From: The Plaza, 768 5th Ave, New York, NY 10019", "To: JFK Terminal 4", "Car: Business SUV"];
  assert.deepEqual(riderTexts(b).rider_texts, { confirm: trip.join("\n"), confirm_whatsapp: `https://wa.me/447700900123?text=${encodeURIComponent(trip.join("\n"))}` });
  const link = { state: "open", cents: 13000, url: "https://checkout.stripe.com/c/pay/cs_test_manual01", expires_at: "2026-12-15T00:25:00Z" };
  const texts = riderTexts({ ...b, money: { price: { set: true, agreed_cents: 18000, paid_cents: 5000, owed_cents: 13000, link } } }).rider_texts;
  assert.equal(texts.confirm, [...trip, "Price: $180.00", "Payment: $50.00 paid, $130.00 to pay"].join("\n"));
  assert.equal(texts.pay, ["NYC LUX RIDE trip 61234568", "Pickup: Sun, Dec 13, 7:35 PM, New York time", "Pay $130.00 by card: https://checkout.stripe.com/c/pay/cs_test_manual01", "The link works until Mon, Dec 14, 7:25 PM, New York time."].join("\n"));
  assert.equal(texts.pay_whatsapp, `https://wa.me/447700900123?text=${encodeURIComponent(texts.pay)}`);
  assert.equal(payMessage(b, link), texts.pay);
  const round = confirmMessage({ ...b, return_at: "2026-12-16T22:00:00Z", money: { price: { set: true, agreed_cents: 36000, paid_cents: 36000, owed_cents: 0 } } });
  assert.equal(round, [...trip.slice(0, 4), "Return: Wed, Dec 16, 5:00 PM, New York time", "Car: Business SUV", "Price: $360.00", "Payment: Paid in full"].join("\n"));
  const hourly = confirmMessage({ ...b, service: "hourly", hours: 4, to_text: "", money: { price: { set: false, agreed_cents: 0, paid_cents: 0, owed_cents: 0 } } });
  assert.equal(hourly, [...trip.slice(0, 3), "Hours: 4", "Car: Business SUV"].join("\n"));
  assert.equal(confirmMessage({ ...b, money: { price: { set: true, agreed_cents: 18000, paid_cents: 0, owed_cents: 18000 } } }).split("\n").at(-1), "Payment: Not paid yet");
  assert.equal(riderTexts({ ...b, rider_phone: "9175550111" }).rider_texts.confirm_whatsapp, "");
  assert.ok(riderTexts({ ...b, rider_phone: null, passenger_phone: "+12125550188" }).rider_texts.confirm_whatsapp.startsWith("https://wa.me/12125550188?text="));
  for (const other of [{ ...b, source: "webhook" }, { ...b, state: "cancelled" }]) assert.equal(Object.hasOwn(riderTexts(other), "rider_texts"), false);
  for (const text of [texts.confirm, texts.pay, hourly]) assert.doesNotMatch(text, /[\u2013\u2014;]/);
});

await test("a manual booking whose tracking is on ends its confirmation text with the line on the car, also in the WhatsApp link and after the price, and one with tracking off or no answer keeps today's text", () => {
  const b = { id: "m2", ref: "61234568", source: "manual", state: "confirmed", service: "airport", pickup_at: "2026-12-14T00:35:00Z", return_at: null, hours: null,
    from_text: "The Plaza, 768 5th Ave, New York, NY 10019, USA", to_text: "JFK Terminal 4", vehicle_name: "Business SUV", rider_phone: "+447700900123", passenger_phone: null };
  const money = { price: { set: true, agreed_cents: 18000, paid_cents: 0, owed_cents: 18000 } };
  const line = "Dispatch can see your car during the ride. To turn this off, reply or call us.";
  assert.equal(TRACKING.manual, line);
  for (const trip of [b, { ...b, money }, { ...b, return_at: "2026-12-16T22:00:00Z", money }]) {
    const plain = confirmMessage(trip);
    assert.equal(confirmMessage({ ...trip, tracking: true }), `${plain}\n${line}`);
    for (const tracking of [false, null, undefined, "true"]) assert.equal(confirmMessage({ ...trip, tracking }), plain, String(tracking));
    const texts = riderTexts({ ...trip, tracking: true }).rider_texts;
    assert.equal(texts.confirm, `${plain}\n${line}`);
    assert.equal(texts.confirm_whatsapp, `https://wa.me/447700900123?text=${encodeURIComponent(texts.confirm)}`);
    assert.doesNotMatch(texts.confirm, /[\u2013\u2014;]/);
  }
  const link = { state: "open", cents: 13000, url: "https://checkout.stripe.com/c/pay/cs_test_manual01", expires_at: "2026-12-15T00:25:00Z" };
  assert.ok(!riderTexts({ ...b, tracking: true, money: { price: { ...money.price, link } } }).rider_texts.pay.includes(line), "the pay text stays as it is");
});

await test("New booking money: the owner's price may be left out for the website price, a payment note needs money paid, Paid already cannot pass the price, and a dispatcher may send no money at all", () => {
  const pay = (p, owner = true) => payOf({ pay: p }, owner);
  assert.deepEqual(pay({ method: "cash" }), { method: "cash", cents: null, paid: 0, note: null });
  assert.deepEqual(pay({ method: "square", cents: 18000, paid_cents: 5000, note: "Square  receipt 4821" }), { method: "square", cents: 18000, paid: 5000, note: "Square receipt 4821" });
  for (const [p, code, field] of [[{ method: "cash", cents: 99 }, "price-bad", "price"], [{ method: "cash", note: "Cash" }, "new-bad", "note"], [{ method: "cash", paid_cents: 0, note: "Cash" }, "new-bad", "note"], [{ method: "venmo" }, "new-bad", "method"]]) {
    assert.throws(() => pay(p), (error) => error.code === code && error.extra.field === field, JSON.stringify(p));
  }
  assert.deepEqual(pay({ method: "zelle" }, false), { method: "zelle", cents: null, paid: null, note: null });
  for (const p of [{ method: "cash", cents: 18000 }, { method: "cash", paid_cents: 0 }, { method: "cash", note: "" }]) assert.throws(() => pay(p, false), (error) => error.status === 403 && error.code === "forbidden");
  assert.equal(priceFor(pay({ method: "cash" }), { cents: 18640 }), 18640);
  assert.equal(priceFor(pay({ method: "cash", cents: 20000 }), { cents: 18640 }), 20000);
  assert.equal(priceFor(pay({ method: "cash" }), null), null);
  assert.throws(() => priceFor(pay({ method: "cash", paid_cents: 100 }), null), (error) => error.code === "paid-high" && error.extra.field === "paid");
  assert.throws(() => priceFor(pay({ method: "cash", paid_cents: 18641 }), { cents: 18640 }), /paid-high/);
});

await test("the overlay of a booking paid before the metadata was packed leaves out from_zone, from_place, to_zone, to_place and the seat counts, so after Edit ride the change email and the reminder read the seats and the pickup the portal saved, word for word as a booking in today's layout, and an end left alone keeps its zone", () => {
  process.env.PLACE_TICKET_SECRET = "ride-edits-site-ticket-secret-0123456789ab";
  try {
    const at = Date.parse("2026-12-08T12:00:00Z");
    const packed = addSession({ metadata: { seats: "1 toddler", seats_cents: "1500" } });
    const meta = { ...packed.metadata, from_zone: "jfk", to_zone: "manhattan", from_place: "jfk-t4", toddler_seats: "1", child_seats: "1" };
    for (const key of ["zones", "places", "seats"]) delete meta[key];
    const older = { ...packed, metadata: meta };
    const booking = { id: "b9", state: "confirmed", source: "import", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: meta.pickup_at, booked_at: "2026-12-01T15:00:00+00:00", return_at: null,
      from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, bags: "1 large bag", child_seats: "1 toddler", flight: "DL 401",
      meet_greet: true, sign_name: "Ana Lopez", rider_name: "Ana Lopez", rider_email: "ana.lopez@example.com", legs: [], ends: null, edit_version: 0 };
    const hotel = "The Plaza, 768 5th Ave, New York, NY 10019";
    const plan = planEdit(booking, { fields: { from: { text: hotel, ticket: signTicket("ChIJplazahotel", "manhattan", hotel, at) }, flight: "", meet: false, seats: { toddler: 2 } } }, at);
    const row = rowOf(older, { ...plan.next, ends: plan.ends });
    const view = overlay(older, row);
    for (const key of ["from_zone", "from_place", "to_zone", "to_place", "toddler_seats", "child_seats"]) assert.equal(view.metadata[key], undefined, key);
    assert.deepEqual([view.metadata.zones, view.metadata.places, view.metadata.seats], ["from manhattan, to manhattan", "from ChIJplazahotel", "2 toddler"]);
    const data = bookingData(view.metadata);
    assert.deepEqual([data.from_zone, data.from_place, data.to_zone, data.toddler_seats, data.child_seats], ["manhattan", "ChIJplazahotel", "manhattan", "2", "2"]);
    const today = overlay(packed, rowOf(packed, { ...plan.next, ends: plan.ends }));
    const change = changeLetter(view, ["a"], "changed.older");
    assert.ok(change.text.includes("Child seats: 2 child seats"), change.text);
    assert.doesNotMatch(change.text, /meets you at the curb|1 child seat\b/);
    assert.equal(change.text, changeLetter(today, ["a"], "changed.older").text);
    assert.equal(reminderLetter(view, ["a"]).text, reminderLetter(today, ["a"]).text);
    assert.match(reminderLetter(view, ["a"]).text, /comes to the pickup address/);
    const kept = overlay(older, rowOf(older, { child_seats: "1 toddler", meet_greet: false, pickup_at: "2026-12-11T20:15:00.000Z" }));
    assert.deepEqual([kept.metadata.zones, kept.metadata.places, kept.metadata.seats], ["from jfk, to manhattan", "from jfk-t4", "1 toddler"]);
    assert.match(changeLetter(kept, ["a"], "changed.kept").text, /meets you at the curb/);
    const counted = overlay(older, rowOf(older, { child_seats: "2" }));
    assert.deepEqual([counted.metadata.seats, counted.metadata.child_seats], ["2", "2"]);
    assert.ok(changeLetter(counted, ["a"], "changed.count").text.includes("Child seats: 2"));
  } finally {
    delete process.env.PLACE_TICKET_SECRET;
  }
});

const SPOT = { at: { lat: 40.7484, lng: -73.9857 } };
const ESB = { label: "350 5th Avenue, New York, NY, USA", id: "gid-esb", zone: "manhattan", region: "", zip: "10118", ...SPOT };
const ZIP_TRIPS = [
  ["Logan", ESB, { label: "Boston Logan International Airport (BOS), East Boston, MA, USA", id: "gid-bos", zone: "airport-other", region: "MA", zip: "02128", at: { lat: 42.3656, lng: -71.0096 } }, [2150, 260, 1790]],
  ["Springs", ESB, { label: "45 Gerard Drive, Springs, NY, USA", id: "gid-springs", zone: "outside", region: "NY", zip: "11937", at: { lat: 41.02, lng: -72.15 } }, [1050, 150, 0]],
  ["100 Court Street, Brooklyn", { local: "lga" }, { label: "100 Court Street, Brooklyn, NY, USA", id: "gid-court", zone: "brooklyn", region: "", zip: "11201", at: { lat: 40.6904, lng: -73.9927 } }, [130, 30, 0]],
];
const ZIP_DAY = { date: "2026-12-20", time: "10:00" };
const ON_SITE = readSettings({ PAYMENTS_ENABLED: "true" });
const ticketOf = (place, now, zip = place.zip) => signTicket(place.id, place.zone, place.label, now, 0, place.region, zip, place.at);
const endOf = (name, place, now, zip) => (place.local ? { [`${name}_text`]: localById(place.local).label, [`${name}_id`]: place.local } : { [`${name}_text`]: place.label, [`${name}_ticket`]: ticketOf(place, now, zip) });
const pickOf = (place, now) => (place.local ? { text: localById(place.local).label, id: place.local } : { text: place.label, ticket: ticketOf(place, now) });
const pointOf = (place) => {
  const row = place.local ? localById(place.local) : null;
  if (row) return row.gid ? { placeId: row.gid } : { address: row.addr };
  return { placeId: place.id };
};
const routeOf = (from, to, ride, now) => {
  const points = [pointOf(from), pointOf(to)];
  return signRoute([routeRide(routeKey(points[0], points[1], nycToUtc(ZIP_DAY.date, ZIP_DAY.time).toISOString(), []), ...ride), routeRide(freeKey(points), ride[0], ride[1])], now);
};
const bookPrice = (from, to, route, now, zip) => withTables(FACTORY, async () => {
  const input = readInput({ action: "pay", trip_type: "one", passengers: "2", tip: "0", class: "suv", rider: "me", name: "Test Rider", email: "t@example.com", phone: "2125550100", reach: "phone", ...ZIP_DAY, ...endOf("from", from, now), ...endOf("to", to, now, zip) });
  const trip = await resolveTrip({ ...input, route }, { now });
  const price = priceTrip(trip, ON_SITE);
  const metadata = {};
  for (const [key, value] of sessionParams(trip, price, "12345678", ON_SITE, now, "https://www.nycluxride.com")) {
    const m = /^metadata\[(.+)\]$/.exec(key);
    if (m) metadata[m[1]] = value;
  }
  return { trip, price, metadata };
});
const unzipped = (places) => places.split(", ").filter((part) => !/ zip /.test(part)).join(", ");
const rowFor = (metadata, extra = {}) => ({
  id: "00000000-0000-4000-8000-00000000zip1", session: "cs_test_zipped0001", ref: metadata.ref, v: 0, livemode: false, pickup_at: pickupAt(metadata), return_at: null, from_text: metadata.from_text, to_text: metadata.to_text,
  stop1_text: null, stop2_text: null, flight: null, return_flight: null, service: metadata.service, direction: metadata.direction || null, airport: metadata.airport || null, car_class: "suv", vehicle: null, hours: null,
  passengers: 2, bags: null, child_seats: null, dogs: null, meet_greet: false, sign_name: null, rider_name: "Test Rider", rider_phone: "+12125550100", rider_email: "t@example.com", passenger_name: null,
  passenger_phone: null, contact_by: null, notes: null, ends: null, ...extra,
});

await test("the metadata /book writes keeps each Google pick's ZIP code inside places, with no new key, and the portal's website price equals the /book total at Logan, in Springs and at 100 Court Street, Brooklyn: from that metadata, from a booking paid before with the ZIP codes of its saved addresses, and for a manual booking of the same trip, while a booking paid before with no ZIP code known has none", async () => {
  Object.assign(process.env, { PLACE_TICKET_SECRET: "ride-edits-site-ticket-secret-0123456789ab", GOOGLE_MOCK: "true" });
  try {
    const now = Date.parse("2026-12-10T12:00:00Z");
    for (const [name, from, to, ride] of ZIP_TRIPS) {
      const route = routeOf(from, to, ride, now);
      const { price, metadata } = await bookPrice(from, to, route, now);
      const blind = await bookPrice(from, to, route, now, "");
      assert.notEqual(blind.price.total, price.total, `${name}: the ZIP code changes the price`);
      assert.equal(metadata.places, [from.local ? `from ${from.local}` : `from ${from.id}`, `to ${to.id}`, ...(from.local ? [] : [`from zip ${from.zip}`]), `to zip ${to.zip}`].join(", "), name);
      assert.deepEqual(Object.keys(metadata).filter((key) => /zip/.test(key)), [], name);
      assert.deepEqual(Object.keys(metadata).sort(), Object.keys(blind.metadata).sort(), name);
      assert.deepEqual([bookingData(metadata).to_place, bookingData(metadata).to_zip], [to.id, to.zip], name);
      const web = await websitePrice({ metadata }, { now, route });
      assert.equal(web && web.cents, price.total, name);
      const before = { ...metadata, places: unzipped(metadata.places) };
      assert.equal(await websitePrice({ metadata: before }, { now, route }), null, name);
      const zips = { to: to.zip, ...(from.local ? {} : { from: from.zip }) };
      const saved = await websitePrice(overlay({ id: "cs_test_zipped0001", livemode: false, metadata: before, customer_details: {} }, rowFor(before, { zips })), { now, route });
      assert.equal(saved && saved.cents, price.total, name);
      const draft = planNew({ trip: "one", fields: { ...ZIP_DAY, from: pickOf(from, now), to: pickOf(to, now), class: "suv", passengers: 2, rider_name: "Test Rider" } }, now);
      assert.equal(draft.ends.to.zip, to.zip, name);
      const manual = await websitePrice(manualView({ ...draft.booking, ends: draft.ends, livemode: false, pay_method: "cash" }), { now, route });
      assert.equal(manual && manual.cents, price.total, name);
    }
  } finally {
    delete process.env.PLACE_TICKET_SECRET;
    delete process.env.GOOGLE_MOCK;
  }
});

await test("Edit ride keeps the ZIP code of a Google pick in the saved end and in its seal, so a ZIP code changed in the database loses the end, an end saved before keeps its saved address ZIP code, and a changed place drops the ZIP code of the place it replaced", () => {
  process.env.PLACE_TICKET_SECRET = "ride-edits-site-ticket-secret-0123456789ab";
  try {
    const at = Date.parse("2026-12-08T12:00:00Z");
    const session = addSession();
    const court = "100 Court Street, Brooklyn, NY, USA";
    const booking = { id: "b10", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: session.metadata.pickup_at, booked_at: "2026-12-01T15:00:00+00:00", return_at: null,
      from_text: "JFK Terminal 4", to_text: "350 5th Ave, New York, NY 10118", car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, legs: [], ends: null, edit_version: 0, zips: { from: "11430", to: "10118" } };
    const plan = planEdit(booking, { fields: { to: { text: court, ticket: signTicket("gid-court", "brooklyn", court, at, 0, "", "11201") } } }, at);
    assert.deepEqual([plan.ends.to.zone, plan.ends.to.place, plan.ends.to.zip], ["brooklyn", "gid-court", "11201"]);
    assert.deepEqual(plan.next.zips, { from: "11430" });
    assert.equal(planEdit(booking, { fields: { time: "16:30" } }, at).next.zips.to, "10118");
    const view = overlay(session, rowOf(session, { to_text: court, ends: plan.ends }));
    assert.equal(view.metadata.places, "from jfk-t4, to gid-court, to zip 11201");
    assert.equal(bookingData(view.metadata).to_zip, "11201");
    const moved = overlay(session, rowOf(session, { to_text: court, ends: { to: { ...plan.ends.to, zip: "11937" } } }));
    assert.equal(moved.metadata.places, "from jfk-t4");
    const typed = "100 Court Street, Brooklyn, NY 11201, USA";
    const plain = planEdit(booking, { fields: { to: { text: typed, ticket: signTicket("gid-court", "brooklyn", typed, at) } } }, at);
    assert.equal(plain.ends.to.zip, undefined);
    const looked = overlay(session, rowOf(session, { to_text: typed, ends: plain.ends, zips: { to: "11201" } }));
    assert.equal(looked.metadata.places, "from jfk-t4, to gid-court, to zip 11201");
    assert.equal(overlay(session, rowOf(session, { to_text: typed, ends: plain.ends })).metadata.places, "from jfk-t4, to gid-court");
    const none = planEdit(booking, { fields: { to: { text: court, ticket: signTicket("gid-court", "brooklyn", court, at) } } }, at);
    assert.equal(none.ends.to.zip, "none");
    assert.equal(overlay(session, rowOf(session, { to_text: court, ends: none.ends })).metadata.places, "from jfk-t4, to gid-court, to zip none");
    assert.equal(overlay(session, rowOf(session, { to_text: court, ends: none.ends, zips: { to: "11201" } })).metadata.places, "from jfk-t4, to gid-court, to zip none");
    assert.equal(bookingData(overlay(session, rowOf(session, { to_text: court, ends: none.ends })).metadata).to_zip, "none");
  } finally {
    delete process.env.PLACE_TICKET_SECRET;
  }
});

await test("a manual booking's WhatsApp confirmation tells the rider a pickup or a return before 5 AM is after midnight on the night before, as the emails do, and after Not collected with nothing paid it has no price or payment line", () => {
  const b = { id: "m3", ref: "61234569", source: "manual", state: "confirmed", service: "airport", pickup_at: "2026-12-27T06:30:00Z", return_at: "2026-12-30T08:30:00Z", hours: null,
    from_text: "JFK Terminal 4", to_text: "The Plaza, 768 5th Ave, New York, NY 10019, USA", vehicle_name: "Business SUV", rider_phone: "+447700900123", passenger_phone: null };
  const owed = { price: { set: true, agreed_cents: 18500, paid_cents: 0, owed_cents: 18500 } };
  assert.deepEqual(confirmMessage({ ...b, money: owed }).split("\n"), [
    "NYC LUX RIDE trip 61234569", "Pickup: Sun, Dec 27, 1:30 AM, New York time", "Your pickup is at 1:30 AM, after midnight on the night of Sat, Dec 26.", "From: JFK Terminal 4",
    "To: The Plaza, 768 5th Ave, New York, NY 10019", "Return: Wed, Dec 30, 3:30 AM, New York time", "Your return pickup is at 3:30 AM, after midnight on the night of Tue, Dec 29.", "Car: Business SUV",
    "Price: $185.00", "Payment: Not paid yet",
  ]);
  const day = confirmMessage({ ...b, pickup_at: "2026-12-27T10:00:00Z", return_at: "2026-12-30T09:59:00Z", money: owed });
  assert.deepEqual(day.split("\n").filter((line) => /after midnight/.test(line)), ["Your return pickup is at 4:59 AM, after midnight on the night of Tue, Dec 29."]);
  assert.doesNotMatch(confirmMessage({ ...b, pickup_at: "2026-12-27T10:00:00Z", return_at: null }), /after midnight/);
  const zero = confirmMessage({ ...b, money: { price: { set: true, agreed_cents: 0, paid_cents: 0, owed_cents: 0 } } });
  assert.doesNotMatch(zero, /Price:|Payment:/);
  assert.equal(zero.split("\n").at(-1), "Car: Business SUV");
  for (const text of [confirmMessage({ ...b, money: owed }), zero]) assert.doesNotMatch(text, /[\u2013\u2014;]/);
});

const WOODBURY = { label: "Woodbury Common Premium Outlets, Red Apple Court, Central Valley, NY, USA", id: "gid-woodbury", zone: "outside", region: "NY", zip: "10917", at: { lat: 41.3149, lng: -74.1263 } };
const JFK_END = { local: "jfk" };
const tripPrice = (fields, now) => withTables(FACTORY, async () => {
  const input = readInput({ action: "pay", trip_type: "one", passengers: "2", tip: "0", rider: "me", name: "Test Rider", email: "t@example.com", phone: "2125550100", reach: "phone", ...ZIP_DAY, ...fields });
  const trip = await resolveTrip(input, { now });
  const price = priceTrip(trip, ON_SITE);
  const metadata = {};
  for (const [key, value] of sessionParams(trip, price, "12345678", ON_SITE, now, "https://www.nycluxride.com")) {
    const m = /^metadata\[(.+)\]$/.exec(key);
    if (m) metadata[m[1]] = value;
  }
  return { trip, price, metadata };
});

await test("the metadata /book writes keeps a Google stop's place and ZIP code after the pickup and drop-off parts, a long pickup id drops the stop first, and the portal's website price of that booking and of a manual booking with that stop is the /book total, as it was not for a booking paid before without them", async () => {
  Object.assign(process.env, { PLACE_TICKET_SECRET: "ride-edits-site-ticket-secret-0123456789ab", GOOGLE_MOCK: "true" });
  try {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const { price, metadata } = await tripPrice({ ...endOf("from", ESB, now), ...endOf("stop1", WOODBURY, now), ...endOf("to", JFK_END, now), class: "suv" }, now);
    assert.equal(metadata.places, "from gid-esb, to jfk, from zip 10118, stop1 gid-woodbury, stop1 zip 10917");
    assert.deepEqual([bookingData(metadata).stop1_place, bookingData(metadata).stop1_zip], ["gid-woodbury", "10917"]);
    const web = await websitePrice({ metadata }, { now });
    assert.equal(web && web.cents, price.total);
    assert.equal(await websitePrice({ metadata: { ...metadata, places: "from gid-esb, to jfk, from zip 10118" } }, { now }), null);
    const draft = planNew({ trip: "one", fields: { ...ZIP_DAY, from: pickOf(ESB, now), stop1: pickOf(WOODBURY, now), to: pickOf(JFK_END, now), class: "suv", passengers: 2, rider_name: "Test Rider" } }, now);
    assert.deepEqual([draft.ends.stop1.place, draft.ends.stop1.zip], ["gid-woodbury", "10917"]);
    const manual = await websitePrice(manualView({ ...draft.booking, ends: draft.ends, livemode: false, pay_method: "cash" }), { now });
    assert.equal(manual && manual.cents, price.total);
    const long = `ChIJ${"x".repeat(466)}`;
    const ends = { from: { place: long, zone: "manhattan", text: ESB.label, zip: "10118" }, stop1: { place: WOODBURY.id, zone: "outside", text: WOODBURY.label, zip: "10917" }, to: { place: "jfk", zone: "jfk", text: "JFK" } };
    assert.equal(placeMeta(ends, 500), `from ${long}, to jfk, from zip 10118`);
    assert.equal(placeMeta({ ...ends, from: { ...ends.from, place: "gid-esb" } }, 500), "from gid-esb, to jfk, from zip 10118, stop1 gid-woodbury, stop1 zip 10917");
  } finally {
    delete process.env.PLACE_TICKET_SECRET;
    delete process.env.GOOGLE_MOCK;
  }
});

await test("a booking paid before whose Google pick has no ZIP code keeps the /book price when no ZIP code can change it, a Sprinter to JFK and a Business SUV at the Newark flat, and has none when one can, also for a stop", async () => {
  Object.assign(process.env, { PLACE_TICKET_SECRET: "ride-edits-site-ticket-secret-0123456789ab", GOOGLE_MOCK: "true" });
  try {
    const now = Date.parse("2026-12-10T12:00:00Z");
    for (const fields of [{ ...endOf("from", ESB, now), ...endOf("to", JFK_END, now), class: "sprinter", vehicle: "sprinter-executive" }, { ...endOf("from", { local: "ewr" }, now), ...endOf("to", ESB, now), class: "suv" }]) {
      const { price, metadata } = await tripPrice(fields, now);
      assert.match(metadata.places, /\b(from|to) zip 10118$/, fields.class);
      const web = await websitePrice({ metadata: { ...metadata, places: unzipped(metadata.places) } }, { now });
      assert.equal(web && web.cents, price.total, fields.class);
    }
    const springs = ZIP_TRIPS[1][2];
    const { price, metadata } = await tripPrice({ ...endOf("from", ESB, now), ...endOf("stop1", springs, now), ...endOf("to", JFK_END, now), class: "suv" }, now);
    const blind = await tripPrice({ ...endOf("from", ESB, now), ...endOf("stop1", springs, now, ""), ...endOf("to", JFK_END, now), class: "suv" }, now);
    assert.notEqual(blind.price.total, price.total, "the stop's ZIP code changes the price");
    assert.match(metadata.places, /, stop1 gid-springs, stop1 zip 11937$/);
    const web = await websitePrice({ metadata }, { now });
    assert.equal(web && web.cents, price.total);
    assert.equal(await websitePrice({ metadata: { ...metadata, places: metadata.places.replace(", stop1 zip 11937", "") } }, { now }), null);
  } finally {
    delete process.env.PLACE_TICKET_SECRET;
    delete process.env.GOOGLE_MOCK;
  }
});

await test("a late pickup moved past midnight by its time alone shows its day in the review and the owners' email, and a live ride warns on a time before 6 AM and on a move of 12 hours or more, both ways and for the return, while a short move in the day stays as it was", () => {
  const at = Date.parse("2026-12-15T15:00:00Z");
  const base = { id: "b40", state: "confirmed", service: "distance", direction: null, airport: null, booked_at: "2026-12-10T12:00:00+00:00", from_text: "200 Park Ave, New York, NY 10166", to_text: "350 5th Ave, New York, NY 10118",
    car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, ends: null, rider_name: "Ana Lopez", legs: [{ leg: 1, status: "assigned" }, { leg: 2, status: null }] };
  const review = (b, fields) => {
    const plan = planEdit(b, { fields }, at);
    return { rows: changeRows(pairsOf(b, plan.fields)).map((row) => [row.label, row.old, row.new]), warnings: rideWarnings(b, plan, at), lines: changeLines(pairsOf(b, plan.fields)) };
  };
  const late = { ...base, pickup_at: "2026-12-17T04:30:00+00:00", return_at: "2026-12-18T04:30:00+00:00" };
  assert.deepEqual(review(late, { time: "00:30" }), {
    rows: [["Pickup time", "Wed, Dec 16, 11:30 PM", "Wed, Dec 16, 12:30 AM"]],
    warnings: ["The new pickup is at 12:30 AM on Wed, Dec 16. Check the day and AM or PM.", "The pickup moves 23 hours earlier."],
    lines: ["Pickup time Wed, Dec 16, 11:30 PM to Wed, Dec 16, 12:30 AM"],
  });
  assert.deepEqual(review(late, { return_time: "00:30" }), {
    rows: [["Return time", "Thu, Dec 17, 11:30 PM", "Thu, Dec 17, 12:30 AM"]],
    warnings: ["The new return is at 12:30 AM on Thu, Dec 17. Check the day and AM or PM.", "The return moves 23 hours earlier."],
    lines: ["Return time Thu, Dec 17, 11:30 PM to Thu, Dec 17, 12:30 AM"],
  });
  const early = { ...base, pickup_at: "2026-12-17T05:30:00+00:00", return_at: "2026-12-19T15:00:00+00:00" };
  assert.deepEqual(review(early, { time: "23:30" }), {
    rows: [["Pickup time", "Thu, Dec 17, 12:30 AM", "Thu, Dec 17, 11:30 PM"]],
    warnings: ["The pickup moves 23 hours later."],
    lines: ["Pickup time Thu, Dec 17, 12:30 AM to Thu, Dec 17, 11:30 PM"],
  });
  const day = { ...base, pickup_at: "2026-12-16T14:00:00+00:00", return_at: null, legs: [{ leg: 1, status: "assigned" }] };
  assert.deepEqual(review(day, { time: "21:00" }), { rows: [["Pickup time", "Wed, Dec 16, 9:00 AM", "Wed, Dec 16, 9:00 PM"]], warnings: ["The pickup moves 12 hours later."], lines: ["Pickup time Wed, Dec 16, 9:00 AM to Wed, Dec 16, 9:00 PM"] });
  assert.deepEqual(review(day, { time: "10:00" }), { rows: [["Pickup time", "9:00 AM", "10:00 AM"]], warnings: [], lines: ["Pickup time 9:00 AM to 10:00 AM"] });
  assert.deepEqual(review(day, { date: "2026-12-19" }).warnings, ["The pickup moves 3 days later."]);
  assert.deepEqual(review(day, { time: "05:30" }).warnings, ["The new pickup is at 5:30 AM on Wed, Dec 16. Check the day and AM or PM."]);
  const done = { ...late, legs: [{ leg: 1, status: "completed" }, { leg: 2, status: "completed" }] };
  assert.deepEqual(review(done, { time: "00:30" }).warnings, []);
});

await test("New booking checks AM or PM on a return before 6 AM as it does on the pickup", () => {
  const at = Date.parse("2026-12-15T15:00:00Z");
  const fields = { date: "2026-12-17", time: "15:00", return_date: "2026-12-19", return_time: "01:30", from: { text: localById("lga").label, id: "lga" }, to: { text: localById("jfk-t4").label, id: "jfk-t4" }, class: "suv", passengers: 2, rider_name: "Ana Lopez" };
  const back = `The return goes from ${localById("jfk-t4").label} to ${localById("lga").label}.`;
  assert.deepEqual(newWarnings(planNew({ trip: "round", fields }, at), at), ["Return at 1:30 AM. Check AM or PM.", back]);
  assert.deepEqual(newWarnings(planNew({ trip: "round", fields: { ...fields, return_time: "13:30" } }, at), at), [back]);
  assert.deepEqual(newWarnings(planNew({ trip: "round", fields: { ...fields, time: "02:00" } }, at), at), ["Pickup at 2:00 AM. Check AM or PM.", "Return at 1:30 AM. Check AM or PM.", back]);
});

await test("the website price keeps the note /book shows about what is charged after the ride, so a manual hourly booking can say what its price leaves out", async () => {
  const at = Date.parse("2026-12-15T15:00:00Z");
  const hourly = planNew({ trip: "hour", fields: { date: "2026-12-20", time: "13:30", from: { text: localById("lga").label, id: "lga" }, hours: 4, class: "suv", passengers: 2, rider_name: "Ana Lopez" } }, at);
  const site = await websitePrice(manualView({ ...hourly.booking, ends: hourly.ends, livemode: false, pay_method: "cash" }), { now: at });
  assert.ok(site && site.cents > 0);
  assert.equal(site.later, "Tolls and parking are charged to your card after the ride.");
});

await test("saved trip ends keep their place, zone and ZIP code when the place ticket key or the Google server key changes: an end sealed with the older key still reads, the next Edit ride seals it again with the booking reference key, and a forged end still reads as forged", () => {
  const names = ["PLACE_TICKET_SECRET", "GOOGLE_MAPS_SERVER_KEY", "BOOKING_REF_SECRET", "GOOGLE_MOCK"];
  const was = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    for (const name of names) delete process.env[name];
    process.env.GOOGLE_MAPS_SERVER_KEY = "seal-test-google-server-key-AAAAAAAAAAAAAAAAAAAA";
    const at = Date.parse("2026-12-15T15:00:00Z");
    const court = "100 Court Street, Brooklyn, NY, USA";
    const draft = planNew({ trip: "one", fields: { date: "2026-12-20", time: "10:00", from: { text: localById("lga").label, id: "lga" }, to: { text: court, ticket: signTicket("gid-court", "brooklyn", court, at, 0, "", "11201") }, class: "suv", passengers: 2, rider_name: "Ana Lopez" } }, at);
    const row = { ...draft.booking, ends: draft.ends, livemode: false, pay_method: "cash" };
    const read = (value) => [manualView(value).metadata.zones || "", manualView(value).metadata.places || ""];
    const whole = ["from lga, to brooklyn", "from lga, to gid-court, to zip 11201"];
    assert.deepEqual(read(row), whole);
    process.env.PLACE_TICKET_SECRET = "seal-test-place-ticket-secret-0123456789abcdef";
    assert.deepEqual(read(row), whole);
    process.env.BOOKING_REF_SECRET = "seal-test-booking-ref-secret-0123456789abcdef";
    assert.deepEqual(read(row), whole);
    const booking = { ...row, id: "b41", state: "confirmed", legs: [], edit_version: 1, zips: {} };
    const edited = planEdit(booking, { fields: { time: "10:30" } }, at);
    assert.deepEqual(Object.entries(edited.ends || {}).map(([end, value]) => [end, value.zone, value.place, value.zip || ""]), [["from", "lga", "lga", ""], ["to", "brooklyn", "gid-court", "11201"]]);
    assert.deepEqual(edited.changed, ["pickup_at"]);
    const saved = { ...row, ...edited.next, ends: { ...row.ends, ...edited.ends } };
    assert.equal(planEdit({ ...booking, ...saved }, { fields: { time: "11:00" } }, at).ends, null);
    process.env.GOOGLE_MAPS_SERVER_KEY = "seal-test-google-server-key-BBBBBBBBBBBBBBBBBBBB";
    delete process.env.PLACE_TICKET_SECRET;
    assert.deepEqual(read(saved), whole);
    assert.deepEqual(read(row), ["", ""]);
    assert.deepEqual(read({ ...saved, ends: { ...saved.ends, to: { ...saved.ends.to, zip: "11937" } } }), ["from lga", "from lga"]);
    assert.deepEqual(read({ ...saved, ends: { ...saved.ends, to: { zone: "brooklyn", place: "anything" } } }), ["from lga", "from lga"]);
  } finally {
    for (const name of names) {
      if (was[name] === undefined) delete process.env[name];
      else process.env[name] = was[name];
    }
  }
});

smtp.server.close();
if (failures) {
  process.stderr.write(`\n${failures} failing\n`);
  process.exit(1);
}
