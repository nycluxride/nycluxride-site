import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-08";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "New in Dispatch: trip sheet, driver details, reset ride";
const ID = "owner-stagea.20261208";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "The new tools are live:",
  "1. Trip sheet. On the driver link, the driver taps Show trip sheet. It shows the booking number, driver name, TLC license, plate, car, date and time, pickup, drop off and passenger. Drivers show it to the police or TLC.",
  "2. Send driver details. Open a booking and tap Send driver details. The passenger gets the driver's name, phone and plate by Text, WhatsApp or Email.",
  "3. Message passenger. On the driver link, the driver taps Text or WhatsApp to send \"This is your chauffeur for NYC LUX RIDE. I'm on my way.\"",
  "4. Name sign. On every ride the driver taps Show sign to show the passenger's name in big letters.",
  "5. Reset ride. If a step was pressed by mistake, even Ride completed, tap Reset ride under the driver. After a completed ride, make a new driver link and send it.",
  "",
  "Please add each driver's plate: Drivers, open the driver, Edit, Car plate, for example T123456C.",
  "",
  "One question: your rides go out under another company's TLC base. May the trip sheet show that base's license number? It shows only on the driver's phone, never on the website.",
  "",
  "For trips between the city and Nassau or Westchester, the TLC rules may still ask for a paper trip record. Until TLC confirms the phone is enough, drivers on those trips should carry one too.",
  "",
  "Coming next: change any ride detail, also after the ride, and price differences with Automatic on or off.",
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
