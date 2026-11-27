const test = require("node:test");
const assert = require("node:assert/strict");
const posts = require("../src/lib/posts.js");

// Minimal DOM supporting the subset of CSS selectors src/lib/posts.js uses.
class El {
  constructor(tag, doc, attrs = {}, children = []) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.attrs = { ...attrs };
    this.id = attrs.id || "";
    this.children = [];
    this.parentElement = null;
    for (const c of children) this.append(c);
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n.parentElement) n.parentElement.children = n.parentElement.children.filter((x) => x !== n);
      n.parentElement = this;
      this.children.push(n);
    }
    return this;
  }
  getAttribute(k) {
    return Object.hasOwn(this.attrs, k) ? String(this.attrs[k]) : null;
  }
  contains(node) {
    for (let p = node; p; p = p.parentElement) if (p === this) return true;
    return false;
  }
  _matchesSimple(part) {
    part = part.trim();
    if (!part) return false;
    if (part === 'article[data-testid="tweet"]') return this.tagName === "ARTICLE" && this.getAttribute("data-testid") === "tweet";
    if (part === 'a[href*="/status/"] time') return this.tagName === "TIME" && !!this.closest('a[href*="/status/"]');
    if (part === 'a[href*="/status/"]') return this.tagName === "A" && (this.getAttribute("href") || "").includes("/status/");
    if (part === ".x-middot-group") return (this.getAttribute("class") || "").split(/\s+/).includes("x-middot-group");
    if (part === "a[data-status][aria-current]") return this.tagName === "A" && this.getAttribute("data-status") !== null && this.getAttribute("aria-current") !== null;
    if (part === '[role="link"]:not(a)') return this.tagName !== "A" && this.getAttribute("role") === "link";
    if (part === "[data-testid]") return this.getAttribute("data-testid") !== null;
    if (part === "[role]") return this.getAttribute("role") !== null;
    const attrEq = part.match(/^\[([a-z-]+)="([^"]+)"\]$/);
    if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
    if (/^[a-z]+$/.test(part)) return this.tagName === part.toUpperCase();
    throw new Error("unsupported selector in minimal DOM: " + part);
  }
  matches(sel) {
    return sel.split(",").some((p) => this._matchesSimple(p));
  }
  closest(sel) {
    for (let p = this; p; p = p.parentElement) if (p.nodeType === 1 && p.matches(sel)) return p;
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

function makeDoc() {
  const doc = new El("#document", null);
  doc.nodeType = 9;
  doc.ownerDocument = doc;
  const h = (tag, attrs, ...children) => {
    if (attrs instanceof El || Array.isArray(attrs)) {
      children = [attrs, ...children];
      attrs = {};
    }
    return new El(tag, doc, attrs || {}, children.flat());
  };
  return { doc, h };
}

test("snowflakeTime decodes 16-20 digit X status IDs and rejects short or malformed IDs", () => {
  const X_EPOCH = 1288834974657n;
  const ms = 1795650000123;
  const id = String(((BigInt(ms) - X_EPOCH) << 22n) | 42n);
  assert.equal(id.length, 19);
  assert.equal(posts.snowflakeTime(id), ms);

  // Known minimum 16-digit snowflake boundary.
  const id16 = "1000000000000000";
  assert.equal(posts.snowflakeTime(id16), Number((BigInt(id16) >> 22n) + X_EPOCH));

  // Short legacy test IDs and invalid values must return NaN.
  for (const bad of ["111", "123456789012345", "123456789012345678901", "abc123456789012345", "", null, undefined, 1234567890123456]) {
    assert.ok(Number.isNaN(posts.snowflakeTime(bad)), `expected NaN for ${String(bad)}`);
  }
});

test("legacy layout path stays exact: only article[data-testid=tweet] counts", () => {
  const { doc, h } = makeDoc();
  const t = (handle, id) => h("a", { href: `/${handle}/status/${id}` }, h("time", { datetime: "2026-11-26T00:00:00Z" }));
  const btn = h("button", { id: "b1" });
  const p1 = h("article", { "data-testid": "tweet", id: "p1" }, t("alice", "1"), btn);
  const p2 = h("article", { "data-testid": "tweet", id: "p2" }, t("bob", "2"));
  const bare = h("article", { id: "bare" }, h("div", { class: "x-middot-group" }, h("a", { href: "/carol/status/3" })));
  doc.append(h("body", h("main", p1, p2, bare)));

  assert.deepEqual(posts.find(doc).map((p) => p.id), ["p1", "p2"]);
  assert.equal(posts.of(btn), p1);
  assert.equal(posts.of(bare), null);
  assert.equal(posts.ownLink(p1).getAttribute("href"), "/alice/status/1");
  assert.equal(posts.ownTime(p1).tagName, "TIME");
});

test("modern timeline posts without <time> are found while analytics, media, body links, notifications and quote boxes are excluded", () => {
  const { doc, h } = makeDoc();
  const outerLink = h("a", { href: "/alice/status/1900000000000000001" });
  const quotedLink = h("a", { href: "/quoted/status/1900000000000000002" });
  const quoteBox = h("div", { role: "link", id: "q1" }, h("div", { class: "x-middot-group" }, quotedLink));
  const bodyLink = h("a", { href: "/someone/status/1900000000000000009" });
  const p1 = h(
    "article",
    { id: "p1" },
    h("div", { class: "x-middot-group" }, h("a", { href: "/alice" }), outerLink),
    h("div", { lang: "en" }, bodyLink),
    quoteBox,
    h("a", { href: "/alice/status/1900000000000000001/analytics" }),
    h("a", { href: "/alice/status/1900000000000000001/photo/1" }),
    h("a", { href: "/alice/status/1900000000000000001/video/1" }),
    h("a", { href: "/alice/status/1900000000000000001/quotes" }),
    h("a", { href: "/alice/status/1900000000000000001/retweets" }),
    h("a", { href: "/alice/status/1900000000000000001/likes" })
  );
  const w1 = h("div", { role: "link", id: "w1", tabindex: "0" }, p1);

  // Article with ONLY a quoted post box and no outer permalink must not be treated as a post.
  const noPermalink = h(
    "article",
    { id: "no-permalink" },
    h("div", { role: "link" }, h("div", { class: "x-middot-group" }, h("a", { href: "/other/status/1900000000000000003" })))
  );

  // Notification cell containing a status link must be excluded.
  const notif = h(
    "article",
    { "data-testid": "notification", id: "notif" },
    h("div", { class: "x-middot-group" }, h("a", { href: "/me_test/status/1900000000000000004" }))
  );

  // Article with only a body link (outside .x-middot-group) and no header permalink must be excluded.
  const bodyOnly = h("article", { id: "body-only" }, h("div", { lang: "en" }, h("a", { href: "/dan/status/1900000000000000005" })));

  doc.append(h("body", h("main", w1, noPermalink, notif, bodyOnly)));

  assert.deepEqual(posts.find(doc).map((p) => p.id), ["p1"]);
  assert.equal(posts.ownLink(p1), outerLink);
  assert.equal(posts.ownTime(p1), null);
  assert.equal(posts.ownLink(noPermalink), null);
  // Focused div[role=link] wrapping exactly one post resolves to that post (j/k shortcuts).
  assert.equal(posts.of(w1), p1);
  assert.equal(posts.of(outerLink), p1);
});

test("status page finds both focal post with <time> and wrapped modern reply without treating reply as a quote", () => {
  const { doc, h } = makeDoc();
  const focalLink = h("a", { "data-status": "", "aria-current": "page", href: "/alice/status/111" }, h("time", { datetime: "2026-11-26T00:00:00Z" }));
  const quoteArticle = h("article", { id: "q" }, h("div", { class: "x-middot-group" }, h("a", { href: "/quoted/status/1900000000000000000" })));
  // Quoted <article> comes BEFORE focalLink in DOM order; ownLink must still pick focalLink.
  const focal = h("article", { id: "focal" }, quoteArticle, h("div", focalLink));

  const replyLink = h("a", { href: "/bob/status/1900000000000000002" });
  const reply = h("article", { id: "reply" }, h("div", { class: "x-middot-group" }, replyLink));
  const replyWrap = h("div", { role: "link", id: "reply-wrap", tabindex: "0" }, reply);

  // A div[role=link] wrapping two posts or zero posts must return null from of().
  const multiWrap = h("div", { role: "link", id: "multi" }, focal, replyWrap);
  const emptyWrap = h("div", { role: "link", id: "empty" }, h("span"));
  doc.append(h("body", h("main", multiWrap, emptyWrap)));

  assert.deepEqual(posts.find(doc).map((p) => p.id), ["focal", "reply"]);
  assert.equal(posts.ownLink(focal), focalLink);
  assert.equal(posts.ownTime(focal).tagName, "TIME");
  assert.equal(posts.ownLink(reply), replyLink);
  assert.equal(posts.of(replyWrap), reply);
  assert.equal(posts.of(multiWrap), null);
  assert.equal(posts.of(emptyWrap), null);
});

test("probe finds modern starting points without <time>, stays blind on detached <time> links, and leaks no handles or IDs", () => {
  const { doc, h } = makeDoc();
  const p1 = h(
    "article",
    { id: "p1" },
    h("div", { class: "x-middot-group" }, h("a", { href: "/alice_secret/status/1900000000000000001" })),
    h("div", { role: "group" }, h("a", { href: "/alice_secret/status/1900000000000000001/analytics" }))
  );
  doc.append(h("body", h("main", h("div", { role: "link" }, p1))));

  const report = posts.probe(doc);
  assert.match(report, /start: status-link/);
  assert.match(report, /#1 up: div < article < div\{link\} < main < body/);
  assert.match(report, /div\{group\}/);
  for (const secret of ["alice_secret", "1900000000000000001", "/status/"]) {
    assert.ok(!report.includes(secret), `probe leaked ${secret}`);
  }

  // Detached <time> next to a plain status link without .x-middot-group (the e2e blind page for layouts a/b/c).
  const blind = makeDoc();
  blind.doc.append(
    blind.h(
      "body",
      blind.h(
        "main",
        blind.h("article", blind.h("div", { "data-testid": "User-Name" }, blind.h("a", { href: "/alice/status/111" }), blind.h("time"))),
        blind.h("article", blind.h("div", { "data-testid": "User-Name" }, blind.h("a", { href: "/bob/status/222" }), blind.h("time")))
      )
    )
  );
  assert.deepEqual(posts.find(blind.doc), []);
  assert.match(posts.probe(blind.doc), /start: time/);
});

test("layout-a post (article without testid, <time> present) whose own time link sits inside div[role=link] is still found", () => {
  const { doc, h } = makeDoc();
  const timeLink = (handle, id) => h("a", { href: `/${handle}/status/${id}` }, h("time", { datetime: "2026-11-26T00:00:00Z" }));

  const a1Link = timeLink("alice", "111");
  const quotedLink = timeLink("quoted", "999");
  // Own <time> link sits inside a div[role=link] box inside a bare <article>; an inner quoted box sits inside it too.
  const p1 = h(
    "article",
    { id: "p1" },
    h("div", { role: "link" }, a1Link, h("div", { role: "link", id: "q1" }, quotedLink))
  );
  const a2Link = timeLink("bob", "222");
  const p2 = h("article", { id: "p2" }, h("div", { role: "link" }, a2Link));
  doc.append(h("body", h("main", p1, p2)));

  assert.deepEqual(posts.find(doc).map((p) => p.id), ["p1", "p2"]);
  assert.equal(posts.ownLink(p1), a1Link);
  assert.equal(posts.ownLink(p2), a2Link);
  assert.equal(posts.ownTime(p1).tagName, "TIME");

  // Single layout-a post on a page must also be found.
  const single = makeDoc();
  const soloLink = timeLink("carol", "333");
  const solo = single.h("article", { id: "solo" }, single.h("div", { role: "link" }, soloLink));
  single.doc.append(single.h("body", single.h("main", solo)));
  assert.deepEqual(posts.find(single.doc).map((p) => p.id), ["solo"]);
  assert.equal(posts.ownLink(solo), soloLink);
});
