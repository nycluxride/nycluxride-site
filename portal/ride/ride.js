(() => {
"use strict";

const TZ = "America/New_York";
const SVG = "http://www.w3.org/2000/svg";
const APP_NAME = "Dispatch & Booking";
const DISPATCH_PHONE = "";
const GUEST = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/;
const STEPS = ["assigned", "on_the_way", "arrived", "onboard", "completed"];
const LIVE = ["on_the_way", "arrived", "onboard"];
const ACTIONS = [
  { status: "on_the_way", label: "On the Way", hint: "Leaving for the pickup now" },
  { status: "arrived", label: "On location", hint: "Waiting at the pickup spot" },
  { status: "onboard", label: "Passenger Onboard", hint: "Rider is in the car" },
  { status: "completed", label: "Ride Completed", hint: "Rider is out, ends the steps" },
];
const CHIP = { assigned: "Assigned", on_the_way: "On the way", arrived: "On location", onboard: "Passenger onboard", completed: "Ride completed" };
const SERVICE = { airport: "Airport transfer", distance: "Point to point", hourly: "By the hour" };
const AIRPORTS = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro", hpn: "Westchester", isp: "Islip" };
const airportName = (zone, text) => AIRPORTS[zone] || (/\(([A-Z]{3})\)/.exec(String(text || "")) || [])[1] || "";
const AIRLINES = { aal: "aa", aar: "oz", aca: "ac", aea: "ux", afr: "af", aic: "ai", amx: "am", ana: "nh", anz: "nz", arg: "ar", asa: "as", aua: "os", ava: "av", baw: "ba", bel: "sn", bwa: "bw", cal: "ci", cay: "kx", cca: "ca", ces: "mu", cmp: "cm", cpa: "cx", csn: "cz", dal: "dl", dlh: "lh", ein: "ei", ely: "ly", etd: "ey", eth: "et", eva: "br", fbu: "bf", fft: "f9", fin: "ay", hal: "ha", ibe: "ib", ice: "fi", ity: "az", jal: "jl", jbu: "b6", kac: "ku", kal: "ke", klm: "kl", kqa: "kq", lan: "la", lot: "lo", msr: "ms", nks: "nk", pal: "pr", poe: "pd", qfa: "qf", qtr: "qr", ram: "at", rja: "rj", sas: "sk", sia: "sq", sva: "sv", swa: "wn", swr: "lx", tap: "tp", thy: "tk", uae: "ek", ual: "ua", vir: "vs", voi: "y4", wja: "ws" };
const MESSAGE_STEPS = ["assigned", "on_the_way", "arrived"];
const SHEET_MS = 48 * 3600000;
const SIGN_MIN_PX = 120;
const REFRESH_MS = 60000;
const TICK_MS = 30000;
const TIMEOUT_MS = 15000;
const HOLD_MS = 1200;
const LINK_DAYS = 6;
const DAY_MS = 86400000;
const TRIP_KEY = "rd-trip:";
const SAVED_ON = ["network", "offline", "timeout"];
const SAVED_TITLES = { signal: "Saved copy, no signal", server: "Saved copy, dispatch did not answer" };
const NOTICE_VERSION = 2;
const SHARE_MS = 30000;
const STILL_MS = 120000;
const MOVE_M = 50;
const FIX_MS = 60000;
const HELD_MAX = 20;
const HELD_MS = 900000;
const SLOW_MS = 20000;
const LOST_MS = 20000;
const SHARE_TICK_MS = 15000;
const STEP_MS = 20000;
const LAST_STEP_MS = 8000;
const STEP_OLD_MS = 45000;
const LATE_MS = 90000;
const FLUSH_MS = 8000;
const FLUSH_TRY_MS = 2000;
const ROUGH_M = 1000;
const MAX_ACC = 10000;
const SHARING = ["on_the_way", "arrived", "onboard"];
const SHARE_STOP = ["not-sharing", "no-notice", "gps-off", "rider-off"];
const REMIND_TEXT = "Before you drive, share your WhatsApp live location with dispatch for this ride.";
const RIDER_OFF_TEXT = "The rider turned off location tracking. Do not share your live location for this ride.";
const NOTICE_TEXT = "From On the Way until Ride Completed, this page shares your location with dispatch while it is open on your screen. It keeps the screen on, so keep the phone on a charger. Dispatch uses it to follow the ride, to check that it went as booked and to answer questions about the trip, and may open it in Google Maps. The rider, and anyone they send their link to, also sees the car's last location and your first name, but never within half a mile of where you tap On the Way. The route is deleted after 90 days. The places where you tap On location, Passenger Onboard and Ride Completed are kept 7 years, as long as the trip record. If you tap Not now, or Stop sharing later, the ride works as usual, dispatch sees that location is off, and the rider sees only the ride's step.";
const SHARE_LINES = {
  assigned: "Location sharing starts when you tap On the Way.",
  finding: "Finding your location.",
  slow: "Still finding your location. If this stays, open the link in Safari or Chrome, not inside another app.",
  failed: "No signal. Your location is sent when the signal is back.",
  rough: "Your phone shares only an approximate location. Turn on precise location for your browser.",
  blocked: "Location is blocked for this page. Allow location for this website in your phone's settings, then tap Try again.",
  lost: "Your phone cannot find its location. It keeps trying.",
  paused: "Sharing is paused. Tap Resume sharing when the car is stopped.",
  declined: "You chose not to share location on this ride.",
};

document.documentElement.classList.add("rd-js");
const app = document.getElementById("app");
const say = document.getElementById("say");
const fmt = {
  time: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
  day: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }),
  key: new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }),
  stamp: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "2-digit", day: "2-digit", year: "2-digit", hour: "numeric", minute: "2-digit", timeZoneName: "short" }),
  short: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }),
};

const state = { ride: null, timeline: [], view: "", busy: false, refreshing: false, poll: 0, tick: 0, toastTimer: 0, hold: 0, gen: 0, finished: null, endTimer: 0, seen: 0, okAt: "", unsent: "", signed: "", saved: "", drawn: "", lockTimer: 0, stale: false };
const WORDS = {
  pickup_at: [1, "pickup time", "time"], return_at: [2, "pickup time", "time"], hours: [0, "hours", "time"], stop1_text: [1, "stops", "stops"], stop2_text: [1, "stops", "stops"],
  flight: [1, "flight", "flight"], return_flight: [2, "flight", "flight"], passengers: [0, "passengers", "passengers"], bags: [0, "bags", "bags"], child_seats: [0, "child seats", "seats"],
  dogs: [0, "pets", "pets"], sign_name: [1, "sign", "sign"], meet_greet: [1, "sign", "sign"], notes: [0, "notes", "notes"], rider_name: [0, "passenger", "passenger"], rider_phone: [0, "passenger", "passenger"],
  passenger_name: [0, "passenger", "passenger"], passenger_phone: [0, "passenger", "passenger"], vehicle_name: [0, "car", "car"],
};
const ORDER = ["pickup time", "pickup", "stops", "drop-off", "flight", "hours", "passengers", "bags", "child seats", "pets", "sign", "notes", "passenger", "car"];
const ENDS = { 1: { from_text: ["pickup", "pickup"], to_text: ["drop-off", "dropoff"] }, 2: { from_text: ["drop-off", "dropoff"], to_text: ["pickup", "pickup"] } };

const digits = (value) => String(value || "").replace(/\D/g, "");
const place = (value) => String(value || "").replace(/, USA$/, "");
const toDate = (value) => new Date(typeof value === "string" ? value.replace(/(\.\d{3})\d+/, "$1") : value);
const valid = (value) => !Number.isNaN(toDate(value).getTime());
const time = (value) => (valid(value) ? fmt.time.format(toDate(value)) : "");
const partsOf = (format, value) => {
  const out = {};
  for (const part of format.formatToParts(toDate(value))) out[part.type] = part.value;
  return out;
};
const dayKey = (value) => {
  const part = partsOf(fmt.key, value);
  return `${part.year}-${part.month}-${part.day}`;
};
const firstName = (value) => String(value || "").trim().split(/\s+/)[0] || "";
const terminalText = (terminals, end) => {
  const found = terminals && terminals[end];
  return found ? (found.terminal ? `${AIRPORTS[found.airport]} Terminal ${found.terminal}` : "Terminal not set") : "";
};
const flightCode = (flight) => String(flight).replace(/[\s-]+/g, "").toLowerCase().replace(/^([a-z]\d|\d[a-z]|[a-z]{2,3})0+(?=\d)/, "$1").replace(/^[a-z]{3}(?=\d)/, (airline) => AIRLINES[airline] || airline);
const flightLink = (flight) => `https://www.flightradar24.com/data/flights/${encodeURIComponent(flightCode(flight))}`;
const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "NL";

const shiftKey = (key, days) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

function dayLabel(value) {
  if (!valid(value)) return "";
  const key = dayKey(value);
  const today = dayKey(Date.now());
  if (key === today) return "Today";
  if (key === shiftKey(today, 1)) return "Tomorrow";
  if (key === shiftKey(today, -1)) return "Yesterday";
  return fmt.day.format(toDate(value));
}

function midDay(value) {
  const label = dayLabel(value);
  return ["Today", "Tomorrow", "Yesterday"].includes(label) ? label.toLowerCase() : label;
}

function phoneText(value) {
  const d = digits(value);
  if (d.length === 11 && d[0] === "1") return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return d ? `+${d}` : "";
}

function e164(value) {
  const raw = String(value || "").trim();
  const d = digits(raw);
  if (!d) return "";
  if (raw.startsWith("+")) return `+${d}`;
  if (raw.startsWith("00")) return `+${d.slice(2)}`;
  return d.length === 10 ? `+1${d}` : `+${d}`;
}

function waybillTime(value) {
  if (!valid(value)) return "";
  const part = partsOf(fmt.stamp, value);
  return `${part.month}/${part.day}/${part.year} ${part.hour}:${part.minute} ${part.dayPeriod} ${part.timeZoneName}`;
}

const dispatchHref = () => `tel:${e164(DISPATCH_PHONE)}`;
const dispatchLink = () => h("a", { class: "rd-link", href: dispatchHref() }, phoneText(e164(DISPATCH_PHONE)));
const smsHref = (phone, text) => `sms:${e164(phone)}?&body=${encodeURIComponent(text)}`;
const waHref = (phone, text) => `https://wa.me/${digits(e164(phone))}?text=${encodeURIComponent(text)}`;
const hoursText = (n) => `${n} ${Number(n) === 1 ? "hour" : "hours"}`;

function serviceText(ride) {
  if (ride.service === "hourly") return ride.hours ? `${SERVICE.hourly}, ${hoursText(ride.hours)}` : SERVICE.hourly;
  if (!ride.airport || !(ride.service === "airport" || /-airport$/.test(ride.direction || ""))) return SERVICE[ride.service] || "";
  const toAirport = (ride.direction === "to-airport" || ride.direction === "to") !== (ride.leg === 2);
  const name = airportName(ride.airport, toAirport ? ride.to : ride.from);
  return name ? `${SERVICE.airport}, ${toAirport ? "to" : "from"} ${name}` : SERVICE.airport;
}

function relative(value) {
  const minutes = Math.round((toDate(value).getTime() - Date.now()) / 60000);
  const span = (m) => {
    const abs = Math.abs(m);
    if (abs < 60) return `${abs} min`;
    const hours = Math.floor(abs / 60);
    const rest = abs % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  };
  if (minutes > 1440 || minutes < -720) return "";
  if (minutes > 0) return `In ${span(minutes)}`;
  if (minutes === 0) return "Now";
  return `${span(minutes)} ago`;
}

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false || kid === "") continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

function icon(name, extra = "") {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", `rd-icon ${extra}`.trim());
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

const RUNTIME = ["is-pressed", "is-paused"];

function morph(from, to) {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) {
    from.replaceWith(to);
    return to;
  }
  if (from.nodeType !== 1) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return from;
  }
  const kept = RUNTIME.filter((name) => from.classList.contains(name));
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  if (kept.length) from.classList.add(...kept);
  const was = [...from.childNodes];
  const next = [...to.childNodes];
  next.forEach((node, i) => {
    if (was[i]) morph(was[i], node);
    else from.append(node);
  });
  for (const node of was.slice(next.length)) node.remove();
  return from;
}

function leave(el, name, out, gone = () => el.remove()) {
  if (!el.classList.contains(name)) return;
  el.classList.replace(name, out);
  el.addEventListener("animationend", (event) => {
    if (event.target === el) gone();
  });
  setTimeout(gone, 300);
}

const PRESS = ".rd-btn,.rd-go__btn,.rd-bar__call,.rd-link";
let touched = -Infinity;
function press(event, ends) {
  const el = event.target.closest && event.target.closest(PRESS);
  if (!el || el.disabled || el.getAttribute("aria-busy") === "true") return;
  el.classList.add("is-pressed");
  const off = () => {
    el.classList.remove("is-pressed");
    for (const type of ends) el.removeEventListener(type, off);
  };
  for (const type of ends) el.addEventListener(type, off, { passive: true });
}
document.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch") touched = event.timeStamp;
  press(event, ["pointerup", "pointercancel", "pointerleave"]);
}, { passive: true });
document.addEventListener("mousedown", (event) => {
  if (event.timeStamp - touched > 1000) press(event, ["mouseup", "mouseleave"]);
}, { passive: true });

const liveWatch = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  for (const entry of entries) entry.target.classList.toggle("is-paused", !entry.isIntersecting);
}) : null;
let watched = null;
function watchLive() {
  const chip = document.querySelector(".rd-chip--live");
  if (!liveWatch || chip === watched) return;
  if (watched) liveWatch.unobserve(watched);
  watched = chip;
  if (chip) liveWatch.observe(chip);
}

function brand() {
  return h("span", { class: "rd-brand" },
    h("span", { class: "rd-brand__mark", "aria-hidden": "true" }, icon("chauffeur")),
    h("span", { class: "rd-brand__word" },
      h("span", { class: "rd-brand__name" }, APP_NAME),
      h("span", { class: "rd-brand__tag" }, "Driver")));
}

class Failure extends Error {
  constructor(code, status, body) {
    super(code);
    this.code = code;
    this.status = status;
    this.body = body || {};
  }
}

async function api(op, data = {}, { keepalive = false } = {}) {
  const stop = new AbortController();
  let late = false;
  let timer = 0;
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      late = true;
      stop.abort();
      reject(new Failure("timeout", 0));
    }, TIMEOUT_MS);
  });
  const call = async () => {
    let res;
    let body = {};
    try {
      res = await fetch("/api/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        signal: stop.signal,
        ...(keepalive && { keepalive: true }),
        body: JSON.stringify({ op, ...data }),
      });
      try {
        body = await res.json();
      } catch (err) {
        if (stop.signal.aborted) throw err;
      }
    } catch {
      throw new Failure(late ? "timeout" : navigator.onLine === false ? "offline" : "network", 0);
    }
    if (res.ok && body && body.kind === "ok") return body.data;
    throw new Failure((body && body.code) || (res.status >= 500 ? "server" : "error"), res.status, body);
  };
  const running = call();
  running.catch(() => {});
  limit.catch(() => {});
  try {
    return await Promise.race([running, limit]);
  } finally {
    clearTimeout(timer);
  }
}

const closedFailure = (err) => err.status === 401 || err.status === 403 || err.code === "other-ride" || err.code === "leg-closed";

const MESSAGES = {
  network: "No connection. Check your signal and try again.",
  offline: "No connection. Check your signal and try again.",
  timeout: "Dispatch did not answer in time. Check your signal and try again.",
  "slow-down": "Too many tries. Wait a minute and try again.",
  auth: "Sign in did not answer. Try again.",
  database: "Dispatch did not answer. Try again.",
  server: "Dispatch had a problem. Wait a minute and try again.",
  off: "The driver page is not switched on yet. Call dispatch.",
  config: "The driver page is not set up yet. Call dispatch.",
  "drivers-off": "Driver links are not on yet. Call dispatch.",
  page: "This page hit a problem. Close it and open the ride link again.",
};
const CODES = { network: "NETWORK", offline: "OFFLINE", timeout: "TIMEOUT", "slow-down": "BUSY", auth: "SIGNIN", database: "DATABASE", server: "SERVER", off: "OFF", config: "SETUP", "drivers-off": "LINKS-OFF", page: "PAGE" };
const failureOf = (err) => (err instanceof Failure ? err : new Failure("page", 0));
const message = (err) => MESSAGES[failureOf(err).code] || "Something went wrong. Try again.";
function codeOf(err) {
  const failure = failureOf(err);
  const base = CODES[failure.code] || String(failure.code || "error").toUpperCase().replace(/[^A-Z0-9]+/g, "-");
  return failure.status ? `${base}-${failure.status}` : base;
}
const codeLine = (code) => h("p", { class: "rd-code" }, "Error code ", h("b", {}, code));

function guestId() {
  const found = (new URLSearchParams(location.hash.slice(1)).get("g") || "").toLowerCase().match(GUEST);
  return found ? found[0] : "";
}

function stopTimers() {
  clearInterval(state.poll);
  clearInterval(state.tick);
  state.poll = 0;
  state.tick = 0;
}

function show(view, node) {
  clearTimeout(state.lockTimer);
  state.lockTimer = 0;
  state.view = view;
  document.body.dataset.view = view;
  document.querySelector(".rd-bar")?.remove();
  document.body.classList.remove("rd-has-bar");
  if (view !== "ride") {
    clearTimeout(state.toastTimer);
    dropToasts();
  }
  app.replaceChildren(node);
  watchLive();
  shareSync();
}

function dispatchLine() {
  if (!DISPATCH_PHONE) return null;
  return h("p", { class: "rd-gate__foot" }, icon("phone"), h("span", {}, "Dispatch ", dispatchLink()));
}

function gate(view, kids, extra = "") {
  return h("main", { class: "rd-gate" }, h("div", { class: `rd-gate__card ${extra}`.trim() }, brand(), ...kids));
}

const NOTICES = {
  incomplete: ["This link is not complete", "Open the full link from dispatch, or ask for a new one.", "LINK-CUT"],
  ended: ["This ride link has ended", "The ride is closed. Ask dispatch if you need a new link.", "ENDED"],
  replaced: ["Dispatch sent a newer link", "This link was replaced by a newer link from dispatch. Open the newest ride link from dispatch and use the newest code.", "REPLACED"],
  locked: ["Too many tries", "This link is locked to keep the ride safe. Ask dispatch for a new link.", "LOCKED"],
  expired: ["This code has expired", "Ask dispatch to send the code again, then tap Enter new code.", "CODE-EXPIRED"],
  used: ["This code was already used", "It opened the ride on another phone or browser. Call dispatch for a new link.", "CODE-USED"],
  cookies: ["This browser did not keep you signed in", "The code worked, but this browser blocks sign in. Open the link in Safari or Chrome, not inside another app, and ask dispatch for a new link.", "COOKIES"],
  closed: ["This ride has ended", "The ride is closed, so the details are hidden now. Thank you.", "CLOSED"],
  changed: ["Dispatch changed this ride", "This link no longer works. Call dispatch if nobody told you.", "CHANGED"],
  off: ["Driver links are not on yet", "Call dispatch for the ride details.", "LINKS-OFF"],
};

function forgetFinished() {
  clearTimeout(state.endTimer);
  state.endTimer = 0;
  state.finished = null;
}

function notice(kind, code = NOTICES[kind][2]) {
  stopTimers();
  closeSheet();
  forgetFinished();
  forgetSheet(guestId());
  const [title, text] = NOTICES[kind];
  show(kind, gate(kind, [
    h("span", { class: "rd-badge rd-badge--quiet", "aria-hidden": "true" }, icon(kind === "locked" || kind === "used" || kind === "cookies" ? "shield" : "clock")),
    h("h1", { tabindex: "-1" }, title),
    h("p", { class: "rd-muted rd-gap" }, text),
    codeLine(code),
    kind === "expired" ? h("button", { class: "rd-btn rd-btn--dark rd-btn--block", type: "button", onclick: (event) => {
      event.currentTarget.disabled = true;
      codeView();
    } }, "Enter new code") : null,
    DISPATCH_PHONE ? h("a", { class: "rd-btn rd-btn--ghost rd-btn--block", href: dispatchHref() }, icon("phone"), "Call dispatch") : null,
  ], "rd-gate__card--notice"));
  app.querySelector("h1").focus();
}

function failed(err) {
  stopTimers();
  const again = h("button", { class: "rd-btn rd-btn--dark rd-btn--block", type: "button" }, "Try again");
  again.addEventListener("click", () => {
    if (again.disabled) return;
    again.disabled = true;
    again.textContent = "Trying again";
    start();
  });
  show("error", gate("error", [
    h("h1", { tabindex: "-1" }, "Could not open the ride"),
    h("p", { class: "rd-muted rd-gap" }, message(err)),
    codeLine(codeOf(err)),
    again,
    dispatchLine(),
  ]));
  app.querySelector("h1").focus();
}

const LINK_NOTICE = { ended: "ended", locked: "locked", "code-expired": "expired", used: "used" };
const reasonCode = (reason) => String(reason || "").toUpperCase().replace(/[^A-Z0-9]+/g, "-");

function linkNotice(link) {
  if (!link) return false;
  if (link.reason === "replaced") {
    notice("replaced");
    return true;
  }
  if (link.reason) {
    notice("changed", reasonCode(link.reason));
    return true;
  }
  if (!LINK_NOTICE[link.state]) return false;
  notice(LINK_NOTICE[link.state]);
  return true;
}

async function closedNotice(ask = false) {
  const guest = guestId();
  let link = null;
  let lost = null;
  try {
    const mine = ask && guest ? await api("ride", { guest }) : null;
    if (guest !== guestId()) return;
    if (mine && mine.state === "finished") return showFinished(mine);
  } catch {}
  try {
    link = guest ? await api("link-state", { guest }) : null;
  } catch (err) {
    lost = err;
  }
  if (guest !== guestId()) return;
  if (lost) return failed(lost);
  if (link && link.state === "open") return codeView();
  if (link && (link.reason || link.state !== "ended") && linkNotice(link)) return;
  notice(link && link.done ? "ended" : "closed");
}

async function lostSignin(guest) {
  let link = null;
  try {
    link = await api("link-state", { guest });
  } catch {}
  if (guest !== guestId()) return;
  if (link && link.state !== "used" && linkNotice(link)) return;
  notice("cookies");
}

async function codeCheck() {
  if (state.view !== "code" || state.busy || state.refreshing) return;
  const guest = guestId();
  state.refreshing = true;
  let link = null;
  try {
    link = await api("link-state", { guest });
  } catch {}
  state.refreshing = false;
  if (!link || guest !== guestId() || state.view !== "code" || state.busy) return;
  if (link.state !== "used") linkNotice(link);
}

async function codeView() {
  stopTimers();
  const guest = guestId();
  if (!guest) return notice("incomplete");
  forgetSheet(guest);
  try {
    const link = await api("link-state", { guest });
    if (guest !== guestId()) return;
    if (linkNotice(link)) return;
  } catch {}
  const error = h("p", { class: "rd-error", id: "code-error", role: "alert" });
  const input = h("input", {
    class: "rd-otp", id: "code", name: "code", type: "text", inputmode: "numeric", autocomplete: "one-time-code",
    pattern: "[0-9]*", required: true, spellcheck: "false", "aria-describedby": "code-help code-error",
  });
  const button = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "submit" }, "Open ride");
  let last = 0;
  const submit = async () => {
    if (state.busy) return;
    error.textContent = "";
    input.removeAttribute("aria-invalid");
    if (input.value.length < 6) {
      error.textContent = "Enter the 6 digit code from dispatch.";
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    state.busy = true;
    button.disabled = true;
    button.textContent = "Checking";
    try {
      await api("driver-signin", { guest, code: input.value });
      state.busy = false;
      state.signed = guest;
      await start();
    } catch (err) {
      state.busy = false;
      button.disabled = false;
      button.textContent = "Open ride";
      if (err.code === "ended") return linkNotice({ state: "ended", reason: err.body && err.body.reason });
      if (err.code === "locked") return notice("locked");
      if (err.code === "code-expired") return notice("expired");
      if (err.code === "code-used") return notice("used");
      input.setAttribute("aria-invalid", "true");
      if (err.code === "wrong-code") {
        const left = Number(err.body.left) || 0;
        error.textContent = left ? `That code did not work. ${left} ${left === 1 ? "try" : "tries"} left. Use the newest code from dispatch.` : "That code did not work.";
        input.value = "";
        last = 0;
      } else error.textContent = `${message(err)} Error code ${codeOf(err)}.`;
      input.focus();
    }
  };
  input.addEventListener("input", () => {
    input.value = digits(input.value).slice(0, 10);
    input.removeAttribute("aria-invalid");
    const jumped = input.value.length >= 6 && input.value.length - last > 1;
    last = input.value.length;
    if (jumped) submit();
  });
  const form = h("form", { class: "rd-form", novalidate: true, onsubmit: (event) => {
    event.preventDefault();
    submit();
  } },
  h("label", { class: "rd-label", for: "code" }, "Ride code"), input, error, button);
  show("code", gate("code", [
    h("p", { class: "rd-eyebrow" }, "Private ride link"),
    h("h1", {}, "Your ride"),
    h("p", { class: "rd-muted", id: "code-help" }, "Enter the code dispatch sent with this link. It comes in its own message. No code? Ask dispatch to send the code again."),
    form,
    h("p", { class: "rd-gate__foot" }, icon("shield"), "This link works for one ride only."),
  ], "rd-gate__card--code"));
  input.focus();
}

function announce(text) {
  say.textContent = "";
  setTimeout(() => {
    say.textContent = text;
  }, 30);
}

const dropToasts = () => {
  for (const el of document.querySelectorAll(".rd-toast")) leave(el, "rd-toast", "rd-toast-out");
};

function toast(text, tone = "") {
  dropToasts();
  const el = h("div", { class: `rd-toast ${tone}`.trim(), role: "status" }, icon(tone ? "clock" : "check"), h("span", {}, text));
  document.body.append(el);
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => leave(el, "rd-toast", "rd-toast-out"), 3200);
}

let sheetClose = null;
let viewShut = null;
function closeSheet() {
  if (viewShut) return viewShut();
  if (sheetClose) sheetClose();
}

function sheet({ title, label, body, actions, className = "", onClose = null }) {
  closeSheet();
  clearTimeout(state.toastTimer);
  dropToasts();
  const previous = document.activeElement;
  const main = app.firstElementChild;
  const bar = document.querySelector(".rd-bar");
  const panel = h("div", { class: `rd-sheet ${className}`.trim(), role: "dialog", "aria-modal": "true", "aria-label": label || title },
    title ? h("h2", { class: "rd-sheet__title" }, title) : null, body, actions ? h("div", { class: "rd-sheet__actions" }, actions) : null);
  const wrap = h("div", { class: "rd-sheet-wrap" }, panel);
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key !== "Tab") return;
    const items = [...panel.querySelectorAll("button, a[href]")].filter((el) => !el.disabled);
    if (!items.length) return;
    const first = items[0];
    const end = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      end.focus();
    } else if (!event.shiftKey && document.activeElement === end) {
      event.preventDefault();
      first.focus();
    }
  };
  function close() {
    if (sheetClose !== close) return;
    sheetClose = null;
    panel.removeAttribute("role");
    panel.removeAttribute("aria-modal");
    wrap.setAttribute("aria-hidden", "true");
    wrap.classList.add("is-closing");
    const gone = () => wrap.remove();
    wrap.addEventListener("animationend", (event) => {
      if (event.target === wrap) gone();
    });
    setTimeout(gone, 300);
    document.removeEventListener("keydown", onKey);
    if (main) main.inert = false;
    if (bar) bar.inert = false;
    document.body.classList.remove("rd-locked");
    if (state.stale) {
      state.stale = false;
      redraw();
    }
    if (previous && previous.isConnected && previous.focus) previous.focus();
    if (onClose) onClose();
  }
  wrap.addEventListener("click", (event) => {
    if (event.target === wrap) close();
  });
  sheetClose = close;
  document.body.append(wrap);
  document.body.classList.add("rd-locked");
  if (main) main.inert = true;
  if (bar) bar.inert = true;
  document.addEventListener("keydown", onKey);
  (panel.querySelector("[data-autofocus]") || panel.querySelector("button")).focus();
  return close;
}

const awake = { view: false, share: false, lock: null };

function wakeUp() {
  if (!(awake.view || awake.share) || awake.lock || !navigator.wakeLock || document.visibilityState !== "visible") return null;
  let asked;
  try {
    asked = navigator.wakeLock.request("screen");
  } catch {
    return null;
  }
  awake.lock = asked;
  Promise.resolve(asked).then((lock) => {
    if (awake.lock !== asked) {
      if (lock && lock.release) lock.release().catch(() => {});
      return;
    }
    awake.lock = lock;
    if (lock && lock.addEventListener) lock.addEventListener("release", () => {
      if (awake.lock === lock) awake.lock = null;
    });
  }, () => {
    if (awake.lock === asked) awake.lock = null;
  });
  return asked;
}

function wakeEnd(reason = "view") {
  awake[reason] = false;
  if (awake.view || awake.share) return;
  const lock = awake.lock;
  awake.lock = null;
  if (lock && typeof lock.release === "function") lock.release().catch(() => {});
}

function fullView({ label, className, body, opener = null, onClose = null }) {
  const done = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall rd-full__done", type: "button" }, "Done");
  let popped = false;
  let quiet = false;
  closeSheet();
  const back = () => {
    popped = true;
    close();
  };
  history.pushState({ rdView: true }, "", location.href);
  window.addEventListener("popstate", back);
  awake.view = true;
  wakeUp();
  const close = sheet({
    label, className, body, actions: [done],
    onClose: () => {
      viewShut = null;
      window.removeEventListener("popstate", back);
      wakeEnd("view");
      if (onClose) onClose();
      if (!popped && !quiet && history.state && history.state.rdView) history.back();
      if (!quiet && opener && opener.isConnected) opener.focus();
    },
  });
  done.addEventListener("click", () => close());
  viewShut = () => {
    quiet = true;
    close();
  };
  return viewShut;
}

function changedOf(ride) {
  const changes = ride && ride.changes && Array.isArray(ride.changes.fields) ? ride.changes : null;
  if (!changes) return null;
  const latest = Array.isArray(changes.latest) ? changes.latest : changes.fields;
  const words = [];
  const newest = [];
  const parts = new Set();
  for (const key of changes.fields) {
    const end = ENDS[ride.leg === 2 ? 2 : 1][key];
    const word = end ? [0, end[0], end[1]] : WORDS[key];
    if (!word || (word[0] && word[0] !== (ride.leg === 2 ? 2 : 1))) continue;
    if (!words.includes(word[1])) words.push(word[1]);
    if (latest.includes(key) && !newest.includes(word[1])) newest.push(word[1]);
    parts.add(word[2]);
  }
  return words.length ? { at: changes.at, words: ORDER.filter((word) => (newest.length ? newest : words).includes(word)), parts } : null;
}

const listWords = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
const changedWhen = (at) => (dayKey(at) === dayKey(new Date()) ? `at ${time(at)}` : `${fmt.short.format(toDate(at))}, ${time(at)}`);
const changedTag = (ride, part) => {
  const changed = changedOf(ride);
  return changed && changed.parts.has(part) && state.okAt !== changed.at ? h("span", { class: "rd-tag" }, "Changed") : null;
};

function changedBanner(ride) {
  const changed = changedOf(ride);
  if (!changed || state.okAt === changed.at) return null;
  return h("section", { class: "rd-changed", role: "status", "aria-labelledby": "changed-title" },
    h("div", {}, h("h2", { id: "changed-title" }, "Dispatch changed this ride"), h("p", {}, `Changed ${changedWhen(changed.at)}: ${listWords(changed.words)}.`)),
    h("button", { class: "rd-btn rd-btn--sm", type: "button", "data-ok": changed.at }, "OK"));
}

const openUntil = (ride) => (ride && ride.company && typeof ride.company === "object" && valid(ride.sheet_unlocked_until) && toDate(ride.sheet_unlocked_until).getTime() > Date.now() ? ride.sheet_unlocked_until : "");
const unlockText = (until) => `Dispatch unlocked the complete trip sheet until ${time(until)}`;
const LOCKED_TEXT = "The trip sheet is locked again";

const stampOf = (timeline, status) => (Array.isArray(timeline) ? timeline.find((entry) => entry.status === status) : null) || null;
const actual = (stamp) => (stamp && valid(stamp.at) ? `${waybillTime(stamp.at)}${stamp.by === "dispatch" ? ", by dispatch" : ""}` : "");

function sheetOf(ride, timeline) {
  const until = openUntil(ride);
  return {
    ref: ride.ref, leg: ride.leg, starts_at: ride.starts_at, booked_at: ride.booked_at || "", from: ride.from, stop1: ride.stop1, stop2: ride.stop2, to: ride.to,
    addresses: ride.addresses && typeof ride.addresses === "object" ? ride.addresses : {}, passenger: ride.passenger || ride.rider || "", passengers: ride.passengers,
    driver: ride.driver || "", tlc: ride.tlc || "", plate: ride.plate || "", vehicle: ride.vehicle || "", service: serviceText(ride),
    arrived: stampOf(timeline, "arrived"), onboard: stampOf(timeline, "onboard"), completed: stampOf(timeline, "completed"), flight: ride.flight, bags: ride.bags,
    child_seats: ride.child_seats, dogs: ride.dogs, changed: changedOf(ride) ? changedOf(ride).at : "", car: Boolean(changedTag(ride, "car")), terminals: ride.terminals || {},
    pdf_allowed: ride.pdf_allowed === true, company: until ? ride.company : null, unlocked_until: until,
  };
}

const tripKey = (guest) => `${TRIP_KEY}${guest}`;
const liveEnd = (ride) => Math.min(toDate(ride.ends_at).getTime(), toDate(ride.starts_at).getTime() + SHEET_MS);

function keepSheet(trip, until) {
  const guest = guestId();
  if (!guest || !valid(until)) return;
  const sheet = { ...trip };
  delete sheet.company;
  delete sheet.unlocked_until;
  try {
    localStorage.setItem(tripKey(guest), JSON.stringify({ saved: new Date().toISOString(), until: toDate(until).toISOString(), sheet }));
  } catch {}
}

function savedSheet(guest) {
  try {
    const copy = JSON.parse(localStorage.getItem(tripKey(guest)));
    return copy && copy.sheet && valid(copy.saved) && toDate(copy.until).getTime() > Date.now() ? copy : null;
  } catch {
    return null;
  }
}

function forgetSheet(guest) {
  if (!guest) return;
  try {
    localStorage.removeItem(tripKey(guest));
  } catch {}
}

function pruneSheets() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) keys.push(localStorage.key(i));
    for (const key of keys) if (key && key.startsWith(TRIP_KEY) && !savedSheet(key.slice(TRIP_KEY.length))) localStorage.removeItem(key);
  } catch {}
}

let registered = false;
function keepFiles() {
  if (registered) return;
  registered = true;
  try {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/portal/ride-sw.js", { scope: "/portal/ride" }).catch(() => {});
  } catch {}
}

function savePdf(button) {
  const sheet = button.closest(".rd-ts-page");
  if (sheet && window.tripPdf) window.tripPdf(sheet, button.dataset.pdf, `Saved as PDF ${waybillTime(new Date())}`);
}

const heldSheet = () => (state.view === "finished" && state.finished ? state.finished : state.view === "ride" && state.ride ? { ride: state.ride, timeline: state.timeline, ends: liveEnd(state.ride) } : null);

function pdfOff(fresh) {
  const held = heldSheet();
  if (!held || held.ride.pdf_allowed !== true || (fresh && fresh.pdf_allowed === true)) return;
  held.ride.pdf_allowed = false;
  for (const el of document.querySelectorAll(".rd-ts-save")) el.remove();
  keepSheet(sheetOf(held.ride, held.timeline), held.ends);
}

function redraw() {
  if (state.view === "ride" && state.ride) return draw();
  const shown = app.firstElementChild;
  if (state.view === "finished" && state.finished && shown && shown.matches(".rd-finished")) morph(shown, finishedPage());
}

function openPage(held) {
  const page = tripOpen ? document.querySelector(".rd-sheet--trip .rd-ts-page") : null;
  if (!page) return;
  const next = tripBody(sheetOf(held.ride, held.timeline));
  page.replaceWith(next);
  next.querySelector(".rd-ts-head__title").focus({ preventScroll: true });
}

function armLock() {
  clearTimeout(state.lockTimer);
  state.lockTimer = 0;
  const held = heldSheet();
  const until = held ? openUntil(held.ride) : "";
  if (until) state.lockTimer = setTimeout(relock, Math.min(toDate(until).getTime() - Date.now(), 2147483000));
}

function shut(held) {
  delete held.ride.company;
  held.ride.sheet_unlocked_until = null;
  for (const el of document.querySelectorAll("[data-unlocked]")) el.remove();
}

function relock() {
  state.lockTimer = 0;
  const held = heldSheet();
  if (!held || !held.ride.company) return;
  shut(held);
  if (sheetClose) {
    openPage(held);
    state.stale = true;
  } else redraw();
  toast(LOCKED_TEXT);
}

function unlockSync(fresh) {
  const held = heldSheet();
  if (!held || !fresh) return;
  const was = openUntil(held.ride);
  const now = openUntil(fresh);
  if (was === now) return;
  if (now) {
    held.ride.company = fresh.company;
    held.ride.sheet_unlocked_until = fresh.sheet_unlocked_until;
  } else shut(held);
  state.stale = true;
  armLock();
  openPage(held);
  toast(now ? unlockText(now) : LOCKED_TEXT);
}

function placeValue(trip, end) {
  const found = trip.addresses[end];
  if (!found || !found.address) return place(trip[end]);
  return [found.name ? h("span", { class: "rd-ts__place" }, found.name) : null, h("span", { class: "rd-ts__addr" }, place(found.address))];
}

const nowrap = (text) => h("span", { class: "rd-nowrap" }, text);
const phoneWhole = (value) => (value ? String(value).split(" ").map((part, i) => [i ? " " : "", nowrap(part)]) : value);
const webBreaks = (value) => (value ? String(value).split(/([@.])/).map((part) => (part === "@" ? [part, h("wbr")] : part === "." ? [h("wbr"), part] : part)) : value);

function tripBody(trip, inline = false) {
  const row = (label, value, { key = false, wide = false, end = "" } = {}) => {
    if (value === null || value === undefined || value === "") return null;
    const terminal = terminalText(trip.terminals, end);
    return h("div", { class: `rd-ts__row${wide ? " rd-ts__row--wide" : ""}` }, h("dt", { class: "rd-ts__label" }, label), h("dd", { class: `rd-ts__value${key ? " rd-ts__value--key" : ""}` }, value),
      terminal ? h("dd", { class: "rd-ts__value rd-ts__term" }, terminal) : null);
  };
  const box = (title, ...rows) => (rows.some(Boolean) ? h("section", { class: "rd-ts-box" }, h("h3", { class: "rd-ts-box__title" }, title), h("dl", { class: "rd-ts" }, rows)) : null);
  const open = trip.company && trip.unlocked_until ? time(trip.unlocked_until) : "";
  return h("div", { class: "rd-ts-page" },
    h("header", { class: "rd-ts-head" },
      h("h2", { class: "rd-ts-head__title", ...(inline ? {} : { tabindex: "-1", "data-autofocus": true }) }, "Trip sheet"),
      h("p", { class: "rd-ts-head__line" }, "Prearranged ride"),
      open ? h("p", { class: "rd-ts-head__line rd-ts-head__open", "data-unlocked": "" }, "Complete trip sheet, unlocked until ", nowrap(open)) : null,
      trip.changed ? h("p", { class: "rd-ts-head__line rd-ts-head__changed" }, `Changed by dispatch ${fmt.short.format(toDate(trip.changed))}, ${time(trip.changed)}`) : null,
      trip.saved ? h("p", { class: "rd-ts-head__line rd-ts-head__saved" }, `Saved copy from ${waybillTime(trip.saved)}`) : null),
    box("Trip",
      row("Trip number", trip.leg === 2 ? `${trip.ref}, return ride` : trip.ref, { key: true }),
      row("Scheduled pickup", waybillTime(trip.starts_at)),
      row("On location", actual(trip.arrived)),
      row("Picked up", actual(trip.onboard)),
      row("Dropped off", actual(trip.completed)),
      row("Passenger name", trip.passenger),
      row("From", placeValue(trip, "from"), { wide: true, end: "from" }),
      row("Stop 1", placeValue(trip, "stop1"), { wide: true }),
      row("Stop 2", placeValue(trip, "stop2"), { wide: true }),
      row("To", trip.to ? placeValue(trip, "to") : "As directed", { wide: true, end: trip.to ? "to" : "" })),
    open ? h("section", { class: "rd-ts-box rd-ts-box--company", "data-unlocked": "" }, h("h3", { class: "rd-ts-box__title" }, "Booking company"),
      h("dl", { class: "rd-ts" }, row("Company", trip.company.name), row("Phone", phoneWhole(trip.company.phone)), row("Email", webBreaks(trip.company.email)), row("Website", webBreaks(trip.company.website)))) : null,
    box("Driver",
      row("Driver", trip.driver),
      row("Driver TLC license", trip.tlc, { key: true }),
      row("Plate", trip.plate || "Not saved", { key: Boolean(trip.plate) }),
      row("Car", trip.vehicle && trip.car ? [trip.vehicle, h("span", { class: "rd-tag" }, "Changed")] : trip.vehicle)),
    box("Details",
      row("Service", trip.service),
      row("Booked", waybillTime(trip.booked_at)),
      row("Passengers", trip.passengers ? String(trip.passengers) : ""),
      row("Flight", trip.flight),
      row("Bags", trip.bags),
      row("Child seats", trip.child_seats),
      row("Pets", trip.dogs)),
    trip.pdf_allowed === true ? h("button", { class: "rd-btn rd-btn--ghost rd-btn--block rd-btn--tall rd-ts-save", type: "button", "data-pdf": `Trip sheet ${trip.ref}${trip.leg === 2 ? " return" : ""}` }, icon("doc"), "Save trip sheet (PDF)") : null);
}

let tripOpen = null;

function showTrip(trip, opener = null) {
  tripOpen = fullView({ label: "Trip sheet", className: "rd-sheet--trip", body: tripBody(trip), opener, onClose: () => {
    tripOpen = null;
  } });
}

function signLines(name) {
  const parts = String(name).split(/\s+/).filter(Boolean).flatMap((word) => word.replace(/([^-]-)(?=[^-])/g, "$1\n").split("\n").map((text, i, all) => ({ text, glued: i < all.length - 1 })));
  const join = (list) => list.map(({ text, glued }, i) => (glued || i === list.length - 1 ? text : `${text} `)).join("");
  const options = [[join(parts)]];
  for (let i = 1; i < parts.length; i += 1) {
    options.push([join(parts.slice(0, i)), join(parts.slice(i))]);
    for (let j = i + 1; j < parts.length; j += 1) options.push([join(parts.slice(0, i)), join(parts.slice(i, j)), join(parts.slice(j))]);
  }
  return options;
}

function showSign(name, opener = null) {
  const group = svgEl("g", { "font-size": 100 });
  const art = svgEl("svg", { class: "rd-sign__fit", role: "img", "aria-label": name, preserveAspectRatio: "xMidYMid meet", focusable: "false" });
  art.append(group);
  const sign = h("div", { class: "rd-sign" },
    art,
    h("p", { class: "rd-sign__hint" }, "Turn the phone sideways for bigger letters."));
  const options = signLines(name);
  const lay = (lines) => {
    group.replaceChildren(...lines.map((line, i) => {
      const text = svgEl("text", { x: 0, y: i * 112, "text-anchor": "middle" });
      text.textContent = line;
      return text;
    }));
    return group.getBBox();
  };
  const fit = () => {
    if (!art.isConnected) return;
    const room = art.getBoundingClientRect();
    if (!room.width || !room.height) return;
    let best = null;
    for (const lines of options) {
      const box = lay(lines);
      if (!box.width || !box.height) continue;
      const scale = Math.min(room.width / box.width, room.height / box.height);
      if (!best || scale > best.scale) best = { scale, lines };
    }
    if (!best) return;
    const box = lay(best.lines);
    const pad = box.height * 0.02;
    const view = [box.x - pad, box.y - pad, box.width + 2 * pad, box.height + 2 * pad];
    art.setAttribute("viewBox", view.map((n) => n.toFixed(2)).join(" "));
    const size = 100 * Math.min(room.width / view[2], room.height / view[3]);
    art.setAttribute("data-size", String(Math.round(size)));
    art.setAttribute("data-lines", String(best.lines.length));
    sign.toggleAttribute("data-small", window.innerHeight > window.innerWidth && size < SIGN_MIN_PX);
  };
  fullView({ label: `Name sign for ${name}`, className: "rd-sheet--sign", body: sign, opener, onClose: () => window.removeEventListener("resize", fit) });
  window.addEventListener("resize", fit);
  fit();
  if (document.fonts) {
    document.fonts.load("400 100px Castoro").then(fit, () => {});
    document.fonts.ready.then(fit, () => {});
  }
}

const share = { watching: false, watch: 0, timer: 0, slowTimer: 0, lostTimer: 0, fix: null, sent: null, held: [], steps: [], asks: new Set(), waiting: "", sending: false, polling: false, locking: false,
  tapped: false, resume: false, declined: false, blocked: false, busy: false, slow: false, denied: 0, marked: 0, failed: false, sentAt: 0, startedAt: 0, lastFixAt: 0, lateUntil: 0, rough: null, refused: "" };

const noticeOf = (ride) => (ride && ride.location && typeof ride.location === "object" ? ride.location : null);
const agreedNow = (ride) => Boolean(noticeOf(ride)) && ride.location.notice === "agreed" && Number(ride.location.version) >= NOTICE_VERSION && !share.declined;
const shareWanted = () => state.view === "ride" && agreedNow(state.ride) && SHARING.includes(state.ride.status) && document.visibilityState === "visible";
const round6 = (value) => Math.round(value * 1e6) / 1e6;
const shareKey = (ride) => (ride ? `${ride.status} ${noticeOf(ride) ? `${ride.location.notice} ${ride.location.version}` : ""}` : "");

function meters(a, b) {
  const rad = (value) => (value * Math.PI) / 180;
  const lat = rad(b.lat - a.lat);
  const lng = rad(b.lng - a.lng);
  const x = Math.sin(lat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(lng / 2) ** 2;
  return 12742018 * Math.asin(Math.min(1, Math.sqrt(x)));
}

function fixOf(position) {
  const c = position && position.coords;
  if (!c || ![c.latitude, c.longitude, c.accuracy].every(Number.isFinite)) return null;
  return { lat: round6(c.latitude), lng: round6(c.longitude), acc: Math.max(1, Math.ceil(c.accuracy)), got: Date.now() };
}

function askFix(options) {
  return new Promise((resolve, reject) => {
    try {
      navigator.geolocation.getCurrentPosition((position) => {
        const fix = fixOf(position);
        if (fix) resolve(fix);
        else reject(new Error("fix"));
      }, reject, options);
    } catch (err) {
      reject(err);
    }
  });
}

function stepFix(timeout = STEP_MS) {
  if (!navigator.geolocation || !agreedNow(state.ride)) return null;
  const tapped = Date.now();
  const ask = { fix: null, last: share.fix, failed: false, tapped, since: tapped - STEP_OLD_MS, until: tapped + LATE_MS };
  ask.asked = new Promise((resolve) => {
    const limit = setTimeout(() => ask.settle(ask.last), timeout);
    ask.settle = (fix) => {
      if (!share.asks.delete(ask)) return;
      clearTimeout(limit);
      ask.fix = fix;
      resolve();
    };
  });
  share.asks.add(ask);
  askFix({ enableHighAccuracy: true, maximumAge: 10000, timeout }).then(ask.settle, (err) => {
    ask.failed = true;
    if (!share.watching || (err && err.code === 1) || (ask.last && ask.last.got >= ask.since)) ask.settle(ask.last);
  });
  return ask;
}

const stepPlaced = (ask) => Boolean(ask.fix) && ask.fix.got >= ask.since;
const stepAhead = (fix) => share.steps.some(({ ask }) => stepPlaced(ask) && fix.got >= ask.tapped && fix.got <= ask.until);

const pointOf = (fix, now) => ({ lat: fix.lat, lng: fix.lng, acc: fix.acc, age: Math.max(0, Math.round(now - fix.got)) });

function remindLine(ride) {
  if (ride.remind === false) return h("p", { class: "rd-remind rd-remind--off" }, icon("pin"), h("span", {}, RIDER_OFF_TEXT));
  return ride.remind === true ? h("p", { class: "rd-remind" }, icon("whatsapp", "rd-icon--fill"), h("span", {}, REMIND_TEXT)) : null;
}

function shareLine(ride) {
  if (share.declined || ride.location.notice === "declined") return { text: SHARE_LINES.declined, declined: true };
  if (!SHARING.includes(ride.status)) return { text: SHARE_LINES.assigned };
  if (share.resume) return { text: SHARE_LINES.paused, warn: true };
  if (share.blocked) return { text: SHARE_LINES.blocked, warn: true };
  if (share.denied === 2) return { text: SHARE_LINES.lost, warn: true };
  if (share.fix && share.fix.acc > ROUGH_M) return { text: SHARE_LINES.rough, warn: true };
  if (share.failed) return { text: SHARE_LINES.failed, warn: true };
  if (share.sentAt) return { text: `Sharing location with dispatch and the rider. Last sent ${time(share.sentAt)}.` };
  if (share.slow) return { text: SHARE_LINES.slow, warn: true };
  return { text: SHARE_LINES.finding };
}

function shareCard(ride) {
  const asked = noticeOf(ride);
  if (!asked) return null;
  const head = h("div", { class: "rd-card__head" }, h("h2", { id: "share-title" }, "Location on this ride"));
  const button = (label, value, kind) => h("button", { class: `rd-btn ${kind} rd-btn--block rd-btn--tall`, type: "button", "data-share": value, disabled: share.busy, "aria-busy": share.busy ? "true" : null }, label);
  if (!share.declined && asked.notice !== "declined" && !agreedNow(ride)) {
    return h("section", { class: "rd-card rd-share", "aria-labelledby": "share-title" }, head, h("p", { class: "rd-share__text" }, NOTICE_TEXT),
      h("div", { class: "rd-share__actions" }, button("I agree", "agree", "rd-btn--dark"), button("Not now", "decline", "rd-btn--quiet")));
  }
  const line = shareLine(ride);
  const live = SHARING.includes(ride.status);
  return h("section", { class: `rd-card rd-share${line.warn ? " rd-share--warn" : ""}`, "aria-labelledby": "share-title" }, head,
    h("p", { class: "rd-share__line", role: "status" }, line.text),
    h("div", { class: "rd-share__actions" }, line.declined ? button("Share location", "agree", "rd-btn--ghost") : [
      share.blocked && live ? button("Try again", "again", "rd-btn--dark") : null,
      share.resume && live ? button("Resume sharing", "resume", "rd-btn--dark") : null,
      button("Stop sharing", "decline", "rd-btn--quiet")]));
}

function shareShow() {
  const card = document.querySelector(".rd-share");
  if (!card || state.view !== "ride" || !state.ride) return;
  const next = shareCard(state.ride);
  if (next) morph(card, next);
  else card.remove();
}

function shareTimer() {
  clearInterval(share.timer);
  share.timer = share.watching ? setInterval(shareTick, SHARE_TICK_MS) : 0;
}

function shareStop(drop = true) {
  if (share.watching) {
    try {
      navigator.geolocation.clearWatch(share.watch);
    } catch {}
  }
  share.watching = false;
  for (const ask of share.asks) if (ask.failed) ask.settle(ask.last);
  clearInterval(share.timer);
  clearTimeout(share.slowTimer);
  clearTimeout(share.lostTimer);
  share.timer = 0;
  share.slowTimer = 0;
  share.lostTimer = 0;
  share.fix = null;
  share.slow = false;
  share.denied = 0;
  share.marked = 0;
  share.resume = false;
  if (drop) {
    share.held = [];
    share.sent = null;
    share.failed = false;
    share.lateUntil = 0;
    share.rough = null;
    for (const entry of share.steps) clearTimeout(entry.timer);
    share.steps = [];
  }
  wakeEnd("share");
}

function shareReset() {
  shareStop(true);
  Object.assign(share, { tapped: false, declined: false, blocked: false, busy: false, waiting: "", sentAt: 0, refused: "" });
}

function takeFix(fix) {
  clearTimeout(share.lostTimer);
  share.lostTimer = 0;
  share.fix = fix;
  for (const ask of share.asks) {
    ask.last = fix;
    if (ask.failed) ask.settle(fix);
  }
  share.lastFixAt = fix.got;
  share.slow = false;
  share.denied = 0;
  share.marked = 0;
  shareDue();
  shareShow();
}

function fixFailed(err) {
  if (!share.watching) return;
  const code = err && err.code;
  if (code === 1) {
    shareStop(false);
    share.blocked = true;
    shareSend({ mark: "denied", code: 1 });
  } else if (code === 2) {
    share.denied = 2;
    if (share.marked !== 2 && !share.lostTimer) share.lostTimer = setTimeout(lostMark, LOST_MS);
  } else {
    share.denied = 0;
    share.slow = true;
  }
  shareShow();
}

function lostMark() {
  share.lostTimer = 0;
  if (!share.watching || share.denied !== 2 || share.marked === 2) return;
  share.marked = 2;
  shareSend({ mark: "denied", code: 2 });
}

function watchStart() {
  if (share.watching || !navigator.geolocation) return;
  awake.share = true;
  wakeUp();
  Object.assign(share, { watching: true, startedAt: Date.now(), lastFixAt: 0, fix: null, slow: false, denied: 0, marked: 0, blocked: false, resume: false });
  if (!share.waiting) share.sent = null;
  try {
    share.watch = navigator.geolocation.watchPosition((position) => {
      const fix = fixOf(position);
      if (fix && share.watching) takeFix(fix);
    }, fixFailed, { enableHighAccuracy: true, maximumAge: 5000 });
  } catch {
    share.watching = false;
    return;
  }
  shareTimer();
  clearTimeout(share.slowTimer);
  share.slowTimer = setTimeout(() => {
    if (!share.watching || share.fix) return;
    share.slow = true;
    shareShow();
  }, SLOW_MS);
  shareShow();
}

function shareSync() {
  if (!shareWanted()) {
    if (share.watching || share.resume) shareStop(true);
    return;
  }
  if (share.watching || share.locking || share.resume || share.blocked || share.refused === shareKey(state.ride)) return;
  if (share.tapped || !navigator.wakeLock) return watchStart();
  share.locking = true;
  awake.share = true;
  const asked = wakeUp() || awake.lock;
  Promise.resolve(asked).then((lock) => Boolean(lock), () => false).then((held) => {
    share.locking = false;
    if (!shareWanted() || share.watching) return;
    if (held) {
      share.tapped = true;
      watchStart();
      return;
    }
    wakeEnd("share");
    share.resume = true;
    shareShow();
    shareSend({ mark: "paused" });
  });
}

function shareHide() {
  if (!share.watching) return;
  shareStop(false);
  shareSend({ mark: "paused", keepalive: true });
}

function shareTick() {
  if (!share.watching) return;
  const now = Date.now();
  if (!share.polling && now - (share.lastFixAt || share.startedAt) >= FIX_MS) {
    share.polling = true;
    askFix({ enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }).then((fix) => {
      share.polling = false;
      if (share.watching) takeFix(fix);
    }, (err) => {
      share.polling = false;
      fixFailed(err);
    });
  }
  shareDue(now);
}

function shareDue(now = Date.now()) {
  const fix = share.fix;
  if (!share.watching || share.waiting || share.sending || !fix || fix.acc > MAX_ACC) return;
  const late = fix.got <= share.lateUntil;
  if (share.sent && (share.sent.got === fix.got || !(late || (now - share.sent.at >= SHARE_MS && meters(share.sent, fix) >= MOVE_M) || now - share.sent.at >= STILL_MS))) return;
  if (late && fix.acc > ROUGH_M) {
    if (!share.rough || fix.acc < share.rough.acc) share.rough = fix;
    if (now < share.lateUntil - SHARE_TICK_MS) return;
  }
  if (share.rough && share.rough.got !== fix.got && !(late && fix.acc <= ROUGH_M)) share.held = [...share.held, share.rough].slice(-HELD_MAX);
  Object.assign(share, { lateUntil: 0, rough: null });
  if (!stepAhead(fix)) return shareSend({ point: fix });
  share.held = [...share.held, fix].slice(-HELD_MAX);
  share.sent = { ...fix, at: now };
}

async function shareSend({ point = null, step = "", mark = "", code = 0, keepalive = false, guest = guestId() } = {}) {
  const now = Date.now();
  share.held = share.held.filter((held) => now - held.got < HELD_MS);
  const batch = step ? [point] : [...share.held.filter((held) => !stepAhead(held)), ...(point ? [point] : [])].slice(-HELD_MAX);
  if (!batch.length && !mark) return;
  const body = { guest, points: batch.map((held) => pointOf(held, now)), ...(step && { step }), ...(mark && { mark }), ...(code && { code }) };
  if (!step) share.held = share.held.filter(stepAhead);
  if (point) {
    share.sent = { ...point, at: now };
    shareTimer();
  }
  share.sending = true;
  try {
    await api("ride-location", body, { keepalive });
    share.failed = false;
    if (point) share.sentAt = now;
  } catch (err) {
    const failure = failureOf(err);
    if (!failure.status || failure.status === 429 || failure.status >= 500) {
      share.held = [...share.held, ...batch].sort((a, b) => a.got - b.got).slice(-HELD_MAX);
      share.failed = true;
    } else {
      share.held = [];
      if (failure.status === 401 || failure.status === 403 || SHARE_STOP.includes(failure.code)) {
        share.refused = shareKey(state.ride);
        shareStop(true);
        refresh();
      }
    }
  } finally {
    share.sending = false;
    shareShow();
  }
}

function shareStep(status, ask, guest) {
  if (!ask) return;
  const entry = { status, ask, guest, busy: null, timer: 0, tried: false };
  share.steps.push(entry);
  share.waiting = status;
  ask.asked.then(() => {
    if (!share.steps.includes(entry)) return null;
    share.lateUntil = stepPlaced(ask) ? 0 : ask.until;
    return entry.busy || stepOne(entry);
  }).then(() => {
    if (share.waiting === status) share.waiting = "";
    shareDue();
  });
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function stepsFlush() {
  const end = Date.now() + FLUSH_MS;
  for (const entry of share.steps) entry.ask.settle(entry.ask.last);
  while (share.steps.length) {
    await Promise.race([Promise.all(share.steps.map((entry) => entry.busy || stepOne(entry))), pause(end - Date.now())]);
    if (!share.steps.length || navigator.onLine === false || Date.now() + FLUSH_TRY_MS > end) return;
    await pause(FLUSH_TRY_MS);
  }
}

function stepDrop(entry) {
  clearTimeout(entry.timer);
  share.steps = share.steps.filter((item) => item !== entry);
}

function stepOne(entry) {
  clearTimeout(entry.timer);
  entry.timer = 0;
  entry.busy = stepCall(entry).finally(() => {
    entry.busy = null;
  });
  return entry.busy;
}

async function stepCall(entry) {
  const fix = entry.ask.fix;
  const now = Date.now();
  if (!fix || fix.acc > MAX_ACC || now - fix.got >= HELD_MS) return stepDrop(entry);
  if (!entry.tried) {
    entry.tried = true;
    share.sent = { ...fix, at: now };
    shareTimer();
  }
  try {
    await api("ride-location", { guest: entry.guest, points: [pointOf(fix, now)], step: entry.status });
    stepDrop(entry);
    if (!share.watching) return;
    Object.assign(share, { failed: false, sentAt: now });
    if (!share.sending && share.held.some((held) => !stepAhead(held))) shareSend();
  } catch (err) {
    const failure = failureOf(err);
    if (!share.steps.includes(entry)) return;
    if (failure.status && failure.status !== 429 && failure.status < 500) return stepDrop(entry);
    if (share.watching) share.failed = true;
    entry.timer = setTimeout(() => share.steps.includes(entry) && stepOne(entry), SHARE_TICK_MS);
  } finally {
    shareShow();
  }
}

async function shareTap(kind) {
  const ride = state.ride;
  if (!noticeOf(ride) || share.busy) return;
  share.refused = "";
  if (kind === "again" || kind === "resume") {
    Object.assign(share, { blocked: false, resume: false, tapped: true });
    awake.share = true;
    wakeUp();
    watchStart();
    shareShow();
    return;
  }
  const agree = kind === "agree";
  if (agree && SHARING.includes(ride.status)) {
    share.tapped = true;
    awake.share = true;
    wakeUp();
  }
  if (!agree) {
    share.declined = true;
    shareStop(true);
  }
  share.busy = true;
  shareShow();
  const guest = guestId();
  try {
    const result = await api("ride-notice", { guest, answer: agree ? "agree" : "decline", version: NOTICE_VERSION });
    share.busy = false;
    if (guest !== guestId()) return;
    if (agree) share.declined = false;
    if (state.ride && result && typeof result.notice === "string") state.ride.location = { notice: result.notice, version: result.version };
    if (state.view === "ride" && state.ride) draw();
    if (agree && state.ride && !SHARING.includes(state.ride.status) && navigator.geolocation) askFix({ enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }).catch(() => {});
  } catch (err) {
    share.busy = false;
    if (!share.watching) wakeEnd("share");
    if (closedFailure(err)) return closedNotice(true);
    shareShow();
    if (SHARE_STOP.includes(failureOf(err).code)) return refresh();
    toast(`${message(err)} Dispatch did not get your answer. Error code ${codeOf(err)}.`, "rd-toast--warn");
  }
}

function confirmFinish() {
  if (state.busy) return;
  const yes = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button", "data-autofocus": true }, icon("check"), "Yes, ride completed");
  const no = h("button", { class: "rd-btn rd-btn--quiet rd-btn--block rd-btn--tall", type: "button" }, "Not yet");
  const close = sheet({
    title: "Finish this ride?",
    body: h("p", { class: "rd-muted" }, "Press this only when the rider is out of the car. The steps close, and this link shows only the trip sheet for 48 hours."),
    actions: [yes, no],
  });
  no.addEventListener("click", () => close());
  yes.addEventListener("click", async () => {
    if (state.busy) return;
    const asked = stepFix(LAST_STEP_MS);
    const guest = guestId();
    state.busy = true;
    yes.disabled = true;
    no.disabled = true;
    yes.lastChild.textContent = "Sending";
    state.gen += 1;
    try {
      await stepsFlush();
      const result = await api("ride-status", { guest: guestId(), status: "completed" });
      state.busy = false;
      close();
      shareStop(true);
      shareStep("completed", asked, guest);
      await afterFinish(result && result.at);
    } catch (err) {
      state.busy = false;
      close();
      if (closedFailure(err)) return closedNotice(true);
      toast(`${message(err)} Ride Completed was not sent. Error code ${codeOf(err)}.`, "rd-toast--warn");
    }
  });
}

async function mark(action, button) {
  if (state.busy) return;
  if (action.status === "completed") return confirmFinish();
  const asked = stepFix();
  const guest = guestId();
  if (action.status === "on_the_way" && agreedNow(state.ride)) {
    share.tapped = true;
    awake.share = true;
    wakeUp();
  }
  state.busy = true;
  state.gen += 1;
  const buttons = document.querySelectorAll("[data-status]");
  for (const el of buttons) if (el.dataset.status === action.status) el.setAttribute("aria-busy", "true");
  if (button) button.disabled = true;
  try {
    await stepsFlush();
    const result = await api("ride-status", { guest: guestId(), status: action.status });
    state.seen = Date.now();
    const mine = state.unsent === action.status && result && result.status === action.status;
    state.unsent = "";
    if (result && result.unchanged && CHIP[result.status] && !mine) return passed(result.status);
    state.busy = false;
    const reached = result && STEPS.includes(result.status) ? result.status : action.status;
    if (state.ride) {
      state.ride.status = reached;
      if (!state.timeline.some((entry) => entry.status === reached)) state.timeline.push({ status: reached, at: (result && result.at) || new Date().toISOString() });
    }
    state.hold = Date.now() + HOLD_MS;
    if (navigator.vibrate) navigator.vibrate(12);
    draw();
    toast(`${action.label} sent to dispatch`);
    shareStep(reached, asked, guest);
  } catch (err) {
    state.busy = false;
    if (!share.watching) wakeEnd("share");
    if (closedFailure(err)) return closedNotice(true);
    for (const el of buttons) el.removeAttribute("aria-busy");
    if (button) button.disabled = false;
    state.unsent = action.status;
    toast(`${message(err)} ${action.label} was not sent. Error code ${codeOf(err)}.`, "rd-toast--warn");
  }
}

async function passed(status) {
  try {
    const fresh = await api("ride", { guest: guestId() });
    state.busy = false;
    if (fresh && fresh.state === "finished") return showFinished(fresh);
    if (!fresh || fresh.state !== "live") return closedNotice();
    state.ride = fresh.ride;
    state.timeline = Array.isArray(fresh.timeline) ? fresh.timeline : [];
  } catch (err) {
    state.busy = false;
    if (closedFailure(err)) return closedNotice();
    if (state.ride) state.ride.status = status;
  }
  draw();
  toast(`Dispatch already marked ${CHIP[status]}`);
}

const sheetLeft = () => (state.finished ? toDate(state.finished.ends).getTime() - Date.now() : 0);
const newDay = () => state.drawn !== dayKey(Date.now());

function sheetEnded() {
  if (state.view === "finished") notice("ended");
}

function finishedPage() {
  const f = state.finished;
  const trip = sheetOf(f.ride, f.timeline);
  const name = firstName(f.ride.driver);
  const dispatch = Boolean(trip.completed && trip.completed.by === "dispatch");
  return h("main", { class: "rd-ride rd-finished" },
    h("header", { class: "rd-top" }, brand(), h("span", { class: "rd-chip rd-chip--ref" }, `#${f.ride.ref}`)),
    h("section", { class: "rd-card rd-done", "aria-labelledby": "done-title" },
      h("span", { class: "rd-seal", "aria-hidden": "true" }, icon("check")),
      h("h1", { id: "done-title", tabindex: "-1" }, "Ride completed"),
      h("p", { class: "rd-muted" }, `${dispatch ? "Dispatch marked this ride completed." : `Thank you${name ? `, ${name}` : ""}.`} This link now shows only the trip sheet.`),
      trip.completed ? h("p", { class: "rd-done__ref" }, `Dropped off ${actual(trip.completed)}`) : null,
      h("div", { class: "rd-done__sheet" },
        h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button", "data-trip": "" }, icon("doc"), "Show trip sheet"),
        h("p", { class: "rd-small rd-muted" }, "For the police or TLC. It stays here until ", nowrap(midDay(f.ends)), " at ", nowrap(time(f.ends)), "."), openLine(f.ride))),
    h("section", { class: "rd-card rd-ts-card", "aria-label": "Trip sheet" }, tripBody(trip, true)));
}

function showFinished(result, focus = true) {
  const again = state.view === "finished";
  stopTimers();
  if (!again) closeSheet();
  clearTimeout(state.endTimer);
  state.ride = null;
  state.timeline = [];
  state.finished = { ride: result.ride, timeline: Array.isArray(result.timeline) ? result.timeline : [], ends: result.sheet_ends_at };
  if (!(sheetLeft() > 0)) {
    state.view = "finished";
    return sheetEnded();
  }
  const shown = again && app.firstElementChild && app.firstElementChild.matches(".rd-finished") ? app.firstElementChild : null;
  state.drawn = dayKey(Date.now());
  if (shown) morph(shown, finishedPage());
  else {
    show("finished", finishedPage());
    if (focus) app.querySelector("h1").focus();
  }
  state.endTimer = setTimeout(sheetEnded, Math.min(sheetLeft(), 2147483000));
  state.poll = setInterval(() => {
    if (document.visibilityState === "visible") recheck();
  }, REFRESH_MS);
  keepSheet(sheetOf(state.finished.ride, state.finished.timeline), state.finished.ends);
  armLock();
}

function savedPage(copy, why) {
  const trip = { ...copy.sheet, saved: copy.saved };
  return h("main", { class: "rd-ride rd-saved" },
    h("header", { class: "rd-top" }, brand(), h("span", { class: "rd-chip rd-chip--ref" }, `#${trip.ref}`)),
    h("section", { class: "rd-card rd-done", "aria-labelledby": "saved-title" },
      h("span", { class: "rd-badge", "aria-hidden": "true" }, icon("doc")),
      h("h1", { id: "saved-title", tabindex: "-1" }, SAVED_TITLES[why]),
      h("p", { class: "rd-muted" }, `Saved ${waybillTime(copy.saved)}`)),
    h("section", { class: "rd-card rd-ts-card", "aria-label": "Trip sheet" }, tripBody(trip, true)));
}

function showSaved(copy, why = "signal") {
  const guest = guestId();
  const again = state.view === "saved" && state.saved === guest;
  stopTimers();
  if (!again) closeSheet();
  clearTimeout(state.endTimer);
  state.ride = null;
  state.timeline = [];
  state.saved = guest;
  const shown = again && app.firstElementChild && app.firstElementChild.matches(".rd-saved") ? app.firstElementChild : null;
  if (shown) morph(shown, savedPage(copy, why));
  else {
    show("saved", savedPage(copy, why));
    app.querySelector("h1").focus();
  }
  state.endTimer = setTimeout(savedEnded, Math.min(Math.max(toDate(copy.until).getTime() - Date.now(), 0), 2147483000));
  state.poll = setInterval(() => {
    if (document.visibilityState === "visible") retrySaved();
  }, REFRESH_MS);
}

function savedEnded() {
  if (state.view !== "saved") return;
  forgetSheet(state.saved);
  start();
}

async function retrySaved() {
  if (state.view !== "saved" || state.refreshing) return;
  state.refreshing = true;
  try {
    await start();
  } finally {
    state.refreshing = false;
  }
}

async function afterFinish(at) {
  const ride = state.ride;
  const done = at || new Date().toISOString();
  const local = ride ? {
    ride: { ...ride, status: "completed" },
    timeline: [...state.timeline.filter((entry) => entry.status !== "completed"), { status: "completed", at: done, by: "driver" }],
    sheet_ends_at: new Date(toDate(done).getTime() + SHEET_MS).toISOString(),
  } : null;
  try {
    const result = await api("ride", { guest: guestId() });
    if (result && result.state === "finished") return showFinished(result);
  } catch {}
  if (local) return showFinished(local);
  return closedNotice();
}

async function recheck() {
  if (state.view !== "finished" || state.refreshing) return;
  if (!(sheetLeft() > 0)) return sheetEnded();
  state.refreshing = true;
  const guest = guestId();
  try {
    const result = await api("ride", { guest });
    if (guest !== guestId() || state.view !== "finished") return;
    if (result && result.state === "live") return start();
    if (!result || result.state !== "finished") return closedNotice();
    const same = JSON.stringify([result.ride, result.timeline, result.sheet_ends_at]) === JSON.stringify([state.finished.ride, state.finished.timeline, state.finished.ends]);
    const was = openUntil(state.finished.ride);
    if ((!same || newDay()) && !sheetClose && !viewShut) {
      showFinished(result, false);
      const now = openUntil(state.finished.ride);
      if (now !== was) toast(now ? unlockText(now) : LOCKED_TEXT);
    } else if (!same) {
      pdfOff(result.ride);
      unlockSync(result.ride);
    }
  } catch (err) {
    if (closedFailure(err)) await closedNotice();
  } finally {
    state.refreshing = false;
  }
}

function statusTime(status) {
  const entry = state.timeline.find((item) => item.status === status);
  return entry ? time(entry.at) : "";
}

function directions(ride) {
  const stops = [ride.stop1, ride.stop2].filter(Boolean);
  const onboard = STEPS.indexOf(ride.status) >= STEPS.indexOf("onboard");
  const params = new URLSearchParams({ api: "1", travelmode: "driving" });
  if (onboard && ride.to) {
    params.set("destination", ride.to);
    if (stops.length) params.set("waypoints", stops.join("|"));
    return { href: `https://www.google.com/maps/dir/?${params}`, label: "Directions to drop-off" };
  }
  if (onboard) return { href: `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: ride.from || "" })}`, label: "Open in Maps" };
  params.set("destination", ride.from || "");
  return { href: `https://www.google.com/maps/dir/?${params}`, label: "Directions to pickup" };
}

function progress(ride) {
  const reached = STEPS.indexOf(ride.status);
  return h("ol", { class: "rd-progress", "aria-hidden": "true" }, ACTIONS.map((action, i) => h("li", { class: i + 1 <= reached ? "is-done" : i + 1 === reached + 1 ? "is-next" : "" })));
}

function hero(ride) {
  const label = ride.leg === 2 ? "Return pickup" : ride.service === "hourly" ? "Start" : "Pickup";
  const live = LIVE.includes(ride.status);
  const hours = ride.service === "hourly" && ride.hours ? `${ride.hours} hours` : "";
  const car = ride.vehicle ? h("span", { "data-car": "" }, ride.vehicle, changedTag(ride, "car")) : null;
  const rel = ride.status === "assigned" ? relative(ride.starts_at) : "";
  const [clock, meridiem = ""] = time(ride.starts_at).split(/\s+/);
  return h("section", { class: "rd-hero", "aria-label": "Pickup time" },
    h("div", { class: "rd-hero__top" },
      h("span", { class: "rd-eyebrow rd-eyebrow--gold" }, label),
      h("span", { class: `rd-chip rd-chip--${ride.status}${live ? " rd-chip--live" : ""}` }, CHIP[ride.status] || ride.status)),
    h("p", { class: "rd-hero__day" }, dayLabel(ride.starts_at), changedTag(ride, "time")),
    h("h1", { class: "rd-hero__time" }, clock, h("small", {}, ` ${meridiem}`)),
    h("p", { class: "rd-hero__sub" }, car && hours ? h("span", {}, car, ", ", hours) : car || hours, rel ? h("span", { class: "rd-hero__rel", "data-rel": "" }, rel) : null),
    progress(ride));
}

function terminalLine(ride, end) {
  const text = terminalText(ride.terminals, end);
  return text ? h("b", { class: `rd-route__term${ride.terminals[end].terminal ? "" : " is-unset"}` }, text) : null;
}

function routeCard(ride) {
  const go = directions(ride);
  const stops = [ride.stop1, ride.stop2].filter(Boolean);
  return h("section", { class: "rd-card", "aria-labelledby": "route-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "route-title" }, "Route")),
    h("ol", { class: "rd-route" },
      h("li", { class: "rd-route__start" }, h("small", {}, "Pickup", changedTag(ride, "pickup")), h("span", {}, place(ride.from)), terminalLine(ride, "from")),
      stops.map((stop, i) => h("li", { class: "rd-route__stop" }, h("small", {}, `Stop ${i + 1}`, changedTag(ride, "stops")), h("span", {}, place(stop)))),
      ride.to ? h("li", { class: "rd-route__end" }, h("small", {}, "Drop-off", changedTag(ride, "dropoff")), h("span", {}, place(ride.to)), terminalLine(ride, "to")) : null),
    h("a", { class: "rd-btn rd-btn--ghost rd-btn--block", href: go.href, target: "_blank", rel: "noopener noreferrer", "data-directions": "" }, icon("nav"), go.label));
}

const openLine = (ride) => (openUntil(ride) ? h("p", { class: "rd-trip__open", "data-unlocked": "" }, "Complete trip sheet unlocked until ", nowrap(time(openUntil(ride))), ".") : null);

function tripCard(ride) {
  const tlc = ride.tlc ? `TLC ${ride.tlc}` : "";
  const ids = ride.plate ? [tlc, `plate ${ride.plate}`].filter(Boolean).join(", ") : [tlc ? `${tlc}.` : "", "No plate saved. Call dispatch."].filter(Boolean).join(" ");
  return h("section", { class: "rd-card rd-trip", "aria-labelledby": "sheet-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "sheet-title" }, "Trip sheet")),
    h("div", { class: "rd-trip__who" }, h("b", {}, ride.driver), h("span", { class: ride.plate ? "" : "rd-trip__warn" }, ids)),
    h("button", { class: "rd-btn rd-btn--ghost rd-btn--block rd-btn--tall", type: "button", "data-trip": "" }, icon("doc"), "Show trip sheet"),
    openLine(ride));
}

function messageCard(ride) {
  const text = typeof ride.passenger_message === "string" ? ride.passenger_message : "";
  if (!text || !MESSAGE_STEPS.includes(ride.status)) return null;
  const phone = ride.passenger_phone || ride.rider_phone;
  if (!phone) return null;
  const name = (ride.passenger_phone ? ride.passenger || ride.rider : ride.rider || ride.passenger) || "the passenger";
  return h("section", { class: "rd-card rd-msg", "aria-labelledby": "msg-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "msg-title" }, "Message passenger")),
    h("p", { class: "rd-msg__to" }, `To ${name}, `, h("span", { class: "rd-person__phone" }, phoneText(phone))),
    h("div", { class: "rd-contact" },
      h("a", { class: "rd-btn rd-btn--ghost rd-btn--tall", href: smsHref(phone, text), "aria-label": `Text the message to ${name}`, "data-message": "text" }, icon("chat"), "Text"),
      h("a", { class: "rd-btn rd-btn--ghost rd-btn--tall rd-wa", href: waHref(phone, text), target: "_blank", rel: "noopener noreferrer", "aria-label": `WhatsApp the message to ${name}`, "data-message": "whatsapp" }, icon("whatsapp", "rd-icon--fill"), "WhatsApp")));
}

function riderCard(ride) {
  const rider = ride.passenger || ride.rider || "Rider";
  const phone = ride.passenger_phone || ride.rider_phone;
  const booker = ride.passenger && ride.rider && ride.passenger !== ride.rider ? ride.rider : "";
  const onlyBooker = Boolean(booker && phone && !ride.passenger_phone);
  const contact = onlyBooker ? booker : rider;
  const bookerPhone = booker && ride.rider_phone && ride.rider_phone !== phone ? ride.rider_phone : "";
  const sign = ride.sign_name || ride.passenger || ride.rider || "";
  const wa = digits(phone);
  return h("section", { class: "rd-card", "aria-labelledby": "rider-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "rider-title" }, "Rider")),
    h("div", { class: "rd-person" },
      h("span", { class: "rd-avatar", "aria-hidden": "true" }, initials(rider)),
      h("div", {}, h("b", {}, rider, changedTag(ride, "passenger")), phone ? h("span", {}, onlyBooker ? [`Booked by ${booker}, `, h("span", { class: "rd-person__phone" }, phoneText(phone))] : phoneText(phone)) : h("span", {}, "No phone on the booking"))),
    phone ? h("div", { class: "rd-contact" },
      h("a", { class: "rd-btn rd-btn--ghost rd-btn--tall", href: `tel:${phone}`, "aria-label": `Call ${contact}` }, icon("phone"), "Call"),
      h("a", { class: "rd-btn rd-btn--ghost rd-btn--tall rd-wa", href: `https://wa.me/${wa}`, target: "_blank", rel: "noopener noreferrer", "aria-label": `WhatsApp ${contact}` }, icon("whatsapp", "rd-icon--fill"), "WhatsApp")) : null,
    booker && !onlyBooker ? h("p", { class: "rd-small rd-muted rd-booker" }, `Booked by ${booker}`, bookerPhone ? [", ", h("a", { class: "rd-link", href: `tel:${bookerPhone}` }, phoneText(bookerPhone))] : null) : null,
    sign ? h("div", { class: "rd-greet" },
      h("div", {}, h("small", {}, ride.meet_greet ? "Meet and greet sign" : "Name sign", changedTag(ride, "sign")), h("b", {}, sign)),
      h("button", { class: "rd-btn rd-btn--sm", type: "button", "data-sign": sign }, icon("sign"), "Show sign")) : null);
}

function detailsCard(ride) {
  const facts = [
    ["Flight", ride.flight, "flight"],
    ["Passengers", ride.passengers, "passengers"],
    ["Bags", ride.bags, "bags"],
    ["Child seats", ride.child_seats, "seats"],
    ["Pets", ride.dogs, "pets"],
    ["Booked time", ride.service === "hourly" && ride.hours ? `${ride.hours} hours` : "", "time"],
  ].filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== 0);
  if (!facts.length && !ride.notes) return null;
  const flight = ride.flight ? String(ride.flight).replace(/\s+/g, "").toUpperCase() : "";
  return h("section", { class: "rd-card", "aria-labelledby": "trip-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "trip-title" }, "Trip details"),
      flight ? h("a", { class: "rd-link rd-small", href: flightLink(flight), target: "_blank", rel: "noopener noreferrer" }, "Track flight") : null),
    facts.length ? h("dl", { class: "rd-facts" }, facts.map(([label, value, part]) => h("div", {}, h("dt", {}, label, changedTag(ride, part)), h("dd", {}, String(value))))) : null,
    ride.notes ? h("p", { class: "rd-note" }, h("b", {}, "Notes. "), changedTag(ride, "notes"), ride.notes) : null);
}

function goButtons(ride) {
  const reached = STEPS.indexOf(ride.status);
  return h("section", { class: "rd-update", "aria-labelledby": "update-title" },
    h("h2", { id: "update-title", class: "rd-update__title" }, "Update dispatch"),
    h("div", { class: "rd-go", role: "group", "aria-label": "Ride status buttons" }, ACTIONS.map((action, i) => {
      const index = i + 1;
      const done = index <= reached;
      const next = index === reached + 1;
      const later = !done && !next && action.status !== "completed";
      const at = done ? statusTime(action.status) : "";
      const note = done ? (at ? `Done at ${at}` : "Done") : later ? `After ${ACTIONS[i - 1].label}` : action.hint;
      const cls = ["rd-go__btn", done ? "is-done" : "", next ? "is-next" : "", later ? "is-later" : "", action.status === "completed" ? "is-final" : ""].filter(Boolean).join(" ");
      return h("button", { class: cls, type: "button", disabled: done || later, "data-status": action.status, "aria-current": next ? "step" : null },
        h("span", { class: "rd-go__n", "aria-hidden": "true" }, done ? icon("check") : String(index)),
        h("span", { class: "rd-go__text" }, h("span", { class: "rd-go__label" }, action.label), h("small", {}, note)),
        next ? h("span", { class: "rd-go__tag", "aria-hidden": "true" }, "Next") : null);
    })));
}

function nextBar(ride) {
  const reached = STEPS.indexOf(ride.status);
  const action = ACTIONS[reached];
  if (!action) return null;
  const phone = ride.passenger_phone || ride.rider_phone;
  const button = h("button", { class: `rd-btn rd-btn--tall rd-bar__go${action.status === "completed" ? " rd-btn--dark" : ""}`, type: "button", "data-status": action.status }, action.label);
  return h("div", { class: "rd-bar", role: "region", "aria-label": "Next step" },
    h("div", { class: "rd-bar__inner" },
      phone ? h("a", { class: "rd-bar__call", href: `tel:${phone}`, "aria-label": "Call the rider" }, icon("phone")) : null,
      button));
}

function draw() {
  const ride = state.ride;
  if (!ride) return;
  state.drawn = dayKey(Date.now());
  const scroll = window.scrollY;
  const focusStatus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.status : "";
  const bar = nextBar(ride);
  const page = h("main", { class: `rd-ride${bar ? " rd-ride--bar" : ""}` },
    h("header", { class: "rd-top" }, brand(), h("span", { class: "rd-chip rd-chip--ref" }, `#${ride.ref}`)),
    changedBanner(ride),
    hero(ride),
    remindLine(ride),
    shareCard(ride),
    tripCard(ride),
    messageCard(ride),
    routeCard(ride),
    riderCard(ride),
    detailsCard(ride),
    goButtons(ride),
    h("footer", { class: "rd-foot" },
      h("p", {}, icon("shield"), h("span", {}, `After Ride Completed this link shows only the trip sheet, for 48 hours. If the ride is not completed, it closes ${midDay(ride.ends_at)} at ${time(ride.ends_at)}.${toDate(ride.ends_at).getTime() - Date.now() > LINK_DAYS * DAY_MS ? " It also stops if you do not open it for 7 days." : ""}`)),
      DISPATCH_PHONE ? h("p", {}, icon("phone"), h("span", {}, "Dispatch ", dispatchLink())) : null));
  const shown = state.view === "ride" && app.firstElementChild && app.firstElementChild.matches(".rd-ride") ? app.firstElementChild : null;
  const old = document.querySelector(".rd-bar");
  if (shown) {
    morph(shown, page);
    if (old && bar) morph(old, bar);
    else if (old) old.remove();
    else if (bar) document.body.append(bar);
    watchLive();
  } else {
    show("ride", page);
    if (bar) document.body.append(bar);
  }
  document.body.classList.toggle("rd-has-bar", Boolean(bar));
  window.scrollTo(0, scroll);
  keepSheet(sheetOf(ride, state.timeline), liveEnd(ride));
  const wait = state.hold - Date.now();
  const held = wait > 0 ? [...document.querySelectorAll(".rd-bar__go, .rd-go .is-next")] : [];
  for (const el of held) el.disabled = true;
  const next = document.querySelector(".rd-go .is-next");
  const title = document.querySelector(".rd-update__title");
  if (focusStatus) {
    const target = document.querySelector(`.rd-go [data-status="${focusStatus}"]`);
    const el = [target, next].find((item) => item && !item.disabled) || title;
    if (el) {
      if (!el.matches("button")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    }
  }
  if (held.length) setTimeout(() => {
    for (const el of held) el.disabled = false;
    if (next && next.isConnected && document.activeElement === title) next.focus({ preventScroll: true });
  }, wait);
  armLock();
  shareSync();
}

function tick() {
  if (state.view === "ride" && state.ride && !sheetClose && newDay()) return draw();
  const el = document.querySelector("[data-rel]");
  if (el && state.ride) el.textContent = relative(state.ride.starts_at);
}

async function refresh() {
  if (state.refreshing || state.busy || state.view !== "ride" || (sheetClose && !viewShut)) return;
  state.refreshing = true;
  const gen = state.gen;
  try {
    const guest = guestId();
    const result = await api("ride", guest ? { guest } : {});
    if (gen !== state.gen) return;
    if (result && result.state === "finished") return showFinished(result);
    if (!result || result.state !== "live") return closedNotice();
    state.seen = Date.now();
    if (viewShut) {
      pdfOff(result.ride);
      return unlockSync(result.ride);
    }
    const before = JSON.stringify([state.ride, state.timeline]);
    const was = state.ride ? state.ride.status : "";
    const wasChanged = changedOf(state.ride);
    const wasOpen = openUntil(state.ride);
    state.ride = result.ride;
    state.timeline = Array.isArray(result.timeline) ? result.timeline : [];
    if ((JSON.stringify([state.ride, state.timeline]) !== before || newDay()) && state.view === "ride") {
      draw();
      const nowChanged = changedOf(state.ride);
      const nowOpen = openUntil(state.ride);
      if (nowChanged && (!wasChanged || wasChanged.at !== nowChanged.at)) toast("Dispatch changed this ride");
      else if (nowOpen !== wasOpen) toast(nowOpen ? unlockText(nowOpen) : LOCKED_TEXT);
      if (was && was !== state.ride.status && CHIP[state.ride.status]) announce(`Dispatch marked ${CHIP[state.ride.status]}`);
    }
  } catch (err) {
    if (closedFailure(err)) await closedNotice();
    else if (err.code === "drivers-off") notice("off");
  } finally {
    state.refreshing = false;
  }
}

function startTimers() {
  stopTimers();
  state.poll = setInterval(() => {
    if (document.visibilityState === "visible") refresh();
  }, REFRESH_MS);
  state.tick = setInterval(tick, TICK_MS);
}

async function start() {
  const guest = guestId();
  if (!guest) return notice("incomplete");
  try {
    const result = await api("ride", { guest });
    if (result && (result.state === "finished" || result.state === "live")) {
      keepFiles();
      state.signed = "";
    }
    if (result && result.state === "finished") return showFinished(result);
    if (!result || result.state !== "live") return closedNotice();
    state.seen = Date.now();
    state.ride = result.ride;
    state.timeline = Array.isArray(result.timeline) ? result.timeline : [];
    draw();
    startTimers();
  } catch (err) {
    if (guest !== guestId()) return;
    if (err.code === "drivers-off") return notice("off");
    if (closedFailure(err)) return state.signed === guest && err.status === 401 ? lostSignin(guest) : codeView();
    const failure = failureOf(err);
    const signal = SAVED_ON.includes(failure.code);
    const copy = signal || failure.status >= 500 || state.view === "saved" ? savedSheet(guest) : null;
    if (copy) return showSaved(copy, signal ? "signal" : "server");
    failed(err);
  }
}

document.addEventListener("click", (event) => {
  if (awake.share && !awake.lock) wakeUp();
  const target = event.target.closest ? event.target.closest("[data-status], [data-sign], [data-trip], [data-ok], [data-pdf], [data-share]") : null;
  if (!target || target.disabled) return;
  if (target.hasAttribute("data-pdf")) return savePdf(target);
  if (target.hasAttribute("data-ok")) {
    state.okAt = target.dataset.ok;
    draw();
    const title = document.querySelector(".rd-hero__time");
    if (title) {
      title.setAttribute("tabindex", "-1");
      title.focus({ preventScroll: true });
    }
    return;
  }
  if (target.hasAttribute("data-trip")) {
    if (state.view === "ride" && state.ride) return showTrip(sheetOf(state.ride, state.timeline), target);
    if (state.view === "finished" && state.finished) return showTrip(sheetOf(state.finished.ride, state.finished.timeline), target);
    return;
  }
  if (state.view !== "ride") return;
  if (target.hasAttribute("data-share")) return shareTap(target.dataset.share);
  if (target.hasAttribute("data-sign")) return showSign(target.dataset.sign, target);
  const action = ACTIONS.find((item) => item.status === target.dataset.status);
  if (action) mark(action, target);
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return shareHide();
  if (state.view === "finished" && !(sheetLeft() > 0)) sheetEnded();
  wakeUp();
  refresh();
  recheck();
  codeCheck();
  retrySaved();
  shareSync();
});
const crashed = () => {
  if (!state.view) failed(new Failure("page", 0));
};
window.addEventListener("error", crashed);
window.addEventListener("unhandledrejection", crashed);
window.addEventListener("online", () => (state.view === "error" ? start() : state.view === "saved" ? retrySaved() : refresh()));
window.addEventListener("hashchange", () => {
  clearTimeout(state.lockTimer);
  state.lockTimer = 0;
  state.stale = false;
  state.ride = null;
  shareReset();
  closeSheet();
  forgetFinished();
  start();
});

pruneSheets();
start();
})();
