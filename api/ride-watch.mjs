import { json } from "./_http.mjs";
import { cronAllowed } from "./_seo.mjs";
import { portalSettings } from "./_portal.mjs";
import { watchMails } from "./_watch.mjs";
import { detailsMails } from "./_details.mjs";
import { stepNotices, stepTexts } from "./_notices.mjs";

const MIN_SECRET = 32;
const TROUBLE = ["fault", "error", "retry", "failed", "unsure"];

async function part(name, run) {
  try {
    return await run();
  } catch {
    console.error("ride-watch", name);
    return { fault: "handler" };
  }
}

export async function GET(request) {
  if (!cronAllowed(request, MIN_SECRET)) return json(401, { kind: "unauthorized" });
  const settings = portalSettings();
  if (settings.off) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (settings.bad) {
    console.error("portal-config");
    return json(500, { kind: "error" });
  }
  const notices = await part("notices", () => stepNotices(settings));
  const watch = await part("watch", () => watchMails(settings));
  const details = await part("details", () => detailsMails(settings));
  const texts = await part("texts", () => stepTexts(settings));
  if (watch.due || Object.keys(notices).length || Object.keys(texts).length || Object.keys(details).some((name) => name !== "off")) console.log("ride-watch", JSON.stringify({ watch, details, notices, texts }));
  const bad = watch.fault !== undefined || watch.sent < watch.due || TROUBLE.some((name) => details[name] !== undefined || notices[name] !== undefined || texts[name] !== undefined);
  return bad ? json(500, { kind: "error" }) : json(200, { kind: "done", watch });
}
