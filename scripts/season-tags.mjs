import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const HOME = "index.html";
export const HOLDER = "<div data-season-strip data-nosnippet></div>";
const TAG = /\n<script defer src="\/assets\/season-home\.[A-Za-z0-9]{8}\.js"[^>]*><\/script>(?=\n)/g;
const HOLDERS = /\n<div data-season-strip data-nosnippet><\/div>(?=\n)/g;
const HERO = '<section class="frame hero"';

export function assetNames(root = ROOT) {
  const found = readdirSync(join(root, "assets")).filter((name) => /^season-home\.[A-Za-z0-9]{8}\.js$/.test(name));
  if (found.length !== 1) throw new Error(`assets/ holds ${found.length} season-home scripts, the tag needs exactly one`);
  return { home: found[0] };
}

function heroEnd(html, file) {
  const start = html.indexOf(HERO);
  if (start < 0 || html.indexOf(HERO, start + 1) >= 0) throw new Error(`${file}: the page does not hold exactly one hero section`);
  const tags = /<section\b|<\/section>/g;
  tags.lastIndex = start + 1;
  for (let depth = 1, m; (m = tags.exec(html)); ) {
    depth += m[0] === "</section>" ? -1 : 1;
    if (!depth) return m.index + m[0].length;
  }
  throw new Error(`${file}: the hero section never closes`);
}

export function tagged(html, file, names) {
  const bare = html.replace(TAG, "").replace(HOLDERS, "");
  if (file !== HOME) return bare;
  const bar = bare.lastIndexOf('<nav class="actionbar"');
  const end = bar < 0 ? -1 : bare.indexOf("</nav>", bar) + "</nav>".length;
  if (bar < 0 || !bare.startsWith("\n</body>", end)) throw new Error(`${file}: the action bar does not end right before </body>`);
  const hero = heroEnd(bare, file);
  if (bare[hero] !== "\n") throw new Error(`${file}: the hero section does not end a line`);
  return `${bare.slice(0, hero)}\n${HOLDER}${bare.slice(hero, end)}\n<script defer src="/assets/${names.home}"></script>${bare.slice(end)}`;
}

export function writeTags(root = ROOT) {
  const file = join(root, HOME);
  const html = readFileSync(file, "utf8");
  const next = tagged(html, HOME, assetNames(root));
  if (next !== html) writeFileSync(file, next);
  return { changed: next !== html };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { changed } = writeTags(process.argv[2] || ROOT);
  console.log(`season tag and strip holder on ${HOME}, ${changed ? "changed" : "unchanged"}`);
}
