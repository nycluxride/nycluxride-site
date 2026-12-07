import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-06";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Driver links are on";
const ID = "owner-drivers.20261206";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Driver links are now on in the portal. Drivers can report each step of the ride from their phone.",
  "",
  "1. Open a booking, choose the driver and tap Assign and send link. If the ride already has a driver, tap Make driver link.",
  "2. Tap Send link on WhatsApp, then Send code on WhatsApp. The code goes in its own message.",
  "3. The driver opens the link, types the code and taps On the way, On location, Passenger onboard and Ride completed.",
  "4. You see each step on the booking within about 30 seconds. You can still mark the steps yourself.",
  "",
  "The code is shown once. If the driver loses it, tap Make driver link again and the old link stops. Each link ends at Ride completed. A return trip gets its own link.",
  "",
  "Two things from you:",
  "1. We keep trip and payment records for 7 years, and the privacy policy says so. Please ask your accountant if 7 years is right for the TLC.",
  "2. If you have them, please send a photo of the coach bus and a Jet Sprinter photo without the watermark.",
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
