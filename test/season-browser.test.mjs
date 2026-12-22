import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import http from "node:http";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SITE = process.env.SEASON_SITE || ROOT;
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const SKIP = (process.env.SKIP_ENGINES || "").split(",").filter(Boolean);
const TIMING = process.env.LCP_TIMING === "1";
const CHECK_MS = Number(process.env.CHECK_MS) || 1200000;
const S11_MS = 50;
const S11_LOADS = 11;
const POST = "/blog/jfk-lga-ewr-airport-transfer-guide-april-17";
const AIRPORT = "/locations/jfk-airport";
const EXCLUDED = ["/book", "/booking-confirmed", "/card-authorization", "/privacy-policy", "/terms-of-service", "/rates", "/no-such-page", "/portal", "/portal/paid", "/portal/ride"];
const EXCLUDED_FILES = ["book.html", "booking-confirmed.html", "card-authorization.html", "privacy-policy.html", "terms-of-service.html", "404.html", "rates.html"];
const DESK = [[1024, 640], [1024, 768], [1200, 600], [1280, 609], [1280, 650], [1280, 720], [1366, 657], [1366, 768], [1440, 790], [1440, 900], [1536, 730], [1920, 800], [1920, 950], [1920, 969], [1920, 1080], [2560, 1080], [2560, 1300], [2560, 1440]];
const PHONES = [[320, 568], [390, 844], [430, 932]];
const CARS = { "home-hero-phone-v3": [0.43, 0.578, 0.02, 0.985], "home-hero-v3": [0.553, 0.926, 0.01, 0.99] };
const SPACING = "*{line-height:1.5 !important;letter-spacing:.12em !important;word-spacing:.16em !important}p{margin-bottom:2em !important}";
const SEASON_FILE = /^\/assets\/season[a-z-]*\.[A-Za-z0-9_-]{6,}\.(js|css)$/;
const GREETINGS = ["Happy holidays.", "Merry Christmas.", "Happy New Year.", "Happy Lunar New Year.", "Happy Valentine's Day.", "Happy St. Patrick's Day.", "Ramadan Mubarak.", "Eid Mubarak.", "Happy Mother's Day.", "Happy Father's Day.", "Happy Fourth of July.", "Happy Labor Day.", "Happy Halloween.", "Happy Thanksgiving.", "Happy Lunar New Year and Valentine's Day."];
const GREETING_LOOKS = ["hs", "xm", "ny-e", "ny-d", "ln", "va", "ra", "ef", "ea", "jl", "hw", "tg"];
const LINKS = {
  c1: ["Flying home with children.", "You choose the seats when you book, and we fit them before the car leaves.", "Car service with car seats", "/car-service-with-car-seat-nyc"],
  c2: ["Winter flights.", "Winter weather can delay flights. We track your flight and move the pickup if it lands early or late.", "Meeting your driver at JFK, LaGuardia and Newark", "/blog/whatsapp-airport-pickup-coordination-nyc-april-24"],
  c3: ["Dinner for two.", "On an hourly booking, the same car and chauffeur stay with you for the whole booking.", "Chauffeur service by the hour", "/chauffeur-service-nyc"],
  c5: ["Prom season.", "Our prom guide covers what New York law says and how to confirm a licensed car.", "Planning prom transportation in NYC", "/blog/nyc-prom-limo-booking-guide-march-13"],
  c6: ["Summer in the Hamptons.", "Give us the house address and we'll come to the door.", "Hamptons car service", "/locations/hamptons"],
  c7: ["US Open.", "Book by the hour, and your car waits at a corner we agree on, away from the crowd.", "Chauffeur service in Queens", "/locations/queens"],
  c8: ["Fall weddings.", "Send the list of stops when you book. One hourly booking covers the whole list, and the car waits at each stop.", "Wedding car service in NYC", "/wedding-car-service-nyc"],
  c9: ["Going home for the holidays.", "A private car makes sense when there are bags, children or a dog to bring.", "Long distance car service from NYC", "/long-distance-car-service"],
  c10: ["Flying with children.", "You choose the seats when you book, and we fit them before the car leaves.", "Car service with car seats", "/car-service-with-car-seat-nyc"],
  c11: ["Holiday lights by car.", "See the lights by the hour. The same car and chauffeur stay with you for the whole booking.", "Chauffeur service by the hour", "/chauffeur-service-nyc"],
  c12: ["New Year's Eve.", "Book the night by the hour. Your chauffeur learns the order of your stops.", "Chauffeur service by the hour", "/chauffeur-service-nyc"],
};

const LOOK_IDS = { winter: "wi", spring: "sp", summer: "su", fall: "fa", "holiday-season": "hs", christmas: "xm", "lunar-new-year": "ln", "valentines-day": "va", ramadan: "ra", "eid-al-fitr": "ef", "eid-al-adha": "ea", "independence-day": "jl", halloween: "hw", thanksgiving: "tg" };
const GREETING_ONLY = ["st-patricks-day", "mothers-day", "fathers-day", "labor-day"];
const dayOf = (ymd) => Date.UTC(Math.floor(ymd / 10000), (Math.floor(ymd / 100) % 100) - 1, ymd % 100) / 864e5;
const ymdOf = (n) => Number(new Date(n * 864e5).toISOString().slice(0, 10).replace(/-/g, ""));
const after = (ymd, days = 1) => ymdOf(dayOf(ymd) + days);
const dow = (n) => new Date(n * 864e5).getUTCDay();
const nth = (y, m, w, k) => {
  if (k > 0) {
    const first = Date.UTC(y, m - 1, 1) / 864e5;
    return first + ((w - dow(first) + 7) % 7) + 7 * (k - 1);
  }
  const last = Date.UTC(y, m, 1) / 864e5 - 1;
  return last - ((dow(last) - w + 7) % 7);
};
const WALL = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const offset = (t) => {
  const p = Object.fromEntries(WALL.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
};
const ny = (ymd, hh = 12, mm = 0) => {
  const wall = Date.UTC(Math.floor(ymd / 10000), (Math.floor(ymd / 100) % 100) - 1, ymd % 100, hh, mm);
  return wall - offset(wall - offset(wall));
};

function calendar(file) {
  const cal = JSON.parse(readFileSync(file, "utf8"));
  const occ = new Map(cal.occasions.map((o) => [o.id, o]));
  const res = cal.resolution;
  const windows = cal.entries.filter((e) => e.start && occ.get(e.id).default !== false).map((e) => ({ id: e.id, s: dayOf(Number(e.start.replace(/-/g, ""))), t: dayOf(Number(e.end.replace(/-/g, ""))), occ: occ.get(e.id) }));
  const has = (o, l) => o.layers.includes(l);
  const rank = (a, b) => b.occ.priority - a.occ.priority || a.t - a.s - (b.t - b.s) || a.id.localeCompare(b.id);
  const link = (n, act) => {
    const y = Math.floor(ymdOf(n) / 10000), md = ymdOf(n) % 10000;
    const jan1 = Date.UTC(y, 0, 1) / 864e5, thx = nth(y, 11, 4, 4), draw = nth(y, 8, 1, -1) - 1;
    if (n <= jan1 + (7 - dow(jan1) || 7)) return "c1";
    if (md <= 131) return "c2";
    if (md >= 201 && md <= 214) return act.some((e) => ["ramadan", "eid-al-fitr", "eid-al-adha"].includes(e.id)) ? "c2" : "c3";
    if (md >= 215 && md <= 229) return "c2";
    if (md >= 401 && md <= 615) return "c5";
    if (md >= 616 && n < draw - 6) return "c6";
    if (n >= draw - 6 && n <= draw + 14) return "c7";
    if (n > draw + 14 && md <= 1031) return "c8";
    if (md >= 1101 && n <= thx - 5) return "c9";
    if (n >= thx - 4 && n <= thx + 3) return "c10";
    if (n >= thx + 4 && md <= 1225) return "c11";
    return md >= 1226 ? "c12" : null;
  };
  const expect = (ymd) => {
    const n = dayOf(ymd);
    const act = windows.filter((e) => e.s <= n && n <= e.t);
    const season = LOOK_IDS[act.find((e) => e.occ.type === "season").id];
    if (act.some((e) => has(e.occ, "quiet"))) return { ymd, look: "quiet", season, greeting: "", link: null };
    let decor = act.filter((e) => e.occ.type !== "season" && (has(e.occ, "look") || has(e.occ, "greeting")));
    for (const [parent, kids] of Object.entries(res.parents)) if (decor.some((e) => kids.includes(e.id))) decor = decor.filter((e) => e.id !== parent);
    for (const rule of res.suppressDuring) if (decor.some((e) => rule.when.includes(e.id))) decor = decor.filter((e) => !rule.hide.includes(e.id));
    decor.sort(rank);
    const top = decor.find((e) => has(e.occ, "look") && !GREETING_ONLY.includes(e.id));
    const look = !top ? season : top.id === "new-year" ? (ymd % 10000 === 1231 ? "ny-e" : "ny-d") : LOOK_IDS[top.id];
    const said = decor.filter((e) => e.occ.greeting);
    const ids = said.map((e) => e.id);
    const combo = res.combine.find((c) => c.ids.length === ids.length && c.ids.every((i) => ids.includes(i)));
    const greeting = (combo ? [combo.greeting] : said.slice(0, res.maxGreetings).map((e) => e.occ.greeting)).map((g) => `${g}.`).join(" ");
    const id = link(n, act);
    return { ymd, look, season, greeting, link: id && !OFF.has(id) ? id : null };
  };
  const first = (test, from, to) => {
    for (let n = dayOf(from); n <= dayOf(to); n++) if (test(expect(ymdOf(n)))) return ymdOf(n);
    return null;
  };
  const run = (look, from) => {
    const start = first((e) => e.look === look, from, 20361231);
    if (!start) return null;
    let end = start;
    while (expect(after(end)).look === look) end = after(end);
    return [start, end];
  };
  return { expect, first, run, greetingOf: (id) => `${occ.get(id).greeting}.` };
}

function pages(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", "scripts", "test", "assets", "fleet", "api", "portal", "dist"].includes(name) || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...pages(full));
    else if (name.endsWith(".html") && !EXCLUDED_FILES.includes(relative(SITE, full))) {
      const f = relative(SITE, full);
      out.push(f === "index.html" ? "/" : `/${f.replace(/\.html$/, "")}`);
    }
  }
  return out.sort();
}

const OFF = new Set(JSON.parse(readFileSync(join(ROOT, "scripts", "season", "content.json"), "utf8")).overrides.off);
const ref = calendar(join(ROOT, "scripts", "season", "calendar.json"));
const LUX_HREF = /<link rel="stylesheet" href="(\/assets\/lux\.[A-Za-z0-9_-]{6,}\.css)">/.exec(readFileSync(join(SITE, "index.html"), "utf8"))[1];
const { seasonAttributes } = await import(pathToFileURL(join(ROOT, "scripts", "pages-build.mjs")).href);
const switched = (env) => {
  const a = seasonAttributes(env);
  if (a.bad) throw new Error(`pages-build.mjs rejects ${JSON.stringify(env)}`);
  return a;
};
const SETTING = switched(Object.fromEntries(["SEASON_OFF", "SEASON_HIDE"].filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]])));
if (SETTING.remove) throw new Error("SEASON_OFF=1 takes the home tag out, so there is no layer to test");
const deployed = (html) => html.replace(/(<script defer src="\/assets\/season-home\.[A-Za-z0-9_-]{6,}\.js")/, `$1${SETTING.attrs}`);
const FIRST = new Map();
const firstDay = (look) => {
  if (!FIRST.has(look)) FIRST.set(look, ref.run(look, 20270101)[0]);
  return FIRST.get(look);
};
const greetingDay = (id) => ref.first((e) => e.greeting.includes(ref.greetingOf(id)), 20270101, 20271231);

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function serve() {
  if (process.env.SEASON_BASE) return { base: process.env.SEASON_BASE.replace(/\/+$/, ""), child: null };
  const port = await freePort();
  const child = spawn(process.execPath, [join(SITE, "scripts", "serve.mjs"), String(port)], { cwd: SITE, env: { PATH: process.env.PATH, HOME: process.env.HOME, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" }, stdio: ["ignore", "pipe", "pipe"] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/robots.txt`)).ok) return { base, child }; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error("dev server did not start");
}
function gzipFront(upstream) {
  const up = new URL(upstream);
  const server = http.createServer((req, res) => {
    const out = http.request({ host: up.hostname, port: up.port, path: req.url, method: req.method, headers: { ...req.headers, host: up.host, "accept-encoding": "identity" } }, (r) => {
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => {
        let body = Buffer.concat(chunks);
        const headers = { ...r.headers };
        if (body.length && /\bgzip\b/.test(req.headers["accept-encoding"] || "") && /^(text\/|application\/(json|manifest|xml|speculationrules))/.test(r.headers["content-type"] || "")) {
          body = gzipSync(body);
          headers["content-encoding"] = "gzip";
          headers.vary = "accept-encoding";
        }
        delete headers["transfer-encoding"];
        headers["content-length"] = String(body.length);
        res.writeHead(r.statusCode, headers);
        res.end(body);
      });
    });
    out.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(out);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

const within = (work, ms, what) => {
  let timer;
  return Promise.race([work, new Promise((_, no) => {
    timer = setTimeout(() => no(new Error(`${what} gave no answer within ${ms} ms`)), ms);
  })]).finally(() => clearTimeout(timer));
};
const RUN = { engine: "", browser: null, launch: null, open: new Set(), extra: new Set() };
async function recover(stopped) {
  for (const c of [...RUN.open]) await within(c.close(), 15000, "closing a context").catch(() => {});
  RUN.open.clear();
  for (const b of [...RUN.extra]) await within(b.close(), 15000, "closing a second browser").catch(() => {});
  RUN.extra.clear();
  if (RUN.launch && (stopped || !RUN.browser.isConnected())) {
    console.error(`  ..   ${RUN.engine}: ${stopped ? "the case ran past its time limit" : "the browser closed"}, so it is launched again and the next case starts clean`);
    await within(RUN.browser.close(), 15000, "closing the browser").catch(() => {});
    await RUN.launch();
  }
}

let failures = 0;
const COUNT = { ok: 0, partial: 0, na: 0 };
async function check(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  let stopped = false;
  const work = Promise.resolve().then(fn);
  try {
    const skipped = await within(work, CHECK_MS, "the case").catch(async (err) => {
      if (!/^the case gave no answer/.test(err.message)) throw err;
      stopped = true;
      await within(RUN.browser.close(), 15000, "closing the browser").catch(() => {});
      await within(work, 60000, "the stopped case").catch(() => {});
      throw err;
    });
    if (typeof skipped === "string") COUNT.na++, console.log(`  n/a  ${name}\n       ${skipped}`);
    else if (skipped && skipped.partial) COUNT.partial++, console.log(`  part ${name}\n       ${skipped.partial}`);
    else COUNT.ok++, console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    const list = Array.isArray(err.actual) ? err.actual : null;
    const kinds = new Map();
    for (const entry of list || []) {
      const kind = String(entry).replace(/"[^"]*"/g, '"..."').replace(/-?\d+(\.\d+)?/g, "#");
      kinds.set(kind, (kinds.get(kind) || 0) + 1);
    }
    const head = list ? [`${list.length} entries of ${kinds.size} kinds:`, ...[...kinds].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([kind, n]) => `  ${n} x ${kind}`), "the first entries:"] : [];
    console.error(`  FAIL ${name}\n       ${[...head, ...String(err.message).split("\n").slice(0, 12)].join("\n       ")}`);
  } finally {
    await recover(stopped);
  }
}

const KEEP = () => {
  window.__real = { performance: window.performance, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout, setInterval: window.setInterval, clearInterval: window.clearInterval, requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame, requestIdleCallback: window.requestIdleCallback, cancelIdleCallback: window.cancelIdleCallback };
  window.__stamp = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
};
const REAL = () => {
  for (const [k, v] of Object.entries(window.__real || {})) if (v && window[k] !== v) window[k] = v;
  if (window.__stamp) Object.defineProperty(Event.prototype, "timeStamp", window.__stamp);
};
const SETTLE = () => {
  for (const a of document.getAnimations()) if (a.playState === "running" && Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
};
const PROBE = () => {
  window.__shows = [];
  addEventListener("pageshow", (e) => window.__shows.push(e.persisted));
};
const CLS_PROBE = () => {
  window.__cls = 0;
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
};
const LCP_PROBE = () => {
  window.__lcp = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const el = e.element;
      const host = el && el.getRootNode && el.getRootNode().host;
      window.__lcp.push({ t: e.startTime, el: el ? `${el.nodeName.toLowerCase()}.${String(el.className || "").split(" ")[0]}` : "removed node", layer: !!(el && el.closest && (el.closest("[data-season-note], [data-season-strip]") || (host && host.matches("[data-season-strip]")))), photo: !!(el && el.closest && el.closest("figure.hero__photo, figure.banner__photo")) });
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
};
const MAIN_PROBE = () => {
  window.__loaf = [];
  window.__calls = [];
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__loaf.push({ d: Math.round(e.duration), s: e.scripts.map((x) => x.sourceURL || "") });
  }).observe({ type: "long-animation-frame", buffered: true });
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = function (...a) {
    window.__calls.push(["raf", performance.now()]);
    return raf.apply(this, a);
  };
  const every = window.setInterval;
  window.setInterval = function (...a) {
    window.__calls.push(["interval", performance.now()]);
    return every.apply(this, a);
  };
};

const STATE = () => {
  const text = (e) => (e ? e.textContent.replace(/\s+/g, " ").trim() : "");
  const hero = document.querySelector("main > section.hero");
  const holder = document.querySelector("[data-season-strip]");
  const root = holder && holder.shadowRoot;
  const strip = (root && [...root.children].find((e) => e.matches("div.section"))) || null;
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
  const s = window.nlrSeason;
  return {
    season: document.documentElement.getAttribute("data-season"),
    shows: window.__shows || [],
    ymd: s ? Number(s.ymd) : null,
    off: s ? String(s.off || "") : null,
    done: s ? s.done : null,
    notes: document.querySelectorAll("[data-season-note]").length,
    holder: holder ? { afterHero: !!hero && hero.nextElementSibling === holder, snip: holder.hasAttribute("data-nosnippet"), light: holder.childNodes.length, open: !!root, height: holder.getBoundingClientRect().height } : null,
    strip: strip ? { text: text(strip), seen: shown(strip) ? strip.innerText.replace(/\s+/g, " ").trim() : "", links: [...strip.querySelectorAll("a")].map((a) => [a.getAttribute("href"), text(a), a.classList.contains("lnk")]), afterHero: !!hero && hero.nextElementSibling === holder, snip: strip.hasAttribute("data-nosnippet") && holder.hasAttribute("data-nosnippet"), shown: shown(strip), top: strip.getBoundingClientRect().top, styled: getComputedStyle(strip).display === "grid" && parseFloat(getComputedStyle(strip).paddingTop) > 0, sheets: [...root.querySelectorAll("link")].map((l) => [l.rel, l.getAttribute("href"), !!l.sheet]) } : null,
    vh: innerHeight,
    spot: (() => {
      let n = hero && hero.nextElementSibling;
      while (n && n.matches("[data-season-strip]")) n = n.nextElementSibling;
      return n ? n.getBoundingClientRect().top : null;
    })(),
  };
};
const BOXES = (cars) => {
  const out = {};
  const put = (key, e) => {
    if (!e || !e.getClientRects().length) return;
    const q = e.getBoundingClientRect();
    out[key] = [q.left, q.top, q.width, q.height];
  };
  [...document.querySelectorAll('a[href="/book"], .actionbar a, #bk-view')].forEach((e, i) => e.getBoundingClientRect().top < innerHeight && put(`call to action ${i} ${e.textContent.trim().slice(0, 20)}`, e));
  for (const sel of ["main > section.hero > h1", ".hero__gold", ".hero__rate", ".hero__exp", ".hero__tags--svc", ".hero__promise", "#bk-search", ".hero__photo", ".banner__photo", "main > section.banner h1", ".banner__book"]) put(sel, document.querySelector(sel));
  const img = document.querySelector(".hero__photo picture img");
  if (img && img.naturalWidth) {
    const slug = /\/fleet\/([a-z0-9-]+?)-\d+\.(?:avif|webp)$/.exec(img.currentSrc);
    if (slug && cars[slug[1]]) {
      const ib = img.getBoundingClientRect(), cs = getComputedStyle(img);
      const s = Math.max(ib.width / img.naturalWidth, ib.height / img.naturalHeight), rw = img.naturalWidth * s, rh = img.naturalHeight * s;
      const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
      const [px, py] = cs.objectPosition.split(" ");
      const [ct, cb, cl, cr] = cars[slug[1]];
      const ox = ib.left + at(px, ib.width - rw), oy = ib.top + at(py, ib.height - rh);
      out["the car"] = [ox + cl * rw, oy + ct * rh, (cr - cl) * rw, (cb - ct) * rh];
    }
  }
  return { boxes: out, flat: document.documentElement.scrollWidth <= document.documentElement.clientWidth };
};
const HITS = () => [...document.querySelectorAll('a[href="/book"], .actionbar a, #bk-view')].filter((e) => {
  if (!e.getClientRects().length) return false;
  const q = e.getBoundingClientRect();
  return q.width > 1 && q.height > 1 && q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth;
}).map((e) => {
  const q = e.getBoundingClientRect();
  const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
  return [e.textContent.trim().slice(0, 20), !!t && (t === e || e.contains(t)), t ? t.className && String(t.className).slice(0, 30) : null];
});
const TAPS = (dy) => {
  const root = document.querySelector("[data-season-strip]")?.shadowRoot;
  return root ? [...root.querySelectorAll("a.lnk")].filter((e) => e.getClientRects().length).map((e) => {
    e.scrollIntoView({ block: "center", behavior: "instant" });
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2;
    return [e.getAttribute("href"), [-1, 1].every((k) => {
      const t = root.elementFromPoint(x, r.top + r.height / 2 + k * dy);
      return !!t && (t === e || e.contains(t));
    })];
  }) : [];
};
const TEXT_RECTS = () => {
  const out = [];
  const range = document.createRange();
  const root = document.querySelector("[data-season-strip]")?.shadowRoot;
  const strip = root && [...root.children].find((e) => e.matches("div.section"));
  if (!strip) return out;
  const w = document.createTreeWalker(strip, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode;
    if (!n.textContent.trim() || n.parentElement.closest("svg, .sr-only")) continue;
    range.selectNodeContents(n);
    const style = getComputedStyle(n.parentElement);
    for (const q of range.getClientRects()) if (q.width > 2 && q.height > 2) out.push({ text: n.textContent.trim().slice(0, 30), x: q.left, y: q.top, w: q.width, h: q.height, color: style.color, size: parseFloat(style.fontSize), weight: parseInt(style.fontWeight, 10) });
  }
  return out;
};
const SHADOW_STYLE = (css) => {
  const root = document.querySelector("[data-season-strip]")?.shadowRoot;
  if (!root) return false;
  const s = document.createElement("style");
  s.setAttribute("data-test", "");
  s.textContent = css;
  root.append(s);
  return true;
};
const SHADOW_UNSTYLE = () => document.querySelector("[data-season-strip]")?.shadowRoot?.querySelectorAll("style[data-test]").forEach((s) => s.remove());
const PIXELS = async ([src, dark]) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const cv = document.createElement("canvas");
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const ls = [];
  let lit = 0;
  for (let i = 0; i < d.length; i += 4) {
    ls.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]));
    if (Math.max(d[i], d[i + 1], d[i + 2]) > 8) lit++;
  }
  ls.sort((a, b) => a - b);
  const mean = ls.reduce((a, b) => a + b, 0) / ls.length;
  return { pick: dark ? ls[Math.floor(ls.length * 0.01)] : ls[Math.min(ls.length - 1, Math.floor(ls.length * 0.99))], lit, mean };
};

const lumOf = (color) => {
  const n = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => (color.startsWith("color(") ? v * 255 : v));
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(n[0]) + 0.7152 * lin(n[1]) + 0.0722 * lin(n[2]);
};
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const frames = (page) => within(page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))), 10000, "two animation frames");
const settle = (page) => within(page.evaluate(SETTLE), 10000, "settling the page's own animations");
const fontsReady = (page) => within(page.evaluate(() => document.fonts.ready.then(() => true)), 15000, "document.fonts.ready");
const why = (page) => {
  const errs = (page.errors || []).splice(0);
  return `${errs.length ? `, page errors ${errs.join(" | ").slice(0, 300)}` : ""}, season files ${(page.files || []).join(" ") || "none"}`;
};
const greetingsIn = (text) => GREETINGS.filter((g) => text.includes(g));

const { child, base } = await serve();
process.on("exit", () => child && child.kill());
console.log(`  ..   the home tag carries ${SETTING.attrs ? SETTING.attrs.trim() : "no setting"}`);
const ALL = pages(SITE);

async function context(browser, { width = 1440, height, motion = "reduce", tz = "America/New_York", stub = false, mobile, extra = {}, init = [], clock = ["fixed", ny(20261216)] } = {}) {
  const phone = mobile ?? width < 600;
  const ctx = await browser.newContext({ viewport: { width, height: height || (width < 600 ? 844 : 900) }, deviceScaleFactor: 1, reducedMotion: motion, timezoneId: tz, locale: "en-US", ...(phone ? { isMobile: true, hasTouch: true } : {}), ...extra });
  ctx.stubbed = stub;
  ctx.js = extra.javaScriptEnabled !== false;
  ctx.files = [];
  ctx.on("page", (p) => {
    p.errors = [];
    p.on("pageerror", (e) => p.errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && p.errors.push(m.text()));
  });
  ctx.on("request", (r) => {
    const p = new URL(r.url()).pathname;
    if (!SEASON_FILE.test(p)) return;
    ctx.files.push(p);
    try {
      const pg = r.frame().page();
      (pg.files = pg.files || []).push(p);
    } catch {}
  });
  RUN.open.add(ctx);
  ctx.on("close", () => RUN.open.delete(ctx));
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
  if (stub) await ctx.route((u) => SEASON_FILE.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
  if (SETTING.attrs) await ctx.route((u) => u.href.startsWith(base) && u.pathname === "/", async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: deployed(await res.text()) });
  });
  await ctx.addInitScript(KEEP);
  if (clock) {
    await (clock[0] === "system" ? ctx.clock.setSystemTime(clock[1]) : ctx.clock.setFixedTime(clock[1]));
    await ctx.addInitScript(REAL);
  }
  for (const [fn, arg] of init) await ctx.addInitScript(fn, arg);
  await ctx.addInitScript(PROBE);
  return ctx;
}
async function ready(page) {
  const ctx = page.context();
  if (!ctx.js) return page.waitForTimeout(300);
  if (!ctx.stubbed) await page.waitForFunction(() => !document.querySelector('script[src^="/assets/season-home."]') || !!window.nlrSeason, null, { timeout: 5000 }).catch(() => {});
  await frames(page).catch(() => {});
  if (!ctx.stubbed) await page.waitForFunction(() => {
    const s = window.nlrSeason;
    return !s || !s.strip || s.done === 1 || s.strip.getBoundingClientRect().top < innerHeight;
  }, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => {
    const root = document.querySelector("[data-season-strip]")?.shadowRoot;
    return !root || [...root.querySelectorAll("link[rel=stylesheet]")].every((l) => l.sheet);
  }, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(100);
}
async function go(page, path, at, { referer, until = "load", url } = {}) {
  page.files = [];
  if (at !== undefined) await page.clock.setFixedTime(at);
  await page.goto(url || `${base}${path}`, { waitUntil: until, ...(referer ? { referer: `${base}${referer}` } : {}) });
  if (until === "load") await ready(page);
  return page;
}
async function open(ctx, path, at, options) {
  return go(await ctx.newPage(), path, at, options);
}
const state = (page) => within(page.evaluate(STATE), 15000, "the state probe");
const retag = (ctx, path, env) => {
  const { remove, attrs } = switched(env);
  return ctx.route((u) => u.href.startsWith(base) && u.pathname === path, async (r) => {
    const res = await r.fetch();
    const html = await res.text();
    await r.fulfill({ response: res, body: remove ? html.replace(/\n<script defer src="\/assets\/season-home\.[A-Za-z0-9_-]{6,}\.js"><\/script>/g, "").replace(/\n<div data-season-strip data-nosnippet><\/div>/g, "") : html.replace(/(<script defer src="\/assets\/season-home\.[A-Za-z0-9_-]{6,}\.js")/, `$1${attrs}`) });
  });
};
async function contrast(page, helper) {
  const rects = await page.evaluate(TEXT_RECTS);
  const vh = await page.evaluate(() => innerHeight);
  await page.evaluate(SHADOW_STYLE, "* { color: #0000 !important; -webkit-text-fill-color: #0000 !important; text-decoration-color: #0000 !important }");
  await frames(page);
  const low = [];
  for (const q of rects) {
    if (q.y < 0 || q.y + q.h > vh) continue;
    const png = await page.screenshot({ clip: { x: Math.max(0, q.x), y: q.y, width: q.w, height: q.h }, type: "png" });
    const text = lumOf(q.color);
    const bg = await helper.evaluate(PIXELS, [`data:image/png;base64,${png.toString("base64")}`, text < 0.18]);
    const need = q.size >= 24 || (q.size >= 18.5 && q.weight >= 700) ? 3 : 4.5;
    const r = ratio(text, bg.pick);
    if (r < need) low.push(`"${q.text}" ${r.toFixed(2)}:1, needs ${need}:1`);
  }
  await page.evaluate(SHADOW_UNSTYLE);
  await frames(page);
  return { rects: rects.length, low };
}

const S1_DAYS = (() => {
  const days = new Set();
  for (const look of ["wi", "sp", "su", "fa", "hs", "xm", "ny-e", "ny-d", "ln", "va", "ra", "ef", "ea", "jl", "hw", "tg"]) {
    const [a, b] = ref.run(look, 20270101);
    days.add(a).add(b).add(after(b));
  }
  for (let d = 20270101; ; ) {
    const q = ref.first((e) => e.look === "quiet", after(d), 20271231);
    if (!q) break;
    days.add(q).add(after(q));
    d = q;
  }
  for (const id of GREETING_ONLY) days.add(greetingDay(id)).add(after(greetingDay(id)));
  return [...days].sort((a, b) => a - b);
})();

function homeMismatch(st, e) {
  const bad = [];
  const strip = st.strip ? st.strip.seen : "";
  const tall = st.spot !== null && st.spot < st.vh;
  if (st.season !== e.look) bad.push(`data-season ${st.season}, expected ${e.look}`);
  if (!st.holder || !st.holder.afterHero || !st.holder.snip || st.holder.light) bad.push(`the strip holder is not the empty data-nosnippet element right after the hero: ${JSON.stringify(st.holder)}`);
  if (tall) {
    if (st.strip) bad.push(`the spot after the hero is in view, so the holder stays empty, got ${JSON.stringify(st.strip)}`);
  } else if (e.greeting && !strip.includes(e.greeting)) bad.push(`strip "${strip}" lacks "${e.greeting}"`);
  const said = greetingsIn(strip).filter((g) => !e.greeting.includes(g));
  if (said.length) bad.push(`${e.greeting ? "other greetings" : "greetings on a day without one"} shown: ${said.join(" ")}`);
  const links = st.strip ? st.strip.links : [];
  if (st.notes) bad.push(`${st.notes} notices on the page`);
  if (e.link && !tall) {
    const [lead, line, label, href] = LINKS[e.link];
    if (JSON.stringify(links) !== JSON.stringify([[href, label, true]])) bad.push(`links ${JSON.stringify(links)}, expected ${e.link} ${href} "${label}"`);
    if (!strip.includes(`${lead} ${line}`)) bad.push(`the strip lacks the ${e.link} line "${lead} ${line}"`);
  } else if (links.length) bad.push(`links ${JSON.stringify(links)} ${tall ? "in a window that shows the spot after the hero" : "on a day without a link line"}`);
  if (st.strip && !e.greeting && !e.link) bad.push(`a strip on a day with no greeting or link line: ${JSON.stringify(st.strip)}`);
  if (st.strip && !st.strip.snip) bad.push("the strip or its holder has no data-nosnippet");
  if (st.strip && st.strip.shown && !st.strip.styled) bad.push(`the strip shows without the lux styles: ${JSON.stringify(st.strip.sheets)}`);
  if (e.look === "quiet" && st.strip) bad.push("a quiet day shows a strip");
  return bad;
}

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  if (SKIP.includes(engine)) continue;
  let browser, helper;
  RUN.engine = engine;
  RUN.launch = async () => {
    browser = engine === "chromium" ? await type.launch({ channel: "chrome" }) : await type.launch();
    helper = await browser.newPage();
    RUN.browser = browser;
  };
  await RUN.launch();

  for (const [width, height] of [[1440, 900], [390, 844], [2560, 1300], [2560, 1600]]) {
    const tall = height >= 1600;
    await check(`S1 ${engine} ${width}x${height}: on the first, last and next day of every look, the greeting-only days and the quiet days, / shows the look and ${tall ? "no strip at all, so no greeting or link line, since the strip holder after the hero is in view at load and stays empty" : "the greeting and the link line in the strip"} that the calendar and section 5.3 give, and quiet days show nothing seasonal`, async () => {
      const ctx = await context(browser, { width, height });
      const page = await ctx.newPage();
      const bad = [];
      let inView = 0;
      for (const ymd of S1_DAYS) {
        await go(page, "/", ny(ymd));
        const st = await state(page);
        if (st.spot !== null && st.spot < st.vh) inView++;
        const miss = homeMismatch(st, ref.expect(ymd));
        if (miss.length) bad.push(`${ymd}: ${miss.join("; ")}${why(page)}`);
        if (page.errors.length) bad.push(`${ymd}: page errors ${page.errors.splice(0).join(" | ")}`);
      }
      await ctx.close();
      if (tall && inView !== S1_DAYS.length) bad.push(`the spot after the hero was in view on ${inView} of ${S1_DAYS.length} days at ${width}x${height}, so the tall window branch is not what ran`);
      if (width === 2560 && !tall && inView) bad.push(`the spot after the hero was in view on ${inView} of ${S1_DAYS.length} days at ${width}x${height}, so the normal branch is not what ran`);
      assert.deepEqual(bad, []);
    });
  }

  await check(`S2 ${engine}: at 04:30 UTC on December 25, 2026, visitors in London, Dubai and Los Angeles all get New York's Christmas Eve, with the Christmas look, greeting and link line on /`, async () => {
    const bad = [];
    for (const tz of ["Europe/London", "Asia/Dubai", "America/Los_Angeles"]) {
      for (const width of [1440, 390]) {
        const ctx = await context(browser, { width, tz });
        const page = await open(ctx, "/", Date.UTC(2026, 11, 25, 4, 30));
        const st = await state(page);
        const local = await page.evaluate(() => new Date().getDate());
        const miss = homeMismatch(st, ref.expect(20261224));
        if (st.ymd !== 20261224) miss.push(`nlrSeason.ymd ${st.ymd}`);
        if (local !== (tz === "America/Los_Angeles" ? 24 : 25)) miss.push(`the browser clock reads day ${local}, so the time zone did not apply`);
        if (miss.length) bad.push(`${tz} ${width}: ${miss.join("; ")}`);
        await ctx.close();
      }
    }
    assert.deepEqual(bad, []);
  });

  if (engine === "chromium") {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await check(`S8 chromium ${width}x${height}: CLS is exactly 0 after load, fonts and 4,000 ms on / on a holiday season day with a link line and on New Year's Eve, and scrolling the filled strip into view moves nothing`, async () => {
        const bad = [];
        for (const ymd of [20261223, 20261231]) {
          const ctx = await context(browser, { width, height, motion: "no-preference", init: [[CLS_PROBE]] });
          const page = await open(ctx, "/", ny(ymd, 15));
          await fontsReady(page);
          await page.waitForTimeout(4000);
          const cls = await page.evaluate(() => window.__cls);
          const st = await state(page);
          if (st.ymd !== ymd || st.season !== ref.expect(ymd).look) bad.push(`/ ${ymd}: nlrSeason.ymd ${st.ymd}, data-season ${st.season}, so the day did not apply`);
          if (!st.strip || !st.strip.styled) bad.push(`/ ${ymd}: no styled strip in the holder, ${JSON.stringify(st.strip)}`);
          if (cls !== 0) bad.push(`/ ${ymd}: CLS ${cls}`);
          await page.evaluate(() => scrollTo({ top: document.querySelector("[data-season-strip]").getBoundingClientRect().top + scrollY - 200, behavior: "instant" }));
          await page.waitForTimeout(1500);
          const scrolled = await page.evaluate(() => window.__cls);
          if (scrolled !== 0) bad.push(`/ ${ymd}: CLS ${scrolled} with the strip scrolled into view`);
          await ctx.close();
        }
        assert.deepEqual(bad, []);
      });
    }
  }

  await check(`S9 ${engine}: at the 18 desktop sizes and three phone sizes, the calls to action in the first screen, the hero lines, the car and the photo keep their boxes within 0.5 px of a run with the season files stubbed, at load and at 4,000 ms, with no sideways scroll, on /`, async () => {
    const bad = [];
    const compare = (a, b, label) => {
      for (const [k, q] of Object.entries(a.boxes)) {
        const p = b.boxes[k];
        if (!p) bad.push(`${label}: ${k} is gone`);
        else if (q.some((v, i) => Math.abs(v - p[i]) > 0.5)) bad.push(`${label}: ${k} moved from ${q.map((v) => Math.round(v * 2) / 2).join(",")} to ${p.map((v) => Math.round(v * 2) / 2).join(",")}`);
      }
      if (!b.flat) bad.push(`${label}: the page scrolls sideways`);
    };
    const days = [[firstDay("ny-e"), 15], [firstDay("ra"), 15], [greetingDay("st-patricks-day"), 15], [20261223, 15]];
    for (const [width, height] of [...DESK, ...PHONES]) {
      for (const path of ["/"]) {
        const label = `${path} ${width}x${height}`;
        const sctx = await context(browser, { width, height, motion: "no-preference", stub: true });
        const sp = await open(sctx, path, ny(...days[0]));
        await settle(sp);
        const stubLoad = await sp.evaluate(BOXES, CARS);
        await sp.waitForTimeout(4000);
        const stubLate = await sp.evaluate(BOXES, CARS);
        await sctx.close();
        const ctx = await context(browser, { width, height, motion: "no-preference" });
        for (const [i, [ymd, hh]] of days.entries()) {
          const page = await open(ctx, path, ny(ymd, hh));
          await settle(page);
          const st = await state(page);
          if (st.ymd !== ymd || st.season !== ref.expect(ymd).look) bad.push(`${label} ${ymd}: the layer did not apply (nlrSeason.ymd ${st.ymd}, data-season ${st.season})`);
          compare(stubLoad, await page.evaluate(BOXES, CARS), `${label} ${ymd} at load`);
          if (i === 0) {
            await page.waitForTimeout(4000);
            compare(stubLate, await page.evaluate(BOXES, CARS), `${label} ${ymd} at 4,000 ms`);
          }
          await page.close();
        }
        await ctx.close();
      }
    }
    assert.deepEqual(bad, []);
  });

  await check(`S10 ${engine}: on the Christmas Eve, New Year's Eve, Ramadan and Fourth of July theme days, the last LCP element on / at 390 and 1440 is in the hero photo and outside every seasonal element, with the layer shown to be on`, async () => {
    const lcpTypes = await within(helper.evaluate(() => (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes) || []), 10000, "the LCP support probe");
    if (!lcpTypes.includes("largest-contentful-paint")) return `not exercised: this ${engine} build reports no largest-contentful-paint entries, only ${lcpTypes.join(", ") || "none"}`;
    const bad = [];
    for (const ymd of [20261224, 20261231, 20270220, 20270704]) {
      for (const path of ["/"]) {
        for (const width of [390, 1440]) {
          const ctx = await context(browser, { width, motion: "no-preference", init: [[LCP_PROBE]] });
          const page = await open(ctx, path, ny(ymd, 15));
          await page.waitForTimeout(1200);
          const [lcp, st] = [await page.evaluate(() => window.__lcp), await state(page)];
          const last = lcp[lcp.length - 1];
          if (st.ymd !== ymd || st.season !== ref.expect(ymd).look) bad.push(`${path} ${width} ${ymd}: nlrSeason.ymd ${st.ymd}, data-season ${st.season}`);
          if (!last || last.layer || !last.photo) bad.push(`${path} ${width} ${ymd}: LCP ${last ? last.el : "none"}${last && last.layer ? " inside the layer" : ""}`);
          await ctx.close();
        }
      }
    }
    assert.deepEqual(bad, []);
  });

  if (engine === "chromium") {
    if (TIMING) {
      await check(`S10 chromium LCP_TIMING=1: on New Year's Eve, with the lcp-budget throttle and gzip, the median of three LCP runs on / at 390 and 1440 with the layer on stays within three runs with the season files stubbed in the same session times 1.1 plus 50 ms, and the LCP element stays the same`, async () => {
        const fixture = JSON.parse(readFileSync(join(SITE, "test", "fixtures", "lcp-baseline.json"), "utf8"));
        assert.equal(fixture.encoding, "gzip");
        const front = await gzipFront(base);
        const shell = await chromium.launch();
        RUN.extra.add(shell);
        const bad = [];
        for (const path of ["/"]) {
          for (const width of [390, 1440]) {
            const runs = { on: [], off: [] }, els = { on: new Set(), off: new Set() };
            for (let i = 0; i < 6; i++) {
              const on = i % 2 === 1;
              const ctx = await shell.newContext(width === 390 ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
              const files = [];
              ctx.on("request", (r) => SEASON_FILE.test(new URL(r.url()).pathname) && files.push(new URL(r.url()).pathname));
              await ctx.route((u) => !u.href.startsWith(front.base), (r) => r.fulfill({ status: 204, body: "" }));
              if (!on) await ctx.route((u) => SEASON_FILE.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: r.request().url().endsWith(".css") ? "text/css" : "text/javascript", body: "" }));
              if (SETTING.attrs) await ctx.route((u) => u.href.startsWith(front.base) && u.pathname === "/", async (r) => {
                const res = await r.fetch();
                await r.fulfill({ response: res, body: deployed(await res.text()) });
              });
              await ctx.addInitScript(KEEP);
              await ctx.clock.setFixedTime(ny(20261231, 15));
              await ctx.addInitScript(REAL);
              await ctx.addInitScript(LCP_PROBE);
              const page = await ctx.newPage();
              const cdp = await ctx.newCDPSession(page);
              await cdp.send("Network.enable");
              await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
              await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
              await page.goto(`${front.base}${path}`, { waitUntil: "load", timeout: 90000 });
              await page.waitForTimeout(2500);
              const [lcp, season] = await page.evaluate(() => [window.__lcp, document.documentElement.getAttribute("data-season")]);
              const last = lcp[lcp.length - 1];
              if (on && path === "/" && season !== "ny-e") bad.push(`${path} ${width}: data-season ${season} with the layer on`);
              if (on && !files.some((f) => /^\/assets\/season-home\.[A-Za-z0-9_-]{6,}\.js$/.test(f))) bad.push(`${path} ${width}: the layered run requested no home script`);
              runs[on ? "on" : "off"].push(last ? Math.round(last.t) : Infinity);
              els[on ? "on" : "off"].add(last ? last.el : "none");
              await ctx.close();
            }
            const limit = Math.round(median(runs.off) * 1.1 + 50);
            const fixed = Math.round(fixture.median[path][width] * 1.1 + 50);
            console.log(`  ..   ${path} at ${width}px: LCP ${runs.on.join(", ")} ms with the layer, median ${median(runs.on)} ms, against ${runs.off.join(", ")} ms stubbed, median ${median(runs.off)} ms, limit ${limit} ms (lcp-baseline.json alone would allow ${fixed} ms)`);
            if (median(runs.on) > limit) bad.push(`${path} ${width}: median ${median(runs.on)} ms over ${limit} ms`);
            if ([...els.on].sort().join() !== [...els.off].sort().join()) bad.push(`${path} ${width}: the LCP element is ${[...els.on].join(" or ")} with the layer and ${[...els.off].join(" or ")} stubbed`);
          }
        }
        RUN.extra.delete(shell);
        await shell.close();
        front.server.close();
        assert.deepEqual(bad, []);
      });
    }

    const mainThread = async (cases, limit) => {
      const bad = [];
      for (const [width, ymd, look] of cases) {
        const at = `${width} ${ymd}`;
        const cost = { on: [], off: [] }, calls = { on: [], off: [] };
        for (let i = 0; i < 2 * S11_LOADS; i++) {
          const on = i % 2 === 1;
          const ctx = await context(browser, { width, motion: "no-preference", stub: !on, clock: false, init: [[MAIN_PROBE]] });
          const page = await ctx.newPage();
          const cdp = await ctx.newCDPSession(page);
          await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
          await cdp.send("Performance.enable");
          await page.goto(`${base}/?season-date=${ymd}`, { waitUntil: "load", timeout: 60000 });
          await page.waitForFunction(() => performance.now() > 6000, null, { timeout: 30000, polling: 250 });
          const { metrics } = await cdp.send("Performance.getMetrics");
          const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
          cost[on ? "on" : "off"].push((m.ScriptDuration + m.RecalcStyleDuration + m.LayoutDuration) * 1000);
          const probe = await page.evaluate(() => ({ loaf: window.__loaf, calls: window.__calls.filter(([, t]) => t >= 4000 && t <= 6000).map(([k]) => k).sort().join(" "), season: document.documentElement.getAttribute("data-season"), done: window.nlrSeason ? window.nlrSeason.done : null, styled: (() => { const root = document.querySelector("[data-season-strip]")?.shadowRoot, s = root && root.querySelector("div.section"); return !!s && getComputedStyle(s).display === "grid"; })() }));
          calls[on ? "on" : "off"].push(probe.calls);
          const named = probe.loaf.filter((f) => f.s.some((u) => u.includes("/assets/season")));
          if (named.length) bad.push(`${at}: ${named.length} long animation frames name a season script, the longest ${Math.max(...named.map((f) => f.d))} ms`);
          if (on && probe.season !== look) bad.push(`${at}: data-season ${probe.season} under 4x CPU`);
          if (on && (probe.done !== 1 || !probe.styled)) bad.push(`${at}: the strip was not filled and styled under 4x CPU, so the run did not time it (done ${probe.done}, styled ${probe.styled})`);
          await ctx.close();
        }
        const added = median(cost.on) - median(cost.off);
        console.log(`  ..   ${width}px on ${ymd}: script, style and layout median ${Math.round(median(cost.on))} ms with the layer, ${Math.round(median(cost.off))} ms stubbed, ${Math.round(added)} ms added against a limit of ${limit} ms`);
        if (added > limit) bad.push(`${at}: the layer adds ${Math.round(added)} ms of script, style and layout time, over ${limit} ms`);
        if (new Set([...calls.on, ...calls.off]).size > 1) bad.push(`${at}: frame and interval calls differ: ${JSON.stringify(calls)}`);
      }
      return bad;
    };

    await check(`S11 chromium: at 4x CPU with the home tag as published, on the New Year's Eve preview at 1440 and 390, and on a day with only a link line at 1440, the strip fills its holder, no long animation frame names a season script, the median script, style and layout time of ${S11_LOADS} loads of / is at most ${S11_MS} ms over ${S11_LOADS} stubbed loads, and requestAnimationFrame and setInterval calls between 4,000 and 6,000 ms equal the stubbed runs`, async () => {
      assert.deepEqual(await mainThread([[1440, 20261231, "ny-e"], [390, 20261231, "ny-e"], [1440, 20270502, "sp"]], S11_MS), []);
    });
  }

  await check(`S12 ${engine}: the strip keeps its greeting in forced colors, from load and when forced colors come on mid-visit, at 1440x900 and 2560x1300, print hides the strip and its holder, ${engine === "chromium" ? "auto dark changes nothing, " : ""}dark mode changes nothing, no JavaScript leaves the holder empty and boxless, and the strip survives 1.4.12 spacing at 320x568`, async () => {
    const bad = [];
    const atGreet = ny(20261224, 15);
    const greet = ref.expect(20261224).greeting;
    {
      const ctx = await context(browser, { width: 1440, extra: { forcedColors: "active" } });
      const st = await state(await open(ctx, "/", atGreet));
      if (st.season !== "xm") bad.push(`forced colors: data-season ${st.season}`);
      if (!st.strip || !st.strip.seen.includes(greet)) bad.push(`forced colors: the strip lacks "${greet}", ${JSON.stringify(st.strip)}`);
      await ctx.close();
    }
    for (const [width, height] of [[1440, 900], [2560, 1300]]) {
      const label = `forced colors mid-visit at ${width}x${height}`;
      const ctx = await context(browser, { width, height });
      const page = await open(ctx, "/", atGreet);
      const pre = await state(page);
      if (!(pre.strip && pre.strip.seen.includes(greet))) bad.push(`${label}: before the change the strip does not show the greeting, ${JSON.stringify(pre.strip)}`);
      await page.emulateMedia({ forcedColors: "active" });
      await frames(page);
      const st = await state(page);
      if (!st.strip || !st.strip.seen.includes(greet)) bad.push(`${label}: "${greet}" is no longer visible, strip ${JSON.stringify(st.strip)}`);
      await ctx.close();
    }
    for (const path of ["/"]) {
      for (const width of [1440, 320]) {
        const ctx = await context(browser, { width, height: width < 600 ? 568 : 900 });
        const page = await open(ctx, path, ny(20261224, 15));
        const before = await page.evaluate(() => !!document.querySelector("[data-season-strip]")?.shadowRoot?.querySelector("div.section"));
        if (!before) bad.push(`print on ${path} at ${width}: no strip before print, so the check proves nothing`);
        await page.emulateMedia({ media: "print" });
        await frames(page);
        const printed = await page.evaluate(() => [...document.querySelectorAll("[data-season-strip], [data-season-note]")].filter((e) => getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0).map((e) => e.className || e.nodeName));
        if (printed.length) bad.push(`print on ${path} at ${width}: ${printed.join(" ")} still show`);
        await ctx.close();
      }
    }
    {
      const styles = async (scheme) => {
        const ctx = await context(browser, { width: 1440, extra: { colorScheme: scheme } });
        const page = await open(ctx, "/", atGreet);
        const out = await page.evaluate(() => {
          const root = document.querySelector("[data-season-strip]")?.shadowRoot;
          const strip = root && root.querySelector("div.section");
          return { scheme: getComputedStyle(document.documentElement).colorScheme, styles: (strip ? [strip, ...strip.querySelectorAll("*")] : []).map((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.backgroundImage, s.opacity, s.display, s.borderTopColor].join("|"); }) };
        });
        await ctx.close();
        return out;
      };
      const [dark, light] = [await styles("dark"), await styles("light")];
      if (!light.styles.length) bad.push("dark mode: no strip to compare");
      if (JSON.stringify(dark) !== JSON.stringify(light)) bad.push(`dark mode changes the strip's styles or the color scheme (${dark.scheme} against ${light.scheme})`);
    }
    if (engine === "chromium") {
      const lums = [];
      for (const auto of [false, true]) {
        const c = await context(browser, { width: 1440 });
        const p = await c.newPage();
        if (auto) await (await c.newCDPSession(p)).send("Emulation.setAutoDarkModeOverride", { enabled: true });
        await go(p, "/", atGreet);
        await p.evaluate(() => document.querySelector("[data-season-strip]").scrollIntoView({ block: "start", behavior: "instant" }));
        await frames(p);
        const png = await p.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 600 }, type: "png" });
        lums.push((await helper.evaluate(PIXELS, [`data:image/png;base64,${png.toString("base64")}`, true])).mean);
        await c.close();
      }
      if (Math.abs(lums[1] - lums[0]) > lums[0] * 0.05) bad.push(`auto dark moves the 600 px from the strip down from ${lums[0].toFixed(3)} to ${lums[1].toFixed(3)} mean luminance`);
    }
    {
      const off = await context(browser, { width: 1440, extra: { javaScriptEnabled: false }, clock: false });
      const p2 = await open(off, "/");
      const left = await p2.evaluate(() => [...document.querySelectorAll("[data-season-strip], [data-season-note]")].map((e) => [e.shadowRoot ? "filled" : "empty", e.childNodes.length, e.getBoundingClientRect().height]));
      if (JSON.stringify(left) !== JSON.stringify([["empty", 0, 0]])) bad.push(`no JavaScript: the seasonal elements are ${JSON.stringify(left)}, not one empty holder without a box`);
      await off.close();
    }
    for (const path of ["/"]) {
      const ctx = await context(browser, { width: 320, height: 568 });
      const page = await open(ctx, path, ny(20261223, 15));
      await page.addStyleTag({ content: SPACING });
      if (!(await page.evaluate(SHADOW_STYLE, SPACING))) bad.push(`${path} 320x568: no strip to space`);
      await frames(page);
      const fit = await page.evaluate(() => [...document.querySelectorAll("[data-season-strip], [data-season-note]")].map((e) => {
        const q = e.getBoundingClientRect(), n = e.nextElementSibling;
        const inner = e.shadowRoot ? [...e.shadowRoot.querySelectorAll("*")] : [...e.querySelectorAll("*")];
        return { height: q.height, clipped: [e, ...inner].some((x) => x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflowY !== "visible"), over: !!n && n.getBoundingClientRect().top < q.bottom - 0.5, wide: [e, ...inner].some((x) => x.getBoundingClientRect().right > innerWidth + 0.5) };
      }));
      if (!fit.length || !fit.some((f) => f.height > 0)) bad.push(`${path} 320x568: nothing seasonal to space, ${JSON.stringify(fit)}`);
      if (fit.some((f) => f.clipped || f.over || f.wide)) bad.push(`${path} 320x568 with 1.4.12 spacing: ${JSON.stringify(fit)}`);
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });

  if (engine === "chromium") {
    await check(`S14 chromium: a real bfcache round trip, without --disable-back-forward-cache, restores / with one persisted pageshow, keeps the strip on the same day, and when New York midnight passes during the trip data-season follows the new day and the strip of the old day is gone`, async () => {
      const bf = await chromium.launch({ channel: "chrome", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
      RUN.extra.add(bf);
      const bad = [];
      for (const midnight of [false, true]) {
        const ctx = await context(bf, { width: 1440, motion: "no-preference", clock: midnight ? ["system", ny(20261223, 23, 59) + 52000] : ["fixed", ny(20261223, 15)] });
        const page = await open(ctx, "/");
        await page.waitForTimeout(4000);
        const was = await state(page);
        if (!was.strip || !was.strip.afterHero) bad.push(`${midnight ? "across midnight" : "same day"}: no strip before the trip, ${JSON.stringify(was.strip)}`);
        await go(page, "/fleet");
        if (midnight) await page.waitForTimeout(6000);
        await page.goBack({ waitUntil: "commit" });
        await page.waitForFunction(() => document.readyState === "complete" && (window.__shows || []).length > 0, null, { timeout: 10000 });
        await page.waitForTimeout(1500);
        const st = await state(page);
        const want = ref.expect(midnight ? 20261224 : 20261223);
        const label = midnight ? "across midnight" : "same day";
        if (JSON.stringify(st.shows) !== JSON.stringify([false, true])) bad.push(`${label}: pageshow persisted ${JSON.stringify(st.shows)}, so / did not come back from bfcache`);
        if (st.season !== want.look) bad.push(`${label}: data-season ${st.season}, expected ${want.look}`);
        if (midnight ? st.strip : !(st.strip && st.strip.afterHero && was.strip && st.strip.text === was.strip.text)) bad.push(`${label}: strip ${JSON.stringify(st.strip)}, ${midnight ? "while the greeting changed, so the strip of December 23 should be gone" : "expected the filled strip to stay as it was"}`);
        if (!st.holder || !st.holder.afterHero || st.holder.light) bad.push(`${label}: the holder after the hero changed, ${JSON.stringify(st.holder)}`);
        await ctx.close();
      }
      RUN.extra.delete(bf);
      await bf.close();
      assert.deepEqual(bad, []);
    });
  }

  await check(`S14 ${engine}: a persisted pageshow after the pinned date moves a day updates data-season to the new New York day, empties a filled holder whose greeting or link line changed, as into Christmas Eve and Memorial Day, and keeps a strip whose words stay`, async () => {
    const bad = [];
    for (const width of [1440, 390]) {
      const ctx = await context(browser, { width, motion: "no-preference" });
      const page = await open(ctx, "/", ny(20261223, 15));
      await page.waitForTimeout(4000);
      const was = await state(page);
      if (!was.strip) bad.push(`${width}: no filled strip on December 23 to start from`);
      await page.clock.setFixedTime(ny(20261224, 15));
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await page.waitForTimeout(800);
      const st = await state(page);
      const want = ref.expect(20261224);
      if (st.season !== want.look) bad.push(`${width}: data-season ${st.season}, expected ${want.look}`);
      if (st.strip) bad.push(`${width}: the strip of December 23 stays after the greeting changed: "${st.strip.text}"`);
      await ctx.close();
    }
    for (const [from, to, keep] of [[20270530, 20270531, false], [20261227, 20261228, true]]) {
      const ctx = await context(browser, { width: 390 });
      const page = await open(ctx, "/", ny(from, 15));
      const was = await state(page);
      if (!was.strip || !was.strip.links.length) bad.push(`390 ${from}: no filled strip with a link line to start from, ${JSON.stringify(was.strip)}`);
      await page.clock.setFixedTime(ny(to, 15));
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await page.waitForTimeout(300);
      const st = await state(page);
      const want = ref.expect(to);
      if (st.season !== want.look || st.ymd !== to) bad.push(`390 ${from} to ${to}: data-season ${st.season}, ymd ${st.ymd}, expected ${want.look}`);
      if (keep ? !(st.strip && was.strip && st.strip.text === was.strip.text) : st.strip) bad.push(`390 ${from} to ${to}: strip ${JSON.stringify(st.strip)}, ${keep ? "expected the same strip to stay" : "expected none"}`);
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });

  await check(`S15 ${engine}: on New Year's Eve every page but /${engine === "chromium" ? "" : " in the sample"}, the closed pages, the portal and a missing page request no season file and carry no seasonal element, attribute or nlrSeason`, async () => {
    const list = [...(engine === "chromium" ? ALL : ["/", "/about", "/contact", "/fleet", AIRPORT, POST, "/blog", "/locations"]).filter((path) => path !== "/"), ...EXCLUDED];
    const bad = [];
    const ctx = await context(browser, { width: 1440, clock: ["fixed", ny(20261231, 15)] });
    const page = await ctx.newPage();
    for (const path of list) {
      ctx.files.length = 0;
      await page.goto(`${base}${path}`, { waitUntil: "load" });
      await page.waitForTimeout(150);
      const found = await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.getAttributeNames().some((n) => n.startsWith("data-season"))).length + (window.nlrSeason ? 1 : 0));
      if (ctx.files.length || found) bad.push(`${path}: ${ctx.files.join(", ")}${found ? ` ${found} seasonal traces` : ""}`);
    }
    await ctx.close();
    assert.ok(list.length >= (engine === "chromium" ? 110 : 15), `only ${list.length} pages checked`);
    assert.deepEqual(bad, []);
  });

  await check(`S15 ${engine}: on / the strip fills the empty holder right after the hero, below the first screen, inside data-nosnippet and styled by the page's own lux stylesheet, at 1440x900 and 390x844, and a viewport tall enough to show the holder leaves it empty`, async () => {
    const bad = [];
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const ctx = await context(browser, { width, height });
      const st = await state(await open(ctx, "/", ny(20261223, 15)));
      if (!st.holder || !st.holder.afterHero || !st.holder.snip || st.holder.light) bad.push(`${width}: the holder is not the empty data-nosnippet element right after the hero, ${JSON.stringify(st.holder)}`);
      if (!st.strip || !st.strip.snip || !st.strip.shown || !st.strip.styled) bad.push(`${width}: no shown, styled data-nosnippet strip in the holder, ${JSON.stringify(st.strip)}`);
      else if (st.strip.top < st.vh - 0.5) bad.push(`${width}: the strip was placed in view at ${Math.round(st.strip.top)} px`);
      if (st.strip && JSON.stringify(st.strip.sheets) !== JSON.stringify([["stylesheet", LUX_HREF, true]])) bad.push(`${width}: the strip links ${JSON.stringify(st.strip.sheets)}, not the page's lux stylesheet`);
      if (st.notes) bad.push(`${width}: ${st.notes} notices`);
      await ctx.close();
    }
    const tall = await context(browser, { width: 1440, height: 7000 });
    const st = await state(await open(tall, "/", ny(20261223, 15)));
    if (st.strip || !st.holder || st.holder.open || st.holder.height) bad.push(`1440x7000: the holder was filled or has a box although it was in view, ${JSON.stringify(st.holder)} ${JSON.stringify(st.strip)}`);
    await tall.close();
    assert.deepEqual(bad, []);
  });

  await check(`S21 ${engine}: on / the greeting in the strip is a gold semibold sentence, 14/20 with no capitals, centered under the hero at 1440x900 and 390x844, and the longest greeting, February 13, 2032, stays on one line at 390`, async () => {
    const bad = [];
    const greeting = (p) => p.evaluate(() => {
      const root = document.querySelector("[data-season-strip]").shadowRoot, prose = root.querySelector(".prose"), e = prose.querySelector(":scope > .eyebrow"), s = getComputedStyle(e), g = document.createRange();
      const mid = document.documentElement.clientWidth / 2;
      const off = [...prose.children].map((p) => { const q = p.getBoundingClientRect(); return Math.abs((q.left + q.right) / 2 - mid); });
      g.selectNodeContents(e.lastChild);
      return { text: e.textContent.trim(), look: [s.fontWeight, s.fontSize, s.lineHeight, s.textTransform, s.color], align: [...new Set([...prose.children].map((p) => getComputedStyle(p).textAlign))].join(), off: Math.max(...off), lines: new Set([...g.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top))).size };
    });
    for (const [width, height, ymd, text] of [[1440, 900, 20261223, "Happy holidays."], [390, 844, 20261223, "Happy holidays."], [390, 844, 20320213, "Happy Lunar New Year and Valentine's Day."]]) {
      const ctx = await context(browser, { width, height });
      const got = await greeting(await open(ctx, "/", ny(ymd, 15)));
      if (got.text !== text || got.lines !== 1) bad.push(`${width} ${ymd}: ${got.text} on ${got.lines} lines`);
      if (got.off > 1) bad.push(`${width} ${ymd}: a line of the strip sits ${got.off} px off the middle`);
      if (JSON.stringify([got.look, got.align]) !== JSON.stringify([["600", "14px", "20px", "none", "rgb(133, 104, 35)"], "center"])) bad.push(`${width} ${ymd}: ${JSON.stringify([got.look, got.align])}`);
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });

  await check(`S16 ${engine}: /?season-date=20301225 shows "Ramadan Mubarak. Merry Christmas." on 127.0.0.1, a vercel.app preview and a preview on another host, and a malformed date, the www host and the bare nycluxride.com host show the pinned real day`, async () => {
    const bad = [];
    const real = 20261216;
    for (const width of [1440, 390]) {
      const ctx = await context(browser, { width, motion: "no-preference" });
      await ctx.route((u) => ["www.nycluxride.com", "nycluxride.com", "preview.example.org"].includes(u.hostname) || u.hostname.endsWith(".vercel.app"), async (r) => {
        const u = new URL(r.request().url());
        const res = await r.fetch({ url: `${base}${u.pathname}${u.search}` });
        await r.fulfill(SETTING.attrs && u.pathname === "/" ? { response: res, body: deployed(await res.text()) } : { response: res });
      });
      for (const [url, want, label] of [[`${base}/?season-date=20301225`, 20301225, "127.0.0.1"], ["https://nycluxride-git-season-1.vercel.app/?season-date=20301225", 20301225, "a vercel.app preview"], ["https://preview.example.org/?season-date=20301225", 20301225, "a preview on another host"], ["https://www.nycluxride.com/?season-date=20301225", real, "www"], ["https://nycluxride.com/?season-date=20301225", real, "the bare host"], [`${base}/?season-date=2030-12-25`, real, "a malformed date"]]) {
        const page = await open(ctx, "/", ny(real), { url });
        const st = await state(page);
        const e = ref.expect(want);
        const miss = homeMismatch(st, e);
        if (st.ymd !== want) miss.push(`nlrSeason.ymd ${st.ymd}`);
        if (miss.length) bad.push(`${label} ${width}: ${miss.join("; ")}`);
        await page.close();
      }
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });

  await check(`S18 ${engine}: the strip text keeps 4.5:1 against the worst 1% of pixels behind it on the first day of every look that greets, the greeting-only days and a holiday season day with a link line, at 1440 and 390`, async () => {
    const bad = [];
    const days = [...new Set([...GREETING_LOOKS.map(firstDay), ...GREETING_ONLY.map(greetingDay), 20261223])];
    for (const width of [1440, 390]) {
      const ctx = await context(browser, { width, motion: "no-preference" });
      const page = await ctx.newPage();
      let measured = 0;
      for (const ymd of days) {
        await go(page, "/", ny(ymd, 15), { referer: "/fleet" });
        const st = await state(page);
        const e = ref.expect(ymd);
        if (st.season !== e.look) bad.push(`${ymd} ${width}: data-season ${st.season}${why(page)}`);
        if (!st.strip || !st.strip.shown) {
          bad.push(`${ymd} ${width}: no strip to measure, ${JSON.stringify(st.strip)}`);
          continue;
        }
        await page.evaluate(() => document.querySelector("[data-season-strip]").scrollIntoView({ block: "center", behavior: "instant" }));
        await frames(page);
        const c = await contrast(page, helper);
        measured += c.rects;
        for (const l of c.low) bad.push(`${ymd} ${width} strip: ${l}`);
        await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      }
      if (!measured) bad.push(`${width}: no strip text was measured`);
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });

  await check(`S19 ${engine}: the Vercel settings of section 3.6, written into the home tag by pages-build.mjs, behave: SEASON_OFF 1 and links, SEASON_HIDE c12-2026 and a December 31 PAY_BLACKOUT_DATES, while SEASON_STAFF writes nothing and the retired fx and motion words are rejected`, async () => {
    const bad = [];
    const greet = ref.expect(20261224).greeting;
    for (const width of [1440, 390]) {
      const ctx = await context(browser, { width });
      await retag(ctx, "/", { SEASON_OFF: "1" });
      const page = await open(ctx, "/", ny(20261231, 12));
      const traces = await page.evaluate(() => document.querySelectorAll("[data-season-note], [data-season-strip], [data-season]").length + (window.nlrSeason ? 1 : 0));
      if (ctx.files.length || traces) bad.push(`SEASON_OFF=1 at ${width}: ${ctx.files.join(", ")} ${traces} seasonal traces`);
      await ctx.close();
    }
    {
      const ctx = await context(browser, { width: 390 });
      await retag(ctx, "/", { SEASON_OFF: "links" });
      const st = await state(await open(ctx, "/", ny(20261224, 15)));
      if (st.season !== "xm") bad.push(`links: data-season ${st.season}`);
      if (!/\blinks\b/.test(st.off || "")) bad.push(`links: nlrSeason.off is "${st.off}"`);
      if (!st.strip || st.strip.links.some(([, , lnk]) => lnk)) bad.push(`links: ${JSON.stringify(st.strip)}`);
      if (!st.strip || !st.strip.text.includes(greet)) bad.push("links: the greeting left the strip");
      await ctx.close();
    }
    for (const env of [{ SEASON_HIDE: "c12-2026" }, { PAY_BLACKOUT_DATES: "2026-12-24,2026-12-31" }, { SEASON_HIDE: "c11-2026" }, {}]) {
      const ctx = await context(browser, { width: 390 });
      await retag(ctx, "/", env);
      const st = await state(await open(ctx, "/", ny(20261228)));
      const links = st.strip ? st.strip.links.filter(([, , lnk]) => lnk).map(([h]) => h) : [];
      const off = Object.keys(env).length > 0 && env.SEASON_HIDE !== "c11-2026";
      if (st.season !== ref.expect(20261228).look) bad.push(`${JSON.stringify(env)}: data-season ${st.season}`);
      if (JSON.stringify(links) !== JSON.stringify(off ? [] : [LINKS.c12[3]])) bad.push(`${JSON.stringify(env)} on 20261228: link lines ${JSON.stringify(links)}`);
      await ctx.close();
    }
    {
      const { attrs, remove, bad: rejected } = seasonAttributes({ SEASON_STAFF: "snow 2026122318" });
      if (attrs || remove || rejected) bad.push(`SEASON_STAFF still reaches the tag: ${JSON.stringify({ attrs, remove, rejected })}`);
      for (const SEASON_OFF of ["fx", "motion", "motion links"]) {
        const got = seasonAttributes({ SEASON_OFF });
        if (!got.bad || got.attrs || got.remove) bad.push(`SEASON_OFF=${SEASON_OFF} is not rejected: ${JSON.stringify(got)}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  await check(`S20 ${engine}: on the first day of every look that greets and on the greeting-only days the strip leaves every call to action in the first screen to take its own tap at 1440 and 390, and the home link line takes a tap 21.5 px above and below its middle at 390`, async () => {
    const bad = [];
    for (const width of [1440, 390]) {
      const ctx = await context(browser, { width, motion: "no-preference" });
      const page = await ctx.newPage();
      for (const ymd of [...new Set([...GREETING_LOOKS.map(firstDay), ...GREETING_ONLY.map(greetingDay)])]) {
        await go(page, "/", ny(ymd, 15), { referer: "/fleet" });
        const st = await state(page);
        if (st.season !== ref.expect(ymd).look) bad.push(`${width} ${ymd}: data-season ${st.season}${why(page)}`);
        if (!st.strip) bad.push(`${width} ${ymd}: no strip`);
        const hits = await page.evaluate(HITS);
        if (!hits.length) bad.push(`${width} ${ymd}: no call to action in the first screen to tap`);
        for (const [label, ok, top] of hits) if (!ok) bad.push(`${width} ${ymd}: the tap on "${label}" lands on ${top}`);
      }
      await ctx.close();
    }
    const phone = await context(browser, { width: 390, height: 844 });
    const page = await open(phone, "/", ny(20261224, 15));
    const taps = await page.evaluate(TAPS, 21.5);
    if (!taps.length || taps.some(([, ok]) => !ok)) bad.push(`390: home link line taps ${JSON.stringify(taps)}`);
    await phone.close();
    assert.deepEqual([...new Set(bad)], []);
  });

  await helper.close();
  await browser.close();
}

if (child) child.kill();

console.log(`\n${COUNT.ok} ok, ${COUNT.partial} partial, ${COUNT.na} not exercised, ${failures} failed`);
if (failures) {
  console.error(`\n${failures} season browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll season browser tests passed");
process.exit(0);
