// State lives in chrome.storage.local. Optional AI requests are handled only by the worker.
// Each top-level part (settings, rel, ...) is its own key ("xh:rel"), so a write touches only the parts
// it changes: the 15-second time tick rewrites a few bytes of "xh:days", not 30,000 relationships.
(function () {
  const XH = (globalThis.XH = globalThis.XH || {});
  const PREFIX = "xh:";
  const VERSION_KEY = "xh:v";
  const VERSION = 6;
  const LEGACY_KEY = "xh"; // v1 kept everything under this one key

  const DEFAULTS = {
    settings: {
      aiEnabled: false, aiConfigured: false, aiProvider: "openrouter", aiBase: "https://openrouter.ai/api/v1",
      aiModel: "google/gemini-3.1-flash-lite", aiLanguage: "same", aiCustomLanguage: "",
      aiTone: "friendly", aiExamples: true,
      // How drafts sound: About me (aiAboutCustom false = follows the user's X bio), Avoid (aiAvoidCustom false = the built-in list in ai.js), Extra instructions.
      aiAboutCustom: false, aiAbout: "", aiAvoidCustom: false, aiAvoid: "", aiExtra: "",
      aiButton: true, // the AI button in X's reply boxes; off leaves only Alt+G
      lang: "auto", // interface language: "auto" (follow browser), "en", "zh"
      staleHours: 48,
      showHeat: true, // colour the age chip by views per hour
      heatWarm: 1000, // views/hour from which a post counts as warm
      heatHot: 10000, // ... and hot
      dupThreshold: 0.6,
      dupWindow: 50, // compare against the last N sent texts
      repeatShort: 3, // warn when the same short text was sent this many times
      hud: true,
      countTime: true, // count active time on X
      hudRight: 16,
      hudBottom: 16,
      dailyReplyGoal: 0, // 0 = no goal
      showRel: true, // follow relationship in post badges
      followLimit: 20, // soft daily follow limit: warn above this, never block
      unfollowLimit: 20, // same for unfollows made by hand on X
      relStaleDays: 30,
      showReplies: true, // show reply count and author follower count in post badges
      showReplied: true, // mark posts the user already replied to
      showInbound: true, // show interactions from others in post badges
      showAge: true, // post age chip (incl. heat and old post)
      showSeen: true, // interaction count chip
      dupWarn: true, // duplicate-reply warning
      followWarn: true, // follow and unfollow limit and pace reminders
      followPace: 10, // warn when follows in paceMinutes exceed this
      unfollowPace: 10, // warn when unfollows in paceMinutes exceed this
      paceMinutes: 60, // pace reminder window in minutes
      keyAccounts: true, // key accounts feature switch (star, highlight, panel)
      quietDays: 14, // days of inactivity before a key account is marked quiet
      topPosts: true, // open X search for an account's top posts
      localNotes: true, // private notes and tags on accounts
      showTint: true, // tint posts by two-way interaction strength
      tintFull: 20, // interaction count that gives the deepest tint
      tintHalfLife: 30, // days until tint strength halves
      review: true, // review panel, reply stats, follower snapshots
      rateAskDone: false, // the popup's store rating line was opened or dismissed; no field on the settings page
      savedPosts: true, // keep the posts the user bookmarks on X in a local library (saved view, Alt+M)
      savedClearedAt: 0, // when the library was last cleared (Clear saved posts, delete all, import); no field
      hotPosts: true, // keep fast-growing posts the user scrolled past (hot view, Alt+T)
      hotClearedAt: 0, // when the hot list was last cleared (Clear hot posts, delete all, import); no field
    },
    people: {}, // handle -> { likes, replies, last, in?: { likes, replies, quotes, mentions, last } }
    sent: [], // { t, text, kind: "reply" | "post", to }
    days: {}, // "YYYY-MM-DD" -> { likes, replies, posts, seconds }
    rel: {}, // handle (lowercase) -> { f: I follow them, fb: they follow me, id, n: display name, t: seen at }
    relMeta: {
      last: 0,
      scan: 0,
      me: { handle: null, followers: 0, id: null, bio: null, t: 0 }, // handle, followers, id, bio, t of the signed-in account
    },
    replied: {}, // postId -> timestamp
    inSeen: {}, // key -> timestamp
    pace: { follows: [], unfollows: [] },
    keys: {}, // handle (lowercase) -> { h: displayHandle, t: addedAt }
    notes: {}, // handle (lowercase) -> { h, id?, s?, tags?, text?, t, u }
    mine: {}, // id -> { k, t, v?, l?, r?, u?, to?, x?, pt?, pf?, mf?, ph? }
    saved: {}, // post id -> { h, n?, x?, t?, v?, l?, r?, s, p? } posts the user bookmarked (s: saved at; p: 1 = saved before Xhandy)
    hot: {}, // post id -> { h, n?, x?, t, v, l?, r?, q, s } fast-growing posts seen on the page (q: views per hour, s: last seen)
  };
  const PARTS = Object.keys(DEFAULTS);
  // Allowed range of each number setting with a field on the settings page. The settings page and import
  // both use it. hudRight / hudBottom have no field: the stats bar is kept inside the window when drawn.
  const SETTING_RANGES = {
    staleHours: { min: 1, max: 10000, integer: true },
    heatWarm: { min: 0, max: 10000000, integer: false },
    heatHot: { min: 0, max: 10000000, integer: false },
    dupThreshold: { min: 0, max: 1, integer: false },
    dupWindow: { min: 1, max: 1000, integer: true },
    repeatShort: { min: 1, max: 100, integer: true },
    dailyReplyGoal: { min: 0, max: 10000, integer: true },
    relStaleDays: { min: 1, max: 3650, integer: true },
    followLimit: { min: 1, max: 10000, integer: true },
    unfollowLimit: { min: 1, max: 10000, integer: true },
    followPace: { min: 1, max: 10000, integer: true },
    unfollowPace: { min: 1, max: 10000, integer: true },
    paceMinutes: { min: 5, max: 1440, integer: true },
    quietDays: { min: 1, max: 365, integer: true },
    tintFull: { min: 2, max: 500, integer: true },
    tintHalfLife: { min: 1, max: 365, integer: true },
  };
  const MAX_REL = 30000;
  const MAX_SENT = 300;
  const MAX_TEXT = 25000; // X's longest post
  const MAX_REPLIED = 5000;
  const MAX_IN_SEEN = 20000;
  const MAX_PACE = 100;
  const MAX_KEYS = 1000;
  const MAX_NOTES = 5000;
  const MAX_MINE = 2000;
  const MAX_SAVED = 3000;
  const MAX_HOT = 300;
  const HOT_KEEP_MS = 7 * 86400000; // a hot post is dropped 7 days after it was last seen
  const MAX_POST_TEXT = 600; // text kept of other people's posts (saved and hot posts)
  const MAX_POST_NAME = 50; // author display name kept with them
  // Whole texts and article bodies of saved posts live in their own key, outside PARTS: store.get() and the
  // content script never load them, and the saved list's frequent writes do not carry them.
  const FULL_KEY = "xh:savedFull";
  const MAX_BODY_CHARS = 100000; // one article body
  const MAX_BODY_BLOCKS = 3000;
  const FULL_BUDGET = 2000000; // all whole texts and bodies together: about 6 MB of Chinese, written in ~100 ms (measured 2026-12-10)
  const BODY_KINDS = ["p", "h1", "h2", "h3", "ul", "ol", "q", "code", "media"];
  const MAX_NOTE_TEXT = 500;
  const MAX_NOTE_TAGS = 5;
  const MAX_TAG_LEN = 20;
  const NOTE_STATUS = ["reach", "touch", "regular", "work"];
  const PACE_WINDOW_MS = 24 * 60 * 60 * 1000;
  const ACTIVE_MS = 60_000;

  // Whether the 15-second tick counts: switch on, tab visible and focused, and input within ACTIVE_MS.
  function countsTime({ enabled, visible, focused, lastInput, now } = {}) {
    return Boolean(
      enabled &&
        visible &&
        focused &&
        typeof lastInput === "number" &&
        typeof now === "number" &&
        Number.isFinite(lastInput) &&
        Number.isFinite(now) &&
        now - lastInput < ACTIVE_MS
    );
  }

  // Minutes on X per reply, rounded (at least 1), or null below 5 minutes or 1 reply.
  // Ask for a store rating only after the user has used Xhandy on X on this many different days.
  const RATE_ASK_DAYS = 3;
  function shouldAskRating(settings, days) {
    if (isObj(settings) && settings.rateAskDone === true) return false;
    if (!isObj(days)) return false;
    let active = 0;
    for (const d of Object.values(days)) {
      if (!isObj(d)) continue;
      const n = num(d.likes) + num(d.replies) + num(d.posts);
      if (n > 0 && ++active >= RATE_ASK_DAYS) return true;
    }
    return false;
  }

  function replyPace(seconds, replies) {
    if (
      typeof seconds !== "number" ||
      typeof replies !== "number" ||
      !Number.isFinite(seconds) ||
      !Number.isFinite(replies) ||
      seconds < 300 ||
      replies < 1
    ) {
      return null;
    }
    return Math.max(1, Math.round(seconds / 60 / replies));
  }

  const keyOf = (part) => PREFIX + part;
  const partOf = (key) => (key.startsWith(PREFIX) && PARTS.includes(key.slice(PREFIX.length)) ? key.slice(PREFIX.length) : null);

  function dayKey(d = new Date()) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // ---------- validation ----------
  // Data reaches storage from three places the extension doesn't control: window events from the
  // page (any script on x.com can send them), import files, and older versions' data. Anything that
  // ends up in a link, a selector or a comparison is checked here first.

  const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
  const ID = /^\d{1,20}$/;
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const INBOUND_KEY = /^(L:\d{1,20}:\d{1,20}|P:\d{1,20})$/; // L:<liker>:<post>, P:<post>
  // Handles are used as object keys; these names would hit Object.prototype instead of our data.
  const RESERVED = new Set(["__proto__", "constructor", "prototype"]);
  const isHandle = (h) => typeof h === "string" && HANDLE.test(h) && !RESERVED.has(h.toLowerCase());
  const isId = (id) => typeof id === "string" && ID.test(id);
  const isNonNegInt = (n) => typeof n === "number" && Number.isInteger(n) && n >= 0;
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const num = (n, def = 0) => (typeof n === "number" && Number.isFinite(n) ? n : def);
  const str = (s, max) => (typeof s === "string" ? s.slice(0, max) : null);

  // Collapses "a\na\na" (from the nested composer bug) to "a". a must be non-empty.
  function untriple(text) {
    if (typeof text !== "string") return text;
    const rem = text.length - 2;
    if (rem < 3 || rem % 3 !== 0) return text;
    const len = rem / 3;
    const a = text.slice(0, len);
    return text === a + "\n" + a + "\n" + a ? a : text;
  }

  // Longest text a setting may hold (the settings page's maxlength); longer stored or imported text is cut.
  const TEXT_LIMITS = { aiAbout: 600, aiAvoid: 800, aiExtra: 500 };
  function cutText(text, max) {
    if (text.length <= max) return text;
    let out = "";
    for (const ch of text) { if (out.length + ch.length > max) break; out += ch; }
    return out;
  }

  // The signed-in account in relMeta.me.
  function cleanMe(m) {
    if (!isObj(m)) return { ...DEFAULTS.relMeta.me };
    return {
      handle: isHandle(m.handle) ? m.handle : null,
      followers: isNonNegInt(m.followers) ? m.followers : 0,
      id: isId(m.id) ? m.id : null,
      bio: typeof m.bio === "string" ? cutText(m.bio.trim(), TEXT_LIMITS.aiAbout) : null,
      t: num(m.t, 0),
    };
  }

  // Drops the oldest entries (smallest timeOf) until at most max are left.
  function capOldest(obj, max, timeOf) {
    if (!isObj(obj)) return;
    const ks = Object.keys(obj);
    if (ks.length <= max) return;
    ks.sort((a, b) => timeOf(obj[a]) - timeOf(obj[b]))
      .slice(0, ks.length - max)
      .forEach((k) => delete obj[k]);
  }
  const capReplied = (r) => capOldest(r, MAX_REPLIED, (t) => t); // newest replied-to post ids
  const capInSeen = (seen) => capOldest(seen, MAX_IN_SEEN, (t) => t); // newest counted inbound keys
  const capRel = (rel) => capOldest(rel, MAX_REL, (r) => r.t); // most recently seen relationships
  const capKeys = (k) => capOldest(k, MAX_KEYS, (e) => (e && e.t) || 0); // by added time
  const capNotes = (notes) => capOldest(notes, MAX_NOTES, (e) => (e && e.u) || 0); // by last edit
  const capMine = (mine) => capOldest(mine, MAX_MINE, (e) => (e && e.t) || 0); // newest by creation time
  const capSaved = (saved) => capOldest(saved, MAX_SAVED, (e) => (e && e.s) || 0); // latest saves
  const capHot = (hot) => capOldest(hot, MAX_HOT, (e) => (e && e.q) || 0); // the lowest views per hour go first

  const chars = (x) => Array.from(x);

  // Tags: trimmed, leading # dropped, 1-20 characters, unique ignoring case, at most 5.
  function cleanTags(tags) {
    if (!Array.isArray(tags)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of tags) {
      if (typeof raw !== "string") continue;
      const tag = raw.trim().replace(/^#+/, "").trim();
      const n = chars(tag).length;
      if (n < 1 || n > MAX_TAG_LEN || seen.has(tag.toLowerCase())) continue;
      seen.add(tag.toLowerCase());
      out.push(tag);
      if (out.length >= MAX_NOTE_TAGS) break;
    }
    return out;
  }

  // One account's note, or null when it holds no status, tags or text.
  function cleanNote(handle, v) {
    if (!isHandle(handle) || !isObj(v)) return null;
    const st = NOTE_STATUS.includes(v.s) ? v.s : null;
    const tags = cleanTags(v.tags);
    const text = typeof v.text === "string" ? chars(v.text.trim()).slice(0, MAX_NOTE_TEXT).join("") : "";
    if (!st && !tags.length && !text) return null;
    const t = Math.max(0, num(v.t));
    const out = { h: isHandle(v.h) ? v.h : handle, t, u: Math.max(num(v.u), t) };
    if (isId(v.id)) out.id = v.id;
    if (st) out.s = st;
    if (tags.length) out.tags = tags;
    if (text) out.text = text;
    return out;
  }

  // Saves the user's edit into the notes part. An empty note deletes it; a new account is refused
  // when MAX_NOTES are stored, so nothing the user wrote is ever dropped to make room.
  function saveNote(notes, handle, input, now = Date.now()) {
    if (!isHandle(handle)) return { ok: false, reason: "handle" };
    const k = handle.toLowerCase();
    const old = notes[k];
    const note = cleanNote(handle, { ...(isObj(input) ? input : {}), id: isObj(input) && isId(input.id) ? input.id : old && old.id, t: old ? old.t : now, u: now });
    if (!note) {
      delete notes[k];
      return { ok: true, deleted: true };
    }
    if (!old && Object.keys(notes).length >= MAX_NOTES) return { ok: false, reason: "full" };
    notes[k] = note;
    return { ok: true };
  }

  // The account with this user id now uses newHandle: move its note there. If both keys hold a note,
  // the one edited last wins. Returns whether anything changed.
  function renameNote(notes, id, newHandle) {
    if (!isId(id) || !isHandle(newHandle)) return false;
    const k = newHandle.toLowerCase();
    const from = Object.keys(notes).find((h) => h !== k && notes[h] && notes[h].id === id);
    if (!from) return false;
    const moved = { ...notes[from], h: newHandle };
    delete notes[from];
    if (!notes[k] || notes[k].u <= moved.u) notes[k] = moved;
    return true;
  }

  // The stored relation after X reports u = { name, id, following?, followedBy? } at time now.
  // mAt: last seen mutual, lostAt: a mutual stopped following back, ackAt: the user dismissed that.
  // A flag X left out keeps its stored value and never starts or ends a mutual or an unfollow.
  function nextRel(prev, u, now) {
    // Same handle, different user id: the handle now belongs to someone else, so nothing carries over.
    const reused = prev && u.id && prev.id && u.id !== prev.id;
    const old = prev && !reused ? prev : { f: false, fb: false, id: null, n: null };
    const next = { ...old, id: u.id || old.id || null, n: u.name || old.n || null, t: now };
    if (typeof u.following === "boolean") next.f = u.following;
    if (typeof u.followedBy === "boolean") next.fb = u.followedBy;
    if (isNonNegInt(u.followers)) next.fo = u.followers;
    if (isNonNegInt(u.followingCount)) next.fg = u.followingCount;
    // Only a mutual X actually showed counts; f and fb can both be true after the user unfollows and follows again.
    const wasMutual = old.mAt != null;
    if (u.following === true && u.followedBy === true) {
      next.mAt = now;
      delete next.lostAt;
      delete next.ackAt;
    } else if (u.following === true && u.followedBy === false && wasMutual) {
      if (old.lostAt == null) next.lostAt = now;
    }
    return next;
  }

  // The stored relation after X confirms the user followed (on) or unfollowed someone.
  // Unfollowing ends the mutual from the user's side, so it can never turn into an "unfollowed you" alert.
  function relAfterFriendship(prev, { id, name, on }, now) {
    const old = prev || { fb: false, id: null, n: null };
    const next = { ...old, id: id || old.id, n: name || old.n, f: on, t: now };
    if (!on) {
      delete next.mAt;
      delete next.lostAt;
      delete next.ackAt;
    }
    return next;
  }

  function cleanInbound(v) {
    if (!isObj(v)) return null;
    return {
      likes: num(v.likes),
      replies: num(v.replies),
      quotes: num(v.quotes),
      mentions: num(v.mentions),
      last: num(v.last),
    };
  }

  // A number setting pulled into its allowed range (and rounded when it must be whole).
  function clampSetting(key, n) {
    const rule = SETTING_RANGES[key];
    if (!rule) return n;
    const c = Math.max(rule.min, Math.min(rule.max, n));
    return rule.integer ? Math.round(c) : c;
  }

  // Each setting keeps the type of its default; a wrong type falls back to the default.
  // clamp: also pull numbers into SETTING_RANGES. Import does; reading stored settings does not.
  function cleanSettings(v, clamp = false) {
    const def = DEFAULTS.settings;
    const out = { ...def };
    if (!isObj(v)) return out;
    for (const k of Object.keys(def)) {
      if (typeof def[k] === "number") {
        out[k] = num(v[k], def[k]);
        if (clamp) out[k] = clampSetting(k, out[k]);
      } else if (typeof v[k] === typeof def[k]) {
        out[k] = TEXT_LIMITS[k] ? cutText(v[k], TEXT_LIMITS[k]) : v[k];
      }
    }
    // Preserve existing About me text from before aiAboutCustom existed.
    if (typeof v.aiAboutCustom !== "boolean") {
      out.aiAboutCustom = out.aiAbout.trim().length > 0;
    }
    return out;
  }

  function cleanRelEntry(r) {
    if (!isObj(r)) return null;
    const e = { f: r.f === true, fb: r.fb === true, id: isId(r.id) ? r.id : null, n: str(r.n, 100), t: num(r.t) };
    // Unfollow detection: mutual since, unfollow detected at, alert dismissed at.
    for (const k of ["mAt", "lostAt", "ackAt", "fo", "fg"]) if (isNonNegInt(r[k])) e[k] = r[k];
    return e;
  }

  function cleanPaceList(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((t) => typeof t === "number" && Number.isFinite(t) && t >= 0)
      .sort((a, b) => a - b)
      .slice(-MAX_PACE);
  }

  function cleanPace(p) {
    if (!isObj(p)) return { follows: [], unfollows: [] };
    return {
      follows: cleanPaceList(p.follows),
      unfollows: cleanPaceList(p.unfollows),
    };
  }

  // Drops times older than 24 hours and keeps the newest MAX_PACE.
  function prunePace(list, now = Date.now()) {
    if (!Array.isArray(list)) return [];
    const n = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
    const cutoff = n - PACE_WINDOW_MS;
    return list
      .filter((t) => typeof t === "number" && Number.isFinite(t) && t >= 0 && t >= cutoff)
      .sort((a, b) => a - b)
      .slice(-MAX_PACE);
  }

  function cleanMineRecord(v) {
    if (!isObj(v)) return null;
    if (v.k !== "r" && v.k !== "p") return null;
    if (typeof v.t !== "number" || !Number.isFinite(v.t) || v.t < 0) return null;
    const out = { k: v.k, t: v.t };
    if (typeof v.v === "number" && Number.isFinite(v.v) && v.v >= 0) out.v = v.v;
    if (typeof v.l === "number" && Number.isFinite(v.l) && v.l >= 0) out.l = v.l;
    if (typeof v.r === "number" && Number.isFinite(v.r) && v.r >= 0) out.r = v.r;
    if (typeof v.u === "number" && Number.isFinite(v.u) && v.u >= 0) out.u = v.u;
    if (isHandle(v.to)) out.to = v.to;
    if (typeof v.x === "string") out.x = chars(v.x).slice(0, 80).join("");
    if (typeof v.pt === "number" && Number.isFinite(v.pt) && v.pt >= 0) out.pt = v.pt;
    if (typeof v.pf === "number" && Number.isFinite(v.pf) && v.pf >= 0) out.pf = v.pf;
    if (typeof v.mf === "number" && Number.isFinite(v.mf) && v.mf >= 0) out.mf = v.mf;
    if (typeof v.ph === "number" && Number.isFinite(v.ph) && v.ph >= 0) out.ph = v.ph;
    return out;
  }

  function cleanMine(raw) {
    if (!isObj(raw)) return {};
    const out = {};
    for (const [id, val] of Object.entries(raw)) {
      if (!isId(id)) continue;
      const record = cleanMineRecord(val);
      if (record) out[id] = record;
    }
    capMine(out);
    return out;
  }

  const isTime = (t) => typeof t === "number" && Number.isFinite(t) && t >= 0;

  // A post kept from someone else's timeline (saved or hot): author, text, posted at, counts. The author may be
  // unknown (bookmarked before Xhandy saw the post); a handle that is there must be valid.
  function cleanPostCopy(v, out) {
    if (!isObj(v) || (v.h != null && !isHandle(v.h))) return null;
    if (v.h != null) out.h = v.h;
    if (typeof v.n === "string" && v.n) out.n = chars(v.n).slice(0, MAX_POST_NAME).join("");
    if (typeof v.x === "string" && v.x) out.x = chars(v.x).slice(0, MAX_POST_TEXT).join("");
    if (isTime(v.t)) out.t = v.t;
    for (const k of ["v", "l", "r"]) if (isNonNegInt(v[k])) out[k] = v[k];
    return out;
  }

  // An X article's card: its own id, title, summary and cover image address (X's image host only).
  function cleanArticleCard(a) {
    if (!isObj(a) || !isId(a.i)) return null;
    const out = { i: a.i };
    if (typeof a.t === "string" && a.t) out.t = chars(a.t).slice(0, 200).join("");
    if (typeof a.s === "string" && a.s) out.s = chars(a.s).slice(0, 300).join("");
    if (typeof a.c === "string" && a.c.startsWith("https://pbs.twimg.com/") && a.c.length <= 500) out.c = a.c;
    return out;
  }

  function cleanSavedRecord(v) {
    if (!isObj(v) || !isTime(v.s)) return null;
    const out = cleanPostCopy(v, {});
    if (!out) return null;
    const card = cleanArticleCard(v.a);
    if (card) out.a = card;
    out.s = v.s;
    if (v.p === 1) out.p = 1;
    return out;
  }

  // An article body: [[kind, text]], kinds from BODY_KINDS (media blocks have no text), at most MAX_BODY_BLOCKS
  // blocks and MAX_BODY_CHARS characters; null when no text is left.
  function cleanBody(b) {
    if (!Array.isArray(b)) return null;
    const out = [];
    let total = 0;
    for (const block of b) {
      if (out.length >= MAX_BODY_BLOCKS || total >= MAX_BODY_CHARS) break;
      if (!Array.isArray(block) || !BODY_KINDS.includes(block[0])) continue;
      if (block[0] === "media") {
        out.push(["media", ""]);
        continue;
      }
      if (typeof block[1] !== "string" || !block[1]) continue;
      const text = chars(block[1]).slice(0, MAX_BODY_CHARS - total);
      total += text.length;
      out.push([block[0], text.join("")]);
    }
    return out.some(([kind]) => kind !== "media") ? out : null;
  }

  // One entry of xh:savedFull: { x?: whole text when longer than the preview, b?: article body, k: kept at }.
  function cleanSavedFullRecord(v) {
    if (!isObj(v) || !isTime(v.k)) return null;
    const out = {};
    if (typeof v.x === "string" && chars(v.x).length > MAX_POST_TEXT) out.x = chars(v.x).slice(0, MAX_TEXT).join("");
    const body = cleanBody(v.b);
    if (body) out.b = body;
    if (!out.x && !out.b) return null;
    out.k = v.k;
    return out;
  }

  // shortcut: the budget counts UTF-16 code units (String length), not characters: cheap on every write, and an
  // emoji counting twice only makes the budget a little stricter.
  function fullSize(e) {
    let n = e && typeof e.x === "string" ? e.x.length : 0;
    if (e && Array.isArray(e.b)) for (const block of e.b) n += block[1].length;
    return n;
  }

  // Drops entries whose post is not saved, then the whole texts and bodies of the oldest saves until the total is
  // within FULL_BUDGET. Entries in keep (just written) go last. Returns whether anything was dropped.
  function trimFull(full, saved, keep = new Set()) {
    let changed = false;
    let total = 0;
    for (const id of Object.keys(full)) {
      if (!saved[id]) {
        delete full[id];
        changed = true;
      } else total += fullSize(full[id]);
    }
    if (total <= FULL_BUDGET) return changed;
    const order = Object.keys(full).sort(
      (a, b) => (keep.has(a) - keep.has(b)) || (saved[a].s || 0) - (saved[b].s || 0),
    );
    for (const id of order) {
      if (total <= FULL_BUDGET) break;
      total -= fullSize(full[id]);
      delete full[id];
    }
    return true;
  }

  function cleanSavedFull(raw, saved) {
    const out = {};
    if (!isObj(raw) || !isObj(saved)) return out;
    for (const [id, val] of Object.entries(raw)) {
      if (!isId(id) || !saved[id]) continue;
      const record = cleanSavedFullRecord(val);
      if (record) out[id] = record;
    }
    trimFull(out, saved);
    return out;
  }

  function cleanSaved(raw) {
    if (!isObj(raw)) return {};
    const out = {};
    for (const [id, val] of Object.entries(raw)) {
      if (!isId(id)) continue;
      const record = cleanSavedRecord(val);
      if (record) out[id] = record;
    }
    capSaved(out);
    return out;
  }

  // A hot post needs its author, posted time, views and views per hour; it is gone 7 days after it was last seen.
  function cleanHotRecord(v, now = Date.now()) {
    if (!isObj(v) || !isHandle(v.h) || !isTime(v.t) || !isNonNegInt(v.v) || !isNonNegInt(v.q) || !isTime(v.s)) return null;
    if (now - v.s > HOT_KEEP_MS) return null;
    const out = cleanPostCopy(v, {});
    out.q = v.q;
    out.s = v.s;
    return out;
  }

  function cleanHot(raw, now = Date.now()) {
    if (!isObj(raw)) return {};
    const out = {};
    for (const [id, val] of Object.entries(raw)) {
      if (!isId(id)) continue;
      const record = cleanHotRecord(val, now);
      if (record) out[id] = record;
    }
    capHot(out);
    return out;
  }

  // A whole state object from an import file: drop what can't be right, keep the rest.
  function cleanState(data) {
    const s = isObj(data) ? data : {};
    const out = {
      settings: cleanSettings(s.settings, true),
      people: {},
      sent: [],
      days: {},
      rel: {},
      relMeta: { ...DEFAULTS.relMeta, me: { ...DEFAULTS.relMeta.me } },
      replied: {},
      inSeen: {},
      pace: cleanPace(s.pace),
      keys: {},
      notes: {},
      mine: cleanMine(s.mine),
      saved: cleanSaved(s.saved),
      hot: cleanHot(s.hot),
    };
    out.savedFull = cleanSavedFull(s.savedFull, out.saved);
    for (const [h, p] of Object.entries(isObj(s.people) ? s.people : {})) {
      if (isHandle(h) && isObj(p)) {
        const entry = { likes: num(p.likes), replies: num(p.replies), last: num(p.last) };
        if (p.in != null) {
          const inbound = cleanInbound(p.in);
          if (inbound) entry.in = inbound;
        }
        out.people[h.toLowerCase()] = entry;
      }
    }
    for (const x of Array.isArray(s.sent) ? s.sent : []) {
      if (!isObj(x) || typeof x.text !== "string" || x.text.length > MAX_TEXT) continue;
      out.sent.push({ t: num(x.t), text: untriple(x.text), kind: x.kind === "reply" ? "reply" : "post", to: isHandle(x.to) ? x.to : null });
    }
    if (out.sent.length > MAX_SENT) out.sent = out.sent.slice(-MAX_SENT);
    for (const [k, d] of Object.entries(isObj(s.days) ? s.days : {})) {
      if (!DAY.test(k) || !isObj(d)) continue;
      const day = {};
      for (const f of ["likes", "replies", "posts", "follows", "unfollows", "seconds"]) day[f] = num(d[f]);
      if (isNonNegInt(d.followers)) day.followers = d.followers;
      out.days[k] = day;
    }
    for (const [h, r] of Object.entries(isObj(s.rel) ? s.rel : {})) {
      const e = isHandle(h) && cleanRelEntry(r);
      if (e) out.rel[h.toLowerCase()] = e;
    }
    capRel(out.rel);
    if (isObj(s.relMeta)) {
      out.relMeta = {
        last: num(s.relMeta.last),
        scan: num(s.relMeta.scan),
        me: cleanMe(s.relMeta.me),
      };
    }
    for (const [id, t] of Object.entries(isObj(s.replied) ? s.replied : {})) {
      if (isId(id)) out.replied[id] = num(t);
    }
    capReplied(out.replied);
    for (const [k, t] of Object.entries(isObj(s.inSeen) ? s.inSeen : {})) {
      if (typeof k === "string" && INBOUND_KEY.test(k)) out.inSeen[k] = num(t);
    }
    capInSeen(out.inSeen);
    if (s.keys != null) {
      for (const [h, entry] of Object.entries(isObj(s.keys) ? s.keys : {})) {
        if (isHandle(h) && isObj(entry) && typeof entry.t === "number" && Number.isFinite(entry.t) && entry.t >= 0) {
          out.keys[h.toLowerCase()] = {
            h: isHandle(entry.h) ? entry.h : h,
            t: entry.t,
          };
        }
      }
    } else if (s.settings && Array.isArray(s.settings.targets)) {
      const now = Date.now();
      for (const h of s.settings.targets) {
        if (isHandle(h)) {
          out.keys[h.toLowerCase()] = { h, t: now };
        }
      }
    }
    capKeys(out.keys);
    if (isObj(s.notes)) {
      for (const [h, n] of Object.entries(s.notes)) {
        if (!isHandle(h)) continue;
        const entry = cleanNote(h, n);
        if (entry) out.notes[h.toLowerCase()] = entry;
      }
    }
    capNotes(out.notes);
    return out;
  }

  // The "xh-relations" event from page-hook.js. Returns { u, v, f, l, c, n, at, me? } with only well-formed entries,
  // or null. A script on x.com can still send believable data; it just can't send links or selectors.
  function cleanRelations(detail) {
    let p;
    try {
      p = JSON.parse(detail);
    } catch (_) {
      return null;
    }
    if (!isObj(p)) return null;
    let me = null;
    if (isObj(p.me)) {
      const badHandle = p.me.handle != null && !isHandle(p.me.handle);
      const badId = p.me.id != null && !isId(p.me.id);
      const badFollowers = p.me.followers != null && !(Number.isSafeInteger(p.me.followers) && p.me.followers >= 0);
      if (!badHandle && !badId && !badFollowers) {
        const m = {};
        if (isHandle(p.me.handle)) m.handle = p.me.handle;
        if (isId(p.me.id)) m.id = p.me.id;
        if (Number.isSafeInteger(p.me.followers) && p.me.followers >= 0) m.followers = p.me.followers;
        // Non-string bio is dropped without rejecting the rest of me.
        if (typeof p.me.bio === "string") m.bio = cutText(p.me.bio.trim(), TEXT_LIMITS.aiAbout);
        if (m.handle || m.id) me = m;
      }
    }
    const u = [];
    for (const x of Array.isArray(p.u) ? p.u : []) {
      if (!isObj(x) || !isHandle(x.handle)) continue;
      if (x.followers != null && !isNonNegInt(x.followers)) continue;
      if (x.followingCount != null && !isNonNegInt(x.followingCount)) continue;
      const uEntry = {
        handle: x.handle,
        name: str(x.name, 100),
        id: isId(x.id) ? x.id : null,
      };
      // Flags X left out stay out: the caller keeps what it already knows.
      if (typeof x.following === "boolean") uEntry.following = x.following;
      if (typeof x.followedBy === "boolean") uEntry.followedBy = x.followedBy;
      if (isNonNegInt(x.followers)) uEntry.followers = x.followers;
      if (isNonNegInt(x.followingCount)) uEntry.followingCount = x.followingCount;
      u.push(uEntry);
    }
    const v = [];
    for (const x of Array.isArray(p.v) ? p.v : []) {
      if (!isObj(x) || !isId(x.id)) continue;
      if (x.views != null && !isNonNegInt(x.views)) continue;
      if (x.replies != null && !isNonNegInt(x.replies)) continue;
      if (x.author != null && !isHandle(x.author)) continue;
      if (x.authorFollowers != null && !isNonNegInt(x.authorFollowers)) continue;
      if (x.inReplyTo != null && !isId(x.inReplyTo)) continue;
      if (x.likes != null && !isNonNegInt(x.likes)) continue;
      if (x.at != null && !(typeof x.at === "number" && Number.isFinite(x.at) && x.at >= 0)) continue;
      if (x.to != null && !isHandle(x.to)) continue;
      if (x.text != null && typeof x.text !== "string") continue;
      if (x.name != null && typeof x.name !== "string") continue;
      if (x.full != null && typeof x.full !== "string") continue;

      const post = { id: x.id };
      if (isNonNegInt(x.views)) post.views = x.views;
      if (isNonNegInt(x.replies)) post.replies = x.replies;
      if (isHandle(x.author)) post.author = x.author;
      if (isNonNegInt(x.authorFollowers)) post.authorFollowers = x.authorFollowers;
      if (isId(x.inReplyTo)) post.inReplyTo = x.inReplyTo;
      if (isNonNegInt(x.likes)) post.likes = x.likes;
      if (typeof x.at === "number" && Number.isFinite(x.at) && x.at >= 0) post.at = x.at;
      if (isHandle(x.to)) post.to = x.to;
      if (typeof x.text === "string") post.text = chars(x.text).slice(0, MAX_POST_TEXT).join("");
      if (typeof x.name === "string" && x.name) post.name = chars(x.name).slice(0, MAX_POST_NAME).join("");
      if (x.ad === true) post.ad = true;
      if (typeof x.full === "string" && chars(x.full).length > MAX_POST_TEXT) post.full = chars(x.full).slice(0, MAX_TEXT).join("");
      const card = cleanArticleCard(x.article);
      if (card) post.article = card;
      v.push(post);
    }
    const f = (Array.isArray(p.f) ? p.f : [])
      .filter((x) => isObj(x) && isHandle(x.handle) && typeof x.on === "boolean")
      .map((x) => ({ handle: x.handle, name: str(x.name, 100), id: isId(x.id) ? x.id : null, on: x.on }));
    const l = (Array.isArray(p.l) ? p.l : [])
      .filter((x) => isObj(x) && isId(x.id) && typeof x.on === "boolean")
      .map((x) => ({ id: x.id, on: x.on }));
    // Bookmarks: the user's own (on), and posts on the bookmarks page (page: true, always on).
    const b = (Array.isArray(p.b) ? p.b : [])
      .filter((x) => isObj(x) && isId(x.id) && typeof x.on === "boolean" && !(x.page === true && !x.on))
      .map((x) => (x.page === true ? { id: x.id, on: true, page: true } : { id: x.id, on: x.on }));
    const c = [];
    for (const x of Array.isArray(p.c) ? p.c : []) {
      if (!isObj(x)) continue;
      if (x.seen === true) {
        c.push({ seen: true });
      } else if (x.ok === false) {
        c.push({ ok: false });
      } else if (x.shape === "unknown") {
        c.push({ shape: "unknown" });
      } else if (
        x.ok === true &&
        (x.kind === "reply" || x.kind === "post") &&
        typeof x.text === "string" &&
        x.text.length <= MAX_TEXT &&
        (x.to == null || isHandle(x.to)) &&
        (x.inReplyTo == null || isId(x.inReplyTo)) &&
        (x.id == null || isId(x.id)) &&
        (x.at == null || (typeof x.at === "number" && Number.isFinite(x.at)))
      ) {
        const item = {
          ok: true,
          kind: x.kind,
          text: x.text,
          to: isHandle(x.to) ? x.to : null,
          inReplyTo: isId(x.inReplyTo) ? x.inReplyTo : null,
        };
        if (isId(x.id)) item.id = x.id;
        if (typeof x.at === "number" && Number.isFinite(x.at)) item.at = x.at;
        c.push(item);
      }
    }
    const n = [];
    const INBOUND_KINDS = ["like", "reply", "quote", "mention"];
    for (const x of Array.isArray(p.n) ? p.n : []) {
      if (!isObj(x) || !INBOUND_KINDS.includes(x.kind)) continue;
      if (!isObj(x.from) || !isHandle(x.from.handle)) continue;
      if (typeof x.key !== "string" || !INBOUND_KEY.test(x.key)) continue;
      n.push({
        kind: x.kind,
        from: {
          handle: x.from.handle,
          id: isId(x.from.id) ? x.from.id : null,
          name: str(x.from.name, 100),
        },
        key: x.key,
        at: num(x.at, Date.now()),
      });
    }
    const out = { u, v, f, l, b, c, n, at: num(p.at, Date.now()) };
    if (me) out.me = me;
    // Article bodies from the answer to the user opening an article (page-hook collectArticleBody).
    const ab = [];
    for (const x of Array.isArray(p.ab) ? p.ab : []) {
      const body = isObj(x) && isId(x.id) ? cleanBody(x.b) : null;
      if (body) ab.push({ id: x.id, b: body });
    }
    if (ab.length) out.ab = ab;
    return out;
  }

  function partWithDefaults(part, v) {
    const def = DEFAULTS[part];
    if (Array.isArray(def)) return Array.isArray(v) ? v : [];
    if (part === "settings") return cleanSettings(v);
    if (part === "relMeta") {
      const r = isObj(v) ? v : {};
      return {
        ...def,
        ...r,
        me: cleanMe(r.me),
      };
    }
    if (part === "pace") return cleanPace(v);
    if (part === "keys") return isObj(v) ? v : {};
    if (part === "notes") return isObj(v) ? v : {};
    if (part === "mine") return cleanMine(v);
    if (part === "saved") return cleanSaved(v);
    if (part === "hot") return cleanHot(v);
    return v || {};
  }

  function withDefaults(s) {
    s = s || {};
    const out = {};
    for (const part of PARTS) out[part] = partWithDefaults(part, s[part]);
    return out;
  }

  // Runs once per page, before any read or write.
  // v1 -> v2: split the single "xh" object into one key per part.
  // v2 -> v3: collapse tripled sent history entries.
  // v3 -> v4: move settings.targets into keys.
  // v4 -> v5: give mutuals stored before unfollow detection their mAt.
  // v5 -> v6: preserve the hidden AI toolbar for users who already configured AI.
  // A run that failed is forgotten, so the next read or write tries again instead of failing until reload.
  let migrated = null;
  function migrate() {
    if (migrated) return migrated;
    const run = (async () => {
      const r = await chrome.storage.local.get([VERSION_KEY, LEGACY_KEY]);
      let v = r[VERSION_KEY] || 0;
      if (v >= VERSION) return;
      if (r[LEGACY_KEY]) {
        const legacy = r[LEGACY_KEY];
        const old = withDefaults(legacy);
        if (legacy.settings && Array.isArray(legacy.settings.targets)) {
          old.settings.targets = legacy.settings.targets;
        }
        const out = { [VERSION_KEY]: 2 };
        for (const part of PARTS) out[keyOf(part)] = old[part];
        if (old.settings.targets) out[keyOf("settings")].targets = old.settings.targets;
        await chrome.storage.local.set(out);
        await chrome.storage.local.remove(LEGACY_KEY);
        v = 2;
      }
      if (v < 3) {
        const sr = await chrome.storage.local.get(keyOf("sent"));
        const out = { [VERSION_KEY]: 3 };
        if (Array.isArray(sr[keyOf("sent")])) {
          out[keyOf("sent")] = sr[keyOf("sent")].map((x) =>
            isObj(x) && typeof x.text === "string" ? { ...x, text: untriple(x.text) } : x
          );
        }
        await chrome.storage.local.set(out);
        v = 3;
      }
      if (v < 4) {
        const sr = await chrome.storage.local.get([keyOf("settings"), keyOf("keys")]);
        const settings = isObj(sr[keyOf("settings")]) ? sr[keyOf("settings")] : {};
        const keys = isObj(sr[keyOf("keys")]) ? sr[keyOf("keys")] : {};
        const now = Date.now();
        if (Array.isArray(settings.targets)) {
          for (const h of settings.targets) {
            if (isHandle(h)) {
              const lower = h.toLowerCase();
              if (!keys[lower]) {
                keys[lower] = { h, t: now };
              }
            }
          }
          delete settings.targets;
        }
        capKeys(keys);
        await chrome.storage.local.set({
          [VERSION_KEY]: 4,
          [keyOf("settings")]: settings,
          [keyOf("keys")]: keys,
        });
      }
      if (v < 5) {
        // Unfollow detection only trusts mAt. A mutual stored before it existed was last seen mutual at its t.
        const sr = await chrome.storage.local.get(keyOf("rel"));
        const rel = sr[keyOf("rel")];
        const out = { [VERSION_KEY]: 5 };
        let changed = false;
        for (const r of Object.values(isObj(rel) ? rel : {})) {
          if (isObj(r) && r.f === true && r.fb === true && r.mAt == null) {
            r.mAt = isNonNegInt(r.t) ? r.t : 0;
            changed = true;
          }
        }
        if (changed) out[keyOf("rel")] = rel;
        await chrome.storage.local.set(out);
      }
      if (v < 6) {
        const sr = await chrome.storage.local.get(keyOf("settings"));
        const settings = isObj(sr[keyOf("settings")]) ? sr[keyOf("settings")] : {};
        const out = { [VERSION_KEY]: 6 };
        // Only inspect key presence: this migration also runs in content scripts.
        if (settings.aiEnabled === true || await chrome.storage.local.getBytesInUse("xh:aiKey") > 0) {
          out[keyOf("settings")] = { ...settings, aiConfigured: true };
        }
        await chrome.storage.local.set(out);
      }
    })();
    migrated = run;
    run.catch(() => {
      if (migrated === run) migrated = null;
    });
    return run;
  }

  async function read(parts) {
    await migrate();
    const r = await chrome.storage.local.get(parts.map(keyOf));
    const s = {};
    for (const part of parts) s[part] = partWithDefaults(part, r[keyOf(part)]);
    return s;
  }

  async function get() {
    return withDefaults(await read(PARTS));
  }

  // update(parts, fn): reads only `parts`, lets fn change them, writes only them back.
  // Touching a part that was not listed throws, so a missing name shows up in tests instead of losing data.
  // update(fn) without parts still works and rewrites everything; use it only where every part may change.
  // readOnly: parts fn may read, as stored when it runs, but that are not written back (e.g. a switch or a clear
  // time that decides whether the write still applies).
  // Writes are serialized within this page so quick clicks don't overwrite each other.
  // fn may return NO_WRITE to leave storage untouched (updateClearable: nothing to apply).
  let chain = Promise.resolve();
  const NO_WRITE = Symbol("no write");
  function update(parts, fn, readOnly = []) {
    if (typeof parts === "function") [parts, fn] = [PARTS, parts];
    const unknown = [...parts, ...readOnly].filter((p) => !PARTS.includes(p));
    if (unknown.length) throw new Error(`store.update: unknown part ${unknown.join(", ")}`);
    const next = chain.then(async () => {
      const s = await read([...new Set([...parts, ...readOnly])]);
      const guarded = new Proxy(s, {
        get(target, k) {
          if (PARTS.includes(k) && !parts.includes(k) && !readOnly.includes(k)) throw new Error(`store.update: "${k}" not in [${parts}]`);
          return target[k];
        },
      });
      if (fn(guarded) === NO_WRITE) return s;
      if (s.sent && s.sent.length > MAX_SENT) s.sent = s.sent.slice(-MAX_SENT);
      if (s.rel) capRel(s.rel);
      if (s.replied) capReplied(s.replied);
      if (s.inSeen) capInSeen(s.inSeen);
      if (s.pace) {
        if (Array.isArray(s.pace.follows) && s.pace.follows.length > MAX_PACE) {
          s.pace.follows = s.pace.follows.slice(-MAX_PACE);
        }
        if (Array.isArray(s.pace.unfollows) && s.pace.unfollows.length > MAX_PACE) {
          s.pace.unfollows = s.pace.unfollows.slice(-MAX_PACE);
        }
      }
      if (s.keys) capKeys(s.keys);
      if (s.mine) capMine(s.mine);
      if (s.saved) capSaved(s.saved);
      if (s.hot) capHot(s.hot);
      const out = {};
      for (const part of parts) out[keyOf(part)] = s[part];
      await chrome.storage.local.set(out);
      return s;
    });
    chain = next.catch(() => {}); // one failed update must not block the ones after it
    return next;
  }

  // Writes a batch queued in a page to a list Options can clear (saved, hot). batch: [[id, queuedAt, data]];
  // keys: { on: the feature's switch, cleared: the setting holding the last clear time }; apply(s, id, data)
  // changes s[part] for one item. Items queued before the clear time are skipped, and nothing is written while
  // switched off or when no item applies. chrome.storage has no transactions, so a clear from another page can
  // also land between this write's read and its write, and the write puts back the whole list it read: afterwards
  // the clear time is read again and, after a newer clear, every entry this write left is removed (batch items
  // queued after that clear excepted), each only if nothing changed it since.
  // shortcut: an identical entry another page writes after the clear, inside that window, is removed too; it comes
  // back the next time that page sees the post.
  async function updateClearable(part, keys, batch, apply) {
    const valid = (c) => c > 0 && c <= Date.now();
    let seenClear = 0;
    let applied = 0;
    const s = await update([part], (s) => {
      if (!s.settings[keys.on]) return NO_WRITE;
      seenClear = s.settings[keys.cleared];
      for (const [id, at, data] of batch) {
        if (valid(seenClear) && at <= seenClear) continue;
        apply(s, id, data);
        applied++;
      }
      return applied ? undefined : NO_WRITE;
    }, ["settings"]);
    if (!applied) return;
    const cleared = (await read(["settings"])).settings[keys.cleared];
    if (cleared === seenClear || !valid(cleared)) return;
    const fresh = new Set(batch.filter(([, at]) => at > cleared).map(([id]) => id));
    const written = new Map();
    for (const [id, v] of Object.entries(s[part])) if (!fresh.has(id)) written.set(id, JSON.stringify(v));
    if (!written.size) return;
    await update([part], (s) => {
      for (const [id, json] of written) if (s[part][id] && JSON.stringify(s[part][id]) === json) delete s[part][id];
    });
  }

  // Whole texts and article bodies of saved posts (xh:savedFull), only for posts still saved.
  async function readSavedFull() {
    const [s, r] = await Promise.all([read(["saved"]), chrome.storage.local.get(FULL_KEY)]);
    return cleanSavedFull(r[FULL_KEY], s.saved);
  }

  // Writes whole texts and bodies queued in a page. batch: [[id, queuedAt, data]]; apply(full, id, data) changes
  // full[id] and returns true when it did. Like updateClearable: nothing while saved posts are off, items queued
  // before the last clear are skipped, only posts still in the library get an entry. Entries of posts no longer
  // saved are dropped and the budget applied on every call, so an empty batch is a sweep. The whole key is
  // written back, so in the extension every writer of it runs in the service worker, on this one queue: X tabs'
  // writes, importSavedFull, clearSaved and reset. Items queued before the last clear are skipped (a tab keeps
  // each item's first queued time). The clear time is read again before the write and the sweep after it stay
  // as a second line for writers outside the extension's pages (tests, a future caller).
  function updateSavedFull(batch, apply) {
    const valid = (c) => c > 0 && c <= Date.now();
    const sweep = async () => {
      const [s, r] = await Promise.all([read(["saved"]), chrome.storage.local.get(FULL_KEY)]);
      const full = isObj(r[FULL_KEY]) ? r[FULL_KEY] : {};
      if (trimFull(full, s.saved)) await chrome.storage.local.set({ [FULL_KEY]: full });
    };
    // Resolves to the ids whose item is now stored (written, or already there unchanged), so a page marks only
    // those as kept; skipped items are not.
    const next = chain.then(async () => {
      const [s, r] = await Promise.all([read(["settings", "saved"]), chrome.storage.local.get(FULL_KEY)]);
      if (!s.settings.savedPosts) return [];
      const seenClear = s.settings.savedClearedAt;
      const full = isObj(r[FULL_KEY]) ? r[FULL_KEY] : {};
      const keep = new Set();
      const stored = new Set();
      let changed = false;
      for (const [id, at, data] of batch) {
        if ((valid(seenClear) && at <= seenClear) || !isId(id) || !s.saved[id]) continue;
        if (apply(full, id, data)) {
          changed = true;
          keep.add(id);
          stored.add(id);
        } else if (full[id]) stored.add(id);
      }
      if (trimFull(full, s.saved, keep)) changed = true;
      for (const id of stored) if (!full[id]) stored.delete(id); // dropped again by the budget
      if (!changed) return [...stored];
      if ((await read(["settings"])).settings.savedClearedAt !== seenClear) return [];
      await chrome.storage.local.set({ [FULL_KEY]: full });
      const cleared = (await read(["settings"])).settings.savedClearedAt;
      if (cleared !== seenClear && valid(cleared)) {
        await sweep();
        return [];
      }
      return [...stored];
    });
    chain = next.catch(() => {});
    return next;
  }

  // One queued item of a page: keeps a new whole text or body for the post; false when nothing changed.
  function applyFullItem(full, id, e) {
    if (!isObj(e)) return false;
    const prev = isObj(full[id]) ? full[id] : {};
    const next = { ...prev };
    if (typeof e.x === "string" && e.x !== prev.x) next.x = e.x;
    if (Array.isArray(e.b) && JSON.stringify(e.b) !== JSON.stringify(prev.b)) next.b = e.b;
    if (next.x === prev.x && next.b === prev.b) return false;
    const clean = cleanSavedFullRecord({ ...next, k: Date.now() });
    if (!clean) return false;
    full[id] = clean;
    return true;
  }

  // The whole texts of an imported file, after replaceAll wrote the rest (and emptied this key). In the extension
  // this runs in the service worker, behind the writes X tabs sent there before the import.
  function importSavedFull(raw) {
    const next = chain.then(async () => {
      const s = await read(["saved"]);
      await chrome.storage.local.set({ [FULL_KEY]: cleanSavedFull(raw, s.saved) });
    });
    chain = next.catch(() => {});
    return next;
  }

  // Options → Clear saved posts: the library, its whole texts and the clear time in one storage change, so open
  // X tabs drop saves still waiting.
  function clearSaved() {
    const next = chain.then(async () => {
      const s = await read(["settings"]);
      s.settings.savedClearedAt = Date.now();
      await chrome.storage.local.set({ [keyOf("settings")]: s.settings, [keyOf("saved")]: {}, [FULL_KEY]: {} });
    });
    chain = next.catch(() => {});
    return next;
  }

  function today(s) {
    const k = dayKey();
    return (s.days[k] = s.days[k] || { likes: 0, replies: 0, posts: 0, follows: 0, unfollows: 0, seconds: 0 });
  }

  function person(s, handle) {
    const h = handle.toLowerCase();
    return (s.people[h] = s.people[h] || { likes: 0, replies: 0, last: 0 });
  }

  // cb gets the full state after any part changes, in this page or another one.
  function onChange(cb) {
    let state = null;
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== "local") return;
      const changed = Object.keys(changes).map(partOf).filter(Boolean);
      if (!changed.length) return;
      if (!state) state = await get();
      else for (const part of changed) state[part] = partWithDefaults(part, changes[keyOf(part)].newValue);
      cb(withDefaults(state));
    });
  }

  async function replaceAll(data) {
    await migrate();
    const s = cleanState(data);
    // Import never grants consent to send text, and cannot replace the separate credential.
    s.settings.aiEnabled = false;
    // An import replaces the library: saves still waiting in open tabs are dropped. Never a time from the file.
    s.settings.savedClearedAt = Date.now();
    s.settings.hotClearedAt = s.settings.savedClearedAt; // same for hot posts waiting to be written
    // A rating line the user already closed stays closed, even if the imported file is older.
    const cur = await chrome.storage.local.get(keyOf("settings"));
    if (isObj(cur[keyOf("settings")]) && cur[keyOf("settings")].rateAskDone === true) s.settings.rateAskDone = true;
    // Whole texts are written afterwards by importSavedFull, in the service worker that also writes X tabs'
    // whole texts, so a write a tab prepared before this import can't land over the imported ones.
    const out = { [VERSION_KEY]: VERSION, [FULL_KEY]: {} };
    for (const part of PARTS) out[keyOf(part)] = s[part];
    await chrome.storage.local.set(out);
  }

  // Deletes everything. The first write empties the saved and hot posts and sets settings.savedClearedAt and
  // hotClearedAt in one storage change, so open X tabs drop posts still waiting before they could write them
  // back; settings stay as defaults with only those times.
  // In the extension this runs in the service worker, on the same queue as the whole texts' writes.
  function reset() {
    const next = chain.then(resetNow);
    chain = next.catch(() => {});
    return next;
  }

  async function resetNow() {
    const now = Date.now();
    await chrome.storage.local.set({
      [keyOf("settings")]: { ...DEFAULTS.settings, savedClearedAt: now, hotClearedAt: now },
      [keyOf("saved")]: {},
      [FULL_KEY]: {},
      [keyOf("hot")]: {},
    });
    const rest = PARTS.filter((p) => p !== "settings").map(keyOf);
    await chrome.storage.local.remove([...rest, FULL_KEY, VERSION_KEY, LEGACY_KEY, "xh:aiKey", "xh:account"]);
  }

  // Accounts followed by the user that do not follow back.
  // Returns [[handle, relEntry], ...] sorted alphabetically by handle.
  function notFollowingBack(rel, meHandle) {
    if (!isObj(rel)) return [];
    const me = typeof meHandle === "string" ? meHandle.trim().toLowerCase().replace(/^@/, "") : "";
    const rows = [];
    for (const [h, r] of Object.entries(rel)) {
      if (!isObj(r) || !r.f || r.fb) continue;
      if (!isHandle(h) || h.toLowerCase() === me) continue;
      rows.push([h, r]);
    }
    return rows.sort(([a], [b]) => a.localeCompare(b));
  }

  // Key accounts sorted by last interaction time ascending (quietest first).
  // Returns [{ h, entry, youLast, themLast, latest, isQuiet }, ...].
  function quietKeys(keys, people, quietDays = 14, now = Date.now()) {
    if (!isObj(keys)) return [];
    const pTable = isObj(people) ? people : {};
    const days = num(quietDays) > 0 ? quietDays : 14;
    const n = num(now, Date.now());
    const quietThresholdMs = days * 86400000;

    const rows = [];
    for (const [h, entry] of Object.entries(keys)) {
      if (!isHandle(h)) continue;
      const cleanEntry = isObj(entry) ? entry : { h, t: 0 };
      const p = pTable[h.toLowerCase()];
      const youLast = num(p && p.last);
      const themLast = num(p && p.in && p.in.last);
      const latest = Math.max(youLast, themLast);
      const isQuiet = !latest || n - latest >= quietThresholdMs;
      rows.push({ h, entry: cleanEntry, youLast, themLast, latest, isQuiet });
    }

    rows.sort((a, b) => {
      if (a.latest !== b.latest) return a.latest - b.latest;
      return a.h.localeCompare(b.h);
    });

    return rows;
  }

  // Background tint level (step 0..8) for two-way interaction strength.
  // shared = min(you, them); fades with time since the latest interaction.
  function tintLevel(person, settings, now = Date.now()) {
    if (!isObj(person)) return 0;
    const count = (n) => Math.max(0, num(n));
    const you = count(person.likes) + count(person.replies);
    const inbound = isObj(person.in) ? person.in : null;
    const them = inbound ? count(inbound.likes) + count(inbound.replies) + count(inbound.quotes) + count(inbound.mentions) : 0;
    const shared = Math.min(you, them);
    if (shared <= 0) return 0;

    const full = Math.min(500, Math.max(2, num(isObj(settings) && settings.tintFull, 20)));
    const depth = Math.min(1, Math.log(1 + shared) / Math.log(1 + full));

    const half = Math.min(365, Math.max(1, num(isObj(settings) && settings.tintHalfLife, 30)));

    const n = num(now, Date.now());
    const latest = Math.max(count(person.last), inbound ? count(inbound.last) : 0);

    const elapsed = Math.max(0, n - latest);
    const fade = Math.pow(0.5, elapsed / (half * 86400000));

    return Math.min(8, Math.max(0, Math.round(depth * fade * 8)));
  }

  XH.store = { PARTS, DEFAULTS, SETTING_RANGES, TEXT_LIMITS, cutText, clampSetting, MAX_REPLIED, MAX_IN_SEEN, MAX_PACE, MAX_KEYS, MAX_NOTES, MAX_MINE, MAX_NOTE_TEXT, MAX_NOTE_TAGS, MAX_TAG_LEN, NOTE_STATUS, ACTIVE_MS, countsTime, RATE_ASK_DAYS, shouldAskRating, replyPace, dayKey, get, update, updateClearable, today, person, onChange, replaceAll, reset, isHandle, isId, isNonNegInt, cleanRelations, nextRel, relAfterFriendship, untriple, prunePace, cleanNote, saveNote, renameNote, notFollowingBack, quietKeys, tintLevel, cleanRelEntry, cleanMine, cleanMineRecord, capMine, trimMine: capMine, MAX_SAVED, MAX_POST_TEXT, MAX_POST_NAME, cleanSaved, cleanSavedRecord, cleanPostCopy, capSaved, FULL_KEY, FULL_BUDGET, MAX_BODY_CHARS, MAX_BODY_BLOCKS, cleanArticleCard, cleanBody, cleanSavedFullRecord, cleanSavedFull, fullSize, trimFull, readSavedFull, updateSavedFull, applyFullItem, importSavedFull, clearSaved, MAX_HOT, HOT_KEEP_MS, cleanHot, cleanHotRecord, capHot };
})();
