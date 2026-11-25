// Playwright's waitForFunction treats the Promise an async predicate returns as truthy and
// resolves at once, so page checks that need await (chrome.storage) are polled from Node.
export async function evalUntil(page, fn, arg, timeout = 3000) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() > end) throw new Error(`evalUntil timed out after ${timeout} ms: ${fn}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
