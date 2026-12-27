import { clientBudget, instanceBudget } from "./_http.mjs";
import { CAR_TOKEN, carOk, trackKey } from "./_tracking.mjs";
import { rpc } from "./_portal.mjs";
import { pointMapUrl } from "./_google.mjs";

const PER_MINUTE = 10;
const PER_INSTANCE = 300;
const STATES = ["wait", "live", "over", "off", "none", "closed"];
const STEPS = ["on_the_way", "arrived", "onboard"];
const SIZE = { width: 640, height: 360 };
const shown = (value) => (typeof value === "string" ? value.trim().slice(0, 110) : "");
const within = (value, limit) => typeof value === "number" && Math.abs(value) <= limit;

export function carView(answer) {
  if (!answer || typeof answer !== "object" || !STATES.includes(answer.state)) return null;
  const { state, status, driver, at, lat, lng } = answer;
  const [car, plate] = [shown(answer.car_line), shown(answer.plate)];
  if (state !== "live") return { state };
  if (!STEPS.includes(status)) return null;
  const named = Object.hasOwn(answer, "driver");
  if (named && (typeof driver !== "string" || !driver.trim())) return null;
  const view = { state, status, ...(named && { driver, ...((car || plate) && { car: [car, plate && `${car ? "plate" : "License plate"} ${plate}`].filter(Boolean).join(", ") }) }) };
  if (!["at", "old", "lat", "lng"].some((key) => Object.hasOwn(answer, key))) return view;
  if (!named || typeof at !== "string" || !Number.isFinite(Date.parse(at)) || !within(lat, 90) || !within(lng, 180)) return null;
  const src = pointMapUrl({ lat, lng }, SIZE);
  return { ...view, at: new Date(at).toISOString(), old: answer.old === true, ...(src && { map: { src, ...SIZE } }) };
}

export async function riderCar(request, settings, d, respond) {
  const answer = (status, body) => {
    (status < 400 ? console.log : console.error)("rider-car", status, body.kind === "ok" ? body.data.state : body.code);
    return respond(status, body);
  };
  const refuse = (status, code) => answer(status, { kind: "error", code });
  if (!clientBudget(request, "rider-car", PER_MINUTE) || !instanceBudget("rider-car", PER_INSTANCE)) return refuse(429, "slow-down");
  const token = typeof d.token === "string" ? d.token : "";
  if (!CAR_TOKEN.test(token)) return refuse(400, "bad-token");
  if (!trackKey()) return refuse(503, "tracking-off");
  const ref = token.split(".")[1];
  const found = await rpc(settings, "tracking_find", { p_ref: ref });
  if (!found.ok || !Array.isArray(found.body)) return refuse(502, "database");
  const booking = found.body.find((row) => row && carOk(token, ref, row.session));
  if (!booking) return refuse(404, "unknown");
  const read = await rpc(settings, "rider_car", { p_booking: booking.id });
  const view = read.ok ? carView(read.body) : null;
  return view ? answer(200, { kind: "ok", data: { ref, ...view } }) : refuse(502, "database");
}
