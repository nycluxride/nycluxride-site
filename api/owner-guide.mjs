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
const SUBJECT = "One question about the Sprinter choice";
const ID = "owner-questions.20261204b";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Thank you for the Sprinter photos. I got them.",
  "",
  "One question about the Sprinter on the booking page. Which one do you want?",
  "",
  "A. One choice called Sprinter, at the Executive Sprinter price. You send any Sprinter that is free.",
  "",
  "B. All five Sprinters to choose from, each with its own price.",
  "",
  "C. The home page shows one choice called Sprinter. The booking page shows all five.",
  "",
  "Please reply A, B or C.",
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
