const HOOK = /^https:\/\/api\.vercel\.com\/v1\/integrations\/deploy\/prj_[A-Za-z0-9]{8,64}\/[A-Za-z0-9_-]{6,64}(\?buildCache=(true|false))?$/;
export const HOOK_MS = 15000;
export const DEPLOY_WAIT_MS = 1500;
const REQUEST_CONTEXT = Symbol.for("@vercel/request-context");
export const DEPLOY_GAP_MS = 600000;

export function hookUrl(env = process.env) {
  const url = String(env.VERCEL_DEPLOY_HOOK_URL ?? "").trim();
  return HOOK.test(url) ? url : "";
}

export const pagesFollow = (env = process.env) => hookUrl(env) !== "";

export function deployHook({ env = () => process.env, clock = () => Date.now() } = {}) {
  let sentAt = -Infinity;
  return async function deploy(reason) {
    const vars = env();
    const url = hookUrl(vars);
    if (!url) {
      if (String(vars.VERCEL_DEPLOY_HOOK_URL ?? "").trim()) console.error("pages-deploy", "config");
      return "off";
    }
    if (reason !== "prices" && clock() - sentAt < DEPLOY_GAP_MS) return "waiting";
    sentAt = clock();
    try {
      const res = await fetch(url, { method: "POST", headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(HOOK_MS) });
      await res.arrayBuffer().catch(() => null);
      if (!res.ok) {
        console.error("pages-deploy", reason, res.status);
        return "failed";
      }
      console.log("pages-deploy", reason, "sent");
      return "sent";
    } catch {
      console.error("pages-deploy", reason, "no-answer");
      return "failed";
    }
  };
}

export const deployPages = deployHook();

export function deploySoon(reason, { deploy = deployPages, ms = DEPLOY_WAIT_MS } = {}) {
  const work = Promise.resolve().then(() => deploy(reason)).catch(() => "failed");
  try {
    const context = globalThis[REQUEST_CONTEXT] && typeof globalThis[REQUEST_CONTEXT].get === "function" ? globalThis[REQUEST_CONTEXT].get() : null;
    if (context && typeof context.waitUntil === "function") context.waitUntil(work);
  } catch {
    console.error("pages-deploy", "context");
  }
  let timer;
  const pause = new Promise((resolve) => {
    timer = setTimeout(resolve, ms, "waiting");
  });
  return Promise.race([work, pause]).finally(() => clearTimeout(timer));
}
