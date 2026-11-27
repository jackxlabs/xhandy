// node:assert for the e2e. When an assertion with a Playwright handle in it fails (e.g.
// assert.strictEqual(await page.$(".x"), null)), node:assert formats the handle into its message, walks
// Playwright's whole object graph and grows without bound: on 2026-11-26 that used up 16 GB RAM + 15 GB swap
// within seconds and the OS killed the terminal. So every argument that is a handle is replaced by a short
// marker before node:assert sees it. A handle is never null, so "should be absent" checks still fail when
// the element exists, now with a one-line message. shortcut: only top-level arguments are replaced; no test
// puts a handle inside an object it compares.
import nodeAssert from "node:assert";

const isHandle = (v) => v !== null && typeof v === "object" && typeof v.asElement === "function" && typeof v.evaluate === "function";
const safe = (v) => (isHandle(v) ? `<${v.asElement() ? "ElementHandle" : "JSHandle"}>` : v);

// node:assert names the failed expression of ok() / assert() by reading the caller's source line; behind this
// wrapper that line is the wrapper's own, so without a message the caller's file:line is given instead.
function caller() {
  const line = new Error().stack.split("\n")[3] || "";
  return "assertion failed " + line.trim();
}

function wrap(base) {
  const assert = (value, message = caller()) => base(safe(value), message);
  for (const [name, fn] of Object.entries(base)) {
    if (typeof fn !== "function" || name === "AssertionError") assert[name] = fn;
    else if (name === "ok") assert.ok = (value, message = caller()) => fn(safe(value), message);
    else assert[name] = (...args) => fn(...args.map(safe));
  }
  return assert;
}

// Same modes as node:assert and node:assert/strict.
export const strict = wrap(nodeAssert.strict);
export default wrap(nodeAssert);
