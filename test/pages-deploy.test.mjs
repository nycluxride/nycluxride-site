import assert from "node:assert/strict";

const D = await import("../api/_deploy.mjs");
const HOOK = "https://api.vercel.com/v1/integrations/deploy/prj_PagesHookUnit0001/HookSecretUnit0001";

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

async function watch(answer, fn) {
  const real = { fetch: globalThis.fetch, log: console.log, error: console.error };
  const calls = [];
  const lines = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return answer(url, init);
  };
  console.log = (...args) => lines.push(args.join(" "));
  console.error = (...args) => lines.push(args.join(" "));
  try {
    await fn();
  } finally {
    Object.assign(globalThis, { fetch: real.fetch });
    Object.assign(console, { log: real.log, error: real.error });
  }
  return { calls, lines };
}
const ok = async () => Response.json({ job: { id: "okzCd50AIap1O31g0gne", state: "PENDING" } }, { status: 201 });

await test("with the setting missing or empty the hook does nothing, sends nothing and logs nothing", async () => {
  for (const env of [{}, { VERCEL_DEPLOY_HOOK_URL: "" }, { VERCEL_DEPLOY_HOOK_URL: "   " }]) {
    const deploy = D.deployHook({ env: () => env });
    const seen = await watch(ok, async () => assert.equal(await deploy("prices"), "off"));
    assert.deepEqual([seen.calls, seen.lines], [[], []]);
    assert.equal(D.pagesFollow(env), false);
  }
});

await test("only a Vercel deploy hook address over https is used, anything else is a setting problem that is logged without the address", async () => {
  for (const url of ["http://api.vercel.com/v1/integrations/deploy/prj_PagesHookUnit0001/HookSecretUnit0001", "https://api.vercel.com.example.com/v1/integrations/deploy/prj_PagesHookUnit0001/HookSecretUnit0001", "https://example.com/v1/integrations/deploy/prj_PagesHookUnit0001/HookSecretUnit0001", "https://api.vercel.com/v1/projects/prj_PagesHookUnit0001/pause", `${HOOK}/../../x`, `${HOOK}?next=https://example.com`]) {
    const deploy = D.deployHook({ env: () => ({ VERCEL_DEPLOY_HOOK_URL: url }) });
    const seen = await watch(ok, async () => assert.equal(await deploy("prices"), "off"));
    assert.deepEqual([seen.calls, seen.lines], [[], ["pages-deploy config"]], url);
    assert.equal(D.pagesFollow({ VERCEL_DEPLOY_HOOK_URL: url }), false, url);
  }
  for (const url of [HOOK, ` ${HOOK} `, `${HOOK}?buildCache=false`]) assert.equal(D.hookUrl({ VERCEL_DEPLOY_HOOK_URL: url }), url.trim());
});

await test("a set hook gets one bare POST that follows no redirect and has a time limit, every owner publish calls it again at once, and the sweep waits 10 minutes after any call, at exactly 10 minutes it is called again", async () => {
  let now = 1_000_000;
  const deploy = D.deployHook({ env: () => ({ VERCEL_DEPLOY_HOOK_URL: HOOK }), clock: () => now });
  const seen = await watch(ok, async () => {
    assert.equal(await deploy("prices"), "sent");
    now += 1;
    assert.equal(await deploy("prices"), "sent");
    now += 1;
    assert.equal(await deploy("sweep"), "waiting");
    now += D.DEPLOY_GAP_MS - 2;
    assert.equal(await deploy("sweep"), "waiting");
    now += 1;
    assert.equal(await deploy("sweep"), "sent");
    now += 1;
    assert.equal(await deploy("sweep"), "waiting");
    assert.equal(await deploy("prices"), "sent");
  });
  assert.equal(D.DEPLOY_GAP_MS, 600000);
  assert.deepEqual(seen.calls.map((c) => [c.url, c.init.method, c.init.body, c.init.redirect, c.init.signal instanceof AbortSignal]), Array(4).fill([HOOK, "POST", undefined, "error", true]));
  assert.deepEqual(seen.lines, ["pages-deploy prices sent", "pages-deploy prices sent", "pages-deploy sweep sent", "pages-deploy prices sent"]);
});

await test("an error answer, no answer and a time out each return failed without throwing, log only the reason, and still count as the call the sweep waits 10 minutes after, while the next publish tries again", async () => {
  const answers = {
    500: [async () => new Response("down", { status: 500 }), "pages-deploy prices 500"],
    "no answer": [async () => {
      throw new TypeError("fetch failed");
    }, "pages-deploy prices no-answer"],
    "time out": [async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }, "pages-deploy prices no-answer"],
    "a redirect": [async () => {
      throw new TypeError("fetch failed: redirect");
    }, "pages-deploy prices no-answer"],
  };
  for (const [name, [answer, line]] of Object.entries(answers)) {
    let now = 5_000_000;
    const deploy = D.deployHook({ env: () => ({ VERCEL_DEPLOY_HOOK_URL: HOOK }), clock: () => now });
    const seen = await watch(answer, async () => {
      assert.equal(await deploy("prices"), "failed", name);
      now += 60000;
      assert.equal(await deploy("sweep"), "waiting", name);
      assert.equal(await deploy("prices"), "failed", name);
    });
    assert.equal(seen.calls.length, 2, name);
    assert.deepEqual(seen.lines, [line, line], name);
    assert.ok(!seen.lines.join(" ").includes("HookSecretUnit0001"), name);
  }
});

await test("the setting is read at each call, so removing it turns the hook off at once", async () => {
  const env = { VERCEL_DEPLOY_HOOK_URL: HOOK };
  let now = 0;
  const deploy = D.deployHook({ env: () => env, clock: () => now });
  const seen = await watch(ok, async () => {
    delete env.VERCEL_DEPLOY_HOOK_URL;
    assert.equal(await deploy("prices"), "off");
    env.VERCEL_DEPLOY_HOOK_URL = HOOK;
    assert.equal(await deploy("prices"), "sent");
  });
  assert.equal(seen.calls.length, 1);
});

await test("the hook waits 15 seconds for an answer, since a real Vercel deploy hook answered 201 in about 8 seconds", async () => {
  assert.equal(D.HOOK_MS, 15000);
  assert.equal(D.DEPLOY_WAIT_MS, 1500);
});

await test("deploySoon answers within its wait while the request keeps the hook call alive until Vercel answers, and a quick answer is returned as is", async () => {
  const CONTEXT = Symbol.for("@vercel/request-context");
  const kept = [];
  globalThis[CONTEXT] = { get: () => ({ waitUntil: (work) => kept.push(work) }) };
  try {
    let answer;
    const slow = () => new Promise((resolve) => (answer = resolve));
    const started = Date.now();
    assert.equal(await D.deploySoon("prices", { deploy: slow, ms: 40 }), "waiting");
    assert.ok(Date.now() - started < 1000);
    assert.equal(kept.length, 1);
    answer("sent");
    assert.equal(await kept[0], "sent");
    assert.equal(await D.deploySoon("prices", { deploy: async () => "sent", ms: 5000 }), "sent");
    assert.equal(await D.deploySoon("prices", { deploy: async () => { throw new Error("down"); }, ms: 5000 }), "failed");
    assert.equal(kept.length, 3);
    delete globalThis[CONTEXT];
    let late;
    assert.equal(await D.deploySoon("prices", { deploy: () => new Promise((resolve) => (late = resolve)), ms: 20 }), "waiting");
    late("sent");
    globalThis[CONTEXT] = { get: () => { throw new Error("no request"); } };
    const seen = await watch(ok, async () => assert.equal(await D.deploySoon("prices", { deploy: async () => "sent", ms: 5000 }), "sent"));
    assert.deepEqual(seen.lines, ["pages-deploy context"]);
  } finally {
    delete globalThis[CONTEXT];
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll deploy hook tests passed");
