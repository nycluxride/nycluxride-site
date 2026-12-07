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
const SUBJECT = "A few things to get more bookings";
const ID = "owner-asks.20261207";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Since November 7 the website took 44 online bookings, and 28 of them added a child seat. To bring more, I need a few things from you:",
  "",
  "1. Your TLC base license number, so the website can show it.",
  "2. Two settings, so I can see which ads and searches bring bookings. In Google Analytics, add nlr-reports@nlr-reports-10251916.iam.gserviceaccount.com as a Viewer. In your Google Business Profile, add alighuman50@gmail.com as a manager.",
  "3. Car seats: do you take newborns, and who installs the seat and buckles the child, the chauffeur or the parent? I will add the answer to the car seat page.",
  "4. The website adds no sales tax to rides. Please check with your accountant that this is right.",
  "5. Your old Moovs booking page is still online. If you no longer use it, please turn it off, so riders book on the website.",
  "",
  "One tip: after each ride, send the rider your Google review link. The last count I have is 9 reviews, and the companies at the top of Google Maps have more than 100.",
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
