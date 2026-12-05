import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-04";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Your new Sprinter prices, please check";
const ID = "owner-questions.20261204c";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "I am adding your six Sprinters. Here are the prices to or from Times Square. The JFK prices are yours. I filled in the other airports and the hourly price. Please check.",
  "",
  "Jet Sprinter, 8 passengers: JFK $450, LaGuardia $450, Newark $485, Teterboro $475, hourly $175",
  "",
  "Limo Sprinter, 10 passengers: JFK $575, LaGuardia $550, Newark $605, Teterboro $595, hourly $215",
  "",
  "Presidential Sprinter, 12 passengers: JFK $640, LaGuardia $615, Newark $675, Teterboro $665, hourly $245",
  "",
  "Executive Luxury Sprinter, 14 passengers: JFK $660, LaGuardia $635, Newark $695, Teterboro $685, hourly $255",
  "",
  "Limo Sprinter, 14 passengers: JFK $700, LaGuardia $675, Newark $735, Teterboro $725, hourly $265",
  "",
  "White Sprinter, 10 passengers: JFK $750, LaGuardia $707.14, Newark $785, Teterboro $775, hourly $275",
  "",
  "The hourly price has the 12% service fee added, with 4 hours minimum.",
  "",
  "The website will say: if no Sprinter is free, we send two SUVs for the 8 and 10 passenger Sprinters, and three SUVs for the 12 and 14 passenger Sprinters.",
  "",
  "Please reply OK, or tell me what to change. Later you can also change these prices yourself on the Prices screen.",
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
