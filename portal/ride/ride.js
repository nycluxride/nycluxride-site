(() => {
"use strict";

const TZ = "America/New_York";
const SVG = "http://www.w3.org/2000/svg";
const DISPATCH = "+16467750556";
const DISPATCH_TEXT = "(646) 775-0556";
const GUEST = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const STEPS = ["assigned", "on_the_way", "arrived", "onboard", "completed"];
const LIVE = ["on_the_way", "arrived", "onboard"];
const ACTIONS = [
  { status: "on_the_way", label: "On the Way", hint: "Leaving for the pickup now" },
  { status: "arrived", label: "Arrived", hint: "Waiting at the pickup spot" },
  { status: "onboard", label: "Passenger Onboard", hint: "Rider is in the car" },
  { status: "completed", label: "Ride Completed", hint: "Rider is out, closes this link" },
];
const CHIP = { assigned: "Assigned", on_the_way: "On the way", arrived: "Arrived", onboard: "Passenger onboard", completed: "Ride completed" };
const REFRESH_MS = 60000;
const TICK_MS = 30000;
const TIMEOUT_MS = 15000;
const HOLD_MS = 1200;

const app = document.getElementById("app");
const say = document.getElementById("say");
const fmt = {
  time: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
  day: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }),
  key: new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }),
};

const state = { ride: null, timeline: [], view: "", busy: false, refreshing: false, poll: 0, tick: 0, toastTimer: 0, hold: 0, gen: 0 };

const digits = (value) => String(value || "").replace(/\D/g, "");
const place = (value) => String(value || "").replace(/, USA$/, "");
const time = (value) => fmt.time.format(new Date(value));
const dayKey = (value) => fmt.key.format(new Date(value));
const firstName = (value) => String(value || "").trim().split(/\s+/)[0] || "";
const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "NL";

const shiftKey = (key, days) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

function dayLabel(value) {
  const key = dayKey(value);
  const today = dayKey(Date.now());
  if (key === today) return "Today";
  if (key === shiftKey(today, 1)) return "Tomorrow";
  if (key === shiftKey(today, -1)) return "Yesterday";
  return fmt.day.format(new Date(value));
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

function relative(value) {
  const minutes = Math.round((new Date(value).getTime() - Date.now()) / 60000);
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

function brand() {
  return h("span", { class: "rd-brand" },
    h("img", { class: "rd-brand__mark", src: "/fleet/logo-96.webp", width: "40", height: "40", alt: "" }),
    h("span", { class: "rd-brand__word" },
      h("span", { class: "rd-brand__name" }, "NYC ", h("span", {}, "LUX"), " RIDE"),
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

async function api(op, data = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  let res;
  let body = {};
  try {
    res = await fetch("/api/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal: stop.signal,
      body: JSON.stringify({ op, ...data }),
    });
    try {
      body = await res.json();
    } catch (err) {
      if (stop.signal.aborted) throw err;
    }
  } catch {
    throw new Failure("network", 0);
  } finally {
    clearTimeout(timer);
  }
  if (res.ok && body && body.kind === "ok") return body.data;
  throw new Failure((body && body.code) || "error", res.status, body);
}

const closedFailure = (err) => err.status === 401 || err.status === 403 || err.code === "other-ride" || err.code === "leg-closed";

const MESSAGES = {
  network: "No connection. Check your signal and try again.",
  "slow-down": "Too many tries. Wait a minute and try again.",
  auth: "Sign in did not answer. Try again.",
  database: "Dispatch did not answer. Try again.",
  off: "The driver page is not switched on yet. Call dispatch.",
  config: "The driver page is not set up yet. Call dispatch.",
  "drivers-off": "Driver links are not on yet. Call dispatch.",
};
const message = (err) => MESSAGES[err && err.code] || "Something went wrong. Try again.";

function guestId() {
  const value = (new URLSearchParams(location.hash.slice(1)).get("g") || "").toLowerCase();
  return GUEST.test(value) ? value : "";
}

function stopTimers() {
  clearInterval(state.poll);
  clearInterval(state.tick);
  state.poll = 0;
  state.tick = 0;
}

function show(view, node) {
  state.view = view;
  document.body.dataset.view = view;
  document.querySelector(".rd-bar")?.remove();
  if (view !== "ride") {
    clearTimeout(state.toastTimer);
    document.querySelector(".rd-toast")?.remove();
  }
  app.replaceChildren(node);
}

function dispatchLine() {
  return h("p", { class: "rd-gate__foot" }, icon("phone"),
    h("span", {}, "Dispatch ", h("a", { class: "rd-link", href: `tel:${DISPATCH}` }, DISPATCH_TEXT)));
}

function gate(view, kids, extra = "") {
  return h("main", { class: "rd-gate" }, h("div", { class: `rd-gate__card ${extra}`.trim() }, brand(), ...kids));
}

const NOTICES = {
  incomplete: ["This link is not complete", "Open the full link from dispatch, or ask for a new one."],
  ended: ["This ride link has ended", "The ride is closed. Ask dispatch if you need a new link."],
  locked: ["Too many tries", "This link is locked to keep the ride safe. Ask dispatch for a new link."],
  expired: ["This code has expired", "Ask dispatch for a new link."],
  closed: ["This ride has ended", "The ride is closed, so the details are hidden now. Thank you."],
  changed: ["Dispatch changed this ride", "This link no longer works. Call dispatch if nobody told you."],
  off: ["Driver links are not on yet", "Call dispatch for the ride details."],
};

function notice(kind) {
  stopTimers();
  closeSheet();
  const [title, text] = NOTICES[kind];
  show(kind, gate(kind, [
    h("span", { class: "rd-badge rd-badge--quiet", "aria-hidden": "true" }, icon(kind === "locked" ? "shield" : "clock")),
    h("h1", { tabindex: "-1" }, title),
    h("p", { class: "rd-muted rd-gap" }, text),
    h("a", { class: "rd-btn rd-btn--ghost rd-btn--block", href: `tel:${DISPATCH}` }, icon("phone"), "Call dispatch"),
  ], "rd-gate__card--notice"));
  app.querySelector("h1").focus();
}

function failed(err) {
  stopTimers();
  show("error", gate("error", [
    h("h1", { tabindex: "-1" }, "Could not open the ride"),
    h("p", { class: "rd-muted rd-gap" }, message(err)),
    h("button", { class: "rd-btn rd-btn--dark rd-btn--block", type: "button", onclick: () => start() }, "Try again"),
    dispatchLine(),
  ]));
  app.querySelector("h1").focus();
}

const LINK_NOTICE = { ended: "ended", locked: "locked", "code-expired": "expired" };

async function closedNotice() {
  const guest = guestId();
  let link = null;
  try {
    link = guest ? await api("link-state", { guest }) : null;
  } catch {}
  if (guest !== guestId()) return;
  notice(link && link.reason ? "changed" : "closed");
}

async function codeView() {
  stopTimers();
  const guest = guestId();
  if (!guest) return notice("incomplete");
  try {
    const link = await api("link-state", { guest });
    if (guest !== guestId()) return;
    if (link && link.reason) return notice("changed");
    if (link && LINK_NOTICE[link.state]) return notice(LINK_NOTICE[link.state]);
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
      await start();
    } catch (err) {
      state.busy = false;
      button.disabled = false;
      button.textContent = "Open ride";
      if (err.code === "ended") return notice("ended");
      if (err.code === "locked") return notice("locked");
      if (err.code === "code-expired") return notice("expired");
      input.setAttribute("aria-invalid", "true");
      if (err.code === "wrong-code") {
        const left = Number(err.body.left) || 0;
        error.textContent = left ? `That code did not work. ${left} ${left === 1 ? "try" : "tries"} left.` : "That code did not work.";
        input.value = "";
        last = 0;
      } else error.textContent = message(err);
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
    h("p", { class: "rd-muted", id: "code-help" }, "Enter the code dispatch sent with this link."),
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

function toast(text, tone = "") {
  document.querySelector(".rd-toast")?.remove();
  const el = h("div", { class: `rd-toast ${tone}`.trim(), role: "status" }, icon(tone ? "clock" : "check"), h("span", {}, text));
  document.body.append(el);
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.remove(), 3200);
}

let sheetClose = null;
function closeSheet() {
  if (sheetClose) sheetClose();
}

function sheet({ title, label, body, actions, className = "" }) {
  closeSheet();
  clearTimeout(state.toastTimer);
  document.querySelector(".rd-toast")?.remove();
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
    wrap.remove();
    document.removeEventListener("keydown", onKey);
    if (main) main.inert = false;
    if (bar) bar.inert = false;
    document.body.classList.remove("rd-locked");
    if (previous && previous.isConnected && previous.focus) previous.focus();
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

function confirmFinish() {
  if (state.busy) return;
  const yes = h("button", { class: "rd-btn rd-btn--dark rd-btn--block rd-btn--tall", type: "button", "data-autofocus": true }, icon("check"), "Yes, ride completed");
  const no = h("button", { class: "rd-btn rd-btn--quiet rd-btn--block rd-btn--tall", type: "button" }, "Not yet");
  const close = sheet({
    title: "Finish this ride?",
    body: h("p", { class: "rd-muted" }, "Press this only when the rider is out of the car. The ride details close and this link stops working."),
    actions: [yes, no],
  });
  no.addEventListener("click", () => close());
  yes.addEventListener("click", async () => {
    if (state.busy) return;
    state.busy = true;
    yes.disabled = true;
    no.disabled = true;
    yes.lastChild.textContent = "Sending";
    state.gen += 1;
    try {
      await api("ride-status", { guest: guestId(), status: "completed" });
      state.busy = false;
      close();
      finished();
    } catch (err) {
      state.busy = false;
      close();
      if (closedFailure(err)) return finished();
      toast(`${message(err)} Ride Completed was not sent.`, "rd-toast--warn");
    }
  });
}

async function mark(action, button) {
  if (state.busy) return;
  if (action.status === "completed") return confirmFinish();
  state.busy = true;
  state.gen += 1;
  const buttons = document.querySelectorAll("[data-status]");
  for (const el of buttons) if (el.dataset.status === action.status) el.setAttribute("aria-busy", "true");
  if (button) button.disabled = true;
  try {
    const result = await api("ride-status", { guest: guestId(), status: action.status });
    state.busy = false;
    const reached = result && STEPS.includes(result.status) ? result.status : action.status;
    if (state.ride) {
      state.ride.status = reached;
      if (!state.timeline.some((entry) => entry.status === reached)) state.timeline.push({ status: reached, at: new Date().toISOString() });
    }
    state.hold = Date.now() + HOLD_MS;
    if (navigator.vibrate) navigator.vibrate(12);
    draw();
    toast(`${action.label} sent to dispatch`);
  } catch (err) {
    state.busy = false;
    if (closedFailure(err)) return closedNotice();
    for (const el of buttons) el.removeAttribute("aria-busy");
    if (button) button.disabled = false;
    toast(`${message(err)} ${action.label} was not sent.`, "rd-toast--warn");
  }
}

function finished() {
  stopTimers();
  closeSheet();
  const ride = state.ride || {};
  const name = firstName(ride.driver);
  show("finished", h("main", { class: "rd-gate" }, h("div", { class: "rd-gate__card rd-done" },
    h("span", { class: "rd-seal", "aria-hidden": "true" }, icon("check")),
    h("h1", { tabindex: "-1" }, "Ride completed"),
    h("p", { class: "rd-muted" }, `Thank you${name ? `, ${name}` : ""}. This link is now closed.`),
    ride.ref ? h("p", { class: "rd-done__ref" }, `Trip #${ride.ref}`, h("span", {}, ` finished at ${time(Date.now())}`)) : null,
    h("div", { class: "rd-done__brand" }, brand()))));
  state.ride = null;
  app.querySelector("h1").focus();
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
  const sub = [ride.vehicle, ride.service === "hourly" && ride.hours ? `${ride.hours} hours` : ""].filter(Boolean).join(", ");
  const rel = ride.status === "assigned" ? relative(ride.starts_at) : "";
  const [clock, meridiem] = time(ride.starts_at).split(" ");
  return h("section", { class: "rd-hero", "aria-label": "Pickup time" },
    h("div", { class: "rd-hero__top" },
      h("span", { class: "rd-eyebrow rd-eyebrow--gold" }, label),
      h("span", { class: `rd-chip rd-chip--${ride.status}${live ? " rd-chip--live" : ""}` }, CHIP[ride.status] || ride.status)),
    h("p", { class: "rd-hero__day" }, dayLabel(ride.starts_at)),
    h("h1", { class: "rd-hero__time" }, clock, h("small", {}, ` ${meridiem}`)),
    h("p", { class: "rd-hero__sub" }, sub, rel ? h("span", { class: "rd-hero__rel", "data-rel": "" }, rel) : null),
    progress(ride));
}

function routeCard(ride) {
  const go = directions(ride);
  const stops = [ride.stop1, ride.stop2].filter(Boolean);
  return h("section", { class: "rd-card", "aria-labelledby": "route-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "route-title" }, "Route")),
    h("ol", { class: "rd-route" },
      h("li", { class: "rd-route__start" }, h("small", {}, "Pickup"), h("span", {}, place(ride.from))),
      stops.map((stop, i) => h("li", { class: "rd-route__stop" }, h("small", {}, `Stop ${i + 1}`), h("span", {}, place(stop)))),
      ride.to ? h("li", { class: "rd-route__end" }, h("small", {}, "Drop-off"), h("span", {}, place(ride.to))) : null),
    h("a", { class: "rd-btn rd-btn--ghost rd-btn--block", href: go.href, target: "_blank", rel: "noopener noreferrer", "data-directions": "" }, icon("nav"), go.label));
}

function showSign(name) {
  const done = h("button", { class: "rd-btn rd-btn--quiet rd-btn--block rd-btn--tall", type: "button" }, "Done");
  const close = sheet({
    label: `Name sign for ${name}`,
    className: "rd-sheet--sign",
    body: h("div", { class: "rd-sign" }, h("img", { class: "rd-sign__mark", src: "/fleet/logo-96.webp", width: "56", height: "56", alt: "" }), h("p", { class: "rd-sign__name" }, name), h("p", { class: "rd-sign__brand" }, "NYC LUX RIDE")),
    actions: [done],
  });
  done.addEventListener("click", () => close());
}

function riderCard(ride) {
  const rider = ride.passenger || ride.rider || "Rider";
  const phone = ride.passenger_phone || ride.rider_phone;
  const booker = ride.passenger && ride.rider && ride.passenger !== ride.rider ? ride.rider : "";
  const bookerPhone = booker && ride.rider_phone && ride.rider_phone !== phone ? ride.rider_phone : "";
  const sign = ride.meet_greet ? ride.sign_name || rider : "";
  const wa = digits(phone);
  return h("section", { class: "rd-card", "aria-labelledby": "rider-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "rider-title" }, "Rider")),
    h("div", { class: "rd-person" },
      h("span", { class: "rd-avatar", "aria-hidden": "true" }, initials(rider)),
      h("div", {}, h("b", {}, rider), phone ? h("span", {}, phoneText(phone)) : h("span", {}, "No phone on the booking"))),
    phone ? h("div", { class: "rd-contact" },
      h("a", { class: "rd-btn rd-btn--ghost rd-btn--tall", href: `tel:${phone}`, "aria-label": `Call ${rider}` }, icon("phone"), "Call"),
      h("a", { class: "rd-btn rd-btn--ghost rd-btn--tall rd-wa", href: `https://wa.me/${wa}`, target: "_blank", rel: "noopener noreferrer", "aria-label": `WhatsApp ${rider}` }, icon("whatsapp", "rd-icon--fill"), "WhatsApp")) : null,
    booker ? h("p", { class: "rd-small rd-muted" }, `Booked by ${booker}`, bookerPhone ? [", ", h("a", { class: "rd-link", href: `tel:${bookerPhone}` }, phoneText(bookerPhone))] : null) : null,
    sign ? h("div", { class: "rd-greet" },
      h("div", {}, h("small", {}, "Meet and greet sign"), h("b", {}, sign)),
      h("button", { class: "rd-btn rd-btn--sm", type: "button", onclick: () => showSign(sign) }, icon("sign"), "Show sign")) : null);
}

function detailsCard(ride) {
  const facts = [
    ["Flight", ride.flight],
    ["Passengers", ride.passengers],
    ["Bags", ride.bags],
    ["Child seats", ride.child_seats],
    ["Pets", ride.dogs],
    ["Booked time", ride.service === "hourly" && ride.hours ? `${ride.hours} hours` : ""],
  ].filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== 0);
  if (!facts.length && !ride.notes) return null;
  const flight = ride.flight ? String(ride.flight).replace(/\s+/g, "").toUpperCase() : "";
  return h("section", { class: "rd-card", "aria-labelledby": "trip-title" },
    h("div", { class: "rd-card__head" }, h("h2", { id: "trip-title" }, "Trip details"),
      flight ? h("a", { class: "rd-link rd-small", href: `https://www.flightaware.com/live/flight/${encodeURIComponent(flight)}`, target: "_blank", rel: "noopener noreferrer" }, "Track flight") : null),
    facts.length ? h("dl", { class: "rd-facts" }, facts.map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, String(value))))) : null,
    ride.notes ? h("p", { class: "rd-note" }, h("b", {}, "Notes. "), ride.notes) : null);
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
      const button = h("button", { class: cls, type: "button", disabled: done || later, "data-status": action.status, "aria-current": next ? "step" : null },
        h("span", { class: "rd-go__n", "aria-hidden": "true" }, done ? icon("check") : String(index)),
        h("span", { class: "rd-go__text" }, h("span", { class: "rd-go__label" }, action.label), h("small", {}, note)),
        next ? h("span", { class: "rd-go__tag", "aria-hidden": "true" }, "Next") : null);
      button.addEventListener("click", () => mark(action, button));
      return button;
    })));
}

function nextBar(ride) {
  const reached = STEPS.indexOf(ride.status);
  const action = ACTIONS[reached];
  if (!action) return null;
  const phone = ride.passenger_phone || ride.rider_phone;
  const button = h("button", { class: `rd-btn rd-btn--tall rd-bar__go${action.status === "completed" ? " rd-btn--dark" : ""}`, type: "button", "data-status": action.status }, action.label);
  button.addEventListener("click", () => mark(action, button));
  return h("div", { class: "rd-bar", role: "region", "aria-label": "Next step" },
    h("div", { class: "rd-bar__inner" },
      phone ? h("a", { class: "rd-bar__call", href: `tel:${phone}`, "aria-label": "Call the rider" }, icon("phone")) : null,
      button));
}

function draw() {
  const ride = state.ride;
  if (!ride) return;
  const scroll = window.scrollY;
  const focusStatus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.status : "";
  const bar = nextBar(ride);
  show("ride", h("main", { class: `rd-ride${bar ? " rd-ride--bar" : ""}` },
    h("header", { class: "rd-top" }, brand(), h("span", { class: "rd-chip rd-chip--ref" }, `#${ride.ref}`)),
    hero(ride),
    routeCard(ride),
    riderCard(ride),
    detailsCard(ride),
    goButtons(ride),
    h("footer", { class: "rd-foot" },
      h("p", {}, icon("shield"), h("span", {}, `This link closes at Ride Completed, or ${midDay(ride.ends_at)} at ${time(ride.ends_at)} at the latest.`)),
      h("p", {}, icon("phone"), h("span", {}, "Dispatch ", h("a", { class: "rd-link", href: `tel:${DISPATCH}` }, DISPATCH_TEXT))))));
  if (bar) document.body.append(bar);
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
}

function tick() {
  const el = document.querySelector("[data-rel]");
  if (el && state.ride) el.textContent = relative(state.ride.starts_at);
}

async function refresh() {
  if (state.refreshing || state.busy || state.view !== "ride" || sheetClose) return;
  state.refreshing = true;
  const gen = state.gen;
  try {
    const guest = guestId();
    const result = await api("ride", guest ? { guest } : {});
    if (gen !== state.gen) return;
    if (!result || result.state !== "live") return closedNotice();
    const before = JSON.stringify([state.ride, state.timeline]);
    const was = state.ride ? state.ride.status : "";
    state.ride = result.ride;
    state.timeline = Array.isArray(result.timeline) ? result.timeline : [];
    if (JSON.stringify([state.ride, state.timeline]) !== before && state.view === "ride") {
      draw();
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
    if (!result || result.state !== "live") return closedNotice();
    state.ride = result.ride;
    state.timeline = Array.isArray(result.timeline) ? result.timeline : [];
    draw();
    startTimers();
  } catch (err) {
    if (err.code === "drivers-off") return notice("off");
    if (closedFailure(err)) return codeView();
    failed(err);
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refresh();
});
window.addEventListener("online", () => (state.view === "error" ? start() : refresh()));
window.addEventListener("hashchange", () => {
  state.ride = null;
  start();
});

start();
})();
