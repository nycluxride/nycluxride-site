import { TRACKING } from "../api/_copy.mjs";
import { trackLink, carLink } from "../api/_tracking.mjs";

export const RIDE_HEAD = /^\d{1,9} \d{1,9} \d{1,9} \d{1,9} \d{1,9} \d{1,5} [ftx][ftx]$/;
const NAMED = /^(?:metadata|payment_intent_data\[metadata\])\[([a-z_]+)\]$/;
const nameOf = (key) => (NAMED.exec(key) || [])[1] || "";

export function paramsLater(before, after) {
  const now = new Map(after);
  const want = [];
  for (const [key, value] of before) {
    const name = nameOf(key);
    if (name === "pickup_at") continue;
    if (name === "return_at") {
      const ride = key.replace(/\[return_at\]$/, "[return_ride]");
      want.push([ride, now.has(ride) && RIDE_HEAD.test(now.get(ride)) ? now.get(ride) : `a return_ride line in place of ${value}`]);
      continue;
    }
    want.push([key, value]);
  }
  return want;
}

export function metaLater(before, after) {
  const { pickup_at, return_at, ...rest } = before;
  if (!return_at) return rest;
  const out = {};
  for (const [key, value] of Object.entries(rest)) {
    out[key] = value;
    if (key === "return_time") out.return_ride = RIDE_HEAD.test(after.return_ride || "") ? after.return_ride : `a return_ride line in place of ${return_at}`;
  }
  return out;
}

const totalOf = (lines, label) => (lines.find((item) => item.label === label) || { cents: 0 }).cents;

function cardRides(out, round) {
  const problems = [];
  for (const item of [out.classes, out.vehicles].flatMap((list) => (Array.isArray(list) ? list : []))) {
    const [name, rides] = [item.vehicle || item.class, item.rides_cents];
    const shaped = Array.isArray(rides) && rides.length === 2 && rides.every((cents) => Number.isInteger(cents) && cents > 0) && rides[0] + rides[1] === item.total_cents;
    if (rides !== undefined && (!shaped || (out.kind === "options" && !round))) problems.push(`${name} rides_cents ${JSON.stringify(rides)} of ${item.total_cents}`);
    if (round && Number.isInteger(item.total_cents) && rides === undefined) problems.push(`${name} has a total and no rides_cents`);
    delete item.rides_cents;
  }
  return problems;
}

export function cardsLater(answer, checked = true) {
  const out = structuredClone(answer);
  const problems = cardRides(out, out.kind === "options" && out.legs === 2);
  if (checked && problems.length) out.release35 = problems;
  return out;
}

export function answerLater(answer, back = answer.legs === 2) {
  const out = structuredClone(answer);
  const problems = [];
  const round = out.kind === "options" && back;
  if (out.price) {
    const rides = out.price.rides;
    if (round !== Array.isArray(rides)) problems.push(`price.rides ${JSON.stringify(rides)} on a trip of ${out.legs} legs`);
    if (Array.isArray(rides)) {
      const lines = out.price.lines;
      const sum = (part) => rides.reduce((total, item) => total + item[part], 0);
      if (rides.length !== 2 || rides.some((item) => item.cents !== item.fare + item.fee + item.tolls)) problems.push(`price.rides ${JSON.stringify(rides)}`);
      if (sum("fare") !== totalOf(lines, "Fare") || sum("fee") !== totalOf(lines, "Service fee") || sum("tolls") !== totalOf(lines, "Tolls")) problems.push(`price.rides ${JSON.stringify(rides)} against ${JSON.stringify(lines)}`);
    }
    delete out.price.rides;
  }
  problems.push(...cardRides(out, round));
  if (problems.length) out.release31 = problems;
  return out;
}

function blocksOf(M, mail, links) {
  const shell = M.htmlOf("t", [{ p: mail }, { links }]).split("\n");
  const band = shell.findIndex((line) => line.includes(">NYC LUX RIDE</div>"));
  return { mail, text: `${mail}\n\n${links.map(([label, href]) => `${label}: ${href}`).join("\n")}\n\n`, html: `${shell.slice(band + 1, band + 3).join("\n")}\n` };
}

export function trackingBlocks(M, ref, sessionId) {
  const [car, link] = [carLink(ref, sessionId), trackLink(ref, sessionId)];
  return car && link ? { link, car, ...blocksOf(M, TRACKING.mail, [[TRACKING.car, car], [TRACKING.mailLink, link]]) } : null;
}

export function trackingBlocks32(M, ref, sessionId) {
  const link = trackLink(ref, sessionId);
  return link ? { link, ...blocksOf(M, "During your ride, dispatch can see where your car is. You can turn this off.", [["Turn off tracking", link]]) } : null;
}

export function letterLater(M, letter, ref, sessionId) {
  if (letter.kind !== "customer") return letter;
  const blocks = trackingBlocks(M, ref, sessionId);
  if (!blocks) return letter;
  const textAt = letter.text.indexOf("\n\n", letter.text.indexOf("\nYour trip\n") + 1) + 2;
  const head = letter.html.indexOf(">Your trip</h2>\n");
  const htmlAt = letter.html.indexOf("</table>\n", head) + "</table>\n".length;
  if (textAt < 2 || head < 0) return { ...letter, text: "no trip rows to follow", html: "no trip rows to follow" };
  return { ...letter, text: letter.text.slice(0, textAt) + blocks.text + letter.text.slice(textAt), html: letter.html.slice(0, htmlAt) + blocks.html + letter.html.slice(htmlAt) };
}

export const linkLater = (link) => (link ? `${link}&trip-type=one` : link);

function letterWithout(letter, blocks) {
  if (letter.kind !== "customer" || !blocks) return letter;
  const textAt = letter.text.indexOf("\n\n", letter.text.indexOf("\nYour trip\n") + 1) + 2;
  const head = letter.html.indexOf(">Your trip</h2>\n");
  const htmlAt = letter.html.indexOf("</table>\n", head) + "</table>\n".length;
  const text = textAt >= 2 && letter.text.slice(textAt, textAt + blocks.text.length) === blocks.text && letter.text.split(blocks.mail).length === 2;
  const html = head >= 0 && letter.html.slice(htmlAt, htmlAt + blocks.html.length) === blocks.html && letter.html.split(`>${blocks.mail}</p>`).length === 2;
  if (!text || !html) return { ...letter, text: `no tracking blocks right after the trip rows\n${letter.text}`, html: `no tracking blocks right after the trip rows\n${letter.html}` };
  return { ...letter, text: letter.text.slice(0, textAt) + letter.text.slice(textAt + blocks.text.length), html: letter.html.slice(0, htmlAt) + letter.html.slice(htmlAt + blocks.html.length) };
}

export const letterBefore = (M, letter, ref, sessionId) => letterWithout(letter, trackingBlocks(M, ref, sessionId));
export const letterBefore32 = (M, letter, ref, sessionId) => letterWithout(letter, trackingBlocks32(M, ref, sessionId));

export const COPY_35 = [
  ["CODE_COPY.guard.code", "This code changed. Check your new price.", "This code changed. The price went from {from} to {to}."],
  ["CODE_COPY.guard.price", "The price changed. Check the new total.", "The price changed from {from} to {to}."],
  ["CHILD_LIMITS.suv", "A Business SUV or Business Premium SUV takes up to 3 child seats, or 2 with only 1 adult. It takes none with 6 passengers. Every car needs at least 1 adult.", "An SUV takes up to 3 child seats, or 2 with only 1 adult. It takes none with 6 passengers. Every car needs at least 1 adult."],
  ["REASONS.one-adult.text", "With only 1 adult, a Business SUV or Business Premium SUV takes up to 2 child seats. Choose another car, or send us the trip.", "With only 1 adult, an SUV takes up to 2 child seats. Choose another car, or send us the trip."],
  ["MAIL.pay.note", "This link works until {until} New York time. Stripe emails your receipt.", "Opens a Stripe payment page. This link works until {until} New York time. Stripe emails your receipt."],
];
export const COPY_CHANGES = [
  ["ERRORS.trip_type.text", "Choose One way or By the hour.", "Choose Return, One way or By the hour."],
  ["ERRORS.return-date.text", "Choose a return date and time after the pickup.", "Choose a return date and time after the pickup, or choose One way."],
  ["REASONS.return-pickup", undefined, { group: "price", text: "Add the street address of the return pickup to see the price." }],
  ["REASONS.return-quote", undefined, { group: "price", text: "We can't price this return online. Choose One way to book the first ride now, or send us both rides." }],
  ["REASONS.return-dropoff", undefined, { group: "price", text: "Add the street address of the return drop-off to see the price." }],
  ["NOTES.returnTolled", undefined, "Tolls for the return are included."],
  ["NOTES.outTolled", undefined, "Tolls for the ride out are included."],
  ["POLICY.later.returnTolled", undefined, "Tolls for the ride out and parking are charged to your card after the ride."],
  ["POLICY.later.outTolled", undefined, "Tolls for the return and parking are charged to your card after the ride."],
  ["LABELS.outFlat", "{class}, {transfers} airport transfers, return {miles} miles and {time}", "{class}, ride out at the flat airport rate, return {miles} miles and {time}"],
  ["LABELS.rides", undefined, "Ride out {out}. Return ride {back}."],
  ["LABELS.returnRoute", undefined, "Return from {from} to {to}."],
  ["CHECKOUT.submitReturnTolled", undefined, "You pay the total shown today, including tolls for the return. Tolls for the ride out and parking are charged to this card after the ride, with a receipt."],
  ["CHECKOUT.submitOutTolled", undefined, "You pay the total shown today, including tolls for the ride out. Tolls for the return and parking are charged to this card after the ride, with a receipt."],
  ["MAIL.routeReturnOwn", undefined, "{from} to {to}, return {rfrom} to {rto}, {when}"],
  ["MAIL.labels.backTo", undefined, "Return drop-off"],
  ...COPY_35,
];
export const COPY_ADDED = ["TRACKING"];

export function copyBefore(C, changes = COPY_CHANGES) {
  const out = structuredClone(Object.fromEntries(Object.entries(C).filter(([name]) => !COPY_ADDED.includes(name) && typeof C[name] !== "function")));
  const problems = [];
  for (const [path, was, now] of changes) {
    const keys = path.split(".");
    const last = keys.pop();
    const holder = keys.reduce((node, key) => (node && typeof node === "object" ? node[key] : undefined), out);
    if (!holder || JSON.stringify(holder[last]) !== JSON.stringify(now)) problems.push(`${path} is ${JSON.stringify(holder && holder[last])}`);
    else if (was === undefined) delete holder[last];
    else holder[last] = was;
  }
  if (problems.length) out.release31 = problems;
  return out;
}

const split = (text) => [text.slice(0, text.indexOf("=")), text.slice(text.indexOf("=") + 1)];
export const textsLater = (before, after) => (before && after ? paramsLater(before.map(split), after.map(split)).map(([key, value]) => `${key}=${value}`) : before);
export const keysLater = (keys) => (keys ? keys.filter((key) => nameOf(key) !== "pickup_at").map((key) => (nameOf(key) === "return_at" ? key.replace(/\[return_at\]$/, "[return_ride]") : key)).sort() : keys);
