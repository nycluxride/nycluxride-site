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
const SUBJECT = "You can now change every price yourself";
const ID = "owner-prices.20261206";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "You can now change every website price yourself, including long trips.",
  "",
  "1. Open www.nycluxride.com/portal and tap Prices.",
  "2. Tap a part to open it: Airport, By the hour, Long trips, Sedan and SUV trips, Airport to airport, Fixed routes, Extras or Rules.",
  "3. Tap a price, type the new price in dollars and tap Done. You can change more prices first.",
  "4. Tap Review at the bottom. Check the Now and New prices.",
  "5. Tap Publish prices. Quotes and the rates page change within a minute. Other pages, like the child seat price on the About page, change within a few minutes.",
  "",
  "Long trips: type the fare for one trip, Times Square to Philadelphia. Every long trip in that car goes up or down by the same percent.",
  "",
  "Rules: turn the True North limit on or off, set the Hamptons percent and the service fee.",
  "",
  "Made a mistake? Under History, tap Undo this change, then Publish prices.",
  "",
  "Nothing changes until you tap Publish prices. Dispatchers do not see Prices.",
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
