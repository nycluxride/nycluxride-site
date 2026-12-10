import { TEMPLATE } from "./_rates-template.mjs";
import { BOOK_MS, dropBook, loadState, pricingDay } from "./_prices.mjs";
import { renderRates } from "./_rates-page.mjs";

const CACHE = { "Cache-Control": "public, max-age=0, must-revalidate", "Vercel-CDN-Cache-Control": "max-age=30" };

async function page(request) {
  const book = new URL(request.url).searchParams.get("book") === "1";
  if (book) dropBook(BOOK_MS);
  const state = await loadState();
  if (book) {
    return new Response(JSON.stringify({ version: state.version, source: state.source, book: state.book }), { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  }
  let html = TEMPLATE;
  try {
    html = await renderRates(TEMPLATE, state.tables, pricingDay());
  } catch {
    console.error("rates-render", state.version);
  }
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", ...CACHE } });
}

export async function GET(request) {
  return page(request);
}

export async function HEAD(request) {
  const response = await page(request);
  return new Response(null, { status: response.status, headers: response.headers });
}
