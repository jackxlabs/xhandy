const test = require("node:test");
const assert = require("node:assert");

// Minimal chrome.storage.local stand-in: records every set() so tests can see which keys were written.
function fakeChrome(initial = {}) {
  const data = structuredClone(initial);
  const writes = [];
  const listeners = [];
  const pick = (keys) => {
    const list = keys == null ? Object.keys(data) : [].concat(keys);
    return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
  };
  const notify = (changes) => listeners.forEach((l) => l(changes, "local"));
  return {
    data,
    writes,
    storage: {
      local: {
        async get(keys) { return pick(keys); },
        async getBytesInUse(keys) { return Object.entries(pick(keys)).reduce((n, [k, v]) => n + Buffer.byteLength(k + JSON.stringify(v)), 0); },
        async set(obj) {
          writes.push(Object.keys(obj));
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
            data[k] = structuredClone(v);
          }
          notify(changes);
        },
        async remove(keys) {
          const changes = {};
          for (const k of [].concat(keys)) if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; }
          notify(changes);
        },
      },
      onChanged: { addListener: (l) => listeners.push(l) },
    },
  };
}

// store.js is a browser script that attaches to globalThis.XH; load a fresh copy per test.
function loadStore(chrome) {
  globalThis.chrome = chrome;
  globalThis.XH = {};
  const path = require.resolve("../src/lib/store.js");
  delete require.cache[path];
  require(path);
  return globalThis.XH.store;
}

test("migrates the v1 single key into one key per part and removes it", async () => {
  const chrome = fakeChrome({ xh: { settings: { hud: false }, rel: { alice: { f: true, fb: true, t: 1 } }, days: { "2026-10-15": { likes: 3 } } } });
  const store = loadStore(chrome);
  const s = await store.get();
  assert.strictEqual(s.settings.hud, false);
  assert.strictEqual(s.settings.heatHot, 10000, "missing settings get defaults");
  assert.deepStrictEqual(s.rel.alice, { f: true, fb: true, t: 1, mAt: 1 });
  assert.strictEqual(s.days["2026-10-15"].likes, 3);
  assert.ok(!("xh" in chrome.data), "legacy key removed");
  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.deepStrictEqual(chrome.data["xh:rel"], { alice: { f: true, fb: true, t: 1, mAt: 1 } });
  assert.deepStrictEqual(chrome.data["xh:keys"], {});
});

test("a fresh install starts from defaults", async () => {
  const store = loadStore(fakeChrome());
  const s = await store.get();
  assert.deepStrictEqual(s.rel, {});
  assert.deepStrictEqual(s.sent, []);
  assert.deepStrictEqual(s.keys, {});
  assert.deepStrictEqual(s.notes, {});
  assert.strictEqual(s.settings.followLimit, 20);
  assert.strictEqual(s.settings.lang, "auto");
  assert.strictEqual(s.settings.keyAccounts, true);
  assert.strictEqual(s.settings.quietDays, 14);
  assert.strictEqual(s.settings.topPosts, true);
  assert.strictEqual(s.settings.localNotes, true);
  assert.strictEqual(s.settings.hudRight, 16);
  assert.strictEqual(s.settings.hudBottom, 16);
  assert.strictEqual(s.settings.showTint, true);
  assert.strictEqual(s.settings.tintFull, 20);
  assert.strictEqual(s.settings.tintHalfLife, 30);
});

test("update writes only the parts it declares", async () => {
  const chrome = fakeChrome({ "xh:v": 4, "xh:rel": { bob: { f: true, fb: false, t: 1 } } });
  const store = loadStore(chrome);
  await store.update(["days"], (s) => (store.today(s).seconds += 15));
  assert.deepStrictEqual(chrome.writes.at(-1), ["xh:days"]);
  assert.strictEqual(chrome.data["xh:days"][store.dayKey()].seconds, 15);
  assert.deepStrictEqual(chrome.data["xh:rel"], { bob: { f: true, fb: false, t: 1 } }, "rel untouched");
});

test("touching an undeclared part rejects and writes nothing", async () => {
  const chrome = fakeChrome({ "xh:v": 6 });
  const store = loadStore(chrome);
  await assert.rejects(store.update(["days"], (s) => (s.rel.x = {})), /"rel" not in/);
  assert.strictEqual(chrome.writes.length, 0);
  await store.update(["days"], (s) => store.today(s).likes++); // later updates still run
  assert.strictEqual(chrome.data["xh:days"][store.dayKey()].likes, 1);
});

test("sent is capped at the last 300 entries", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  await store.update(["sent"], (s) => { for (let i = 0; i < 305; i++) s.sent.push({ t: i, text: "x" + i }); });
  assert.strictEqual(chrome.data["xh:sent"].length, 300);
  assert.strictEqual(chrome.data["xh:sent"][0].t, 5);
});

test("onChange delivers the full state with the changed part merged in", async () => {
  const chrome = fakeChrome({ "xh:v": 4, "xh:settings": { hud: false } });
  const store = loadStore(chrome);
  const seen = [];
  store.onChange((s) => seen.push(s));
  await store.update(["relMeta"], (s) => (s.relMeta.last = 42));
  await new Promise((r) => setTimeout(r, 0));
  await store.update(["days"], (s) => store.today(s).likes++);
  await new Promise((r) => setTimeout(r, 0));
  const last = seen.at(-1);
  assert.strictEqual(last.relMeta.last, 42);
  assert.strictEqual(last.days[store.dayKey()].likes, 1);
  assert.strictEqual(last.settings.hud, false, "unchanged parts kept");
});

test("export format round-trips through replaceAll, and reset clears everything", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  await store.replaceAll({ keys: { alice: { h: "Alice", t: 100 } }, people: { alice: { likes: 2, replies: 0, last: 1 } } });
  const s = await store.get();
  assert.deepStrictEqual(s.keys, { alice: { h: "Alice", t: 100 } });
  assert.strictEqual(s.people.alice.likes, 2);
  await store.reset();
  // Only default settings stay, with when the library was cleared (open X tabs drop saves still waiting).
  assert.deepStrictEqual(Object.keys(chrome.data), ["xh:settings"]);
  const { savedClearedAt, hotClearedAt, ...rest } = chrome.data["xh:settings"];
  assert.ok(savedClearedAt > 0);
  assert.strictEqual(hotClearedAt, savedClearedAt);
  const { savedClearedAt: _def, hotClearedAt: _hdef, ...defaults } = store.DEFAULTS.settings;
  assert.deepStrictEqual(rest, defaults);
});

test("reset empties saved and hot posts and sets the clear times in the same storage write", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:saved": { "1": { h: "gone_soon", s: 1 } }, "xh:savedFull": { "1": { x: "y".repeat(700), k: 1 } } });
  const store = loadStore(chrome);
  await store.get();
  const before = chrome.writes.length;
  await store.reset();
  assert.deepStrictEqual(chrome.writes[before].sort(), ["xh:hot", "xh:saved", "xh:savedFull", "xh:settings"]);
  assert.ok(chrome.data["xh:settings"].savedClearedAt > 0);
  assert.ok(chrome.data["xh:settings"].hotClearedAt > 0);
  assert.strictEqual("xh:saved" in chrome.data, false, "then removed with the rest");
  assert.strictEqual("xh:savedFull" in chrome.data, false, "whole texts too");
});

test("settings of the wrong type fall back to defaults", async () => {
  const chrome = fakeChrome({ "xh:v": 4, "xh:settings": { keyAccounts: "alice", quietDays: "12", topPosts: 123, staleHours: "12", hud: 0, heatHot: 5 } });
  const s = await loadStore(chrome).get();
  assert.strictEqual(s.settings.keyAccounts, true);
  assert.strictEqual(s.settings.quietDays, 14);
  assert.strictEqual(s.settings.topPosts, true);
  assert.strictEqual(s.settings.targets, undefined);
  assert.strictEqual(s.settings.staleHours, 48);
  assert.strictEqual(s.settings.hud, true);
  assert.strictEqual(s.settings.heatHot, 5, "valid values kept");
});

test("replaceAll drops what can't be right in an import file", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  await store.replaceAll({
    settings: { targets: ["alice", "/evil.com", 3], followLimit: null },
    rel: {
      "/evil.com": { f: true, fb: false, t: 1 },
      Bob: { f: true, fb: "yes", id: '1"]', n: 7, t: 2 },
      carol: "x",
    },
    people: { "a b": { likes: 1 }, dan: { likes: "2", replies: 1, last: 3 } },
    sent: [{ t: 1, text: "hi", kind: "reply", to: "//x" }, { t: 2 }, "junk"],
    days: { "2026-10-16": { likes: 2, seconds: "9" }, nope: { likes: 1 } },
    relMeta: { last: 5, scan: "x" },
  });
  const s = await store.get();
  assert.strictEqual(s.settings.targets, undefined);
  assert.strictEqual(s.keys.alice.h, "alice");
  assert.ok(typeof s.keys.alice.t === "number");
  assert.strictEqual(s.settings.followLimit, 20);
  assert.strictEqual(s.settings.lang, "auto");
  assert.deepStrictEqual(s.rel, { bob: { f: true, fb: false, id: null, n: null, t: 2 } });
  assert.deepStrictEqual(s.people, { dan: { likes: 0, replies: 1, last: 3 } });
  assert.deepStrictEqual(s.sent, [{ t: 1, text: "hi", kind: "reply", to: null }]);
  assert.deepStrictEqual(s.days, { "2026-10-16": { likes: 2, replies: 0, posts: 0, follows: 0, unfollows: 0, seconds: 0 } });
  assert.deepStrictEqual(s.relMeta, { last: 5, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } });
  assert.deepStrictEqual(s.replied, {});
  assert.deepStrictEqual(s.pace, { follows: [], unfollows: [] });
});

test("handles that are Object.prototype names are not handles, so imports can't reach the prototype", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  for (const h of ["__proto__", "constructor", "Constructor", "prototype"]) assert.strictEqual(store.isHandle(h), false, h);
  assert.strictEqual(store.isHandle("construct"), true);
  await store.replaceAll(JSON.parse('{"people":{"__proto__":{"likes":5},"constructor":{"likes":1},"dan":{"likes":2}},' +
    '"keys":{"__proto__":{"h":"x","t":1}},"rel":{"constructor":{"f":true,"fb":false,"t":1}}}'));
  const s = await store.get();
  assert.deepStrictEqual(Object.keys(s.people), ["dan"]);
  assert.strictEqual(Object.getPrototypeOf(s.people), Object.prototype);
  assert.deepStrictEqual(s.keys, {});
  assert.deepStrictEqual(s.rel, {});
});

test("an import file can't exceed the limits that everyday writes keep", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  const sent = Array.from({ length: 350 }, (_, i) => ({ t: i, text: "post " + i, kind: "post" }));
  sent.push({ t: 999, text: "x".repeat(25001), kind: "post" });
  const rel = {};
  for (let i = 0; i < 30005; i++) rel["u" + i] = { f: true, fb: false, t: i };
  await store.replaceAll({ sent, rel });
  const s = await store.get();
  assert.strictEqual(s.sent.length, 300);
  assert.strictEqual(s.sent[299].text, "post 349");
  assert.strictEqual(Object.keys(s.rel).length, 30000);
  assert.strictEqual(s.rel.u0, undefined);
  assert.ok(s.rel.u30004);
});

test("cleanRelations keeps only well-formed users and view counts", () => {
  const store = loadStore(fakeChrome());
  const r = store.cleanRelations(JSON.stringify({
    u: [
      { handle: "alice", name: "Alice", id: "1", following: true, followedBy: true },
      { handle: "/evil.com", following: true },
      { handle: "bob", id: '2"], a', following: "true" },
      { handle: { toLowerCase: 1 } },
    ],
    v: [{ id: "10", views: 5 }, { id: "x", views: 1 }, { id: "11", views: "9" }, { id: "12", views: -1 }],
    at: 7,
  }));
  assert.deepStrictEqual(r, {
    u: [
      { handle: "alice", name: "Alice", id: "1", following: true, followedBy: true },
      { handle: "bob", name: null, id: null },
    ],
    v: [{ id: "10", views: 5 }],
    f: [],
    l: [],
    b: [],
    c: [],
    n: [],
    at: 7,
  });
  const empty = store.cleanRelations('{"x":1}');
  assert.deepStrictEqual(empty, { u: [], v: [], f: [], l: [], b: [], c: [], n: [], at: empty.at });
  const f = store.cleanRelations(JSON.stringify({ f: [
    { handle: "carol", name: "Carol", id: "3", on: true },
    { handle: "zed", on: false },
    { handle: "/evil.com", on: true },
    { handle: "dan", on: "true" },
  ] })).f;
  assert.deepStrictEqual(f, [
    { handle: "carol", name: "Carol", id: "3", on: true },
    { handle: "zed", name: null, id: null, on: false },
  ]);
  assert.strictEqual(store.cleanRelations("not json"), null);
  assert.strictEqual(store.cleanRelations("[1]"), null);
});

test("cleanRelations keeps only well-formed likes in l", () => {
  const store = loadStore(fakeChrome());
  const l = store.cleanRelations(JSON.stringify({ l: [
    { id: "111", on: true },
    { id: "222", on: false, extra: "dropped" },
    { id: "33a", on: true },
    { id: 444, on: true },
    { id: "555", on: "true" },
    { id: "1".repeat(21), on: true },
    "666",
  ] })).l;
  assert.deepStrictEqual(l, [
    { id: "111", on: true },
    { id: "222", on: false },
  ]);
  assert.deepStrictEqual(store.cleanRelations(JSON.stringify({ l: { id: "1", on: true } })).l, []);
});

test("cleanRelations validates confirmation entries in c", () => {
  const store = loadStore(fakeChrome());
  const maxText = "a".repeat(25000);
  const tooLong = "a".repeat(25001);
  const r = store.cleanRelations(JSON.stringify({
    c: [
      { seen: true, extraField: "strip" },
      { ok: false, junk: 123 },
      { shape: "unknown", foo: "bar" },
      { ok: true, kind: "reply", text: "nice idea", to: "alice", unknownProp: 42 },
      { ok: true, kind: "post", text: maxText, to: null },
      { ok: true, kind: "reply", text: "got id", to: "bob", inReplyTo: "1001" },
      { ok: true, kind: "reply", text: "bad id", to: "bob", inReplyTo: "not-an-id" }, // malformed inReplyTo dropped
      { ok: true, kind: "post", text: tooLong, to: null }, // over 25,000 chars dropped
      { ok: true, kind: "post", text: 123, to: null }, // non-string text dropped
      { ok: true, kind: "reply", text: "hi", to: "/invalid handle" }, // invalid handle dropped
      { ok: true, kind: "reply", text: "hi", to: "has space" }, // invalid handle dropped
      { ok: true, kind: "invalid_kind", text: "hi", to: null }, // invalid kind dropped
      { junkEntry: true }, // unknown entry dropped
      null, // non-object dropped
      "a string", // non-object dropped
    ],
    at: 10,
  }));
  assert.deepStrictEqual(r.c, [
    { seen: true },
    { ok: false },
    { shape: "unknown" },
    { ok: true, kind: "reply", text: "nice idea", to: "alice", inReplyTo: null },
    { ok: true, kind: "post", text: maxText, to: null, inReplyTo: null },
    { ok: true, kind: "reply", text: "got id", to: "bob", inReplyTo: "1001" },
  ]);
});

test("cleanRelations validates id and at on confirmation entries in c", () => {
  const store = loadStore(fakeChrome());
  const r = store.cleanRelations(JSON.stringify({
    c: [
      { ok: true, id: "101", at: 1700000000000, kind: "reply", text: "great point", to: "alice" },
      { ok: true, id: "102", at: 0, kind: "post", text: "fresh post" },
      { ok: true, id: "not-an-id", at: 1700000000000, kind: "reply", text: "bad id", to: "alice" },
      { ok: true, id: "103", at: "not-a-number", kind: "reply", text: "bad at", to: "alice" },
      { ok: true, id: "104", at: NaN, kind: "reply", text: "nan at", to: "alice" },
    ],
    at: 10,
  }));
  assert.deepStrictEqual(r.c, [
    { ok: true, id: "101", at: 1700000000000, kind: "reply", text: "great point", to: "alice", inReplyTo: null },
    { ok: true, id: "102", at: 0, kind: "post", text: "fresh post", to: null, inReplyTo: null },
    // NaN becomes null in JSON: the entry stays, without a time.
    { ok: true, id: "104", kind: "reply", text: "nan at", to: "alice", inReplyTo: null },
  ]);
});

test("cleanRelations validates review fields likes, at, to, text in v", () => {
  const store = loadStore(fakeChrome());
  const longText = "a".repeat(700);
  const r = store.cleanRelations(JSON.stringify({
    v: [
      { id: "100", views: 500, likes: 25, at: 1700000000000, to: "alice", text: "short text" },
      { id: "101", likes: 0, at: 0, text: longText },
      { id: "201", likes: -1 },
      { id: "202", likes: 2.5 },
      { id: "203", likes: "10" },
      { id: "204", at: -100 },
      { id: "205", at: "yesterday" },
      { id: "206", to: "bad/handle" },
      { id: "207", text: 12345 },
    ],
    at: 20,
  }));

  assert.deepStrictEqual(r.v, [
    { id: "100", views: 500, likes: 25, at: 1700000000000, to: "alice", text: "short text" },
    { id: "101", likes: 0, at: 0, text: "a".repeat(600) },
  ]);
});

test("cleanRelations validates new post fields and user followers", () => {
  const store = loadStore(fakeChrome());

  // 1. Valid fields
  const valid = store.cleanRelations(
    JSON.stringify({
      u: [
        { handle: "alice", name: "Alice", id: "1", following: true, followedBy: true, followers: 46000 },
        { handle: "bob", followers: 0 },
      ],
      v: [
        { id: "100", views: 15000, replies: 23, author: "alice", authorFollowers: 46000, inReplyTo: "90" },
        { id: "101", views: 0, replies: 0, author: "bob", authorFollowers: 0 },
        { id: "102", replies: 5, author: "carol" },
        { id: "103" },
      ],
      at: 100,
    })
  );

  assert.deepStrictEqual(valid.u, [
    { handle: "alice", name: "Alice", id: "1", following: true, followedBy: true, followers: 46000 },
    { handle: "bob", name: null, id: null, followers: 0 },
  ]);

  assert.deepStrictEqual(valid.v, [
    { id: "100", views: 15000, replies: 23, author: "alice", authorFollowers: 46000, inReplyTo: "90" },
    { id: "101", views: 0, replies: 0, author: "bob", authorFollowers: 0 },
    { id: "102", replies: 5, author: "carol" },
    { id: "103" },
  ]);

  // 2. Malformed fields are rejected/dropped
  const malformed = store.cleanRelations(
    JSON.stringify({
      u: [
        { handle: "bad_f1", followers: -1 },
        { handle: "bad_f2", followers: 10.5 },
        { handle: "bad_f3", followers: "500" },
        { handle: "good_user", followers: 100 },
      ],
      v: [
        { id: "201", replies: -1 },
        { id: "202", replies: "10" },
        { id: "203", replies: 2.5 },
        { id: "204", author: "/invalid handle" },
        { id: "205", author: "author_handle_too_long_for_x" },
        { id: "206", author: 123 },
        { id: "207", authorFollowers: -10 },
        { id: "208", authorFollowers: "46000" },
        { id: "209", authorFollowers: 1.2 },
        { id: "210", inReplyTo: "not an id" },
        { id: "211", inReplyTo: 12345 },
        { id: "invalid_id", replies: 5 },
        { id: "212", views: 100, unknownExtra: "stripMe" },
      ],
      at: 200,
    })
  );

  assert.deepStrictEqual(malformed.u, [
    { handle: "good_user", name: null, id: null, followers: 100 },
  ]);

  assert.deepStrictEqual(malformed.v, [
    { id: "212", views: 100 },
  ]);
});

test("cleanRelations validates followingCount on user entries", () => {
  const store = loadStore(fakeChrome());
  const r = store.cleanRelations(
    JSON.stringify({
      u: [
        { handle: "u1", followingCount: 50 },
        { handle: "u2", followingCount: 0 },
        { handle: "u3", followers: 100, followingCount: 20 },
        { handle: "bad_fg1", followingCount: -1 },
        { handle: "bad_fg2", followingCount: 1.5 },
        { handle: "bad_fg3", followingCount: "100" },
      ],
      at: 10,
    })
  );
  assert.deepStrictEqual(r.u, [
    { handle: "u1", name: null, id: null, followingCount: 50 },
    { handle: "u2", name: null, id: null, followingCount: 0 },
    { handle: "u3", name: null, id: null, followers: 100, followingCount: 20 },
  ]);
});

test("cleanRelations validates inbound candidates n", () => {
  const store = loadStore(fakeChrome());

  // 1. Valid candidates
  const valid = store.cleanRelations(
    JSON.stringify({
      n: [
        {
          kind: "like",
          from: { handle: "liker_bob", id: "102", name: "Bob Liker" },
          key: "L:102:501",
          at: 1760000001000,
        },
        {
          kind: "reply",
          from: { handle: "replier_frank", id: "106", name: "Frank Replier" },
          key: "P:601",
          at: 1760000002000,
        },
        {
          kind: "quote",
          from: { handle: "quoter_carol", id: null, name: null },
          key: "P:602",
          at: 1760000003000,
        },
        {
          kind: "mention",
          from: { handle: "mentioner_dan", id: "108" },
          key: "P:603",
          at: 1760000004000,
        },
      ],
      at: 100,
    })
  );

  assert.deepStrictEqual(valid.n, [
    {
      kind: "like",
      from: { handle: "liker_bob", id: "102", name: "Bob Liker" },
      key: "L:102:501",
      at: 1760000001000,
    },
    {
      kind: "reply",
      from: { handle: "replier_frank", id: "106", name: "Frank Replier" },
      key: "P:601",
      at: 1760000002000,
    },
    {
      kind: "quote",
      from: { handle: "quoter_carol", id: null, name: null },
      key: "P:602",
      at: 1760000003000,
    },
    {
      kind: "mention",
      from: { handle: "mentioner_dan", id: "108", name: null },
      key: "P:603",
      at: 1760000004000,
    },
  ]);

  // 2. Malformed candidates are dropped or sanitized
  const malformed = store.cleanRelations(
    JSON.stringify({
      n: [
        null, // non-object dropped
        "string entry", // non-object dropped
        { kind: "unknown_kind", from: { handle: "alice" }, key: "P:100" }, // invalid kind dropped
        { kind: "like" }, // missing from dropped
        { kind: "like", from: "not an object", key: "L:1:2" }, // from not object dropped
        { kind: "like", from: { handle: "invalid/handle" }, key: "L:1:2" }, // invalid handle dropped
        { kind: "like", from: { handle: "handle_is_too_long_for_x" }, key: "L:1:2" }, // handle too long dropped
        { kind: "like", from: { handle: "bob" }, key: "bad_key" }, // key without L:/P: prefix dropped
        { kind: "like", from: { handle: "bob" }, key: "X:100" }, // wrong prefix dropped
        { kind: "like", from: { handle: "bob" }, key: "P:" }, // empty id dropped
        { kind: "like", from: { handle: "bob" }, key: "P:abc" }, // non-numeric id dropped
        { kind: "like", from: { handle: "bob" }, key: "P:123456789012345678901" }, // >20 digits dropped
        {
          kind: "reply",
          from: {
            handle: "good_user",
            id: "not_a_valid_id", // invalid id sanitized to null
            name: "A".repeat(150), // long name truncated to 100
          },
          key: "P:999",
          at: "not a number", // fallback to Date.now
        },
      ],
      at: 200,
    })
  );

  assert.strictEqual(malformed.n.length, 1);
  assert.strictEqual(malformed.n[0].kind, "reply");
  assert.strictEqual(malformed.n[0].from.handle, "good_user");
  assert.strictEqual(malformed.n[0].from.id, null);
  assert.strictEqual(malformed.n[0].from.name, "A".repeat(100));
  assert.strictEqual(malformed.n[0].key, "P:999");
  assert.ok(typeof malformed.n[0].at === "number");
});

test("untriple collapses three identical copies and keeps non-triples", () => {
  const store = loadStore(fakeChrome());
  assert.strictEqual(store.untriple("hello\nhello\nhello"), "hello", "simple triple collapses");
  assert.strictEqual(store.untriple("a\na\na"), "a", "single character triple collapses");
  assert.strictEqual(store.untriple("multi\nline\nmulti\nline\nmulti\nline"), "multi\nline", "multi-line triple collapses");
  assert.strictEqual(store.untriple("你好\n你好\n你好"), "你好", "Chinese triple collapses");
  assert.strictEqual(store.untriple("hello\nhello"), "hello\nhello", "two copies stay");
  assert.strictEqual(store.untriple("好\n好"), "好\n好", "two Chinese characters stay");
  assert.strictEqual(store.untriple("hello\nworld\nhello"), "hello\nworld\nhello", "differing copies stay");
  assert.strictEqual(store.untriple("a\nb\nc"), "a\nb\nc", "three different lines stay");
  assert.strictEqual(store.untriple(""), "", "empty text stays");
  assert.strictEqual(store.untriple("\n\n"), "\n\n", "empty a does not collapse");
  assert.strictEqual(store.untriple("just a line"), "just a line", "single line stays");
  assert.strictEqual(store.untriple(null), null, "non-string passes through");
});

test("migrates v2 store with tripled entries to v3 with one copy each", async () => {
  const chrome = fakeChrome({
    "xh:v": 2,
    "xh:sent": [
      { t: 100, text: "Great idea!\nGreat idea!\nGreat idea!", kind: "reply", to: "alice" },
      { t: 200, text: "two copies\ntwo copies", kind: "reply", to: "bob" },
      { t: 300, text: "a\nb\nc", kind: "post", to: null },
      { t: 400, text: "Short\nShort\nShort", kind: "post", to: null },
    ],
  });
  const store = loadStore(chrome);
  const s = await store.get();
  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.strictEqual(s.sent.length, 4, "entry count is unchanged");
  assert.deepStrictEqual(s.sent[0], { t: 100, text: "Great idea!", kind: "reply", to: "alice" });
  assert.deepStrictEqual(s.sent[1], { t: 200, text: "two copies\ntwo copies", kind: "reply", to: "bob" });
  assert.deepStrictEqual(s.sent[2], { t: 300, text: "a\nb\nc", kind: "post", to: null });
  assert.deepStrictEqual(s.sent[3], { t: 400, text: "Short", kind: "post", to: null });
  assert.deepStrictEqual(chrome.data["xh:sent"], s.sent);
});

test("a v1 store migrates through all steps (v1 -> v2 -> v3 -> v4 -> v5 -> v6)", async () => {
  const chrome = fakeChrome({
    xh: {
      settings: { hud: false },
      sent: [
        { t: 1, text: "tripled\ntripled\ntripled", kind: "reply", to: "alice" },
        { t: 2, text: "two\ntwo", kind: "post", to: null },
      ],
      rel: { alice: { f: true, fb: true, t: 1 } },
      days: { "2026-10-15": { likes: 3 } },
    },
  });
  const store = loadStore(chrome);
  const s = await store.get();
  assert.ok(!("xh" in chrome.data), "legacy key removed");
  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.deepStrictEqual(s.sent, [
    { t: 1, text: "tripled", kind: "reply", to: "alice" },
    { t: 2, text: "two\ntwo", kind: "post", to: null },
  ]);
  assert.deepStrictEqual(chrome.data["xh:sent"], s.sent);
  assert.deepStrictEqual(s.rel.alice, { f: true, fb: true, t: 1, mAt: 1 });
  assert.strictEqual(s.settings.hud, false);
  assert.strictEqual(s.days["2026-10-15"].likes, 3);
  assert.deepStrictEqual(s.keys, {});
});

test("replaceAll cleans tripled entries when importing an old export file", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  await store.replaceAll({
    sent: [
      { t: 1, text: "replying\nreplying\nreplying", kind: "reply", to: "alice" },
      { t: 2, text: "stay\nstay", kind: "reply", to: "bob" },
      { t: 3, text: "three\ndifferent\nlines", kind: "post" },
      { t: 4, text: "", kind: "post" },
    ],
  });
  const s = await store.get();
  assert.deepStrictEqual(s.sent, [
    { t: 1, text: "replying", kind: "reply", to: "alice" },
    { t: 2, text: "stay\nstay", kind: "reply", to: "bob" },
    { t: 3, text: "three\ndifferent\nlines", kind: "post", to: null },
    { t: 4, text: "", kind: "post", to: null },
  ]);
});

test("replied part caps at 5,000 entries dropping the oldest timestamps", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. In cleanState / replaceAll:
  const overflow = {};
  for (let i = 1; i <= 5005; i++) {
    overflow[String(i)] = i * 10; // id: "1" has t: 10 (oldest), id: "5005" has t: 50050 (newest)
  }
  await store.replaceAll({ replied: overflow });
  const s1 = await store.get();
  assert.strictEqual(Object.keys(s1.replied).length, 5000);
  assert.strictEqual(s1.replied["1"], undefined, "oldest id 1 dropped");
  assert.strictEqual(s1.replied["5"], undefined, "oldest id 5 dropped");
  assert.strictEqual(s1.replied["6"], 60, "id 6 kept");
  assert.strictEqual(s1.replied["5005"], 50050, "newest id 5005 kept");

  // 2. In store.update:
  await store.update(["replied"], (s) => {
    s.replied["99999"] = 999990;
  });
  const s2 = await store.get();
  assert.strictEqual(Object.keys(s2.replied).length, 5000);
  assert.strictEqual(s2.replied["6"], undefined, "oldest id 6 dropped after update overflow");
  assert.strictEqual(s2.replied["99999"], 999990, "new entry kept");
});

test("cleanState drops malformed replied ids and old exports import with empty set", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. Old export without replied field
  await store.replaceAll({
    settings: {},
    sent: [],
  });
  const s1 = await store.get();
  assert.deepStrictEqual(s1.replied, {}, "old export gets empty replied default");

  // 2. Malformed ids dropped
  await store.replaceAll({
    replied: {
      "12345": 100,
      "67890": 200,
      "not-an-id": 300,
      "/evil.com": 400,
      "123_456": 500,
      "": 600,
      "99999999999999999999": 700, // 20 digits valid ID
      "999999999999999999999": 800, // 21 digits (>20) dropped
    },
  });
  const s2 = await store.get();
  assert.deepStrictEqual(s2.replied, {
    "12345": 100,
    "67890": 200,
    "99999999999999999999": 700,
  });
});

test("relMeta.me defaults safely and cleanState validates its fields", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. Fresh state has defaults
  const fresh = await store.get();
  assert.deepStrictEqual(fresh.relMeta.me, { handle: null, followers: 0, id: null, bio: null, t: 0 });

  // 2. Valid me data preserved
  await store.replaceAll({
    relMeta: {
      last: 10,
      scan: 5,
      me: { handle: "alice_dev", followers: 46000, id: "1001", t: 123456 },
    },
  });
  const s1 = await store.get();
  assert.deepStrictEqual(s1.relMeta.me, {
    handle: "alice_dev",
    followers: 46000,
    id: "1001",
    bio: null,
    t: 123456,
  });

  // 3. Malformed me fields fall back to safe defaults
  await store.replaceAll({
    relMeta: {
      me: {
        handle: "bad handle with spaces",
        followers: -50,
        id: "not_an_id",
        bio: 123,
        t: "bad_time",
      },
    },
  });
  const s2 = await store.get();
  assert.deepStrictEqual(s2.relMeta.me, {
    handle: null,
    followers: 0,
    id: null,
    bio: null,
    t: 0,
  });

  // 4. Missing me in relMeta gets default me
  await store.replaceAll({
    relMeta: { last: 20 },
  });
  const s3 = await store.get();
  assert.strictEqual(s3.relMeta.last, 20);
  assert.deepStrictEqual(s3.relMeta.me, { handle: null, followers: 0, id: null, bio: null, t: 0 });
});

test("reset and replaceAll include replied part", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  await store.update(["replied"], (s) => {
    s.replied["111"] = 1000;
  });
  assert.deepStrictEqual(chrome.data["xh:replied"], { "111": 1000 });

  // reset clears replied
  await store.reset();
  assert.strictEqual(chrome.data["xh:replied"], undefined);
  const fresh = await store.get();
  assert.deepStrictEqual(fresh.replied, {});

  // replaceAll writes replied
  await store.replaceAll({ replied: { "222": 2000 } });
  assert.deepStrictEqual(chrome.data["xh:replied"], { "222": 2000 });
});

test("settings showReplies and showReplied default to true and can be saved", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  const fresh = await store.get();
  assert.strictEqual(fresh.settings.showReplies, true);
  assert.strictEqual(fresh.settings.showReplied, true);

  await store.update(["settings"], (s) => {
    s.settings.showReplies = false;
    s.settings.showReplied = false;
  });
  const updated = await store.get();
  assert.strictEqual(updated.settings.showReplies, false);
  assert.strictEqual(updated.settings.showReplied, false);

  // cleanSettings keeps boolean type, malformed values fall back to defaults
  await store.replaceAll({
    settings: {
      showReplies: "invalid",
      showReplied: null,
    },
  });
  const cleaned = await store.get();
  assert.strictEqual(cleaned.settings.showReplies, true);
  assert.strictEqual(cleaned.settings.showReplied, true);
});

test("capInSeen keeps at most 20,000 entries, dropping the oldest", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. Through cleanState / replaceAll:
  const overflow = {};
  for (let i = 1; i <= 20005; i++) overflow[`P:${i}`] = i * 10;
  await store.replaceAll({ inSeen: overflow });

  const s1 = await store.get();
  assert.strictEqual(Object.keys(s1.inSeen).length, 20000);
  assert.strictEqual(s1.inSeen["P:1"], undefined, "oldest key P:1 dropped");
  assert.strictEqual(s1.inSeen["P:5"], undefined, "oldest key P:5 dropped");
  assert.strictEqual(s1.inSeen["P:6"], 60, "key P:6 kept");
  assert.strictEqual(s1.inSeen["P:20005"], 200050, "newest key kept");

  // 2. In store.update:
  await store.update(["inSeen"], (s) => {
    s.inSeen["L:99:88"] = 999990;
  });
  const s2 = await store.get();
  assert.strictEqual(Object.keys(s2.inSeen).length, 20000);
  assert.strictEqual(s2.inSeen["P:6"], undefined, "oldest key P:6 dropped after update overflow");
  assert.strictEqual(s2.inSeen["L:99:88"], 999990, "new entry kept");
});

test("cleanState handles people[h].in, drops malformed, and imports old exports", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. Old export without inSeen and without in field
  await store.replaceAll({
    settings: {},
    people: {
      alice: { likes: 3, replies: 1, last: 100 },
    },
  });
  const s1 = await store.get();
  assert.deepStrictEqual(s1.inSeen, {}, "old export gets empty inSeen default");
  assert.strictEqual("in" in s1.people.alice, false, "old export has absent in field, not zeros");
  assert.strictEqual(s1.people.alice.likes, 3);

  // 2. Valid people[h].in preserved
  await store.replaceAll({
    people: {
      bob: {
        likes: 1,
        replies: 2,
        last: 50,
        in: { likes: 4, replies: 1, quotes: 2, mentions: 3, last: 150 },
      },
    },
    inSeen: {
      "P:101": 500,
      "L:201:301": 600,
    },
  });
  const s2 = await store.get();
  assert.deepStrictEqual(s2.people.bob.in, {
    likes: 4,
    replies: 1,
    quotes: 2,
    mentions: 3,
    last: 150,
  });
  assert.deepStrictEqual(s2.inSeen, {
    "P:101": 500,
    "L:201:301": 600,
  });

  // 3. Malformed people[h].in and malformed inSeen dropped
  await store.replaceAll({
    people: {
      carol: {
        likes: 0,
        replies: 0,
        last: 0,
        in: "not an object", // non-object dropped
      },
      dan: {
        likes: 0,
        replies: 0,
        last: 0,
        in: [1, 2, 3], // array dropped
      },
      eve: {
        likes: 0,
        replies: 0,
        last: 0,
        in: { likes: "bad", replies: null, quotes: undefined, mentions: -1, last: "time" },
      },
    },
    inSeen: {
      "not_a_key": 100,
      "P:": 200,
      "P:abc": 300,
      "L:1": 400,
      "X:1:2": 500,
      "P:123456789012345678901": 600, // 21 digits dropped
      "P:12345678901234567890": 700, // 20 digits kept
    },
  });
  const s3 = await store.get();
  assert.strictEqual("in" in s3.people.carol, false);
  assert.strictEqual("in" in s3.people.dan, false);
  assert.deepStrictEqual(s3.people.eve.in, {
    likes: 0,
    replies: 0,
    quotes: 0,
    mentions: -1,
    last: 0,
  });
  assert.deepStrictEqual(s3.inSeen, {
    "P:12345678901234567890": 700,
  });
});

test("reset and replaceAll include inSeen part", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  await store.update(["inSeen"], (s) => {
    s.inSeen["P:111"] = 1000;
  });
  assert.deepStrictEqual(chrome.data["xh:inSeen"], { "P:111": 1000 });

  // reset clears inSeen
  await store.reset();
  assert.strictEqual(chrome.data["xh:inSeen"], undefined);
  const fresh = await store.get();
  assert.deepStrictEqual(fresh.inSeen, {});

  // replaceAll writes inSeen
  await store.replaceAll({ inSeen: { "L:2:3": 2000 } });
  assert.deepStrictEqual(chrome.data["xh:inSeen"], { "L:2:3": 2000 });
});

test("setting showInbound defaults to true and can be saved", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  const fresh = await store.get();
  assert.strictEqual(fresh.settings.showInbound, true);

  await store.update(["settings"], (s) => {
    s.settings.showInbound = false;
  });
  const updated = await store.get();
  assert.strictEqual(updated.settings.showInbound, false);

  await store.replaceAll({
    settings: { showInbound: true },
  });
  const cleaned = await store.get();
  assert.strictEqual(cleaned.settings.showInbound, true);
});

test("old v3 settings without new feature switches and pace limits load with defaults and migrate targets", async () => {
  const chrome = fakeChrome({
    "xh:v": 3,
    "xh:settings": {
      targets: ["bob"],
      hud: false,
      followLimit: 25,
      // showAge, showSeen, dupWarn, followWarn, followPace, unfollowPace, paceMinutes, keyAccounts, quietDays omitted
    },
  });
  const store = loadStore(chrome);
  const s = await store.get();

  // Preserves existing settings and migrates targets to keys
  assert.strictEqual(s.settings.targets, undefined);
  assert.strictEqual(s.keys.bob.h, "bob");
  assert.ok(typeof s.keys.bob.t === "number");
  assert.strictEqual(s.settings.hud, false);
  assert.strictEqual(s.settings.followLimit, 25);

  // Missing keys get defaults
  assert.strictEqual(s.settings.showAge, true);
  assert.strictEqual(s.settings.showSeen, true);
  assert.strictEqual(s.settings.dupWarn, true);
  assert.strictEqual(s.settings.followWarn, true);
  assert.strictEqual(s.settings.followPace, 10);
  assert.strictEqual(s.settings.unfollowPace, 10);
  assert.strictEqual(s.settings.paceMinutes, 60);
  assert.strictEqual(s.settings.keyAccounts, true);
  assert.strictEqual(s.settings.quietDays, 14);

  // Can be updated and saved
  await store.update(["settings"], (st) => {
    st.settings.showAge = false;
    st.settings.showSeen = false;
    st.settings.dupWarn = false;
    st.settings.followWarn = false;
    st.settings.followPace = 15;
    st.settings.unfollowPace = 20;
    st.settings.paceMinutes = 30;
    st.settings.keyAccounts = false;
    st.settings.quietDays = 7;
  });
  const updated = await store.get();
  assert.strictEqual(updated.settings.showAge, false);
  assert.strictEqual(updated.settings.showSeen, false);
  assert.strictEqual(updated.settings.dupWarn, false);
  assert.strictEqual(updated.settings.followWarn, false);
  assert.strictEqual(updated.settings.followPace, 15);
  assert.strictEqual(updated.settings.unfollowPace, 20);
  assert.strictEqual(updated.settings.paceMinutes, 30);
  assert.strictEqual(updated.settings.keyAccounts, false);
  assert.strictEqual(updated.settings.quietDays, 7);

  // cleanSettings / replaceAll validates types and falls back to defaults for bad values
  await store.replaceAll({
    settings: {
      showAge: "no",
      showSeen: 123,
      dupWarn: null,
      followWarn: {},
      followPace: "fast",
      unfollowPace: NaN,
      paceMinutes: -Infinity,
      keyAccounts: "invalid",
      quietDays: null,
    },
  });
  const cleaned = await store.get();
  assert.strictEqual(cleaned.settings.showAge, true);
  assert.strictEqual(cleaned.settings.showSeen, true);
  assert.strictEqual(cleaned.settings.dupWarn, true);
  assert.strictEqual(cleaned.settings.followWarn, true);
  assert.strictEqual(cleaned.settings.followPace, 10);
  assert.strictEqual(cleaned.settings.unfollowPace, 10);
  assert.strictEqual(cleaned.settings.paceMinutes, 60);
  assert.strictEqual(cleaned.settings.keyAccounts, true);
  assert.strictEqual(cleaned.settings.quietDays, 14);
});

test("cleanState validates pace part, drops malformed data, and caps at newest 100", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. Old export without pace field imports with empty lists
  await store.replaceAll({
    settings: {},
    sent: [],
  });
  const s1 = await store.get();
  assert.deepStrictEqual(s1.pace, { follows: [], unfollows: [] });

  // 2. Non-object pace or non-array fields fall back to empty lists
  await store.replaceAll({ pace: "not an object" });
  assert.deepStrictEqual((await store.get()).pace, { follows: [], unfollows: [] });

  await store.replaceAll({ pace: { follows: "not an array", unfollows: 123 } });
  assert.deepStrictEqual((await store.get()).pace, { follows: [], unfollows: [] });

  // 3. Drops negative numbers, non-numbers, NaN, Infinity, and sorts/preserves valid numbers
  await store.replaceAll({
    pace: {
      follows: [200, -1, "bad", null, NaN, Infinity, -Infinity, {}, 100, 300],
      unfollows: [-50, 500, undefined, 400],
      extraJunk: true,
    },
  });
  const s2 = await store.get();
  assert.deepStrictEqual(s2.pace, {
    follows: [100, 200, 300],
    unfollows: [400, 500],
  });

  // 4. Caps at newest 100 entries when > 100 items are provided
  const overflow = [];
  for (let i = 1; i <= 110; i++) overflow.push(i * 10); // 10, 20, ..., 1100
  await store.replaceAll({
    pace: {
      follows: overflow,
      unfollows: [],
    },
  });
  const s3 = await store.get();
  assert.strictEqual(s3.pace.follows.length, 100);
  assert.strictEqual(s3.pace.follows[0], 110, "oldest 10 dropped");
  assert.strictEqual(s3.pace.follows[99], 1100, "newest kept");
});

test("prunePace drops times older than 24h, keeps newest 100, and filters invalid elements", () => {
  const store = loadStore(fakeChrome());
  const now = 100_000_000;
  const H24 = 24 * 60 * 60 * 1000; // 86,400,000

  // 1. Drops times older than 24 hours, keeps times within 24 hours
  const input = [
    now - H24 - 1000, // older than 24h -> drop
    now - H24,        // exactly 24h -> keep
    now - 3600_000,   // 1h ago -> keep
    now - 60_000,     // 1m ago -> keep
    now,              // current -> keep
  ];
  const pruned = store.prunePace(input, now);
  assert.deepStrictEqual(pruned, [
    now - H24,
    now - 3600_000,
    now - 60_000,
    now,
  ]);

  // Input array is not mutated
  assert.strictEqual(input.length, 5);

  // 2. Drops non-numbers, negative numbers, NaN, and Infinity
  const messy = [now - 1000, -5, "string", null, NaN, Infinity, now - 500];
  assert.deepStrictEqual(store.prunePace(messy, now), [now - 1000, now - 500]);

  // 3. Keeps at most newest 100
  const many = [];
  for (let i = 1; i <= 105; i++) {
    many.push(now - 1000 + i);
  }
  const capped = store.prunePace(many, now);
  assert.strictEqual(capped.length, 100);
  assert.strictEqual(capped[0], now - 1000 + 6, "oldest 5 dropped");
  assert.strictEqual(capped[99], now - 1000 + 105, "newest kept");

  // 4. Non-array returns empty array
  assert.deepStrictEqual(store.prunePace(null, now), []);
  assert.deepStrictEqual(store.prunePace("not an array", now), []);

  // 5. Default now parameter uses Date.now()
  const realNow = Date.now();
  const recent = [realNow - 1000];
  const old = [realNow - H24 - 10000];
  assert.deepStrictEqual(store.prunePace(recent), recent);
  assert.deepStrictEqual(store.prunePace(old), []);
});

test("reset and replaceAll include pace part", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  await store.update(["pace"], (s) => {
    s.pace.follows.push(1000);
    s.pace.unfollows.push(2000);
  });
  assert.deepStrictEqual(chrome.data["xh:pace"], { follows: [1000], unfollows: [2000] });

  // reset clears pace
  await store.reset();
  assert.strictEqual(chrome.data["xh:pace"], undefined);
  const fresh = await store.get();
  assert.deepStrictEqual(fresh.pace, { follows: [], unfollows: [] });

  // replaceAll writes pace
  await store.replaceAll({ pace: { follows: [3000], unfollows: [4000] } });
  assert.deepStrictEqual(chrome.data["xh:pace"], { follows: [3000], unfollows: [4000] });
});

test("VERSION 4 migrate moves settings.targets into keys and deletes settings.targets", async () => {
  const chrome = fakeChrome({
    "xh:v": 3,
    "xh:settings": { targets: ["Alice", "Bob"], hud: true },
  });
  const store = loadStore(chrome);
  const before = Date.now();
  const s = await store.get();
  const after = Date.now();

  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.strictEqual(s.settings.targets, undefined);
  assert.strictEqual(chrome.data["xh:settings"].targets, undefined);
  assert.deepStrictEqual(s.keys, {
    alice: { h: "Alice", t: s.keys.alice.t },
    bob: { h: "Bob", t: s.keys.bob.t },
  });
  assert.ok(s.keys.alice.t >= before && s.keys.alice.t <= after);
  assert.ok(s.keys.bob.t >= before && s.keys.bob.t <= after);
  assert.deepStrictEqual(chrome.data["xh:keys"], s.keys);
});

test("cleanState converts settings.targets from old exports into keys", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  const before = Date.now();
  await store.replaceAll({
    settings: { targets: ["Carol", "Dan", "/invalid", 123] },
  });
  const after = Date.now();
  const s = await store.get();

  assert.strictEqual(s.settings.targets, undefined);
  assert.strictEqual(Object.keys(s.keys).length, 2);
  assert.deepStrictEqual(s.keys.carol, { h: "Carol", t: s.keys.carol.t });
  assert.deepStrictEqual(s.keys.dan, { h: "Dan", t: s.keys.dan.t });
  assert.ok(s.keys.carol.t >= before && s.keys.carol.t <= after);
  assert.ok(s.keys.dan.t >= before && s.keys.dan.t <= after);
});

test("cleanState validates keys, dropping invalid handles and invalid timestamps", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  await store.replaceAll({
    keys: {
      Alice: { h: "Alice", t: 100 },
      bob: { h: "/bad_handle", t: 200 }, // invalid display handle falls back to key
      carol: { h: "Carol", t: -1 }, // negative t dropped
      dan: { h: "Dan", t: "not_a_num" }, // non-number t dropped
      eve: { h: "Eve", t: NaN }, // NaN t dropped
      frank: { h: "Frank", t: Infinity }, // Infinity t dropped
      "/evil.com": { h: "evil", t: 300 }, // invalid handle key dropped
      "a b": { h: "ab", t: 400 }, // handle with space dropped
      grace: "not_an_obj", // non-object dropped
      heidi: null, // null dropped
      judy: { h: "Judy", t: 0 }, // 0 is valid non-negative timestamp
    },
  });
  const s = await store.get();
  assert.deepStrictEqual(s.keys, {
    alice: { h: "Alice", t: 100 },
    bob: { h: "bob", t: 200 },
    judy: { h: "Judy", t: 0 },
  });
});

test("keys are capped at 1,000 dropping the oldest by timestamp", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  // 1. In cleanState / replaceAll:
  const overflow = {};
  for (let i = 1; i <= 1005; i++) {
    overflow[`u_${i}`] = { h: `U_${i}`, t: i * 10 }; // u_1 has t: 10 (oldest), u_1005 has t: 10050 (newest)
  }
  await store.replaceAll({ keys: overflow });
  const s1 = await store.get();
  assert.strictEqual(Object.keys(s1.keys).length, 1000);
  assert.strictEqual(s1.keys["u_1"], undefined, "oldest u_1 dropped");
  assert.strictEqual(s1.keys["u_5"], undefined, "oldest u_5 dropped");
  assert.deepStrictEqual(s1.keys["u_6"], { h: "U_6", t: 60 });
  assert.deepStrictEqual(s1.keys["u_1005"], { h: "U_1005", t: 10050 });

  // 2. In store.update:
  await store.update(["keys"], (s) => {
    s.keys["newest"] = { h: "Newest", t: 999990 };
  });
  const s2 = await store.get();
  assert.strictEqual(Object.keys(s2.keys).length, 1000);
  assert.strictEqual(s2.keys["u_6"], undefined, "oldest u_6 dropped after update overflow");
  assert.deepStrictEqual(s2.keys["newest"], { h: "Newest", t: 999990 });
});

test("reset and replaceAll include keys part", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  await store.update(["keys"], (s) => {
    s.keys["alice"] = { h: "Alice", t: 1000 };
  });
  assert.deepStrictEqual(chrome.data["xh:keys"], { alice: { h: "Alice", t: 1000 } });

  // reset clears keys
  await store.reset();
  assert.strictEqual(chrome.data["xh:keys"], undefined);
  const fresh = await store.get();
  assert.deepStrictEqual(fresh.keys, {});

  // replaceAll writes keys
  await store.replaceAll({ keys: { bob: { h: "Bob", t: 2000 } } });
  assert.deepStrictEqual(chrome.data["xh:keys"], { bob: { h: "Bob", t: 2000 } });
});

test("cleanNote validates handle keys, status values, tags, text, and timestamps; drops empty notes", () => {
  const store = loadStore(fakeChrome());
  const { cleanNote } = store;

  // Invalid handle or reserved proto
  assert.strictEqual(cleanNote("invalid handle!", { text: "hi" }), null);
  assert.strictEqual(cleanNote("__proto__", { text: "hi" }), null);
  assert.strictEqual(cleanNote("alice", null), null);

  // Status filtering: valid vs invalid
  assert.strictEqual(cleanNote("alice", { s: "reach" }).s, "reach");
  assert.strictEqual(cleanNote("alice", { s: "unknown_status", text: "ok" }).s, undefined);

  // Tags: trim, length 1-20, case-folded deduplication, cap at 5
  const cleanedTags = cleanNote("alice", {
    tags: ["  tag1  ", "#tag1", "TAG1", "", "#", "a".repeat(21), "设".repeat(20), "tag2", "tag3", "tag4", "tag5"],
  });
  assert.deepStrictEqual(cleanedTags.tags, ["tag1", "设".repeat(20), "tag2", "tag3", "tag4"]);

  // Text: slice at MAX_NOTE_TEXT (500)
  const longText = "x".repeat(600);
  const cleanedText = cleanNote("alice", { text: longText });
  assert.strictEqual(cleanedText.text.length, 500);
  // Counted in characters, so an emoji is never cut in half
  const emoji = cleanNote("alice", { text: "  " + "😀".repeat(600) + "  " }).text;
  assert.strictEqual(Array.from(emoji).length, 500);
  assert.strictEqual(emoji, "😀".repeat(500));

  // Timestamps: non-negative integers
  const withTimes = cleanNote("alice", { text: "hi", t: 1000, u: 2000 });
  assert.strictEqual(withTimes.t, 1000);
  assert.strictEqual(withTimes.u, 2000);
  const backwards = cleanNote("alice", { text: "hi", t: 3000, u: 1000 });
  assert.strictEqual(backwards.u, 3000, "u is never before t");

  // Id preservation when valid
  assert.strictEqual(cleanNote("alice", { text: "hi", id: "12345678" }).id, "12345678");
  assert.strictEqual(cleanNote("alice", { text: "hi", id: "not_a_valid_id" }).id, undefined);

  // Empty note (no status, no tags, no text) drops completely
  assert.strictEqual(cleanNote("alice", { s: "invalid", tags: [], text: "" }), null);
  assert.strictEqual(cleanNote("alice", {}), null);
});

test("saveNote saves valid note, updates existing note without cap refusal, and drops empty note", () => {
  const store = loadStore(fakeChrome());
  const { saveNote } = store;
  const notes = {};

  // 1. Save fresh note
  const res1 = saveNote(notes, "Alice", { s: "reach", tags: ["vip"], text: "Met at meetup" }, 1000);
  assert.strictEqual(res1.ok, true);
  assert.strictEqual(notes.alice.h, "Alice");
  assert.strictEqual(notes.alice.s, "reach");
  assert.deepStrictEqual(notes.alice.tags, ["vip"]);
  assert.strictEqual(notes.alice.text, "Met at meetup");
  assert.strictEqual(notes.alice.t, 1000);
  assert.strictEqual(notes.alice.u, 1000);

  // 2. Update existing note keeps created time t, updates u
  const res2 = saveNote(notes, "alice", { s: "touch", text: "Followed up" }, 2000);
  assert.strictEqual(res2.ok, true);
  assert.strictEqual(notes.alice.s, "touch");
  assert.strictEqual(notes.alice.text, "Followed up");
  assert.strictEqual(notes.alice.t, 1000, "original t preserved");
  assert.strictEqual(notes.alice.u, 2000, "u updated to now");

  // 3. Empty note deletes existing
  const res3 = saveNote(notes, "alice", { text: "" });
  assert.strictEqual(res3.ok, true);
  assert.strictEqual(res3.deleted, true);
  assert.strictEqual(notes.alice, undefined, "alice deleted");

  // Deleting non-existent empty note returns ok and deleted
  const res4 = saveNote(notes, "bob", null);
  assert.strictEqual(res4.ok, true);
  assert.strictEqual(res4.deleted, true);

  // Invalid handle
  assert.deepStrictEqual(saveNote(notes, "not a handle", { text: "x" }), { ok: false, reason: "handle" });
});

test("saveNote cap refuses new notes when 5,000 notes reached without dropping existing notes", () => {
  const store = loadStore(fakeChrome());
  const { saveNote } = store;
  const notes = {};

  // Fill up to 5000 notes
  for (let i = 0; i < 5000; i++) {
    notes[`user_${i}`] = { h: `User_${i}`, text: `Note ${i}`, t: 100, u: 100 };
  }
  assert.strictEqual(Object.keys(notes).length, 5000);

  // Attempt to add 5001st note is refused
  const refused = saveNote(notes, "new_user", { text: "Too many" }, 200);
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(refused.reason, "full");
  assert.strictEqual(Object.keys(notes).length, 5000, "cap maintained, no notes added");
  assert.strictEqual(notes["new_user"], undefined);
  assert.strictEqual(notes["user_0"].text, "Note 0", "existing notes never dropped to make room");

  // Updating an existing note among the 5000 is still allowed
  const updated = saveNote(notes, "user_0", { text: "Updated note 0" }, 300);
  assert.strictEqual(updated.ok, true);
  assert.strictEqual(notes["user_0"].text, "Updated note 0");
});

test("cleanState caps notes at 5,000 keeping the newest edited by u", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  const overflow = {};
  for (let i = 1; i <= 5005; i++) {
    overflow[`u_${i}`] = { h: `U_${i}`, text: `Note ${i}`, t: i * 10, u: i * 10 };
  }

  await store.replaceAll({ notes: overflow });
  const s = await store.get();
  assert.strictEqual(Object.keys(s.notes).length, 5000);
  assert.strictEqual(s.notes["u_1"], undefined, "oldest u_1 dropped");
  assert.strictEqual(s.notes["u_5"], undefined, "oldest u_5 dropped");
  assert.deepStrictEqual(s.notes["u_6"].h, "U_6");
  assert.deepStrictEqual(s.notes["u_5005"].h, "U_5005");
});

test("renameNote moves note to new handle when id matches, updates h, and handles missing id", () => {
  const store = loadStore(fakeChrome());
  const { renameNote } = store;
  const notes = {
    carol_old: { h: "carol_old", id: "987654321", s: "work", text: "Partner", t: 100, u: 100 },
  };

  // Missing id or invalid input changes nothing
  assert.strictEqual(renameNote(notes, "999999999", "carol_new"), false);
  assert.strictEqual(renameNote(notes, "not-an-id", "carol_new"), false);
  assert.ok(notes.carol_old, "note untouched when id not found");

  // Matching id moves note to new handle and updates h
  assert.strictEqual(renameNote(notes, "987654321", "Carol_New"), true);
  assert.strictEqual(notes.carol_new.h, "Carol_New");
  assert.strictEqual(notes.carol_old, undefined, "old handle removed");
  assert.strictEqual(notes.carol_new.s, "work");
  assert.strictEqual(notes.carol_new.text, "Partner");

  // Already under that handle: nothing to do
  assert.strictEqual(renameNote(notes, "987654321", "CAROL_NEW"), false);

  // Both keys hold a note: the one edited last wins
  const both = {
    dan: { h: "dan", id: "111", text: "older", t: 1, u: 10 },
    dan2: { h: "dan2", text: "newer", t: 1, u: 20 },
  };
  assert.strictEqual(renameNote(both, "111", "dan2"), true);
  assert.strictEqual(both.dan, undefined);
  assert.strictEqual(both.dan2.text, "newer");
  const both2 = {
    eve: { h: "eve", id: "222", text: "newer", t: 1, u: 30 },
    eve2: { h: "eve2", text: "older", t: 1, u: 20 },
  };
  renameNote(both2, "222", "eve2");
  assert.strictEqual(both2.eve2.text, "newer");
  assert.strictEqual(both2.eve2.h, "eve2");
});

test("export and import round trip preserves notes, and reset clears notes", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  await store.update(["notes"], (s) => {
    s.notes["alice"] = { h: "Alice", id: "12345", s: "reach", tags: ["design"], text: "Nice work", t: 10, u: 20 };
  });
  assert.deepStrictEqual(chrome.data["xh:notes"], {
    alice: { h: "Alice", id: "12345", s: "reach", tags: ["design"], text: "Nice work", t: 10, u: 20 },
  });

  // reset clears notes
  await store.reset();
  assert.strictEqual(chrome.data["xh:notes"], undefined);
  const fresh = await store.get();
  assert.deepStrictEqual(fresh.notes, {});

  // replaceAll restores notes
  await store.replaceAll({
    notes: {
      bob: { h: "Bob", s: "touch", text: "Followup", t: 30, u: 40 },
    },
  });
  assert.deepStrictEqual(chrome.data["xh:notes"], {
    bob: { h: "Bob", s: "touch", text: "Followup", t: 30, u: 40 },
  });
});

test("cleanState and replaceAll handle old exports without notes gracefully", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);

  await store.replaceAll({
    settings: { hud: false },
    people: { alice: { likes: 1, replies: 0, last: 1 } },
  });
  const s = await store.get();
  assert.strictEqual(s.settings.hud, false);
  assert.deepStrictEqual(s.notes, {}, "defaults to empty notes object without throwing");
});

test("cleanRelations keeps relationship flags three-state: true, false, or left out", () => {
  const store = loadStore(fakeChrome());
  const r = store.cleanRelations(JSON.stringify({ u: [
    { handle: "mutual", following: true, followedBy: true },
    { handle: "lost", following: true, followedBy: false },
    { handle: "partial", following: true },
    { handle: "unknown" },
    { handle: "junk", following: "true", followedBy: 1 },
  ] }));
  const byHandle = Object.fromEntries(r.u.map((u) => [u.handle, u]));
  assert.strictEqual(byHandle.mutual.followedBy, true);
  assert.strictEqual(byHandle.lost.followedBy, false);
  assert.strictEqual(byHandle.partial.following, true);
  assert.ok(!("followedBy" in byHandle.partial));
  for (const h of ["unknown", "junk"]) {
    assert.ok(!("following" in byHandle[h]), h);
    assert.ok(!("followedBy" in byHandle[h]), h);
  }
});

test("rel entries keep valid unfollow timestamps and drop bad ones; old entries import unchanged", async () => {
  const chrome = fakeChrome({ "xh:v": 4 });
  const store = loadStore(chrome);
  await store.replaceAll({
    rel: {
      old: { f: true, fb: true, t: 1 },
      lost: { f: true, fb: false, t: 2, mAt: 10, lostAt: 20, ackAt: 30 },
      zero: { f: true, fb: false, t: 3, mAt: 0, lostAt: 0, ackAt: 0 },
      bad: { f: true, fb: false, t: 4, mAt: -1, lostAt: 1.5, ackAt: "30" },
    },
  });
  const s = await store.get();
  assert.deepStrictEqual(s.rel, {
    old: { f: true, fb: true, id: null, n: null, t: 1 },
    lost: { f: true, fb: false, id: null, n: null, t: 2, mAt: 10, lostAt: 20, ackAt: 30 },
    zero: { f: true, fb: false, id: null, n: null, t: 3, mAt: 0, lostAt: 0, ackAt: 0 },
    bad: { f: true, fb: false, id: null, n: null, t: 4 },
  });
});

test("VERSION 5 migrate gives mutuals stored before unfollow detection a baseline", async () => {
  const chrome = fakeChrome({ "xh:v": 4, "xh:rel": {
    mutual: { f: true, fb: true, id: null, n: null, t: 70 },
    following: { f: true, fb: false, id: null, n: null, t: 80 },
    follower: { f: false, fb: true, id: null, n: null, t: 90 },
  } });
  const store = loadStore(chrome);
  const s = await store.get();
  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.deepStrictEqual(s.rel.mutual, { f: true, fb: true, id: null, n: null, t: 70, mAt: 70 });
  assert.ok(!("mAt" in s.rel.following));
  assert.ok(!("mAt" in s.rel.follower));
  // A former mutual seen again without following back is now caught.
  const seen = store.nextRel(s.rel.mutual, { following: true, followedBy: false }, 100);
  assert.strictEqual(seen.lostAt, 100);
});

test("VERSION 5 migrate leaves rel alone when there is no mutual to fix", async () => {
  const chrome = fakeChrome({ "xh:v": 4, "xh:rel": { bob: { f: true, fb: false, t: 1 } } });
  const store = loadStore(chrome);
  await store.get();
  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.deepStrictEqual(chrome.writes, [["xh:v"], ["xh:v"]]);
});

test("old settings and old export without hudRight/hudBottom load with 16/16, and non-numbers fall back to 16", async () => {
  // Old settings in storage without hudRight/hudBottom
  const chrome1 = fakeChrome({ "xh:v": 4, "xh:settings": { hud: true } });
  const s1 = await loadStore(chrome1).get();
  assert.strictEqual(s1.settings.hudRight, 16);
  assert.strictEqual(s1.settings.hudBottom, 16);

  // Old export imported via replaceAll without hudRight/hudBottom
  const chrome2 = fakeChrome({ "xh:v": 4 });
  const store2 = loadStore(chrome2);
  await store2.replaceAll({
    settings: { hud: false, followLimit: 25 },
  });
  const s2 = await store2.get();
  assert.strictEqual(s2.settings.hud, false);
  assert.strictEqual(s2.settings.hudRight, 16);
  assert.strictEqual(s2.settings.hudBottom, 16);

  // Non-numbers fall back to 16
  const chrome3 = fakeChrome({
    "xh:v": 4,
    "xh:settings": { hudRight: "invalid", hudBottom: NaN },
  });
  const s3 = await loadStore(chrome3).get();
  assert.strictEqual(s3.settings.hudRight, 16);
  assert.strictEqual(s3.settings.hudBottom, 16);

  // Valid numbers are kept
  const chrome4 = fakeChrome({
    "xh:v": 4,
    "xh:settings": { hudRight: 32, hudBottom: 48 },
  });
  const s4 = await loadStore(chrome4).get();
  assert.strictEqual(s4.settings.hudRight, 32);
  assert.strictEqual(s4.settings.hudBottom, 48);
});

test("store.notFollowingBack filters followed accounts that do not follow back", () => {
  const store = loadStore(fakeChrome());
  const rel = {
    alice: { f: true, fb: false, n: "Alice", t: 100 },
    bob: { f: true, fb: true, n: "Bob", t: 200 }, // mutual - exclude
    charlie: { f: false, fb: true, n: "Charlie", t: 300 }, // follower only - exclude
    dave: { f: true, fb: false, n: "Dave", t: 400 },
    me: { f: true, fb: false, n: "Myself", t: 500 }, // own handle - exclude
    "/evil.com": { f: true, fb: false, n: "Bad", t: 600 }, // invalid handle - exclude
    "has space": { f: true, fb: false, n: "Bad2", t: 700 }, // invalid handle - exclude
  };

  const rows = store.notFollowingBack(rel, "me");
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0][0], "alice");
  assert.strictEqual(rows[1][0], "dave");

  // Own handle with leading @ and different case is also excluded
  const rows2 = store.notFollowingBack(rel, " @ME ");
  assert.strictEqual(rows2.length, 2);

  // Non-object rel returns empty array
  assert.deepStrictEqual(store.notFollowingBack(null, "me"), []);
});

test("store.quietKeys identifies quiet accounts, drops invalid handles, and counts never-interacted as quiet", () => {
  const store = loadStore(fakeChrome());
  const now = 1000000000000;
  const DAY_MS = 86400000;

  const keys = {
    alice: { h: "Alice", t: 100 }, // never interacted -> quiet
    bob: { h: "Bob", t: 200 }, // outbound 20 days ago -> quiet (> 14 days)
    charlie: { h: "Charlie", t: 300 }, // outbound 5 days ago -> active
    dave: { h: "Dave", t: 400 }, // outbound 20 days ago, inbound 2 days ago -> active
    "/bad": { h: "Bad", t: 500 }, // invalid handle -> dropped
  };

  const people = {
    bob: { likes: 1, replies: 1, last: now - 20 * DAY_MS },
    charlie: { likes: 5, replies: 0, last: now - 5 * DAY_MS },
    dave: {
      likes: 1,
      replies: 0,
      last: now - 20 * DAY_MS,
      in: { likes: 2, replies: 0, last: now - 2 * DAY_MS },
    },
  };

  const all = store.quietKeys(keys, people, 14, now);
  // /bad must be dropped -> 4 items
  assert.strictEqual(all.length, 4);

  const byHandle = Object.fromEntries(all.map((item) => [item.h, item]));
  assert.strictEqual(byHandle.alice.latest, 0);
  assert.strictEqual(byHandle.alice.isQuiet, true, "never interacted counts as quiet");

  assert.strictEqual(byHandle.bob.latest, now - 20 * DAY_MS);
  assert.strictEqual(byHandle.bob.isQuiet, true, "older than quietDays counts as quiet");

  assert.strictEqual(byHandle.charlie.latest, now - 5 * DAY_MS);
  assert.strictEqual(byHandle.charlie.isQuiet, false, "recent interaction is not quiet");

  assert.strictEqual(byHandle.dave.latest, now - 2 * DAY_MS);
  assert.strictEqual(byHandle.dave.isQuiet, false, "recent inbound interaction is not quiet");

  // Sorted quietest/oldest first: alice (0), then bob (20d ago), then charlie (5d ago), then dave (2d ago)
  assert.deepStrictEqual(
    all.map((x) => x.h),
    ["alice", "bob", "charlie", "dave"]
  );

  // Non-object keys returns empty array
  assert.deepStrictEqual(store.quietKeys(null, people, 14, now), []);
});

test("old settings and pre-change export without tint settings load with defaults and keep other parts", async () => {
  // Old settings in storage without tint keys
  const chrome1 = fakeChrome({ "xh:v": 5, "xh:settings": { hud: true, followLimit: 25 } });
  const s1 = await loadStore(chrome1).get();
  assert.strictEqual(s1.settings.hud, true);
  assert.strictEqual(s1.settings.followLimit, 25);
  assert.strictEqual(s1.settings.showTint, true);
  assert.strictEqual(s1.settings.tintFull, 20);
  assert.strictEqual(s1.settings.tintHalfLife, 30);

  // Pre-change export imported via replaceAll without tint keys
  const chrome2 = fakeChrome({ "xh:v": 5 });
  const store2 = loadStore(chrome2);
  await store2.replaceAll({
    settings: { hud: false, followLimit: 30 },
    rel: { alice: { f: true, fb: true, t: 100 } },
    sent: [{ t: 200, text: "hello", kind: "post", to: null }],
    people: { bob: { likes: 5, replies: 2, last: 50 } },
  });
  const s2 = await store2.get();
  assert.strictEqual(s2.settings.hud, false);
  assert.strictEqual(s2.settings.followLimit, 30);
  assert.strictEqual(s2.settings.showTint, true);
  assert.strictEqual(s2.settings.tintFull, 20);
  assert.strictEqual(s2.settings.tintHalfLife, 30);
  assert.strictEqual(s2.rel.alice.f, true);
  assert.strictEqual(s2.sent.length, 1);
  assert.strictEqual(s2.people.bob.likes, 5);

  // Non-boolean or non-number settings fall back to defaults
  const chrome3 = fakeChrome({
    "xh:v": 5,
    "xh:settings": { showTint: "invalid", tintFull: NaN, tintHalfLife: "bad" },
  });
  const s3 = await loadStore(chrome3).get();
  assert.strictEqual(s3.settings.showTint, true);
  assert.strictEqual(s3.settings.tintFull, 20);
  assert.strictEqual(s3.settings.tintHalfLife, 30);

  // Stored valid values are kept
  const chrome4 = fakeChrome({
    "xh:v": 5,
    "xh:settings": { showTint: false, tintFull: 40, tintHalfLife: 15 },
  });
  const s4 = await loadStore(chrome4).get();
  assert.strictEqual(s4.settings.showTint, false);
  assert.strictEqual(s4.settings.tintFull, 40);
  assert.strictEqual(s4.settings.tintHalfLife, 15);
});

test("store.tintLevel computes steps 0..8 based on shared count, time fade, and settings", () => {
  const store = loadStore(fakeChrome());
  const now = 1000000000000;
  const DAY_MS = 86400000;

  // Expected steps with defaults (tintFull: 20, tintHalfLife: 30):
  // shared 1 -> 2
  const p1 = { likes: 1, replies: 0, last: now, in: { likes: 1, replies: 0, quotes: 0, mentions: 0, last: now } };
  assert.strictEqual(store.tintLevel(p1, {}, now), 2);

  // shared 3 -> 4
  const p3 = { likes: 2, replies: 1, last: now, in: { likes: 1, replies: 1, quotes: 1, mentions: 0, last: now } };
  assert.strictEqual(store.tintLevel(p3, {}, now), 4);

  // shared 10 -> 6
  const p10 = { likes: 5, replies: 5, last: now, in: { likes: 4, replies: 3, quotes: 2, mentions: 1, last: now } };
  assert.strictEqual(store.tintLevel(p10, {}, now), 6);

  // shared 20 -> 8
  const p20 = { likes: 12, replies: 8, last: now, in: { likes: 10, replies: 5, quotes: 3, mentions: 2, last: now } };
  assert.strictEqual(store.tintLevel(p20, {}, now), 8);

  // shared 80 -> 8
  const p80 = { likes: 50, replies: 30, last: now, in: { likes: 40, replies: 30, quotes: 5, mentions: 5, last: now } };
  assert.strictEqual(store.tintLevel(p80, {}, now), 8);

  // One-sided -> 0
  const oneSidedOut = { likes: 20, replies: 10, last: now, in: { likes: 0, replies: 0, quotes: 0, mentions: 0, last: now } };
  assert.strictEqual(store.tintLevel(oneSidedOut, {}, now), 0);

  const oneSidedIn = { likes: 0, replies: 0, last: now, in: { likes: 15, replies: 5, quotes: 0, mentions: 0, last: now } };
  assert.strictEqual(store.tintLevel(oneSidedIn, {}, now), 0);

  // Undefined person -> 0
  assert.strictEqual(store.tintLevel(undefined, {}, now), 0);
  assert.strictEqual(store.tintLevel(null, {}, now), 0);

  // Missing in -> 0
  const missingIn = { likes: 10, replies: 5, last: now };
  assert.strictEqual(store.tintLevel(missingIn, {}, now), 0);

  // Shared 1 after 120 days -> 0
  const p1Old120 = {
    likes: 1,
    replies: 0,
    last: now - 120 * DAY_MS,
    in: { likes: 1, replies: 0, quotes: 0, mentions: 0, last: now - 120 * DAY_MS },
  };
  assert.strictEqual(store.tintLevel(p1Old120, {}, now), 0);

  // Same count today vs 60 days ago: today deeper
  const p10Old60 = {
    likes: 5,
    replies: 5,
    last: now - 60 * DAY_MS,
    in: { likes: 5, replies: 5, quotes: 0, mentions: 0, last: now - 60 * DAY_MS },
  };
  const stepToday = store.tintLevel(p10, {}, now);
  const step60Ago = store.tintLevel(p10Old60, {}, now);
  assert.strictEqual(stepToday, 6);
  assert.strictEqual(step60Ago, 2);
  assert.ok(stepToday > step60Ago, "today must be deeper than 60 days ago");

  // Clock skew: future latest counts as no fade
  const futurePerson = {
    likes: 5,
    replies: 5,
    last: now + 60000,
    in: { likes: 5, replies: 5, quotes: 0, mentions: 0, last: now },
  };
  assert.strictEqual(store.tintLevel(futurePerson, {}, now), 6);

  // Non-number counts count as 0
  const nonNumCounts = {
    likes: "5",
    replies: null,
    last: now,
    in: { likes: 5, replies: 0, quotes: 0, mentions: 0, last: now },
  };
  assert.strictEqual(store.tintLevel(nonNumCounts, {}, now), 0);

  // Bad settings clamped or defaulted
  // Non-number settings fall back to defaults (full: 20, halfLife: 30) -> p10 gives 6
  assert.strictEqual(store.tintLevel(p10, { tintFull: "bad", tintHalfLife: NaN }, now), 6);
  assert.strictEqual(store.tintLevel(p10, null, now), 6);
  assert.strictEqual(store.tintLevel(p10, undefined, now), 6);

  // Clamping tintFull: 2..500
  // tintFull: 1 -> clamped to 2 -> shared 1 gives step 5 (depth = ln(2)/ln(3) ≈ 0.63 -> 5.04 -> 5)
  assert.strictEqual(store.tintLevel(p1, { tintFull: 1 }, now), 5);
  // tintFull: 1000 -> clamped to 500 -> shared 20 gives step 4 (depth = ln(21)/ln(501) ≈ 0.49 -> 3.92 -> 4)
  assert.strictEqual(store.tintLevel(p20, { tintFull: 1000 }, now), 4);

  // Clamping tintHalfLife: 1..365
  // tintHalfLife: 0 -> clamped to 1 day -> 60 days ago is 60 half-lives -> 0
  assert.strictEqual(store.tintLevel(p10Old60, { tintHalfLife: 0 }, now), 0);
  // tintHalfLife: 1000 -> clamped to 365 days -> 60 days fade is 0.5^(60/365) ≈ 0.89 -> step 6
  assert.strictEqual(store.tintLevel(p10Old60, { tintHalfLife: 1000 }, now), 6);

  // Default now parameter uses Date.now()
  assert.strictEqual(typeof store.tintLevel(p1, {}), "number");
});

test("import pulls number settings into their allowed range; stored ones are read as they are", async () => {
  const chrome = fakeChrome({ "xh:v": 5 });
  const store = loadStore(chrome);
  await store.replaceAll({ settings: { staleHours: -5, paceMinutes: 100000, followLimit: 35, dupWindow: 12.6, dupThreshold: 0.45, hudRight: 4000 } });
  const s = (await store.get()).settings;
  assert.strictEqual(s.staleHours, 1, "below the range: lowest allowed");
  assert.strictEqual(s.paceMinutes, 1440, "above the range: highest allowed");
  assert.strictEqual(s.followLimit, 35, "in range: kept");
  assert.strictEqual(s.dupWindow, 13, "whole-number setting is rounded");
  assert.strictEqual(s.dupThreshold, 0.45, "fractional setting is not rounded");
  assert.strictEqual(s.hudRight, 4000, "a setting without a range is kept");

  const stored = fakeChrome({ "xh:v": 5, "xh:settings": { followLimit: 0, paceMinutes: 1 } });
  const t = (await loadStore(stored).get()).settings;
  assert.strictEqual(t.followLimit, 0);
  assert.strictEqual(t.paceMinutes, 1);
});

test("every number setting with a range has a default inside it", () => {
  const store = loadStore(fakeChrome());
  for (const [k, r] of Object.entries(store.SETTING_RANGES)) {
    const def = store.DEFAULTS.settings[k];
    assert.strictEqual(typeof def, "number", k);
    assert.ok(def >= r.min && def <= r.max, k);
    assert.strictEqual(store.clampSetting(k, def), def, k);
  }
});

test("a migration that failed is tried again on the next read", async () => {
  const chrome = fakeChrome({ "xh:v": 4, "xh:rel": { bob: { f: true, fb: true, t: 7 } } });
  const realGet = chrome.storage.local.get;
  let fail = true;
  chrome.storage.local.get = async (keys) => {
    if (fail) {
      fail = false;
      throw new Error("storage unavailable");
    }
    return realGet(keys);
  };
  const store = loadStore(chrome);
  await assert.rejects(store.get(), /storage unavailable/);
  const s = await store.get();
  assert.strictEqual(s.rel.bob.mAt, 7, "the v4 -> v5 step ran on the retry");
  assert.strictEqual(chrome.data["xh:v"], 6);
});

test("nextRel and relAfterFriendship handle fo and fg counts", () => {
  const store = loadStore(fakeChrome());
  const now = 1000;

  // 1. Counts stored in nextRel (from u.followers and u.followingCount)
  const entry1 = store.nextRel(undefined, { handle: "alice", id: "1", followers: 500, followingCount: 200 }, now);
  assert.strictEqual(entry1.fo, 500);
  assert.strictEqual(entry1.fg, 200);

  // 2. Later payload with only followers preserves fg
  const entry2 = store.nextRel(entry1, { id: "1", followers: 550 }, now + 10);
  assert.strictEqual(entry2.fo, 550);
  assert.strictEqual(entry2.fg, 200, "fg preserved when omitted in later payload");

  // Later payload with only followingCount preserves fo
  const entry3 = store.nextRel(entry2, { id: "1", followingCount: 210 }, now + 20);
  assert.strictEqual(entry3.fo, 550, "fo preserved when omitted in later payload");
  assert.strictEqual(entry3.fg, 210);

  // 3. Never sent -> keys absent (not 0)
  const entryNoCounts = store.nextRel(undefined, { handle: "bob", id: "2" }, now);
  assert.strictEqual(entryNoCounts.fo, undefined);
  assert.strictEqual(entryNoCounts.fg, undefined);
  assert.ok(!("fo" in entryNoCounts));
  assert.ok(!("fg" in entryNoCounts));

  // 4. Reused handle (different id) drops old counts
  const reused = store.nextRel(entry1, { id: "99", name: "NewAlice" }, now + 30);
  assert.strictEqual(reused.id, "99");
  assert.strictEqual(reused.fo, undefined);
  assert.strictEqual(reused.fg, undefined);
  assert.ok(!("fo" in reused));
  assert.ok(!("fg" in reused));

  // 5. relAfterFriendship preserves fo and fg
  const follow = store.relAfterFriendship(entry1, { id: "1", name: "alice", on: true }, now + 40);
  assert.strictEqual(follow.fo, 500);
  assert.strictEqual(follow.fg, 200);

  const unfollow = store.relAfterFriendship(entry1, { id: "1", name: "alice", on: false }, now + 50);
  assert.strictEqual(unfollow.fo, 500);
  assert.strictEqual(unfollow.fg, 200);
});

test("cleanRelEntry and replaceAll round-trip fo and fg counts", async () => {
  const chrome = fakeChrome({ "xh:v": 5 });
  const store = loadStore(chrome);

  // cleanRelEntry directly exported on XH.store
  assert.strictEqual(typeof store.cleanRelEntry, "function");
  const cleanValid = store.cleanRelEntry({ f: true, fb: false, id: "1", t: 100, fo: 1200, fg: 350 });
  assert.deepStrictEqual(cleanValid, { f: true, fb: false, id: "1", n: null, t: 100, fo: 1200, fg: 350 });

  // cleanRelEntry drops invalid fo/fg
  const cleanInvalid = store.cleanRelEntry({ f: true, fb: false, id: "1", t: 100, fo: -1, fg: "bad" });
  assert.strictEqual(cleanInvalid.fo, undefined);
  assert.strictEqual(cleanInvalid.fg, undefined);
  assert.ok(!("fo" in cleanInvalid));
  assert.ok(!("fg" in cleanInvalid));

  // replaceAll round-trip preserves valid fo/fg and drops invalid ones
  await store.replaceAll({
    rel: {
      valid: { f: true, fb: false, id: "10", t: 1, fo: 800, fg: 400 },
      zero: { f: true, fb: false, id: "11", t: 2, fo: 0, fg: 0 },
      bad: { f: true, fb: false, id: "12", t: 3, fo: -5, fg: 3.14 },
      nocounts: { f: true, fb: false, id: "13", t: 4 },
    },
  });
  const s = await store.get();
  assert.deepStrictEqual(s.rel.valid, { f: true, fb: false, id: "10", n: null, t: 1, fo: 800, fg: 400 });
  assert.deepStrictEqual(s.rel.zero, { f: true, fb: false, id: "11", n: null, t: 2, fo: 0, fg: 0 });
  assert.deepStrictEqual(s.rel.bad, { f: true, fb: false, id: "12", n: null, t: 3 });
  assert.ok(!("fo" in s.rel.bad));
  assert.ok(!("fg" in s.rel.bad));
  assert.deepStrictEqual(s.rel.nocounts, { f: true, fb: false, id: "13", n: null, t: 4 });
  assert.ok(!("fo" in s.rel.nocounts));
  assert.ok(!("fg" in s.rel.nocounts));

  // pre-change export imports unchanged (keys absent)
  const legacyExport = {
    rel: {
      legacy_user: { f: true, fb: false, id: "20", n: "Legacy", t: 50 },
    },
  };
  await store.replaceAll(legacyExport);
  const s2 = await store.get();
  assert.deepStrictEqual(s2.rel.legacy_user, { f: true, fb: false, id: "20", n: "Legacy", t: 50 });
  assert.ok(!("fo" in s2.rel.legacy_user));
  assert.ok(!("fg" in s2.rel.legacy_user));
});

test("state without xh:mine loads as empty object with VERSION 6", async () => {
  const chrome = fakeChrome({ "xh:v": 5, "xh:settings": { hud: true } });
  const store = loadStore(chrome);
  const s = await store.get();
  assert.deepStrictEqual(s.mine, {});
  assert.strictEqual(chrome.data["xh:v"], 6);
  assert.strictEqual(s.settings.review, true);
});

test("cleanMine validates ids, handles, numbers, cuts text to 80, keeps stats absent, and drops malformed entries", () => {
  const store = loadStore(fakeChrome());
  const { cleanMine } = store;

  const valid = {
    "1001": {
      k: "r",
      t: 1000,
      v: 250,
      l: 10,
      r: 2,
      u: 1500,
      to: "coder_bob",
      x: "Nice reply! " + "x".repeat(100),
      pt: 800,
      pf: 5000,
      mf: 1200,
      ph: 15.5,
    },
    "1002": {
      k: "p",
      t: 2000,
      // all optional fields omitted
    },
  };

  const cleaned = cleanMine(valid);
  assert.strictEqual(cleaned["1001"].k, "r");
  assert.strictEqual(cleaned["1001"].t, 1000);
  assert.strictEqual(cleaned["1001"].v, 250);
  assert.strictEqual(cleaned["1001"].l, 10);
  assert.strictEqual(cleaned["1001"].r, 2);
  assert.strictEqual(cleaned["1001"].u, 1500);
  assert.strictEqual(cleaned["1001"].to, "coder_bob");
  assert.strictEqual(Array.from(cleaned["1001"].x).length, 80);
  assert.strictEqual(cleaned["1001"].pt, 800);
  assert.strictEqual(cleaned["1001"].pf, 5000);
  assert.strictEqual(cleaned["1001"].mf, 1200);
  assert.strictEqual(cleaned["1001"].ph, 15.5);

  // 1002: optional stats remain absent, never 0
  assert.deepStrictEqual(cleaned["1002"], { k: "p", t: 2000 });
  assert.strictEqual("v" in cleaned["1002"], false);
  assert.strictEqual("l" in cleaned["1002"], false);
  assert.strictEqual("r" in cleaned["1002"], false);
  assert.strictEqual("u" in cleaned["1002"], false);
  assert.strictEqual("to" in cleaned["1002"], false);
  assert.strictEqual("x" in cleaned["1002"], false);
  assert.strictEqual("pt" in cleaned["1002"], false);
  assert.strictEqual("pf" in cleaned["1002"], false);
  assert.strictEqual("mf" in cleaned["1002"], false);
  assert.strictEqual("ph" in cleaned["1002"], false);

  // Malformed records dropped or sanitized
  const malformed = {
    "bad-id": { k: "r", t: 100 }, // invalid ID format dropped
    "123456789012345678901": { k: "r", t: 100 }, // >20 digits ID dropped
    "": { k: "r", t: 100 }, // empty ID dropped
    "2001": { k: "invalid_kind", t: 100 }, // invalid kind dropped
    "2002": { k: "r", t: -1 }, // negative t dropped
    "2003": { k: "r", t: "not_a_number" }, // non-number t dropped
    "2004": { k: "r", t: NaN }, // NaN t dropped
    "2005": "not an object", // non-object dropped
    "2006": null, // null dropped
    "2007": {
      k: "r",
      t: 3000,
      v: -1, // negative views dropped
      l: NaN, // NaN likes dropped
      r: Infinity, // non-finite replies dropped
      u: "recent", // non-number u dropped
      to: "/invalid handle", // invalid handle dropped
      x: 12345, // non-string x dropped
      pt: -50, // negative pt dropped
      pf: "100", // string pf dropped
      mf: -1, // negative mf dropped
      ph: NaN, // NaN ph dropped
      extraKey: "removeMe", // unknown key dropped
    },
  };

  const cleanedBad = cleanMine(malformed);
  assert.strictEqual(Object.keys(cleanedBad).length, 1);
  assert.deepStrictEqual(cleanedBad["2007"], { k: "r", t: 3000 });
  assert.strictEqual("extraKey" in cleanedBad["2007"], false);
});

test("mine part caps at 2,000 entries dropping the oldest by t", async () => {
  const chrome = fakeChrome({ "xh:v": 5 });
  const store = loadStore(chrome);

  // 1. In cleanState / replaceAll:
  const overflow = {};
  for (let i = 1; i <= 2005; i++) {
    overflow[String(i)] = { k: "r", t: i * 10 }; // id: "1" has t: 10 (oldest), id: "2005" has t: 20050 (newest)
  }
  await store.replaceAll({ mine: overflow });
  const s1 = await store.get();
  assert.strictEqual(Object.keys(s1.mine).length, 2000);
  assert.strictEqual(s1.mine["1"], undefined, "oldest id 1 dropped");
  assert.strictEqual(s1.mine["5"], undefined, "oldest id 5 dropped");
  assert.strictEqual(s1.mine["6"].t, 60, "id 6 kept");
  assert.strictEqual(s1.mine["2005"].t, 20050, "newest id 2005 kept");

  // 2. In store.update:
  await store.update(["mine"], (s) => {
    s.mine["99999"] = { k: "p", t: 999990 };
  });
  const s2 = await store.get();
  assert.strictEqual(Object.keys(s2.mine).length, 2000);
  assert.strictEqual(s2.mine["6"], undefined, "oldest id 6 dropped after update overflow");
  assert.strictEqual(s2.mine["99999"].t, 999990, "new entry kept");
});

test("store.update with mine part touches only mine and rejects touching other parts", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:rel": { alice: { f: true, fb: true, t: 1 } } });
  const store = loadStore(chrome);

  // Touching an undeclared part throws
  await assert.rejects(
    store.update(["mine"], (s) => {
      s.rel.alice.f = false;
    }),
    /"rel" not in/
  );
  assert.strictEqual(chrome.writes.length, 0);

  // Touching declared mine succeeds and writes only xh:mine
  await store.update(["mine"], (s) => {
    s.mine["100"] = { k: "p", t: 50 };
  });
  assert.deepStrictEqual(chrome.writes.at(-1), ["xh:mine"]);
  assert.deepStrictEqual(chrome.data["xh:mine"]["100"], { k: "p", t: 50 });
  assert.deepStrictEqual(chrome.data["xh:rel"], { alice: { f: true, fb: true, t: 1 } }, "rel untouched");
});

test("days cleaner keeps days[date].followers when non-negative integer and leaves it absent otherwise", async () => {
  const chrome = fakeChrome({ "xh:v": 5 });
  const store = loadStore(chrome);

  // 1. replaceAll round-trip with and without followers
  await store.replaceAll({
    days: {
      "2026-10-18": { likes: 5, replies: 2, posts: 1, follows: 3, unfollows: 0, seconds: 60, followers: 1204 },
      "2026-10-19": { likes: 0, replies: 0, posts: 0, follows: 0, unfollows: 0, seconds: 15, followers: 0 },
      "2026-10-20": { likes: 1, replies: 0, posts: 0, follows: 0, unfollows: 0, seconds: 30 }, // omitted
    },
  });
  const s1 = await store.get();
  assert.strictEqual(s1.days["2026-10-18"].followers, 1204);
  assert.strictEqual(s1.days["2026-10-19"].followers, 0);
  assert.strictEqual(s1.days["2026-10-20"].followers, undefined);
  assert.strictEqual("followers" in s1.days["2026-10-20"], false, "omitted followers stays absent, never 0");

  // 2. Invalid followers values dropped (not 0)
  await store.replaceAll({
    days: {
      "2026-10-21": { likes: 1, seconds: 10, followers: -1 },
      "2026-10-22": { likes: 1, seconds: 10, followers: "1204" },
      "2026-10-23": { likes: 1, seconds: 10, followers: NaN },
      "2026-10-24": { likes: 1, seconds: 10, followers: 12.5 },
      "2026-10-25": { likes: 1, seconds: 10, followers: null },
    },
  });
  const s2 = await store.get();
  for (const d of ["2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"]) {
    assert.strictEqual("followers" in s2.days[d], false, `${d} invalid followers must be dropped, not 0`);
  }

  // 3. Pre-change export without followers imports unchanged
  const preChangeExport = {
    settings: { hud: true },
    days: {
      "2026-10-01": { likes: 10, replies: 5, posts: 2, follows: 1, unfollows: 0, seconds: 120 },
    },
  };
  await store.replaceAll(preChangeExport);
  const s3 = await store.get();
  assert.deepStrictEqual(s3.days["2026-10-01"], {
    likes: 10,
    replies: 5,
    posts: 2,
    follows: 1,
    unfollows: 0,
    seconds: 120,
  });
  assert.strictEqual("followers" in s3.days["2026-10-01"], false);
});

test("AI defaults remain off for existing v5 data; export/import excludes key and reset deletes it", async () => {
  const credential = { base: "https://provider.test/v1", key: "fake-test-secret" };
  const chrome = fakeChrome({ "xh:v": 5, "xh:aiKey": credential, "xh:settings": { hud: false } });
  const store = loadStore(chrome);
  const data = await store.get();
  assert.strictEqual(data.settings.aiEnabled, false);
  assert.strictEqual(data.settings.aiExamples, true);
  assert.strictEqual(data.settings.hud, false);
  assert.ok(!JSON.stringify(data).includes("fake-test-secret"));
  await store.replaceAll({ ...data, aiKey: "bad", "xh:aiKey": "bad", settings: { ...data.settings, aiEnabled: true } });
  assert.deepStrictEqual(chrome.data["xh:aiKey"], credential);
  assert.strictEqual((await store.get()).settings.aiEnabled, false);
  await store.reset();
  assert.ok(!("xh:aiKey" in chrome.data));
});

test('account tokens stay outside export/import and are removed on reset', async () => {
  const account = { token: 'fixture-account-token', expiresAt: '2099-01-01T00:00:00.000Z', id: 'session-1' };
  const chrome = fakeChrome({ 'xh:v': 5, 'xh:account': account });
  const store = loadStore(chrome);
  const exported = await store.get();
  assert.ok(!JSON.stringify(exported).includes(account.token));
  assert.ok(!store.PARTS.includes('account'));
  await store.replaceAll({ ...exported, account: { token: 'attacker' }, 'xh:account': { token: 'attacker' }, settings: { aiEnabled: true, token: 'attacker' } });
  assert.deepStrictEqual(chrome.data['xh:account'], account);
  assert.strictEqual((await store.get()).settings.aiEnabled, false);
  await store.reset();
  assert.strictEqual(chrome.data['xh:account'], undefined);
});

test('VERSION 6 remembers previously configured AI without enabling it or changing credentials', async () => {
  for (const [settings, key, expected] of [
    [{ aiEnabled: false, hud: false }, { base: 'https://api.openai.com/v1', key: 'fixture' }, true],
    [{ aiEnabled: false }, { base: 'http://localhost:11434/v1', key: '' }, true],
    [{ aiEnabled: true }, undefined, true],
    [{ aiEnabled: false }, undefined, false],
    [{ aiEnabled: false, aiConfigured: true }, undefined, true],
  ]) {
    const chrome = fakeChrome({ 'xh:v': 5, 'xh:settings': settings, ...(key ? { 'xh:aiKey': key } : {}) });
    const get = chrome.storage.local.get;
    chrome.storage.local.get = async keys => {
      assert.ok(![].concat(keys).includes('xh:aiKey'), 'migration must not read the secret');
      return get(keys);
    };
    const store = loadStore(chrome), result = await store.get();
    assert.strictEqual(result.settings.aiConfigured, expected);
    assert.strictEqual(result.settings.aiEnabled, settings.aiEnabled);
    assert.strictEqual(chrome.data['xh:v'], 6);
    assert.deepStrictEqual(chrome.data['xh:aiKey'], key);
    assert.ok(chrome.writes.every(keys => keys.every(k => ['xh:v', 'xh:settings'].includes(k))));
    const writeCount = chrome.writes.length; await store.get(); assert.strictEqual(chrome.writes.length, writeCount);
  }
});

test('VERSION 6 migration retries after write failure without losing prior AI preferences', async () => {
  const key = { base: 'https://api.openai.com/v1', key: 'fixture' };
  const chrome = fakeChrome({ 'xh:v': 5, 'xh:settings': { aiEnabled: false, hud: false }, 'xh:aiKey': key });
  const set = chrome.storage.local.set; let fail = true;
  chrome.storage.local.set = async value => { if (fail) { fail = false; throw new Error('write failure'); } return set(value); };
  const store = loadStore(chrome); await assert.rejects(store.get(), /write failure/);
  assert.strictEqual(chrome.data['xh:v'], 5);
  const result = await store.get(); assert.strictEqual(result.settings.aiConfigured, true);
  assert.strictEqual(result.settings.hud, false); assert.deepStrictEqual(chrome.data['xh:aiKey'], key);
});

test("How drafts sound settings: defaults for old data and old exports, kept on import, cut to their limits", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { hud: false } });
  const store = loadStore(chrome);
  const s = (await store.get()).settings;
  assert.deepStrictEqual([s.aiAbout, s.aiAvoidCustom, s.aiAvoid, s.aiExtra], ["", false, "", ""]);
  // An export from before this change has none of them.
  await store.replaceAll({ settings: { hud: false, aiTone: "humorous" } });
  const old = (await store.get()).settings;
  assert.deepStrictEqual([old.aiAbout, old.aiAvoidCustom, old.aiAvoid, old.aiExtra, old.aiTone], ["", false, "", "", "humorous"]);
  // An export with them keeps them, an emptied custom list included; wrong types fall back; long text is cut.
  await store.replaceAll({ settings: { aiAbout: "Solar installer.", aiAvoidCustom: true, aiAvoid: "", aiExtra: "Short." } });
  const kept = (await store.get()).settings;
  assert.deepStrictEqual([kept.aiAbout, kept.aiAvoidCustom, kept.aiAvoid, kept.aiExtra], ["Solar installer.", true, "", "Short."]);
  await store.replaceAll({ settings: { aiAbout: "🔥".repeat(400), aiAvoid: "a".repeat(900), aiExtra: 7, aiAvoidCustom: "yes" } });
  const cut = (await store.get()).settings;
  assert.strictEqual(cut.aiAbout, "🔥".repeat(300));
  assert.strictEqual(cut.aiAvoid.length, 800);
  assert.strictEqual(cut.aiExtra, "");
  assert.strictEqual(cut.aiAvoidCustom, false);
  assert.strictEqual(chrome.data["xh:v"], 6, "no version bump");
});

test("cleanRelations validates viewer me field and omits it when absent or invalid", () => {
  const store = loadStore(fakeChrome());

  // Valid full me
  const full = store.cleanRelations(JSON.stringify({
    me: { handle: "me_test", id: "99", followers: 100, extra: "drop" },
    at: 5,
  }));
  assert.deepStrictEqual(full.me, { handle: "me_test", id: "99", followers: 100 });

  // Valid zero followers and partial identity
  const zero = store.cleanRelations(JSON.stringify({ me: { handle: "me_test", followers: 0 } }));
  assert.deepStrictEqual(zero.me, { handle: "me_test", followers: 0 });
  const idOnly = store.cleanRelations(JSON.stringify({ me: { id: "99" } }));
  assert.deepStrictEqual(idOnly.me, { id: "99" });

  // Absent me is omitted (preserves exact payload shape for existing callers)
  const absent = store.cleanRelations(JSON.stringify({ u: [], at: 5 }));
  assert.strictEqual("me" in absent, false);

  // Invalid me fields drop me
  for (const bad of [
    "me_test",
    [],
    {},
    { followers: 100 }, // no handle or id
    { handle: "/evil.com", id: "99", followers: 100 },
    { handle: "__proto__", id: "99" },
    { handle: "me_test", id: "not-digits" },
    { handle: "me_test", id: "1".repeat(21) },
    { handle: "me_test", followers: -1 },
    { handle: "me_test", followers: 1.5 },
    { handle: "me_test", followers: "100" },
    { handle: "me_test", followers: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    const res = store.cleanRelations(JSON.stringify({ me: bad, at: 5 }));
    assert.strictEqual("me" in res, false, `expected invalid me to be dropped: ${JSON.stringify(bad)}`);
  }
});

test("countsTime requires enabled, visible, focused, and input within ACTIVE_MS", () => {
  const store = loadStore(fakeChrome());
  assert.strictEqual(store.ACTIVE_MS, 60_000);

  const t0 = 1_000_000;
  // Input 59 s ago counts
  assert.strictEqual(store.countsTime({ enabled: true, visible: true, focused: true, lastInput: t0, now: t0 + 59_000 }), true);
  // Exactly 60 s ago no longer counts (ticks every 15 s, so at most 60 s are counted after the last input)
  assert.strictEqual(store.countsTime({ enabled: true, visible: true, focused: true, lastInput: t0, now: t0 + 60_000 }), false);
  // Input 61 s ago does not count
  assert.strictEqual(store.countsTime({ enabled: true, visible: true, focused: true, lastInput: t0, now: t0 + 61_000 }), false);
  // A new input after being idle counts again
  const t1 = t0 + 120_000;
  assert.strictEqual(store.countsTime({ enabled: true, visible: true, focused: true, lastInput: t0, now: t1 }), false);
  assert.strictEqual(store.countsTime({ enabled: true, visible: true, focused: true, lastInput: t1, now: t1 + 15_000 }), true);
  // enabled: false never counts
  assert.strictEqual(store.countsTime({ enabled: false, visible: true, focused: true, lastInput: t0, now: t0 }), false);
  // Not visible or not focused never counts
  assert.strictEqual(store.countsTime({ enabled: true, visible: false, focused: true, lastInput: t0, now: t0 }), false);
  assert.strictEqual(store.countsTime({ enabled: true, visible: true, focused: false, lastInput: t0, now: t0 }), false);
});

test("countTime defaults to true for fresh, old stored, and imported settings, and keeps boolean type", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { hud: false } });
  const store = loadStore(chrome);
  assert.strictEqual(store.DEFAULTS.settings.countTime, true);

  // Old saved state without countTime reads back as true
  const loaded = await store.get();
  assert.strictEqual(loaded.settings.countTime, true);
  assert.strictEqual(loaded.settings.hud, false);

  // Can be turned off and persisted
  await store.update(["settings"], (s) => {
    s.settings.countTime = false;
  });
  assert.strictEqual((await store.get()).settings.countTime, false);

  // Wrong type falls back to default true via cleanSettings/replaceAll
  await store.replaceAll({ settings: { countTime: "no" } });
  assert.strictEqual((await store.get()).settings.countTime, true);
});

test("replyPace computes rounded minutes per reply with thresholds, floor of 1, and input guards", () => {
  const store = loadStore(fakeChrome());
  assert.strictEqual(store.replyPace(2160, 6), 6);
  assert.strictEqual(store.replyPace(2400, 0), null);
  assert.strictEqual(store.replyPace(299, 3), null);
  assert.strictEqual(store.replyPace(300, 1), 5);
  assert.strictEqual(store.replyPace(300, 100), 1);
  assert.strictEqual(store.replyPace(450, 2), 4);
  for (const [s, r] of [
    [NaN, 2],
    [600, NaN],
    [Infinity, 2],
    [600, Infinity],
    [-600, 2],
    [600, -1],
    [undefined, 2],
    [600, undefined],
    [null, 2],
    ["600", 2],
  ]) {
    assert.strictEqual(store.replyPace(s, r), null, `expected null for (${String(s)}, ${String(r)})`);
  }
});

test("aiAboutCustom preserves existing About me text on old stored data and exports, and respects explicit false", async () => {
  // Old stored settings with non-blank aiAbout and no aiAboutCustom -> custom true
  const chromeWithText = fakeChrome({ "xh:v": 6, "xh:settings": { aiAbout: "Solar installer." } });
  const sWithText = (await loadStore(chromeWithText).get()).settings;
  assert.strictEqual(sWithText.aiAbout, "Solar installer.");
  assert.strictEqual(sWithText.aiAboutCustom, true);

  // Old stored settings with empty or whitespace-only aiAbout -> custom false
  for (const blank of ["", "   \n\t "]) {
    const chromeBlank = fakeChrome({ "xh:v": 6, "xh:settings": { aiAbout: blank } });
    const sBlank = (await loadStore(chromeBlank).get()).settings;
    assert.strictEqual(sBlank.aiAboutCustom, false, `blank aiAbout ${JSON.stringify(blank)} stays false`);
  }

  // Explicit false stays false even with non-blank aiAbout; explicit true stays true even with empty aiAbout
  const chromeExplicit = fakeChrome({ "xh:v": 6, "xh:settings": { aiAbout: "My X bio", aiAboutCustom: false } });
  const store = loadStore(chromeExplicit);
  const sFalse = (await store.get()).settings;
  assert.strictEqual(sFalse.aiAbout, "My X bio");
  assert.strictEqual(sFalse.aiAboutCustom, false);

  await store.replaceAll({ settings: { aiAbout: "", aiAboutCustom: true } });
  const sTrueEmpty = (await store.get()).settings;
  assert.strictEqual(sTrueEmpty.aiAbout, "");
  assert.strictEqual(sTrueEmpty.aiAboutCustom, true);

  // Old export without relMeta.me.bio and without settings.aiAboutCustom
  await store.replaceAll({
    settings: { aiAbout: "Written before bio prefill." },
    relMeta: { last: 10, scan: 5, me: { handle: "me_test", followers: 100, id: "99", t: 1000 } },
  });
  const importedText = await store.get();
  assert.strictEqual(importedText.settings.aiAbout, "Written before bio prefill.");
  assert.strictEqual(importedText.settings.aiAboutCustom, true);
  assert.strictEqual(importedText.relMeta.me.bio, null);
  assert.strictEqual(chromeExplicit.data["xh:v"], 6, "no version bump");

  await store.replaceAll({
    settings: { aiAbout: "" },
    relMeta: { last: 10, scan: 5, me: { handle: "me_test", followers: 100, id: "99", t: 1000 } },
  });
  const importedEmpty = await store.get();
  assert.strictEqual(importedEmpty.settings.aiAboutCustom, false);
  assert.strictEqual(importedEmpty.relMeta.me.bio, null);

  // cleanMe keeps string bio (trimmed and cut to 600), preserves "", drops non-string to null
  await store.replaceAll({
    relMeta: { me: { handle: "me_test", followers: 10, id: "99", bio: "  " + "🔥".repeat(400) + "  ", t: 1 } },
  });
  assert.strictEqual((await store.get()).relMeta.me.bio, "🔥".repeat(300));
  await store.replaceAll({
    relMeta: { me: { handle: "me_test", followers: 10, id: "99", bio: "", t: 1 } },
  });
  assert.strictEqual((await store.get()).relMeta.me.bio, "");
});

test("cleanRelations accepts trimmed/cut string bio on me and drops non-string bio without rejecting me", () => {
  const store = loadStore(fakeChrome());

  const withBio = store.cleanRelations(JSON.stringify({
    me: { handle: "me_test", id: "99", bio: "  Building solar tools.  " },
  }));
  assert.deepStrictEqual(withBio.me, { handle: "me_test", id: "99", bio: "Building solar tools." });

  const emptyBio = store.cleanRelations(JSON.stringify({
    me: { handle: "me_test", bio: "   " },
  }));
  assert.deepStrictEqual(emptyBio.me, { handle: "me_test", bio: "" });

  const longBio = store.cleanRelations(JSON.stringify({
    me: { handle: "me_test", bio: "🔥".repeat(400) },
  }));
  assert.deepStrictEqual(longBio.me, { handle: "me_test", bio: "🔥".repeat(300) });

  // Non-string bio is dropped without rejecting the rest of me
  for (const badBio of [123, null, true, {}, []]) {
    const res = store.cleanRelations(JSON.stringify({
      me: { handle: "me_test", id: "99", followers: 42, bio: badBio },
    }));
    assert.deepStrictEqual(res.me, { handle: "me_test", id: "99", followers: 42 });
  }
});

test("shouldAskRating waits for three active days and stops once done", () => {
  const store = loadStore(fakeChrome());
  const day = (likes, replies, posts) => ({ likes, replies, posts, seconds: 60 });
  assert.strictEqual(store.RATE_ASK_DAYS, 3);
  assert.strictEqual(store.shouldAskRating({}, {}), false);
  assert.strictEqual(store.shouldAskRating({}, null), false);
  // Days with no likes, replies or posts (only time on X) do not count.
  assert.strictEqual(store.shouldAskRating({}, { a: day(1, 0, 0), b: day(0, 2, 0), c: day(0, 0, 0) }), false);
  assert.strictEqual(store.shouldAskRating({}, { a: day(1, 0, 0), b: day(0, 2, 0), c: day(0, 0, 1) }), true);
  // Junk entries are ignored, not thrown on.
  assert.strictEqual(store.shouldAskRating({}, { a: day(1, 0, 0), b: "x", c: [1], d: { likes: "5" } }), false);
  assert.strictEqual(store.shouldAskRating({ rateAskDone: true }, { a: day(1, 0, 0), b: day(1, 0, 0), c: day(1, 0, 0) }), false);
  assert.strictEqual(store.DEFAULTS.settings.rateAskDone, false);
});

test("importing an older export keeps a rating line the user already closed", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { rateAskDone: true, hud: true } });
  const store = loadStore(chrome);
  await store.replaceAll({ settings: { hud: false }, days: {} });
  const s = await store.get();
  assert.strictEqual(s.settings.hud, false);
  assert.strictEqual(s.settings.rateAskDone, true);
  // Not closed here: the imported value is used.
  const chrome2 = fakeChrome({ "xh:v": 6, "xh:settings": { hud: true } });
  const store2 = loadStore(chrome2);
  await store2.replaceAll({ settings: { rateAskDone: true } });
  assert.strictEqual((await store2.get()).settings.rateAskDone, true);
  await store2.replaceAll({ settings: {} });
  assert.strictEqual((await store2.get()).settings.rateAskDone, true);
});

test("saved posts: import keeps valid entries, drops bad ones, caps at MAX_SAVED by oldest saved time", async () => {
  const chrome = fakeChrome({ "xh:v": 6 });
  const store = loadStore(chrome);
  await store.replaceAll({
    saved: {
      "101": { h: "amy_writes", n: "Amy", x: "A hook that worked", t: 10, v: 500, l: 20, r: 3, s: 100 },
      "102": { s: 200 }, // author and text not seen yet
      "103": { h: "old_save", s: 50, p: 1, extra: "dropped" },
      "104": { h: "/evil.com", s: 1 },
      "105": { h: "no_time" },
      "106": { h: "bad_count", s: 5, v: -1, l: 2.5, r: "3" },
      "10a": { h: "bad_id", s: 1 },
      "107": "junk",
      "108": { h: "long_text", s: 9, x: "y".repeat(700), n: "n".repeat(80), p: 2 },
    },
  });
  const s = await store.get();
  assert.deepStrictEqual(s.saved["101"], { h: "amy_writes", n: "Amy", x: "A hook that worked", t: 10, v: 500, l: 20, r: 3, s: 100 });
  assert.deepStrictEqual(s.saved["102"], { s: 200 });
  assert.deepStrictEqual(s.saved["103"], { h: "old_save", s: 50, p: 1 });
  assert.deepStrictEqual(s.saved["106"], { h: "bad_count", s: 5 });
  assert.strictEqual(s.saved["108"].x.length, 600);
  assert.strictEqual(s.saved["108"].n.length, 50);
  assert.strictEqual("p" in s.saved["108"], false);
  for (const id of ["104", "105", "10a", "107"]) assert.strictEqual(id in s.saved, false, id);

  const many = {};
  for (let i = 0; i < store.MAX_SAVED + 5; i++) many[String(1000 + i)] = { h: "bulk_user", s: i };
  const capped = store.cleanSaved(many);
  assert.strictEqual(Object.keys(capped).length, store.MAX_SAVED);
  assert.strictEqual("1000" in capped, false);
  assert.strictEqual("1004" in capped, false);
  assert.strictEqual("1005" in capped, true);
});

test("saved posts: an export from before saved posts imports with an empty library, and reset clears it", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:saved": { "1": { h: "keep_me", s: 1 } } });
  const store = loadStore(chrome);
  assert.deepStrictEqual((await store.get()).saved, { "1": { h: "keep_me", s: 1 } });
  await store.replaceAll({ people: { alice: { likes: 1, replies: 0, last: 1 } } });
  assert.deepStrictEqual((await store.get()).saved, {});
  await store.update(["saved"], (s) => {
    s.saved["2"] = { h: "again", s: 2 };
  });
  await store.reset();
  assert.deepStrictEqual((await store.get()).saved, {});
});

test("cleanRelations keeps well-formed bookmarks in b, and page entries are always on", () => {
  const store = loadStore(fakeChrome());
  const b = store.cleanRelations(JSON.stringify({ b: [
    { id: "111", on: true },
    { id: "222", on: false, extra: 1 },
    { id: "333", on: true, page: true },
    { id: "444", on: false, page: true },
    { id: "55a", on: true },
    { id: "666", on: "true" },
    "777",
  ] })).b;
  assert.deepStrictEqual(b, [
    { id: "111", on: true },
    { id: "222", on: false },
    { id: "333", on: true, page: true },
  ]);
});

test("hot posts: import keeps valid entries, drops bad and expired ones, caps at MAX_HOT by lowest views per hour", async () => {
  const chrome = fakeChrome({ "xh:v": 6 });
  const store = loadStore(chrome);
  const now = Date.now();
  const day = 86400000;
  await store.replaceAll({
    hot: {
      "201": { h: "fast_one", n: "Fast", x: "Taking off", t: now - 7200000, v: 10000, l: 300, r: 40, q: 5000, s: now - 1000, extra: 1 },
      "202": { h: "no_text", t: now - day, v: 2000, q: 1200, s: now - 6 * day },
      "203": { h: "too_old", t: now - 9 * day, v: 90000, q: 2000, s: now - 8 * day },
      "204": { t: now, v: 1, q: 1, s: now }, // no author
      "205": { h: "no_views", t: now, q: 1, s: now },
      "206": { h: "bad_rate", t: now, v: 5, q: 1.5, s: now },
      "207": { h: "/evil.com", t: now, v: 5, q: 5, s: now },
      "208": { h: "bad_counts", t: now, v: 5, q: 5, s: now, l: -1, r: "3" },
      "20a": { h: "bad_id", t: now, v: 5, q: 5, s: now },
      "209": { h: "long_text", t: now, v: 5, q: 5, s: now, x: "y".repeat(700), n: "n".repeat(80) },
      "210": "junk",
    },
  });
  const s = await store.get();
  assert.deepStrictEqual(s.hot["201"], { h: "fast_one", n: "Fast", x: "Taking off", t: now - 7200000, v: 10000, l: 300, r: 40, q: 5000, s: now - 1000 });
  assert.deepStrictEqual(s.hot["202"], { h: "no_text", t: now - day, v: 2000, q: 1200, s: now - 6 * day });
  assert.deepStrictEqual(s.hot["208"], { h: "bad_counts", t: now, v: 5, q: 5, s: now });
  assert.strictEqual(s.hot["209"].x.length, 600);
  assert.strictEqual(s.hot["209"].n.length, 50);
  for (const id of ["203", "204", "205", "206", "207", "20a", "210"]) assert.strictEqual(id in s.hot, false, id);
  // Expiry also applies on read, not only on import.
  assert.strictEqual("202" in store.cleanHot(s.hot, now + 2 * day), false);
  assert.strictEqual("201" in store.cleanHot(s.hot, now + 2 * day), true);

  const many = {};
  for (let i = 0; i < store.MAX_HOT + 5; i++) many[String(3000 + i)] = { h: "bulk_user", t: now, v: 10, q: 1000 + i, s: now };
  const capped = store.cleanHot(many, now);
  assert.strictEqual(Object.keys(capped).length, store.MAX_HOT);
  for (const id of ["3000", "3004"]) assert.strictEqual(id in capped, false, id);
  assert.strictEqual("3005" in capped, true);
});

test("hot posts: an export from before hot posts imports with an empty list, round trips, and reset clears it", async () => {
  const now = Date.now();
  const entry = { h: "keep_me", t: now - 3600000, v: 4000, q: 4000, s: now };
  const chrome = fakeChrome({ "xh:v": 6, "xh:hot": { "1": entry } });
  const store = loadStore(chrome);
  assert.deepStrictEqual((await store.get()).hot, { "1": entry });
  assert.strictEqual(store.DEFAULTS.settings.hotPosts, true);
  // Export then import: the same list comes back, and the clear time is set so open tabs drop what waits.
  const exported = JSON.parse(JSON.stringify(await store.get()));
  await store.replaceAll(exported);
  const back = await store.get();
  assert.deepStrictEqual(back.hot, { "1": entry });
  assert.ok(back.settings.hotClearedAt > 0);
  await store.replaceAll({ people: { alice: { likes: 1, replies: 0, last: 1 } } });
  assert.deepStrictEqual((await store.get()).hot, {});
  await store.update(["hot"], (s) => {
    s.hot["2"] = { ...entry, h: "again" };
  });
  await store.reset();
  assert.deepStrictEqual((await store.get()).hot, {});
});

test("update can read parts it does not write: a write waiting in line sees a clear made meanwhile", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { hotClearedAt: 0 }, "xh:hot": {} });
  const store = loadStore(chrome);
  await store.get();
  // Hold the page's write line, like a slow earlier write: its read waits for release().
  let release;
  const gate = new Promise((res) => (release = res));
  const get = chrome.storage.local.get;
  chrome.storage.local.get = async (keys) => {
    if ([].concat(keys).includes("xh:days")) await gate;
    return get(keys);
  };
  const held = store.update(["days"], () => {});
  const seenAt = Date.now() - 1000;
  let sawClear = null;
  const waiting = store.update(["hot"], (s) => {
    sawClear = s.settings.hotClearedAt;
    if (s.settings.hotClearedAt >= seenAt) return; // cleared after the post was seen: write nothing
    s.hot["123"] = { h: "came_back", t: seenAt, v: 9000, q: 9000, s: seenAt };
  }, ["settings"]);
  // Another page clears the list while the write waits.
  chrome.data["xh:hot"] = {};
  chrome.data["xh:settings"] = { ...chrome.data["xh:settings"], hotClearedAt: Date.now() };
  release();
  await Promise.all([held, waiting]);
  assert.ok(sawClear >= seenAt, "the clear time is read when the write runs");
  assert.deepStrictEqual(chrome.data["xh:hot"], {});
  // Read-only parts are never written back, and unknown ones are refused.
  const before = chrome.writes.length;
  await store.update(["hot"], (s) => { s.settings.hud = false; }, ["settings"]);
  assert.deepStrictEqual(chrome.writes.slice(before), [["xh:hot"]]);
  assert.throws(() => store.update(["hot"], () => {}, ["nope"]), /unknown part nope/);
});

test("updateClearable: skips items older than a clear, writes nothing while off, and undoes a write a clear raced", async () => {
  const day = (t) => ({ h: "racer" + (t % 1e6), t: t - 1000, v: 9000, q: 9000, s: t });
  const apply = (s, id, e) => { s.hot[id] = e; };
  const keys = { on: "hotPosts", cleared: "hotClearedAt" };
  const t0 = Date.now() - 10000;

  // No clear: written.
  let chrome = fakeChrome({ "xh:v": 6, "xh:settings": {}, "xh:hot": {} });
  let store = loadStore(chrome);
  await store.updateClearable("hot", keys, [["1", t0, day(t0)]], apply);
  assert.ok(chrome.data["xh:hot"]["1"]);

  // Cleared after the item was queued, before the write runs: skipped. Switched off: nothing written.
  chrome = fakeChrome({ "xh:v": 6, "xh:settings": { hotClearedAt: t0 + 1 }, "xh:hot": {} });
  store = loadStore(chrome);
  await store.updateClearable("hot", keys, [["1", t0, day(t0)], ["2", t0 + 5, day(t0 + 5)]], apply);
  assert.deepStrictEqual(Object.keys(chrome.data["xh:hot"]), ["2"]);
  chrome.data["xh:settings"].hotPosts = false;
  let writes = chrome.writes.length;
  await store.updateClearable("hot", keys, [["3", t0 + 9, day(t0 + 9)]], apply);
  assert.strictEqual("3" in chrome.data["xh:hot"], false);
  assert.strictEqual(chrome.writes.length, writes, "switched off: storage is not touched");
  chrome.data["xh:settings"].hotPosts = true;
  await store.updateClearable("hot", keys, [["4", t0, day(t0)]], apply);
  assert.strictEqual(chrome.writes.length, writes, "every item predates the clear: storage is not touched");

  // Another page clears between this write's read and its write: the write lands, then is undone. An entry
  // someone changed after this write is left alone.
  chrome = fakeChrome({ "xh:v": 6, "xh:settings": {}, "xh:hot": {} });
  store = loadStore(chrome);
  await store.get();
  const set = chrome.storage.local.set;
  let raced = false;
  chrome.storage.local.set = async (obj) => {
    if (!raced && "xh:hot" in obj) {
      raced = true;
      await set({ "xh:hot": {}, "xh:settings": { ...chrome.data["xh:settings"], hotClearedAt: Date.now() } });
    }
    return set(obj);
  };
  await store.updateClearable("hot", keys, [["1", t0, day(t0)], ["2", t0, day(t0)]], apply);
  assert.ok(raced);
  assert.deepStrictEqual(chrome.data["xh:hot"], {}, "cleared posts must not come back");

  chrome.storage.local.set = set;
  raced = false;
  chrome.storage.local.set = async (obj) => {
    if (!raced && "xh:hot" in obj) {
      raced = true;
      await set(obj);
      // The clear lands, then another tab writes post 5 again with new numbers after it.
      await set({ "xh:hot": { "5": day(Date.now()) }, "xh:settings": { ...chrome.data["xh:settings"], hotClearedAt: Date.now() } });
      return;
    }
    return set(obj);
  };
  // Queued after the earlier clear (so it is written), before the one that races it.
  chrome.data["xh:settings"].hotClearedAt = t0 - 1;
  await store.updateClearable("hot", keys, [["5", t0, day(t0)]], apply);
  assert.ok(raced);
  assert.ok(chrome.data["xh:hot"]["5"], "a newer entry from after the clear stays");

  // The write puts back the whole list it read: entries that were already stored before the clear go too.
  chrome = fakeChrome({ "xh:v": 6, "xh:settings": {}, "xh:hot": { "10": day(t0 - 50) } });
  store = loadStore(chrome);
  await store.get();
  const set2 = chrome.storage.local.set;
  raced = false;
  chrome.storage.local.set = async (obj) => {
    if (!raced && "xh:hot" in obj) {
      raced = true;
      await set2({ "xh:hot": {}, "xh:settings": { ...chrome.data["xh:settings"], hotClearedAt: Date.now() } });
    }
    return set2(obj);
  };
  await store.updateClearable("hot", keys, [["20", t0, day(t0)]], apply);
  assert.ok(raced);
  assert.deepStrictEqual(chrome.data["xh:hot"], {}, "posts stored before the clear must not come back either");
});

// ---------- whole texts and article bodies of saved posts (xh:savedFull) ----------

const savedAt = (s) => ({ h: "saver_one", x: "preview", s });
const longText = (c = "w") => c.repeat(700);

test("cleanArticleCard and cleanSavedRecord keep a valid card and drop what is wrong", () => {
  const store = loadStore(fakeChrome());
  assert.deepStrictEqual(store.cleanArticleCard({ i: "9", t: "T", s: "S", c: "https://pbs.twimg.com/a.jpg", extra: 1 }), { i: "9", t: "T", s: "S", c: "https://pbs.twimg.com/a.jpg" });
  assert.strictEqual(store.cleanArticleCard({ i: "nine" }), null);
  assert.deepStrictEqual(store.cleanArticleCard({ i: "9", c: "http://pbs.twimg.com/a.jpg", t: "x".repeat(300) }), { i: "9", t: "x".repeat(200) });
  assert.deepStrictEqual(store.cleanSavedRecord({ ...savedAt(5), a: { i: "9", t: "T" } }).a, { i: "9", t: "T" });
  assert.strictEqual(store.cleanSavedRecord({ ...savedAt(5), a: { i: "bad" } }).a, undefined);
  // Hot posts never keep a card.
  assert.strictEqual(store.cleanHotRecord({ h: "a_b", t: 1, v: 1, q: 1, s: Date.now(), a: { i: "9" } }).a, undefined);
});

test("cleanSavedFullRecord keeps a whole text longer than the preview and a valid body", () => {
  const store = loadStore(fakeChrome());
  assert.deepStrictEqual(store.cleanSavedFullRecord({ x: longText(), k: 3 }), { x: longText(), k: 3 });
  assert.strictEqual(store.cleanSavedFullRecord({ x: "short", k: 3 }), null, "the preview already holds it");
  assert.strictEqual(store.cleanSavedFullRecord({ x: longText() }), null, "no kept time");
  assert.strictEqual(store.cleanSavedFullRecord({ x: "z".repeat(30000), k: 3 }).x.length, 25000);
  assert.deepStrictEqual(
    store.cleanSavedFullRecord({ b: [["h1", "T"], ["media", "dropped"], ["bad", "x"], ["p", 3], "junk", ["p", "ok"]], k: 3 }),
    { b: [["h1", "T"], ["media", ""], ["p", "ok"]], k: 3 },
  );
  assert.strictEqual(store.cleanSavedFullRecord({ b: [["media", ""]], k: 3 }), null);
});

test("trimFull drops entries of posts no longer saved, then the oldest saves until within the budget, just-written last", () => {
  const store = loadStore(fakeChrome());
  const quarter = store.FULL_BUDGET / 4;
  const saved = { 1: savedAt(1), 2: savedAt(2), 3: savedAt(3), 4: savedAt(4), 5: savedAt(5) };
  const full = { 9: { x: longText(), k: 1 } };
  for (const id of ["1", "2", "3", "4", "5"]) full[id] = { x: "a".repeat(quarter), k: 1 };
  assert.strictEqual(store.trimFull(full, saved, new Set(["1"])), true);
  // Orphan 9 gone; 2 is the oldest not just written; 1 stays although it is older.
  assert.deepStrictEqual(Object.keys(full).sort(), ["1", "3", "4", "5"]);
  assert.strictEqual(store.trimFull(full, saved), false, "within the budget: nothing to do");
});

test("updateSavedFull writes only for saved posts while on, skips items before a clear, and sweeps removed posts", async () => {
  const now = Date.now();
  const chrome = fakeChrome({
    "xh:v": 6,
    "xh:settings": { savedPosts: true, savedClearedAt: now - 1000 },
    "xh:saved": { 1: savedAt(now - 5000), 2: savedAt(now - 4000) },
  });
  const store = loadStore(chrome);
  const apply = (full, id, d) => {
    full[id] = { ...d, k: now };
    return true;
  };
  await store.updateSavedFull([["1", now, { x: longText() }], ["3", now, { x: longText() }], ["2", now - 2000, { x: longText() }]], apply);
  assert.deepStrictEqual(Object.keys(chrome.data["xh:savedFull"]), ["1"], "3 is not saved, 2 was queued before the clear");
  // A removal from the library: an empty batch sweeps its whole text.
  delete chrome.data["xh:saved"]["1"];
  await store.updateSavedFull([], apply);
  assert.deepStrictEqual(chrome.data["xh:savedFull"], {});
  // Off: nothing is written.
  chrome.data["xh:settings"].savedPosts = false;
  const writes = chrome.writes.length;
  await store.updateSavedFull([["2", now, { x: longText() }]], apply);
  assert.strictEqual(chrome.writes.length, writes);
});

test("updateSavedFull sweeps what it wrote when a clear lands between its read and its write", async () => {
  const now = Date.now();
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { savedPosts: true }, "xh:saved": { 1: savedAt(now - 5000) }, "xh:savedFull": {} });
  const store = loadStore(chrome);
  const apply = (full, id, d) => {
    full[id] = { ...d, k: now };
    // Another page clears the library while this write is being prepared.
    chrome.data["xh:saved"] = {};
    chrome.data["xh:savedFull"] = {};
    chrome.data["xh:settings"].savedClearedAt = Date.now();
    return true;
  };
  await store.updateSavedFull([["1", now - 10, { x: longText() }]], apply);
  assert.deepStrictEqual(chrome.data["xh:savedFull"], {}, "a cleared post's whole text must not come back");
});

test("clearSaved empties the library and its whole texts with the clear time in one write", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { savedPosts: true }, "xh:saved": { 1: savedAt(1) }, "xh:savedFull": { 1: { x: longText(), k: 1 } } });
  const store = loadStore(chrome);
  await store.get();
  const before = chrome.writes.length;
  await store.clearSaved();
  assert.strictEqual(chrome.writes.length, before + 1);
  assert.deepStrictEqual(chrome.writes[before].sort(), ["xh:saved", "xh:savedFull", "xh:settings"]);
  assert.deepStrictEqual(chrome.data["xh:savedFull"], {});
  assert.ok(chrome.data["xh:settings"].savedClearedAt > 0);
  assert.strictEqual(chrome.data["xh:settings"].savedPosts, true, "the switch stays");
});

test("export and import carry whole texts; orphans and bad entries are dropped; old exports import", async () => {
  const chrome = fakeChrome({ "xh:v": 6 });
  const store = loadStore(chrome);
  const file = {
    saved: { 1: { ...savedAt(1), a: { i: "91", t: "Title" } }, 2: savedAt(2) },
    savedFull: { 1: { x: longText(), b: [["p", "Body"]], k: 1 }, 2: { x: "short", k: 1 }, 3: { x: longText(), k: 1 } },
  };
  await store.replaceAll(file);
  assert.deepStrictEqual(chrome.data["xh:savedFull"], {}, "replaceAll empties it; importSavedFull writes the file's");
  await store.importSavedFull(file.savedFull);
  assert.deepStrictEqual(chrome.data["xh:savedFull"], { 1: { x: longText(), b: [["p", "Body"]], k: 1 } });
  assert.deepStrictEqual(await store.readSavedFull(), chrome.data["xh:savedFull"]);
  assert.strictEqual((await store.get()).savedFull, undefined, "store.get() never loads whole texts");
  await store.replaceAll({ saved: { 1: savedAt(1) } });
  await store.importSavedFull(undefined);
  assert.deepStrictEqual(chrome.data["xh:savedFull"], {});
  assert.strictEqual(Object.keys(chrome.data["xh:saved"]).length, 1);
});

test("cleanRelations passes whole texts, article cards and article bodies, and drops bad ones", () => {
  const store = loadStore(fakeChrome());
  const p = store.cleanRelations(JSON.stringify({
    u: [], f: [], l: [], c: [], n: [],
    v: [
      { id: "1", text: "p", full: longText(), article: { i: "91", t: "T", c: "https://elsewhere/x.jpg" } },
      { id: "2", full: "short" },
      { id: "3", full: 5 },
    ],
    ab: [{ id: "1", b: [["p", "Body"]] }, { id: "x", b: [["p", "Body"]] }, { id: "2", b: [["media", ""]] }, { id: "4", b: "no" }],
  }));
  assert.deepStrictEqual(p.v.find((x) => x.id === "1"), { id: "1", text: "p", full: longText(), article: { i: "91", t: "T" } });
  assert.strictEqual(p.v.find((x) => x.id === "2").full, undefined);
  assert.strictEqual(p.v.some((x) => x.id === "3"), false, "a wrong type drops the post, like other fields");
  assert.deepStrictEqual(p.ab, [{ id: "1", b: [["p", "Body"]] }]);
});

test("an import's whole texts stay when an X tab's write was prepared before it (writes and imports share one queue)", async () => {
  const now = Date.now();
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { savedPosts: true }, "xh:saved": { 1: savedAt(now - 5000) }, "xh:savedFull": { 1: { x: longText("o"), k: 1 } } });
  const store = loadStore(chrome);
  const file = { saved: { 1: savedAt(now - 5000), 2: savedAt(now - 4000) }, savedFull: { 1: { x: longText("i"), k: 2 }, 2: { x: longText("j"), k: 2 } } };
  // Options imports a backup holding the same post in the last gap of an X tab's write: after its checks, before
  // its storage write. The import's whole texts must still win.
  const set = chrome.storage.local.set;
  let armed = true;
  let imported;
  chrome.storage.local.set = async (obj) => {
    if (armed && "xh:savedFull" in obj) {
      armed = false;
      await store.replaceAll(file);
      imported = store.importSavedFull(file.savedFull);
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); // an import not queued would finish here
    }
    return set(obj);
  };
  await store.updateSavedFull([["1", now - 10, { x: longText("p") }]], store.applyFullItem);
  await imported;
  assert.deepStrictEqual(chrome.data["xh:savedFull"], file.savedFull);
});

test("applyFullItem keeps a new whole text or body and reports when nothing changed", () => {
  const store = loadStore(fakeChrome());
  const full = {};
  assert.strictEqual(store.applyFullItem(full, "1", { x: longText() }), true);
  assert.strictEqual(store.applyFullItem(full, "1", { x: longText() }), false, "same text: no write");
  assert.strictEqual(store.applyFullItem(full, "1", { b: [["p", "Body"]] }), true);
  assert.deepStrictEqual(Object.keys(full["1"]).sort(), ["b", "k", "x"]);
  assert.strictEqual(store.applyFullItem(full, "2", { x: "short" }), false, "nothing worth keeping");
  assert.strictEqual(store.applyFullItem(full, "3", null), false);
});

test("Clear saved posts during an import of whole texts leaves nothing behind (same queue)", async () => {
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { savedPosts: true }, "xh:saved": { 1: savedAt(1) } });
  const store = loadStore(chrome);
  const set = chrome.storage.local.set;
  let armed = true;
  let cleared;
  chrome.storage.local.set = async (obj) => {
    if (armed && obj["xh:savedFull"] && Object.keys(obj["xh:savedFull"]).length) {
      armed = false;
      cleared = store.clearSaved(); // the user clears while the import is being written
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); // a clear not queued would finish here
    }
    return set(obj);
  };
  await store.importSavedFull({ 1: { x: longText(), k: 1 } });
  await cleared;
  assert.deepStrictEqual(chrome.data["xh:saved"], {});
  assert.deepStrictEqual(chrome.data["xh:savedFull"], {}, "a cleared library keeps no whole text");
});

test("updateSavedFull answers with the ids now stored, not the ones it skipped", async () => {
  const now = Date.now();
  const chrome = fakeChrome({ "xh:v": 6, "xh:settings": { savedPosts: true, savedClearedAt: now - 1000 }, "xh:saved": { 1: savedAt(1), 2: savedAt(2), 3: savedAt(3) }, "xh:savedFull": { 3: { x: longText("s"), k: 1 } } });
  const store = loadStore(chrome);
  const kept = await store.updateSavedFull([["1", now, { x: longText() }], ["2", now - 2000, { x: longText() }], ["3", now, { x: longText("s") }], ["4", now, { x: longText() }]], store.applyFullItem);
  assert.deepStrictEqual(kept.sort(), ["1", "3"], "2 was queued before the clear, 4 is not saved; 3 was already stored");
  chrome.data["xh:settings"].savedPosts = false;
  assert.deepStrictEqual(await store.updateSavedFull([["1", now, { x: longText("n") }]], store.applyFullItem), []);
});
