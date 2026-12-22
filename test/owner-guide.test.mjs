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
const SEND = "2026-12-22T05:00:00.000Z";
const CRON = `cron-${createHash("sha256").update("owner update cron").digest("hex").slice(0, 32)}`;
const USER = "info@nycluxride.com";
const PASS = `pw-${createHash("sha256").update("owner update smtp").digest("hex").slice(0, 16)}`;
const ENV_KEYS = ["CRON_SECRET", "SMTP_USER", "SMTP_PASS", "SMTP_HOST", "SMTP_PORT", "MAIL_FROM", "OWNER_EMAILS", "VERCEL_ENV"];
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

await test("the 05:00 UTC cron lands at midnight in New York on December 21, 2026", () => {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(SEND));
  assert.equal(hour, "12/22/2026, 00");
});

await test("on every other New York day the route answers 204 with no body, opens no mail connection and logs nothing", async () => {
  for (const iso of ["2026-12-21T05:00:00.000Z", "2026-12-22T04:59:59.000Z", "2026-12-23T05:00:00.000Z", "2026-12-23T14:00:00.000Z", "2026-12-19T05:00:00.000Z", "2027-12-22T05:00:00.000Z", "2025-12-22T05:00:00.000Z"]) {
    setEnv(liveEnv());
    const res = await run(iso);
    assert.equal(res.status, 204, iso);
    assert.equal(res.headers.get("cache-control"), "no-store", iso);
    assert.equal(await res.text(), "", iso);
    assert.deepEqual([smtp.sessions, smtp.messages.length, lines], [0, 0, []], iso);
  }
});

await test("on December 22 in New York, from midnight to 11:59 PM, the route sends one email to nycluxride@gmail.com and info@nycluxride.com only, with replies to Ali, and logs owner-guide-sent", async () => {
  for (const iso of [SEND, "2026-12-22T14:00:00.000Z", "2026-12-23T04:59:59.000Z"]) {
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
  assert.equal(headers.get("subject"), "Website updates: VIP everywhere, Track your driver, Live GPS on, and 2 questions");
  assert.equal(headers.get("message-id"), "<owner-updates.20261222@nycluxride.com>");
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
  assert.deepEqual(LINES.filter((l) => /^\d+\. /.test(l)).map((l) => l.split(".")[0]), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "1", "2"]);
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
