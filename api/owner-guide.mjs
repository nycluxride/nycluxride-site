import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-21";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Website updates: new booking card, VIP SUV, trip sheet lock, and 5 questions";
const ID = "owner-updates.20261221";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Everything below is live on the website now:",
  "1. New booking card: Return, One way and By the hour, with Return first. The return can have its own pickup, drop-off, date, time and flight, and customers see each ride's price and the total. Prices of existing trips did not change.",
  "2. Add stop is gold, and the lower Add return trip is gone.",
  "3. Tip: No tip, 25%, 20%, 15%, 10%, Custom amount, with no dollar amounts, in a highlighted card. Nothing is chosen for the customer, and they must pick one before paying.",
  "4. Simple words for international customers: tip and driver instead of gratuity and chauffeur in booking and payment.",
  "5. Child seats are charged for each ride, so twice on a round trip, and never for stops. Your new $22.99 seat price shows everywhere.",
  "6. VIP First Class SUV is third in the list with a NEW tag: $350 to or from Manhattan at JFK, LaGuardia, Newark, Teterboro and Westchester, $150 an hour with a 3 hour minimum, and waiting at $1.80 a minute. Other trips show Price on request. You can change these on your Prices page.",
  "7. Trip sheet lock: drivers no longer see NYC LUX RIDE's name, phone, email or website. For a TLC or police check, open the booking and tap Unlock on the Driver card, and the full sheet shows for 30 minutes.",
  "8. Mayfair is off every trip sheet, and the website never shows it.",
  "9. Pay links now save the card for later charges and show the terms box.",
  "10. Tracking is on for every booking. Customers can turn it off from their confirmation page or email, and you or dispatch can turn it off on the booking.",
  "11. Live GPS for all rides is on your Team screen and is off. When you turn it on, drivers share their location from On the Way to Ride Completed while the driver page is open, and you and dispatch see the car on the booking.",
  "12. The home page shows seasonal greetings, and the reviews show 5.0 from 80+ on Google.",
  "",
  "About DOT, you were right: sedans and SUVs need no USDOT number, only Sprinters do.",
  "",
  "Questions:",
  "1. Should the VIP $350 cover all of New York City, or only Manhattan as now?",
  "2. Should the VIP take city rides, trips outside NYC and stops, and at what price? Now they show Price on request.",
  "3. Is $1.80 a minute right for VIP waiting?",
  "4. Does the VIP Escalade have Wi-Fi? The website says the cars have Wi-Fi.",
  "5. The message drivers send passengers now says \"This is your driver for NYC LUX RIDE. I'm on my way.\" Is that OK?",
  "",
  "Before you turn on Live GPS, please have a lawyer check the customer consent, because the TLC rule asks for the passenger's clear agreement.",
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
