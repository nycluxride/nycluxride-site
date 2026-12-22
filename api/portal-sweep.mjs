import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { keyProblem, secretKey, listSessions, retrieveSession, updateMetadata } from "./_stripe.mjs";
import { portalSettings, rpc, endGuests } from "./_portal.mjs";
import { recordBooking } from "./_portal-ingest.mjs";
import { snapshotVersion, pricesLive, fillBook, tablesOf, FACTORY_BOOK, KEYS } from "./_prices.mjs";
import { rateModel, llmsBlock } from "./_rates-page.mjs";
import { SNAPSHOT } from "./_prices-snapshot.mjs";
import { deployPages } from "./_deploy.mjs";
import { isDifference, differencePaid, priceSweep, pricesOn } from "./_price-steps.mjs";
import { overlay } from "./_edits.mjs";
import { manualView } from "./_manual.mjs";
import { moveChanges } from "./_mail.mjs";
import { calendarSettings, moveEvents } from "./_calendar.mjs";
import { addressesFor } from "./_addresses.mjs";

const MIN_SECRET = 32;
const LOOKBACK_S = 3 * 86400;
const PAGE = 100;
const MAX_PAGES = 10;
const STRIPE_MS = 8000;
const HOLD_GRACE_MS = 3600000;

export async function reconcile(settings, key, now = Date.now()) {
  const seconds = Math.floor(now / 1000);
  const query = { status: "complete", "created[gte]": String(seconds - LOOKBACK_S), limit: String(PAGE) };
  const counts = { created: 0, saved: 0, skip: 0, failed: 0, rejected: 0 };
  let after = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await listSessions(after ? { ...query, starting_after: after } : query, key, STRIPE_MS);
    const list = result.ok && result.body && Array.isArray(result.body.data) ? result.body.data : null;
    if (!list) return { ...counts, list: result.status };
    for (const session of list) {
      if (!session || session.payment_status !== "paid") continue;
      if (isDifference(session)) {
        counts.difference = (counts.difference || 0) + ((await differencePaid(session, settings)) === 200 ? 1 : 0);
        continue;
      }
      const state = await recordBooking(session, { source: "sweep", settings });
      counts[state] = (counts[state] || 0) + 1;
    }
    after = list.length ? String(list.at(-1).id || "") : "";
    if (result.body.has_more !== true || !after) break;
  }
  return counts;
}

export async function syncEdits(settings, oidc = "") {
  const due = await rpc(settings, "edits_unsynced", {});
  if (!due.ok || !Array.isArray(due.body)) {
    console.error("ride-edit-sweep", due.status);
    return { failed: due.status };
  }
  const key = keyProblem() ? "" : secretKey();
  const calendar = calendarSettings();
  let synced = 0;
  for (const item of due.body) {
    const rows = await rpc(settings, "ride_overlay", { p_ids: `{${item.id}}` });
    const row = rows.ok && Array.isArray(rows.body) ? rows.body[0] : null;
    if (row && item.manual) {
      const moved = calendar.off ? "done" : calendar.bad ? "failed" : await moveEvents(calendar, moveChanges(manualView({ ...row, pay_method: item.pay }), row.v), oidc, item.ref);
      if (!["done", "permanent"].includes(moved)) continue;
      const done = await rpc(settings, "edit_synced", { p_booking: item.id, p_version: row.v });
      if (item.calendar_due) await rpc(settings, "calendar_done", { p_booking: item.id });
      if (done.ok) synced += 1;
      continue;
    }
    if (!row || !key) continue;
    const read = await retrieveSession(item.session, key, 5000);
    if (!read.ok || !read.body) continue;
    const flagged = item.live === false || (read.body.metadata && read.body.metadata.edited === "1") ? true : (await updateMetadata("checkout/sessions", item.session, { edited: "1" }, key, `nlr-edited-${item.session}`, 5000)).ok;
    const moved = calendar.off ? "done" : calendar.bad ? "failed" : await moveEvents(calendar, moveChanges(overlay(read.body, row), row.v), oidc, item.ref);
    if (!flagged || !["done", "permanent"].includes(moved)) continue;
    const done = await rpc(settings, "edit_synced", { p_booking: item.id, p_version: row.v });
    if (done.ok) synced += 1;
  }
  return { due: due.body.length, synced };
}

export async function releaseHolds(settings, imported, now = Date.now()) {
  if (!imported || imported.skipped || imported.list !== undefined || imported.failed) return "waiting";
  const result = await rpc(settings, "code_sweep", { p_before: new Date(now - HOLD_GRACE_MS).toISOString() });
  if (!result.ok || !result.body || !Number.isInteger(result.body.released)) {
    console.error("code-sweep", result.status);
    return "failed";
  }
  return result.body.released;
}

const PAGES_HOUR = 10;
const nyHour = (at) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(at));
const bookOf = (data) => (data && data.book && typeof data.book === "object" ? fillBook(data.book) : FACTORY_BOOK);
const llmsOf = async (book) => llmsBlock(await rateModel(tablesOf(book)));

export async function snapshotCheck(settings, snapshot = SNAPSHOT, now = new Date()) {
  if (!pricesLive()) return null;
  const result = await rpc(settings, "price_book", {});
  const version = result.ok && result.body && Number.isInteger(result.body.version) ? result.body.version : null;
  if (version === null) {
    console.error("prices-snapshot-check", result.status);
    return null;
  }
  const kept = snapshotVersion(snapshot);
  if (version > kept) console.error("prices-snapshot-old", version, kept);
  const live = bookOf(result.body);
  const shipped = bookOf(snapshot);
  const behind = KEYS.some((spec) => spec.pages && live[spec.key] !== shipped[spec.key]) || (await llmsOf(live)) !== (await llmsOf(shipped));
  if (behind && nyHour(now) === PAGES_HOUR) console.error("prices-pages-behind", version);
  return { version, snapshot: kept, ...(behind && { pages: "behind", deploy: await deployPages("sweep") }) };
}

export async function GET(request) {
  if (!cronAllowed(request, MIN_SECRET)) return json(401, { kind: "unauthorized" });
  try {
    const settings = portalSettings();
    if (settings.off) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    if (settings.bad) {
      console.error("portal-config");
      return json(500, { kind: "error" });
    }
    const swept = await rpc(settings, "position_sweep", {});
    const positions = swept.ok && Number.isInteger(swept.body) ? swept.body : "failed";
    if (positions === "failed") console.error("portal-positions", swept.status);
    const expired = await rpc(settings, "expired_guests", {});
    if (!expired.ok || !Array.isArray(expired.body)) {
      console.error("portal-sweep", expired.status);
      return json(500, { kind: "error" });
    }
    const ended = await endGuests(settings, expired.body, "expired");
    const purge = await rpc(settings, "purge_old_bookings", {});
    const purged = purge.ok && purge.body && Array.isArray(purge.body.revoke) ? purge.body : null;
    if (purged) await endGuests(settings, purged.revoke, "expired");
    else console.error("portal-purge", purge.status);
    const problem = keyProblem();
    const imported = problem ? { skipped: problem } : await reconcile(settings, secretKey());
    const holds = await releaseHolds(settings, imported);
    const edits = await syncEdits(settings, request.headers.get("x-vercel-oidc-token") || "");
    const prices = pricesOn() ? await priceSweep(settings) : { off: true };
    const addresses = await addressesFor(settings, { stripe: false });
    console.log("portal-sweep", "ended", ended, "of", expired.body.length, "purged", purged ? purged.bookings : "failed", "positions", positions, JSON.stringify(imported), "released", holds, "edits", JSON.stringify(edits), "prices", JSON.stringify(prices), "addresses", addresses);
    await snapshotCheck(settings);
    if (!purged) return json(500, { kind: "error" });
    return json(200, { kind: "done", ended, purged: { bookings: purged.bookings, events: purged.events }, positions, imported });
  } catch {
    console.error("portal-sweep", "handler");
    return json(500, { kind: "error" });
  }
}
