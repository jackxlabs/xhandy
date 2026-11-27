// The e2e must not assert on Playwright handles with node:assert directly (see test/safe-assert.mjs: a failing
// assertion on a handle used up all memory and the OS killed the terminal).
const test = require("node:test");
const assert = require("node:assert");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

test("e2e files take assert from safe-assert.mjs, not node:assert", () => {
  const dir = __dirname;
  const e2e = readdirSync(dir).filter((f) => f.endsWith(".mjs") && f !== "safe-assert.mjs" && readFileSync(join(dir, f), "utf8").includes("playwright"));
  const direct = readdirSync(dir).filter((f) => f.endsWith(".mjs") && f !== "safe-assert.mjs" && /from\s+["']node:assert/.test(readFileSync(join(dir, f), "utf8")));
  assert.ok(e2e.length > 0);
  assert.deepStrictEqual(direct, []);
});

test("a handle in a failing assertion becomes a short marker", async () => {
  const { default: loose, strict } = await import("./safe-assert.mjs");
  // Shaped like a Playwright ElementHandle, with a self-reference like Playwright's object graph.
  const handle = { asElement() { return this; }, evaluate() {} };
  handle.self = handle;
  for (const a of [loose, strict]) {
    assert.throws(() => a.strictEqual(handle, null), (e) => e.message.includes("<ElementHandle>") && e.message.length < 500);
    a.strictEqual(null, null);
    a.ok(handle);
  }
  // Without a message, a failed ok() still says which line failed.
  for (const fn of [() => strict.ok(0), () => strict(0), () => loose.ok(false)]) {
    assert.throws(fn, (e) => /safe-assert\.test\.js:\d+/.test(e.message));
  }
  assert.throws(() => strict.ok(0, "mine"), { message: "mine" });
  assert.throws(() => strict.equal(1, "1"));
  loose.equal(1, "1");
});
