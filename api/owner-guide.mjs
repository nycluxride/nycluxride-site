import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-07";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Website update and what comes next";
const ID = "owner-next.20261207";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Answers to your questions:",
  "1. The code in the driver link is a one-time sign-in code for the driver. It is not a discount code. Discount codes are under Prices, then Codes, in percent or dollars.",
  "2. Google Analytics is set up correctly. I can see the data now. Thank you.",
  "3. License: the website shows no license number. It says TLC-licensed chauffeurs and vehicles, commercially insured. When you get your own base license, send me the number.",
  "",
  "Done today on the website: sharper Sprinter photos on the home, fleet, services and limousine pages, and the rates and limousine pages now link to the Sprinter page.",
  "",
  "Coming next, from your messages:",
  "1. Trip sheet on the driver link, with the booking number, the driver name and the vehicle plate. You will add each driver's plate under Drivers.",
  "2. A message to the passenger with the driver details.",
  "3. Change a ride: pickup date and time, pickup place and drop off.",
  "",
  "Two questions:",
  "1. Should the passenger message include the driver's phone number, or only the driver name, car and plate?",
  "2. When a change makes the price go up or down, should the portal charge or refund the difference, or will you settle it yourself?",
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
