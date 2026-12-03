import { jsonRequest, clientBudget, production } from "./_http.mjs";
import {
  portalSettings, authCall, adminCall, rpc, verifyAccess, roleOf, resolveSession, sessionCookies, sessionShape, clearCookies,
  endGuests, guestEmail, isUuid, signOut, portalWave, staffOff, STAFF, STAFF_DAYS, CODE_HOURS, DRIVER_HOURS,
} from "./_portal.mjs";

const MAX_BODY = 16384;
const SIGNINS_PER_MINUTE = 10;
const PASSWORDS_PER_MINUTE = 10;
const PASSWORD_MIN = 12;
const PASSWORD_MAX_BYTES = 72;
const TEMP_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const LINK_CHECKS_PER_MINUTE = 30;
const LINK_STATES = ["open", "locked", "code-expired", "ended"];
const CHANGED = ["reassigned", "unassigned", "driver-off", "refunded"];
const BAN = "876000h";
const WHEN = ["upcoming", "today", "soon", "week", "past", "all"];
const FILTERS = ["any", "unassigned", "assigned", "live", "completed", "refunded"];
const STATUSES = ["on_the_way", "arrived", "onboard", "completed"];
const SITE = "https://www.nycluxride.com";
const CODE = /^\d{6,10}$/;
const ALL = ["owner", "dispatcher", "driver"];
const DRIVER_OPS = ["ride", "ride-status"];
const WAVE_2_OPS = ["link", "driver-signin", "link-state", ...DRIVER_OPS];
const PICKUP = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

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
const str = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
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

const DB_CODES = { "42501": [403, "forbidden"], P0002: [404, "not-found"], "23505": [409, "tlc-taken"], "23514": [400, "invalid"], "22P02": [400, "invalid"], "22007": [400, "invalid"], "22008": [400, "invalid"] };
const KNOWN = ["bad-leg", "booking-closed", "driver-unavailable", "leg-completed", "leg-closed", "bad-status", "bad-filter", "self", "email-taken", "own-password"];
const ENDED = { "access-off": "access-off", "session-ended": "signed-out" };
const ended = (body) => (body && body.code === "42501" && Object.hasOwn(ENDED, body.message) ? ENDED[body.message] : "");

async function data(settings, fn, args, token) {
  const result = await rpc(settings, fn, args, token);
  if (result.ok) return result.body;
  const body = result.body || {};
  if (result.status === 401) throw new Refusal(401, "signed-out");
  if (ended(body)) throw new Refusal(401, ended(body));
  if (body.code === "42501" && body.message === "set-password") throw new Refusal(403, "set-password");
  if (body.code === "22023" && KNOWN.includes(body.message)) throw new Refusal(409, body.message);
  const mapped = DB_CODES[body.code];
  if (mapped) throw new Refusal(mapped[0], mapped[1]);
  if (result.status === 403) throw new Refusal(403, "forbidden");
  console.error("portal-rpc", fn, result.status, body.code || "");
  throw new Refusal(502, "database");
}

const user = (ctx, fn, args) => data(ctx.settings, fn, args, ctx.token);
const service = (ctx, fn, args) => data(ctx.settings, fn, args, null);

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
  return [`NYC LUX RIDE trip ${link.ref}${link.leg === 2 ? " (return)" : ""}`, `Pickup ${when}`, `Open ${url}`, "The code comes in a separate message.", "The link stops working after Ride Completed."].join("\n");
}

const codeMessage = (code) => `Code for your NYC LUX RIDE link: ${code}`;
const waUrl = (number, message) => (number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "");

async function issueLink(ctx, input) {
  const link = await user(ctx, "issue_link", { p_assignment: needId(input.assignment) });
  if (link.previous) await endGuests(ctx.settings, [link.previous], "replaced");
  const email = guestEmail(link.guest_id);
  const made = await adminCall(ctx.settings, "POST", "users", { id: link.guest_id, email, email_confirm: true, app_metadata: { portal_role: "driver" } });
  if (!made.ok) {
    console.error("portal-guest-create", made.status);
    throw new Refusal(502, "auth");
  }
  try {
    await service(ctx, "attach_guest", { p_guest: link.guest_id, p_email: email });
  } catch (error) {
    await endGuests(ctx.settings, [link.guest_id], "failed");
    throw error;
  }
  const generated = await adminCall(ctx.settings, "POST", "generate_link", { type: "magiclink", email });
  const props = generated.body && (generated.body.properties || generated.body);
  const code = props && typeof props.email_otp === "string" ? props.email_otp : "";
  if (!generated.ok || !CODE.test(code)) {
    console.error("portal-guest-code", generated.status);
    await endGuests(ctx.settings, [link.guest_id], "failed");
    throw new Refusal(502, "auth");
  }
  const url = `${origin(ctx.request)}/portal/ride#g=${link.guest_id}`;
  const issued = Date.now();
  const codeEnds = Math.min(issued + CODE_HOURS * 3600000, new Date(link.ends_at).getTime());
  const message = rideMessage(link, url);
  const wa = String(link.driver_whatsapp || link.driver_phone || "").replace(/\D/g, "");
  return {
    url, code, message, code_message: codeMessage(code), ends_at: link.ends_at, code_ends_at: new Date(codeEnds).toISOString(), driver: link.driver,
    whatsapp: waUrl(wa, message), whatsapp_code: waUrl(wa, codeMessage(code)),
  };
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

async function addStaff(ctx, d) {
  const input = { p_email: str(d.email, 254).toLowerCase(), p_name: str(d.name, 80), p_role: str(d.role, 20) };
  await user(ctx, "check_new_staff", input);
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
  return { ...me.body, wave: ctx.wave };
}

const OPS = {
  me: { roles: ALL, run: async (ctx) => ({ ...(await user(ctx, "me")), wave: ctx.wave }) },
  dashboard: { roles: STAFF, run: (ctx) => user(ctx, "dashboard") },
  bookings: {
    roles: STAFF,
    run: (ctx, d) => user(ctx, "list_bookings", { p_q: str(d.q, 80), p_when: oneOf(d.when, WHEN, "upcoming"), p_status: oneOf(d.status, FILTERS, "any"), p_limit: 50, p_offset: whole(d.offset, 0, 100000, 0) }),
  },
  calendar: {
    roles: STAFF,
    run: (ctx, d) => user(ctx, "calendar_counts", { p_start: isoDay(d.start), p_days: whole(d.days, 1, 42, 42), p_q: str(d.q, 80), p_status: oneOf(d.status, FILTERS, "any") }),
  },
  "calendar-rides": {
    roles: STAFF,
    run: (ctx, d) => user(ctx, "calendar_rides", { p_start: isoDay(d.start), p_days: whole(d.days, 1, 7, 7), p_q: str(d.q, 80), p_status: oneOf(d.status, FILTERS, "any") }),
  },
  booking: { roles: STAFF, run: (ctx, d) => user(ctx, "get_booking", { p_id: needId(d.id) }) },
  drivers: { roles: STAFF, run: (ctx, d) => user(ctx, "list_drivers", { p_q: str(d.q, 80), p_all: d.all === true }) },
  driver: { roles: STAFF, run: (ctx, d) => user(ctx, "get_driver", { p_id: needId(d.id) }) },
  "driver-save": {
    roles: STAFF,
    run: async (ctx, d) => {
      const expires = str(d.tlc_expires, 10);
      if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) throw new Refusal(400, "invalid");
      return revokeFrom(ctx, await user(ctx, "save_driver", {
        p_id: d.id === undefined || d.id === null ? null : needId(d.id), p_full_name: str(d.name, 80), p_phone: phoneE164(d.phone),
        p_whatsapp: phoneE164(d.whatsapp) || null, p_tlc_license: str(d.tlc_license, 20), p_tlc_expires: expires || null,
        p_notes: str(d.notes, 500), p_active: d.active !== false,
      }), "driver-off");
    },
  },
  assign: {
    roles: STAFF,
    run: async (ctx, d) => revokeFrom(ctx, await user(ctx, "assign_driver", { p_booking: needId(d.booking), p_leg: whole(d.leg, 1, 2, 0), p_driver: needId(d.driver) }), "reassigned"),
  },
  unassign: { roles: STAFF, run: async (ctx, d) => revokeFrom(ctx, await user(ctx, "unassign", { p_assignment: needId(d.assignment) }), "unassigned") },
  link: { roles: STAFF, run: (ctx, d) => issueLink(ctx, d) },
  status: {
    roles: STAFF,
    run: async (ctx, d) => {
      const status = oneOf(d.status, STATUSES, "");
      if (!status) throw new Refusal(400, "bad-status");
      return revokeFrom(ctx, await user(ctx, "staff_status", { p_assignment: needId(d.assignment), p_status: status }), "completed");
    },
  },
  staff: { roles: ["owner"], run: (ctx) => user(ctx, "list_staff") },
  "staff-active": {
    roles: ["owner"],
    run: async (ctx, d) => {
      const active = d.active === true;
      const result = await user(ctx, "set_staff_active", { p_id: needId(d.id), p_active: active });
      const banned = await adminCall(ctx.settings, "PUT", `users/${result.id}`, { ban_duration: active ? "none" : BAN });
      if (!banned.ok) console.error("portal-staff-ban", banned.status);
      return result;
    },
  },
  "staff-add": { roles: ["owner"], run: (ctx, d) => addStaff(ctx, d) },
  "staff-reset": { roles: ["owner"], run: (ctx, d) => resetStaff(ctx, d) },
  password: { roles: STAFF, run: (ctx, d) => changePassword(ctx, d) },
  ride: {
    roles: ["driver"],
    run: (ctx, d) => {
      if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
      return user(ctx, "my_ride");
    },
  },
  "ride-status": {
    roles: ["driver"],
    run: async (ctx, d) => {
      if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
      const status = oneOf(d.status, STATUSES, "");
      if (!status) throw new Refusal(400, "bad-status");
      const result = await revokeFrom(ctx, await user(ctx, "driver_status", { p_status: status }), "completed");
      if (result.status === "completed") ctx.cookies = clearCookies(ctx.guest);
      return result;
    },
  },
};

async function staffSignin(request, settings, d) {
  if (!clientBudget(request, "portal-signin", SIGNINS_PER_MINUTE)) return fail(429, "slow-down");
  const email = str(d.email, 254).toLowerCase();
  const password = typeof d.password === "string" ? d.password.slice(0, 200) : "";
  if (!email.includes("@") || password.length < 6) return fail(401, "wrong-login");
  const gate = await rpc(settings, "signin_gate", { p_email: email });
  if (!gate.ok || !gate.body) return fail(502, "database");
  if (!gate.body.ok) return fail(429, "locked-out");
  const result = await authCall(settings, "token?grant_type=password", { email, password });
  if (result.status === 429) {
    await rpc(settings, "signin_result", { p_email: email, p_ok: null });
    return fail(429, "slow-down");
  }
  if (result.status === 0 || result.status >= 500) return fail(502, "auth");
  const session = result.ok ? sessionShape(result.body) : null;
  if (!session) {
    if (result.status !== 400 || !result.body || result.body.error_code !== "user_banned") return fail(401, "wrong-login");
    const off = await rpc(settings, "signin_off", { p_email: email, p_password: password });
    return off.ok && off.body === true ? fail(401, "access-off", clearCookies()) : fail(401, "wrong-login");
  }
  await rpc(settings, "signin_result", { p_email: email, p_ok: true });
  const claims = await verifyAccess(session.access_token, settings);
  const me = claims && STAFF.includes(roleOf(claims)) ? await rpc(settings, "me", {}, session.access_token) : null;
  if (!me || !me.ok || !me.body || !STAFF.includes(me.body.role)) {
    await signOut(settings, session.access_token);
    const off = me && !me.ok && ended(me.body) === "access-off";
    return off ? fail(401, "access-off", clearCookies()) : fail(403, "not-staff", clearCookies());
  }
  return respond(200, { kind: "ok", data: { ...me.body, wave: portalWave() } }, sessionCookies(session, STAFF_DAYS * 86400));
}

async function driverSignin(request, settings, d) {
  if (!clientBudget(request, "portal-code", SIGNINS_PER_MINUTE)) return fail(429, "slow-down");
  const guest = isUuid(d.guest) ? d.guest : "";
  const code = typeof d.code === "string" ? d.code.replace(/\s/g, "") : "";
  if (!guest) return fail(410, "ended");
  if (!CODE.test(code)) return fail(400, "wrong-code");
  const gate = await rpc(settings, "guest_gate", { p_guest: guest });
  if (!gate.ok || !gate.body) return fail(502, "database");
  if (!gate.body.ok) return fail(gate.body.reason === "locked" ? 423 : 410, ["locked", "code-expired"].includes(gate.body.reason) ? gate.body.reason : "ended");
  const untried = async (status, reason) => {
    await rpc(settings, "guest_result", { p_guest: guest, p_ok: null });
    return fail(status, reason);
  };
  const email = guestEmail(guest);
  const lifetime = (new Date(gate.body.ends_at).getTime() - Date.now()) / 1000;
  if (gate.body.email !== email || !(lifetime > 0)) return untried(410, "ended");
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
    return respond(200, { kind: "ok", data: { role: "driver" } }, sessionCookies(session, Math.min(lifetime, DRIVER_HOURS * 3600), guest));
  }
  if (result.status === 0 || result.status >= 500) return fail(502, "auth");
  const marked = await rpc(settings, "guest_result", { p_guest: guest, p_ok: false });
  const left = marked.ok && marked.body ? marked.body.left : 0;
  return fail(left > 0 ? 401 : 423, left > 0 ? "wrong-code" : "locked", [], { left });
}

async function linkState(request, settings, d) {
  if (!clientBudget(request, "portal-link", LINK_CHECKS_PER_MINUTE)) return fail(429, "slow-down");
  if (!isUuid(d.guest)) return respond(200, { kind: "ok", data: { state: "ended" } });
  const result = await rpc(settings, "guest_state", { p_guest: d.guest });
  if (!result.ok || !LINK_STATES.includes(result.body)) return fail(502, "database");
  if (result.body !== "ended") return respond(200, { kind: "ok", data: { state: result.body } });
  const why = await rpc(settings, "guest_reason", { p_guest: d.guest });
  const reason = why.ok && CHANGED.includes(why.body) ? why.body : "";
  return respond(200, { kind: "ok", data: { state: "ended", ...(reason && { reason }) } });
}

async function signout(request, settings) {
  const session = await resolveSession(request, settings);
  if (session) await signOut(settings, session.token);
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
  const wave = portalWave();
  if (wave < 2 && WAVE_2_OPS.includes(op)) return fail(404, "drivers-off");
  if (op === "signin") return staffSignin(request, settings, d);
  if (op === "driver-signin") return driverSignin(request, settings, d);
  if (op === "link-state") return linkState(request, settings, d);
  if (op === "signout") return signout(request, settings);
  const spec = Object.hasOwn(OPS, op) ? OPS[op] : null;
  if (!spec) return fail(400, "unknown");
  const guest = DRIVER_OPS.includes(op) ? (isUuid(d.guest) ? d.guest : "") : null;
  if (guest === "") return fail(400, "bad-id");
  const session = await resolveSession(request, settings, guest);
  if (!session) return fail(401, !guest && (await staffOff(request, settings)) ? "access-off" : "signed-out", clearCookies(guest));
  const ctx = { request, settings, guest, wave, token: session.token, claims: session.claims, cookies: [...session.cookies] };
  const role = roleOf(session.claims);
  if (!spec.roles.includes(role) || (wave < 2 && !STAFF.includes(role))) return fail(403, "forbidden", ctx.cookies);
  try {
    const result = await spec.run(ctx, d);
    return respond(200, { kind: "ok", data: result }, ctx.cookies);
  } catch (error) {
    if (error instanceof Refusal) {
      const cookies = error.status === 401 ? clearCookies(guest) : ctx.cookies;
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
