import { createHmac, timingSafeEqual } from "node:crypto";
import { production } from "./_http.mjs";

export const TRACK_TOKEN = /^t1\.[1-9]\d{7}\.[A-Za-z0-9_-]{43}$/;
const REF = /^[1-9]\d{7}$/;
const PAGE = "https://www.nycluxride.com/booking-confirmed";

export function trackKey() {
  const secret = String(process.env.BOOKING_REF_SECRET || "").trim();
  if (secret) return createHmac("sha256", secret).update("nlr track v1").digest();
  const stripe = String(process.env.STRIPE_SECRET_KEY || "").trim();
  if (stripe) return createHmac("sha256", stripe).update("nlr track key v1").digest();
  if (!production()) return createHmac("sha256", "nlr-dev-ref").update("nlr track v1").digest();
  return null;
}

const macOf = (key, ref, sessionId) => createHmac("sha256", key).update(`t1 ${ref} ${sessionId}`).digest("base64url");
const parts = (ref, sessionId) => typeof ref === "string" && REF.test(ref) && typeof sessionId === "string" && sessionId !== "";

export function trackToken(ref, sessionId) {
  const key = trackKey();
  return key && parts(ref, sessionId) ? `t1.${ref}.${macOf(key, ref, sessionId)}` : "";
}

export function trackLink(ref, sessionId) {
  const token = trackToken(ref, sessionId);
  return token ? `${PAGE}?tracking=${token}` : "";
}

export function trackOk(token, ref, sessionId) {
  const key = trackKey();
  if (!key || typeof token !== "string" || !TRACK_TOKEN.test(token) || !parts(ref, sessionId) || token.split(".")[1] !== ref) return false;
  const want = Buffer.from(macOf(key, ref, sessionId));
  const got = Buffer.from(token.split(".")[2]);
  return want.length === got.length && timingSafeEqual(want, got);
}
