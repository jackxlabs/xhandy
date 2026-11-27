const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const {
  collectRelations,
  collectPosts,
  collectCreated,
  collectInbound,
  collectMe,
  preloadedPayloads,
} = require("../src/page-hook.js");
const timeline = require("./fixtures/modern-post-data.json");
const homeFixture = require("./fixtures/home-timeline.json");
const notificationsFixture = require("./fixtures/notifications.json");

const me = { handle: "me_test", id: "99" };
const hookCode = fs.readFileSync(path.join(__dirname, "../src/page-hook.js"), "utf8");

test("reads modern timeline counts, timestamps and reply references without losing partial duplicates", () => {
  const partial = { __typename: "Tweet", rest_id: "1001", legacy: { conversation_id_str: "1002" } };
  for (const input of [[partial, timeline], [timeline, partial]]) {
    const result = collectPosts(input, me);
    assert.deepEqual(result.find((post) => post.id === "1001"), {
      id: "1001",
      views: 320,
      replies: 3,
      likes: 9,
      at: 1795505000123,
      author: "me_test",
      to: "modernfriend",
      inReplyTo: "1002",
      text: "Good point",
    });
    assert.equal(result.find((post) => post.id === "1002").authorFollowers, 500);
    assert.equal(result.find((post) => post.id === "1003").likes, 0);
  }
});

test("merging duplicate posts never lets a stub with text: '' or views: 0 overwrite a fuller record in either order", () => {
  const stub = {
    __typename: "Tweet",
    rest_id: "1001",
    core: { user_results: { result: { __typename: "User", rest_id: "99", core: { screen_name: "me_test" } } } },
    counts: { reply_count: 0, favorite_count: 0 },
    details: { full_text: "" },
    views: { count: "0" },
  };
  const full = timeline.data.items[0];
  for (const order of [[stub, full], [full, stub]]) {
    const [post] = collectPosts(order, me);
    assert.deepEqual(post, {
      id: "1001",
      views: 320,
      replies: 3,
      likes: 9,
      at: 1795505000123,
      author: "me_test",
      to: "modernfriend",
      inReplyTo: "1002",
      text: "Good point",
    });
  }
});

test("recognizes a live reply confirmation using the new counts and details layout", () => {
  const confirmation = { data: { create_tweet: { tweet_results: { result: timeline.data.items[0] } } } };
  assert.deepEqual(collectCreated("https://api.x.com/graphql/example/CreateTweet", confirmation), {
    ok: true,
    id: "1001",
    at: 1795505000123,
    kind: "reply",
    text: "Good point",
    to: "modernfriend",
    inReplyTo: "1002",
  });
});

test("reads modern reply, quote and mention references, but skips auto-prefilled mentions", () => {
  const own = timeline.data.items[0];
  const incoming = timeline.data.items[2];
  const quote = { ...incoming, rest_id: "1004", reply_to_user_results: null, quoted_tweet_results: { result: own } };
  const mention = {
    ...incoming,
    rest_id: "1005",
    reply_to_user_results: null,
    mention_entities: [{ id_str: "99", screen_name: "me_test", indices: [11, 19] }],
  };
  const prefill = { ...mention, rest_id: "1006", mention_entities: [{ id_str: "99", indices: [0, 8] }] };
  const interactions = collectInbound([incoming, quote, mention, prefill], me);
  assert.deepEqual(Object.fromEntries(interactions.map((x) => [x.key, x.kind])), {
    "P:1003": "reply",
    "P:1004": "quote",
    "P:1005": "mention",
  });
  assert.equal(interactions.find((x) => x.key === "P:1003").at, 1795505100123);
});

test("reads inbound likes from modern notification references and deduplicates them", () => {
  const wrap = (result) => ({ id_results: { result } });
  const own = timeline.data.items[0];
  const liker = timeline.data.items[2].core.user_results.result;
  const notification = {
    __typename: "TimelineNotification",
    icon: "heart_icon",
    timestamp_ms: "1795505200123",
    template: {
      __typename: "TimelineNotificationAggregateUserActions",
      from_users: [wrap(liker), wrap(liker)],
      target_objects: [wrap(own), wrap(timeline.data.items[1])],
    },
  };
  assert.deepEqual(collectInbound([notification, notification], me).filter((x) => x.kind === "like"), [
    {
      kind: "like",
      from: { handle: "modernfriend", id: "81", name: null },
      key: "L:81:1001",
      at: 1795505200123,
    },
  ]);
});

test("collectRelations never contains the viewer and collectMe returns viewer info", () => {
  const payload = {
    data: {
      viewer: {
        user_results: {
          result: {
            __typename: "User",
            rest_id: "99",
            core: { screen_name: "me_test", name: "Me" },
            relationship_perspectives: { following: false, followed_by: false },
            relationship_counts: { followers: 100 },
          },
        },
      },
      users: [
        {
          __typename: "User",
          rest_id: "99",
          core: { screen_name: "me_test", name: "Me" },
          relationship_perspectives: { following: true, followed_by: false },
          relationship_counts: { followers: 100 },
        },
        {
          __typename: "User",
          rest_id: "81",
          core: { screen_name: "modernfriend", name: "Modern Friend" },
          relationship_perspectives: { following: true, followed_by: true },
          relationship_counts: { followers: 500 },
        },
      ],
    },
  };

  // Excluded even when collectRelations is called without an explicit me argument.
  const rels = collectRelations(payload);
  assert.deepEqual(rels.map((u) => u.handle), ["modernfriend"]);

  // Excluded when viewer is supplied only via the me argument (no data.viewer in payload).
  const noViewer = { users: payload.data.users };
  assert.deepEqual(collectRelations(noViewer, me).map((u) => u.handle), ["modernfriend"]);
  assert.deepEqual(collectRelations(noViewer, { id: "99" }).map((u) => u.handle), ["modernfriend"]);

  assert.deepEqual(collectMe(payload), { handle: "me_test", id: "99", followers: 100 });
  assert.deepEqual(collectMe(noViewer, me), { handle: "me_test", id: "99", followers: 100 });
});

test("old payload and its modern twin give the same collected results", async () => {
  const { toModernGraphQL } = await import("./modern-x.mjs");

  const homeModern = toModernGraphQL(homeFixture);
  assert.deepEqual(collectRelations(homeModern), collectRelations(homeFixture));
  assert.deepEqual(collectPosts(homeModern), collectPosts(homeFixture));

  const notifMe = { handle: "viewer_jack", id: "9999" };
  const notifModern = toModernGraphQL(notificationsFixture);
  assert.deepEqual(collectInbound(notifModern, notifMe), collectInbound(notificationsFixture, notifMe));
  assert.deepEqual(collectMe(notifModern, notifMe), collectMe(notificationsFixture, notifMe));

  const legacyCreated = {
    data: {
      create_tweet: {
        tweet_results: {
          result: {
            __typename: "Tweet",
            rest_id: "555",
            legacy: {
              created_at: "Wed Nov 11 12:00:00 +0000 2026",
              full_text: "@alice Great point &amp; nice work",
              display_text_range: [7, 34],
              in_reply_to_status_id_str: "111",
              in_reply_to_screen_name: "alice",
              in_reply_to_user_id_str: "1",
            },
          },
        },
      },
    },
  };
  const modernCreated = toModernGraphQL(legacyCreated);
  const url = "https://x.com/i/api/graphql/abc/CreateTweet";
  assert.deepEqual(collectCreated(url, modernCreated, true, 12345), collectCreated(url, legacyCreated, true, 12345));
});

test("preloadedPayloads extracts embedded relay JSON, skips 3 MB scripts, skips >1 MB literals, ignores unrelated and broken literals", () => {
  const encoded = JSON.stringify(JSON.stringify(timeline));
  const valid = `($R=>$R[48].next({kind:1,requestId:3,result:{kind:"json",value:${encoded}}}))([]);document.currentScript.remove()`;
  assert.deepEqual(preloadedPayloads(valid), [timeline]);

  // Unrelated script without requestId.
  assert.deepEqual(preloadedPayloads(`const unrelated={value:${encoded}}`), []);

  // Unrelated requestId script without JSON payload.
  assert.deepEqual(preloadedPayloads('window.__x={requestId:8,note:"no json here"};'), []);

  // Broken literal containing \"__typename\" alone -> ignored without throwing.
  assert.deepEqual(preloadedPayloads('const record={requestId:7,value:"{\\"__typename\\":}"}'), []);

  // Broken literal containing \"__typename\" next to a valid literal -> broken ignored, valid read.
  const brokenAndValid = `window.__a={requestId:7,result:{kind:"json",value:"{\\"__typename\\":}"}};window.__b={requestId:8,result:{kind:"json",value:${encoded}}};`;
  assert.deepEqual(preloadedPayloads(brokenAndValid), [timeline]);

  // Unterminated broken literal next to a valid literal -> valid one still read.
  const unterminatedAndValid = `window.__a={requestId:7,value:"{\\"__typename\\":,next:{requestId:8,value:${encoded}}};`;
  assert.deepEqual(preloadedPayloads(unterminatedAndValid), [timeline]);

  // Script over 2 MB (3 MB) is skipped.
  const over2MB = valid + " ".repeat(3 * 1024 * 1024);
  assert.deepEqual(preloadedPayloads(over2MB), []);

  // String literal over 1 MB inside a <2 MB script is skipped while a small valid one next to it is read.
  const hugePayload = JSON.stringify(JSON.stringify({ data: { __typename: "Query", pad: "x".repeat(1024 * 1024 + 100) } }));
  const mixedSize = `window.__big={requestId:1,value:${hugePayload}};window.__ok={requestId:2,value:${encoded}};`;
  assert.ok(mixedSize.length < 2 * 1024 * 1024);
  assert.deepEqual(preloadedPayloads(mixedSize), [timeline]);
});

// Minimal fake browser world for testing page-hook.js runtime (streaming preload, timers, viewer, likes).
function setupRuntimeContext(opts = {}) {
  const events = [];
  const winListeners = {};
  const docListeners = {};
  const timers = [];
  let nextTimerId = 1;
  let observerCb = null;
  let observerDisconnected = false;

  const scripts = opts.scripts || [];
  const doc = {
    readyState: opts.readyState || "loading",
    scripts,
    addEventListener(type, fn) {
      (docListeners[type] = docListeners[type] || []).push(fn);
    },
    querySelector(sel) {
      return opts.querySelector ? opts.querySelector(sel) : null;
    },
  };

  class FakeMutationObserver {
    constructor(cb) {
      observerCb = cb;
    }
    observe() {}
    disconnect() {
      observerDisconnected = true;
    }
  }

  const fakeWindow = {
    __INITIAL_DATA__: opts.initialData,
    fetch: opts.fetch || (async () => ({ ok: true, headers: { get: () => "" } })),
    addEventListener(type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    dispatchEvent(evt) {
      if (evt.type === "xh-relations") events.push(JSON.parse(evt.detail));
    },
  };

  class FakeXHR {
    open() {}
    send() {}
    addEventListener() {}
  }

  class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  function fakeSetTimeout(fn, ms) {
    const id = nextTimerId++;
    const entry = { id, fn, ms, cleared: false };
    timers.push(entry);
    return id;
  }

  function fakeClearTimeout(id) {
    const entry = timers.find((t) => t.id === id);
    if (entry) entry.cleared = true;
  }

  const ctx = {
    window: fakeWindow,
    document: doc,
    MutationObserver: FakeMutationObserver,
    XMLHttpRequest: FakeXHR,
    CustomEvent,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    Date,
    Number,
    Array,
    String,
    JSON: opts.JSON || JSON,
    Map,
    Set,
    WeakMap,
    Boolean,
    console,
  };

  vm.runInNewContext(hookCode, ctx);

  return {
    window: fakeWindow,
    document: doc,
    events,
    timers,
    isDisconnected: () => observerDisconnected,
    fireReady(detail) {
      for (const fn of winListeners["xh-ready"] || []) fn({ detail });
    },
    fireDomReady() {
      doc.readyState = "interactive";
      for (const fn of docListeners["DOMContentLoaded"] || []) fn();
    },
    mutate(records) {
      if (!observerDisconnected && observerCb) observerCb(records);
    },
    runTimers(ms) {
      for (const t of [...timers]) {
        if (!t.cleared && t.ms <= ms) {
          t.cleared = true;
          t.fn();
        }
      }
    },
  };
}

test("streamed inline preload script split in two chunks is read once complete, even after DOMContentLoaded, and never emitted twice", () => {
  const full = `window.preload={requestId:3,result:{kind:"json",value:${JSON.stringify(JSON.stringify(timeline))}}};`;
  const mid = Math.floor(full.length / 2);
  const script = { nodeName: "SCRIPT", textContent: full.slice(0, mid), hasAttribute: () => false };

  const rt = setupRuntimeContext({
    scripts: [script],
    readyState: "loading",
    initialData: Object.freeze({ viewerId: "99", viewerScreenName: "me_test" }),
  });

  rt.fireReady();
  assert.equal(rt.events.length, 0, "half-transferred script emits nothing yet");

  // DOMContentLoaded sweeps and keeps observing until the 10 s safety timeout.
  rt.fireDomReady();
  assert.equal(rt.isDisconnected(), false, "observer stays active past DOMContentLoaded");
  assert.equal(rt.events.length, 0);

  // Second chunk arrives after DOMContentLoaded.
  script.textContent = full;
  rt.mutate([{ target: script, addedNodes: [{ nodeName: "#text", parentNode: script }] }]);
  assert.equal(rt.events.length, 1, "completed script is read once");
  assert.deepEqual(rt.events[0].me, { handle: "me_test", id: "99", followers: 100 });
  assert.deepEqual(rt.events[0].u.map((u) => u.handle), ["modernfriend"], "viewer is not in u");

  // Re-triggering mutation with same length or growing with trailing comment does not re-emit the same payload.
  rt.mutate([{ target: script, addedNodes: [] }]);
  script.textContent = full + "\n// trailing";
  rt.mutate([{ target: script, addedNodes: [] }]);
  assert.equal(rt.events.length, 1, "same payload is never emitted twice");

  // 10 s safety timeout disconnects observer.
  rt.runTimers(10000);
  assert.equal(rt.isDisconnected(), true, "observer disconnects after 10 s safety timeout");
});

test("replay buffer clears after 30 s if xh-ready never fires and caps at 50 entries", () => {
  const encoded = JSON.stringify(JSON.stringify(timeline));
  const scripts = [];
  const rt = setupRuntimeContext({ scripts, readyState: "complete" });

  // Push 60 distinct scripts before xh-ready -> capped at 50.
  for (let i = 0; i < 60; i++) {
    const s = { nodeName: "SCRIPT", textContent: `window.p=${i};{requestId:${i},value:${encoded}};`, hasAttribute: () => false };
    rt.mutate([{ target: {}, addedNodes: [s] }]);
  }

  // After 30 s without xh-ready, buffer is cleared so a late xh-ready replays nothing.
  rt.runTimers(30000);
  rt.fireReady();
  assert.equal(rt.events.length, 0, "buffer was cleared after 30 s without xh-ready");

  // When xh-ready arrives before 30 s, cap of 50 entries is enforced.
  const rt2 = setupRuntimeContext({ scripts: [], readyState: "complete" });
  for (let i = 0; i < 60; i++) {
    const s = { nodeName: "SCRIPT", textContent: `window.p=${i};{requestId:${i},value:${encoded}};`, hasAttribute: () => false };
    rt2.mutate([{ target: {}, addedNodes: [s] }]);
  }
  rt2.fireReady();
  assert.equal(rt2.events.length, 50, "buffer keeps 50-entry cap");
});

test("runtime emit keeps FavoriteTweet l/body like path alongside modern viewer me", async () => {
  const fakeFetch = async () => ({
    ok: true,
    headers: { get: () => "application/json" },
    clone: () => ({ json: async () => ({ data: { favorite_tweet: "Done" } }) }),
  });
  const rt = setupRuntimeContext({ fetch: fakeFetch, readyState: "complete" });
  rt.fireReady();
  await rt.window.fetch("https://x.com/i/api/graphql/abc/FavoriteTweet", {
    method: "POST",
    body: JSON.stringify({ variables: { tweet_id: "1234567890" } }),
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(rt.events.length, 1);
  assert.deepEqual(rt.events[0].l, [{ id: "1234567890", on: true }]);
});

// Minimal content.js runtime for testing 3.3 ordering, dedup, recordReplied, and onLiked.
function createContentRuntime(initialState = {}, opts = {}) {
  const timers = [];
  let nextTimerId = 1;
  let now = 1_795_600_000_000;
  const setTimeoutFn = (fn, ms = 0) => {
    const t = { id: nextTimerId++, fn, at: now + ms, cleared: false };
    timers.push(t);
    return t.id;
  };
  const clearTimeoutFn = (id) => {
    const t = timers.find((x) => x.id === id);
    if (t) t.cleared = true;
  };
  const advance = (ms) => {
    const target = now + ms;
    for (;;) {
      const ready = timers.filter((t) => !t.cleared && t.at <= target).sort((a, b) => a.at - b.at);
      if (!ready.length) break;
      const t = ready[0];
      t.cleared = true;
      now = t.at;
      t.fn();
    }
    now = target;
  };

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }

  const winListeners = new Map();
  const readyEvents = [];
  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      if (ev.type === "xh-ready") readyEvents.push(ev);
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
  };

  const doc = {
    body: {},
    documentElement: { dataset: {} },
    activeElement: null,
    visibilityState: "hidden",
    hasFocus: () => false,
    addEventListener() {},
    querySelector: (sel) => {
      if (opts.navHandle && typeof sel === "string" && sel.includes("AppTabBar_Profile_Link")) {
        return { getAttribute: (attr) => (attr === "href" ? "/" + opts.navHandle : null) };
      }
      return null;
    },
    querySelectorAll: (sel) => {
      if (opts.profileHeaderHandle && sel === '[data-testid="UserName"]') {
        return [{ nodeType: 1, ownerDocument: doc, textContent: "Me @" + opts.profileHeaderHandle, closest: () => null, matches: () => false }];
      }
      if (typeof opts.profileBioText === "string" && sel === '[data-testid="UserDescription"]') {
        return [{ nodeType: 1, ownerDocument: doc, innerText: opts.profileBioText, closest: () => null, matches: () => false }];
      }
      return [];
    },
  };

  const storageState = {
    days: {},
    people: {},
    sent: [],
    rel: {},
    relMeta: { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, bio: null, t: 0 } },
    replied: {},
    keys: {},
    notes: {},
    pace: { follows: [], unfollows: [] },
    inSeen: {},
    mine: {},
    settings: {
      hud: false,
      dupWarn: false,
      showAge: false,
      showRel: false,
      showSeen: false,
      showReplies: false,
      showReplied: false,
      showTint: false,
      keyAccounts: false,
      topPosts: false,
      localNotes: false,
      review: true,
      aiEnabled: false,
      aiConfigured: false,
      aiAbout: "",
      aiAboutCustom: false,
      lang: "en",
    },
    ...initialState,
  };

  let resolveGet;
  const getPromise = opts.deferGet ? new Promise((r) => { resolveGet = r; }) : Promise.resolve(structuredClone(storageState));
  const writes = [];

  const ctx = vm.createContext({
    URL,
    Date: FakeDate,
    CustomEvent: class {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    MutationObserver: class {
      observe() {}
    },
    requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ backgroundColor: "rgb(255, 255, 255)" }),
    navigator: { language: "en-US" },
    location: { pathname: opts.pathname || "/home", origin: "https://x.com", href: "https://x.com" + (opts.pathname || "/home") },
    document: doc,
    window: win,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    setInterval: () => 0,
    clearInterval: () => {},
    chrome: {
      runtime: { onMessage: { addListener() {} }, sendMessage: async () => ({}) },
      storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } },
    },
  });
  ctx.globalThis = ctx;

  const rootDir = path.join(__dirname, "..");
  for (const f of ["src/locales/en.js", "src/locales/zh.js", "src/lib/i18n.js", "src/lib/similarity.js", "src/lib/store.js", "src/lib/posts.js", "src/lib/ai-composer.js"]) {
    vm.runInContext(fs.readFileSync(path.join(rootDir, f), "utf8"), ctx);
  }
  ctx.XH.store.get = () => getPromise;
  ctx.XH.store.onChange = () => {};
  ctx.XH.store.update = async (parts, fn) => {
    writes.push(parts);
    fn(storageState);
  };
  ctx.XH.createAiComposer = () => ({ refresh() {} });
  vm.runInContext(fs.readFileSync(path.join(rootDir, "src/content.js"), "utf8"), ctx);

  return {
    storageState,
    writes,
    readyEvents,
    advance,
    resolveGet: () => resolveGet(structuredClone(storageState)),
    emitRelations(payload) {
      win.dispatchEvent(
        new ctx.CustomEvent("xh-relations", {
          detail: JSON.stringify({ u: [], v: [], f: [], l: [], c: [], n: [], at: now, ...payload }),
        })
      );
    },
  };
}

test("xh-ready fires only after store.get() resolves", async () => {
  const env = createContentRuntime({}, { deferGet: true });
  assert.equal(env.readyEvents.length, 0, "xh-ready must wait for store.get()");
  env.resolveGet();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.readyEvents.length, 1, "xh-ready fires once S is loaded");
});

test("content processes me first, runs two passes over payload.v, skips no-op recordReplied writes, and keeps viewer out of rel", async () => {
  const env = createContentRuntime();
  await new Promise((r) => setTimeout(r, 0));

  const payload = {
    me: collectMe(timeline),
    u: collectRelations(timeline),
    v: collectPosts(timeline, me),
    n: collectInbound(timeline, me),
  };
  env.emitRelations(payload);
  env.advance(12000);

  // Viewer followers updated in relMeta.me and days, never written into rel.
  assert.equal(env.storageState.relMeta.me.handle, "me_test");
  assert.equal(env.storageState.relMeta.me.followers, 100);
  assert.equal(env.storageState.rel.me_test, undefined, "viewer must never land in xh:rel");
  assert.equal(env.storageState.rel.modernfriend.f, true);

  // Own reply 1001 preceded parent 1002 in payload.v, yet still received pt, pf, and mf.
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(env.storageState.mine["1001"]).filter(([k]) => ["k", "v", "l", "r", "pt", "pf", "mf"].includes(k))
    ),
    { k: "r", v: 320, l: 9, r: 3, pt: 1795504800123, pf: 500, mf: 100 }
  );

  // recordReplied kept p.at instead of Date.now().
  assert.equal(env.storageState.replied["1002"], 1795505000123);

  // Replaying the same reply again causes no further xh:replied writes.
  const repliedWritesBefore = env.writes.filter((p) => p.includes("replied")).length;
  env.emitRelations(payload);
  env.advance(5000);
  const repliedWritesAfter = env.writes.filter((p) => p.includes("replied")).length;
  assert.equal(repliedWritesAfter, repliedWritesBefore, "no-op recordReplied must not rewrite storage");
});

test("flushInbound re-checks s.inSeen inside store.update so another tab or preload+fetch never double-counts", async () => {
  const env = createContentRuntime();
  await new Promise((r) => setTimeout(r, 0));

  // Simulate another tab already persisting L:102:501 into storage while this tab's cached S.inSeen is still empty.
  env.storageState.inSeen["L:102:501"] = 1760000001000;
  env.storageState.people.liker_bob = {
    likes: 0,
    replies: 0,
    last: 0,
    in: { likes: 1, replies: 0, quotes: 0, mentions: 0, last: 1760000001000 },
  };

  env.emitRelations({
    n: [
      { kind: "like", from: { handle: "liker_bob", id: "102", name: "Bob" }, key: "L:102:501", at: 1760000001000 },
      { kind: "reply", from: { handle: "replier_frank", id: "106", name: "Frank" }, key: "P:601", at: 1760000002000 },
    ],
  });
  env.advance(3000);

  assert.equal(env.storageState.people.liker_bob.in.likes, 1, "already-seen key must not be counted twice");
  assert.equal(env.storageState.people.replier_frank.in.replies, 1, "unseen key in the same batch is counted once");
});

test("onLiked resolves scrolled-out post author from postAuthors filled by collected posts", async () => {
  const env = createContentRuntime({
    relMeta: { last: 0, scan: 0, me: { handle: "me_test", followers: 100, id: "99", t: 1 } },
  });
  await new Promise((r) => setTimeout(r, 0));

  // First response delivers the post (not in the fake DOM, simulating a post scrolled out of the virtual list).
  env.emitRelations({ v: [{ id: "1002", author: "modernfriend", views: 2800 }] });
  // Then FavoriteTweet confirmation arrives with only the post id.
  env.emitRelations({ l: [{ id: "1002", on: true }] });

  assert.equal(env.storageState.people.modernfriend.likes, 1, "like credited to scrolled-out post's author");
  const todayKey = Object.keys(env.storageState.days)[0];
  assert.equal(env.storageState.days[todayKey].likes, 1);
});

test("known handle drops forged me (from stored relMeta or nav link) without changing identity or followers", async () => {
  // 1. Known handle in stored relMeta.me (nav link missing): forged me changes nothing.
  const stored = createContentRuntime({
    relMeta: { last: 0, scan: 0, me: { handle: "me_test", followers: 100, id: "99", t: 1 } },
  });
  await new Promise((r) => setTimeout(r, 0));

  stored.emitRelations({ me: { handle: "evil", id: "1", followers: 5 } });
  stored.emitRelations({ me: { id: "1", followers: 5 } });
  stored.advance(5000);

  assert.deepEqual(stored.storageState.relMeta.me, { handle: "me_test", followers: 100, id: "99", t: 1 });
  assert.deepEqual(stored.storageState.days, {});
  assert.equal(stored.writes.length, 0);

  // 2. Known handle from nav profile link (relMeta.me empty): forged me changes nothing; matching handle stores id once.
  const nav = createContentRuntime({}, { navHandle: "me_test" });
  await new Promise((r) => setTimeout(r, 0));

  nav.emitRelations({ me: { handle: "evil", id: "1", followers: 5 } });
  nav.emitRelations({ me: { id: "1", followers: 5 } });
  nav.advance(5000);

  assert.deepEqual(nav.storageState.relMeta.me, { handle: null, followers: 0, id: null, bio: null, t: 0 });
  assert.deepEqual(nav.storageState.days, {});
  assert.equal(nav.writes.length, 0);

  // Fresh install with nav link + matching me with id stores the id and followers.
  nav.emitRelations({ me: { handle: "me_test", id: "99", followers: 150 } });
  nav.advance(5000);
  assert.equal(nav.storageState.relMeta.me.handle, "me_test");
  assert.equal(nav.storageState.relMeta.me.followers, 150);
  assert.equal(nav.storageState.relMeta.me.id, "99");
  const todayKey = Object.keys(nav.storageState.days)[0];
  assert.equal(nav.storageState.days[todayKey].followers, 150);

  // A later matching me with a different id never replaces the stored id for the same handle.
  nav.emitRelations({ me: { handle: "me_test", id: "1", followers: 160 } });
  nav.advance(5000);
  assert.equal(nav.storageState.relMeta.me.id, "99");
  assert.equal(nav.storageState.relMeta.me.followers, 160);
});

test("viewer id: keeps stored id when matching me omits id, preserves id in flushMe, and updates on nav account switch", async () => {
  // 1. Existing stored { handle, id } + matching me with no id keeps the id.
  const existing = createContentRuntime(
    { relMeta: { last: 0, scan: 0, me: { handle: "me_test", followers: 100, id: "99", t: 1 } } },
    { navHandle: "me_test" }
  );
  await new Promise((r) => setTimeout(r, 0));
  existing.emitRelations({ me: { handle: "me_test", followers: 120 } });
  existing.advance(5000);
  assert.equal(existing.storageState.relMeta.me.handle, "me_test");
  assert.equal(existing.storageState.relMeta.me.id, "99");
  assert.equal(existing.storageState.relMeta.me.followers, 120);

  // 2. flushMe keeps the stored id when another tab persisted it while this tab's batch has no id.
  const crossTab = createContentRuntime(
    { relMeta: { last: 0, scan: 0, me: { handle: "me_test", followers: 100, id: null, t: 1 } } },
    { navHandle: "me_test" }
  );
  await new Promise((r) => setTimeout(r, 0));
  crossTab.storageState.relMeta.me.id = "99";
  crossTab.emitRelations({ me: { handle: "me_test", followers: 130 } });
  crossTab.advance(5000);
  assert.equal(crossTab.storageState.relMeta.me.handle, "me_test");
  assert.equal(crossTab.storageState.relMeta.me.id, "99");
  assert.equal(crossTab.storageState.relMeta.me.followers, 130);

  // 3. Account switch with matching nav link stores the new account's handle and id.
  const switched = createContentRuntime(
    { relMeta: { last: 0, scan: 0, me: { handle: "old_me", followers: 500, id: "11", t: 1 } } },
    { navHandle: "new_me" }
  );
  await new Promise((r) => setTimeout(r, 0));
  switched.emitRelations({ me: { handle: "new_me", id: "22" } });
  switched.advance(5000);
  assert.equal(switched.storageState.relMeta.me.handle, "new_me");
  assert.equal(switched.storageState.relMeta.me.id, "22");
  assert.equal(switched.storageState.relMeta.me.followers, 0);
});

test("content stores relMeta.me.bio, syncs aiAbout when not custom, preserves/replaces/drops on switch, and reads own profile bio", async () => {
  // 1. Fresh bio records relMeta.me.bio and syncs settings.aiAbout in one update; identical repeat skips writing.
  const env = createContentRuntime({}, { navHandle: "me_test" });
  await new Promise((r) => setTimeout(r, 0));
  env.emitRelations({ me: { handle: "me_test", id: "99", bio: "Building solar tools." } });
  env.advance(5000);
  assert.equal(env.storageState.relMeta.me.bio, "Building solar tools.");
  assert.equal(env.storageState.settings.aiAbout, "Building solar tools.");
  assert.deepEqual(JSON.parse(JSON.stringify(env.writes)), [["relMeta", "settings"]]);

  env.emitRelations({ me: { handle: "me_test", id: "99", bio: "Building solar tools." } });
  env.advance(5000);
  assert.equal(env.writes.length, 1, "identical me + bio must not write again");

  // 2. Later response without bio keeps stored bio; new bio for same account replaces it.
  env.emitRelations({ me: { handle: "me_test", followers: 120 } });
  env.advance(5000);
  assert.equal(env.storageState.relMeta.me.bio, "Building solar tools.");
  assert.equal(env.storageState.relMeta.me.followers, 120);

  env.emitRelations({ me: { handle: "me_test", bio: "Updated bio." } });
  env.advance(5000);
  assert.equal(env.storageState.relMeta.me.bio, "Updated bio.");
  assert.equal(env.storageState.settings.aiAbout, "Updated bio.");

  // An empty description from a thin user object never replaces a bio already read.
  env.emitRelations({ me: { handle: "me_test", bio: "" } });
  env.advance(5000);
  assert.equal(env.storageState.relMeta.me.bio, "Updated bio.");
  assert.equal(env.storageState.settings.aiAbout, "Updated bio.");

  // 3. When aiAboutCustom is true, recording a new bio never overwrites settings.aiAbout.
  const custom = createContentRuntime(
    {
      relMeta: { last: 0, scan: 0, me: { handle: "me_test", followers: 10, id: "99", bio: "Old bio", t: 1 } },
      settings: { aiEnabled: false, aiAbout: "My own text", aiAboutCustom: true, lang: "en" },
    },
    { navHandle: "me_test" }
  );
  await new Promise((r) => setTimeout(r, 0));
  custom.emitRelations({ me: { handle: "me_test", bio: "New X bio" } });
  custom.advance(5000);
  assert.equal(custom.storageState.relMeta.me.bio, "New X bio");
  assert.equal(custom.storageState.settings.aiAbout, "My own text");
  assert.deepEqual(JSON.parse(JSON.stringify(custom.writes)), [["relMeta"]]);

  // 4. Account switch drops old account's bio when new account omits bio.
  const switched = createContentRuntime(
    {
      relMeta: { last: 0, scan: 0, me: { handle: "old_me", followers: 500, id: "11", bio: "Old account bio", t: 1 } },
      settings: { aiAbout: "Old account bio", aiAboutCustom: false },
    },
    { navHandle: "new_me" }
  );
  await new Promise((r) => setTimeout(r, 0));
  switched.emitRelations({ me: { handle: "new_me", id: "22" } });
  switched.advance(5000);
  assert.equal(switched.storageState.relMeta.me.handle, "new_me");
  assert.equal(switched.storageState.relMeta.me.bio, null);
  assert.equal(switched.storageState.settings.aiAbout, "", "the old account's bio never stays in About me after a switch");

  // 5. Own profile page records bio from profileBio(), even with AI off; missing bio element records nothing.
  const ownProf = createContentRuntime(
    {},
    { navHandle: "me_test", pathname: "/me_test", profileHeaderHandle: "me_test", profileBioText: "  Bio from profile DOM.  " }
  );
  await new Promise((r) => setTimeout(r, 0));
  ownProf.advance(5000);
  assert.equal(ownProf.storageState.relMeta.me.bio, "Bio from profile DOM.");
  assert.equal(ownProf.storageState.settings.aiAbout, "Bio from profile DOM.");

  const noBioEl = createContentRuntime(
    {},
    { navHandle: "me_test", pathname: "/me_test", profileHeaderHandle: "me_test" }
  );
  await new Promise((r) => setTimeout(r, 0));
  noBioEl.advance(5000);
  assert.equal(noBioEl.storageState.relMeta.me.bio, null);
  assert.equal(noBioEl.writes.length, 0);

  const otherProf = createContentRuntime(
    {},
    { navHandle: "me_test", pathname: "/eve", profileHeaderHandle: "eve", profileBioText: "Eve's bio." }
  );
  await new Promise((r) => setTimeout(r, 0));
  otherProf.advance(5000);
  assert.equal(otherProf.storageState.relMeta.me.bio, null);
  assert.equal(otherProf.writes.length, 0);

  // Address already /me_test but the header still shows @me_testing (X switching profiles): not your profile.
  const prefixProf = createContentRuntime(
    {},
    { navHandle: "me_test", pathname: "/me_test", profileHeaderHandle: "me_testing", profileBioText: "Someone else's bio." }
  );
  await new Promise((r) => setTimeout(r, 0));
  prefixProf.advance(5000);
  assert.equal(prefixProf.storageState.relMeta.me.bio, null);
  assert.equal(prefixProf.writes.length, 0);
});

test("shortcut limit: when SEL.profileLink stops matching, stored handle stays pinned to the old account after a switch", async () => {
  // No navHandle simulates a UI language or layout not matched by SEL.profileLink.
  const env = createContentRuntime({
    relMeta: { last: 0, scan: 0, me: { handle: "old_account", followers: 50, id: "11", t: 1 } },
  });
  await new Promise((r) => setTimeout(r, 0));

  env.emitRelations({ me: { handle: "new_account", id: "22", followers: 10 } });
  env.advance(5000);

  assert.deepEqual(env.storageState.relMeta.me, { handle: "old_account", followers: 50, id: "11", t: 1 });
  assert.equal(env.writes.length, 0);
});

test("fresh install accepts first me, then drops a later forged me with a different handle", async () => {
  const env = createContentRuntime();
  await new Promise((r) => setTimeout(r, 0));

  env.emitRelations({ me: { handle: "me_test", id: "99", followers: 100 } });
  env.advance(5000);
  assert.equal(env.storageState.relMeta.me.handle, "me_test");
  assert.equal(env.storageState.relMeta.me.id, "99");
  assert.equal(env.storageState.relMeta.me.followers, 100);
  const todayKey = Object.keys(env.storageState.days)[0];
  assert.equal(env.storageState.days[todayKey].followers, 100);

  const writesBefore = env.writes.length;
  env.emitRelations({ me: { handle: "evil", id: "1", followers: 5 } });
  env.advance(5000);
  assert.equal(env.storageState.relMeta.me.handle, "me_test");
  assert.equal(env.storageState.relMeta.me.id, "99");
  assert.equal(env.storageState.relMeta.me.followers, 100);
  assert.equal(env.storageState.days[todayKey].followers, 100);
  assert.equal(env.writes.length, writesBefore);
});

test("old-shape notification with object icon and notification_icon: heart_icon still counts, and old notification_icon wins", () => {
  const mkNotif = (extra) => ({
    __typename: "TimelineNotification",
    timestamp_ms: "1760000001000",
    template: {
      __typename: "TimelineNotificationAggregateUserActions",
      from_users: [
        { user_results: { result: { __typename: "User", rest_id: "102", core: { screen_name: "liker_bob" } } } },
      ],
      target_objects: [
        {
          tweet_results: {
            result: {
              __typename: "Tweet",
              rest_id: "501",
              core: { user_results: { result: { __typename: "User", rest_id: "99", core: { screen_name: "me_test" } } } },
            },
          },
        },
      ],
    },
    ...extra,
  });

  // Old payload where icon is an object alongside notification_icon: "heart_icon".
  const oldWithObjIcon = mkNotif({ icon: { id: "heart_icon" }, notification_icon: "heart_icon" });
  const likes = collectInbound(oldWithObjIcon, me);
  assert.equal(likes.length, 1);
  assert.equal(likes[0].key, "L:102:501");

  // Old notification_icon takes precedence over new icon string.
  const oldWins = mkNotif({ notification_icon: "person_icon", icon: "heart_icon" });
  assert.deepEqual(collectInbound(oldWins, me), []);

  // Object icon alone is not treated as the new string icon field.
  const objIconOnly = mkNotif({ icon: { id: "heart_icon" } });
  assert.deepEqual(collectInbound(objIconOnly, me), []);
});

test("collectRelations ignores users with only legacy booleans and never falls back to legacy booleans", () => {
  const legacyOnly = {
    __typename: "User",
    rest_id: "50",
    core: { screen_name: "legacy_only", name: "Legacy Only" },
    legacy: { following: true, followed_by: false },
  };
  assert.deepEqual(collectRelations(legacyOnly), []);

  // Even when relationship_perspectives exists, omitted flags stay unknown instead of reading deprecated legacy booleans.
  const partialPerspectives = {
    __typename: "User",
    rest_id: "51",
    core: { screen_name: "partial_user", name: "Partial" },
    relationship_perspectives: { following: true },
    legacy: { following: false, followed_by: false },
  };
  const [entry] = collectRelations(partialPerspectives);
  assert.equal(entry.following, true);
  assert.equal("followedBy" in entry, false);
});

test("old-field precedence: empty note_tweet falls back to legacy text, and legacy fields beat new fields when both exist", () => {
  const tweet = {
    __typename: "Tweet",
    rest_id: "801",
    core: { user_results: { result: { __typename: "User", rest_id: "99", core: { screen_name: "me_test" } } } },
    note_tweet: { note_tweet_results: { result: { text: "" } }, text: "" },
    legacy: {
      created_at: "Wed Oct 21 14:00:00 +0000 2026",
      full_text: "@old_target Old text &amp; more",
      display_text_range: [12, 31],
      reply_count: 4,
      favorite_count: 7,
      in_reply_to_status_id_str: "700",
      in_reply_to_screen_name: "old_target",
      in_reply_to_user_id_str: "200",
    },
    counts: { reply_count: 99, favorite_count: 88 },
    details: { created_at_ms: 1799999999999, full_text: "New text", display_text_range: [0, 8] },
    reply_to_results: { rest_id: "999" },
    reply_to_user_results: { rest_id: "300", result: { rest_id: "300", core: { screen_name: "new_target" } } },
  };

  const [post] = collectPosts(tweet, me);
  assert.equal(post.text, "Old text & more");
  assert.equal(post.replies, 4);
  assert.equal(post.likes, 7);
  assert.equal(post.at, Date.parse("Wed Oct 21 14:00:00 +0000 2026"));
  assert.equal(post.inReplyTo, "700");
  assert.equal(post.to, "old_target");

  const created = collectCreated("https://x.com/i/api/graphql/abc/CreateTweet", {
    data: { create_tweet: { tweet_results: { result: tweet } } },
  });
  assert.equal(created.text, "Old text & more");
  assert.equal(created.inReplyTo, "700");
  assert.equal(created.to, "old_target");
  assert.equal(created.at, Date.parse("Wed Oct 21 14:00:00 +0000 2026"));
});

test("empty or zero legacy stub fields fall back to new fields for posts, users, and inbound, while old-only payloads stay unchanged", () => {
  const validAt = "Wed Oct 21 14:00:00 +0000 2026";
  const stubTweet = {
    __typename: "Tweet",
    rest_id: "802",
    core: {
      user_results: {
        result: {
          __typename: "User",
          rest_id: "99",
          core: { screen_name: "me_test" },
          legacy: { followers_count: 0 },
          relationship_counts: { followers: 12 },
        },
      },
    },
    legacy: {
      full_text: "",
      display_text_range: [0, 0],
      reply_count: 0,
      favorite_count: 0,
      created_at: validAt,
      in_reply_to_status_id_str: "",
      in_reply_to_screen_name: "",
    },
    details: { full_text: "@bob hello", display_text_range: [5, 10] },
    counts: { reply_count: 5, favorite_count: 9 },
    reply_to_results: { rest_id: "701" },
    reply_to_user_results: { rest_id: "88", result: { rest_id: "88", core: { screen_name: "bob" } } },
  };

  const [post] = collectPosts(stubTweet, me);
  assert.equal(post.text, "hello");
  assert.equal(post.replies, 5);
  assert.equal(post.likes, 9);
  assert.equal(post.at, Date.parse(validAt));
  assert.equal(post.authorFollowers, 12);
  assert.equal(post.inReplyTo, "701");
  assert.equal(post.to, "bob");

  const created = collectCreated("https://x.com/i/api/graphql/abc/CreateTweet", {
    data: { create_tweet: { tweet_results: { result: stubTweet } } },
  });
  assert.equal(created.text, "hello");
  assert.equal(created.inReplyTo, "701");
  assert.equal(created.to, "bob");

  // Old-only payload (no new fields) stays unchanged, including zero counts and empty full_text in collectCreated.
  const oldOnly = {
    __typename: "Tweet",
    rest_id: "803",
    core: {
      user_results: {
        result: {
          __typename: "User",
          rest_id: "99",
          core: { screen_name: "me_test" },
          legacy: { followers_count: 0 },
        },
      },
    },
    legacy: {
      full_text: "",
      reply_count: 0,
      favorite_count: 0,
      created_at: validAt,
    },
  };
  const [oldPost] = collectPosts(oldOnly, me);
  assert.equal(oldPost.replies, 0);
  assert.equal(oldPost.likes, 0);
  assert.equal(oldPost.authorFollowers, 0);
  assert.equal("text" in oldPost, false);
  const oldCreated = collectCreated("https://x.com/i/api/graphql/abc/CreateTweet", {
    data: { create_tweet: { tweet_results: { result: oldOnly } } },
  });
  assert.equal(oldCreated.ok, true);
  assert.equal(oldCreated.text, "");

  // User with legacy.followers_count: 0 and relationship_counts.followers: 12 gives 12 across collectRelations and collectMe.
  const userWithZeroLegacy = {
    __typename: "User",
    rest_id: "55",
    core: { screen_name: "alice_zero" },
    relationship_perspectives: { following: true, followed_by: false },
    legacy: { followers_count: 0, friends_count: 0 },
    relationship_counts: { followers: 12, following: 7 },
  };
  const [relUser] = collectRelations(userWithZeroLegacy);
  assert.equal(relUser.followers, 12);
  assert.equal(relUser.followingCount, 7);

  const meZeroLegacy = {
    data: {
      viewer: {
        user_results: {
          result: {
            __typename: "User",
            rest_id: "99",
            core: { screen_name: "me_test" },
            legacy: { followers_count: 0 },
            relationship_counts: { followers: 12 },
          },
        },
      },
    },
  };
  assert.deepEqual(collectMe(meZeroLegacy), { handle: "me_test", id: "99", followers: 12 });

  // Non-zero legacy user counts still win when both exist.
  const userWithNonZeroLegacy = {
    __typename: "User",
    rest_id: "56",
    core: { screen_name: "alice_nonzero" },
    relationship_perspectives: { following: true, followed_by: true },
    legacy: { followers_count: 50, friends_count: 20 },
    relationship_counts: { followers: 12, following: 7 },
  };
  const [relNonZero] = collectRelations(userWithNonZeroLegacy);
  assert.equal(relNonZero.followers, 50);
  assert.equal(relNonZero.followingCount, 20);

  // Empty legacy quote/mention stubs fall back to modern quoted_tweet_results and mention_entities.
  const own = timeline.data.items[0];
  const incoming = timeline.data.items[2];
  const emptyLegacyQuote = {
    ...incoming,
    rest_id: "804",
    reply_to_user_results: null,
    quoted_status_result: { result: {} },
    quoted_tweet_results: { result: own },
  };
  const emptyLegacyMention = {
    ...incoming,
    rest_id: "805",
    reply_to_user_results: null,
    legacy: { entities: { user_mentions: [] }, display_text_range: [0, 0] },
    mention_entities: [{ id_str: "99", screen_name: "me_test", indices: [11, 19] }],
  };
  const inbound = collectInbound([emptyLegacyQuote, emptyLegacyMention], me);
  assert.deepEqual(Object.fromEntries(inbound.map((x) => [x.key, x.kind])), {
    "P:804": "quote",
    "P:805": "mention",
  });
});

test("preload reader parses each literal once across script growth steps", () => {
  let parseCalls = 0;
  const countingJSON = {
    stringify: JSON.stringify,
    parse(text, reviver) {
      parseCalls++;
      return JSON.parse(text, reviver);
    },
  };

  const payload1 = {
    data: {
      item: { __typename: "Tweet", rest_id: "2001", views: { count: "10" } },
    },
  };
  const payload2 = {
    data: {
      item: { __typename: "Tweet", rest_id: "2002", views: { count: "20" } },
    },
  };
  const lit1 = JSON.stringify(JSON.stringify(payload1));
  const lit2 = JSON.stringify(JSON.stringify(payload2));
  const part1 = `window.p={requestId:1,result:{kind:"json",value:${lit1}}};`;
  const part2 = `window.p2={requestId:2,result:{kind:"json",value:${lit2}}};`;
  const split = Math.floor(part2.length / 2);

  const script = { nodeName: "SCRIPT", textContent: part1 + part2.slice(0, split), hasAttribute: () => false };
  const rt = setupRuntimeContext({ scripts: [script], readyState: "loading", JSON: countingJSON });
  rt.fireReady();

  // Chunk 1: only literal 1 is complete (2 JSON.parse calls: outer string + inner JSON).
  assert.equal(rt.events.length, 1);
  assert.equal(rt.events[0].v[0].id, "2001");
  assert.equal(parseCalls, 2);

  // Chunk 2: literal 2 grows slightly but is still incomplete -> 0 new JSON.parse calls.
  script.textContent = part1 + part2.slice(0, split + 5);
  rt.mutate([{ type: "childList", target: script, addedNodes: [{ nodeName: "#text", parentNode: script }] }]);
  assert.equal(rt.events.length, 1);
  assert.equal(parseCalls, 2);

  // Chunk 3: literal 2 completes -> only literal 2 is parsed (+2 calls, total 4; literal 1 is never re-parsed).
  script.textContent = part1 + part2;
  rt.mutate([{ type: "characterData", target: { nodeName: "#text", parentNode: script } }]);
  assert.equal(rt.events.length, 2);
  assert.equal(rt.events[1].v[0].id, "2002");
  assert.equal(parseCalls, 4);

  // Chunk 4: trailing code appended -> 0 new JSON.parse calls, no duplicate emit.
  script.textContent = part1 + part2 + "\n// done";
  rt.mutate([{ type: "childList", target: script, addedNodes: [] }]);
  assert.equal(rt.events.length, 2);
  assert.equal(parseCalls, 4);
});

test("preload observer ignores non-SCRIPT mutations without calling querySelectorAll", () => {
  const rt = setupRuntimeContext({ scripts: [], readyState: "loading" });
  rt.fireReady();

  let qsaCalls = 0;
  const div = {
    nodeName: "DIV",
    parentNode: { nodeName: "BODY" },
    querySelectorAll() {
      qsaCalls++;
      return [];
    },
  };
  const addedDiv = {
    nodeName: "DIV",
    parentNode: div,
    querySelectorAll() {
      qsaCalls++;
      return [];
    },
  };
  const textInDiv = { nodeName: "#text", parentNode: div };

  rt.mutate([
    { type: "childList", target: div, addedNodes: [addedDiv, textInDiv] },
    { type: "characterData", target: textInDiv },
  ]);

  assert.equal(qsaCalls, 0);
  assert.equal(rt.events.length, 0);
});

test("collectInbound falls back to author when core.user_results.result is empty (reply, quote, like)", () => {
  // Reproduced reply case: empty old core.user_results.result falls back to new author.
  const replyTweet = {
    __typename: "Tweet",
    rest_id: "900",
    core: { user_results: { result: {} } },
    author: { rest_id: "5", core: { screen_name: "bob" } },
    legacy: { in_reply_to_screen_name: "me_test" },
  };
  const replies = collectInbound([replyTweet], me);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].kind, "reply");
  assert.equal(replies[0].key, "P:900");
  assert.equal(replies[0].from.handle, "bob");
  assert.equal(replies[0].from.id, "5");

  // Non-empty old core.user_results.result still wins over new author.
  const oldWinsReply = {
    ...replyTweet,
    rest_id: "901",
    core: { user_results: { result: { rest_id: "6", core: { screen_name: "alice" } } } },
  };
  const [oldWins] = collectInbound([oldWinsReply], me);
  assert.equal(oldWins.from.handle, "alice");
  assert.equal(oldWins.from.id, "6");

  // Quote branch: empty quoted core.user_results.result falls back to quoted.author.
  const quoteTweet = {
    __typename: "Tweet",
    rest_id: "902",
    core: { user_results: { result: {} } },
    author: { rest_id: "5", core: { screen_name: "bob" } },
    quoted_tweet_results: {
      result: {
        __typename: "Tweet",
        rest_id: "1001",
        core: { user_results: { result: {} } },
        author: { rest_id: "99", core: { screen_name: "me_test" } },
      },
    },
  };
  const quotes = collectInbound([quoteTweet], me);
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].kind, "quote");
  assert.equal(quotes[0].key, "P:902");
  assert.equal(quotes[0].from.handle, "bob");

  // Like branch: empty core.user_results.result falls back to tweet.author for ownership check.
  const mkLike = (targetTweet) => ({
    __typename: "TimelineNotification",
    icon: "heart_icon",
    timestamp_ms: "1760000001000",
    template: {
      __typename: "TimelineNotificationAggregateUserActions",
      from_users: [{ id_results: { result: { __typename: "User", rest_id: "102", core: { screen_name: "liker_bob" } } } }],
      target_objects: [{ id_results: { result: targetTweet } }],
    },
  });

  const likeOwn = mkLike({
    __typename: "Tweet",
    rest_id: "903",
    core: { user_results: { result: {} } },
    author: { rest_id: "99", core: { screen_name: "me_test" } },
  });
  const likesOwn = collectInbound([likeOwn], me);
  assert.equal(likesOwn.length, 1);
  assert.equal(likesOwn[0].kind, "like");
  assert.equal(likesOwn[0].key, "L:102:903");

  const likeOther = mkLike({
    __typename: "Tweet",
    rest_id: "904",
    core: { user_results: { result: {} } },
    author: { rest_id: "88", core: { screen_name: "someone_else" } },
  });
  assert.deepEqual(collectInbound([likeOther], me), []);

  // Non-empty old author in like branch still wins over new author.
  const likeOldWinsOther = mkLike({
    __typename: "Tweet",
    rest_id: "905",
    core: { user_results: { result: { rest_id: "88", core: { screen_name: "someone_else" } } } },
    author: { rest_id: "99", core: { screen_name: "me_test" } },
  });
  assert.deepEqual(collectInbound([likeOldWinsOther], me), []);
});

test("collectMe never pairs handle and id from different User nodes or a stale me.id after account switch", () => {
  const mixed = {
    b: { __typename: "User", rest_id: "11", core: { screen_name: "old_me" }, relationship_counts: { followers: 500 } },
    a: { __typename: "User", core: { screen_name: "new_me" } },
  };
  const res = collectMe(mixed, { handle: "new_me", id: "11" });
  assert.deepEqual(res, { handle: "new_me" });

  // Reverse key order produces the same result without leaking old_me's id or followers.
  const reversed = { a: mixed.a, b: mixed.b };
  assert.deepEqual(collectMe(reversed, { handle: "new_me", id: "11" }), { handle: "new_me" });

  // Viewer without rest_id still takes id from a node with the same handle, never from another handle.
  const viewerPayload = {
    data: {
      viewer: { user_results: { result: { __typename: "User", core: { screen_name: "new_me" } } } },
      oldNode: { __typename: "User", rest_id: "11", core: { screen_name: "old_me" } },
      newNode: { __typename: "User", rest_id: "22", core: { screen_name: "new_me" }, relationship_counts: { followers: 7 } },
    },
  };
  assert.deepEqual(collectMe(viewerPayload, { handle: "old_me", id: "11" }), {
    handle: "new_me",
    id: "22",
    followers: 7,
  });

  // Runtime: nav reads new_me before stale xh-ready({ old_me, 11 }), and viewer switch clears stale id.
  const rt = setupRuntimeContext({
    readyState: "complete",
    querySelector: (sel) =>
      sel.includes("AppTabBar_Profile_Link") ? { getAttribute: () => "/new_me" } : null,
  });
  const encoded = JSON.stringify(JSON.stringify({ data: mixed }));
  const preReady = { nodeName: "SCRIPT", textContent: `window.p0={requestId:0,value:${encoded}};`, hasAttribute: () => false };
  rt.mutate([{ target: {}, addedNodes: [preReady] }]);
  rt.fireReady({ handle: "old_me", id: "11" });
  const postReady = { nodeName: "SCRIPT", textContent: `window.p1={requestId:1,value:${encoded}};`, hasAttribute: () => false };
  rt.mutate([{ target: {}, addedNodes: [postReady] }]);
  assert.equal(rt.events.length, 2);
  assert.deepEqual(rt.events[0].me, { handle: "new_me" });
  assert.deepEqual(rt.events[1].me, { handle: "new_me" });

  // Runtime: viewer switch to new_me without rest_id clears a prior currentMe.id from old_me.
  const rt2 = setupRuntimeContext({ readyState: "complete" });
  rt2.fireReady({ handle: "old_me", id: "11" });
  const switchPayload = {
    data: {
      viewer: { user_results: { result: { __typename: "User", core: { screen_name: "new_me" } } } },
      oldNode: mixed.b,
    },
  };
  const s = {
    nodeName: "SCRIPT",
    textContent: `window.p={requestId:1,value:${JSON.stringify(JSON.stringify(switchPayload))}};window.p2={requestId:2,value:${encoded}};`,
    hasAttribute: () => false,
  };
  rt2.mutate([{ target: {}, addedNodes: [s] }]);
  assert.equal(rt2.events.length, 2);
  assert.deepEqual(rt2.events[0].me, { handle: "new_me" });
  assert.deepEqual(rt2.events[1].me, { handle: "new_me" });
});

test("collectMe reads signed-in user bio from legacy.description or profile_bio.description and never another user's", () => {
  // Viewer with legacy.description (including empty string as a valid empty bio).
  const viewerLegacy = {
    data: {
      viewer_v2: {
        user_results: {
          result: {
            __typename: "User",
            rest_id: "99",
            core: { screen_name: "me_test" },
            legacy: { description: "Building small solar tools." },
          },
        },
      },
      other: {
        __typename: "User",
        rest_id: "5",
        core: { screen_name: "alice" },
        legacy: { description: "Alice's bio must never be taken." },
      },
    },
  };
  assert.deepEqual(collectMe(viewerLegacy), {
    handle: "me_test",
    id: "99",
    bio: "Building small solar tools.",
  });

  const viewerEmptyBio = {
    data: {
      viewer: {
        user_results: {
          result: {
            __typename: "User",
            rest_id: "99",
            core: { screen_name: "me_test" },
            legacy: { description: "" },
          },
        },
      },
    },
  };
  assert.deepEqual(collectMe(viewerEmptyBio), { handle: "me_test", id: "99", bio: "" });

  // User node with profile_bio.description (sameHandle, sameViewerId, sameIdOnly).
  const byHandle = {
    users: [
      { __typename: "User", rest_id: "5", core: { screen_name: "alice" }, profile_bio: { description: "Not me" } },
      { __typename: "User", rest_id: "99", core: { screen_name: "me_test" }, profile_bio: { description: "Modern bio." } },
    ],
  };
  assert.deepEqual(collectMe(byHandle, { handle: "me_test" }), { handle: "me_test", id: "99", bio: "Modern bio." });

  const byViewerId = {
    data: {
      viewer: { user_results: { result: { __typename: "User", rest_id: "99" } } },
      node: { __typename: "User", rest_id: "99", profile_bio: { description: "Via viewer id." } },
      other: { __typename: "User", rest_id: "5", profile_bio: { description: "Other user." } },
    },
  };
  assert.deepEqual(collectMe(byViewerId), { id: "99", bio: "Via viewer id." });

  const byIdOnly = {
    users: [
      { __typename: "User", rest_id: "5", core: { screen_name: "alice" }, legacy: { description: "Other user." } },
      { __typename: "User", rest_id: "99", core: { screen_name: "me_test" }, profile_bio: { description: "Via id only." } },
    ],
  };
  assert.deepEqual(collectMe(byIdOnly, { id: "99" }), { handle: "me_test", id: "99", bio: "Via id only." });

  // Another user's description is never taken when signed-in user has no bio.
  const onlyOtherBio = {
    data: {
      viewer: { user_results: { result: { __typename: "User", rest_id: "99", core: { screen_name: "me_test" } } } },
      otherLegacy: { __typename: "User", rest_id: "5", core: { screen_name: "alice" }, legacy: { description: "Alice bio" } },
      otherModern: { __typename: "User", rest_id: "6", core: { screen_name: "bob" }, profile_bio: { description: "Bob bio" } },
    },
  };
  assert.deepEqual(collectMe(onlyOtherBio), { handle: "me_test", id: "99" });
});

test("collectMe puts back the links X shortened to t.co in the bio", () => {
  const json = {
    data: {
      viewer_v2: {
        user_results: {
          result: {
            __typename: "User",
            rest_id: "99",
            core: { screen_name: "me_test" },
            legacy: {
              description: "Tools at https://t.co/abc and https://t.co/abc",
              entities: { description: { urls: [{ url: "https://t.co/abc", expanded_url: "https://solar.example/tools" }] } },
            },
          },
        },
      },
    },
  };
  assert.equal(collectMe(json).bio, "Tools at https://solar.example/tools and https://solar.example/tools");
});
