import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, getCACertificates, setDefaultCACertificates } from "node:tls";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import * as route from "../api/owner-guide.mjs";

const { GET } = route;
const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const RealDate = Date;
const SEND = "2026-12-16T05:00:00.000Z";
const CRON = `cron-${createHash("sha256").update("owner update cron").digest("hex").slice(0, 32)}`;
const USER = "info@nycluxride.com";
const PASS = `pw-${createHash("sha256").update("owner update smtp").digest("hex").slice(0, 16)}`;
const ENV_KEYS = ["CRON_SECRET", "SMTP_USER", "SMTP_PASS", "SMTP_HOST", "SMTP_PORT", "MAIL_FROM", "OWNER_EMAILS", "VERCEL_ENV"];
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

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    process.stdout.write(`  ok   ${name}\n`);
  } catch (err) {
    failures++;
    process.stderr.write(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 16).join("\n       ")}\n`);
  }
}

const lines = [];
console.error = (...args) => lines.push(args.map(String).join(" "));
console.log = (...args) => lines.push(args.map(String).join(" "));

const certDir = mkdtempSync(join(tmpdir(), "nlr-owner-guide-test-"));
let TLS_KEY;
let TLS_CERT;
try {
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(certDir, "key.pem"), "-out", join(certDir, "cert.pem"), "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
  if (made.status !== 0) throw new Error("openssl could not make the throwaway test certificate");
  TLS_KEY = readFileSync(join(certDir, "key.pem"));
  TLS_CERT = readFileSync(join(certDir, "cert.pem"), "utf8");
} finally {
  rmSync(certDir, { recursive: true, force: true });
}
setDefaultCACertificates([...getCACertificates("default"), TLS_CERT]);

function fakeSmtp() {
  const state = { messages: [], behavior: {}, sessions: 0 };
  const server = createServer({ key: TLS_KEY, cert: TLS_CERT }, (socket) => {
    state.sessions++;
    socket.on("error", () => {});
    socket.setEncoding("latin1");
    const b = state.behavior;
    const say = (line) => socket.write(`${line}\r\n`);
    let buffer = "";
    let mail = null;
    let data = null;
    say("220 fake.test ESMTP ready");
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (let at = buffer.indexOf("\r\n"); at >= 0; at = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (data) {
          if (line === ".") {
            mail.data = data.join("\r\n");
            state.messages.push(mail);
            data = null;
            mail = null;
            say("250 2.0.0 OK queued");
          } else data.push(line.startsWith(".") ? line.slice(1) : line);
          continue;
        }
        const verb = line.split(" ")[0].toUpperCase();
        if (verb === "EHLO") {
          say("250-fake.test");
          say("250-AUTH LOGIN PLAIN");
          say("250 SMTPUTF8");
        } else if (verb === "AUTH") say(b.auth ? b.auth() : "235 2.7.0 Accepted");
        else if (verb === "MAIL") {
          mail = { from: /<([^>]*)>/.exec(line)[1], to: [] };
          say("250 2.1.0 OK");
        } else if (verb === "RCPT") {
          mail.to.push(/<([^>]*)>/.exec(line)[1]);
          say("250 2.1.5 OK");
        } else if (verb === "DATA") {
          data = [];
          say("354 Go ahead");
        } else if (verb === "RSET") {
          mail = null;
          say("250 2.0.0 OK");
        } else if (verb === "QUIT") {
          say("221 2.0.0 Bye");
          socket.end();
        } else say("502 5.5.1 Unrecognized command");
      }
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(Object.assign(state, { server, port: server.address().port }))));
}

globalThis.fetch = async (url) => {
  throw new Error(`a request went to ${new URL(String(url)).origin}`);
};

const smtp = await fakeSmtp();
function setEnv(vars = {}) {
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, vars);
  lines.length = 0;
  smtp.messages.length = 0;
  smtp.behavior = {};
  smtp.sessions = 0;
}
const liveEnv = (extra = {}) => ({ CRON_SECRET: CRON, VERCEL_ENV: "production", SMTP_USER: USER, SMTP_PASS: PASS, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), ...extra });

async function at(iso, fn) {
  const fixed = RealDate.parse(iso);
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return fixed;
    }
  };
  try {
    return await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}
const run = (iso = SEND, headers = { authorization: `Bearer ${CRON}` }) => at(iso, () => GET(new Request("https://www.nycluxride.com/api/owner-guide", { headers })));

function parse(raw) {
  const split = raw.indexOf("\r\n\r\n");
  const head = raw.slice(0, split);
  const fields = [];
  for (const line of head.split("\r\n")) {
    if (/^[ \t]/.test(line)) fields[fields.length - 1][1] += line;
    else fields.push([line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]);
  }
  const decode = (value) => value.replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]*)\?=/gi, (match, data) => Buffer.from(data, "base64").toString("utf8"));
  const headers = new Map(fields.map(([name, value]) => [name.toLowerCase(), decode(value)]));
  const boundary = /boundary="([^"]+)"/.exec(headers.get("content-type"))[1];
  const parts = raw.slice(split + 4).split(`--${boundary}`).slice(1, -1).map((part) => {
    const cut = part.indexOf("\r\n\r\n");
    return { type: /Content-Type: ([^;\r\n]+)/i.exec(part.slice(0, cut))[1], text: Buffer.from(part.slice(cut + 4).replace(/\r\n/g, ""), "base64").toString("utf8").replace(/\r\n/g, "\n") };
  });
  return { headers, text: parts.find((p) => p.type === "text/plain").text, html: parts.find((p) => p.type === "text/html").text };
}

await test("the route answers GET only and nothing else is exported", () => {
  assert.deepEqual(Object.keys(route), ["GET"]);
});

await test("without the cron bearer the route answers 401 on the send day and opens no mail connection: no header, a wrong secret, lowercase bearer, a bare secret, a secret one character short of 32, a secret with a space, an empty and an unset CRON_SECRET", async () => {
  const short = CRON.slice(0, 31);
  const spaced = `${CRON.slice(0, 20)} ${CRON.slice(20)}`;
  const cases = [
    [liveEnv(), {}],
    [liveEnv(), { authorization: `Bearer ${CRON}x` }],
    [liveEnv(), { authorization: `Bearer ${CRON.slice(0, -1)}` }],
    [liveEnv(), { authorization: `bearer ${CRON}` }],
    [liveEnv(), { authorization: CRON }],
    [liveEnv({ CRON_SECRET: short }), { authorization: `Bearer ${short}` }],
    [liveEnv({ CRON_SECRET: spaced }), { authorization: `Bearer ${spaced}` }],
    [liveEnv({ CRON_SECRET: "" }), { authorization: "Bearer " }],
    [{ ...liveEnv(), CRON_SECRET: undefined }, { authorization: "Bearer undefined" }],
  ];
  for (const [env, headers] of cases) {
    setEnv(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)));
    const res = await run(SEND, headers);
    assert.equal(res.status, 401, JSON.stringify(headers));
    assert.deepEqual(await res.json(), { kind: "unauthorized" });
    assert.deepEqual([smtp.sessions, smtp.messages.length, lines.length], [0, 0, 0], JSON.stringify(headers));
  }
});

await test("the 05:00 UTC cron lands at midnight in New York on December 16, 2026", () => {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(SEND));
  assert.equal(hour, "12/16/2026, 00");
});

await test("on every other New York day the route answers 204 with no body, opens no mail connection and logs nothing", async () => {
  for (const iso of ["2026-12-15T05:00:00.000Z", "2026-12-16T04:59:59.000Z", "2026-12-17T05:00:00.000Z", "2026-12-17T14:00:00.000Z", "2026-12-12T05:00:00.000Z", "2027-12-16T05:00:00.000Z", "2025-12-16T05:00:00.000Z"]) {
    setEnv(liveEnv());
    const res = await run(iso);
    assert.equal(res.status, 204, iso);
    assert.equal(res.headers.get("cache-control"), "no-store", iso);
    assert.equal(await res.text(), "", iso);
    assert.deepEqual([smtp.sessions, smtp.messages.length, lines], [0, 0, []], iso);
  }
});

await test("on December 16 in New York, from midnight to 11:59 PM, the route sends one email to nycluxride@gmail.com and info@nycluxride.com only, with replies to Ali, and logs owner-guide-sent", async () => {
  for (const iso of [SEND, "2026-12-16T14:00:00.000Z", "2026-12-17T04:59:59.000Z"]) {
    setEnv(liveEnv());
    const res = await run(iso);
    assert.equal(res.status, 200, iso);
    assert.deepEqual(await res.json(), { kind: "sent" });
    assert.equal(smtp.sessions, 1, iso);
    assert.equal(smtp.messages.length, 1, iso);
    assert.deepEqual(smtp.messages[0].to, ["nycluxride@gmail.com", "info@nycluxride.com"], iso);
    assert.equal(smtp.messages[0].from, "info@nycluxride.com", iso);
    assert.deepEqual(lines, ["owner-guide-sent"], iso);
  }
});

await test("the email has the subject, the message id, the exact lines as text and the same lines as simple HTML paragraphs", async () => {
  setEnv(liveEnv());
  await run();
  const { headers, text, html } = parse(smtp.messages[0].data);
  assert.equal(headers.get("to"), "nycluxride@gmail.com, info@nycluxride.com");
  assert.equal(headers.get("reply-to"), "\"Ali Ghuman\" <alighuman50@gmail.com>");
  assert.equal(headers.get("subject"), "Live now: new pages, 3 car seats, Canada off, and 3 questions");
  assert.equal(headers.get("message-id"), "<owner-release-22.20261216@nycluxride.com>");
  assert.equal(headers.get("from"), "\"NYC LUX RIDE\" <info@nycluxride.com>");
  assert.equal(headers.has("cc") || headers.has("bcc"), false);
  assert.equal(text, LINES.join("\n"));
  assert.equal(html, `<!doctype html><html><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#111">${LINES.filter(Boolean).map((l) => `<p style="margin:0 0 10px">${l.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}</p>`).join("")}</body></html>`);
  const { document } = new JSDOM(html).window;
  assert.deepEqual([...document.querySelectorAll("p")].map((p) => p.textContent), LINES.filter(Boolean));
  assert.equal(document.querySelectorAll("a, img, script, link, style, iframe, form").length, 0);
});

await test("the subject and the lines hold no em dash, en dash or semicolon", async () => {
  setEnv(liveEnv());
  await run();
  const { headers, text, html } = parse(smtp.messages[0].data);
  const { document } = new JSDOM(html).window;
  for (const value of [headers.get("subject"), ...text.split("\n"), document.body.textContent]) assert.doesNotMatch(value, /[–—;]/, value);
  assert.deepEqual(LINES.filter((l) => /^\d+\. /.test(l)).map((l) => l.split(".")[0]), ["1", "2", "3", "4", "5", "1", "2", "3"]);
});

await test("mail not set up or broken answers 500 with one line and opens no mail connection, and an SMTP refusal answers 500 with the stage and code", async () => {
  for (const [env, line] of [
    [liveEnv({ SMTP_USER: "" }), "owner-guide-fail mail-settings"],
    [liveEnv({ SMTP_PASS: "" }), "owner-guide-fail mail-settings"],
    [liveEnv({ SMTP_PORT: "99999" }), "owner-guide-fail mail-settings"],
  ]) {
    setEnv(env);
    const res = await run();
    assert.equal(res.status, 500, line);
    assert.deepEqual(await res.json(), { kind: "error" });
    assert.deepEqual([smtp.sessions, lines], [0, [line]]);
  }
  setEnv(liveEnv());
  smtp.behavior.auth = () => "454 4.7.0 Temporary authentication failure";
  const res = await run();
  assert.equal(res.status, 500);
  assert.deepEqual([smtp.messages.length, lines], [0, ["owner-guide-fail smtp auth 454"]]);
});

await test("no log line carries the cron secret or the SMTP password", async () => {
  setEnv(liveEnv());
  await run();
  await run(SEND, { authorization: `Bearer ${CRON}x` });
  smtp.behavior.auth = () => "535 5.7.8 Bad credentials";
  await run();
  assert.ok(lines.length >= 2);
  for (const line of lines) for (const needle of [CRON, PASS]) assert.ok(!line.includes(needle), line);
});

await test("the route file is registered with the static suite and a daily cron, and holds no comment", () => {
  const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
  assert.deepEqual(config.crons.filter((c) => c.path === "/api/owner-guide"), [{ path: "/api/owner-guide", schedule: "0 5 * * *" }]);
  assert.match(readFileSync(join(ROOT, "test", "run-all.mjs"), "utf8"), /\n  "owner-guide",\n/);
  assert.doesNotMatch(readFileSync(join(ROOT, "api", "owner-guide.mjs"), "utf8"), /^\s*\/\/|\/\*/m);
});

smtp.server.close();
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.stdout.write(`\n${failures} owner update test(s) failed\n`);
  process.exit(1);
}
process.stdout.write("\nAll owner update tests passed\n");
process.exit(0);
