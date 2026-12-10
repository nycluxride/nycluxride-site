import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-10";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Live now: new trip sheet, terminals and price changes";
const ID = "owner-release.20261210";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "These are live in Dispatch now:",
  "1. Trip sheet. The driver link and trip sheet show only Mayfair-NY LLC (B03730) and Dispatch & Booking. No NYC LUX RIDE name and no dispatcher phone, also in the driver messages.",
  "2. Terminals. Riders pick the terminal when they book, and you can change it in Edit ride. The driver link and trip sheet show it, for example JFK Terminal 4. The list has the open terminals: JFK 1, 4, 5, 6 and 8, LaGuardia B and C, Newark A, B and C. LaGuardia A and D have no airline flights.",
  "3. Track flight now opens Flightradar24. It shows the flight days ahead.",
  "4. Price changes. On a booking, tap Change price on the Payment card. Keep the price, use the website price, or type another price for a discount. Paid another way records cash or Zelle.",
  "5. Automatic is off, so nothing is charged or refunded by itself. To turn it on: Prices, then Price changes on a ride.",
  "",
  "Booking 36027741 is waiting under Prices to check, from a change yesterday.",
  "",
  "Westchester (HPN) goes live later today at your prices: Executive Sedan $250, Business SUV $290, Premium SUV $325, Electric Sedan $350, First Class $420. They are totals with tolls and fees, like your JFK prices, between HPN and all five boroughs, both ways. They will be in Prices, Airport, so you can change them yourself. I will confirm when they are live.",
  "",
  "One question: the driver link address still shows nycluxride.com. Hiding it needs a separate short web address, about $12 a year. Do you want one?",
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
