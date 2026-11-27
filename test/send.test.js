const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

class El {
  constructor(tag, doc, attrs = {}) {
    this.nodeType = 1;
    this.tag = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.attrs = { ...attrs };
    this.children = [];
    this.parentElement = null;
    this.hidden = false;
    this.disabled = Object.hasOwn(attrs, "disabled");
    this.value = "";
    this.innerText = "";
    this.textContent = "";
    this.className = "";
    this.style = { setProperty() {} };
    this.dataset = {};
    this._listeners = new Map();
    const cls = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)),
      remove: (...c) => c.forEach((x) => cls.delete(x)),
      toggle: (x, f) => (f === undefined ? (cls.has(x) ? cls.delete(x) : cls.add(x)) : f ? cls.add(x) : cls.delete(x)),
      contains: (x) => cls.has(x),
    };
  }
  getAttribute(k) {
    return Object.hasOwn(this.attrs, k) ? String(this.attrs[k]) : null;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  hasAttribute(k) {
    return Object.hasOwn(this.attrs, k);
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  toggleAttribute(k, force) {
    if (force) this.attrs[k] = "";
    else delete this.attrs[k];
  }
  append(...nodes) {
    for (const n of nodes) {
      if (!n || typeof n !== "object") continue;
      if (n.parentElement) n.remove();
      n.parentElement = this;
      this.children.push(n);
    }
    return this;
  }
  appendChild(n) {
    this.append(n);
    return n;
  }
  replaceChildren(...nodes) {
    for (const c of this.children) c.parentElement = null;
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }
  get isConnected() {
    for (let p = this; p; p = p.parentElement) if (p.tag === "#document") return true;
    return false;
  }
  contains(node) {
    for (let p = node; p; p = p.parentElement) if (p === this) return true;
    return false;
  }
  compareDocumentPosition(other) {
    if (this === other) return 0;
    if (this.contains(other)) return 4 | 16;
    if (other.contains(this)) return 2 | 8;
    const order = [];
    const walk = (n) => {
      order.push(n);
      for (const c of n.children) walk(c);
    };
    walk(this.ownerDocument || this);
    const i = order.indexOf(this);
    const j = order.indexOf(other);
    if (i === -1 || j === -1) return 1;
    return i < j ? 4 : 2;
  }
  getClientRects() {
    for (let p = this; p; p = p.parentElement) if (p.hidden || p._invisible) return [];
    return [{}];
  }
  getBoundingClientRect() {
    return { left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20 };
  }
  _matchesPart(part) {
    part = part.trim();
    if (!part) return false;
    if (part === 'textarea[aria-multiline="true"][aria-autocomplete="list"]') {
      return this.tag === "textarea" && this.getAttribute("aria-multiline") === "true" && this.getAttribute("aria-autocomplete") === "list";
    }
    if (part === 'form textarea[aria-multiline="true"][aria-autocomplete="list"]') {
      return this._matchesPart('textarea[aria-multiline="true"][aria-autocomplete="list"]') && !!this.closest("form");
    }
    if (part === 'button[data-slot="xds-button"]') {
      return this.tag === "button" && this.getAttribute("data-slot") === "xds-button";
    }
    if (part === '[data-testid^="tweetTextarea_"][contenteditable="true"]') {
      return (this.getAttribute("data-testid") || "").startsWith("tweetTextarea_") && this.getAttribute("contenteditable") === "true";
    }
    if (part === '[data-testid^="tweetTextarea_"]') {
      return (this.getAttribute("data-testid") || "").startsWith("tweetTextarea_");
    }
    if (part === '[data-testid="tweetButton"]') return this.getAttribute("data-testid") === "tweetButton";
    if (part === '[data-testid="tweetButtonInline"]') return this.getAttribute("data-testid") === "tweetButtonInline";
    if (part === '[data-testid="like"]') return this.getAttribute("data-testid") === "like";
    if (part === '[data-testid="unlike"]') return this.getAttribute("data-testid") === "unlike";
    if (part === '[data-testid="reply"]') return this.getAttribute("data-testid") === "reply";
    if (part === 'a[href^="/compose/post?in_reply_to="]') {
      return this.tag === "a" && (this.getAttribute("href") || "").startsWith("/compose/post?in_reply_to=");
    }
    if (part === '[role="dialog"]') return this.getAttribute("role") === "dialog";
    if (part === '[role="menu"]') return this.getAttribute("role") === "menu";
    if (part === '[role="textbox"]') return this.getAttribute("role") === "textbox";
    if (part === '[contenteditable="true"]') return this.getAttribute("contenteditable") === "true";
    if (part === "[data-xh-tint]" || part === "[data-xh-key]") return this.hasAttribute(part.slice(1, -1));
    if (part === "input" || part === "textarea" || part === "form" || part === "nav" || part === "button" || part === "a") {
      return this.tag === part;
    }
    return false;
  }
  matches(sel) {
    return sel.split(",").some((p) => this._matchesPart(p));
  }
  closest(sel) {
    for (let p = this; p; p = p.parentElement) {
      if (p.nodeType === 1 && p.matches(sel)) return p;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.nodeType === 1 && c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  dispatch(type, ev = {}) {
    const event = { target: this, isTrusted: true, preventDefault() {}, stopPropagation() {}, ...ev };
    for (const fn of [...(this._listeners.get(type) || [])]) fn(event);
    return event;
  }
}

function createContentEnv(pathname = "/home") {
  const doc = new El("#document", null);
  doc.nodeType = 9;
  doc.ownerDocument = doc;
  const body = new El("body", doc);
  doc.body = body;
  doc.documentElement = new El("html", doc);
  doc.documentElement.append(body);
  doc.append(doc.documentElement);
  doc.activeElement = body;
  doc.visibilityState = "hidden";
  doc.hasFocus = () => false;
  doc.createElement = (tag) => new El(tag, doc);
  doc.createTextNode = (s) => ({ nodeType: 3, textContent: String(s) });

  const timers = [];
  let nextTimerId = 1;
  let now = 1_700_000_000_000;
  const fakeSetTimeout = (fn, ms = 0) => {
    const t = { id: nextTimerId++, fn, at: now + ms, cleared: false };
    timers.push(t);
    return t.id;
  };
  const fakeClearTimeout = (id) => {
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

  const winListeners = new Map();
  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
  };

  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }

  let state = {
    days: {},
    people: {},
    sent: [],
    rel: {},
    relMeta: { last: 0, scan: 0, me: { handle: "me_test", followers: 100, id: "99", t: now } },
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
      review: false,
      aiEnabled: false,
      aiConfigured: false,
      lang: "en",
    },
  };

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
    getComputedStyle: (el) => ({
      backgroundColor: "rgb(255, 255, 255)",
      display: el?._display || "block",
      visibility: el?._visibility || "visible",
    }),
    navigator: { language: "en-US" },
    location: { pathname, origin: "https://x.com", href: "https://x.com" + pathname },
    document: doc,
    window: win,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    chrome: {
      runtime: {
        onMessage: { addListener() {} },
        sendMessage: async () => ({}),
      },
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {},
        },
        onChanged: { addListener() {} },
      },
    },
  });
  ctx.globalThis = ctx;

  for (const f of ["src/locales/en.js", "src/locales/zh.js", "src/lib/i18n.js", "src/lib/similarity.js", "src/lib/store.js", "src/lib/posts.js", "src/lib/ai-composer.js"]) {
    vm.runInContext(fs.readFileSync(f, "utf8"), ctx);
  }
  // Override store methods with deterministic in-memory state so update() is synchronous and observable.
  ctx.XH.store.get = async () => state;
  ctx.XH.store.onChange = () => {};
  ctx.XH.store.update = async (_parts, fn) => {
    fn(state);
  };
  ctx.XH.createAiComposer = () => ({ refresh() {} });
  vm.runInContext(fs.readFileSync("src/content.js", "utf8"), ctx);

  return {
    doc,
    body,
    win,
    ctx,
    state,
    advance,
    h: (tag, attrs = {}, ...children) => {
      const el = new El(tag, doc, attrs);
      el.append(...children);
      return el;
    },
    emitRelations: (payload) => {
      win.dispatchEvent(new ctx.CustomEvent("xh-relations", { detail: JSON.stringify({ u: [], v: [], f: [], l: [], n: [], at: now, ...payload }) }));
    },
  };
}

test("modernSendButton picks only Reply from a form with Cancel, textarea, emoji, schedule (aria-haspopup), and nav/menu/nested dialog", () => {
  const env = createContentEnv("/home");
  const { h, body, ctx } = env;

  const cancelBtn = h("button", { "data-slot": "xds-button" });
  const ta = h("textarea", { "aria-multiline": "true", "aria-autocomplete": "list" });
  const emojiBtn = h("button", { "data-slot": "xds-button" });
  const navBtn = h("button", { "data-slot": "xds-button" });
  const menuBtn = h("button", { "data-slot": "xds-button" });
  const nestedDialogBtn = h("button", { "data-slot": "xds-button" });
  const replyBtn = h("button", { "data-slot": "xds-button" });
  const scheduleBtn = h("button", { "data-slot": "xds-button", "aria-haspopup": "menu" });

  const form = h(
    "form",
    {},
    cancelBtn,
    ta,
    emojiBtn,
    h("nav", {}, navBtn),
    h("div", { role: "menu" }, menuBtn),
    h("div", { role: "dialog" }, nestedDialogBtn),
    scheduleBtn,
    replyBtn
  );
  const composerDialog = h("div", { role: "dialog" }, form);
  body.append(composerDialog);

  assert.equal(ctx.XH.modernSendButton(form), replyBtn);
  assert.equal(ctx.XH.modernSendButton(form, ta), replyBtn);

  // Even when schedule (aria-haspopup) sits AFTER Reply in DOM order, Reply is still chosen.
  form.append(scheduleBtn);
  assert.equal(ctx.XH.modernSendButton(form), replyBtn);

  // If the last candidate is disabled or hidden, return null (do not fall back to emoji).
  replyBtn.disabled = true;
  assert.equal(ctx.XH.modernSendButton(form), null);
  replyBtn.disabled = false;
  replyBtn.setAttribute("aria-disabled", "true");
  assert.equal(ctx.XH.modernSendButton(form), null);
  replyBtn.removeAttribute("aria-disabled");
  replyBtn.hidden = true;
  assert.equal(ctx.XH.modernSendButton(form), null);
  replyBtn.hidden = false;

  // A form without a modern textarea returns null.
  const searchForm = h("form", {}, h("input", {}), h("button", { "data-slot": "xds-button" }));
  body.append(searchForm);
  assert.equal(ctx.XH.modernSendButton(searchForm), null);
});

test("modernSendButton: send disabled + emoji enabled returns null and clicking emoji opens no pending send", () => {
  const env = createContentEnv("/home");
  const { doc, body, ctx, state, advance, h, emitRelations } = env;

  const ta = h("textarea", { "aria-multiline": "true", "aria-autocomplete": "list" });
  const emojiBtn = h("button", { "data-slot": "xds-button" });
  const replyBtn = h("button", { "data-slot": "xds-button", disabled: "" });
  const form = h("form", {}, ta, emojiBtn, replyBtn);
  body.append(h("div", { role: "dialog" }, form));

  ta.value = "Draft while send is disabled";

  // Disabled send button must not fall back to the earlier enabled emoji button.
  assert.equal(ctx.XH.modernSendButton(form), null);
  assert.equal(ctx.XH.modernSendButton(form, ta), null);

  // Clicking emoji while send is disabled opens no pending send: a CreateTweet confirmation is ignored.
  doc.dispatch("click", { target: emojiBtn, isTrusted: true });
  emitRelations({ c: [{ seen: true }, { ok: true, id: "951", kind: "reply", text: ta.value, to: "alice" }] });
  assert.equal(state.sent.length, 0);

  // Clicking emoji also did not consume the 1.5 s duplicate window: enabling and clicking Reply right away records.
  advance(200);
  replyBtn.disabled = false;
  replyBtn.removeAttribute("disabled");
  assert.equal(ctx.XH.modernSendButton(form), replyBtn);
  doc.dispatch("click", { target: replyBtn, isTrusted: true });
  emitRelations({ c: [{ seen: true }, { ok: true, id: "952", kind: "reply", text: ta.value, to: "alice" }] });
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].text, "Draft while send is disabled");
});

test("modern composer: clicking emoji/Cancel/schedule with text never records; Reply records only on CreateTweet (no 3s fallback)", () => {
  const env = createContentEnv("/home");
  const { doc, body, state, advance, h, emitRelations } = env;

  const cancelBtn = h("button", { "data-slot": "xds-button" });
  const ta = h("textarea", { "aria-multiline": "true", "aria-autocomplete": "list" });
  const emojiBtn = h("button", { "data-slot": "xds-button" });
  const scheduleBtn = h("button", { "data-slot": "xds-button", "aria-haspopup": "menu" });
  const replyLabel = h("span", {});
  const replyBtn = h("button", { "data-slot": "xds-button" }, replyLabel);
  const form = h("form", {}, cancelBtn, ta, emojiBtn, scheduleBtn, replyBtn);
  body.append(h("div", { role: "dialog" }, form));

  ta.value = "Draft with text";

  // Clicking emoji, Cancel or schedule must never enter onSend or record anything even after 5 s.
  for (const btn of [emojiBtn, cancelBtn, scheduleBtn]) {
    doc.dispatch("click", { target: btn, isTrusted: true });
    advance(5000);
    assert.equal(state.sent.length, 0);
  }
  // Even a stray CreateTweet confirmation after clicking emoji must be ignored because emoji did not arm pendingSend.
  emitRelations({ c: [{ ok: true, id: "901", kind: "reply", text: "Draft with text", to: "alice" }] });
  assert.equal(state.sent.length, 0);

  // Clicking inside Reply (child <span>) arms pendingSend, but with NO CreateTweet it must NEVER fire a 3 s fallback.
  doc.dispatch("click", { target: replyLabel, isTrusted: true });
  advance(5000);
  assert.equal(state.sent.length, 0);

  // When X's CreateTweet confirmation arrives for that send, it records once.
  emitRelations({ c: [{ seen: true }] });
  emitRelations({ c: [{ ok: true, id: "902", kind: "reply", text: "Draft with text", to: "alice" }] });
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].text, "Draft with text");
  assert.equal(state.sent[0].to, "alice");

  // Ctrl+Enter in the modern textarea uses the same helper and waits for CreateTweet without fallback.
  ta.value = "Sent via shortcut";
  doc.dispatch("keydown", { target: ta, isTrusted: true, ctrlKey: true, key: "Enter" });
  advance(5000);
  assert.equal(state.sent.length, 1);
  emitRelations({ c: [{ seen: true }, { ok: true, id: "903", kind: "post", text: "Sent via shortcut", to: null }] });
  assert.equal(state.sent.length, 2);
  assert.equal(state.sent[1].text, "Sent via shortcut");
});

test("Draft.js composer keeps its 3 s fallback unchanged when no CreateTweet is seen", () => {
  const env = createContentEnv("/home");
  const { doc, body, state, advance, h } = env;

  const box = h("div", { "data-testid": "tweetTextarea_0", contenteditable: "true" });
  box.innerText = "Legacy fallback text";
  const sendBtn = h("button", { "data-testid": "tweetButton" });
  body.append(h("div", { role: "dialog" }, box, sendBtn));

  doc.dispatch("click", { target: sendBtn, isTrusted: true });
  advance(2900);
  assert.equal(state.sent.length, 0);
  advance(200);
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].text, "Legacy fallback text");
  assert.equal(state.sent[0].kind, "post");
});

test("status page onSend counts a send as a reply to the page author only for tweetButtonInline or a form holding the modern reply textarea", () => {
  const env = createContentEnv("/alice/status/111");
  const { doc, body, state, advance, h, emitRelations } = env;

  // 1) Non-reply <form> wrapping a legacy tweetButton (no tweetButtonInline, no modern textarea) must count as a post, not a reply to @alice.
  const legacyBox = h("div", { "data-testid": "tweetTextarea_0", contenteditable: "true" });
  legacyBox.innerText = "Not an inline reply";
  const legacyBtn = h("button", { "data-testid": "tweetButton" });
  const unrelatedForm = h("form", {}, legacyBox, legacyBtn);
  body.append(unrelatedForm);

  doc.dispatch("click", { target: legacyBtn, isTrusted: true });
  advance(3100);
  assert.equal(state.sent.length, 1);
  assert.equal(state.sent[0].kind, "post");
  assert.equal(state.sent[0].to, null);
  unrelatedForm.remove();

  // 2) Modern <form> holding the modern reply textarea counts as a reply to @alice (observed via unknown-shape CreateTweet).
  const ta = h("textarea", { "aria-multiline": "true", "aria-autocomplete": "list" });
  ta.value = "Modern inline reply";
  const modernBtn = h("button", { "data-slot": "xds-button" });
  const modernForm = h("form", {}, ta, modernBtn);
  body.append(modernForm);

  doc.dispatch("click", { target: modernBtn, isTrusted: true });
  emitRelations({ c: [{ seen: true }, { shape: "unknown" }] });
  assert.equal(state.sent.length, 2);
  assert.equal(state.sent[1].kind, "reply");
  assert.equal(state.sent[1].to, "alice");
  modernForm.remove();

  // 3) Legacy tweetButtonInline still counts as a reply to @alice.
  const inlineBox = h("div", { "data-testid": "tweetTextarea_0", contenteditable: "true" });
  inlineBox.innerText = "Legacy inline reply";
  const inlineBtn = h("button", { "data-testid": "tweetButtonInline" });
  body.append(h("div", {}, inlineBox, inlineBtn));

  doc.dispatch("click", { target: inlineBtn, isTrusted: true });
  advance(3100);
  assert.equal(state.sent.length, 3);
  assert.equal(state.sent[2].kind, "reply");
  assert.equal(state.sent[2].to, "alice");
});
