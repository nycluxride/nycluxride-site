(() => {
"use strict";

const TZ = "America/New_York";
const SVG = "http://www.w3.org/2000/svg";
const STAFF_ROLES = ["owner", "dispatcher"];
const API_MS = 20000;
const AGAIN_MS = 4000;
const STEPS = ["assigned", "on_the_way", "arrived", "onboard", "completed"];
const LIVE = ["on_the_way", "arrived", "onboard"];
const STATUS = {
  assigned: "Assigned",
  on_the_way: "On the way",
  arrived: "On location",
  onboard: "Passenger onboard",
  completed: "Ride completed",
  cancelled: "Reassigned",
};
const STEP_LABEL = { assigned: "Assigned", on_the_way: "On the way", arrived: "On location", onboard: "Onboard", completed: "Completed" };
const SERVICE = { airport: "Airport transfer", distance: "Point to point", hourly: "By the hour" };
const AIRPORTS = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro", hpn: "Westchester", isp: "Islip" };
const airportName = (zone, text) => AIRPORTS[zone] || (/\(([A-Z]{3})\)/.exec(String(text || "")) || [])[1] || "";
const AIRLINES = { aal: "aa", aar: "oz", aca: "ac", aea: "ux", afr: "af", aic: "ai", amx: "am", ana: "nh", anz: "nz", arg: "ar", asa: "as", aua: "os", ava: "av", baw: "ba", bel: "sn", bwa: "bw", cal: "ci", cay: "kx", cca: "ca", ces: "mu", cmp: "cm", cpa: "cx", csn: "cz", dal: "dl", dlh: "lh", ein: "ei", ely: "ly", etd: "ey", eth: "et", eva: "br", fbu: "bf", fft: "f9", fin: "ay", hal: "ha", ibe: "ib", ice: "fi", ity: "az", jal: "jl", jbu: "b6", kac: "ku", kal: "ke", klm: "kl", kqa: "kq", lan: "la", lot: "lo", msr: "ms", nks: "nk", pal: "pr", poe: "pd", qfa: "qf", qtr: "qr", ram: "at", rja: "rj", sas: "sk", sia: "sq", sva: "sv", swa: "wn", swr: "lx", tap: "tp", thy: "tk", uae: "ek", ual: "ua", vir: "vs", voi: "y4", wja: "ws" };
const CONTACT = { whatsapp: "WhatsApp", text: "Text", call: "Call", email: "Email", phone: "Phone" };
const ENDED = {
  completed: "Driver link closed after Ride Completed",
  replaced: "Old driver link stopped",
  reassigned: "Driver link stopped, new driver",
  unassigned: "Driver link stopped",
  "driver-off": "Driver link stopped, driver turned off",
  refunded: "Driver link stopped, booking refunded",
  cancelled: "Driver link stopped, booking cancelled",
  "ride-changed": "Driver link stopped, return removed",
};
const SENT_TO = { rider: "the rider", passenger: "the passenger" };
const SENT_BY = {
  email: (to) => `Driver details emailed to ${to}`,
  text: (to) => `Text with driver details opened for ${to}`,
  whatsapp: (to) => `WhatsApp with driver details opened for ${to}`,
  call: () => "Rider told the driver details",
};
const sentText = (e) => (SENT_BY[e.detail && e.detail.channel] || SENT_BY.text)(SENT_TO[e.detail && e.detail.to] || SENT_TO.rider);
const MESSAGE_STEPS = ["assigned", "on_the_way", "arrived"];
const LINK_DAYS = 6;
const OLD_HOURS = 48;
const UNLOCK_MINUTES = 30;
const EVENT_TEXT = {
  booked: (e) => (e.detail && e.detail.source === "import" ? "Imported from Stripe" : e.detail && e.detail.source === "manual" ? "Manual booking" : "Booked and paid on the website"),
  price_noted: (e) => (e.detail && e.detail.text) || "Price set",
  updated: (e) => (e.detail && e.detail.rider ? (e.detail.rider === "sent" ? "Rider emailed the new details" : "Rider email not sent") : e.detail && e.detail.fields ? (e.detail.record ? "Record fixed" : "Ride changed") : "Booking details updated"),
  refunded: () => "Refunded in full",
  cancelled: (e) => {
    const d = e.detail || {};
    if (Number.isInteger(d.kept_cents)) return d.kept_cents > 0 ? `Booking cancelled, ${money(d.kept_cents)} kept` : "Booking cancelled";
    return d.source === "manual" ? "Booking cancelled" : "Booking cancelled, fee kept";
  },
  assigned: (e) => `${e.driver || "Driver"} assigned`,
  unassigned: (e) => `${e.driver || "Driver"} taken off this ride`,
  link_issued: (e) => (e.detail && e.detail.n > 1 ? "New driver link made, the old one stopped" : "Driver link made"),
  code_issued: () => "New code made for the driver link, the old code stopped",
  code_failed: () => "Wrong code entered on the driver link",
  signed_in: (e) => `${e.driver || "Driver"} opened the ride`,
  status: (e) => `${STATUS[e.status] || "Status changed"}${checkText(e.detail && e.detail.check)}`,
  step_far: (e) => (e.status === "completed" ? `Ride completed ${gapText(e.detail, "the drop-off")}` : `${e.detail.said ? "Said he is at the pickup, car" : "Tapped On location"} ${gapText(e.detail)}. It did not count`),
  rider_notice: noticeText,
  access_ended: (e) => ENDED[e.detail && e.detail.reason] || "Driver link closed",
  reset: (e) => `Reset to ${STATUS[e.status] || "an earlier step"} from ${STATUS[e.detail && e.detail.from] || "a later step"}`,
  details_sent: sentText,
  sheet_unlocked: (e) => `Trip sheet unlocked for ${e.driver || "the driver"} until ${time(e.detail.until)}`,
  sheet_locked: (e) => `Trip sheet locked again for ${e.driver || "the driver"}`,
  tracking_off: (e) => (e.actor_role === "system" ? "Rider turned tracking off" : "Tracking turned off for the rider"),
  tracking_on: () => "Rider turned tracking on",
  location_agreed: (e) => `${e.driver || "The driver"} ${Number(e.detail && e.detail.version) >= 3 ? "read the location statement" : "agreed to share location"}`,
  location_declined: (e) => `${e.driver || "The driver"} chose not to share location`,
  tracker_set: (e) => `Tracker app set up on ${TRACK_ON[e.detail && e.detail.phone] || "a phone"}`,
  tracker_ended: (e) => `Tracker app turned off, ${trackerEnd(e.detail && e.detail.why, firstName(e.driver) || "the driver", e.actor)}`,
  tracker_offered: (e) => (e.detail && e.detail.other ? `${e.driver || "The driver"} says he uses the tracker app for another company` : "Tracker app offered"),
  tracker_free: (e) => (e.detail && e.detail.on ? "This ride may go without the tracker app" : "This ride needs the tracker app again"),
};
const TRACK_ON = { iphone: "an iPhone", android: "an Android phone" };
const TRACK_END = {
  staff: (name, by) => `ended by ${by || "dispatch"}`, link: () => "the ride link it came from ended", "driver-off": (name) => `${name} was turned off`,
  old: () => "60 days old, he sets it up again", driver: (name) => `${name} uses it for another company`, new: () => "a new phone took over", unused: () => "it was never used",
};
const trackerEnd = (why, name, by) => (TRACK_END[why] ? TRACK_END[why](name, by) : "it ended");
const ERRORS = {
  network: "No connection. Check the internet and try again.",
  "wrong-login": "That email and password did not match.",
  "not-staff": "This login does not have portal access.",
  "slow-down": "Too many tries. Wait a minute and try again.",
  forbidden: "You do not have access to that.",
  "not-found": "That record was not found.",
  "bad-id": "That record was not found.",
  "tlc-taken": "Another driver already has this TLC license number.",
  invalid: "Check the phone numbers, the TLC license number, the plate and the car.",
  "no-email": "This booking has no email. Send it by text or WhatsApp.",
  "already-sent": "The rider got this email a few minutes ago.",
  "bad-channel": "That way of sending is not available.",
  "booking-closed": "This booking was refunded or cancelled, so it cannot be changed.",
  "driver-unavailable": "That driver is turned off.",
  "leg-completed": "This ride is already completed.",
  "leg-closed": "This ride is closed.",
  "leg-changed": "Someone else changed this ride just now. Check it and try again.",
  "no-link": "This ride has no open driver link. Make a new driver link.",
  "tracker-off": "This ride does not need the tracker app now. Open it again.",
  "link-locked": "The link is locked after 5 wrong codes. Make a new driver link.",
  "link-used": "The driver already opened this link. To open it on another phone, make a new driver link.",
  "leg-old": "This ride was more than 2 days ago. Complete it instead.",
  "code-again": "The old code may have stopped. Press Send code again.",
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
  "prices-changed": "Someone else changed prices just now. Check the new prices and try again.",
  "prices-bad": "Check the prices and try again.",
  "prices-busy": "Too many price changes this hour. Try again later.",
  "prices-off": "Prices are not on yet.",
  "portal-updated": "The portal was updated. Reload to see every price.",
  "checks-busy": "Too many checks. Wait a minute and try again.",
  "check-bad": "Check the trip and try again.",
  busy: "The route service is busy. Try again in a minute.",
  "code-changed": "Someone else changed this code just now. Check it and try again.",
  "code-taken": "Another code already uses these letters. Pick other letters.",
  "code-locked": "This code has been used, so its letters cannot change.",
  "codes-busy": "Too many code changes this hour. Try again later.",
  "code-used": "This code has been used, so it cannot be deleted. Pause it instead.",
  "code-bad": "Check the code and try again.",
  "no-change": "Nothing changed.",
  "no-change-reset": "These are already the starting prices.",
  "type-stop": "Type STOP to take the site offline.",
  "need-password": "Enter your password.",
  "stop-wait": "Too many tries. Wait 10 minutes and try again.",
  "stop-failed": "Vercel did not take the site offline. The site is still online. Try again in a minute.",
  "booking-changed": "Someone else changed this ride just now. Check it and try again.",
  "edit-bad": "Check the changes and try again.",
  "edit-invalid": "Check the names, the phone numbers and the email.",
  "return-before": "The return must be after the pickup.",
  "place-pick": "Pick the address from the list.",
  "price-changed": "Someone else changed the price just now. Check it and try again.",
  "price-bad": "The lowest price is $1.00.",
  "price-busy": "A pay link or refund is still open. Wait a minute and try again.",
  "seats-many": "There are more child seats than passengers.",
  flight: "Check the flight number, like DL 401.",
  "bad-date": "Check the date and time.",
  "edits-off": "Ride changes are not on yet.",
  "confirm-needed": "This ride is done. Check the price and try again.",
  "no-key": "Stripe is not set up, so Automatic is off.",
  "no-refunds": "Stripe cannot make refunds with the key the site has. Ask Ali to add Refunds to the Stripe key.",
  stripe: "Stripe did not answer. Try again in a minute.",
  "settings-changed": "Someone else changed this setting just now. Check it and try again.",
  "refund-high": "That is more than the rider paid.",
  "manual-off": "New booking is not on yet.",
  "new-past": "A ride that started more than 2 hours ago cannot be added.",
  "manual-past": "That time is more than 2 hours ago. If the ride happened, complete it first.",
  "phone-bad": "Check the mobile. Outside the US, start with + and the country code, like +44 7700 900123.",
  "paid-high": "Paid already is more than the price.",
  "new-bad": "Check the booking and try again.",
  "new-busy": "Too many new bookings this hour. Try again later.",
  "no-sheet": "The driver link is closed, so the driver's phone has no trip sheet to unlock.",
};

const formats = {
  time: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
  day: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }),
  longDay: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }),
  dayKey: new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }),
  hour: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }),
  month: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "long" }),
  date: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }),
  stamp: new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "2-digit", day: "2-digit", year: "2-digit", hour: "numeric", minute: "2-digit", timeZoneName: "short" }),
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
const phoneFull = (value) => {
  const n = digits(value);
  return /^\s*(\+|00|011)/.test(value) ? n.length >= 8 : n.length === 10 || (n.length === 11 && n[0] === "1");
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "NL";
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
const place = (value) => String(value || "").replace(/, USA$/, "");
const TERMINAL_TEXT = /\bterminal\s*([1-9]|[a-e])\b|\bt([1-9])\b/i;
const TERMINAL_WORDS = / (?:terminal ?([1-9a-e])|t([1-9]))(?= |$)/;
const placeKey = (text) => String(text || "").normalize("NFKC").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9' ]/g, " ").replace(/ +/g, " ").trim();
const terminalOf = (text) => {
  const hit = TERMINAL_WORDS.exec(` ${placeKey(text)}`);
  return hit ? (hit[1] || hit[2]).toUpperCase() : "";
};
const terminalFree = (text) => ` ${placeKey(text)}`.replace(TERMINAL_WORDS, "").trim();
function withTerminal(text, terminal) {
  const value = String(text || "").trim();
  const hit = TERMINAL_TEXT.exec(value);
  if (!hit) return terminal ? `${value}, Terminal ${terminal}` : value;
  const before = value.slice(0, hit.index);
  const after = value.slice(hit.index + hit[0].length);
  if (terminal) return `${before}Terminal ${terminal}${after}`;
  return /,\s*$/.test(before) ? before.replace(/,\s*$/, "") + after : before ? before.replace(/\s+$/, "") + after : after.replace(/^[\s,]+/, "");
}
const terminalText = (b, end) => {
  const found = b.terminals && b.terminals[end];
  return found ? (found.terminal ? `${AIRPORTS[found.airport]} Terminal ${found.terminal}` : "Terminal not set") : "";
};
function terminalLine(b, end) {
  const text = terminalText(b, end);
  return text ? h("b", { class: `route__term${b.terminals[end].terminal ? "" : " is-unset"}` }, text) : null;
}
const flightCode = (flight) => String(flight).replace(/[\s-]+/g, "").toLowerCase().replace(/^([a-z]\d|\d[a-z]|[a-z]{2,3})0+(?=\d)/, "$1").replace(/^[a-z]{3}(?=\d)/, (airline) => AIRLINES[airline] || airline);
const flightLink = (flight) => `https://www.flightradar24.com/data/flights/${encodeURIComponent(flightCode(flight))}`;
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

const rootStyle = getComputedStyle(document.documentElement);
const ms = (name) => parseFloat(rootStyle.getPropertyValue(name)) || 0;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const canMove = () => Boolean(document.startViewTransition) && !calm.matches && !document.hidden;
let moving = null;

function swap(update, types = []) {
  const run = () => {
    try {
      update();
    } catch (err) {
      setTimeout(() => {
        throw err;
      });
    }
  };
  if (!canMove()) {
    run();
    return null;
  }
  if (moving) moving.skipTransition();
  let vt;
  try {
    vt = document.startViewTransition({ update: run, types });
  } catch {
    vt = document.startViewTransition(run);
  }
  moving = vt;
  vt.ready.catch(() => {});
  vt.finished.catch(() => {}).then(() => {
    if (moving === vt) moving = null;
  });
  return vt;
}

let held = null;
for (const type of ["pointerdown", "mousedown"]) {
  document.addEventListener(type, (event) => {
    if (type === "mousedown" && held && event.timeStamp - held.t < 800) return;
    const root = event.target === document.documentElement;
    held = { x: event.clientX, y: event.clientY, down: root ? null : event.target, t: event.timeStamp };
    if (moving && root) moving.skipTransition();
  }, { capture: true, passive: true });
}
document.addEventListener("click", (event) => {
  const press = held;
  held = null;
  if (!press || event.target !== document.documentElement) return;
  const el = (press.down && press.down.isConnected ? press.down : null) || document.elementFromPoint(press.x, press.y);
  const target = el && el.closest("a[href],button,input,select,label,[role=switch]");
  if (target) target.click();
}, true);

const inView = (el) => {
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.bottom > -120 && box.top < window.innerHeight + 120;
};

function flip(nodes, mutate) {
  if (calm.matches) return mutate();
  const list = [...nodes].filter((el) => el.isConnected && inView(el)).slice(0, 40);
  const before = new Map(list.map((el) => [el, el.getBoundingClientRect().top]));
  mutate();
  for (const [el, top] of before) {
    if (!el.isConnected) continue;
    const dy = top - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: ms("--t-move"), easing: "cubic-bezier(.16,1,.3,1)" });
  }
}

function pending(show) {
  let shownAt = 0;
  const timer = setTimeout(() => {
    shownAt = performance.now();
    show();
  }, ms("--wait-busy"));
  return () => new Promise((resolve) => {
    clearTimeout(timer);
    if (!shownAt) return resolve(false);
    setTimeout(() => resolve(true), Math.max(0, ms("--hold-busy") - (performance.now() - shownAt)));
  });
}

function busy(button) {
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  const stop = pending(() => button.classList.add("is-busy"));
  return async ({ reset = true } = {}) => {
    await stop();
    if (!reset) return;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.classList.remove("is-busy");
  };
}

function reveal(box, open, done) {
  const run = (shows.get(box) || 0) + 1;
  shows.set(box, run);
  const finish = () => {
    if (shows.get(box) !== run) return;
    box.classList.remove("is-moving");
    if (!open) box.hidden = true;
    if (done) done();
  };
  if (open) {
    box.hidden = false;
    void box.offsetWidth;
  }
  if (calm.matches) {
    box.classList.toggle("is-open", open);
    return finish();
  }
  box.classList.add("is-moving");
  box.classList.toggle("is-open", open);
  const end = (event) => {
    if (event.target !== box) return;
    box.removeEventListener("transitionend", end);
    finish();
  };
  box.addEventListener("transitionend", end);
  setTimeout(finish, 250);
}
const shows = new WeakMap();

function revealBox(...kids) {
  return h("div", { class: "reveal", hidden: true }, h("div", { class: "reveal__in" }, kids));
}

const PRESS = ".btn,.icon-btn,.nav a,.tabbar a,.seg button,.pills button,.ride,a.stat,a.persona,.link,.back,.check,.pass__toggle,.who__btn,.menu__item,.tile,.mday,.dock__btn,.slot,.needs__row,.slot__driver,.slot__call,.tag,.chip[type],.fold,.mgrid__step";
const CARD = ".ride,a.stat,a.persona";
let touched = -Infinity;
function press(event, ends) {
  const el = event.target.closest && event.target.closest(PRESS);
  if (!el || el.disabled || el.getAttribute("aria-disabled") === "true" || el.getAttribute("aria-busy") === "true") return;
  el.classList.add("is-pressed");
  const off = () => {
    if (!el.classList.contains("is-held")) el.classList.remove("is-pressed");
    for (const type of ends) el.removeEventListener(type, off);
  };
  for (const type of ends) el.addEventListener(type, off, { passive: true });
}
document.addEventListener("pointerdown", (event) => {
  for (const el of document.querySelectorAll(".is-held")) el.classList.remove("is-pressed", "is-held");
  if (event.pointerType === "touch") touched = event.timeStamp;
  press(event, ["pointerup", "pointercancel", "pointerleave"]);
}, { passive: true });
document.addEventListener("mousedown", (event) => {
  if (event.timeStamp - touched > 1000) press(event, ["mouseup", "mouseleave"]);
}, { passive: true });
document.addEventListener("click", (event) => {
  const card = event.target.closest && event.target.closest(CARD);
  if (!card || !card.matches("a[href^='#/']") || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  card.classList.add("is-pressed", "is-held");
});

const RUNTIME = ["is-pressed", "is-held", "is-paused", "is-new", "row-in", "row-fade", "chip-in", "mark-in", "is-entering", "is-stale", "is-live"];
function bare(el) {
  const copy = el.cloneNode(true);
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    node.removeAttribute("style");
    if (node.classList.length) node.classList.remove(...RUNTIME);
    if (node.getAttribute("class") === "") node.removeAttribute("class");
  }
  return copy;
}
const same = (a, b) => bare(a).isEqualNode(bare(b));

function syncAttrs(from, to) {
  const kept = RUNTIME.filter((name) => from.classList.contains(name));
  for (const { name } of [...from.attributes]) if (name !== "style" && !to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  if (kept.length) from.classList.add(...kept);
}

function morph(from, to, added) {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) {
    from.replaceWith(to);
    if (to.nodeType === 1) added.push(to);
    return to;
  }
  if (from.nodeType !== 1) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return from;
  }
  const before = from.getAttribute("class") || "";
  syncAttrs(from, to);
  if (before !== (from.getAttribute("class") || "")) added.changed.push([from, before]);
  const was = [...from.childNodes];
  const next = [...to.childNodes];
  next.forEach((node, i) => {
    if (was[i]) morph(was[i], node, added);
    else {
      from.append(node);
      if (node.nodeType === 1) added.push(node);
    }
  });
  for (const node of was.slice(next.length)) node.remove();
  return from;
}

const keyOf = (el) => (el.dataset && el.dataset.key ? `#${el.dataset.key}` : `${el.tagName}.${el.classList[0] || ""}#${el.id || el.getAttribute("aria-labelledby") || ""}`);

function reconcile(parent, kids, out) {
  const old = [...parent.children];
  const used = new Set();
  const placed = kids.filter(Boolean).map((next) => {
    const key = keyOf(next);
    const prev = old.find((el) => !used.has(el) && keyOf(el) === key);
    if (!prev) {
      out.added.push(next);
      return next;
    }
    used.add(prev);
    if (same(prev, next)) return prev;
    if (next.querySelector("[data-key]")) {
      syncAttrs(prev, next);
      reconcile(prev, [...next.children], out);
      return prev;
    }
    for (const part of next.querySelectorAll("[data-keep]")) {
      const twin = prev.querySelector(`[data-keep="${part.dataset.keep}"]`);
      if (!twin) continue;
      const added = Object.assign([], { changed: [] });
      morph(twin, part, added);
      part.replaceWith(twin);
      out.kept.push([twin, added]);
    }
    prev.replaceWith(next);
    out.replaced.push([prev, next]);
    return next;
  });
  for (const el of old) {
    if (used.has(el)) continue;
    el.remove();
    out.removed.push(el);
  }
  placed.forEach((el, i) => {
    if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] || null);
  });
}

const leafRows = (root) => [...root.querySelectorAll("[data-key]")].filter((el) => !el.querySelector("[data-key]"));
const rowName = (el) => `row-${el.dataset.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;

function nameRows(root, tagged) {
  let count = 0;
  for (const el of leafRows(root)) {
    if (count >= 12) break;
    if (!inView(el)) continue;
    count += 1;
    el.style.setProperty("view-transition-name", rowName(el));
    tagged.push(el);
  }
}

function unname(tagged) {
  for (const el of tagged) {
    el.style.removeProperty("view-transition-name");
    if (el.getAttribute("style") === "") el.removeAttribute("style");
  }
}

function freshRow(row, known) {
  if (!known) return false;
  const link = row.matches("a[href^='#/booking/']") ? row : row.matches(".agenda__row") ? row.querySelector("a[href^='#/booking/']") : null;
  return Boolean(link) && !known.has(link.getAttribute("href"));
}

function enterRows(nodes, { known = null } = {}) {
  let n = 0;
  for (const node of nodes) {
    const rows = node.matches("[data-key]") && !node.querySelector("[data-key]") ? [node] : leafRows(node);
    for (const row of rows) {
      if (freshRow(row, known)) row.classList.add("is-new");
      else row.classList.add("row-in");
      if (n < 6) row.style.setProperty("animation-delay", `${n * ms("--stagger")}ms`);
      n += 1;
    }
  }
}

function patch(root, kids, { known = null, after = null, move = true, vt = true } = {}) {
  const key = focusKey();
  const animated = move && vt && canMove() && root.isConnected;
  const tagged = [];
  if (animated) nameRows(root, tagged);
  const rows = !animated && move && root.isConnected ? leafRows(root) : null;
  const run = () => {
    const out = { added: [], removed: [], replaced: [], kept: [] };
    const mutate = () => reconcile(root, kids, out);
    if (rows) flip(rows, mutate);
    else mutate();
    if (animated) {
      for (const el of leafRows(root)) {
        if (tagged.length >= 24) break;
        if (!el.style.getPropertyValue("view-transition-name") && inView(el)) {
          el.style.setProperty("view-transition-name", rowName(el));
          tagged.push(el);
        }
      }
      if (known) for (const node of out.added) for (const row of [node, ...leafRows(node)]) if (freshRow(row, known)) row.classList.add("is-new");
    } else if (move) enterRows(out.added, { known });
    if (key && !root.contains(document.activeElement)) refocus(root, key);
    if (after) after(out);
  };
  if (!animated) return run();
  const moved = swap(run, ["list"]);
  if (moved) moved.finished.catch(() => {}).then(() => unname(tagged));
  else unname(tagged);
}

const liveChips = new Set();
const liveWatch = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  for (const entry of entries) entry.target.classList.toggle("is-paused", !entry.isIntersecting);
}) : null;
function watchLive(root) {
  if (!liveWatch) return;
  for (const chip of liveChips) {
    if (chip.isConnected) continue;
    liveWatch.unobserve(chip);
    liveChips.delete(chip);
  }
  for (const chip of root.querySelectorAll(".chip--live")) {
    if (liveChips.has(chip)) continue;
    liveChips.add(chip);
    liveWatch.observe(chip);
  }
}

const app = document.getElementById("app");
const live = document.getElementById("live");
const session = { me: null, open: null, flags: 0, seen: 0, refresh: null, teardown: null, list: "#/bookings" };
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
      signal: AbortSignal.timeout(API_MS),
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
  if (leg.state === "refunded" || leg.state === "cancelled") return "refunded";
  if (!leg.assignment_id) return "open";
  if (leg.status === "completed") return "completed";
  if (leg.access_ends_at && Date.parse(leg.access_ends_at) <= Date.now()) return "unclosed";
  if (leg.driver_active === false) return "driver-off";
  return leg.status;
}

const offWord = (x) => (x.state === "cancelled" ? "Cancelled" : "Refunded");

const span = (ms) => {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
};

const longSpan = (ms) => {
  const minutes = Math.max(0, Math.round(ms / 60000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
};

const stamp = (value) => (dayKey(value) === todayKey() ? time(value) : `${shortWhen(value)} ${time(value)}`);
const hasLink = (leg) => Boolean(leg.link_issued_at) && leg.link_live !== false;

const STALE_MS = 3 * 60000;
const ROUGH_MS = 5 * 60000;
const LATE_MS = 60 * 60000;
const KEPT = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" });
const feetOf = (meters) => (meters * 3.28084 <= 1000 ? `${Math.round(meters * 3.28084)} ft` : `${(meters / 1609.344).toFixed(1)} mi`);
const AIR = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro Airport", hpn: "Westchester County Airport", isp: "Long Island MacArthur Airport", swf: "New York Stewart Airport", frg: "Republic Airport" };
const TERMINALS = ["jfk", "lga", "ewr"];
const SPOT = { terminals: (name) => `at the ${name} terminals`, lot: (name) => `in the ${name} waiting lot`, rental: (name) => `at the ${name} rental car station`, private: (name) => `at the private terminal in ${name}` };
const airText = (code) => (TERMINALS.includes(code) ? `the ${AIR[code]} terminals` : AIR[code]);
const gapText = (x, end = "the pickup") => `${feetOf(x.meters)} from ${(x.airport && airText(x.airport)) || end}`;
const spotText = (x) => (!x.airport ? (x.meters < 10 ? "at the pickup" : gapText(x)) : SPOT[x.spot] ? SPOT[x.spot](AIR[x.airport]) : `at ${airText(x.airport)}`);
const OPEN_CHECK = ["no-fix", "rough", "far"];
const SEEN_MS = 120000;
const CAR_MS = 10 * 60000;
const UNCHECKED = { "no-fix": ", not confirmed, no location from the phone", rough: ", not confirmed, rough location only", "gps-off": ", not checked, Live GPS was off", "tracking-off": ", not checked, the rider turned tracking off", "no-place": ", not checked, the pickup is not on the map", off: ", not checked" };
function checkText(check) {
  if (!check) return "";
  if (check.result === "near") return `, ${spotText(check)}${check.age >= 60 ? ` ${Math.round(check.age / 60)} min before the tap` : ""}`;
  if (check.result === "far") return `, not confirmed, the car was ${gapText(check)}`;
  if (check.result === "staff") return `${check.meters ? `, car ${gapText(check)}` : ""}${check.quiet ? ", rider not told" : ""}`;
  return UNCHECKED[check.result] || "";
}
const NOTICE_STEP = { on_the_way: "driver on the way", arrived: "driver has arrived" };
const NOTICE_WHY = {
  "no-fix": "waiting, no location from the driver's phone", rough: "waiting, rough location only", far: "waiting, the car was not at the pickup", quiet: "not sent, marked without telling the rider", "no-answer": "may not have gone out", "not-delivered": "not delivered", number: "not sent, this number takes no texts", stopped: "not sent, this number stopped our texts",
  test: "not sent, the owner's test ride", "no-email": "not sent, no email on the booking", early: "not sent, more than 3 hours before pickup", past: "not sent, over 1 hour after pickup", off: "not sent, email is off here", reset: "not sent, the ride was reset",
  cancelled: "not sent, the booking was cancelled", "driver-changed": "not sent, the driver changed", "next-step": "not sent, the next step came first", "by-hand": "not sent, told by phone", abroad: "not sent, texts go to US and Canada numbers only",
};
const NOTICE_STATE = { sent: "sent", delivered: "delivered", due: "sending", sending: "sending", retry: "not sent yet, trying again" };
function noticeText({ detail: n }) {
  if (n.channel === "call") return `Rider told by phone, ${NOTICE_STEP[n.step]}`;
  return `${n.to === "passenger" ? "Passenger" : "Rider"} ${n.channel}, ${NOTICE_STEP[n.step]}: ${NOTICE_STATE[n.state] || NOTICE_WHY[n.why] || "not sent"}${n.car ? `, car ${feetOf(n.car)} away` : ""}`;
}
const isHeld = (leg) => leg.status === "arrived" && ((leg.told || {}).arrived || {}).state === "held";
const carOut = (leg, now = Date.now()) => (leg.car && leg.car.out && now - Date.parse(leg.car.at) <= CAR_MS ? leg.car : null);
const farTap = (leg) => (leg.far && leg.far.step === "arrived" ? `Tapped On location ${gapText(leg.far)} at ${time(leg.far.at)}` : "");
function heldText(leg) {
  const first = firstName(leg.driver) || "the driver";
  const { why } = leg.told.arrived;
  const what = why === "far" ? `the car was ${gapText(leg.check || { meters: 0 })}` : `${why === "rough" ? "only a rough" : "no"} location from ${first}'s phone`;
  return [`On location not confirmed, ${what}`, leg.car ? `Last seen ${leg.car.near ? spotText(leg.car) : gapText(leg.car)} at ${time(leg.car.at)}` : "", "The rider was not notified", `Call ${first} first`].filter(Boolean).join(". ");
}
const SOFT_ALERTS = ["close-tap", "at-pickup", "still"];
function stepAlert(leg) {
  const first = firstName(leg.driver) || "The driver";
  if (leg.alert === "far-tap" || leg.alert === "close-tap") return farTap(leg);
  if (leg.alert === "says-there" && leg.said) return `${first} says he is at the pickup. At ${time(leg.said.at)} the car was ${leg.said.airport ? gapText(leg.said) : `${feetOf(leg.said.meters)} away`}`;
  if (leg.alert === "at-pickup") return "The car is at the pickup, On location is not tapped";
  if (leg.alert === "still" || leg.alert === "not-moved") return `On the way since ${time(leg.status_at)}, but the car has not moved`;
  if (leg.alert === "not-confirmed" && isHeld(leg)) return heldText(leg);
  if (leg.alert !== "left" || !leg.car) return "";
  const been = leg.check && (leg.check.result === "near" || leg.check.seen);
  return `${been ? `${first} left the pickup. The car is ${leg.car.airport ? gapText(leg.car) : `${feetOf(leg.car.meters)} away`}` : `On location, but the car is ${gapText(leg.car)}`}. If the rider is in the car, he needs to tap Passenger Onboard`;
}

const agoOf = (ms) => (ms < 60000 ? "just now" : `${span(ms)} ago`);
const mapsAt = (point) => `https://www.google.com/maps/search/?api=1&query=${point.lat},${point.lng}`;
const mapsTo = (point, text) => `https://www.google.com/maps/dir/?api=1&origin=${point.lat},${point.lng}&destination=${encodeURIComponent(text)}`;
const locationOf = (leg) => (session.locations && leg.assignment_id && session.locations[leg.assignment_id]) || null;

function boardWhere(loc, now = Date.now()) {
  if (!loc) return null;
  if (loc.rider_off) return { text: "Tracking off" };
  if (loc.notice !== "agreed") return { text: "Location not shared", alert: true };
  if (loc.mark && loc.mark.kind === "denied") return loc.mark.code === 1 ? { text: "Location is off", alert: true } : { text: "Cannot find its location" };
  if (loc.mark && loc.mark.kind === "paused") return { text: "Location paused" };
  if (!loc.last) return null;
  const age = now - Date.parse(loc.last.taken_at);
  return { text: age > STALE_MS ? `No location for ${span(age)}` : `Location ${agoOf(age)}` };
}

const trackingEnd = (b) => ((b && b.events) || []).filter((x) => x.kind === "tracking_off").at(-1);
const staffTrackingEnd = (e) => `${e.actor || "Dispatch"} turned tracking off at ${stamp(e.at)}`;

function trackingText(b) {
  const e = trackingEnd(b);
  const gone = "No location is shared on this ride, and what was saved is deleted.";
  if (!e) return `Tracking is off. ${gone}`;
  return `${e.actor_role === "system" ? `Rider turned tracking off at ${stamp(e.at)}` : staffTrackingEnd(e)}. ${gone}`;
}

const TRACK_LATE_MS = 5 * 60000;
const TRACK_NEW_MS = 12 * 3600000;
const TRACK_SOON_MS = 3 * 3600000;
const trackerOf = (leg) => leg.tracker || (leg.location && leg.location.tracker) || null;
const trackerLocked = (leg) => {
  const t = trackerOf(leg);
  return Boolean(t && t.required && leg.status === "assigned" && !leg.owner_ride && !t.free && !t.heard);
};

const offBefore = (first, at) => `Location was off on ${first}'s phone at ${time(at)}. His steps are locked until he turns it on`;

function trackerWhy(leg) {
  const t = trackerOf(leg);
  const first = firstName(leg.driver) || "The driver";
  if (t.other) return `${first} uses the tracker app for another company, so On the Way is locked for him`;
  if (t.set) return `${first} has not started the tracker app, so On the Way is locked for him`;
  return `${first} has not set up the tracker app, so On the Way is locked for him`;
}

function trackerRoad(loc, leg, now) {
  const t = loc.tracker;
  const first = firstName(leg.driver) || "The driver";
  if (!t || !LIVE.includes(leg.status)) return null;
  if (t.over_at) return { text: `The ride is still open. The app's places stopped counting at ${time(t.over_at)}. Is it over? Complete it.`, warn: true };
  if (t.place_at && loc.last && now - Date.parse(loc.last.taken_at) >= TRACK_LATE_MS) return { text: `No position since ${time(loc.last.taken_at)}. The tracker app stopped, or the phone has no signal. Message ${first}, and call if he does not answer in 5 minutes.`, warn: true };
  if (t.set && !t.place_at && !t.free && (leg.status !== "on_the_way" || now - Date.parse(leg.status_at) >= STALE_MS)) return { more: ` The tracker app is not on. Message ${first} to stop the car, open his ride page and tap Start the tracker.`, warn: true };
  return !t.set && !t.free && !t.place_at ? { more: ` ${first} has not set up the tracker app.` } : null;
}

function whereText(loc, leg, now = Date.now(), b = null) {
  const line = placeText(loc, leg, now, b);
  const road = loc.rider_off || loc.notice !== "agreed" || (loc.mark && loc.mark.kind === "denied") ? null : trackerRoad(loc, leg, now);
  if (!road) return line;
  return road.text ? road : { text: `${line.text}${road.more}`, warn: line.warn || road.warn };
}

function placeText(loc, leg, now = Date.now(), b = null) {
  const first = firstName(leg.driver) || "The driver";
  const t = loc.tracker;
  if (loc.rider_off) return { text: trackingText(b) };
  if (loc.notice === "declined") return { text: `${first} chose not to share location on this ride.`, warn: true };
  if (leg.status === "assigned" && !(loc.seen >= 3)) return { text: `${first} has not read the location statement yet. It shows when he opens his link.`, warn: Date.parse(leg.starts_at) - now <= LATE_MS };
  if (loc.notice !== "agreed") return { text: `${first} has not read the location statement yet. It shows when he opens his link.`, warn: true };
  if (leg.status === "assigned" && loc.mark && loc.mark.kind === "denied") return { text: `${offBefore(first, loc.mark.at)}.`, warn: true };
  if (leg.status === "assigned") return { text: `${first} read the location statement. Sharing starts when he taps On the Way.${!t || t.required ? "" : t.set ? " He has the tracker app." : " He has not set up the tracker app, so his location stops when he uses Google Maps."}` };
  if (loc.mark && loc.mark.kind === "denied" && loc.mark.code === 1) return { text: `Location is off on ${first}'s phone since ${time(loc.mark.at)}, so his steps are locked. ${loc.over_at ? `He says the ride was over at ${time(loc.over_at)}. Complete the ride here.` : "Call him, or mark the steps here."}`, warn: true };
  if (loc.mark && loc.mark.kind === "denied") return { text: `${first}'s phone could not find its location at ${time(loc.mark.at)}.` };
  if (loc.mark && loc.mark.kind === "paused") return { text: `Paused since ${time(loc.mark.at)}. The ride page is closed or in the background on ${first}'s phone.` };
  if (!loc.last) return { text: "Waiting for the first position." };
  const age = now - Date.parse(loc.last.taken_at);
  if (age > STALE_MS) return { text: `No position since ${time(loc.last.taken_at)}. The ride page may be closed, or the phone has no signal.` };
  if (loc.rough_since && now - Date.parse(loc.rough_since) >= ROUGH_MS) return { text: `Only a rough location from ${first}'s phone since ${time(loc.rough_since)}, within ${feetOf(loc.last.accuracy)}. Ask him to turn on Precise Location for his browser.`, warn: true };
  return { text: `${loc.last.source === "app" ? "Sharing from the tracker app" : "Sharing"}. Last position ${time(loc.last.taken_at)}, ${agoOf(age)}, within ${feetOf(loc.last.accuracy)}.${loc.last.accuracy > 1000 ? " Approximate only." : ""}` };
}

function trackerNotes(leg, now = Date.now()) {
  const t = leg.location && leg.location.tracker;
  if (!t) return [];
  const { apart, late } = t;
  return [
    t.set_at && now - Date.parse(t.set_at) < TRACK_NEW_MS && leg.status !== "completed" ? `Tracker app set up on a new phone ${time(t.set_at)}.` : "",
    leg.check && leg.check.source === "app" ? "On location was confirmed by the tracker app only." : "",
    apart ? `At ${time(apart.at)} the ride page and the tracker app were ${feetOf(apart.meters)} apart. One of them was wrong, or two phones were used.` : "",
    late ? `${plural(late.n, "place")} from ${time(late.from)} to ${time(late.to)} came in at ${time(late.got)}. They count less than places that come at once.` : "",
  ].filter(Boolean);
}

function trackerGate(leg, refresh) {
  const t = leg.location && leg.location.tracker;
  if (!t || !t.required || leg.status !== "assigned" || leg.owner_ride) return null;
  const first = firstName(leg.driver) || "the driver";
  const locked = trackerLocked(leg);
  const warn = locked && Date.parse(leg.starts_at) - Date.now() <= TRACK_SOON_MS;
  const text = t.free ? `This ride may go without the tracker app. ${t.free.by || "Dispatch"} allowed it at ${stamp(t.free.at)}.`
    : t.heard ? `The tracker app works on ${first}'s phone. He can tap On the Way.`
      : `${trackerWhy(leg)}. ${t.other ? `Let this ride go without it, or ask ${first} to set it up for our rides.` : t.set ? "He taps Start the tracker on his ride page." : "His ride page shows him how."}`;
  const send = (on, done) => async () => {
    try {
      await api("tracker-free", { assignment: leg.assignment_id, on });
    } catch (err) {
      if (!LEG_STALE.includes(err.code) && err.code !== "tracker-off") throw err;
      return () => {
        toast(errorText(err), { warn: true });
        refresh();
      };
    }
    return () => {
      toast(done);
      refresh({ focus: `[data-focus="leg${leg.leg}-${on ? "tracker-ask" : "tracker-free"}"]` });
    };
  };
  const free = locked ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": `leg${leg.leg}-tracker-free`, onclick: () => confirmSheet("Let this ride go without the tracker app?",
    `${firstName(leg.driver) || "The driver"} can then tap On the Way without it. His location stops when he uses Google Maps or locks the phone. Activity and Watch show that you allowed it.`, send(true, "This ride may go without the tracker app"), "Let it go without it", false, legFocus(leg.leg)) }, "Let this ride go without it") : null;
  const ask = t.free ? h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": `leg${leg.leg}-tracker-ask`, onclick: () => confirmSheet("Ask for the tracker app again?",
    `On the Way is then locked for ${first} until his tracker app sends.`, send(false, "This ride needs the tracker app again"), "Ask for it again", false, legFocus(leg.leg)) }, "Ask for it again") : null;
  return h("div", { class: cls("link-state link-state--act", warn && "link-state--warn"), "data-tracker-gate": "" }, icon(warn ? "alert" : "pin"), h("span", {}, text), free, ask);
}

const STILL_SHOW_MS = 20 * 60000;
const STOP_SHOW_MS = 30 * 60000;
const OVER_MS = 30 * 60000;
const WAIT_MS = 10 * 60000;
const QUICK_MS = 5 * 60000;
const milesOf = (meters) => `${meters < 16093 ? (meters / 1609.344).toFixed(1) : Math.round(meters / 1609.344)} mi`;
const bookedHours = (leg) => (leg.service === "hourly" && Number(leg.hours) ? plural(Number(leg.hours), "hour") : "");
const overOf = (leg, ms) => (bookedHours(leg) && ms - Number(leg.hours) * 3600000 >= OVER_MS ? ms - Number(leg.hours) * 3600000 : 0);

function rideSpan(times, now) {
  const to = times.completed ? Date.parse(times.completed) : now;
  const start = ["onboard", "arrived", "on_the_way"].find((step) => times[step] && (!times.completed || to - Date.parse(times[step]) >= QUICK_MS)) || (times.onboard ? "onboard" : "");
  return start ? { start, from: Date.parse(times[start]), to, ms: to - Date.parse(times[start]) } : null;
}

function carLines(drive, span, done) {
  if (!drive || !span || drive.start !== span.start) return { doubts: [], facts: [] };
  const begin = STATUS[span.start];
  const moved = drive.meters >= 160;
  const whole = !drive.off_ms && !drive.rough_ms;
  const { gap, stop } = drive;
  const after = !gap || gap.meters === null ? "" : gap.meters < 200 ? " The car was in the same place before and after." : ` The car moved at least ${milesOf(gap.meters)} in that time.`;
  const gapEnd = gap && done && span.to - gap.to < 1000 ? "Ride completed" : gap && time(gap.to);
  return {
    doubts: [
      moved && done && drive.moved_at && span.to - drive.moved_at >= STILL_SHOW_MS ? `The car was last seen moving at ${time(drive.moved_at)}, ${longSpan(drive.moved_at - span.from)} after ${begin}.` : "",
      !moved && done && whole ? `The car stayed in one place from ${begin} to Ride completed.` : "",
    ],
    facts: [
      moved ? `The car moved ${drive.off_ms ? "at least" : "about"} ${milesOf(drive.meters)} ${done ? `between ${begin} and Ride completed` : `since ${begin}`}.` : "",
      gap ? `${drive.gaps > 1 ? `No location for ${longSpan(drive.off_ms)} in all. The longest was` : "No location"} from ${time(gap.from)} to ${gapEnd}.${after}` : "",
      drive.rough_ms ? `Only a rough location for ${longSpan(drive.rough_ms)}.` : "",
      stop && stop.to - stop.from >= STOP_SHOW_MS ? `The longest stop before that was ${time(stop.from)} to ${time(stop.to)}.` : "",
    ],
  };
}

function proofOf(leg) {
  const { check, said } = leg;
  if (check && check.result === "staff" && check.meters) return { at: true, text: `Dispatch marked On location at ${time(check.tapped)} while the car was ${gapText(check)}.` };
  if (check && OPEN_CHECK.includes(check.result)) {
    if (check.seen && Date.parse(check.seen) - Date.parse(check.tapped) < SEEN_MS) return { at: true, text: "" };
    return { at: check.seen || "", text: `On location was tapped at ${time(check.tapped)}${check.result === "far" ? `, ${gapText(check)}` : check.result === "rough" ? " with only a rough location" : " with no location"}. The car was ${check.seen ? `first seen at the pickup at ${time(check.seen)}` : "never seen at the pickup"}.` };
  }
  if (said) return { at: "", text: `On location did not count. At ${time(said.at)} the car was ${gapText(said)}, and he said he was there.` };
  return { at: true, text: "" };
}

function jobOf(b, leg, now = Date.now()) {
  const mine = b.events.filter((e) => e.assignment_id === leg.assignment_id);
  const done = leg.status === "completed";
  const times = stepTimes(b.events, leg.assignment_id);
  const span = rideSpan(times, now);
  const last = (step) => mine.filter((e) => e.kind === "status" && e.status === step).at(-1);
  const byDesk = ["onboard", ...(done ? ["completed"] : [])].filter((step) => ["owner", "dispatcher"].includes((last(step) || {}).actor_role));
  const undone = mine.find((e) => e.kind === "reset" && e.detail && e.detail.completed_at);
  const loc = leg.location || {};
  const car = carLines(loc.drive, span, done);
  const skipped = span && span.start !== "onboard";
  const proof = proofOf(leg);
  const waited = bookedHours(leg) && times.arrived && proof.at && times.onboard && !skipped ? Date.parse(times.onboard) - Math.max(Date.parse(times.arrived), Date.parse(proof.at === true ? times.arrived : proof.at), Date.parse(leg.starts_at)) : 0;
  const over = span && !skipped ? overOf(leg, span.ms) : 0;
  const first = firstName(leg.driver) || "The driver";
  return {
    done, times, span, proof: proof.text, booked: bookedHours(leg), waited: waited >= WAIT_MS ? waited : 0, moved: car.doubts[0] ? loc.drive.moved_at : 0,
    label: skipped ? `${STATUS[span.start]} to Ride completed` : !done ? "Ride time so far" : byDesk.includes("completed") ? "Ride time, up to" : "Ride time",
    doubts: [
      loc.over_at ? `${first} said the ride was over at ${time(loc.over_at)}, with location off.` : "",
      skipped ? (times.onboard ? `Passenger onboard was tapped ${longSpan(span.to - Date.parse(times.onboard))} before Ride completed.` : "Passenger onboard was not tapped.") : "",
      proof.text,
      leg.far && leg.far.step === "completed" ? `Ride completed was tapped ${gapText(leg.far, "the drop-off")}.` : "",
      ...car.doubts,
      over ? `${longSpan(over)} over the booked hours.` : "",
    ].filter(Boolean),
    facts: [
      span ? "" : "No ride time, because Passenger onboard was not tapped.",
      waited >= WAIT_MS ? `${first} waited ${longSpan(waited)} on location before Passenger onboard.` : "",
      byDesk.length ? `Dispatch marked ${byDesk.map((step) => STATUS[step]).join(" and ")}.${byDesk.includes("completed") && span ? " The ride may have ended earlier." : ""}` : "",
      undone ? `Ride completed was first tapped at ${stamp(undone.detail.completed_at)}. ${undone.actor || "Dispatch"} reset it at ${stamp(undone.at)}.` : "",
      ...car.facts,
    ].filter(Boolean),
  };
}

const jobText = (b, leg, job) => [
  `Trip ${b.ref}${leg.leg === 2 ? ", return" : ""}, ${KEPT.format(at(leg.starts_at))}.`,
  ...["arrived", "onboard", "completed"].map((step) => (job.times[step] ? `${STATUS[step]} ${time(job.times[step])}.` : "")),
  job.proof,
  `${job.label.replace(",", "")} ${longSpan(job.span.ms)}.`,
  job.booked ? `Booked ${job.booked}.` : "",
  job.waited ? `You waited ${longSpan(job.waited)} on location before that.` : "",
  job.moved ? `The car was last seen moving at ${time(job.moved)}.` : "",
].filter(Boolean).join(" ");

function jobBlock(b, leg) {
  if (!["onboard", "completed"].includes(leg.status)) return null;
  const job = jobOf(b, leg);
  const fact = (label, value) => h("div", {}, h("dt", {}, label), h("dd", {}, value));
  return h("div", { class: "job", "data-job": "", "data-key": `job-${leg.leg}` },
    job.span || job.booked ? h("dl", {}, job.span ? fact(job.label, longSpan(job.span.ms)) : null, job.booked ? fact("Booked", job.booked) : null) : null,
    job.doubts.map((text) => h("p", { class: "job__doubt" }, icon("alert"), h("span", {}, text))),
    job.facts.map((text) => h("p", {}, text)),
    job.done && job.span ? h("div", { class: "btn-row" }, copyButton("Copy for the driver", jobText(b, leg, job), "Ride times copied", { cls: "btn btn--ghost btn--sm" })) : null);
}

const mapOpen = new Map();
const mapNow = new Map();

function whereBlock(b, leg, refresh = () => {}) {
  const loc = leg.location;
  if (!loc || typeof loc !== "object" || (leg.owner_ride && !loc.last)) return null;
  const box = h("div", { class: "leg__where", "data-where": "", "data-key": `where-${leg.leg}` });
  if (loc.rider_off) {
    box.append(h("p", { class: "link-state", "data-where-line": "" }, icon("pin"), h("span", {}, trackingText(b))));
    return box;
  }
  const steps = Array.isArray(loc.steps) ? loc.steps : [];
  const links = (point, ...rest) => h("div", { class: "leg__where-links" },
    point ? h("a", { class: "btn btn--ghost btn--sm", href: mapsAt(point), target: "_blank", rel: "noopener noreferrer", "data-maps": "" }, icon("pin"), "Open in Maps") : null, ...rest,
    steps.map((step) => h("a", { class: "btn btn--quiet btn--sm", href: mapsAt(step), target: "_blank", rel: "noopener noreferrer", "data-step-place": step.status }, icon("pin"), STATUS[step.status] || "Step")));
  const mapButton = () => {
    if (!loc.route_map) return null;
    mapNow.set(leg.assignment_id, loc.route_map);
    const button = h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-route-map": "" }, icon("pin"), "Route map");
    button.addEventListener("click", () => {
      const map = { ...mapNow.get(leg.assignment_id) };
      mapOpen.set(leg.assignment_id, map);
      const shown = box.querySelector(".leg__route");
      const img = mapImage(map, leg.leg);
      if (shown) shown.replaceWith(img);
      else box.append(img);
    });
    return button;
  };
  const kept = mapOpen.get(leg.assignment_id);
  const notes = () => trackerNotes(leg).map((text) => h("p", { class: "small muted", "data-tracker-note": "" }, text));
  if (leg.status === "completed") {
    const any = loc.last || steps.length || loc.points > 0;
    box.append(any ? h("p", { class: "small", "data-where-line": "" }, h("b", {}, "Route driven")) : h("p", { class: "small muted", "data-where-line": "" }, "No location was shared on this ride."));
    if (any) {
      box.append(links(null, mapButton()), h("p", { class: "small muted", "data-kept": "" }, loc.kept_until ? `Route kept until ${KEPT.format(at(loc.kept_until))}.` : "Route deleted after 90 days."), ...notes());
      if (kept && loc.route_map) box.append(mapImage(kept, leg.leg));
    }
    return box;
  }
  const line = whereText(loc, leg, Date.now(), b);
  if (!isHeld(leg)) box.append(h("p", { class: `link-state${line.warn ? " link-state--warn" : ""}`, "data-where-line": "", role: "status" }, icon(line.warn ? "alert" : "pin"), h("span", {}, line.text)));
  box.append(...[trackerGate(leg, refresh), ...notes()].filter(Boolean));
  if (loc.last) {
    const target = ["on_the_way", "arrived"].includes(leg.status) ? ["Car to pickup", leg.from] : leg.status === "onboard" && leg.to ? ["Car to drop-off", leg.to] : null;
    box.append(links(loc.last, target && target[1] ? h("a", { class: "btn btn--ghost btn--sm", href: mapsTo(loc.last, target[1]), target: "_blank", rel: "noopener noreferrer", "data-car-to": "" }, icon("arrow"), target[0]) : null, mapButton()));
    if (kept && loc.route_map) box.append(mapImage(kept, leg.leg));
  }
  return box;
}

function mapImage(map, n) {
  if (map.lost) return h("p", { class: "leg__route small muted" }, "Map not loaded. Tap Route map to try again.");
  const lose = (event) => {
    map.lost = true;
    event.target.closest(".leg__route").replaceWith(mapImage(map, n));
  };
  return h("figure", { class: "leg__route", "data-keep": `map-${n}` },
    h("img", { class: "leg__map", loading: "lazy", src: map.src, width: String(map.width), height: String(map.height), referrerpolicy: "strict-origin-when-cross-origin", alt: "Route driven so far, from the first position (A) to the last (B)", onerror: lose }),
    map.from && map.to ? h("figcaption", { class: "small muted" }, `A is the first position, ${stamp(map.from)}. B is the last, ${stamp(map.to)}.`) : null);
}

function alertFor(leg) {
  const state = legState(leg);
  const now = Date.now();
  const self = leg.owner_ride === "drives";
  if (["on_the_way", "arrived"].includes(state) && !self) {
    const news = isHeld(leg) ? "" : stepAlert(leg);
    const late = state === "on_the_way" && Date.parse(leg.starts_at) <= now ? `Not on location, ${dueText(leg, now)}` : "";
    if (late || news) return [late, news].filter(Boolean).join(". ");
  }
  if (LIVE.includes(state) && !self && !isHeld(leg)) {
    const where = boardWhere(locationOf(leg), now);
    if (where && where.alert) return where.text;
  }
  if (state === "refunded") return leg.assignment_id && !["completed", "cancelled"].includes(leg.status) && Date.parse(leg.starts_at) >= now - 2 * 3600000 ? `${offWord(leg)}. Tell ${firstName(leg.driver) || "the driver"} the ride is off.` : "";
  if (state === "unclosed") return "Not marked completed";
  if (state === "arrived" && !self && leg.status_at && now - Date.parse(leg.status_at) >= 20 * 60000) return `On location ${span(now - Date.parse(leg.status_at))} ago, not onboard yet`;
  if (state === "onboard" && !self && leg.status_at && now - Date.parse(leg.status_at) >= (leg.service === "hourly" ? Number(leg.hours || 0) + 1 : 3) * 3600000) return `Onboard ${span(now - Date.parse(leg.status_at))} ago, not completed yet`;
  if (state !== "assigned" || self || Date.parse(leg.starts_at) - now > LATE_MS) return "";
  return lateText(leg, now);
}

function lateText(leg, now) {
  const what = leg.owner_ride === "given" ? `${isOwner() ? "You have" : `${firstName(leg.driver) || "The driver"} has`} not taken this ride` : driverLinks() && !hasLink(leg) ? "Link not sent" : "Not on the way";
  return `${what}, ${dueText(leg, now)}`;
}

function dueText(leg, now) {
  const left = Date.parse(leg.starts_at) - now;
  const what = leg.service === "hourly" && leg.leg === 1 ? "start" : "pickup";
  return Math.abs(left) < 60000 ? `${what} now` : left > 0 ? `${what} in ${span(left)}` : `${what} was ${span(left)} ago`;
}

function linkText(leg) {
  if (!driverLinks() || legState(leg) !== "assigned") return "";
  if (!hasLink(leg)) return "Link not sent";
  return leg.link_opened_at ? `Driver opened ${stamp(leg.link_opened_at)}` : `Link sent ${stamp(leg.link_issued_at)}`;
}

function statusChip(leg) {
  const state = legState(leg);
  if (state === "refunded") return h("span", { class: "chip chip--refunded" }, offWord(leg));
  if (state === "open") return h("span", { class: "chip chip--open" }, "Needs a driver");
  if (state === "driver-off") return h("span", { class: "chip chip--open" }, "Driver turned off");
  if (state === "unclosed") return h("span", { class: "chip chip--inactive" }, "Not completed");
  return h("span", { class: `chip chip--${state}${LIVE.includes(state) ? " chip--live" : ""}` }, STATUS[state] || state);
}

function stepper(status, times = {}, keep = "") {
  const now = STEPS.indexOf(status);
  return h("ol", { class: "stepper", "aria-label": `Ride status, ${STATUS[status] || status}`, "data-keep": keep || null },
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
function leave(el, name, out) {
  el.classList.replace(name, out);
  const gone = () => el.remove();
  el.addEventListener("animationend", (event) => {
    if (event.target === el || event.target.parentElement === el) gone();
  });
  setTimeout(gone, 300);
}

const dropToasts = () => {
  for (const el of document.querySelectorAll(".toast")) leave(el, "toast", "toast-out");
};

function toast(message, { warn = false, quiet = false, top = false } = {}) {
  dropToasts();
  const el = h("div", { class: `toast${warn ? " toast--warn" : ""}${top || openSheet() ? " toast--top" : ""}`, "aria-hidden": "true" }, h("p", {}, icon(warn ? "alert" : "check"), message));
  if (!quiet) announce(message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (el.isConnected && el.classList.contains("toast")) leave(el, "toast", "toast-out");
  }, 2800);
}

const page = () => [document.getElementById("app"), document.querySelector(".skip")].filter(Boolean);
const openSheet = () => [...document.querySelectorAll(".sheet-wrap:not(.is-closing)")].at(-1) || null;
const sheets = new Set();
let sheetSerial = 0;

function sheet(title, body, { onClose, returnTo, once = false, top = false } = {}) {
  const previous = document.activeElement;
  sheetSerial += 1;
  const titleId = `sheet-title-${sheetSerial}`;
  const heading = h("h2", { id: titleId }, title);
  const panel = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
    h("span", { class: "sheet__grip", "aria-hidden": "true" }),
    h("div", { class: "sheet__head" }, heading, h("button", { class: "icon-btn", type: "button", "aria-label": "Close", onclick: () => close() }, icon("close"))),
    h("div", { class: "sheet__body" }, body));
  const wrap = h("div", { class: "sheet-wrap", onclick: (event) => event.target === wrap && close() }, panel);
  const onKey = (event) => {
    if (event.defaultPrevented || openSheet() !== wrap) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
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
  function close({ silent = false } = {}) {
    document.removeEventListener("keydown", onKey);
    sheets.delete(close);
    if (!wrap.isConnected || wrap.classList.contains("is-closing")) return;
    wrap.classList.add("is-closing");
    wrap.setAttribute("aria-hidden", "true");
    panel.removeAttribute("role");
    panel.removeAttribute("aria-modal");
    const gone = () => wrap.remove();
    if (once) gone();
    wrap.addEventListener("animationend", (event) => {
      if (event.target === wrap) gone();
    });
    setTimeout(gone, 300);
    const below = openSheet();
    if (below) below.inert = false;
    else {
      document.body.classList.remove("has-sheet");
      for (const el of page()) el.inert = false;
    }
    if (silent) return;
    const main = document.getElementById("main");
    const back = previous && previous.isConnected && previous !== document.body && previous !== main ? previous : (returnTo && returnTo()) || main;
    if (back) back.focus({ preventScroll: true });
    if (onClose) onClose();
  }
  dropToasts();
  for (const other of document.querySelectorAll(".sheet-wrap:not(.is-closing)")) other.inert = true;
  document.body.append(wrap);
  document.body.classList.add("has-sheet");
  for (const el of page()) el.inert = true;
  document.addEventListener("keydown", onKey);
  sheets.add(close);
  (panel.querySelector("[data-autofocus]") || panel.querySelector(".sheet__body button, .sheet__body a") || panel.querySelector("button")).focus({ preventScroll: top });
  return { close, panel };
}

const closeSheets = () => {
  for (const close of [...sheets]) close({ silent: true });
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

const againButton = (error, run) => h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-again": error && error.code === "network" ? "" : null, onclick: run }, "Try again");

function loadAgain() {
  const button = document.querySelector("#main [data-again]");
  if (button && !button.closest('[aria-busy="true"]')) button.click();
}

function rideBones(n = 4) {
  return h("div", { class: "rides", "aria-hidden": "true" }, Array.from({ length: n }, () => h("div", { class: "skeleton" },
    h("span", { class: "bone bone--time" }),
    h("span", { class: "skeleton__lines" }, h("span", { class: "bone" }), h("span", { class: "bone" }), h("span", { class: "bone" })),
    h("span", { class: "bone bone--chip" }))));
}

function loading(main, { stats = 0, rides = 4, head = true, strip = false } = {}) {
  main.setAttribute("aria-busy", "true");
  fill(main,
    h("div", { class: "view view--bones", "aria-hidden": "true" },
      head ? h("div", { class: "page-head" }, h("div", { class: "stack stack--tight" }, h("span", { class: "bone bone--eyebrow" }), h("span", { class: "bone bone--heading" }))) : null,
      strip ? h("div", { class: "cal__strip" }, h("div", { class: "strip strip--bones" }, Array.from({ length: 7 }, () => h("span", { class: "tile tile--bone" }, h("span", { class: "bone" }), h("span", { class: "bone bone--num" }))))) : null,
      stats ? h("div", { class: "stats stats--bones" }, Array.from({ length: stats }, () => h("div", { class: "stat" }, h("span", { class: "bone" }), h("span", { class: "bone" })))) : null,
      h("div", { class: stats ? "section" : "" }, rideBones(rides))),
    h("p", { class: "sr-only" }, "Loading"));
}

const SHAPES = { "": { stats: 4, rides: 3 }, watch: { rides: 4 }, booking: { rides: 2 }, driver: { stats: 3, rides: 3 }, drivers: { rides: 3 }, bookings: { rides: 3 }, team: { rides: 2 }, prices: { rides: 3 }, form: { rides: 1 } };

const isOwner = () => Boolean(session.me && session.me.role === "owner");
const canAdd = () => Boolean(session.me && session.me.manual);
const newButton = () => (canAdd() ? h("a", { class: "btn", href: "#/bookings/new", "data-new-booking": "" }, icon("plus"), "New booking") : null);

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
  const teardown = session.teardown;
  session.teardown = null;
  if (teardown) teardown();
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
  const problem = h("p", { class: "gate__error", id: "signin-error", role: "alert" }, icon("alert"), h("span", {}, error));
  const lead = h("div", { class: cls("gate__lead", error && "has-error") }, h("p", { class: "muted" }, "Bookings, drivers and rides in one place."), problem);
  const say = (message) => {
    problem.lastChild.textContent = message;
    lead.classList.toggle("has-error", Boolean(message));
  };
  const email = h("input", { class: "input", id: "email", type: "email", name: "email", autocomplete: "username", inputmode: "email", autocapitalize: "none", spellcheck: "false", required: true });
  const password = h("input", { class: "input", id: "password", type: "password", name: "password", autocomplete: "current-password", required: true });
  const line = (id) => h("p", { class: "field__error", id, role: "alert" });
  const emailLine = line("email-error");
  const passLine = line("password-error");
  const mark = (input, where, message) => {
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", where.id);
    where.textContent = message;
  };
  const clear = () => {
    say("");
    for (const [input, where] of [[email, emailLine], [password, passLine]]) {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
      where.textContent = "";
    }
  };
  const toggle = h("button", { class: "pass__toggle", type: "button", "aria-controls": "password", "aria-pressed": "false" }, "Show");
  toggle.addEventListener("click", () => {
    const showing = password.type === "text";
    password.type = showing ? "password" : "text";
    toggle.textContent = showing ? "Show" : "Hide";
    toggle.setAttribute("aria-pressed", String(!showing));
    password.focus();
  });
  const button = h("button", { class: "btn btn--block", type: "submit" }, "Sign in");
  const form = h("form", {
    novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      clear();
      if (!email.value.includes("@")) {
        mark(email, emailLine, "Enter the email you use for the portal.");
        email.focus();
        return;
      }
      if (!password.value) {
        mark(password, passLine, "Enter your password.");
        password.focus();
        return;
      }
      const release = busy(button);
      button.setAttribute("aria-label", "Signing in");
      try {
        session.me = await api("signin", { email: email.value.trim(), password: password.value });
        password.value = "";
        start({ focus: true });
      } catch (err) {
        await release();
        button.removeAttribute("aria-label");
        say(errorText(err));
        if (err.code === "wrong-login") {
          password.setAttribute("aria-invalid", "true");
          password.setAttribute("aria-describedby", problem.id);
        }
        password.select();
      }
    },
  },
  h("div", { class: "field" }, h("label", { class: "field__label", for: "email" }, "Email"), email, emailLine),
  h("div", { class: "field" }, h("label", { class: "field__label", for: "password" }, "Password"), h("div", { class: "pass" }, password, toggle), passLine),
  button);
  gate(h("main", { class: "gate", id: "main", tabindex: "-1" },
    h("div", { class: "gate__card" }, brand("Dispatch"),
      h("h1", {}, "Sign in"),
      lead,
      shown ? h("p", { class: shown[0], role: "status" }, icon(shown[1]), h("span", {}, shown[2])) : null,
      form,
      h("p", { class: "gate__foot" }, icon("lock"), "Private portal for NYC LUX RIDE staff."))), email);
}

function forget() {
  cache.drivers = null;
  shown = null;
  scrolls.clear();
  shellOf = "";
}

function gate(main, first) {
  const fromShell = Boolean(document.querySelector("#app > .topbar"));
  renderToken += 1;
  if (routeWait) routeWait();
  routeWait = null;
  forget();
  const card = main.querySelector(".gate__card");
  if (fromShell && !canMove()) card.classList.add("gate__card--rise");
  swap(() => {
    fill(app, main);
    first.focus();
  }, fromShell ? ["leave"] : []);
}

function expired(err) {
  if (err && err.code === "set-password" && session.me) {
    session.me = { ...session.me, set_password: true };
    return passwordGate();
  }
  session.me = null;
  signinView(err && err.code === "access-off" ? { error: errorText(err) } : { note: err && err.code === "password-saved" ? "password-saved" : "expired" });
}

const byteLength = (value) => new TextEncoder().encode(value).length;

function passwordForm({ withCurrent, label, onDone }) {
  const problem = h("p", { class: "notice notice--error", role: "alert" }, icon("alert"), h("span", {}));
  const box = revealBox(problem);
  const say = (message) => {
    if (message) {
      problem.lastChild.textContent = message;
      reveal(box, true);
    } else if (!box.hidden) reveal(box, false, () => {
      problem.lastChild.textContent = "";
    });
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
      const release = busy(button);
      try {
        const me = await api("password", current ? { current: current.value, password: next.value } : { password: next.value });
        await release({ reset: false });
        for (const el of fields) el.value = "";
        onDone(me);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        const target = err.code === "wrong-password" ? current : ["password-short", "password-long", "weak-password", "same-password"].includes(err.code) ? next : null;
        mark(target, err.code);
      }
    },
  },
  current ? field("Current password", current) : null,
  field("New password", next, "At least 12 characters."),
  field("New password again", again),
  h("label", { class: "check" }, show, "Show passwords"),
  button, box);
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
  const out = h("button", { class: "link small", type: "button", onclick: () => signOut() }, "Sign out");
  gate(h("main", { class: "gate", id: "main", tabindex: "-1" },
    h("div", { class: "gate__card" }, brand("Dispatch"),
      h("h1", {}, "Set your password"),
      h("p", { class: "muted" }, "You signed in with a temporary password. Choose your own to start using the portal."),
      form,
      h("p", { class: "gate__foot" }, icon("lock"), h("span", { class: "gate__who" }, session.me.email || session.me.name), out))), first);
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

const RESUME_STEPS = "To turn it back on, go to vercel.com, open nycluxride-site, then Settings, General, Resume Project.";

function stoppedSheet(result, returnTo) {
  const done = h("button", { class: "btn btn--quiet", type: "button", "data-autofocus": true }, "Close");
  const s = sheet("The site is going offline", [
    h("p", { class: "notice notice--error", role: "status" }, icon("alert"), h("span", {}, "The website, online booking and this portal stop within a few minutes.")),
    h("p", {}, result.resume || RESUME_STEPS),
    result.mailed === "sent" ? h("p", { class: "small muted" }, "These steps are in your email too.") : null,
    h("div", { class: "btn-row" }, done),
  ], { returnTo, once: true });
  done.addEventListener("click", () => s.close());
}

function siteStopSheet(returnTo) {
  const password = h("input", { class: "input", id: "stop-password", type: "password", autocomplete: "current-password", autocapitalize: "none", spellcheck: "false", maxlength: "200", required: true, "data-autofocus": true });
  const word = h("input", { class: "input", id: "stop-word", type: "text", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", maxlength: "10", required: true, "aria-describedby": "stop-word-hint" });
  const button = h("button", { class: "btn btn--stop btn--block", type: "submit", disabled: true }, "Take the site offline");
  const error = h("p", { class: "error-text", id: "stop-error", role: "alert" });
  const ready = () => word.value.trim() === "STOP";
  word.addEventListener("input", () => {
    button.disabled = !ready();
  });
  const flag = (el, code) => {
    error.textContent = ERRORS[code] || errorText({ code });
    if (!el) return button.focus();
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-describedby", el === word ? "stop-word-hint stop-error" : "stop-error");
    el.focus();
  };
  const field = (text, el, hint) => h("div", { class: "field" }, h("label", { class: "field__label", for: el.id }, text), el, hint ? h("span", { class: "field__hint", id: `${el.id}-hint` }, hint) : null);
  const form = h("form", {
    class: "pw-form", novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = "";
      password.removeAttribute("aria-invalid");
      password.removeAttribute("aria-describedby");
      word.removeAttribute("aria-invalid");
      word.setAttribute("aria-describedby", "stop-word-hint");
      if (!ready()) return flag(word, "type-stop");
      if (!password.value) return flag(password, "need-password");
      const release = busy(button);
      try {
        const result = await api("site-stop", { password: password.value, confirm: "STOP" });
        await release({ reset: false });
        password.value = "";
        s.close({ silent: true });
        stoppedSheet(result, returnTo);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        button.disabled = !ready();
        password.value = "";
        flag(err.code === "wrong-password" ? password : err.code === "type-stop" ? word : null, err.code);
      }
    },
  },
  field("Your password", password),
  field("Type STOP", word, "In capital letters."),
  button, error);
  const s = sheet("Take the site offline", [
    h("p", {}, "This stops the whole website, online booking and this portal within a few minutes. Riders cannot book until you turn it back on."),
    h("p", { class: "muted" }, RESUME_STEPS),
    form,
  ], { returnTo });
}

function accountMenu(me) {
  const item = h("button", { class: "menu__item", type: "button", role: "menuitem", tabindex: "-1" }, icon("lock"), "Change password");
  const leave = h("button", { class: "menu__item", type: "button", role: "menuitem", tabindex: "-1" }, icon("out"), "Sign out");
  const stop = me.site_stop === true ? h("button", { class: "menu__item menu__item--stop", type: "button", role: "menuitem", tabindex: "-1" }, icon("alert"), "Take the site offline") : null;
  const items = [item, leave, stop].filter(Boolean);
  const menu = h("div", { class: "menu", id: "account-menu", role: "menu", "aria-label": "Account", hidden: true }, items);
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
    const at = items.indexOf(document.activeElement);
    const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") close(false);
    else if (step !== undefined) {
      event.preventDefault();
      items[(step + items.length) % items.length].focus();
    }
  });
  item.addEventListener("click", () => {
    close(true);
    changePasswordSheet(() => document.querySelector(".who__btn"));
  });
  leave.addEventListener("click", () => signOut(leave, () => close(true)));
  if (stop) stop.addEventListener("click", () => {
    close(true);
    siteStopSheet(() => document.querySelector(".who__btn"));
  });
  return h("span", { class: "who__menu" }, trigger, menu);
}

function tabs() {
  return [
    ["today", "#/", "Today", "home"],
    ["bookings", "#/bookings", "Bookings", "list"],
    ["drivers", "#/drivers", "Drivers", "chauffeur"],
    isOwner() ? ["team", "#/team", "Team", "team"] : null,
    isOwner() ? ["prices", "#/prices", "Prices", "tag"] : null,
  ].filter(Boolean);
}

function noteBoard(board) {
  session.open = board.counts.unassigned;
  session.flags = board.flags || 0;
  session.seen = Date.now();
}

function badge() {
  if (session.flags) return h("span", { class: "badge badge--red", "aria-label": `${session.flags} red ${session.flags === 1 ? "flag" : "flags"} on Watch` }, session.flags);
  return session.open ? h("span", { class: "badge", "aria-label": `${session.open} need a driver` }, session.open) : null;
}

const who = (me) => [me.email, me.name, me.role, me.site_stop === true].join(":");
let shellOf = "";
const shellReady = () => Boolean(session.me && document.querySelector("#app > .topbar")) && shellOf === who(session.me);

function shell() {
  const me = session.me;
  const main = h("main", { class: "page", id: "main", tabindex: "-1" });
  const out = h("button", { class: "icon-btn", type: "button", "aria-label": "Sign out", title: "Sign out", onclick: (event) => signOut(event.currentTarget) }, icon("out"));
  const link = ([key, href, label, glyph], withIcon) =>
    h("a", { href, "data-tab": key }, withIcon ? icon(glyph) : null, label, key === "today" ? badge() : null);
  const nav = h("nav", { class: "nav", "aria-label": "Portal" }, tabs().map((t) => link(t, false)), h("span", { class: "nav__ink", "aria-hidden": "true" }));
  const bar = h("nav", { class: "tabbar", "aria-label": "Portal" }, tabs().map((t) => link(t, true)), h("span", { class: "tabbar__ink", "aria-hidden": "true" }));
  bar.style.setProperty("--n", String(tabs().length));
  fill(app,
    h("header", { class: "topbar" }, h("div", { class: "topbar__in" },
      h("a", { href: "#/", class: "brand-link", "aria-label": "NYC LUX RIDE Dispatch, home" }, brand("Dispatch")),
      nav,
      h("div", { class: "who" }, accountMenu(me), out)),
    h("span", { class: "busy-bar", "aria-hidden": "true" })),
    main,
    bar);
  shellOf = who(me);
  inks.observe(nav);
  return main;
}

const inks = new ResizeObserver(() => placeInk());
function placeInk() {
  for (const group of document.querySelectorAll("#app .nav, #app .tabbar")) {
    const links = [...group.querySelectorAll("[data-tab]")];
    const on = links.find((a) => a.getAttribute("aria-current") === "page");
    const ink = group.querySelector(".nav__ink, .tabbar__ink");
    if (!on || !ink) {
      group.classList.remove("has-ink");
      continue;
    }
    if (group.matches(".nav")) {
      if (!on.offsetWidth) continue;
      ink.style.setProperty("--x", `${on.offsetLeft}px`);
      ink.style.setProperty("--w", `${on.offsetWidth}px`);
    } else ink.style.setProperty("--i", String(links.indexOf(on)));
    group.classList.add("has-ink");
    if (!group.classList.contains("is-ready")) requestAnimationFrame(() => requestAnimationFrame(() => group.classList.add("is-ready")));
  }
}

function setActive(active) {
  for (const a of document.querySelectorAll("#app [data-tab]")) {
    if (a.dataset.tab === active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  placeInk();
}

function busyBar(on) {
  document.querySelector("#app > .topbar .busy-bar")?.classList.toggle("is-on", on);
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
    noteBoard(await api("dashboard"));
    paintBadge();
  } catch {}
}

function unsavedWork() {
  const tell = Object.values(keptRead(TELL_KEY)).some((x) => x && Array.isArray(x.drivers) && x.drivers.length > 0);
  return [
    guards.has("new") ? "The new booking you started" : "",
    guards.has("edit") || Object.keys(keptRead(DRAFTS_KEY)).length ? "Ride changes you did not save" : "",
    guards.has("prices") || stagedKept() ? "Price changes you did not publish" : "",
    tell ? "Drivers you have not told about a ride change" : "",
  ].filter(Boolean);
}

function signOut(button, shut) {
  const lost = unsavedWork();
  if (!lost.length) return signOutNow(button);
  if (shut) shut();
  const yes = h("button", { class: "btn btn--danger", type: "button" }, "Sign out");
  const s = sheet("Sign out now?", [
    h("p", {}, "These are not saved. Signing out drops them."),
    h("ul", { class: "warnings", "data-unsaved": "" }, lost.map((text) => h("li", { class: "review__warn" }, icon("alert"), h("span", {}, text)))),
    h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", "data-autofocus": true, onclick: () => s.close() }, "Stay signed in")),
  ], { returnTo: () => (shut ? document.querySelector(".who__btn") : button) });
  yes.addEventListener("click", () => signOutNow(yes));
}

async function signOutNow(button) {
  const release = button ? busy(button) : null;
  try {
    await api("signout");
  } catch (err) {
    if (!(err instanceof SignedOut)) {
      if (release) await release();
      toast(err.code === "network" ? "No connection. You are still signed in. Try again when you are online." : "Sign out did not go through. Try again.", { warn: true });
      return;
    }
  }
  stopPolling();
  if (release) await release({ reset: false });
  session.me = null;
  session.open = null;
  stagedWrite(0, null, 0);
  checksWrite([]);
  keptWrite(DRAFTS_KEY, {});
  keptWrite(TELL_KEY, {});
  keptWrite(NEW_KEY, {});
  leaveGuard(false, "new");
  leaveGuard(false, "edit");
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
  fill(main, empty("Could not load this page", errorText(error), {
    glyph: "alert", error: true,
    action: againButton(error, retry),
  }));
}

const twinRefs = (twins) => (Array.isArray(twins) ? twins.map((t) => `#${t.ref}`).join(", ") : "");
const twinText = (twins) => (twinRefs(twins) ? `Possible duplicate of ${twinRefs(twins)}` : "");

function trackingNote(b) {
  if (b.tracking !== false) return null;
  const e = trackingEnd(b);
  return h("p", { class: "notice notice--info", "data-key": "tracking", "data-tracking": "" }, icon("pin"), h("span", {}, e && e.actor_role !== "system" ? `${staffTrackingEnd(e)}.` : "Rider turned tracking off."));
}

function twinNote(b) {
  if (!Array.isArray(b.twins) || !b.twins.length) return null;
  const links = b.twins.map((t, i) => [i ? ", " : "", h("a", { class: "link", href: `#/booking/${t.booking_id}` }, `#${t.ref}`)]);
  return h("p", { class: "notice notice--warn", "data-key": "twins", "data-twins": "" }, icon("alert"),
    h("span", {}, `Possible duplicate. ${b.twins.length > 1 ? "Trips" : "Trip"} `, links, ` ${b.twins.length > 1 ? "have" : "has"} the same phone and a pickup within an hour. Check with the rider before the ride. If they paid twice, refund one.`));
}

function rideCard(leg, { showDay = false, alert = true, key = "" } = {}) {
  const state = legState(leg);
  const warning = alert ? alertFor(leg) : "";
  const linked = linkText(leg);
  const where = LIVE.includes(state) ? boardWhere(locationOf(leg)) : null;
  const cls = ["ride", state === "open" || state === "driver-off" ? "ride--open" : "", LIVE.includes(state) ? "ride--live" : "", state === "completed" ? "ride--done" : "", state === "refunded" ? "ride--refunded" : "", warning ? "ride--alert" : ""].filter(Boolean).join(" ");
  const who = leg.passenger || leg.rider || "Rider";
  const meta = [
    h("span", {}, h("b", {}, who)),
    leg.vehicle ? h("span", {}, icon("chauffeur"), leg.vehicle) : null,
    leg.passengers ? h("span", {}, icon("seat"), plural(leg.passengers, "passenger")) : null,
    leg.flight ? h("span", {}, icon(leg.direction === "to-airport" && leg.leg === 1 ? "plane-depart" : "plane-arrive"), leg.flight) : null,
    leg.service === "hourly" && leg.hours ? h("span", {}, icon("clock"), plural(leg.hours, "hour")) : null,
    h("span", { class: "num" }, `#${leg.ref}${leg.leg === 2 ? " return" : ""}`),
    leg.source === "manual" ? h("span", { "data-manual": "" }, icon("tag"), "Manual") : null,
    where && !(alert && where.alert) ? h("span", { "data-where": "" }, icon("pin"), where.text) : null,
  ];
  const side = leg.driver
    ? h("span", { class: "ride__driver" }, h("span", { class: "avatar", "aria-hidden": "true" }, initials(leg.driver)), leg.driver)
    : state === "open" ? h("span", { class: "ride__cta" }, "Assign a driver", icon("arrow")) : null;
  const status = { open: "needs a driver", refunded: offWord(leg).toLowerCase(), "driver-off": "driver turned off", unclosed: "not completed" }[state] || (STATUS[state] || "").toLowerCase();
  const from = place(leg.from);
  const to = leg.service === "hourly" && !leg.to ? "by the hour" : leg.to ? `to ${place(leg.to)}` : "as directed";
  const twin = twinText(leg.twins);
  const linkWord = warning && linked && warning.toLowerCase().startsWith(linked.toLowerCase()) ? "" : linked.toLowerCase();
  const label = [when(leg.starts_at), who, from ? `from ${from}` : "pickup to be confirmed", to, leg.vehicle, leg.passengers ? plural(leg.passengers, "passenger") : "", leg.flight ? `flight ${leg.flight}` : "",
    leg.service === "hourly" && leg.hours ? plural(leg.hours, "hour") : "", `trip ${leg.ref}${leg.leg === 2 ? " return" : ""}`, leg.source === "manual" ? "manual booking" : "",
    leg.driver ? `driver ${leg.driver}` : "", status, linkWord, warning.toLowerCase(), twin.toLowerCase()].filter(Boolean).join(", ");
  return h("a", { class: cls, href: `#/booking/${leg.booking_id}`, "aria-label": label, "data-key": key ? `${key}-${leg.booking_id}-${leg.leg}` : null, "data-focus": `ride-${key || "a"}-${leg.booking_id}-${leg.leg}` },
    h("span", { class: "ride__time" }, h("b", {}, clock(leg.starts_at)), h("span", {}, showDay ? shortWhen(leg.starts_at) : leg.leg === 2 ? "Return" : leg.service === "hourly" ? "Start" : "Pickup")),
    h("span", { class: "ride__route" },
      h("span", { class: "ride__line" }, h("i", { class: "dot", "aria-hidden": "true" }), h("span", {}, place(leg.from) || "Pickup to be confirmed")),
      h("span", { class: "ride__line" }, h("i", { class: "dot dot--to", "aria-hidden": "true" }), h("span", {}, leg.service === "hourly" && !leg.to ? "By the hour" : place(leg.to) || "As directed")),
      h("span", { class: "ride__meta" }, meta),
      warning ? h("span", { class: "ride__alert" }, icon("alert"), warning) : null,
      twin ? h("span", { class: "ride__alert", "data-twin": "" }, icon("alert"), twin) : null),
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
  const key = options.key;
  return groupByDay(legs).flatMap((group) => [
    h("p", { class: "day-label", "data-key": `${key}-day-${group.key}` }, group.label, h("small", {}, plural(group.legs.length, "ride"))),
    h("div", { class: "rides", "data-key": `${key}-group-${group.key}` }, group.legs.map((leg) => rideCard(leg, options))),
  ]);
}

function stat(label, value, { href, tone, note, more } = {}) {
  const body = [
    h("span", { class: "stat__label" }, label, href ? icon("arrow") : null),
    h("span", { class: "stat__value" }, value),
    note ? h("span", { class: "stat__note" }, note) : null,
    more ? h("span", { class: "stat__note" }, more) : null,
  ];
  const cls = `stat${tone ? ` stat--${tone}` : ""}`;
  return href ? h("a", { class: cls, href }, body) : h("div", { class: cls }, body);
}

function attentionRow(leg) {
  const call = leg.driver_phone ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${leg.driver_phone}` }, icon("phone"), `Call ${firstName(leg.driver)}`) : null;
  return h("div", { class: "attn", "data-key": `a-${leg.booking_id}-${leg.leg}` }, rideCard(leg, { showDay: true, alert: false }),
    h("div", { class: "attn__bar" }, h("p", {}, icon("alert"), h("span", {}, alertFor(leg))), call));
}

function daySwitch(active, flags = 0) {
  return h("div", { class: "seg seg--day", role: "group", "aria-label": "Today or Watch" },
    [["today", "Today", "#/"], ["watch", "Watch", "#/watch"]].map(([value, text, href]) => h("button", {
      type: "button", "aria-pressed": String(active === value), "data-value": value, "data-focus": `day-${value}`, onclick: () => go(href),
    }, text, value === "watch" && flags ? h("span", { class: "badge badge--red", "aria-label": `${flags} red ${flags === 1 ? "flag" : "flags"}` }, flags) : null)));
}

function dashboardBody(board) {
  const c = board.counts;
  const tiles = [
    stat("Rides today", c.today, { href: "#/bookings?when=today" }),
    stat("Need a driver, next 48 hours", c.unassigned, { href: "#/bookings?when=soon&status=unassigned", tone: c.unassigned ? "warn" : "clear", note: c.unassigned ? "Assign now" : "All rides covered" }),
    stat("On the road", c.live, { href: "#/bookings?when=upcoming&status=live" }),
    stat("Next 7 days", c.week, { href: "#/bookings?when=week" }),
  ];
  const earnings = board.money ? h("div", { class: "stats stats--money", "aria-label": "Payments, owner only", role: "group", "data-key": "money" },
    stat("Paid today", money(board.money.today_cents), { tone: "gold", note: "Bookings made today, after refunds" }),
    stat("This month", money(board.money.month_cents), { tone: "gold", note: `Bookings made in ${formats.month.format(new Date())}`, more: [board.money.tips_month_cents ? `${money(board.money.tips_month_cents)} in gratuity` : "", board.money.codes_month_count ? `Codes: ${money(board.money.codes_month_cents)} off on ${plural(board.money.codes_month_count, "booking")}` : ""].filter(Boolean).join(". ") })) : null;
  const today = board.today.length
    ? h("div", { class: "rides", "data-key": "t-list" }, board.today.map((leg) => rideCard(leg, { key: "t" })))
    : empty("No rides today", "New website bookings show up here on their own.", { quiet: true });
  const upcoming = board.upcoming.length
    ? dayGroups(board.upcoming, { key: "n" })
    : empty("Nothing booked for the next 7 days", "Paid bookings from the website appear here as soon as they come in.", { quiet: true });
  const attention = (board.attention || []).filter((leg) => alertFor(leg));
  return [
    h("div", { class: "page-head" },
      h("div", {}, h("span", { class: "eyebrow" }, formats.longDay.format(new Date())), h("h1", { class: "title", tabindex: "-1" }, `${greeting()}, ${firstName(board.name)}`)),
      daySwitch("today", board.flags),
      h("a", { class: "btn btn--ghost", href: "#/bookings" }, icon("search"), "Find a booking"), newButton()),
    h("div", { class: "stats", "data-key": "stats" }, tiles),
    earnings,
    pricesToday(board),
    attention.length ? h("section", { class: "section", "aria-labelledby": "h-attention", "data-key": "sec-attention" },
      h("div", { class: "section__head" }, h("h2", { id: "h-attention" }, "Needs attention"), h("span", { class: "count" }, plural(attention.length, "ride"))),
      h("div", { class: "rides", "data-key": "a-list" }, attention.map(attentionRow))) : null,
    board.live.length ? h("section", { class: "section", "aria-labelledby": "h-live", "data-key": "sec-live" },
      h("div", { class: "section__head" }, h("h2", { id: "h-live" }, "On the road now"), h("span", { class: "count" }, plural(board.live.length, "ride"))),
      h("div", { class: "rides", "data-key": "l-list" }, board.live.map((leg) => rideCard(leg, { showDay: true, key: "l" })))) : null,
    h("section", { class: "section", "aria-labelledby": "h-today", "data-key": "sec-today" },
      h("div", { class: "section__head" }, h("h2", { id: "h-today" }, "Today"), h("span", { class: "count" }, plural(board.today.length, "ride"))), today),
    h("section", { class: "section", "aria-labelledby": "h-next", "data-key": "sec-next" },
      h("div", { class: "section__head" }, h("h2", { id: "h-next" }, "Coming up"), board.upcoming.length ? h("span", { class: "count" }, plural(board.upcoming_total || board.upcoming.length, "ride")) : null), upcoming,
      board.upcoming_total > board.upcoming.length ? h("div", { class: "more" }, h("a", { class: "btn btn--ghost", href: "#/bookings" }, `See all ${board.upcoming_total} rides`)) : null),
  ];
}

const hrefs = (root) => new Set([...root.querySelectorAll("a[href^='#/booking/']")].map((a) => a.getAttribute("href")));

async function dashboardView(ctx) {
  const main = ctx.view;
  const board = await api("dashboard");
  if (ctx.mine !== renderToken) return;
  noteBoard(board);
  session.locations = board.locations || null;
  fill(main, ...dashboardBody(board));
  await commit(ctx, () => {
    paintBadge();
    watchLive(main);
  });
  let busyNow = false;
  const quiet = async () => {
    if (busyNow || document.hidden || openSheet() || ctx.mine !== renderToken) return;
    busyNow = true;
    try {
      const fresh = await api("dashboard");
      if (ctx.mine !== renderToken) return;
      noteBoard(fresh);
      session.locations = fresh.locations || null;
      patch(main, dashboardBody(fresh), {
        known: hrefs(main),
        after: () => {
          paintBadge();
          watchLive(main);
        },
      });
    } catch (err) {
      if (err instanceof SignedOut) expired(err);
    } finally {
      busyNow = false;
    }
  };
  session.refresh = quiet;
  poll = setInterval(quiet, 60000);
}

const BADGE_MS = 90000;
const WATCH_MS = 30000;
const WATCH_OLD_MS = 90000;
const MAP_WAIT_MS = 120000;
const MAP_MOVE_M = 200;
const MAP_TRIES = 3;
const WATCH_SOON_MS = 3 * 3600000;
const WATCH_DONE_MS = 3 * 3600000;
const WATCH_NOTE = "Rides from 3 hours ago to the next 24 hours.";
const SOFT_FLAGS = ["paused", "still-open"];
const isRed = (leg) => Boolean(leg.flag) && !SOFT_FLAGS.includes(leg.flag) && !SOFT_ALERTS.includes(leg.flag);
const carMaps = new Map();
const metersOf = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180));

function flagText(leg, now) {
  const first = firstName(leg.driver) || "The driver";
  const loc = leg.location || {};
  if (leg.flag === "no-driver") return leg.driver ? `${first} is turned off, ${dueText(leg, now)}` : `No driver, ${dueText(leg, now)}`;
  if (leg.flag === "not-on-way" && leg.other && leg.owner_ride !== "given") return `Not on the way, ${dueText(leg, now)}. ${first} is still on trip ${leg.other.ref}, ${(STATUS[leg.other.status] || "").toLowerCase()} since ${time(leg.other.status_at)}`;
  if (leg.flag === "not-on-way") return [lateText(leg, now), leg.blocked_at && offBefore(first, leg.blocked_at), trackerLocked(leg) && trackerWhy(leg)].filter(Boolean).join(". ");
  if (leg.flag === "still-open") return "Ride still open, close it";
  if (leg.flag === "late") return [`Not on location, ${dueText(leg, now)}`, stepAlert(leg)].filter(Boolean).join(". ");
  if (leg.flag === leg.alert && leg.flag) return stepAlert(leg);
  if (leg.flag === "declined") return `${first} chose not to share location`;
  if (leg.flag === "blocked") return `Location is off on ${first}'s phone, so his steps are locked${loc.over_at ? `. He says the ride was over at ${time(loc.over_at)}. Open the booking and complete it` : ""}`;
  if (leg.flag === "rough") return `Only a rough location from ${first}'s phone. Ask him to turn on Precise Location for his browser`;
  if (loc.notice !== "agreed") return `No location. ${first} has not read the location statement yet`;
  const quiet = loc.last ? `No location for ${span(now - Date.parse(loc.last.taken_at))}` : "No location yet";
  if (loc.tracker && loc.tracker.place_at) return `${quiet}. The tracker app stopped on ${first}'s phone, or there is no signal`;
  return loc.mark && loc.mark.kind === "paused" ? `${quiet}. The ride page is in the background on ${first}'s phone` : quiet;
}

const mapLost = () => h("span", { class: "watch__lost" }, "Map not loaded. Open in Maps.");

function carMap(leg) {
  const { last, map } = leg.location || {};
  if (!last || !map) return null;
  const id = leg.assignment_id;
  const kept = carMaps.get(id);
  const waited = kept && Date.now() - kept.at >= MAP_WAIT_MS;
  const again = !kept || (kept.lost ? waited || kept.misses < MAP_TRIES : waited && metersOf(kept, last) >= MAP_MOVE_M);
  if (again) carMaps.set(id, { src: map.src, lat: last.lat, lng: last.lng, at: Date.now(), misses: kept && kept.lost ? kept.misses : 0, lost: false });
  const { src, lost } = carMaps.get(id);
  const lose = (event) => {
    const missed = carMaps.get(id);
    carMaps.set(id, { ...missed, at: Date.now(), misses: missed.misses + 1, lost: true });
    event.target.replaceWith(mapLost());
  };
  return h("a", { class: "watch__map", href: mapsAt(last), target: "_blank", rel: "noopener noreferrer", "aria-label": `Open ${firstName(leg.driver)}'s car in Google Maps`, "data-keep": `map-${id}` },
    lost ? mapLost() : h("img", { loading: "lazy", referrerpolicy: "strict-origin-when-cross-origin", src, width: String(map.width), height: String(map.height), alt: "", onerror: lose }));
}

function watchWhere(leg, now) {
  const loc = leg.location;
  if (!loc) return "";
  if (loc.rider_off) return "Tracking is off";
  if (!loc.last) return leg.flag || loc.notice !== "agreed" ? "" : "Waiting for the first location";
  if (isHeld(leg)) return "";
  return `Location ${agoOf(now - Date.parse(loc.last.taken_at))}${leg.car ? `, ${leg.car.near ? spotText(leg.car) : gapText(leg.car)}` : ""}`;
}

function watchTracker(leg, now) {
  const t = trackerOf(leg);
  if (!t || leg.owner_ride || !["assigned", ...LIVE].includes(leg.status)) return null;
  const fresh = t.set_at && now - Date.parse(t.set_at) < TRACK_NEW_MS ? `, new phone ${time(t.set_at)}` : "";
  if (t.free) return { text: `No tracker app needed, ${t.free.by || "dispatch"} allowed it` };
  if (leg.status === "assigned") {
    const soon = Date.parse(leg.starts_at) - now <= TRACK_SOON_MS;
    if (t.heard) return { text: `Tracker app on${fresh}` };
    if (t.other) return { text: "Uses the tracker app for another company, On the Way is locked", warn: soon };
    if (t.set) return soon ? { text: `Tracker app not started, On the Way is locked${fresh}`, warn: true } : { text: `Tracker app set up${fresh}` };
    return { text: soon ? "Tracker app not set up, On the Way is locked" : "Tracker app not set up yet", warn: soon };
  }
  if (t.over_at) return leg.flag === "still-open" ? null : { text: `Ride still open, the app's places stopped counting at ${time(t.over_at)}`, warn: true };
  if (t.place_at) return now - Date.parse(t.place_at) < TRACK_LATE_MS ? { text: `Tracker app on${fresh}` } : { text: `Tracker app stopped${fresh}`, warn: true };
  return t.set ? { text: `Tracker app not started${fresh}`, warn: true } : { text: "No tracker app" };
}

function watchJob(leg, now) {
  const span = rideSpan(Object.fromEntries((leg.times || []).map((entry) => [entry.status, entry.at])), now);
  const done = leg.status === "completed";
  const booked = bookedHours(leg);
  if (!span || (!done && !booked)) return null;
  const label = !done ? "Onboard" : span.start === "onboard" ? "Ride time" : `${STATUS[span.start]} to Ride completed`;
  const over = span.start === "onboard" ? overOf(leg, span.ms) : 0;
  return { text: `${label} ${longSpan(span.ms)}${booked ? `, booked ${booked}` : ""}`, over: over ? `${longSpan(over)} over the booked hours.${done ? " Check the booking." : ""}` : "" };
}

function watchRow(row, now, reload) {
  const leg = SOFT_ALERTS.includes(row.alert) && !isRed(row) ? { ...row, flag: row.alert } : row;
  const state = legState(leg);
  const live = LIVE.includes(state);
  const first = firstName(leg.driver);
  const who = leg.passenger || leg.rider || "Rider";
  const to = leg.to ? `to ${shortPlace(leg.to)}` : leg.service === "hourly" ? `by the hour${leg.hours ? `, ${plural(leg.hours, "hour")}` : ""}` : "as directed";
  const near = [relativeDay(leg.starts_at) === "Today" ? "" : shortWhen(leg.starts_at), leg.leg === 2 ? "Return" : ""].filter(Boolean).join(", ");
  const id = `${leg.booking_id}-${leg.leg}`;
  const where = live ? watchWhere(leg, now) : "";
  const target = ["on_the_way", "arrived"].includes(leg.status) ? ["Car to pickup", leg.from] : leg.status === "onboard" && leg.to ? ["Car to drop-off", leg.to] : null;
  const last = live && leg.location && leg.location.last;
  const step = leg.status && leg.status !== "assigned" ? `${state === "completed" ? goesAt(leg.status_at) : `since ${time(leg.status_at)}`}${leg.step_by === "dispatch" ? ", marked by dispatch" : ""}` : "";
  const job = watchJob(leg, now);
  const tracker = watchTracker(leg, now);
  const toBooking = (label, key, ghost) => h("a", { class: cls("btn btn--sm", ghost && "btn--ghost"), href: `#/booking/${leg.booking_id}`, "data-focus": `${key}-${id}` }, label);
  const selfDrive = (ghost) => (isOwner() ? h("button", { class: cls("btn btn--sm", ghost && "btn--ghost"), type: "button", "data-focus": `self-${id}`, onclick: (event) => driveSelf(leg, reload, event.currentTarget) }, "I drive this ride") : null);
  const callDriver = (ghost) => (leg.driver_phone ? h("a", { class: cls("btn btn--sm", ghost && "btn--ghost"), href: `tel:${leg.driver_phone}`, "data-focus": `call-${id}` }, icon("phone"), `Call ${first}`) : null);
  const given = leg.owner_ride === "given";
  const actions = !isRed(leg) ? (leg.flag === "still-open" ? [toBooking("Open the booking", "close", true), callDriver(true)] : leg.flag && leg.flag !== "paused" ? [callDriver(true)] : [])
    : leg.flag === "no-driver" ? [toBooking("Assign a driver", "assign"), selfDrive(true)]
      : leg.flag === "not-confirmed" ? [callDriver(), sendButton(leg, reload), heardButton(leg, reload)]
      : leg.flag !== "not-on-way" ? [callDriver()]
        : given ? [isOwner() ? selfDrive() : callDriver()]
          : leg.other ? [h("a", { class: "btn btn--sm", href: `#/booking/${leg.other.booking_id}`, "data-focus": `other-${id}` }, "Open that ride")]
            : driverLinks() && !hasLink(leg) ? [toBooking("Send the link", "link"), callDriver(true)] : [callDriver()];
  return h("article", { class: cls("watch", isRed(leg) && "watch--flag", leg.flag && !isRed(leg) && "watch--soft", live && "watch--live", state === "completed" && "watch--done"), "data-key": `w-${id}`, id: `watch-${id}` },
    h("a", { class: "watch__ride", href: `#/booking/${leg.booking_id}`, "data-focus": `ride-${id}` },
      h("span", { class: "ride__time" }, h("b", {}, clock(leg.starts_at)), near ? h("span", {}, near) : null, state === "completed" || live ? null : h("span", { class: "watch__due" }, dueText(leg, now).replace(/^(pickup|start) (was )?/, ""))),
      h("span", { class: "watch__trip" }, h("b", {}, who), h("span", {}, `${shortPlace(leg.from) || "Pickup to be confirmed"} ${to}`), h("span", { class: "num" }, `#${leg.ref}`, leg.vehicle ? `, ${leg.vehicle}` : ""))),
    leg.flag ? h("div", { class: cls("watch__flag", !isRed(leg) && "watch__flag--soft") }, h("p", {}, icon(isRed(leg) ? "alert" : "pin"), h("span", {}, `${flagText(leg, now)}.`, leg.mailed_at ? h("small", {}, ` Owner emailed ${time(leg.mailed_at)}.`) : null)), actions.some(Boolean) ? h("div", { class: "watch__acts" }, actions) : null) : null,
    h("div", { class: "watch__driver" },
      h("div", { class: "watch__step" }, statusChip(leg), step ? h("span", {}, step) : null),
      leg.driver ? h("p", { class: "watch__name" }, h("span", { class: "avatar", "aria-hidden": "true" }, initials(leg.driver)), h("b", {}, leg.driver)) : null,
      job ? h("p", { "data-job": "" }, icon("clock"), job.text) : null,
      job && job.over ? h("p", { class: "watch__warn", "data-over": "" }, icon("alert"), job.over) : null,
      where ? h("p", { "data-where": "" }, icon("pin"), where) : null,
      tracker ? h("p", { class: tracker.warn ? "watch__warn" : null, "data-tracker": "" }, icon(tracker.warn ? "alert" : "pin"), h("span", {}, tracker.text)) : null,
      leg.owner_ride === "drives" ? h("p", { "data-self": "" }, "The owner drives this ride") : null,
      ...watchTold(leg, reload),
      ...watchNotice(leg, reload),
      leg.unmapped ? h("p", { class: "watch__warn", "data-unmapped": "" }, icon("alert"), h("span", {}, UNMAPPED)) : null,
      leg.far && leg.far.step === "completed" ? h("p", { "data-far": "" }, icon("pin"), `Completed ${gapText(leg.far, "the drop-off")}`) : null,
      last ? h("div", { class: "watch__links" }, h("a", { class: "link small", href: mapsAt(last), target: "_blank", rel: "noopener noreferrer" }, "Open in Maps"), target && target[1] ? h("a", { class: "link small", href: mapsTo(last, target[1]), target: "_blank", rel: "noopener noreferrer" }, target[0]) : null) : null),
    live ? carMap(leg) : null);
}

function jumpText(leg, now) {
  const first = firstName(leg.driver);
  const [text] = flagText(leg, now).split(". ");
  return first && leg.owner_ride !== "given" && !text.startsWith(`${first} `) ? `${first}: ${text}` : text;
}

function watchBody(board, now, { old = false, reload }) {
  const rides = board.rides;
  const done = rides.filter((leg) => leg.status === "completed" && now - Date.parse(leg.status_at) <= WATCH_DONE_MS);
  const open = rides.filter((leg) => leg.status !== "completed");
  const red = open.filter(isRed);
  const soon = red.filter((leg) => leg.flag !== "no-driver" || Date.parse(leg.starts_at) - now <= WATCH_SOON_MS);
  const later = red.filter((leg) => !soon.includes(leg));
  const untold = open.filter(needsTelling);
  const jumpTo = (leg, key, ...inside) => h("button", { class: "watch-jump", type: "button", "data-focus": `${key}-${leg.booking_id}-${leg.leg}`, onclick: () => {
    const row = document.getElementById(`watch-${leg.booking_id}-${leg.leg}`);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.querySelector("a").focus({ preventScroll: true });
  } }, ...inside, icon("chevron", "icon--right"));
  const jump = (leg) => h("li", {}, jumpTo(leg, "jump", h("b", {}, time(leg.starts_at)), h("span", {}, jumpText(leg, now))));
  const list = (legs, key) => h("div", { class: "watches", "data-key": key }, legs.map((leg) => watchRow(leg, now, reload)));
  return [
    h("div", { class: "page-head", "data-key": "watch-head" },
      h("div", {}, h("span", { class: "eyebrow" }, `Updated ${time(board.now)}`), h("h1", { class: "title", tabindex: "-1" }, "Watch"), h("p", { class: "muted" }, WATCH_NOTE)),
      daySwitch("watch", red.length)),
    old ? h("p", { class: "notice notice--error watch-old", role: "alert", "data-key": "watch-old" }, icon("alert"), h("span", {}, `Not updating since ${time(board.now)}. Check the internet. This screen updates by itself when the connection is back.`)) : null,
    board.gps ? null : h("p", { class: "notice notice--warn", "data-key": "watch-gps" }, icon("pin"), h("span", {}, "Live GPS is off, so this screen cannot see the cars. The owner turns it on in Team.")),
    red.length ? h("section", { class: "watch-red", "aria-labelledby": "h-red", "data-key": "watch-red" }, h("h2", { id: "h-red" }, icon("alert"), red.length === 1 ? "1 ride needs you" : `${red.length} rides need you`), h("ul", { role: "list" }, soon.map(jump), later.length ? h("li", {}, jumpTo(later[0], "later", h("span", {}, later.length === 1 ? "1 later ride has no driver" : `${later.length} later rides have no driver`))) : null))
      : open.length && !old ? h("p", { class: "notice notice--ok", "data-key": "watch-ok" }, icon("check"), h("span", {}, "No red flags right now.")) : null,
    untold.length ? h("div", { class: "watch-untold", "data-key": "watch-untold" }, jumpTo(untold[0], "untold", icon("mail"), h("span", {}, untold.length === 1 ? "1 rider does not have the driver's details yet." : `${untold.length} riders do not have the driver's details yet.`))) : null,
    open.length ? h("section", { class: "section", "aria-labelledby": "h-open", "data-key": "watch-open" }, h("div", { class: "section__head" }, h("h2", { id: "h-open" }, "Now and next"), h("span", { class: "count" }, plural(open.length, "ride"))), list(open, "w-open"))
      : empty("No rides in the next 24 hours", "New bookings show up here on their own.", { quiet: true }),
    done.length ? h("section", { class: "section", "aria-labelledby": "h-done", "data-key": "watch-done" }, h("div", { class: "section__head" }, h("h2", { id: "h-done" }, "Done in the last 3 hours"), h("span", { class: "count" }, plural(done.length, "ride"))), list(done, "w-done")) : null,
  ];
}

const screenLock = { on: false, held: null };
async function screenOn() {
  if (!screenLock.on || screenLock.held || !navigator.wakeLock || document.hidden) return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!screenLock.on) return void lock.release();
    screenLock.held = lock;
    lock.addEventListener("release", () => {
      if (screenLock.held === lock) screenLock.held = null;
    });
  } catch {}
}
function screenFree() {
  screenLock.on = false;
  const lock = screenLock.held;
  screenLock.held = null;
  if (lock) lock.release().catch(() => {});
}

async function watchView(ctx) {
  const main = ctx.view;
  let board = await api("watch");
  if (ctx.mine !== renderToken) return;
  let got = Date.now();
  let skew = Date.parse(board.now) - got;
  let known = new Set();
  let asking = false;
  const isOld = () => Date.now() - got > WATCH_OLD_MS;
  const nowAt = () => Date.now() + skew;
  const reds = () => board.rides.filter(isRed);
  let aging = 0;
  const age = () => {
    clearTimeout(aging);
    aging = setTimeout(() => {
      if (ctx.mine === renderToken && isOld() && !openSheet()) paint();
    }, WATCH_OLD_MS + 500);
  };
  const nameTab = () => {
    const n = reds().length;
    Object.assign(session, { flags: n, seen: got });
    paintBadge();
    document.title = `${n && !isOld() ? `(${n}) ` : ""}Watch | NYC LUX RIDE Dispatch`;
  };
  const paint = () => {
    patch(main, watchBody(board, nowAt(), { old: isOld(), reload }), { move: false, vt: false });
    nameTab();
    watchLive(main);
  };
  const tell = () => {
    const now = reds();
    const fresh = now.filter((leg) => !known.has(`${legKey(leg)} ${leg.flag}`));
    known = new Set(now.map((leg) => `${legKey(leg)} ${leg.flag}`));
    if (fresh.length) announce(fresh.map((leg) => `${time(leg.starts_at)}, ${flagText(leg, nowAt())}`).join(". "));
  };
  async function reload() {
    if (asking || openSheet() || ctx.mine !== renderToken) return;
    asking = true;
    if (isOld()) paint();
    try {
      const fresh = await api("watch");
      if (ctx.mine !== renderToken) return;
      board = fresh;
      got = Date.now();
      skew = Date.parse(board.now) - got;
      age();
      paint();
      tell();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (ctx.mine === renderToken && isOld()) paint();
    } finally {
      asking = false;
    }
  }
  fill(main, ...watchBody(board, nowAt(), { reload }));
  known = new Set(reds().map((leg) => `${legKey(leg)} ${leg.flag}`));
  screenLock.on = true;
  await commit(ctx, () => {
    nameTab();
    watchLive(main);
  });
  session.refresh = () => {
    screenOn();
    return reload();
  };
  session.teardown = () => {
    clearTimeout(aging);
    screenFree();
  };
  age();
  screenOn();
  poll = setInterval(reload, WATCH_MS);
}

async function driveSelf(leg, after, button) {
  const release = busy(button);
  let setting;
  let drivers;
  try {
    [setting, drivers] = await Promise.all([api("watch-setting"), driverOptions()]);
  } catch (err) {
    if (err instanceof SignedOut) return expired(err);
    await release();
    return toast(errorText(err), { warn: true });
  }
  await release();
  const mine = setting.driver && setting.driver.active ? { ...drivers.find((d) => d.id === setting.driver.id), ...setting.driver } : null;
  const begun = Date.parse(leg.starts_at) <= Date.now();
  const select = mine || !drivers.length ? null : h("select", { class: "select", id: "self-driver", "data-autofocus": true }, h("option", { value: "" }, "Choose a driver"), drivers.map((d) => h("option", { value: d.id }, d.name)));
  const error = h("p", { class: "error-text", role: "alert" });
  const yes = h("button", { class: "btn", type: "button", "data-autofocus": mine ? true : null }, "I drive this ride");
  const over = begun ? h("button", { class: "btn btn--ghost", type: "button" }, "The ride is over") : null;
  const told = leg.has_email === false ? "This booking has no email, so call the rider." : riderMail() ? `The rider gets your name and ${mine && mine.phone ? phoneText(mine.phone) : "phone"} by email.` : "";
  const s = sheet("Drive this ride yourself", [
    h("p", {}, mine ? `The ride goes to ${mine.name}. You get no alerts for this ride. ${told}`.trim() : drivers.length ? "Which saved driver are you? The portal remembers it." : "Save yourself as a driver first, with your phone, TLC license, car and plate."),
    over && (mine || select) ? h("p", { class: "small muted" }, "If the ride is over, tap The ride is over. The portal saves it under your name and sends the rider nothing.") : null,
    select ? h("div", { class: "field" }, h("label", { class: "field__label", for: "self-driver" }, "You are"), select) : null,
    error,
    h("div", { class: "btn-row" }, mine || select ? yes : null, mine || select ? over : null, mine ? null : h("a", { class: "btn btn--ghost", href: "#/drivers/new" }, icon("plus"), "Add yourself as a driver"), h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now")),
  ], { returnTo: () => (button.isConnected ? button : null) });
  const take = async (pressed, ended) => {
    const id = mine ? mine.id : select.value;
    if (!id) {
      error.textContent = "Choose a driver first.";
      return select.focus();
    }
    const stop = busy(pressed);
    try {
      if (!mine) await api("watch-setting-save", { driver: id });
      await api("assign", { booking: leg.booking_id, leg: leg.leg, driver: id, expected: leg.assignment_id || null, self: true, ...(ended && { over: true }) });
      await stop({ reset: false });
      cache.drivers = null;
      s.close({ silent: true });
      toast(ended ? "Ride completed" : "The ride is yours");
      refreshBadge();
      after();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await stop();
      error.textContent = errorText(err);
    }
  };
  yes.addEventListener("click", () => take(yes, false));
  if (over) over.addEventListener("click", () => take(over, true));
}

const WHEN = [["upcoming", "Upcoming"], ["today", "Today"], ["past", "Past"], ["all", "All"]];
const WINDOWS = [...WHEN, ["soon", "Next 48 hours"], ["week", "Next 7 days"]];
const FILTERS = [["any", "Any status"], ["unassigned", "Needs a driver"], ["assigned", "Assigned"], ["live", "On the road"], ["completed", "Completed"], ["refunded", "Refunded"]];

const oneOf = (value, list, fallback) => (list.some(([key]) => key === value) ? value : fallback);
const windowOf = (query) => oneOf(query.get("when"), WINDOWS, "upcoming");
const filterName = (list, value) => list.find(([key]) => key === value)[1];
const listLabel = (view, when) => (view === "calendar" || when === "all" ? "All bookings" : filterName(WINDOWS, when));

const thumbs = new ResizeObserver((entries) => {
  for (const entry of entries) placeThumb(entry.target);
});

function placeThumb(group) {
  if (!group.isConnected) return thumbs.unobserve(group);
  const on = group.querySelector('button[aria-pressed="true"]');
  const thumb = group.querySelector(".seg__thumb");
  if (!thumb) return;
  if (!on || !on.offsetWidth) {
    group.classList.remove("has-thumb");
    return;
  }
  thumb.style.setProperty("--x", `${on.offsetLeft}px`);
  thumb.style.setProperty("--y", `${on.offsetTop}px`);
  thumb.style.setProperty("--w", `${on.offsetWidth}px`);
  thumb.style.setProperty("--h", `${on.offsetHeight}px`);
  group.classList.add("has-thumb");
  if (!group.classList.contains("is-ready")) requestAnimationFrame(() => requestAnimationFrame(() => group.classList.add("is-ready")));
}

const VIEW_KEY = "nlr-bookings-view";
const RANGE_KEY = "nlr-bookings-range";
const wide = matchMedia("(min-width: 1024px)");
const keyDate = (key) => new Date(`${key}T12:00:00Z`);
const isKey = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(keyDate(value).getTime()) && keyDate(value).toISOString().slice(0, 10) === value;
const keyFormat = (options) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
const keyFormats = {
  long: keyFormat({ weekday: "long", month: "long", day: "numeric" }),
  monthDay: keyFormat({ month: "long", day: "numeric" }),
  weekday: keyFormat({ weekday: "long" }),
  dow: keyFormat({ weekday: "short" }),
  month: keyFormat({ month: "long", year: "numeric" }),
  monthName: keyFormat({ month: "long" }),
  monthShort: keyFormat({ month: "short" }),
};
const fmt = (format, key) => format.format(keyDate(key));
const weekOf = (key) => shiftDay(key, -keyDate(key).getUTCDay());
const monthOf = (key) => `${key.slice(0, 7)}-01`;
const addMonths = (key, n) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
};
const sameDayIn = (key, n) => {
  const last = shiftDay(addMonths(key, n + 1), -1);
  const want = `${addMonths(key, n).slice(0, 8)}${key.slice(8)}`;
  return isKey(want) && want <= last ? want : last;
};
const keyRelative = (key) => (key === todayKey() ? "Today" : key === tomorrowKey() ? "Tomorrow" : key === yesterdayKey() ? "Yesterday" : "");
const shortPlace = (value) => place(value).split(",")[0].trim();
const legKey = (leg) => `${leg.booking_id}-${leg.leg}`;
const cls = (...names) => names.filter(Boolean).join(" ");
const needText = (n) => `${n} ${n === 1 ? "needs" : "need"} a driver`;
const typing = (el) => Boolean(el && (el.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)));
const WEEKDAYS = [["Sun", "Sunday"], ["Mon", "Monday"], ["Tue", "Tuesday"], ["Wed", "Wednesday"], ["Thu", "Thursday"], ["Fri", "Friday"], ["Sat", "Saturday"]];
const BARS = [["open", "Needs a driver"], ["assigned", "Assigned"], ["live", "On the road"], ["completed", "Completed"], ["refunded", "Refunded"]];
const ZERO = { rides: 0, needs_driver: 0, open: 0, assigned: 0, live: 0, completed: 0, refunded: 0, not_closed: 0 };

function storeGet(name) {
  try {
    return localStorage.getItem(name) || "";
  } catch {
    return "";
  }
}

function storeSet(name, value) {
  try {
    localStorage.setItem(name, value);
  } catch {}
}

function restart(el, name) {
  const family = name.includes("--") ? name.slice(0, name.lastIndexOf("--") + 2) : `${name}--`;
  el.classList.remove(name, ...[...el.classList].filter((c) => c.startsWith(family)));
  void el.offsetWidth;
  el.classList.add(name);
}

function put(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function attr(el, name, value) {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function slideIn(el, dir) {
  if (!el.isConnected || !el.animate) return;
  const frames = calm.matches || !dir
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, transform: `translateX(${dir * ms("--shift")}px)` }, { opacity: 1, transform: "none" }];
  el.animate(frames, { duration: calm.matches ? 120 : ms("--t-page"), easing: "cubic-bezier(.16,1,.3,1)" });
}

function weekName(start) {
  const end = shiftDay(start, 6);
  return `${fmt(keyFormats.monthDay, start)} to ${start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(8)) : fmt(keyFormats.monthDay, end)}`;
}

function setBadge(el, text) {
  if (!text) {
    el.classList.remove("is-on");
    return;
  }
  const changed = el.classList.contains("is-on") && el.textContent !== text;
  el.textContent = text;
  el.classList.add("is-on");
  if (changed) restart(el, "is-changed");
}

function later(work) {
  requestAnimationFrame(() => setTimeout(work, 0));
}

function idle(work) {
  if ("requestIdleCallback" in window) requestIdleCallback(work, { timeout: 1200 });
  else setTimeout(work, 250);
}

function swipeable(el, { onSwipe, follow = el }) {
  let start = null;
  let dragging = false;
  let swallow = 0;
  const reset = (animate) => {
    const current = follow.style.getPropertyValue("transform");
    follow.style.removeProperty("transform");
    if (!follow.getAttribute("style")) follow.removeAttribute("style");
    if (animate && current && !calm.matches) follow.animate([{ transform: current }, { transform: "none" }], { duration: ms("--t-move"), easing: "cubic-bezier(.16,1,.3,1)" });
  };
  el.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") return;
    const edge = event.clientX <= 24 || event.clientX >= window.innerWidth - 24;
    start = { x: event.clientX, y: event.clientY, edge };
    dragging = false;
  }, { passive: true });
  el.addEventListener("pointermove", (event) => {
    if (!start || event.pointerType !== "touch") return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!dragging && Math.abs(dx) > 10 && Math.abs(dx) > 2 * Math.abs(dy) && !start.edge) dragging = true;
    if (dragging && !calm.matches) follow.style.setProperty("transform", `translateX(${Math.sign(dx) * Math.min(32, Math.abs(dx) * 0.3)}px)`);
  }, { passive: true });
  const end = (event, cancelled) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const counts = !cancelled && !start.edge && Math.abs(dx) >= 64 && Math.abs(dx) > 2 * Math.abs(dy);
    if (dragging || counts) swallow = event.timeStamp;
    start = null;
    dragging = false;
    if (!counts) return reset(true);
    const offset = parseFloat(follow.style.getPropertyValue("transform").replace(/^translateX\(/, "")) || 0;
    let held = true;
    const release = (animate = false) => {
      if (!held) return;
      held = false;
      reset(animate);
    };
    const settle = () => (moving ? moving.updateCallbackDone.catch(() => {}) : Promise.resolve()).then(() => release(true));
    Promise.resolve(onSwipe(dx < 0 ? 1 : -1, { offset, release })).then(settle, settle);
  };
  el.addEventListener("pointerup", (event) => end(event, false), { passive: true });
  el.addEventListener("pointercancel", (event) => end(event, true), { passive: true });
  el.addEventListener("click", (event) => {
    if (swallow && event.timeStamp - swallow < 600) {
      event.preventDefault();
      event.stopPropagation();
    }
    swallow = 0;
  }, true);
}

let gridSerial = 0;

function monthGrid({ variant, onPick, onMonth, counts, shown: shownOf, needs }) {
  const id = `mgrid-${(gridSerial += 1)}`;
  const title = h("p", { class: "mgrid__title", id });
  const step = (n) => h("button", { class: `mgrid__step mgrid__step--${n < 0 ? "prev" : "next"}`, type: "button", onclick: () => onMonth(n) });
  const prev = step(-1);
  const next = step(1);
  const body = h("div", { class: "mgrid__body", role: "rowgroup" });
  const cells = [];
  for (let r = 0; r < 6; r += 1) {
    const row = h("div", { class: "mgrid__row", role: "row" });
    for (let c = 0; c < 7; c += 1) {
      const button = h("button", { class: "mday", type: "button", role: "gridcell", onclick: () => onPick(button.dataset.day) },
        h("span", { class: "mday__n", "aria-hidden": "true" }),
        variant === "mini" ? null : h("span", { class: "mday__count", "aria-hidden": "true" }),
        h("span", { class: "mday__badge", "aria-hidden": "true" }),
        variant === "mini" ? null : h("span", { class: "mday__bar", "aria-hidden": "true" }));
      cells.push(button);
      row.append(button);
    }
    body.append(row);
  }
  const grid = h("div", { class: `mgrid mgrid--${variant}`, role: "grid", "aria-labelledby": id },
    h("div", { class: "mgrid__row mgrid__dows", role: "row" }, WEEKDAYS.map(([short, long]) => h("span", { class: "mgrid__dow", role: "columnheader", "aria-label": long }, variant === "big" ? short : short.slice(0, 1)))),
    body);
  const root = h("div", { class: `mgrid-wrap mgrid-wrap--${variant}` }, h("div", { class: "mgrid__head" }, prev, title, next), grid);
  let month = "";
  let selected = "";
  function label(key, c) {
    const n = shownOf(c);
    const need = needs(key, c);
    const mix = BARS.filter(([b]) => b !== "open" && c[b]).map(([b, name]) => `${c[b]} ${name.toLowerCase()}`);
    return [fmt(keyFormats.long, key), keyRelative(key).toLowerCase(), n ? plural(n, "ride") : "no rides", need ? needText(need) : "", ...mix].filter(Boolean).join(", ");
  }
  function paint({ month: m, selected: s, dir = 0 }) {
    month = m;
    selected = s;
    const today = todayKey();
    title.textContent = fmt(keyFormats.month, month);
    for (const [button, n] of [[prev, -1], [next, 1]]) {
      const other = addMonths(month, n);
      button.setAttribute("aria-label", `${n < 0 ? "Previous" : "Next"} month, ${fmt(keyFormats.monthName, other)}`);
      fill(button, n < 0 ? icon("chevron", "icon--left") : null, h("span", {}, fmt(keyFormats.monthShort, other)), n > 0 ? icon("chevron", "icon--right") : null);
    }
    const start = weekOf(month);
    const inside = s.slice(0, 7) === month.slice(0, 7);
    cells.forEach((button, i) => {
      const key = shiftDay(start, i);
      const c = counts(key);
      const n = shownOf(c);
      const need = needs(key, c);
      button.dataset.day = key;
      button.className = cls("mday", key.slice(0, 7) !== month.slice(0, 7) && "is-out", key === today && "is-today", key < today && "is-past", !n && "is-empty");
      button.setAttribute("aria-selected", String(key === s));
      button.tabIndex = (inside ? key === s : key === month) ? 0 : -1;
      if (key === today) button.setAttribute("aria-current", "date");
      else button.removeAttribute("aria-current");
      const text = label(key, c);
      button.setAttribute("aria-label", text);
      if (variant === "mini") button.title = text;
      button.querySelector(".mday__n").textContent = String(Number(key.slice(8)));
      const count = button.querySelector(".mday__count");
      if (count) fill(count, n ? [String(n), variant === "big" ? h("small", {}, n === 1 ? " ride" : " rides") : null] : variant === "big" && key.slice(0, 7) === month.slice(0, 7) ? h("small", {}, "No rides") : null);
      setBadge(button.querySelector(".mday__badge"), variant === "mini" ? (need ? "1" : "") : need > 9 ? "9+" : need ? String(need) : "");
      const bar = button.querySelector(".mday__bar");
      if (bar) {
        fill(bar, BARS.filter(([b]) => c[b]).map(([b]) => {
          const seg = h("i", { class: `mday__seg mday__seg--${b}` });
          seg.style.setProperty("flex-grow", String(c[b]));
          return seg;
        }));
      }
    });
    if (dir) slideIn(body, dir);
  }
  body.addEventListener("keydown", (event) => {
    const button = event.target.closest(".mday");
    if (!button || event.altKey || event.metaKey || event.ctrlKey) return;
    const key = button.dataset.day;
    const dow = keyDate(key).getUTCDay();
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -dow, End: 6 - dow };
    let to = "";
    if (event.key in moves) to = shiftDay(key, moves[event.key]);
    else if (event.key === "PageUp" || event.key === "PageDown") to = sameDayIn(key, event.key === "PageUp" ? -1 : 1);
    else if (event.key === "t" || event.key === "T") to = todayKey();
    if (!to) return;
    event.preventDefault();
    const show = () => {
      const target = cells.find((b) => b.dataset.day === to && !b.classList.contains("is-out")) || cells.find((b) => b.dataset.day === to);
      if (!target) return;
      for (const b of cells) b.tabIndex = b === target ? 0 : -1;
      target.focus();
    };
    if (to.slice(0, 7) !== month.slice(0, 7)) onMonth(to < month ? -1 : 1, { to, then: show });
    else show();
  });
  if (variant !== "mini") swipeable(body, { onSwipe: (n) => onMonth(n) });
  return {
    root, paint,
    get month() {
      return month;
    },
    focus: () => (cells.find((b) => b.tabIndex === 0) || cells[0]).focus(),
    selected: () => selected,
  };
}

function calChip(leg) {
  const state = legState(leg);
  if (state === "open" && !leg.needs_driver) return h("span", { class: "chip chip--none" }, "No driver");
  if (state === "onboard") return h("span", { class: "chip chip--onboard chip--live" }, STEP_LABEL.onboard);
  if (state === "completed") return h("span", { class: "chip chip--completed" }, STEP_LABEL.completed);
  return statusChip(leg);
}

function slot(leg) {
  const state = legState(leg);
  const key = legKey(leg);
  const who = leg.passenger && leg.rider && leg.passenger !== leg.rider ? `${leg.passenger} for ${leg.rider}` : leg.passenger || leg.rider || "Rider";
  const name = leg.passenger || leg.rider || "Rider";
  const from = shortPlace(leg.from) || "Pickup to be confirmed";
  const to = leg.service === "hourly" && !leg.to ? "By the hour" : shortPlace(leg.to) || "As directed";
  const kind = leg.leg === 2 ? "Return" : leg.service === "hourly" ? "Start" : "Pickup";
  const needs = Boolean(leg.needs_driver);
  const isLive = LIVE.includes(state);
  const past = !isLive && Date.parse(leg.starts_at) < Date.now() - 30 * 60000;
  const status = needs && state === "open" ? "needs a driver" : { open: "no driver", refunded: offWord(leg).toLowerCase(), "driver-off": "driver turned off", unclosed: "not completed", onboard: "onboard", completed: "completed" }[state] || (STATUS[state] || "").toLowerCase();
  const label = [`${time(leg.starts_at)} ${kind.toLowerCase()}`, who, `${from} to ${to}`, leg.driver && state !== "refunded" ? `driver ${leg.driver}` : "", status].filter(Boolean).join(", ");
  const meta = [
    leg.vehicle ? h("span", {}, icon("chauffeur"), leg.vehicle) : null,
    leg.passengers ? h("span", {}, icon("seat"), leg.passengers) : null,
    leg.flight ? h("span", {}, icon(leg.direction === "to-airport" && leg.leg === 1 ? "plane-depart" : "plane-arrive"), leg.flight) : null,
    leg.service === "hourly" && leg.hours ? h("span", {}, icon("clock"), plural(leg.hours, "hour")) : null,
    h("span", { class: "num" }, `#${leg.ref}`),
    leg.source === "manual" ? h("span", { "data-manual": "" }, icon("tag"), "Manual") : null,
  ];
  let act = null;
  if (state === "refunded") act = null;
  else if (needs || state === "driver-off") {
    act = h("button", { class: "btn btn--sm slot__assign", type: "button", "data-focus": `assign-${key}`, "data-quick": key, "aria-label": `${state === "driver-off" ? "Change the driver on" : "Assign a driver to"} ${name}'s ${time(leg.starts_at)} ride` },
      icon(state === "driver-off" ? "swap" : "plus"), state === "driver-off" ? "Change" : "Assign");
  } else if (leg.driver) {
    const first = firstName(leg.driver);
    act = [
      h("button", { class: "slot__driver", type: "button", "data-focus": `driver-${key}`, "data-quick": key, "aria-label": `${leg.driver}, ride details for ${name}'s ${time(leg.starts_at)} ride` },
        h("span", { class: "avatar", "aria-hidden": "true" }, initials(leg.driver)), h("span", { class: "slot__dname" }, first, h("span", { class: "slot__last" }, leg.driver.slice(first.length)))),
      leg.driver_phone && state !== "completed" ? h("a", { class: "slot__call", href: `tel:${leg.driver_phone}`, "data-focus": `call-${key}`, "aria-label": `Call ${leg.driver}`, title: phoneText(leg.driver_phone) }, icon("phone")) : null,
    ];
  }
  return h("li", { class: "agenda__row", "data-key": `c-${key}` },
    h("article", { class: cls("slot", needs && "slot--open", isLive && "slot--live", state === "refunded" && "slot--refunded", state === "completed" && "slot--done", past && "slot--past") },
      h("span", { class: "slot__time", "aria-hidden": "true" }, h("b", {}, clock(leg.starts_at)), h("span", {}, kind)),
      h("div", { class: "slot__body" },
        h("h3", { class: "slot__who" }, h("a", { class: "slot__link", href: `#/booking/${leg.booking_id}`, "aria-label": label, "data-focus": `slot-${key}` }, who)),
        h("p", { class: "slot__route", "aria-hidden": "true" }, h("span", {}, from), icon("arrow"), h("span", {}, to)),
        h("p", { class: "slot__meta", "aria-hidden": "true" }, meta)),
      h("div", { class: "slot__foot" }, h("span", { class: "slot__state" }, calChip(leg)), act ? h("span", { class: "slot__act" }, act) : null)));
}

function calendar(filters, hooks) {
  if (!isKey(filters.day)) filters.day = todayKey();
  const state = { day: filters.day, range: filters.range === "month" ? "month" : "week", today: todayKey(), week: null, month: null, error: null, failedAt: null, loadedAt: null, earlier: false };
  let alive = true;
  let refreshing = false;
  let quick = null;
  let mini = monthOf(state.day);
  const store = new Map();
  const tickets = { week: 0, month: 0, mini: 0 };
  const cleanups = [];
  const isAlive = () => alive && hooks.alive();

  const slotOf = (op, start, days, status) => `${filters.q}|${status}|${op}|${start}|${days}`;
  function fetchRange(op, start, days, { fresh = false, status = filters.status } = {}) {
    const k = slotOf(op, start, days, status);
    const hit = store.get(k);
    if (hit && !fresh && performance.now() - hit.at < 60000) return hit.promise;
    const entry = { at: performance.now(), value: null };
    entry.promise = api(op, { start, days, q: filters.q, status }).then((value) => {
      entry.value = value;
      return value;
    });
    entry.promise.catch(() => {
      if (store.get(k) === entry) store.delete(k);
    });
    store.set(k, entry);
    return entry.promise;
  }
  const cached = (op, start, days) => {
    const hit = store.get(slotOf(op, start, days, filters.status));
    return hit && hit.value && performance.now() - hit.at < 60000 ? hit.value : null;
  };

  const shownOf = (c) => (filters.status === "refunded" ? c.refunded : c.rides);
  const needsOf = (key, c) => (key >= todayKey() ? c.needs_driver : 0);
  function countsFor(key) {
    const w = state.week;
    if (w && key >= w.start && key <= shiftDay(w.start, 6)) return w.counts[key] || ZERO;
    const m = state.month;
    if (m && key >= m.start && key <= shiftDay(m.start, 41)) return m.counts[key] || ZERO;
    return ZERO;
  }
  function busiest() {
    let max = 0;
    for (const source of [state.week, state.month]) if (source) for (const c of Object.values(source.counts)) max = Math.max(max, shownOf(c));
    return max || 1;
  }
  const filtered = () => Boolean(filters.q || filters.status !== "any");
  const rowsOf = (key) => (state.week && key >= state.week.start && key <= shiftDay(state.week.start, 6) ? state.week.rows.filter((r) => dayKey(r.starts_at) === key) : []);

  const liveText = h("p", { class: "sr-only", "data-cal-live": "", role: "status", "aria-live": "polite" });
  let sayTimer = 0;
  const say = (text) => {
    clearTimeout(sayTimer);
    liveText.textContent = "";
    sayTimer = setTimeout(() => {
      liveText.textContent = text;
    }, 40);
  };
  const dayLine = (key) => {
    const c = countsFor(key);
    const n = shownOf(c);
    const need = needsOf(key, c);
    return `${fmt(keyFormats.long, key)}. ${n ? plural(n, "ride") : "No rides"}${need ? `, ${needText(need)}` : ""}.`;
  };

  const monthLabel = h("span", {});
  const monthName = h("span", {});
  const monthYear = h("span", { class: "cal__year" });
  monthLabel.append(monthName, monthYear);
  const monthButton = h("button", { class: "cal__month", type: "button", "aria-haspopup": "dialog", onclick: () => openPicker() }, monthLabel, icon("chevron"));
  const monthTitle = h("p", { class: "cal__month cal__month--title" });
  const sum = h("p", { class: "cal__sum" });
  const pill = h("button", { class: "tag cal__pill", type: "button", onclick: () => pillTap() });
  const rangeSeg = h("div", { class: "seg seg--range", role: "group", "aria-label": "Range" },
    [["week", "Week"], ["month", "Month"]].map(([value, text]) => h("button", { type: "button", "aria-pressed": String(state.range === value), "data-value": value, onclick: () => setRange(value) }, text)),
    h("span", { class: "seg__thumb", "aria-hidden": "true" }));
  const prevBtn = h("button", { class: "icon-btn", type: "button", onclick: () => stepRange(-1) }, icon("chevron", "icon--left"));
  const todayBtn = h("button", { class: "btn btn--quiet btn--sm", type: "button", onclick: () => select(todayKey(), { from: "today" }) }, "Today");
  const nextBtn = h("button", { class: "icon-btn", type: "button", onclick: () => stepRange(1) }, icon("chevron", "icon--right"));
  const nav = h("div", { class: "cal__nav", role: "group", "aria-label": "Change dates" }, prevBtn, todayBtn, nextBtn);
  const bar = h("div", { class: "cal__bar" }, monthButton, monthTitle, h("div", { class: "cal__tools" }, sum, pill, rangeSeg, nav));

  const thumb = h("span", { class: "strip__thumb", "aria-hidden": "true" });
  const tiles = Array.from({ length: 7 }, () => {
    const button = h("button", { class: "tile", type: "button", onclick: () => select(button.dataset.day) },
      h("span", { class: "tile__in", "aria-hidden": "true" },
        h("span", { class: "tile__dow" }), h("span", { class: "tile__num" }), h("span", { class: "tile__load" }, h("i", {})),
        h("span", { class: "tile__rides" }), h("span", { class: "tile__need" })),
      h("span", { class: "tile__badge", "aria-hidden": "true" }));
    button.addEventListener("keydown", stripKey);
    return button;
  });
  const strip = h("div", { class: "strip", role: "group" }, thumb, tiles);
  const sentinel = h("span", { class: "cal__sentinel", "aria-hidden": "true" });
  const stripWrap = h("div", { class: "cal__strip" }, strip);

  const notice = (tone, ...kids) => revealBox(h("p", { class: `notice notice--${tone} cal__note` }, icon("alert"), ...kids));
  const failText = h("span", {});
  const failBox = notice("warn", failText, h("button", { class: "link small", type: "button", onclick: () => quiet({ retry: true }) }, "Try again"));
  const offBox = notice("info", h("span", {}, "You are offline. Showing what was loaded."));
  const cutBox = notice("info", h("span", {}, "Showing the first 500 rides. Search to narrow it."));
  const notes = h("div", { class: "cal__notes" }, failBox, offBox, cutBox);

  const eyebrow = h("span", { class: "eyebrow dayhead__eyebrow" });
  const title = h("h2", { class: "dayhead__title", tabindex: "-1" });
  const chips = h("div", { class: "chips dayhead__chips" });
  const agenda = h("ol", { class: "agenda" });
  const dayBox = h("div", { class: "cal__day" }, h("div", { class: "dayhead" }, h("div", { class: "dayhead__text" }, eyebrow, title), chips), agenda);
  const main = h("div", { class: "cal__main" }, notes, dayBox);

  let bigGrid = null;
  let miniGrid = null;
  const makeBig = () => monthGrid({
    variant: "big", counts: (key) => countsFor(key), shown: shownOf, needs: needsOf,
    onPick: (key) => select(key),
    onMonth: (n, after) => {
      select(after ? after.to : sameDayIn(state.day, n), { focusCell: Boolean(after) }).then(() => after && after.then());
    },
  });
  const miniCounts = new Map();
  const makeMini = () => monthGrid({
    variant: "mini", counts: (key) => miniCounts.get(key) || countsFor(key), shown: shownOf, needs: needsOf,
    onPick: (key) => select(key),
    onMonth: (n, after) => {
      mini = addMonths(mini, n);
      paintMini(n).then(() => after && after.then());
    },
  });
  const needsCard = h("section", { class: "card needs-card", "aria-labelledby": "h-needs" });
  const miniCard = h("section", { class: "card mini-card", "aria-label": "Pick a day" });
  const aside = h("aside", { class: "cal__aside", "aria-label": "Month and rides that need a driver" }, miniCard, needsCard);
  const gridBox = h("div", { class: "cal__grid card" });
  const wideParts = () => {
    if (!bigGrid) {
      bigGrid = makeBig();
      miniGrid = makeMini();
      gridBox.append(bigGrid.root);
      miniCard.append(miniGrid.root);
    }
  };
  const calBody = h("div", { class: "cal__body" }, gridBox, main, aside);
  const root = h("div", { class: "cal" }, bar, sentinel, stripWrap, calBody, liveText);

  const dock = h("div", { class: "dock", role: "group", "aria-label": "Change day" },
    h("button", { class: "dock__btn", type: "button", "aria-label": "Previous day", onclick: () => select(shiftDay(state.day, -1)) }, icon("chevron", "icon--left")),
    h("button", { class: "dock__btn dock__today", type: "button", onclick: () => select(todayKey(), { from: "today" }) }, "Today"),
    h("button", { class: "dock__btn", type: "button", "aria-label": "Pick a day", "aria-haspopup": "dialog", onclick: () => openPicker() }, icon("calendar")),
    h("button", { class: "dock__btn", type: "button", "aria-label": "Next day", onclick: () => select(shiftDay(state.day, 1)) }, icon("chevron", "icon--right")));

  let stuck = !("IntersectionObserver" in window);
  let dayMoves = 0;
  let keyboard = false;
  const placeDock = () => dock.classList.toggle("is-away", keyboard || !stuck);
  function lift(on) {
    for (const [el, name] of [[stripWrap, "cal-strip"], [dock, "cal-dock"]]) {
      if (on) el.style.setProperty("view-transition-name", name);
      else {
        el.style.removeProperty("view-transition-name");
        if (!el.getAttribute("style")) el.removeAttribute("style");
      }
    }
  }

  root.addEventListener("click", (event) => {
    const opener = event.target.closest("[data-quick]");
    if (!opener || !root.contains(opener)) return;
    const leg = state.week && state.week.rows.find((r) => legKey(r) === opener.dataset.quick);
    if (leg) openQuick(leg);
  });

  const monthMode = () => wide.matches && state.range === "month";

  function paintBar() {
    const label = fmt(keyFormats.month, monthMode() ? monthOf(state.day) : shiftDay(weekOf(state.day), 3));
    put(monthName, label.replace(/ \d{4}$/, ""));
    put(monthYear, label.slice(label.replace(/ \d{4}$/, "").length));
    attr(monthButton, "aria-label", `${label}, pick a day`);
    put(monthTitle, label);
    const days = monthMode() ? Array.from({ length: 42 }, (_, i) => shiftDay(weekOf(monthOf(state.day)), i)).filter((k) => k.slice(0, 7) === state.day.slice(0, 7)) : Array.from({ length: 7 }, (_, i) => shiftDay(weekOf(state.day), i));
    const total = days.reduce((n, k) => n + shownOf(countsFor(k)), 0);
    const need = days.reduce((n, k) => n + needsOf(k, countsFor(k)), 0);
    const sumText = `${plural(total, "ride")}${monthMode() ? " this month" : " this week"}`;
    if (sum.textContent !== sumText) fill(sum, h("b", {}, plural(total, "ride")), monthMode() ? " this month" : " this week");
    const pillText = filtered() ? "Show all rides" : need ? `${needText(need)}, show only these` : "";
    if (pill.textContent !== pillText) {
      if (filtered()) fill(pill, icon("close"), h("span", { class: "tag__text" }, "Show all rides"));
      else if (need) fill(pill, icon("alert"), h("span", { class: "tag__text" }, needText(need)), h("span", { class: "sr-only" }, ", show only these"));
    }
    pill.classList.toggle("tag--open", !filtered());
    pill.classList.toggle("is-on", Boolean(pillText));
    pill.hidden = !pillText;
    attr(prevBtn, "aria-label", monthMode() ? "Previous month" : "Previous week");
    attr(nextBtn, "aria-label", monthMode() ? "Next month" : "Next week");
    root.classList.toggle("cal--month", state.range === "month");
  }

  function tileLabel(key, c) {
    const n = shownOf(c);
    const need = needsOf(key, c);
    return [fmt(keyFormats.long, key), keyRelative(key).toLowerCase(), n ? plural(n, "ride") : "no rides", need ? needText(need) : "", c.live ? `${c.live} on the road` : "", c.refunded && filters.status === "any" ? `${c.refunded} refunded` : ""].filter(Boolean).join(", ");
  }

  function paintStrip({ dir = 0 } = {}) {
    const start = weekOf(state.day);
    const today = todayKey();
    const moved = strip.dataset.week && strip.dataset.week !== start;
    if (strip.dataset.week !== start) strip.dataset.week = start;
    attr(strip, "aria-label", `Week of ${weekName(start)}`);
    const max = busiest();
    tiles.forEach((button, i) => {
      const key = shiftDay(start, i);
      const c = countsFor(key);
      const n = shownOf(c);
      const need = needsOf(key, c);
      if (button.dataset.day !== key) button.dataset.day = key;
      button.classList.toggle("tile--today", key === today);
      button.classList.toggle("tile--past", key < today);
      button.classList.toggle("tile--empty", !n);
      button.classList.toggle("tile--miss", filtered() && !n);
      attr(button, "aria-pressed", String(key === state.day));
      if (button.tabIndex !== (key === state.day ? 0 : -1)) button.tabIndex = key === state.day ? 0 : -1;
      attr(button, "aria-current", key === today ? "date" : null);
      attr(button, "aria-label", tileLabel(key, c));
      const inner = button.querySelector(".tile__in");
      put(inner.querySelector(".tile__dow"), fmt(keyFormats.dow, key));
      put(inner.querySelector(".tile__num"), String(Number(key.slice(8))));
      const bar = inner.querySelector(".tile__load i");
      const load = String(n ? Math.max(0.12, n / max) : 0);
      if (bar.style.getPropertyValue("--load") !== load) bar.style.setProperty("--load", load);
      put(inner.querySelector(".tile__rides"), n ? plural(n, "ride") : "No rides");
      const chip = inner.querySelector(".tile__need");
      if (need) put(chip, needText(need));
      chip.classList.toggle("is-on", Boolean(need));
      setBadge(button.querySelector(".tile__badge"), need > 9 ? "9+" : need ? String(need) : "");
      if (moved && dir) slideIn(inner, dir);
    });
    placeStripThumb();
  }

  function placeStripThumb() {
    const at = tiles.findIndex((b) => b.getAttribute("aria-pressed") === "true");
    if (at < 0) {
      strip.classList.remove("has-thumb");
      return;
    }
    thumb.style.setProperty("--i", String(at));
    strip.classList.add("has-thumb");
    if (!strip.classList.contains("is-ready") && root.isConnected) requestAnimationFrame(() => requestAnimationFrame(() => strip.classList.add("is-ready")));
  }

  function paintHead() {
    const key = state.day;
    const c = countsFor(key);
    const need = needsOf(key, c);
    const rows = rowsOf(key);
    eyebrow.textContent = keyRelative(key) || fmt(keyFormats.weekday, key);
    title.textContent = fmt(keyFormats.monthDay, key);
    const want = [
      filters.q ? ["match", plural(rows.length, "match", "matches"), "chip"] : c.rides ? ["rides", plural(c.rides, "ride"), "chip"] : null,
      need ? ["need", needText(need), "chip chip--open dayhead__need"] : null,
      c.live ? ["live", `${c.live} on the road`, "chip chip--on_the_way"] : null,
      c.refunded ? ["refunded", `${c.refunded} refunded`, "chip chip--muted"] : null,
    ].filter(Boolean);
    const old = new Map([...chips.children].map((el) => [el.dataset.chip, el]));
    fill(chips, want.map(([kind, text, className]) => {
      const was = old.get(kind);
      const el = kind === "need"
        ? h("button", { class: className, type: "button", "data-chip": kind, onclick: () => toFirstNeed() }, text)
        : h("span", { class: className, "data-chip": kind }, text);
      if (!was || was.textContent !== text) el.classList.add(was ? "chip-swap" : "chip-in");
      return el;
    }));
  }

  function toFirstNeed() {
    const first = agenda.querySelector(".slot--open .slot__assign");
    if (!first) return;
    first.closest(".agenda__row").scrollIntoView({ block: "center", behavior: calm.matches ? "auto" : "smooth" });
    first.focus({ preventScroll: true });
  }

  function nowItem() {
    return h("li", { class: "agenda__now", "data-key": "now", "aria-hidden": "true" }, h("span", {}, `Now ${time(new Date())}`));
  }

  function earlierItem(list) {
    const box = h("div", { class: cls("reveal", state.earlier && "is-open"), hidden: !state.earlier }, h("div", { class: "reveal__in" }, h("ol", { class: "agenda agenda--earlier", "data-key": "earlier-list" }, list.map((leg) => slot(leg)))));
    const button = h("button", { class: "fold", type: "button", "aria-expanded": String(state.earlier), "data-focus": "earlier" },
      h("span", {}, state.earlier ? "Hide earlier rides" : plural(list.length, "earlier ride")), icon("chevron", state.earlier ? "icon--up" : ""));
    button.addEventListener("click", (event) => {
      const at = event.currentTarget;
      const target = at.parentElement.querySelector(".reveal");
      state.earlier = !state.earlier;
      at.setAttribute("aria-expanded", String(state.earlier));
      fill(at, h("span", {}, state.earlier ? "Hide earlier rides" : plural(list.length, "earlier ride")), icon("chevron", state.earlier ? "icon--up" : ""));
      flip([...agenda.children].filter((el) => !el.contains(at)), () => reveal(target, state.earlier));
    });
    return h("li", { class: "agenda__fold", "data-key": "earlier" }, button, box);
  }

  function nextDayFrom(key) {
    const known = [];
    for (const source of [state.week, state.month]) if (source) for (const [day, c] of Object.entries(source.counts)) if (day > key && shownOf(c) > 0) known.push(day);
    return known.sort()[0] || "";
  }

  async function jumpAhead(button) {
    const found = nextDayFrom(state.day);
    if (found) return select(found, { focusTile: false });
    const release = busy(button);
    try {
      const got = await fetchRange("calendar", shiftDay(state.day, 1), 42);
      const day = Object.keys(got.counts).filter((k) => shownOf(got.counts[k]) > 0).sort()[0];
      await release();
      if (day) return select(day);
      toast(filtered() ? "No more matches in the next 6 weeks" : "Nothing booked in the next 6 weeks");
    } catch (err) {
      await release();
      if (err instanceof SignedOut) return expired(err);
      toast(errorText(err), { warn: true });
    }
  }

  function emptyItem(key) {
    if (state.error && !state.week) {
      return h("li", { class: "agenda__empty", "data-key": "error" }, empty("Could not load the calendar", errorText(state.error), {
        glyph: "alert", error: true, action: againButton(state.error, () => retry()),
      }));
    }
    const past = key < todayKey();
    const next = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": "next-day", onclick: (event) => jumpAhead(event.currentTarget) }, filtered() ? "Next match" : "Next day with rides", icon("arrow"));
    const clear = h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": "show-all", onclick: () => hooks.clearAll() }, "Show all rides");
    const every = filters.q ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": "search-all", onclick: () => hooks.searchAll() }, "Search all bookings") : null;
    const card = filtered()
      ? empty("No matching rides this day", "", { quiet: true, action: h("div", { class: "btn-row" }, next, every, clear) })
      : past ? empty("No rides that day", "", { quiet: true }) : empty("No rides this day", "Nothing is booked yet.", { quiet: true, action: next });
    return h("li", { class: "agenda__empty", "data-key": `empty-${filtered() ? "f" : past ? "p" : "n"}` }, card);
  }

  function agendaItems(key) {
    agenda.setAttribute("aria-label", `Rides on ${fmt(keyFormats.long, key)}`);
    const rows = rowsOf(key);
    if (!rows.length) return [emptyItem(key)];
    const today = key === todayKey();
    const now = Date.now();
    const earlier = today ? rows.filter((r) => ["completed", "refunded"].includes(r.bucket) && Date.parse(r.starts_at) < now) : [];
    const folded = earlier.length >= 2;
    const items = [];
    if (folded) items.push(earlierItem(earlier));
    let placed = !today;
    for (const leg of folded ? rows.filter((r) => !earlier.includes(r)) : rows) {
      if (!placed && Date.parse(leg.starts_at) > now) {
        items.push(nowItem());
        placed = true;
      }
      items.push(slot(leg));
    }
    if (!placed) items.push(nowItem());
    return items;
  }

  function stagger() {
    [...agenda.children].slice(0, 6).forEach((el, i) => {
      el.classList.add("row-fade");
      el.style.setProperty("animation-delay", `${i * ms("--stagger")}ms`);
    });
  }

  function fitHead({ keep = false } = {}) {
    const cut = chips.scrollWidth > chips.clientWidth + 1;
    const top = dayBox.firstElementChild.getBoundingClientRect().top;
    const strip = stripWrap.getBoundingClientRect();
    chips.classList.toggle("is-cut", cut);
    if (keep && !monthMode() && top < strip.bottom) window.scrollTo(0, top + window.scrollY - (ms("--bar") + strip.height + 8));
  }

  function dayChange(dir, run, drag = 0) {
    if (!canMove() || !dayBox.isConnected) {
      run();
      slideIn(dayBox, dir);
      return;
    }
    const mine = (dayMoves += 1);
    dayBox.style.setProperty("view-transition-name", "cal-day");
    eyebrow.style.setProperty("view-transition-name", "cal-eyebrow");
    if (stuck) lift(true);
    const vt = swap(run, [dir > 0 ? "day-next" : dir < 0 ? "day-prev" : "day-same"]);
    if (vt && drag && "pseudoElement" in KeyframeEffect.prototype) {
      vt.ready.then(() => document.documentElement.animate(
        [{ transform: `translateX(${drag}px)` }, { opacity: 0, transform: `translateX(${drag - Math.sign(dir || 1) * ms("--shift")}px)` }],
        { duration: ms("--t-exit"), easing: "cubic-bezier(.4,0,1,1)", fill: "both", pseudoElement: "::view-transition-old(cal-day)" },
      )).catch(() => {});
    }
    const clean = () => {
      if (mine !== dayMoves) return;
      lift(false);
      for (const el of [dayBox, eyebrow]) {
        el.style.removeProperty("view-transition-name");
        if (!el.getAttribute("style")) el.removeAttribute("style");
      }
    };
    if (vt) vt.finished.catch(() => {}).then(clean);
    else clean();
  }

  function paintNotes() {
    const showFail = Boolean(state.failedAt && state.week);
    if (showFail) failText.textContent = `Could not refresh. Showing rides as of ${time(state.loadedAt || new Date())}.`;
    for (const [box, on] of [[failBox, showFail], [offBox, navigator.onLine === false], [cutBox, Boolean(state.week && state.week.truncated)]]) {
      const open = !box.hidden && box.classList.contains("is-open");
      if (open !== on) reveal(box, on);
    }
  }

  function paintNeeds() {
    const open = state.week ? state.week.rows.filter((r) => r.needs_driver) : [];
    const rowFor = (leg) => h("li", {}, h("button", { class: "needs__row", type: "button", "data-focus": `need-${legKey(leg)}`, onclick: async () => {
      await select(dayKey(leg.starts_at), { instant: true });
      openQuick(leg);
    } },
      h("b", {}, `${keyRelative(dayKey(leg.starts_at)) || day(leg.starts_at)}, ${time(leg.starts_at)}`),
      h("span", {}, `${leg.passenger || leg.rider || "Rider"}, from ${shortPlace(leg.from) || "pickup"}`), icon("arrow")));
    fill(needsCard,
      h("div", { class: "card__head" }, h("h2", { id: "h-needs" }, "Needs a driver"), h("span", { class: "count" }, "this week")),
      open.length
        ? h("ul", { class: "needs" }, open.slice(0, 8).map(rowFor))
        : h("p", { class: "card__pad small muted" }, filtered() ? "None with these filters." : "Every ride this week has a driver."),
      open.length ? h("div", { class: "needs__foot" }, h("button", { class: "link small", type: "button", onclick: () => hooks.setStatus("unassigned") }, open.length > 8 ? `Show all ${open.length}` : "Show all")) : null);
  }

  async function paintMini(dir = 0) {
    miniGrid.paint({ month: mini, selected: state.day, dir });
    const start = weekOf(mini);
    if (state.month && state.month.start === start) return;
    const mine = (tickets.mini += 1);
    try {
      const got = await fetchRange("calendar", start, 42);
      if (mine !== tickets.mini || !isAlive()) return;
      for (const [k, c] of Object.entries(got.counts)) miniCounts.set(k, c);
      for (let i = 0; i < 42; i += 1) if (!got.counts[shiftDay(start, i)]) miniCounts.set(shiftDay(start, i), ZERO);
      miniGrid.paint({ month: mini, selected: state.day });
    } catch (err) {
      if (err instanceof SignedOut) expired(err);
    }
  }

  function paintSide() {
    if (!wide.matches) return;
    wideParts();
    if (monthMode()) bigGrid.paint({ month: monthOf(state.day), selected: state.day });
    else {
      miniCounts.clear();
      paintMini();
      paintNeeds();
    }
  }

  function paintAll({ dir = 0, weekDir = 0, how = "swap", drag = 0, onSwap = null } = {}) {
    paintBar();
    paintStrip({ dir: weekDir });
    if (how === "swap") {
      dayChange(dir, () => {
        if (onSwap) onSwap(false);
        paintHead();
        fill(agenda, agendaItems(state.day));
        stagger();
        watchLive(agenda);
        fitHead({ keep: true });
      }, drag);
    } else if (how === "patch") {
      patch(agenda, agendaItems(state.day), {
        known: hrefs(agenda), vt: !openSheet() && agenda.isConnected,
        after: () => {
          paintHead();
          watchLive(agenda);
          fitHead();
        },
      });
    } else {
      paintHead();
      fill(agenda, agendaItems(state.day));
      watchLive(agenda);
      fitHead();
    }
    paintNotes();
    paintSide();
  }

  async function loadMonth({ fresh = false } = {}) {
    const start = weekOf(monthOf(state.day));
    const mine = (tickets.month += 1);
    const got = await fetchRange("calendar", start, 42, { fresh });
    if (mine !== tickets.month || !isAlive()) return false;
    state.month = { start, counts: got.counts };
    return true;
  }

  function prefetch() {
    const start = weekOf(state.day);
    idle(() => {
      if (!isAlive()) return;
      for (const n of [7, -7]) fetchRange("calendar-rides", shiftDay(start, n), 7).catch(() => {});
    });
  }

  async function weekFor(key, { fresh = false } = {}) {
    const start = weekOf(key);
    const ready = !fresh && cached("calendar-rides", start, 7);
    if (ready) return { start, ...ready };
    const got = await fetchRange("calendar-rides", start, 7, { fresh });
    return { start, ...got };
  }

  async function select(key, { from = "", focusTile = false, focusCell = false, instant = false, announceWeek = false, drag = 0, onSwap = null } = {}) {
    if (!isKey(key) || !isAlive()) return;
    const was = state.day;
    if (key === was) {
      if (from === "today") scrollToNow();
      if (focusTile) tiles.find((b) => b.dataset.day === key)?.focus();
      return;
    }
    const dir = key > was ? 1 : -1;
    const weekMoved = weekOf(key) !== weekOf(was);
    const monthMoved = monthOf(key) !== monthOf(was);
    state.day = key;
    filters.day = key;
    later(() => state.day === key && hooks.keep());
    if (weekMoved && !cached("calendar-rides", weekOf(key), 7)) {
      const mine = (tickets.week += 1);
      if (onSwap) onSwap(true);
      const stop = pending(() => {
        main.classList.add("is-stale");
        main.setAttribute("aria-busy", "true");
        hooks.busy(true);
      });
      let got = null;
      try {
        got = await weekFor(key);
      } catch (err) {
        await stop();
        main.classList.remove("is-stale");
        main.removeAttribute("aria-busy");
        hooks.busy(false);
        if (err instanceof SignedOut) return expired(err);
        if (mine !== tickets.week || !isAlive()) return;
        state.day = was;
        filters.day = was;
        hooks.keep();
        toast(errorText(err), { warn: true });
        return;
      }
      await stop();
      main.classList.remove("is-stale");
      main.removeAttribute("aria-busy");
      hooks.busy(false);
      if (mine !== tickets.week || !isAlive() || state.day !== key) return;
      state.week = got;
    } else if (weekMoved) state.week = await weekFor(key);
    if (!isAlive() || state.day !== key) return;
    state.loadedAt = state.loadedAt || new Date();
    if (monthMoved) mini = monthOf(key);
    paintAll({ dir, weekDir: weekMoved ? dir : 0, how: instant ? "fill" : "swap", drag, onSwap });
    if (focusTile) tiles.find((b) => b.dataset.day === key)?.focus();
    if (focusCell && bigGrid) bigGrid.focus();
    later(() => say(announceWeek ? `Week of ${weekName(weekOf(key))}.` : dayLine(key)));
    if (weekMoved) prefetch();
    if (monthMoved) {
      try {
        if (await loadMonth()) {
          paintBar();
          paintStrip();
          paintSide();
        }
      } catch (err) {
        if (err instanceof SignedOut) expired(err);
      }
    }
  }

  function stepRange(n) {
    if (monthMode()) return select(sameDayIn(state.day, n));
    return select(shiftDay(state.day, n * 7), { announceWeek: true });
  }

  function setRange(value) {
    if (value === state.range) return;
    state.range = value;
    filters.range = value;
    storeSet(RANGE_KEY, value);
    hooks.keep();
    for (const button of rangeSeg.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.value === value));
    placeThumb(rangeSeg);
    const run = () => {
      paintAll({ how: "fill" });
      placeStripThumb();
    };
    if (!canMove()) return run();
    calBody.style.setProperty("view-transition-name", "swap-area");
    const vt = swap(run, ["view"]);
    const clean = () => {
      calBody.style.removeProperty("view-transition-name");
      if (!calBody.getAttribute("style")) calBody.removeAttribute("style");
    };
    if (vt) vt.finished.catch(() => {}).then(clean);
    else clean();
  }

  function pillTap() {
    if (filtered()) hooks.clearAll();
    else hooks.setStatus("unassigned");
  }

  function scrollToNow() {
    const line = agenda.querySelector(".agenda__now");
    if (line) line.scrollIntoView({ block: "center", behavior: calm.matches ? "auto" : "smooth" });
  }

  function stripKey(event) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const key = state.day;
    const dow = keyDate(key).getUTCDay();
    let to = "";
    let week = false;
    if (event.key === "ArrowLeft") to = shiftDay(key, -1);
    else if (event.key === "ArrowRight") to = shiftDay(key, 1);
    else if (event.key === "Home") to = shiftDay(key, -dow);
    else if (event.key === "End") to = shiftDay(key, 6 - dow);
    else if (event.key === "PageUp" || event.key === "PageDown") {
      const n = event.key === "PageUp" ? -1 : 1;
      to = event.shiftKey ? sameDayIn(key, n) : shiftDay(key, 7 * n);
      week = !event.shiftKey;
    }
    if (!to) return;
    event.preventDefault();
    select(to, { focusTile: true, announceWeek: week });
  }

  function openPicker() {
    let shown = monthOf(state.day);
    const counts = new Map();
    const lookup = (key) => counts.get(key) || countsFor(key);
    let mine = 0;
    const grid = monthGrid({
      variant: "picker", counts: lookup, shown: shownOf, needs: needsOf,
      onPick: (key) => {
        s.close();
        select(key);
      },
      onMonth: (n, after) => {
        shown = addMonths(shown, n);
        paint(n).then(() => after && after.then());
      },
    });
    const legend = h("ul", { class: "mgrid__legend" }, BARS.map(([b, name]) => h("li", {}, h("i", { class: `mday__seg mday__seg--${b}`, "aria-hidden": "true" }), name)));
    const goToday = h("button", { class: "btn btn--ghost btn--block", type: "button", onclick: () => {
      s.close();
      select(todayKey(), { from: "today" });
    } }, "Go to today");
    async function paint(dir = 0) {
      grid.paint({ month: shown, selected: state.day, dir });
      const start = weekOf(shown);
      const ticket = (mine += 1);
      try {
        const got = await fetchRange("calendar", start, 42);
        if (ticket !== mine || !s.panel.isConnected) return;
        for (let i = 0; i < 42; i += 1) counts.set(shiftDay(start, i), got.counts[shiftDay(start, i)] || ZERO);
        const focused = s.panel.contains(document.activeElement) ? document.activeElement.dataset.day : "";
        grid.paint({ month: shown, selected: state.day });
        if (focused) s.panel.querySelector(`.mday[data-day="${focused}"]`)?.focus();
      } catch (err) {
        if (err instanceof SignedOut) expired(err);
      }
    }
    const s = sheet("Pick a day", h("div", { class: "picker" }, grid.root, legend, goToday));
    paint();
    grid.focus();
  }

  async function nextNeeding(after) {
    const other = (r) => legKey(r) !== legKey(after) && (!quick || !quick.done.has(legKey(r)));
    let start = weekOf(dayKey(after.starts_at));
    for (let i = 0; i < 6; i += 1) {
      const got = await fetchRange("calendar-rides", start, 7, { status: "unassigned" });
      const hit = got.rows.find((r) => r.needs_driver && other(r)
        && (r.starts_at > after.starts_at || (r.starts_at === after.starts_at && legKey(r) > legKey(after))));
      if (hit) return hit;
      start = shiftDay(start, 7);
    }
    const open = await api("bookings", { q: filters.q, when: "upcoming", status: "unassigned", limit: 50 });
    const first = open.rows.find((r) => other(r) && Date.parse(r.starts_at) >= Date.now() - 2 * 3600000);
    return first ? { ...first, needs_driver: true } : null;
  }

  function quickRide(theLeg, needs) {
    return h("div", { class: "quick__ride", "data-key": "q-ride" },
      h("span", { class: "quick__time" }, h("b", {}, clock(theLeg.starts_at)), h("span", {}, keyRelative(dayKey(theLeg.starts_at)) || day(theLeg.starts_at))),
      h("div", { class: "quick__what" },
        h("span", { class: "quick__chip" }, calChip({ ...theLeg, needs_driver: needs })),
        h("b", {}, theLeg.passenger || theLeg.rider || "Rider"),
        h("span", {}, theLeg.service === "hourly" && !theLeg.to ? `${shortPlace(theLeg.from) || "Pickup"}, by the hour` : `${shortPlace(theLeg.from) || "Pickup"} to ${shortPlace(theLeg.to) || "as directed"}`),
        h("span", { class: "muted" }, [theLeg.vehicle, theLeg.passengers ? plural(theLeg.passengers, "passenger") : "", theLeg.flight, theLeg.leg === 2 ? "Return ride" : "", `#${theLeg.ref}`].filter(Boolean).join(", "))));
  }

  async function openQuick(leg) {
    if (quick) return;
    cache.drivers = null;
    const waitBar = h("span", { class: "busy-bar", "aria-hidden": "true" });
    const holder = h("div", { class: "quick is-loading", "aria-busy": "true" }, quickRide(leg, leg.needs_driver), h("div", { class: "quick__wait", "data-key": "q-wait" }, waitBar));
    const slow = pending(() => waitBar.classList.add("is-on"));
    const me = { leg, shown: leg, done: new Set(), note: false, ticket: 0, painted: false };
    quick = me;
    const s = sheet(leg.needs_driver ? "Assign a driver" : "Ride", holder, {
      returnTo: () => ["driver", "assign", "slot"].map((kind) => root.querySelector(`[data-focus="${kind}-${legKey(me.leg)}"]`)).find(Boolean),
      onClose: () => {
        if (quick === me) quick = null;
      },
    });
    const heading = s.panel.querySelector(".sheet__head h2");
    me.close = s.close;
    me.panel = s.panel;
    async function paint({ focus = "", swapIn = false } = {}) {
      const ticket = (me.ticket += 1);
      const [b, drivers, next] = await Promise.all([
        api("booking", { id: me.leg.booking_id }),
        driverOptions().catch((err) => {
          if (err instanceof SignedOut) throw err;
          return [];
        }),
        nextNeeding(me.leg).catch(() => null),
      ]);
      if (ticket !== me.ticket || !s.panel.isConnected) return;
      if (holder.classList.contains("is-loading")) {
        await slow();
        holder.classList.remove("is-loading");
        holder.removeAttribute("aria-busy");
        if (!s.panel.isConnected) return;
      }
      const theLeg = b.legs.find((l) => l.leg === me.leg.leg) || b.legs[0];
      me.shown = theLeg;
      if (theLeg.assignment_id) me.done.add(legKey(me.leg));
      heading.textContent = theLeg.assignment_id || b.state !== "confirmed" ? "Ride" : "Assign a driver";
      const kids = [
        quickRide(theLeg, !theLeg.assignment_id && Date.parse(theLeg.starts_at) >= Date.now() - 2 * 3600000),
        me.note ? h("p", { class: "notice notice--info quick__note", "data-key": "q-note", role: "status" }, icon("alert"), h("span", {}, "Assigned by someone else just now.")) : null,
        legPanel(b, theLeg, drivers, refresh),
        h("div", { class: "quick__foot", "data-key": "q-foot" },
          h("a", { class: "btn btn--ghost btn--sm", href: `#/booking/${b.id}` }, "Open booking", icon("arrow")),
          next
            ? h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": "quick-next", onclick: () => goNext(next) }, `Next without a driver, ${keyRelative(dayKey(next.starts_at)) || day(next.starts_at)} ${time(next.starts_at)}`)
            : h("button", { class: "btn btn--quiet btn--sm", type: "button", disabled: true, "data-focus": "quick-next" }, "No more rides need a driver")),
      ].filter(Boolean);
      const first = !me.painted;
      me.painted = true;
      if (swapIn) {
        fill(holder, kids);
        if (swapIn) restart(holder, "quick--swap");
      } else {
        const out = { added: [], removed: [], replaced: [], kept: [] };
        flip(holder.querySelectorAll(".quick__foot, .quick__note"), () => reconcile(holder, kids, out));
        for (const [prev, nextEl] of out.replaced) {
          if (!nextEl.matches(".leg")) continue;
          if (!prev.querySelector(".person")) for (const el of nextEl.querySelectorAll(":scope > .person, :scope > .stepper, :scope > .leg__actions")) el.classList.add("row-in");
          const was = prev.querySelector(".leg__head .chip");
          const now = nextEl.querySelector(".leg__head .chip");
          if (was && now && was.textContent !== now.textContent) now.classList.add("chip-in");
        }
        for (const node of out.added) node.classList.add("row-in");
      }
      const target = (focus && holder.querySelector(focus)) || null;
      if (target) target.focus();
      else if (first || swapIn) (holder.querySelector(".assign select") || holder.querySelector(".leg [data-focus]") || holder.querySelector(".quick__foot a"))?.focus();
    }
    async function refresh({ focus = "" } = {}) {
      try {
        await paint({ focus });
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        toast(errorText(err), { warn: true });
      }
      quiet();
    }
    async function goNext(next) {
      me.leg = next;
      me.note = false;
      await select(dayKey(next.starts_at), { instant: true });
      try {
        await paint({ swapIn: true });
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        toast(errorText(err), { warn: true });
      }
    }
    me.sync = async (fresh) => {
      if (!fresh || !s.panel.isConnected || s.panel.querySelector('[aria-busy="true"]')) return;
      const shown = me.shown;
      if (!shown || (fresh.assignment_id === shown.assignment_id && fresh.status === shown.status && fresh.state === shown.state)) return;
      if (!shown.assignment_id && fresh.assignment_id) me.note = true;
      try {
        await paint();
      } catch (err) {
        if (err instanceof SignedOut) expired(err);
      }
    };
    try {
      await paint();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      s.close({ silent: true });
      if (quick === me) quick = null;
      toast(errorText(err), { warn: true });
    }
  }

  async function quiet({ retry = false } = {}) {
    if (!isAlive() || refreshing || (document.hidden && !retry)) return;
    refreshing = true;
    const key = state.day;
    const before = needsOf(key, countsFor(key));
    try {
      if (state.today !== todayKey()) state.today = todayKey();
      const [week] = await Promise.all([weekFor(key, { fresh: true }), loadMonth({ fresh: true }).catch((err) => {
        if (err instanceof SignedOut) throw err;
        return false;
      })]);
      if (!isAlive() || weekOf(state.day) !== week.start) return;
      state.week = week;
      state.error = null;
      state.failedAt = null;
      state.loadedAt = new Date();
      paintAll({ how: "patch" });
      if (quick && quick.sync) quick.sync(week.rows.find((r) => legKey(r) === legKey(quick.leg)));
      const after = needsOf(state.day, countsFor(state.day));
      if (after !== before && state.day === key) say(after ? `${needText(after)} on ${fmt(keyFormats.long, key)}.` : `Every ride on ${fmt(keyFormats.long, key)} has a driver.`);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (!isAlive()) return;
      state.failedAt = new Date();
      if (!state.week) state.error = err;
      paintNotes();
      if (!state.week) paintAll({ how: "fill" });
    } finally {
      refreshing = false;
    }
  }

  async function retry() {
    state.error = null;
    try {
      const week = await weekFor(state.day, { fresh: true });
      if (!isAlive()) return;
      state.week = week;
      state.loadedAt = new Date();
      await loadMonth().catch(() => false);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      state.error = err;
    }
    if (isAlive()) paintAll({ how: "fill" });
  }

  async function ready() {
    const start = weekOf(state.day);
    const [week, month] = await Promise.allSettled([fetchRange("calendar-rides", start, 7), fetchRange("calendar", weekOf(monthOf(state.day)), 42)]);
    if (week.status === "rejected" && week.reason instanceof SignedOut) throw week.reason;
    if (month.status === "rejected" && month.reason instanceof SignedOut) throw month.reason;
    if (week.status === "fulfilled") {
      state.week = { start, ...week.value };
      state.loadedAt = new Date();
    } else state.error = week.reason;
    if (month.status === "fulfilled") state.month = { start: weekOf(monthOf(state.day)), counts: month.value.counts };
    paintAll({ how: "fill" });
  }

  async function reload() {
    store.clear();
    miniCounts.clear();
    const stop = pending(() => {
      main.classList.add("is-stale");
      main.setAttribute("aria-busy", "true");
      hooks.busy(true);
    });
    const mine = (tickets.week += 1);
    try {
      const [week] = await Promise.all([weekFor(state.day), loadMonth().catch((err) => {
        if (err instanceof SignedOut) throw err;
        return false;
      })]);
      await stop();
      if (mine !== tickets.week || !isAlive()) return;
      state.week = week;
      state.error = null;
      state.failedAt = null;
      state.loadedAt = new Date();
      paintAll({ how: "patch" });
      prefetch();
    } catch (err) {
      await stop();
      if (err instanceof SignedOut) return expired(err);
      if (mine !== tickets.week || !isAlive()) return;
      toast(errorText(err), { warn: true });
    } finally {
      if (mine === tickets.week) {
        main.classList.remove("is-stale");
        main.removeAttribute("aria-busy");
        hooks.busy(false);
      }
    }
  }

  function mounted() {
    if (!isAlive()) return;
    placeDock();
    app.append(dock);
    thumbs.observe(rangeSeg);
    if ("IntersectionObserver" in window) {
      const watch = new IntersectionObserver(([entry]) => {
        stuck = !entry.isIntersecting && entry.boundingClientRect.top < 200;
        stripWrap.classList.toggle("is-stuck", stuck);
        placeDock();
      }, { rootMargin: `-${Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar")) || 56) + 1}px 0px 0px 0px` });
      watch.observe(sentinel);
      cleanups.push(() => watch.disconnect());
    }
    swipeable(strip, { onSwipe: (n, { release }) => select(shiftDay(state.day, n * 7), { announceWeek: true, onSwap: () => release(true) }) });
    swipeable(main, { onSwipe: (n, { offset, release }) => select(shiftDay(state.day, n), { drag: offset, onSwap: release }), follow: dayBox });
    const onKey = (event) => {
      if (!isAlive() || !root.isConnected || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || typing(event.target) || openSheet()) return;
      if (event.key !== "t" && event.key !== "T") return;
      event.preventDefault();
      select(todayKey(), { from: "today", focusTile: strip.contains(document.activeElement) });
    };
    const onWide = () => {
      if (!isAlive()) return;
      paintAll({ how: "fill" });
      hooks.keep();
    };
    const onNet = () => isAlive() && paintNotes();
    const vv = window.visualViewport;
    const onViewport = () => {
      keyboard = Boolean(vv) && vv.height < window.innerHeight * 0.75;
      placeDock();
    };
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    if (vv) vv.addEventListener("resize", onViewport);
    cleanups.push(() => {
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
      if (vv) vv.removeEventListener("resize", onViewport);
    });
    placeStripThumb();
    placeThumb(rangeSeg);
    paintNotes();
    if (!scrolls.get(location.hash) && !filters.q && matchMedia("(max-height:700px) and (max-width:1023px)").matches) {
      const top = document.querySelector(".topbar");
      const y = stripWrap.getBoundingClientRect().top - (top && getComputedStyle(top).position === "sticky" ? top.offsetHeight : 0) - 8;
      if (y > 0) window.scrollTo({ top: y + window.scrollY, behavior: "instant" });
    }
    prefetch();
    session.refresh = () => quiet();
    clearInterval(poll);
    poll = setInterval(() => quiet(), 60000);
  }

  function destroy() {
    alive = false;
    clearTimeout(sayTimer);
    for (const undo of cleanups.splice(0)) undo();
    dock.remove();
    if (quick && quick.close) quick.close({ silent: true });
    quick = null;
  }

  return { root, ready, mounted, reload, destroy, quiet };
}

function viewSwitch(active, onPick) {
  const group = h("div", { class: "seg seg--view", role: "group", "aria-label": "View" },
    [["list", "List", "list"], ["calendar", "Calendar", "calendar"]].map(([value, text, glyph]) => h("button", {
      type: "button", "aria-pressed": String(active === value), "data-value": value, "data-focus": `view-${value}`,
      onclick: onPick ? (event) => onPick(value, event.currentTarget) : null,
    }, icon(glyph), h("span", { class: "seg__text" }, text))),
    h("span", { class: "seg__thumb", "aria-hidden": "true" }));
  return group;
}

const storedView = () => (storeGet(VIEW_KEY) === "calendar" ? "calendar" : "list");

async function bookingsView(ctx, { query }) {
  const main = ctx.view;
  const asked = query.get("view");
  const filters = {
    q: (query.get("q") || "").slice(0, 80), when: windowOf(query), status: oneOf(query.get("status"), FILTERS, "any"),
    view: query.has("when") ? "list" : asked === "calendar" || asked === "list" ? asked : storedView(),
    day: isKey(query.get("day")) ? query.get("day") : "",
    range: ["week", "month"].includes(query.get("range")) ? query.get("range") : storeGet(RANGE_KEY) === "month" ? "month" : "week",
  };
  const list = h("div", { class: "results" });
  const count = h("span", { class: "count", role: "status" });
  let head = null;
  const more = h("div", { class: "more" });
  const bar = h("span", { class: "busy-bar", "aria-hidden": "true" });
  const body = h("div", { class: "bk-body" });
  let cal = null;
  let rows = [];
  let total = 0;
  let others = 0;
  let ticket = 0;
  const alive = () => ctx.mine === renderToken;
  const label = h("span", { class: "eyebrow__label" }, listLabel(filters.view, filters.when));
  const searchAll = () => {
    choose("when", "all");
    choose("status", "any");
    if (filters.view === "calendar") return toView("list");
    keep();
    load();
    groups.when.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  };
  const nodes = () => {
    if (!rows.length && others) {
      return [empty(`No match in ${filterName(WINDOWS, filters.when)}${filters.status === "any" ? "" : `, ${filterName(FILTERS, filters.status)}`}`, `${plural(others, "ride")} found for "${filters.q}" in all bookings.`, {
        glyph: "search", action: h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: searchAll }, others === 1 ? "Show it" : "Show them"),
      })];
    }
    if (!rows.length) {
      const filtered = filters.q || filters.status !== "any" || filters.when !== "upcoming";
      return [filters.q
        ? empty("No match", `Nothing found for "${filters.q}". Try a name, phone, reference, address, flight or driver.`, { glyph: "search" })
        : empty(filtered ? "No rides here" : "No upcoming rides", filtered ? "Try another filter." : "Paid bookings from the website show up here on their own.", {
          action: filtered ? h("a", { class: "btn btn--ghost btn--sm", href: "#/bookings?when=all" }, "Show all bookings") : null,
        })];
    }
    if (!["past", "all"].includes(filters.when)) return dayGroups(rows, { key: "b" });
    return [h("div", { class: "rides", "data-key": "b-all" }, rows.map((leg) => rideCard(leg, { showDay: true, key: "b" })))];
  };
  const moreButton = () => (rows.length < total
    ? h("button", { class: "btn btn--ghost", type: "button", onclick: (event) => load({ append: true, button: event.currentTarget }) }, `Show more, ${total - rows.length} left`)
    : null);
  const idle = () => {
    list.classList.remove("is-stale");
    list.removeAttribute("aria-busy");
    bar.classList.remove("is-on");
  };
  const settle = () => {
    count.textContent = plural(total, "ride");
    label.textContent = listLabel(filters.view, filters.when);
    fill(more, moreButton());
    idle();
    watchLive(list);
  };
  const failed = (err) => [empty("Could not load bookings", errorText(err), { glyph: "alert", error: true, action: againButton(err, () => load()) })];
  const ask = async (offset, limit = 50) => {
    const { q, when, status } = filters;
    const page = await api("bookings", { q, when, status, offset, limit });
    const wider = q && !page.total && (when !== "all" || status !== "any");
    return { ...page, others: wider ? (await api("bookings", { q, when: "all", status: "any", offset: 0, limit: 1 })).total : 0 };
  };
  const again = async (shown) => {
    const first = await ask(0, Math.min(shown, 200));
    let got = first.rows;
    while (got.length < Math.min(shown, first.total)) {
      const next = await ask(got.length, Math.min(shown - got.length, 200));
      if (!next.rows.length) break;
      got = got.concat(next.rows);
    }
    return { ...first, rows: got };
  };
  const load = async ({ append = false, button = null, quiet = false } = {}) => {
    const mine = ++ticket;
    const release = button ? busy(button) : null;
    if (!append) list.setAttribute("aria-busy", "true");
    const dim = append || quiet ? null : pending(() => {
      list.classList.add("is-stale");
      bar.classList.add("is-on");
    });
    try {
      const shown = rows.length;
      const page = append ? await ask(rows.length) : quiet && shown > 50 ? await again(shown) : await ask(0);
      if (dim) await dim();
      if (release) await release({ reset: false });
      if (mine !== ticket || !alive() || filters.view !== "list") return;
      const known = quiet ? hrefs(list) : null;
      rows = append ? rows.concat(page.rows) : page.rows;
      total = page.total;
      others = page.others;
      if (append) {
        patch(list, nodes(), {
          vt: false,
          after: () => {
            settle();
            list.querySelectorAll(".ride")[shown]?.focus();
          },
        });
      } else patch(list, nodes(), { known, after: settle });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (dim) await dim();
      if (release) await release();
      if (mine !== ticket || !alive()) return;
      if (append) {
        toast(errorText(err), { warn: true });
        idle();
      } else patch(list, failed(err), { after: idle });
    }
  };
  const keep = () => {
    if (route().parts.join("/") !== "bookings") return;
    const entries = [];
    const calendarView = filters.view === "calendar";
    if (calendarView) entries.push(["view", "calendar"]);
    else if (storedView() === "calendar") entries.push(["view", "list"]);
    if (filters.q) entries.push(["q", filters.q]);
    if (!calendarView && filters.when !== "upcoming") entries.push(["when", filters.when]);
    if (filters.status !== "any") entries.push(["status", filters.status]);
    if (calendarView && filters.day && filters.day !== todayKey()) entries.push(["day", filters.day]);
    if (calendarView && filters.range === "month" && wide.matches) entries.push(["range", "month"]);
    const params = new URLSearchParams(entries);
    session.list = `#/bookings${params.size ? `?${params}` : ""}`;
    history.replaceState(null, "", session.list);
  };
  const reload = () => (filters.view === "calendar" && cal ? cal.reload() : load());
  let timer = 0;
  const clear = h("button", { class: "icon-btn search__clear", type: "button", "aria-label": "Clear search", hidden: !filters.q }, icon("close"));
  const search = h("input", {
    class: "input", type: "search", name: "q", enterkeyhint: "search", autocomplete: "off",
    placeholder: "Name, phone, trip or flight", "aria-label": "Search bookings", value: filters.q,
    oninput: (event) => {
      clear.hidden = !event.target.value;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!alive() || route().parts.join("/") !== "bookings") return;
        filters.q = event.target.value.trim().slice(0, 80);
        keep();
        reload();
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
    reload();
    search.focus();
  });
  const groups = {};
  const choose = (key, value) => {
    if (filters[key] === value) return false;
    filters[key] = value;
    const group = groups[key];
    for (const sibling of group.querySelectorAll("button")) sibling.setAttribute("aria-pressed", String(sibling.dataset.value === value));
    placeThumb(group);
    return true;
  };
  const segment = (key, options, className, label) => {
    const group = h("div", { class: className, role: "group", "aria-label": label },
      options.map(([value, text]) => h("button", {
        type: "button", "aria-pressed": String(filters[key] === value), "data-value": value,
        onclick: () => {
          if (!choose(key, value)) return;
          keep();
          if (key === "when") load();
          else reload();
        },
      }, key === "status" && value !== "any" ? h("i", { class: `swatch swatch--${value}`, "aria-hidden": "true" }) : null, text)),
      className === "seg" ? h("span", { class: "seg__thumb", "aria-hidden": "true" }) : null);
    groups[key] = group;
    return group;
  };
  const whenSeg = segment("when", WHEN.some(([key]) => key === filters.when) ? WHEN : [...WHEN, WINDOWS.find(([key]) => key === filters.when)], "seg", "When");
  const pills = segment("status", FILTERS, "pills", "Status");
  const toolbar = h("div", { class: "toolbar" },
    h("form", { class: "search", role: "search", onsubmit: (event) => event.preventDefault() }, icon("search"), search, clear),
    h("div", { class: "filters" }, whenSeg, pills),
    bar);
  const hooks = {
    alive,
    keep,
    busy: (on) => bar.classList.toggle("is-on", on),
    setStatus: (value) => {
      if (!choose("status", value)) return;
      keep();
      reload();
    },
    clearAll: () => {
      const searched = Boolean(filters.q);
      choose("status", "any");
      search.value = "";
      clear.hidden = true;
      clearTimeout(timer);
      filters.q = "";
      keep();
      reload();
      if (searched) search.blur();
    },
    searchAll,
  };
  const toView = (value) => {
    filters.view = value;
    for (const button of switcher.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.value === value));
    placeThumb(switcher);
    keep();
    show({ animate: true });
  };
  const switcher = viewSwitch(filters.view, (value) => {
    if (filters.view === value) return;
    storeSet(VIEW_KEY, value);
    toView(value);
  });
  const swapBody = (update) => {
    if (!canMove() || !body.isConnected) {
      update();
      if (body.isConnected) restart(body, "bk-body--in");
      return;
    }
    body.style.setProperty("view-transition-name", "swap-area");
    const vt = swap(update, ["view"]);
    const clean = () => {
      body.style.removeProperty("view-transition-name");
      if (!body.getAttribute("style")) body.removeAttribute("style");
    };
    if (vt) vt.finished.catch(() => {}).then(clean);
    else clean();
  };
  const scrollToDay = (key) => {
    const target = [...list.querySelectorAll(".ride")].find((a) => {
      const id = a.getAttribute("href").split("/").pop();
      const leg = rows.find((r) => r.booking_id === id);
      return leg && dayKey(leg.starts_at) >= key;
    });
    if (target) target.scrollIntoView({ block: "start" });
  };
  async function show({ animate = false } = {}) {
    const calendarView = filters.view === "calendar";
    whenSeg.hidden = calendarView;
    count.hidden = calendarView;
    label.textContent = listLabel(filters.view, filters.when);
    if (head) head.classList.toggle("page-head--cal", calendarView);
    toolbar.classList.toggle("toolbar--cal", calendarView);
    clearInterval(poll);
    poll = 0;
    if (calendarView) {
      const next = calendar(filters, hooks);
      const stop = animate ? pending(() => {
        body.classList.add("is-stale");
        bar.classList.add("is-on");
      }) : null;
      const unstale = () => {
        body.classList.remove("is-stale");
        bar.classList.remove("is-on");
      };
      try {
        await next.ready();
      } catch (err) {
        if (stop) await stop();
        unstale();
        next.destroy();
        if (err instanceof SignedOut) return expired(err);
        throw err;
      }
      if (stop) await stop();
      unstale();
      if (!alive() || filters.view !== "calendar") return next.destroy();
      if (cal) cal.destroy();
      cal = next;
      session.teardown = () => next.destroy();
      if (!animate) return fill(body, next.root);
      swapBody(() => {
        fill(body, next.root);
        next.mounted();
      });
      return;
    }
    if (cal) {
      cal.destroy();
      cal = null;
      session.teardown = null;
    }
    session.refresh = () => load({ quiet: true });
    const day = filters.day;
    const dim = animate ? pending(() => {
      body.classList.add("is-stale");
      bar.classList.add("is-on");
    }) : null;
    try {
      const page = await ask(0);
      if (dim) await dim();
      if (!alive() || filters.view !== "list") return;
      rows = page.rows;
      total = page.total;
      others = page.others;
      fill(list, nodes());
      count.textContent = plural(total, "ride");
      fill(more, moreButton());
    } catch (err) {
      if (dim) await dim();
      if (err instanceof SignedOut) return expired(err);
      if (!alive()) return;
      fill(list, failed(err));
    }
    body.classList.remove("is-stale");
    bar.classList.remove("is-on");
    const put = () => {
      fill(body, list, more);
      watchLive(list);
      if (animate && filters.when === "all" && day) scrollToDay(day);
    };
    if (animate) swapBody(put);
    else put();
  }
  keep();
  await show();
  if (!alive()) return;
  head = h("div", { class: cls("page-head", filters.view === "calendar" && "page-head--cal") }, h("div", {}, h("span", { class: "eyebrow" }, label, count), h("h1", { class: "title", tabindex: "-1" }, "Bookings")), h("div", { class: "page-head__side" }, switcher));
  fill(main, head, toolbar, body);
  await commit(ctx, () => {
    watchLive(main);
    for (const group of [switcher, whenSeg]) {
      thumbs.observe(group);
      placeThumb(group);
    }
    if (cal) cal.mounted();
  });
  if (filters.view === "list") session.refresh = () => load({ quiet: true });
}

function facts(entries) {
  const kept = entries.filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false);
  return kept.length ? h("dl", { class: "facts" }, kept.map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, String(value))))) : null;
}

function serviceText(b) {
  if (b.service === "hourly") return `By the hour${b.hours ? `, ${plural(b.hours, "hour")}` : ""}`;
  const airport = b.service === "airport" || b.direction === "to-airport" || b.direction === "from-airport";
  if (!airport || !b.airport) return SERVICE[b.service] || "";
  const to = b.direction === "to-airport";
  const name = airportName(b.airport, to ? b.to_text : b.from_text);
  return name ? `${to ? "To" : "From"} ${name}` : SERVICE.airport;
}

function stepTimes(events, assignment) {
  const times = {};
  for (const e of events) {
    if (e.assignment_id !== assignment) continue;
    if (e.kind === "assigned") times.assigned = e.at;
    if (e.kind === "status" && e.status) times[e.status] = e.at;
    if (e.kind === "reset" && e.status) for (const step of STEPS.slice(STEPS.indexOf(e.status) + 1)) delete times[step];
  }
  return times;
}

const NOT_MAILED = ["no-email", "retry", "failed", "unsure", "past"];
const riderMail = () => Boolean(session.me && session.me.rider_mail);
const sentAt = (value) => (dayKey(value) === todayKey() ? time(value) : when(value));
const goesAt = (value) => {
  const near = relativeDay(value);
  return near === "Today" ? `at ${time(value)}` : `${near ? near.toLowerCase() : `on ${day(value)}`} at ${time(value)}`;
};

const HAND = { call: (at) => `Rider told the driver details ${at}`, text: (at) => `Driver details opened as a text ${at}`, whatsapp: (at) => `Driver details opened in WhatsApp ${at}` };
const MOVED = { driver: "The driver's phone, car or plate changed since. Send the rider the new details.", pickup: "The pickup changed since. Send the rider the new details." };
const TELL = ["sent", "no-email", "failed", "unsure", "past"];

function detailsText({ details: d }) {
  if (!d) return null;
  if (d.plan === "sent") return d.old ? ["alert", `Driver details sent ${sentAt(d.at)}. ${MOVED[d.old] || MOVED.driver}`] : ["check", `Driver details sent ${sentAt(d.at)}`];
  if (d.plan === "by-hand") return ["check", (HAND[d.channel] || HAND.text)(sentAt(d.at))];
  if (d.plan === "no-email") return Date.parse(d.at) > Date.now() ? ["mail", "No email on this booking. Send the driver details yourself 1 to 2 hours before pickup."] : ["alert", "No email on this booking. Call the rider, or tap Send driver details."];
  if (d.plan === "past") return ["alert", "Driver details not emailed. If the rider is still waiting, tap Send driver details."];
  if (!riderMail()) return ["mail", "Email is off here, so nothing goes to the rider."];
  if (d.plan === "later") return ["mail", `Driver details go to the rider by email ${goesAt(d.at)}`];
  if (d.plan === "sending" || d.plan === "now") return ["mail", "Driver details are going to the rider by email now"];
  if (d.plan === "retry") return ["alert", "The email to the rider did not go out yet. The portal tries again by itself. If the pickup is soon, call the rider."];
  return ["alert", d.plan === "unsure" ? "The email to the rider may not have gone out. Call the rider, or tap Send driver details." : "The email to the rider did not go out. Call the rider, or tap Send driver details."];
}

const needsTelling = (leg) => (detailsText(leg) || [])[0] === "alert";

const HEARD = "I called the rider";
const UNMAPPED = "The pickup is not on the map, so On location cannot be checked. Edit the address.";

function toldButton(leg, after, look = "btn btn--ghost btn--sm") {
  const button = h("button", { class: look, type: "button", "data-told": "", "data-focus": `told-${leg.booking_id}-${leg.leg}` }, HEARD);
  button.addEventListener("click", async () => {
    const release = busy(button);
    try {
      await api("details-send", { assignment: leg.assignment_id, channel: "call", to: "rider" });
      await release({ reset: false });
      toast("Saved");
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      toast(errorText(err), { warn: true });
    }
    after();
  });
  return button;
}

const NOTIFIED = { email: "email", text: "text", call: "phone" };
const wordList = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

const NOT_CHECKED = { "tracking-off": "Not checked, the rider turned tracking off.", "no-place": "Not checked, the pickup is not on the map." };

function arrivalNote(leg) {
  const { check } = leg;
  if (leg.status !== "arrived" || !check) return "";
  if (NOT_CHECKED[check.result]) return NOT_CHECKED[check.result];
  if (check.result === "staff" && check.meters) return `Dispatch marked it while the car was ${gapText(check)}.`;
  if (!OPEN_CHECK.includes(check.result)) return "";
  if (!check.seen) return "The car was not seen at the pickup.";
  return Date.parse(check.seen) - Date.parse(check.tapped) < SEEN_MS ? "" : `He tapped On location at ${time(check.tapped)}, the car was seen there at ${time(check.seen)}.`;
}

function noticeLine(leg, email = leg.has_email) {
  const told = leg.told && leg.told[leg.status];
  if (!told) return null;
  const both = (told.to || []).length > 1 ? "Rider and passenger" : (told.to || [])[0] === "passenger" ? "Passenger" : "Rider";
  const port = leg.check && AIR[leg.check.airport];
  const news = leg.status !== "arrived" ? "the driver is on the way" : port ? `the driver is at ${port}` : "the driver has arrived";
  const step = leg.status === "arrived" ? "On location" : "On the Way";
  if (told.state === "sent") {
    const note = arrivalNote(leg);
    return { icon: note ? "alert" : "check", text: `${both} notified by ${wordList((told.via || []).map((name) => NOTIFIED[name]))} ${sentAt(told.at)}: ${news}${note ? `. ${note}` : ""}` };
  }
  if (told.state === "sending") return { icon: "mail", text: "The message to the rider is going out now" };
  if (told.state === "held") return { icon: "alert", text: `${heldText(leg)}.`, call: true, send: true, heard: true };
  if (told.why === "no-answer") return { icon: "alert", text: "The message to the rider may not have gone out. Call the rider.", heard: true };
  if (told.state === "failed") return { icon: "alert", text: "The message to the rider did not go out. Call the rider, or send it again.", send: true, heard: true };
  if (told.why === "no-email" && email) return { icon: "alert", text: `Rider not notified that ${news}. The booking has an email now.`, send: true, heard: true };
  if (told.why === "no-email") return needsTelling(leg) ? null : { icon: "alert", text: `Rider not notified that ${news}. No email on this booking, so call the rider.`, heard: true };
  if (told.why === "early") return { icon: "alert", text: `${step} was tapped more than 3 hours before pickup, so the rider was not notified.`, send: true };
  if (told.why === "past") return { icon: "mail", text: "Rider not notified, because the pickup was over 1 hour ago.", send: true };
  if (told.why === "quiet") return { icon: "alert", text: `On location is marked, the rider was not notified.${carOut(leg) ? ` The car is ${gapText(leg.car)}.` : ""}`, send: true, heard: true };
  if (told.why === "off") return { icon: "mail", text: "Email is off here, so the rider was not notified." };
  return told.why === "test" ? { icon: "mail", text: "The owner's test ride, so the rider was not notified." } : null;
}

function noticeButton(leg, after, told, look) {
  const button = h("button", { class: look, type: "button", [told ? "data-heard" : "data-send-notice"]: "", "data-focus": `${told ? "heard" : "notice"}-${leg.booking_id}-${leg.leg}` }, told ? HEARD : leg.status === "arrived" ? "Tell the rider the driver is there" : "Tell the rider the driver is coming");
  const go = async () => {
    const release = busy(button);
    try {
      const result = await api("notice-send", { assignment: leg.assignment_id, step: leg.status, told });
      await release({ reset: false });
      toast(told ? "Saved" : noticeToast(result, leg.status) || "Sending");
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      toast(errorText(err), { warn: true });
    }
    after();
  };
  button.addEventListener("click", () => {
    const out = !told && leg.status === "arrived" && carOut(leg);
    if (!out) return go();
    askSheet(`The car is ${gapText(out)}`, "Tell the rider the driver is there anyway?", "Tell the rider", go);
  });
  return button;
}
const sendButton = (leg, after, look = "btn btn--ghost btn--sm") => noticeButton(leg, after, false, look);
const heardButton = (leg, after, look = "btn btn--ghost btn--sm") => noticeButton(leg, after, true, look);

function noticeToast(result, step) {
  const told = result && result.told && result.told[step];
  if (!told) return "";
  if (told.state === "sent") return `Rider notified by ${wordList((told.via || []).map((name) => NOTIFIED[name]))}`;
  if (told.state === "sending") return "The message to the rider is going out";
  if (told.why === "no-email") return "No email on this booking, so call the rider";
  return told.state === "failed" ? "The message to the rider did not go out" : told.why === "past" ? "Rider not notified, the pickup was over 1 hour ago" : "";
}

function noticeNote(leg, after, email) {
  const line = noticeLine(leg, email);
  if (!line) return null;
  const warn = line.icon === "alert";
  return h("p", { class: cls("link-state", warn && "link-state--warn", (line.send || line.heard) && "link-state--act"), "data-notice-line": "" }, icon(line.icon), h("span", {}, line.text), line.call && leg.driver_phone ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${leg.driver_phone}` }, icon("phone"), `Call ${firstName(leg.driver)}`) : null, line.send ? sendButton(leg, after) : null, line.heard ? heardButton(leg, after) : null);
}

function watchNotice(leg, after) {
  const line = leg.flag === "not-confirmed" ? null : noticeLine(leg);
  if (!line || line.icon === "mail") return [];
  const warn = line.icon === "alert";
  return [h("p", { class: warn ? "watch__warn" : null, "data-notice-line": "" }, icon(line.icon), h("span", {}, line.text)),
    line.send || line.heard ? h("div", { class: "watch__links" }, leg.rider_phone ? h("a", { class: "link small", href: `tel:${leg.rider_phone}` }, `Call ${firstName(leg.rider) || "the rider"}`) : null, line.send ? sendButton(leg, after, "link small") : null, line.heard ? heardButton(leg, after, "link small") : null) : null].filter(Boolean);
}

function detailsLine(leg, after) {
  const found = detailsText(leg);
  if (!found) return null;
  const warn = found[0] === "alert";
  return h("p", { class: cls("link-state", warn && "link-state--warn link-state--act"), "data-details-line": leg.details.plan }, icon(found[0]), h("span", {}, found[1]), warn && TELL.includes(leg.details.plan) ? toldButton(leg, after) : null);
}

function watchTold(leg, after) {
  const found = detailsText(leg);
  if (!found || found[0] === "mail") return [];
  const line = h("p", { class: found[0] === "alert" ? "watch__warn" : null, "data-details-line": leg.details.plan }, icon(found[0]), h("span", {}, found[1]));
  if (found[0] !== "alert") return [line];
  const rider = firstName(leg.rider) || "the rider";
  return [line, h("div", { class: "watch__links" }, leg.rider_phone ? h("a", { class: "link small", href: `tel:${leg.rider_phone}` }, `Call ${rider}`) : null, TELL.includes(leg.details.plan) ? toldButton(leg, after, "link small") : null)];
}

function detailsNote(b, leg, refresh) {
  const plan = leg.details ? leg.details.plan : "";
  const sent = b.events.filter((e) => e.kind === "details_sent" && e.detail && e.detail.leg === leg.leg);
  const mine = leg.assignment_id ? sent.filter((e) => e.assignment_id === leg.assignment_id || e.driver === leg.driver) : [];
  const others = sent.filter((e) => !mine.includes(e));
  const byHand = mine.filter((e) => e.detail.channel !== "email").at(-1);
  const unsent = NOT_MAILED.includes(plan);
  const passenger = others.some((e) => e.detail.to === "passenger") && !mine.some((e) => e.detail.to === "passenger");
  const lines = [];
  if (byHand) lines.push(h("p", { class: "link-state", "data-sent": "" }, icon("check"), h("span", {}, `${sentText(byHand)}, ${when(byHand.at)}`)));
  const warned = Boolean(others.length) && (!leg.assignment_id || passenger || (unsent && !mine.length));
  if (warned) {
    const old = firstName(others.at(-1).driver) || "the old driver";
    const text = leg.assignment_id ? `The passenger may have ${old}'s details. Send ${firstName(leg.driver) || "the new driver"}'s details now.`
      : !passenger && b.rider_email && riderMail() ? `The rider has ${old}'s details. When you assign a new driver, the new details go out by email.` : `The passenger may have ${old}'s details. Tell them the driver changed.`;
    lines.push(h("p", { class: "link-state link-state--warn link-state--act", "data-sent": "" }, icon("alert"), h("span", {}, text), leg.assignment_id && unsent ? toldButton(leg, refresh) : null));
  }
  if (!(plan === "by-hand" && byHand) && !(unsent && warned)) lines.push(detailsLine(leg, refresh));
  const shown = lines.filter(Boolean);
  return shown.length > 1 ? h("div", { class: "leg__told" }, shown) : shown[0] || null;
}

function riderNews(result) {
  const { plan = "", at: due = 0 } = result.rider || {};
  if (result.unchanged) return null;
  if (plan === "sent") return { text: "Rider emailed the driver details" };
  if (plan === "no-email" && Date.parse(due) <= Date.now()) return { text: "No email on this booking, so call the rider", warn: true, tell: true };
  return ["retry", "unsure", "failed", "error"].includes(plan) ? { text: "The email to the rider did not go out", warn: true } : null;
}

function assignedToast(result, changed) {
  const news = riderNews(result);
  toast([result.unchanged ? "Same driver kept" : changed ? "Driver changed" : "Driver assigned", news && news.text].filter(Boolean).join(". "), { warn: Boolean(news && news.warn) });
}

function sendGroup(title, lines, actions) {
  return h("div", { class: "sendto" },
    h("p", { class: "send__title" }, title),
    lines.filter(Boolean).map((line) => h("p", { class: "small muted num" }, line)),
    actions.length ? h("div", { class: "sendto__actions" }, actions) : null);
}

function detailsSheet(result, b, leg, refresh) {
  const driver = firstName(result.driver) || "The driver";
  const returnTo = () => document.querySelector(`.leg[data-leg="${leg.leg}"] [data-details]`);
  let s = null;
  const changed = (err) => {
    if (err instanceof SignedOut) return expired(err);
    if (err.code !== "leg-changed") return false;
    s.close({ silent: true });
    toast(errorText(err), { warn: true });
    refresh();
    return true;
  };
  const lacks = [result.car === false && "car", !result.plate && "plate"].filter(Boolean).join(" or ");
  const plate = lacks ? h("p", { class: "link-state link-state--warn link-state--act" }, icon("alert"), h("span", {}, `${driver} has no ${lacks} saved. Add ${lacks.includes(" ") ? "them" : "it"} so the passenger can find the car.`), h("a", { class: "btn btn--ghost btn--sm", href: carEdit(leg.driver_id, `booking/${b.id}`) }, icon("edit"), `Add ${lacks.replace(" or ", " and ")}`)) : null;
  const log = (channel, to) => api("details-send", { assignment: result.assignment, channel, to }).then(() => {}, (err) => changed(err));
  const link = (href, label, name, channel, to, main = false) => h("a", {
    class: `btn${main ? "" : " btn--ghost"} btn--sm${channel === "whatsapp" ? " wa" : ""}`, "data-autofocus": main ? true : null, href, "aria-label": `${label} ${name}`,
    ...(channel === "whatsapp" ? { target: "_blank", rel: "noopener noreferrer" } : {}), onclick: () => log(channel, to),
  }, channel === "whatsapp" ? icon("whatsapp", "icon--fill") : icon("chat"), label);
  const passenger = result.recipients.find((r) => r.to === "passenger");
  const rider = result.recipients.find((r) => r.to === "rider");
  const separate = Boolean(b.passenger_name && b.passenger_name !== b.rider_name);
  const groups = [];
  if (passenger) groups.push(sendGroup(`Passenger, ${passenger.name}`, [phoneText(passenger.phone)], [link(passenger.sms, "Text", passenger.name, "text", "passenger"), link(passenger.whatsapp, "WhatsApp", passenger.name, "whatsapp", "passenger")]));
  if (result.passenger_without_phone) groups.push(h("p", { class: "small muted" }, `No phone for the passenger, ${b.passenger_name}. Send it to ${rider.name}, who booked.`));
  if (rider) {
    const email = rider.email ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "aria-label": `Email ${rider.name}` }, icon("mail"), h("span", {}, "Email")) : null;
    if (email) email.addEventListener("click", async () => {
      const release = busy(email);
      try {
        const out = await api("details-send", { assignment: result.assignment, channel: "email", to: "rider" });
        if (out.mailed === "sent") {
          await release({ reset: false });
          email.removeAttribute("aria-busy");
          email.classList.remove("is-busy");
          email.querySelector("span").textContent = "Email sent";
          toast("Email sent to the rider");
          return;
        }
        await release();
        toast(out.mailed === "off" ? "Email is not set up. Send it by text or WhatsApp." : "Email did not go out. Send it by text or WhatsApp.", { warn: true });
      } catch (err) {
        await release();
        if (!changed(err)) toast(errorText(err), { warn: true });
      }
    });
    const note = !rider.phone && !rider.email ? "No phone or email on the booking. Copy the message and send it another way." : !rider.phone ? "No phone on the booking." : !rider.email ? "No email on the booking." : "";
    groups.push(sendGroup(separate ? `Booked by ${rider.name}` : `Rider, ${rider.name}`, [phoneText(rider.phone), rider.email, note],
      [rider.phone ? link(rider.sms, "Text", rider.name, "text", "rider") : null, rider.phone ? link(rider.whatsapp, "WhatsApp", rider.name, "whatsapp", "rider", !rider.email) : null, email].filter(Boolean)));
  }
  s = sheet("Send driver details", [
    plate,
    h("div", { class: "linkbox" }, h("span", { class: "eyebrow" }, "Message"), h("p", { class: "message", "data-message": "" }, result.message)),
    h("div", { class: "btn-row" }, copyButton("Copy message", result.message, "Message copied", { cls: "btn btn--ghost btn--sm" })),
    groups,
  ], { returnTo, onClose: () => refresh({ silent: true }) });
}

function resetSheet(leg, refresh, events = []) {
  const earlier = STEPS.slice(0, STEPS.indexOf(leg.status)).reverse();
  const completed = leg.status === "completed";
  const links = driverLinks();
  const times = stepTimes(events, leg.assignment_id);
  const moved = events.filter((e) => e.assignment_id === leg.assignment_id && e.kind === "status" && e.status === leg.status).at(-1);
  const from = moved && moved.detail && moved.detail.from;
  const back = earlier.includes(from) ? from : earlier.find((step) => times[step]) || earlier[0];
  const choices = earlier.map((step) => {
    const radio = h("input", { type: "radio", name: `reset-${leg.leg}`, value: step, checked: step === back });
    return { radio, el: h("label", { class: "choice" }, radio, h("span", {}, h("b", {}, `Back to ${STATUS[step]}`))) };
  });
  const yes = h("button", { class: "btn btn--danger", type: "button" }, "Reset ride");
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet("Reset this ride?", [
    h("p", {}, "Use this when a step was pressed by mistake. Pick the step the ride goes back to."),
    Object.values(leg.told || {}).some((told) => told.state === "sent") ? h("p", { class: "link-state link-state--warn", "data-reset-told": "" }, icon("alert"), h("span", {}, "The rider already got a message about this ride's steps. If a step was wrong, call the rider.")) : null,
    completed && links ? h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, "The reset ends the driver link, which shows only the trip sheet now. After the reset, make a new driver link and send it.")) : null,
    h("fieldset", { class: "field choices" }, h("legend", { class: "field__label" }, "Go back to"), choices.map((c) => c.el)),
    h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now")),
    error,
  ], { returnTo: () => document.querySelector(`.leg[data-leg="${leg.leg}"] [data-reset]`) || legFocus(leg.leg)() });
  yes.addEventListener("click", async () => {
    error.textContent = "";
    const to = choices.find((c) => c.radio.checked).radio.value;
    const release = busy(yes);
    try {
      await api("reset", { assignment: leg.assignment_id, to, expected: leg.status });
      await release({ reset: false });
      s.close({ silent: true });
      toast(completed && links ? `Ride reset to ${STATUS[to]}. Make a new driver link and send it.` : `Ride reset to ${STATUS[to]}`);
      await refresh({ focus: completed && links ? `[data-focus="leg${leg.leg}-link"]` : `.leg[data-leg="${leg.leg}"] [data-reset]` });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "leg-changed") {
        s.close({ silent: true });
        toast(errorText(err), { warn: true });
        return refresh();
      }
      error.textContent = errorText(err);
    }
  });
}

const LEG_STALE = ["driver-unavailable", "leg-changed", "leg-closed", "leg-old", "no-link", "link-locked", "link-used", "code-again", "no-sheet"];
const farLink = (from, ends) => Date.parse(ends) - from > LINK_DAYS * 86400000;
const legOld = (leg) => Date.now() - Date.parse(leg.starts_at) > OLD_HOURS * 3600000;
const farNote = (driver) => h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, `If the code runs out before ${firstName(driver) || "the driver"} opens the link, press Send code again. If the link then goes 7 days without being opened, make a new link.`));

function linkSheet(result, { returnTo, onWww, news = null, app = false, onClose } = {}) {
  const code = String(result.code || "");
  const backup = result.backup || null;
  const again = result.again === true;
  const first = firstName(result.driver) || "the driver";
  const wa = (href, label) => h("a", { class: "btn wa", href, target: "_blank", rel: "noopener noreferrer" }, icon("whatsapp", "icon--fill"), label);
  const sameEnd = Date.parse(result.code_ends_at) === Date.parse(result.ends_at);
  const until = sameEnd
    ? `The code and link work until Ride Completed, or ${when(result.ends_at)} at the latest. After Ride Completed the link shows only the trip sheet, for 48 hours.`
    : `The code works until ${when(result.code_ends_at)}. The link works until Ride Completed, or ${when(result.ends_at)} at the latest. After Ride Completed it shows only the trip sheet, for 48 hours.`;
  const passed = result.starts_at ? Date.now() - Date.parse(result.starts_at) : 0;
  const step = (n, title, ...actions) => h("div", { class: "send" },
    h("p", { class: "send__title" }, h("span", { class: "send__n", "aria-hidden": "true" }, String(n)), title),
    h("div", { class: "sheet__actions" }, actions));
  const linkStep = (n, title) => step(n, title,
    result.whatsapp ? wa(result.whatsapp, "Send link on WhatsApp") : null,
    copyButton("Copy link message", result.message, "Message copied", { cls: result.whatsapp ? "btn btn--ghost" : "btn" }));
  const codeStep = (n, title) => step(n, title,
    result.whatsapp_code ? wa(result.whatsapp_code, "Send code on WhatsApp") : null,
    copyButton("Copy code", code, "Code copied", { cls: result.whatsapp_code ? "btn btn--ghost" : "btn" }));
  const www = backup && onWww && !again ? h("button", { class: "btn btn--ghost", type: "button", "data-www": "" }, icon("link"), "New link on nycluxride.com") : null;
  const s = sheet(again ? `New code for ${first}` : `Link for ${first}`, [
    news ? h("p", { class: cls("link-state", news.warn && "link-state--warn"), "data-rider-news": "" }, icon(news.warn ? "alert" : "check"), h("span", {}, `${news.text}.`)) : null,
    h("div", { class: "linkbox" },
      h("span", { class: "eyebrow" }, "One-time code"),
      h("div", { class: "code", role: "img", "aria-label": `Code ${code.split("").join(" ")}` }, code.split("").map((d) => h("span", { "aria-hidden": "true" }, d))),
      h("span", { class: "eyebrow" }, "Ride link"),
      h("code", { class: "url" }, result.url)),
    result.replaced ? h("p", { class: "link-state link-state--warn", "data-replaced": "" }, icon("alert"), h("span", {}, `The old link for this ride stopped working, also on a phone where it is open. Tell ${first} to use only this new link and this code.`)) : null,
    result.replaced && app ? h("p", { class: "small muted", "data-app-again": "" }, `If ${first} set up the tracker app on this ride, he connects it again on his ride page.`) : null,
    again ? h("p", { class: "link-state link-state--warn", "data-again": "" }, icon("alert"), h("span", {}, "The old code stopped working. The link stays the same.")) : null,
    passed > 2 * 3600000 ? h("p", { class: "link-state link-state--warn", "data-past": "" }, icon("alert"), h("span", {}, `The ride time on the booking, ${when(result.starts_at)}, was ${span(passed)} ago. If it is wrong, fix it with Edit ride.`)) : null,
    h("p", { class: "until" }, icon("clock"), h("span", {}, until)),
    farLink(Date.now(), result.ends_at) ? farNote(result.driver) : null,
    again ? codeStep(1, "Send the new code") : linkStep(1, "Send the link"),
    again ? linkStep(2, "Send the link again only if it got lost") : codeStep(2, "Then send the code on its own"),
    h("p", { class: "small muted" }, again ? "The code is shown once. If it gets lost, press Send code again." : "Send the link and the code in two separate messages. The code is shown once. If it gets lost or runs out, press Send code again on the booking. The link stays the same."),
    backup ? step(3, "If the link does not open on the driver's phone",
      backup.whatsapp ? wa(backup.whatsapp, "Send backup link on WhatsApp") : null,
      copyButton("Copy backup link message", backup.message, "Message copied", { cls: backup.whatsapp ? "btn btn--ghost" : "btn" })) : null,
    backup ? h("p", { class: "small muted", "data-backup": "" }, `The backup link shows nycluxride.com and takes the same code. Send it only when the first link does not open. Once ${first} opens one of the two links, the other one does not open for him. Then make a new link and send its backup link.`) : null,
    result.backup_owner ? h("p", { class: "small muted", "data-backup-owner": "" }, `If the link does not open on ${first}'s phone, ask the owner. Only the owner sends the backup link, since it shows nycluxride.com.`) : null,
    www ? h("p", { class: "small muted" }, `If the first link never opens on ${first}'s phone, make the link on nycluxride.com only. This link then stops.`) : null,
    www ? h("div", { class: "sheet__actions" }, www) : null,
  ], { returnTo, onClose });
  if (www) www.addEventListener("click", () => onWww(www, s));
}

function confirmSheet(title, text, action, label, danger, returnTo) {
  const yes = h("button", { class: danger ? "btn btn--danger" : "btn", type: "button", "data-autofocus": true }, label);
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet(title, [h("p", {}, text), h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now")), error], { returnTo });
  yes.addEventListener("click", async () => {
    error.textContent = "";
    const release = busy(yes);
    try {
      const after = await action();
      await release({ reset: false });
      s.close();
      if (typeof after === "function") after();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      error.textContent = errorText(err);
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
  const listed = drivers.filter((d) => d.id !== current);
  const option = (d) => {
    const busy = busyWith(d, b, leg);
    return h("option", { value: d.id }, [d.name, busy ? `busy ${time(busy.starts_at)}` : "", carShort(d), busy ? "" : tlcNote(d, rideDay)].filter(Boolean).join(", "));
  };
  const held = (d) => Boolean(busyWith(d, b, leg) || (d.tlc_expires && d.tlc_expires < rideDay));
  const freeFirst = (list) => [...list.filter((d) => !held(d)), ...list.filter(held)];
  const groups = byCar(b, listed)
    ? FIT_GROUPS.map(([level, title]) => [title(className(b.car_class)), freeFirst(listed.filter((d) => carFit(d, b, leg)[0] === level))]).filter(([, list]) => list.length) : [];
  if (groups.length) select.append(...groups.map(([title, list]) => h("optgroup", { label: title }, list.map(option))));
  else select.append(...listed.map(option));
  const both = onPickLink && driverLinks();
  const button = h("button", { class: both ? "btn btn--ghost" : "btn", type: "button", "data-focus": `leg${leg.leg}-pick` }, current ? "Change" : "Assign");
  button.addEventListener("click", () => onPick(select, button));
  const send = both ? h("button", { class: "btn assign__send", type: "button", "data-focus": `leg${leg.leg}-send` }, icon("link"), current ? "Change and send link" : "Assign and send link") : null;
  if (send) send.addEventListener("click", () => onPickLink(select, send));
  return h("div", { class: "assign" }, select, button, send);
}

function pickerHint(pick, b, leg, drivers) {
  const chooser = pick.querySelector("select");
  if (!chooser) return null;
  const about = h("p", { class: "pick-car", "aria-live": "polite", "data-pick-car": "" }, classLine(b));
  const hint = h("p", { class: "quick__hint", "aria-live": "polite" });
  chooser.addEventListener("change", () => {
    const d = drivers.find((x) => x.id === chooser.value);
    const clash = d && busyWith(d, b, leg);
    const [level, text] = d ? carFit(d, b, leg) : ["", ""];
    fill(about, !d ? classLine(b) : d.car_line ? [h("b", {}, carPlate(d)), level === "no" ? h("span", { class: "pick-car__no", "data-pick-no": "" }, icon("alert"), h("span", {}, text)) : text ? h("span", {}, text) : null]
      : [h("b", {}, "No car saved"), h("a", { class: "link small", href: carEdit(d.id, `booking/${b.id}`, leg.leg) }, `Add the car for ${firstName(d.name)}`)]);
    hint.textContent = d ? [clash ? `Busy on another ride ${relativeDay(clash.starts_at) || day(clash.starts_at)} at ${time(clash.starts_at)}` : "", tlcNote(d, dayKey(leg.starts_at)), driverLinks() && !d.whatsapp ? "No WhatsApp" : "", d.plate ? "" : "No plate saved"].filter(Boolean).join(". ") : "";
  });
  return h("div", { class: "pick-note" }, about, hint);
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
  const head = h("div", { class: "leg__head" }, h("div", {}, h("span", { class: "eyebrow" }, label), h("b", {}, `${day(leg.starts_at)}, `, h("span", { class: "leg__time" }, time(leg.starts_at)))), statusChip(leg));
  const box = h("div", { class: "leg", "data-leg": leg.leg, "data-key": `leg-${leg.leg}` }, head, b.state === "confirmed" ? tellRows(b, leg) : null);
  const links = driverLinks();
  const changed = (err) => {
    if (err.code !== "leg-changed") throw err;
    cache.drivers = null;
    return () => {
      toast(errorText(err), { warn: true });
      refresh();
    };
  };
  const takeOff = () => h("button", { class: "link link--quiet small", type: "button", onclick: () => confirmSheet("Take this driver off?", links ? "Their link stops working. You can assign someone else after." : "You can assign someone else after.", async () => {
    try {
      await api("unassign", { assignment: leg.assignment_id });
    } catch (err) {
      return changed(err);
    }
    cache.drivers = null;
    return () => {
      toast("Driver taken off");
      refreshBadge();
      refresh();
    };
  }, "Take off", true, legFocus(leg.leg)) }, "Take driver off");
  if (b.state !== "confirmed") {
    const held = leg.assignment_id && !["completed", "cancelled"].includes(leg.status);
    const word = offWord(b).toLowerCase();
    box.append(h("p", { class: "small muted" }, held ? `This booking was ${word}. Tell ${leg.driver || "the driver"} the ride is off, then take them off.` : `This booking was ${word}. No driver is needed.`));
    if (held) box.append(h("div", { class: "leg__foot" }, takeOff()));
    return box;
  }
  const error = h("p", { class: "error-text", role: "alert" });
  const run = async (button, work) => {
    error.textContent = "";
    const release = busy(button);
    try {
      await work(() => release({ reset: false }));
    } catch (err) {
      await release({ reset: false });
      if (err instanceof SignedOut) return expired(err);
      toast(errorText(err), { warn: true });
      if (LEG_STALE.includes(err.code)) {
        cache.drivers = null;
        return refresh({ focus: `.leg[data-leg="${leg.leg}"] select, .leg[data-leg="${leg.leg}"] [data-focus]` });
      }
      await release();
      if (button.isConnected) button.focus({ preventScroll: true });
      return;
    }
    await release();
  };
  const linkTarget = () => document.querySelector(`.leg[data-leg="${leg.leg}"] [data-link]`);
  const onWww = (assignment) => async (button, s) => {
    const release = busy(button);
    try {
      const result = await api("link", { assignment, host: "www" });
      await release({ reset: false });
      s.close({ silent: true });
      linkSheet(result, { returnTo: linkTarget, app: Boolean((trackerOf(leg) || {}).set) });
      refresh({ quiet: true });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      toast(errorText(err), { warn: true });
      if (!LEG_STALE.includes(err.code)) return button.focus({ preventScroll: true });
      s.close({ silent: true });
      cache.drivers = null;
      refresh({ focus: `.leg[data-leg="${leg.leg}"] select, .leg[data-leg="${leg.leg}"] [data-focus]` });
    }
  };
  const checked = (go) => (select, button) => {
    if (!select.value) {
      error.textContent = "Choose a driver first.";
      select.focus();
      return;
    }
    const d = drivers.find((x) => x.id === select.value);
    const ends = d && d.tlc_expires && d.tlc_expires < dayKey(leg.starts_at) ? `${d.name}'s TLC license ends ${dateOnly(d.tlc_expires)}.` : "";
    const clash = d && busyWith(d, b, leg);
    const taken = clash && byCar(b, drivers.filter((x) => x.id !== leg.driver_id)) ? `${d.name} has another ride ${goesAt(clash.starts_at)}.` : "";
    const [level, text] = d ? carFit(d, b, leg) : ["", ""];
    const other = level === "no" ? [text, `${firstName(d.name)}'s car is ${aCar(d)}.`, carMail(d, b, leg)].filter(Boolean).join(" ") : "";
    const asks = [["This driver is busy", taken], ["TLC license ends before this ride", ends], ["This car is another class", other]].filter(([, line]) => line);
    if (asks.length) {
      askSheet(asks.length > 1 ? "Check this driver first" : asks[0][0], `${asks.map(([, line]) => line).join(" ")} Assign anyway?`, "Assign anyway", () => go(select, button));
      return;
    }
    go(select, button);
  };
  const selfButton = (cls = "link small") => (isOwner() ? h("button", { class: cls, type: "button", "data-self": "", "data-focus": `leg${leg.leg}-self`, onclick: (event) => driveSelf({ booking_id: b.id, leg: leg.leg, assignment_id: leg.assignment_id || null, starts_at: leg.starts_at, has_email: Boolean(b.rider_email) }, refresh, event.currentTarget) }, "I drive this ride") : null);
  const assign = checked((select, button) => run(button, async (settle) => {
    const result = await api("assign", { booking: b.id, leg: leg.leg, driver: select.value, expected: leg.assignment_id || null });
    await settle();
    cache.drivers = null;
    assignedToast(result, Boolean(leg.assignment_id));
    refreshBadge();
    await refresh({ focus: `[data-focus="leg${leg.leg}-${links ? "link" : "next"}"]` });
  }));
  const assignLink = checked((select, button) => run(button, async (settle) => {
    const result = await api("assign", { booking: b.id, leg: leg.leg, driver: select.value, expected: leg.assignment_id || null });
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
    await settle();
    await refresh({ focus: `[data-focus="leg${leg.leg}-link"]` });
    const news = riderNews(result);
    const tell = async () => {
      try {
        detailsSheet(await api("details", { assignment: result.assignment_id }), b, { ...leg, driver_id: select.value }, refresh);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        toast(errorText(err), { warn: true });
      }
    };
    if (made) linkSheet(made, { returnTo: linkTarget, onWww: onWww(result.assignment_id), news, onClose: news && news.tell ? tell : undefined });
    else toast(["Driver assigned", news && news.text, errorText(failed)].filter(Boolean).join(". "), { warn: true });
  }));
  if (!leg.assignment_id) {
    const late = legOld(leg);
    const pick = picker(b, leg, drivers, null, assign, late ? null : assignLink);
    box.append(...[pick, pickerHint(pick, b, leg, drivers), h("p", { class: "small muted" }, links && !late ? "Pick a saved driver, then send them a link for this ride." : "Pick a saved driver for this ride."), selfButton(), detailsNote(b, leg, refresh), error].filter(Boolean));
    return box;
  }
  const state = legState(leg);
  const driver = drivers.find((d) => d.id === leg.driver_id);
  const contact = leg.driver_phone || (driver && driver.phone);
  box.append(
    h("div", { class: "person" }, h("span", { class: "avatar avatar--lg", "aria-hidden": "true" }, initials(leg.driver)),
      h("div", {}, h("b", {}, h("a", { href: `#/driver/${leg.driver_id}`, class: "link" }, leg.driver)), h("span", { class: "num" }, contact ? phoneText(contact) : "Saved driver"),
        leg.car_line || leg.status !== "completed" ? h("span", { "data-car-line": "" }, leg.car_line || "No car saved", leg.car_line ? null : [" ", h("a", { class: "link small", href: carEdit(leg.driver_id, `booking/${b.id}`) }, "Add car")]) : null,
        h("span", { class: "num", "data-plate": "" }, leg.plate ? `Plate ${leg.plate}` : "No plate saved"))),
    ...(leg.status !== "completed" && driver && carFit(driver, b, leg)[0] === "no" ? [h("p", { class: "link-state link-state--warn", "data-car-class": "" }, icon("alert"), h("span", {}, `Another class. ${carFit(driver, b, leg)[1]}`))] : []),
    stepper(leg.status, stepTimes(b.events, leg.assignment_id), `stepper-${leg.leg}`), ...[jobBlock(b, leg), whereBlock(b, leg, refresh)].filter(Boolean));
  const resetLink = () => h("button", { class: "link link--quiet small", type: "button", "data-reset": "", onclick: () => resetSheet(leg, refresh, b.events) }, "Reset ride");
  const tripLink = h("a", { class: "btn btn--ghost btn--sm", href: `#/booking/${b.id}/trip/${leg.leg}`, "data-trip": "" }, icon("doc"), "Trip sheet");
  const until = Date.parse(leg.sheet_unlocked_until) > Date.now() ? leg.sheet_unlocked_until : "";
  const sheetOn = leg.link_live === true && !["driver-off", "unclosed"].includes(state) && (leg.status !== "completed" || Date.now() - Date.parse(leg.status_at) < OLD_HOURS * 3600000);
  const sheetCall = (button, on, next) => run(button, async (settle) => {
    const result = await api("sheet-unlock", { assignment: leg.assignment_id, on });
    await settle();
    toast(on ? `Trip sheet unlocked until ${time(result.sheet_unlocked_until)}` : "Trip sheet locked");
    await refresh({ focus: `[data-focus="leg${leg.leg}-${next}"]` });
  });
  const unlockButton = isOwner() && sheetOn && !until ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-unlock": "", "data-focus": `leg${leg.leg}-unlock` }, icon("lock"), "Unlock trip sheet") : null;
  if (unlockButton) unlockButton.addEventListener("click", () => confirmSheet("Unlock the complete trip sheet?", `Only for a TLC or police check. For ${UNLOCK_MINUTES} minutes, ${firstName(leg.driver) || "the driver"}'s trip sheet also shows NYC LUX RIDE with its phone, email and website. Then it locks again by itself. He can still take a screenshot.`, async () => {
    let result;
    try {
      result = await api("sheet-unlock", { assignment: leg.assignment_id, on: true });
    } catch (err) {
      if (!LEG_STALE.includes(err.code)) throw err;
      return () => {
        toast(errorText(err), { warn: true });
        refresh();
      };
    }
    return () => {
      toast(`Trip sheet unlocked until ${time(result.sheet_unlocked_until)}`);
      refresh({ focus: `[data-focus="leg${leg.leg}-lock"]` });
    };
  }, `Unlock for ${UNLOCK_MINUTES} minutes`, false, legFocus(leg.leg)));
  const extendButton = isOwner() && until ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-extend": "", "data-focus": `leg${leg.leg}-extend` }, `${UNLOCK_MINUTES} more minutes`) : null;
  if (extendButton) extendButton.addEventListener("click", () => sheetCall(extendButton, true, "extend"));
  const lockButton = isOwner() && until ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-lock": "", "data-focus": `leg${leg.leg}-lock` }, "Lock now") : null;
  if (lockButton) lockButton.addEventListener("click", () => sheetCall(lockButton, false, "unlock"));
  const unlockedLine = until ? h("p", { class: "link-state link-state--warn", "data-unlocked": "" }, icon("alert"), h("span", {}, `Trip sheet unlocked until ${time(until)}. ${firstName(leg.driver) || "The driver"} sees the complete sheet within a minute.`), extendButton, lockButton) : null;
  if (leg.status === "completed") {
    box.append(...[h("p", { class: "link-state" }, icon("check"), h("span", {}, links ? "Ride completed. The driver link shows only the trip sheet for 48 hours, and the trip is saved in the driver's history." : "Ride completed. The trip is saved in the driver's history.")),
      unlockedLine, h("div", { class: "leg__foot" }, tripLink, unlockButton, resetLink())].filter(Boolean));
    return box;
  }
  const blocked = state === "driver-off" || state === "unclosed";
  const fresh = Object.hasOwn(leg, "link_live");
  const old = legOld(leg);
  const relink = state === "unclosed" && fresh && leg.driver_active !== false && !old;
  const spare = !blocked && !old && leg.link_live === true && !leg.link_opened_at && !leg.link_locked;
  const next = STEPS[STEPS.indexOf(leg.status) + 1];
  const linkButton = links && !old && (!blocked || relink) && h("button", { class: hasLink(leg) || relink ? "btn btn--ghost" : "btn", type: "button", "data-link": "", "data-focus": `leg${leg.leg}-link` }, icon("link"), hasLink(leg) ? "New driver link" : "Make driver link");
  if (linkButton) linkButton.addEventListener("click", () => run(linkButton, async (settle) => {
    const result = await api("link", { assignment: leg.assignment_id });
    await settle();
    linkSheet(result, { returnTo: linkTarget, onWww: onWww(leg.assignment_id), app: Boolean((trackerOf(leg) || {}).set) });
    refresh({ quiet: true });
  }));
  const codeButton = links && spare ? h("button", { class: "btn btn--ghost", type: "button", "data-code": "", "data-focus": `leg${leg.leg}-code` }, icon("lock"), "Send code again") : null;
  if (codeButton) codeButton.addEventListener("click", () => run(codeButton, async (settle) => {
    const result = await api("link-code", { assignment: leg.assignment_id }).catch((err) => {
      throw err.status === 0 || err.status >= 500 ? Object.assign(new Error("code-again"), { code: "code-again" }) : err;
    });
    await settle();
    linkSheet(result, { returnTo: () => document.querySelector(`.leg[data-leg="${leg.leg}"] [data-code]`) || linkTarget() });
    refresh({ quiet: true });
  }));
  const detailsButton = MESSAGE_STEPS.includes(state) ? h("button", { class: "btn btn--ghost", type: "button", "data-details": "", "data-focus": `leg${leg.leg}-details` }, icon("chat"), "Send driver details") : null;
  if (detailsButton) detailsButton.addEventListener("click", () => run(detailsButton, async (settle) => {
    const result = await api("details", { assignment: leg.assignment_id });
    await settle();
    detailsSheet(result, b, leg, refresh);
  }));
  const nextButton = !blocked && next && next !== "completed" ? h("button", { class: hasLink(leg) || !links ? "btn" : "btn btn--ghost", type: "button", "data-focus": `leg${leg.leg}-next` }, `Mark ${STATUS[next].toLowerCase()}`) : null;
  const markNext = (quiet) => run(nextButton, async (settle) => {
    const result = await api("status", { assignment: leg.assignment_id, status: next, ...(quiet && { quiet }) });
    await settle();
    toast(result.unchanged ? `Already ${(STATUS[result.status] || "").toLowerCase()}` : [`Marked ${STATUS[next].toLowerCase()}`, quiet ? "Rider not notified" : noticeToast(result, next)].filter(Boolean).join(". "));
    await refresh({ focus: `[data-focus="leg${leg.leg}-next"]` });
  });
  if (nextButton) nextButton.addEventListener("click", () => {
    const out = next === "arrived" && carOut(leg);
    if (!out) return markNext(false);
    const pick = (text, look, quiet) => h("button", { class: look, type: "button", "data-mark": quiet ? "quiet" : "tell", onclick: () => {
      s.close();
      markNext(quiet);
    } }, text);
    const s = sheet(`The car is ${gapText(out)}`, [h("p", {}, `Mark On location and tell the rider ${firstName(leg.driver) || "the driver"} is there?`),
      h("div", { class: "btn-row" }, pick("Mark it and tell the rider", "btn", false), pick("Mark it, do not tell the rider", "btn btn--ghost", true), h("button", { class: "btn btn--quiet", type: "button", "data-autofocus": true, onclick: () => s.close() }, "Not now"))]);
  });
  const finish = state === "driver-off" ? null : h("button", { class: next === "completed" || state === "unclosed" ? "btn" : "btn btn--quiet", type: "button", "data-focus": `leg${leg.leg}-finish`, onclick: () => confirmSheet("Complete this ride?", links && state !== "unclosed" ? "The driver's steps close right away, and the link shows only the trip sheet for 48 hours. The trip stays in the history." : "The trip stays in the history.", async () => {
    try {
      await api("status", { assignment: leg.assignment_id, status: "completed" });
    } catch (err) {
      return changed(err);
    }
    return () => {
      toast("Ride completed");
      refresh();
    };
  }, "Ride completed", false, legFocus(leg.leg)) }, "Complete ride");
  const stateNote = {
    "driver-off": links ? "This driver is turned off and cannot open a link. Change the driver." : "This driver is turned off. Change the driver.",
    unclosed: links ? (relink ? "The driver link has ended. Make a new link if the ride is still on, or complete the ride to close it." : "The driver link has ended. Complete the ride to close it.") : "This ride was not marked completed. Complete it to close it.",
  }[state] || (links && leg.link_locked ? "The link is locked after 5 wrong codes. Make a new link and send it." : links && leg.link_issued_at && !hasLink(leg) ? "The driver link has ended. Make a new link and send it." : "");
  const codeEnds = spare && leg.code_ends_at ? Date.parse(leg.code_ends_at) : 0;
  const codeNote = !codeEnds ? ""
    : codeEnds <= Date.now() ? `The code ran out ${when(leg.code_ends_at)}. Press Send code again to send a new code for the same link.`
      : codeEnds === Date.parse(leg.access_ends_at) ? `The link and code work until Ride Completed, or ${when(leg.access_ends_at)} at the latest. If the driver has no code, press Send code again.`
        : `The code works until ${when(leg.code_ends_at)}. The link works until Ride Completed, or ${when(leg.access_ends_at)} at the latest. If the driver has no code, press Send code again.`;
  const linkNote = leg.link_issued_at && codeNote
    ? `Link made ${when(leg.link_issued_at)}. ${codeNote}`
    : leg.link_issued_at
      ? `Link made ${when(leg.link_issued_at)}${leg.link_opened_at ? `, opened ${when(leg.link_opened_at)}` : ""}. It works until Ride Completed, or ${when(leg.access_ends_at)} at the latest, then shows only the trip sheet for 48 hours. A new link stops the old one.`
      : "Make a link, then send it to the driver on WhatsApp. It works for this ride only.";
  const warning = blocked ? "" : alertFor(leg);
  const changePick = picker(b, leg, drivers, leg.driver_id, assign, old || (state === "unclosed" && !fresh) ? null : assignLink);
  const changeBox = revealBox(h("div", { class: "change" }, changePick, pickerHint(changePick, b, leg, drivers)));
  const changeToggle = h("button", { class: "link small", type: "button", "aria-expanded": "false", "data-change-driver": "" }, "Change driver");
  changeToggle.addEventListener("click", () => {
    const opening = changeBox.hidden || !changeBox.classList.contains("is-open");
    reveal(changeBox, opening);
    changeToggle.setAttribute("aria-expanded", String(opening));
    if (opening) changeBox.querySelector("select, a")?.focus({ preventScroll: true });
  });
  box.append(...[
    warning ? h("p", { class: "leg__alert" }, icon("alert"), h("span", {}, warning), leg.owner_ride === "given" && isOwner() ? selfButton("btn btn--sm") : contact ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${contact}` }, icon("phone"), `Call ${firstName(leg.driver)}`) : null) : null,
    leg.unmapped ? h("p", { class: "link-state link-state--warn", "data-unmapped": "" }, icon("alert"), h("span", {}, UNMAPPED)) : null,
    noticeNote(leg, refresh, Boolean(b.rider_email)),
    linkButton || detailsButton || nextButton || finish ? h("div", { class: "leg__actions" }, h("div", { class: "btn-row" }, linkButton, codeButton, detailsButton, nextButton, finish)) : null,
    stateNote
      ? h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, stateNote))
      : links
        ? h("p", { class: "link-state" }, icon(leg.link_issued_at ? "link" : "whatsapp", leg.link_issued_at ? "" : "icon--fill"), h("span", {}, linkNote))
        : h("p", { class: "small muted" }, "Mark each step here as the driver reports it."),
    !stateNote && links && leg.status === "assigned" && leg.link_issued_at && farLink(Date.parse(leg.link_issued_at), leg.access_ends_at) ? farNote(leg.driver) : null,
    MESSAGE_STEPS.includes(leg.status) ? detailsNote(b, leg, refresh) : null,
    unlockedLine,
    error,
    leg.owner_ride ? h("p", { class: "link-state", "data-self": "" }, icon("chauffeur"), h("span", {}, leg.owner_ride === "drives" ? "The owner drives this ride. It gives no alerts." : isOwner() ? "This ride is on your name. Tap I drive this ride to take it." : "This ride is on the owner's name. He has not taken it yet.")) : null,
    h("div", { class: "leg__foot" }, tripLink, unlockButton, changeToggle, leg.owner_ride === "drives" || (leg.owner_ride === "given" && warning) ? null : selfButton(), takeOff(), leg.status !== "assigned" ? resetLink() : null),
    changeBox].filter(Boolean));
  return box;
}

function eventRow(e, roundTrip, legOf) {
  const describe = EVENT_TEXT[e.kind];
  const leg = (e.detail && e.detail.leg) || legOf[e.assignment_id];
  const prefix = roundTrip && leg === 2 ? "Return: " : "";
  const by = e.actor_role === "system" ? e.actor : e.actor ? `${e.actor}, ${e.actor_role}` : e.actor_role;
  const missed = e.kind === "step_far" || (e.kind === "rider_notice" && ["held", "failed", "unsure"].includes(e.detail.state));
  const tone = missed || e.kind === "code_failed" || e.kind === "refunded" || e.kind === "cancelled" || e.kind === "sheet_unlocked" || (e.kind === "tracker_free" && e.detail.on) ? " event--warn" : e.kind === "status" && e.status === "completed" ? " event--done" : ["status", "reset", "details_sent", "updated", "rider_notice"].includes(e.kind) ? " event--status" : "";
  const lines = e.kind === "updated" && e.detail && e.detail.fields ? changeLines(e.detail.fields) : [];
  return h("li", { class: `event${tone}` },
    h("span", { class: "event__dot", "aria-hidden": "true" }),
    h("div", {}, h("b", {}, `${prefix}${describe ? describe(e) : "Change saved"}${lines.length && e.detail.record ? ":" : ""}`),
      lines.length ? h("ul", { class: "event__lines" }, lines.map((line) => h("li", {}, line))) : null,
      h("small", {}, h("time", { datetime: e.at }, when(e.at)), by ? `, ${by}` : "")));
}

function paymentCard(m, b, refresh) {
  if (!m) return null;
  const fee = m.service_fee === true || (m.service_fee === null && Math.abs(m.tax_cents - Math.round((m.fare_cents * 12) / 100)) <= 2);
  const lines = [["Fare", m.fare_cents], [fee ? "Service fee" : "Tax and fees", m.tax_cents], ["Tolls", m.tolls_cents], ["Stops", m.stops_cents], ["Meet and greet", m.meet_cents], ["Child seats", m.seats_cents], ["Pets", m.dogs_cents], ["Gratuity", m.tip_cents]].filter(([, cents]) => cents);
  return h("section", { class: "card", "aria-labelledby": "h-pay" },
    h("div", { class: "card__head" }, h("h2", { id: "h-pay" }, "Payment"), h("span", { class: "owner-only" }, icon("lock"), "Owner only")),
    b && b.source === "manual" ? h("div", { class: "card__pad" }, h("p", { class: "muted", "data-manual-pay": "" }, ["Manual booking.", PAY_LINE[b.pay_method] || ""].filter(Boolean).join(" "))) : h("div", { class: "card__pad money" },
      lines.map(([label, cents]) => h("div", {}, h("span", {}, label), h("span", { class: "num" }, money(cents)))),
      m.discount_code ? h("div", { class: "discount" }, h("span", {}, `Code ${m.discount_code}, ${money(m.discount_cents)} off`)) : null,
      h("div", { class: "total" }, h("span", {}, "Total paid"), h("span", { class: "num" }, money(m.total_cents))),
      m.refunded_cents ? h("div", { class: "refund" }, h("span", {}, "Refunded"), h("span", { class: "num" }, `-${money(m.refunded_cents)}`)) : null,
      rideSplit(m, b)),
    b ? priceBlock(b, refresh) : null,
    b && b.state === "confirmed" ? cancelBlock(b, refresh) : null);
}

function rideSplit(m, b) {
  if (!b || b.source === "manual" || !b.return_at || !Number.isInteger(m.return_fare_cents)) return null;
  const back = m.return_fare_cents + (m.return_fee_cents || 0) + (m.return_tolls_cents || 0);
  const out = (m.fare_cents || 0) + (m.tax_cents || 0) + (m.tolls_cents || 0) - back;
  const tip = m.tip_cents > 0 && Number.isInteger(m.return_tip_cents) ? h("p", { class: "small muted", "data-tip-split": "" }, `Tip ${money(m.tip_cents)}: ride out ${money(m.tip_cents - m.return_tip_cents)}, return ride ${money(m.return_tip_cents)}`) : null;
  return [h("div", { "data-split": "out" }, h("span", {}, "Ride out"), h("span", { class: "num" }, money(out))), h("div", { "data-split": "back" }, h("span", {}, "Return ride"), h("span", { class: "num" }, money(back))), tip];
}

function cancelBlock(b, refresh) {
  const manual = b.source === "manual";
  const open = b.legs.filter((leg) => leg.status !== "completed");
  if (open.length < b.legs.length) return open.length && open.every((leg) => leg.leg === 2) ? h("div", { class: "card__pad" }, h("p", { class: "small muted", "data-cancel-done": "" }, `The ride out is done, so the booking cannot be cancelled. To cancel the return, tap Edit ride, then Remove the return ride.${manual ? "" : " Refund the rider in Stripe as the cancel rules say."}`)) : null;
  const button = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-cancel-booking": "" }, manual ? "Cancel booking" : "Cancel booking, keep fee");
  button.addEventListener("click", () => confirmSheet("Cancel this booking?", manual ? "The rides are cancelled, driver links stop and the calendar says CANCELLED. Nothing is refunded here. Refund a card payment in Stripe. For other money, give it back and tap Refunded another way."
    : "The rides are cancelled, driver links stop and the calendar says CANCELLED. Nothing is refunded here. Refund the rider in Stripe as the cancel rules say.", async () => {
    const out = await api("booking-cancel", { id: b.id });
    return () => {
      toast(out.calendar === "done" ? "Booking cancelled" : "Booking cancelled. The calendar did not change.", { warn: out.calendar !== "done" });
      refresh({ focus: ".hero__when" });
    };
  }, "Cancel booking", true, () => document.querySelector(".hero__when")));
  return h("div", { class: "card__pad" }, h("div", { class: "btn-row" }, button));
}

const canEdit = () => Boolean(session.me && session.me.edits);
const pricesShown = () => Boolean(session.me && session.me.prices && isOwner());
const clock24 = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const wallDay = (value) => (value ? dayKey(value) : "");
const wallTime = (value) => (value ? clock24.format(at(value)).replace(/^24:/, "00:") : "");
const allDone = (b) => b.legs.length > 0 && b.legs.every((leg) => leg.status === "completed");
const CARS = [["suv", "Business SUV"], ["premium", "Business Premium SUV"], ["vip", "VIP First Class SUV"], ["first", "First Class"], ["sedan", "Executive Sedan"], ["electric", "Electric Class"], ["sprinter", "Luxury Sprinter"]];
const SPRINTERS = [["sprinter-executive", "Executive Luxury Sprinter"], ["sprinter-luxury-jet", "Jet Sprinter"], ["sprinter-limo-10", "Limo Sprinter, 10 passengers"], ["sprinter-presidential", "Presidential Sprinter"], ["sprinter-limo", "Limo Sprinter, 14 passengers"], ["sprinter-white-limo", "White Limo Sprinter"]];
const SUVS = [["suv-suburban", "Chevrolet Suburban"], ["suv-denali", "GMC Denali"], ["suv-navigator", "Lincoln Navigator"]];
const BAG_SIZES = [["large", "Large bags"], ["medium", "Medium bags"], ["small", "Small bags"]];
const SEAT_KINDS = [["infant", "Infant seats"], ["toddler", "Child seats"], ["booster", "Booster seats"]];
const DOG_SIZES = [["small", "Small dogs"], ["large", "Large dogs"]];
const CAR_LIST = [
  ["Cadillac", ["Escalade ESV", "Escalade", "Lyriq"]], ["Chevrolet", ["Suburban", "Tahoe"]], ["GMC", ["Yukon XL Denali", "Yukon Denali", "Yukon XL", "Yukon"]], ["Lincoln", ["Navigator", "Navigator L"]],
  ["Mercedes-Benz", ["S-Class", "E-Class", "EQS", "EQE", "Executive Luxury Sprinter", "Jet Sprinter", "Limo Sprinter", "Presidential Sprinter", "Sprinter"]],
  ["BMW", ["7 Series", "5 Series", "i7", "i5"]], ["Audi", ["A8", "A6"]], ["Tesla", ["Model S"]], ["Lucid", ["Air"]],
];
const CAR_COLORS = ["Black", "White", "Silver", "Gray", "Dark gray", "Blue", "Red", "Brown"];
const CAR_FIRST_YEAR = 1990;
const carKey = (make, model) => `${make || ""} ${model || ""}`.toLowerCase().replace(/\s+/g, " ").trim();
const CAR_KNOWN = new Map(CAR_LIST.flatMap(([make, models]) => models.map((model) => [carKey(make, model), [make, model]])));
const BIG_SUVS = ["chevrolet suburban", "gmc yukon xl denali", "gmc yukon denali", "gmc yukon xl", "lincoln navigator", "lincoln navigator l"];
const ESCALADES = ["cadillac escalade esv", "cadillac escalade"];
const ANY_ESCALADE = /^cadillac .*\bescalade/;
const TOP_SEDANS = ["mercedes-benz s-class", "bmw 7 series", "audi a8"];
const CAR_FIT = {
  suv: { is: "a Chevrolet Suburban or similar, a GMC Denali or a Lincoln Navigator", fits: BIG_SUVS, also: ESCALADES },
  premium: { is: "a Cadillac Escalade ESV or any other Escalade", fits: ESCALADES, also: [] },
  vip: { is: "a 2026 or 2027 Cadillac Escalade ESV", fits: ["cadillac escalade esv"], also: [], years: [2026, 2027] },
  first: { is: "a Mercedes-Benz S-Class or a BMW 7 Series", fits: ["mercedes-benz s-class", "bmw 7 series"], also: [] },
  sedan: { is: "a Mercedes-Benz E-Class or similar", fits: ["mercedes-benz e-class", "bmw 5 series", "audi a6"], also: [...TOP_SEDANS, ...BIG_SUVS, ...ESCALADES] },
  electric: { is: "a Cadillac Lyriq or similar", fits: ["cadillac lyriq", "mercedes-benz eqe", "mercedes-benz eqs", "bmw i5", "bmw i7", "tesla model s", "lucid air"], also: [] },
};
const VANS = { "sprinter-executive": "executive luxury sprinter", "sprinter-luxury-jet": "jet sprinter", "sprinter-limo-10": "limo sprinter", "sprinter-limo": "limo sprinter", "sprinter-white-limo": "limo sprinter", "sprinter-presidential": "presidential sprinter" };
const PICKED = { "suv-denali": [/denali/, "GMC Denali"], "suv-navigator": [/navigator/, "Lincoln Navigator"] };
const FIRST_LATE_MS = 2 * 3600000;
const CANADA_TEXT = /,\s*(?:on|ontario|qc|qu[eé]bec)(?:,?\s+[a-z]\d[a-z] ?\d[a-z]\d)?(?:,\s*(?:canada|ca))?$|,\s*canada$/i;
const CANADA_CLASSES = ["first", "electric", "sprinter"];
const CANADA_TOLD = "The rider was told that a similar vehicle may come on this Canada trip.";
const FIT_GROUPS = [["fits", (name) => `Fits ${name}`], ["also", () => "Also fine"], ["no", () => "Another class"], ["none", () => "No car saved"]];
const className = (cls) => (CARS.find(([key]) => key === cls) || [])[1] || "";

const changedSince = (b, key) => (b.events || []).some((e) => e.kind === "updated" && e.detail && e.detail.fields && Object.hasOwn(e.detail.fields, key));
const toldOnline = (b) => b.source !== "manual" && !changedSince(b, "car_class");
const lateFirst = (b, leg) => b.car_class === "first" && leg.leg === 1 && toldOnline(b) && !changedSince(b, "pickup_at") && Date.parse(b.pickup_at) - Date.parse(b.booked_at) < FIRST_LATE_MS;
const canadaTold = (b) => CANADA_CLASSES.includes(b.car_class) && b.service !== "hourly" && !b.return_at && toldOnline(b) && [b.from_text, b.stop1_text, b.stop2_text, b.to_text].some((text) => CANADA_TEXT.test(String(text || "").trim()));

function vanFit(d, b, key) {
  const van = (SPRINTERS.find(([id]) => id === b.vehicle) || [])[1] || b.vehicle_name || className("sprinter");
  const booked = `The rider booked the ${van}.`;
  const other = canadaTold(b) ? `${booked} ${CANADA_TOLD}` : booked;
  if ([...BIG_SUVS, ...ESCALADES].includes(key) && toldOnline(b) && !canadaTold(b)) return ["also", "The rider was told that SUVs come when no Sprinter is free."];
  if (!key.includes("sprinter")) return ["no", other];
  const kind = VANS[b.vehicle];
  if (!kind) return ["fits", booked];
  if (key === "mercedes-benz sprinter") return ["also", `${booked} Check that this is the van.`];
  return key.endsWith(` ${kind}`) && (b.vehicle !== "sprinter-white-limo" || /^white/i.test(d.car_color || "")) ? ["fits", booked] : ["no", other];
}

function carFit(d, b, leg) {
  const name = className(b.car_class);
  if (!name) return ["", ""];
  if (!d.car_line) return ["none", ""];
  const saved = carKey(d.car_make, d.car_model);
  const key = ANY_ESCALADE.test(saved) && !ESCALADES.includes(saved) ? "cadillac escalade" : saved;
  if (b.car_class === "sprinter") return vanFit(d, b, key);
  const rule = CAR_FIT[b.car_class];
  const picked = b.service === "hourly" && PICKED[b.vehicle];
  if (picked && rule.fits.includes(key)) return picked[0].test(key) ? ["fits", `Fits. The rider picked the ${picked[1]}.`] : ["also", `The rider picked the ${picked[1]}.`];
  if (rule.fits.includes(key) && (!rule.years || rule.years.includes(d.car_year))) return ["fits", `Fits ${name}.`];
  if (rule.also.includes(key)) return ["also", `A step up from ${name}.`];
  if (ESCALADES.includes(key) && lateFirst(b, leg)) return ["also", "The rider was told that an Escalade comes when no S-Class or BMW 7 Series is free."];
  return ["no", `${name} is ${rule.is}.${canadaTold(b) ? ` ${CANADA_TOLD}` : ""}`];
}

const aCar = (d) => {
  const line = d.car_color ? d.car_line[0].toLowerCase() + d.car_line.slice(1) : d.car_line;
  return `${/^[aeiou]/.test(line) ? "an" : "a"} ${line}`;
};
const carShort = (d) => (d.car_line ? `${d.car_year} ${d.car_model}` : "");
const carPlate = (d) => [d.car_line, d.plate ? `${d.car_line ? "plate" : "Plate"} ${d.plate}` : ""].filter(Boolean).join(", ");
const classLine = (b) => (b.car_class === "sprinter" ? `The rider booked the ${(SPRINTERS.find(([id]) => id === b.vehicle) || [])[1] || b.vehicle_name || "Luxury Sprinter"}.` : CAR_FIT[b.car_class] ? `${className(b.car_class)} is ${CAR_FIT[b.car_class].is}.` : "");
const byCar = (b, list) => Boolean(classLine(b)) && list.some((d) => d.car_line);
const carEdit = (id, back, leg) => `#/driver/${id}/edit?back=${back}&at=car${leg ? `&pick=${leg}` : ""}`;

function carMail(d, b, leg) {
  const starts = Date.parse(leg.starts_at);
  if (!b.rider_email || !riderMail() || starts <= Date.now() - 3600000) return "";
  const last = (b.events || []).filter((e) => e.kind === "details_sent" && e.detail && e.detail.to === "rider" && e.detail.leg === leg.leg).at(-1);
  if (last && last.driver === d.name) return "";
  return last || starts <= Date.now() + 2 * 3600000 ? "The rider gets this car by email now." : "The rider gets this car by email.";
}

const EDIT_LABELS = {
  pickup_at: "Pickup time", return_at: "Return time", from_text: "Pickup", stop1_text: "Stop 1", stop2_text: "Stop 2", to_text: "Drop-off", return_from_text: "Return pickup", return_to_text: "Return drop-off", flight: "Flight",
  return_flight: "Return flight", hours: "Hours", vehicle_name: "Car", passengers: "Passengers", bags: "Bags", child_seats: "Child seats", dogs: "Pets",
  meet_greet: "Meet and greet", sign_name: "Name on the sign", passenger_name: "Passenger name", passenger_phone: "Passenger mobile", rider_name: "Rider name",
  rider_phone: "Rider mobile", rider_email: "Rider email", contact_by: "Contact by", notes: "Notes",
};
const SHOWN_FIELDS = Object.keys(EDIT_LABELS);
const AIRPORT_ZONES = ["jfk", "lga", "ewr", "teb", "hpn", "airport-other"];

function countsOf(text, kinds) {
  const out = Object.fromEntries(kinds.map(([k]) => [k, 0]));
  if (!text) return out;
  for (const part of String(text).split(/, | and /)) {
    const m = new RegExp(`^([1-9]\\d*) (${kinds.map(([k]) => k).join("|")})(?: (?:bags?|seats?|dogs?))?(?: \\d+)?$`).exec(part.trim());
    if (!m) return null;
    out[m[2]] += Number(m[1]);
  }
  return out;
}

const nightTime = (value) => Number(formats.hour.format(at(value))) < 6;
const farApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) >= 12 * 3600000;

function fieldText(key, value, other) {
  if (value === null || value === undefined || value === "") return key === "return_at" ? "No return" : key === "to_text" ? "As directed" : key === "return_from_text" || key === "return_to_text" ? "Same route back" : "None";
  if (key === "pickup_at" || key === "return_at") return other && dayKey(other) === dayKey(value) && !nightTime(value) && !nightTime(other) && !farApart(value, other) ? time(value) : when(value);
  if (key === "meet_greet") return value ? "Yes" : "No";
  if (key === "contact_by") return CONTACT[value] || String(value);
  if (key === "passenger_phone" || key === "rider_phone") return phoneText(value);
  return place(String(value));
}

function changeLines(fields) {
  return SHOWN_FIELDS.filter((key) => fields && Object.hasOwn(fields, key)).map((key) => {
    const [was, now] = fields[key];
    const moved = (key === "pickup_at" || key === "return_at") && was && now && dayKey(was) !== dayKey(now);
    const ride = key === "return_at" && !(was && now);
    const label = moved ? `${EDIT_LABELS[key].replace(/ time$/, "")} day and time` : ride ? "Return ride" : EDIT_LABELS[key];
    return `${label} ${ride && !was ? "None" : fieldText(key, was, now)} to ${ride && !now ? "None" : fieldText(key, now, was)}`;
  });
}

async function places(data) {
  try {
    const res = await fetch("/api/places", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(API_MS), body: JSON.stringify(data) });
    return res.ok ? await res.json() : { kind: res.status === 429 ? "busy" : "error" };
  } catch {
    return { kind: "error" };
  }
}

const PLACES_DOWN = { busy: "Too many address searches. Wait a minute and try again.", error: "Address search is not answering. Try again in a minute." };

function placeField({ id, label, value, optional = false, onChange }) {
  const original = value || "";
  const input = h("input", { class: "input", id, value: original, autocomplete: "off", spellcheck: "false", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": `${id}-list`, "aria-describedby": `${id}-hint`, placeholder: "Type an address or place" });
  const list = h("ul", { class: "places", id: `${id}-list`, role: "listbox", "aria-label": `${label} matches`, hidden: true });
  const hint = h("span", { class: "field__hint", id: `${id}-hint`, "aria-live": "polite" }, optional ? "Optional. Type an address or place" : "Type an address or place");
  let token = crypto.randomUUID();
  let picked = null;
  let items = [];
  let active = -1;
  let timer = 0;
  let seq = 0;
  const close = () => {
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };
  const labelOf = (item) => `${item.main}${item.secondary ? `, ${item.secondary}` : ""}`.replace(/, USA$/, "");
  const mark = (n) => {
    active = n;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === n)));
    if (n >= 0) input.setAttribute("aria-activedescendant", `${id}-opt-${n}`);
  };
  const choose = async (item) => {
    const text = labelOf(item);
    input.value = text;
    close();
    hint.textContent = "Checking the address";
    const out = await places({ action: "pick", id: item.id, label: text, session: token, proof: item.proof });
    token = crypto.randomUUID();
    if (out.kind === "ok" && out.ticket) {
      const named = out.label || text;
      if (input.value === text) input.value = named;
      picked = { text: named, ticket: out.ticket };
      hint.textContent = out.area || "Picked";
      input.removeAttribute("aria-invalid");
    } else {
      picked = null;
      hint.textContent = PLACES_DOWN[out.kind] || "Pick the address from the list.";
    }
    if (onChange) onChange();
  };
  const search = async () => {
    const text = input.value.trim();
    if (text.length < 3) return close();
    const mine = ++seq;
    const out = await places({ action: "suggest", input: text, session: token });
    if (mine !== seq || document.activeElement !== input) return;
    items = Array.isArray(out.items) ? out.items.slice(0, 6) : [];
    if (!items.length) {
      close();
      const typed = out.typed && typeof out.typed === "object" ? out.typed : {};
      hint.textContent = AIRPORT_ZONES.includes(typed.zone) && typed.area ? typed.area : PLACES_DOWN[out.kind] || "No match. Keep typing.";
      return;
    }
    list.replaceChildren(...items.map((item, i) => h("li", { class: "places__item", id: `${id}-opt-${i}`, role: "option", "aria-selected": "false", onmousedown: (event) => event.preventDefault(), onclick: () => choose(item) },
      h("b", {}, item.main), item.secondary ? h("span", {}, item.secondary.replace(/, USA$/, "")) : null)));
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    mark(-1);
  };
  input.addEventListener("input", () => {
    picked = null;
    hint.textContent = optional ? "Optional. Type an address or place" : "Type an address or place";
    clearTimeout(timer);
    timer = setTimeout(search, 250);
    if (onChange) onChange();
  });
  input.addEventListener("keydown", (event) => {
    if (list.hidden) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      mark((active + (event.key === "ArrowDown" ? 1 : items.length - 1) + (active < 0 && event.key === "ArrowUp" ? 1 : 0)) % items.length);
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      choose(items[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  input.addEventListener("blur", () => setTimeout(close, 150));
  const el = h("div", { class: "field wide place-field", "data-field": id }, h("label", { class: "field__label", for: id }, label), h("div", { class: "places-wrap" }, input, list), hint);
  return {
    el, input,
    restore: (kept) => {
      input.value = kept && typeof kept.text === "string" ? kept.text : "";
      picked = kept && typeof kept.ticket === "string" ? { text: kept.text, ticket: kept.ticket } : null;
    },
    changed: () => input.value.trim() !== original.trim(),
    value: () => {
      const text = input.value.trim();
      if (!text) return null;
      return picked && picked.text === text ? picked : { text };
    },
    invalid: () => {
      input.setAttribute("aria-invalid", "true");
      hint.textContent = "Pick the address from the list.";
      input.focus();
    },
  };
}

function numberInput(id, value, min, max) {
  return h("input", { class: "input num", id, type: "number", inputmode: "numeric", min: String(min), max: String(max), step: "1", value: value === null || value === undefined ? "" : String(value) });
}

function editField(label, input, { hint = "", wide = false } = {}) {
  const hintEl = hint ? h("span", { class: "field__hint", id: `${input.id}-hint` }, hint) : null;
  if (hintEl) input.setAttribute("aria-describedby", hintEl.id);
  return h("div", { class: `field${wide ? " wide" : ""}`, "data-field": input.id }, h("label", { class: "field__label", for: input.id }, label), input, hintEl);
}

const editCard = (title, ...kids) => h("section", { class: "card edit-card", "aria-label": title }, h("div", { class: "card__head" }, h("h2", {}, title)), h("div", { class: "card__pad form-grid" }, kids));
const selectOf = (id, options, value) => h("select", { class: "select", id }, options.map(([key, name]) => h("option", { value: key, selected: key === value }, name)));
const countsGroup = (prefix, kinds, counts, max) => h("div", { class: "counts wide" }, kinds.map(([key, name]) => editField(name, numberInput(`${prefix}-${key}`, counts ? counts[key] : 0, 0, max))));
const readCounts = (root, prefix, kinds) => Object.fromEntries(kinds.map(([key]) => [key, Number(root.querySelector(`#${prefix}-${key}`).value || 0)]));
const countFields = (lead) => Object.fromEntries([["bags", "b", BAG_SIZES], ["seats", "s", SEAT_KINDS], ["dogs", "d", DOG_SIZES]].flatMap(([name, prefix, kinds]) => kinds.map(([key]) => [`${name}_${key}`, `${lead}${prefix}-${key}`])));
const refusedText = (err, input) => (err.code === "edit-bad" && input && input.type === "number" ? `${input.labels[0].textContent} must be a whole number from ${input.min} to ${input.max}.` : errorText(err));
const sameCounts = (a, b) => Boolean(a && b) && Object.keys(a).every((k) => Number(a[k]) === Number(b[k]));
const DRAFTS_KEY = "nlr-edit-drafts";
const TELL_KEY = "nlr-tell";

function keptRead(key) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key) || "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}

function keptWrite(key, all) {
  try {
    if (Object.keys(all).length) sessionStorage.setItem(key, JSON.stringify(all));
    else sessionStorage.removeItem(key);
  } catch {}
}

function draftWrite(id, v, fields) {
  const all = keptRead(DRAFTS_KEY);
  if (fields && Object.keys(fields).length) all[id] = { v, fields };
  else delete all[id];
  keptWrite(DRAFTS_KEY, all);
  leaveGuard(Object.keys(all).length > 0, "edit");
}

function draftOf(b) {
  const kept = keptRead(DRAFTS_KEY)[b.id];
  if (!kept) return null;
  if (kept.v === (b.edit_version || 0) && kept.fields && typeof kept.fields === "object") return kept.fields;
  draftWrite(b.id, 0, null);
  return null;
}

function tellKeep(id, drivers, times = [], starts = {}) {
  const all = keptRead(TELL_KEY);
  const now = (e) => Object.entries(e.starts || {}).every(([n, value]) => !starts[n] || Date.parse(starts[n]) === Date.parse(value));
  const old = (all[id] && Array.isArray(all[id].drivers) ? all[id].drivers : []).filter(now);
  const news = drivers.map((x) => {
    const timed = x.off ? [] : legsOf(x).filter((n) => times.includes(n));
    return { ...x, times: timed, starts: Object.fromEntries(timed.filter((n) => starts[n]).map((n) => [n, starts[n]])) };
  });
  const covers = (a, b) => legsOf(b).every((n) => legsOf(a).includes(n));
  const kept = old.filter((e) => !news.some((x) => x.driver === e.driver && Boolean(x.off) === Boolean(e.off) && covers(x, e) && (e.times || []).every((n) => x.times.includes(n))));
  const fresh = news.filter((x) => x.off || !kept.some((e) => e.driver === x.driver && !e.off && covers(e, x) && !x.times.length));
  const list = [...kept, ...fresh];
  if (list.length) all[id] = { drivers: list };
  else delete all[id];
  keptWrite(TELL_KEY, all);
  return list;
}

function tellDrop(id) {
  const all = keptRead(TELL_KEY);
  delete all[id];
  keptWrite(TELL_KEY, all);
}

function tellUsed(id, x) {
  const all = keptRead(TELL_KEY);
  if (!all[id] || !Array.isArray(all[id].drivers)) return;
  all[id].drivers = all[id].drivers.filter((y) => y.driver !== x.driver || y.message !== x.message);
  if (!all[id].drivers.length) delete all[id];
  keptWrite(TELL_KEY, all);
}

function tellLeft(b) {
  const kept = keptRead(TELL_KEY)[b.id];
  if (!kept) return [];
  if (b.state === "confirmed" && Array.isArray(kept.drivers)) return kept.drivers;
  tellDrop(b.id);
  return [];
}

async function editView(ctx, { id }) {
  const main = ctx.view;
  const b = await api("booking", { id });
  if (ctx.mine !== renderToken) return;
  const hourly = b.service === "hourly";
  const done = allDone(b);
  const live = b.legs.filter((leg) => LIVE.includes(leg.status) && leg.driver);
  const title = done ? "Fix the record" : "Edit ride";
  const back = `#/booking/${b.id}`;
  if (b.state !== "confirmed" || !canEdit()) {
    if (b.state !== "confirmed") draftWrite(b.id, 0, null);
    fill(main, h("a", { class: "back", href: back }, icon("chevron"), `Trip ${b.ref}`), empty("This ride cannot be changed", b.state !== "confirmed" ? `The booking was ${offWord(b).toLowerCase()}.` : "Ride changes are not on yet.", { glyph: "alert" }));
    await commit(ctx);
    return;
  }
  const date = h("input", { class: "input", id: "e-date", type: "date", value: wallDay(b.pickup_at), required: true });
  const clockIn = h("input", { class: "input", id: "e-time", type: "time", value: wallTime(b.pickup_at), required: true });
  const flight = h("input", { class: "input num", id: "e-flight", value: b.flight || "", autocomplete: "off", autocapitalize: "characters", maxlength: "12", placeholder: "DL 401" });
  const changed = () => sync();
  const from = placeField({ id: "e-from", label: hourly ? "Start" : "Pickup", value: b.from_text, onChange: changed });
  const stop1 = hourly ? null : placeField({ id: "e-stop1", label: "Stop 1", value: b.stop1_text, optional: true, onChange: changed });
  const stop2 = hourly ? null : placeField({ id: "e-stop2", label: "Stop 2", value: b.stop2_text, optional: true, onChange: changed });
  const to = placeField({ id: "e-to", label: "Drop-off", value: b.to_text, optional: hourly, onChange: changed });
  const terminalPick = (end, field, label) => {
    const info = b.terminals && b.terminals[end];
    if (!info || !field) return null;
    const saved = b[`${end}_text`] || "";
    const choices = info.terminal && !info.open.includes(info.terminal) ? [...info.open, info.terminal] : info.open;
    const select = h("select", { class: "select", id: `e-${end}-term` }, h("option", { value: "" }, "Not sure yet"), choices.map((t) => h("option", { value: t }, `Terminal ${t}`)));
    const el = editField(label, select);
    const pick = () => {
      field.input.value = withTerminal(field.input.value, select.value);
      changed();
    };
    select.addEventListener("input", pick);
    select.addEventListener("change", pick);
    const show = () => {
      el.hidden = terminalFree(field.input.value) !== terminalFree(saved);
      if (!el.hidden) select.value = terminalOf(field.input.value);
    };
    show();
    return { el, show };
  };
  const terminalPicks = [terminalPick("from", from, `${hourly ? "Start" : "Pickup"} terminal`), terminalPick("to", to, "Drop-off terminal")];
  const hadReturn = Boolean(b.return_at);
  let returning = hadReturn;
  const leg2 = b.legs.find((leg) => leg.leg === 2) || {};
  const backDate = h("input", { class: "input", id: "e-rdate", type: "date", value: wallDay(b.return_at) });
  const backTime = h("input", { class: "input", id: "e-rtime", type: "time", value: wallTime(b.return_at), "aria-describedby": "e-rtime-hint" });
  const backHint = h("span", { class: "field__hint", id: "e-rtime-hint", "aria-live": "polite" });
  const backFlight = h("input", { class: "input num", id: "e-rflight", value: b.return_flight || "", autocomplete: "off", autocapitalize: "characters", maxlength: "12", placeholder: "DL 402" });
  const shift = h("input", { type: "checkbox", id: "e-shift", checked: hadReturn && wallDay(b.return_at) === wallDay(b.pickup_at) });
  const shiftRow = h("label", { class: "check wide", hidden: true }, shift, "Move the return by the same days");
  const toggleReturn = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-return": "" }, hadReturn ? "Remove the return ride" : "Add a return ride");
  const returnNote = h("p", { class: "small muted wide", "data-return-note": "" });
  const ownRoute = Boolean(b.return_from_text);
  let sameRoute = false;
  const rfrom = hourly ? null : placeField({ id: "e-rfrom", label: "Return pickup", value: b.return_from_text || b.to_text, onChange: () => { sameRoute = false; changed(); } });
  const rto = hourly ? null : placeField({ id: "e-rto", label: "Return drop-off", value: b.return_to_text || b.from_text, onChange: () => { sameRoute = false; changed(); } });
  const sameBack = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-same-route": "" }, "Same route back");
  sameBack.addEventListener("click", () => {
    rfrom.restore({ text: (to.value() || {}).text || b.to_text });
    rto.restore({ text: (from.value() || {}).text || b.from_text });
    sameRoute = ownRoute;
    sync();
  });
  const returnFields = h("div", { class: "form-grid wide", hidden: !hadReturn }, editField("Return date", backDate), h("div", { class: "field", "data-field": "e-rtime" }, h("label", { class: "field__label", for: "e-rtime" }, "Return time"), backTime, backHint), editField("Return flight", backFlight, { hint: "Optional" }), shiftRow,
    rfrom ? rfrom.el : null, rto ? rto.el : null, rfrom ? h("div", { class: "btn-row wide" }, sameBack) : null);
  const cls = selectOf("e-class", CARS, b.car_class || "suv");
  const vehicle = h("select", { class: "select", id: "e-vehicle" });
  const vehicleField = editField("Vehicle", vehicle);
  const fillVehicles = () => {
    const listed = cls.value === "sprinter" ? SPRINTERS : hourly && cls.value === "suv" ? SUVS : [];
    const booked = listed.length && cls.value === (b.car_class || "suv") && !listed.some(([key]) => key === (b.vehicle || "")) ? [[b.vehicle || "", b.vehicle_name || "As booked"]] : [];
    const options = [...booked, ...listed];
    vehicle.replaceChildren(...options.map(([key, name]) => h("option", { value: key, selected: key === (b.vehicle || "") }, name)));
    vehicleField.hidden = !options.length;
  };
  fillVehicles();
  const hours = hourly ? numberInput("e-hours", b.hours, 1, 24) : null;
  const passengers = numberInput("e-pax", b.passengers || 1, 1, 60);
  const bags = countsOf(b.bags, BAG_SIZES);
  const seats = countsOf(b.child_seats, SEAT_KINDS);
  const dogs = countsOf(b.dogs, DOG_SIZES);
  const textNote = (text, words) => (text && !words ? h("p", { class: "small muted wide" }, `Saved as "${text}". New numbers here replace it.`) : null);
  const meet = h("input", { type: "checkbox", id: "e-meet", checked: Boolean(b.meet_greet) });
  const sign = h("input", { class: "input", id: "e-sign", value: b.sign_name || "", maxlength: "45", autocomplete: "off" });
  const notes = h("textarea", { class: "textarea", id: "e-notes", maxlength: "500" });
  notes.value = b.notes || "";
  const riderName = h("input", { class: "input", id: "e-rname", value: b.rider_name || "", maxlength: "80", autocomplete: "off" });
  const riderPhone = h("input", { class: "input num", id: "e-rphone", type: "tel", value: b.rider_phone ? phoneText(b.rider_phone) : "", autocomplete: "off" });
  const riderEmail = h("input", { class: "input", id: "e-remail", type: "email", value: b.rider_email || "", autocomplete: "off", spellcheck: "false" });
  const contact = selectOf("e-contact", [["", "Not set"], ...Object.entries(CONTACT)], b.contact_by || "");
  const paxName = h("input", { class: "input", id: "e-pname", value: b.passenger_name || "", maxlength: "80", autocomplete: "off" });
  const paxPhone = h("input", { class: "input num", id: "e-pphone", type: "tel", value: b.passenger_phone ? phoneText(b.passenger_phone) : "", autocomplete: "off" });
  const review = h("button", { class: "btn", type: "submit", disabled: true }, "Review changes");
  const error = h("p", { class: "error-text wide", role: "alert" });
  const version = b.edit_version || 0;
  const phoneSame = (input, saved) => digits(input.value) === digits(saved ? phoneText(saved) : "") || digits(input.value) === digits(saved);
  const collect = () => {
    const f = {};
    if (date.value !== wallDay(b.pickup_at)) f.date = date.value;
    if (clockIn.value !== wallTime(b.pickup_at)) f.time = clockIn.value;
    if (flight.value.trim() !== (b.flight || "").trim()) f.flight = flight.value.trim();
    for (const [key, field] of [["from", from], ["stop1", stop1], ["stop2", stop2], ["to", to]]) if (field && field.changed()) f[key] = field.value();
    if (!hourly) {
      if (hadReturn && !returning) f.return = false;
      if (returning) {
        if (!hadReturn) f.return = true;
        if (backDate.value !== wallDay(b.return_at)) f.return_date = backDate.value;
        if (backTime.value !== wallTime(b.return_at)) f.return_time = backTime.value;
        if (backFlight.value.trim() !== (b.return_flight || "").trim()) f.return_flight = backFlight.value.trim();
        if (sameRoute) f.same_route = true;
        else for (const [key, field] of [["return_from", rfrom], ["return_to", rto]]) if (field && field.changed()) f[key] = field.value();
      }
    }
    if (hours && Number(hours.value) !== b.hours) f.hours = Number(hours.value);
    if (cls.value !== (b.car_class || "suv")) f.class = cls.value;
    if (!vehicleField.hidden && vehicle.value !== (b.vehicle || "")) f.vehicle = vehicle.value;
    if (Number(passengers.value) !== b.passengers) f.passengers = Number(passengers.value);
    const pairs = [["bags", "b", BAG_SIZES, bags], ["seats", "s", SEAT_KINDS, seats], ["dogs", "d", DOG_SIZES, dogs]];
    for (const [key, prefix, kinds, was] of pairs) {
      const now = readCounts(main, prefix, kinds);
      if (!sameCounts(now, was || Object.fromEntries(kinds.map(([k]) => [k, 0])))) f[key] = now;
    }
    if (meet.checked !== Boolean(b.meet_greet)) f.meet = meet.checked;
    if (sign.value.trim() !== (b.sign_name || "")) f.sign_name = sign.value;
    if (notes.value.trim() !== (b.notes || "").trim()) f.notes = notes.value;
    if (riderName.value.trim() !== (b.rider_name || "")) f.rider_name = riderName.value;
    if (!phoneSame(riderPhone, b.rider_phone)) f.rider_phone = riderPhone.value;
    if (riderEmail.value.trim() !== (b.rider_email || "").trim()) f.rider_email = riderEmail.value;
    if (contact.value !== (b.contact_by || "")) f.contact_by = contact.value || null;
    if (paxName.value.trim() !== (b.passenger_name || "")) f.passenger_name = paxName.value;
    if (!phoneSame(paxPhone, b.passenger_phone)) f.passenger_phone = paxPhone.value;
    return f;
  };
  const MARKS = { date: "e-date", time: "e-time", flight: "e-flight", from: "e-from", stop1: "e-stop1", stop2: "e-stop2", to: "e-to", return_date: "e-rdate", return_time: "e-rtime", return_flight: "e-rflight", return_from: "e-rfrom", return_to: "e-rto", hours: "e-hours", class: "e-class", vehicle: "e-vehicle", passengers: "e-pax", meet: "e-meet", sign_name: "e-sign", notes: "e-notes", rider_name: "e-rname", rider_phone: "e-rphone", rider_email: "e-remail", contact_by: "e-contact", passenger_name: "e-pname", passenger_phone: "e-pphone" };
  function sync() {
    for (const pick of terminalPicks) if (pick) pick.show();
    const f = collect();
    for (const [key, target] of Object.entries(MARKS)) {
      const field = main.querySelector(`[data-field="${target}"]`);
      if (field) field.classList.toggle("is-changed", Object.hasOwn(f, key));
    }
    for (const [key, prefix] of [["bags", "b"], ["seats", "s"], ["dogs", "d"]]) for (const el of main.querySelectorAll(`[data-field^="${prefix}-"]`)) el.classList.toggle("is-changed", Object.hasOwn(f, key));
    review.disabled = !Object.keys(f).length;
    const first = firstName(leg2.driver);
    returnNote.textContent = hadReturn && !returning ? (leg2.driver && !["completed", "cancelled"].includes(leg2.status) ? (driverLinks() && hasLink(leg2) ? `${first} comes off the return ride and his link stops.` : `${first} comes off the return ride.`) : "The return ride comes off this booking.")
      : returning ? `The return goes from ${place(rfrom && rfrom.changed() && !sameRoute ? (rfrom.value() || {}).text : (!sameRoute && b.return_from_text) || (to.value() || {}).text || b.to_text)} to ${place(rto && rto.changed() && !sameRoute ? (rto.value() || {}).text : (!sameRoute && b.return_to_text) || (from.value() || {}).text || b.from_text)}.` : "";
    shiftRow.hidden = !(returning && hadReturn && date.value !== wallDay(b.pickup_at));
    draftWrite(b.id, version, f);
    return f;
  }
  const restore = (f) => {
    const put = (input, key) => {
      if (Object.hasOwn(f, key)) input.value = f[key] === null || f[key] === undefined ? "" : String(f[key]);
    };
    put(date, "date");
    put(clockIn, "time");
    put(flight, "flight");
    for (const [key, field] of [["from", from], ["stop1", stop1], ["stop2", stop2], ["to", to]]) if (field && Object.hasOwn(f, key)) field.restore(f[key]);
    if (!hourly) {
      if (f.return === false && hadReturn) returning = false;
      if (f.return === true && !hadReturn) returning = true;
      toggleReturn.textContent = returning ? "Remove the return ride" : "Add a return ride";
      returnFields.hidden = !returning;
      put(backDate, "return_date");
      put(backTime, "return_time");
      put(backFlight, "return_flight");
      for (const [key, field] of [["return_from", rfrom], ["return_to", rto]]) if (field && Object.hasOwn(f, key)) field.restore(f[key]);
      if (f.same_route === true) sameRoute = ownRoute;
    }
    if (hours) put(hours, "hours");
    if (Object.hasOwn(f, "class") && CARS.some(([key]) => key === f.class)) {
      cls.value = f.class;
      fillVehicles();
    }
    if (Object.hasOwn(f, "vehicle")) vehicle.value = f.vehicle;
    put(passengers, "passengers");
    for (const [key, prefix, kinds] of [["bags", "b", BAG_SIZES], ["seats", "s", SEAT_KINDS], ["dogs", "d", DOG_SIZES]]) {
      if (!f[key] || typeof f[key] !== "object") continue;
      for (const [kind] of kinds) {
        const input = form.querySelector(`#${prefix}-${kind}`);
        if (input) input.value = String(Number(f[key][kind]) || 0);
      }
    }
    if (Object.hasOwn(f, "meet")) meet.checked = Boolean(f.meet);
    for (const [input, key] of [[sign, "sign_name"], [notes, "notes"], [riderName, "rider_name"], [riderPhone, "rider_phone"], [riderEmail, "rider_email"], [paxName, "passenger_name"], [paxPhone, "passenger_phone"]]) put(input, key);
    if (Object.hasOwn(f, "contact_by")) contact.value = f.contact_by || "";
  };
  const shiftReturn = (event) => {
    if (!(returning && hadReturn && date.value) || (event.target === date && !shift.checked)) return;
    const days = Math.round((Date.parse(`${date.value}T12:00:00Z`) - Date.parse(`${wallDay(b.pickup_at)}T12:00:00Z`)) / 86400000);
    backDate.value = shift.checked ? new Date(Date.parse(`${wallDay(b.return_at)}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10) : wallDay(b.return_at);
    sync();
  };
  date.addEventListener("change", shiftReturn);
  shift.addEventListener("change", shiftReturn);
  backTime.addEventListener("input", () => {
    backHint.textContent = "";
    backTime.removeAttribute("aria-invalid");
  });
  toggleReturn.addEventListener("click", () => {
    returning = !returning;
    toggleReturn.textContent = returning ? "Remove the return ride" : "Add a return ride";
    returnFields.hidden = !returning;
    if (returning && !hadReturn && !backDate.value) backDate.value = date.value;
    sync();
  });
  cls.addEventListener("change", () => {
    fillVehicles();
    sync();
  });
  const form = h("form", {
    class: "stack edit", novalidate: true,
    oninput: (event) => {
      error.textContent = "";
      event.target.removeAttribute("aria-invalid");
      sync();
    },
    onchange: () => sync(),
    onfocusin: (event) => requestAnimationFrame(() => uncover(event.target)),
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = "";
      for (const el of main.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
      const fields = sync();
      if (!Object.keys(fields).length) return;
      if (returning && !hadReturn && (!backDate.value || !backTime.value)) {
        backHint.textContent = "Add the return time.";
        backTime.setAttribute("aria-invalid", "true");
        backTime.focus();
        return;
      }
      const release = busy(review);
      try {
        const check = await api("booking-check", { id: b.id, version: b.edit_version || 0, fields });
        await release();
        editReview(b, check, fields, () => review);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        if (err.code === "booking-changed") return freshEdit(b);
        const field = err.body && err.body.field;
        const input = { time: clockIn, return_time: backTime, flight, return_flight: backFlight, hours, passengers, rider_name: riderName, rider_phone: riderPhone, rider_email: riderEmail, passenger_name: paxName, passenger_phone: paxPhone }[field] || document.getElementById(countFields("")[field]);
        const text = refusedText(err, input);
        closedText(error, err, back, text);
        toast(text, { warn: true, quiet: true, top: true });
        const target = { from, stop1, stop2, to, return_from: rfrom, return_to: rto }[field];
        if (err.code === "place-pick" && target) return target.invalid();
        if (input && !input.closest("[hidden]")) {
          input.setAttribute("aria-invalid", "true");
          input.focus();
        } else review.focus({ preventScroll: true });
      }
    },
  },
  done ? h("p", { class: "notice notice--info" }, icon("alert"), h("span", {}, "This ride is done. Changes fix the record only. Nobody gets a message and no money moves.")) : null,
  live.map((leg) => h("p", { class: "notice notice--warn" }, icon("alert"), h("span", {}, `${firstName(leg.driver)} is on this ride now. Call him after you save.`), leg.driver_phone ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${leg.driver_phone}` }, icon("phone"), "Call") : null)),
  editCard("When", editField(hourly ? "Start date" : "Pickup date", date), editField(hourly ? "Start time" : "Pickup time", clockIn), editField("Flight", flight, { hint: "Optional. Like DL 401." }), hourly ? editField("Hours", hours) : null),
  editCard("Where", from.el, terminalPicks[0] ? terminalPicks[0].el : null, stop1 ? stop1.el : null, stop2 ? stop2.el : null, to.el, terminalPicks[1] ? terminalPicks[1].el : null),
  hourly ? null : editCard("Return", h("div", { class: "wide btn-row" }, toggleReturn), returnNote, returnFields),
  editCard("Car", editField("Car", cls), vehicleField),
  editCard("Passengers and bags", editField("Passengers", passengers), h("div", { class: "wide" }), textNote(b.bags, bags), countsGroup("b", BAG_SIZES, bags, 14), textNote(b.child_seats, seats), countsGroup("s", SEAT_KINDS, seats, 60), textNote(b.dogs, dogs), countsGroup("d", DOG_SIZES, dogs, 3)),
  editCard("Passenger and rider", editField("Rider name", riderName), editField("Rider mobile", riderPhone, { hint: PHONE_HINT }), editField("Rider email", riderEmail), editField("Contact by", contact), editField("Passenger name", paxName, { hint: "Only when someone else rides" }), editField("Passenger mobile", paxPhone, { hint: PHONE_HINT })),
  editCard("Sign and notes", h("label", { class: "check wide", "data-field": "e-meet" }, meet, "Meet and greet inside the airport"), editField("Name on the sign", sign, { hint: "Up to 45 letters" }), editField("Notes", notes, { wide: true, hint: NOTES_HINT })),
  h("div", { class: "form-foot edit__foot" }, error, review, h("a", { class: "btn btn--quiet", href: back, onclick: () => draftWrite(b.id, version, null) }, "Cancel")));
  fill(main,
    h("a", { class: "back", href: back }, icon("chevron"), `Trip ${b.ref}`),
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, title), h("h1", { class: "title", tabindex: "-1" }, `Change trip ${b.ref}`), h("p", { class: "muted" }, [serviceText(b), when(b.pickup_at)].filter(Boolean).join(", ")))),
    form);
  const draft = draftOf(b);
  if (draft) restore(draft);
  sync();
  await commit(ctx, () => {
    document.title = `Change trip ${b.ref} | NYC LUX RIDE Dispatch`;
  });
}

const NEW_KEY = "nlr-new-booking";
const PAYS = [["cash", "Cash"], ["square", "Square"], ["zelle", "Zelle"], ["link", "Card pay link"], ["other", "Other"]];
const PAY_TEXT = Object.fromEntries(PAYS);
const PAY_LINE = { cash: "Pays by cash.", square: "Pays by Square.", zelle: "Pays by Zelle.", link: "Pays by card pay link." };
const NEW_NOTE = "For a ride booked by phone or WhatsApp. It gets its own trip number. Send the rider the confirmation yourself.";
const PHONE_HINT = "Optional. Outside the US, start with + and the country code, like +44 7700 900123.";
const NOTES_HINT = "The driver sees these notes. Keep prices out.";
const TRIP_KINDS = [["one", "One way"], ["round", "Round trip"], ["hour", "By the hour"]];
const NEW_TICKS = { past: "The time is right.", twins: "This is a different ride.", price: "The price is right." };
const TWIN_WHY = { mobile: "same mobile", name: "same rider name", place: "same pickup place" };
const NEW_FIELDS = { date: "n-date", time: "n-time", flight: "n-flight", from: "n-from", stop1: "n-stop1", stop2: "n-stop2", to: "n-to", return_date: "n-rdate", return_time: "n-rtime", return_flight: "n-rflight", return_from: "n-rfrom", return_to: "n-rto", hours: "n-hours", class: "n-class", passengers: "n-pax", ...countFields("n"),
  rider_name: "n-rname", rider_phone: "n-rphone", rider_email: "n-remail", passenger_name: "n-pname", passenger_phone: "n-pphone", method: "n-method", price: "n-price", paid: "n-paid", note: "n-paynote" };
const wordsClock = (time) => {
  const [hh, mm] = time.split(":").map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
};
const dayWords = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const wordsWhen = (date, time) => (/^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? `${dayWords.format(new Date(`${date}T12:00:00Z`))}, ${wordsClock(time)}` : "");
const AMOUNT_FORM = /^(\d{1,6}|\d{1,3},\d{3})(\.\d{0,2})?$/;
const AMOUNT_TEXT = "Use dollars and cents, like 20.00.";
const LOWEST_TEXT = "The lowest price is $1.00.";
function readCents(text) {
  const typed = text.trim().replace(/^\$\s*/, "");
  if (!typed) return 0;
  return AMOUNT_FORM.test(typed) ? Math.round(Number(typed.replace(",", "")) * 100) : NaN;
}
const dollarsOf = (input) => readCents(input.value) || 0;

function confirmRow(b) {
  const texts = b.rider_texts;
  if (!texts || !texts.confirm) return null;
  return h("div", { class: "btn-row", "data-confirm": "" },
    texts.confirm_whatsapp ? h("a", { class: "btn btn--sm wa", href: texts.confirm_whatsapp, target: "_blank", rel: "noopener noreferrer" }, icon("whatsapp", "icon--fill"), "Send confirmation on WhatsApp") : null,
    copyButton("Copy confirmation", texts.confirm, "Confirmation copied", { cls: "btn btn--ghost btn--sm" }));
}

function trackingOff(b, refresh) {
  if (b.tracking !== true) return null;
  const button = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-tracking-off": "" }, icon("pin"), "Turn off tracking");
  button.addEventListener("click", () => confirmSheet("Turn off tracking?", "Do this when the rider asks. Dispatch and the rider then see no car location on this booking, and the driver page tells the driver not to share his location. The saved locations are deleted. That is also the proof of how the ride went. Nobody can turn tracking on again for this booking.", async () => {
    await api("tracking-off", { id: b.id });
    return () => {
      toast("Tracking turned off");
      refresh({ focus: ".hero__when" });
    };
  }, "Turn off tracking", false, () => document.querySelector(".hero__when")));
  return h("div", { class: "btn-row" }, button);
}

const noticeEvents = (b) => (b.notices || []).map((n) => ({ id: `notice-${n.id}`, kind: "rider_notice", assignment_id: n.assignment_id, actor: n.by || "Portal", actor_role: "system", at: n.at, detail: n }));

function activityOf(b) {
  const list = stepsOf(b);
  const notices = noticeEvents(b);
  return notices.length ? [...list, ...notices].sort((x, y) => Date.parse(x.at) - Date.parse(y.at)) : list;
}

function stepsOf(b) {
  if (b.source === "manual" && !isOwner()) return [{ id: "manual-booked", kind: "booked", actor_role: "", at: b.booked_at, detail: { source: "manual" } }, ...b.events.filter((e) => e.kind !== "booked")];
  const p = b.money && b.money.price;
  const s = p && b.source === "manual" ? p.steps.find((x) => x.kind === "price" && x.role === "owner" && Date.parse(x.at) === Date.parse(b.booked_at)) : null;
  if (!s || !Number.isInteger(s.website_cents) || s.website_cents === s.price_cents) return b.events;
  const note = { id: "price-note", kind: "price_noted", actor: s.who, actor_role: "owner", at: s.at, detail: { text: `Price ${money(s.price_cents)}, website price ${money(s.website_cents)}` } };
  return [...b.events, note].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
}

function notCollectedSheet(b, refresh) {
  const p = b.money.price;
  const note = h("input", { class: "input", id: "settle-note", maxlength: "200", autocomplete: "off", "data-autofocus": true });
  const yes = h("button", { class: "btn", type: "button" }, "Close it");
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet("Not collected", [
    h("p", {}, `The rider owes ${money(p.owed_cents)}. This closes it. It is not counted as paid, and Price history keeps it.`),
    h("div", { class: "field" }, h("label", { class: "field__label", for: note.id }, "Note"), note, h("span", { class: "field__hint" }, "Optional. Like Rider did not pay.")),
    h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now")),
    error,
  ], { returnTo: () => document.querySelector("[data-change-price]") });
  yes.addEventListener("click", async () => {
    const release = busy(yes);
    try {
      await api("price-settle", { id: b.id, version: p.version, kind: "not-collected", cents: p.owed_cents, note: note.value });
      await release({ reset: false });
      s.close({ silent: true });
      toast("Saved");
      refresh({ focus: "[data-change-price]" });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      error.textContent = errorText(err);
    }
  });
}

function newDraft() {
  const kept = keptRead(NEW_KEY);
  return typeof kept.key === "string" && /^[0-9a-f-]{36}$/.test(kept.key) ? kept : { key: crypto.randomUUID() };
}

function newDraftWrite(value, typed = Boolean(value && value.fields)) {
  keptWrite(NEW_KEY, value || {});
  leaveGuard(typed, "new");
}

function newReview(check, { owner, save, done, again, returnTo }) {
  const rows = h("ul", { class: "changes", "aria-label": "The booking" }, check.rows.map((row) => h("li", { class: "changes__row" }, h("b", {}, row.label), h("span", { class: "changes__new" }, row.value))));
  const ticks = check.needs.map((need) => ({ need, input: h("input", { type: "checkbox", "data-tick": need }) }));
  const twins = check.twins.length ? h("p", { class: "link-state link-state--warn", "data-twins": "" }, icon("alert"), h("span", {}, "Possible duplicate of ",
    check.twins.map((t, i) => [i ? ", " : "", h("a", { class: "link", href: `#/booking/${t.booking_id}` }, `#${t.ref}`), `: ${TWIN_WHY[t.why]}, ${when(t.starts_at)}`]), ".")) : null;
  const quote = check.price;
  const price = owner && quote ? h("p", { class: `link-state${quote.far ? " link-state--warn" : ""}`, "data-website": "" }, icon(quote.far ? "alert" : "tag"),
    h("span", {}, quote.website_cents ? `Website price now ${money(quote.website_cents)} for this car.${quote.cents && quote.cents !== quote.website_cents ? ` Your price is ${money(quote.cents)}.` : ""}`
      : quote.cents ? "No website price for this trip." : "No website price for this trip. Set the price after you save.")) : null;
  const note = owner && quote && quote.website_cents && quote.website_note && (!quote.cents || quote.cents === quote.website_cents) ? h("p", { class: "small muted", "data-website-note": "" }, quote.website_note)
    : !owner && check.website_note ? h("p", { class: "small muted", "data-website-note": "" }, check.website_note) : null;
  const yes = h("button", { class: "btn", type: "button", "data-autofocus": true }, "Save booking");
  const unticked = h("p", { class: "error-text", role: "alert" });
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet("Check the booking", [
    rows,
    h("p", { class: "small muted" }, "Trip number: made when you save."),
    check.warnings.length ? h("ul", { class: "warnings" }, check.warnings.map((text) => h("li", { class: "review__warn" }, icon("alert"), h("span", {}, text)))) : null,
    twins,
    price,
    note,
    ticks.map(({ need, input }) => h("label", { class: "check" }, input, NEW_TICKS[need])),
    unticked,
    h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Back")),
    error,
  ], { returnTo, top: true });
  yes.addEventListener("click", async () => {
    error.textContent = "";
    unticked.textContent = "";
    const open = ticks.find(({ input }) => !input.checked);
    if (open) {
      unticked.textContent = "Tick the boxes above to save.";
      open.input.focus();
      return;
    }
    const release = busy(yes);
    try {
      const out = await save(ticks.map(({ need }) => need), check);
      await release({ reset: false });
      s.close({ silent: true });
      closeSheets();
      done(out);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "ticks-needed") {
        s.close({ silent: true });
        return again();
      }
      error.textContent = errorText(err);
    }
  });
}

const EMAIL_HINT = { later: "Optional. With an email, the rider gets the driver details by email.", soon: "Add the rider's email and the driver details go out by themselves." };
const NY_CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const soonWall = (date, clock) => Boolean(date && clock) && Date.parse(`${date}T${clock}Z`) - Date.parse(`${todayKey()}T${NY_CLOCK.format(new Date())}Z`) <= 2 * 3600000;

async function newBookingView(ctx) {
  const main = ctx.view;
  const owner = isOwner();
  const draft = newDraft();
  const kinds = TRIP_KINDS.map(([value, label]) => ({ value, input: h("input", { type: "radio", name: "n-trip", value, checked: value === (draft.trip || "one") }), label }));
  const tripKind = () => kinds.find((kind) => kind.input.checked).value;
  const date = h("input", { class: "input", id: "n-date", type: "date", required: true });
  const clockIn = h("input", { class: "input", id: "n-time", type: "time", required: true, "aria-describedby": "n-time-hint" });
  const timeHint = h("span", { class: "field__hint", id: "n-time-hint", "aria-live": "polite" });
  const flight = h("input", { class: "input num", id: "n-flight", autocomplete: "off", autocapitalize: "characters", maxlength: "12", placeholder: "DL 401" });
  const changed = () => sync();
  const from = placeField({ id: "n-from", label: "Pickup", value: "", onChange: changed });
  const stop1 = placeField({ id: "n-stop1", label: "Stop 1", value: "", optional: true, onChange: changed });
  const stop2 = placeField({ id: "n-stop2", label: "Stop 2", value: "", optional: true, onChange: changed });
  const to = placeField({ id: "n-to", label: "Drop-off", value: "", onChange: changed });
  const toNote = h("p", { class: "small muted wide" }, "By the hour the drop-off is optional.");
  const backDate = h("input", { class: "input", id: "n-rdate", type: "date" });
  const backTime = h("input", { class: "input", id: "n-rtime", type: "time" });
  const backFlight = h("input", { class: "input num", id: "n-rflight", autocomplete: "off", autocapitalize: "characters", maxlength: "12", placeholder: "DL 402" });
  const backFrom = placeField({ id: "n-rfrom", label: "Return pickup", value: "", optional: true, onChange: changed });
  const backTo = placeField({ id: "n-rto", label: "Return drop-off", value: "", optional: true, onChange: changed });
  const hours = numberInput("n-hours", 3, 1, 24);
  const hoursField = editField("Hours", hours);
  const cls = selectOf("n-class", CARS, "suv");
  const vehicle = h("select", { class: "select", id: "n-vehicle" });
  const vehicleField = editField("Vehicle", vehicle);
  const fillVehicles = () => {
    const listed = cls.value === "sprinter" ? SPRINTERS : tripKind() === "hour" && cls.value === "suv" ? SUVS : [];
    const was = vehicle.value;
    vehicle.replaceChildren(...listed.map(([key, name]) => h("option", { value: key, selected: key === was }, name)));
    vehicleField.hidden = !listed.length;
  };
  const passengers = numberInput("n-pax", 1, 1, 60);
  const meet = h("input", { type: "checkbox", id: "n-meet" });
  const sign = h("input", { class: "input", id: "n-sign", maxlength: "45", autocomplete: "off" });
  const notes = h("textarea", { class: "textarea", id: "n-notes", maxlength: "500" });
  const riderName = h("input", { class: "input", id: "n-rname", maxlength: "80", autocomplete: "off", required: true });
  const riderPhone = h("input", { class: "input num", id: "n-rphone", type: "tel", autocomplete: "off", inputmode: "tel", placeholder: "+44 7700 900123" });
  const riderEmail = h("input", { class: "input", id: "n-remail", type: "email", autocomplete: "off", spellcheck: "false" });
  const contact = selectOf("n-contact", [["", "Not set"], ...Object.entries(CONTACT)], "");
  const paxName = h("input", { class: "input", id: "n-pname", maxlength: "80", autocomplete: "off" });
  const paxPhone = h("input", { class: "input num", id: "n-pphone", type: "tel", autocomplete: "off", inputmode: "tel" });
  const method = selectOf("n-method", [["", "Pick one"], ...PAYS], "");
  const price = owner ? h("input", { class: "input num", id: "n-price", inputmode: "decimal", autocomplete: "off", placeholder: "Website price" }) : null;
  const paid = owner ? h("input", { class: "input num", id: "n-paid", inputmode: "decimal", autocomplete: "off", placeholder: "0.00" }) : null;
  const payNote = owner ? h("input", { class: "input", id: "n-paynote", maxlength: "200", autocomplete: "off" }) : null;
  const noteField = owner ? editField("Payment note", payNote, { hint: "Optional. Like Square receipt 4821." }) : null;
  const emailField = editField("Rider email", riderEmail, { hint: EMAIL_HINT.later });
  const review = h("button", { class: "btn", type: "submit" }, "Review booking");
  const error = h("p", { class: "error-text wide", role: "alert" });
  const places = { from, stop1, stop2, to, return_from: backFrom, return_to: backTo };
  const blank = {};
  let auto = null;
  const fieldsOf = () => {
    const kind = tripKind();
    const f = {
      date: date.value, time: clockIn.value, flight: flight.value.trim(), from: from.value(), class: cls.value, passengers: Number(passengers.value || 1),
      bags: readCounts(main, "nb", BAG_SIZES), seats: readCounts(main, "ns", SEAT_KINDS), dogs: readCounts(main, "nd", DOG_SIZES), meet: meet.checked, sign_name: sign.value, notes: notes.value,
      rider_name: riderName.value, rider_phone: riderPhone.value, rider_email: riderEmail.value, contact_by: contact.value || null, passenger_name: paxName.value, passenger_phone: paxPhone.value,
    };
    if (kind !== "hour") Object.assign(f, { stop1: stop1.value(), stop2: stop2.value(), to: to.value() });
    else if (to.value()) f.to = to.value();
    if (kind === "hour") f.hours = Number(hours.value || 0);
    if (kind === "round") Object.assign(f, { return_date: backDate.value, return_time: backTime.value, return_flight: backFlight.value.trim(), ...(backFrom.value() && { return_from: backFrom.value() }), ...(backTo.value() && { return_to: backTo.value() }) });
    if (!vehicleField.hidden) f.vehicle = vehicle.value;
    return f;
  };
  const payOf = () => {
    if (!owner) return { method: method.value };
    const cents = dollarsOf(price);
    const paidCents = dollarsOf(paid);
    return { method: method.value, ...(cents && { cents }), ...(paidCents && { paid_cents: paidCents }), ...(paidCents && payNote.value.trim() && { note: payNote.value.trim() }) };
  };
  const tripKey = () => JSON.stringify([tripKind(), fieldsOf()]);
  const returnCard = editCard("Return", editField("Return date", backDate), editField("Return time", backTime), editField("Return flight", backFlight, { hint: "Optional" }), backFrom.el, backTo.el,
    h("p", { class: "small muted wide" }, "Leave the return pickup and drop-off empty for the same route back."));
  function sync() {
    const kind = tripKind();
    returnCard.hidden = kind !== "round";
    hoursField.hidden = kind !== "hour";
    toNote.hidden = kind !== "hour";
    for (const field of [stop1, stop2]) field.el.hidden = kind === "hour";
    timeHint.textContent = wordsWhen(date.value, clockIn.value);
    emailField.querySelector(".field__hint").textContent = riderEmail.value.trim() || !soonWall(date.value, clockIn.value) ? EMAIL_HINT.later : EMAIL_HINT.soon;
    if (kind === "round" && !backDate.value && date.value) backDate.value = date.value;
    if (noteField) noteField.hidden = !dollarsOf(paid);
    if (auto && (price.value !== auto.value || tripKey() !== auto.trip)) {
      if (price.value === auto.value) price.value = "";
      auto = null;
    }
    const fields = fieldsOf();
    const pay = payOf();
    newDraftWrite({ key: draft.key, trip: kind, fields, pay, ...(auto && { auto }) }, Boolean(blank[kind]) && JSON.stringify([fields, pay]) !== blank[kind]);
  }
  const fillPrice = (cents) => {
    price.value = (cents / 100).toFixed(2);
    auto = { value: price.value, trip: tripKey() };
    sync();
  };
  const mark = (id, text) => {
    error.textContent = text;
    const el = id && main.querySelector(`#${id}`);
    if (!el || el.closest("[hidden]")) return review.focus({ preventScroll: true });
    el.setAttribute("aria-invalid", "true");
    el.focus();
  };
  const problem = () => {
    const kind = tripKind();
    if (!date.value || !clockIn.value) return ["n-time", "Type the date and the pickup time."];
    if (!from.value()) return ["n-from", "Pick the pickup from the list."];
    if (kind !== "hour" && !to.value()) return ["n-to", "Pick the drop-off from the list."];
    if (kind === "round" && (!backDate.value || !backTime.value)) return ["n-rtime", "Type the return date and time."];
    if (riderName.value.trim().length < 2) return ["n-rname", "Type the rider name."];
    if (!method.value) return ["n-method", "Pick how the rider pays."];
    for (const input of owner ? [price, paid] : []) if (Number.isNaN(readCents(input.value))) return [input.id, AMOUNT_TEXT];
    if (owner && price.value.trim() && dollarsOf(price) < 100) return ["n-price", LOWEST_TEXT];
    if (owner && dollarsOf(price) && dollarsOf(paid) > dollarsOf(price)) return ["n-paid", "Paid already is more than the price."];
    return null;
  };
  const save = (confirm, check) => api("booking-new", { key: draft.key, trip: tripKind(), fields: fieldsOf(), pay: payOf(), confirm, route: (check.price && check.price.route) || "" });
  const done = (out) => {
    newDraftWrite(null);
    go(`#/booking/${out.saved.id}`);
    setTimeout(() => toast(out.saved.created ? `Booking saved. Trip ${out.saved.ref}.` : `Already saved as trip ${out.saved.ref}.`, { warn: !out.saved.created }), 350);
  };
  const ask = async () => {
    error.textContent = "";
    const release = busy(review);
    try {
      const check = await api("booking-new-check", { trip: tripKind(), fields: fieldsOf(), pay: payOf() });
      await release();
      if (owner && !price.value.trim() && check.price && check.price.website_cents) fillPrice(check.price.website_cents);
      newReview(check, { owner, save, done, again: ask, returnTo: () => review });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      const field = err.body && err.body.field;
      const text = refusedText(err, document.getElementById(NEW_FIELDS[field]));
      toast(text, { warn: true, quiet: true, top: true });
      mark(NEW_FIELDS[field], text);
      if (err.code === "place-pick" && places[field]) places[field].invalid();
    }
  };
  const form = h("form", {
    class: "stack edit", novalidate: true,
    oninput: (event) => {
      error.textContent = "";
      event.target.removeAttribute("aria-invalid");
      sync();
    },
    onchange: () => sync(),
    onfocusin: (event) => requestAnimationFrame(() => uncover(event.target)),
    onsubmit: (event) => {
      event.preventDefault();
      for (const el of main.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
      const found = problem();
      if (found) return mark(...found);
      return ask();
    },
  },
  h("section", { class: "card edit-card", "aria-label": "Trip" }, h("div", { class: "card__head" }, h("h2", {}, "Trip")),
    h("div", { class: "card__pad" }, h("fieldset", { class: "field choices" }, h("legend", { class: "sr-only" }, "Trip"), kinds.map(({ input, label }) => h("label", { class: "choice" }, input, h("span", {}, h("b", {}, label))))))),
  editCard("When", editField("Pickup date", date), h("div", { class: "field", "data-field": "n-time" }, h("label", { class: "field__label", for: "n-time" }, "Pickup time"), clockIn, timeHint),
    editField("Flight", flight, { hint: "Optional. Like DL 401." }), hoursField),
  editCard("Where", from.el, stop1.el, stop2.el, to.el, toNote),
  returnCard,
  editCard("Car", editField("Car", cls), vehicleField),
  editCard("Passengers and bags", editField("Passengers", passengers), h("div", { class: "wide" }), countsGroup("nb", BAG_SIZES, null, 14), countsGroup("ns", SEAT_KINDS, null, 60), countsGroup("nd", DOG_SIZES, null, 3)),
  editCard("Rider", editField("Rider name", riderName), editField("Rider mobile", riderPhone, { hint: PHONE_HINT }), emailField, editField("Contact by", contact),
    editField("Passenger name", paxName, { hint: "Only when someone else rides" }), editField("Passenger mobile", paxPhone, { hint: PHONE_HINT })),
  editCard("Sign and notes", h("label", { class: "check wide" }, meet, "Meet and greet inside the airport"), editField("Name on the sign", sign, { hint: "Up to 45 letters" }),
    editField("Notes for the driver", notes, { wide: true, hint: NOTES_HINT })),
  editCard("Payment", editField("How the rider pays", method),
    owner ? editField("Price", price, { hint: "Leave it empty to take the website price for this trip, with no gratuity. Type a price to change it." }) : h("p", { class: "small muted wide" }, "The website price is used. Only the owner sees it."),
    owner ? editField("Paid already", paid, { hint: "Leave it empty if nothing is paid yet. Money paid later goes in with Paid another way." }) : null,
    noteField),
  h("div", { class: "form-foot edit__foot" }, error, review, h("a", { class: "btn btn--quiet", href: "#/", onclick: () => newDraftWrite(null) }, "Cancel")));
  fill(main,
    h("a", { class: "back", href: "#/" }, icon("chevron"), "Today"),
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, "Bookings"), h("h1", { class: "title", tabindex: "-1" }, "New booking"), h("p", { class: "muted" }, NEW_NOTE))),
    form);
  const chosen = tripKind();
  for (const kind of kinds) {
    kind.input.checked = true;
    fillVehicles();
    blank[kind.value] = JSON.stringify([fieldsOf(), payOf()]);
  }
  for (const kind of kinds) kind.input.checked = kind.value === chosen;
  const f = draft.fields || {};
  const put = (input, value) => {
    if (typeof value === "string") input.value = value;
  };
  put(date, f.date);
  put(clockIn, f.time);
  put(flight, f.flight);
  for (const [key, field] of Object.entries(places)) if (f[key] && typeof f[key] === "object") field.restore(f[key]);
  put(backDate, f.return_date);
  put(backTime, f.return_time);
  put(backFlight, f.return_flight);
  if (Number.isInteger(f.hours)) hours.value = String(f.hours);
  if (CARS.some(([key]) => key === f.class)) cls.value = f.class;
  fillVehicles();
  if (typeof f.vehicle === "string") vehicle.value = f.vehicle;
  if (Number.isInteger(f.passengers)) passengers.value = String(f.passengers);
  for (const [key, prefix, kinds] of [["bags", "nb", BAG_SIZES], ["seats", "ns", SEAT_KINDS], ["dogs", "nd", DOG_SIZES]]) {
    if (!f[key] || typeof f[key] !== "object") continue;
    for (const [kind] of kinds) {
      const input = form.querySelector(`#${prefix}-${kind}`);
      if (input) input.value = String(Number(f[key][kind]) || 0);
    }
  }
  meet.checked = f.meet === true;
  for (const [input, key] of [[sign, "sign_name"], [notes, "notes"], [riderName, "rider_name"], [riderPhone, "rider_phone"], [riderEmail, "rider_email"], [paxName, "passenger_name"], [paxPhone, "passenger_phone"]]) put(input, f[key]);
  if (typeof f.contact_by === "string") contact.value = f.contact_by;
  const pay = draft.pay || {};
  if (PAYS.some(([key]) => key === pay.method)) method.value = pay.method;
  if (owner && Number.isInteger(pay.cents) && pay.cents > 0) price.value = (pay.cents / 100).toFixed(2);
  const filled = draft.auto || {};
  if (owner && filled.value === price.value && typeof filled.trip === "string") auto = { value: filled.value, trip: filled.trip };
  if (owner && Number.isInteger(pay.paid_cents) && pay.paid_cents > 0) paid.value = (pay.paid_cents / 100).toFixed(2);
  if (owner && typeof pay.note === "string") payNote.value = pay.note;
  cls.addEventListener("change", fillVehicles);
  for (const kind of kinds) kind.input.addEventListener("change", fillVehicles);
  sync();
  await commit(ctx, () => {
    document.title = "New booking | NYC LUX RIDE Dispatch";
  });
}

function uncover(el) {
  if (!el || !el.isConnected || el.closest(".edit__foot")) return;
  const rect = el.getBoundingClientRect();
  const bars = [...document.querySelectorAll(".edit__foot, .tabbar")].map((bar) => bar.getBoundingClientRect()).filter((bar) => bar.height > 0);
  if (bars.some((bar) => rect.bottom > bar.top && rect.top < bar.bottom && rect.right > bar.left && rect.left < bar.right)) el.scrollIntoView({ block: "center" });
}

function closedText(error, err, back, text = errorText(err)) {
  if (err.code === "booking-closed") fill(error, text, " ", h("a", { class: "link", href: back }, "Open the booking"));
  else error.textContent = text;
}

function freshEdit(b) {
  closeSheets();
  go(`#/booking/${b.id}/edit`);
  setTimeout(() => toast("Someone else changed this ride. Here it is now. Make your change again.", { warn: true }), 350);
}

const cardBack = (p, owed) => (owed < 0 && p.auto && !p.ready ? Math.min(-owed, Math.max(p.card_cents || 0, 0)) : 0);
const restText = (owed, back) => (back < -owed ? ` ${money(-owed - back)} is left to settle.` : "");
const wholeCard = (p, owed) => (owed < 0 && p.site_cents > 0 && -owed >= p.site_cents ? `${p.auto || p.ready ? "" : " To refund the card and keep the ride, turn Automatic on and set the price again."} A Stripe refund of the whole card payment cancels the booking.` : "");
const stopNext = (p) => (p.manual ? " Tap Make pay link and send the new one." : p.auto || p.ready ? " Settle the rest with Paid another way." : " Settle the rest with Paid another way, or turn Automatic on and set the price again.");
const linkStops = (p, owed) => (p.link && p.link.state === "open" && !(owed >= 50 && p.auto && !p.ready) ? ` The pay link for ${money(p.link.cents)} stops.${owed >= 50 ? stopNext(p) : ""}` : "");
const stoppedText = (out, p) => (out.stopped ? `The pay link stopped.${out.owed >= 50 ? stopNext(p) : ""}` : "");

function outcomeText(p, cents) {
  const owed = cents - p.paid_cents;
  if (owed === 0) return "No money moves.";
  const on = p.auto && !p.ready;
  const back = cardBack(p, owed);
  if (owed > 0 && on && owed < 50) return "Under 50 cents, so no pay link.";
  if (owed > 0 && on) return p.email ? `The rider gets a pay link for ${money(owed)} by email.` : "No rider email on this booking. Copy the pay link and send it yourself.";
  if (back) return `${money(back)} goes back to the rider's card.${restText(owed, back)}`;
  return owed > 0 ? `Nothing is charged. ${money(owed)} is left to settle.` : `Nothing is refunded. ${money(-owed)} is left to settle.${wholeCard(p, owed)}`;
}

function priceBox(p, { name = "price", optional = false } = {}) {
  const now = p.agreed_cents;
  const radio = (value, checked) => h("input", { type: "radio", name, value, checked });
  const open = p.manual === true && p.set === false;
  const keep = radio("keep", !open);
  const site = p.website_cents && p.website_cents !== now ? radio("website", false) : null;
  const other = radio("set", open);
  const dollars = h("input", { class: "input num", id: `${name}-dollars`, inputmode: "decimal", autocomplete: "off", placeholder: "0.00", "aria-describedby": `${name}-low` });
  const outcome = h("p", { class: "price-box__outcome", role: "status" });
  const centsOf = () => {
    const picked = site && site.checked ? "website" : other.checked ? "set" : "keep";
    if (picked === "keep") return now;
    if (picked === "website") return p.website_cents;
    return readCents(dollars.value);
  };
  const low = () => (Number.isNaN(centsOf()) ? AMOUNT_TEXT : LOWEST_TEXT);
  const blank = () => optional && open && other.checked && !String(dollars.value).trim();
  const update = () => {
    const cents = centsOf();
    const left = now - p.paid_cents;
    dollars.removeAttribute("aria-invalid");
    outcome.textContent = keep.checked ? (left ? `No money moves. ${money(Math.abs(left))} is still left to settle.` : "No money moves.") : cents >= 100 ? `${outcomeText(p, cents)}${linkStops(p, cents - p.paid_cents)}` : blank() ? "Leave it empty to set the price later." : other.checked ? low() : "";
  };
  const el = h("div", { class: "price-box", oninput: update, onchange: update },
    h("div", { class: "money price-box__now" },
      h("div", {}, h("span", {}, "Paid so far"), h("span", { class: "num" }, money(p.paid_cents))),
      now !== p.paid_cents ? h("div", {}, h("span", {}, "Price now"), h("span", { class: "num" }, money(now))) : null,
      p.website_cents ? h("div", {}, h("span", {}, "Website price now"), h("span", { class: "num" }, money(p.website_cents))) : h("p", { class: "small muted" }, "Website price not available for this ride."),
      p.website_cents && p.website_note ? h("p", { class: "small muted", "data-website-note": "" }, p.website_note) : null,
      p.code ? h("div", { class: "discount" }, h("span", {}, `Code ${p.code}, ${money(p.saving)} off`)) : null),
    h("fieldset", { class: "choices" }, h("legend", { class: "sr-only" }, "Price"),
      open ? null : h("label", { class: "choice" }, keep, h("span", {}, h("b", {}, `Keep ${money(now)}`))),
      site ? h("label", { class: "choice" }, site, h("span", {}, h("b", {}, `Use ${money(p.website_cents)}`))) : null,
      h("label", { class: "choice" }, other, h("span", {}, h("b", {}, "Other price")))),
    h("div", { class: "field" }, h("label", { class: "field__label", for: dollars.id }, "New price in dollars"), dollars, h("span", { class: "field__hint", id: `${name}-low` }, LOWEST_TEXT)),
    outcome);
  dollars.addEventListener("input", () => {
    other.checked = true;
    update();
  });
  update();
  return {
    el,
    value: () => {
      const choice = site && site.checked ? "website" : other.checked ? "set" : "keep";
      return { choice, cents: centsOf(), version: p.version, ...(choice === "website" && { website: p.website_cents, route: p.route || "" }) };
    },
    problem: () => {
      if (keep.checked || centsOf() >= 100) return "";
      dollars.setAttribute("aria-invalid", "true");
      dollars.focus();
      return low();
    },
    keep: () => keep.checked,
    blank,
    owed: () => (keep.checked ? 0 : centsOf() - p.paid_cents),
  };
}

const legsOf = (x) => (Array.isArray(x.legs) && x.legs.length ? x.legs : [x.leg]);
const tellLabel = (x) => (legsOf(x).length > 1 ? "Ride out and return" : legsOf(x)[0] === 2 ? "Return" : "Ride out");

function tellSheet(b, drivers, warns = []) {
  const labelled = b.legs.length > 1 || drivers.some((x) => legsOf(x).includes(2));
  const groups = drivers.map((x) => {
    const used = () => tellUsed(b.id, x);
    const copy = copyButton("Copy", x.message, "Message copied", { cls: "btn btn--ghost btn--sm" });
    copy.addEventListener("click", used);
    return h("div", { class: "sendto", "data-tell-legs": legsOf(x).join(" ") },
      labelled ? h("span", { class: "eyebrow" }, tellLabel(x)) : null,
      h("p", { class: "send__title" }, `Tell ${firstName(x.driver)}`),
      h("p", { class: "message" }, x.message),
      h("div", { class: "sendto__actions" },
        x.whatsapp ? h("a", { class: "btn btn--sm wa", href: x.whatsapp, target: "_blank", rel: "noopener noreferrer", onclick: used }, icon("whatsapp", "icon--fill"), `Tell ${firstName(x.driver)}`) : null,
        copy));
  });
  const lead = drivers.every((x) => x.off) ? "Send the driver this message." : "Send the driver this message so he opens his link.";
  sheet(`Ride changed, trip ${b.ref}`, [...warns.map((text) => h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, text))), h("p", {}, lead), groups], {
    returnTo: () => document.querySelector("#main h1[tabindex]"),
    onClose: () => session.refresh && session.refresh(),
  });
}

const tellLater = (told) => setTimeout(() => toast(told.warns.join(" ") || told.message, { warn: told.warns.length > 0 }), 350);

function tellRows(b, leg) {
  const shown = b.legs.map((x) => x.leg);
  const still = (x) => x.off || (legsOf(x).every((n) => b.legs.some((y) => y.leg === n && y.driver === x.driver && y.status !== "completed"))
    && Object.entries(x.starts || {}).every(([n, value]) => b.legs.some((y) => y.leg === Number(n) && Date.parse(y.starts_at) === Date.parse(value))));
  return tellLeft(b).filter(still).filter((x) => legsOf(x)[0] === leg.leg || (!shown.includes(legsOf(x)[0]) && leg.leg === shown[0])).map((x) => {
    const first = firstName(x.driver) || "the driver";
    return h("div", { class: "link-state link-state--warn", "data-tell": legsOf(x).join(" ") }, icon("alert"),
      h("span", {}, x.off ? `Tell ${first} he is off the return ride.` : `Tell ${first} about the change.`),
      h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => tellSheet(b, [x]) }, icon("whatsapp", "icon--fill"), `Tell ${first}`));
  });
}

const UNSENT = {
  failed: "Email not sent",
  off: "Email not sent",
  "already-sent": "Email not sent. The rider got one a few minutes ago. Send it again from the booking in 10 minutes.",
  "slow-down": "Email not sent. Too many emails just now. Send it again from the booking in a minute.",
};
const mailNote = (out) => ((out.sent || []).some((x) => x.state === "open" && x.mailed !== "sent") ? "Pay link email not sent." : ["failed", "off"].includes(out.mailed) ? "Refund email not sent." : "");
const NO_ANSWER = "Stripe did not answer, so the rider has no pay link yet.";
const SAID_NO = "Stripe said no. Nothing was charged or refunded.";
const waitsLink = (out) => out.owed > 0 && (out.sent || []).some((x) => x.state === "sending");
const sentNote = (out) => ((out.sent || []).some((x) => x.state === "failed") ? SAID_NO : waitsLink(out) ? NO_ANSWER : "");

function editReview(b, check, fields, returnTo) {
  const owner = isOwner();
  const rows = h("ul", { class: "changes", "aria-label": "Changes" }, check.rows.map((row) => h("li", { class: "changes__row" }, h("b", {}, row.label), h("span", { class: "sr-only" }, "was "), h("span", {}, row.old), icon("chevron", "icon--right"), h("span", { class: "sr-only" }, ", now "), h("span", { class: "changes__new" }, row.new))));
  const notify = h("input", { type: "checkbox", checked: Boolean(check.email && check.notify) });
  const same = check.reuse === true ? h("input", { type: "checkbox" }) : null;
  const unticked = same ? h("p", { class: "error-text", role: "alert" }) : null;
  const box = owner && check.price ? priceBox(check.price, { name: "edit-price", optional: true }) : null;
  const yes = h("button", { class: "btn", type: "button", "data-autofocus": true }, "Save changes");
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet(check.record ? "Fix the record" : "Check the changes", [
    check.record ? h("p", { class: "link-state" }, icon("alert"), h("span", {}, "This ride is done. Changes fix the record only. Nobody gets a message and no money moves.")) : null,
    rows,
    check.warnings.length ? h("ul", { class: "warnings" }, check.warnings.map((text) => h("li", { class: "review__warn" }, icon("alert"), h("span", {}, text)))) : null,
    same ? h("p", { class: "link-state link-state--warn", "data-reuse": "" }, icon("alert"), h("span", {}, "This looks like a new ride. Saving replaces the trip record of this booking. Do not reuse a booking for a new ride.")) : null,
    same ? h("label", { class: "check" }, same, "This is the same ride") : null,
    unticked,
    check.drivers.length ? h("div", { class: "stack stack--tight" }, check.drivers.map((line) => h("p", { class: `link-state${line.tone === "warn" ? " link-state--warn" : ""}` }, icon(line.tone === "warn" ? "alert" : "check"), h("span", {}, line.text), line.call ? h("a", { class: "btn btn--ghost btn--sm", href: `tel:${line.call}` }, icon("phone"), "Call") : null))) : null,
    check.record ? null : check.manual ? h("p", { class: "small muted" }, "Manual booking. No email goes to the rider. Send the confirmation again on WhatsApp.") : check.email ? h("label", { class: "check" }, notify, "Email the rider the new details") : h("p", { class: "small muted" }, "No rider email on this booking. Call or text the rider."),
    box ? h("section", { class: "price-step", "aria-label": "Price" }, h("h3", { class: "price-step__title" }, "Price"), box.el) : null,
    check.owner_check ? h("p", { class: "link-state" }, icon("lock"), h("span", {}, "If the price changes, the owner will check it.")) : null,
    error,
    h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Back to the changes")),
  ], { returnTo, top: true });
  if (box) box.el.addEventListener("input", () => (error.textContent = ""));
  yes.addEventListener("click", async () => {
    error.textContent = "";
    if (unticked) unticked.textContent = "";
    if (same && !same.checked) {
      unticked.textContent = "Tick the box if this is the same ride.";
      same.focus();
      return;
    }
    const unpriced = Boolean(box && box.blank());
    const wrong = box && !unpriced ? box.problem() : "";
    if (wrong) return void (error.textContent = wrong);
    const release = busy(yes);
    try {
      const priced = box && !unpriced && (!box.keep() || Boolean(check.price.check));
      const out = await api("booking-save", { id: b.id, version: b.edit_version || 0, fields, notify: !check.record && check.email && notify.checked, ...(priced && { price: { ...box.value(), ...(allDone(b) && { confirm: true }) } }) });
      await release({ reset: false });
      s.close({ silent: true });
      closeSheets();
      const saved = out.saved;
      const message = saved.check ? "Saved. If the price changes, the owner will check it." : saved.record ? "Record fixed" : "Ride changed";
      draftWrite(b.id, 0, null);
      const news = saved.drivers || [];
      const times = [["date", "time"].some((key) => Object.hasOwn(fields, key)) ? 1 : 0, ["return_date", "return_time"].some((key) => Object.hasOwn(fields, key)) ? 2 : 0].filter(Boolean);
      const starts = Object.fromEntries((out.booking && Array.isArray(out.booking.legs) ? out.booking.legs : []).map((leg) => [leg.leg, leg.starts_at]));
      const pending = tellKeep(b.id, news, times, starts);
      const warns = [out.price && out.price.refused ? "Ride saved. Price not saved, check it again." : "", out.price ? mailNote(out.price) : "", out.price ? sentNote(out.price) || stoppedText(out.price, check.price) : "", UNSENT[saved.rider] || ""].filter(Boolean);
      const told = { id: b.id, b: { ...b, edit_version: saved.edit_version }, drivers: pending.filter((x) => news.some((y) => y.driver === x.driver)), warns, message };
      session.tell = told.drivers.length ? told : null;
      go(`#/booking/${b.id}`);
      if (!session.tell) tellLater(told);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "booking-changed") return freshEdit(b);
      closedText(error, err, `#/booking/${b.id}`);
      toast(errorText(err), { warn: true, quiet: true });
      yes.focus();
    }
  });
}

function mailOwed(b) {
  const letters = new Map();
  const owed = new Set();
  for (const e of b.events || []) {
    const d = e.kind === "updated" && e.detail;
    if (!d) continue;
    if (d.fields) letters.set(d.n, Array.isArray(d.legs) && d.legs.length ? d.legs : [1, 2]);
    else if (d.rider) {
      const legs = letters.get(d.n);
      letters.delete(d.n);
      if (d.rider === "sent") for (const n of legs || [1, 2]) owed.delete(n);
      else for (const n of legs || []) owed.add(n);
    }
  }
  return [...owed].some((n) => !b.legs.some((leg) => leg.leg === n && leg.status === "completed"));
}

function mailAgain(b, refresh) {
  const button = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, icon("mail"), "Email the new details again");
  button.addEventListener("click", async () => {
    const release = busy(button);
    try {
      const out = await api("booking-mail", { id: b.id, version: b.edit_version });
      await release();
      toast(out.rider === "sent" ? "Email sent to the rider" : "Email not sent", { warn: out.rider !== "sent" });
      refresh({ silent: true });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      toast(err.code === "already-sent" ? UNSENT["already-sent"] : errorText(err), { warn: true });
    }
  });
  return h("div", { class: "link-state link-state--warn", "data-key": "mail-again" }, icon("alert"), h("span", {}, "Email not sent"), button);
}

const STEP_TEXT = {
  check: (s) => `${s.who || "Dispatch"} changed the ride.${s.website_cents ? ` Website price now ${money(s.website_cents)}.` : ""}`,
  price: (s) => (s.manual_why === "not-collected" ? `Not collected, ${money(Math.abs(s.was_cents - s.paid_cents))}.${noteText(s.note)}` : s.role === "system" ? `Set to the website price, ${money(s.price_cents)}.${noteText(s.note)}` : `${s.who || "Owner"} set ${money(s.price_cents)}.`),
  "paid-outside": (s) => `Paid another way, ${money(Math.abs(s.paid_cents - s.was_cents))}.${noteText(s.note)}`,
  "refunded-outside": (s) => `Refunded another way, ${money(Math.abs(s.paid_cents - s.was_cents))}.${noteText(s.note)}`,
};
const noteText = (note) => (note ? ` ${note}${/[.!?]$/.test(note) ? "" : "."}` : "");
const SETTLED = ["paid-outside", "refunded-outside"];
const PAYMENT_TEXT = {
  link: (x) => (x.state === "paid" ? `Rider paid ${money(x.cents)}.` : x.state === "expired" ? `Pay link for ${money(x.cents)} expired. Not paid.` : x.state === "replaced" ? `Pay link for ${money(x.cents)} stopped. Not paid.` : x.state === "failed" ? `Pay link for ${money(x.cents)} not sent.` : x.mailed && x.mailed !== "sent" ? `Pay link for ${money(x.cents)} not emailed.` : `Pay link for ${money(x.cents)} sent.`),
  refund: (x) => (x.state === "refunded" ? `${money(x.cents)} refunded to the card.` : x.state === "failed" ? `Refund of ${money(x.cents)} not sent.` : `Refund of ${money(x.cents)} on its way.`),
};

function priceHistory(p, booking) {
  const manual = booking.source === "manual";
  const entry = (s) => manual && Date.parse(s.at) === Date.parse(booking.booked_at);
  const relinked = (s) => manual && s.kind === "price" && s.role === "owner" && s.price_cents === s.was_cents && p.payments.some((x) => x.kind === "link" && x.step === s.id && Date.parse(x.at) === Date.parse(s.at));
  const stepText = (s) => (s.kind === "check" && entry(s) ? `New booking by ${s.who || "dispatch"}.` : STEP_TEXT[s.kind](s));
  const payText = (x) => (manual && x.kind === "link" && x.state === "open" ? `Pay link for ${money(x.cents)} made.` : PAYMENT_TEXT[x.kind](x));
  const items = [...p.steps.filter((s) => !relinked(s)).map((s) => ({ at: s.at, text: stepText(s), who: SETTLED.includes(s.kind) || s.manual_why === "not-collected" ? s.who : "" })), ...p.payments.filter((x) => x.state !== "sending" || x.kind === "refund").map((x) => ({ at: x.done_at || x.at, text: payText(x) }))]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (!items.length) return null;
  return h("div", { class: "price-history" }, h("h3", { class: "price-step__title" }, "Price history"),
    h("ol", { class: "timeline" }, items.map((item) => h("li", { class: "event event--status" }, h("span", { class: "event__dot", "aria-hidden": "true" }), h("div", {}, h("b", {}, item.text), h("small", {}, h("time", { datetime: item.at }, when(item.at)), item.who ? `, ${item.who}` : ""))))));
}

function settleSheet(b, kind, refresh) {
  const p = b.money.price;
  const amount = h("input", { class: "input num", id: "settle-amount", inputmode: "decimal", autocomplete: "off", placeholder: "0.00", "data-autofocus": true });
  const note = h("input", { class: "input", id: "settle-note", maxlength: "200", autocomplete: "off" });
  const yes = h("button", { class: "btn", type: "button" }, "Save");
  const error = h("p", { class: "error-text", role: "alert" });
  const title = kind === "paid-outside" ? "Paid another way" : "Refunded another way";
  const linked = p.link && p.link.state === "open";
  const s = sheet(title, [
    h("p", { class: "muted" }, kind === "paid-outside" ? "Use this when the rider paid by cash, Zelle or another way." : "Use this when you gave money back outside Stripe."),
    kind === "refunded-outside" && b.state === "confirmed" && p.payment_intent && p.card_cents === 0 ? h("p", { class: "link-state link-state--warn", "data-no-cancel": "" }, icon("alert"), h("span", {}, "This does not cancel the ride. The card was refunded in full already, so a refund in Stripe cannot cancel it either. To cancel the ride, tap Cancel booking, keep fee.")) : null,
    linked ? h("p", { class: "link-state", "data-link-stops": "" }, icon("alert"), h("span", {}, `The pay link for ${money(p.link.cents)} stops.`)) : null,
    h("div", { class: "field" }, h("label", { class: "field__label", for: amount.id }, "Amount in dollars"), amount),
    h("div", { class: "field" }, h("label", { class: "field__label", for: note.id }, "Note"), note, h("span", { class: "field__hint" }, "Optional. Like Cash on the day.")),
    h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now")),
    error,
  ], { returnTo: () => document.querySelector(`[data-settle="${kind}"]`) });
  const tidy = () => {
    error.textContent = "";
    amount.removeAttribute("aria-invalid");
  };
  amount.addEventListener("input", tidy);
  const save = async (cents) => {
    const release = busy(yes);
    try {
      await api("price-settle", { id: b.id, version: p.version, kind, cents, note: note.value });
      await release({ reset: false });
      s.close({ silent: true });
      toast(linked ? "Saved. The pay link stopped." : "Saved", { warn: linked });
      refresh({ focus: `[data-settle="${kind}"]` });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      error.textContent = errorText(err);
    }
  };
  yes.addEventListener("click", () => {
    const cents = readCents(amount.value);
    tidy();
    if (!(cents > 0)) {
      error.textContent = Number.isNaN(cents) ? AMOUNT_TEXT : "Enter the amount in dollars.";
      amount.setAttribute("aria-invalid", "true");
      amount.focus();
      return;
    }
    if (kind !== "paid-outside" || cents <= p.owed_cents) return save(cents);
    const [heading, owes] = b.source === "manual" && !p.set ? ["No price yet", "This ride has no price yet."] : p.owed_cents > 0 ? ["More than the rider owes", `The rider owes ${money(p.owed_cents)}.`] : ["Nothing is owed", "The rider owes nothing."];
    askSheet(heading, `${owes} Save ${money(cents)}?`, "Save", () => save(cents));
  });
}

async function changePriceSheet(b, refresh, button) {
  const release = busy(button);
  let quote;
  try {
    quote = await api("price-quote", { id: b.id });
    await release();
  } catch (err) {
    if (err instanceof SignedOut) return expired(err);
    await release();
    return toast(errorText(err), { warn: true });
  }
  const box = priceBox(quote, { name: "pay-price" });
  const yes = h("button", { class: "btn", type: "button" }, "Save price");
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet("Change price", [box.el, h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Not now")), error], { returnTo: () => document.querySelector("[data-change-price]"), top: true });
  box.el.addEventListener("input", () => (error.textContent = ""));
  const send = async (confirm) => {
    const release2 = busy(yes);
    try {
      const out = await api("price-set", { id: b.id, ...box.value(), confirm });
      await release2({ reset: false });
      s.close({ silent: true });
      const failed = (out.sent || []).some((x) => x.state === "failed");
      const waiting = !failed && waitsLink(out);
      const unsent = mailNote(out);
      const stopped = stoppedText(out, quote);
      toast(out.kept ? "Price kept" : failed ? SAID_NO : waiting ? `Price saved. ${NO_ANSWER}` : unsent ? `Price saved. ${unsent}` : stopped ? `Price saved. ${stopped}` : "Price saved", { warn: failed || waiting || Boolean(unsent) || Boolean(stopped) });
      refresh({ focus: "[data-change-price]" });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release2();
      error.textContent = errorText(err);
    }
  };
  yes.addEventListener("click", () => {
    if (box.keep() && !quote.check) {
      s.close();
      return toast("Price kept");
    }
    error.textContent = box.problem();
    if (error.textContent) return;
    const owed = box.owed();
    if (!quote.completed || owed === 0) return send(false);
    const on = quote.auto && !quote.ready;
    const back = cardBack(quote, owed);
    const text = owed > 0 && on ? `This ride is done. Send the rider a pay link for ${money(owed)}?` : back ? `This ride is done. Refund ${money(back)} to the card?${restText(owed, back)}` : `This ride is done. ${money(Math.abs(owed))} is left to settle.`;
    askSheet("This ride is done", text, owed > 0 && on ? "Send pay link" : back ? "Refund" : "Save price", () => send(true));
  });
}

function priceBlock(b, refresh) {
  const p = b.money && b.money.price;
  if (!p || !pricesShown()) return null;
  const manual = b.source === "manual";
  const link = p.link;
  const texts = b.rider_texts || {};
  const relink = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-relink": "" }, !manual ? "Send a new pay link" : link && link.state === "expired" ? "Make a new pay link" : "Make pay link");
  relink.addEventListener("click", async () => {
    const release = busy(relink);
    try {
      const out = await api("price-link", { id: b.id, version: p.version });
      await release({ reset: false });
      const sent = out.sent || [];
      const open = sent.some((x) => x.state === "open");
      const unsent = mailNote(out);
      if (manual) toast(open ? "Pay link made. Send it to the rider." : sent.some((x) => x.state === "failed") ? "Stripe said no. No pay link was made." : "Stripe did not answer. Press Make pay link again.", { warn: !open });
      else toast(!open ? (sent.some((x) => x.state === "failed") ? "Stripe said no. No pay link was sent." : NO_ANSWER) : unsent ? `${unsent} Copy pay link and send it yourself.` : "Pay link sent", { warn: !open || Boolean(unsent) });
      refresh();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      toast(manual && err.code === "no-change" ? "Change price first, then make the pay link." : errorText(err), { warn: true });
    }
  });
  const change = h("button", { class: "btn btn--sm", type: "button", "data-change-price": "" }, "Change price");
  change.addEventListener("click", () => changePriceSheet(b, refresh, change));
  const settle = (kind, label) => h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-settle": kind, onclick: () => settleSheet(b, kind, refresh) }, label);
  const failed = p.failed;
  const unmailed = !manual && Boolean(link && link.mailed && link.mailed !== "sent");
  const waiting = !manual && Boolean(link && link.state === "sending");
  const stuck = waiting && !link.session && Date.now() - Date.parse(link.created_at) > 60000;
  const canLink = b.state === "confirmed" && p.set && p.owed_cents >= 50 && !p.check && (manual ? !(link && link.state === "open") : p.auto && !link && p.steps.some((s) => s.kind === "price" && s.state === "open"));
  const payWa = manual && texts.pay_whatsapp ? h("a", { class: "btn btn--sm wa", href: texts.pay_whatsapp, target: "_blank", rel: "noopener noreferrer", "data-pay-wa": "" }, icon("whatsapp", "icon--fill"), "Send pay link on WhatsApp") : null;
  return h("div", { class: "card__pad price-now", "data-key": "price-now" },
    h("div", { class: "money" },
      h("div", {}, h("span", {}, "Price now"), h("span", { class: "num" }, money(p.agreed_cents))),
      h("div", {}, h("span", {}, "Paid so far"), h("span", { class: "num" }, money(p.paid_cents)))),
    p.owed_cents ? h("p", { class: "link-state link-state--warn", "data-left": "" }, icon("alert"), h("span", {}, p.owed_cents > 0 ? `Left to settle: rider owes ${money(p.owed_cents)}` : `Left to settle: refund ${money(-p.owed_cents)}`)) : null,
    p.check && manual && !p.set ? h("p", { class: "link-state link-state--warn", "data-check": "" }, icon("edit"), h("span", {}, `${p.check.edit_version === 0 ? "New booking" : "Changed"} by ${p.check.who || "dispatch"} on ${when(p.check.at)}.${p.check.website_cents ? ` Website price now ${money(p.check.website_cents)}.` : ""} Set the price.`))
      : p.check ? h("p", { class: "link-state", "data-check": "" }, icon("edit"), h("span", {}, `Ride changed by ${p.check.who || "dispatch"} on ${when(p.check.at)}.${p.check.website_cents ? ` Website price now ${money(p.check.website_cents)}.` : ""} Check the price.`)) : null,
    link && link.state === "open" && manual ? h("div", { class: "stack stack--tight", "data-pay-link": "" },
      h("p", { class: "link-state" }, icon("clock"), h("span", {}, `Pay link made ${when(link.created_at)}. Not paid yet. It works until ${when(link.expires_at)}.`)),
      h("div", { class: "btn-row" }, payWa, link.url ? copyButton("Copy pay link", link.url, "Pay link copied", { cls: "btn btn--ghost btn--sm" }) : null),
      payWa ? null : h("p", { class: "small muted" }, "No rider mobile on this booking. Copy the pay link and send it yourself.")) : null,
    link && link.state === "open" && !manual ? h("div", { class: `link-state${unmailed ? " link-state--warn" : ""}` }, icon(unmailed ? "alert" : "clock"), h("span", {}, unmailed ? "Pay link not emailed. Copy pay link and send it yourself." : `Pay link sent ${when(link.created_at)}. Not paid yet.`), link.url ? copyButton("Copy pay link", link.url, "Pay link copied", { cls: "btn btn--ghost btn--sm" }) : null) : null,
    link && link.state === "sending" && manual ? h("p", { class: "link-state" }, icon("clock"), h("span", {}, "Stripe has not answered yet. Wait a minute, then press Make pay link.")) : null,
    waiting ? h("div", { class: "link-state link-state--warn", "data-pay-wait": "" }, icon("alert"), h("span", {}, stuck ? NO_ANSWER : p.auto ? "Stripe has not answered yet. Wait a minute, then press Send a new pay link." : "Stripe has not answered yet."), stuck && p.auto && p.owed_cents >= 50 ? relink : null) : null,
    link && link.state === "expired" ? h("div", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, "Pay link expired. Not paid."), p.auto && !manual && p.owed_cents >= 50 ? relink : null) : null,
    failed ? h("p", { class: "link-state link-state--warn", "data-failed": "" }, icon("alert"), h("span", {}, failed.error === "auto-off" ? "Refund not sent. Automatic was turned off." : `${failed.kind === "refund" ? "Refund" : "Pay link"} not sent. ${["timeout", "stripe"].includes(failed.error) ? "Stripe did not answer." : "Stripe said no."}`)) : null,
    canLink ? h("div", { class: "btn-row" }, relink) : null,
    h("div", { class: "btn-row price-now__actions" }, change, settle("paid-outside", "Paid another way"), settle("refunded-outside", "Refunded another way"),
      p.owed_cents > 0 && b.state === "confirmed" ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-settle": "not-collected", onclick: () => notCollectedSheet(b, refresh) }, "Not collected") : null),
    priceHistory(p, b));
}

const PRICE_LINES = {
  check: (x) => (x.source === "manual" && x.set === false ? `Trip ${x.ref}. ${x.entry ? "New booking" : "Changed"} by ${x.who || "dispatch"}. Set the price.` : `Trip ${x.ref}. Changed by ${x.who || "dispatch"}. Check the price.`),
  owed: (x) => `Trip ${x.ref}.${x.source === "manual" ? " Manual booking." : ""} Rider owes ${money(x.cents)}.`,
  expired: (x) => `Trip ${x.ref}. Rider owes ${money(x.cents)}.`,
  refund: (x) => `Trip ${x.ref}. Refund ${money(x.cents)}.`,
  failed: (x) => `Trip ${x.ref}. ${x.payment === "link" ? "Pay link" : "Refund"} not sent.`,
};

function pricesToday(board) {
  const list = Array.isArray(board.prices) ? board.prices : [];
  if (!list.length || !pricesShown()) return null;
  const total = Math.max(list.length, Number(list[0].rides) || 0);
  return h("section", { class: "section", "aria-labelledby": "h-prices", "data-key": "sec-prices" },
    h("div", { class: "section__head" }, h("h2", { id: "h-prices" }, "Prices to check"), h("span", { class: "count" }, total > list.length ? `${list.length} of ${plural(total, "ride")}` : plural(list.length, "ride"))),
    h("ul", { class: "card price-todo", role: "list" }, list.map((x) => h("li", { "data-key": `p-${x.booking_id}` }, h("a", { class: "price-todo__row", href: `#/booking/${x.booking_id}` }, icon(x.kind === "failed" || x.kind === "refund" ? "alert" : "edit"), h("span", {}, PRICE_LINES[x.kind](x)), icon("chevron", "icon--right"))))));
}

const AUTO_TEXT = {
  on: "When you raise a ride's price, the rider gets a pay link by email. When you lower it, the card is refunded. Never more than the rider paid.",
  off: "Nothing is charged or refunded. The ride shows what is left to settle.",
};

function autoCard(state) {
  if (!state) return null;
  const toggle = h("input", { type: "checkbox", class: "switch", role: "switch", id: "auto-switch", checked: state.auto, disabled: Boolean(state.ready) && !state.auto });
  const text = h("p", { class: "muted", "data-auto-text": "" }, state.auto ? AUTO_TEXT.on : AUTO_TEXT.off);
  const error = h("p", { class: "error-text", role: "alert" });
  const notesOf = () => [
    state.ready ? h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, "Stripe is not set up, so Automatic is off.")) : null,
    !state.auto && state.off_reason === "stripe-permission" ? h("p", { class: "link-state link-state--warn" }, icon("alert"), h("span", {}, "Automatic was turned off because Stripe refused a refund. Ask Ali to check the Stripe key.")) : null,
  ].filter(Boolean);
  let notes = notesOf();
  const paint = () => {
    toggle.checked = state.auto;
    text.textContent = state.auto ? AUTO_TEXT.on : AUTO_TEXT.off;
    for (const note of notes) note.remove();
    notes = notesOf();
    error.before(...notes);
  };
  toggle.addEventListener("change", async () => {
    error.textContent = "";
    const want = toggle.checked;
    toggle.disabled = true;
    try {
      Object.assign(state, await api("price-auto-save", { auto: want, version: state.version }));
      paint();
      toast(state.auto ? "Automatic is on" : "Automatic is off");
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (["settings-changed", "no-change"].includes(err.code)) {
        try {
          Object.assign(state, await api("price-auto"));
        } catch (again) {
          if (again instanceof SignedOut) return expired(again);
        }
      }
      paint();
      error.textContent = errorText(err);
    } finally {
      toggle.disabled = Boolean(state.ready) && !state.auto;
    }
  });
  return h("section", { class: "card auto-card", "aria-labelledby": "h-auto", "data-key": "auto-card" },
    h("div", { class: "card__head" }, h("h2", { id: "h-auto" }, "Price changes on a ride")),
    h("div", { class: "card__pad stack stack--tight" }, h("label", { class: "check" }, toggle, "Automatic"), text, notes, error));
}

const GPS_TEXT = {
  on: "Every driver page shares location from On the Way to Ride completed, and its steps need location on. Rides where the rider turned tracking off share nothing. Riders see their car during the ride.",
  off: "Driver pages do not share location, and nothing is saved. They still remind the driver to share his WhatsApp live location.",
};

const TRACK_FREE_APP = "It is a free app that keeps sending the location when the driver uses Google Maps or locks the phone.";
const TRACK_TEXT = {
  required: `${TRACK_FREE_APP} On the Way stays locked on a driver's ride page until his app sends. You or a dispatcher can let one ride go without it, on the booking. Rides on your own name do not need it.`,
  all: "The ride page shows each driver how to set up the app. No step waits for it.",
  some: "The app is not required. Only drivers you turned it on for see it.",
  gps: "Turn on Live GPS first.",
};

function trackerPart(state, gps, error) {
  const box = h("div", { class: "stack stack--tight", "data-tracker-part": "" });
  const save = async (toggle, op, done) => {
    error.textContent = "";
    toggle.disabled = true;
    try {
      Object.assign(state, await api(op, { on: toggle.checked }));
      toast(done());
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      error.textContent = errorText(err);
    }
    paint(toggle.id);
  };
  const paint = (focus = "") => {
    const must = h("input", { type: "checkbox", class: "switch", role: "switch", id: "tracker-required", checked: state.required, disabled: !gps.on, "aria-describedby": "tracker-text" });
    must.addEventListener("change", () => save(must, "tracker-required-save", () => (state.required ? "Tracker app is required" : "Tracker app is not required")));
    const all = state.required ? null : h("input", { type: "checkbox", class: "switch", role: "switch", id: "tracker-all", checked: state.on, disabled: !gps.on, "aria-describedby": "tracker-text" });
    if (all) all.addEventListener("change", () => save(all, "tracker-setting-save", () => (state.on ? "Tracker app is offered to every driver" : "Tracker app is not offered to every driver")));
    const names = (list) => listWords(list.map((d) => d.name));
    const have = state.drivers - state.missing.length - state.other.length;
    const who = gps.on && (state.required || state.on) ? ` ${have} of ${plural(state.drivers, "driver")} ${have === 1 ? "has" : "have"} it.${state.missing.length ? ` Not yet: ${names(state.missing)}.` : ""}${state.other.length ? ` Uses it for another company: ${names(state.other)}.` : ""}` : "";
    box.replaceChildren(h("label", { class: "check" }, must, "Tracker app required"), ...(all ? [h("label", { class: "check" }, all, "Offer the tracker app to every driver")] : []),
      h("p", { class: "muted", id: "tracker-text", "data-tracker-text": "" }, !gps.on ? TRACK_TEXT.gps : `${state.required ? TRACK_TEXT.required : state.on ? TRACK_TEXT.all : TRACK_TEXT.some}${who}`));
    if (focus) (box.querySelector(`#${focus}`) || must).focus({ preventScroll: true });
  };
  paint();
  return { box, paint };
}

function gpsCard(state, tracker = null) {
  if (!state) return null;
  const toggle = h("input", { type: "checkbox", class: "switch", role: "switch", id: "gps-switch", checked: state.on, "aria-describedby": "gps-text" });
  const text = h("p", { class: "muted", id: "gps-text", "data-gps-text": "" }, state.on ? GPS_TEXT.on : GPS_TEXT.off);
  const error = h("p", { class: "error-text", role: "alert" });
  const app = tracker ? trackerPart(tracker, state, error) : null;
  const paint = () => {
    toggle.checked = state.on;
    text.textContent = state.on ? GPS_TEXT.on : GPS_TEXT.off;
    if (app) app.paint();
  };
  toggle.addEventListener("change", async () => {
    error.textContent = "";
    const want = toggle.checked;
    toggle.disabled = true;
    try {
      Object.assign(state, await api("gps-setting-save", { on: want, version: state.version }));
      paint();
      toast(state.on ? "Live GPS is on" : "Live GPS is off");
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (["settings-changed", "no-change"].includes(err.code)) {
        try {
          Object.assign(state, await api("gps-setting"));
        } catch (again) {
          if (again instanceof SignedOut) return expired(again);
        }
      }
      paint();
      error.textContent = errorText(err);
    } finally {
      toggle.disabled = false;
    }
  });
  return h("section", { class: "card section", "aria-labelledby": "h-gps", "data-key": "gps-card" },
    h("div", { class: "card__head" }, h("h2", { id: "h-gps" }, "Driver location")),
    h("div", { class: "card__pad stack stack--tight" }, h("label", { class: "check" }, toggle, "Live GPS for all rides"), text, app ? app.box : null, error));
}

const WATCH_MAIL = {
  on: "One email about 1 hour before pickup when a ride has no driver or the driver is not on the way. It goes to your owner emails.",
  off: "No email. The red flags still show on Watch.",
};

function watchCard(state, drivers) {
  if (!state) return null;
  const toggle = h("input", { type: "checkbox", class: "switch", role: "switch", id: "watch-switch", checked: state.mail, "aria-describedby": "watch-text" });
  const text = h("p", { class: "muted", id: "watch-text" }, state.mail ? WATCH_MAIL.on : WATCH_MAIL.off);
  const mine = state.driver ? state.driver.id : "";
  const list = mine && !drivers.some((d) => d.id === mine) ? [...drivers, state.driver] : drivers;
  const select = h("select", { class: "select", id: "watch-self", "aria-describedby": "watch-self-text" }, h("option", { value: "" }, "Nobody"), list.map((d) => h("option", { value: d.id, selected: d.id === mine }, d.name)));
  const error = h("p", { class: "error-text", role: "alert" });
  const save = async (input, data, done) => {
    error.textContent = "";
    input.disabled = true;
    try {
      Object.assign(state, await api("watch-setting-save", data));
      toast(done());
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      error.textContent = errorText(err);
    } finally {
      input.disabled = false;
      toggle.checked = state.mail;
      text.textContent = state.mail ? WATCH_MAIL.on : WATCH_MAIL.off;
      select.value = state.driver ? state.driver.id : "";
    }
  };
  toggle.addEventListener("change", () => save(toggle, { mail: toggle.checked }, () => (state.mail ? "Late ride email is on" : "Late ride email is off")));
  select.addEventListener("change", () => save(select, { driver: select.value || null }, () => "Saved"));
  return h("section", { class: "card section", "aria-labelledby": "h-watch", "data-key": "watch-card" },
    h("div", { class: "card__head" }, h("h2", { id: "h-watch" }, "Dispatch watch")),
    h("div", { class: "card__pad stack stack--tight" }, h("label", { class: "check" }, toggle, "Email me when a ride is late or has no driver"), text,
      h("div", { class: "field" }, h("label", { class: "field__label", for: "watch-self" }, "When you drive yourself, you are"), select, h("span", { class: "field__hint", id: "watch-self-text" }, "A ride you take yourself gives no alerts.")), error));
}

const legOfFocus = (key) => (/data-focus="leg(\d)-/.exec(key || "") || [])[1] || "";

function patchDetail(root, kids, { focus = "", key = "" } = {}) {
  const out = { added: [], removed: [], replaced: [], kept: [] };
  flip(root.querySelectorAll(".card, .hero"), () => reconcile(root, kids, out));
  for (const [prev, next] of out.replaced) {
    if (!next.matches(".leg")) continue;
    const was = prev.querySelector(".leg__head .chip");
    const now = next.querySelector(".leg__head .chip");
    if (was && now && was.textContent !== now.textContent) now.classList.add("chip-in");
    if (!prev.querySelector(".person")) for (const el of next.querySelectorAll(":scope > .person, :scope > .stepper, :scope > .leg__actions")) el.classList.add("row-in");
  }
  for (const [, added] of out.kept) {
    for (const node of added) {
      if (node.matches("svg.icon")) node.classList.add("mark-in");
      else if (node.matches("time")) node.classList.add("chip-in");
    }
    for (const [el, before] of added.changed) if (el.matches(".step--now") && !/\bstep--now\b/.test(before)) el.classList.add("is-entering");
  }
  if (key || focus) {
    const n = legOfFocus(focus) || legOfFocus(key);
    const safe = ":not([data-link]):not([data-code])";
    refocus(root, key, focus, n && `[data-focus="leg${n}-finish"]`, n && `.leg[data-leg="${n}"] [data-focus]${safe}`, `.leg [data-focus]${safe}`, ".leg a");
  }
  watchLive(root);
}

async function bookingView(ctx, { id }) {
  const main = ctx.view;
  cache.drivers = null;
  const load = () => Promise.all([api("booking", { id }), driverOptions().catch((err) => {
    if (err instanceof SignedOut) throw err;
    return [];
  })]);
  const [b, drivers] = await load();
  if (ctx.mine !== renderToken) return;
  let ticket = 0;
  let relock = 0;
  const refresh = async ({ focus = "", silent = false } = {}) => {
    const mine = ++ticket;
    const key = focusKey();
    try {
      const [fresh, people] = await load();
      if (mine !== ticket || ctx.mine !== renderToken) return;
      patchDetail(main, detailBody(fresh, people, refresh), { focus, key });
      lockAt(fresh);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      if (!silent) toast(errorText(err), { warn: true });
    }
  };
  const tick = () => {
    if (document.hidden || openSheet() || main.querySelector(".leg > .reveal:not([hidden])") || [...main.querySelectorAll(".assign select")].some((el) => el.value) || ctx.mine !== renderToken) return;
    refresh({ silent: true });
  };
  const lockAt = (x) => {
    clearTimeout(relock);
    const left = (x.legs || []).map((l) => Date.parse(l.sheet_unlocked_until) - Date.now()).filter((ms) => ms > 0);
    relock = left.length ? setTimeout(tick, Math.min(Math.min(...left) + 1000, 2147483000)) : 0;
  };
  fill(main, ...detailBody(b, drivers, refresh));
  lockAt(b);
  const asked = route().query;
  if (asked.has("pick")) history.replaceState(null, "", `#/booking/${id}`);
  const pickBox = asked.has("pick") ? main.querySelector(`.leg[data-leg="${asked.get("leg") === "2" ? 2 : 1}"]`) : null;
  const picked = pickBox && [...pickBox.querySelectorAll(".assign select")].find((el) => [...el.options].some((o) => o.value === asked.get("pick")));
  const told = session.tell && session.tell.id === id ? session.tell : null;
  if (told) session.tell = null;
  await commit(ctx, () => {
    document.title = `Trip ${b.ref} | NYC LUX RIDE Dispatch`;
    watchLive(main);
    if (picked) {
      ctx.focus = false;
      if (picked.closest(".reveal[hidden]")) pickBox.querySelector("[data-change-driver]").click();
      picked.value = asked.get("pick");
      picked.dispatchEvent(new Event("change", { bubbles: true }));
      picked.focus({ preventScroll: true });
      picked.scrollIntoView({ block: "center" });
    }
    if (told && ctx.mine === renderToken) tellSheet(told.b, told.drivers, told.warns);
  });
  session.refresh = tick;
  session.teardown = () => clearTimeout(relock);
  poll = setInterval(tick, 30000);
}

const stampText = (value) => {
  if (!value || Number.isNaN(at(value).getTime())) return "";
  const part = Object.fromEntries(formats.stamp.formatToParts(at(value)).map(({ type, value: text }) => [type, text]));
  return `${part.month}/${part.day}/${part.year} ${part.hour}:${part.minute} ${part.dayPeriod} ${part.timeZoneName}`;
};
const tripStamp = (timeline, status) => (Array.isArray(timeline) ? timeline.find((entry) => entry.status === status) : null) || null;
const tripTime = (stamp) => (stamp ? `${stampText(stamp.at)}${stamp.by === "dispatch" ? ", by dispatch" : ""}` : "");

function tripService(t) {
  if (t.service === "hourly") return t.hours ? `${SERVICE.hourly}, ${plural(t.hours, "hour")}` : SERVICE.hourly;
  if (!t.airport || !(t.service === "airport" || /-airport$/.test(t.direction || ""))) return SERVICE[t.service] || "";
  const toAirport = (t.direction === "to-airport" || t.direction === "to") !== (t.leg === 2);
  const name = airportName(t.airport, toAirport ? t.to : t.from);
  return name ? `${SERVICE.airport}, ${toAirport ? "to" : "from"} ${name}` : SERVICE.airport;
}

function tripPlace(t, end) {
  const found = t.addresses && t.addresses[end];
  if (!found || !found.address) return place(t[end]);
  return [found.name ? h("span", { class: "trip-sheet__place" }, found.name) : null, h("span", { class: "trip-sheet__addr" }, place(found.address))];
}

function tripSheet(t) {
  const row = (label, value, { key = false, end = "", wide = false } = {}) => {
    if (value === null || value === undefined || value === "") return null;
    const terminal = end ? terminalText(t, end) : "";
    return h("div", { class: `trip-sheet__row${wide ? " trip-sheet__row--wide" : ""}` }, h("dt", {}, label), h("dd", { class: key ? "num trip-sheet__key" : "" }, value), terminal ? h("dd", { class: "trip-sheet__term" }, terminal) : null);
  };
  const box = (title, ...rows) => (rows.some(Boolean) ? h("section", { class: "trip-sheet__box" }, h("h2", {}, title), h("dl", {}, rows)) : null);
  return h("article", { class: "trip-sheet", "aria-labelledby": "trip-title" },
    h("header", { class: "trip-sheet__head" },
      h("h1", { class: "title", id: "trip-title", tabindex: "-1" }, "Trip sheet"),
      h("p", { class: "trip-sheet__line" }, "Prearranged ride"),
      ["refunded", "cancelled"].includes(t.state) ? h("p", { class: "trip-sheet__line" }, offWord(t)) : null,
      t.livemode === false ? h("p", { class: "trip-sheet__line" }, "Test booking") : null),
    box("Trip",
      row("Trip number", t.leg === 2 ? `${t.ref}, return ride` : t.ref, { key: true }),
      row("Scheduled pickup", stampText(t.starts_at)),
      row("On location", tripTime(tripStamp(t.timeline, "arrived"))),
      row("Picked up", tripTime(tripStamp(t.timeline, "onboard"))),
      row("Dropped off", tripTime(tripStamp(t.timeline, "completed"))),
      row("Passenger name", t.passenger || t.rider),
      row("From", tripPlace(t, "from"), { end: "from", wide: true }),
      row("Stop 1", tripPlace(t, "stop1"), { wide: true }),
      row("Stop 2", tripPlace(t, "stop2"), { wide: true }),
      row("To", t.to ? tripPlace(t, "to") : "As directed", { end: t.to ? "to" : "", wide: true })),
    box("Driver",
      row("Driver", t.driver),
      row("Driver TLC license", t.tlc, { key: true }),
      row("Plate", t.plate || "Not saved", { key: Boolean(t.plate) }),
      row("Car", t.car_line || t.vehicle)),
    box("Details",
      row("Service", tripService(t)),
      row("Class booked", t.car_line ? t.vehicle : ""),
      row("Booked", stampText(t.booked_at)),
      row("Passengers", t.passengers ? String(t.passengers) : ""),
      row("Flight", t.flight),
      row("Bags", t.bags),
      row("Child seats", t.child_seats),
      row("Pets", t.dogs)),
    h("p", { class: "trip-sheet__foot small muted" }, `Printed ${stampText(new Date())}`));
}

async function tripView(ctx, { id }) {
  const main = ctx.view;
  const n = route().parts[3] === "2" ? 2 : 1;
  const b = await api("booking", { id });
  if (ctx.mine !== renderToken) return;
  const leg = (b.legs || []).find((item) => item.leg === n);
  const back = h("a", { class: "back", href: `#/booking/${id}` }, icon("chevron"), "Booking");
  if (!leg || !leg.assignment_id) {
    fill(main, back, empty("No trip sheet yet", "Assign a driver to this ride first. The trip sheet follows the driver.", { glyph: "case" }));
    await commit(ctx);
    return;
  }
  const t = await api("trip-record", { assignment: leg.assignment_id });
  if (ctx.mine !== renderToken) return;
  const pdf = () => window.tripPdf(main.querySelector(".trip-sheet"), `Trip sheet ${t.ref}${t.leg === 2 ? " return" : ""}`, `Saved as PDF ${stampText(new Date())}`);
  fill(main, back,
    h("div", { class: "trip-actions" },
      h("button", { class: "btn", type: "button", "data-print": "", onclick: () => window.print() }, icon("doc"), "Print"),
      h("button", { class: "btn btn--ghost", type: "button", "data-pdf": "", onclick: pdf }, icon("doc"), "Save trip sheet (PDF)"),
      h("p", { class: "small muted" }, "Print it or save it as a PDF to send to the TLC or the police.")),
    tripSheet(t));
  await commit(ctx, () => {
    document.title = `Trip sheet ${t.ref}${t.leg === 2 ? " return" : ""}`;
  });
}

function detailBody(b, drivers, refresh) {
  const roundTrip = b.legs.length > 1;
  const legOf = Object.fromEntries(b.events.filter((e) => e.kind === "assigned" && e.detail).map((e) => [e.assignment_id, e.detail.leg]));
  const rider = b.passenger_name && b.passenger_name !== b.rider_name ? b.passenger_name : b.rider_name;
  const riderPhone = b.passenger_phone || b.rider_phone;
  const stops = [b.stop1_text, b.stop2_text].filter(Boolean);
  const routeList = h("ol", { class: "route" },
    h("li", {}, h("small", {}, b.service === "hourly" ? "Start" : "Pickup"), place(b.from_text) || "To be confirmed", terminalLine(b, "from")),
    stops.map((stop, i) => h("li", { class: "route__stop" }, h("small", {}, `Stop ${i + 1}`), place(stop))),
    b.service === "hourly" && !b.to_text ? null : h("li", {}, h("small", {}, "Drop-off"), place(b.to_text) || "As directed", terminalLine(b, "to")));
  const ownBack = b.return_at && b.return_from_text && b.return_to_text;
  const backList = ownBack ? h("ol", { class: "route route--back", "data-return-route": "" },
    h("li", {}, h("small", {}, "Return pickup"), place(b.return_from_text)), h("li", {}, h("small", {}, "Return drop-off"), place(b.return_to_text))) : null;
  const track = (label, flight) => h("a", { class: "btn btn--quiet btn--sm", href: flightLink(flight), target: "_blank", rel: "noopener noreferrer" }, icon("plane-arrive"), label);
  const tracks = [b.flight ? track("Track flight", b.flight) : null, b.return_at && b.return_flight ? track("Track return flight", b.return_flight) : null].filter(Boolean);
  const contactBy = CONTACT[b.contact_by] || b.contact_by;
  const activity = activityOf(b);
  return [
    h("a", { class: "back", href: session.list }, icon("chevron"), "Bookings"),
    h("div", { class: "detail" },
      h("div", { class: "stack" },
        h("section", { class: "hero", "data-key": "hero" },
          h("div", {}, h("span", { class: "eyebrow" }, `Trip ${b.ref}`), h("h1", { class: "hero__when", tabindex: "-1" }, when(b.pickup_at)), h("p", { class: "hero__sub" }, [serviceText(b), b.vehicle_name].filter(Boolean).join(", ")),
            canEdit() && b.state === "confirmed" ? h("a", { class: "btn btn--sm hero__edit", href: `#/booking/${b.id}/edit`, "data-edit": "" }, icon("edit"), allDone(b) ? "Fix the record" : "Edit ride") : null),
          h("div", { class: "chips" },
            ["refunded", "cancelled"].includes(b.state) ? h("span", { class: "chip chip--refunded" }, offWord(b)) : b.source === "manual" ? null : h("span", { class: "chip" }, icon("check"), "Paid"),
            b.source === "manual" ? h("span", { class: "chip" }, icon("tag"), "Manual booking") : null,
            b.source === "manual" && PAY_TEXT[b.pay_method] ? h("span", { class: "chip" }, PAY_TEXT[b.pay_method]) : null,
            roundTrip ? h("span", { class: "chip" }, "Round trip") : null,
            b.short_notice ? h("span", { class: "chip" }, icon("clock"), "Short notice") : null,
            b.twins && b.twins.length ? h("span", { class: "chip chip--open" }, icon("alert"), "Possible duplicate") : null,
            b.livemode ? null : h("span", { class: "chip" }, "Test booking"))),
        trackingNote(b),
        twinNote(b),
        canEdit() && b.edit_version && mailOwed(b) ? mailAgain(b, refresh) : null,
        h("section", { class: "card", "aria-labelledby": "h-driver", "data-key": "driver" },
          h("div", { class: "card__head" }, h("h2", { id: "h-driver" }, roundTrip ? "Drivers" : "Driver")),
          h("div", { class: "card__pad" }, b.legs.map((leg) => legPanel(b, leg, drivers, refresh)))),
        h("section", { class: "card", "aria-labelledby": "h-route", "data-key": "route" },
          h("div", { class: "card__head" }, h("h2", { id: "h-route" }, "Route"), h("a", { class: "btn btn--quiet btn--sm", href: mapsUrl(b.from_text, b.to_text || b.from_text, stops), target: "_blank", rel: "noopener noreferrer" }, icon("pin"), "Map")),
          h("div", { class: "card__pad" }, routeList, backList)),
        h("section", { class: "card", "aria-labelledby": "h-rider", "data-key": "rider" },
          h("div", { class: "card__head" }, h("h2", { id: "h-rider" }, "Rider"), contactBy ? h("span", { class: "small muted" }, `Prefers ${contactBy}`) : null),
          h("div", { class: "card__pad stack stack--tight" },
            h("div", { class: "person" }, h("span", { class: "avatar avatar--lg", "aria-hidden": "true" }, initials(rider)),
              h("div", {}, h("b", {}, rider || "Rider"), h("span", { class: "num" }, phoneText(riderPhone)),
                b.passenger_name && b.passenger_name !== b.rider_name ? h("span", {}, `Booked by ${b.rider_name}`) : null)),
            h("div", { class: "contact" }, contactButtons(riderPhone, riderPhone),
              b.rider_email ? h("a", { class: "btn btn--ghost btn--sm", href: `mailto:${b.rider_email}` }, icon("mail"), "Email") : null),
            confirmRow(b),
            trackingOff(b, refresh))),
        h("section", { class: "card", "aria-labelledby": "h-trip", "data-key": "trip" },
          h("div", { class: "card__head" }, h("h2", { id: "h-trip" }, "Trip details"), tracks.length ? h("div", { class: "card__links" }, tracks) : null),
          h("div", { class: "card__pad stack stack--tight" },
            facts([
              ["Passengers", b.passengers], ["Bags", b.bags], ["Child seats", b.child_seats], ["Pets", b.dogs], ["Flight", b.flight],
              ["Return flight", b.return_flight], ["Return pickup", b.return_at ? when(b.return_at) : ""], ["Return route", ownBack ? `${place(b.return_from_text)} to ${place(b.return_to_text)}` : ""], ["Booked hours", b.service === "hourly" && b.hours ? plural(b.hours, "hour") : ""],
              ["Meet and greet sign", b.meet_greet ? b.sign_name || "Yes" : ""], ["Booked", when(b.booked_at)],
            ]),
            b.notes ? h("p", { class: "note" }, icon("edit"), h("span", {}, b.notes)) : null))),
      h("div", { class: "detail__side" },
        paymentCard(b.money, b, refresh),
        h("section", { class: "card", "aria-labelledby": "h-activity", "data-key": "activity" },
          h("div", { class: "card__head" }, h("h2", { id: "h-activity" }, "Activity"), h("span", { class: "count" }, plural(activity.length, "entry", "entries"))),
          h("div", { class: "card__pad" }, h("ol", { class: "timeline" }, [...activity].reverse().map((e) => eventRow(e, roundTrip, legOf))))))),
  ];
}

function tlcChip(d) {
  const days = tlcDays(d);
  if (days === null) return null;
  if (days < 0) return h("span", { class: "chip chip--refunded" }, "TLC expired");
  if (days <= 30) return h("span", { class: "chip chip--open" }, `TLC ends ${dateOnly(d.tlc_expires)}`);
  return null;
}

const pdfChip = (d) => (isOwner() && d.pdf_allowed === true ? h("span", { class: "chip" }, icon("doc"), "Can save PDF") : null);

function driverCard(d) {
  return h("a", { class: `persona${d.active ? "" : " persona--off"}`, href: `#/driver/${d.id}`, "data-key": `driver-${d.id}` },
    h("div", { class: "person" }, h("span", { class: `avatar avatar--lg${d.active ? "" : " avatar--off"}`, "aria-hidden": "true" }, initials(d.name)),
      h("div", {}, h("b", {}, d.name), h("span", { class: "num" }, phoneText(d.phone)), h("span", { class: "num" }, `TLC ${d.tlc_license}`), h("span", { "data-car-line": "" }, d.car_line || "No car saved"), d.plate ? h("span", { class: "num" }, `Plate ${d.plate}`) : null)),
    h("div", { class: "chips" },
      d.active ? null : h("span", { class: "chip chip--inactive" }, "Turned off"),
      tlcChip(d),
      d.whatsapp ? h("span", { class: "chip wa" }, icon("whatsapp", "icon--fill"), "WhatsApp") : null,
      pdfChip(d),
      d.next && LIVE.includes(d.next.status) ? h("span", { class: "chip chip--onboard chip--live" }, "On a ride") : null),
    h("div", { class: "persona__foot" },
      h("span", {}, h("b", {}, d.trips), ` ${d.trips === 1 ? "trip" : "trips"} done`),
      d.next ? h("span", {}, "Next ", h("b", {}, `${shortWhen(d.next.starts_at)} ${time(d.next.starts_at)}`)) : h("span", {}, "No rides booked")));
}

async function driversView(ctx, { query }) {
  const main = ctx.view;
  let showAll = query.get("all") === "1";
  const filters = { q: (query.get("q") || "").slice(0, 80) };
  const grid = h("div", { class: "people" });
  const count = h("span", { class: "count", role: "status" });
  const bar = h("span", { class: "busy-bar", "aria-hidden": "true" });
  const bare = h("div", { "data-no-car-slot": "" });
  const askCars = (list) => {
    const open = filters.q ? [] : list.filter((d) => d.active && !d.car_line);
    fill(bare, open.length ? h("section", { class: "notice notice--info reassign", "aria-labelledby": "h-no-car", "data-no-car": "" }, icon("chauffeur"),
      h("div", {}, h("h2", { id: "h-no-car" }, `${plural(open.length, "driver")} ${open.length === 1 ? "has" : "have"} no car yet`),
        h("p", {}, "Add the year, make, model and color. Then the driver list on a booking shows who has the right car, and the rider sees which car is coming."),
        h("ul", { class: "no-car" }, open.map((d) => h("li", {}, h("a", { class: "link", href: carEdit(d.id, "drivers") }, d.name)))))) : null);
  };
  const cards = (list) => (list.length
    ? list.map(driverCard)
    : [empty(filters.q ? "No driver found" : showAll ? "No drivers yet" : "No active drivers", filters.q ? `Nothing found for "${filters.q}". Try a name, phone, TLC number, plate or one word of the car.` : "Add a driver once. Their profile stays for every booking.", {
      glyph: "chauffeur",
      action: filters.q ? null : h("a", { class: "btn", href: "#/drivers/new" }, icon("plus"), "Add driver"),
    })]);
  const idle = () => {
    grid.classList.remove("is-stale");
    grid.removeAttribute("aria-busy");
    bar.classList.remove("is-on");
  };
  const keep = () => {
    if (route().parts.join("/") !== "drivers") return;
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (showAll) params.set("all", "1");
    history.replaceState(null, "", `#/drivers${params.size ? `?${params}` : ""}`);
  };
  let ticket = 0;
  const load = async () => {
    const mineSearch = ++ticket;
    grid.setAttribute("aria-busy", "true");
    const dim = pending(() => {
      grid.classList.add("is-stale");
      bar.classList.add("is-on");
    });
    try {
      const list = await api("drivers", { q: filters.q, all: showAll });
      await dim();
      if (mineSearch !== ticket || ctx.mine !== renderToken) return;
      patch(grid, cards(list), {
        after: () => {
          count.textContent = plural(list.length, "driver");
          askCars(list);
          idle();
          watchLive(grid);
        },
      });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await dim();
      if (mineSearch !== ticket || ctx.mine !== renderToken) return;
      patch(grid, [empty("Could not load drivers", errorText(err), { glyph: "alert", error: true, action: againButton(err, () => load()) })], { after: idle });
    }
  };
  let timer = 0;
  const search = h("input", {
    class: "input", type: "search", name: "q", autocomplete: "off", enterkeyhint: "search", placeholder: "Name, phone, car or plate", "aria-label": "Search drivers", value: filters.q,
    oninput: (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (ctx.mine !== renderToken || route().parts.join("/") !== "drivers") return;
        filters.q = event.target.value.trim().slice(0, 80);
        keep();
        load();
      }, 250);
    },
  });
  const toggle = h("input", { type: "checkbox", class: "switch", role: "switch", checked: showAll, onchange: (event) => {
    clearTimeout(timer);
    filters.q = search.value.trim().slice(0, 80);
    showAll = event.target.checked;
    keep();
    load();
  } });
  const list = await api("drivers", { q: filters.q, all: showAll });
  if (ctx.mine !== renderToken) return;
  count.textContent = plural(list.length, "driver");
  askCars(list);
  fill(grid, cards(list));
  fill(main,
    h("div", { class: "page-head" },
      h("div", {}, h("span", { class: "eyebrow" }, "Saved profiles"), h("h1", { class: "title", tabindex: "-1" }, "Drivers")),
      h("a", { class: "btn", href: "#/drivers/new" }, icon("plus"), "Add driver")),
    h("div", { class: "toolbar" },
      h("form", { class: "search", role: "search", onsubmit: (event) => event.preventDefault() }, icon("search"), search),
      h("div", { class: "filters" },
        h("label", { class: "check" }, toggle, "Show turned off drivers"),
        count),
      bar),
    bare, grid);
  await commit(ctx, () => watchLive(main));
}

function tripRow(t) {
  const unclosed = !["completed", "cancelled"].includes(t.status) && !["refunded", "cancelled"].includes(t.state) && Boolean(t.ends_at) && Date.parse(t.ends_at) <= Date.now();
  const state = t.status === "cancelled" ? "cancelled" : ["refunded", "cancelled"].includes(t.state) ? "refunded" : unclosed ? "unclosed" : t.status;
  return h("a", { class: `ride${state === "completed" ? " ride--done" : LIVE.includes(state) ? " ride--live" : ""}`, href: `#/booking/${t.booking_id}` },
    h("span", { class: "ride__time" }, h("b", {}, clock(t.starts_at)), h("span", {}, shortWhen(t.starts_at))),
    h("span", { class: "ride__route" },
      h("span", { class: "ride__line" }, h("i", { class: "dot", "aria-hidden": "true" }), h("span", {}, place(t.from) || "Pickup")),
      h("span", { class: "ride__line" }, h("i", { class: "dot dot--to", "aria-hidden": "true" }), h("span", {}, place(t.to) || "By the hour")),
      h("span", { class: "ride__meta" }, h("span", {}, h("b", {}, t.rider)), t.vehicle ? h("span", {}, t.vehicle) : null, h("span", { class: "num" }, `#${t.ref}${t.leg === 2 ? " return" : ""}`))),
    h("span", { class: "ride__side" },
      state === "cancelled" ? h("span", { class: "chip chip--cancelled" }, "Taken off")
        : state === "refunded" ? h("span", { class: "chip chip--refunded" }, offWord(t))
          : state === "unclosed" ? h("span", { class: "chip chip--inactive" }, "Not completed")
          : h("span", { class: `chip chip--${state}${LIVE.includes(state) ? " chip--live" : ""}` }, STATUS[state] || state)));
}

function trackerCard(d, state, again) {
  if (!state) return null;
  const first = firstName(d.name);
  const { key, ended } = state;
  const line = (text, warn) => h("p", { class: cls("link-state", warn && "link-state--warn") }, icon(warn ? "alert" : "pin"), h("span", {}, text));
  const off = key ? h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": "tracker-off", onclick: () => confirmSheet(`Turn off the tracker app for ${first}?`,
    `It stops counting at once. ${state.required ? "On the Way is locked for him until he sets it up again." : "He can set it up again from his next ride link."}`, async () => {
      const next = await api("driver-tracker-end", { id: d.id });
      return () => {
        toast(`Tracker app is off for ${first}. Ask him to stop it on his phone.`);
        again(next);
      };
    }, "Turn it off") }, "Turn it off") : null;
  const error = h("p", { class: "error-text", role: "alert" });
  const offer = (on, label) => h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": "tracker-offer", onclick: async (event) => {
    error.textContent = "";
    const release = busy(event.currentTarget);
    try {
      const next = await api("driver-tracker-offer", { id: d.id, on });
      await release({ reset: false });
      toast(`Tracker app is ${on ? "" : "not "}offered to ${first}`);
      again(next);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      error.textContent = errorText(err);
    }
  } }, label);
  const asked = state.required || state.all || state.offer;
  const text = !state.gps && !key ? "Live GPS is off, so the tracker app is not used."
    : key ? `Set up on his ${key.phone === "iphone" ? "iPhone" : "Android phone"}, ${when(key.set_at)}. ${key.at ? `Last sent ${time(key.at)}.` : key.day ? `Last sent on ${dateOnly(key.day)}.` : ""}`.trim()
      : state.other ? (state.required ? `${first} uses the app for another company. It is required for our rides, so On the Way is locked for him. He can set it up for our rides, or you let one ride go without it.` : `${first} uses the app for another company, so it is not offered to him.`)
        : asked ? `Not set up yet. His next ride link shows him how.${state.required ? " On the Way is locked for him until then." : ""}` : "Not offered to this driver.";
  return h("section", { class: "card", "aria-labelledby": "h-tracker", "data-tracker-card": "" },
    h("div", { class: "card__head" }, h("h2", { id: "h-tracker" }, "Tracker app")),
    h("div", { class: "card__pad stack stack--tight" }, h("p", { "data-tracker-state": "" }, text),
      !key && ended ? h("p", { class: "small muted" }, `Turned off ${when(ended.at)}, ${trackerEnd(ended.why, first, ended.by)}.`) : null,
      state.still_on ? line(`The tracker is still on and there is no ride. Ask ${first} to open Traccar Client and turn off Continuous tracking.`, true) : null,
      off,
      !isOwner() || !state.gps || state.required ? null
        : state.other ? offer(true, "Offer it again")
          : state.all ? null : state.offer ? offer(false, "Stop offering it") : offer(true, `Offer the tracker app to ${first}`), error));
}

async function driverView(ctx, { id }) {
  const main = ctx.view;
  const [d, tracker] = await Promise.all([api("driver", { id }), api("driver-tracker", { id }).catch((err) => (err instanceof SignedOut ? Promise.reject(err) : null))]);
  if (ctx.mine !== renderToken) return;
  const upcoming = d.trips.filter((t) => !["completed", "cancelled"].includes(t.status) && !["refunded", "cancelled"].includes(t.state) && new Date(t.ends_at) > Date.now()).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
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
  const side = h("div", { "data-tracker-slot": "" });
  const paint = (state, focus = false) => {
    side.replaceChildren(...[trackerCard(d, state, (next) => paint(next, true))].filter(Boolean));
    if (focus) (side.querySelector("button") || side.querySelector("h2")).focus?.({ preventScroll: true });
  };
  paint(d.active ? tracker : null);
  fill(main,
    h("a", { class: "back", href: "#/drivers" }, icon("chevron"), "Drivers"),
    h("div", { class: "page-head" },
      h("div", { class: "profile" }, h("span", { class: `avatar avatar--xl${d.active ? "" : " avatar--off"}`, "aria-hidden": "true" }, initials(d.name)),
        h("div", {}, h("span", { class: "eyebrow" }, "Driver"), h("h1", { class: "title", tabindex: "-1" }, d.name),
          h("div", { class: "chips" }, d.active ? h("span", { class: "chip chip--ok" }, "Active") : h("span", { class: "chip chip--inactive" }, "Turned off"), tlcChip(d), h("span", { class: "chip num" }, `TLC ${d.tlc_license}`), pdfChip(d)))),
      h("div", { class: "btn-row" }, contactButtons(d.phone, d.whatsapp, { size: "" }), h("a", { class: "btn btn--quiet", href: `#/driver/${d.id}/edit` }, icon("edit"), "Edit"))),
    reassign,
    h("div", { class: "stats" }, stat("Trips done", d.stats.completed), stat("Booked now", d.stats.upcoming), stat("Taken off", d.stats.reassigned)),
    h("div", { class: "detail section" },
      h("section", { class: "stack stack--tight", "aria-labelledby": "h-trips" }, h("div", { class: "section__head" }, h("h2", { id: "h-trips" }, "Trip history")), trips),
      h("div", { class: "detail__side" }, h("section", { class: "card", "aria-labelledby": "h-profile" },
        h("div", { class: "card__head" }, h("h2", { id: "h-profile" }, "Profile"), h("a", { class: "link small", href: `#/driver/${d.id}/edit` }, "Edit")),
        h("div", { class: "card__pad stack stack--tight" }, facts([
          ["Mobile", phoneText(d.phone)], ["WhatsApp", !d.whatsapp ? "Not saved" : d.whatsapp !== d.phone ? phoneText(d.whatsapp) : "Same as mobile"], ["TLC license", d.tlc_license],
          ["TLC expires", d.tlc_expires ? dateOnly(d.tlc_expires) : "Not saved"], ["Car", d.car_line || "Not saved"], ["Car plate", d.plate || "Not saved"], ["Added", day(d.created_at)],
        ]), d.notes ? h("p", { class: "note" }, icon("edit"), h("span", {}, d.notes)) : null)), side)));
  await commit(ctx, () => {
    document.title = `${d.name} | NYC LUX RIDE Dispatch`;
    watchLive(main);
  });
}

async function driverForm(ctx, { id }) {
  const main = ctx.view;
  const d = id ? await api("driver", { id }) : { name: "", phone: "", whatsapp: "", tlc_license: "", tlc_expires: "", plate: "", car_line: null, notes: "", active: true };
  if (ctx.mine !== renderToken) return;
  const from = route().query.get("back") || "";
  const legPick = route().query.get("pick") || "";
  const booking = id && /^booking\/[0-9a-f-]{36}$/.test(from) ? `#/${from}${/^[12]$/.test(legPick) ? `?pick=${id}&leg=${legPick}` : ""}` : "";
  const listed = Boolean(id) && from === "drivers";
  const away = booking || (id && !listed ? `#/driver/${id}` : "#/drivers");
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
  const waField = revealBox(field("WhatsApp number", wa, "Add the country code if it is not a US number."));
  waField.classList.add("wide");
  if (!same.checked) {
    waField.hidden = false;
    waField.classList.add("is-open");
  }
  same.addEventListener("change", () => {
    reveal(waField, !same.checked);
    if (!same.checked) wa.focus({ preventScroll: true });
  });
  const tlc = h("input", { class: "input num", id: "d-tlc", required: true, value: d.tlc_license, autocomplete: "off", autocapitalize: "characters", maxlength: "20", placeholder: "5512345" });
  const expires = h("input", { class: "input", id: "d-exp", type: "date", value: d.tlc_expires || "" });
  const plate = h("input", { class: "input num", id: "d-plate", value: d.plate || "", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", maxlength: "12", placeholder: "T123456C" });
  const lastYear = Number(todayKey().slice(0, 4)) + 1;
  const known = CAR_KNOWN.get(carKey(d.car_make, d.car_model));
  const typed = Boolean(d.car_line) && !known;
  const year = h("input", { class: "input num", id: "d-year", value: d.car_year || "", autocomplete: "off", inputmode: "numeric", maxlength: "4", placeholder: String(lastYear - 1) });
  const car = h("select", { class: "select", id: "d-car" }, h("option", { value: "" }, "Choose the car"),
    CAR_LIST.map(([make, models]) => h("optgroup", { label: make }, models.map((model) => h("option", { value: carKey(make, model), selected: carKey(make, model) === carKey(d.car_make, d.car_model) }, `${make} ${model}`)))),
    h("option", { value: "other", selected: typed }, "Another car"));
  const make = h("input", { class: "input", id: "d-make", value: typed ? d.car_make : "", autocomplete: "off", autocapitalize: "words", maxlength: "30", placeholder: "Volvo" });
  const model = h("input", { class: "input", id: "d-model", value: typed ? d.car_model : "", autocomplete: "off", autocapitalize: "words", maxlength: "40", placeholder: "S90" });
  const painted = d.car_color && !CAR_COLORS.includes(d.car_color);
  const color = h("select", { class: "select", id: "d-color" }, h("option", { value: "" }, "Choose the color"), CAR_COLORS.map((name) => h("option", { value: name, selected: name === d.car_color }, name)), h("option", { value: "other", selected: Boolean(painted) }, "Another color"));
  const paint = h("input", { class: "input", id: "d-paint", value: painted ? d.car_color : "", autocomplete: "off", autocapitalize: "sentences", maxlength: "20", placeholder: "Dark blue" });
  const carField = revealBox(h("div", { class: "form-grid" }, field("Make", make), field("Model", model)));
  const paintField = revealBox(field("Color, in your words", paint));
  for (const [box, chooser, first, open] of [[carField, car, make, typed], [paintField, color, paint, Boolean(painted)]]) {
    box.classList.add("wide");
    if (open) {
      box.hidden = false;
      box.classList.add("is-open");
    }
    chooser.addEventListener("change", () => {
      reveal(box, chooser.value === "other");
      if (chooser.value === "other") first.focus({ preventScroll: true });
    });
  }
  const carNow = () => {
    const [m, n] = car.value === "other" ? CAR_KNOWN.get(carKey(make.value, model.value)) || [make.value.trim(), model.value.trim()] : CAR_KNOWN.get(car.value) || ["", ""];
    const out = { year: year.value.trim(), make: m, model: n, color: color.value === "other" ? paint.value.trim() : color.value };
    return car.value || out.year || color.value ? out : null;
  };
  const notes = h("textarea", { class: "textarea", id: "d-notes", maxlength: "500", placeholder: "Languages, anything dispatch should know" });
  notes.value = d.notes || "";
  const active = h("input", { type: "checkbox", class: "switch", role: "switch", checked: d.active });
  const pdfShown = Boolean(id) && isOwner() && typeof d.pdf_allowed === "boolean";
  const pdf = h("input", { type: "checkbox", class: "switch", role: "switch", id: "d-pdf", checked: d.pdf_allowed === true, "aria-describedby": "d-pdf-hint" });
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
      for (const input of [name, phone, wa, tlc, plate, year, car, make, model, color, paint]) describe(input, false);
      const mine = carNow();
      const checks = [
        [name, name.value.trim().length >= 2, "Fill in the full name."],
        [phone, phoneFull(phone.value), "Type a 10 digit US number, or start with + and the country code."],
        [wa, same.checked || !wa.value.trim() || phoneFull(wa.value), "Type a 10 digit US number for WhatsApp, or start with + and the country code."],
        [tlc, /^[A-Za-z0-9]{5,12}$/.test(tlc.value.replace(/[\s-]/g, "")), "TLC license numbers have 5 to 12 letters or digits."],
        [plate, !plate.value.trim() || /^[A-Za-z0-9]{2,8}$/.test(plate.value.replace(/[\s-]/g, "")), "Plates have 2 to 8 letters or digits."],
        [year, !mine || (/^\d{4}$/.test(mine.year) && Number(mine.year) >= CAR_FIRST_YEAR && Number(mine.year) <= lastYear), mine && /^\d{4}$/.test(mine.year) ? `The car year must be between ${CAR_FIRST_YEAR} and ${lastYear}.` : `Type the year of the car with 4 digits, like ${lastYear - 1}.`],
        [car, !mine || Boolean(car.value), "Choose the car, or pick Another car and type it."],
        [make, !mine || car.value !== "other" || (mine.make.length >= 2 && !/[<>]/.test(mine.make)), "Type the make of the car."],
        [model, !mine || car.value !== "other" || (mine.model.length >= 1 && !/[<>]/.test(mine.model)), "Type the model of the car."],
        [paint, !mine || color.value !== "other" || (mine.color.length >= 3 && !/[<>]/.test(mine.color)), "Type the color of the car."],
      ];
      const missing = checks.filter(([, ok]) => !ok);
      if (missing.length) {
        for (const [input] of missing) describe(input, true);
        error.textContent = missing.map(([, , text]) => text).join(" ");
        toast(error.textContent, { warn: true, quiet: true, top: true });
        missing[0][0].focus();
        return;
      }
      const release = busy(save);
      try {
        const saved = await api("driver-save", {
          id: id || null, name: name.value, phone: phone.value, whatsapp: same.checked ? phone.value : wa.value.trim(),
          tlc_license: tlc.value, tlc_expires: expires.value, plate: plate.value, car: mine, notes: notes.value, active: active.checked, ...(pdfShown ? { pdf_allowed: pdf.checked } : {}),
        });
        await release({ reset: false });
        cache.drivers = null;
        const open = Array.isArray(saved.open) ? saved.open.length : 0;
        toast(open ? `Driver turned off. ${plural(open, "ride")} ${open === 1 ? "needs" : "need"} a new driver.` : id ? "Driver saved" : "Driver added", { warn: open > 0 });
        go(booking || (listed ? "#/drivers" : `#/driver/${saved.id}`));
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        error.textContent = errorText(err);
        toast(error.textContent, { warn: true, quiet: true, top: true });
        const wrong = { "tlc-taken": tlc, "phone-bad": err.body && err.body.field === "whatsapp" && !same.checked ? wa : phone }[err.code];
        if (wrong) {
          describe(wrong, true);
          wrong.focus();
        }
      }
    },
  },
  field("Full name", name, "", true),
  field("Mobile number", phone, "US numbers can be typed as is."),
  h("div", { class: "field" }, h("span", { class: "field__label", "aria-hidden": "true" }, "WhatsApp"), h("label", { class: "check" }, same, "WhatsApp is on this same number")),
  waField,
  field("TLC license number", tlc),
  field("TLC license expires", expires, "Optional. A note shows 30 days before."),
  h("div", { class: "form-part wide", id: "d-car-part" }, h("h2", {}, "Car"), h("p", { class: "small muted" }, "The rider sees the car and the plate. Dispatch sees which bookings the car fits.")),
  field("Car year", year, "4 digits"),
  field("Make and model", car),
  carField,
  field("Car plate", plate, "Optional. The plate on the car, like T123456C."),
  field("Color", color),
  paintField,
  field("Notes for dispatch", notes, "", true),
  id ? h("label", { class: "check wide" }, active, "Active, can be assigned to rides") : null,
  pdfShown ? h("div", { class: "field wide" }, h("label", { class: "check" }, pdf, "Can save the trip sheet as a PDF"),
    h("span", { class: "field__hint", id: "d-pdf-hint" }, "Shows Save trip sheet (PDF) on this driver's ride link. Only you can change this.")) : null,
  h("div", { class: "form-foot wide" }, save, h("a", { class: "btn btn--quiet", href: away }, "Cancel")),
  error);
  fill(main,
    h("a", { class: "back", href: away }, icon("chevron"), booking ? "Booking" : id && !listed ? d.name : "Drivers"),
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, id ? "Edit profile" : "New profile"), h("h1", { class: "title", tabindex: "-1" }, id ? d.name : "Add a driver"), h("p", { class: "muted" }, "Saved once, used for every booking."))),
    form);
  const atCar = route().query.get("at") === "car";
  await commit(ctx, () => {
    if (!atCar) return name.focus({ preventScroll: true });
    ctx.focus = false;
    year.focus({ preventScroll: true });
    form.querySelector("#d-car-part").scrollIntoView({ block: "center" });
  });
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
  ], { returnTo, once: true });
  done.addEventListener("click", () => s.close());
}

function addStaffSheet(main, reload) {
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
      const release = busy(save);
      try {
        const role = choices.find((c) => c.radio.checked).radio.value;
        const result = await api("staff-add", { name: name.value.trim(), email: email.value.trim(), role });
        await release({ reset: false });
        s.close();
        tempPasswordSheet(result, returnTo);
        reload().catch(() => {});
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        if (err.code === "email-taken") return flag(email, errorText(err));
        if (err.code === "invalid") return flag(email, "Check the name and the email.");
        error.textContent = errorText(err);
      }
    },
  },
  h("div", { class: "field" }, h("label", { class: "field__label", for: "s-name" }, "Full name"), name),
  h("div", { class: "field" }, h("label", { class: "field__label", for: "s-email" }, "Email"), email),
  h("fieldset", { class: "field choices" }, h("legend", { class: "field__label" }, "Role"), choices.map((c) => c.el)),
  h("div", { class: "btn-row" }, save, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Cancel")),
  error);
  const s = sheet("Add staff", [h("p", { class: "muted" }, "They get a temporary password to sign in with. You send it to them yourself."), form], { returnTo });
}

async function teamView(ctx) {
  const main = ctx.view;
  const calmly = (err) => (err instanceof SignedOut ? Promise.reject(err) : null);
  const [staff, gps, tracker, watch, drivers] = await Promise.all([api("staff"), api("gps-setting").catch(calmly), api("tracker-setting").catch(calmly), api("watch-setting").catch(calmly), driverOptions().catch(calmly)]);
  if (ctx.mine !== renderToken) return;
  const reload = async () => {
    const fresh = await api("staff");
    if (ctx.mine !== renderToken) return;
    await new Promise((resolve) => patch(main, body(fresh), { after: resolve }));
  };
  const row = (p) => {
    const action = p.self ? h("span", { class: "small muted" }, "You") : h("button", { class: p.active ? "btn btn--quiet btn--sm" : "btn btn--ghost btn--sm", type: "button", "data-focus": `staff-${p.id}` }, p.active ? "Turn off access" : "Turn on access");
    const reset = p.self ? null : h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": `reset-${p.id}` }, "Reset password");
    const back = (name) => () => main.querySelector(`[data-focus="${name}-${p.id}"]`);
    if (reset) reset.addEventListener("click", () => {
      confirmSheet(`Reset the password for ${firstName(p.name) || p.email}?`, "Their password stops working and they are signed out everywhere. You get a temporary password to send them.", async () => {
        const result = await api("staff-reset", { id: p.id });
        await reload().catch(() => {});
        return () => tempPasswordSheet(result, back("reset"));
      }, "Reset password", true, back("reset"));
    });
    const adds = p.role === "dispatcher" && p.active && canAdd() && typeof p.manual_allowed === "boolean" ? h("input", { type: "checkbox", class: "switch", role: "switch", checked: p.manual_allowed, "data-focus": `adds-${p.id}` }) : null;
    if (adds) adds.addEventListener("change", async () => {
      const want = adds.checked;
      adds.disabled = true;
      try {
        await api("staff-manual", { id: p.id, allowed: want });
        toast(`${firstName(p.name) || p.email} ${want ? "can" : "cannot"} add bookings`);
        await reload().then(() => refocus(main, `[data-focus="adds-${p.id}"]`)).catch(() => {});
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        adds.checked = !want;
        adds.disabled = false;
        toast(errorText(err), { warn: true });
      }
    });
    const settle = () => {
      toast(p.active ? "Access turned off" : "Access turned on");
      return reload().then(() => refocus(main, `[data-focus="staff-${p.id}"]`)).catch(() => {});
    };
    if (!p.self) action.addEventListener("click", async () => {
      if (p.active) {
        confirmSheet(`Turn off access for ${firstName(p.name) || p.email}?`, `They are signed out on their next click and cannot sign in until you turn access back on.${p.manual_allowed ? " Can add bookings goes off too." : ""}`, async () => {
          await api("staff-active", { id: p.id, active: false });
          return settle;
        }, "Turn off access", true, back("staff"));
        return;
      }
      const release = busy(action);
      try {
        await api("staff-active", { id: p.id, active: true });
        await release({ reset: false });
        await settle();
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        toast(errorText(err), { warn: true });
      }
    });
    return h("tr", { "data-key": `staff-${p.id}` },
      h("td", {}, h("div", { class: "person" }, h("span", { class: `avatar${p.active ? "" : " avatar--off"}`, "aria-hidden": "true" }, initials(p.name || p.email)), h("div", {}, h("b", {}, p.name || p.email), h("span", {}, p.email)))),
      h("td", {}, h("div", { class: "chips" }, h("span", { class: `chip${p.role === "owner" ? " chip--assigned" : ""}` }, p.role === "owner" ? "Owner" : "Dispatcher"), p.active ? null : h("span", { class: "chip chip--inactive" }, "Off"), p.set_password ? h("span", { class: "chip chip--open" }, "Password not set") : null),
        adds ? h("label", { class: "check" }, adds, "Can add bookings") : null),
      h("td", {}, h("div", { class: "row-actions" }, reset, action)));
  };
  const addButton = () => h("button", { class: "btn", type: "button", "data-focus": "staff-add", onclick: () => addStaffSheet(main, reload) }, icon("plus"), "Add staff");
  const body = (list) => [
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, "Owner only"), h("h1", { class: "title", tabindex: "-1" }, "Team"), h("p", { class: "muted" }, "Dispatchers see bookings and drivers. They never see prices or payments.")), addButton()),
    h("section", { class: "card card--scroll" }, h("table", { class: "table" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Name"), h("th", { scope: "col" }, "Role"), h("th", { scope: "col" }, h("span", { class: "sr-only" }, "Access")))),
      h("tbody", {}, list.map(row)))),
    h("p", { class: "small muted section" }, "New staff get a temporary password and choose their own when they first sign in."),
    canAdd() ? h("p", { class: "small muted" }, "Can add bookings shows New booking to that dispatcher. It is off for new staff and goes off when you turn off their access. Their bookings take the website price.") : null,
    gpsCard(gps, tracker),
    watchCard(watch, drivers || []),
  ];
  fill(main, ...body(staff));
  await commit(ctx);
}

const PRICE_LIVE = "Prices are live. Quotes and the rates page update within a minute.";
const PRICE_SECTIONS = [["airport", "Airport"], ["hourly", "By the hour"], ["long", "Long trips"], ["trips", "Sedan and SUV trips"], ["pairs", "Airport to airport"], ["routes", "Fixed routes"], ["extras", "Extras"], ["rules", "Rules"]];
const OPEN_KEY = "nlr-prices-open";
const AIR_VIEW_KEY = "nlr-prices-air";
const CAR_SHORT = { sedan: "Sedan", suv: "SUV", premium: "Premium SUV", vip: "VIP SUV", first: "First", electric: "Electric", "sprinter-luxury-jet": "Jet Sprinter", "sprinter-limo-10": "Limo 10", "sprinter-presidential": "Presidential", "sprinter-executive": "Executive", "sprinter-limo": "Limo 14", "sprinter-white-limo": "White Limo" };
const CAR_ORDER = Object.keys(CAR_SHORT);
const PRICE_WORDS = {
  sedan: "executive e-class mercedes", suv: "business suburban denali navigator", premium: "escalade cadillac", vip: "vip escalade cadillac 2026 2027", first: "s-class 7 series", electric: "ev lyriq",
  sprinter: "van jet limo presidential executive white", jfk: "kennedy", lga: "laguardia", ewr: "newark", teb: "teterboro", hpn: "westchester white plains",
  brooklyn: "brooklyn", queens: "queens", bronx: "bronx", staten: "staten island", seat: "car seat child baby booster infant toddler", dog: "pet", stop: "stop",
  meet: "greet sign inside", hour: "hourly", hours: "minimum shortest lowest base fare", low: "minimum shortest lowest base fare", fee: "service", north: "true north tn",
  hamptons: "hamptons", wait: "waiting minute", nynj: "nj new jersey", airlow: "lowest minimum airport", outside: "outside westchester",
};
const FIND_MAX = 40;
const STARTING_LINE = "Starting prices are the website's prices from before you used this screen, not your own earlier prices.";
const BOOKED_LINE = "Booked rides keep their price. When you change a ride later, its website price uses the new prices.";
const HPN_ON = "A trip between Westchester and a place outside New York City costs at least your Westchester price for that car. Sprinters stay by distance.";
const NO_LOW = "No lowest price";
const NORTH_ON = "Sedan, SUV, Premium and First Class trips with no stops never cost more than True North less your dollars: trips by distance, airport rides without your own price, Airport to airport and Fixed routes. First Class by the hour on Automatic gets your dollars off. Your own airport prices are not limited.";
const PRICE_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
const findWords = (text) => String(text || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const carOf = (row) => row.cls || row.rate;
const placeOf = (row) => (/ and Manhattan$/.test(row.label) ? "Manhattan" : "Any New York City address");
const PAGES_LATER = "Other website pages show the new price after the next website update.";
const PAGES_LATER_HOURS = "Other website pages show the new number after the next website update.";
const PAGES_SOON = "Other website pages show the new price within a few minutes.";
const PAGES_SOON_HOURS = "Other website pages show the new number within a few minutes.";
const FEE_CAREFUL = "This changes many prices at once. Check the examples before you publish.";
const shortMoney = (cents) => money(cents).replace(/\.00$/, "");
const bookOf = (rows) => Object.fromEntries(rows.map((row) => [row.key, row.value]));
const nameOf = (row) => row.name || (row.group === "hour" ? row.label.replace(/ by the hour$/, "") : row.label.replace(/, [^,]+ and (Manhattan|New York City)$/, ""));
const percentText = (value) => String(Number(((value - 100000) / 1000).toFixed(3)));
const EACH = ["extra.seat", "extra.stop"];

function priceValue(row, value) {
  if (row.group === "hour") return value === null ? `Automatic, ${shortMoney(row.rate)} an hour` : `${shortMoney(value)} an hour`;
  if (value === null && row.group === "air") return `By distance, about ${shortMoney(row.figure)} from Times Square`;
  if (value === null && row.group === "boro") return row.follows_set ? `Same as New York City, ${shortMoney(row.figure)}` : `By distance, about ${shortMoney(row.figure)} from ${row.place}`;
  if (value === null && row.group === "low") return `Automatic, ${money(row.figure)}, moves with the price above`;
  if (value === null && row.group === "airlow") return NO_LOW;
  if (value === null) return `Automatic, ${shortMoney(row.figure)} from Times Square`;
  if (row.group === "wait") return `${money(value)} a minute`;
  if (row.unit === "hours") return plural(value, "hour");
  if (row.unit === "switch") return value === 1 ? "On" : "Off";
  if (row.unit === "factor") return `${percentText(value)}% more`;
  if (row.unit === "fee") return `${value / 100}% of the fare`;
  if (row.group === "route") return `Up to ${money(value)}`;
  return EACH.includes(row.key) ? `${money(value)} each` : money(value);
}

function priceNote(row) {
  if (row.group === "hour") return `${row.hours} hours ${money(row.fare)}, ${money(row.figure)} with the fee${row.note ? `. ${row.note}` : ""}`;
  return row.note || "";
}

function guardText(row, value) {
  const now = row.value === null ? (row.group === "hour" ? row.rate : row.figure) : row.value;
  if (!["money", "fare", "total"].includes(row.unit) || !(now > 0) || (value >= now / 2 && value <= now * 2)) return "";
  if (value < now / 2) return "That is less than half the price now.";
  return value >= now * 3 ? `That is ${Math.round(value / now)} times the price now.` : "That is more than double the price now.";
}

function termsOf(row, title) {
  const tags = row.key.split(/[.-]/);
  return [...new Set([row.name, row.label, row.card, row.airport_name, row.zone_name, row.place, title, ...tags, ...tags.map((tag) => PRICE_WORDS[tag] || "")].flatMap(findWords))];
}

const findsRow = (terms, typed) => typed.every((word) => terms.some((term) => term.startsWith(word)));

function formatText(row) {
  const sample = row.value === null ? row.min : row.value;
  if (row.unit === "hours") return `Use whole hours, like ${sample}.`;
  if (row.unit === "factor") return `Use a percent with up to 3 decimals, like ${percentText(sample)}.`;
  if (row.unit === "fee") return `Use a percent with up to 2 decimals, like ${sample / 100}.`;
  return `Use dollars and cents, like ${(sample / 100).toFixed(2)}.`;
}

function rangeText(row) {
  if (row.unit === "hours") return `Use ${row.min} to ${row.max} hours.`;
  if (row.unit === "factor") return `Use ${percentText(row.min)} to ${percentText(row.max)} percent.`;
  if (row.unit === "fee") return `Use ${row.min / 100} to ${row.max / 100} percent.`;
  return `Use a price between ${shortMoney(row.min)} and ${shortMoney(row.max)}.`;
}

const ALL_IN = "Tolls, airport fees and the service fee included. ";
const LEADS = { air: ALL_IN, nyc: ALL_IN, boro: ALL_IN, airlow: ALL_IN, pair: ALL_IN, route: ALL_IN, trip: ALL_IN, long: "Before the service fee and tolls. ", low: "Before the service fee and tolls. ", hour: "Before the service fee. ", wait: "Shown on the rates page and at checkout. Nothing is charged online. " };
const FIELD_LABELS = { airlow: "Lowest price in dollars", long: "Fare in dollars", low: "Fare in dollars", route: "Highest price in dollars", hour: "Price per hour in dollars", wait: "Price per minute in dollars" };
const UNIT_LABELS = { hours: "Hours", factor: "Percent more", fee: "Percent of the fare" };
const PATTERNS = { hours: /^\d{1,2}$/, factor: /^\d{1,2}(\.\d{1,3})?$/, fee: /^\d{1,2}(\.\d{1,2})?$/ };

function readTyped(row, text) {
  const typed = text.trim().replace(/^\$\s*/, "").replace(/\s*%$/, "").replace(/^(\d+),(\d{1,2})$/, "$1.$2").replace(/^(\d{1,3}),(\d{3})(?=\.|$)/, "$1$2");
  if (row.unit === "hours") return PATTERNS.hours.test(typed) ? Number(typed) : NaN;
  if (row.unit === "factor") return PATTERNS.factor.test(typed) ? 100000 + Math.round(Number(typed) * 1000) : NaN;
  if (row.unit === "fee") return PATTERNS.fee.test(typed) ? Math.round(Number(typed) * 100) : NaN;
  return /^\d{1,5}(\.\d{1,2})?$/.test(typed) ? Math.round(Number(typed) * 100) : NaN;
}

function shownTyped(row, value) {
  if (value === null) return "";
  if (row.unit === "hours") return String(value);
  if (row.unit === "factor") return percentText(value);
  if (row.unit === "fee") return String(value / 100);
  return (value / 100).toFixed(2);
}

function shareText(now, next) {
  if (!(next > 0) || !(now > 0)) return "";
  const share = Math.round((next / now - 1) * 100);
  return share === 0 ? "Every trip by distance in this car: no change." : `Every trip by distance in this car: ${Math.abs(share)}% ${share > 0 ? "more" : "less"}.`;
}

const SWITCH_NOTES = {
  "rule.north": [NORTH_ON, "Only your own prices. Some trips can cost more than True North."],
  "hpn.outside": [HPN_ON, "Those trips are priced by distance."],
};

function switchSheet(row, current, onDone) {
  const [on, off] = SWITCH_NOTES[row.key];
  const choices = [[1, "On", on], [0, "Off", off]].map(([value, label, note]) => {
    const radio = h("input", { type: "radio", name: "p-switch", value: String(value), checked: current === value, "data-autofocus": current === value });
    return { radio, el: h("label", { class: "choice price-choice" }, radio, h("span", {}, h("b", {}, label), h("span", { class: "small muted" }, note))) };
  });
  const form = h("form", {
    class: "stack stack--tight", novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      const picked = choices.find((c) => c.radio.checked);
      s.close();
      onDone(picked ? Number(picked.radio.value) : current);
    },
  },
  h("p", { class: "muted", "data-key": "price-now" }, `Now: ${priceValue(row, current)}.`),
  h("fieldset", { class: "choices" }, h("legend", { class: "sr-only" }, row.label), choices.map((c) => c.el)),
  h("div", { class: "btn-row" }, h("button", { class: "btn", type: "submit" }, "Done"), h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Cancel")));
  const s = sheet(row.label, [form], { returnTo: () => document.querySelector(`[data-focus="price-${row.key}"]`) });
}

function lastChanged(row, history) {
  const item = history.find((entry) => entry.changes.some((change) => change.key === row.key));
  if (!item) return "";
  const change = item.changes.find((one) => one.key === row.key);
  const text = (value) => (value === null ? (row.group === "air" || row.group === "boro" ? "no fixed price" : row.group === "airlow" ? "no lowest price" : "Automatic") : priceValue(row, value));
  return `Last changed ${PRICE_DAY.format(new Date(item.at))}, from ${text(change.old)} to ${text(change.new)}.`;
}

function autoLabel(row) {
  if (row.group === "boro" && row.follows_set) return `No borough price, same as New York City (${shortMoney(row.auto)})`;
  if (row.group === "air" || row.group === "boro") return `No fixed price, by distance (about ${shortMoney(row.auto)})`;
  if (row.group === "airlow") return NO_LOW;
  return "Use automatic price";
}

function priceSheet(row, current, onDone, history = []) {
  if (row.unit === "switch") return switchSheet(row, current, onDone);
  const trip = row.group === "long" || row.group === "trip" ? `${row.card}. ` : "";
  const hint = h("span", { class: "field__hint", id: "p-hint" }, `${trip}${LEADS[row.group] || ""}${rangeText(row)}`);
  const input = h("input", { class: "input num", id: "p-value", inputmode: row.unit === "hours" ? "numeric" : "decimal", autocomplete: "off", "aria-describedby": "p-hint", value: shownTyped(row, current), "data-autofocus": !(row.nullable && current === null) });
  const auto = row.nullable ? h("input", { type: "checkbox", id: "p-auto", checked: current === null, "data-autofocus": current === null }) : null;
  const share = row.group === "long" || row.group === "trip" ? h("p", { class: "small price-share", "data-key": "price-share", "aria-live": "polite" }, shareText(row.value, current)) : null;
  if (share) input.addEventListener("input", () => (share.textContent = shareText(row.value, readTyped(row, input.value))));
  if (auto) {
    input.disabled = current === null;
    auto.addEventListener("change", () => {
      input.disabled = auto.checked;
      if (!auto.checked) input.focus();
    });
  }
  const error = h("p", { class: "error-text", id: "p-error", role: "alert" });
  const done = h("button", { class: "btn", type: "submit" }, "Done");
  const later = row.pages ? h("p", { class: "small muted" }, row.pages_soon ? (row.unit === "hours" ? PAGES_SOON_HOURS : PAGES_SOON) : row.unit === "hours" ? PAGES_LATER_HOURS : PAGES_LATER) : null;
  const careful = row.unit === "fee" ? h("p", { class: "price-careful" }, icon("alert"), h("span", {}, FEE_CAREFUL)) : null;
  const last = lastChanged(row, history);
  const odd = h("span", {});
  const sure = h("input", { type: "checkbox", id: "p-sure" });
  const sureText = h("span", {});
  const guard = h("div", { class: "price-guard stack stack--tight", "data-key": "price-guard", hidden: true }, h("p", { class: "price-careful" }, icon("alert"), odd), h("label", { class: "check" }, sure, sureText));
  let sureFor = null;
  input.addEventListener("input", () => {
    guard.hidden = true;
    sure.checked = false;
    sureFor = null;
  });
  const form = h("form", {
    class: "stack stack--tight", novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      error.textContent = "";
      hint.hidden = false;
      input.removeAttribute("aria-invalid");
      input.setAttribute("aria-describedby", "p-hint");
      if (auto && auto.checked) {
        s.close();
        onDone(null);
        return;
      }
      const value = readTyped(row, input.value);
      if (!(value >= row.min && value <= row.max)) {
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", "p-error");
        error.textContent = Number.isNaN(value) ? formatText(row) : hint.textContent;
        hint.hidden = true;
        input.focus();
        return;
      }
      const warn = guardText(row, value);
      if (warn && !(sure.checked && sureFor === value)) {
        sureFor = value;
        sure.checked = false;
        odd.textContent = warn;
        sureText.textContent = `Yes, ${money(value)} is right`;
        guard.hidden = false;
        sure.focus();
        return;
      }
      s.close();
      onDone(value);
    },
  },
  h("p", { class: "muted", "data-key": "price-now" }, `Now: ${priceValue(row, current)}.`),
  last ? h("p", { class: "small muted", "data-key": "price-last" }, last) : null,
  careful,
  auto ? h("label", { class: "check" }, auto, autoLabel(row)) : null,
  h("div", { class: "field" }, h("label", { class: "field__label", for: "p-value" }, UNIT_LABELS[row.unit] || FIELD_LABELS[row.group] || "Price in dollars"), input, hint),
  share,
  later,
  guard,
  error,
  h("div", { class: "btn-row" }, done, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Cancel")));
  const s = sheet(row.label, [form], { returnTo: () => document.querySelector(`[data-focus="price-${row.key}"]`) });
}

function reviewSheet(plan, publish, returnTo, checkable = false) {
  const rows = plan.rows.map((r) => h("li", { class: "review", "data-key": `review-${r.key}` },
    h("b", {}, r.label),
    h("span", {}, `Now ${r.old_text}. New ${r.new_text}.`),
    r.hours ? h("span", { class: "small muted" }, `${r.hours} hours with the fee, ${money(r.figure[0])} to ${money(r.figure[1])}.`) : null,
    r.again ? h("span", { class: "small muted" }, `${r.again}.`) : null,
    r.warnings.map((text) => h("span", { class: "review__warn" }, icon("alert"), text)),
    r.examples ? h("ul", { class: "review__examples", role: "list", "aria-label": "Examples" }, r.examples.map((e) => h("li", { class: "review__example" },
      h("span", { class: "review__place" }, e.name),
      h("span", { class: "review__move" }, e.now === e.new ? `${e.now}, no change` : `${e.now} to ${e.new}`),
      e.note ? h("span", { class: "small muted" }, e.note) : null))) : null,
    r.pages ? h("span", { class: "small muted" }, r.pages) : null));
  const yes = h("button", { class: "btn", type: "button", "data-autofocus": true }, "Publish prices");
  const error = h("p", { class: "error-text", role: "alert" });
  const check = checkable ? h("div", { class: "btn-row" }, h("a", { class: "btn btn--quiet", href: "#/prices/check?again=1" }, "Check a trip with these changes")) : null;
  const s = sheet("Review prices", [h("p", { class: "muted" }, plural(plan.rows.length, "change")), h("ul", { class: "reviews", role: "list" }, rows), h("p", { class: "small muted", "data-key": "review-booked" }, BOOKED_LINE), check, h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Keep editing")), error], { returnTo, top: true });
  yes.addEventListener("click", async () => {
    error.textContent = "";
    const release = busy(yes);
    try {
      await publish();
      await release({ reset: false });
      s.close({ silent: true });
      toast(PRICE_LIVE);
      render();
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "prices-changed") {
        s.close({ silent: true });
        toast(errorText(err), { warn: true });
        render();
        return;
      }
      error.textContent = errorText(err);
    }
  });
}

const STAGED_KEY = "nlr-prices-staged";
let leaving = null;
const guards = new Set();

function leaveGuard(on, why = "prices") {
  if (on) guards.add(why);
  else guards.delete(why);
  if (guards.size && !leaving) {
    leaving = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", leaving);
  } else if (!guards.size && leaving) {
    window.removeEventListener("beforeunload", leaving);
    leaving = null;
  }
}

function stagedKept() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(STAGED_KEY) || "null");
    if (kept && Number.isInteger(kept.version) && kept.book && typeof kept.book === "object" && !Array.isArray(kept.book)) return kept;
  } catch {}
  return null;
}

function stagedRead(version) {
  const kept = stagedKept();
  return kept && kept.version === version ? kept.book : null;
}

function stagedWrite(version, book, count) {
  try {
    if (count) sessionStorage.setItem(STAGED_KEY, JSON.stringify({ version, book }));
    else sessionStorage.removeItem(STAGED_KEY);
  } catch {}
  leaveGuard(count > 0);
}

function openRead() {
  try {
    const kept = JSON.parse(storeGet(OPEN_KEY) || "null");
    if (Array.isArray(kept)) return new Set(kept.filter((id) => PRICE_SECTIONS.some(([key]) => key === id)));
  } catch {}
  return new Set(["airport"]);
}

const priceFits = (row, value) => (value === null ? row.nullable === true : Number.isInteger(value) && value >= row.min && value <= row.max);

async function pricesView(ctx, { query }) {
  const main = ctx.view;
  const back = query.get("back") === "check";
  storeSet(SHOW_KEY, "prices");
  const [data, auto] = await Promise.all([api("prices"), pricesShown() ? api("price-auto").catch((err) => {
    if (err instanceof SignedOut) throw err;
    return null;
  }) : null]);
  if (ctx.mine !== renderToken) return;
  const saved = bookOf(data.rows);
  const staged = { ...saved };
  const kept = data.live ? stagedRead(data.version) : null;
  if (kept) for (const row of data.rows) if (Object.hasOwn(kept, row.key) && priceFits(row, kept[row.key])) staged[row.key] = kept[row.key];
  const opened = openRead();
  const linked = data.rows.find((row) => row.key === query.get("key")) || null;
  if (linked) opened.add(linked.section);
  const airRows = data.rows.filter((row) => row.section === "airport" && row.airport && row.group !== "boro");
  const boroRows = data.rows.filter((row) => row.group === "boro");
  const boroOf = (row) => (row.group === "air" ? boroRows.filter((one) => one.cls === row.cls && one.airport === row.airport) : []);
  const boroOpen = new Set(linked && linked.group === "boro" ? [`${linked.cls}.${linked.airport}`] : []);
  const airports = [...new Map(airRows.map((row) => [row.airport, row.airport_name])).entries()];
  const cars = CAR_ORDER.filter((car) => airRows.some((row) => carOf(row) === car));
  let airView = storeGet(AIR_VIEW_KEY) === "car" ? "car" : "airport";
  let airAt = linked && linked.airport ? linked.airport : (airports[0] || [""])[0];
  let carAt = linked && linked.airport ? carOf(linked) : cars[0];
  let find = "";
  const folds = { starting: false, fixed: false };
  const sections = PRICE_SECTIONS.map(([id, title]) => ({ id, title, line: "", ...((data.sections || []).find((item) => item.id === id) || {}) }));
  const changed = () => Object.keys(saved).filter((key) => saved[key] !== staged[key]);
  const changedIn = (id) => data.rows.filter((row) => row.section === id && saved[row.key] !== staged[row.key]).length;
  const keep = () => stagedWrite(data.version, staged, data.live ? changed().length : 0);
  const redraw = (focus) => {
    fill(main, ...body());
    keep();
    if (focus) refocus(main, `[data-focus="${focus}"]`);
    watchSwitch(main);
  };
  const remember = () => storeSet(OPEN_KEY, JSON.stringify([...opened]));
  const toggle = (id) => {
    if (opened.has(id) && !changedIn(id)) opened.delete(id);
    else opened.add(id);
    remember();
    redraw(`section-${id}`);
  };
  const jump = (id) => {
    opened.add(id);
    remember();
    redraw(`section-${id}`);
    const head = main.querySelector(`[data-focus="section-${id}"]`);
    if (head) head.scrollIntoView({ block: "start", behavior: canMove() ? "smooth" : "auto" });
  };
  const plan = async (button, kind, extra, publish) => {
    const release = busy(button);
    try {
      const review = await api("prices-preview", { kind, base: data.version, ...extra });
      await release();
      reviewSheet(review, publish, () => main.querySelector(`[data-focus="${button.dataset.focus}"]`), kind === "edit");
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "prices-changed" || err.code === "portal-updated") {
        toast(errorText(err), { warn: true });
        render();
        return;
      }
      const starting = kind === "reset" && err && err.code === "no-change";
      toast(starting ? ERRORS["no-change-reset"] : errorText(err), { warn: !starting });
    }
  };
  const carry = (save, held = []) => async () => {
    const done = await save();
    const gone = new Set([...held, ...done.changes.map((change) => change.key)]);
    const left = Object.fromEntries(changed().filter((key) => !gone.has(key)).map((key) => [key, staged[key]]));
    stagedWrite(done.version, left, Object.keys(left).length);
    return done;
  };
  const priceRow = (row, { name = nameOf(row), where = "" } = {}) => {
    const moved = staged[row.key] !== saved[row.key];
    const note = priceNote(row);
    const kids = [where ? h("span", { class: "price__where" }, where) : null, h("span", { class: "price__name" }, name), h("span", { class: "price__value" }, priceValue(row, staged[row.key])), note && !moved ? h("span", { class: "price__note" }, note) : null, moved ? h("span", { class: "chip chip--assigned price__chip" }, "Changed") : null];
    if (!data.live) return h("div", { class: "price", "data-key": `price-${row.key}` }, kids);
    kids.push(h("span", { class: "price__go", "aria-hidden": "true" }, "Change"));
    return h("button", { class: `price${moved ? " is-changed" : ""}`, type: "button", "data-key": `price-${row.key}`, "data-focus": `price-${row.key}`, onclick: () => priceSheet(row, staged[row.key], (value) => {
      staged[row.key] = value;
      redraw(`price-${row.key}`);
    }, data.history) }, kids);
  };
  const card = (title, rows, note = "", label = "") => h("section", { class: "card price-card", "aria-label": title || label || nameOf(rows[0]) }, title ? h("h3", { class: "price-card__title" }, title) : null, note ? h("p", { class: "price-card__note" }, note) : null, rows.map(priceRow));
  const cardsOf = (id) => {
    const rows = data.rows.filter((row) => row.section === id);
    const titles = [...new Set(rows.map((row) => row.card))];
    return titles.map((title) => {
      const inside = rows.filter((row) => row.card === title);
      return card(title, inside, inside[0].card_note || "", sections.find((section) => section.id === id).title);
    });
  };
  const discard = () => {
    Object.assign(staged, saved);
    redraw();
    toast("Changes discarded");
  };
  const discardSheet = (n) => {
    const yes = h("button", { class: "btn btn--danger", type: "button", "data-autofocus": true }, "Discard");
    const s = sheet(`Discard ${n} changes?`, [h("p", {}, "Prices go back to what the website shows now."), h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Keep editing"))], { returnTo: () => main.querySelector('[data-focus="price-discard"]') });
    yes.addEventListener("click", () => {
      s.close({ silent: true });
      discard();
    });
  };
  const bar = () => {
    const n = changed().length;
    const home = back ? h("a", { class: "btn btn--quiet", href: "#/prices/check?again=1", "data-focus": "price-back" }, "Back to Check a price") : null;
    if ((!n || !data.live) && home) return h("div", { class: "price-bar", role: "region", "aria-label": "Check a price" }, h("div", { class: "btn-row" }, home));
    if (!n || !data.live) return null;
    const review = h("button", { class: "btn", type: "button", "data-focus": "price-review" }, "Review");
    review.addEventListener("click", () => plan(review, "edit", { book: staged }, () => api("prices-save", { base: data.version, kind: "edit", book: staged })));
    return h("div", { class: `price-bar${home ? " price-bar--back" : ""}`, role: "region", "aria-label": "Unsaved price changes" },
      home ? h("div", { class: "price-bar__back" }, home) : null,
      h("span", { class: "price-bar__count", role: "status" }, plural(n, "change")),
      h("div", { class: "btn-row" }, review, h("button", { class: "btn btn--quiet", type: "button", "data-focus": "price-discard", onclick: () => (n > 1 ? discardSheet(n) : discard()) }, "Discard")));
  };
  const undone = new Set();
  for (const item of data.history) if (item.kind === "undo" && item.undoes && !undone.has(item.id)) undone.add(item.undoes);
  const resetName = (item) => {
    const section = sections.find((one) => one.id === item.section);
    return section ? `Reset ${section.title}` : item.section === "all" ? "Reset all prices" : "Reset";
  };
  const entry = (item) => {
    const undo = h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": `undo-${item.id}` }, "Undo this change");
    undo.addEventListener("click", () => plan(undo, "undo", { id: item.id }, carry(() => api("prices-undo", { base: data.version, id: item.id }))));
    const chips = [item.kind === "undo" ? "Undo" : item.kind === "reset" ? resetName(item) : "", undone.has(item.id) ? "Undone" : ""].filter(Boolean);
    return h("li", { class: "history", "data-key": `history-${item.id}` },
      h("div", { class: "history__head" }, h("b", {}, item.actor_name || "Owner"), h("span", { class: "small muted" }, when(item.at)), chips.map((text) => h("span", { class: "chip" }, text))),
      h("ul", { class: "history__lines", role: "list" }, item.lines.map((line) => h("li", {}, line))),
      data.live && !undone.has(item.id) ? undo : null);
  };
  const fold = (id, title, inside, cls = "section price-fold") => h("div", { class: cls, "data-key": `fold-${id}` },
    h("button", { class: "fold wide", type: "button", "aria-expanded": String(folds[id]), "aria-controls": `price-${id}`, "data-focus": `fold-${id}`, onclick: () => {
      folds[id] = !folds[id];
      redraw(`fold-${id}`);
    } }, title, icon("chevron")),
    h("div", { class: "price-fold__body stack stack--tight", id: `price-${id}`, hidden: !folds[id] }, inside));
  const reset = () => {
    const button = h("button", { class: "btn btn--ghost", type: "button", "data-focus": "price-reset" }, "Reset all prices");
    button.addEventListener("click", () => plan(button, "reset", {}, () => api("prices-save", { base: data.version, kind: "reset" })));
    return fold("starting", "Starting prices", [h("p", { class: "small muted" }, STARTING_LINE), h("div", {}, button), h("p", { class: "small muted" }, "Puts every price back to the starting prices. You see the list before anything changes.")]);
  };
  const fixed = () => (data.fixed && data.fixed.length ? fold("fixed", "Fixed prices and rules", [
    h("dl", { class: "price-fixed" }, data.fixed.map((item) => h("div", { class: "price-fixed__row" }, h("dt", {}, item.name), h("dd", {}, item.text)))),
    h("p", { class: "small muted" }, "These need a website change."),
  ]) : null);
  const sectionReset = (section) => {
    const button = h("button", { class: "btn btn--quiet btn--sm", type: "button", "data-focus": `reset-${section.id}` }, `Reset ${section.title}`);
    button.addEventListener("click", () => plan(button, "reset", { section: section.id }, carry(() => api("prices-save", { base: data.version, kind: "reset", section: section.id }), data.rows.filter((row) => row.section === section.id).map((row) => row.key))));
    return h("div", { class: "price-section__reset" }, button, h("p", { class: "small muted" }, "Puts this section back to the starting prices. You see the list first."));
  };
  const movedIn = (rows) => rows.filter((row) => staged[row.key] !== saved[row.key]).length;
  const byCar = (rows) => [...rows].sort((a, b) => (placeOf(b) === "Manhattan") - (placeOf(a) === "Manhattan") || CAR_ORDER.indexOf(carOf(a)) - CAR_ORDER.indexOf(carOf(b)));
  const airport = () => {
    const views = h("div", { class: "seg price-view", role: "group", "aria-label": "Show airport prices" }, [["airport", "By airport"], ["car", "By car"]].map(([value, text]) => h("button", {
      type: "button", "aria-pressed": String(airView === value), "data-focus": `air-view-${value}`,
      onclick: () => {
        airView = value;
        storeSet(AIR_VIEW_KEY, value);
        redraw(`air-view-${value}`);
      },
    }, text)));
    const choices = airView === "airport" ? airports.map(([id, name]) => [id, name, airRows.filter((row) => row.airport === id)]) : cars.map((car) => [car, CAR_SHORT[car], airRows.filter((row) => carOf(row) === car)]);
    const picked = airView === "airport" ? airAt : carAt;
    const shown = choices.some(([id]) => id === picked) ? picked : (choices[0] || [""])[0];
    const chips = h("div", { class: "pills price-chips", role: "group", "aria-label": airView === "airport" ? "Airports" : "Cars" }, choices.map(([id, name, rows]) => {
      const n = movedIn([...rows, ...rows.flatMap(boroOf)]);
      return h("button", {
        type: "button", "aria-pressed": String(id === shown), "data-focus": `air-chip-${id}`, "data-key": `air-chip-${id}`,
        onclick: () => {
          if (airView === "airport") airAt = id;
          else carAt = id;
          redraw(`air-chip-${id}`);
        },
      }, name, n ? h("span", { class: "chip chip--assigned price-chips__n" }, h("span", { "aria-hidden": "true" }, String(n)), h("span", { class: "sr-only" }, `, ${n} changed`)) : null);
    }));
    const others = (row) => {
      const rows = boroOf(row);
      if (!rows.length) return null;
      const id = `${row.cls}.${row.airport}`;
      const set = rows.filter((one) => staged[one.key] !== null).length;
      const moved = movedIn(rows);
      const open = boroOpen.has(id) || moved > 0;
      const state = set ? `${set} set` : rows[0].follows_set ? "All at the New York City price" : "All by distance";
      return h("div", { class: "price-boro", "data-key": `boro-${id}` },
        h("button", { class: "fold price-boro__fold", type: "button", "aria-expanded": String(open), "aria-controls": `boro-${id}`, "data-focus": `boro-${id}`, onclick: () => {
          if (open && !moved) boroOpen.delete(id);
          else boroOpen.add(id);
          redraw(`boro-${id}`);
        } }, h("span", { class: "price-boro__label" }, h("span", {}, "Other boroughs"), h("span", { class: "small muted" }, state)), icon("chevron")),
        h("div", { class: "price-boro__body", id: `boro-${id}`, hidden: !open }, rows.map((one) => priceRow(one))));
    };
    const cardOf = ([id, name, rows]) => {
      const title = airView === "car" ? nameOf(rows[0]) : name;
      const sorted = airView === "car" ? rows : byCar(rows);
      const parts = airView === "car" ? rows.flatMap((row) => [priceRow(row, { name: row.airport_name, where: placeOf(row) }), others(row)]) : sorted.flatMap((row, i) => [i === 0 || placeOf(sorted[i - 1]) !== placeOf(row) ? h("p", { class: "price-card__sub" }, placeOf(row)) : null, priceRow(row), others(row)]);
      const missing = airView === "airport" && rows.some((row) => row.group === "nyc") && !rows.some((row) => /^sprinter/.test(row.rate || "")) ? `${rows.some((row) => row.group === "air") ? "Sprinters" : "Other cars"} to and from ${name} are priced by distance.` : "";
      return h("section", { class: "card price-card", "aria-label": title, "data-key": `air-card-${id}`, hidden: id !== shown }, h("h3", { class: "price-card__title" }, title), parts, missing ? h("p", { class: "price-card__note" }, missing) : null);
    };
    const more = data.rows.filter((row) => row.section === "airport" && !row.airport);
    const moreCards = [...new Set(more.map((row) => row.card))].map((title) => {
      const rows = more.filter((row) => row.card === title);
      return card(title, rows, rows[0].card_note || "");
    });
    return [views, chips, choices.map(cardOf), moreCards];
  };
  const sectionOf = (section) => {
    const n = changedIn(section.id);
    const open = opened.has(section.id) || n > 0;
    const cards = section.id === "airport" ? null : cardsOf(section.id);
    const inside = cards ? h("div", { class: ["routes", "pairs"].includes(section.id) && cards.length > 1 ? "price-grid price-grid--wide" : "price-stack" }, cards) : airport();
    return h("section", { class: `price-section${open ? " is-open" : ""}`, "data-section": section.id, "aria-labelledby": `ps-${section.id}` },
      h("h2", { class: "price-section__head", id: `ps-${section.id}` },
        h("button", { class: "price-section__toggle", type: "button", "aria-expanded": String(open), "aria-controls": `psb-${section.id}`, "data-focus": `section-${section.id}`, onclick: () => toggle(section.id) },
          h("span", { class: "price-section__title" }, section.title),
          n ? h("span", { class: "chip chip--assigned" }, `${n} changed`) : null,
          icon("chevron", "price-section__chevron"))),
      h("div", { class: "price-section__body", id: `psb-${section.id}`, hidden: !open },
        section.line ? h("p", { class: "price-section__line" }, section.line) : null,
        section.more ? h("p", { class: "small muted" }, section.more) : null,
        inside,
        data.live ? sectionReset(section) : null));
  };
  const jumps = () => h("nav", { class: "price-jump", "aria-label": "Price sections" }, sections.map((section) => h("button", { class: "price-jump__go", type: "button", "data-focus": `jump-${section.id}`, onclick: () => jump(section.id) }, section.title)));
  const titleOf = (id) => sections.find((section) => section.id === id).title;
  const terms = new Map(data.rows.map((row) => [row.key, termsOf(row, titleOf(row.section))]));
  const whereOf = (row) => [titleOf(row.section), row.airport_name || row.card].filter(Boolean).join(", ");
  const results = () => {
    const typed = findWords(find);
    const found = data.rows.filter((row) => findsRow(terms.get(row.key), typed));
    const status = h("p", { class: "price-found__count", role: "status", "aria-live": "polite" }, found.length > FIND_MAX ? `${plural(found.length, "price")}. The first ${FIND_MAX} are shown.` : found.length ? plural(found.length, "price") : "");
    if (!found.length) return h("div", { class: "price-found", "data-key": "price-found" }, status, h("p", { class: "price-found__none" }, "No price matches. ", h("a", { href: "#/prices/check" }, "Check a price"), " shows what any trip costs."));
    return h("div", { class: "price-found", "data-key": "price-found" }, status, h("section", { class: "card price-card", "aria-label": "Prices found" }, found.slice(0, FIND_MAX).map((row) => priceRow(row, { where: whereOf(row) }))));
  };
  const browse = () => [
    jumps(),
    h("div", { class: "price-sections" }, sections.map(sectionOf)),
    data.live ? reset() : null,
    autoCard(auto),
    fixed(),
    data.live ? h("h2", { class: "section price-head" }, "History") : null,
    data.live ? (data.history.length ? h("ul", { class: "card histories", role: "list" }, data.history.map(entry)) : h("p", { class: "small muted" }, "No price changes yet.")) : null,
  ];
  const slot = h("div", { class: "price-slot" });
  const paint = () => fill(slot, find.trim() ? results() : browse());
  const finder = h("input", { class: "input", type: "search", id: "price-find", enterkeyhint: "search", autocomplete: "off", spellcheck: "false", placeholder: "Like SUV JFK, car seat or Sprinter hourly" });
  const clearFind = h("button", { class: "icon-btn search__clear", type: "button", "aria-label": "Clear search", hidden: true }, icon("close"));
  const findAgain = () => {
    finder.value = "";
    find = "";
    clearFind.hidden = true;
    paint();
    finder.focus();
  };
  finder.addEventListener("input", () => {
    find = finder.value.slice(0, 80);
    clearFind.hidden = !finder.value;
    paint();
  });
  finder.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && finder.value) {
      event.preventDefault();
      findAgain();
    }
  });
  clearFind.addEventListener("click", findAgain);
  const findBox = h("div", { class: "field price-find" }, h("label", { class: "field__label", for: "price-find" }, "Find a price"), h("div", { class: "search" }, icon("search"), finder, clearFind));
  const body = () => {
    paint();
    return [
      codesHead("prices", "Prices", "Changes show on the website within a minute."),
      findBox,
      data.live ? null : h("p", { class: "notice notice--info", role: "status" }, icon("alert"), h("span", {}, "Prices are not on yet.")),
      slot,
      bar(),
    ];
  };
  fill(main, ...body());
  keep();
  await commit(ctx, () => watchSwitch(main));
  if (query.has("key")) history.replaceState(null, "", back ? "#/prices?back=check" : "#/prices");
  const target = linked && ctx.mine === renderToken ? main.querySelector(`[data-key="price-${linked.key}"]`) : null;
  if (target) {
    target.scrollIntoView({ block: "center" });
    if (target.tagName === "BUTTON") target.click();
  }
  if (auto) session.refresh = async () => {
    const fresh = await api("price-auto").catch((err) => {
      if (err instanceof SignedOut) expired(err);
      return null;
    });
    const card = main.querySelector('[data-key="auto-card"]');
    if (!fresh || !card || ctx.mine !== renderToken || fresh.version <= auto.version) return;
    Object.assign(auto, fresh);
    const focused = card.contains(document.activeElement);
    const next = autoCard(auto);
    card.replaceWith(next);
    if (focused) next.querySelector("#auto-switch").focus();
  };
}

const SHOW_KEY = "nlr-prices-show";
const CODE_FILTER_KEY = "nlr-codes-filter";
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_CARS = [["suv", "Business SUV"], ["premium", "Business Premium SUV"], ["first", "First Class"], ["sedan", "Executive Sedan"], ["electric", "Electric Class"], ["sprinter", "Luxury Sprinter"]];
const CODE_TRIPS = [["airport", "Airport rides"], ["city", "City rides"], ["hourly", "By the hour"]];
const CODE_STATUS = { on: ["On", "chip--assigned"], paused: ["Paused", "chip--none"], ended: ["Ended", "chip--none"], "used-up": ["Used up", "chip--open"] };
const CODE_USES = { held: "Waiting for payment", paid: "Paid", returned: "Refunded, use given back" };
const CODE_LOGS = { created: "Created", changed: "Changed", paused: "Paused", resumed: "Turned on", deleted: "Deleted" };
const CODES_OFF = "Codes are not on yet. Customers cannot use them.";
const CODE_HINT = "Short words are easy to guess. Use Make one for me for a private code.";
const CODE_CARS_HINT = "Codes do not apply to the VIP First Class SUV.";
const CODE_RULES = {
  code: "Use 3 to 20 letters and numbers.",
  discount: "Use 1 to 50 percent, or $1 to $500 in whole dollars.",
  ends_on: "Pick today or a later day.",
  max_uses: "Use 1 to 10,000, or leave it empty.",
  max_per_customer: "Use 1 to 100, or leave it empty.",
  classes: "Tick at least one car.",
  trips: "Tick at least one trip.",
  min_cents: "Use whole dollars, or leave it empty.",
  note: "Use at most 200 characters.",
};
const codeDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const listWords = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const offText = (c) => (c.kind === "percent" ? `${c.percent}% off` : `${shortMoney(c.amount_cents)} off`);
const nyDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

function coverText(c) {
  const cars = c.classes.length === CODE_CARS.length ? "All cars" : listWords(CODE_CARS.filter(([key]) => c.classes.includes(key)).map(([, name]) => name));
  const trips = c.trips.length === CODE_TRIPS.length ? "all trips" : listWords(CODE_TRIPS.filter(([key]) => c.trips.includes(key)).map(([, name]) => name.toLowerCase()));
  return c.classes.length === CODE_CARS.length && c.trips.length === CODE_TRIPS.length ? "All cars, all trips." : `${cars}. ${trips.charAt(0).toUpperCase()}${trips.slice(1)}.`;
}

function makeCode() {
  let out = "";
  while (out.length < 8) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 8) out += CODE_LETTERS[b % CODE_LETTERS.length];
  }
  return out;
}

function showSwitch(active) {
  const group = h("div", { class: "seg seg--view seg--show", role: "group", "aria-label": "Show" },
    [["prices", "Prices", "#/prices"], ["check", "Check a price", "#/prices/check"], ["codes", "Codes", "#/prices/codes"]].map(([value, text, hash]) => h("button", {
      type: "button", "aria-pressed": String(active === value), "data-value": value, "data-focus": `show-${value}`,
      onclick: () => {
        if (value !== "check") storeSet(SHOW_KEY, value);
        if (active !== value) go(hash);
      },
    }, h("span", { class: "seg__text" }, text))),
    h("span", { class: "seg__thumb", "aria-hidden": "true" }));
  return group;
}

function watchSwitch(main) {
  const group = main.querySelector(".seg--show");
  if (!group) return;
  thumbs.observe(group);
  placeThumb(group);
}

function codeField(id, label, input, hint) {
  const error = h("p", { class: "error-text", id: `${id}-error` });
  const help = hint ? h("span", { class: "field__hint", id: `${id}-hint` }, hint) : null;
  if (input.setAttribute) input.setAttribute("aria-describedby", help ? `${id}-hint` : `${id}-error`);
  return { node: h("div", { class: "field", "data-field": id }, h("label", { class: "field__label", for: id }, label), input, help, error), error, input };
}

function codeSheet(code, onSaved, returnTo) {
  const fresh = !code;
  const c = code || { code: "", kind: "percent", percent: 10, amount_cents: null, ends_on: null, max_uses: null, max_per_customer: 1, classes: CODE_CARS.map(([key]) => key), trips: CODE_TRIPS.map(([key]) => key), min_cents: null, note: "", locked: false };
  const text = (id, value, extra = {}) => h("input", { class: "input", id, value: value === null || value === undefined ? "" : String(value), autocomplete: "off", ...extra });
  const codeInput = text("c-code", c.code, { maxlength: "24", autocapitalize: "characters", spellcheck: "false", disabled: c.locked, "data-autofocus": !c.locked });
  const make = h("button", { class: "btn btn--ghost btn--sm", type: "button", disabled: c.locked }, "Make one for me");
  make.addEventListener("click", () => {
    codeInput.value = makeCode();
    codeInput.focus();
  });
  const fields = {};
  fields.code = codeField("c-code", "Code", h("span", { class: "code-row" }, codeInput, make), c.locked ? "This code has been used, so its letters stay." : CODE_HINT);
  fields.code.input = codeInput;
  codeInput.setAttribute("aria-describedby", "c-code-hint");
  const kinds = [["percent", "Percent"], ["amount", "Dollar amount"]].map(([value, name]) => h("label", { class: "check" }, h("input", { type: "radio", name: "c-kind", value, checked: c.kind === value }), name));
  const amount = text("c-amount", c.kind === "percent" ? c.percent : c.amount_cents === null ? "" : c.amount_cents / 100, { inputmode: "numeric", class: "input num" });
  const unit = (kind) => (kind === "percent" ? "Percent off" : "Dollars off");
  fields.discount = codeField("c-amount", unit(c.kind), amount, "A code never takes more than half off the ride price.");
  const unitLabel = fields.discount.node.querySelector(".field__label");
  fields.discount.node = h("fieldset", { class: "field code-kind" }, h("legend", { class: "field__label" }, "Discount"), h("div", { class: "pills-row" }, kinds), fields.discount.node);
  for (const radio of kinds.map((label) => label.querySelector("input"))) {
    radio.addEventListener("change", () => {
      unitLabel.textContent = unit(radio.value);
      amount.value = "";
    });
  }
  fields.ends_on = codeField("c-ends", "Last day to book", text("c-ends", c.ends_on, { type: "date" }), "Optional. Leave it empty for no last day. New York time.");
  fields.max_uses = codeField("c-uses", "Total uses", text("c-uses", c.max_uses, { inputmode: "numeric", class: "input num" }), "Optional. Empty means no limit.");
  fields.max_per_customer = codeField("c-each", "Uses per customer", text("c-each", c.max_per_customer, { inputmode: "numeric", class: "input num" }), "Optional. Empty means no limit.");
  const ticks = (name, list, chosen) => list.map(([value, label]) => h("label", { class: "check" }, h("input", { type: "checkbox", name, value, checked: chosen.includes(value) }), label));
  const group = (id, legend, kids, hint) => {
    const error = h("p", { class: "error-text", id: `${id}-error` });
    const set = h("fieldset", { class: "field code-ticks", "data-field": id, id, "aria-describedby": hint ? `${id}-hint` : null }, h("legend", { class: "field__label" }, legend), kids, error);
    return { node: hint ? h("div", { class: "field" }, set, h("p", { class: "field__hint", id: `${id}-hint` }, hint)) : set, error, input: null };
  };
  fields.classes = group("c-cars", "Cars", ticks("c-cars", CODE_CARS, c.classes), CODE_CARS_HINT);
  fields.trips = group("c-trips", "Trips", ticks("c-trips", CODE_TRIPS, c.trips));
  fields.min_cents = codeField("c-min", "Minimum price", text("c-min", c.min_cents === null ? "" : c.min_cents / 100, { inputmode: "numeric", class: "input num" }), "Optional. Before the code and the tip.");
  fields.note = codeField("c-note", "Note", text("c-note", c.note, { maxlength: "200" }), "Optional. Only owners see it.");
  const formError = h("p", { class: "error-text", role: "alert" });
  const save = h("button", { class: "btn", type: "submit" }, fresh ? "Make code" : "Save");
  const clear = () => {
    for (const f of Object.values(fields)) {
      f.error.textContent = "";
      if (f.input) f.input.removeAttribute("aria-invalid");
    }
    formError.textContent = "";
  };
  const mark = (names) => {
    for (const name of names) {
      const f = fields[name];
      if (!f) continue;
      f.error.textContent = CODE_RULES[name];
      if (f.input) {
        f.input.setAttribute("aria-invalid", "true");
        f.input.setAttribute("aria-describedby", `${f.input.id}-hint ${f.input.id}-error`);
      }
    }
    const first = names.map((name) => fields[name]).find(Boolean);
    if (first) (first.input || first.node.querySelector("input")).focus();
    formError.textContent = names.length ? `Check ${plural(names.length, "field")}.` : "";
  };
  const read = () => {
    const kind = form.querySelector('[name="c-kind"]:checked').value;
    const num = (input) => {
      const typed = input.value.trim().replace(/^\$\s*/, "");
      return typed === "" ? null : /^(\d{1,6}|\d{1,3},\d{3})$/.test(typed) ? Number(typed.replace(",", "")) : NaN;
    };
    const value = num(amount);
    const out = {
      code: codeInput.value.toUpperCase().replace(/[\s-]+/g, ""),
      kind,
      percent: kind === "percent" ? value : null,
      amount_cents: kind === "amount" && Number.isInteger(value) ? value * 100 : kind === "amount" ? value : null,
      ends_on: fields.ends_on.input.value || null,
      max_uses: num(fields.max_uses.input),
      max_per_customer: num(fields.max_per_customer.input),
      classes: [...form.querySelectorAll('[name="c-cars"]:checked')].map((x) => x.value),
      trips: [...form.querySelectorAll('[name="c-trips"]:checked')].map((x) => x.value),
      min_cents: (() => {
        const n = num(fields.min_cents.input);
        return Number.isInteger(n) ? n * 100 : n;
      })(),
      note: fields.note.input.value.trim(),
    };
    const bad = [];
    if (!/^[A-Z0-9]{3,20}$/.test(out.code)) bad.push("code");
    if (kind === "percent" ? !(Number.isInteger(out.percent) && out.percent >= 1 && out.percent <= 50) : !(Number.isInteger(out.amount_cents) && out.amount_cents >= 100 && out.amount_cents <= 50000)) bad.push("discount");
    if (out.ends_on && out.ends_on < nyDay() && (fresh || out.ends_on !== c.ends_on)) bad.push("ends_on");
    if (out.max_uses !== null && !(Number.isInteger(out.max_uses) && out.max_uses >= 1 && out.max_uses <= 10000)) bad.push("max_uses");
    if (out.max_per_customer !== null && !(Number.isInteger(out.max_per_customer) && out.max_per_customer >= 1 && out.max_per_customer <= 100)) bad.push("max_per_customer");
    if (!out.classes.length) bad.push("classes");
    if (!out.trips.length) bad.push("trips");
    if (out.min_cents !== null && !Number.isInteger(out.min_cents)) bad.push("min_cents");
    if (Array.from(out.note).length > 200) bad.push("note");
    return { out, bad };
  };
  const form = h("form", { class: "stack stack--tight code-form", novalidate: true }, Object.values(fields).map((f) => f.node), formError, h("div", { class: "btn-row" }, save, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Cancel")));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clear();
    const { out, bad } = read();
    if (bad.length) return mark(bad);
    const release = busy(save);
    try {
      const saved = await api("code-save", fresh ? { fields: out } : { id: c.id, version: c.version, fields: out });
      await release({ reset: false });
      s.close({ silent: true });
      onSaved(saved, fresh);
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "code-bad" && err.body && Array.isArray(err.body.problems)) return mark(err.body.problems);
      if (err.code === "code-changed") {
        s.close({ silent: true });
        toast(errorText(err), { warn: true });
        render();
        return;
      }
      formError.textContent = errorText(err);
    }
  });
  const s = sheet(fresh ? "New code" : `Edit ${c.code}`, [fresh ? null : h("p", { class: "muted" }, "A change applies to new bookings only."), form], { returnTo });
}

function codeConfirm(title, text, yesText, run, returnTo) {
  const yes = h("button", { class: "btn btn--danger", type: "button", "data-autofocus": true }, yesText);
  const error = h("p", { class: "error-text", role: "alert" });
  const s = sheet(title, [h("p", {}, text), h("div", { class: "btn-row" }, yes, h("button", { class: "btn btn--quiet", type: "button", onclick: () => s.close() }, "Keep it")), error], { returnTo });
  yes.addEventListener("click", async () => {
    const release = busy(yes);
    try {
      await run();
      await release({ reset: false });
      s.close({ silent: true });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (err.code === "code-changed") {
        s.close({ silent: true });
        toast(errorText(err), { warn: true });
        render();
        return;
      }
      error.textContent = errorText(err);
    }
  });
}

function codesHead(active, title, note) {
  return h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, "Owner only"), h("h1", { class: "title", tabindex: "-1" }, title), h("p", { class: "muted" }, note)), h("div", { class: "page-head__side" }, showSwitch(active)));
}

const CODES_NOTE = "Customers type a code on the booking page. It comes off the ride price.";

async function codesView(ctx) {
  const main = ctx.view;
  storeSet(SHOW_KEY, "codes");
  const data = await api("codes");
  if (ctx.mine !== renderToken) return;
  let filter = storeGet(CODE_FILTER_KEY) === "all" ? "all" : "on";
  const after = (message, focus) => {
    toast(message);
    render().then(() => focus && refocus(document.getElementById("main"), `[data-focus="${focus}"]`));
  };
  const card = (c) => {
    const [status, tone] = CODE_STATUS[c.status] || CODE_STATUS.on;
    const pause = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": `pause-${c.code}` }, c.paused ? "Turn on" : "Pause");
    pause.addEventListener("click", async () => {
      const release = busy(pause);
      try {
        await api("code-pause", { id: c.id, version: c.version, paused: !c.paused });
        await release({ reset: false });
        after(c.paused ? `${c.code} is on.` : `${c.code} is paused.`, `pause-${c.code}`);
      } catch (err) {
        if (err instanceof SignedOut) return expired(err);
        await release();
        toast(errorText(err), { warn: true });
        if (err.code === "code-changed") render();
      }
    });
    const edit = h("button", { class: "btn btn--ghost btn--sm", type: "button", "data-focus": `edit-${c.code}` }, "Edit");
    edit.addEventListener("click", () => codeSheet(c, (saved) => after(`${saved.code} saved. It applies to new bookings.`, `edit-${saved.code}`), () => main.querySelector(`[data-focus="edit-${c.code}"]`)));
    const remove = c.locked ? null : h("button", { class: "btn btn--quiet btn--sm code-card__delete", type: "button", "data-focus": `delete-${c.code}` }, "Delete");
    if (remove) remove.addEventListener("click", () => codeConfirm(`Delete ${c.code}?`, "Nobody has used it.", "Delete code", async () => {
      await api("code-delete", { id: c.id, version: c.version });
      after(`${c.code} deleted.`);
    }, () => main.querySelector(`[data-focus="delete-${c.code}"]`)));
    return h("article", { class: "card code-card", "data-key": `code-${c.code}` },
      h("div", { class: "code-card__head" }, h("a", { class: "code-card__code", href: `#/prices/codes/${c.id}` }, c.code), h("span", { class: "code-card__off" }, offText(c)), h("span", { class: `chip ${tone}` }, status)),
      h("p", { class: "code-card__line" }, [c.max_uses === null ? `Used ${c.used}` : `Used ${c.used} of ${c.max_uses}`, c.ends_on ? `Ends ${codeDay.format(new Date(`${c.ends_on}T12:00:00Z`))}` : ""].filter(Boolean).join(". ")),
      h("p", { class: "code-card__line muted" }, coverText(c)),
      c.note ? h("p", { class: "code-card__line small muted" }, c.note) : null,
      h("div", { class: "btn-row" }, edit, h("a", { class: "btn btn--quiet btn--sm", href: `#/prices/codes/${c.id}` }, "Usage"), pause, remove));
  };
  const filterSeg = h("div", { class: "seg seg--range seg--codes", role: "group", "aria-label": "Show codes" },
    [["on", "On now"], ["all", "All codes"]].map(([value, text]) => h("button", { type: "button", "aria-pressed": String(filter === value), "data-value": value, onclick: () => {
      if (filter === value) return;
      filter = value;
      storeSet(CODE_FILTER_KEY, value);
      for (const b of filterSeg.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.value === value));
      placeThumb(filterSeg);
      fill(list, ...cards());
    } }, text)),
    h("span", { class: "seg__thumb", "aria-hidden": "true" }));
  const make = h("button", { class: "btn", type: "button", "data-focus": "code-new" }, icon("plus"), "New code");
  make.addEventListener("click", () => codeSheet(null, (saved) => after(`${saved.code} made.`), () => main.querySelector('[data-focus="code-new"]')));
  const cards = () => {
    const shownCodes = data.codes.filter((c) => filter === "all" || c.status === "on");
    if (!shownCodes.length) return [empty(data.codes.length ? "No codes on" : "No codes yet", data.codes.length ? "Choose All codes to see paused and ended codes." : "Make a code to give customers money off.", { glyph: "tag", quiet: true })];
    const hidden = data.codes.length - shownCodes.length;
    return [...shownCodes.map(card), hidden ? h("p", { class: "small muted", "data-key": "codes-hidden" }, hidden === 1 ? "1 code is paused or ended. Choose All codes to see it." : `${hidden} codes are paused or ended. Choose All codes to see them.`) : null];
  };
  const list = h("div", { class: "code-list" }, cards());
  fill(main,
    codesHead("codes", "Codes", CODES_NOTE),
    data.live ? null : h("p", { class: "notice notice--info", role: "status" }, icon("alert"), h("span", {}, CODES_OFF)),
    h("div", { class: "toolbar code-bar" }, make, filterSeg),
    list);
  await commit(ctx, () => {
    watchSwitch(main);
    thumbs.observe(filterSeg);
    placeThumb(filterSeg);
  });
}

async function codeView(ctx, { id }) {
  const main = ctx.view;
  const data = await api("code", { id });
  if (ctx.mine !== renderToken) return;
  const c = data.code;
  const [status, tone] = CODE_STATUS[c.status] || CODE_STATUS.on;
  const t = data.tiles;
  const use = (u) => h("li", { class: "code-use", "data-key": `use-${u.ref}` },
    h("div", { class: "code-use__head" }, u.booking_id ? h("a", { class: "link", href: `#/booking/${u.booking_id}` }, u.ref) : h("b", {}, u.ref), h("span", { class: "small muted" }, day(u.at)), h("span", { class: `chip ${u.state === "returned" ? "chip--refunded" : u.over_limit ? "chip--open" : u.state === "held" ? "chip--none" : "chip--ok"}` }, u.state !== "returned" && u.over_limit ? "Over the limit" : CODE_USES[u.state])),
    h("span", {}, [u.rider, `${money(u.cents)} off`, u.total_cents === null || u.total_cents === undefined ? "" : `${money(u.total_cents - (u.refunded_cents || 0))} paid`].filter(Boolean).join(". ")));
  const entry = (item, i) => h("li", { class: "history", "data-key": `log-${i}` },
    h("div", { class: "history__head" }, h("b", {}, item.actor_name || "Owner"), h("span", { class: "small muted" }, when(item.at)), h("span", { class: "chip" }, CODE_LOGS[item.kind] || "Changed")),
    item.lines.length ? h("ul", { class: "history__lines", role: "list" }, item.lines.map((line) => h("li", {}, line))) : null);
  fill(main,
    h("a", { class: "back", href: "#/prices/codes" }, icon("chevron"), "Codes"),
    h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, "Owner only"), h("h1", { class: "title", tabindex: "-1" }, c.code), h("p", { class: "muted" }, `${offText(c)}. ${coverText(c)}`)), h("span", { class: `chip ${tone}` }, status)),
    data.live ? null : h("p", { class: "notice notice--info", role: "status" }, icon("alert"), h("span", {}, CODES_OFF)),
    h("div", { class: "stats stats--money", role: "group", "aria-label": "Usage", "data-key": "code-tiles" },
      stat("Bookings", String(t.bookings), { tone: "gold" }), stat("Discount given", money(t.given_cents), { tone: "gold" }), stat("Paid after the code", money(t.paid_cents), { tone: "gold" }), stat("Held now", String(t.held), { note: t.held ? "Payments in progress" : "" })),
    c.test ? h("p", { class: "small muted code-test", "data-key": "code-test" }, `Test bookings: ${c.test}`) : null,
    h("h2", { class: "section price-head" }, "Uses"),
    data.uses.length ? h("ul", { class: "card histories code-uses", role: "list" }, data.uses.map(use)) : h("p", { class: "small muted" }, "No bookings with this code yet."),
    h("h2", { class: "section price-head" }, "History"),
    h("ul", { class: "card histories", role: "list" }, data.log.map(entry)));
  await commit(ctx);
}

const CHECKS_KEY = "nlr-price-checks";
const CHECK_NOTE = "See what the website charges for any trip.";
const CHECK_TRIPS = [["one", "One way"], ["round", "Round trip"], ["hour", "By the hour"]];
const CHECK_COUNTS = [["infant_seats", "Infant seats"], ["toddler_seats", "Child seats"], ["booster_seats", "Booster seats"], ["small_dogs", "Small dogs"], ["large_dogs", "Large dogs"]];
const clockText = (value) => {
  const [hh, mm] = String(value || "").split(":").map(Number);
  return Number.isInteger(hh) && Number.isInteger(mm) ? `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}` : "";
};

function checksRead() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(CHECKS_KEY) || "[]");
    return Array.isArray(kept) ? kept.filter((item) => item && typeof item.label === "string" && item.body && typeof item.body === "object").slice(0, 5) : [];
  } catch {
    return [];
  }
}

function checksWrite(list) {
  try {
    if (list.length) sessionStorage.setItem(CHECKS_KEY, JSON.stringify(list.slice(0, 5)));
    else sessionStorage.removeItem(CHECKS_KEY);
  } catch {}
}

const changeHref = (key) => `#/prices?key=${encodeURIComponent(key)}&back=check`;
const checkMoney = (cents) => (cents === null ? "Not offered" : money(cents));
const checkMove = (was, will) => (was === null || will === null ? "" : was === will ? "No change" : `${money(Math.abs(will - was))} ${will > was ? "more" : "less"}`);
const changeLink = (key, name) => h("a", { class: "btn btn--quiet btn--sm check-change", href: changeHref(key), "aria-label": `Change ${name}`, onclick: () => history.replaceState(null, "", "#/prices/check?again=1") }, "Change");

function checkResult(data, opened, toggle) {
  const t = data.trip;
  const route = t.hours ? `${t.from_name}, ${plural(t.hours, "hour")}` : [t.from_name, ...t.stops, t.to_name].join(" to ");
  const legs = t.legs.filter((leg) => leg.miles !== undefined && !leg.back);
  const drive = legs.length ? `${legs[0].miles} miles, ${legs[0].minutes} min` : "";
  const back = t.back ? `Return ${dateOnly(t.back.date)}, ${clockText(t.back.time)}` : "";
  const staged = data.staged ? `With ${plural(data.staged, "unpublished change")}` : data.published_at ? `Prices published ${when(data.published_at)}` : data.live ? "Starting prices" : "Starting prices, not on yet";
  const head = h("div", { class: "check-result__head" },
    h("h2", { id: "check-result-title", tabindex: "-1" }, route),
    h("p", { class: "muted" }, [`${dateOnly(t.date)}, ${clockText(t.time)}`, back, drive].filter(Boolean).join(". ")),
    h("span", { class: "chip check-result__chip" }, staged));
  const notes = [data.note, data.hold_text].filter(Boolean).map((text) => h("p", { class: "notice notice--info" }, icon("alert"), h("span", {}, text)));
  if (data.quote_only) {
    return [head, ...notes,
      h("p", { class: "check-quote" }, h("b", {}, "The website asks the customer to send this trip."), " ", data.reason_text),
      h("ul", { class: "check-cars", role: "list" }, data.cars.map((car) => h("li", { class: "check-car check-car--quiet" }, h("span", { class: "check-car__name" }, car.name), car.reason_text ? h("span", { class: "small muted" }, car.reason_text) : null)))];
  }
  const row = (car, i) => {
    const open = opened === i;
    const id = `check-car-${i}`;
    const shown = data.staged ? car.staged_cents : car.total_cents;
    const move = data.staged ? checkMove(car.total_cents, car.staged_cents) : "";
    const whys = data.staged && car.now_reason_text && car.reason_text && car.now_reason_text !== car.reason_text ? [`Now: ${car.now_reason_text}`, `With your changes: ${car.reason_text}`] : [data.staged ? car.reason_text || car.now_reason_text : car.reason_text];
    const why = whys.some(Boolean) ? h("span", { class: "small muted check-car__why" }, whys.filter(Boolean).map((text) => h("span", {}, text))) : null;
    if (car.total_cents === null && (!data.staged || car.staged_cents === null)) return h("li", { class: "check-car check-car--quiet", "data-key": `check-${car.rate}-${car.vehicle}` }, h("span", { class: "check-car__name" }, car.name), why);
    const lines = h("ul", { class: "check-lines", role: "list" }, car.lines.map((line) => h("li", { class: "check-line" },
      h("span", { class: "check-line__label" }, line.label), h("span", { class: "check-line__cents" }, money(line.cents)),
      line.note ? h("span", { class: "small muted check-line__note" }, line.note) : null,
      line.key ? changeLink(line.key, line.label) : null)));
    const how = car.how.length || car.offers.length ? [h("h3", { class: "check-how__title" }, "How this price was made"), h("ul", { class: "check-how", role: "list" }, [...car.how, ...car.offers].map((line) => h("li", { class: "check-line" }, h("span", { class: "check-line__text" }, line.text), line.key ? changeLink(line.key, line.text) : null)))] : [];
    const panel = h("div", { class: "check-car__panel", id, hidden: !open },
      car.reason_text ? h("p", { class: "small" }, car.reason_text) : null,
      shown === null ? null : [data.staged ? h("h3", { class: "check-how__title" }, "With your changes") : null, lines, how, car.notes.length ? h("ul", { class: "check-notes", role: "list", "aria-label": "Notes" }, car.notes.map((note) => h("li", { class: "small muted" }, note))) : null]);
    return h("li", { class: `check-car${open ? " is-open" : ""}`, "data-key": `check-${car.rate}-${car.vehicle}` },
      h("button", { class: "check-car__go", type: "button", "aria-expanded": String(open), "aria-controls": id, "data-focus": `check-car-${i}`, onclick: () => toggle(i) },
        h("span", { class: "check-car__name" }, car.name),
        data.staged
          ? h("span", { class: "check-car__compare" }, h("span", {}, "Now ", h("b", {}, checkMoney(car.total_cents))), h("span", {}, "With your changes ", h("b", {}, checkMoney(car.staged_cents))), move ? h("span", { class: "check-car__move" }, move) : null)
          : h("span", { class: "check-car__total" }, checkMoney(car.total_cents)),
        why,
        car.tag ? h("span", { class: "chip check-car__tag" }, car.tag) : null,
        icon("chevron", "check-car__chevron")),
      panel);
  };
  return [head, ...notes, h("ul", { class: "check-cars", role: "list" }, data.cars.map(row))];
}

async function checkView(ctx, { query }) {
  const main = ctx.view;
  const form = await api("prices-check-form");
  if (ctx.mine !== renderToken) return;
  let kind = "one";
  let result = null;
  let opened = -1;
  const endField = (id, label) => {
    const field = placeField({ id, label });
    let quick = null;
    field.input.addEventListener("input", () => (quick = null));
    const pick = (place) => {
      field.restore({ text: place.label });
      quick = place;
      field.input.removeAttribute("aria-invalid");
    };
    const chips = h("div", { class: "pills check-chips", role: "group", "aria-label": `${label}, quick places` }, form.places.map((place) => h("button", { type: "button", onclick: () => pick(place) }, place.label)));
    field.el.append(chips);
    return {
      ...field,
      read: () => (quick && field.input.value.trim() === quick.label ? { id: quick.id } : field.value()),
      set: (value) => {
        const place = value && value.id ? form.places.find((item) => item.id === value.id) : null;
        if (place) pick(place);
        else field.restore(value || null);
      },
    };
  };
  const from = endField("c-from", "From");
  const to = endField("c-to", "To");
  const stops = [];
  const stopBox = h("div", { class: "stack stack--tight" });
  const addStop = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, icon("plus"), "Add a stop");
  const stopAt = (value) => {
    const field = placeField({ id: `c-stop${stops.length + 1}`, label: `Stop ${stops.length + 1}`, optional: true });
    if (value) field.restore(value);
    stops.push(field);
    stopBox.append(field.el);
    addStop.hidden = stops.length >= 2;
    return field;
  };
  addStop.addEventListener("click", () => stopAt().input.focus());
  const date = h("input", { class: "input", id: "c-date", type: "date", value: form.date, required: true });
  const clock = h("input", { class: "input", id: "c-time", type: "time", value: form.time, required: true });
  const backDate = h("input", { class: "input", id: "c-rdate", type: "date", value: form.date });
  const backTime = h("input", { class: "input", id: "c-rtime", type: "time", value: "18:00" });
  const hours = h("select", { class: "select", id: "c-hours" }, form.hours.map((n) => h("option", { value: String(n) }, plural(n, "hour"))));
  const pax = numberInput("c-pax", form.passengers, 1, 14);
  const counts = CHECK_COUNTS.map(([name, text]) => [name, editField(text, numberInput(`c-${name}`, 0, 0, name.endsWith("dogs") ? 3 : 14))]);
  const meet = h("input", { type: "checkbox", id: "c-meet" });
  const more = h("div", { class: "form-grid wide check-more", id: "c-more", hidden: true }, h("div", { class: "counts wide" }, counts.map(([, el]) => el)), h("label", { class: "check wide" }, meet, "Meet and greet inside the airport"));
  const fold = h("button", { class: "fold wide", type: "button", "aria-expanded": "false", "aria-controls": "c-more" }, "More: child seats, dogs, meet and greet", icon("chevron"));
  fold.addEventListener("click", () => {
    more.hidden = !more.hidden;
    fold.setAttribute("aria-expanded", String(!more.hidden));
  });
  const toBox = h("div", { class: "wide stack stack--tight" }, stopBox, h("div", { class: "btn-row" }, addStop), to.el);
  const backBox = h("div", { class: "form-grid wide", hidden: true }, editField("Return date", backDate), editField("Return time", backTime));
  const hoursBox = h("div", { class: "wide", hidden: true }, editField("Hours", hours));
  const error = h("p", { class: "error-text wide", role: "alert", id: "c-error" });
  const go = h("button", { class: "btn btn--block", type: "submit" }, "Check price");
  const out = h("section", { class: "card check-result", "aria-live": "polite", "aria-labelledby": "check-result-title", hidden: true });
  const recent = h("div", { class: "check-recent" });
  const another = h("div", { class: "btn-row check-again", hidden: true }, h("button", { class: "btn btn--ghost", type: "button", onclick: () => again() }, "Check another"));
  const kinds = h("div", { class: "seg seg--trip", role: "group", "aria-label": "Trip" }, CHECK_TRIPS.map(([value, text]) => h("button", { type: "button", "aria-pressed": String(value === kind), "data-value": value, onclick: () => setKind(value) }, text)));
  function setKind(value) {
    kind = value;
    for (const button of kinds.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.value === value));
    toBox.hidden = value === "hour";
    backBox.hidden = value !== "round";
    hoursBox.hidden = value !== "hour";
  }
  const markOf = (field) => ({ trip: kinds.querySelector("button"), from: from.input, to: to.input, stops: stops[0] ? stops[0].input : addStop, date, return: backDate, passengers: pax, hours, more: fold })[field];
  const clear = () => {
    error.textContent = "";
    for (const el of main.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
  };
  const bodyOf = () => ({
    trip: kind,
    from: from.read(),
    ...(kind !== "hour" && { to: to.read(), stops: stops.map((field) => field.value()).filter(Boolean) }),
    date: date.value,
    time: clock.value,
    ...(kind === "round" && { return_date: backDate.value, return_time: backTime.value }),
    ...(kind === "hour" && { hours: Number(hours.value) }),
    passengers: Number(pax.value || 0),
    ...Object.fromEntries(counts.map(([name]) => [name, Number(main.querySelector(`#c-${name}`).value || 0)])),
    meet: meet.checked,
  });
  const labelOf = (body) => {
    const name = (end) => (end && end.id ? (form.places.find((item) => item.id === end.id) || {}).label : end && end.text) || "";
    const seats = body.infant_seats + body.toddler_seats + body.booster_seats;
    const dogs = body.small_dogs + body.large_dogs;
    return [
      body.trip === "hour" ? `${name(body.from)}, ${plural(body.hours, "hour")}` : `${name(body.from)} to ${name(body.to)}${body.trip === "round" ? ", round trip" : ""}`,
      `${dateOnly(body.date)}, ${clockText(body.time)}`,
      body.stops && body.stops.length ? plural(body.stops.length, "stop") : "",
      body.passengers !== form.passengers ? plural(body.passengers, "passenger") : "",
      seats ? plural(seats, "child seat") : "",
      dogs ? plural(dogs, "dog") : "",
      body.meet ? "meet and greet" : "",
    ].filter(Boolean).join(", ");
  };
  const drawRecent = () => {
    const list = checksRead();
    fill(recent, list.length ? [h("h2", { class: "section price-head" }, "Recent checks"), h("ul", { class: "check-recents", role: "list" }, list.map((item, i) => h("li", {}, h("button", { class: "fold", type: "button", "data-focus": `recent-${i}`, onclick: () => rerun(item.body) }, item.label, icon("arrow")))))] : []);
  };
  const toggle = (i) => {
    opened = opened === i ? -1 : i;
    for (const [n, item] of [...out.querySelectorAll(".check-cars > .check-car")].entries()) {
      const go = item.querySelector(".check-car__go");
      if (!go) continue;
      item.classList.toggle("is-open", n === opened);
      go.setAttribute("aria-expanded", String(n === opened));
      item.querySelector(".check-car__panel").hidden = n !== opened;
    }
    refocus(out, `[data-focus="check-car-${i}"]`);
  };
  const run = async (body) => {
    clear();
    const kept = form.live ? stagedKept() : null;
    const release = busy(go);
    try {
      result = await api("prices-check", kept ? { ...body, changes: kept.book, base: kept.version } : body);
      await release();
      opened = -1;
      const label = labelOf(body);
      checksWrite([{ label, body }, ...checksRead().filter((item) => item.label !== label)]);
      drawRecent();
      fill(out, checkResult(result, opened, toggle));
      out.hidden = false;
      another.hidden = false;
      const title = out.querySelector("#check-result-title");
      title.scrollIntoView({ block: "start", behavior: canMove() ? "smooth" : "auto" });
      title.focus({ preventScroll: true });
    } catch (err) {
      if (err instanceof SignedOut) return expired(err);
      await release();
      if (kept && (err.code === "prices-changed" || err.code === "prices-off")) {
        stagedWrite(0, null, 0);
        toast(errorText(err), { warn: true });
        return run(body);
      }
      error.textContent = (err.body && err.body.text) || errorText(err);
      const target = err.body && err.body.field ? markOf(err.body.field) : null;
      if (target) {
        target.setAttribute("aria-invalid", "true");
        target.setAttribute("aria-describedby", error.id);
        target.focus();
      }
    }
  };
  const restore = (body) => {
    setKind(CHECK_TRIPS.some(([value]) => value === body.trip) ? body.trip : "one");
    from.set(body.from);
    to.set(body.to);
    for (const [i, stop] of (Array.isArray(body.stops) ? body.stops : []).slice(0, 2).entries()) (stops[i] || stopAt()).restore(stop);
    for (const [input, value] of [[date, body.date], [clock, body.time], [backDate, body.return_date], [backTime, body.return_time], [hours, body.hours], [pax, body.passengers], [meet, body.meet]]) {
      if (value === undefined) continue;
      if (input.type === "checkbox") input.checked = value === true;
      else input.value = String(value);
    }
    for (const [name] of counts) if (Number.isInteger(body[name])) main.querySelector(`#c-${name}`).value = String(body[name]);
  };
  const rerun = (body) => {
    restore(body);
    run(bodyOf());
  };
  const again = () => {
    out.hidden = true;
    another.hidden = true;
    opened = -1;
    from.input.scrollIntoView({ block: "center", behavior: canMove() ? "smooth" : "auto" });
    from.input.focus({ preventScroll: true });
  };
  const formEl = h("form", {
    class: "card card__pad form-grid check-form", novalidate: true, "aria-label": "Trip to check",
    onsubmit: (event) => {
      event.preventDefault();
      run(bodyOf());
    },
  },
  h("div", { class: "wide" }, kinds),
  h("div", { class: "wide" }, from.el),
  toBox,
  editField("Date", date),
  editField("Time", clock),
  backBox,
  hoursBox,
  editField("Passengers", pax),
  fold,
  more,
  error,
  h("div", { class: "wide" }, go));
  fill(main,
    codesHead("check", "Check a price", CHECK_NOTE),
    form.live ? null : h("p", { class: "notice notice--info", role: "status" }, icon("alert"), h("span", {}, "Prices are not on yet. The website uses the starting prices.")),
    formEl,
    out,
    another,
    recent,
    h("p", { class: "small muted check-foot" }, "Before tip and discount codes."));
  drawRecent();
  await commit(ctx, () => watchSwitch(main));
  const last = query.get("again") === "1" ? checksRead()[0] : null;
  if (query.has("again")) history.replaceState(null, "", "#/prices/check");
  if (last) rerun(last.body);
}

const TITLES = { today: "Today", bookings: "Bookings", drivers: "Drivers", team: "Team", prices: "Prices" };

const ORDER = ["today", "bookings", "drivers", "team", "prices"];
let shown = null;
let routeWait = null;
const scrolls = new Map();

function typesFor(from, to) {
  if (!from) return ["tab"];
  if (to.depth !== from.depth) return to.depth > from.depth ? ["tab", "forward"] : ["tab", "back"];
  return ORDER.indexOf(to.tab) < ORDER.indexOf(from.tab) ? ["tab", "back"] : ["tab"];
}

function pageFor(top, id, extra) {
  if (!top) return dashboardView;
  if (top === "watch" && !id) return watchView;
  if (top === "bookings" && id === "new" && canAdd()) return newBookingView;
  if (top === "bookings") return bookingsView;
  if (top === "booking" && id && extra === "edit") return editView;
  if (top === "booking" && id && !extra) return bookingView;
  if (top === "booking" && id && extra === "trip") return tripView;
  if (top === "drivers" && id === "new") return driverForm;
  if (top === "drivers" && !id) return driversView;
  if (top === "driver" && id && extra === "edit") return driverForm;
  if (top === "driver" && id && !extra) return driverView;
  if (top === "team" && isOwner()) return teamView;
  if (top === "prices" && !id && isOwner()) return storeGet(SHOW_KEY) === "codes" && !route().query.has("key") ? (ctx) => {
    history.replaceState(null, "", "#/prices/codes");
    return codesView(ctx);
  } : pricesView;
  if (top === "prices" && id === "check" && !extra && isOwner()) return checkView;
  if (top === "prices" && id === "codes" && !extra && isOwner()) return codesView;
  if (top === "prices" && id === "codes" && /^[0-9a-f-]{36}$/.test(extra || "") && isOwner()) return (ctx) => codeView(ctx, { id: extra });
  return null;
}

function frameFor(top, id, extra) {
  const head = (eyebrow, title, note, ...rest) => h("div", { class: "page-head" }, h("div", {}, h("span", { class: "eyebrow" }, eyebrow), h("h1", { class: "title", tabindex: "-1" }, title), note ? h("p", { class: "muted" }, note) : null), ...rest);
  const back = (href, label) => h("a", { class: "back", href }, icon("chevron"), label);
  if (!top) return [head(formats.longDay.format(new Date()), `${greeting()}, ${firstName(session.me.name)}`, "", daySwitch("today"), h("a", { class: "btn btn--ghost", href: "#/bookings" }, icon("search"), "Find a booking"), newButton())];
  if (top === "watch") return [head("Dispatch", "Watch", WATCH_NOTE, daySwitch("watch"))];
  if (top === "bookings" && id === "new" && canAdd()) return [back("#/", "Today"), head("Bookings", "New booking", NEW_NOTE)];
  if (top === "bookings") {
    const query = route().query;
    const view = query.has("when") ? "list" : ["list", "calendar"].includes(query.get("view")) ? query.get("view") : storedView();
    const frame = head([h("span", { class: "eyebrow__label" }, listLabel(view, windowOf(query))), h("span", { class: "count", role: "status", hidden: view === "calendar" })], "Bookings", "", h("div", { class: "page-head__side" }, viewSwitch(view)));
    if (view === "calendar") frame.classList.add("page-head--cal");
    return [frame];
  }
  if (top === "drivers" && !id) return [head("Saved profiles", "Drivers", "", h("a", { class: "btn", href: "#/drivers/new" }, icon("plus"), "Add driver"))];
  if (top === "drivers") return [back("#/drivers", "Drivers"), head("New profile", "Add a driver", "Saved once, used for every booking.")];
  if (top === "team") return [head("Owner only", "Team", "Dispatchers see bookings and drivers. They never see prices or payments.")];
  if (top === "prices" && id === "codes" && extra) return [h("a", { class: "back", href: "#/prices/codes" }, icon("chevron"), "Codes")];
  if (top === "prices" && id === "check") return [codesHead("check", "Check a price", CHECK_NOTE)];
  if (top === "prices" && (id === "codes" || (storeGet(SHOW_KEY) === "codes" && !route().query.has("key")))) return [codesHead("codes", "Codes", CODES_NOTE)];
  if (top === "prices") return [codesHead("prices", "Prices", "Changes show on the website within a minute.")];
  if (top === "booking" && (extra === "edit" || extra === "trip")) return [back(`#/booking/${id}`, "Booking")];
  if (top === "booking") return [back(session.list, "Bookings")];
  if (top === "driver" && !extra) return [back("#/drivers", "Drivers")];
  return [];
}

function fillIn(before, view) {
  const was = [...before.children];
  [...view.children].forEach((el, i) => {
    if (!was[i] || !same(was[i], el)) el.classList.add("row-in");
  });
}

function install(ctx, view, after) {
  if (ctx.mine !== renderToken) return;
  if (!shellReady()) shell();
  setActive(ctx.to.tab);
  const main = document.getElementById("main");
  const framing = view === ctx.frame;
  const before = main.querySelector(":scope > .view:not(.view--bones)");
  const carry = framing ? 0 : ctx.carry;
  if (!framing && ctx.framed && carry === undefined && !moving && before) fillIn(before, view);
  if (framing || carry !== undefined || (!ctx.moved && !ctx.enter && !ctx.framed)) {
    view.classList.add("view-in", ...(ctx.types.includes("back") ? ["view-in--back"] : []));
    if (carry) view.style.setProperty("animation-delay", `${-Math.round(carry)}ms`);
  }
  main.replaceChildren(view);
  ctx.framed = true;
  if (framing) {
    ctx.framedAt = performance.now();
    main.setAttribute("aria-busy", "true");
    window.scrollTo(0, 0);
    return;
  }
  main.removeAttribute("aria-busy");
  busyBar(false);
  shown = { ...ctx.to };
  window.scrollTo(0, ctx.to.depth ? 0 : scrolls.get(location.hash) || 0);
  if (after) after();
  if (ctx.focus) (view.querySelector("h1[tabindex]") || main).focus({ preventScroll: true });
}

async function commit(ctx, after) {
  if (ctx.boot) await ctx.wait();
  else ctx.wait();
  clearTimeout(ctx.late);
  if (ctx.mine !== renderToken) return false;
  if (routeWait === ctx.wait) routeWait = null;
  const run = () => install(ctx, ctx.view, after);
  if (!ctx.framed) {
    ctx.moved = canMove();
    swap(run, ctx.types);
    return true;
  }
  const age = performance.now() - ctx.framedAt;
  if (age < ms("--t-page")) {
    ctx.carry = age;
    run();
  } else swap(run, ["fill"]);
  return true;
}

async function render({ focus = false } = {}) {
  const mine = ++renderToken;
  stopPolling();
  closeSheets();
  if (session.tell && location.hash !== `#/booking/${session.tell.id}`) {
    tellLater(session.tell);
    session.tell = null;
  }
  if (routeWait) routeWait();
  routeWait = null;
  if (!session.me) return signinView();
  if (session.me.set_password) return passwordGate();
  const { parts, query } = route();
  const [top, id, extra] = parts;
  const view = pageFor(top, id, extra);
  if (!view) return go("#/");
  const active = top === "bookings" || top === "booking" ? "bookings" : top === "drivers" || top === "driver" ? "drivers" : top === "team" ? "team" : top === "prices" ? "prices" : "today";
  document.title = `${TITLES[active]} | NYC LUX RIDE Dispatch`;
  const enter = !shellReady();
  const boot = enter && Boolean(document.querySelector(".gate__card--loading"));
  const to = { tab: active, depth: (top === "driver" || top === "booking") && (extra === "edit" || extra === "trip") ? 2 : top === "booking" || top === "driver" || (top === "drivers" && id) || (top === "prices" && extra) || (top === "bookings" && id === "new") ? 1 : 0 };
  const ctx = { mine, view: h("div", { class: "view" }), to, focus, enter, boot, types: boot ? [] : enter ? ["enter"] : typesFor(shown, to) };
  const old = enter ? null : document.querySelector("#main > .view");
  ctx.wait = routeWait = pending(() => {
    if (ctx.mine !== renderToken) return;
    if (!boot) {
      if (old && old.isConnected) old.classList.add("is-stale");
      return;
    }
    shell();
    setActive(active);
    const calendarFirst = top === "bookings" && !id && !query.has("when") && (query.get("view") || storedView()) === "calendar";
    loading(document.getElementById("main"), calendarFirst ? { rides: 3, strip: true } : SHAPES[extra || (top === "drivers" && id) || (top === "bookings" && id === "new") ? "form" : top || ""] || { rides: 3 });
  });
  if (!enter) {
    setActive(active);
    ctx.frame = h("div", { class: "view" }, frameFor(top, id, extra));
    if (old) {
      old.inert = true;
      old.classList.remove("view-in", "view-in--back");
      document.getElementById("main").setAttribute("aria-busy", "true");
      ctx.late = setTimeout(() => {
        if (ctx.mine !== renderToken) return;
        install(ctx, ctx.frame);
        busyBar(true);
      }, ms("--wait-page"));
    } else install(ctx, ctx.frame);
  }
  try {
    await view(ctx, { query, id: top === "drivers" ? null : id });
  } catch (err) {
    if (err instanceof SignedOut) return expired(err);
    if (mine !== renderToken) return;
    failure(ctx.view, err, () => render());
    await commit(ctx);
    return;
  }
  if (mine !== renderToken) return;
  if (session.open === null || Date.now() - session.seen > BADGE_MS) refreshBadge();
}

function start(options = {}) {
  if (!start.bound) {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.addEventListener("hashchange", (event) => {
      scrolls.set(new URL(event.oldURL).hash, window.scrollY);
      render({ focus: true });
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && session.refresh) session.refresh();
    });
    window.addEventListener("online", () => {
      offline(false);
      loadAgain();
      setTimeout(loadAgain, AGAIN_MS);
    });
    setInterval(() => {
      if (shellReady() && !document.hidden && Date.now() - session.seen > BADGE_MS) refreshBadge();
    }, BADGE_MS);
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
