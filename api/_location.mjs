import { instanceBudget } from "./_http.mjs";
import { staticMapUrl } from "./_google.mjs";

export const LOCATION_OPS = ["ride-notice", "ride-location"];
export const LOCATION_CODES = ["not-sharing", "no-notice", "bad-point", "bad-notice", "gps-off", "rider-off"];

const PER_MINUTE = { notice: 5, point: 10, mark: 10, step: 10 };
const NOTICE_NEWEST = 4;
const MAX_POINTS = 20;
const MAX_ACC = 10000;
const MAX_AGE_MS = 900000;
const MAX_SPEED = 60;
const STEPS = ["on_the_way", "arrived", "onboard", "completed"];
const MARKS = ["paused", "denied", "allowed"];
const POINT_KEYS = ["acc", "age", "lat", "lng"];
const MAP = { width: 640, height: 320 };
const EARTH_M = 6371008.8;
const HOP_M = 200;
const GAP_MS = 300000;
const GOOD_ACC = 100;
const NEAR_M = 1609;
const LEG_STEPS = ["assigned", ...STEPS];

const number = (value, low, high) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
const round6 = (value) => Math.round(value * 1e6) / 1e6;

export function pointsOf(points) {
  if (!Array.isArray(points) || points.length > MAX_POINTS) return null;
  const out = [];
  for (const point of points) {
    if (!point || typeof point !== "object" || Array.isArray(point)) return null;
    if (Object.keys(point).sort().join() !== POINT_KEYS.join()) return null;
    if (!number(point.lat, -90, 90) || !number(point.lng, -180, 180) || !number(point.acc, 1, MAX_ACC) || !number(point.age, 0, MAX_AGE_MS)) return null;
    out.push({ lat: round6(point.lat), lng: round6(point.lng), acc: Math.ceil(point.acc), age: Math.round(point.age) });
  }
  return out;
}

function positionOf(d) {
  const points = pointsOf(d.points === undefined ? [] : d.points);
  const step = d.step === undefined || d.step === null ? null : STEPS.includes(d.step) ? d.step : "";
  const mark = d.mark === undefined || d.mark === null ? null : MARKS.includes(d.mark) ? d.mark : "";
  const code = d.code === undefined || d.code === null ? null : d.code;
  if (!points || step === "" || mark === "") return null;
  if (mark === "denied" ? ![1, 2].includes(code) : code !== null) return null;
  const over = step === "completed" && mark === "denied" && code === 1 && !points.length;
  if (!over && (step ? points.length !== 1 || mark : !points.length && !mark)) return null;
  return { p_points: points, p_step: step, p_mark: mark, p_code: code };
}

function noticeOf(d) {
  if (!["agree", "decline"].includes(d.answer) || !Number.isInteger(d.version) || d.version < 1 || d.version > NOTICE_NEWEST) return null;
  return { p_agree: d.answer === "agree", p_version: d.version };
}

export async function locationRun(op, ctx, d, { user, Refusal }) {
  if (d.guest !== ctx.claims.sub) throw new Refusal(409, "other-ride");
  const notice = op === "ride-notice";
  const args = notice ? noticeOf(d) : positionOf(d);
  if (!args) throw new Refusal(400, notice ? "bad-notice" : "bad-point");
  const kind = notice ? "notice" : args.p_step ? "step" : args.p_mark ? "mark" : "point";
  if (!instanceBudget(`ride-${kind} ${ctx.claims.sub}`, PER_MINUTE[kind])) throw new Refusal(429, "slow-down");
  try {
    return await user(ctx, notice ? "driver_notice" : "driver_position", args);
  } catch (error) {
    if (error instanceof Refusal && error.code === "gps-off") throw new Refusal(404, "gps-off");
    throw error;
  }
}

const radians = (value) => (value * Math.PI) / 180;

function meters(a, b) {
  const dLat = radians(b[0] - a[0]);
  const dLng = radians(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a[0])) * Math.cos(radians(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function clean(trail) {
  const kept = [];
  for (const point of Array.isArray(trail) ? trail : []) {
    if (!Array.isArray(point) || point.length < 3 || !number(point[0], -90, 90) || !number(point[1], -180, 180) || !number(point[2], 0, Number.MAX_SAFE_INTEGER)) continue;
    const last = kept[kept.length - 1];
    if (last) {
      const seconds = (point[2] - last[2]) / 1000;
      const far = meters(last, point);
      if (seconds <= 0 ? far > 0 : far / seconds > MAX_SPEED) continue;
    }
    kept.push(point);
  }
  return kept;
}

function encodeValue(value) {
  let n = value < 0 ? ~(value << 1) : value << 1;
  let out = "";
  while (n >= 0x20) {
    out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
    n >>= 5;
  }
  return out + String.fromCharCode(n + 63);
}

export function encodePath(points) {
  let lat = 0;
  let lng = 0;
  let out = "";
  for (const point of points) {
    const nextLat = Math.round(point[0] * 1e5);
    const nextLng = Math.round(point[1] * 1e5);
    out += encodeValue(nextLat - lat) + encodeValue(nextLng - lng);
    lat = nextLat;
    lng = nextLng;
  }
  return out;
}

export function stepTimes(events, assignment) {
  const times = {};
  for (const event of Array.isArray(events) ? events : []) {
    if (event.assignment_id !== assignment || !event.status) continue;
    if (event.kind === "status") times[event.status] = Date.parse(event.at);
    if (event.kind === "reset") for (const step of LEG_STEPS.slice(LEG_STEPS.indexOf(event.status) + 1)) delete times[step];
  }
  return times;
}

export function spanStart(times, to) {
  return ["onboard", "arrived", "on_the_way"].find((step) => times[step] && (!times.completed || to - times[step] >= GAP_MS)) || (times.onboard ? "onboard" : "");
}

function holes(times, from, to) {
  const out = [];
  let last = from;
  for (const time of [...times, to]) {
    if (time - last > GAP_MS) out.push({ from: last, to: time });
    last = Math.max(last, time);
  }
  return out;
}

const total = (list) => list.reduce((sum, hole) => sum + hole.to - hole.from, 0);

export function driveOf(track, from, to) {
  const inside = (point) => point[2] >= from - 10000 && point[2] <= to + 10000;
  const rows = (Array.isArray(track) ? track : []).filter((point) => Array.isArray(point) && point.length === 4);
  const good = clean(rows.filter((point) => point[3] <= GOOD_ACC)).filter(inside);
  const off = holes(rows.filter(inside).map((point) => point[2]), from, to);
  const blind = holes(good.map((point) => point[2]), from, to);
  let far = 0;
  let anchor = null;
  let moved = null;
  let stay = null;
  let stop = null;
  let last = 0;
  for (const point of good) {
    const hop = anchor ? meters(anchor, point) : 0;
    const unseen = last && point[2] - last > GAP_MS;
    last = point[2];
    if (anchor && hop >= HOP_M) {
      far += hop;
      if (!stop || stay.to - stay.from > stop.to - stop.from) stop = stay;
      if (!unseen || hop >= NEAR_M) moved = point[2];
    }
    if (!anchor || hop >= HOP_M) {
      anchor = point;
      stay = { from: point[2], to: point[2] };
    } else if (point[2] - stay.to > GAP_MS) {
      if (!stop || stay.to - stay.from > stop.to - stop.from) stop = stay;
      stay = { from: point[2], to: point[2] };
    } else stay.to = point[2];
  }
  const longest = off.reduce((most, hole) => (!most || hole.to - hole.from > most.to - most.from ? hole : most), null);
  const left = longest && good.filter((point) => point[2] <= longest.from).at(-1);
  const back = longest && good.find((point) => point[2] >= longest.to);
  return {
    meters: Math.round(far),
    moved_at: moved,
    off_ms: Math.round(total(off)),
    gaps: off.length,
    gap: longest && { ...longest, meters: left && back ? Math.round(meters(left, back)) : null },
    rough_ms: Math.max(0, Math.round(total(blind) - total(off))),
    stop: stop && moved && stop.to < moved && stop.to > stop.from ? stop : null,
  };
}

function routeMap(trail) {
  const path = clean(trail);
  if (!path.length) return null;
  const [first, last] = [path[0], path[path.length - 1]];
  const src = staticMapUrl(encodePath(path), { lat: first[0], lng: first[1] }, { lat: last[0], lng: last[1] }, MAP, 2);
  return src ? { src, ...MAP, from: first[2], to: last[2] } : null;
}

export function routeMaps(booking) {
  if (!booking || typeof booking !== "object" || !Array.isArray(booking.legs)) return booking;
  return {
    ...booking,
    legs: booking.legs.map((leg) => {
      const where = leg && leg.location;
      if (!where || typeof where !== "object" || !Object.hasOwn(where, "trail")) return leg;
      const { trail, track, ...rest } = where;
      const map = routeMap(trail);
      const times = stepTimes(booking.events, leg.assignment_id);
      const to = times.completed || Date.now();
      const start = ["onboard", "completed"].includes(leg.status) && track && rest.kept_until && rest.last ? spanStart(times, to) : "";
      const drive = start ? { start, ...driveOf(track, times[start], to) } : null;
      return { ...leg, location: { ...rest, ...(map && { route_map: map }), ...(drive && { drive }) } };
    }),
  };
}
