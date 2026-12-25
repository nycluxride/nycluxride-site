import { mailSettings, mailOwners } from "./_mail.mjs";
import { portalWave, rpc } from "./_portal.mjs";
import { carMapUrl } from "./_google.mjs";
import { classifyText, localById } from "./_places.mjs";

const SIZE = { width: 640, height: 280 };
const RUN_MS = 60000;
const BOOKING = "https://www.nycluxride.com/portal#/booking/";
const ZONE = "America/New_York";
const CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
const PICKUP = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const STEP = { on_the_way: "on the way", arrived: "on location", onboard: "passenger onboard" };
const TO_PICKUP = ["on_the_way", "arrived"];
const WHOLE = /\b\d{5}\b|,\s*(?:NY|NJ|CT|PA|MA)\b/;
const plain = (value) => String(value || "").replace(/, USA$/, "");
const firstOf = (value) => String(value || "").trim().split(/\s+/)[0];
const digits = (value) => String(value || "").replace(/\D/g, "");

function phone(value) {
  const d = digits(value);
  if (d.length === 11 && d[0] === "1") return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return d ? `+${d}` : "";
}
const tel = (value) => (digits(value) ? `tel:+${digits(value)}` : "");

function pickupPlace(ride) {
  if (!TO_PICKUP.includes(ride.status)) return "";
  const known = localById(classifyText(ride.from).id);
  return known ? known.addr : WHOLE.test(ride.from || "") ? ride.from : "";
}

export function watchView(board) {
  if (!board || !Array.isArray(board.rides)) return board;
  return {
    ...board,
    rides: board.rides.map((ride) => {
      const last = ride.location && ride.location.last;
      const src = last ? carMapUrl(last, pickupPlace(ride), SIZE) : "";
      return src ? { ...ride, location: { ...ride.location, map: { src, ...SIZE } } } : ride;
    }),
  };
}

function untilText(minutes) {
  if (minutes > 0) return `The pickup is in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
  return minutes > -1 ? "The pickup is now." : `The pickup was ${-minutes} ${minutes === -1 ? "minute" : "minutes"} ago.`;
}

const tripOf = (ride) => `${ride.ref}${ride.leg === 2 ? " (return)" : ""}`;
const bookingLink = (id) => `${BOOKING}${id}`;

const rideRows = (ride) => [
  ["Trip", tripOf(ride)], ["Pickup", PICKUP.format(new Date(ride.starts_at))], ["From", plain(ride.from)], ["To", ride.service === "hourly" && !ride.to ? "By the hour" : plain(ride.to)],
  ["Rider", ride.rider], ["Rider phone", phone(ride.rider_phone), tel(ride.rider_phone)], ["Passenger", ride.passenger && ride.passenger !== ride.rider ? ride.passenger : ""], ["Car", ride.vehicle],
].filter(([, value]) => value);

function lockParts(ride, first) {
  const { tracker: t, blocked_at: off } = ride;
  if (!t && !off) return null;
  const free = "open the booking and tap Let this ride go without it.";
  const why = [
    off ? `Location was off on ${first}'s phone at ${CLOCK.format(new Date(off))}. His steps are locked until he turns it on.` : "",
    !t ? "" : t.other ? `${first} uses the tracker app for another company, so On the Way is locked for him.` : t.set ? `${first}'s tracker app does not send, so On the Way is locked for him.` : `${first} has not set up the tracker app, so On the Way is locked for him.`,
  ];
  const ask = [
    off ? "Ask him to open his ride page and allow location." : "",
    !t ? "" : t.other ? `O${free.slice(1)}` : t.set ? `Ask him to open his ride page and tap Start the tracker, or ${free}` : `Ask him to open his ride page and set up the tracker app, or ${free}`,
    "If he is already driving, mark On the Way on the booking.",
  ];
  return [why.filter(Boolean).join(" "), ask.filter(Boolean)];
}

function lateParts(ride, links) {
  const first = firstOf(ride.driver);
  const open = ["Open the booking", bookingLink(ride.booking_id)];
  const call = phone(ride.driver_phone) ? [[`Call ${first}, ${phone(ride.driver_phone)}`, tel(ride.driver_phone)]] : [];
  if (ride.reason === "no-driver") return ["No driver", first ? `${first} is turned off, so this ride has no driver.` : "This ride has no driver.", [`Assign ${first ? "another driver" : "a driver"} now. If you drive it yourself, tap I drive this ride on the booking.`, open]];
  if (ride.owner_ride === "given") return ["Your ride", "This ride is on your name and it is not on the way.", ["Tap I drive this ride on the booking, or give the ride to another driver.", open]];
  if (ride.other) return [`Not on the way: ${first}`, `${first} is still on trip ${ride.other.ref}, ${STEP[ride.other.status]} since ${CLOCK.format(new Date(ride.other.status_at))}.`, [["Open that ride", bookingLink(ride.other.booking_id)], "If he will not make it, give this ride to another driver.", open]];
  if (links && !ride.link_issued_at) return [`Driver link not sent: ${first}`, `The driver link was not sent to ${first}.`, ["Open the booking and send it now.", open, ...call]];
  const lock = lockParts(ride, first);
  if (lock) return [`Not on the way: ${first}`, lock[0], [...call, ...lock[1], open]];
  return [`Not on the way: ${first}`, `${first} has not tapped On the Way.`, [...call, "If he is already driving, ask him to tap On the Way on his ride page, or mark it on the booking.", open]];
}

export function watchLetter(ride, now, links = true) {
  const start = new Date(ride.starts_at);
  const [title, why, rest] = lateParts(ride, links);
  const driver = ride.reason === "no-driver" ? [] : [["Driver", ride.driver], ["Driver phone", phone(ride.driver_phone), tel(ride.driver_phone)], ["Driver link", !links ? "" : !ride.link_issued_at ? "Not sent" : ride.link_opened_at ? "Opened" : "Sent, not opened"]];
  return {
    subject: `${ride.livemode === false ? "[TEST] " : ""}${title}${title.includes(":") ? "," : ":"} ${CLOCK.format(start)} pickup, trip ${tripOf(ride)}`,
    lines: [`${untilText(Math.round((start.getTime() - now) / 60000))} ${why}`, ...rest],
    rows: [...driver.filter(([, value]) => value), ...rideRows(ride)],
    foot: "You get this email once for each ride, and once more if the driver changes after it and the ride is still late. You can turn it off on the Team screen of the portal.",
  };
}

export function givenLetter(ride) {
  return {
    subject: `${ride.livemode === false ? "[TEST] " : ""}${firstOf(ride.by) || "Dispatch"} gave you a ride: ${CLOCK.format(new Date(ride.starts_at))} pickup, trip ${tripOf(ride)}`,
    lines: ["Tap I drive this ride on the booking to take it.", ["Open the booking", bookingLink(ride.booking_id)]],
    rows: rideRows(ride),
    foot: "Until you take it, you get the late ride email like for any other driver.",
  };
}

export async function tellOwner(settings, assignment) {
  const given = await rpc(settings, "given_ride", { p_assignment: assignment });
  if (!given.ok) console.error("watch-mail", "given", given.status);
  if (given.ok && given.body) await mailOwners({ kind: "given", ...givenLetter(given.body), ref: `given-${assignment}` });
}

export async function watchMails(settings, now = Date.now()) {
  const mail = mailSettings();
  if (mail.off || mail.bad || !mail.owners.length) {
    if (mail.bad) console.error("watch-mail", "config");
    return { off: true };
  }
  const started = Date.now();
  const due = await rpc(settings, "watch_due", {});
  if (!due.ok || !Array.isArray(due.body)) {
    console.error("watch-mail", due.status);
    return { fault: due.status };
  }
  const counts = { due: due.body.length, sent: 0 };
  for (const ride of due.body) {
    if (Date.now() - started > RUN_MS) break;
    const mailed = await mailOwners({ kind: "watch", ...watchLetter(ride, now, portalWave() === 2), ref: `watch-${ride.booking_id}-${ride.leg}-${ride.starts_at}-${ride.reason}${ride.assignment_id ? `-${ride.assignment_id}` : ""}` });
    const done = { p_booking: ride.booking_id, p_leg: ride.leg, p_sent: mailed === "sent" || mailed === "unsure" };
    if (!(await rpc(settings, "watch_done", done)).ok && !(await rpc(settings, "watch_done", done)).ok) console.error("watch-mail", "mark", ride.ref);
    if (mailed === "sent") counts.sent += 1;
  }
  return counts;
}
