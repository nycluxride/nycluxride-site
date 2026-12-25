export const DRIVER_HOST = "dispatchbooking.com";
export const DRIVER_HOSTS = [DRIVER_HOST, `www.${DRIVER_HOST}`];
export const DRIVER_NAMES = DRIVER_HOSTS.flatMap((host) => [host, `${host}.`]);
export const DRIVER_ORIGIN = `https://${DRIVER_HOST}`;
export const DRIVER_GUEST = `guest.${DRIVER_HOST}`;
export const DRIVER_OPS = ["link-state", "driver-signin", "ride", "ride-status", "ride-notice", "ride-location", "ride-tracker", "ride-tracker-other"];
export const DRIVER_API = "/api/portal";
export const DRIVER_TRACK = "/api/track";
export const DRIVER_FILES = [
  "/portal/ride",
  "/portal/ride/ride.css",
  "/portal/ride/ride.js",
  "/portal/ride/trip-pdf.js",
  "/portal/ride-sw.js",
  "/portal/ride/icon-32.png",
  "/portal/ride/icon-180.png",
  "/assets/fonts/geist-latin.UHM4kO1b.woff2",
  "/assets/fonts/castoro-latin.Ph7vz0VB.woff2",
];

export const driverName = (host) => DRIVER_HOSTS.includes(String(host || "").toLowerCase().replace(/\.+$/, ""));
export const onDriverHost = (url) => driverName(new URL(url).host);
export const driverOn = (live, setting) => Boolean(live) && String(setting || "").trim().toLowerCase() === DRIVER_HOST;

export const DRIVER_MISSING = DRIVER_NAMES.map((value) => ({ type: "host", value }));
export const DRIVER_RULES = DRIVER_NAMES.map((value) => ({ source: "/((?!portal(?:/|$)).*)", has: [{ type: "host", value }], headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }));
