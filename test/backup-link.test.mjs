import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SRC = readFileSync(join(ROOT, "portal", "portal.js"), "utf8");
const API = readFileSync(join(ROOT, "api", "portal.mjs"), "utf8");

let failures = 0;
function test(name, fn) {
  try {
    fn();
    process.stdout.write(`  ok   ${name}\n`);
  } catch (err) {
    failures++;
    process.stderr.write(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 8).join("\n       ")}\n`);
  }
}

test("the link sheet shows the backup link the server sends as its own third step, and only when it is there", () => {
  assert.match(SRC, /const backup = result\.backup \|\| null;/);
  assert.match(SRC, /backup \? step\(3, "If the link does not open on the driver's phone",/);
  assert.match(SRC, /backup\.whatsapp \? wa\(backup\.whatsapp, "Send backup link on WhatsApp"\) : null/);
  assert.match(SRC, /copyButton\("Copy backup link message", backup\.message,/);
});

test("the portal script names no site address, the server builds the backup link from SITE", () => {
  assert.doesNotMatch(SRC, /dispatchbooking|https?:\/\/www\.nycluxride\.com/i);
  assert.match(API, /const backupUrl = `\$\{SITE\}\/portal\/ride#g=\$\{link\.guest_id\}`;/);
  assert.match(API, /\.\.\.\(driverLink && owner && \{ backup: \{ url: backupUrl, message: backupMessage, whatsapp: waUrl\(wa, backupMessage\) \} \}\)/);
});

test("only the owner gets the backup link: a dispatcher's link answer carries backup_owner, the sheet then tells the dispatcher to ask the owner, and a dispatcher's link on www is refused", () => {
  assert.match(API, /const owner = roleOf\(ctx\.claims\) === "owner";/);
  assert.match(API, /\.\.\.\(driverLink && !owner && \{ backup_owner: true \}\)/);
  assert.match(API, /async function issueLink\(ctx, input\) \{\n {2}if \(input\.host === "www" && roleOf\(ctx\.claims\) !== "owner"\) throw new Refusal\(403, "forbidden"\);\n/);
  assert.match(SRC, /result\.backup_owner \? h\("p", \{ class: "small muted", "data-backup-owner": "" \}, `If the link does not open on \$\{first\}'s phone, ask the owner\. Only the owner sends the backup link, since it shows nycluxride\.com\.`\) : null/);
});

if (failures) {
  console.error(`\n${failures} backup-link test(s) failed`);
  process.exit(1);
}
console.log("\nAll backup-link tests passed");
process.exit(0);
