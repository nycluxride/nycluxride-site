import { createHash } from "node:crypto";
import { CONTACT, DESCRIPTOR_CODES } from "./_rates.mjs";
import { MAIL, CHECKOUT } from "./_copy.mjs";
import { fill, money, shortPlace } from "./_trip.mjs";
import { zoneOf } from "./_edits.mjs";
import { keyProblem, stripeKey, liveKey, encodeForm, createSession, createRefund, listRefunds, readList, retrieveSession, expireSession } from "./_stripe.mjs";
import { mailLetter, mailOwners, textOf, htmlOf } from "./_mail.mjs";
import { rpc } from "./_portal.mjs";

export const pricesOn = (env = process.env) => String(env.RIDE_PRICES || "").trim() === "on";

const ZONE = "America/New_York";
const STRIPE_MS = 5000;
const LINK_S = 86400 - 600;
const STUCK_LINK_MS = 10 * 60000;
const RETRY_REFUND_MS = 24 * 3600000;
const SESSION_ID = /^cs_(live|test)_[A-Za-z0-9]{10,200}$/;
const REFUND_ID = /^re_[A-Za-z0-9]{6,200}$/;
const INTENT = /^pi_[A-Za-z0-9_]{6,200}$/;
const WHOLE = /^[1-9]\d{0,12}$/;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const PERMISSION = [401, 403];
const UNTIL = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const metaOf = (object) => (object && object.metadata && typeof object.metadata === "object" ? object.metadata : {});
export const isDifference = (session) => metaOf(session).kind === "difference";
export const isPriceRefund = (refund) => metaOf(refund).kind === "price-change";
const DEAD = ["failed", "canceled"];
const live = (r) => r && !DEAD.includes(r.status) && Number.isInteger(r.amount) && r.amount > 0;
const liveCents = (list) => list.filter(live).reduce((sum, r) => sum + r.amount, 0);
const codeOf = (body) => {
  const raw = body && body.error && typeof body.error.code === "string" ? body.error.code : body && body.error && typeof body.error.type === "string" ? body.error.type : "stripe";
  return /^[a-z_-]{2,60}$/.test(raw) ? raw : "stripe";
};

export function readiness(booking) {
  if (keyProblem()) return "no-key";
  if (liveKey() !== (booking.livemode === true)) return "test-booking";
  return "";
}

export function descriptorOf(booking) {
  const code = booking.service === "hourly" ? DESCRIPTOR_CODES.hourly : booking.service === "airport" && booking.airport && DESCRIPTOR_CODES[booking.airport] ? DESCRIPTOR_CODES[booking.airport] : DESCRIPTOR_CODES.distance;
  const [, month, day] = DAY.format(new Date(booking.pickup_at)).split("-");
  return `${code} ${MONTHS[Number(month) - 1]}${day}`;
}

export function differenceParams({ ref, cents, price, paid, email, suffix, booking, step, payment, origin, manual = false, now = Date.now() }) {
  const metadata = { kind: "difference", ref, booking, step: String(step), payment: String(payment), price_cents: String(price), before_cents: String(paid) };
  const name = manual ? `Ride for trip ${ref}` : `Ride change for trip ${ref}`;
  const description = !manual ? `New price ${money(price)}. Paid before ${money(paid)}.` : paid ? `Price ${money(price)}. Paid before ${money(paid)}.` : `Price ${money(price)}.`;
  return encodeForm({
    mode: "payment",
    ui_mode: "hosted_page",
    submit_type: "pay",
    customer_creation: "always",
    allowed_payment_method_types: ["card"],
    adaptive_pricing: { enabled: false },
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: cents, product_data: { name, description } } }],
    customer_email: email || undefined,
    consent_collection: { terms_of_service: "required", payment_method_reuse_agreement: { position: "auto" } },
    custom_text: { terms_of_service_acceptance: { message: CHECKOUT.terms } },
    payment_intent_data: { setup_future_usage: "off_session", receipt_email: email || undefined, description: name, statement_descriptor_suffix: suffix, metadata },
    metadata,
    client_reference_id: ref,
    expires_at: Math.floor(now / 1000) + LINK_S,
    success_url: `${origin}/portal/paid`,
  });
}

const letterId = (kind, seed) => `${kind}.${createHash("sha256").update(`${kind} ${seed}`).digest("hex").slice(0, 32)}`;

export const rideLine = (b) => fill(MAIL.lead, { when: UNTIL.format(new Date(b.pickup_at)), from: shortPlace(b.from_text, zoneOf(b, "from", b.ends || {})), ref: b.ref });

function riderLetter(kind, { to, name, test, subject, preheader, heading, ride = "", lead, button = null, note = "", seed }) {
  const title = `${test ? MAIL.test : ""}${subject}`;
  const blocks = [{ preheader }, ...(test ? [{ notice: MAIL.testNote }] : []), { h1: heading }, ...(ride ? [{ lead: ride }] : []), { p: lead }, ...(button ? [{ button }] : []), ...(note ? [{ p: note }] : []), { help: true }, { footer: true }];
  return { kind, to: [{ name: name || "", address: to }], replyTo: { name: MAIL.brand, address: CONTACT.email }, subject: title, text: textOf(blocks), html: htmlOf(title, blocks), id: letterId(kind, seed) };
}

export function payLetter({ to, name, test, ref, ride, price, paid, owed, url, payment, until }) {
  const P = MAIL.pay;
  return riderLetter("pay", {
    to, name, test, subject: fill(P.subject, { ref }), preheader: fill(P.preheader, { owed: money(owed), ref }), heading: P.heading, ride,
    lead: fill(P.lead, { price: money(price), paid: money(paid) }), button: [fill(P.button, { owed: money(owed) }), url], note: fill(P.note, { until: UNTIL.format(new Date(until)) }), seed: `pay ${payment}`,
  });
}

export function refundLetter({ to, name, test, ref, amount, seed }) {
  const R = MAIL.refund;
  return riderLetter("refund", { to, name, test, subject: fill(R.subject, { ref }), preheader: fill(R.preheader, { amount: money(amount) }), heading: R.heading, lead: fill(R.lead, { amount: money(amount) }), seed });
}

const service = async (settings, fn, args) => {
  const result = await rpc(settings, fn, args);
  if (!result.ok) console.error("price-rpc", fn, result.status, (result.body && result.body.code) || "");
  return result;
};

const keepRide = (why) => (why === "auto-off" ? "To refund the card and keep the ride, turn Automatic on and set the price again." : why === "stripe-permission" ? "To refund the card and keep the ride, ask Ali to add Refunds to the Stripe key, then turn Automatic on and set the price again." : "To refund the card and keep the ride, set the price again, or ask Ali to check the Stripe key.");
const WHOLE_CARD = "A Stripe refund of the whole card payment cancels the booking.";

async function notSent(settings, failed, why) {
  if (!failed || !failed.first) return;
  const kind = failed.kind === "link" ? "pay link" : "refund";
  const owed = why !== "not-needed";
  const whole = failed.kind !== "link" && failed.whole === true && owed;
  const first = why === "stripe-permission" ? "Stripe said no. Nothing was charged or refunded." : why === "auto-off" ? "Automatic is off, so the refund was not sent. Nothing was refunded." : !owed ? "The rider is no longer owed this refund, so it was not sent." : "Stripe did not take it. Nothing was charged or refunded.";
  const next = failed.kind === "link" ? "Set the price again to send a new pay link, or ask Ali to check the Stripe key." : !owed ? "Nothing more was refunded." : whole ? keepRide(why) : why === "auto-off" ? `Refund ${money(failed.cents)} in Stripe, or turn Automatic on and set the price again.` : `Refund ${money(failed.cents)} in Stripe, or ask Ali to check the Stripe key.`;
  const lines = [first, ...(failed.auto_off ? ["Automatic is now off."] : []), ...(failed.told ? ["The rider was emailed that this refund is on its way. Call or text the rider."] : []), next, ...(whole ? [WHOLE_CARD] : [])];
  await mailOwners({ kind: "price-fail", subject: `Trip ${failed.ref}: ${kind} not sent`, who: "Portal", at: new Date().toISOString(), lines, ref: `price-fail-${failed.ref}-${why}-${failed.cents}-${Date.now()}` });
}

export async function failPayment(settings, payment, code, live = null) {
  const result = await service(settings, "price_failed", { p_payment: payment, p_code: code, ...(Number.isInteger(live) && { p_live: live }) });
  if (result.ok && result.body && result.body.auto_off) console.error("price-off", result.body.ref, code);
  if (result.ok) await notSent(settings, result.body, code);
  return result.ok ? result.body : null;
}

export async function sendLink(settings, plan, send, { origin, now = Date.now() } = {}) {
  const key = stripeKey();
  if (!key) return { payment: send.payment, state: "sending" };
  const params = differenceParams({ ref: plan.ref, cents: send.cents, price: plan.price, paid: plan.paid, email: plan.rider_email, suffix: plan.suffix, booking: plan.session, step: plan.step, payment: send.payment, origin, manual: plan.manual === true, now });
  const made = await createSession(params, key, `nlr-diff-${send.payment}-${send.n || 1}`, STRIPE_MS);
  console.log("price-link", plan.ref, send.payment, made.status);
  if (made.ok && made.body && SESSION_ID.test(String(made.body.id || "")) && typeof made.body.url === "string" && /^https:\/\/checkout\.stripe\.com\//.test(made.body.url)) {
    const expires = Number.isInteger(made.body.expires_at) ? new Date(made.body.expires_at * 1000).toISOString() : new Date(now + LINK_S * 1000).toISOString();
    const saved = await service(settings, "price_link", { p_payment: send.payment, p_session: made.body.id, p_url: made.body.url, p_expires: expires, p_n: send.n || 1 });
    if (!saved.ok) return { payment: send.payment, state: "sending" };
    if (saved.body !== true) {
      await expireSession(made.body.id, key, STRIPE_MS);
      return { payment: send.payment, state: "replaced" };
    }
    const mailed = plan.rider_email && plan.manual !== true ? await mailLetter(payLetter({ to: plan.rider_email, name: plan.rider_name, test: plan.livemode === false, ref: plan.ref, ride: plan.ride, price: plan.price, paid: plan.paid, owed: send.cents, url: made.body.url, payment: send.payment, until: expires }), `pay-${send.payment}`) : "none";
    await service(settings, "price_mailed", { p_payment: send.payment, p_mailed: mailed });
    return { payment: send.payment, state: "open", url: made.body.url, mailed };
  }
  if (PERMISSION.includes(made.status)) return { payment: send.payment, state: "failed", code: "stripe-permission", ...(await failPayment(settings, send.payment, "stripe-permission")) };
  if (made.status >= 400 && made.status < 500 && made.status !== 409 && made.status !== 429) return { payment: send.payment, state: "failed", code: codeOf(made.body), ...(await failPayment(settings, send.payment, codeOf(made.body))) };
  return { payment: send.payment, state: "sending" };
}

export async function sendRefund(settings, plan, send) {
  const key = stripeKey();
  if (!key) return { payment: send.payment, state: "sending" };
  const params = encodeForm({ payment_intent: send.intent, amount: send.cents, reason: "requested_by_customer", metadata: { kind: "price-change", ref: plan.ref, step: String(plan.step), payment: String(send.payment) }, expand: ["charge"] });
  const made = await createRefund(params, key, `nlr-refund-${send.payment}`, STRIPE_MS);
  console.log("price-refund", plan.ref, send.payment, made.status);
  if (made.ok && made.body && REFUND_ID.test(String(made.body.id || ""))) return refunded(settings, send.payment, made.body);
  if (PERMISSION.includes(made.status)) return { payment: send.payment, state: "failed", code: "stripe-permission", ...(await failPayment(settings, send.payment, "stripe-permission")) };
  if (made.status >= 400 && made.status < 500 && made.status !== 409 && made.status !== 429) return { payment: send.payment, state: "failed", code: codeOf(made.body), ...(await failPayment(settings, send.payment, codeOf(made.body))) };
  return { payment: send.payment, state: "sending", status: made.status };
}

async function refunded(settings, payment, refund, live = null) {
  if (refund.status === "failed" || refund.status === "canceled") return { payment, state: "failed", code: "refund-failed", ...(await failPayment(settings, payment, "refund-failed", live)) };
  const charge = refund.charge && typeof refund.charge === "object" && Number.isInteger(refund.charge.amount_refunded) ? refund.charge.amount_refunded : null;
  const saved = await service(settings, "price_refunded", { p_payment: payment, p_refund: refund.id, p_charge_refunded: charge });
  return saved.ok ? { payment, state: "refunded", cents: saved.body.cents, first: saved.body.first, booking: saved.body } : { payment, state: "sending" };
}

export async function sendPlan(settings, plan, { origin } = {}) {
  const out = [];
  for (const send of plan.send || []) out.push(send.kind === "link" ? await sendLink(settings, plan, send, { origin }) : await sendRefund(settings, plan, send));
  const told = out.filter((item) => item.state === "refunded" && item.first);
  const back = told.reduce((sum, item) => sum + item.cents, 0);
  if (back > 0 && plan.rider_email) out.mailed = await mailLetter(refundLetter({ to: plan.rider_email, name: plan.rider_name, test: plan.livemode === false, ref: plan.ref, amount: back, seed: `refund ${plan.step}` }), `refund-${plan.step}`);
  if (out.mailed) for (const item of told) await service(settings, "price_mailed", { p_payment: item.payment, p_mailed: out.mailed });
  return out;
}

export async function closeLink(settings, link) {
  const key = stripeKey();
  if (!key || !link.stripe_id) return "busy";
  const shut = await expireSession(link.stripe_id, key, STRIPE_MS);
  if (shut.ok) {
    await service(settings, "price_link_closed", { p_payment: link.id, p_state: "replaced" });
    return "closed";
  }
  if (shut.status === 400 || shut.status === 404) {
    const read = await retrieveSession(link.stripe_id, key, STRIPE_MS);
    if (read.ok && read.body && read.body.payment_status === "paid") return (await differencePaid(read.body, settings)) === 200 ? "paid" : "busy";
    if (read.status === 404 || (read.ok && read.body && read.body.status === "expired")) {
      await service(settings, "price_link_closed", { p_payment: link.id, p_state: "replaced" });
      return "closed";
    }
  }
  return "busy";
}

export async function differencePaid(session, settings) {
  const m = metaOf(session);
  if (!WHOLE.test(String(m.payment || "")) || session.mode !== "payment" || session.currency !== "usd" || !Number.isInteger(session.amount_total) || session.amount_total <= 0 || session.payment_status !== "paid") {
    console.error("price-paid", "shape");
    return 200;
  }
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent && session.payment_intent.id;
  const result = await rpc(settings, "price_paid", { p_payment: Number(m.payment), p_session: session.id, p_intent: INTENT.test(intent || "") ? intent : null, p_cents: session.amount_total, p_live: session.livemode === true });
  if (!result.ok) {
    console.error("price-paid", result.status, (result.body && result.body.code) || "");
    return result.status >= 400 && result.status < 500 && ![401, 403, 408, 429].includes(result.status) ? 200 : 503;
  }
  if (result.body && result.body.first) await mailOwners({ kind: "price-paid", subject: `Trip ${result.body.ref}: rider paid ${money(result.body.cents)}`, who: "Rider", at: new Date().toISOString(), lines: ["The rider paid the pay link."], ref: `paid-${result.body.booking}-${m.payment}` });
  return 200;
}

export async function differenceExpired(session, settings) {
  const m = metaOf(session);
  if (!WHOLE.test(String(m.payment || ""))) return 200;
  const result = await rpc(settings, "price_link_closed", { p_payment: Number(m.payment), p_state: "expired" });
  if (result.ok || (result.status >= 400 && result.status < 500 && ![401, 403, 408, 429].includes(result.status))) return 200;
  console.error("price-expired", result.status);
  return 503;
}

export async function differenceRefunded(charge, settings) {
  const result = await rpc(settings, "price_charge_refunded", { p_intent: charge.payment_intent, p_charge_refunded: charge.amount_refunded });
  if (result.ok && result.body && result.body.found === false) {
    console.error("price-charge-refunded", "not-paid");
    return 503;
  }
  if (result.ok) return 200;
  console.error("price-charge-refunded", result.status);
  return result.status >= 400 && result.status < 500 && ![401, 403, 408, 429].includes(result.status) ? 200 : 503;
}

export async function refundedNow(charge, key, settings) {
  const event = { cents: charge.amount_refunded, change: null };
  if (settings.off || settings.bad) return event;
  const listed = await listRefunds(charge.payment_intent, key, STRIPE_MS);
  if (PERMISSION.includes(listed.status)) return event;
  if (!listed.ok || !listed.body || !Array.isArray(listed.body.data)) {
    console.error("refund-list", listed.status);
    return null;
  }
  if (listed.body.has_more === true) return event;
  const list = listed.body.data;
  if (list.filter((r) => r && Number.isInteger(r.amount) && r.amount > 0).reduce((sum, r) => sum + r.amount, 0) < charge.amount_refunded) {
    console.error("refund-list", "behind");
    return null;
  }
  const cents = Math.min(charge.amount, liveCents(list));
  const [newest] = list.filter(live);
  return { cents, change: cents >= charge.amount && newest && isPriceRefund(newest) ? cents : Math.min(charge.amount, liveCents(list.filter(isPriceRefund))) };
}

export async function refundFailed(refund, settings) {
  if (!refund || !REFUND_ID.test(String(refund.id || "")) || !isPriceRefund(refund)) return 200;
  const result = await rpc(settings, "price_refund_failed", { p_refund: refund.id });
  if (!result.ok) {
    console.error("price-refund-failed", result.status);
    return result.status >= 400 && result.status < 500 ? 200 : 503;
  }
  if (result.body && result.body.first) await notSent(settings, { ...result.body, kind: "refund" }, "refund-failed");
  return 200;
}

export async function probe(key, now = Date.now()) {
  const [refunds, sessions, write] = await Promise.all([readList("refunds", key, STRIPE_MS), readList("checkout/sessions", key, STRIPE_MS), createRefund(new URLSearchParams(), key, `nlr-refund-probe-${now}`, STRIPE_MS)]);
  console.log("price-probe", refunds.status, sessions.status, write.status);
  if ([refunds, sessions, write].some((result) => PERMISSION.includes(result.status))) return "no-refunds";
  return refunds.ok && sessions.ok && write.status === 400 ? "" : "stripe-down";
}

export async function priceSweep(settings, now = Date.now()) {
  const key = stripeKey();
  if (!key) return { skipped: true };
  const work = await rpc(settings, "price_work", {});
  if (!work.ok || !Array.isArray(work.body)) {
    console.error("price-sweep", work.status);
    return { failed: work.status };
  }
  const counts = { links: 0, refunds: 0, expired: 0, failed: 0, closed: 0 };
  for (const item of work.body) {
    const age = now - Date.parse(item.created_at);
    if (item.kind === "link" && item.state === "sending") {
      if (item.refunded) {
        if ((await service(settings, "price_link_closed", { p_payment: item.payment, p_state: "replaced" })).ok) counts.closed += 1;
      } else if (age > STUCK_LINK_MS) {
        await failPayment(settings, item.payment, "timeout");
        counts.failed += 1;
      }
    } else if (item.kind === "link" && item.state === "open" && item.refunded) {
      if ((await closeLink(settings, { id: item.payment, stripe_id: item.stripe_id })) !== "busy") counts.closed += 1;
    } else if (item.kind === "link" && item.state === "open") {
      const read = item.stripe_id ? await retrieveSession(item.stripe_id, key, STRIPE_MS) : null;
      const status = read && read.ok && read.body ? read.body.status : "";
      if (read && read.ok && read.body && read.body.payment_status === "paid") await differencePaid(read.body, settings);
      else if (!read || read.status === 404 || status === "expired" || (status === "open" && (await expireSession(item.stripe_id, key, STRIPE_MS)).ok)) await service(settings, "price_link_closed", { p_payment: item.payment, p_state: "expired" });
      counts.expired += 1;
    } else if (item.kind === "refund" && item.state === "sending" && INTENT.test(item.intent || "")) {
      const listed = await listRefunds(item.intent, key, STRIPE_MS);
      const data = listed.ok && listed.body && Array.isArray(listed.body.data) ? listed.body.data : null;
      const found = data ? data.find((r) => metaOf(r).payment === String(item.payment)) : null;
      const owed = ![item.paid_cents, item.agreed_cents, item.waiting_cents].every(Number.isInteger) || item.paid_cents - item.agreed_cents >= item.waiting_cents;
      const uncounted = Boolean(data) && Number.isInteger(item.charge_refunded_cents) && data.some((r) => live(r) && !metaOf(r).payment) && liveCents(data) > item.charge_refunded_cents;
      const why = found ? "" : PERMISSION.includes(listed.status) ? "stripe-permission" : listed.status === 404 ? "resource_missing" : !listed.ok ? "" : !owed ? "not-needed" : age >= RETRY_REFUND_MS ? "timeout" : uncounted ? "" : item.auto !== true ? "auto-off" : "";
      const done = found ? await refunded(settings, item.payment, found, listed.body.has_more === true ? null : liveCents(data)) : listed.ok && !why && !uncounted ? await sendRefund(settings, { ref: item.ref, step: item.step }, { payment: item.payment, cents: item.cents, intent: item.intent }) : null;
      if (why) await failPayment(settings, item.payment, why);
      else if (!found && done && done.state === "sending" && done.status >= 500) await failPayment(settings, item.payment, "stripe");
      const who = done && done.state === "refunded" && done.first ? done.booking : null;
      if (who && who.rider_email) await service(settings, "price_mailed", { p_payment: item.payment, p_mailed: await mailLetter(refundLetter({ to: who.rider_email, name: who.rider_name, test: who.livemode === false, ref: who.ref, amount: who.cents, seed: `refund payment ${item.payment}` }), `refund-${item.payment}`) });
      counts.refunds += 1;
    }
  }
  return counts;
}
