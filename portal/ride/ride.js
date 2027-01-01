(() => {
"use strict";

const TZ = "America/New_York";
const SVG = "http://www.w3.org/2000/svg";
const APP_NAME = "Dispatch & Booking";
const GUEST = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/;
const STEPS = ["assigned", "on_the_way", "arrived", "onboard", "completed"];
const LIVE = ["on_the_way", "arrived", "onboard"];
const ACTIONS = [
  { status: "on_the_way", label: "On the Way", hint: "Tap this 1 hour before pickup. If you do not, dispatch calls you." },
  { status: "arrived", label: "On location", hint: "Tap this when you are at the pickup." },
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
const AGAIN_MS = 15000;
const SPAN_MIN_MS = 300000;
const LINK_DAYS = 6;
const DAY_MS = 86400000;
const TRIP_KEY = "rd-trip:";
const SAVED_ON = ["network", "offline", "timeout"];
const WARN_MS = 7000;
const UNSENT_LOST = "Not sent. Tap again when you have signal.";
const UNSENT = "Not sent. Tap again.";
const SAVED_TITLES = { signal: "Saved copy, no signal", server: "Saved copy, dispatch did not answer" };
const NOTICE_VERSION = 5;
const NOTICE_ENOUGH = 4;
const PERM_MS = 5000;
const PERM_AGE_MS = 3600000;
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
const CHECK_MS = 8000;
const CHECK_TRY_MS = 250;
const CHECK_OLD_MS = 15000;
const CHECK_ACC = 100;
const TOLD_MS = 5000;
const FAR_MS = 300000;
const FAR_M = 200;
const FLUSH_MS = 8000;
const FLUSH_TRY_MS = 2000;
const ROUGH_M = 1000;
const MAX_ACC = 10000;
const GAP_MS = 180000;
const TRACK_OLD_MS = 180000;
const TRACK_POLL_MS = 5000;
const TRACK_WAIT_MS = 120000;
const TRACK_HELP_MS = 60000;
const TRACK_FIRST_MS = 90000;
const TRACK_EARLY_MS = 10800000;
const TRACK_APP = "org.traccar.client";
const SHARING = ["on_the_way", "arrived", "onboard"];
const SHARE_STOP = ["not-sharing", "no-notice", "gps-off", "rider-off"];
const REMIND_TEXT = "Before you drive, share your WhatsApp live location with dispatch for this ride.";
const REMIND_BOTH = "Before you drive, also share your WhatsApp live location. It keeps working when you use Google Maps. Stop it when the ride is completed.";
const RIDER_OFF_TEXT = "The rider turned off location tracking. Do not share your live location for this ride.";
const STATEMENT_TITLE = "Your location is shared on this ride";
const STATEMENT = [
  ["When.", "From On the Way until Ride Completed, or until this link closes. This page shares it while it is open on your screen. The tracker app shares it also when you use another app or lock the phone. If dispatch marks On the Way for you, sharing starts then. If you forget Ride Completed, the app's places stop counting soon after the drop-off, at the latest 3 hours after Passenger Onboard, 6 on a long trip, or 2 hours after the booked hours. If you forget Passenger Onboard too, they stop 3 hours after the pickup time or the last step, whichever is later, plus any booked hours."],
  ["The tracker app.", "It is required, unless dispatch turns this rule off or lets a ride go without it. You set it up once, and again when this page asks you to. You start it before On the Way. On the Way opens when the app sends. Until then dispatch only sees that it works, and no place is stored. Another company makes the app. After you connect it, it sends your location only to dispatch. It sends its maker usage and error reports."],
  ["Who sees it.", "Dispatch sees the car and may open it in Google Maps. The rider, and anyone with their link, sees your first name, your car with its plate and the car's last location, never within half a mile of where you tap On the Way."],
  ["What it is for.", "To follow the ride and answer questions about it, to check that the car is at the pickup, and to check the ride time against the booked hours and the hours you report."],
  ["What is kept.", "90 days: the route, and when location was off or this page was closed. 7 years: your tap times, also when On location did not count or you tapped I am at the pickup, how far the car was from the pickup or the drop-off then, when it was first seen at the pickup, the places of On location, Passenger Onboard and Ride Completed, that you read this, and when the tracker app was set up, turned off or used for another company, with the kind of phone. The time the app last sent is kept until 90 days after it is turned off. Outside a ride no place is stored."],
  ["What you do.", "Allow location when your phone asks. Without it the steps are locked, unless the tracker app sends the location of this ride. This page has no button to stop it. The tracker app sends until you tap Stop the tracker, and you can stop it at any time. Dispatch sees when location is off, this page is closed or the app stopped."],
];
const SHARE_LINES = {
  ask: "Your phone asks for your location. Tap Allow.",
  iphone: "Your phone asks for your location. Tap Allow While Using App if you see it, then Allow. Do not pick Allow Once.",
  android: "Your phone asks for your location. Tap Allow while visiting the site.",
  off: "Location is off for this page, so the steps are locked.",
  none: "This browser cannot share location, so the steps are locked. Ask dispatch for a new link and open it in Safari or Chrome.",
  unsent: "Your tap did not reach dispatch yet, so the steps are locked. It sends by itself.",
  assigned: "Location is on. Sharing starts when you tap On the Way.",
  finding: "Finding your location.",
  slow: "Still finding your location. If this stays, open the link in Safari or Chrome, not inside another app.",
  failed: "No signal. Your location is sent when the signal is back.",
  rough: "Your phone shares only an approximate location. Turn on precise location for your browser.",
  lost: "Your phone cannot find its location. It keeps trying.",
};
const KEEP_OPEN = "Keep this page open until Ride Completed, with the phone in a mount and on a charger. If you use another app, come back when the car is stopped.";
const KEEP_AWAKE = "Tap this page once when the car is stopped, so the screen stays on.";
const KEEP_PLUGGED = "Your phone does not keep the screen on. Plug it in, and turn off Low Power Mode or battery saver.";
const SPLIT = "To see Google Maps and this page at the same time, open recent apps while parked, tap the icon above this page and choose Split screen. Then choose Google Maps.";
const CAR_STOPPED = "Do this only when the car is stopped. Dispatch can mark your steps.";
const CHAT = "message dispatch in the chat where you got this link.";
const AGENT = navigator.userAgent;
const ANDROID = /android/i.test(AGENT);
const IOS = /iphone|ipad|ipod/i.test(AGENT);
const OLD_IOS = IOS && Number((/ OS (\d+)_/.exec(AGENT) || [])[1]) < 18;
const APP_BROWSER = /fxios|edgios|opios|gsa\/|ddg\/|fban|fbav|instagram|whatsapp|; wv\)/i.test(AGENT) || (IOS && !/safari\//i.test(AGENT));
const HOW_ON = {
  safari: `open Settings, Privacy & Security, Location Services. Turn it on, tap Safari or Safari Websites and choose While Using the App. Then open Settings, ${OLD_IOS ? "" : "Apps, "}Safari, Location and choose Allow.`,
  chrome: `open Settings, ${OLD_IOS ? "" : "Apps, "}Chrome, Location and choose While Using the App.`,
  android: "turn on Location in the phone's settings. In Chrome, tap the three dots, then Site controls, Location, and allow it.",
};

document.documentElement.classList.add("rd-js");
const TRACK_PHONE = ANDROID ? "android" : IOS || (/macintosh/i.test(AGENT) && navigator.maxTouchPoints > 1) ? "iphone" : "";
const STORE = ANDROID ? { name: "Google Play", href: `https://play.google.com/store/apps/details?id=${TRACK_APP}` } : { name: "the App Store", href: "https://apps.apple.com/app/id843156974" };
const appLink = (action) => (ANDROID ? `intent://action/${action}#Intent;scheme=${TRACK_APP};package=${TRACK_APP};S.browser_fallback_url=${encodeURIComponent(STORE.href)};end` : `${TRACK_APP}://action/${action}`);
const TRACK_START = appLink("start");
const TRACK_STOP = appLink("stop");
const TRACK = {
  must: "This ride needs the tracker app. On the Way stays locked until the app sends. It is free and keeps your location on when you use Google Maps or lock the phone. The setup takes about 5 minutes, while parked.",
  lead: "Your location stops when you open Google Maps or lock the phone. A free app keeps it going. The setup takes about 5 minutes, while parked.",
  other: "Do you already use Traccar Client for another company? Then do not connect it here. It works for one company at a time.",
  otherMust: "Tell dispatch. They can let this ride go without it.",
  elsewhere: "You use Traccar Client for another company. On the Way stays locked until dispatch lets this ride go without it.",
  free: "Dispatch let this ride go without the tracker app.",
  browser: "The tracker app cannot be set up from this browser. Ask dispatch for a new link and open it in Safari or Chrome.",
  desk: "Set up the tracker app on the phone you drive with. Ask dispatch for a new link and open it there.",
  start: "Start the tracker app now. On the Way opens when it sends.",
  startLater: "You have the tracker app. Start it before you leave. On the Way opens when it sends.",
  startHand: "Open Traccar Client on your phone and turn on Continuous tracking. On the Way opens when it sends.",
  laterBoth: "You have the tracker app. Start it before you leave, and turn on location for this page.",
  both: "Start the tracker app too. On the Way needs both.",
  works: "The tracker app works. Tap On the Way when you leave.",
  worksBoth: "The tracker app works. Turn on location for this page too, then tap On the Way.",
  worksOnly: "The tracker app works.",
  busy: "The tracker app works. Leave it on for the ride you drive now.",
  opens: "Or start the tracker app. It opens the steps too.",
  drive: "Start the tracker app now, before you drive. Without it your location stops when you use Google Maps.",
  waiting: "Waiting for the app.",
  nothing: "Nothing from the tracker app yet.",
  first: "The tracker app works. Waiting for the first location.",
  blind: "The app sends, but no location of this ride came. Is location on for Traccar Client?",
  stopped: "The tracker app stopped. When the car is stopped, open Traccar Client and turn Continuous tracking off, then on.",
  on: "The tracker app is on. Dispatch gets your location also when you use Google Maps or lock the phone. Come back here for each step.",
  riderOff: "The rider turned off location for this ride. Stop the tracker.",
  unused: "The tracker app is not used now. Stop it.",
  over: "The ride is over, so no new place is stored. Stop the tracker. Leave it on only if your next ride starts now.",
  left: "Stop the tracker, unless you drive another ride now.",
  open: "This ride is still open, and no new location counts. Is it over? Tap your last steps.",
  look: "Look in Traccar Client. Continuous tracking must be off.",
  again: "Did you install the app again? Connect it first.",
  reconnect: "Your tracker app must be connected again. Tap Connect the app, then OK in the app.",
  reconnectMust: "On the Way stays locked until it sends.",
  d1: "Do not turn on tracking until it starts with d1.",
  done: "It works. The tracker app is set up.",
};
const TRACK_STEPS = {
  iphone: {
    connect: "Tap the button. Allow notifications. If the app asks you to rate it, tap No thanks or Not Now first. Then tap OK on Apply new configuration. Come back here.",
    start: "Tap the button. When your iPhone asks for location, leave Precise on and tap Allow While Using App. Do not pick Allow Once. Then come back here.",
    help: "Settings, Apps, Traccar Client, Location. Pick While Using the App and turn on Precise Location. On iOS 17 or older the app is in the list of Settings itself.",
  },
  android: {
    connect: "Tap the button. Tap Allow for notifications. Without it the tracker stops when you open Google Maps. If the app asks you to rate it, tap No thanks or Not Now first. Then tap OK on Apply new configuration. Come back here.",
    start: "Tap the button. Allow location while using the app, precise, and activity. On the next screen pick Allow all the time and go back. When a list of apps shows, find Traccar Client and turn off battery limits for it. Then come back here.",
    help: "Do you see the Location tracking notification at the top? If not, open Settings, Apps, Traccar Client. Allow Notifications, Location all the time and precise, and set the battery to Unrestricted.",
  },
};
const TRACK_ONLY = "Tap OK on Apply new configuration only right after you tapped Connect here. At any other time tap Cancel and tell dispatch.";
const app = document.getElementById("app");
const say = document.getElementById("say");
const fmt = {
  time: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
  day: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }),
  key: new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }),
  stamp: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "2-digit", day: "2-digit", year: "2-digit", hour: "numeric", minute: "2-digit", timeZoneName: "short" }),
  short: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" }),
};

const state = { ride: null, timeline: [], told: {}, far: null, said: false, view: "", busy: false, refreshing: false, poll: 0, tick: 0, toastTimer: 0, hold: 0, gen: 0, finished: null, endTimer: 0, seen: 0, okAt: "", unsent: "", lost: false, kept: null, dispatch: null, signed: "", saved: "", drawn: "", lockTimer: 0, stale: false };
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

const contactOf = ({ dispatch }) => (dispatch && digits(dispatch.phone) ? { phone: String(dispatch.phone), name: String(dispatch.name || "") } : null);
const reachBy = () => (state.dispatch ? "call or message dispatch on WhatsApp." : CHAT);
const reach = () => `${reachBy()[0].toUpperCase()}${reachBy().slice(1)}`;
const worded = (text) => (typeof text === "function" ? text() : text);
const dispatchIs = (...parts) => (state.dispatch ? parts.map((part) => state.dispatch[part]).filter(Boolean).join(", ") : "");
const dispatchLink = (cls, kids, label = null) => (state.dispatch ? h("a", { class: cls, href: `https://wa.me/${digits(state.dispatch.phone)}`, target: "_blank", rel: "noopener noreferrer", "aria-label": label }, kids) : null);
const dispatchName = () => h("span", {}, "WhatsApp dispatch, ", nowrap(dispatchIs("name", "phone")));
const dispatchButton = (look = "") => dispatchLink(`rd-btn rd-btn--ghost rd-btn--block rd-wa rd-dispatch ${look}`.trim(), [icon("whatsapp", "rd-icon--fill"), dispatchName()]);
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
  off: () => `The driver page is not switched on yet. ${reach()}`,
  config: () => `The driver page is not set up yet. ${reach()}`,
  "drivers-off": () => `Driver links are not on yet. ${reach()}`,
  page: "This page hit a problem. Close it and open the ride link again.",
  "tracker-needed": "The tracker app did not send in the last 2 minutes. Start it and try again.",
  "tracker-limit": () => `Too many tries today. ${reach()}`,
  "step-changed": "Dispatch changed your step.",
};
const CODES = { network: "NETWORK", offline: "OFFLINE", timeout: "TIMEOUT", "slow-down": "BUSY", auth: "SIGNIN", database: "DATABASE", server: "SERVER", off: "OFF", config: "SETUP", "drivers-off": "LINKS-OFF", page: "PAGE" };
const failureOf = (err) => (err instanceof Failure ? err : new Failure("page", 0));
const message = (err) => worded(MESSAGES[failureOf(err).code]) || "Something went wrong. Try again.";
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
  document.body.classList.remove("rd-has-bar", "rd-has-note");
  if (view !== "ride") {
    clearTimeout(state.toastTimer);
    dropToasts();
  }
  app.replaceChildren(node);
  watchLive();
  shareSync();
}

function dispatchLine(cls = "rd-gate__foot") {
  const link = dispatchLink("rd-link", dispatchName());
  return link ? h("p", { class: cls }, icon("whatsapp", "rd-icon--fill"), link) : null;
}

const chatLine = (said = "", cls = "rd-gate__foot") => (said.endsWith(CHAT.slice(1)) ? null : h("p", { class: cls }, icon("chat"), h("span", {}, reach())));

function gate(view, kids, extra = "") {
  return h("main", { class: "rd-gate" }, h("div", { class: `rd-gate__card ${extra}`.trim() }, brand(), ...kids));
}

const NOTICES = {
  incomplete: ["This link is not complete", "Open the full link from dispatch, or ask for a new one.", "LINK-CUT"],
  ended: ["This ride link has ended", "The ride is closed. Ask dispatch if you need a new link.", "ENDED"],
  replaced: ["Dispatch sent a newer link", "This link was replaced by a newer link from dispatch. Open the newest ride link from dispatch and use the newest code.", "REPLACED"],
  locked: ["Too many tries", "This link is locked to keep the ride safe. Ask dispatch for a new link.", "LOCKED"],
  expired: ["This code has expired", "Ask dispatch to send the code again, then tap Enter new code.", "CODE-EXPIRED"],
  used: ["This code was already used", () => `It opened the ride on another phone or browser. For a new link, ${reachBy()}`, "CODE-USED"],
  cookies: ["This browser did not keep you signed in", "The code worked, but this browser blocks sign in. Open the link in Safari or Chrome, not inside another app, and ask dispatch for a new link.", "COOKIES"],
  closed: ["This ride has ended", "The ride is closed, so the details are hidden now. Thank you.", "CLOSED"],
  changed: ["Dispatch changed this ride", () => `This link no longer works. If nobody told you, ${reachBy()}`, "CHANGED"],
  off: ["Driver links are not on yet", () => `For the ride details, ${reachBy()}`, "LINKS-OFF"],
};

function forgetFinished() {
  clearTimeout(state.endTimer);
  state.endTimer = 0;
  state.finished = null;
}

function stillSending(kind) {
  const ride = state.ride || (state.finished && state.finished.ride);
  return ["changed", "closed", "ended"].includes(kind) && Boolean(ride) && Boolean(ride.tracker_sending || (trackerOf(ride) || {}).heard);
}

const leftBlock = () => h("div", { class: "rd-track rd-track--done" }, mayStop(TRACK.left));

function notice(kind, code = NOTICES[kind][2]) {
  const sending = stillSending(kind);
  stopTimers();
  closeSheet();
  forgetFinished();
  forgetSheet(guestId());
  const [title, words] = NOTICES[kind];
  const text = worded(words);
  show(kind, gate(kind, [
    h("span", { class: "rd-badge rd-badge--quiet", "aria-hidden": "true" }, icon(kind === "locked" || kind === "used" || kind === "cookies" ? "shield" : "clock")),
    h("h1", { tabindex: "-1" }, title),
    h("p", { class: "rd-muted rd-gap" }, text),
    codeLine(code),
    sending ? leftBlock() : null,
    kind === "expired" ? h("button", { class: "rd-btn rd-btn--dark rd-btn--block", type: "button", onclick: (event) => {
      event.currentTarget.disabled = true;
      codeView();
    } }, "Enter new code") : null,
    dispatchButton() || chatLine(text),
  ], "rd-gate__card--notice"));
  app.querySelector("h1").focus();
}

function failed(err) {
  stopTimers();
  const text = message(err);
  const again = h("button", { class: "rd-btn rd-btn--dark rd-btn--block", type: "button" }, "Try again");
  again.addEventListener("click", () => {
    if (again.disabled) return;
    again.disabled = true;
    again.textContent = "Trying again";
    start();
  });
  show("error", gate("error", [
    h("h1", { tabindex: "-1" }, "Could not open the ride"),
    h("p", { class: "rd-muted rd-gap" }, text),
    codeLine(codeOf(err)),
    again,
    dispatchLine() || chatLine(text),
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
  state.dispatch = null;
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
    chatLine(),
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
  state.toastTimer = setTimeout(() => leave(el, "rd-toast", "rd-toast-out"), tone ? WARN_MS : 3200);
}

let sheetClose = null;
let viewShut = null;
function closeSheet() {
  if (viewShut) return viewShut();
  if (sheetClose) sheetClose();
}

function sheet({ title, label, body, actions, className = "", top = false, onClose = null }) {
  closeSheet();
  clearTimeout(state.toastTimer);
  dropToasts();
  const previous = document.activeElement;
  const main = app.firstElementChild;
  const bar = document.querySelector(".rd-bar");
  const panel = h("div", { class: `rd-sheet ${className}`.trim(), role: "dialog", "aria-modal": "true", "aria-label": label || title },
    title ? h("h2", { class: "rd-sheet__title", ...(top && { tabindex: "-1", "data-autofocus": true }) }, title) : null, body, actions ? h("div", { class: "rd-sheet__actions" }, actions) : null);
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
    if (!items.includes(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? end : first).focus();
    } else if (event.shiftKey && document.activeElement === first) {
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
  (panel.querySelector("[data-autofocus]") || panel.querySelector("button")).focus({ preventScroll: top });
  return close;
}

const awake = { view: false, share: false, lock: null, refused: false, hard: false };

function wakeUp(tapped = false) {
  if (!(awake.view || awake.share) || awake.lock || !navigator.wakeLock || document.visibilityState !== "visible") return null;
  let asked;
  try {
    asked = navigator.wakeLock.request("screen");
  } catch {
    wakeRefused(true, tapped);
    return null;
  }
  awake.lock = asked;
  Promise.resolve(asked).then((lock) => {
    if (awake.lock !== asked) {
      if (lock && lock.release) lock.release().catch(() => {});
      return;
    }
    awake.lock = lock;
    wakeRefused(false);
    if (lock && lock.addEventListener) lock.addEventListener("release", () => {
      if (awake.lock === lock) awake.lock = null;
    });
  }, () => {
    if (awake.lock !== asked) return;
    awake.lock = null;
    wakeRefused(true, tapped);
  });
  return asked;
}

function wakeRefused(refused, tapped = false) {
  const hard = refused && (tapped || awake.hard);
  if (awake.refused === refused && awake.hard === hard) return;
  Object.assign(awake, { refused, hard });
  shareShow();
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
      const { kept } = state;
      state.kept = null;
      if (quiet) return;
      if (kept && kept.gen === state.gen && state.view === "ride") takeRide(kept);
      else if (kept && state.view === "finished") showFinished(kept.result, false);
      const last = opener && document.querySelector(opener.hasAttribute("data-sign") ? "[data-sign]" : "[data-trip]");
      if (last) last.focus();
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
    driver: ride.driver || "", tlc: ride.tlc || "", plate: ride.plate || "", car_line: ride.car_line || "", vehicle: ride.vehicle || "", service: serviceText(ride),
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

const bookedCar = (trip) => (trip.vehicle && trip.car ? [trip.vehicle, h("span", { class: "rd-tag" }, "Changed")] : trip.vehicle);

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
      row("Car", trip.car_line || bookedCar(trip))),
    box("Details",
      row("Service", trip.service),
      row("Class booked", trip.car_line ? bookedCar(trip) : ""),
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

const share = { watching: false, watch: 0, timer: 0, slowTimer: 0, lostTimer: 0, fix: null, sent: null, held: [], steps: [], asks: new Set(), waiting: "", sending: false, polling: false,
  perm: "", asking: 0, permission: null, read: "", reading: false, readTimer: 0, slow: false, denied: 0, marked: 0, failed: false, sentAt: 0, startedAt: 0, lastFixAt: 0, lateUntil: 0, rough: null, refused: "", hidAt: 0, gap: null };
const TRACK_NONE = { at: 0, lost: false, open: false, had: false, link: "", busy: false, error: "", sure: false, no: false, went: 0, since: 0, until: 0, timer: 0, stopped: 0, sig: "", read: false };
const track = { ...TRACK_NONE };

const noticeOf = (ride) => (ride && ride.location && typeof ride.location === "object" ? ride.location : null);
const seenOf = (ride) => Number(ride.location.seen === undefined ? ride.location.version : ride.location.seen) || 0;
const agreedNow = (ride) => Boolean(noticeOf(ride)) && seenOf(ride) >= NOTICE_ENOUGH;
const unread = (ride) => Boolean(noticeOf(ride)) && !agreedNow(ride) && share.read !== guestId();
const trackerOf = (ride) => (noticeOf(ride) && ride.location.tracker && typeof ride.location.tracker === "object" ? ride.location.tracker : null);
const trackerFresh = () => Date.now() - track.at < TRACK_OLD_MS;
const trackerLost = () => track.lost && !trackerFresh();
const trackerKnown = (ride) => trackerFresh() || LIVE.includes(ride.status);
const trackerOn = (ride) => Boolean((trackerOf(ride) || {}).on) && trackerKnown(ride);
const trackerHeard = (ride) => Boolean((trackerOf(ride) || {}).heard) && trackerKnown(ride);
const trackerRule = (ride) => Boolean((trackerOf(ride) || {}).required) && !trackerOf(ride).free;
const trackerNeeded = (ride) => trackerRule(ride) && ride.status === "assigned" && !trackerHeard(ride);
const trackerEarly = (ride) => toDate(ride.starts_at).getTime() - Date.now() > TRACK_EARLY_MS;
const stepsLocked = (ride) => Boolean(noticeOf(ride)) && (share.perm === "unsent" || (share.perm !== "on" && !trackerOn(ride)));
const notOnboard = (ride) => Boolean(noticeOf(ride)) && STEPS.indexOf(ride.status) < STEPS.indexOf("onboard");
const shareWanted = () => state.view === "ride" && agreedNow(state.ride) && SHARING.includes(state.ride.status) && document.visibilityState === "visible";
const round6 = (value) => Math.round(value * 1e6) / 1e6;
const shareKey = (ride) => (ride ? `${ride.status} ${noticeOf(ride) ? seenOf(ride) : ""}` : "");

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
  if (!navigator.geolocation || !agreedNow(state.ride) || share.perm !== "on") return null;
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
    if (err && err.code === 1) permOff();
    if (!share.watching || (err && err.code === 1) || (ask.last && ask.last.got >= ask.since)) ask.settle(ask.last);
  });
  return ask;
}

const stepPlaced = (ask) => Boolean(ask.fix) && ask.fix.got >= ask.since;
const stepAhead = (fix) => share.steps.some(({ ask }) => stepPlaced(ask) && fix.got >= ask.tapped && fix.got <= ask.until);

async function placeNow(ask) {
  const end = Date.now() + CHECK_MS;
  for (;;) {
    const now = Date.now();
    const fix = [ask.fix, share.fix].filter((item) => item && now - item.got <= CHECK_OLD_MS && item.acc <= MAX_ACC).sort((a, b) => a.acc - b.acc)[0] || null;
    if ((fix && fix.acc <= CHECK_ACC) || now >= end) return fix;
    await Promise.race(share.asks.has(ask) ? [ask.asked, pause(CHECK_TRY_MS)] : [pause(CHECK_TRY_MS)]);
  }
}

const pointOf = (fix, now) => ({ lat: fix.lat, lng: fix.lng, acc: fix.acc, age: Math.max(0, Math.round(now - fix.got)) });

function remindLine(ride) {
  if (ride.remind === false) return h("p", { class: "rd-remind rd-remind--off" }, icon("pin"), h("span", {}, RIDER_OFF_TEXT));
  if (ride.remind !== true || (noticeOf(ride) && ride.status !== "assigned") || trackerRule(ride) || trackerHeard(ride)) return null;
  return h("p", { class: "rd-remind" }, icon("whatsapp", "rd-icon--fill"), h("span", {}, noticeOf(ride) ? REMIND_BOTH : REMIND_TEXT));
}

function shareLine(ride) {
  if (stepsLocked(ride)) return { text: SHARE_LINES[share.perm !== "ask" ? share.perm : ANDROID ? "android" : IOS ? "iphone" : "ask"], warn: share.perm !== "ask", lock: true };
  if (!SHARING.includes(ride.status)) return { text: SHARE_LINES.assigned };
  if (trackerOn(ride)) return trackerLost() ? { text: SHARE_LINES.failed, warn: true } : { text: TRACK.on };
  if (share.denied === 2) return { text: SHARE_LINES.lost, warn: true };
  if (share.fix && share.fix.acc > ROUGH_M) return { text: SHARE_LINES.rough, warn: true };
  if (share.failed) return { text: SHARE_LINES.failed, warn: true };
  if (share.sentAt) return { text: `Sharing location with dispatch and the rider. Last sent ${time(share.sentAt)}.` };
  if (share.slow) return { text: SHARE_LINES.slow, warn: true };
  return { text: SHARE_LINES.finding };
}

function howOn() {
  if (APP_BROWSER) return ["Tap Try again. If your phone asks, tap Allow.", "Still off? This browser is not Safari or Chrome. Ask dispatch for a new link and open it there."];
  const ways = ANDROID ? ["android"] : IOS ? [/crios/i.test(AGENT) ? "chrome" : "safari"] : ["safari", "android"];
  return ["Tap Try again. If your phone asks, tap Allow.",
    ...ways.map((way) => `If it does not ask${ways.length > 1 ? (way === "android" ? " on Android" : " on iPhone") : ""}, ${HOW_ON[way]} Then tap Try again.`),
    `Still off? ${reach()} Dispatch can mark your steps.`];
}

const gapText = (ride) => (share.gap && !(trackerOf(ride) || {}).was ? `Dispatch had no location from ${time(share.gap.from)} to ${time(share.gap.to)}. It is on again.` : "");

function shareCard(ride) {
  if (!noticeOf(ride)) return null;
  const line = shareLine(ride);
  const live = SHARING.includes(ride.status);
  const off = line.lock && ["off", "none"].includes(share.perm);
  const over = off && ride.status === "onboard";
  const overAt = over && ride.location.over_at;
  const more = overAt ? [] : off || (line.lock && share.perm === "ask") ? [live ? CAR_STOPPED : ""] : live && !line.lock && !trackerOn(ride) ? [gapText(ride), KEEP_OPEN, ANDROID ? SPLIT : "", awake.hard ? KEEP_PLUGGED : awake.refused ? KEEP_AWAKE : ""] : [];
  const opens = live && line.lock && !overAt && TRACK_PHONE && (trackerOf(ride) || {}).set && !trackerHeard(ride);
  const actions = [
    off ? dispatchButton("rd-btn--tall") : null,
    over && !overAt ? h("button", { class: "rd-btn rd-btn--quiet rd-btn--block rd-btn--tall", type: "button", "data-share": "over" }, "The ride is over") : null,
  ].filter(Boolean);
  return h("section", { class: `rd-card rd-share${line.warn ? " rd-share--warn" : ""}`, "aria-labelledby": "share-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "share-title" }, "Location on this ride")),
    h("p", { class: "rd-share__line", role: "status" }, line.text),
    more.some(Boolean) ? h("div", { class: "rd-share__more" }, more.filter(Boolean).map((text) => h("p", {}, text))) : null,
    share.perm === "off" && line.lock && !overAt ? h("ol", { class: "rd-share__steps" }, howOn().map((text) => h("li", {}, text))) : null,
    opens ? h("div", { class: "rd-share__more" }, h("p", {}, TRACK.opens)) : null,
    overAt ? h("p", { class: "rd-share__over" }, `Dispatch has your time, ${time(overAt)}. They end the ride for you.`) : null,
    actions.length ? h("div", { class: "rd-share__actions" }, actions) : null,
    h("button", { class: "rd-share__read", type: "button", "data-share": "read" }, "Read the location statement"));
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
  clearTimeout(share.readTimer);
  Object.assign(share, { perm: "", asking: 0, read: "", reading: false, readTimer: 0, waiting: "", sentAt: 0, refused: "", hidAt: 0, gap: null });
  clearInterval(track.timer);
  Object.assign(track, TRACK_NONE);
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
  farSweep();
}

function fixFailed(err) {
  if (!share.watching) return;
  const code = err && err.code;
  if (code === 1) return permOff();
  if (code === 2) {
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
  if (!trackerOn(state.ride)) {
    awake.share = true;
    wakeUp();
  }
  Object.assign(share, { watching: true, startedAt: Date.now(), lastFixAt: 0, fix: null, slow: false, denied: 0, marked: 0 });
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

function trackerAwake(ride) {
  if (!share.watching) return;
  if (trackerOn(ride)) return void (awake.share && wakeEnd("share"));
  if (awake.share) return;
  awake.share = true;
  wakeUp();
}

function shareSync() {
  if (!shareWanted()) {
    if (share.watching) shareStop(true);
    return;
  }
  if (!share.watching && share.perm === "on" && share.refused !== shareKey(state.ride)) watchStart();
}

function permSet(value) {
  if (share.perm === value) return;
  share.perm = value;
  if (value !== "on" && share.watching) shareStop(false);
  if (state.view !== "ride" || !state.ride) return;
  if (sheetClose) {
    state.stale = true;
    return;
  }
  draw();
  if (value === "off") window.scrollTo(0, 0);
}

function permOff() {
  if (share.perm === "off") return;
  if (state.view === "ride") {
    if (noticeOf(state.ride)) state.ride.location.blocked = true;
    shareSend({ mark: "denied", code: 1 });
  }
  permSet("off");
}

function permTell(ride) {
  if (share.perm !== "on" || ride.status !== "assigned" || !noticeOf(ride) || !ride.location.blocked) return;
  ride.location.blocked = false;
  shareSend({ mark: "allowed" });
}

function permAsk() {
  if (share.asking || share.perm === "unsent" || !noticeOf(state.ride)) return;
  if (!navigator.geolocation) return permSet("none");
  const turn = Date.now();
  share.asking = turn;
  askFix({ enableHighAccuracy: false, maximumAge: share.perm === "off" ? 0 : PERM_AGE_MS, timeout: PERM_MS }).then(() => 0, (err) => (err && err.code) || 0).then((code) => {
    if (share.asking !== turn) return;
    share.asking = 0;
    if (code === 1) permOff();
    else permSet("on");
  });
}

function permChanged() {
  if (!noticeOf(state.ride) || share.perm === "unsent") return;
  const now = share.permission.state;
  if (now === "granted") return permSet("on");
  if (now === "denied") return permOff();
  if (share.perm === "on") permSet("ask");
  if (document.visibilityState === "visible") permAsk();
}

function permStart() {
  let asked = null;
  try {
    asked = navigator.permissions && navigator.permissions.query({ name: "geolocation" });
  } catch {}
  Promise.resolve(asked).then((permission) => {
    if (permission && !share.permission) {
      share.permission = permission;
      permission.onchange = permChanged;
    }
    if (permission && permission.state === "granted") permSet("on");
    else permAsk();
  }, permAsk);
}

function permBack() {
  if (state.view === "ride" && share.perm && !share.watching) permAsk();
}

function shareHide() {
  if (!share.watching) return;
  const fix = share.fix;
  const fresh = fix && fix.acc <= MAX_ACC && !(share.sent && share.sent.got === fix.got) && !stepAhead(fix) && !(fix.got <= share.lateUntil && fix.acc > ROUGH_M);
  Object.assign(share, { hidAt: Date.now(), gap: null });
  shareStop(false);
  shareSend({ point: fresh ? { ...fix, got: Math.min(fix.got, Date.now() - 1) } : null, mark: "paused", keepalive: true });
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
    if (point && !mark && share.hidAt) {
      share.gap = now - share.hidAt >= GAP_MS ? { from: share.hidAt, to: now } : null;
      share.hidAt = 0;
    }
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

const tapLink = (kind, label, href, look = "rd-btn--dark") => h("a", { class: `rd-btn ${look} rd-btn--block rd-btn--tall`, href, "data-track": kind }, label);
const tapButton = (kind, label, look = "rd-btn--ghost", more = {}) => h("button", { class: `rd-btn ${look} rd-btn--block rd-btn--tall`, type: "button", "data-track": kind, ...more }, label);
const startLink = (look) => (TRACK_PHONE ? tapLink("start", "Start the tracker", TRACK_START, look) : null);
const stopLink = (look) => (TRACK_PHONE ? tapLink("stop", "Stop the tracker", TRACK_STOP, look) : null);
const connectTool = (look = "rd-btn--dark") => (track.link ? tapLink("connect", "Connect the app", track.link, look) : tapButton("link", track.busy ? "One moment" : "Connect the app again", look, { disabled: track.busy }));
const trackerHelp = (ride) => Boolean(track.went) && Date.now() - track.since >= TRACK_HELP_MS && !trackerHeard(ride);
const tapAt = (status) => toDate((state.timeline.find((entry) => entry.status === status) || {}).at || "").getTime();
const trackerBlind = (ride) => LIVE.includes(ride.status) && trackerFresh() && trackerHeard(ride) && !trackerOn(ride) && !(Date.now() - tapAt("on_the_way") < TRACK_FIRST_MS);
const trackerSig = (ride) => [trackerNeeded(ride), trackerOn(ride), trackerHeard(ride), trackerHelp(ride), trackerBlind(ride), trackerLost()].join();
const trackerDone = (ride) => trackerOn(ride) || (ride.status === "assigned" && trackerHeard(ride));
const mayStop = (text) => [h("p", { class: "rd-track__line", role: "status" }, track.stopped ? TRACK.look : text), stopLink(track.stopped ? "rd-btn--ghost" : "rd-btn--dark") || (track.stopped ? null : h("p", {}, TRACK.look))];

function trackerFrame(title, kids, warn = false) {
  return h("section", { class: `rd-card rd-track${warn ? " rd-share--warn" : ""}`, "aria-labelledby": "track-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "track-title", tabindex: "-1" }, title)), kids,
    track.error ? h("p", { class: "rd-error", role: "alert" }, track.error) : null);
}

function helpList(ride, tools = true) {
  return [h("p", { class: "rd-track__line", role: "status" }, "Nothing came yet. Open the Traccar Client app and look at each line."),
    h("ol", { class: "rd-share__steps rd-track__help" }, [
      `Device identifier starts with d1? If not, turn Continuous tracking off and tap Connect the app. ${TRACK.d1}`,
      `Server URL says ${ride.track_url}? If not, turn Continuous tracking off and tell dispatch.`,
      (TRACK_STEPS[TRACK_PHONE] || TRACK_STEPS.iphone).help,
      "Turn Continuous tracking off, then on.",
      `Still nothing? ${reach()} Do not send a picture of the app, it shows your private code.`,
    ].map((text) => h("li", {}, text))),
    tools ? [connectTool("rd-btn--ghost"), startLink("rd-btn--dark")] : null];
}

function setupCard(ride) {
  const text = TRACK_STEPS[TRACK_PHONE];
  const step = (title, ...kids) => h("li", {}, h("b", {}, title), ...kids);
  const again = Boolean((trackerOf(ride) || {}).again);
  return trackerFrame(again ? "Connect the tracker app again" : "Set up the tracker app", h("ol", { class: "rd-setup" },
    step("Get the app", h("p", {}, again ? "Is Traccar Client still on this phone? Go to the next step. If not, install it." : "It is called Traccar Client. Install it, then come back here."), h("a", { class: "rd-btn rd-btn--ghost rd-btn--block rd-btn--tall", href: STORE.href, target: "_blank", rel: "noopener noreferrer", "data-track": "store" }, `Open ${STORE.name}`)),
    step("Connect the app", h("p", {}, text.connect), track.no ? h("p", { class: "rd-track__no", role: "status" }, `Tap Connect the app again. ${TRACK.d1}`) : null, connectTool(track.sure ? "rd-btn--ghost" : "rd-btn--dark"), h("p", { class: "rd-small rd-muted" }, TRACK_ONLY)),
    step("Look", h("p", {}, "In the app, look at Device identifier, the line under the title. Does it start with d1?"),
      track.sure ? null : [tapButton("yes", "Yes, it starts with d1"), tapButton("no", "No, it is a number", "rd-btn--quiet")]),
    track.sure ? step("Start the tracker", h("p", {}, text.start), startLink()) : null,
    track.went ? step("Check", trackerHelp(ride) ? helpList(ride, false) : h("p", { role: "status" }, TRACK.waiting)) : null));
}

function inviteCard(ride, t) {
  const needed = trackerNeeded(ride);
  const able = TRACK_PHONE && !APP_BROWSER;
  const setup = tapButton("open", track.busy ? "One moment" : t.again ? "Connect the app" : "Set up the tracker app", needed && !t.other ? "rd-btn--dark" : "rd-btn--ghost", { disabled: track.busy });
  if (t.other || t.free) return ride.status === "assigned" ? trackerFrame("Tracker app", [h("p", { class: "rd-track__line" }, t.free ? TRACK.free : `${TRACK.elsewhere} ${reach()}`), t.free ? null : dispatchButton("rd-btn--tall"), able ? setup : null], needed) : null;
  if (t.again) return trackerFrame("Connect the tracker app again", [
    h("p", { class: "rd-track__line" }, [TRACK.reconnect, needed ? ` ${TRACK.reconnectMust}` : ""].join("")),
    able ? setup : h("p", {}, TRACK_PHONE ? TRACK.browser : TRACK.desk),
    able || needed ? tapButton("other", "I use it for another company", "rd-btn--quiet") : null,
  ], needed);
  return trackerFrame(needed ? "Set up the tracker app" : "Keep your location on", [
    h("p", { class: "rd-track__line" }, needed ? TRACK.must : TRACK.lead),
    h("p", {}, able ? [TRACK.other, needed ? ` ${TRACK.otherMust}` : ""].join("") : TRACK_PHONE ? TRACK.browser : TRACK.desk),
    able ? setup : null,
    able || needed ? tapButton("other", "I use it for another company", "rd-btn--quiet") : null,
  ], needed);
}

function trackerCard(ride) {
  if (share.perm === "unsent") return null;
  const t = trackerOf(ride);
  const live = LIVE.includes(ride.status);
  const line = (text) => h("p", { class: "rd-track__line", role: "status" }, text);
  if (!t) return ride.tracker_sending ? trackerFrame("Tracker app", mayStop(ride.remind === false ? TRACK.riderOff : TRACK.unused), true) : null;
  if (live && trackerOn(ride)) return null;
  if (track.open && TRACK_PHONE) return setupCard(ride);
  if (!t.set) return inviteCard(ride, t);
  const connect = TRACK_PHONE && !APP_BROWSER ? [h("p", { class: "rd-small rd-muted" }, TRACK.again), tapButton("open", track.busy ? "One moment" : "Connect the app again", "rd-btn--quiet", { disabled: track.busy })] : null;
  if (live && t.over) return trackerFrame("Tracker app", trackerHeard(ride) && !t.busy ? mayStop(`${TRACK.open} Then stop the tracker.`) : line(TRACK.open), true);
  if (trackerHelp(ride)) return trackerFrame("Tracker app", helpList(ride), true);
  const locked = stepsLocked(ride);
  if (!live) {
    const early = trackerEarly(ride);
    if (trackerNeeded(ride)) {
      const text = track.went ? TRACK.waiting : early ? (locked ? TRACK.laterBoth : TRACK.startLater) : locked ? TRACK.both : TRACK_PHONE ? TRACK.start : TRACK.startHand;
      return trackerFrame("Tracker app", [line(text), track.went ? startLink("rd-btn--ghost") : early ? startLink("rd-btn--quiet") : locked ? startLink() : null, connect], !early);
    }
    if (!trackerHeard(ride)) return null;
    if (early && t.busy) return trackerFrame("Tracker app", line(TRACK.busy));
    if (!early) return trackerFrame("Tracker app", line(!locked ? TRACK.works : share.perm === "none" ? TRACK.worksOnly : TRACK.worksBoth));
    return trackerFrame("Tracker app", mayStop(`The tracker app works. This ride is ${midDay(ride.starts_at)} at ${time(ride.starts_at)}, so stop the tracker now. Start it again before you leave.`));
  }
  if (trackerHeard(ride)) return trackerBlind(ride) ? trackerFrame("Tracker app", [line(TRACK.blind), h("p", {}, (TRACK_STEPS[TRACK_PHONE] || TRACK_STEPS.iphone).help)], true) : trackerFrame("Tracker app", line(TRACK.first));
  if (t.was) return trackerFrame("Tracker app", [line(TRACK.stopped), startLink("rd-btn--ghost")], true);
  return trackerFrame("Tracker app", [line(track.went ? TRACK.nothing : TRACK.drive), track.went ? startLink("rd-btn--ghost") : locked ? startLink() : null, connect], true);
}

function trackerBar(ride) {
  const t = trackerOf(ride);
  if (!t || share.perm === "unsent") return null;
  const needed = trackerNeeded(ride);
  const start = () => h("a", { class: "rd-btn rd-btn--tall rd-bar__go", href: TRACK_START, "data-track": "start" }, "Start the tracker");
  if (needed && t.set && !track.open && TRACK_PHONE) return trackerEarly(ride) ? "none" : start();
  if (needed && !t.set && !t.other && !track.open && TRACK_PHONE && !APP_BROWSER) return h("button", { class: "rd-btn rd-btn--tall rd-bar__go", type: "button", "data-track": "open", disabled: track.busy }, t.again ? "Connect the tracker app" : "Set up the tracker app");
  if (needed) return "none";
  return LIVE.includes(ride.status) && t.set && !trackerHeard(ride) && !trackerOn(ride) && !t.was && !track.went && !track.open && TRACK_PHONE ? start() : null;
}

function trackerSave() {
  history.replaceState({ ...history.state, rdTrack: track.open ? { guest: guestId(), sure: track.sure, had: track.had } : null }, "", location.href);
}

function trackerRestore() {
  if (track.read) return;
  track.read = true;
  const { guest, sure, had } = (history.state && history.state.rdTrack) || {};
  if (guest && guest === guestId()) Object.assign(track, { open: true, sure, had });
}

function trackerSettle(ride) {
  trackerRestore();
  const t = trackerOf(ride);
  if (!track.open || (t && !(t.set && (!track.had || (track.went && trackerHeard(ride)))))) return;
  Object.assign(track, { open: false, link: "", sure: false, no: false, error: "" });
  trackerSave();
  if (t) setTimeout(() => toast(TRACK.done), 0);
}

function trackerTick() {
  if (state.view === "ride" && state.ride && !sheetClose && track.sig !== trackerSig(state.ride)) draw();
}

function trackerWait() {
  clearInterval(track.timer);
  track.since = Date.now();
  track.until = track.since + TRACK_WAIT_MS;
  track.timer = setInterval(() => {
    if (state.view !== "ride" || !state.ride || Date.now() > track.until || trackerDone(state.ride)) {
      clearInterval(track.timer);
      return trackerTick();
    }
    if (document.visibilityState === "visible") refresh().then(trackerTick);
  }, TRACK_POLL_MS);
}

function trackerBack() {
  if (state.view === "ride" && state.ride && track.went && !trackerDone(state.ride)) trackerWait();
}

async function trackerOpen() {
  if (track.busy || !trackerOf(state.ride)) return;
  const guest = guestId();
  const had = trackerOf(state.ride).set;
  Object.assign(track, { busy: true, error: "" });
  draw();
  try {
    const { link } = await api("ride-tracker", { guest, phone: TRACK_PHONE });
    if (guest !== guestId()) return;
    Object.assign(track, track.open ? { link } : { link, open: true, had, sure: false, no: false, went: 0 });
    trackerSave();
  } catch (err) {
    if (guest !== guestId()) return;
    if (closedFailure(err)) return void closedNotice(true);
    track.error = `${message(err)} Error code ${codeOf(err)}.`;
    if (["tracker-off", "no-notice"].includes(err.code)) refresh();
  } finally {
    track.busy = false;
  }
  if (state.view !== "ride" || !state.ride) return;
  draw();
  const card = document.querySelector(".rd-track");
  if (card && track.link) {
    (((trackerOf(state.ride) || {}).again && card.querySelector(".rd-setup li:nth-child(2)")) || card).scrollIntoView({ block: "start" });
    card.querySelector("h2").focus({ preventScroll: true });
  }
}

function trackerElsewhere() {
  const yes = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button" }, "Yes, for another company");
  const no = h("button", { class: "rd-btn rd-btn--quiet rd-btn--block rd-btn--tall", type: "button", "data-autofocus": true }, "No");
  const close = sheet({ title: "Do you use Traccar Client for another company?", body: h("p", { class: "rd-muted" }, "Dispatch sees your answer. The app then does not work for our rides."), actions: [yes, no] });
  no.addEventListener("click", () => close());
  yes.addEventListener("click", async () => {
    yes.disabled = true;
    no.disabled = true;
    try {
      await api("ride-tracker-other", { guest: guestId() });
      close();
      refresh();
    } catch (err) {
      close();
      if (closedFailure(err)) return closedNotice(true);
      toast(`${message(err)} Error code ${codeOf(err)}.`, "rd-toast--warn");
    }
  });
}

function trackerTap(kind) {
  const later = () => setTimeout(() => {
    const left = document.querySelector(".rd-gate .rd-track--done");
    if (left) morph(left, leftBlock());
    else if (state.view === "finished") redraw();
    else if (state.view === "ride" && !sheetClose) draw();
  }, 300);
  if (kind === "stop") {
    track.stopped = Date.now();
    return later();
  }
  if (state.view !== "ride" || !state.ride) return;
  if (kind === "open" || kind === "link") return void trackerOpen();
  if (kind === "other") return trackerElsewhere();
  if (kind === "yes" || kind === "no") {
    Object.assign(track, { sure: kind === "yes", no: kind === "no" });
    trackerSave();
    return draw();
  }
  if (kind !== "start") return;
  Object.assign(track, { went: Date.now(), stopped: 0 });
  trackerWait();
  later();
}

const statementRows = () => h("dl", { class: "rd-read" }, STATEMENT.map(([label, text]) => h("div", {}, h("dt", {}, label), " ", h("dd", {}, text))));

function statementView() {
  stopTimers();
  closeSheet();
  const ride = state.ride;
  const error = h("p", { class: "rd-error", role: "alert" });
  const button = h("button", { class: "rd-btn rd-btn--dark rd-btn--tall rd-bar__go", type: "button" }, "Open my ride");
  button.addEventListener("click", () => readStatement(button, error));
  show("statement", gate("statement", [
    h("p", { class: "rd-eyebrow" }, "Read this first"),
    h("h1", { tabindex: "-1" }, STATEMENT_TITLE),
    h("p", { class: "rd-muted" }, `Trip ${ride.ref}, ${midDay(ride.starts_at)} at ${time(ride.starts_at)}.`),
    statementRows(),
    h("p", { class: "rd-gate__foot" }, icon("shield"), "When you tap Open my ride, dispatch sees that you read this."),
  ], "rd-gate__card--read"));
  document.body.append(h("div", { class: "rd-bar rd-bar--read", role: "region", "aria-label": "Open the ride" }, error, h("div", { class: "rd-bar__inner" }, button)));
  document.body.classList.add("rd-has-bar");
  window.scrollTo(0, 0);
  app.querySelector("h1").focus({ preventScroll: true });
}

function showStatement() {
  const done = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button" }, "Close");
  const close = sheet({ title: STATEMENT_TITLE, body: statementRows(), actions: [done], className: "rd-sheet--read", top: true, onClose: () => setTimeout(askAgain, 0) });
  done.addEventListener("click", () => close());
}

function askAgain() {
  if (state.ride) refresh();
  if (state.finished) recheck();
}

const waits = (failure) => !failure.status || failure.status === 429 || failure.status >= 500;

async function sendStatement(guest) {
  try {
    const result = await api("ride-notice", { guest, answer: "agree", version: NOTICE_VERSION });
    if (guest === guestId() && noticeOf(state.ride)) Object.assign(state.ride.location, { notice: result.notice, version: result.version, seen: result.seen === undefined ? result.version : result.seen });
    return null;
  } catch (err) {
    return failureOf(err);
  }
}

async function readStatement(button, error) {
  if (state.busy) return;
  const guest = guestId();
  error.textContent = "";
  state.busy = true;
  button.disabled = true;
  button.textContent = "Opening";
  awake.share = SHARING.includes(state.ride.status);
  wakeUp();
  const failure = await sendStatement(guest);
  state.busy = false;
  if (guest !== guestId()) return;
  if (failure && !waits(failure)) {
    wakeEnd("share");
    if (closedFailure(failure)) return closedNotice(true);
    if (SHARE_STOP.includes(failure.code)) return start();
    button.disabled = false;
    button.textContent = "Open my ride";
    error.textContent = `${message(failure)} Error code ${codeOf(failure)}.`;
    return;
  }
  if (failure) {
    Object.assign(share, { read: guest, perm: "unsent" });
    statementLater();
  }
  draw();
  startTimers();
  window.scrollTo(0, 0);
  const title = document.querySelector(".rd-hero__time");
  title.setAttribute("tabindex", "-1");
  title.focus({ preventScroll: true });
}

function statementLater() {
  clearTimeout(share.readTimer);
  share.readTimer = setTimeout(statementAgain, AGAIN_MS);
}

async function statementAgain() {
  if (share.perm !== "unsent" || share.reading || !state.ride) return;
  clearTimeout(share.readTimer);
  const guest = guestId();
  share.reading = true;
  const failure = await sendStatement(guest);
  share.reading = false;
  if (guest !== guestId() || share.perm !== "unsent") return;
  if (failure && waits(failure)) return statementLater();
  Object.assign(share, { read: "", perm: "" });
  if (!failure && sheetClose) {
    state.stale = true;
    return;
  }
  if (!failure) return redraw();
  if (closedFailure(failure)) return closedNotice(true);
  start();
}

function rideOver() {
  if (state.busy) return;
  const yes = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button", "data-autofocus": true }, icon("check"), "Yes, the ride is over");
  const no = h("button", { class: "rd-btn rd-btn--quiet rd-btn--block rd-btn--tall", type: "button" }, "Not yet");
  const close = sheet({
    title: "Is the ride over?",
    body: h("p", { class: "rd-muted" }, "Press this only when the rider is out of the car. Dispatch gets the time and ends the ride for you."),
    actions: [yes, no],
  });
  no.addEventListener("click", () => close());
  yes.addEventListener("click", async () => {
    yes.disabled = true;
    no.disabled = true;
    yes.lastChild.textContent = "Sending";
    try {
      const result = await api("ride-location", { guest: guestId(), points: [], step: "completed", mark: "denied", code: 1 });
      if (noticeOf(state.ride)) state.ride.location.over_at = result.over_at;
      close();
      shareShow();
      toast("Dispatch has your time");
    } catch (err) {
      close();
      if (closedFailure(err)) return closedNotice(true);
      toast(`${message(err)} The time was not sent. Error code ${codeOf(err)}.`, "rd-toast--warn");
    }
  });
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
    if (stepsLocked(state.ride)) return close();
    const asked = stepFix(LAST_STEP_MS);
    const guest = guestId();
    const from = state.ride.status;
    state.busy = true;
    yes.disabled = true;
    no.disabled = true;
    yes.lastChild.textContent = "Sending";
    state.gen += 1;
    try {
      await stepsFlush();
      const result = await api("ride-status", { guest: guestId(), status: "completed", from });
      state.busy = false;
      close();
      shareStop(true);
      shareStep("completed", asked, guest);
      await afterFinish(result && result.at);
    } catch (err) {
      state.busy = false;
      close();
      if (guest !== guestId()) return;
      if (closedFailure(err)) return closedNotice(true);
      notSent("completed", err);
      if (err.code === "step-changed") setTimeout(refresh, 0);
      toast(`${message(err)} Ride Completed was not sent. Error code ${codeOf(err)}.`, "rd-toast--warn");
    }
  });
}

const CHECKING = "Checking your location";
const VIA = { email: "email", text: "text message" };
const farText = (meters) => `${(meters / 1609.344).toFixed(1)} mi`;

function toldText(ride, step) {
  const told = state.told[step];
  if (!told) return null;
  const passenger = ride.passenger || ride.rider || "the passenger";
  if (told.state === "sent") {
    const via = (told.via || []).map((name) => VIA[name]).filter(Boolean);
    if (!via.length) return { text: "Dispatch told the passenger" };
    if (ride.passenger && ride.passenger !== ride.rider && !(told.to || []).includes("passenger")) return { text: `${ride.rider || "The person"}, who booked, was notified by ${listWords(via)}. Call or text ${passenger} too.` };
    return { text: `Passenger notified by ${listWords(via)}` };
  }
  if (told.state === "sending") return { text: "Notifying the passenger" };
  if (told.state === "held" && told.why === "far") return { text: "You were too far from the pickup, so the passenger was not notified. Call or text them.", warn: true };
  if (told.state === "held") return { text: `Your phone gave ${told.why === "rough" ? "only a rough" : "no"} location, so the passenger was not notified. Call or text them.`, warn: true };
  if (told.why === "no-answer") return { text: "The message may not have gone out. Call or text the passenger.", warn: true };
  if (told.state === "failed") return { text: "The message did not go out, so the passenger was not notified. Call or text them.", warn: true };
  if (told.why === "no-email") return { text: "No email on this booking, so the passenger was not notified. Call or text them.", warn: true };
  return told.why === "early" ? { text: "It is too early, so the passenger was not notified" } : null;
}

function toldTake(told, ride) {
  const was = state.told;
  state.told = told || {};
  const step = ["arrived", "on_the_way"].find((name) => state.told[name] && was[name] && was[name].state !== state.told[name].state && was[name].state === "sending");
  return step ? toldText(ride, step) : null;
}

function toldLine(ride, step) {
  const line = toldText(ride, step);
  return line ? h("small", { class: `rd-go__told${line.warn ? " rd-go__told--warn" : ""}` }, line.text) : null;
}

const PORTS = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro Airport", hpn: "Westchester County Airport", isp: "Long Island MacArthur Airport", swf: "New York Stewart Airport", frg: "Republic Airport" };
const farPlace = (airport) => (!PORTS[airport] ? "the pickup" : ["jfk", "lga", "ewr"].includes(airport) ? `the ${PORTS[airport]} terminals` : PORTS[airport]);
const farOver = () => Boolean(state.far) && (Date.now() - state.far.at >= FAR_MS || Boolean(state.far.fix && share.fix && meters(state.far.fix, share.fix) >= FAR_M));

function farCard(ride) {
  if (ride.status !== "on_the_way") return null;
  if (state.said) return h("div", { class: "rd-far", role: "alert" }, icon("pin"), h("div", {},
    h("b", {}, "Dispatch sees that you say you are at the pickup."),
    h("p", {}, "The passenger was not notified, so call or text them. When they are in the car, tap Passenger Onboard.")));
  if (!state.far) return null;
  return h("div", { class: "rd-far", role: "alert" }, icon("pin"), h("div", {},
    h("b", {}, `At ${time(state.far.at)} you were ${farText(state.far.meters)} from ${farPlace(state.far.airport)}.`),
    h("p", {}, "Drive there and tap On location again. The passenger was not notified."),
    h("p", {}, "Already there?"),
    h("button", { class: "rd-btn rd-btn--ghost rd-btn--sm", type: "button", "data-sure": "" }, "I am at the pickup")));
}

function farSweep() {
  if (!farOver() || state.view !== "ride" || state.busy) return;
  state.far = null;
  draw();
}

function notSent(status, err) {
  Object.assign(state, { unsent: status, lost: SAVED_ON.includes(failureOf(err).code) });
  draw();
}

const unsentText = (status) => (state.unsent !== status ? "" : state.lost ? UNSENT_LOST : UNSENT);

async function mark(action, button, sure = false) {
  if (state.busy || stepsLocked(state.ride) || (action.status === "on_the_way" && trackerNeeded(state.ride))) return;
  if (action.status === "completed") return notOnboard(state.ride) ? undefined : confirmFinish();
  const asked = stepFix();
  const guest = guestId();
  if (action.status === "on_the_way" && agreedNow(state.ride)) {
    awake.share = true;
    wakeUp();
  }
  state.busy = true;
  state.gen += 1;
  const buttons = document.querySelectorAll("[data-status]");
  for (const el of buttons) if (el.dataset.status === action.status) el.setAttribute("aria-busy", "true");
  if (button) button.disabled = true;
  state.far = null;
  try {
    let at = null;
    if (action.status === "arrived" && asked) {
      for (const el of document.querySelectorAll('.rd-go [data-status="arrived"] small, .rd-bar__go')) el.textContent = CHECKING;
      announce(CHECKING);
      const fix = await placeNow(asked);
      if (fix) at = pointOf(fix, Date.now());
    }
    await stepsFlush();
    const result = await api("ride-status", { guest: guestId(), status: action.status, ...(at && { at }), ...(sure && { sure }) });
    state.seen = Date.now();
    track.lost = false;
    if (result && result.passenger_message && state.ride) state.ride.passenger_message = result.passenger_message;
    if (result && result.far !== undefined) {
      state.busy = false;
      state.unsent = "";
      state.said = Boolean(result.said);
      state.far = { meters: result.far, airport: result.airport, at: Date.now(), fix: at || share.fix };
      if (button) button.disabled = false;
      draw();
      for (const el of buttons) el.removeAttribute("aria-busy");
      const card = document.querySelector(".rd-far");
      if (card) card.scrollIntoView({ block: "center" });
      return;
    }
    if (result && result.told) state.told = { ...state.told, ...result.told };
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
    const line = state.ride && toldText(state.ride, reached);
    toast([`${action.label} sent to dispatch`, line && line.text].filter(Boolean).join(". "), line && line.warn ? "rd-toast--warn" : "");
    if (state.told[reached] && state.told[reached].state === "sending") setTimeout(refresh, TOLD_MS);
    shareStep(reached, asked, guest);
    if (reached === "on_the_way" && (trackerOf(state.ride) || {}).set) trackerWait();
  } catch (err) {
    state.busy = false;
    if (!share.watching) wakeEnd("share");
    if (guest !== guestId()) return;
    if (closedFailure(err)) return closedNotice(true);
    for (const el of buttons) el.removeAttribute("aria-busy");
    if (button) button.disabled = false;
    if (err.code === "tracker-needed" && trackerOf(state.ride)) state.ride.location.tracker.heard = false;
    notSent(action.status, err);
    if (err.code === "tracker-needed") setTimeout(refresh, 0);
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
    Object.assign(track, { at: Date.now(), lost: false });
    state.timeline = Array.isArray(fresh.timeline) ? fresh.timeline : [];
    Object.assign(state, { told: fresh.told || {}, said: fresh.said === true });
  } catch (err) {
    state.busy = false;
    if (closedFailure(err)) return closedNotice();
    if (state.ride) state.ride.status = status;
  }
  state.hold = Date.now() + HOLD_MS;
  draw();
  toast(`Dispatch already marked ${CHIP[status]}`);
}

const sheetLeft = () => (state.finished ? toDate(state.finished.ends).getTime() - Date.now() : 0);
const newDay = () => state.drawn !== dayKey(Date.now());

function sheetEnded() {
  if (state.view === "finished") notice("ended");
}

const spanText = (ms) => {
  const minutes = Math.round(ms / 60000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
};

function rideTime(timeline) {
  const at = (status) => toDate((timeline.find((entry) => entry.status === status) || {}).at || "").getTime();
  const ms = at("completed") - at("onboard");
  return ms >= SPAN_MIN_MS ? spanText(ms) : "";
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
      rideTime(f.timeline) ? h("p", { class: "rd-done__ref", "data-ride-time": "" }, `Ride time ${dispatch ? "up to " : ""}${rideTime(f.timeline)}`) : null,
      f.ride.tracker_sending ? h("div", { class: "rd-track rd-track--done" }, mayStop(TRACK.over)) : null,
      h("div", { class: "rd-done__sheet" },
        h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button", "data-trip": "" }, icon("doc"), "Show trip sheet"),
        h("p", { class: "rd-small rd-muted" }, "For the police or TLC. It stays here until ", nowrap(midDay(f.ends)), " at ", nowrap(time(f.ends)), "."), openLine(f.ride)),
      noticeOf(f.ride) && seenOf(f.ride) >= NOTICE_ENOUGH ? h("button", { class: "rd-share__read", type: "button", "data-share": "read" }, "Read the location statement") : null),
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
    const stale = !same || newDay();
    if (stale && !sheetClose && !viewShut) {
      showFinished(result, false);
      const now = openUntil(state.finished.ride);
      if (now !== was) toast(now ? unlockText(now) : LOCKED_TEXT);
    } else {
      if (viewShut) state.kept = stale ? { result, gen: state.gen } : null;
      if (!same) {
        pdfOff(result.ride);
        unlockSync(result.ride);
      }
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
  const params = new URLSearchParams({ api: "1", travelmode: "driving", dir_action: "navigate" });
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
  const ids = ride.plate ? [tlc, `plate ${ride.plate}`].filter(Boolean).join(", ") : [tlc ? `${tlc}.` : "", `No plate saved. ${reach()}`].filter(Boolean).join(" ");
  return h("section", { class: "rd-card rd-trip", "aria-labelledby": "sheet-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "sheet-title" }, "Trip sheet")),
    h("div", { class: "rd-trip__who" }, h("b", {}, ride.driver), ride.car_line ? h("span", { "data-car-line": "" }, ride.car_line) : null, h("span", { class: ride.plate ? "" : "rd-trip__warn" }, ids)),
    ride.plate ? null : dispatchButton("rd-btn--tall"),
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
  const locked = stepsLocked(ride);
  const needed = trackerNeeded(ride);
  return h("section", { class: "rd-update", "aria-labelledby": "update-title" },
    h("h2", { id: "update-title", class: "rd-update__title" }, "Update dispatch"),
    farCard(ride),
    h("div", { class: "rd-go", role: "group", "aria-label": "Ride status buttons" }, ACTIONS.map((action, i) => {
      const index = i + 1;
      const done = index <= reached;
      const next = index === reached + 1;
      const waiting = needed && index === 1;
      const later = !done && (locked || waiting || (!next && !(state.said && action.status === "onboard" && ride.status === "on_the_way") && (action.status !== "completed" || notOnboard(ride))));
      const at = done ? statusTime(action.status) : "";
      const failed = done || later ? "" : unsentText(action.status);
      const note = done ? (at ? `Done at ${at}` : action.status === "arrived" && state.said ? "Not confirmed" : "Done") : locked ? (share.perm === "unsent" ? "Waiting for dispatch" : "Turn on location first") : waiting ? (trackerOf(ride).set ? "Start the tracker app first" : trackerOf(ride).other ? "Message dispatch first" : trackerOf(ride).again ? "Connect the tracker app first" : "Set up the tracker app first") : later ? `After ${ACTIONS[i - 1].label}` : failed || action.hint;
      const cls = ["rd-go__btn", done ? "is-done" : "", next && !locked && !waiting ? "is-next" : "", later ? "is-later" : "", action.status === "completed" ? "is-final" : ""].filter(Boolean).join(" ");
      return h("button", { class: cls, type: "button", disabled: done || later, "data-status": action.status, "aria-current": next ? "step" : null },
        h("span", { class: "rd-go__n", "aria-hidden": "true" }, done ? icon("check") : String(index)),
        h("span", { class: "rd-go__text" }, h("span", { class: "rd-go__label" }, action.label), h("small", { class: failed ? "rd-go__unsent" : null }, note), done ? toldLine(ride, action.status) : null),
        next && !locked && !waiting ? h("span", { class: "rd-go__tag", "aria-hidden": "true" }, "Next") : null);
    })));
}

function nextBar(ride) {
  const reached = STEPS.indexOf(ride.status);
  const action = ACTIONS[reached];
  if (!action) return null;
  const locked = stepsLocked(ride);
  if (locked && share.perm === "none") return null;
  const tracker = locked ? null : trackerBar(ride);
  if (tracker === "none") return null;
  const phone = locked ? "" : ride.passenger_phone || ride.rider_phone;
  const button = tracker || (locked
    ? h("button", { class: "rd-btn rd-btn--tall rd-bar__go", type: "button", "data-share": share.perm === "unsent" ? "send" : "again" }, "Try again")
    : h("button", { class: `rd-btn rd-btn--tall rd-bar__go${action.status === "completed" ? " rd-btn--dark" : ""}`, type: "button", "data-status": action.status }, action.label));
  const failed = locked || tracker ? "" : unsentText(action.status);
  return h("div", { class: "rd-bar", role: "region", "aria-label": "Next step" },
    failed ? h("p", { class: "rd-bar__note" }, failed) : null,
    h("div", { class: "rd-bar__inner" },
      phone ? h("a", { class: "rd-bar__call", href: `tel:${phone}`, "aria-label": "Call the rider" }, icon("phone")) : null,
      locked ? dispatchLink("rd-bar__call", icon("whatsapp", "rd-icon--fill"), ["WhatsApp dispatch", dispatchIs("name")].filter(Boolean).join(", ")) : null,
      button));
}

function draw() {
  const ride = state.ride;
  if (!ride) return;
  keepSheet(sheetOf(ride, state.timeline), liveEnd(ride));
  if (unread(ride)) return statementView();
  if (share.perm === "unsent" && agreedNow(ride)) share.perm = "";
  const fresh = Boolean(noticeOf(ride)) && !share.perm;
  if (fresh) share.perm = "ask";
  trackerSettle(ride);
  if (trackerHeard(ride)) track.went = 0;
  track.sig = trackerSig(ride);
  const lock = stepsLocked(ride);
  const first = lock ? Boolean((trackerOf(ride) || {}).set) && !trackerHeard(ride) : trackerNeeded(ride);
  state.drawn = dayKey(Date.now());
  const scroll = window.scrollY;
  const focusStatus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.status : "";
  const bar = nextBar(ride);
  const page = h("main", { class: `rd-ride${bar ? " rd-ride--bar" : ""}` },
    h("header", { class: "rd-top" }, brand(), h("span", { class: "rd-chip rd-chip--ref" }, `#${ride.ref}`)),
    lock ? shareCard(ride) : null,
    first ? trackerCard(ride) : null,
    changedBanner(ride),
    hero(ride),
    remindLine(ride),
    lock ? null : shareCard(ride),
    first ? null : trackerCard(ride),
    tripCard(ride),
    messageCard(ride),
    routeCard(ride),
    riderCard(ride),
    detailsCard(ride),
    goButtons(ride),
    h("footer", { class: "rd-foot" },
      h("p", {}, icon("shield"), h("span", {}, `After Ride Completed this link shows only the trip sheet, for 48 hours. If the ride is not completed, it closes ${midDay(ride.ends_at)} at ${time(ride.ends_at)}.${toDate(ride.ends_at).getTime() - Date.now() > LINK_DAYS * DAY_MS ? " It also stops if you do not open it for 7 days." : ""}`)),
      dispatchLine("rd-foot__dispatch") || chatLine("", null)));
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
  document.body.classList.toggle("rd-has-note", Boolean(document.querySelector(".rd-bar__note")));
  window.scrollTo(0, scroll);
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
  permTell(ride);
  trackerAwake(ride);
  if (fresh) permStart();
}

function tick() {
  if (state.view === "ride" && state.ride && !sheetClose && newDay()) return draw();
  farSweep();
  trackerTick();
  const el = document.querySelector("[data-rel]");
  if (el && state.ride) el.textContent = relative(state.ride.starts_at);
}

const CHANGED_TEXT = "Dispatch changed this ride";
const changedSince = (was, now) => Boolean(changedOf(now)) && (changedOf(was) || {}).at !== changedOf(now).at;

function movedText(was, now) {
  const reached = STEPS.indexOf(now);
  if (reached < STEPS.indexOf(was)) return `Dispatch took a step back. Your next step is ${ACTIONS[reached].label}.`;
  return (stampOf(state.timeline, now) || {}).by === "driver" ? `${ACTIONS[reached - 1].label} sent to dispatch` : `Dispatch marked ${CHIP[now]}`;
}

function takeRide({ result, at }) {
  const before = JSON.stringify([state.ride, state.timeline, state.told, state.said, state.dispatch]);
  const old = state.ride;
  const wasOpen = openUntil(old);
  state.ride = result.ride;
  if (!openUntil(state.ride)) delete state.ride.company;
  track.at = at;
  state.timeline = Array.isArray(result.timeline) ? result.timeline : [];
  const news = toldTake(result.told, state.ride);
  state.said = result.said === true;
  state.dispatch = contactOf(result);
  const moved = old.status !== state.ride.status;
  if (moved) Object.assign(state, { far: null, unsent: "", hold: Date.now() + HOLD_MS });
  if (JSON.stringify([state.ride, state.timeline, state.told, state.said, state.dispatch]) === before && !newDay() && track.sig === trackerSig(state.ride)) return;
  draw();
  const nowOpen = openUntil(state.ride);
  if (moved) toast(movedText(old.status, state.ride.status));
  else if (changedSince(old, state.ride)) toast(CHANGED_TEXT);
  else if (nowOpen !== wasOpen) toast(nowOpen ? unlockText(nowOpen) : LOCKED_TEXT);
  else if (news) toast(news.text, news.warn ? "rd-toast--warn" : "");
}

async function refresh() {
  if (state.refreshing || state.busy || state.view !== "ride" || (sheetClose && !viewShut)) return;
  state.refreshing = true;
  const gen = state.gen;
  try {
    const guest = guestId();
    const result = await api("ride", guest ? { guest } : {});
    if (gen !== state.gen || guest !== guestId() || !state.ride) return;
    if (result && result.state === "finished") return showFinished(result);
    if (!result || result.state !== "live") return closedNotice();
    state.seen = Date.now();
    track.lost = false;
    const fresh = { result, gen, at: Date.now() };
    if (!viewShut) return takeRide(fresh);
    const known = state.kept ? state.kept.result.ride : state.ride;
    state.kept = fresh;
    pdfOff(result.ride);
    unlockSync(result.ride);
    if (changedSince(known, result.ride)) toast(CHANGED_TEXT);
  } catch (err) {
    if (closedFailure(err)) await closedNotice();
    else if (err.code === "drivers-off") notice("off");
    else {
      track.lost = true;
      trackerTick();
    }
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
      state.dispatch = contactOf(result);
    }
    if (result && result.state === "finished") return showFinished(result);
    if (!result || result.state !== "live") return closedNotice();
    state.seen = Date.now();
    state.ride = result.ride;
    Object.assign(track, { at: Date.now(), lost: false });
    state.timeline = Array.isArray(result.timeline) ? result.timeline : [];
    Object.assign(state, { told: result.told || {}, said: result.said === true });
    draw();
    if (state.view === "ride") startTimers();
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
  if (awake.share && !awake.lock) wakeUp(true);
  const target = event.target.closest ? event.target.closest("[data-status], [data-sure], [data-sign], [data-trip], [data-ok], [data-pdf], [data-share], [data-track]") : null;
  if (!target || target.disabled) return;
  if (target.hasAttribute("data-pdf")) return savePdf(target);
  if (target.dataset.share === "read") return showStatement();
  if (target.hasAttribute("data-track")) return trackerTap(target.dataset.track);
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
  if (target.dataset.share === "over") return rideOver();
  if (target.dataset.share === "send") return statementAgain();
  if (target.hasAttribute("data-share")) return location.reload();
  if (target.hasAttribute("data-sign")) return showSign(target.dataset.sign, target);
  if (target.hasAttribute("data-sure")) return void mark(ACTIONS.find((item) => item.status === "arrived"), target, true);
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
  permBack();
  trackerBack();
  statementAgain();
});
const crashed = () => {
  if (!state.view) failed(new Failure("page", 0));
};
window.addEventListener("error", crashed);
window.addEventListener("unhandledrejection", crashed);
window.addEventListener("online", statementAgain);
window.addEventListener("online", () => (state.view === "error" ? start() : state.view === "saved" ? retrySaved() : refresh()));
window.addEventListener("hashchange", () => {
  clearTimeout(state.lockTimer);
  state.lockTimer = 0;
  state.stale = false;
  state.ride = null;
  Object.assign(state, { told: {}, far: null, said: false, unsent: "", kept: null, dispatch: null });
  shareReset();
  closeSheet();
  forgetFinished();
  start();
});

pruneSheets();
start();
})();
