import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { keyProblem, secretKey, listSessions } from "./_stripe.mjs";
import { portalSettings, rpc, endGuests } from "./_portal.mjs";
import { recordBooking } from "./_portal-ingest.mjs";

const MIN_SECRET = 32;
const LOOKBACK_S = 3 * 86400;
const PAGE = 100;
const MAX_PAGES = 10;
const STRIPE_MS = 8000;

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
      const state = await recordBooking(session, { source: "sweep", settings });
      counts[state] = (counts[state] || 0) + 1;
    }
    after = list.length ? String(list.at(-1).id || "") : "";
    if (result.body.has_more !== true || !after) break;
  }
  return counts;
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
    console.log("portal-sweep", "ended", ended, "of", expired.body.length, "purged", purged ? purged.bookings : "failed", JSON.stringify(imported));
    if (!purged) return json(500, { kind: "error" });
    return json(200, { kind: "done", ended, purged: { bookings: purged.bookings, events: purged.events }, imported });
  } catch {
    console.error("portal-sweep", "handler");
    return json(500, { kind: "error" });
  }
}
