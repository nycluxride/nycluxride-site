import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-11-29";
const TO = "info@nycluxride.com";
const SUBJECT = "New prices are live, 3 quick questions";
const ID = "owner-update.20261129b";
const LINES = [
  "Assalamu Alaikum,",
  "",
  "New prices are live on www.nycluxride.com. Each one is now about 10% under Uber, or under Blacklane where Uber has no price. Prices only came down, except a few trips with a stop (question 3).",
  "",
  "Business SUV:",
  "- Newark to JFK: was $325, now $228 (Uber $254)",
  "- Newark to LaGuardia: was $314, now $226 (Uber $252)",
  "- JFK to LaGuardia: was $185, now $105 (Uber $117)",
  "- Westfield to LaGuardia: $241.20 (Uber $268)",
  "- JFK to Stamford: was $324, now $239",
  "- JFK to Midtown: was $185, now $176 (Uber $191)",
  "- LaGuardia to Midtown: was $165, now $154 (Uber $176)",
  "- Newark to Midtown: stays $195 (Uber $217)",
  "",
  "Executive Sedan to Midtown: JFK was $170, now $134. LaGuardia was $145, now $110. Newark was $180, now $152. (Uber Black $145, $125 and $169.)",
  "",
  "Business Premium SUV, Newark to JFK: was $377, now $303 (Uber Elite SUV $337).",
  "",
  "Three quick questions:",
  "1. Some prices are far under the market, for example the Business Premium SUV from JFK at $220 (10% under the market is $258) and the Business SUV by the hour at $95 (could be $107). Should we raise those to 10% under the market?",
  "2. Newark to Jersey City stays above Uber ($176 against $128) because rides from Newark never cost less than the Newark airport fare. Should nearby New Jersey towns get a lower price?",
  "3. Trips with a stop between the city and an airport can now cost up to $22 more than before. Should those trips charge the usual airport toll amount, so they never cost more than before?",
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
