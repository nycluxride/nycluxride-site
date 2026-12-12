import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-11";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Trip sheet: full addresses, actual times, no signal and PDF";
const ID = "owner-trip-sheet.20261211";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "The trip sheet is updated:",
  "1. Pickup and drop-off show the full address with the building number and ZIP. Airports show the airport, its ZIP and the terminal.",
  "2. It shows the scheduled pickup and the actual On location, Picked up and Dropped off times with the date. Booked shows when the ride was booked.",
  "3. After Ride Completed, the driver's link keeps the trip sheet for 48 hours.",
  "4. No signal: when the driver opens the ride link once with signal, the same link on the same phone shows the saved trip sheet without signal. Ask drivers to open it before the airport.",
  "5. Save trip sheet (PDF) keeps a PDF on the phone that opens without signal. Some apps cannot keep the saved copy, so drivers should save the PDF too.",
  "6. In the portal, each leg with a driver has a Trip sheet button to view, print or save the PDF. It shows Mayfair-NY LLC (B03730), not NYC LUX RIDE.",
  "",
  "Next: each car's FHV license number on the trip sheet. You will type it once for each driver in Drivers.",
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
