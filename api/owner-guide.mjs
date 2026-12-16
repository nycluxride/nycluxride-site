import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-16";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Live now: new pages, 3 car seats, Canada off, and 3 questions";
const ID = "owner-release-22.20261216";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "Live now on the website:",
  "1. New pages for holiday rides (Christmas lights, shopping and New Year's Eve), family airport rides and hotel rides, plus better car seat, pet, luggage and Sprinter pages. No page says tour.",
  "2. An SUV takes 3 car seats with 2 adults. With 1 adult it takes 2, and with 6 riders none.",
  "3. Canada is off the website and the booking form. The portal can still price a Canada trip for you.",
  "4. The line about corporate accounts billed monthly is gone from every page.",
  "5. In the portal, Edit ride shows the day and warns when a pickup moves past midnight, and Email not sent stays until the email goes out.",
  "",
  "Your return ride request is designed. The same route back costs the same both ways, a different route back is priced on its own, and the tip pop-up has nothing picked. I am building it now. Some round trips will cost a few dollars more or less than today because each ride follows your prices, so I will send you that list for your OK before it goes live.",
  "",
  "Questions:",
  "1. The JFK airport website now sends Terminal 7 to Terminal 6. Our JFK page says riders at Terminals 5 and 7 meet the chauffeur at the Howard Beach AirTrain station lot. Where should chauffeurs meet riders at Terminals 5 and 6 now?",
  "2. Pay links you send from the portal do not save the card, so late cancel fees and charges after the ride cannot be added later like on website bookings. Shall the pay link save the card and show the terms box? I recommend yes.",
  "3. Shall I post a short storm notice on the website for up to 3 days when you or the night dispatcher asks? It stays off until you say yes.",
  "",
  "Also:",
  "- The privacy policy now names the companies that keep booking data, Supabase for the database and Vercel for the website. Tell me if you want other words.",
  "- Soon the website will show short seasonal greetings and notices, like Eid Mubarak, Merry Christmas and road closure days, with Ramadan and Eid dates from the Fiqh Council of North America. Tell me any you want removed.",
  "- Trips to other states: your TLC license lets cars pick up in New York City and drop off anywhere. The federal FMCSA website says paid trips across state lines need a USDOT number and operating authority wherever the pickup is. Please check this with your insurer in writing.",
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
