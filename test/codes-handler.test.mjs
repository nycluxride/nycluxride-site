import assert from "node:assert/strict";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const BASE = "http://127.0.0.1:54397";
const SUPABASE = { SUPABASE_URL: BASE, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_codesCodesCodesCodes01", SUPABASE_SECRET_KEY: "sb_secret_testcodescodescodescodes01" };
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "codes-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "codes-ticket-secret-0123456789abcdef", ...SUPABASE });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "VERCEL_ENV", "CODES_MOCK"]) delete process.env[name];

const RULE = { ok: true, id: "6f96e418-8e4c-49cc-a1d1-bbb0913ee042", version: 3, code: "WINTER10", kind: "percent", percent: 10, amount_cents: null, classes: ["suv", "premium", "first", "sedan", "electric", "sprinter"], trips: ["airport", "city", "hourly"], min_cents: null, per_customer: false };
const db = { down: false, slow: false, check: () => RULE, hold: () => ({ ok: true }), session: () => true, release: () => true, price: null };
const calls = [];
const stripe = { sessions: [], fail: false, mismatch: 0, expired: new Map(), retrieved: new Map() };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith(`${BASE}/rest/v1/rpc/`)) {
    const fn = u.slice(`${BASE}/rest/v1/rpc/`.length);
    const args = JSON.parse(init.body || "{}");
    calls.push({ fn, args, apikey: init.headers.apikey, auth: init.headers.Authorization });
    if (fn === "price_book") return Response.json({ version: 0, book: null });
    if (db.down) return new Response('{"message":"down"}', { status: 503 });
    if (db.slow) {
      return new Promise((_, reject) => {
        const hold = setTimeout(() => {}, 60000);
        init.signal.addEventListener("abort", () => {
          clearTimeout(hold);
          reject(init.signal.reason);
        });
      });
    }
    const answer = { code_check: db.check, code_hold: db.hold, code_session: db.session, code_release: db.release }[fn];
    return answer ? Response.json(answer(args)) : new Response("{}", { status: 404 });
  }
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const path = u.slice("https://api.stripe.com/v1/checkout/sessions".length);
    calls.push({ fn: `stripe ${init.method} ${path || "/"}` });
    if (path.endsWith("/expire")) {
      const id = decodeURIComponent(path.split("/")[1]);
      const state = stripe.expired.get(id) || "expired";
      return state === "expired" ? Response.json({ id, status: "expired" }) : new Response(JSON.stringify({ error: { message: "complete" } }), { status: 400 });
    }
    if (path.startsWith("/cs_")) {
      const id = decodeURIComponent(path.slice(1).split("?")[0]);
      return Response.json({ id, status: stripe.retrieved.get(id) || "open" });
    }
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    stripe.sessions.push({ form, total });
    if (stripe.fail) return new Response("{}", { status: 500 });
    const id = `cs_test_codes${String(stripe.sessions.length).padStart(8, "0")}`;
    return Response.json({ id, object: "checkout.session", url: `https://checkout.stripe.com/c/pay/${id}`, amount_total: total + stripe.mismatch });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
const logged = [];
console.error = (...args) => {
  logged.push(args.join(" "));
  if (!/^(route-tolls|prices-|code-|stripe|amount-mismatch|client-budget)/.test(String(args[0]))) quiet(...args);
};

const NEW = await import("../api/book.mjs");
const T = await import("../api/_trip.mjs");
const P = await import("../api/_prices.mjs");
const C = await import("../api/_codes.mjs");
const { CODE_COPY } = await import("../api/_copy.mjs");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + n * 86400000));
const MAN = "1535 Broadway, New York, NY 10036";
const JFK = { trip_type: "one", from_text: MAN, to_text: "John F. Kennedy (JFK)", to_id: "jfk", class: "suv", passengers: "2", time: "10:00", date: day(4), tip: "0" };
const ME = { name: "Pat Rider", email: "pat.rider+trip@gmail.com", phone: "2125550123" };
let n = 0;
async function send(fields, { json = true, ip } = {}) {
  n += 1;
  const body = { ...fields, nonce: `nonce-codes-${String(n).padStart(12, "0")}` };
  const headers = { "content-type": json ? "application/json" : "application/x-www-form-urlencoded", ...(json && { accept: "application/json" }), origin: LOCAL, "x-real-ip": ip || `10.9.${(n >> 8) % 250}.${n % 250}` };
  const res = await NEW.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers, body: json ? JSON.stringify(body) : new URLSearchParams(body).toString() }));
  return { status: res.status, body: json ? await res.json() : null, location: res.headers.get("location") };
}
const options = (fields) => send({ ...JFK, action: "options", ...fields });
const pay = (fields, opts) => send({ ...JFK, ...ME, action: "pay", ...fields }, opts);
const fresh = () => {
  calls.length = 0;
  stripe.sessions.length = 0;
  Object.assign(db, { down: false, slow: false, check: () => RULE, hold: () => ({ ok: true }), session: () => true, release: () => true });
  Object.assign(stripe, { fail: false, mismatch: 0 });
  stripe.expired.clear();
  stripe.retrieved.clear();
};
const codeCalls = () => calls.filter((c) => c.fn.startsWith("code_"));

const regular = async () => {
  const before = { ...process.env };
  delete process.env.DISCOUNT_CODES;
  const r = await options({});
  process.env.DISCOUNT_CODES = before.DISCOUNT_CODES;
  if (before.DISCOUNT_CODES === undefined) delete process.env.DISCOUNT_CODES;
  return r.body;
};

await test("G7 and the switch: with DISCOUNT_CODES off or no code entered, options, quotes and pay make no code call, and with it off a posted code is ignored and the answer has no codes flag", async () => {
  fresh();
  for (const value of [undefined, "1", "true", "ON"]) {
    if (value === undefined) delete process.env.DISCOUNT_CODES;
    else process.env.DISCOUNT_CODES = value;
    const o = await options({ code: "WINTER10" });
    assert.equal(o.body.kind, "options");
    assert.equal("codes" in o.body || "discount" in o.body || "code_error" in o.body, false, String(value));
    const p = await pay({ code: "WINTER10" });
    assert.equal(p.body.kind, "pay");
    assert.equal(stripe.sessions.at(-1).form.get("metadata[discount]"), null);
  }
  process.env.DISCOUNT_CODES = "on";
  const o = await options({});
  assert.equal(o.body.codes, true);
  await send({ ...JFK, action: "quote" });
  await pay({});
  await send({ ...JFK, to_text: "Somewhere far, Ohio", to_id: "", action: "options", code: "" });
  assert.deepEqual(codeCalls(), []);
  const saved = { ...process.env };
  for (const name of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"]) delete process.env[name];
  const unset = await options({ code: "WINTER10" });
  assert.equal("codes" in unset.body, false, "without Supabase settings the code field stays hidden");
  Object.assign(process.env, saved);
  assert.deepEqual(codeCalls(), []);
});

await test("D3: options with a code price the selected class and every covered card with the code, say the saving in one gold line, tag the cards, check through the service key with a 3 second limit, and send hashes only, never the address", async () => {
  fresh();
  process.env.DISCOUNT_CODES = "on";
  const plain = await regular();
  const r = await options({ code: " winter-10 ", ...ME });
  const total = plain.price.total_cents;
  const saving = Math.min(Math.round((total * 10) / 100), Math.floor(total / 2));
  assert.equal(r.body.price.total_cents, total - saving);
  assert.deepEqual(r.body.discount, { code: "WINTER10", cents: saving, version: 3, regular_cents: total, text: `You save ${T.money(saving)} with WINTER10. The regular total is ${T.money(total)}.`, saved: `You save ${T.money(saving)} with WINTER10. The regular total is {regular}.`, tip_note: "The {rate}% tip is on the fare before the code.", message: `WINTER10 applied. You save ${T.money(saving)}.` });
  assert.equal(r.body.price.lines.reduce((sum, line) => sum + line.cents, 0), r.body.price.total_cents);
  const tipped = await options({ code: "WINTER10", tip: "20" });
  const fare = (await regular()).price.lines[0].cents;
  assert.equal(tipped.body.price.lines.find((line) => line.label.includes("(20%)")).cents, Math.round(fare / 5), "the tip is 20% of the fare before the code");
  assert.deepEqual([r.body.price.tips_cents[20], r.body.price.untipped_cents], [Math.round(fare / 5), r.body.price.total_cents], "the tip choices are on the fare before the code too, and the price without a tip is the coded total");
  assert.match(tipped.body.discount.text, /^You save \$\d+\.\d\d with WINTER10\. The regular total is \$[\d,]+\.\d\d\.$/, "the gold line says the saving");
  assert.equal(tipped.body.discount.tip_note, "The {rate}% tip is on the fare before the code.", "the note on what the tip is worked out on goes to the tip choice");
  assert.equal((await options({ code: "WINTER10", tip: "custom", tip_amount: "15" })).body.discount.text.includes("tip"), false, "a tip in dollars has no percent to explain");
  const suv = r.body.classes.find((c) => c.class === "suv");
  assert.deepEqual([suv.code, suv.regular_cents, suv.total_cents], ["WINTER10", plain.classes.find((c) => c.class === "suv").total_cents, plain.classes.find((c) => c.class === "suv").total_cents - saving]);
  const vip = r.body.classes.find((c) => c.class === "vip");
  assert.deepEqual([vip.code, vip.regular_cents, vip.total_cents, plain.classes.find((c) => c.class === "vip").total_cents], [undefined, undefined, 35000, 35000], "no code covers the VIP First Class SUV, so its card keeps the regular price");
  assert.ok(r.body.vehicles.every((v) => v.total_cents === null || v.code === "WINTER10"));
  const [check] = codeCalls();
  assert.equal(check.fn, "code_check");
  assert.equal(check.apikey, process.env.SUPABASE_SECRET_KEY);
  assert.equal(check.auth, undefined);
  assert.equal(check.args.p_code, "WINTER10");
  assert.match(check.args.p_client, /^[0-9a-f]{64}$/);
  assert.equal(check.args.p_email, C.emailHash("patrider@gmail.com"), "gmail dots and +tag drop before the hash");
  assert.equal(C.emailHash("P.A.T.Rider@googlemail.com"), C.emailHash("patrider@gmail.com"));
  assert.notEqual(C.emailHash("pat.rider@example.com"), C.emailHash("patrider@example.com"), "dots count outside gmail");
  assert.equal(check.args.p_phone, C.phoneHash("+1 212 555 0123"));
  assert.equal(check.args.p_live, false);
  assert.ok(!JSON.stringify(check.args).includes("gmail"), "no address leaves the server");
  assert.ok(decodeURIComponent(r.body.whatsapp).includes("Code: WINTER10"));
  fresh();
  db.slow = true;
  const t0 = Date.now();
  const slow = await options({ code: "WINTER10" });
  assert.ok(Date.now() - t0 < 4500, `${Date.now() - t0} ms`);
  assert.deepEqual(slow.body.code_error, { reason: "down", text: CODE_COPY.reasons.down });
  assert.equal(slow.body.price.total_cents, total);
});

await test("D3: with a tip on the request the gold line's regular total keeps that tip, while regular_cents and saved stay before the tip, so the page adds the tip it shows, for a percent, a custom amount and a 409 to a Pay with a tip", async () => {
  fresh();
  process.env.DISCOUNT_CODES = "on";
  const plain = await regular();
  const total = plain.price.total_cents;
  const saving = Math.min(Math.round((total * 10) / 100), Math.floor(total / 2));
  const saved = `You save ${T.money(saving)} with WINTER10. The regular total is {regular}.`;
  const tip = plain.price.tips_cents[20];
  for (const [extra, cents] of [[{ tip: "20" }, tip], [{ tip: "custom", tip_amount: "15" }, 1500]]) {
    const r = await options({ code: "WINTER10", ...extra, ...ME });
    assert.deepEqual([r.body.price.total_cents, r.body.discount.regular_cents, r.body.discount.saved, r.body.discount.text], [total - saving + cents, total, saved, `You save ${T.money(saving)} with WINTER10. The regular total is ${T.money(total + cents)}.`], JSON.stringify(extra));
    assert.equal(r.body.discount.text, T.fill(r.body.discount.saved, { regular: T.money(r.body.discount.regular_cents + cents) }), JSON.stringify(extra));
  }
  const o = await options({ code: "WINTER10", ...ME });
  fresh();
  db.check = () => ({ ...RULE, version: 4, percent: 20 });
  const r = await pay({ code: "WINTER10", tip: "20", shown_cents: String(o.body.price.total_cents + tip), code_cents: String(o.body.discount.cents), code_version: "3" });
  assert.deepEqual([r.status, r.body.changed, r.body.discount.version, r.body.discount.regular_cents], [409, "code", 4, total]);
  assert.equal(r.body.discount.saved, `You save ${T.money(r.body.discount.cents)} with WINTER10. The regular total is {regular}.`);
  assert.equal(r.body.discount.text, `You save ${T.money(r.body.discount.cents)} with WINTER10. The regular total is ${T.money(total + tip)}.`, "the 409 says the regular total with the tip the Pay carried, as the page then shows");
});

await test("D3: every message of part B's table answers from options with the regular price, a bad shape makes no database call, and a paused or unknown code reads as not valid", async () => {
  process.env.DISCOUNT_CODES = "on";
  const plain = await regular();
  const cases = [
    [{ ok: false, reason: "invalid" }, "This code is not valid. Check the spelling."],
    [{ ok: false, reason: "ended" }, "This code has ended."],
    [{ ok: false, reason: "used-up" }, "This code has been used up."],
    [{ ok: false, reason: "held" }, "This code is in use right now. Try again in 30 minutes."],
    [{ ok: false, reason: "customer" }, "You have already used this code."],
    [{ ok: false, reason: "tries" }, "Too many codes tried. Try again in an hour."],
    [{ ...RULE, classes: ["suv", "sedan"], code: "WINTER10" }, null],
    [{ ...RULE, classes: ["first", "sedan"] }, "This code is for First Class and Executive Sedan only. Change the car to use it."],
    [{ ...RULE, classes: ["sprinter"] }, "This code is for Luxury Sprinter only. Change the car to use it."],
    [{ ...RULE, trips: ["city"] }, "This code is for city rides only."],
    [{ ...RULE, trips: ["hourly"] }, "This code is for rides by the hour only."],
    [{ ...RULE, trips: ["city", "hourly"] }, "This code is for city rides and rides by the hour."],
    [{ ...RULE, min_cents: 99900 }, "This code is for bookings of $999.00 or more before the tip."],
    [{ ok: false, reason: "who-knows" }, "This code is not valid. Check the spelling."],
    [{ ok: true, id: "bad" }, "Codes cannot be checked right now. Try again soon or book without the code."],
  ];
  for (const [answer, text] of cases) {
    fresh();
    db.check = () => answer;
    const r = await options({ code: "WINTER10" });
    if (text === null) {
      assert.ok(r.body.discount);
      continue;
    }
    assert.equal(r.body.code_error.text, text, JSON.stringify(answer));
    assert.equal(r.body.discount, undefined);
    assert.equal(r.body.price.total_cents, plain.price.total_cents);
    assert.equal(r.body.pay, true);
  }
  fresh();
  db.check = () => ({ ...RULE, trips: ["airport", "city"] });
  const hourly = await options({ trip_type: "hour", hours: "4", class: "suv", to_text: "", to_id: "", code: "WINTER10" });
  assert.equal(hourly.body.code_error.text, "This code is for airport and city rides.");
  for (const code of ["A!", "AB", "X".repeat(25), "WIN TER 10 IS LONGER THAN TWENTY"]) {
    fresh();
    const r = await options({ code });
    assert.equal(r.body.code_error.reason, "invalid", code);
    assert.deepEqual(codeCalls(), [], code);
  }
  fresh();
  db.down = true;
  const down = await options({ code: "WINTER10" });
  assert.deepEqual(down.body.code_error, { reason: "down", text: "Codes cannot be checked right now. Try again soon or book without the code." });
});

await test("D3: Pay with a code checks, holds before the Stripe session with the session's end, writes the code into the session and records the session id, and a no-code booking on the same handler is unchanged", async () => {
  fresh();
  process.env.DISCOUNT_CODES = "on";
  const r = await pay({ code: "WINTER10" });
  assert.equal(r.body.kind, "pay");
  assert.deepEqual(calls.filter((c) => c.fn !== "price_book").map((c) => c.fn), ["code_check", "code_hold", "stripe POST /", "code_session"]);
  const hold = calls.find((c) => c.fn === "code_hold").args;
  const session = stripe.sessions.at(-1).form;
  assert.equal(hold.p_ref, r.body.ref);
  assert.equal(session.get("metadata[ref]"), r.body.ref);
  assert.equal(hold.p_id, RULE.id);
  assert.equal(hold.p_version, 3);
  assert.equal(hold.p_live, false);
  assert.match(hold.p_client, /^[0-9a-f]{64}$/);
  assert.equal(hold.p_client, calls.find((c) => c.fn === "code_check").args.p_client, "the hold carries the same client hash as the check");
  assert.equal(new Date(hold.p_until).getTime(), Number(session.get("expires_at")) * 1000);
  assert.equal(session.get("metadata[discount]"), `WINTER10 ${hold.p_cents}`);
  assert.equal(session.get("payment_intent_data[metadata][discount]"), `WINTER10 ${hold.p_cents}`);
  assert.equal(calls.find((c) => c.fn === "code_session").args.p_session, `cs_test_codes${String(stripe.sessions.length).padStart(8, "0")}`);
  assert.equal(stripe.sessions.at(-1).total, Number(session.get("metadata[total_cents]")));
});

await test("D3: a failing code never falls back to the full price at Pay, a per customer code needs an email and a mobile number, Supabase down answers 503 with no Stripe call, and the no-JavaScript form goes to /book#e-code", async () => {
  process.env.DISCOUNT_CODES = "on";
  for (const reason of ["invalid", "ended", "used-up", "held", "customer", "tries"]) {
    fresh();
    db.check = () => ({ ok: false, reason });
    const r = await pay({ code: "WINTER10" });
    assert.deepEqual([r.status, r.body.kind, r.body.code, r.body.field, r.body.reason, r.body.text], [422, "invalid", "code", "code", reason, CODE_COPY.reasons[reason]]);
    assert.equal(stripe.sessions.length, 0);
    assert.deepEqual(codeCalls().map((c) => c.fn), ["code_check"]);
  }
  fresh();
  db.check = () => ({ ...RULE, per_customer: true });
  const form = await send({ ...JFK, name: "Pat Rider", code: "WINTER10" }, { json: false });
  assert.deepEqual([form.status, form.location], [303, "/book#e-code"]);
  assert.equal(stripe.sessions.length, 0);
  fresh();
  db.down = true;
  const down = await pay({ code: "WINTER10" });
  assert.deepEqual([down.status, down.body.kind, down.body.code, down.body.text], [503, "error", "codes", CODE_COPY.reasons.down]);
  assert.ok(down.body.whatsapp && down.body.mailto && down.body.tel, "with the contact links");
  assert.ok(decodeURIComponent(down.body.whatsapp).includes("Code: WINTER10"));
  assert.equal(stripe.sessions.length, 0);
  fresh();
  db.hold = () => ({ ok: false, reason: "changed" });
  const changed = await pay({ code: "WINTER10" });
  assert.deepEqual([changed.status, changed.body.text], [422, CODE_COPY.reasons.changed]);
  assert.equal(stripe.sessions.length, 0);
  fresh();
  db.check = () => ({ ok: false, reason: "ended" });
  const noJs = await send({ ...JFK, ...ME, code: "WINTER10" }, { json: false });
  assert.deepEqual([noJs.status, noJs.location], [303, "/book#e-code"]);
  fresh();
  const off = { ...JFK, ...ME, code: "A!" };
  const shape = await pay(off);
  assert.deepEqual([shape.status, shape.body.reason], [422, "invalid"]);
  assert.deepEqual(codeCalls(), []);
});

await test("D3: a failed session and an amount mismatch both release the hold, ref-taken holds once more with a new reference, customer-open expires the old session and holds again, a complete old session answers already used and a hold with no session the payment open message", async () => {
  process.env.DISCOUNT_CODES = "on";
  fresh();
  stripe.fail = true;
  const failed = await pay({ code: "WINTER10" });
  assert.equal(failed.status, 502);
  const held = calls.find((c) => c.fn === "code_hold").args.p_ref;
  assert.deepEqual(calls.find((c) => c.fn === "code_release").args, { p_ref: held, p_session: null, p_why: "failed" });
  fresh();
  stripe.mismatch = 1;
  const mismatch = await pay({ code: "WINTER10" });
  assert.equal(mismatch.status, 502);
  assert.deepEqual(calls.filter((c) => c.fn !== "price_book").map((c) => c.fn), ["code_check", "code_hold", "stripe POST /", "stripe POST /cs_test_codes00000001/expire", "code_release"]);
  fresh();
  let tries = 0;
  db.hold = () => (tries++ === 0 ? { ok: false, reason: "ref-taken" } : { ok: true });
  const retried = await pay({ code: "WINTER10" });
  const refs = calls.filter((c) => c.fn === "code_hold").map((c) => c.args.p_ref);
  assert.equal(retried.body.kind, "pay");
  assert.equal(refs.length, 2);
  assert.notEqual(refs[0], refs[1]);
  assert.equal(retried.body.ref, refs[1]);
  assert.equal(stripe.sessions.at(-1).form.get("metadata[ref]"), refs[1]);
  fresh();
  db.hold = () => ({ ok: false, reason: "ref-taken" });
  assert.equal((await pay({ code: "WINTER10" })).status, 503, "a second taken reference answers cannot be checked");
  fresh();
  let round = 0;
  db.hold = () => (round++ === 0 ? { ok: false, reason: "customer-open", open: [{ ref: "12121212", session_id: "cs_test_oldsession0001" }] } : { ok: true });
  const replaced = await pay({ code: "WINTER10" });
  assert.equal(replaced.body.kind, "pay");
  assert.deepEqual(calls.filter((c) => c.fn !== "price_book").map((c) => c.fn), ["code_check", "code_hold", "stripe POST /cs_test_oldsession0001/expire", "code_release", "code_hold", "stripe POST /", "code_session"]);
  assert.deepEqual(calls.find((c) => c.fn === "code_release").args, { p_ref: "12121212", p_session: "cs_test_oldsession0001", p_why: "replaced" });
  fresh();
  db.hold = () => ({ ok: false, reason: "customer-open", open: [{ ref: "12121213", session_id: "cs_test_paidsession001" }] });
  stripe.expired.set("cs_test_paidsession001", "complete");
  stripe.retrieved.set("cs_test_paidsession001", "complete");
  const used = await pay({ code: "WINTER10" });
  assert.deepEqual([used.status, used.body.text], [422, "You have already used this code."]);
  assert.equal(codeCalls().filter((c) => c.fn === "code_release").length, 0);
  fresh();
  db.hold = () => ({ ok: false, reason: "customer-open", open: [{ ref: "12121214", session_id: null }] });
  const open = await pay({ code: "WINTER10" });
  assert.deepEqual([open.status, open.body.text], [422, "You have a payment open with this code. Finish it or try again in 30 minutes."]);
  assert.equal(stripe.sessions.length, 0);
});

await test("D3: a customer-open answer with no session of this customer's own answers the payment open message after one hold, with no Stripe call and no release", async () => {
  process.env.DISCOUNT_CODES = "on";
  fresh();
  db.hold = () => ({ ok: false, reason: "customer-open", open: [] });
  const open = await pay({ code: "WINTER10" });
  assert.deepEqual([open.status, open.body.reason, open.body.text], [422, "customer-open", "You have a payment open with this code. Finish it or try again in 30 minutes."]);
  assert.deepEqual(calls.filter((c) => c.fn !== "price_book").map((c) => c.fn), ["code_check", "code_hold"]);
  assert.equal(stripe.sessions.length, 0);
});

await test("D3: the mock store holds like code_hold: half of another customer's details gets no session ids back, and one client holds no second use of a limited code under other details", async () => {
  process.env.CODES_MOCK = JSON.stringify([{ code: "LAST1", kind: "percent", percent: 10, max_uses: 1 }, { code: "TWO2", kind: "percent", percent: 10, max_uses: 2 }, { code: "ONE1", kind: "percent", percent: 10, max_per_customer: 1 }]);
  const store = C.codeStore({ mock: true, env: { DISCOUNT_CODES: "on" } });
  const who = (n) => ({ email: C.emailHash(`rider${n}@example.com`), phone: C.phoneHash(`+1 212 555 01${String(n).padStart(2, "0")}`) });
  const rule = async (code) => (await store.check(code, { client: "c".repeat(64), live: false })).rule;
  const until = new Date(Date.now() + 1800000).toISOString();
  const last = await rule("LAST1");
  assert.deepEqual(await store.hold(last, { ref: "81000001", cents: 1000, ...who(1), client: "a".repeat(64), live: false, until }), { ok: true });
  assert.equal(await store.session("81000001", "cs_test_mockvictim0001"), true);
  for (const half of [{ email: who(1).email, phone: who(2).phone }, { email: who(2).email, phone: who(1).phone }]) {
    assert.deepEqual(await store.hold(last, { ref: "81000002", cents: 1000, ...half, client: "b".repeat(64), live: false, until }), { reason: "held", open: [] });
  }
  assert.deepEqual(await store.hold(last, { ref: "81000003", cents: 1000, ...who(1), client: "b".repeat(64), live: false, until }), { reason: "customer-open", open: [{ ref: "81000001", session_id: "cs_test_mockvictim0001" }] });
  const one = await rule("ONE1");
  assert.deepEqual(await store.hold(one, { ref: "81000004", cents: 1000, ...who(3), client: "a".repeat(64), live: false, until }), { ok: true });
  assert.deepEqual(await store.hold(one, { ref: "81000005", cents: 1000, email: who(3).email, phone: who(4).phone, client: "b".repeat(64), live: false, until }), { reason: "customer-open", open: [] });
  const two = await rule("TWO2");
  assert.deepEqual(await store.hold(two, { ref: "81000006", cents: 1000, ...who(5), client: "d".repeat(64), live: false, until }), { ok: true });
  assert.deepEqual(await store.hold(two, { ref: "81000007", cents: 1000, ...who(6), client: "d".repeat(64), live: false, until }), { reason: "held", open: [] });
  assert.deepEqual(await store.hold(two, { ref: "81000008", cents: 1000, ...who(5), client: "d".repeat(64), live: false, until }), { ok: true }, "the same customer paying again is not held back");
  for (const ref of ["81000006", "81000008"]) assert.equal(await store.release(ref, null, "failed"), true);
  assert.deepEqual(await store.hold(two, { ref: "81000009", cents: 1000, ...who(6), client: "d".repeat(64), live: false, until }), { ok: true });
  delete process.env.CODES_MOCK;
});

await test("T3: a JavaScript Pay whose shown_cents differs answers 409 with fresh options, changed price or changed code and the text with the total shown and the new one, and makes no hold and no Stripe session", async () => {
  process.env.DISCOUNT_CODES = "on";
  fresh();
  const o = await options({ code: "WINTER10" });
  const shown = o.body.price.total_cents;
  fresh();
  const ok = await pay({ code: "WINTER10", shown_cents: String(shown), code_cents: String(o.body.discount.cents), code_version: "3" });
  assert.equal(ok.body.kind, "pay");
  for (const [extra, changed, prep] of [
    [{ code: "WINTER10", shown_cents: String(shown + 1), code_cents: String(o.body.discount.cents), code_version: "3" }, "price", () => {}],
    [{ shown_cents: String(shown + 5) }, "price", () => {}],
    [{ code: "WINTER10", shown_cents: String(shown), code_cents: String(o.body.discount.cents), code_version: "3" }, "code", () => (db.check = () => ({ ...RULE, version: 4, percent: 20 }))],
    [{ code: "WINTER10", shown_cents: String(shown + 100), code_cents: String(o.body.discount.cents), code_version: "2" }, "code", () => {}],
  ]) {
    fresh();
    prep();
    const r = await pay(extra);
    assert.equal(r.status, 409, JSON.stringify(extra));
    const [from, to] = [T.money(Number(extra.shown_cents)), T.money(r.body.price.total_cents)];
    assert.notEqual(from, to);
    assert.deepEqual([r.body.kind, r.body.changed, r.body.text], ["options", changed, T.fill(CODE_COPY.guard[changed], { from, to })]);
    assert.equal(r.body.text, changed === "code" ? `This code changed. The price went from ${from} to ${to}.` : `The price changed from ${from} to ${to}.`);
    assert.ok(Array.isArray(r.body.classes) && r.body.price && r.body.codes === true);
    assert.equal(stripe.sessions.length, 0);
    assert.equal(codeCalls().filter((c) => c.fn === "code_hold").length, 0);
  }
  fresh();
  const tipped = await pay({ code: "WINTER10", tip: "20", shown_cents: String(shown + 1), code_cents: String(o.body.discount.cents), code_version: "3" });
  assert.equal(tipped.body.text, `The price changed from ${T.money(shown + 1)} to ${T.money(tipped.body.price.untipped_cents + tipped.body.price.tips_cents[20])}.`, "both totals of a Pay with a tip carry it");
  const text = decodeURIComponent(tipped.body.whatsapp);
  assert.deepEqual([tipped.status, text.includes("\nCode: WINTER10"), text.includes("Tip"), text.includes(`\nTotal shown: ${T.money(shown)}\n`)], [409, true, false, true], `a 409 to a Pay with a tip gives the page texts of the trip as priced, with the code and no tip: ${text}`);
  fresh();
  const form = await send({ ...JFK, ...ME, code: "WINTER10", shown_cents: "1" }, { json: false });
  assert.equal(form.status, 303, "the no-JavaScript form is not guarded");
  assert.equal(stripe.sessions.length, 1);
});

const GRID = [
  ...["jfk", "lga", "ewr", "teb"].flatMap((ap) => ["sedan", "suv", "premium", "first", "electric"].map((cls) => ({ trip_type: "one", from_text: MAN, to_text: ap, to_id: ap, class: cls }))),
  { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MAN, class: "sprinter", sprinter: "sprinter-limo", meet: "1", flight: "DL 401", tip: "20" },
  { trip_type: "one", from_text: MAN, to_text: "LaGuardia (LGA)", to_id: "lga", class: "premium", return: "1", return_date: day(6), return_time: "18:00", small_dogs: "1", tip: "15" },
  { trip_type: "hour", from_text: MAN, hours: "4", class: "sedan", tip: "20" },
  { trip_type: "hour", from_text: MAN, hours: "6", class: "sprinter", sprinter: "sprinter-executive" },
];
for (const row of GRID) if (row.to_id && !row.to_text.includes(" ")) row.to_text = (await import("../api/_places.mjs")).localById(row.to_id).label;

function seeded(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

await test("T1: for the factory book, the edge books and 200 random valid books, with a percent and a dollar code on the pay grid, line items add up to metadata[total_cents], which equals the total and the amount Stripe returns, the receipt rebuilt from the metadata equals it with the code note, and discount is the only new key", async () => {
  process.env.DISCOUNT_CODES = "on";
  const { withTables } = await import("../api/_book.mjs");
  const air = P.KEYS.filter((k) => k.group === "air");
  const edge = [P.factoryBook(), { ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, null])) }, Object.fromEntries(P.KEYS.map((k) => [k.key, k.min])), Object.fromEntries(P.KEYS.map((k) => [k.key, k.max])), { ...P.factoryBook(), ...Object.fromEntries(air.map((k) => [k.key, k.max])) }];
  const books = [...edge, ...Array.from({ length: 200 }, (_, i) => {
    const rand = seeded(7000 + i);
    return Object.fromEntries(P.KEYS.map((spec) => [spec.key, spec.nullable && rand() < 0.35 ? null : spec.min + Math.floor(rand() * (spec.max - spec.min + 1))]));
  })];
  const rules = [RULE, { ...RULE, code: "SAVE20", kind: "amount", percent: null, amount_cents: 2000 }];
  let sessions = 0;
  for (const [i, book] of books.entries()) {
    if (P.checkBook(book).length) continue;
    process.env.PRICES_LIVE = "on";
    const table = P.tablesOf(book);
    const rows = i < edge.length ? GRID : [GRID[(i * 7) % GRID.length], GRID.at(-1 - (i % 3))];
    for (const row of rows) {
      for (const rule of rules) {
        fresh();
        db.check = () => rule;
        const r = await withTables(table, async () => {
          n += 1;
          const trip = await T.resolveTrip(T.readInput({ passengers: "2", time: "10:00", date: day(4), tip: "0", ...row, ...ME, action: "pay" }), { now: new Date(), env: process.env });
          return { trip, price: T.priceTrip(trip) };
        });
        const done = T.applyCode(r.price, r.trip, rule);
        const params = (await import("../api/_stripe.mjs")).sessionParams(r.trip, done.price, "12345678", T.readSettings(process.env), new Date(), LOCAL);
        let total = 0;
        for (let k = 0; params.has(`line_items[${k}][quantity]`); k++) {
          const amount = Number(params.get(`line_items[${k}][price_data][unit_amount]`));
          assert.ok(Number.isInteger(amount) && amount >= 0);
          total += amount;
        }
        const metadata = Object.fromEntries([...params].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
        assert.equal(String(total), metadata.total_cents, `${i} ${row.class}`);
        assert.equal(total, done.price.total);
        assert.equal(metadata.discount, `${rule.code} ${done.cents}`);
        const rebuilt = T.receipt(metadata, T.readSettings(process.env));
        assert.equal(rebuilt.lines.reduce((sum, line) => sum + line.cents, 0), total);
        assert.equal(rebuilt.notes[0], `Includes ${T.money(done.cents)} off with code ${rule.code}.`);
        sessions++;
      }
    }
  }
  assert.ok(sessions >= 400, String(sessions));
  delete process.env.PRICES_LIVE;
});

await test("D3: the handler end to end with a percent and a dollar code on the pay grid: Stripe's amount equals metadata[total_cents] and the receipt, and the mock mode store prices a code with no database", async () => {
  process.env.DISCOUNT_CODES = "on";
  for (const row of GRID) {
    for (const rule of [RULE, { ...RULE, code: "SAVE20", kind: "amount", percent: null, amount_cents: 2000 }]) {
      fresh();
      db.check = () => rule;
      const r = await pay({ ...row, date: day(4), time: "10:00", passengers: "2", tip: row.tip || "0", code: rule.code });
      assert.equal(r.body.kind, "pay", `${JSON.stringify(row)} ${JSON.stringify(r.body).slice(0, 200)}`);
      const { form, total } = stripe.sessions.at(-1);
      assert.equal(String(total), form.get("metadata[total_cents]"));
      const metadata = Object.fromEntries([...form].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
      assert.equal(T.receipt(metadata, T.readSettings(process.env)).lines.reduce((sum, line) => sum + line.cents, 0), total);
    }
  }
  fresh();
  process.env.BOOK_MOCK = "true";
  delete process.env.STRIPE_SECRET_KEY;
  process.env.CODES_MOCK = JSON.stringify([{ code: "MOCK10", kind: "percent", percent: 10 }]);
  const mock = await pay({ code: "MOCK10" });
  assert.equal(mock.body.kind, "pay");
  assert.match(mock.body.url, /^\/booking-confirmed\?session_id=cs_mock_/);
  const id = new URL(mock.body.url, LOCAL).searchParams.get("session_id");
  const shown = await (await NEW.GET(new Request(`${LOCAL}/api/book?session_id=${id}`, { headers: { accept: "application/json", "sec-fetch-site": "same-origin" } }))).json();
  assert.equal(shown.payment_status, "paid");
  assert.match(shown.notes[0], /^Includes \$\d+\.\d\d off with code MOCK10\.$/, "the booking confirmed page carries the note");
  assert.ok(!shown.notes.some((text) => text.includes("tip")), "with no tip there is no tip note");
  assert.equal(shown.lines.reduce((sum, line) => sum + line.cents, 0), shown.total_cents);
  assert.equal(shown.value_cents, Number(shown.lines.find((line) => line.label === "Fare").cents), "analytics get the paid value after the code");
  delete process.env.BOOK_MOCK;
  delete process.env.CODES_MOCK;
  process.env.STRIPE_SECRET_KEY = KEY;
  fresh();
  const real = await pay({ code: "WINTER10", tip: "20" });
  assert.equal(real.body.kind, "pay");
  const { form, total } = stripe.sessions.at(-1);
  const metadata = Object.fromEntries([...form].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
  const note = `Includes ${T.money(Number(metadata.discount.split(" ")[1]))} off with code WINTER10.`;
  const { bookingLetters } = await import("../api/_mail.mjs");
  const session = { id: "cs_test_codesMailCheck00001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: total, currency: "usd", livemode: false, created: 1796000000, payment_intent: "pi_test_codesmail0001", client_reference_id: metadata.ref, customer_details: { email: ME.email, name: ME.name, phone: null }, metadata };
  const letters = bookingLetters(session, { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } }, 1796000000000);
  assert.deepEqual(letters.map((l) => l.kind), ["customer", "owner"]);
  const tipNote = "The 20% tip is on the fare before the code.";
  assert.deepEqual(T.receipt(metadata, T.readSettings(process.env)).notes.slice(0, 2), [note, tipNote], "the receipt says the tip is on the fare before the code, right after the saving");
  for (const letter of letters) {
    assert.ok(letter.text.includes(note), `${letter.kind} text`);
    assert.ok(letter.text.indexOf(tipNote) > letter.text.indexOf(note), `${letter.kind} text says what the tip is on, after the saving`);
    assert.ok(letter.html.includes(tipNote), `${letter.kind} html`);
    assert.ok(letter.html.includes(note.replace("$", "&#36;")) || letter.html.includes(note), `${letter.kind} html`);
  }
  const lines = T.shownLines(T.receipt(metadata, T.readSettings(process.env)).lines);
  const items = [];
  for (let k = 0; form.has(`line_items[${k}][quantity]`); k++) items.push({ label: form.get(`line_items[${k}][price_data][product_data][name]`), cents: Number(form.get(`line_items[${k}][price_data][unit_amount]`)) });
  assert.deepEqual(lines, items, "the confirmed page and both emails show the same lines as Stripe");
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll codes-handler tests passed");
process.exit(0);
