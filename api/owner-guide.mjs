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
const SUBJECT = "Live GPS tracking: one TLC rule and 3 questions";
const ID = "owner-gps-consent.20261218";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Thank you for your GPS answers. The design now follows them:",
  "1. You and all dispatchers see driver locations in the portal.",
  "2. If a driver says no to location or turns it off, the ride goes on and the portal warns you and dispatch.",
  "3. Tracking uses the driver's phone, so nothing is bought for the cars.",
  "4. The driver page reminds drivers to share WhatsApp Live Location with dispatch.",
  "",
  "One TLC rule matters before tracking starts. Rule 59B-21(g)(5) says the base must file a policy with the TLC that forbids watching the car's live location, or using its saved route, unless the passenger clearly agrees, and the base must follow that policy. So the booking form gets a box the rider ticks: \"I agree to share the car's location with NYC LUX RIDE dispatch during my ride.\" For rides booked by phone or WhatsApp, dispatch ticks it after asking the rider. Tracking stays off until this is ready. The same rule may also cover the WhatsApp Live Location drivers send today, and the box covers that too.",
  "",
  "Questions:",
  "1. Should riders have to tick the box to book, or may they leave it blank so that ride is not tracked? I suggest they must tick it, so every ride can be tracked.",
  "2. The rides run under the Mayfair-NY LLC base license, so Mayfair's filed policy is the one that counts. Can you ask Mayfair for a copy of their TLC information security and personal information policy, or ask them to confirm that a consent box at booking is enough?",
  "3. The portal saves the line each car drove on a ride. After how many days should it delete that line? The arrival, pickup and drop-off points stay 7 years with the trip record. I suggest 90 days.",
  "",
  "I also suggest a lawyer reads the rider box and the driver notice before tracking starts.",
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
