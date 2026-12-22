import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-22";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Website updates: VIP everywhere, Track your driver, Live GPS on, and 2 questions";
const ID = "owner-updates.20261222";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Everything below is live on the website now:",
  "1. VIP First Class SUV can be booked online everywhere. It is $350 to or from JFK, LaGuardia, Newark and Teterboro from all five boroughs, Hoboken, Jersey City and Bayonne, and $400 at Westchester and Morristown. Other VIP trips get a price online too. You can change these on your Prices page.",
  "2. Track your driver: the confirmation page and emails now have a Track your driver link. From the time the driver heads to the pickup until drop-off, the customer, and anyone they share the link with, sees the driver's first name and the car on a map.",
  "3. Customers can tap Turn off tracking on the confirmation page or email, and the car's locations for that booking are deleted. You or dispatch can also turn it off on the booking.",
  "4. Live GPS for all rides is now on, as you asked. You can turn it off anytime on your Team screen.",
  "5. Before sharing, drivers see this notice once on the driver page: \"From On the Way until Ride Completed, this page shares your location with dispatch while it is open on your screen. It keeps the screen on, so keep the phone on a charger. Dispatch uses it to follow the ride, to check that it went as booked and to answer questions about the trip, and may open it in Google Maps. The rider, and anyone they send their link to, also sees the car's last location and your first name, but never within half a mile of where you tap On the Way. The route is deleted after 90 days. The places where you tap On location, Passenger Onboard and Ride Completed are kept 7 years, as long as the trip record. If you tap Not now, or Stop sharing later, the ride works as usual, dispatch sees that location is off, and the rider sees only the ride's step.\"",
  "6. Privacy Policy: your tracking paragraph is updated to match. Customers now see the car too, and the booking form has no box to uncheck, so it now explains Track your driver, how to turn it off, and that routes are deleted after 90 days.",
  "7. The home page, rates, fleet and other pages have a cleaner look: shorter photo strips on phones, clearer price tables, jump links on Locations, and the FAQ search first on phones.",
  "8. Use my current location now fills in the street address, never a suite or office number.",
  "9. The driver page keeps the place of On location and Passenger onboard even when the phone's GPS comes a little late.",
  "",
  "Questions:",
  "1. The VIP $350 covers Hoboken, Jersey City and Bayonne. Should nearby towns such as Union City, Weehawken, North Bergen and Secaucus get $350 too? Now they are priced by distance.",
  "2. A VIP trip to or from an airport never costs less than that airport's VIP price, so Westchester to White Plains is $400. Is that right, or should short trips cost less?",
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
