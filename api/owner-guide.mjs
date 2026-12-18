import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-18";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Live GPS tracking: how it works and 4 questions";
const ID = "owner-gps.20261218";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Live GPS tracking is being designed now. How it will work:",
  "1. When the driver taps On the way, the driver page shows a short notice, asks for location and shares it until Ride completed, never outside a ride.",
  "2. In the portal you see the driver's live position on a map, the route driven, and progress to pickup and drop-off.",
  "3. Every step tap (On the way, Arrived, Passenger onboard, Ride completed) records the location, so you see where the driver was at each step.",
  "4. If a ride stops sending location for 5 minutes, the portal warns you so you can call the driver.",
  "",
  "One limit: a website link shares location only while the driver page is open on the screen. If the driver locks the phone or switches to Google Maps or Waze, sharing pauses until the page is open again. Only a phone app can track with the screen locked.",
  "",
  "Questions:",
  "1. Who may see driver locations: only you, or also dispatchers you allow? I suggest only you and dispatchers you allow.",
  "2. If a driver says no to location or turns it off, should the driver page still let them do the ride and warn you, or stop them until location is on? I suggest warn you.",
  "3. How long should we keep each ride's route? I suggest 30 days.",
  "4. Do the chauffeurs drive your cars or their own? If they are your cars, a small GPS tracker in each car tracks even when the phone is locked, for about $10 to $25 a month per car.",
  "",
  "Also: drivers can share WhatsApp Live Location with you during a ride, and it keeps working with the phone locked. Tell me if you want the driver page to remind them.",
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
