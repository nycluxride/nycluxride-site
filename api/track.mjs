import { clientBudget, instanceBudget, readBody } from "./_http.mjs";
import { portalSettings, rpc } from "./_portal.mjs";
import { TRACKER_KEY, keyHash, pointOf } from "./_tracker.mjs";

const MAX_BODY = 2048;
const CALL_MS = 5000;
const PER_KEY = 240;
const PER_CLIENT = 600;
const WRONG_PER_CLIENT = 20;
const WRONG_PER_INSTANCE = 200;
const KNOWN_MS = 600000;
const KNOWN_MAX = 500;
const good = new Map();

const answer = (status, headers = {}) => new Response(null, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
const busy = () => answer(429, { "Retry-After": "30" });
const refused = () => answer(401, { "WWW-Authenticate": 'Bearer realm="tracker"' });

function note(code) {
  if (instanceBudget(`track-note ${code}`, 1)) console.error("track", code);
}

const known = (hash) => (good.get(hash) || 0) > Date.now() - KNOWN_MS;

function remember(hash) {
  good.delete(hash);
  good.set(hash, Date.now());
  if (good.size > KNOWN_MAX) good.delete(good.keys().next().value);
}

function wrong(request) {
  const ok = clientBudget(request, "track-wrong", WRONG_PER_CLIENT);
  note("key");
  return ok ? refused() : busy();
}

const shut = (request) => !clientBudget(request, "track-wrong", WRONG_PER_CLIENT, false) || !instanceBudget("track-wrong", WRONG_PER_INSTANCE, false);

export async function POST(request) {
  try {
    if (request.headers.get("origin") !== null || request.headers.get("sec-fetch-site") !== null) return answer(403);
    if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return answer(413);
    if ((request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") return answer(415);
    if (!clientBudget(request, "track", PER_CLIENT)) return busy();
    const settings = portalSettings();
    if (settings.off || settings.bad) return answer(503);
    const body = await readBody(request, MAX_BODY);
    if (body === null) return answer(413);
    const form = new URLSearchParams(body);
    const key = form.get("id") || "";
    if (!TRACKER_KEY.test(key)) return wrong(request);
    if (form.has("notificationToken")) return answer(200);
    const hash = keyHash(key);
    if (!known(hash) && shut(request)) return busy();
    if (!instanceBudget(`track ${hash}`, PER_KEY)) return busy();
    const point = pointOf(form);
    if (!point) note("shape");
    const result = await rpc(settings, "tracker_point", {
      p_hash: hash, p_taken: point ? new Date(point.at * 1000).toISOString() : null, p_lat: point ? point.lat : null, p_lng: point ? point.lng : null, p_acc: point ? point.acc : null,
    }, null, CALL_MS);
    if (!result.ok) {
      note(`database ${result.status}`);
      return answer(503);
    }
    if (result.body === null) {
      instanceBudget("track-wrong", WRONG_PER_INSTANCE);
      return wrong(request);
    }
    if (!result.body.ended) remember(hash);
    return answer(200);
  } catch {
    note("handler");
    return answer(500);
  }
}

export const GET = () => answer(405, { Allow: "POST" });
