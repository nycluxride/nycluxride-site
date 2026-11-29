import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-11-29";
const TO = "info@nycluxride.com";
const SUBJECT = "Round 5 is live, 2 quick questions";
const ID = "owner-update.20261129";
const LINES = [
  "Assalamu Alaikum,",
  "",
  "These are now live on www.nycluxride.com:",
  "- Child seats follow your table. A Business SUV with 4 passengers takes up to 2 seats, with 5 passengers 1 seat and with 6 none. The Executive Sedan, Electric Class and First Class take 1 seat.",
  "- Bags follow your chart, and the FAQ shows the chart.",
  "- Newark: the $22.50 tolls are inside the $195 Business SUV price.",
  "- All five Sprinters show a price. Inside 3 hours they still show the price, with Book 3 hours ahead.",
  "- The Plaza to Wainscott in the Business SUV is about $620 for a late morning pickup. Like other long trips, the price moves a little with traffic and tolls.",
  "- Toronto and Montreal show a price and book online in the Executive Sedan, Business SUV and Business Premium SUV.",
  "",
  "Two quick questions. A short reply is fine.",
  "",
  "1. Canada: should First Class, Electric Class and the Sprinters go to Canada too? Also, JFK and LaGuardia to Toronto are just over our 500 mile online limit, so riders there are asked to send the trip. Should the limit go up to 550 miles so every New York pickup shows a price?",
  "2. SUV child seats: does the passenger count in your table include the children? Today we count everyone, so 1 adult with 3 children in seats is 4 passengers and gets at most 2 seats.",
  "",
  "JazakAllah Khair,",
  "Ali",
];
const NEW_YORK_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HTML = `<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#111">${LINES.map((l) => (l ? `<p style="margin:0 0 10px">${esc(l)}</p>` : "")).join("")}</body></html>`;

const failed = (...why) => {
  console.error("owner-update-fail", ...why);
  return json(500, { kind: "error" });
};

export async function GET(request) {
  if (!cronAllowed(request, MIN_SECRET)) return json(401, { kind: "unauthorized" });
  try {
    if (NEW_YORK_DAY.format(new Date()) !== SEND_ON) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    const mail = mailSettings();
    if (mail.off || mail.bad) return failed("mail-settings");
    const data = buildMessage({ from: mail.from, to: [{ name: "", address: TO }], subject: SUBJECT, text: LINES.join("\n"), html: HTML, id: ID });
    const [result] = await smtpSend(mail, [{ from: mail.from.address, to: [TO], data }], SMTP_MS);
    if (!result.ok) return failed("smtp", result.stage, result.code);
    console.log("owner-update-sent");
    return json(200, { kind: "sent" });
  } catch {
    return failed("handler");
  }
}
