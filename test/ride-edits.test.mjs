import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, getCACertificates, setDefaultCACertificates } from "node:tls";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { MAIL, CALENDAR } from "../api/_copy.mjs";
import { sendReminders, MARK } from "../api/_remind.mjs";
import { changeLetter, moveChanges, bookingEvents, refundChanges } from "../api/_mail.mjs";
import { moveEvents, updateEvents } from "../api/_calendar.mjs";
import { overlay, viewLegs, letterId, planEdit, changeLines, changeRows, pairsOf, countsOf, tripFields, driverLines, driverLegs, rideWarnings, reuseOf } from "../api/_edits.mjs";
import { signTicket } from "../api/_ticket.mjs";
import { payLetter, refundLetter, differenceParams, descriptorOf, refundedNow } from "../api/_price-steps.mjs";
import { FLIGHT } from "../api/_trip.mjs";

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

await test("a difference Checkout Session pays only the difference by card, with no saved card, the booking's descriptor, the payment id in its metadata and a success page under the portal", () => {
  const params = differenceParams({ ref: "36000001", cents: 4000, price: 29000, paid: 25000, email: "ana.lopez@example.com", suffix: descriptorOf({ service: "airport", airport: "jfk", pickup_at: "2026-12-09T20:00:00Z" }), booking: "cs_live_original0001", step: 5, payment: 17, origin: "https://www.nycluxride.com", now: Date.parse("2026-12-08T12:00:00Z") });
  const get = (name) => params.get(name);
  assert.deepEqual([get("mode"), get("ui_mode"), get("submit_type"), get("allowed_payment_method_types[0]"), get("adaptive_pricing[enabled]")], ["payment", "hosted_page", "pay", "card", "false"]);
  assert.deepEqual([get("line_items[0][price_data][unit_amount]"), get("line_items[0][price_data][product_data][name]"), get("line_items[0][price_data][product_data][description]")], ["4000", "Ride change for trip 36000001", "New price $290.00. Paid before $250.00."]);
  assert.equal(get("payment_intent_data[statement_descriptor_suffix]"), "JFK DEC09");
  assert.deepEqual(["kind", "ref", "booking", "step", "payment", "price_cents", "before_cents"].map((k) => get(`metadata[${k}]`)), ["difference", "36000001", "cs_live_original0001", "5", "17", "29000", "25000"]);
  assert.equal(get("payment_intent_data[metadata][payment]"), "17");
  assert.equal(get("success_url"), "https://www.nycluxride.com/portal/paid");
  assert.equal(get("cancel_url"), null);
  assert.equal(get("customer_creation"), null);
  assert.equal(get("payment_intent_data[setup_future_usage]"), null);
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

smtp.server.close();
if (failures) {
  process.stderr.write(`\n${failures} failing\n`);
  process.exit(1);
}
