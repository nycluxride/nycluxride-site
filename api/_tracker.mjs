import { createHash, randomBytes } from "node:crypto";
import { instanceBudget } from "./_http.mjs";

export const TRACKER_OPS = ["ride-tracker", "ride-tracker-other"];
export const TRACKER_CODES = ["tracker-off", "tracker-limit", "bad-tracker", "tracker-needed"];
export const TRACKER_PATH = "/api/track";
export const TRACKER_KEY = /^d1\.[A-Za-z0-9_-]{43}$/;

const APP = "org.traccar.client";
const PLAY = `https://play.google.com/store/apps/details?id=${APP}`;
const ACCURACY = { iphone: "highest", android: "highest" };
const PER_MINUTE = 5;
const APP_SETTINGS = { interval: "30", distance: "0", angle: "0", heartbeat: "0", stop_detection: "false", buffer: "true", wakelock: "false" };

export const newKey = () => `d1.${randomBytes(32).toString("base64url")}`;
export const withTracker = (ask) => ({ ...(ask || { check: false }), tracker: true });
export const keyHash = (key) => createHash("sha256").update(key).digest("hex");

export function setupLink(key, origin, phone) {
  const query = new URLSearchParams({ url: `${origin}${TRACKER_PATH}`, id: key, accuracy: ACCURACY[phone], ...APP_SETTINGS });
  return phone === "android" ? `intent://config?${query}#Intent;scheme=${APP};package=${APP};S.browser_fallback_url=${encodeURIComponent(PLAY)};end` : `${APP}://config?${query}`;
}

const real = (value, low, high) => {
  if (typeof value !== "string" || !/^-?\d{1,12}(\.\d{1,20})?(e-?\d{1,3})?$/i.test(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= low && n <= high ? n : null;
};

export function pointOf(form) {
  const point = { lat: real(form.get("lat"), -90, 90), lng: real(form.get("lon"), -180, 180), acc: real(form.get("accuracy"), 0, 10000), at: real(form.get("timestamp"), 1, 9999999999) };
  return Object.values(point).includes(null) ? null : point;
}

export async function trackerRun(ctx, d, { user, origin, Refusal }) {
  if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
  if (!Object.hasOwn(ACCURACY, d.phone)) throw new Refusal(400, "bad-tracker");
  if (!instanceBudget(`ride-tracker ${ctx.claims.sub}`, PER_MINUTE)) throw new Refusal(429, "slow-down");
  const key = newKey();
  await user(ctx, "tracker_make", { p_hash: keyHash(key), p_phone: d.phone });
  return { link: setupLink(key, origin, d.phone) };
}

export async function otherRun(ctx, d, { user, Refusal }) {
  if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
  return user(ctx, "tracker_elsewhere");
}
