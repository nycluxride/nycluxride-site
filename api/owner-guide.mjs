import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { mailSettings } from "./_mail.mjs";
import { buildMessage, smtpSend } from "./_smtp.mjs";

const MIN_SECRET = 32;
const SMTP_MS = 8000;
const SEND_ON = "2026-12-15";
const TO = "nycluxride@gmail.com";
const COPY = "info@nycluxride.com";
const REPLY = { name: "Ali Ghuman", address: "alighuman50@gmail.com" };
const SUBJECT = "Your 42 website pages: the plan and 4 questions";
const ID = "owner-seo-pages.20261215";
const LINES = [
  "Assalamu Alaikum Muhammad,",
  "",
  "I planned your 42 pages. As you asked, I improve the pages we already have instead of making copies, so no two pages compete for the same search.",
  "",
  "This week:",
  "1. A new holiday page: Christmas lights, holiday shopping and New Year's Eve with your own chauffeur by the hour. It does not say tour, since a guided tour needs a city license.",
  "2. A new family airport page, and more on car seats, newborns and two seats in one car.",
  "3. More on dogs, large dogs and crates, extra luggage and Sprinters for big families.",
  "4. A new hotel page for Times Square and luxury hotels.",
  "",
  "Next week: airport to airport transfers, the pickup guide, the price guide, Boston, Washington DC, Philadelphia, Niagara Falls NY and Woodbury Common. New Virginia and Poconos pages wait for questions 1 and 2.",
  "",
  "On hold until you answer:",
  "1. Which company carries paid trips outside New York City, and what are its USDOT and MC numbers?",
  "2. Has your insurer confirmed in writing that your policy covers paid trips to other states and into Canada, and up to what amount?",
  "3. The site already offers Canada trips and takes payment for them, though no one has booked one yet. Until 1 and 2 are confirmed, should I take Canada off the site and the booking form?",
  "4. Most pages say corporate accounts billed monthly. Do you send companies a monthly invoice yourself? If not, I will remove that line.",
  "",
  "Also: some pages say an SUV takes 3 child seats, but the booking form allows 2. The pages will say 2 unless you tell me 3 is right.",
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
