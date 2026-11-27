// Finding posts on X's page. X's old layout marks every post as article[data-testid="tweet"]; newer layouts
// drop that mark and on modern timelines also omit <time> inside the status permalink. When the old mark is
// missing, posts are found from their status permalinks (with <time>, or inside a modern post header).
(function () {
  const XH = (globalThis.XH = globalThis.XH || {});

  const LEGACY = 'article[data-testid="tweet"]';
  const TIME = 'a[href*="/status/"] time';
  const STATUS_LINK = 'a[href*="/status/"]';
  const STATUS_PATH = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})$/;
  // Modern X wraps each post's author/timestamp header in .x-middot-group, and marks a status page's focal
  // permalink with data-status and aria-current.
  const POST_HEADER = ".x-middot-group";
  const FOCAL_LINK = "a[data-status][aria-current]";
  const X_EPOCH = 1288834974657n;
  // Containers that mark a post in layouts we can guess at: the old mark on another tag, a bare article, ARIA's article.
  const TAGGED = 'article, [role="article"], [data-testid="tweet"]';
  // Cells of X's lists that are not posts ("liked your post" notifications).
  const NOT_POST = '[data-testid="notification"]';
  // X's virtual list cell: one post (or ad, or "show more") per cell.
  const CELL = '[data-testid="cellInnerDiv"]';
  // Walking up from a post's permalink never goes past these: above them is the whole column or page, or, for a
  // dialog (X's reply box shows the post being replied to), the page behind it.
  const BOUNDARY = 'body, main, [role="main"], section, [role="region"], [data-testid="primaryColumn"], [role="dialog"]';

  // X encodes a post's creation time (ms) in the upper bits of 16+ digit status IDs.
  function snowflakeTime(id) {
    if (typeof id !== "string" || !/^\d{16,20}$/.test(id)) return NaN;
    try {
      const ms = Number((BigInt(id) >> 22n) + X_EPOCH);
      return Number.isSafeInteger(ms) ? ms : NaN;
    } catch (_) {
      return NaN;
    }
  }

  // True when an <a>'s path is exactly /<handle>/status/<digits> (never /analytics, /photo/, /video/, etc.).
  function isStatusPermalink(a) {
    const href = a.getAttribute("href");
    if (!href) return false;
    let pathname = href;
    if (href.startsWith("/")) {
      const q = href.search(/[?#]/);
      if (q !== -1) pathname = href.slice(0, q);
    } else {
      try {
        pathname = new URL(href, (typeof location !== "undefined" && location.origin) || "https://x.com").pathname;
      } catch (_) {
        return false;
      }
    }
    return STATUS_PATH.test(pathname);
  }

  // Status permalink <a> elements under root, excluding notification cells and body links outside post headers.
  function postLinks(root) {
    return [...root.querySelectorAll(STATUS_LINK)].filter((a) => {
      if (a.closest(NOT_POST)) return false;
      if (a.querySelector("time")) return true;
      return isStatusPermalink(a) && !!(a.closest(POST_HEADER) || a.matches(FOCAL_LINK));
    });
  }

  // The non-link box a status link sits in (a quoted post's box is a div[role="link"]), or null.
  function boxOf(link) {
    const a = link.closest("a");
    const up = a && a.parentElement;
    return up ? up.closest('[role="link"]:not(a)') : null;
  }

  // A status link of a quoted post: inside a link box within a post, not a clickable wrapper around a whole post.
  function isQuoted(link, links) {
    const box = boxOf(link);
    if (!box) return false;
    // Links with <time> follow the original rule unchanged so a post whose own time link sits inside a
    // div[role="link"] wrapper is still found.
    if (link.querySelector("time")) {
      for (let c = box.parentElement; c; c = c.parentElement) {
        const others = links.filter((x) => x !== link && c.contains(x) && !box.contains(x));
        if (!others.length) continue;
        return others.some((x) => {
          const b = boxOf(x);
          return !b || b.contains(box);
        });
      }
      return false;
    }
    // Modern links without <time>: a link box inside a tagged post container (e.g. a quote div[role="link"] inside
    // an <article>, even when the outer article has no permalink) is a quote box; one wrapping it is a focus wrapper.
    if (box.parentElement && box.parentElement.closest(TAGGED)) return true;
    const tag = link.closest(TAGGED);
    if (tag && box.contains(tag)) return false;
    for (let c = box.parentElement; c && !c.matches(BOUNDARY) && !c.matches(CELL); c = c.parentElement) {
      const others = links.filter((x) => x !== link && c.contains(x) && !box.contains(x));
      if (!others.length) continue;
      return others.some((x) => {
        const tx = x.closest(TAGGED);
        if (tx && !tx.contains(box)) return false;
        const b = boxOf(x);
        return !b || b.contains(box);
      });
    }
    return false;
  }

  // True when a status link sits inside a nested tagged post (e.g. a quoted <article> inside a focal <article>).
  function inNestedPost(link, post) {
    const tag = link.closest(TAGGED);
    return !!tag && tag !== post && post.contains(tag);
  }

  // Status permalink <a>s of posts on the page, without quoted posts' and notification cells'.
  function ownLinks(doc) {
    const all = postLinks(doc);
    return all.filter((a) => !isQuoted(a, all));
  }

  // The tagged container for a status link, or null. A tagged container inside another (a quoted post marked as an
  // article) belongs to the outer one, as long as the outer one holds no other post next to it.
  function taggedOf(link) {
    let hit = link.closest(TAGGED);
    if (!hit) return null;
    for (let up = hit.parentElement && hit.parentElement.closest(TAGGED); up; up = up.parentElement && up.parentElement.closest(TAGGED)) {
      const direct = [...up.querySelectorAll(TAGGED)].filter((x) => x.parentElement.closest(TAGGED) === up);
      if (direct.length !== 1) break;
      hit = up;
    }
    return hit;
  }

  // Without any mark: the largest ancestor of the permalink that holds no other post's link, stopping at the list
  // cell X puts each post in, and below the page column.
  // shortcut: a page showing a single post (and nothing marked) gets the whole list area as that post, so a tint
  // covers that area until a second post loads; fine while X keeps one post per page there.
  function climb(link, counts) {
    let cur = link.closest("a");
    for (;;) {
      const p = cur.parentElement;
      if (!p || p.matches(BOUNDARY) || p.matches(CELL) || (counts.get(p) || 0) > 1) return cur;
      cur = p;
    }
  }

  // Every post container on the page, in page order, no container inside another.
  function find(doc = document) {
    if (doc.querySelector(LEGACY)) return [...doc.querySelectorAll(LEGACY)]; // old layout: exactly as before
    const links = ownLinks(doc);
    const counts = new Map();
    for (const a of links) {
      for (let p = a.parentElement; p; p = p.parentElement) counts.set(p, (counts.get(p) || 0) + 1);
    }
    const found = new Set();
    for (const a of links) found.add(taggedOf(a) || climb(a, counts));
    const list = [...found];
    return list.filter((p) => !list.some((q) => q !== p && q.contains(p)));
  }

  // The post an element is in (a focused post, a clicked button), or null.
  // On modern X, j/k focuses a div[role="link"] wrapping the post's <article>; when that wrapper holds
  // exactly one post, it counts as that post.
  function of(el) {
    if (!el || el.nodeType !== 1) return null;
    const doc = el.ownerDocument;
    if (doc.querySelector(LEGACY)) return el.closest(LEGACY);
    const posts = find(doc);
    const hit = posts.find((p) => p.contains(el));
    if (hit) return hit;
    if (el.matches('[role="link"]:not(a)')) {
      const inside = posts.filter((p) => el.contains(p));
      if (inside.length === 1) return inside[0];
    }
    return null;
  }

  // The post's own status permalink <a> (with or without <time>), skipping quoted posts.
  function ownLink(post) {
    if (post.matches(LEGACY)) {
      const t = post.querySelector(TIME);
      return t ? t.closest("a") : null;
    }
    // Posts whose links carry <time> (layouts a, b, c and focal posts): the 0.9.0 rule, unchanged.
    const timed = [...post.querySelectorAll(TIME)].map((t) => t.closest("a"));
    if (timed.length) return timed.find((a) => !isQuoted(a, timed)) || timed[0];
    const all = postLinks(post);
    const direct = all.filter((a) => !inNestedPost(a, post));
    const pool = direct.length ? direct : all;
    return pool.find((a) => !isQuoted(a, all)) || null;
  }

  // The post's own <time> inside its permalink, or null when the layout omits <time>.
  function ownTime(post) {
    if (post.matches(LEGACY)) return post.querySelector(TIME);
    const link = ownLink(post);
    return link ? link.querySelector("time") : null;
  }

  // Structure-only description of the first two post links, for a user to send when Xhandy can't find posts:
  // tag names, data-testid and role of each link's ancestors, and the set of tag:testid in the area around it.
  // No text, names, handles or URLs: digits become #, and a testid that carries a handle keeps only its prefix.
  function testid(el) {
    const v = el.getAttribute("data-testid");
    if (!v) return "";
    if (/^UserAvatar-Container-/.test(v)) return "UserAvatar-Container-*";
    return v.replace(/\d+/g, "#").replace(/[^A-Za-z#_-]/g, "?").slice(0, 40);
  }
  function role(el) {
    return (el.getAttribute("role") || "").replace(/[^a-z]/g, "").slice(0, 20);
  }
  function label(el) {
    const id = testid(el);
    const r = role(el);
    return el.tagName.toLowerCase() + (id ? "[" + id + "]" : "") + (r ? "{" + r + "}" : "");
  }
  function probe(doc = document) {
    let starts = [...doc.querySelectorAll(TIME)];
    let kind = "status-time";
    let countIn = (el) => el.querySelectorAll(TIME).length;
    if (!starts.length) {
      starts = postLinks(doc);
      kind = "status-link";
      countIn = (el) => postLinks(el).length;
    }
    if (!starts.length) {
      starts = [...doc.querySelectorAll("time")];
      kind = "time";
      countIn = (el) => el.querySelectorAll("time").length;
    }
    if (!starts.length) {
      starts = [...doc.querySelectorAll(STATUS_LINK)];
      kind = "status-link";
      countIn = (el) => el.querySelectorAll(STATUS_LINK).length;
    }
    const loc = typeof location !== "undefined" ? location.pathname : "";
    const lines = [
      "Xhandy " + ((globalThis.chrome && chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "?"),
      "page: " + (/\/status\/\d/.test(loc) ? "status" : loc === "/home" ? "home" : "other"),
      "counts: status-time " + doc.querySelectorAll(TIME).length + ", time " + doc.querySelectorAll("time").length +
        ", status-link " + doc.querySelectorAll(STATUS_LINK).length + ", article " + doc.querySelectorAll("article").length +
        ", tweet " + doc.querySelectorAll('[data-testid="tweet"]').length + ", cell " + doc.querySelectorAll(CELL).length,
      "start: " + kind,
    ];
    starts.slice(0, 2).forEach((start, i) => {
      const chain = [];
      let area = start;
      for (let a = start.parentElement, n = 0; a && n < 14; a = a.parentElement, n++) {
        chain.push(label(a));
        // The largest ancestor holding just this one starting element stands in for the post.
        if (countIn(a) === 1) area = a;
      }
      const inside = new Set();
      for (const el of area.querySelectorAll("[data-testid], [role]")) inside.add(label(el));
      lines.push("#" + (i + 1) + " up: " + chain.join(" < "));
      lines.push("#" + (i + 1) + " in: " + [...inside].sort().join(" "));
    });
    return lines.join("\n");
  }

  XH.posts = { LEGACY, TIME, STATUS_LINK, find, of, ownTime, ownLink, snowflakeTime, probe };
  if (typeof module !== "undefined" && module.exports) module.exports = XH.posts;
})();
