import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-13";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Driver links fixed, PDF setting, and 4 questions";
const ID = "owner-links-pdf-questions.20261213";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Updates:",
  "1. Driver links now last until you tap Ride Completed. If the code is lost, open the booking and tap Send code again. The same link gets a new code. Saturday's link ended early because the pickup was saved as 7:35 AM, a time that had already passed. Fix the record now warns you to check AM or PM. Booking 57818298 still shows Not completed. If that ride happened, tap Complete ride.",
  "2. Drivers cannot save the trip sheet as a PDF until you allow them. To allow a driver, open Drivers, tap the driver, tap Edit and turn on Can save the trip sheet as a PDF.",
  "3. Stripe pay link: on a computer, open Stripe, then Payment Links, then New. Add the ride and its price, set Limit the number of payments to 1, create the link and send it. It does not show in the portal.",
  "",
  "Next I will add New booking for phone, cash and Square customers, with the driver link and trip sheet like online bookings. Four questions first:",
  "1. Should dispatchers add bookings too, or only you?",
  "2. May a ride be added after it happened, and up to how many hours later?",
  "3. Do you always know the price when you take a phone booking?",
  "4. For card payments, is a pay link that works for 24 hours good enough? After that you can send a new one.",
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
