import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-03";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Your NYC LUX RIDE dispatch portal: how to use it";
const ID = "owner-guide.20261203";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Your dispatch portal is ready. Here is how to use it.",
  "",
  "Open: www.nycluxride.com/portal",
  "Sign in: nycluxride@gmail.com and the password I sent you on WhatsApp.",
  "",
  "1. Today",
  "- See today's rides, rides on the road, and rides that need a driver.",
  "- New website bookings come in by themselves.",
  "",
  "2. Bookings",
  "- See every booking. Search by name, phone, trip number or flight.",
  "- Tap List or Calendar at the top. The calendar shows each day and how many rides need a driver.",
  "- Tap a booking to open it.",
  "",
  "3. Give a ride to a driver",
  "- Open the booking.",
  "- Pick the driver in Choose a driver, then tap Assign.",
  "- To change the driver, tap Change driver. To remove the driver, tap Take driver off.",
  "",
  "4. Ride status",
  "- When the driver tells you, tap: Mark on the way, Mark on location, Mark passenger onboard, then Complete ride.",
  "",
  "5. Add a driver",
  "- Tap Drivers, then Add driver.",
  "- Enter the name, phone, WhatsApp and TLC license. Tap Save driver.",
  "",
  "6. Add a dispatcher",
  "- Tap Team, then Add staff.",
  "- Enter the name and email. Choose Dispatcher. Tap Add staff.",
  "- The portal shows a temporary password one time. Copy it and send it to the dispatcher on WhatsApp.",
  "- When they sign in, they choose their own password.",
  "- Dispatchers never see prices or payments. Only you see money.",
  "",
  "7. Team",
  "- Turn off access stops that person right away. Turn on access lets them back in.",
  "- Reset password gives them a new temporary password.",
  "",
  "8. Your password",
  "- Tap your name at the top, then Change password.",
  "- 20 wrong passwords lock the login for 15 minutes.",
  "",
  "One question about Adjust price. Which one do you want?",
  "1. You change the website prices yourself, for example JFK to Manhattan or the hourly price for each car.",
  "2. You make a special price for one customer's ride and send them a link to pay.",
  "Please reply 1 or 2.",
  "",
  "If you need help, message me.",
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
