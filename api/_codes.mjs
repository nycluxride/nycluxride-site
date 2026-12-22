import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { CLASSES, CODE_AMOUNT, CODE_MINIMUM } from "./_rates.mjs";
import { CODE_COPY } from "./_copy.mjs";
import { portalSettings, rpc } from "./_portal.mjs";
import { clientKey, production } from "./_http.mjs";
import { readPhone } from "./_phone.mjs";
import { fill, money, CODE_CLASSES } from "./_trip.mjs";

export const CODE_SHAPE = /^[A-Z0-9]{3,20}$/;
export const CODE_MS = 3000;
export const CHECKS_PER_MINUTE = 30;
export const KEPT_CODE_MS = 30 * 60 * 1000;
export const KEPT_CODE_LIMIT = 5000;
export const CODE_TRIPS = ["airport", "city", "hourly"];
const REASONS = ["invalid", "ended", "used-up", "held", "customer", "customer-open", "tries", "changed", "ref-taken"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SESSION = /^cs_(live|test|mock)_[A-Za-z0-9]{8,200}$/;
const MOCK_DEMO = [
  { code: "WINTER10", kind: "percent", percent: 10 },
  { code: "SAVE20", kind: "amount", amount_cents: 2000 },
];

export const codesOn = (env = process.env) => env.DISCOUNT_CODES === "on";

let processKey = null;
function codeKey() {
  const secret = String(process.env.BOOKING_REF_SECRET || "").trim();
  if (secret) return createHmac("sha256", secret).update("nlr code v1").digest();
  const stripe = String(process.env.STRIPE_SECRET_KEY || "").trim();
  if (stripe) return createHmac("sha256", stripe).update("nlr code key v1").digest();
  if (!production() && process.env.TRACK_DEV_KEY === "on") return createHmac("sha256", "nlr-dev-ref").update("nlr code v1").digest();
  if (!processKey) {
    processKey = randomBytes(32);
    console.error("code-key");
  }
  return processKey;
}

const mac = (kind, value) => createHmac("sha256", codeKey()).update(`${kind} ${value}`).digest("hex");

export function emailKey(text) {
  const raw = String(text ?? "").trim().toLowerCase();
  const at = raw.lastIndexOf("@");
  if (at < 1 || at === raw.length - 1) return "";
  const domain = raw.slice(at + 1) === "googlemail.com" ? "gmail.com" : raw.slice(at + 1);
  const plain = raw.slice(0, at).replace(/\+.*$/, "");
  const local = domain === "gmail.com" ? plain.replace(/\./g, "") : plain;
  return local ? `${local}@${domain}` : "";
}

export const emailHash = (text) => (emailKey(text) ? mac("email", emailKey(text)) : null);

export function phoneHash(text, cc = "US") {
  const found = readPhone(String(text ?? ""), cc);
  return found.ok ? mac("phone", found.text.replace(/\D/g, "")) : null;
}

export const clientHash = (request) => mac("client", clientKey(request) || "local");

export const customerOf = (details = {}) => ({ email: emailHash(details.email), phone: phoneHash(details.phone, details.phone_cc || "US") });

const listText = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function codeText(reason, rule = null) {
  const text = CODE_COPY.reasons[reason] || CODE_COPY.reasons.invalid;
  if (reason === "car") return fill(text, { cars: listText(CODE_CLASSES.filter((cls) => rule.classes.includes(cls)).map((cls) => CLASSES[cls].name)) });
  if (reason === "trip") return fill(text, { trips: CODE_COPY.trips[CODE_TRIPS.filter((trip) => rule.trips.includes(trip)).join(" ")] || "" });
  if (reason === "minimum") return fill(text, { amount: money(rule.min_cents || 0) });
  return text;
}

export function ruleOf(body) {
  const whole = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
  if (!body || body.ok !== true || !UUID.test(String(body.id)) || !Number.isInteger(body.version) || !CODE_SHAPE.test(String(body.code))) return null;
  if (!(body.kind === "percent" ? whole(body.percent, 1, 50) : body.kind === "amount" ? whole(body.amount_cents, CODE_AMOUNT.min, CODE_AMOUNT.max) : false)) return null;
  if (!Array.isArray(body.classes) || !body.classes.length || !body.classes.every((cls) => CODE_CLASSES.includes(cls))) return null;
  if (!Array.isArray(body.trips) || !body.trips.length || !body.trips.every((trip) => CODE_TRIPS.includes(trip))) return null;
  if (body.min_cents !== null && body.min_cents !== undefined && !whole(body.min_cents, CODE_MINIMUM.min, CODE_MINIMUM.max)) return null;
  return Object.freeze({
    id: body.id,
    version: body.version,
    code: body.code,
    kind: body.kind,
    percent: body.kind === "percent" ? body.percent : null,
    amount_cents: body.kind === "amount" ? body.amount_cents : null,
    classes: [...body.classes],
    trips: [...body.trips],
    min_cents: Number.isInteger(body.min_cents) ? body.min_cents : null,
    per_customer: body.per_customer === true,
  });
}

function dbStore(settings) {
  const call = (fn, args) => rpc(settings, fn, args, null, CODE_MS);
  return {
    async check(code, { client, live, email = null, phone = null }) {
      const result = await call("code_check", { p_code: code, p_client: client, p_live: live, p_email: email, p_phone: phone });
      const body = result.ok ? result.body : null;
      if (!body || typeof body.ok !== "boolean") {
        console.error("code-check", result.status);
        return { down: true };
      }
      if (!body.ok) {
        if (body.guessing === true) console.error("code-guessing");
        return { reason: REASONS.includes(body.reason) ? body.reason : "invalid" };
      }
      const rule = ruleOf(body);
      if (!rule) console.error("code-rule");
      return rule ? { rule } : { down: true };
    },
    async hold(rule, { ref, cents, email = null, phone = null, client = null, live, until }) {
      const result = await call("code_hold", { p_id: rule.id, p_version: rule.version, p_ref: ref, p_cents: cents, p_email: email, p_phone: phone, p_client: client, p_live: live, p_until: until });
      const body = result.ok ? result.body : null;
      if (!body || typeof body.ok !== "boolean") {
        console.error("code-hold", result.status);
        return { down: true };
      }
      if (body.ok) return { ok: true };
      const open = Array.isArray(body.open) ? body.open.filter((item) => item && typeof item.ref === "string").map((item) => ({ ref: item.ref, session_id: SESSION.test(String(item.session_id)) ? item.session_id : null })) : [];
      return { reason: REASONS.includes(body.reason) ? body.reason : "invalid", open };
    },
    async session(ref, id) {
      const result = await call("code_session", { p_ref: ref, p_session: id });
      if (!result.ok) console.error("code-session", result.status);
      return result.ok && result.body === true;
    },
    async release(ref, id, why) {
      const result = await call("code_release", { p_ref: ref, p_session: id, p_why: why });
      if (!result.ok) console.error("code-release", result.status, why);
      return result.ok && result.body === true;
    },
    paid() {},
  };
}

const nyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
let mockSeed = null;
let mockState = null;

function mockData() {
  const seed = process.env.CODES_MOCK || "";
  if (mockState && mockSeed === seed) return mockState;
  let list = MOCK_DEMO;
  try {
    if (seed) list = JSON.parse(seed);
  } catch {
    list = [];
  }
  mockSeed = seed;
  mockState = { codes: new Map(), uses: [], tries: new Map(), down: list === "down" };
  for (const item of Array.isArray(list) ? list : []) {
    const id = randomUUID();
    mockState.codes.set(item.code, { id, version: 1, classes: CODE_CLASSES, trips: CODE_TRIPS, min_cents: null, max_uses: null, max_per_customer: null, ends_on: null, paused: false, percent: null, amount_cents: null, ...item, uses: undefined });
    for (const use of item.uses || []) mockState.uses.push({ code_id: id, ref: use.ref || String(10000000 + mockState.uses.length), state: use.state || "paid", live: use.live === true, email: use.email ? emailHash(use.email) : null, phone: use.phone ? phoneHash(use.phone) : null, client: use.client || null, session_id: use.session_id || null });
  }
  return mockState;
}

function mockStore() {
  const data = mockData();
  const byId = (id) => [...data.codes.values()].find((item) => item.id === id) || null;
  const mine = (use, email, phone) => Boolean((email && use.email === email) || (phone && use.phone === phone));
  const same = (use, email, phone) => Boolean(email && phone && use.email === email && use.phone === phone);
  const ended = (item) => Boolean(item.ends_on) && item.ends_on < nyToday();
  return {
    async check(code, { client, live, email = null, phone = null }) {
      if (data.down) return { down: true };
      const tried = data.tries.get(client) || new Set();
      if (tried.size >= 10) return { reason: "tries" };
      const item = data.codes.get(code);
      if (!item || item.paused) {
        data.tries.set(client, tried.add(code));
        return { reason: "invalid" };
      }
      if (ended(item)) return { reason: "ended" };
      const open = data.uses.filter((use) => use.code_id === item.id && use.live === live && ["held", "paid"].includes(use.state));
      if (item.max_uses !== null && open.filter((use) => !(use.state === "held" && mine(use, email, phone))).length >= item.max_uses) {
        return { reason: open.some((use) => use.state === "held" && !mine(use, email, phone)) ? "held" : "used-up" };
      }
      if (item.max_per_customer !== null && (email || phone) && open.filter((use) => use.state === "paid" && mine(use, email, phone)).length >= item.max_per_customer) return { reason: "customer" };
      return { rule: ruleOf({ ok: true, ...item, per_customer: item.max_per_customer !== null }) };
    },
    async hold(rule, { ref, cents, email = null, phone = null, client = null, live }) {
      if (data.down) return { down: true };
      const item = byId(rule.id);
      if (!item || item.paused) return { reason: "invalid", open: [] };
      if (ended(item)) return { reason: "ended", open: [] };
      if (item.version !== rule.version) return { reason: "changed", open: [] };
      const open = data.uses.filter((use) => use.code_id === item.id && use.live === live && ["held", "paid"].includes(use.state));
      const held = open.filter((use) => use.state === "held" && same(use, email, phone)).map((use) => ({ ref: use.ref, session_id: use.session_id }));
      if (item.max_uses !== null && open.length >= item.max_uses) return held.length ? { reason: "customer-open", open: held } : { reason: open.some((use) => use.state === "held") ? "held" : "used-up", open: [] };
      if (item.max_per_customer !== null && open.filter((use) => mine(use, email, phone)).length >= item.max_per_customer) return { reason: held.length || open.some((use) => use.state === "held" && mine(use, email, phone)) ? "customer-open" : "customer", open: held };
      if (item.max_uses !== null && client && open.some((use) => use.state === "held" && use.client === client && !same(use, email, phone))) return { reason: "held", open: [] };
      if (data.uses.some((use) => use.ref === ref)) return { reason: "ref-taken", open: [] };
      data.uses.push({ code_id: item.id, ref, state: "held", cents, live, email, phone, client, session_id: null });
      return { ok: true };
    },
    async session(ref, id) {
      const use = data.uses.find((item) => item.ref === ref && item.state === "held" && !item.session_id);
      if (use) use.session_id = id;
      return Boolean(use);
    },
    async release(ref, id) {
      const use = data.uses.find((item) => item.ref === ref && item.state === "held" && (!item.session_id || item.session_id === id));
      if (use) Object.assign(use, { state: "released", client: null });
      return Boolean(use);
    },
    paid(ref) {
      const use = data.uses.find((item) => item.ref === ref && item.state === "held");
      if (use) Object.assign(use, { state: "paid", client: null });
    },
  };
}

export function codeStore({ mock = false, env = process.env } = {}) {
  if (!codesOn(env)) return null;
  if (mock) return mockStore();
  const settings = portalSettings(env);
  return settings.off || settings.bad ? null : dbStore(settings);
}
