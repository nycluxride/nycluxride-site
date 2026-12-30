import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-30";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Website updates and what we need from you";
const ID = "owner-updates.20261230";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Everything below is live now:",
  "1. Return trips: each car shows the price of one ride. The last page shows Trip price, Return trip and Total.",
  "2. Watch, next to Today, shows every ride with the driver's step and location. It turns red when a driver is late or location is off. You get an email 1 hour before pickup if the driver has not started.",
  "3. Customers get the driver's name, phone, car and plate by email 2 hours before pickup, and messages at On the Way and On location.",
  "4. Drivers cannot tap their steps with location off. On location is checked against the pickup. For now a tap from far away still counts and shows red, so you can see it first.",
  "5. The tracker app, Traccar Client, keeps sending location when the driver uses Google Maps or locks the phone.",
  "6. Private terminal addresses at every airport, like 67 Tower Road at Westchester, now get your airport prices. Rides from there into the city use your Westchester price, which can be lower than the miles price. You can raise it on Prices.",
  "7. Each driver can have a car year, make, model and color. When you assign a ride, drivers whose car fits come first.",
  "8. Drivers search finds words like black escalade.",
  "9. A same day return on New Year's Eve works now, and the booking page is faster on phones.",
  "",
  "Please do these:",
  "1. Send every driver the message below.",
  "2. When your drivers have the tracker app, turn on Tracker app required on Team. Until a driver is ready, tap Let this ride go without it on his ride.",
  "3. On Team, pick your own driver profile, so your own rides do not show red.",
  "4. On Drivers, add each driver's car. The box at the top lists drivers with no car.",
  "5. Please never send card numbers by message or email. Send the customer a pay link instead.",
  "",
  "Questions:",
  "1. Which phone number should drivers call for dispatch?",
  "2. Does a regular Escalade count as a Business Premium SUV? For now the portal asks once.",
  "3. Does your base have a privacy policy on file with TLC? What does it say about location?",
  "",
  "Message for drivers:",
  "Dispatch and Booking update.",
  "1. Before your next ride, while parked, open your ride link, tap Set up the tracker app and follow the steps. It takes about 5 minutes. The app is Traccar Client and it is required.",
  "2. Every ride, 1 hour before pickup, tap Start the tracker, then On the Way, then open Google Maps. After Ride Completed, tap Stop the tracker. Keep the phone on a charger.",
  "3. Allow location when the page asks. On iPhone pick Allow While Using App.",
  "4. Tap On location only when you are at the pickup. The passenger gets a message.",
  "5. The rider gets your name, phone and plate by email 2 hours before pickup.",
  "",
  "JazakAllah Khair,",
  "Ali",
];
const NEW_YORK_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HTML = `<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#111">${LINES.map((l) => (l ? `<p style="margin:0 0 10px">${esc(l)}</p>` : "")).join("")}</body></html>`;

const failed = (...why) => {
  console.error("owner-guide-fail", ...why);
  return json(500, { kind: "error" });
};

export async function GET(request) {
  if (!cronAllowed(request, MIN_SECRET)) return json(401, { kind: "unauthorized" });
  try {
    if (NEW_YORK_DAY.format(new Date()) !== SEND_ON) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    const mail = mailSettings();
    if (mail.off || mail.bad) return failed("mail-settings");
    const data = buildMessage({ from: mail.from, to: [{ name: "", address: TO }, { name: "", address: COPY }], replyTo: REPLY, subject: SUBJECT, text: LINES.join("\n"), html: HTML, id: ID });
    const [result] = await smtpSend(mail, [{ from: mail.from.address, to: [TO, COPY], data }], SMTP_MS);
    if (!result.ok) return failed("smtp", result.stage, result.code);
    console.log("owner-guide-sent");
    return json(200, { kind: "sent" });
  } catch {
    return failed("handler");
  }
}
