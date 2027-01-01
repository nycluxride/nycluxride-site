import { createHmac, randomBytes } from "node:crypto";
import { production, clientBudget, instanceBudget, clientBudgetBack, instanceBudgetBack } from "./_http.mjs";
import { DRIVER_GUEST } from "./_driver-host.mjs";

const PROJECT_URL = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const LOCAL_URL = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;
const PUBLISHABLE = /^sb_publishable_[A-Za-z0-9_-]{20,}$/;
const SECRET = /^sb_secret_[A-Za-z0-9_-]{20,}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const DISPATCH_NUMBER = /^\+[1-9](?:[\s().-]{0,2}\d){7,14}$/;
const CALL_MS = 8000;
const KEYS_MS = 600000;
const KEYS_RETRY_MS = 60000;
const SKEW_S = 30;
const MAX_TOKEN = 8192;
const REFUSED_PER_MINUTE = 5;
const REFUSED_PER_INSTANCE = 20;
const REFUSED_PER_TOKEN = 2;
const ALGS = {
  ES256: { kty: "EC", import: { name: "ECDSA", namedCurve: "P-256" }, verify: { name: "ECDSA", hash: "SHA-256" } },
  RS256: { kty: "RSA", import: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, verify: { name: "RSASSA-PKCS1-v1_5" } },
};

export const ACCESS_COOKIE = "__Secure-nlr_at";
export const REFRESH_COOKIE = "__Secure-nlr_rt";
export const DEVICE_COOKIE = "__Secure-nlr_known";
export const COOKIE_PATH = "/api/portal";
export const STAFF_DAYS = 14;
export const DRIVER_HOURS = 168;
export const CODE_HOURS = 24;
export const SHEET_HOURS = 48;
export const DEVICE_DAYS = 90;
export const STAFF = ["owner", "dispatcher"];
export const GUEST_DOMAIN = "guest.nycluxride.com";
export const guestEmail = (id, domain = GUEST_DOMAIN) => `ride-${id}@${domain}`;
export const guestEmails = (id) => [GUEST_DOMAIN, DRIVER_GUEST].map((domain) => guestEmail(id, domain));
export const isUuid = (value) => typeof value === "string" && UUID.test(value);

const text = (value) => String(value ?? "").trim();

export const portalWave = (env = process.env) => (text(env.PORTAL_WAVE) === "2" ? 2 : 1);

export function dispatchContact(env = process.env) {
  const phone = text(env.DISPATCH_WHATSAPP);
  if (!phone) return null;
  if (DISPATCH_NUMBER.test(phone)) return { phone, name: text(env.DISPATCH_NAME).slice(0, 40) };
  console.error("portal-dispatch-contact");
  return null;
}

export function portalSettings(env = process.env) {
  const url = text(env.SUPABASE_URL).replace(/\/+$/, "");
  const publishable = text(env.SUPABASE_PUBLISHABLE_KEY);
  const secret = text(env.SUPABASE_SECRET_KEY);
  if (!url && !publishable && !secret) return { off: true };
  const urlOk = PROJECT_URL.test(url) || (!production() && LOCAL_URL.test(url));
  if (!urlOk || !PUBLISHABLE.test(publishable) || !SECRET.test(secret)) return { bad: true };
  return { url, publishable, secret, issuer: `${url}/auth/v1` };
}

function parse(textBody) {
  try {
    return JSON.parse(textBody);
  } catch {
    return null;
  }
}

async function send(url, init, ms = CALL_MS) {
  try {
    const res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(ms) });
    const raw = await res.text();
    return { ok: res.ok, status: res.status, body: raw ? parse(raw) : null };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

const jsonInit = (method, headers, body) => ({
  method,
  headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export function authCall(settings, path, body, bearer) {
  const headers = { apikey: settings.publishable, ...(bearer && { Authorization: `Bearer ${bearer}` }) };
  return send(`${settings.url}/auth/v1/${path}`, jsonInit("POST", headers, body));
}

export const signOut = (settings, token) => authCall(settings, "logout?scope=local", {}, token);

export function adminCall(settings, method, path, body) {
  return send(`${settings.url}/auth/v1/admin/${path}`, jsonInit(method, { apikey: settings.secret }, body));
}

export function rpc(settings, fn, args, bearer, ms) {
  const headers = bearer ? { apikey: settings.publishable, Authorization: `Bearer ${bearer}` } : { apikey: settings.secret };
  return send(`${settings.url}/rest/v1/rpc/${fn}`, jsonInit("POST", { ...headers, "Content-Profile": "portal", "Accept-Profile": "portal" }, args || {}), ms);
}

const keyCache = new Map();

async function signingKeys(settings, fresh, seen) {
  const cached = keyCache.get(settings.url);
  const now = Date.now();
  if (cached && !fresh && now - cached.at < KEYS_MS) return cached.keys;
  if (cached && fresh && now - cached.at < KEYS_RETRY_MS) return cached.keys;
  const result = await send(`${settings.url}/auth/v1/.well-known/jwks.json`, { method: "GET", headers: { Accept: "application/json", apikey: settings.publishable } });
  const list = result.ok && result.body && Array.isArray(result.body.keys) ? result.body.keys : null;
  if (!list) {
    seen.unread = true;
    return cached ? cached.keys : [];
  }
  const keys = list.filter((key) => key && typeof key.kid === "string" && ALGS[key.alg] && ALGS[key.alg].kty === key.kty && (key.use === undefined || key.use === "sig") && (key.key_ops === undefined || (Array.isArray(key.key_ops) && key.key_ops.includes("verify"))));
  keyCache.set(settings.url, { at: now, keys });
  return keys;
}

const decode = (part) => Buffer.from(part, "base64url");
const json64 = (part) => parse(decode(part).toString("utf8"));
const notYet = (value, seconds) => value !== undefined && !(Number.isFinite(value) && value <= seconds + SKEW_S);

export async function verifyAccess(token, settings, now = Date.now(), { lapsed = false, seen = {} } = {}) {
  if (typeof token !== "string" || token.length > MAX_TOKEN) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => B64URL.test(part))) return null;
  const header = json64(parts[0]);
  const claims = json64(parts[1]);
  if (!header || !claims || (header.typ !== undefined && header.typ !== "JWT") || header.crit !== undefined || !ALGS[header.alg] || typeof header.kid !== "string") return null;
  let jwk = (await signingKeys(settings, false, seen)).find((key) => key.kid === header.kid);
  if (!jwk) jwk = (await signingKeys(settings, true, seen)).find((key) => key.kid === header.kid);
  if (!jwk || jwk.alg !== header.alg) return null;
  const alg = ALGS[header.alg];
  try {
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, n: jwk.n, e: jwk.e }, alg.import, false, ["verify"]);
    const ok = await crypto.subtle.verify(alg.verify, key, decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
  } catch {
    return null;
  }
  const seconds = now / 1000;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== settings.issuer || !audience.includes("authenticated") || claims.role !== "authenticated") return null;
  if (!Number.isFinite(claims.exp) || (!lapsed && claims.exp <= seconds)) return null;
  if (notYet(claims.iat, seconds) || notYet(claims.nbf, seconds)) return null;
  if (!isUuid(claims.sub) || claims.is_anonymous === true) return null;
  return claims;
}

export const roleOf = (claims) => text(claims && claims.app_metadata && claims.app_metadata.portal_role);

const STAFF_PAIR = [ACCESS_COOKIE, REFRESH_COOKIE];

export function cookieNames(guest) {
  if (!guest) return STAFF_PAIR;
  const key = guest.replace(/-/g, "");
  return [`__Secure-nlr_d${key}_at`, `__Secure-nlr_d${key}_rt`];
}

const PAIR = /^__Secure-nlr_d([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})_(?:at|rt)$/;

export function heldGuests(request) {
  const found = new Set();
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const m = PAIR.exec(part.slice(0, Math.max(0, part.indexOf("="))).trim());
    if (m) found.add(m.slice(1, 6).join("-"));
  }
  return [...found];
}

export function readCookies(request, guest) {
  const [accessName, refreshName] = cookieNames(guest);
  const found = {};
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const at = part.indexOf("=");
    if (at < 1) continue;
    const name = part.slice(0, at).trim();
    if (name === accessName) found.access = part.slice(at + 1).trim();
    if (name === refreshName) found.refresh = part.slice(at + 1).trim();
  }
  return found;
}

const cookie = (name, value, maxAge) =>
  `${name}=${value}; Path=${COOKIE_PATH}; Max-Age=${Math.max(0, Math.floor(maxAge))}; HttpOnly; Secure; SameSite=Strict`;

export function sessionCookies(session, maxAgeSeconds, guest) {
  const [accessName, refreshName] = cookieNames(guest);
  return [cookie(accessName, session.access_token, maxAgeSeconds), cookie(refreshName, session.refresh_token, maxAgeSeconds)];
}

export const clearCookies = (guest) => cookieNames(guest).map((name) => cookie(name, "", 0));
export const deviceCookie = (token) => cookie(DEVICE_COOKIE, token, DEVICE_DAYS * 86400);
export const newDevice = () => randomBytes(32).toString("base64url");
export const tryHash = (settings, kind, value) => (value ? createHmac("sha256", settings.secret).update(`${kind} ${value}`).digest("hex") : null);

export function deviceOf(request) {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const at = part.indexOf("=");
    const value = at > 0 && part.slice(0, at).trim() === DEVICE_COOKIE ? part.slice(at + 1).trim() : "";
    if (/^[A-Za-z0-9_-]{43}$/.test(value)) return value;
  }
  return "";
}

export function sessionShape(body) {
  if (!body || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") return null;
  if (!/^[A-Za-z0-9_.-]{20,8192}$/.test(body.access_token) || !/^[A-Za-z0-9_-]{8,512}$/.test(body.refresh_token)) return null;
  return { access_token: body.access_token, refresh_token: body.refresh_token };
}

const refreshing = new Map();

export async function resolveSession(request, settings, guest) {
  const { access, refresh } = readCookies(request, guest);
  const seen = {};
  const held = access ? await verifyAccess(access, settings, Date.now(), { lapsed: true, seen }) : null;
  if (held && held.exp > Date.now() / 1000) return { claims: held, token: access, refresh: refresh || "", cookies: [] };
  if (!access || !refresh || !/^[A-Za-z0-9_-]{8,512}$/.test(refresh)) return null;
  const left = guest ? DRIVER_HOURS * 3600 : STAFF_DAYS * 86400;
  if (held ? !(guest ? held.sub === guest && roleOf(held) === "driver" : STAFF.includes(roleOf(held))) || held.exp <= Date.now() / 1000 - left : !seen.unread || keyCache.has(settings.url)) return null;
  if (guest && (await linkGone(settings, guest))) return null;
  const key = `${guest || "staff"} ${held ? held.sub : ""} ${refresh}`;
  const pending = refreshing.get(key);
  if (pending) return pending;
  const run = refreshNow(request, settings, guest, held, refresh, left);
  refreshing.set(key, run);
  try {
    return await run;
  } finally {
    if (refreshing.get(key) === run) refreshing.delete(key);
  }
}

async function refreshNow(request, settings, guest, held, refresh, left) {
  const server = guest ? "portal-refresh-driver" : "portal-refresh-staff";
  const mine = held ? `portal-refresh-token ${held.sub}` : "";
  const back = (taken) => mine && instanceBudgetBack(mine, taken);
  if (mine && !instanceBudget(mine, REFUSED_PER_TOKEN)) return { transient: true, cookies: [] };
  if (!clientBudget(request, "portal-refresh", REFUSED_PER_MINUTE)) {
    back(Date.now());
    return { transient: true, cookies: [] };
  }
  if (!instanceBudget(server, REFUSED_PER_INSTANCE)) {
    back(Date.now());
    clientBudgetBack(request, "portal-refresh", Date.now());
    return { transient: true, cookies: [] };
  }
  const taken = Date.now();
  const result = await authCall(settings, "token?grant_type=refresh_token", { refresh_token: refresh });
  if (result.status === 0 || result.status === 429 || result.status >= 500) {
    back(taken);
    return { transient: true, cookies: [] };
  }
  const session = result.ok ? sessionShape(result.body) : null;
  if (!session) return null;
  back(taken);
  clientBudgetBack(request, "portal-refresh", taken);
  instanceBudgetBack(server, taken);
  const cookies = sessionCookies(session, left, guest);
  const checked = {};
  const claims = await verifyAccess(session.access_token, settings, Date.now(), { seen: checked });
  if (!claims) return checked.unread ? { transient: true, cookies, token: session.access_token } : null;
  return { claims, token: session.access_token, refresh: session.refresh_token, cookies };
}

export async function linkGone(settings, guest) {
  const state = await rpc(settings, "guest_state", { p_guest: guest });
  if (!state.ok || state.body !== "ended") return false;
  const why = await rpc(settings, "guest_reason", { p_guest: guest });
  return why.ok && why.body !== "completed";
}

export async function staffOff(request, settings) {
  const { access, refresh } = readCookies(request);
  const claims = access && refresh ? await verifyAccess(access, settings, Date.now(), { lapsed: true }) : null;
  if (!claims || !STAFF.includes(roleOf(claims))) return false;
  const result = await rpc(settings, "staff_off", { p_id: claims.sub });
  return result.ok && result.body === true;
}

export async function endGuests(settings, ids, reason) {
  let ended = 0;
  for (const id of ids || []) {
    if (!isUuid(id)) continue;
    const gone = await adminCall(settings, "DELETE", `users/${id}`);
    if (!gone.ok && gone.status !== 404) {
      console.error("portal-guest-delete", gone.status);
      continue;
    }
    const marked = await rpc(settings, "guest_removed", { p_guest: id, p_reason: reason });
    if (!marked.ok) console.error("portal-guest-mark", marked.status);
    else ended += 1;
  }
  return ended;
}
