import { DRIVER_API, DRIVER_FILES, DRIVER_TRACK, driverName, onDriverHost } from "./api/_driver-host.mjs";

const HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
const ROBOTS = "User-agent: *\nDisallow: /\n";
const notFound = () => new Response("Not Found", { status: 404, headers: HEADERS });

function gate(request) {
  if (!onDriverHost(request.url)) return undefined;
  const { pathname } = new URL(request.url);
  const read = request.method === "GET" || request.method === "HEAD";
  if (read && DRIVER_FILES.includes(pathname)) return undefined;
  if (request.method === "POST" && [DRIVER_API, DRIVER_TRACK].includes(pathname)) return undefined;
  if (read && pathname === "/robots.txt") return new Response(ROBOTS, { status: 200, headers: HEADERS });
  return notFound();
}

export default function middleware(request) {
  try {
    return gate(request);
  } catch {
    return driverName(request.headers.get("host")) ? notFound() : undefined;
  }
}
