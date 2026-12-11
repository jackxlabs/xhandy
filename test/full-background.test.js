// The service worker's entry points for saved posts' whole texts (xh-full-write, xh-full-import, xh-full-clear,
// xh-reset): who may send them, what a batch must look like, and the answers. Invented ids and text only.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

function worker(initial = {}, { failSet = false } = {}) {
  const data = structuredClone(initial);
  const listeners = [];
  const local = {
    async get(keys) {
      const list = keys == null ? Object.keys(data) : [].concat(keys);
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
    },
    async set(obj) {
      if (failSet) throw new Error("quota");
      for (const [k, v] of Object.entries(obj)) data[k] = structuredClone(v);
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete data[k];
    },
  };
  const ctx = vm.createContext({
    URL, AbortController, TextDecoder, TextEncoder, Uint8Array, setTimeout, clearTimeout, structuredClone,
    fetch: async () => { throw new Error("no network in this test"); },
    chrome: {
      runtime: { id: "extension", getURL: (p) => "chrome-extension://extension/" + p, onMessage: { addListener: (fn) => listeners.push(fn) }, onMessageExternal: { addListener() {} }, openOptionsPage() {} },
      permissions: { contains: async () => false },
      storage: { local, onChanged: { addListener() {} } },
    },
  });
  ctx.importScripts = (...paths) => paths.forEach((p) => vm.runInContext(fs.readFileSync("src/" + p, "utf8"), ctx));
  vm.runInContext(fs.readFileSync("src/background.js", "utf8"), ctx);
  // Like Chrome: every listener sees the message; the first to answer wins.
  const send = (message, sender) => new Promise((resolve) => {
    let answered = false;
    const reply = (r) => { if (!answered) { answered = true; resolve(r); } };
    for (const l of listeners) l(message, sender, reply);
    setTimeout(() => reply(undefined), 50);
  });
  return { data, send };
}

const tab = { id: "extension", url: "https://x.com/home", tab: { id: 1 }, frameId: 0 };
const options = { id: "extension", url: "chrome-extension://extension/src/options/options.html#data" };
const long = (c) => c.repeat(700);
const base = () => ({ "xh:v": 6, "xh:settings": { savedPosts: true }, "xh:saved": { 1: { h: "saver_one", x: "p", s: 1 } } });

test("an X tab's whole-text write is stored and answered with the kept ids", async () => {
  const w = worker(base());
  const r = await w.send({ type: "xh-full-write", batch: [["1", Date.now(), { x: long("a") }], ["2", Date.now(), { x: long("b") }]] }, tab);
  assert.deepEqual({ ...r, kept: [...r.kept] }, { ok: true, kept: ["1"] });
  assert.equal(w.data["xh:savedFull"]["1"].x, long("a"));
  assert.equal("2" in w.data["xh:savedFull"], false, "not saved");
});

test("foreign senders, subframes and other pages can't write; tabs can't import, clear or reset", async () => {
  const w = worker(base());
  const batch = [["1", Date.now(), { x: long("a") }]];
  for (const sender of [{ ...tab, id: "other" }, { ...tab, frameId: 1 }, { ...tab, url: "https://evil.test/" }, options]) {
    assert.equal((await w.send({ type: "xh-full-write", batch }, sender)).error, "sender");
  }
  for (const type of ["xh-full-import", "xh-full-clear", "xh-reset"]) {
    assert.equal((await w.send({ type, savedFull: { 1: { x: long("z"), k: 1 } } }, tab)).error, "sender");
  }
  assert.equal("xh:savedFull" in w.data, false);
  assert.ok(w.data["xh:saved"]["1"], "nothing was cleared");
});

test("a batch that isn't one is refused or filtered", async () => {
  const w = worker(base());
  assert.equal((await w.send({ type: "xh-full-write", batch: "no" }, tab)).error, "sender");
  const r = await w.send({ type: "xh-full-write", batch: [null, ["1"], ["x1", 1, { x: long("a") }], ["1", "soon", { x: long("a") }]] }, tab);
  assert.deepEqual([...r.kept], []);
  assert.equal("xh:savedFull" in w.data, false);
});

test("Options imports, clears and deletes through the worker; a storage failure is answered as an error", async () => {
  const w = worker(base());
  assert.equal((await w.send({ type: "xh-full-import", savedFull: { 1: { x: long("i"), k: 1 }, 9: { x: long("j"), k: 1 } } }, options)).ok, true);
  assert.deepEqual(Object.keys(w.data["xh:savedFull"]), ["1"], "only posts in the library");
  assert.equal((await w.send({ type: "xh-full-clear" }, options)).ok, true);
  assert.deepEqual(w.data["xh:savedFull"], {});
  assert.deepEqual(w.data["xh:saved"], {});
  assert.ok(w.data["xh:settings"].savedClearedAt > 0);
  assert.equal((await w.send({ type: "xh-reset" }, options)).ok, true);
  assert.equal("xh:savedFull" in w.data, false);
  const broken = worker(base(), { failSet: true });
  assert.equal((await broken.send({ type: "xh-full-import", savedFull: {} }, options)).error, "store");
  assert.equal((await broken.send({ type: "xh-full-write", batch: [["1", Date.now(), { x: long("a") }]] }, tab)).error, "store");
});
