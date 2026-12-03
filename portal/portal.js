(() => {
"use strict";

const TZ = "America/New_York";
const SVG = "http://www.w3.org/2000/svg";
const STAFF_ROLES = ["owner", "dispatcher"];
const STEPS = ["assigned", "on_the_way", "arrived", "onboard", "completed"];
const LIVE = ["on_the_way", "arrived", "onboard"];
const STATUS = {
  assigned: "Assigned",
  on_the_way: "On the way",
  arrived: "Arrived",
  onboard: "Passenger onboard",
  completed: "Ride completed",
  cancelled: "Reassigned",
};
const STEP_LABEL = { assigned: "Assigned", on_the_way: "On the way", arrived: "Arrived", onboard: "Onboard", completed: "Completed" };
const SERVICE = { airport: "Airport transfer", distance: "Point to point", hourly: "By the hour" };
const AIRPORTS = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro", hpn: "Westchester", isp: "Islip" };
const CONTACT = { whatsapp: "WhatsApp", text: "Text", call: "Call", email: "Email" };
const ENDED = {
  completed: "Driver link closed after Ride Completed",
  replaced: "Old driver link stopped",
  reassigned: "Driver link stopped, new driver",
  unassigned: "Driver link stopped",
  "driver-off": "Driver link stopped, driver turned off",
  refunded: "Driver link stopped, booking refunded",
};
const EVENT_TEXT = {
  booked: (e) => (e.detail && e.detail.source === "import" ? "Imported from Stripe" : "Booked and paid on the website"),
  updated: () => "Booking details updated",
  refunded: () => "Refunded in full",
  assigned: (e) => `${e.driver || "Driver"} assigned`,
  unassigned: (e) => `${e.driver || "Driver"} taken off this ride`,
  link_issued: (e) => (e.detail && e.detail.n > 1 ? "New driver link made, the old one stopped" : "Driver link made"),
  code_failed: () => "Wrong code entered on the driver link",
  signed_in: (e) => `${e.driver || "Driver"} opened the ride`,
  status: (e) => STATUS[e.status] || "Status changed",
  access_ended: (e) => ENDED[e.detail && e.detail.reason] || "Driver link closed",
};
const ERRORS = {
  network: "No connection. Check the internet and try again.",
  "wrong-login": "That email and password did not match.",
  "not-staff": "This login does not have portal access.",
  "slow-down": "Too many tries. Wait a minute and try again.",
  forbidden: "You do not have access to that.",
  "not-found": "That record was not found.",
  "bad-id": "That record was not found.",
  "tlc-taken": "Another driver already has this TLC license number.",
  invalid: "Check the phone numbers and the TLC license number.",
  "booking-closed": "This booking was refunded, so it cannot get a driver.",
  "driver-unavailable": "That driver is turned off.",
  "leg-completed": "This ride is already completed.",
  "leg-closed": "This ride is closed.",
  "bad-leg": "This booking has no return ride.",
  self: "You cannot turn off your own access.",
  auth: "The sign in service did not answer. Try again.",
  database: "The portal database did not answer. Try again.",
  off: "The portal is not switched on yet.",
  config: "The portal is not set up yet.",
  origin: "This page was opened from another site. Open the portal again.",
  "locked-out": "Too many wrong passwords for this email. Wait 15 minutes and try again.",
  "access-off": "Your access is turned off. Ask the owner.",
  "password-short": "Use at least 12 characters.",
  "password-long": "Use at most 72 characters.",
  "wrong-password": "That is not your current password.",
  "same-password": "Pick a new password, not the one you have now.",
  "weak-password": "That password is too easy to guess. Pick another one.",
  mismatch: "The two new passwords do not match.",
  "need-current": "Enter your current password.",
  "email-taken": "That email already has a login.",
  "own-password": "Use Change password in your menu for your own password.",
};

const formats = {
  time: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
  day: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }),
  longDay: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }),
  dayKey: new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }),
  hour: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }),
  month: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "long" }),
  date: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }),
};

const at = (value) => new Date(value);
const time = (value) => formats.time.format(at(value));
const day = (value) => formats.day.format(at(value));
const dayKey = (value) => formats.dayKey.format(at(value));
const when = (value) => `${day(value)}, ${time(value)}`;
const todayKey = () => dayKey(new Date());
const shiftDay = (key, n) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const tomorrowKey = () => shiftDay(todayKey(), 1);
const yesterdayKey = () => shiftDay(todayKey(), -1);
const relativeDay = (value) => {
  const key = dayKey(value);
  if (key === todayKey()) return "Today";
  if (key === tomorrowKey()) return "Tomorrow";
  if (key === yesterdayKey()) return "Yesterday";
  return "";
};
const dayName = (value) => relativeDay(value) || formats.longDay.format(at(value));
const shortWhen = (value) => relativeDay(value) || day(value);
const dateOnly = (value) => formats.date.format(new Date(`${value}T00:00:00Z`));
const money = (cents) => `$${(Number(cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const digits = (value) => String(value || "").replace(/\D/g, "");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "NL";
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
const place = (value) => String(value || "").replace(/, USA$/, "");
const phoneText = (value) => {
  const d = digits(value);
  if (!d) return "";
  if (d.length === 11 && d[0] === "1") return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return `+${d}`;
};

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false || kid === "") continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((kid) => kid !== null && kid !== undefined && kid !== false && kid !== ""));
}

function icon(name, extra = "") {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", `icon ${extra}`.trim());
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

const app = document.getElementById("app");
const live = document.getElementById("live");
const session = { me: null, open: null, refresh: null, list: "#/bookings" };
const driverLinks = () => Boolean(session.me && session.me.wave === 2);
const cache = { drivers: null };
let renderToken = 0;
let poll = 0;

function announce(text) {
  live.textContent = "";
  setTimeout(() => {
    live.textContent = text;
  }, 30);
}

class SignedOut extends Error {}

async function api(op, data = {}) {
  let res;
  try {
    res = await fetch("/api/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ op, ...data }),
    });
  } catch {
    offline(true);
    throw Object.assign(new Error("network"), { code: "network", status: 0 });
  }
  offline(false);
  let body = {};
  try {
    body = await res.json();
  } catch {}
  if (res.ok && body && body.kind === "ok") return body.data;
  if (res.status === 401 && body && ["signed-out", "access-off", "password-saved"].includes(body.code)) throw Object.assign(new SignedOut(body.code), { code: body.code });
  if (res.status === 403 && body && body.code === "set-password") throw Object.assign(new SignedOut(body.code), { code: body.code });
  const code = (body && body.code) || "error";
  throw Object.assign(new Error(code), { code, status: res.status, body });
}

const errorText = (error) => ERRORS[error && error.code] || "The portal did not answer.";

function offline(down) {
  const bar = document.querySelector(".offline");
  if (!down) {
    if (bar) bar.remove();
    return;
  }
  if (bar || !document.querySelector(".topbar")) return;
  document.querySelector(".topbar").after(h("div", { class: "offline", role: "status" }, "You are offline. Changes will not save until the connection is back."));
}

function brand(tag) {
  return h("span", { class: "brand" },
    h("img", { class: "brand__mark", src: "/fleet/logo-96.webp", width: "40", height: "40", alt: "" }),
    h("span", { class: "brand__word" },
      h("span", { class: "brand__name" }, "NYC ", h("span", {}, "LUX"), " RIDE"),
      h("span", { class: "brand__tag" }, tag)));
}

function clock(value) {
  const [hm, meridiem] = time(value).split(" ");
  return [hm, h("small", {}, meridiem)];
}

function legState(leg) {
  if (leg.state === "refunded") return "refunded";
  if (!leg.assignment_id) return "open";
  if (leg.status === "completed") return "completed";
  if (leg.access_ends_at && Date.parse(leg.access_ends_at) <= Date.now()) return "unclosed";
  if (leg.driver_active === false) return "driver-off";
  return leg.status;
}

const span = (ms) => {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
};

const stamp = (value) => (dayKey(value) === todayKey() ? time(value) : `${shortWhen(value)} ${time(value)}`);

function alertFor(leg) {
  const state = legState(leg);
  const now = Date.now();
  if (state === "unclosed") return "Not marked completed";
  if (state === "arrived" && leg.status_at && now - Date.parse(leg.status_at) >= 20 * 60000) return `Arrived ${span(now - Date.parse(leg.status_at))} ago, not onboard yet`;
  if (state !== "assigned") return "";
  const left = Date.parse(leg.starts_at) - now;
  if (left > 30 * 60000) return "";
  const lead = driverLinks() && !leg.link_issued_at ? "Link not sent" : "Not on the way";
  const what = leg.service === "hourly" && leg.leg === 1 ? "start" : "pickup";
  return Math.abs(left) < 60000 ? `${lead}, ${what} now` : left > 0 ? `${lead}, ${what} in ${span(left)}` : `${lead}, ${what} was ${span(left)} ago`;
}

function linkText(leg) {
  if (!driverLinks() || legState(leg) !== "assigned") return "";
  if (!leg.link_issued_at) return "Link not sent";
  return leg.link_opened_at ? `Driver opened ${stamp(leg.link_opened_at)}` : `Link sent ${stamp(leg.link_issued_at)}`;
}

function statusChip(leg) {
  const state = legState(leg);
  if (state === "refunded") return h("span", { class: "chip chip--refunded" }, "Refunded");
  if (state === "open") return h("span", { class: "chip chip--open" }, "Needs a driver");
  if (state === "driver-off") return h("span", { class: "chip chip--open" }, "Driver turned off");
  if (state === "unclosed") return h("span", { class: "chip chip--inactive" }, "Not completed");
  return h("span", { class: `chip chip--${state}${LIVE.includes(state) ? " chip--live" : ""}` }, STATUS[state] || state);
}

function stepper(status, times = {}) {
  const now = STEPS.indexOf(status);
  return h("ol", { class: "stepper", "aria-label": `Ride status, ${STATUS[status] || status}` },
    STEPS.map((step, i) => {
      const done = i < now || (i === now && step === "completed");
      const cls = done ? "step step--done" : i === now ? "step step--now" : "step";
      return h("li", { class: cls, "aria-current": i === now ? "step" : null },
        h("span", { class: "step__dot" }, done ? icon("check") : null),
        h("span", {}, STEP_LABEL[step]),
        times[step] ? h("time", { datetime: times[step] }, time(times[step])) : null);
    }));
}

let toastTimer = 0;
function toast(message, { warn = false } = {}) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: `toast${warn ? " toast--warn" : ""}`, "aria-hidden": "true" }, h("p", {}, icon(warn ? "alert" : "check"), message));
  announce(message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2800);
}

const page = () => [document.getElementById("app"), document.querySelector(".skip")].filter(Boolean);

function sheet(title, body, { onClose, returnTo } = {}) {
  const previous = document.activeElement;
  const heading = h("h2", { id: "sheet-title" }, title);
  const panel = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title" },
    h("span", { class: "sheet__grip", "aria-hidden": "true" }),
    h("div", { class: "sheet__head" }, heading, h("button", { class: "icon-btn", type: "button", "aria-label": "Close", onclick: () => close() }, icon("close"))),
    h("div", { class: "sheet__body" }, body));
  const wrap = h("div", { class: "sheet-wrap", onclick: (event) => event.target === wrap && close() }, panel);
  const onKey = (event) => {
    if (event.key === "Escape") close();
    if (event.key !== "Tab") return;
    const items = [...panel.querySelectorAll("a[href],button:not([disabled]),input,select,textarea")];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  function close() {
    document.removeEventListener("keydown", onKey);
    if (!wrap.isConnected) return;
    wrap.remove();
    document.body.classList.remove("has-sheet");
    for (const el of page()) el.inert = false;
    const main = document.getElementById("main");
    const back = previous && previous.isConnected && previous !== document.body && previous !== main ? previous : (returnTo && returnTo()) || main;
    if (back) back.focus();
    if (onClose) onClose();
  }
  document.body.append(wrap);
  document.body.classList.add("has-sheet");
  for (const el of page()) el.inert = true;
  document.addEventListener("keydown", onKey);
  (panel.querySelector("[data-autofocus]") || panel.querySelector(".sheet__body button, .sheet__body a") || panel.querySelector("button")).focus();
  return { close, panel };
}

const closeSheets = () => {
  for (const wrap of document.querySelectorAll(".sheet-wrap")) wrap.remove();
  document.body.classList.remove("has-sheet");
  for (const el of page()) el.inert = false;
};

async function writeClipboard(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function copyButton(label, value, done, { cls = "btn btn--ghost", glyph = "copy" } = {}) {
  const text = h("span", {}, label);
  const mark = icon(glyph);
  const button = h("button", { class: cls, type: "button" }, mark, text);
  let reset = 0;
  button.addEventListener("click", async () => {
    if (!(await writeClipboard(value))) {
      toast("Copy did not work. Press and hold the text to copy it.", { warn: true });
      return;
    }
    clearTimeout(reset);
    button.classList.add("is-done");
    mark.firstChild.setAttribute("href", "#i-check");
    text.textContent = "Copied";
    toast(done);
    reset = setTimeout(() => {
      button.classList.remove("is-done");
      mark.firstChild.setAttribute("href", `#i-${glyph}`);
      text.textContent = label;
    }, 2200);
  });
  return button;
}

function mapsUrl(from, to, stops = []) {
  const params = new URLSearchParams({ api: "1", origin: from || "", destination: to || "", travelmode: "driving" });
  const via = stops.filter(Boolean);
  if (via.length) params.set("waypoints", via.join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

function waLink(phone) {
  const d = digits(phone);
  return d ? `https://wa.me/${d}` : "";
}

function contactButtons(phone, whatsapp, { size = "btn--sm" } = {}) {
  const wa = waLink(whatsapp || phone);
  return [
    phone ? h("a", { class: `btn btn--ghost ${size}`, href: `tel:${phone}` }, icon("phone"), "Call") : null,
    wa ? h("a", { class: `btn btn--ghost ${size} wa`, href: wa, target: "_blank", rel: "noopener noreferrer" }, icon("whatsapp", "icon--fill"), "WhatsApp") : null,
  ];
}

function empty(title, text, { glyph = "calendar", action = null, error = false, quiet = false } = {}) {
  return h("div", { class: `empty${error ? " empty--error" : ""}${quiet ? " empty--quiet" : ""}`, role: error ? "alert" : null },
    h("span", { class: "empty__mark", "aria-hidden": "true" }, icon(glyph)),
    h("b", {}, title), text ? h("p", {}, text) : null, action);
}

function rideBones(n = 4) {
  return h("div", { class: "rides", "aria-hidden": "true" }, Array.from({ length: n }, () => h("div", { class: "skeleton" },
    h("span", { class: "bone bone--time" }),
    h("span", { class: "skeleton__lines" }, h("span", { class: "bone" }), h("span", { class: "bone" }), h("span", { class: "bone" })),
    h("span", { class: "bone bone--chip" }))));
}

function loading(main, { stats = 0, rides = 4, head = true } = {}) {
  main.setAttribute("aria-busy", "true");
  fill(main,
    head ? h("div", { class: "page-head", "aria-hidden": "true" }, h("div", { class: "stack stack--tight" }, h("span", { class: "bone bone--eyebrow" }), h("span", { class: "bone bone--heading" }))) : null,
    stats ? h("div", { class: "stats stats--bones", "aria-hidden": "true" }, Array.from({ length: stats }, () => h("div", { class: "stat" }, h("span", { class: "bone" }), h("span", { class: "bone" })))) : null,
    h("div", { class: stats ? "section" : "" }, rideBones(rides)),
    h("p", { class: "sr-only" }, "Loading"));
}

const done = (main) => main.removeAttribute("aria-busy");

const isOwner = () => Boolean(session.me && session.me.role === "owner");

function route() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  return { parts: path.split("/").filter(Boolean), query: new URLSearchParams(query) };
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function greeting() {
  const hour = Number(formats.hour.format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function stopPolling() {
  clearInterval(poll);
  poll = 0;
  session.refresh = null;
}

function signinView({ note = "", error = "" } = {}) {
  stopPolling();
  closeSheets();
  document.title = "Sign in | NYC LUX RIDE Dispatch";
  const notes = {
    "signed-out": ["notice notice--ok", "check", "You are signed out."],
    expired: ["notice notice--info", "clock", "Your session ended. Sign in again to carry on."],
    "password-saved": ["notice notice--ok", "check", "Password saved. Sign in with your new password."],
  };
  const shown = notes[note];
  const problem = h("p", { class: "notice notice--error", role: "alert", hidden: !error }, icon("alert"), h("span", {}, error));
  const say = (message) => {
    problem.lastChild.textContent = message;
    problem.hidden = !message;
  };
  const email = h("input", { class: "input", id: "email", type: "email", name: "email", autocomplete: "username", inputmode: "email", autocapitalize: "none", spellcheck: "false", required: true });
  const password = h("input", { class: "input", id: "password", type: "password", name: "password", autocomplete: "current-password", required: true });
  const reveal = h("button", { class: "pass__toggle", type: "button", "aria-controls": "password", "aria-pressed": "false" }, "Show");
  reveal.addEventListener("click", () => {
    const showing = password.type === "text";
    password.type = showing ? "password" : "text";
    reveal.textContent = showing ? "Show" : "Hide";
    reveal.setAttribute("aria-pressed", String(!showing));
    password.focus();
  });
  const button = h("button", { class: "btn btn--block", type: "submit" }, "Sign in");
  const form = h("form", {
    novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      say("");
      email.removeAttribute("aria-invalid");
      password.removeAttribute("aria-invalid");
      if (!email.value.includes("@")) {
        email.setAttribute("aria-invalid", "true");
        say("Enter the email you use for the portal.");
        email.focus();
        return;
      }
      if (!password.value) {
        password.setAttribute("aria-invalid", "true");
        say("Enter your password.");
        password.focus();
        return;
      }
      button.disabled = true;
      button.classList.add("is-busy");
      button.setAttribute("aria-label", "Signing in");
      try {
        session.me = await api("signin", { email: email.value.trim(), password: password.value });
        password.value = "";
        start({ focus: true });
      } catch (err) {
        say(errorText(err));
        button.disabled = false;
        button.classList.remove("is-busy");
        button.removeAttribute("aria-label");
        if (err.code === "wrong-login") password.setAttribute("aria-invalid", "true");
        password.select();
      }
    },
  },
  h("div", { class: "field" }, h("label", { class: "field__label", for: "email" }, "Email"), email),
  h("div", { class: "field" }, h("label", { class: "field__label", for: "password" }, "Password"), h("div", { class: "pass" }, password, reveal)),
  problem, button);
  fill(app, h("main", { class: "gate", id: "main", tabindex: "-1" },
    h("div", { class: "gate__card" }, brand("Dispatch"),
      h("h1", {}, "Sign in"),
      h("p", { class: "muted" }, "Bookings, drivers and rides in one place."),
      shown ? h("p", { class: shown[0], role: "status" }, icon(shown[1]), h("span", {}, shown[2])) : null,
      form,
      h("p", { class: "gate__foot" }, icon("lock"), "Private portal for NYC LUX RIDE staff."))));
  email.focus();
}

function expired(err) {
  if (err && err.code === "set-password" && session.me) {
    session.me = { ...session.me, set_password: true };
    return passwordGate();
  }
  session.me = null;
  cache.drivers = null;
  signinView(err && err.code === "access-off" ? { error: errorText(err) } : { note: err && err.code === "password-saved" ? "password-saved" : "expired" });
}

const byteLength = (value) => new TextEncoder().encode(value).length;

function passwordForm({ withCurrent, label, onDone }) {
  const problem = h("p", { class: "notice notice--error", role: "alert", hidden: true }, icon("alert"), h("span", {}));
  const say = (message) => {
    problem.lastChild.textContent = message;
    problem.hidden = !message;
  };
  const input = (id, autocomplete) => h("input", { class: "input", id, type: "password", autocomplete, autocapitalize: "none", spellcheck: "false", maxlength: "200", required: true });
  const current = withCurrent ? input("pw-current", "current-password") : null;
  const next = input("pw-new", "new-password");
  const again = input("pw-again", "new-password");
  const fields = [current, next, again].filter(Boolean);
  fields[0].setAttribute("data-autofocus", "");
  next.setAttribute("aria-describedby", "pw-new-hint");
  const show = h("input", { type: "checkbox" });
  show.addEventListener("change", () => {
    for (const el of fields) el.type = show.checked ? "text" : "password";
  });
  const button = h("button", { class: "btn btn--block", type: "submit" }, label);
  const busy = (on) => {
    button.disabled = on;
    button.classList.toggle("is-busy", on);
  };
  const field = (text, el, hint) => h("div", { class: "field" }, h("label", { class: "field__label", for: el.id }, text), el, hint ? h("span", { class: "field__hint", id: `${el.id}-hint` }, hint) : null);
  const mark = (el, code) => {
    if (el) el.setAttribute("aria-invalid", "true");
    say(ERRORS[code] || errorText({ code }));
    (el || button).focus();
  };
  const form = h("form", {
    class: "pw-form", novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      say("");
      for (const el of fields) el.removeAttribute("aria-invalid");
      if (current && !current.value) return mark(current, "need-current");
      if (next.value.length < 12) return mark(next, "password-short");
      if (byteLength(next.value) > 72) return mark(next, "password-long");
      if (again.value !== next.value) return mark(again, "mismatch");
      if (current && current.value === next.value) return mark(next, "same-password");
      busy(true);
      try {
        const me = await api("password", current ? { current: current.value, password: next.value } : { password: next.value });
        for (const el of fields) el.value = "";
        onDone(me);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        busy(false);
        const target = err.code === "wrong-password" ? current : ["password-short", "password-long", "weak-password", "same-password"].includes(err.code) ? next : null;
        mark(target, err.code);
      }
    },
  },
  current ? field("Current password", current) : null,
  field("New password", next, "At least 12 characters."),
  field("New password again", again),
  h("label", { class: "check" }, show, "Show passwords"),
  problem, button);
  return { form, first: fields[0] };
}

function passwordGate() {
  stopPolling();
  closeSheets();
  document.title = "Set your password | NYC LUX RIDE Dispatch";
  const { form, first } = passwordForm({
    withCurrent: false, label: "Save password",
    onDone: (me) => {
      session.me = { ...session.me, ...me, set_password: false };
      toast("Password saved");
      start({ focus: true });
    },
  });
  const out = h("button", { class: "link small", type: "button", onclick: signOut }, "Sign out");
  fill(app, h("main", { class: "gate", id: "main", tabindex: "-1" },
    h("div", { class: "gate__card" }, brand("Dispatch"),
      h("h1", {}, "Set your password"),
      h("p", { class: "muted" }, "You signed in with a temporary password. Choose your own to start using the portal."),
      form,
      h("p", { class: "gate__foot" }, icon("lock"), h("span", { class: "gate__who" }, session.me.email || session.me.name), out))));
  first.focus();
}

function changePasswordSheet(returnTo) {
  const { form } = passwordForm({
    withCurrent: true, label: "Change password",
    onDone: (me) => {
      s.close();
      session.me = { ...session.me, ...me, set_password: false };
      toast("Password changed. Other devices are signed out.");
    },
  });
  const s = sheet("Change password", [h("p", { class: "muted" }, "You stay signed in here. Every other device is signed out."), form], { returnTo });
}

function accountMenu(me) {
  const item = h("button", { class: "menu__item", type: "button", role: "menuitem", tabindex: "-1" }, icon("lock"), "Change password");
  const menu = h("div", { class: "menu", id: "account-menu", role: "menu", "aria-label": "Account", hidden: true }, item);
  const trigger = h("button", { class: "who__btn", type: "button", "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": "account-menu", "aria-label": `Account menu for ${me.name || me.email}` },
    h("span", { class: "who__name" }, h("b", {}, me.name || me.email), h("span", {}, me.role)),
    h("span", { class: "avatar", title: me.name || me.email, "aria-hidden": "true" }, initials(me.name || me.email)));
  const outside = (event) => {
    if (!menu.contains(event.target) && !trigger.contains(event.target)) close(false);
  };
  function close(focus) {
    document.removeEventListener("click", outside, true);
    if (menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    if (focus) trigger.focus();
  }
  const open = () => {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    item.focus();
    document.addEventListener("click", outside, true);
  };
  trigger.addEventListener("click", () => (menu.hidden ? open() : close(true)));
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && menu.hidden) {
      event.preventDefault();
      open();
    }
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") close(false);
  });
  item.addEventListener("click", () => {
    close(true);
    changePasswordSheet(() => document.querySelector(".who__btn"));
  });
  return h("span", { class: "who__menu" }, trigger, menu);
}

function tabs() {
  return [
    ["today", "#/", "Today", "home"],
    ["bookings", "#/bookings", "Bookings", "list"],
    ["drivers", "#/drivers", "Drivers", "chauffeur"],
    isOwner() ? ["team", "#/team", "Team", "team"] : null,
  ].filter(Boolean);
}

function badge() {
  return session.open ? h("span", { class: "badge", "aria-label": `${session.open} need a driver` }, session.open) : null;
}

function shell(active) {
  const me = session.me;
  const main = h("main", { class: "page view", id: "main", tabindex: "-1" });
  const out = h("button", { class: "icon-btn", type: "button", "aria-label": "Sign out", title: "Sign out", onclick: signOut }, icon("out"));
  const link = ([key, href, label, glyph], withIcon) =>
    h("a", { href, "aria-current": key === active ? "page" : null, "data-tab": key }, withIcon ? icon(glyph) : null, label, key === "today" ? badge() : null);
  fill(app,
    h("header", { class: "topbar" }, h("div", { class: "topbar__in" },
      h("a", { href: "#/", class: "brand-link", "aria-label": "Dispatch home" }, brand("Dispatch")),
      h("nav", { class: "nav", "aria-label": "Portal" }, tabs().map((t) => link(t, false))),
      h("div", { class: "who" }, accountMenu(me), out))),
    main,
    h("nav", { class: "tabbar", "aria-label": "Portal" }, tabs().map((t) => link(t, true))));
  return main;
}

function paintBadge() {
  for (const tab of document.querySelectorAll('[data-tab="today"]')) {
    tab.querySelector(".badge")?.remove();
    const b = badge();
    if (b) tab.append(b);
  }
}

async function refreshBadge() {
  try {
    const board = await api("dashboard");
    session.open = board.counts.unassigned;
    paintBadge();
  } catch {}
}

async function signOut() {
  stopPolling();
  try {
    await api("signout");
  } catch {}
  session.me = null;
  session.open = null;
  cache.drivers = null;
  history.replaceState(null, "", location.pathname);
  signinView({ note: "signed-out" });
}

function focusKey() {
  const el = document.activeElement;
  if (!el || el === document.body || !app.contains(el)) return "";
  for (const name of ["data-focus", "aria-label", "href"]) if (el.getAttribute(name)) return `[${name}="${CSS.escape(el.getAttribute(name))}"]`;
  return "";
}

function legFocus(n) {
  return () => {
    const leg = document.querySelector(`.leg[data-leg="${n}"]`);
    if (!leg) return null;
    const target = leg.querySelector("[data-focus], button");
    if (target) return target;
    leg.setAttribute("tabindex", "-1");
    return leg;
  };
}

function refocus(root, ...keys) {
  const el = keys.filter(Boolean).map((key) => root.querySelector(key)).find(Boolean);
  if (el) el.focus({ preventScroll: true });
}

function failure(main, error, retry) {
  done(main);
  fill(main, empty("Could not load this page", errorText(error), {
    glyph: "alert", error: true,
    action: h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: retry }, "Try again"),
  }));
}

function rideCard(leg, { showDay = false, alert = true } = {}) {
  const state = legState(leg);
  const warning = alert ? alertFor(leg) : "";
  const linked = linkText(leg);
  const cls = ["ride", state === "open" || state === "driver-off" ? "ride--open" : "", LIVE.includes(state) ? "ride--live" : "", state === "completed" ? "ride--done" : "", state === "refunded" ? "ride--refunded" : "", warning ? "ride--alert" : ""].filter(Boolean).join(" ");
  const who = leg.passenger || leg.rider || "Rider";
  const meta = [
    h("span", {}, h("b", {}, who)),
    leg.vehicle ? h("span", {}, icon("chauffeur"), leg.vehicle) : null,
    leg.passengers ? h("span", {}, icon("seat"), plural(leg.passengers, "passenger")) : null,
    leg.flight ? h("span", {}, icon(leg.direction === "to-airport" && leg.leg === 1 ? "plane-depart" : "plane-arrive"), leg.flight) : null,
    leg.service === "hourly" && leg.hours ? h("span", {}, icon("clock"), plural(leg.hours, "hour")) : null,
    h("span", { class: "num" }, `#${leg.ref}${leg.leg === 2 ? " return" : ""}`),
  ];
  const side = leg.driver
    ? h("span", { class: "ride__driver" }, h("span", { class: "avatar", "aria-hidden": "true" }, initials(leg.driver)), leg.driver)
    : state === "open" ? h("span", { class: "ride__cta" }, "Assign a driver", icon("arrow")) : null;
  const status = { open: "needs a driver", refunded: "refunded", "driver-off": "driver turned off", unclosed: "not completed" }[state] || (STATUS[state] || "").toLowerCase();
  const from = place(leg.from).split(",")[0].trim();
  const label = [when(leg.starts_at), who, from ? `from ${from}` : "", leg.driver ? `driver ${leg.driver}` : "", status, linked.toLowerCase(), warning.toLowerCase()].filter(Boolean).join(", ");
  return h("a", { class: cls, href: `#/booking/${leg.booking_id}`, "aria-label": label },
    h("span", { class: "ride__time" }, h("b", {}, clock(leg.starts_at)), h("span", {}, showDay ? shortWhen(leg.starts_at) : leg.leg === 2 ? "Return" : leg.service === "hourly" ? "Start" : "Pickup")),
    h("span", { class: "ride__route" },
      h("span", { class: "ride__line" }, h("i", { class: "dot", "aria-hidden": "true" }), h("span", {}, place(leg.from) || "Pickup to be confirmed")),
      h("span", { class: "ride__line" }, h("i", { class: "dot dot--to", "aria-hidden": "true" }), h("span", {}, leg.service === "hourly" && !leg.to ? "By the hour" : place(leg.to) || "As directed")),
      h("span", { class: "ride__meta" }, meta),
      warning ? h("span", { class: "ride__alert" }, icon("alert"), warning) : null),
    h("span", { class: "ride__side" }, statusChip(leg), side, linked ? h("span", { class: `ride__link${leg.link_issued_at ? "" : " ride__link--none"}` }, icon("link"), linked) : null));
}

function groupByDay(legs) {
  const groups = [];
  for (const leg of legs) {
    const key = dayKey(leg.starts_at);
    const last = groups.at(-1);
    if (last && last.key === key) last.legs.push(leg);
    else groups.push({ key, label: dayName(leg.starts_at), legs: [leg] });
  }
  return groups;
}

function dayGroups(legs, options) {
  return groupByDay(legs).flatMap((group) => [
    h("p", { class: "day-label" }, group.label, h("small", {}, plural(group.legs.length, "ride"))),
    h("div", { class: "rides" }, group.legs.map((leg) => rideCard(leg, options))),
  ]);
}

function stat(label, value, { href, tone, note } = {}) {
  const body = [
    h("span", { class: "stat__label" }, label, href ? icon("arrow") : null),
    h("span", { class: "stat__value" }, value),
    note ? h("span", { class: "stat__note" }, note) : null,
  ];
  const cls = `stat${tone ? ` stat--${tone}` : ""}`;
  return href ? h("a", { class: cls, href }, body) : h("div", { class: cls }, body);
}

function attentionRow(leg) {
  const call = leg.driver_phone ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${leg.driver_phone}` }, icon("phone"), `Call ${firstName(leg.driver)}`) : null;
  return h("div", { class: "attn" }, rideCard(leg, { showDay: true, alert: false }),
    h("div", { class: "attn__bar" }, h("p", {}, icon("alert"), h("span", {}, alertFor(leg))), call));
}

function dashboardBody(board) {
  const c = board.counts;
  const tiles = [
    stat("Rides today", c.today, { href: "#/bookings?when=today" }),
    stat("Need a driver, next 48 hours", c.unassigned, { href: "#/bookings?when=soon&status=unassigned", tone: c.unassigned ? "warn" : "clear", note: c.unassigned ? "Assign now" : "All rides covered" }),
    stat("On the road", c.live, { href: "#/bookings?status=live" }),
    stat("Next 7 days", c.week, { href: "#/bookings?when=week" }),
  ];
  const earnings = board.money ? h("div", { class: "stats stats--money", "aria-label": "Payments, owner only", role: "group" },
    stat("Paid today", money(board.money.today_cents), { tone: "gold", note: "After refunds" }),
    stat("This month", money(board.money.month_cents), { tone: "gold", note: board.money.tips_month_cents ? `${money(board.money.tips_month_cents)} in gratuity` : formats.month.format(new Date()) })) : null;
  const today = board.today.length
    ? h("div", { class: "rides" }, board.today.map((leg) => rideCard(leg)))
    : empty("No rides today", "New website bookings show up here on their own.", { quiet: true });
  const upcoming = board.upcoming.length
    ? dayGroups(board.upcoming)
    : empty("Nothing booked for the next 7 days", "Paid bookings from the website appear here as soon as they come in.", { quiet: true });
  const attention = (board.attention || []).filter((leg) => alertFor(leg));
  return [
    h("div", { class: "page-head" },
      h("div", {}, h("span", { class: "eyebrow" }, formats.longDay.format(new Date())), h("h1", { class: "title", tabindex: "-1" }, `${greeting()}, ${firstName(board.name)}`)),
      h("a", { class: "btn btn--ghost", href: "#/bookings" }, icon("search"), "Find a booking")),
    h("div", { class: "stats" }, tiles),
    earnings,
    attention.length ? h("section", { class: "section", "aria-labelledby": "h-attention" },
      h("div", { class: "section__head" }, h("h2", { id: "h-attention" }, "Needs attention"), h("span", { class: "count" }, plural(attention.length, "ride"))),
      h("div", { class: "rides" }, attention.map(attentionRow))) : null,
    board.live.length ? h("section", { class: "section", "aria-labelledby": "h-live" },
      h("div", { class: "section__head" }, h("h2", { id: "h-live" }, "On the road now"), h("span", { class: "count" }, plural(board.live.length, "ride"))),
      h("div", { class: "rides" }, board.live.map((leg) => rideCard(leg, { showDay: true })))) : null,
    h("section", { class: "section", "aria-labelledby": "h-today" },
      h("div", { class: "section__head" }, h("h2", { id: "h-today" }, "Today"), h("span", { class: "count" }, plural(board.today.length, "ride"))), today),
    h("section", { class: "section", "aria-labelledby": "h-next" },
      h("div", { class: "section__head" }, h("h2", { id: "h-next" }, "Coming up"), board.upcoming.length ? h("span", { class: "count" }, plural(board.upcoming_total || board.upcoming.length, "ride")) : null), upcoming,
      board.upcoming_total > board.upcoming.length ? h("div", { class: "more" }, h("a", { class: "btn btn--ghost", href: "#/bookings" }, `See all ${board.upcoming_total} rides`)) : null),
  ];
}

async function dashboardView(main) {
  loading(main, { stats: 4, rides: 3 });
  const mine = renderToken;
  const board = await api("dashboard");
  if (mine !== renderToken) return;
  session.open = board.counts.unassigned;
  done(main);
  fill(main, ...dashboardBody(board));
  paintBadge();
  const quiet = async () => {
    if (document.hidden || document.querySelector(".sheet-wrap") || mine !== renderToken) return;
    try {
      const fresh = await api("dashboard");
      if (mine !== renderToken) return;
      session.open = fresh.counts.unassigned;
      const y = window.scrollY;
      const key = focusKey();
      fill(main, ...dashboardBody(fresh));
      window.scrollTo(0, y);
      refocus(main, key);
      paintBadge();
    } catch (err) {
      if (err instanceof SignedOut) expired(err);
    }
  };
  session.refresh = quiet;
  poll = setInterval(quiet, 60000);
}

const WHEN = [["upcoming", "Upcoming"], ["today", "Today"], ["past", "Past"], ["all", "All"]];
const WINDOWS = [...WHEN, ["soon", "Next 48 hours"], ["week", "Next 7 days"]];
const FILTERS = [["any", "Any status"], ["unassigned", "Needs a driver"], ["assigned", "Assigned"], ["live", "On the road"], ["completed", "Completed"], ["refunded", "Refunded"]];

async function bookingsView(main, query) {
  const pick = (value, list, fallback) => (list.some(([key]) => key === value) ? value : fallback);
  const filters = { q: (query.get("q") || "").slice(0, 80), when: pick(query.get("when"), WINDOWS, "upcoming"), status: pick(query.get("status"), FILTERS, "any") };
  const list = h("div", { class: "results" });
  const count = h("span", { class: "count", role: "status" });
  const more = h("div", { class: "more" });
  const view = renderToken;
  let rows = [];
  let total = 0;
  let ticket = 0;
  const draw = () => {
    count.textContent = plural(total, "ride");
    if (!rows.length) {
      const filtered = filters.q || filters.status !== "any" || filters.when !== "upcoming";
      fill(list, filters.q
        ? empty("No match", `Nothing found for "${filters.q}". Try a name, phone, reference, address, flight or driver.`, { glyph: "search" })
        : empty(filtered ? "No rides here" : "No upcoming rides", filtered ? "Try another filter." : "Paid bookings from the website show up here on their own.", {
          action: filtered ? h("a", { class: "btn btn--ghost btn--sm", href: "#/bookings?when=all" }, "Show all bookings") : null,
        }));
    } else if (!["past", "all"].includes(filters.when)) {
      fill(list, ...dayGroups(rows));
    } else {
      fill(list, h("div", { class: "rides" }, rows.map((leg) => rideCard(leg, { showDay: true }))));
    }
    fill(more, rows.length < total
      ? h("button", { class: "btn btn--ghost", type: "button", onclick: (event) => load(true, event.currentTarget) }, `Show more, ${total - rows.length} left`)
      : "");
  };
  const load = async (append, button) => {
    const mine = ++ticket;
    if (button) {
      button.disabled = true;
      button.classList.add("is-busy");
    }
    if (!append) {
      list.setAttribute("aria-busy", "true");
      fill(list, rideBones(3));
    }
    try {
      const shown = rows.length;
      const page = await api("bookings", { ...filters, offset: append ? rows.length : 0 });
      if (mine !== ticket) return;
      rows = append ? rows.concat(page.rows) : page.rows;
      total = page.total;
      list.removeAttribute("aria-busy");
      draw();
      if (append) list.querySelectorAll(".ride")[shown]?.focus();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (mine !== ticket) return;
      list.removeAttribute("aria-busy");
      if (append) {
        toast(errorText(err), { warn: true });
        draw();
      } else {
        fill(list, empty("Could not load bookings", errorText(err), { glyph: "alert", error: true, action: h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => load(false) }, "Try again") }));
      }
    }
  };
  const keep = () => {
    const params = new URLSearchParams(Object.entries(filters).filter(([key, value]) => value && !(key === "when" && value === "upcoming") && !(key === "status" && value === "any")));
    session.list = `#/bookings${params.size ? `?${params}` : ""}`;
    history.replaceState(null, "", session.list);
  };
  keep();
  let timer = 0;
  const clear = h("button", { class: "icon-btn search__clear", type: "button", "aria-label": "Clear search", hidden: !filters.q }, icon("close"));
  const search = h("input", {
    class: "input", type: "search", name: "q", enterkeyhint: "search", autocomplete: "off",
    placeholder: "Name, phone, trip or flight", "aria-label": "Search bookings", value: filters.q,
    oninput: (event) => {
      clear.hidden = !event.target.value;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (view !== renderToken) return;
        filters.q = event.target.value.trim().slice(0, 80);
        keep();
        load(false);
      }, 250);
    },
    onkeydown: (event) => {
      if (event.key === "Escape" && search.value) {
        event.preventDefault();
        clear.click();
      }
    },
  });
  clear.addEventListener("click", () => {
    search.value = "";
    clear.hidden = true;
    clearTimeout(timer);
    filters.q = "";
    keep();
    load(false);
    search.focus();
  });
  const segment = (key, options, cls, label) => h("div", { class: cls, role: "group", "aria-label": label },
    options.map(([value, text]) => h("button", {
      type: "button", "aria-pressed": String(filters[key] === value),
      onclick: (event) => {
        if (filters[key] === value) return;
        filters[key] = value;
        for (const sibling of event.currentTarget.parentElement.children) sibling.setAttribute("aria-pressed", String(sibling === event.currentTarget));
        keep();
        load(false);
      },
    }, key === "status" && value !== "any" ? h("i", { class: `swatch swatch--${value}`, "aria-hidden": "true" }) : null, text)));
  fill(main,
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, "Website bookings"), h("h1", { class: "title", tabindex: "-1" }, "Bookings")), count),
    h("div", { class: "toolbar" },
      h("form", { class: "search", role: "search", onsubmit: (event) => event.preventDefault() }, icon("search"), search, clear),
      h("div", { class: "filters" },
        segment("when", WHEN.some(([key]) => key === filters.when) ? WHEN : [...WHEN, WINDOWS.find(([key]) => key === filters.when)], "seg", "When"),
        segment("status", FILTERS, "pills", "Status"))),
    list, more);
  await load(false);
}

function facts(entries) {
  const kept = entries.filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false);
  return kept.length ? h("dl", { class: "facts" }, kept.map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, String(value))))) : null;
}

function serviceText(b) {
  if (b.service === "hourly") return `By the hour${b.hours ? `, ${plural(b.hours, "hour")}` : ""}`;
  const airport = b.service === "airport" || b.direction === "to-airport" || b.direction === "from-airport";
  if (airport && b.airport) return `${b.direction === "to-airport" ? "To" : "From"} ${AIRPORTS[b.airport] || b.airport.toUpperCase()}`;
  return SERVICE[b.service] || "";
}

function stepTimes(events, assignment) {
  const times = {};
  for (const e of events) {
    if (e.assignment_id !== assignment) continue;
    if (e.kind === "assigned") times.assigned = e.at;
    if (e.kind === "status" && e.status) times[e.status] = e.at;
  }
  return times;
}

function linkSheet(result, { returnTo } = {}) {
  const code = String(result.code || "");
  const wa = (href, label) => h("a", { class: "btn wa", href, target: "_blank", rel: "noopener noreferrer" }, icon("whatsapp", "icon--fill"), label);
  const sameEnd = Date.parse(result.code_ends_at) === Date.parse(result.ends_at);
  const until = sameEnd
    ? `The code and link work until Ride Completed, or ${when(result.ends_at)} at the latest.`
    : `The code works until ${when(result.code_ends_at)}. The link stops at Ride Completed, or ${when(result.ends_at)} at the latest.`;
  const step = (n, title, ...actions) => h("div", { class: "send" },
    h("p", { class: "send__title" }, h("span", { class: "send__n", "aria-hidden": "true" }, String(n)), title),
    h("div", { class: "sheet__actions" }, actions));
  sheet(`Link for ${firstName(result.driver) || "the driver"}`, [
    h("div", { class: "linkbox" },
      h("span", { class: "eyebrow" }, "One-time code"),
      h("div", { class: "code", role: "img", "aria-label": `Code ${code.split("").join(" ")}` }, code.split("").map((d) => h("span", { "aria-hidden": "true" }, d))),
      h("span", { class: "eyebrow" }, "Ride link"),
      h("code", { class: "url" }, result.url)),
    h("p", { class: "until" }, icon("clock"), h("span", {}, until)),
    step(1, "Send the link",
      result.whatsapp ? wa(result.whatsapp, "Send link on WhatsApp") : null,
      copyButton("Copy link message", result.message, "Message copied", { cls: result.whatsapp ? "btn btn--ghost" : "btn" })),
    step(2, "Then send the code on its own",
      result.whatsapp_code ? wa(result.whatsapp_code, "Send code on WhatsApp") : null,
      copyButton("Copy code", code, "Code copied", { cls: result.whatsapp_code ? "btn btn--ghost" : "btn" })),
    h("p", { class: "small muted" }, "Two messages keep the link alone from opening the ride. The code is shown once. If it gets lost, make a new link and the old one stops."),
  ], { returnTo });
}

function confirmSheet(title, text, action, label, danger, returnTo) {
  const yes = h("button", { class: danger ? "btn btn--danger" : "btn", type: "button", "data-autofocus": true }, label);
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet(title, [h("p", {}, text), error, h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now"))], { returnTo });
  yes.addEventListener("click", async () => {
    yes.disabled = true;
    yes.classList.add("is-busy");
    try {
      const after = await action();
      s.close();
      if (typeof after === "function") after();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      error.textContent = errorText(err);
      yes.disabled = false;
      yes.classList.remove("is-busy");
    }
  });
}

async function driverOptions() {
  if (!cache.drivers) cache.drivers = await api("drivers", { all: false });
  return cache.drivers;
}

function tlcDays(d) {
  return d.tlc_expires ? Math.round((Date.parse(`${d.tlc_expires}T00:00:00Z`) - Date.parse(`${todayKey()}T00:00:00Z`)) / 86400000) : null;
}

function tlcNote(d, day) {
  const days = tlcDays(d);
  if (days === null) return "";
  if (days < 0) return "TLC expired";
  return days <= 30 || d.tlc_expires < day ? `TLC ends ${dateOnly(d.tlc_expires)}` : "";
}

function busyWith(d, b, leg) {
  const start = Date.parse(leg.starts_at);
  const end = start + (b.service === "hourly" && b.hours ? b.hours : 2) * 3600000;
  return (d.busy || []).find((r) => r.booking_id !== b.id && Date.parse(r.starts_at) < end + 3600000 && Date.parse(r.ends_at) + 3600000 > start);
}

function picker(b, leg, drivers, current, onPick, onPickLink) {
  const label = leg.leg === 2 ? "return" : "pickup";
  if (!drivers.length) {
    return h("div", { class: "change" }, h("p", { class: "small" }, "No saved drivers yet."), h("a", { class: "btn btn--ghost btn--sm", href: "#/drivers/new" }, icon("plus"), "Add a driver"));
  }
  const select = h("select", { class: "select", "aria-label": `Driver for the ${label}` }, h("option", { value: "" }, current ? "Choose another driver" : "Choose a driver"));
  const rideDay = dayKey(leg.starts_at);
  for (const d of drivers) {
    if (d.id === current) continue;
    const busy = busyWith(d, b, leg);
    const notes = [
      busy ? `busy ${relativeDay(busy.starts_at).toLowerCase() || day(busy.starts_at)} ${time(busy.starts_at)}` : "",
      tlcNote(d, rideDay),
      driverLinks() && !d.whatsapp ? "no WhatsApp" : "",
    ];
    select.append(h("option", { value: d.id }, [d.name, ...notes].filter(Boolean).join(", ")));
  }
  const both = onPickLink && driverLinks();
  const button = h("button", { class: both ? "btn btn--ghost" : "btn", type: "button", "data-focus": `leg${leg.leg}-pick` }, current ? "Change" : "Assign");
  button.addEventListener("click", () => onPick(select, button));
  const send = both ? h("button", { class: "btn assign__send", type: "button", "data-focus": `leg${leg.leg}-send` }, icon("link"), current ? "Change and send link" : "Assign and send link") : null;
  if (send) send.addEventListener("click", () => onPickLink(select, send));
  return h("div", { class: "assign" }, select, button, send);
}

function askSheet(title, text, label, onYes) {
  const yes = h("button", { class: "btn", type: "button", "data-autofocus": true }, label);
  const s = sheet(title, [h("p", {}, text), h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now"))]);
  yes.addEventListener("click", () => {
    s.close();
    onYes();
  });
}

function legPanel(b, leg, drivers, refresh) {
  const label = leg.leg === 2 ? "Return" : b.service === "hourly" ? "Start" : "Pickup";
  const head = h("div", { class: "leg__head" }, h("div", {}, h("span", { class: "eyebrow" }, label), h("b", {}, when(leg.starts_at))), statusChip(leg));
  const box = h("div", { class: "leg", "data-leg": leg.leg }, head);
  if (b.state !== "confirmed") {
    box.append(h("p", { class: "small muted" }, "This booking was refunded. No driver is needed."));
    return box;
  }
  const links = driverLinks();
  const error = h("p", { class: "error-text", role: "alert" });
  const run = async (button, work) => {
    error.textContent = "";
    button.disabled = true;
    button.classList.add("is-busy");
    try {
      await work();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (err.code === "driver-unavailable") {
        cache.drivers = null;
        toast(errorText(err), { warn: true });
        return refresh({ focus: `.leg[data-leg="${leg.leg}"] select, .leg[data-leg="${leg.leg}"] [data-focus]` });
      }
      error.textContent = errorText(err);
    }
    button.disabled = false;
    button.classList.remove("is-busy");
  };
  const linkTarget = () => document.querySelector(`.leg[data-leg="${leg.leg}"] [data-link]`);
  const checked = (go) => (select, button) => {
    if (!select.value) {
      error.textContent = "Choose a driver first.";
      select.focus();
      return;
    }
    const d = drivers.find((x) => x.id === select.value);
    if (d && d.tlc_expires && d.tlc_expires < dayKey(leg.starts_at)) {
      askSheet("TLC license ends before this ride", `${d.name}'s TLC license ends ${dateOnly(d.tlc_expires)}. Assign anyway?`, "Assign anyway", () => go(select, button));
      return;
    }
    go(select, button);
  };
  const assign = checked((select, button) => run(button, async () => {
    const result = await api("assign", { booking: b.id, leg: leg.leg, driver: select.value });
    cache.drivers = null;
    toast(result.unchanged ? "Same driver kept" : leg.assignment_id ? "Driver changed" : "Driver assigned");
    refreshBadge();
    await refresh({ focus: `[data-focus="leg${leg.leg}-${links ? "link" : "next"}"]` });
  }));
  const assignLink = checked((select, button) => run(button, async () => {
    const result = await api("assign", { booking: b.id, leg: leg.leg, driver: select.value });
    cache.drivers = null;
    refreshBadge();
    let made = null;
    let failed = null;
    try {
      made = await api("link", { assignment: result.assignment_id });
    } catch (err) {
      if (err instanceof SignedOut) throw err;
      failed = err;
    }
    await refresh({ focus: `[data-focus="leg${leg.leg}-link"]` });
    if (made) linkSheet(made, { returnTo: linkTarget });
    else toast(`Driver assigned. ${errorText(failed)}`, { warn: true });
  }));
  if (!leg.assignment_id) {
    box.append(picker(b, leg, drivers, null, assign, assignLink), h("p", { class: "small muted" }, links ? "Pick a saved driver, then send them a link for this ride." : "Pick a saved driver for this ride."), error);
    return box;
  }
  const state = legState(leg);
  const driver = drivers.find((d) => d.id === leg.driver_id);
  const contact = leg.driver_phone || (driver && driver.phone);
  box.append(
    h("div", { class: "person" }, h("span", { class: "avatar avatar--lg", "aria-hidden": "true" }, initials(leg.driver)),
      h("div", {}, h("b", {}, h("a", { href: `#/driver/${leg.driver_id}`, class: "link" }, leg.driver)), h("span", { class: "num" }, contact ? phoneText(contact) : "Saved driver"))),
    stepper(leg.status, stepTimes(b.events, leg.assignment_id)));
  if (leg.status === "completed") {
    box.append(h("p", { class: "link-state" }, icon("check"), h("span", {}, links ? "Ride completed. The driver link is closed and the trip is saved in the driver's history." : "Ride completed. The trip is saved in the driver's history.")));
    return box;
  }
  const blocked = state === "driver-off" || state === "unclosed";
  const next = STEPS[STEPS.indexOf(leg.status) + 1];
  const linkButton = links && !blocked && h("button", { class: leg.link_issued_at ? "btn btn--ghost" : "btn", type: "button", "data-link": "", "data-focus": `leg${leg.leg}-link` }, icon("link"), leg.link_issued_at ? "New driver link" : "Make driver link");
  if (linkButton) linkButton.addEventListener("click", () => run(linkButton, async () => {
    const result = await api("link", { assignment: leg.assignment_id });
    linkSheet(result, { returnTo: linkTarget });
    refresh({ quiet: true });
  }));
  const nextButton = !blocked && next && next !== "completed" ? h("button", { class: leg.link_issued_at || !links ? "btn" : "btn btn--ghost", type: "button", "data-focus": `leg${leg.leg}-next` }, `Mark ${STATUS[next].toLowerCase()}`) : null;
  if (nextButton) nextButton.addEventListener("click", () => run(nextButton, async () => {
    const result = await api("status", { assignment: leg.assignment_id, status: next });
    toast(result.unchanged ? `Already ${(STATUS[result.status] || "").toLowerCase()}` : `Marked ${STATUS[next].toLowerCase()}`);
    await refresh({ focus: `[data-focus="leg${leg.leg}-next"]` });
  }));
  const finish = state === "driver-off" ? null : h("button", { class: next === "completed" || state === "unclosed" ? "btn" : "btn btn--quiet", type: "button", "data-focus": `leg${leg.leg}-finish`, onclick: () => confirmSheet("Complete this ride?", links && state !== "unclosed" ? "The driver link stops working right away. The trip stays in the history." : "The trip stays in the history.", async () => {
    await api("status", { assignment: leg.assignment_id, status: "completed" });
    toast("Ride completed");
    await refresh();
  }, "Ride completed", false, legFocus(leg.leg)) }, "Complete ride");
  const stateNote = {
    "driver-off": links ? "This driver is turned off and cannot open a link. Change the driver." : "This driver is turned off. Change the driver.",
    unclosed: links ? "The driver link has ended. Complete the ride to close it." : "This ride was not marked completed. Complete it to close it.",
  }[state];
  const linkNote = leg.link_issued_at
    ? `Link made ${when(leg.link_issued_at)}${leg.link_opened_at ? `, opened ${when(leg.link_opened_at)}` : ""}. It stops at Ride Completed, or ${when(leg.access_ends_at)} at the latest. A new link stops the old one.`
    : "Make a link, then send it to the driver on WhatsApp. It works for this ride only.";
  const warning = blocked ? "" : alertFor(leg);
  const changeBox = h("div", { class: "change", hidden: true }, picker(b, leg, drivers, leg.driver_id, assign, state === "unclosed" ? null : assignLink));
  const changeToggle = h("button", { class: "link small", type: "button", "aria-expanded": "false" }, "Change driver");
  changeToggle.addEventListener("click", () => {
    const opening = changeBox.hidden;
    changeBox.hidden = !opening;
    changeToggle.setAttribute("aria-expanded", String(opening));
    if (opening) changeBox.querySelector("select, a")?.focus();
  });
  const takeOff = h("button", { class: "link link--quiet small", type: "button", onclick: () => confirmSheet("Take this driver off?", links ? "Their link stops working. You can assign someone else after." : "You can assign someone else after.", async () => {
    await api("unassign", { assignment: leg.assignment_id });
    cache.drivers = null;
    toast("Driver taken off");
    refreshBadge();
    await refresh();
  }, "Take off", true, legFocus(leg.leg)) }, "Take driver off");
  box.append(...[
    warning ? h("p", { class: "leg__alert" }, icon("alert"), h("span", {}, warning), contact ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${contact}` }, icon("phone"), `Call ${firstName(leg.driver)}`) : null) : null,
    linkButton || nextButton || finish ? h("div", { class: "leg__actions" }, h("div", { class: "btn-row" }, linkButton, nextButton, finish)) : null,
    stateNote
      ? h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, stateNote))
      : links
        ? h("p", { class: "link-state" }, icon(leg.link_issued_at ? "link" : "whatsapp", leg.link_issued_at ? "" : "icon--fill"), h("span", {}, linkNote))
        : h("p", { class: "small muted" }, "Mark each step here as the driver reports it."),
    error,
    h("div", { class: "leg__foot" }, changeToggle, takeOff),
    changeBox].filter(Boolean));
  return box;
}

function eventRow(e, roundTrip, legOf) {
  const describe = EVENT_TEXT[e.kind];
  const leg = (e.detail && e.detail.leg) || legOf[e.assignment_id];
  const prefix = roundTrip && leg === 2 ? "Return: " : "";
  const by = e.actor_role === "system" ? e.actor : e.actor ? `${e.actor}, ${e.actor_role}` : e.actor_role;
  const tone = e.kind === "code_failed" || e.kind === "refunded" ? " event--warn" : e.kind === "status" && e.status === "completed" ? " event--done" : e.kind === "status" ? " event--status" : "";
  return h("li", { class: `event${tone}` },
    h("span", { class: "event__dot", "aria-hidden": "true" }),
    h("div", {}, h("b", {}, `${prefix}${describe ? describe(e) : "Change saved"}`), h("small", {}, h("time", { datetime: e.at }, when(e.at)), by ? `, ${by}` : "")));
}

function paymentCard(m) {
  if (!m) return null;
  const lines = [["Fare", m.fare_cents], ["Tax and fees", m.tax_cents], ["Tolls", m.tolls_cents], ["Stops", m.stops_cents], ["Meet and greet", m.meet_cents], ["Child seats", m.seats_cents], ["Pets", m.dogs_cents], ["Gratuity", m.tip_cents]].filter(([, cents]) => cents);
  return h("section", { class: "card", "aria-labelledby": "h-pay" },
    h("div", { class: "card__head" }, h("h2", { id: "h-pay" }, "Payment"), h("span", { class: "owner-only" }, icon("lock"), "Owner only")),
    h("div", { class: "card__pad money" },
      lines.map(([label, cents]) => h("div", {}, h("span", {}, label), h("span", { class: "num" }, money(cents)))),
      h("div", { class: "total" }, h("span", {}, "Total paid"), h("span", { class: "num" }, money(m.total_cents))),
      m.refunded_cents ? h("div", { class: "refund" }, h("span", {}, "Refunded"), h("span", { class: "num" }, `-${money(m.refunded_cents)}`)) : null));
}

async function bookingView(main, id, { quiet = false } = {}) {
  if (!quiet) {
    loading(main, { rides: 2 });
    cache.drivers = null;
  }
  const mine = renderToken;
  const [b, drivers] = await Promise.all([api("booking", { id }), driverOptions().catch((err) => {
    if (err instanceof SignedOut) throw err;
    return [];
  })]);
  if (mine !== renderToken) return;
  const refresh = async ({ quiet: soft = true, focus = "", silent = false } = {}) => {
    try {
      const y = window.scrollY;
      const key = focusKey();
      await bookingView(main, id, { quiet: soft });
      window.scrollTo(0, y);
      if (key || focus) refocus(main, key, focus, ".leg [data-focus]", ".leg a");
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (!silent) toast(errorText(err), { warn: true });
    }
  };
  if (!quiet) {
    const tick = () => {
      if (document.hidden || document.querySelector(".sheet-wrap") || main.querySelector(".change:not([hidden])") || [...main.querySelectorAll(".assign select")].some((el) => el.value) || mine !== renderToken) return;
      refresh({ silent: true });
    };
    session.refresh = tick;
    poll = setInterval(tick, 30000);
  }
  const roundTrip = b.legs.length > 1;
  const legOf = Object.fromEntries(b.events.filter((e) => e.kind === "assigned" && e.detail).map((e) => [e.assignment_id, e.detail.leg]));
  const rider = b.passenger_name && b.passenger_name !== b.rider_name ? b.passenger_name : b.rider_name;
  const riderPhone = b.passenger_phone || b.rider_phone;
  const stops = [b.stop1_text, b.stop2_text].filter(Boolean);
  const routeList = h("ol", { class: "route" },
    h("li", {}, h("small", {}, b.service === "hourly" ? "Start" : "Pickup"), place(b.from_text) || "To be confirmed"),
    stops.map((stop, i) => h("li", { class: "route__stop" }, h("small", {}, `Stop ${i + 1}`), place(stop))),
    b.service === "hourly" && !b.to_text ? null : h("li", {}, h("small", {}, "Drop-off"), place(b.to_text) || "As directed"));
  const contactBy = CONTACT[b.contact_by] || b.contact_by;
  done(main);
  fill(main,
    h("a", { class: "back", href: session.list }, icon("chevron"), "Bookings"),
    h("div", { class: "detail" },
      h("div", { class: "stack" },
        h("section", { class: "hero" },
          h("div", {}, h("span", { class: "eyebrow" }, `Trip ${b.ref}`), h("h1", { class: "hero__when", tabindex: "-1" }, when(b.pickup_at)), h("p", { class: "hero__sub" }, [serviceText(b), b.vehicle_name].filter(Boolean).join(", "))),
          h("div", { class: "chips" },
            b.state === "refunded" ? h("span", { class: "chip chip--refunded" }, "Refunded") : h("span", { class: "chip" }, icon("check"), "Paid"),
            roundTrip ? h("span", { class: "chip" }, "Round trip") : null,
            b.short_notice ? h("span", { class: "chip" }, icon("clock"), "Short notice") : null,
            b.livemode ? null : h("span", { class: "chip" }, "Test booking"))),
        h("section", { class: "card", "aria-labelledby": "h-driver" },
          h("div", { class: "card__head" }, h("h2", { id: "h-driver" }, roundTrip ? "Drivers" : "Driver")),
          h("div", { class: "card__pad" }, b.legs.map((leg) => legPanel(b, leg, drivers, refresh)))),
        h("section", { class: "card", "aria-labelledby": "h-route" },
          h("div", { class: "card__head" }, h("h2", { id: "h-route" }, "Route"), h("a", { class: "btn btn--quiet btn--sm", href: mapsUrl(b.from_text, b.to_text || b.from_text, stops), target: "_blank", rel: "noopener noreferrer" }, icon("pin"), "Map")),
          h("div", { class: "card__pad" }, routeList)),
        h("section", { class: "card", "aria-labelledby": "h-rider" },
          h("div", { class: "card__head" }, h("h2", { id: "h-rider" }, "Rider"), contactBy ? h("span", { class: "small muted" }, `Prefers ${contactBy}`) : null),
          h("div", { class: "card__pad stack stack--tight" },
            h("div", { class: "person" }, h("span", { class: "avatar avatar--lg", "aria-hidden": "true" }, initials(rider)),
              h("div", {}, h("b", {}, rider || "Rider"), h("span", { class: "num" }, phoneText(riderPhone)),
                b.passenger_name && b.passenger_name !== b.rider_name ? h("span", {}, `Booked by ${b.rider_name}`) : null)),
            h("div", { class: "contact" }, contactButtons(riderPhone, riderPhone),
              b.rider_email ? h("a", { class: "btn btn--ghost btn--sm", href: `mailto:${b.rider_email}` }, icon("mail"), "Email") : null))),
        h("section", { class: "card", "aria-labelledby": "h-trip" },
          h("div", { class: "card__head" }, h("h2", { id: "h-trip" }, "Trip details")),
          h("div", { class: "card__pad stack stack--tight" },
            facts([
              ["Passengers", b.passengers], ["Bags", b.bags], ["Child seats", b.child_seats], ["Pets", b.dogs], ["Flight", b.flight],
              ["Return flight", b.return_flight], ["Return pickup", b.return_at ? when(b.return_at) : ""], ["Booked hours", b.service === "hourly" && b.hours ? plural(b.hours, "hour") : ""],
              ["Meet and greet sign", b.meet_greet ? b.sign_name || "Yes" : ""], ["Booked", when(b.booked_at)],
            ]),
            b.notes ? h("p", { class: "note" }, icon("edit"), h("span", {}, b.notes)) : null))),
      h("div", { class: "detail__side" },
        paymentCard(b.money),
        h("section", { class: "card", "aria-labelledby": "h-activity" },
          h("div", { class: "card__head" }, h("h2", { id: "h-activity" }, "Activity"), h("span", { class: "count" }, plural(b.events.length, "entry", "entries"))),
          h("div", { class: "card__pad" }, h("ol", { class: "timeline" }, [...b.events].reverse().map((e) => eventRow(e, roundTrip, legOf))))))));
  document.title = `Trip ${b.ref} | NYC LUX RIDE Dispatch`;
}

function tlcChip(d) {
  const days = tlcDays(d);
  if (days === null) return null;
  if (days < 0) return h("span", { class: "chip chip--refunded" }, "TLC expired");
  if (days <= 30) return h("span", { class: "chip chip--open" }, `TLC ends ${dateOnly(d.tlc_expires)}`);
  return null;
}

function driverCard(d) {
  return h("a", { class: `persona${d.active ? "" : " persona--off"}`, href: `#/driver/${d.id}` },
    h("div", { class: "person" }, h("span", { class: `avatar avatar--lg${d.active ? "" : " avatar--off"}`, "aria-hidden": "true" }, initials(d.name)),
      h("div", {}, h("b", {}, d.name), h("span", { class: "num" }, phoneText(d.phone)), h("span", { class: "num" }, `TLC ${d.tlc_license}`))),
    h("div", { class: "chips" },
      d.active ? null : h("span", { class: "chip chip--inactive" }, "Turned off"),
      tlcChip(d),
      d.whatsapp ? h("span", { class: "chip wa" }, icon("whatsapp", "icon--fill"), "WhatsApp") : null,
      d.next && LIVE.includes(d.next.status) ? h("span", { class: "chip chip--onboard chip--live" }, "On a ride") : null),
    h("div", { class: "persona__foot" },
      h("span", {}, h("b", {}, d.trips), ` ${d.trips === 1 ? "trip" : "trips"} done`),
      d.next ? h("span", {}, "Next ", h("b", {}, `${shortWhen(d.next.starts_at)} ${time(d.next.starts_at)}`)) : h("span", {}, "No rides booked")));
}

async function driversView(main, query) {
  const showAll = query.get("all") === "1";
  const filters = { q: (query.get("q") || "").slice(0, 80) };
  loading(main, { rides: 3 });
  const mine = renderToken;
  const grid = h("div", { class: "people" });
  const count = h("span", { class: "count", role: "status" });
  const draw = (list) => {
    count.textContent = plural(list.length, "driver");
    fill(grid, ...(list.length
      ? list.map(driverCard)
      : [empty(filters.q ? "No driver found" : showAll ? "No drivers yet" : "No active drivers", filters.q ? `Nothing found for "${filters.q}". Try a name, phone or TLC number.` : "Add a driver once. Their profile stays for every booking.", {
        glyph: "chauffeur",
        action: filters.q ? null : h("a", { class: "btn", href: "#/drivers/new" }, icon("plus"), "Add driver"),
      })]));
  };
  const keep = () => {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (showAll) params.set("all", "1");
    history.replaceState(null, "", `#/drivers${params.size ? `?${params}` : ""}`);
  };
  let ticket = 0;
  const load = async () => {
    const mineSearch = ++ticket;
    try {
      const list = await api("drivers", { q: filters.q, all: showAll });
      if (mineSearch === ticket) draw(list);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (mineSearch === ticket) fill(grid, empty("Could not load drivers", errorText(err), { glyph: "alert", error: true, action: h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => load() }, "Try again") }));
    }
  };
  let timer = 0;
  const search = h("input", {
    class: "input", type: "search", name: "q", autocomplete: "off", enterkeyhint: "search", placeholder: "Name, phone or TLC license", "aria-label": "Search drivers", value: filters.q,
    oninput: (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (mine !== renderToken) return;
        filters.q = event.target.value.trim().slice(0, 80);
        keep();
        load();
      }, 250);
    },
  });
  const list = await api("drivers", { q: filters.q, all: showAll });
  if (mine !== renderToken) return;
  done(main);
  fill(main,
    h("div", { class: "page-head" },
      h("div", {}, h("span", { class: "eyebrow" }, "Saved profiles"), h("h1", { class: "title", tabindex: "-1" }, "Drivers")),
      h("a", { class: "btn", href: "#/drivers/new" }, icon("plus"), "Add driver")),
    h("div", { class: "toolbar" },
      h("form", { class: "search", role: "search", onsubmit: (event) => event.preventDefault() }, icon("search"), search),
      h("div", { class: "filters" },
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: showAll, onchange: (event) => {
          const q = search.value.trim().slice(0, 80);
          const params = new URLSearchParams(q ? { q } : {});
          if (event.target.checked) params.set("all", "1");
          go(`#/drivers${params.size ? `?${params}` : ""}`);
        } }), "Show turned off drivers"),
        count)),
    grid);
  draw(list);
}

function tripRow(t) {
  const state = t.status === "cancelled" ? "cancelled" : t.state === "refunded" ? "refunded" : t.status;
  return h("a", { class: `ride${state === "completed" ? " ride--done" : LIVE.includes(state) ? " ride--live" : ""}`, href: `#/booking/${t.booking_id}` },
    h("span", { class: "ride__time" }, h("b", {}, clock(t.starts_at)), h("span", {}, shortWhen(t.starts_at))),
    h("span", { class: "ride__route" },
      h("span", { class: "ride__line" }, h("i", { class: "dot", "aria-hidden": "true" }), h("span", {}, place(t.from) || "Pickup")),
      h("span", { class: "ride__line" }, h("i", { class: "dot dot--to", "aria-hidden": "true" }), h("span", {}, place(t.to) || "By the hour")),
      h("span", { class: "ride__meta" }, h("span", {}, h("b", {}, t.rider)), t.vehicle ? h("span", {}, t.vehicle) : null, h("span", { class: "num" }, `#${t.ref}${t.leg === 2 ? " return" : ""}`))),
    h("span", { class: "ride__side" },
      state === "cancelled" ? h("span", { class: "chip chip--cancelled" }, "Reassigned")
        : state === "refunded" ? h("span", { class: "chip chip--refunded" }, "Refunded")
          : h("span", { class: `chip chip--${state}${LIVE.includes(state) ? " chip--live" : ""}` }, STATUS[state] || state)));
}

async function driverView(main, id) {
  loading(main, { stats: 3, rides: 3 });
  const mine = renderToken;
  const d = await api("driver", { id });
  if (mine !== renderToken) return;
  const upcoming = d.trips.filter((t) => !["completed", "cancelled"].includes(t.status) && t.state !== "refunded" && new Date(t.ends_at) > Date.now()).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  const past = d.trips.filter((t) => !upcoming.includes(t));
  const trips = d.trips.length
    ? [
      upcoming.length ? [h("p", { class: "day-label" }, "Booked now", h("small", {}, plural(upcoming.length, "ride"))), h("div", { class: "rides" }, upcoming.map(tripRow))] : null,
      past.length ? [h("p", { class: "day-label" }, "History", h("small", {}, plural(past.length, "ride"))), h("div", { class: "rides" }, past.map(tripRow))] : null,
    ]
    : empty("No trips yet", "Assigned rides and finished trips show here.", { glyph: "calendar", quiet: true });
  const reassign = !d.active && upcoming.length ? h("section", { class: "notice notice--warn reassign", "aria-labelledby": "h-reassign" },
    icon("alert"),
    h("div", {},
      h("h2", { id: "h-reassign" }, `${firstName(d.name)} has ${plural(upcoming.length, "upcoming ride")}`),
      h("p", {}, "A turned off driver cannot drive them. Give each ride a new driver."),
      h("ul", {}, upcoming.map((t) => h("li", {}, h("a", { class: "link", href: `#/booking/${t.booking_id}` }, `${shortWhen(t.starts_at)} ${time(t.starts_at)}, ${t.rider || "Rider"}${t.leg === 2 ? ", return" : ""}`)))))) : null;
  done(main);
  fill(main,
    h("a", { class: "back", href: "#/drivers" }, icon("chevron"), "Drivers"),
    h("div", { class: "page-head" },
      h("div", { class: "profile" }, h("span", { class: `avatar avatar--xl${d.active ? "" : " avatar--off"}`, "aria-hidden": "true" }, initials(d.name)),
        h("div", {}, h("span", { class: "eyebrow" }, "Driver"), h("h1", { class: "title", tabindex: "-1" }, d.name),
          h("div", { class: "chips" }, d.active ? h("span", { class: "chip chip--ok" }, "Active") : h("span", { class: "chip chip--inactive" }, "Turned off"), tlcChip(d), h("span", { class: "chip num" }, `TLC ${d.tlc_license}`)))),
      h("div", { class: "btn-row" }, contactButtons(d.phone, d.whatsapp, { size: "" }), h("a", { class: "btn btn--quiet", href: `#/driver/${d.id}/edit` }, icon("edit"), "Edit"))),
    reassign,
    h("div", { class: "stats" }, stat("Trips done", d.stats.completed), stat("Booked now", d.stats.upcoming), stat("Reassigned", d.stats.reassigned)),
    h("div", { class: "detail section" },
      h("section", { class: "stack stack--tight", "aria-labelledby": "h-trips" }, h("div", { class: "section__head" }, h("h2", { id: "h-trips" }, "Trip history")), trips),
      h("div", { class: "detail__side" }, h("section", { class: "card", "aria-labelledby": "h-profile" },
        h("div", { class: "card__head" }, h("h2", { id: "h-profile" }, "Profile"), h("a", { class: "link small", href: `#/driver/${d.id}/edit` }, "Edit")),
        h("div", { class: "card__pad stack stack--tight" }, facts([
          ["Mobile", phoneText(d.phone)], ["WhatsApp", !d.whatsapp ? "Not saved" : d.whatsapp !== d.phone ? phoneText(d.whatsapp) : "Same as mobile"], ["TLC license", d.tlc_license],
          ["TLC expires", d.tlc_expires ? dateOnly(d.tlc_expires) : "Not saved"], ["Added", day(d.created_at)],
        ]), d.notes ? h("p", { class: "note" }, icon("edit"), h("span", {}, d.notes)) : null)))));
  document.title = `${d.name} | NYC LUX RIDE Dispatch`;
}

async function driverForm(main, id) {
  if (id) loading(main, { rides: 1 });
  const mine = renderToken;
  const d = id ? await api("driver", { id }) : { name: "", phone: "", whatsapp: "", tlc_license: "", tlc_expires: "", notes: "", active: true };
  if (mine !== renderToken) return;
  const field = (label, input, hint, wide) => {
    const hintEl = hint ? h("span", { class: "field__hint", id: `${input.id}-hint` }, hint) : null;
    if (hintEl) input.setAttribute("aria-describedby", hintEl.id);
    input.dataset.hint = hintEl ? hintEl.id : "";
    return h("div", { class: `field${wide ? " wide" : ""}` }, h("label", { class: "field__label", for: input.id }, label), input, hintEl);
  };
  const name = h("input", { class: "input", id: "d-name", required: true, autocomplete: "off", autocapitalize: "words", value: d.name, maxlength: "80" });
  const phone = h("input", { class: "input num", id: "d-phone", type: "tel", required: true, autocomplete: "off", value: d.phone ? phoneText(d.phone) : "", inputmode: "tel", placeholder: "(347) 555-0101" });
  const same = h("input", { type: "checkbox", checked: id ? Boolean(d.whatsapp) && d.whatsapp === d.phone : true });
  const wa = h("input", { class: "input num", id: "d-wa", type: "tel", autocomplete: "off", value: d.whatsapp && d.whatsapp !== d.phone ? phoneText(d.whatsapp) : "", inputmode: "tel", placeholder: "+44 7700 900123" });
  const waField = field("WhatsApp number", wa, "Add the country code if it is not a US number.", true);
  waField.hidden = same.checked;
  same.addEventListener("change", () => {
    waField.hidden = same.checked;
    if (!same.checked) wa.focus();
  });
  const tlc = h("input", { class: "input num", id: "d-tlc", required: true, value: d.tlc_license, autocomplete: "off", autocapitalize: "characters", maxlength: "20", placeholder: "5512345" });
  const expires = h("input", { class: "input", id: "d-exp", type: "date", value: d.tlc_expires || "" });
  const notes = h("textarea", { class: "textarea", id: "d-notes", maxlength: "500", placeholder: "Languages, car, anything dispatch should know" });
  notes.value = d.notes || "";
  const active = h("input", { type: "checkbox", checked: d.active });
  const error = h("p", { class: "error-text wide", id: "d-error", role: "alert" });
  const save = h("button", { class: "btn", type: "submit" }, id ? "Save changes" : "Save driver");
  const describe = (input, invalid) => {
    const ids = [input.dataset.hint, invalid ? error.id : ""].filter(Boolean).join(" ");
    if (ids) input.setAttribute("aria-describedby", ids);
    else input.removeAttribute("aria-describedby");
    if (invalid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  const form = h("form", {
    class: "card card__pad form-grid", novalidate: true,
    oninput: (event) => {
      if (event.target.getAttribute("aria-invalid")) describe(event.target, false);
      if (!form.querySelector('[aria-invalid="true"]')) error.textContent = "";
    },
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = "";
      for (const input of [name, phone, wa, tlc]) describe(input, false);
      const checks = [
        [name, name.value.trim().length >= 2, "Fill in the full name."],
        [phone, digits(phone.value).length >= 10, "Enter a full mobile number."],
        [wa, same.checked || !wa.value.trim() || digits(wa.value).length >= 8, "Enter a full WhatsApp number, or tick same number."],
        [tlc, /^[A-Za-z0-9]{5,12}$/.test(tlc.value.replace(/[\s-]/g, "")), "TLC license numbers have 5 to 12 letters or digits."],
      ];
      const missing = checks.filter(([, ok]) => !ok);
      if (missing.length) {
        for (const [input] of missing) describe(input, true);
        error.textContent = missing.map(([, , text]) => text).join(" ");
        missing[0][0].focus();
        return;
      }
      save.disabled = true;
      save.classList.add("is-busy");
      try {
        const saved = await api("driver-save", {
          id: id || null, name: name.value, phone: phone.value, whatsapp: same.checked ? phone.value : wa.value.trim(),
          tlc_license: tlc.value, tlc_expires: expires.value, notes: notes.value, active: active.checked,
        });
        cache.drivers = null;
        const open = Array.isArray(saved.open) ? saved.open.length : 0;
        toast(open ? `Driver turned off. ${plural(open, "ride")} ${open === 1 ? "needs" : "need"} a new driver.` : id ? "Driver saved" : "Driver added", { warn: open > 0 });
        go(`#/driver/${saved.id}`);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        error.textContent = errorText(err);
        if (err.code === "tlc-taken") {
          describe(tlc, true);
          tlc.focus();
        }
        save.disabled = false;
        save.classList.remove("is-busy");
      }
    },
  },
  field("Full name", name, "", true),
  field("Mobile number", phone, "US numbers can be typed as is."),
  h("div", { class: "field" }, h("span", { class: "field__label", "aria-hidden": "true" }, "WhatsApp"), h("label", { class: "check" }, same, "WhatsApp is on this same number")),
  waField,
  field("TLC license number", tlc),
  field("TLC license expires", expires, "Optional. A note shows 30 days before."),
  field("Notes for dispatch", notes, "", true),
  id ? h("label", { class: "check wide" }, active, "Active, can be assigned to rides") : null,
  error,
  h("div", { class: "form-foot wide" }, save, h("a", { class: "btn btn--quiet", href: id ? `#/driver/${id}` : "#/drivers" }, "Cancel")));
  done(main);
  fill(main,
    h("a", { class: "back", href: id ? `#/driver/${id}` : "#/drivers" }, icon("chevron"), id ? d.name : "Drivers"),
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, id ? "Edit profile" : "New profile"), h("h1", { class: "title", tabindex: "-1" }, id ? d.name : "Add a driver"), h("p", { class: "muted" }, "Saved once, used for every booking."))),
    form);
  name.focus();
}

function tempPasswordSheet(result, returnTo) {
  const done = h("button", { class: "btn btn--quiet", type: "button" }, "Done");
  const s = sheet(`Temporary password for ${firstName(result.name) || result.email}`, [
    h("div", { class: "linkbox" },
      h("span", { class: "eyebrow" }, "Temporary password"),
      h("code", { class: "url temp-pass", "aria-label": `Temporary password ${result.password.split("").join(" ")}` }, result.password),
      h("span", { class: "small muted" }, `Sign in email: ${result.email}`)),
    h("p", {}, "Send this to them privately. They choose their own password when they first sign in."),
    h("div", { class: "btn-row" }, copyButton("Copy password", result.password, "Password copied", { cls: "btn" }), done),
    h("p", { class: "small muted" }, "This password is shown once. If it gets lost, reset it from the Team page."),
  ], { returnTo });
  done.addEventListener("click", () => s.close());
}

function addStaffSheet(main) {
  const returnTo = () => main.querySelector('[data-focus="staff-add"]');
  const name = h("input", { class: "input", id: "s-name", required: true, autocomplete: "off", autocapitalize: "words", maxlength: "80", "data-autofocus": true });
  const email = h("input", { class: "input", id: "s-email", type: "email", required: true, autocomplete: "off", inputmode: "email", autocapitalize: "none", spellcheck: "false", maxlength: "254" });
  const roles = [["dispatcher", "Dispatcher", "Sees bookings and drivers, never prices or payments."], ["owner", "Owner", "Sees everything, including prices, payments and this Team page."]];
  const choices = roles.map(([value, label, note], i) => {
    const radio = h("input", { type: "radio", name: "s-role", value, checked: i === 0 });
    return { radio, el: h("label", { class: "choice" }, radio, h("span", {}, h("b", {}, label), h("span", { class: "small muted" }, note))) };
  });
  const error = h("p", { class: "error-text", id: "s-error", role: "alert" });
  const save = h("button", { class: "btn", type: "submit" }, "Add staff");
  const flag = (el, text) => {
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-describedby", error.id);
    error.textContent = text;
    el.focus();
  };
  const form = h("form", {
    class: "form-grid form-grid--one", novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = "";
      for (const el of [name, email]) {
        el.removeAttribute("aria-invalid");
        el.removeAttribute("aria-describedby");
      }
      if (name.value.trim().length < 2) return flag(name, "Fill in their full name.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) return flag(email, "Enter the email they will sign in with.");
      save.disabled = true;
      save.classList.add("is-busy");
      try {
        const role = choices.find((c) => c.radio.checked).radio.value;
        const result = await api("staff-add", { name: name.value.trim(), email: email.value.trim(), role });
        s.close();
        tempPasswordSheet(result, returnTo);
        teamView(main).catch(() => {});
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        save.disabled = false;
        save.classList.remove("is-busy");
        if (err.code === "email-taken") return flag(email, errorText(err));
        if (err.code === "invalid") return flag(email, "Check the name and the email.");
        error.textContent = errorText(err);
      }
    },
  },
  h("div", { class: "field" }, h("label", { class: "field__label", for: "s-name" }, "Full name"), name),
  h("div", { class: "field" }, h("label", { class: "field__label", for: "s-email" }, "Email"), email),
  h("fieldset", { class: "field choices" }, h("legend", { class: "field__label" }, "Role"), choices.map((c) => c.el)),
  error,
  h("div", { class: "btn-row" }, save, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Cancel")));
  const s = sheet("Add staff", [h("p", { class: "muted" }, "They get a temporary password to sign in with. You send it to them yourself."), form], { returnTo });
}

async function teamView(main) {
  loading(main, { rides: 2 });
  const mine = renderToken;
  const staff = await api("staff");
  if (mine !== renderToken) return;
  const rows = staff.map((p) => {
    const action = p.self ? h("span", { class: "small muted" }, "You") : h("button", { class: p.active ? "btn btn--quiet btn--sm" : "btn btn--ghost btn--sm", type: "button", "data-focus": `staff-${p.id}` }, p.active ? "Turn off access" : "Turn on access");
    const reset = p.self ? null : h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": `reset-${p.id}` }, "Reset password");
    if (reset) reset.addEventListener("click", () => {
      const returnTo = () => main.querySelector(`[data-focus="reset-${p.id}"]`);
      confirmSheet(`Reset the password for ${firstName(p.name) || p.email}?`, "Their password stops working and they are signed out everywhere. You get a temporary password to send them.", async () => {
        const result = await api("staff-reset", { id: p.id });
        await teamView(main).catch(() => {});
        return () => tempPasswordSheet(result, returnTo);
      }, "Reset password", true, returnTo);
    });
    if (!p.self) action.addEventListener("click", () => {
      const flip = async () => {
        await api("staff-active", { id: p.id, active: !p.active });
        toast(p.active ? "Access turned off" : "Access turned on");
        await teamView(main);
        refocus(main, `[data-focus="staff-${p.id}"]`);
      };
      if (p.active) confirmSheet(`Turn off access for ${firstName(p.name) || p.email}?`, "They are signed out on their next click and cannot sign in until you turn access back on.", flip, "Turn off access", true, () => main.querySelector(`[data-focus="staff-${p.id}"]`));
      else {
        action.disabled = true;
        flip().catch((err) => {
          if (err instanceof SignedOut) return expired(err);
          toast(errorText(err), { warn: true });
          action.disabled = false;
        });
      }
    });
    return h("tr", {},
      h("td", {}, h("div", { class: "person" }, h("span", { class: `avatar${p.active ? "" : " avatar--off"}`, "aria-hidden": "true" }, initials(p.name || p.email)), h("div", {}, h("b", {}, p.name || p.email), h("span", {}, p.email)))),
      h("td", {}, h("div", { class: "chips" }, h("span", { class: `chip${p.role === "owner" ? " chip--assigned" : ""}` }, p.role === "owner" ? "Owner" : "Dispatcher"), p.active ? null : h("span", { class: "chip chip--inactive" }, "Off"), p.set_password ? h("span", { class: "chip chip--open" }, "Password not set") : null)),
      h("td", {}, h("div", { class: "row-actions" }, reset, action)));
  });
  const add = h("button", { class: "btn", type: "button", "data-focus": "staff-add" }, icon("plus"), "Add staff");
  add.addEventListener("click", () => addStaffSheet(main));
  done(main);
  fill(main,
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, "Owner only"), h("h1", { class: "title", tabindex: "-1" }, "Team"), h("p", { class: "muted" }, "Dispatchers see bookings and drivers. They never see prices or payments.")), add),
    h("section", { class: "card card--scroll" }, h("table", { class: "table" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Name"), h("th", { scope: "col" }, "Role"), h("th", { scope: "col" }, h("span", { class: "sr-only" }, "Access")))),
      h("tbody", {}, rows))),
    h("p", { class: "small muted section" }, "New staff get a temporary password and choose their own when they first sign in."));
}

const TITLES = { today: "Today", bookings: "Bookings", drivers: "Drivers", team: "Team" };

async function render({ focus = false } = {}) {
  const mine = ++renderToken;
  stopPolling();
  closeSheets();
  if (!session.me) return signinView();
  if (session.me.set_password) return passwordGate();
  const { parts, query } = route();
  const [top, id, extra] = parts;
  const active = top === "bookings" || top === "booking" ? "bookings" : top === "drivers" || top === "driver" ? "drivers" : top === "team" ? "team" : "today";
  document.title = `${TITLES[active]} | NYC LUX RIDE Dispatch`;
  const main = shell(active);
  window.scrollTo(0, 0);
  try {
    if (!top) await dashboardView(main);
    else if (top === "bookings") await bookingsView(main, query);
    else if (top === "booking" && id) await bookingView(main, id);
    else if (top === "drivers" && id === "new") await driverForm(main, null);
    else if (top === "drivers" && !id) await driversView(main, query);
    else if (top === "driver" && id && extra === "edit") await driverForm(main, id);
    else if (top === "driver" && id && !extra) await driverView(main, id);
    else if (top === "team" && isOwner()) await teamView(main);
    else return go("#/");
  } catch (err) {
    if (err instanceof SignedOut) return expired(err);
    if (mine === renderToken) failure(main, err, () => render());
    return;
  }
  if (mine !== renderToken) return;
  if (focus) {
    const target = main.querySelector("h1[tabindex]") || main;
    target.focus({ preventScroll: true });
  }
  if (session.open === null) refreshBadge();
}

function start(options = {}) {
  if (!start.bound) {
    window.addEventListener("hashchange", () => render({ focus: true }));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && session.refresh) session.refresh();
    });
    start.bound = true;
  }
  render(options);
}

document.addEventListener("click", (event) => {
  if (!event.target.closest(".skip")) return;
  event.preventDefault();
  const target = document.querySelector("#main h1[tabindex]") || document.getElementById("main");
  if (target) target.focus();
});

(async () => {
  try {
    session.me = await api("me");
    if (!STAFF_ROLES.includes(session.me.role)) {
      location.replace("/portal/ride");
      return;
    }
    start();
  } catch (err) {
    session.me = null;
    const quiet = err instanceof SignedOut ? err.code !== "access-off" : err.status === 403;
    signinView({ error: quiet ? "" : errorText(err) });
  }
})();
})();
