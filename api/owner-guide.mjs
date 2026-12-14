import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-14";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "New booking is ready in the portal";
const ID = "owner-new-booking.20261214";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "New booking is ready in the portal:",
  "1. Tap New booking. Enter the rider and their mobile with the country code, like +44, the pickup, the drop-off, the date and time, and the car.",
  "2. The price fills from the website. Change it if you agreed another price, then tap Save. You get a trip number.",
  "3. Card: tap Make pay link, then Send pay link on WhatsApp. The link works for 24 hours, and the booking shows paid when the rider pays. Cash or Square: tap Paid another way.",
  "4. Tap Send confirmation on WhatsApp to send the rider the trip details.",
  "5. Assign the driver as usual. The driver link and trip sheet work like online bookings.",
  "6. To let a dispatcher add bookings, open Team and turn on Can add bookings for that dispatcher. Other dispatchers do not see it.",
  "7. A ride cannot be added more than 2 hours after its pickup time.",
  "",
  "Please also:",
  "1. Bookings 16217551 and 27740916 on Dec 23 paid for a toddler seat that the portal does not show. Open each one, tap Edit ride, add the toddler seat, untick the email to the rider and save.",
  "2. Should Airport rides discount codes also work at Islip and Stewart airports?",
  "3. Riders who pay a pay link do not tick the terms box like on the website. Shall I add it? I recommend yes, since it covers late cancel fees.",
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
