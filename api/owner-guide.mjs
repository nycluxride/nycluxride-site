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
const SUBJECT = "Your website updates are live, and discount codes are ready";
const ID = "owner-update.20261206";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "These are now live on the website:",
  "",
  "1. Six Sprinters: Jet Sprinter (8), Limo Sprinter (10), Presidential Sprinter (14), Executive Luxury Sprinter (14), Limo Sprinter (14) and White Limo Sprinter (10). Your prices are kept. The new Limo Sprinter for 10 starts at $575 from JFK. You can change it on the Prices screen.",
  "2. If a Sprinter is not available: two SUVs for the 8 and 10 passenger Sprinters, three SUVs for the 12 and 14 passenger Sprinters.",
  "3. Coach buses: Mini coach, Standard coach bus and Large coach bus. Customers ask for a quote by email or WhatsApp.",
  "4. Sprinter inside pickup is $80.",
  "5. No booking without payment. The reserve option is gone.",
  "6. Extra luggage welcome is on the home page.",
  "",
  "Discount codes are ready:",
  "",
  "1. In the portal, tap Prices, then Codes, then New code.",
  "2. Type a code, or tap Make one for me.",
  "3. Choose percent or dollars, and the cars and trips.",
  "4. Tap Make code. Customers type it on the booking page.",
  "",
  "Pause stops a code. Usage shows the bookings that used it. The tip is on the price before the code, so the driver still gets the full tip.",
  "",
  "Soon you can also change long trip prices and the other prices yourself. I will send the steps.",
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
