// Xhandy content script.
// It reads the page and shows hints. Only explicit AI candidate selection inserts text.
// It never clicks, sends, likes or follows on the user's behalf. The follow assistant
// only finds and focuses X's own Follow button; the user presses Enter.
(function () {
  const XH = globalThis.XH;
  const { store, sim, t } = XH;

  // Posts themselves are found by XH.posts (src/lib/posts.js), which also works when X drops the post's data-testid.
  const MODERN_TEXTAREA = 'textarea[aria-multiline="true"][aria-autocomplete="list"]';
  const MODERN_EDITOR = `form ${MODERN_TEXTAREA}`;
  const SEL = {
    editor: `[data-testid^="tweetTextarea_"][contenteditable="true"], ${MODERN_EDITOR}`,
    dialog: '[role="dialog"]',
    userName: '[data-testid="User-Name"]',
    like: '[data-testid="like"], button[aria-pressed="false"]:is([aria-label="Like" i], [aria-label$=" Like" i], [aria-label="点赞"], [aria-label$="。点赞"], [aria-label="喜欢"], [aria-label$="。喜欢"], [aria-label="喜歡"], [aria-label$="。喜歡"], [aria-label="讚"], [aria-label$="。讚"])',
    unlike: '[data-testid="unlike"], button[aria-pressed="true"]:is([aria-label="Liked" i], [aria-label$=" Liked" i], [aria-label="Unlike" i], [aria-label$=" Unlike" i], [aria-label="已点赞"], [aria-label$="。已点赞"], [aria-label="已喜欢"], [aria-label$="。已喜欢"], [aria-label="已喜歡"], [aria-label$="。已喜歡"], [aria-label="已按讚"], [aria-label$="。已按讚"])',
    reply: '[data-testid="reply"], a[href^="/compose/post?in_reply_to="]',
    // Legacy Draft.js send buttons; modern <form><textarea> send buttons are resolved by XH.modernSendButton.
    send: '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]',
    textarea: `[data-testid^="tweetTextarea_"], ${MODERN_EDITOR}`,
    followBtn: '[data-testid$="-follow"], button:is([aria-label^="Follow @" i], [aria-label^="关注 @"], [aria-label^="跟隨 @"], [aria-label^="追蹤 @"])',
    unfollowBtn: '[data-testid$="-unfollow"], button:is([aria-label^="Following @" i], [aria-label^="Unfollow @" i], [aria-label^="正在关注 @"], [aria-label^="取消关注 @"], [aria-label^="正在跟隨 @"], [aria-label^="取消跟隨 @"], [aria-label^="正在追蹤 @"], [aria-label^="取消追蹤 @"])',
    profileLink: 'a[data-testid="AppTabBar_Profile_Link"], nav a[aria-label="Profile"], nav a[aria-label="个人资料"], nav a[aria-label="個人資料"]',
    profileName: '[data-testid="UserName"]',
    bio: '[data-testid="UserDescription"]', // the profile's bio, read on the user's own profile
    tweetText: '[data-testid="tweetText"]',
    postText: "div[lang]", // a post's text when its data-testid is missing: X marks the text's language
  };
  const postOf = XH.posts.of;
  const findPosts = XH.posts.find;

  let S = null; // cached state
  const views = new Map(); // post id -> { n: views, at: when X reported it }; memory only
  const replyCounts = new Map(); // post id -> replies count; memory only
  const authorFollowers = new Map(); // post id -> author followers count; memory only
  const handleFollowers = new Map(); // handle (lowercase) -> author followers count; memory only
  const postTimes = new Map(); // post id -> created_at (ms); memory only
  const postAuthors = new Map(); // post id -> author handle; memory only
  const postCopies = new Map(); // post id -> { n?, x?, l?, reply?, ad?, a? } (name, text, likes, article card); memory only
  // Whole texts and article bodies, for saving a bookmarked post whole (xh:savedFull). Few and recent: a long text
  // is seen in the timeline shortly before it is bookmarked, a body when the user is reading that article.
  const longTexts = new Map(); // post id -> whole text longer than the preview; memory only
  const recentBodies = new Map(); // post id -> article body [[kind, text]]; memory only
  const MAX_LONG_TEXTS = 200;
  const MAX_RECENT_BODIES = 5;
  const MAX_VIEWS = 5000;
  // Memory-only maps stay in arrival order: setting a key moves it to the end, and the oldest go first.
  function remember(map, key, value) {
    map.delete(key);
    map.set(key, value);
  }
  function trim(map, max = MAX_VIEWS) {
    for (const k of map.keys()) {
      if (map.size <= max) break;
      map.delete(k);
    }
  }
  let pendingReply = null; // { handle, t } set when the user clicks a reply button
  let lastSendAt = 0;
  let lastSendText = "";

  // ---------- helpers ----------

  function tweetInfo(article) {
    const anchor = XH.posts.ownLink(article);
    if (!anchor) return null;
    const href = anchor.getAttribute("href");
    if (!href) return null;
    const parts = new URL(href, location.origin).pathname.split("/");
    const i = parts.indexOf("status");
    if (i < 1 || !store.isHandle(parts[i - 1])) return null;
    const id = parts[i + 1];
    const timeEl = anchor.querySelector("time");
    const markupTime = timeEl ? Date.parse(timeEl.getAttribute("datetime")) : NaN;
    const hookTime = postTimes.get(id);
    const time = Number.isFinite(markupTime)
      ? markupTime
      : Number.isFinite(hookTime)
      ? hookTime
      : XH.posts.snowflakeTime(id);
    return {
      handle: parts[i - 1],
      id,
      time,
      anchor,
    };
  }

  function pageStatusAuthor() {
    const m = location.pathname.match(/^\/([^/]+)\/status\/\d+/);
    return m ? m[1] : null;
  }

  // h:mm, like a clock, so the stats bar keeps a steady width.
  function fmtDuration(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${h}:${String(m).padStart(2, "0")}`;
  }

  // Views per hour since posting, from the count X sent with the post. Posts under 30 min old
  // count as 30 min so a handful of early views doesn't look like a spike.
  function viewsPerHour(info) {
    const v = views.get(info.id);
    if (!v || !info.time) return null;
    const hours = Math.max(0.5, (v.at - info.time) / 3600000);
    return v.n / hours;
  }

  // ---------- post badges: age, heat, past interactions, key accounts, notes ----------

  function toggleKeyAccount(handle, showToast = false) {
    if (!handle || !store.isHandle(handle)) return;
    const h = handle.toLowerCase();
    store.update(["keys"], (s) => {
      if (!s.keys) s.keys = {};
      const exists = !!s.keys[h];
      if (exists) {
        delete s.keys[h];
      } else {
        s.keys[h] = { h: handle, t: Date.now() };
      }
      if (showToast) {
        toast(t(exists ? "key_done_remove" : "key_done_add", { h: handle }), exists ? "warn" : "ok");
      }
    });
  }

  function handleAltS() {
    const article = postOf(document.activeElement);
    const info = article && tweetInfo(article);
    if (!info) return toast(t("key_pick"), "warn");
    if (isMe(info.handle)) return;
    toggleKeyAccount(info.handle, true);
  }

  const SYSTEM_PATHS = new Set([
    "home", "explore", "search", "notifications", "messages", "i", "settings", "compose", "login", "logout"
  ]);

  function profileHandleFromUrl() {
    const parts = location.pathname.split("/").filter(Boolean);
    if (!parts.length) return null;
    const first = parts[0];
    if (SYSTEM_PATHS.has(first.toLowerCase())) return null;
    if (!store.isHandle(first)) return null;
    return first;
  }

  function findProfileHeaderName(handle) {
    const list = document.querySelectorAll(SEL.profileName);
    const expected = "@" + handle.toLowerCase();
    for (const el of list) {
      if (postOf(el)) continue;
      const text = (el.textContent || "").toLowerCase();
      // @jack must not match @jackson (X keeps the old header for a moment after switching profiles).
      const at = text.indexOf(expected);
      if (at >= 0 && !/[a-z0-9_]/.test(text.charAt(at + expected.length))) return el;
    }
    return null;
  }

  // The profile owner's own Follow / Following button, never one in a post, hover card or "Who to follow".
  function findProfileFollowButton(handle) {
    const b = findFollowButton(handle);
    return b && !postOf(b) && !b.closest('[role="tooltip"], [data-testid="HoverCard"], [data-testid="sidebarColumn"], aside') ? b : null;
  }

  function findProfileFallbackArea(handle) {
    const userActions = document.querySelector(
      '[data-testid="primaryColumn"] [data-testid="userActions"], [data-testid="userActions"]'
    );
    if (userActions && !postOf(userActions) && !userActions.closest('[data-testid="HoverCard"]')) {
      return { el: userActions, position: "before" };
    }
    const nameEl = findProfileHeaderName(handle);
    if (nameEl) {
      const header = nameEl.closest("header") || nameEl.parentNode;
      return { el: header, position: "append" };
    }
    return null;
  }

  // One of Xhandy's profile buttons. The one already there is kept when it is for this account and in
  // place; otherwise it is removed and a new one made, which the caller puts on the page.
  function profileButton(existing, { cls, icon, text, label, handle, inPlace, onClick }) {
    if (existing) {
      if (existing.dataset.h === handle.toLowerCase() && inPlace) {
        // Only on a language change: rewriting it every time would wake the page observer, forever.
        if (existing.textContent !== text) existing.replaceChildren(XH.icon(icon, 16), document.createTextNode(text));
        existing.setAttribute("aria-label", label);
        return { btn: existing, created: false };
      }
      existing.remove();
    }
    const btn = document.createElement("button");
    btn.className = cls;
    btn.type = "button";
    btn.dataset.h = handle.toLowerCase();
    btn.replaceChildren(XH.icon(icon, 16), document.createTextNode(text));
    btn.setAttribute("aria-label", label);
    btn.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick(e);
      },
      true
    );
    return { btn, created: true };
  }

  function updateProfileButtons() {
    const existingTop = document.querySelector("button.xh-top");
    const existingNote = document.querySelector("button.xh-note-btn");
    const showTop = !!(S && S.settings && S.settings.topPosts);
    const showNote = !!(S && S.settings && S.settings.localNotes);
    const removeBoth = () => {
      if (existingTop) existingTop.remove();
      if (existingNote) existingNote.remove();
    };

    const handle = profileHandleFromUrl();
    if (!handle || isMe(handle) || document.querySelector('[data-testid="editProfileButton"]')) return removeBoth();

    // Before X's Follow button when there is one, else before the profile's action buttons or in its header.
    let target = findProfileFollowButton(handle);
    let insertBefore = true;
    // Modern X wraps the profile Follow button in span.inline-grid; place ours outside that wrapper.
    if (target?.parentElement?.matches("span.inline-grid")) target = target.parentElement;
    if (!target) {
      const fallback = findProfileFallbackArea(handle);
      if (!fallback) return removeBoth();
      target = fallback.el;
      insertBefore = fallback.position === "before";
    }
    const place = (btn) => (insertBefore ? target.before(btn) : target.appendChild(btn));

    let topBtn = null;
    if (!showTop) {
      if (existingTop) existingTop.remove();
    } else {
      const top = profileButton(existingTop, {
        cls: "xh-top",
        icon: "flame",
        text: t("top_btn"),
        label: t("top_label", { h: handle }),
        handle,
        inPlace:
          !!existingTop &&
          (insertBefore
            ? existingTop.nextSibling === target || (existingNote && existingTop.nextSibling === existingNote)
            : existingTop.parentNode === target),
        onClick: () => location.assign(XH.topPosts.topPostsUrl(handle, handleFollowers.get(handle.toLowerCase()))),
      });
      topBtn = top.btn;
      if (top.created) place(topBtn);
    }

    if (!showNote) {
      if (existingNote) existingNote.remove();
      return;
    }
    const note = profileButton(existingNote, {
      cls: "xh-note-btn",
      icon: "note",
      text: t("note_btn"),
      label: t("note_title") + " @" + handle,
      handle,
      inPlace:
        !!existingNote &&
        (topBtn
          ? existingNote.previousElementSibling === topBtn
          : insertBefore
          ? existingNote.nextSibling === target
          : existingNote.parentNode === target),
      onClick: () => openNoteEditor(handle),
    });
    if (note.created) {
      if (topBtn) topBtn.after(note.btn);
      else place(note.btn);
    }
  }

  let noteEditorEl = null;

  function closeNoteEditor() {
    if (noteEditorEl) {
      noteEditorEl.remove();
      noteEditorEl = null;
    }
  }

  function openNoteEditor(handle) {
    if (!handle) return;
    closeNoteEditor();
    if (!S || !S.settings || !S.settings.localNotes) return;

    const lower = handle.toLowerCase();
    const existingNote = (S.notes && S.notes[lower]) || null;
    let selectedStatus = existingNote && existingNote.s ? existingNote.s : null;
    let currentTags = Array.isArray(existingNote?.tags) ? [...existingNote.tags] : [];

    const pop = document.createElement("div");
    pop.className = "xh-note";
    pop.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") closeNoteEditor();
    });
    pop.addEventListener("keyup", (e) => e.stopPropagation());
    pop.addEventListener("keypress", (e) => e.stopPropagation());

    const header = document.createElement("div");
    header.className = "xh-note-header";
    const userTitle = document.createElement("div");
    userTitle.className = "xh-note-user";
    userTitle.textContent = "@" + handle;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "xh-note-close";
    closeBtn.textContent = "×";
    closeBtn.setAttribute("aria-label", t("note_close"));
    closeBtn.addEventListener("click", () => closeNoteEditor());
    header.appendChild(userTitle);
    header.appendChild(closeBtn);
    pop.appendChild(header);

    const statusesDiv = document.createElement("div");
    statusesDiv.className = "xh-note-statuses";
    const statusBtns = [];
    for (const st of XH.store.NOTE_STATUS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "xh-note-status";
      btn.dataset.s = st;
      btn.textContent = t("note_s_" + st);
      btn.setAttribute("aria-pressed", selectedStatus === st ? "true" : "false");
      btn.addEventListener("click", () => {
        if (selectedStatus === st) {
          selectedStatus = null;
        } else {
          selectedStatus = st;
        }
        statusBtns.forEach((b) => {
          b.setAttribute("aria-pressed", b.dataset.s === selectedStatus ? "true" : "false");
        });
      });
      statusBtns.push(btn);
      statusesDiv.appendChild(btn);
    }
    pop.appendChild(statusesDiv);

    const tagsWrap = document.createElement("div");
    tagsWrap.className = "xh-note-tags-wrap";
    const tagsList = document.createElement("div");
    tagsList.className = "xh-note-tags";

    const tagInput = document.createElement("input");
    tagInput.type = "text";
    tagInput.className = "xh-note-tag";
    tagInput.placeholder = t("note_tag_ph");

    const tagHint = document.createElement("div");
    tagHint.className = "xh-note-tag-hint";
    tagHint.hidden = true;
    tagHint.textContent = t("note_tag_hint");

    function renderTags() {
      tagsList.replaceChildren(
        ...currentTags.map((tag, idx) => {
          const chip = document.createElement("span");
          chip.className = "xh-note-tag-chip";
          chip.textContent = tag;
          const del = document.createElement("button");
          del.type = "button";
          del.className = "xh-note-tag-del";
          del.textContent = "×";
          del.addEventListener("click", () => {
            currentTags.splice(idx, 1);
            renderTags();
          });
          chip.appendChild(del);
          return chip;
        })
      );
    }
    renderTags();

    tagInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        const raw = tagInput.value.trim().replace(/^#+/, "").trim();
        if (!raw) return;
        const chars = Array.from(raw);
        if (currentTags.length >= store.MAX_NOTE_TAGS || chars.length > store.MAX_TAG_LEN) {
          tagHint.hidden = false;
          return;
        }
        if (currentTags.some((t) => t.toLowerCase() === raw.toLowerCase())) {
          tagInput.value = "";
          return;
        }
        tagHint.hidden = true;
        currentTags.push(raw);
        tagInput.value = "";
        renderTags();
      }
    });

    tagsWrap.appendChild(tagsList);
    tagsWrap.appendChild(tagInput);
    tagsWrap.appendChild(tagHint);
    pop.appendChild(tagsWrap);

    const textWrap = document.createElement("div");
    textWrap.className = "xh-note-text-wrap";
    const textarea = document.createElement("textarea");
    textarea.className = "xh-note-text";
    textarea.maxLength = store.MAX_NOTE_TEXT;
    textarea.placeholder = t("note_text_ph");
    textarea.value = existingNote && existingNote.text ? existingNote.text : "";

    const countDiv = document.createElement("div");
    countDiv.className = "xh-note-count";
    const updateCount = () => {
      const len = Array.from(textarea.value).length;
      countDiv.textContent = `${len}/${store.MAX_NOTE_TEXT}`;
    };
    updateCount();
    textarea.addEventListener("input", updateCount);

    textWrap.appendChild(textarea);
    textWrap.appendChild(countDiv);
    pop.appendChild(textWrap);

    const actions = document.createElement("div");
    actions.className = "xh-note-actions";

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "xh-note-del";
    delBtn.textContent = t("note_del");
    delBtn.addEventListener("click", (e) => e.isTrusted && doSave(true));

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "xh-note-save";
    saveBtn.textContent = t("note_save");
    saveBtn.addEventListener("click", (e) => e.isTrusted && doSave(false));

    actions.appendChild(delBtn);
    actions.appendChild(saveBtn);
    pop.appendChild(actions);

    async function doSave(empty) {
      const pending = tagInput.value.trim().replace(/^#+/, "").trim();
      if (!empty && pending && !currentTags.some((x) => x.toLowerCase() === pending.toLowerCase())) currentTags.push(pending);
      const sVal = empty ? null : selectedStatus;
      const tagsVal = empty ? [] : currentTags;
      const textVal = empty ? "" : textarea.value.trim();
      const idVal = (S.rel && S.rel[lower] && S.rel[lower].id) || (existingNote && existingNote.id) || undefined;
      let r;
      await store.update(["notes"], (s) => {
        r = store.saveNote(s.notes, handle, {
          s: sVal,
          tags: tagsVal,
          text: textVal,
          id: idVal,
        });
      });
      if (r && r.reason === "full") {
        toast(t("note_full"), "warn");
        return;
      }
      closeNoteEditor();
      if (r && r.deleted) toast(t("note_deleted"));
      else toast(t("note_saved"));
    }

    document.body.appendChild(pop);
    noteEditorEl = pop;
    textarea.focus();
  }

  // The account the user means: the focused post's author, else the profile in the URL.
  function targetHandle() {
    const article = postOf(document.activeElement);
    const info = article && tweetInfo(article);
    return (info && info.handle) || profileHandleFromUrl();
  }

  function handleAltB() {
    const handle = targetHandle();
    if (!handle) return toast(t("top_pick"), "warn");
    location.assign(XH.topPosts.topPostsUrl(handle, handleFollowers.get(handle.toLowerCase())));
  }

  function handleAltN() {
    const handle = targetHandle();
    if (!handle) return toast(t("note_pick"), "warn");
    if (isMe(handle)) return;
    openNoteEditor(handle);
  }

  function annotate(article) {
    const info = tweetInfo(article);
    if (!info) return;
    const now = Date.now();
    const s = S.settings;
    const p = S.people[info.handle.toLowerCase()];
    const isKey = !!(s.keyAccounts && S.keys && S.keys[info.handle.toLowerCase()]);
    // On the user's own posts, "not following" and interactions with yourself mean nothing.
    const me = myHandle();
    const own = !!me && me.toLowerCase() === info.handle.toLowerCase();

    const step = (!own && s.showTint) ? XH.store.tintLevel(p, s, now) : 0;
    // An attribute, not a class: X rewrites the article's class on hover, which would wipe a class until the
    // next annotate. Touch it only when the step changes; X can reuse the element for another author.
    if (step > 0) {
      if (article.getAttribute("data-xh-tint") !== String(step)) article.setAttribute("data-xh-tint", String(step));
    } else if (article.hasAttribute("data-xh-tint")) {
      article.removeAttribute("data-xh-tint");
    }

    const stale = now - info.time > s.staleHours * 3600 * 1000;
    if (!own && !(S.mine && S.mine[info.id])) considerHot(info, stale, now);

    // Each chip: [kind, text]. Kind picks the colour in content.css.
    const chips = [];
    if (s.showAge) {
      const rate = s.showHeat ? viewsPerHour(info) : null;
      if (stale) {
        const text = rate != null ? t("per_hour", { n: XH.compact(rate) }) + " · " + t("stale") : t("stale");
        chips.push(["stale", text]);
      } else if (rate != null) {
        const heat = rate >= s.heatHot ? "hot" : rate >= s.heatWarm ? "warm" : "age";
        const text = t("per_hour", { n: XH.compact(rate) });
        chips.push([heat, text]);
      }
    }
    // Right after the heat chip: a badge kept in a full name row (see fitQueue) cuts off the end first.
    if (s.showReplied && S.replied && S.replied[info.id]) {
      chips.push(["replied", t("replied")]);
    }
    const rel = !own && s.showRel && S.rel[info.handle.toLowerCase()];
    if (rel && (rel.f || rel.fb)) {
      const key = rel.f && rel.fb ? "mutual" : rel.f ? "following" : "follower";
      const old = now - rel.t > s.relStaleDays * 86400000;
      chips.push(["rel-" + key, t("rel_" + key) + (old ? t("rel_stale") : "")]);
    }
    if (!own && s.localNotes && S.notes) {
      const note = S.notes[info.handle.toLowerCase()];
      if (note) {
        let label = "";
        if (note.s && XH.store.NOTE_STATUS.includes(note.s)) {
          label = t("note_s_" + note.s);
        } else if (Array.isArray(note.tags) && note.tags.length > 0) {
          label = "#" + note.tags[0];
        }
        const title = Array.from(note.text || "").slice(0, 200).join("");
        chips.push(["note", label, title]);
      }
    }
    if (!own && s.showSeen) {
      const ownCount = p ? p.likes + p.replies : 0;
      const inCount = p && p.in ? p.in.likes + p.in.replies + p.in.quotes + p.in.mentions : 0;
      if (s.showInbound && inCount > 0) {
        const latest = Math.max(p?.last || 0, p?.in?.last || 0);
        const days = Math.floor((now - latest) / 86400000);
        const ago = days < 1 ? t("ago_today") : t("ago_days", { n: days });
        chips.push([
          "seen",
          t("interacted_both", { a: ownCount, b: inCount, ago }),
        ]);
      } else if (ownCount > 0) {
        const days = Math.floor((now - p.last) / 86400000);
        chips.push([
          "seen",
          t("interacted", {
            n: ownCount,
            ago: days < 1 ? t("ago_today") : t("ago_days", { n: days }),
          }),
        ]);
      }
    }
    if (s.showReplies) {
      const rep = replyCounts.get(info.id);
      if (typeof rep === "number") {
        const mine = S.relMeta && S.relMeta.me && S.relMeta.me.followers;
        chips.push(["replies", XH.replyChip(rep, own ? undefined : authorFollowers.get(info.id), mine)]);
      }
    }

    const showStar = !!(s.keyAccounts && !own);
    let badge = article.querySelector(":scope .xh-badge");
    if (!chips.length && !showStar) {
      if (badge) badge.remove();
      article.toggleAttribute("data-xh-key", false);
      return;
    }
    const key = JSON.stringify([info.id, chips, isKey, showStar]);
    const host = article.querySelector(SEL.userName) || info.anchor.closest(".x-middot-group") || info.anchor.parentElement;
    let mounted = false;
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "xh-badge";
      host.appendChild(badge);
      mounted = true;
    } else if (badge.dataset.post !== info.id) {
      // X can reuse a post's element for another post: start again in the name row.
      badge.classList.remove("xh-badge-row", "xh-badge-clip");
      host.appendChild(badge);
      mounted = true;
    }
    if (mounted) {
      // Shown in this list before: take the place it had then, so the post is as tall as X remembers it.
      const prev = placements.get(placeKey(info.id));
      if (prev) badge.dataset.lock = prev;
      else delete badge.dataset.lock;
    }
    badge.dataset.post = info.id;
    if (badge.dataset.key !== key) {
      badge.dataset.key = key;
      const nodes = chips.map(([kind, text, title]) => {
        const c = document.createElement("span");
        c.className = "xh-chip xh-" + kind;
        if (kind === "hot") {
          c.append(XH.icon("flame", 12), document.createTextNode(text));
        } else if (kind === "note" && !text) {
          c.append(XH.icon("note", 12));
        } else {
          c.textContent = text;
        }
        if (title) c.title = title;
        return c;
      });
      if (showStar) {
        const star = document.createElement("button");
        star.type = "button";
        star.className = "xh-star";
        star.setAttribute("aria-pressed", isKey ? "true" : "false");
        star.setAttribute("aria-label", t(isKey ? "key_remove" : "key_add"));
        star.append(XH.icon("star", 14));
        star.addEventListener(
          "click",
          (e) => {
            if (!e.isTrusted) return;
            e.preventDefault();
            e.stopPropagation();
            // Read the author when clicked, not when the star was made, in case the element was reused.
            const now = tweetInfo(article);
            if (now) toggleKeyAccount(now.handle);
          },
          true
        );
        nodes.push(star);
      }
      badge.replaceChildren(...nodes);
      if (badge.dataset.lock === "row") placeAsRow(article, badge); // now, before the frame is drawn
      queueFit(article, badge);
    }
    // An attribute, not a class: X rewrites the article's class on hover.
    article.toggleAttribute("data-xh-key", isKey);
  }

  // The post's own text element (not a quoted post's), or null: X's tweetText mark, else the lang-marked text.
  function ownText(article) {
    if (article.matches(XH.posts.LEGACY)) {
      return [...article.querySelectorAll(SEL.tweetText)].find((el) => !el.closest('[role="link"]')) || null;
    }
    // In a quoted post: inside a link box within this post (a box around the whole post doesn't count).
    const quoted = (el) => {
      const b = el.closest('[role="link"]:not(a)');
      return !!b && b !== article && article.contains(b);
    };
    return (
      [...article.querySelectorAll(SEL.tweetText)].find((el) => !quoted(el)) ||
      [...article.querySelectorAll(SEL.postText)].find((el) => !quoted(el) && !el.closest(".xh-badge")) ||
      null
    );
  }

  // Own row: above the post's own text (not a quoted post's), or right below the name row when the post has
  // no text, so the name row's fixed width can't cut it off.
  function placeAsRow(article, badge) {
    if (!badge.isConnected) return;
    badge.classList.add("xh-badge-row");
    const legacy = article.matches(XH.posts.LEGACY);
    const text = ownText(article);
    if (text) {
      if (badge.nextElementSibling !== text) text.before(badge);
      return;
    }
    let name = article.querySelector(SEL.userName);
    if (!name && !legacy) {
      // No name row mark: the header row the post's permalink sits in.
      const anchor = XH.posts.ownLink(article);
      const header = anchor && (anchor.closest(".x-middot-group") || anchor.parentElement);
      name = header && header !== article ? header : null;
    }
    if (!name) return;
    const row = name.parentElement && name.parentElement !== article ? name.parentElement : name;
    if (row.nextElementSibling !== badge) row.after(badge);
  }

  // X's name row has a fixed width (narrow windows, the Subscribe button on a post's own page), so a long
  // badge would be cut off. When it doesn't fit, it moves to its own row, where chips wrap. It never moves
  // back while showing the same post, so it can't flip between the two places. Checks run once per frame,
  // all measurements first and all moves after, so a busy timeline doesn't force a layout per post.
  //
  // Where each post's badge ended up is remembered per page. When X shows the post again (going back to a
  // list, scrolling it back into view), the badge takes that place even if it has grown meanwhile, e.g.
  // "replied" after the user replied: X restores the list with the heights it remembers, and a post that
  // is taller now makes the list jump. A badge kept in the name row then cuts off its last chips; the star
  // moves to the front so it can still be clicked.
  const placements = new Map(); // page path + post id -> "inline" | "row"; memory only
  const placeKey = (id) => location.pathname + " " + id;
  const fitQueue = new Map(); // badge -> article
  function queueFit(article, badge) {
    if (!fitQueue.size) requestAnimationFrame(runFits);
    fitQueue.set(badge, article);
  }
  function runFits() {
    const tooWide = [];
    const done = [];
    for (const [badge, article] of fitQueue) {
      if (!badge.isConnected) continue;
      const row = badge.classList.contains("xh-badge-row");
      const over = !row && badge.scrollWidth > badge.clientWidth + 1;
      if (badge.dataset.lock === "inline") {
        done.push([badge, () => badge.classList.toggle("xh-badge-clip", over)]);
      } else if (over) {
        tooWide.push([article, badge]);
      } else {
        done.push([badge, null]);
      }
    }
    fitQueue.clear();
    for (const [article, badge] of tooWide) {
      placeAsRow(article, badge);
      done.push([badge, null]);
    }
    for (const [badge, apply] of done) {
      if (apply) apply();
      remember(placements, placeKey(badge.dataset.post), badge.classList.contains("xh-badge-row") ? "row" : "inline");
    }
    trim(placements);
  }

  // ---------- Draft About me, on the user's own profile ----------
  // Shown only with AI on, for the user's own key or Xhandy Cloud. Pressing it reads the bio and the user's own posts
  // already on the page and sends one AI request; nothing is saved until Save.
  let aboutPanel = null;
  function closeAbout() {
    if (aboutPanel) aboutPanel.remove();
    aboutPanel = null;
  }
  function profileBio() {
    // Only the profile's own bio: not one in a post, a hover card, a list of accounts or the sidebar.
    return [...document.querySelectorAll(SEL.bio)].find((b) => !postOf(b) && !b.closest('[data-testid="HoverCard"], [data-testid="UserCell"], [data-testid="sidebarColumn"]')) || null;
  }
  function recordProfileBio() {
    if (!S) return;
    const handle = profileHandleFromUrl();
    // Only on the user's own profile page; missing bio element is not an empty bio.
    if (!handle || !isMe(handle) || !findProfileHeaderName(handle)) return;
    const bioEl = profileBio();
    if (!bioEl) return;
    const bio = store.cutText((typeof bioEl.innerText === "string" ? bioEl.innerText : "").trim(), store.TEXT_LIMITS.aiAbout);
    const known = myHandle();
    const storedMe = S.relMeta?.me;
    const storedMatchesKnown =
      !!known && typeof storedMe?.handle === "string" && storedMe.handle.toLowerCase() === known.toLowerCase();
    // The bio from X's responses wins: the page shows links shortened, so reading both would flip between them.
    if (storedMatchesKnown && typeof storedMe?.bio === "string") return;
    scheduleMe({
      handle: known,
      followers: storedMatchesKnown ? (storedMe?.followers || 0) : 0,
      id: storedMatchesKnown ? (storedMe?.id || null) : null,
      bio,
      t: Date.now(),
    });
  }
  function updateAboutButton() {
    const existing = document.querySelector("button.xh-about-btn");
    const s = S && S.settings;
    const handle = profileHandleFromUrl();
    // Your Following list or a post of yours has your handle in the address too, but no profile header.
    const header = s && s.aiEnabled === true && handle && isMe(handle) ? findProfileHeaderName(handle) : null;
    const target = header ? profileBio() || header : null;
    if (!target) {
      if (existing) existing.remove();
      closeAbout();
      return;
    }
    const about = profileButton(existing, {
      cls: "xh-about-btn",
      icon: "note",
      text: t("about_btn"),
      label: t("about_label"),
      handle,
      inPlace: !!existing && existing.previousElementSibling === target,
      // Page scripts can fire fake clicks; only the user's own press sends anything.
      onClick: (e) => e.isTrusted && draftAbout(),
    });
    if (about.created) {
      closeAbout();
      target.after(about.btn);
    }
  }
  function aboutRow(...children) {
    const row = el("div", "xh-ai-foot");
    row.append(...children);
    return row;
  }
  function aboutAction(text, onClick) {
    const b = el("button", "", text);
    b.type = "button";
    b.addEventListener("click", (e) => e.isTrusted && onClick());
    return b;
  }
  async function draftAbout() {
    const btn = document.querySelector("button.xh-about-btn");
    if (!btn || btn.disabled) return;
    closeAbout();
    const panel = el("div", "xh-ai-panel xh-about");
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", t("about_btn"));
    // Typing here must not reach X's keyboard shortcuts.
    for (const type of ["keydown", "keyup", "keypress"]) panel.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "keydown" && e.key === "Escape") { closeAbout(); btn.focus(); }
    });
    const status = el("p", "xh-about-status");
    status.setAttribute("role", "status");
    const close = () => aboutRow(aboutAction(t("ai_close"), closeAbout));
    panel.append(status);
    btn.after(panel);
    aboutPanel = panel;

    const bio = profileBio();
    // shortcut: reads only the posts X has already rendered, so a user with few on screen gets a thinner brief and can
    // scroll first; if briefs come out thin, show how many posts were read (never fetch more from X).
    const seen = new Set();
    const posts = [];
    for (const p of findPosts(document)) {
      const info = tweetInfo(p);
      // Reposts link to the original author's post, so the author check leaves them out.
      if (!info || !isMe(info.handle)) continue;
      const text = (ownText(p)?.innerText || "").trim();
      if (text && !seen.has(text)) { seen.add(text); posts.push(text); }
    }
    let input;
    try {
      input = XH.ai.aboutInput({ bio: bio ? bio.innerText : "", posts, language: XH.lang === "zh" ? "Simplified Chinese" : "English" });
    } catch (_) {
      status.textContent = t("about_empty");
      panel.append(close());
      return;
    }
    status.textContent = t("ai_loading");
    btn.disabled = true;
    let r;
    try {
      r = await chrome.runtime.sendMessage({ type: "xh-ai-about", input });
    } catch (_) {
      r = { error: "network" };
    } finally {
      btn.disabled = false;
    }
    if (aboutPanel !== panel) return;
    if (!r || r.error || typeof r.about !== "string") {
      const code = (r && r.error) || "network";
      status.textContent = t("ai_error_" + code) + (r && r.status ? ` (HTTP ${r.status})` : "");
      panel.append(close());
      return;
    }
    status.textContent = t("about_hint");
    const box = document.createElement("textarea");
    box.className = "xh-about-text";
    box.maxLength = XH.ai.PREF_LIMITS.about;
    box.rows = 6;
    box.value = r.about;
    box.setAttribute("aria-label", t("ai_about"));
    const save = aboutAction(t("about_save"), async () => {
      save.disabled = true;
      await store.update(["settings"], (st) => {
        st.settings.aiAbout = XH.ai.clip(box.value.trim(), XH.ai.PREF_LIMITS.about);
        st.settings.aiAboutCustom = true;
      });
      if (aboutPanel !== panel) return;
      box.remove();
      buttons.remove();
      status.textContent = t("about_saved");
      panel.append(close());
    });
    const buttons = aboutRow(save, aboutAction(t("about_cancel"), () => { closeAbout(); btn.focus(); }));
    panel.append(box, buttons);
    box.focus();
  }

  function annotateAll() {
    aiComposer.refresh();
    if (!S) return;
    const posts = findPosts(document);
    posts.forEach(annotate);
    // An element that was a post and no longer is (the post's container changed) keeps no tint or highlight.
    const current = new Set(posts);
    for (const el of document.querySelectorAll("[data-xh-tint], [data-xh-key]")) {
      if (current.has(el)) continue;
      el.removeAttribute("data-xh-tint");
      el.removeAttribute("data-xh-key");
    }
    updateProfileButtons();
    recordProfileBio();
    updateAboutButton();
    trackBlind(posts);
  }

  // ---------- "can't find posts" check, for the toolbar popup ----------
  // Local only: the popup asks, and shows a line plus a structure-only report the user can copy themselves.

  let blindSince = 0; // since when the page shows posts Xhandy can't find; 0 when it finds them
  function isBlind(posts) {
    if (posts.some((p) => tweetInfo(p))) return false;
    const outside = (sel) => [...document.querySelectorAll(sel)].filter((el) => !el.closest('[data-testid="notification"]')).length;
    if (outside(XH.posts.TIME) > 0) return true;
    // X moved the time out of the link: only where posts always show, so other pages can't raise it.
    const postPage = location.pathname === "/home" || /^\/[^/]+\/status\/\d/.test(location.pathname);
    return postPage && (outside("time") >= 2 || outside('a[href*="/status/"]') >= 2);
  }
  function trackBlind(posts) {
    if (!isBlind(posts)) blindSince = 0;
    else if (!blindSince) blindSince = Date.now();
  }
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg || msg.type !== "xh-diag") return;
    const posts = findPosts(document);
    trackBlind(posts);
    const blind = blindSince > 0 && Date.now() - blindSince >= 5000;
    reply({ blind, report: blind ? XH.posts.probe(document) : null });
  });

  // ---------- counting the user's own actions ----------

  function editorValue(el) {
    return el.tagName === "TEXTAREA" ? el.value : el.innerText;
  }

  function composerText(container) {
    return Array.from(container.querySelectorAll(SEL.textarea))
      .filter((el) => !el.querySelector(SEL.textarea))
      .map((el) => editorValue(el).trim())
      .filter(Boolean)
      .join("\n");
  }

  let pendingSend = null;

  function clearPending() {
    if (!pendingSend) return;
    clearTimeout(pendingSend.fallbackTimer);
    clearTimeout(pendingSend.expiryTimer);
    pendingSend = null;
  }

  function recordSend(t, text, kind, to) {
    if (!text) return;
    const parts = kind === "reply" && to && !isMe(to) ? ["days", "people", "sent"] : ["days", "sent"];
    store.update(parts, (s) => {
      const d = store.today(s);
      if (kind === "reply") {
        d.replies++;
        if (to && !isMe(to)) {
          const p = store.person(s, to);
          p.replies++;
          p.last = t;
        }
      } else {
        d.posts++;
      }
      s.sent.push({ t, text, kind, to: kind === "reply" ? to : null });
    });
  }

  function onSend(button) {
    const now = Date.now();
    const dialog = button.closest('[role="dialog"]');
    const form = button.closest("form");
    const isModern = !button.matches(SEL.send) && !!(form && form.querySelector(MODERN_TEXTAREA));
    const text = composerText(isModern ? form : dialog || document);
    if (!text) return;
    if (now - lastSendAt < 1500 && text === lastSendText) return; // click + Ctrl+Enter for the same send
    lastSendAt = now;
    lastSendText = text;

    let fallbackKind = "post";
    let fallbackTo = null;
    if (dialog && pendingReply && now - pendingReply.t < 10 * 60 * 1000) {
      fallbackKind = "reply";
      fallbackTo = pendingReply.handle;
    } else if (!dialog && (button.matches('[data-testid="tweetButtonInline"]') || isModern) && pageStatusAuthor()) {
      fallbackKind = "reply";
      fallbackTo = pageStatusAuthor();
    }
    pendingReply = null;
    hideDup();

    clearPending();

    const ps = {
      t: now,
      text,
      kind: fallbackKind,
      to: fallbackTo,
      seen: false,
      inflight: 0, // post requests X has started for this send and not yet answered
      fallbackTimer: null,
      expiryTimer: null,
    };
    // Modern textarea composers rely on X's CreateTweet confirmation so a non-send click
    // can never fabricate a reply; Draft.js keeps its 3 s fallback unchanged.
    if (!isModern) {
      ps.fallbackTimer = setTimeout(() => {
        if (!pendingSend || pendingSend !== ps || ps.seen) return;
        recordSend(ps.t, ps.text, ps.kind, ps.to);
        clearPending();
      }, 3000);
    }
    ps.expiryTimer = setTimeout(() => {
      if (pendingSend === ps) clearPending();
    }, 60000);
    pendingSend = ps;
  }

  // The user's own posts and replies to them are not interactions with an author.
  function isMe(handle) {
    const me = myHandle();
    return !!me && !!handle && me.toLowerCase() === handle.toLowerCase();
  }

  // Likes counted from a click or X's l key, so X's answer to the same like (onLiked) doesn't count it again, however
  // late it arrives. Each entry is used up by that answer; the 200 newest are kept.
  // shortcut: a like whose request failed leaves its entry, so a later like of that post seen only in X's answer
  // (not from a button Xhandy can find) is not counted; rare, and it undercounts rather than doubles.
  const domLikes = new Map(); // "post id:+1|-1" -> when; memory only

  // info: { handle, id } from the post; handle is null when X's answer named a post that isn't on the page.
  function countLike(info, delta, fromPage = true) {
    if (fromPage && info.id) {
      remember(domLikes, info.id + ":" + delta, Date.now());
      trim(domLikes, 200);
    }
    const self = !info.handle || isMe(info.handle);
    store.update(self ? ["days"] : ["days", "people"], (s) => {
      const d = store.today(s);
      d.likes = Math.max(0, d.likes + delta);
      if (self) return;
      const p = store.person(s, info.handle);
      p.likes = Math.max(0, p.likes + delta);
      if (delta > 0) p.last = Date.now();
    });
  }

  // X's answer to the user's like or unlike (page-hook.js). On X's old layout the like button is counted, exactly
  // as before; without it (no post or button marks), this is how likes count. A like already counted from the
  // button is not counted again.
  function onLiked({ id, on }) {
    if (document.querySelector(XH.posts.LEGACY)) return;
    const delta = on ? 1 : -1;
    const key = id + ":" + delta;
    if (domLikes.delete(key)) return;
    let handle = null;
    for (const post of findPosts(document)) {
      const info = tweetInfo(post);
      if (info && info.id === id) {
        handle = info.handle;
        break;
      }
    }
    if (!handle) handle = postAuthors.get(id) || null;
    countLike({ handle, id }, delta, false);
  }

  function isTyping(el) {
    return !!el.closest('input, textarea, [contenteditable="true"], [role="textbox"]');
  }

  // The panel's own search box takes focus when the panel opens; a panel shortcut pressed there still
  // works, so the key that opened a view also closes it.
  function typingOutsidePanel(el) {
    return isTyping(el) && !(panelEl && panelEl.contains(el));
  }

  // Page scripts can fire fake clicks and keys; only the user's own ones count or change anything.
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted) return;
      const el = e.target.closest?.(
        [SEL.like, SEL.unlike, SEL.reply, SEL.send].join(",")
      );
      if (el) {
        const article = postOf(el);
        const info = article && tweetInfo(article);

        if (el.matches(SEL.like) && info) {
          countLike(info, +1);
        } else if (el.matches(SEL.unlike) && info) {
          countLike(info, -1);
        } else if (el.matches(SEL.reply) && info) {
          pendingReply = { handle: info.handle, t: Date.now() };
        } else if (el.matches(SEL.send) && !el.disabled) {
          onSend(el);
        }
        return;
      }
      const form = e.target.closest?.("form");
      const modernSend = form && XH.modernSendButton(form);
      if (modernSend && modernSend.contains(e.target)) {
        onSend(modernSend);
      }
    },
    true
  );

  document.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyH") {
        e.preventDefault();
        store.update(["settings"], (s) => (s.settings.hud = !s.settings.hud));
        return;
      }
      // X's own shortcuts: j/k put focus on a post, l toggles like, r opens the reply box.
      // Read which post is focused (capture phase, before X toggles the button) and count it.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "l" || e.key === "r") && !isTyping(e.target)) {
        const article = postOf(document.activeElement);
        const info = article && tweetInfo(article);
        if (info) {
          if (e.key === "r") pendingReply = { handle: info.handle, t: Date.now() };
          else if (article.querySelector(SEL.like)) countLike(info, +1);
          else if (article.querySelector(SEL.unlike)) countLike(info, -1);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        const box = e.target.closest?.(SEL.editor);
        if (!box) return;
        let button = null;
        if (box.tagName === "TEXTAREA") {
          button = XH.modernSendButton(box.closest("form"), box);
        } else {
          const scope = box.closest('[role="dialog"]') || document;
          button = [...scope.querySelectorAll(SEL.send)].find((b) => !b.disabled) || null;
        }
        if (button) onSend(button);
      }
    },
    true
  );

  // ---------- duplicate-reply warning ----------

  let dupEl = null;
  let dupTimer = null;

  function showDup(title, body, quote) {
    if (!dupEl) {
      dupEl = document.createElement("div");
      dupEl.className = "xh-dup";
      dupEl.setAttribute("role", "status");
      document.body.appendChild(dupEl);
    }
    dupEl.replaceChildren();
    const h = document.createElement("strong");
    h.append(XH.icon("warn", 16), document.createTextNode(" " + title));
    const b = document.createElement("div");
    b.textContent = body;
    dupEl.append(h, b);
    if (quote) {
      const q = document.createElement("blockquote");
      q.textContent = quote.length > 80 ? quote.slice(0, 80) + "…" : quote;
      dupEl.append(q);
    }
    dupEl.hidden = false;
  }

  function hideDup() {
    if (dupEl) dupEl.hidden = true;
  }

  function checkDup(text) {
    if (!S) return;
    const s = S.settings;
    if (!s.dupWarn) return hideDup();
    const recent = S.sent.slice(-s.dupWindow);
    const len = sim.normalize(text).length;
    if (len === 0) return hideDup();

    if (len <= 6) {
      const c = sim.countExact(text, recent);
      if (c >= s.repeatShort - 1) {
        return showDup(t("dup_title"), t("dup_repeat", { text: text.trim(), n: c }));
      }
      return hideDup();
    }
    const best = sim.findSimilar(text, recent, s.dupThreshold);
    if (!best) return hideDup();
    showDup(
      t("dup_title"),
      t("dup_body", {
        score: Math.round(best.score * 100),
        ago: XH.ago(best.item.t),
        to: best.item.to ? "@" + best.item.to : t("hud_posts"),
      }),
      best.item.text
    );
  }

  document.addEventListener(
    "input",
    (e) => {
      const box = e.target.closest && e.target.closest(SEL.editor);
      if (!box) return;
      clearTimeout(dupTimer);
      dupTimer = setTimeout(() => checkDup(editorValue(box)), 400);
    },
    true
  );

  const aiComposer = XH.createAiComposer({ selectors: SEL, state: () => S, checkDup, postOf, findPosts,
    context: (article) => {
      if (!article) return null;
      const info = tweetInfo(article);
      if (!info) return null;
      const own = ownText(article);
      return { id: info.id, handle: info.handle,
        name: article.querySelector(SEL.userName)?.innerText?.split("\n")[0]?.slice(0, 200) || info.handle,
        parent: own?.innerText || "", lang: own?.getAttribute("lang") || "" };
    },
  });

  // ---------- stats bar (HUD) and time on X ----------

  let hudEl = null;
  let hudDrag = null;

  function clampHud(r, b, w, h) {
    const maxR = Math.max(8, window.innerWidth - w - 8);
    const maxB = Math.max(8, window.innerHeight - h - 8);
    return [Math.min(Math.max(8, r), maxR), Math.min(Math.max(8, b), maxB)];
  }

  function applyHudPosition() {
    if (!hudEl || !S || !S.settings || hudEl.hidden) return;
    if (hudDrag && hudDrag.dragging) return;
    const r = typeof S.settings.hudRight === "number" ? S.settings.hudRight : 16;
    const b = typeof S.settings.hudBottom === "number" ? S.settings.hudBottom : 16;
    const rect = hudEl.getBoundingClientRect();
    const w = rect.width || hudEl.offsetWidth || 200;
    const h = rect.height || hudEl.offsetHeight || 32;
    const [clampedR, clampedB] = clampHud(r, b, w, h);
    hudEl.style.right = clampedR + "px";
    hudEl.style.bottom = clampedB + "px";
  }

  function initHudDrag() {
    hudEl.addEventListener("pointerdown", (e) => {
      if (!e.isTrusted) return;
      if (e.button !== 0 || hudDrag) return;
      // Start from the position we set, not the box: the entrance animation may still be moving it.
      const curR = parseFloat(hudEl.style.right) || 16;
      const curB = parseFloat(hudEl.style.bottom) || 16;
      hudDrag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startRight: curR,
        startBottom: curB,
        currentRight: curR,
        currentBottom: curB,
        dragging: false,
      };
      try {
        hudEl.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    hudEl.addEventListener("pointermove", (e) => {
      if (!hudDrag || hudDrag.pointerId !== e.pointerId) return;
      const dx = e.clientX - hudDrag.startX;
      const dy = e.clientY - hudDrag.startY;
      if (!hudDrag.dragging) {
        if (Math.hypot(dx, dy) < 4) return;
        hudDrag.dragging = true;
        hudEl.classList.add("xh-dragging");
      }
      e.preventDefault();
      const rawR = hudDrag.startRight - dx;
      const rawB = hudDrag.startBottom - dy;
      const rect = hudEl.getBoundingClientRect();
      const w = rect.width || hudEl.offsetWidth || 200;
      const h = rect.height || hudEl.offsetHeight || 32;
      const [r, b] = clampHud(rawR, rawB, w, h);
      hudDrag.currentRight = Math.round(r);
      hudDrag.currentBottom = Math.round(b);
      hudEl.style.right = hudDrag.currentRight + "px";
      hudEl.style.bottom = hudDrag.currentBottom + "px";
    });

    hudEl.addEventListener("pointerup", (e) => {
      if (!hudDrag || hudDrag.pointerId !== e.pointerId) return;
      try {
        if (hudEl.hasPointerCapture && hudEl.hasPointerCapture(e.pointerId)) {
          hudEl.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
      const wasDragging = hudDrag.dragging;
      const finalRight = hudDrag.currentRight;
      const finalBottom = hudDrag.currentBottom;
      hudEl.classList.remove("xh-dragging");
      hudDrag = null;
      if (wasDragging) {
        store.update(["settings"], (s) => {
          s.settings.hudRight = finalRight;
          s.settings.hudBottom = finalBottom;
        });
      }
    });

    hudEl.addEventListener("pointercancel", (e) => {
      if (!hudDrag || hudDrag.pointerId !== e.pointerId) return;
      try {
        if (hudEl.hasPointerCapture && hudEl.hasPointerCapture(e.pointerId)) {
          hudEl.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
      hudEl.classList.remove("xh-dragging");
      hudDrag = null;
      applyHudPosition();
    });
  }

  function renderHud() {
    if (!S) return;
    if (!S.settings.hud) {
      if (hudEl) hudEl.hidden = true;
      return;
    }
    if (!hudEl) {
      hudEl = document.createElement("div");
      hudEl.className = "xh-hud";
      initHudDrag();
      document.body.appendChild(hudEl);
    }
    hudEl.title = t("hud_hint");
    const d = { likes: 0, replies: 0, posts: 0, follows: 0, seconds: 0, ...(S.days[store.dayKey()] || {}) };
    const goal = S.settings.dailyReplyGoal;
    const replies = goal ? `${d.replies}/${goal}` : String(d.replies);
    const follows = d.follows || 0;
    const now = Date.now();
    const paceMinutes = S.settings.paceMinutes || 60;
    const followPace = S.settings.followPace;
    const followTimes = (S.pace && S.pace.follows) || [];
    const followPaceCount = followTimes.filter((t) => now - t <= paceMinutes * 60000).length;
    const followWarnState = S.settings.followWarn && (follows > S.settings.followLimit || followPaceCount > followPace) ? "warn" : "";
    // [key, value, label, state]; state colours the number (ok / warn).
    const items = [
      ["likes", d.likes, t("hud_likes")],
      ["replies", replies, t("hud_replies"), goal && d.replies >= goal ? "ok" : ""],
      ["posts", d.posts, t("hud_posts")],
      ["follows", follows, t("hud_follows"), followWarnState],
      ["time", S.settings.countTime === false ? "–" : fmtDuration(d.seconds), t("hud_time")],
    ];
    const key = JSON.stringify([items, goal]);
    if (hudEl.dataset.key !== key) {
      hudEl.dataset.key = key;
      hudEl.replaceChildren(
        ...items.map(([k, value, label, state]) => {
          const el = document.createElement("span");
          el.className = "xh-hud-item";
          el.dataset.k = k;
          if (state) el.dataset.state = state;
          const v = document.createElement("b");
          v.textContent = value;
          const l = document.createElement("span");
          l.className = "xh-hud-label";
          l.textContent = label;
          el.append(v, l);
          if (k === "replies" && goal) {
            const bar = document.createElement("span");
            bar.className = "xh-hud-bar";
            bar.style.setProperty("--xh-p", Math.min(100, (d.replies / goal) * 100) + "%");
            el.append(bar);
          }
          return el;
        })
      );
    }
    hudEl.hidden = false;
    applyHudPosition();
  }

  // Fade the stats bar while scrolling so it never sits on top of what you are reading.
  let scrollTimer = null;
  window.addEventListener(
    "scroll",
    () => {
      if (!hudEl || (hudDrag && hudDrag.dragging)) return;
      hudEl.classList.add("xh-scrolling");
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => hudEl.classList.remove("xh-scrolling"), 1000);
    },
    { passive: true }
  );

  window.addEventListener("resize", applyHudPosition, { passive: true });

  let lastInput = Date.now();
  const markInput = () => { lastInput = Date.now(); };
  for (const type of ["scroll", "wheel", "keydown", "pointerdown", "pointermove", "touchstart"]) {
    window.addEventListener(type, markInput, { passive: true, capture: true });
  }

  const TICK = 15;
  setInterval(() => {
    if (
      store.countsTime({
        enabled: !!(S && S.settings && S.settings.countTime !== false),
        visible: document.visibilityState === "visible",
        focused: document.hasFocus(),
        lastInput,
        now: Date.now(),
      })
    ) {
      store.update(["days"], (s) => (store.today(s).seconds += TICK));
    }
  }, TICK * 1000);

  // ---------- small toast (shared by the follow assistant) ----------

  let toastEl = null;
  let toastTimer = null;

  function toast(text, kind = "info", ms = 2500) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "xh-toast";
      toastEl.setAttribute("role", "status");
      document.body.appendChild(toastEl);
    }
    toastEl.replaceChildren();
    if (kind === "warn") toastEl.append(XH.icon("warn", 16));
    toastEl.append(document.createTextNode(text));
    toastEl.dataset.kind = kind;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => (toastEl.hidden = true), ms);
  }

  // ---------- follow assistant: Shift+F on a focused post ----------
  // Finds the author's own Follow button (already on the page, e.g. in the hover card the user
  // opened by pointing at the author, or else on the author's profile), focuses it and waits.
  // The user presses Enter to follow (or Esc). Nothing is clicked by Xhandy, and no mouse or
  // pointer events are faked: synthetic input is exactly what X's bot detection looks for.

  const PENDING_KEY = "xh-follow-pending";
  let followTarget = null; // { handle, button }

  function clearFollowTarget() {
    if (!followTarget) return;
    followTarget.button && followTarget.button.classList.remove("xh-follow-focus");
    followTarget = null;
  }

  // Handle a Follow/Following button belongs to, from its aria-label ("Follow @name", "关注 @name").
  function buttonHandle(btn) {
    const m = (btn.getAttribute("aria-label") || "").match(/@([A-Za-z0-9_]{1,15})/);
    return m ? m[1] : null;
  }

  // The author's Follow (or Following) button anywhere on the page: hover card, "Who to follow",
  // profile header. Matched by user id when known, else by the @handle in its aria-label.
  function findFollowButton(handle) {
    const rel = S.rel[handle.toLowerCase()];
    if (rel && store.isId(rel.id)) {
      const exact = document.querySelector(`[data-testid="${rel.id}-follow"], [data-testid="${rel.id}-unfollow"]`);
      if (exact) return exact;
    }
    const lower = handle.toLowerCase();
    return [...document.querySelectorAll(SEL.followBtn + "," + SEL.unfollowBtn)].find(
      (b) => (buttonHandle(b) || "").toLowerCase() === lower
    );
  }

  async function waitForButton(handle, ms) {
    for (let waited = 0; waited <= ms; waited += 100) {
      const b = findFollowButton(handle);
      if (b) return b;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  }

  function armButton(handle, button, onProfile) {
    if (button.matches(SEL.unfollowBtn)) return toast(t("follow_already", { h: handle }));
    followTarget = { handle, button };
    button.classList.add("xh-follow-focus");
    const r = button.getBoundingClientRect();
    const visible = r.top >= 0 && r.bottom <= innerHeight;
    button.focus({ preventScroll: visible });
    if (!visible) button.scrollIntoView({ block: "center" });
    toast(t(onProfile ? "follow_confirm_profile" : "follow_confirm", { h: handle }), "focus", 0);
  }

  function startFollow() {
    const article = postOf(document.activeElement);
    const info = article && tweetInfo(article);
    if (!info) return toast(t("follow_pick"), "warn");
    const handle = info.handle;
    const rel = S.rel[handle.toLowerCase()];
    if (rel && rel.f) return toast(t("follow_already", { h: handle }));

    clearFollowTarget();

    // 1. Already on the page (a hover card the user opened, "Who to follow", ...)?
    const button = findFollowButton(handle);
    if (button) return armButton(handle, button);

    // 2. Go to the author's profile; the button is armed there after the page loads.
    try {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ handle, t: Date.now() }));
    } catch (_) {}
    toast(t("follow_profile", { h: handle }), "info", 0);
    location.assign("/" + handle);
  }

  async function resumePendingFollow() {
    let pending = null;
    try {
      pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
      sessionStorage.removeItem(PENDING_KEY);
    } catch (_) {}
    // sessionStorage belongs to x.com, so page scripts can write this too.
    if (!pending || !store.isHandle(pending.handle) || !(Date.now() - pending.t <= 30000)) return;
    if (location.pathname.split("/")[1].toLowerCase() !== pending.handle.toLowerCase()) return;
    const button = await waitForButton(pending.handle, 8000);
    if (button) armButton(pending.handle, button, true);
    else toast(t("follow_missing"), "warn", 4000);
  }

  // Clicking the armed button ends the follow assistant. Counting happens when X confirms the
  // follow (see "follows and unfollows" below), whichever button or menu the user used.
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted) return;
      const btn = e.target.closest(SEL.followBtn);
      if (!btn || !followTarget || followTarget.button !== btn) return;
      btn.classList.remove("xh-follow-focus");
      // Only close this card: the user may already have started on the next post.
      const done = followTarget;
      setTimeout(() => followTarget === done && clearFollowTarget(), 600);
    },
    true
  );

  document.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted) return;
      if (e.key === "F" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault();
        startFollow();
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyU") {
        e.preventDefault();
        togglePanel(null, "nfb");
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyK") {
        e.preventDefault();
        if (S && S.settings && S.settings.keyAccounts) {
          togglePanel(null, "keys");
        }
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyR" && !typingOutsidePanel(e.target)) {
        e.preventDefault();
        if (S && S.settings && S.settings.review) {
          togglePanel(null, "review");
        }
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyS" && !isTyping(e.target)) {
        e.preventDefault();
        if (S && S.settings && S.settings.keyAccounts) {
          handleAltS();
        }
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyB" && !isTyping(e.target)) {
        e.preventDefault();
        if (S && S.settings && S.settings.topPosts) {
          handleAltB();
        }
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyM" && !typingOutsidePanel(e.target)) {
        e.preventDefault();
        if (savedOn()) togglePanel(null, "saved");
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyT" && !typingOutsidePanel(e.target)) {
        e.preventDefault();
        if (hotOn()) togglePanel(null, "hot");
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyN" && !isTyping(e.target)) {
        e.preventDefault();
        if (S && S.settings && S.settings.localNotes) {
          handleAltN();
        }
      } else if (e.key === "Escape" && noteEditorEl) {
        closeNoteEditor();
      } else if (e.key === "Escape" && panelEl && !panelEl.hidden && !followTarget) {
        togglePanel(false);
      } else if (e.key === "Escape" && followTarget) {
        clearFollowTarget();
        toastEl && (toastEl.hidden = true);
      } else if (followTarget && (e.key === "j" || e.key === "k")) {
        clearFollowTarget();
        toastEl && (toastEl.hidden = true);
      }
    },
    true
  );

  // ---------- theme: follow X's own background (Default / Dim / Lights out) ----------

  function syncTheme() {
    const bg = getComputedStyle(document.body).backgroundColor;
    const m = bg.match(/\d+(\.\d+)?/g);
    if (!m) return;
    const [r, g, b] = m.map(Number);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const theme = lum > 128 ? "light" : r + g + b < 30 ? "dark" : "dim";
    if (document.documentElement.dataset.xhTheme !== theme) document.documentElement.dataset.xhTheme = theme;
  }
  syncTheme();
  new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ["style", "class"] });
  setInterval(syncTheme, 5000);

  // ---------- follow relationships (read from X's own responses by page-hook.js) ----------

  let relPending = {};
  let relHandles = {}; // lowercase -> handle as X shows it, for moving notes; not stored
  let relTimer = null;

  // Runs write at most once every 2 s: the returned function asks for a write, and asking again while one
  // is waiting does nothing.
  function batcher(write) {
    let timer = null;
    let last = 0;
    return () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        write();
      }, Math.max(0, 2000 - (Date.now() - last)));
    };
  }

  let repliedPending = {};
  const flushReplied = batcher(() => {
    const batch = repliedPending;
    repliedPending = {};
    if (!Object.keys(batch).length) return;
    store.update(["replied"], (s) => {
      for (const [id, t] of Object.entries(batch)) {
        if ((s.replied[id] || 0) < t) s.replied[id] = t;
      }
    });
  });

  function recordReplied(postId, t = Date.now()) {
    if (!store.isId(postId)) return;
    // Skip no-op writes so old replies seen again on reload don't rewrite xh:replied.
    if (Math.max(S?.replied?.[postId] || 0, repliedPending[postId] || 0) >= t) return;
    if (S) {
      if (!S.replied) S.replied = {};
      S.replied[postId] = t;
    }
    repliedPending[postId] = t;
    annotateAll();
    flushReplied();
  }

  let pendingMe = null;
  let pendingMeSyncAbout = false;
  const flushMe = batcher(() => {
    if (!pendingMe) return;
    const batch = pendingMe;
    const syncAbout = pendingMeSyncAbout;
    pendingMe = null;
    pendingMeSyncAbout = false;
    const parts = syncAbout ? ["relMeta", "settings"] : ["relMeta"];
    store.update(parts, (s) => {
      // shortcut: identity is pinned to navHandle() || stored handle; if SEL.profileLink stops
      // matching (a UI language or layout not in SEL.profileLink), the stored handle stays on the old account after a switch.
      const nav = navHandle();
      const storedMe = s.relMeta?.me;
      const stored = store.isHandle(storedMe?.handle) ? storedMe.handle : null;
      const known = nav || stored;
      if (known && (!batch.handle || batch.handle.toLowerCase() !== known.toLowerCase())) return;
      const sameStored =
        !!stored && !!batch.handle && stored.toLowerCase() === batch.handle.toLowerCase();
      const next = { ...batch };
      if (sameStored && storedMe?.id) {
        next.id = storedMe.id;
      }
      if (sameStored && next.bio == null && typeof storedMe?.bio === "string") {
        next.bio = storedMe.bio;
      }
      s.relMeta.me = next;
      if (syncAbout && s.settings && !s.settings.aiAboutCustom) {
        // Another account whose bio is not known yet: About me empties instead of keeping the last account's bio.
        const wanted = typeof next.bio === "string" ? next.bio : sameStored ? null : "";
        if (wanted !== null && s.settings.aiAbout !== wanted) s.settings.aiAbout = wanted;
      }
    });
  });

  function scheduleMe(data) {
    const cur = S?.relMeta?.me;
    const curBio = typeof cur?.bio === "string" ? cur.bio : null;
    const nextBio = typeof data.bio === "string" ? data.bio : null;
    if (
      cur &&
      cur.t > 0 &&
      cur.handle === data.handle &&
      cur.followers === data.followers &&
      cur.id === data.id &&
      curBio === nextBio
    ) {
      return;
    }
    pendingMe = { handle: data.handle, followers: data.followers, id: data.id, bio: nextBio, t: data.t };
    if (S && S.relMeta) S.relMeta.me = { ...pendingMe };
    const switched = !!cur?.handle && !!data.handle && cur.handle.toLowerCase() !== data.handle.toLowerCase();
    const wantedAbout = typeof nextBio === "string" ? nextBio : switched ? "" : null;
    if (wantedAbout !== null && S?.settings && !S.settings.aiAboutCustom && S.settings.aiAbout !== wantedAbout) {
      S.settings.aiAbout = wantedAbout;
      pendingMeSyncAbout = true;
    }
    annotateAll();
    flushMe();
  }

  function recordDailyFollowers(followers) {
    if (!S?.settings?.review || typeof followers !== "number" || !Number.isInteger(followers) || followers < 0) return;
    const k = store.dayKey();
    const stored = S.days && S.days[k] ? S.days[k].followers : undefined;
    if (stored === followers) return;
    if (S) {
      if (!S.days) S.days = {};
      if (!S.days[k]) S.days[k] = { likes: 0, replies: 0, posts: 0, follows: 0, unfollows: 0, seconds: 0 };
      S.days[k].followers = followers;
    }
    store.update(["days"], (s) => {
      store.today(s).followers = followers;
    });
  }

  let minePending = {};
  let mineTimer = null;
  let mineLastWrite = 0;

  function scheduleMineFlush() {
    if (mineTimer) return;
    const elapsed = Date.now() - mineLastWrite;
    const wait = Math.max(0, 10000 - elapsed);
    mineTimer = setTimeout(() => {
      mineTimer = null;
      flushMine();
    }, wait);
  }

  function flushMine() {
    if (!S?.settings?.review) {
      minePending = {};
      return;
    }
    const batch = minePending;
    minePending = {};
    const ids = Object.keys(batch);
    if (!ids.length) return;

    mineLastWrite = Date.now();
    store.update(["mine"], (s) => {
      for (const id of ids) {
        const updateRec = batch[id];
        const existing = s.mine[id];
        if (!existing) {
          s.mine[id] = updateRec;
        } else {
          for (const [k, v] of Object.entries(updateRec)) {
            if (["pt", "pf", "mf", "ph"].includes(k) && existing[k] != null) continue;
            existing[k] = v;
          }
        }
      }
      store.capMine(s.mine);
    });
  }

  function queueMineRecord(id, updateData) {
    if (!S?.settings?.review || !store.isId(id)) return;
    if (!S.mine) S.mine = {};
    const existing = S.mine[id];
    let changed = false;

    if (!existing) {
      S.mine[id] = { ...updateData };
      minePending[id] = { ...updateData };
      changed = true;
    } else {
      const merged = { ...existing };
      for (const [k, v] of Object.entries(updateData)) {
        if (v === undefined) continue;
        if (["pt", "pf", "mf", "ph"].includes(k) && existing[k] != null) continue;
        if (existing[k] !== v) {
          merged[k] = v;
          changed = true;
        }
      }
      if (changed) {
        S.mine[id] = merged;
        minePending[id] = merged;
      }
    }

    if (changed) {
      scheduleMineFlush();
    }
  }

  function recordOwnCreated(entry) {
    if (!S?.settings?.review || !entry || !entry.ok || !entry.id) return;
    // Continuing your own thread is a post, not a reply to someone.
    const isReply = entry.kind === "reply" && !(entry.to && isMe(entry.to));
    const k = isReply ? "r" : "p";
    const t = typeof entry.at === "number" && Number.isFinite(entry.at) ? entry.at : Date.now();
    const updateData = { k, t };
    if (isReply && entry.to) updateData.to = entry.to;
    if (entry.text) updateData.x = Array.from(entry.text).slice(0, 80).join("");

    if (isReply && entry.inReplyTo) {
      const parentId = entry.inReplyTo;
      if (postTimes.has(parentId)) {
        updateData.pt = postTimes.get(parentId);
      }
      if (authorFollowers.has(parentId)) {
        updateData.pf = authorFollowers.get(parentId);
      }
      const mf = S?.relMeta?.me?.followers;
      if (typeof mf === "number" && mf > 0) {
        updateData.mf = mf;
      }
      const pv = views.get(parentId);
      const pt = updateData.pt;
      if (pv && typeof pv.n === "number" && typeof pv.at === "number" && typeof pt === "number") {
        const hours = Math.max(0.5, (pv.at - pt) / 3600000);
        const rate = pv.n / hours;
        if (Number.isFinite(rate) && rate >= 0) {
          updateData.ph = rate;
        }
      }
    }

    queueMineRecord(entry.id, updateData);
  }

  function recordOwnResponse(p, receiveTime = Date.now()) {
    if (!S?.settings?.review || !p || !p.id) return;
    const existing = S?.mine?.[p.id];
    // Without X's creation time there is nothing true to record: no guessed dates.
    if (!existing && typeof p.at !== "number") return;
    const isReply = existing ? existing.k === "r" : Boolean(p.inReplyTo) && !(p.to && isMe(p.to));
    const k = isReply ? "r" : "p";
    const updateData = {};

    if (!existing) {
      updateData.k = k;
      updateData.t = p.at;
      if (p.to) updateData.to = p.to;
      if (p.text) updateData.x = Array.from(p.text).slice(0, 80).join("");
    } else {
      if (existing.k == null) updateData.k = k;
      if (existing.t == null && typeof p.at === "number") updateData.t = p.at;
      if (existing.to == null && p.to) updateData.to = p.to;
      if (existing.x == null && p.text) updateData.x = Array.from(p.text).slice(0, 80).join("");
    }

    let statsChanged = false;
    if (typeof p.views === "number") {
      updateData.v = p.views;
      if (!existing || existing.v !== p.views) statsChanged = true;
    }
    if (typeof p.likes === "number") {
      updateData.l = p.likes;
      if (!existing || existing.l !== p.likes) statsChanged = true;
    }
    if (typeof p.replies === "number") {
      updateData.r = p.replies;
      if (!existing || existing.r !== p.replies) statsChanged = true;
    }

    if (statsChanged) {
      updateData.u = receiveTime;
    }

    if (isReply && p.inReplyTo) {
      const parentId = p.inReplyTo;
      if ((!existing || existing.pt == null) && postTimes.has(parentId)) {
        updateData.pt = postTimes.get(parentId);
      }
      if ((!existing || existing.pf == null) && authorFollowers.has(parentId)) {
        updateData.pf = authorFollowers.get(parentId);
      }
      if (!existing || existing.mf == null) {
        const mf = S?.relMeta?.me?.followers;
        if (typeof mf === "number" && mf > 0) {
          updateData.mf = mf;
        }
      }
    }

    queueMineRecord(p.id, updateData);
  }

  const noInbound = () => ({ likes: 0, replies: 0, quotes: 0, mentions: 0, last: 0 });
  const INBOUND_FIELD = { like: "likes", reply: "replies", quote: "quotes", mention: "mentions" };
  function countInbound(counter, kind, at) {
    if (INBOUND_FIELD[kind]) counter[INBOUND_FIELD[kind]]++;
    counter.last = Math.max(counter.last, at);
  }

  let inboundPending = new Map(); // key -> { h, kind, at }
  const flushInbound = batcher(() => {
    if (!inboundPending.size) return;
    const batch = inboundPending;
    inboundPending = new Map();
    store.update(["people", "inSeen"], (s) => {
      // Re-check s.inSeen against storage so preload + request or two open tabs never double-count.
      for (const [key, item] of batch) {
        if (s.inSeen[key]) continue;
        s.inSeen[key] = item.at;
        const p = store.person(s, item.h);
        if (!p.in) p.in = noInbound();
        countInbound(p.in, item.kind, item.at);
      }
    });
  });

  function recordInbound(candidates) {
    if (!Array.isArray(candidates) || !candidates.length) return;
    let changed = false;
    for (const c of candidates) {
      if (!c || !c.key || !c.from || !c.from.handle) continue;
      if (isMe(c.from.handle)) continue;
      if ((S && S.inSeen && S.inSeen[c.key]) || inboundPending.has(c.key)) continue;

      const h = c.from.handle.toLowerCase();
      const at = typeof c.at === "number" ? c.at : Date.now();

      inboundPending.set(c.key, { h, kind: c.kind, at });

      if (S) {
        if (!S.inSeen) S.inSeen = {};
        S.inSeen[c.key] = at;
        let p = S.people[h];
        if (!p) p = S.people[h] = { likes: 0, replies: 0, last: 0 };
        if (!p.in) p.in = noInbound();
        countInbound(p.in, c.kind, at);
      }
      changed = true;
    }

    if (!changed) return;
    annotateAll();
    flushInbound();
  }

  window.addEventListener("xh-relations", (e) => {
    // Any script on x.com can send this event, so only well-formed entries get through.
    const payload = store.cleanRelations(e.detail);
    if (!payload) return;

    // Process viewer first so myHandle() and S.relMeta.me.followers are ready for posts and replies.
    // shortcut: identity is pinned to navHandle() || stored handle; if SEL.profileLink stops
    // matching (a UI language or layout not in SEL.profileLink), the stored handle stays on the old account after a switch.
    const initialMe = myHandle();
    const initialMeLower = initialMe ? initialMe.toLowerCase() : null;
    const storedMe = S?.relMeta?.me;
    const storedMatchesKnown =
      !!initialMeLower &&
      typeof storedMe?.handle === "string" &&
      storedMe.handle.toLowerCase() === initialMeLower;
    const storedId = storedMatchesKnown && storedMe?.id ? storedMe.id : null;
    let meInfo = null;
    if (payload.me) {
      if (!initialMeLower) {
        // Wait until S is loaded so a page event before store.get() cannot overwrite a stored handle.
        if (S) meInfo = payload.me;
      } else if (S && payload.me.handle && payload.me.handle.toLowerCase() === initialMeLower) {
        const nextId = storedId || payload.me.id || null;
        const hasFollowers = typeof payload.me.followers === "number";
        const hasBio = typeof payload.me.bio === "string";
        if (hasFollowers || hasBio || (!storedId && nextId)) {
          meInfo = {
            ...(hasFollowers ? { followers: payload.me.followers } : {}),
            ...(nextId ? { id: nextId } : {}),
            ...(hasBio ? { bio: payload.me.bio } : {}),
          };
        }
      }
    } else if (initialMeLower) {
      const legacyMeUser = payload.u.find((u) => u.handle.toLowerCase() === initialMeLower);
      if (legacyMeUser && typeof legacyMeUser.followers === "number") {
        meInfo = { followers: legacyMeUser.followers };
      }
    }
    if (meInfo) {
      const handle = initialMe || meInfo.handle || null;
      const followers = typeof meInfo.followers === "number"
        ? meInfo.followers
        : (storedMatchesKnown ? (storedMe?.followers || 0) : 0);
      const id = initialMe
        ? (storedId || meInfo.id || null)
        : (meInfo.id || storedMe?.id || null);
      const storedBio = storedMatchesKnown && typeof storedMe?.bio === "string" ? storedMe.bio : null;
      // Some of X's user objects carry an empty description; that never replaces a bio already read.
      const bio = typeof meInfo.bio === "string" && (meInfo.bio !== "" || !storedBio) ? meInfo.bio : storedBio;
      if (handle || id) {
        scheduleMe({ handle, followers, id, bio, t: Date.now() });
      }
      if (typeof meInfo.followers === "number") {
        recordDailyFollowers(meInfo.followers);
      }
    }

    const me = myHandle();
    const meLower = me ? me.toLowerCase() : null;
    if (Array.isArray(payload.c)) {
      for (const entry of payload.c) {
        if (!pendingSend) continue;
        if (entry.seen === true) {
          pendingSend.seen = true;
          pendingSend.inflight++;
          clearTimeout(pendingSend.fallbackTimer);
          pendingSend.fallbackTimer = null;
        } else if (entry.ok === false) {
          // A thread sends one request per post; close only when none is left.
          if (--pendingSend.inflight <= 0) clearPending();
        } else if (entry.shape === "unknown") {
          recordSend(pendingSend.t, pendingSend.text, pendingSend.kind, pendingSend.to);
          clearPending();
        } else if (entry.ok === true) {
          recordSend(Date.now(), entry.text, entry.kind, entry.to);
          // Only a confirmation the user's own send is waiting for: a forged one finds no pending send.
          if (entry.id) recordOwnCreated(entry);
          if (entry.inReplyTo) {
            recordReplied(entry.inReplyTo, entry.at ?? Date.now());
          }
          // Close as soon as X has answered every request, so a forged confirmation has no window.
          if (--pendingSend.inflight <= 0) clearPending();
        }
      }
    }
    payload.f.forEach(onFriendship);
    if (payload.n && payload.n.length) recordInbound(payload.n);
    if (payload.v.length) {
      // Pass 1: record post stats, times, authors, and author followers so parents are indexed first.
      for (const p of payload.v) {
        if (typeof p.views === "number") remember(views, p.id, { n: p.views, at: payload.at });
        if (typeof p.replies === "number") remember(replyCounts, p.id, p.replies);
        if (typeof p.authorFollowers === "number") {
          remember(authorFollowers, p.id, p.authorFollowers);
          if (p.author) remember(handleFollowers, p.author.toLowerCase(), p.authorFollowers);
        }
        if (p.author) remember(postAuthors, p.id, p.author);
        if (typeof p.at === "number") remember(postTimes, p.id, p.at);
        rememberCopy(p);
      }
      // Pass 2: record own replies now that parent times, followers, and viewer followers are populated.
      if (meLower) {
        for (const p of payload.v) {
          if (!p.author || p.author.toLowerCase() !== meLower) continue;
          if (p.inReplyTo) recordReplied(p.inReplyTo, p.at ?? payload.at ?? Date.now());
          recordOwnResponse(p, payload.at || Date.now());
        }
      }
      [views, replyCounts, authorFollowers, handleFollowers, postTimes, postAuthors, postCopies].forEach((m) => trim(m));
      fillSavedText(payload.v);
      clearTimeout(annotateTimer);
      annotateTimer = setTimeout(annotateAll, 250);
    }
    payload.l.forEach(onLiked);
    if (payload.b && payload.b.length) onBookmarks(payload.b);
    if (payload.ab && payload.ab.length) onArticleBodies(payload.ab);
    // Viewer never lands in xh:rel, even if a legacy payload included it in u.
    const users = meLower ? payload.u.filter((u) => u.handle.toLowerCase() !== meLower) : payload.u;
    if (!users.length) return;
    for (const u of users) {
      const k = u.handle.toLowerCase();
      const prev = relPending[k];
      // Within one batch, a later sighting that leaves a flag out keeps the earlier one.
      relPending[k] = prev
        ? {
            ...u,
            following: u.following ?? prev.following,
            followedBy: u.followedBy ?? prev.followedBy,
            followers: u.followers ?? prev.followers,
            followingCount: u.followingCount ?? prev.followingCount,
          }
        : u;
      relHandles[k] = u.handle;
    }
    const onFollowingPage = me && location.pathname.toLowerCase() === "/" + me.toLowerCase() + "/following";
    clearTimeout(relTimer);
    relTimer = setTimeout(() => {
      const batch = relPending;
      const shown = relHandles;
      relPending = {};
      relHandles = {};
      store.update(["rel", "relMeta", "notes"], (s) => {
        const now = Date.now();
        for (const [k, u] of Object.entries(batch)) s.rel[k] = store.nextRel(s.rel[k], u, now);
        // A known user id under a new handle means the account was renamed: its note follows it.
        for (const [k, u] of Object.entries(batch)) {
          if (!u.id) continue;
          store.renameNote(s.notes, u.id, shown[k] || k);
          if (s.notes[k] && !s.notes[k].id) s.notes[k].id = u.id;
        }
        s.relMeta.last = Date.now();
        if (onFollowingPage) s.relMeta.scan = Date.now();
      });
    }, 1000);
  });

  // ---------- follows and unfollows (X's own answers to the user's requests, via page-hook.js) ----------

  function onFriendship({ handle, id, name, on }) {
    const k = handle.toLowerCase();
    const now = Date.now();
    // A sighting still waiting in the 1 s batch was read before this follow or unfollow.
    if (relPending[k]) delete relPending[k].following;
    store.update(["days", "rel", "pace"], (s) => {
      const d = store.today(s);
      if (on) d.follows = (d.follows || 0) + 1;
      else d.unfollows = (d.unfollows || 0) + 1;
      s.rel[k] = store.relAfterFriendship(s.rel[k], { id, name, on }, now);
      const list = (on ? s.pace.follows : s.pace.unfollows) || [];
      const updated = store.prunePace(list.concat(now), now);
      if (on) s.pace.follows = updated;
      else s.pace.unfollows = updated;
    });
    if (!S) return;
    const field = on ? "follows" : "unfollows";
    const limit = on ? S.settings.followLimit : S.settings.unfollowLimit;
    const pace = on ? S.settings.followPace : S.settings.unfollowPace;
    const paceMinutes = S.settings.paceMinutes || 60;
    const dailyOver = ((S.days[store.dayKey()] || {})[field] || 0) + 1 > limit;
    const paceTimes = ((S.pace && (on ? S.pace.follows : S.pace.unfollows)) || []).concat(now);
    const paceCount = paceTimes.filter((t) => now - t <= paceMinutes * 60000).length;
    const paceOver = paceCount > pace;

    if (S.settings.followWarn) {
      if (dailyOver) return toast(t(on ? "follow_limit" : "unfollow_limit", { n: limit }), "warn", 5000);
      if (paceOver) return toast(t(on ? "follow_pace" : "unfollow_pace", { n: pace, m: paceMinutes === 60 ? t("pace_hour") : t("pace_minutes", { n: paceMinutes }) }), "warn", 5000);
    }
    if (!on) return toast(t("unfollow_done", { h: handle }), "ok");
    const onProfile = location.pathname.split("/")[1].toLowerCase() === k;
    toast(t(onProfile ? "follow_done_profile" : "follow_done", { h: handle }), "ok", onProfile ? 5000 : 2500);
  }

  // ---------- saved posts: the posts the user bookmarks on X (Alt+M) ----------
  // Built only from X's answers to the user's own bookmarks and from posts X loads on the bookmarks page.
  // Xhandy never bookmarks, scrolls or loads anything itself.

  function rememberCopy(p) {
    const prev = postCopies.get(p.id);
    const c = prev ? { ...prev } : {};
    if (p.name) c.n = p.name;
    if (p.text && (!c.x || p.text.length > c.x.length)) c.x = p.text;
    if (typeof p.likes === "number") c.l = p.likes;
    if (p.inReplyTo) c.reply = true;
    if (p.ad) c.ad = true;
    if (p.article) c.a = p.article;
    remember(postCopies, p.id, c);
    if (p.full) {
      remember(longTexts, p.id, p.full);
      trim(longTexts, MAX_LONG_TEXTS);
    }
  }

  // What Xhandy knows of a post from this page's memory: { h?, n?, x?, t?, v?, l?, r? }.
  function postCopy(id) {
    const c = postCopies.get(id) || {};
    const out = {};
    const h = postAuthors.get(id);
    if (h) out.h = h;
    if (c.n) out.n = c.n;
    if (c.x) out.x = c.x;
    const at = postTimes.get(id);
    if (typeof at === "number" && at > 0) out.t = at;
    const v = views.get(id);
    if (v && typeof v.n === "number") out.v = v.n;
    if (typeof c.l === "number") out.l = c.l;
    if (c.a) out.a = c.a;
    const r = replyCounts.get(id);
    if (typeof r === "number") out.r = r;
    return out;
  }

  const savedQueue = new Map(); // post id -> { on, page?, fill?, q: queued at }, waiting for the next write
  let savedTimer = null;
  let savedLastWrite = 0;
  const SAVED_WRITE_GAP = 2000; // at most one write every 2 s while the bookmarks page streams in

  function savedOn() {
    return !!(S && S.settings && S.settings.savedPosts);
  }

  function queueSaved(entries) {
    for (const b of entries) {
      const prev = savedQueue.get(b.id);
      // The user's own bookmark or removal wins over a sighting or a text fill in the same batch.
      if (prev && !prev.page && !prev.fill && (b.page || b.fill)) continue;
      savedQueue.set(b.id, { ...b, q: Date.now() });
    }
    if (!savedQueue.size || savedTimer) return;
    savedTimer = setTimeout(flushSaved, Math.max(0, SAVED_WRITE_GAP - (Date.now() - savedLastWrite)));
  }

  function onBookmarks(list) {
    if (savedOn()) queueSaved(list);
  }

  // A post saved before its data reached this page gets its text and article card once X sends them, and its
  // whole text when it is longer than the preview.
  function fillSavedText(posts) {
    if (!savedOn() || !S.saved) return;
    const fills = [];
    const whole = [];
    for (const p of posts) {
      const e = S.saved[p.id];
      if (!e) continue;
      if ((!e.x && p.text) || (!e.a && p.article)) fills.push({ id: p.id, on: true, fill: true });
      if (p.full && !fullKept.has(p.id)) whole.push({ id: p.id, x: p.full });
    }
    if (fills.length) queueSaved(fills);
    if (whole.length) queueFull(whole);
  }

  // An article body arrives when the user opens the article; kept now if the post is saved, or when it is
  // bookmarked while still in memory.
  function onArticleBodies(list) {
    const whole = [];
    for (const { id, b } of list) {
      remember(recentBodies, id, b);
      trim(recentBodies, MAX_RECENT_BODIES);
      if (savedOn() && S.saved && S.saved[id] && !bodyKept.has(id)) whole.push({ id, b });
    }
    if (whole.length) queueFull(whole);
  }

  // ---------- whole texts and article bodies of saved posts (xh:savedFull) ----------
  // Written rarely and on their own, so the saved list's writes stay small. The library entry must exist first:
  // the store skips posts that are not saved.

  const fullQueue = new Map(); // post id -> { x?, b?, q: queued at }
  const fullKept = new Set(); // ids whose whole text was written from this page (memory only)
  const bodyKept = new Set(); // ids whose article body was written from this page (memory only)
  let fullTimer = null;
  let fullLastWrite = 0;
  let fullSweep = false; // a bookmark was removed: drop its whole text at the next write
  let fullGen = 0; // bumped when the queue is dropped, so a late answer to an earlier write marks nothing
  const FULL_WRITE_GAP = 5000;

  function queueFull(entries) {
    // q: when the item was first queued here (a save keeps its own); an item queued before a clear is skipped.
    for (const e of entries) {
      const prev = fullQueue.get(e.id);
      fullQueue.set(e.id, { ...(prev || {}), ...e, q: Math.min(prev ? prev.q : Infinity, e.q || Date.now()) });
    }
    scheduleFull();
  }

  function scheduleFull() {
    if ((!fullQueue.size && !fullSweep) || fullTimer) return;
    fullTimer = setTimeout(flushFull, Math.max(0, FULL_WRITE_GAP - (Date.now() - fullLastWrite)));
  }

  function dropFullQueue() {
    fullGen++;
    fullQueue.clear();
    fullKept.clear();
    bodyKept.clear();
    fullSweep = false;
    if (fullTimer) clearTimeout(fullTimer);
    fullTimer = null;
  }

  function flushFull() {
    fullTimer = null;
    if (!savedOn()) return dropFullQueue();
    const batch = [...fullQueue].map(([id, e]) => [id, e.q, e]);
    fullQueue.clear();
    fullSweep = false;
    fullLastWrite = Date.now();
    // Written by the service worker, behind other tabs' writes and imports (store.updateSavedFull there).
    const gen = fullGen;
    chrome.runtime.sendMessage({ type: "xh-full-write", batch }).then((r) => {
      if (!r || !r.ok || !Array.isArray(r.kept) || gen !== fullGen) return;
      const kept = new Set(r.kept);
      for (const [id, , e] of batch) {
        if (!kept.has(id)) continue;
        if (e.x) fullKept.add(id);
        if (e.b) bodyKept.add(id);
      }
    }).catch(() => {});
  }

  // Switched off, or the library was cleared (Options → Clear saved posts, delete all data, import; they set
  // settings.savedClearedAt): what was waiting is dropped, so a write already queued can't bring cleared posts
  // back or change the library while the feature is off. Removing the last saved post is not a clear.
  function dropSavedQueue() {
    dropFullQueue();
    savedQueue.clear();
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = null;
  }

  function flushSaved() {
    savedTimer = null;
    if (!savedOn()) {
      savedQueue.clear();
      return;
    }
    if (!savedQueue.size) return;
    const cleared = S.settings.savedClearedAt;
    const batch = [...savedQueue].filter(([, b]) => !(cleared > 0 && cleared <= Date.now() && b.q <= cleared));
    savedQueue.clear();
    const now = Date.now();
    savedLastWrite = now;
    // The switch and clear time are checked again when the write runs, and a clear landing during it is undone
    // (store.updateClearable).
    const items = batch.map(([id, b]) => [id, b.q, b]);
    store.updateClearable("saved", { on: "savedPosts", cleared: "savedClearedAt" }, items, (s, id, b) => {
      const prev = s.saved[id];
      if (!b.on) {
        delete s.saved[id];
        return;
      }
      if (b.fill && !prev) return; // removed meanwhile
      const entry = { ...(prev || {}), ...postCopy(id) };
      if (!prev) {
        // Seen on the bookmarks page first: saved before Xhandy, sorted by when it was posted.
        entry.s = b.page ? entry.t || now : now;
        if (b.page) entry.p = 1;
      }
      const clean = store.cleanSavedRecord(entry);
      if (clean) s.saved[id] = clean;
    }).then(() => {
      // Then the whole text and body this page holds for posts just saved, and a sweep after a removal.
      const whole = [];
      for (const [id, b] of batch) {
        if (!b.on) {
          fullSweep = true;
          fullKept.delete(id);
          bodyKept.delete(id);
          continue;
        }
        const e = { id, q: b.q };
        if (longTexts.has(id) && !fullKept.has(id)) e.x = longTexts.get(id);
        if (recentBodies.has(id) && !bodyKept.has(id)) e.b = recentBodies.get(id);
        if (e.x || e.b) whole.push(e);
      }
      // At the 3,000-save cap a new save drops the oldest one from the library: sweep its whole text too.
      if (S.saved && Object.keys(S.saved).length >= store.MAX_SAVED && batch.some(([, b]) => b.on && !b.fill)) fullSweep = true;
      if (whole.length) queueFull(whole);
      else scheduleFull();
    }).catch(() => {});
  }

  // ---------- hot posts: fast-growing posts the user scrolled past (Alt+T) ----------
  // Built only in the decorate pass, from posts X showed on the page. Xhandy never loads, scrolls or asks X for
  // anything to find them.

  const hotQueue = new Map(); // post id -> entry waiting for the next write
  let hotTimer = null;
  let hotLastWrite = 0;
  const HOT_WRITE_GAP = 5000; // at most one write every 5 s while scrolling

  function hotOn() {
    return !!(S && S.settings && S.settings.hotPosts);
  }

  // A post on the page is kept when it is growing at least as fast as the warm heat chip, is not older than the
  // stale limit, and X marked it neither as a reply nor as promoted. A post X sent no data about is skipped. The
  // caller already left out the user's own posts.
  function considerHot(info, stale, now) {
    if (!hotOn() || stale) return;
    const rate = viewsPerHour(info);
    if (rate == null || !(rate >= S.settings.heatWarm)) return;
    const c = postCopies.get(info.id);
    if (!c || c.reply || c.ad) return;
    const entry = { ...postCopy(info.id), h: info.handle, t: info.time, v: views.get(info.id).n, q: Math.round(rate), s: now };
    // Only a new post or new numbers make a write; seeing the same numbers again does not.
    const prev = hotQueue.get(info.id) || (S.hot && S.hot[info.id]);
    if (prev && prev.v === entry.v && prev.l === entry.l && prev.r === entry.r && (prev.x || !entry.x)) return;
    hotQueue.set(info.id, entry);
    if (!hotTimer) hotTimer = setTimeout(flushHot, Math.max(0, HOT_WRITE_GAP - (Date.now() - hotLastWrite)));
  }

  // Switched off, or the list was cleared (Options → Clear hot posts, delete all data, import; they set
  // settings.hotClearedAt): what was waiting is dropped, so a queued write can't bring cleared posts back.
  function dropHotQueue() {
    hotQueue.clear();
    if (hotTimer) clearTimeout(hotTimer);
    hotTimer = null;
  }

  function flushHot() {
    hotTimer = null;
    if (!hotOn()) {
      hotQueue.clear();
      return;
    }
    const cleared = S.settings.hotClearedAt;
    const batch = [...hotQueue].filter(([, e]) => !(cleared > 0 && cleared <= Date.now() && e.s <= cleared));
    hotQueue.clear();
    if (!batch.length) return;
    hotLastWrite = Date.now();
    // The switch and clear time are checked again when the write runs, and a clear landing during it is undone
    // (store.updateClearable).
    const items = batch.map(([id, e]) => [id, e.s, e]);
    store.updateClearable("hot", { on: "hotPosts", cleared: "hotClearedAt" }, items, (s, id, e) => {
      const prev = s.hot[id] || {};
      const entry = { ...prev, ...e };
      if (prev.x && (!e.x || prev.x.length > e.x.length)) entry.x = prev.x; // keep the fuller text
      const clean = store.cleanHotRecord(entry);
      if (clean) s.hot[id] = clean;
    }).catch(() => {});
  }

  // ---------- "not following you back" panel (Alt+U or the toolbar popup) ----------
  // Read-only list of accounts you follow that don't follow you, from data X already sent.
  // Each row only links to the profile; there is no unfollow button and no bulk action.

  const PANEL_MAX = 300;
  const PANEL_STORAGE_KEY = "xh:panel";
  const PANEL_MODES = new Set(["nfb", "keys", "review", "saved", "hot"]);
  const HOT_TABS = new Set(["seen", "following"]);
  let panelEl = null;
  let panelQuery = "";
  let panelMode = "nfb"; // "nfb", "keys", "review", "saved" or "hot"
  let hotTab = "seen"; // the hot view's tab: "seen" (all) or "following"

  function readPanel() {
    try {
      const raw = sessionStorage.getItem(PANEL_STORAGE_KEY);
      if (!raw) return null;
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch (_) {
        clearPanel();
        return null;
      }
      if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        !PANEL_MODES.has(data.m) ||
        typeof data.q !== "string" ||
        data.q.length > 50 ||
        typeof data.y !== "number" ||
        !Number.isFinite(data.y) ||
        data.y < 0
      ) {
        clearPanel();
        return null;
      }
      // The hot view's tab: anything but a known value means the first tab.
      return { m: data.m, q: data.q, y: data.y, h: HOT_TABS.has(data.h) ? data.h : "seen" };
    } catch (_) {
      return null;
    }
  }

  function savePanel() {
    if (!panelEl || panelEl.hidden) return;
    try {
      const search = panelEl.querySelector(".xh-panel-search");
      const list = panelEl.querySelector(".xh-panel-list");
      const q = search ? search.value : (panelQuery || "");
      const y = list ? list.scrollTop : 0;
      sessionStorage.setItem(
        PANEL_STORAGE_KEY,
        JSON.stringify({ m: panelMode, q, y, h: hotTab })
      );
    } catch (_) {}
  }

  function clearPanel() {
    try {
      sessionStorage.removeItem(PANEL_STORAGE_KEY);
    } catch (_) {}
  }

  function restorePanel() {
    const saved = readPanel();
    if (!saved) return;
    if (saved.m === "keys" && (!S || !S.settings || !S.settings.keyAccounts)) {
      clearPanel();
      return;
    }
    if (saved.m === "review" && (!S || !S.settings || !S.settings.review)) {
      clearPanel();
      return;
    }
    if (saved.m === "saved" && !savedOn()) {
      clearPanel();
      return;
    }
    if (saved.m === "hot" && !hotOn()) {
      clearPanel();
      return;
    }
    hotTab = saved.h;
    togglePanel(true, saved.m, { focus: false });
    const search = panelEl.querySelector(".xh-panel-search");
    if (search) search.value = saved.q;
    panelQuery = saved.q.trim().replace(/^@/, "").toLowerCase();
    renderPanel(true);
    const list = panelEl.querySelector(".xh-panel-list");
    if (list) list.scrollTop = saved.y;
    savePanel();
  }

  function navHandle() {
    const a = document.querySelector(SEL.profileLink);
    const m = a && (a.getAttribute("href") || "").match(/^\/([A-Za-z0-9_]{1,15})$/);
    return m ? m[1] : null;
  }

  function myHandle() {
    const nav = navHandle();
    if (nav) return nav;
    const saved = S && S.relMeta && S.relMeta.me && S.relMeta.me.handle;
    return store.isHandle(saved) ? saved : null;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const AVATAR_COLORS = [
    "#6366f1",
    "#8b5cf6",
    "#ec4899",
    "#f43f5e",
    "#ea580c",
    "#d97706",
    "#059669",
    "#0d9488",
    "#0284c7",
    "#2563eb",
    "#7c3aed",
    "#db2777",
  ];

  function avatarColor(handle) {
    let hash = 0;
    const str = String(handle || "");
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }

  function makeAvatar(handle, name) {
    const initial = (name || handle || "?").trim().charAt(0).toUpperCase() || "?";
    const av = el("div", "xh-panel-avatar", initial);
    av.setAttribute("aria-hidden", "true");
    av.style.backgroundColor = avatarColor(handle);
    return av;
  }

  // A panel row: avatar, name, @handle and one line of details. It links to the profile and does nothing else.
  // name: display name if known; shown: the handle as X writes it; mark: a small label after the name.
  function panelRow(h, { name, shown = h, meta, mark }) {
    const a = el("a", "xh-panel-row");
    a.href = "/" + h;
    const nameEl = el("span", "xh-panel-name", name || shown);
    if (mark) nameEl.append(el("span", "xh-quiet-mark", mark));
    const user = el("div", "xh-panel-user");
    user.append(nameEl, el("span", "xh-panel-handle", "@" + shown));
    const body = el("div", "xh-panel-body");
    body.append(user, el("span", "xh-panel-meta", meta));
    a.append(makeAvatar(h, name), body);
    return a;
  }

  function buildPanel() {
    panelEl = el("aside", "xh-panel");
    panelEl.hidden = true;
    panelEl.setAttribute("aria-label", t("nfb_title"));
    const head = el("header", "xh-panel-head");
    const title = el("h2", "xh-panel-title");
    const close = el("button", "xh-panel-close");
    close.type = "button";
    close.title = close.ariaLabel = t("nfb_close");
    close.append(XH.icon("close", 16));
    close.addEventListener("click", () => togglePanel(false));
    head.append(title, close);

    const searchWrap = el("div", "xh-panel-search-wrap");
    searchWrap.append(XH.icon("search", 14));
    const search = el("input", "xh-panel-search");
    search.type = "search";
    search.placeholder = t("nfb_search");
    search.addEventListener("input", () => {
      panelQuery = search.value.trim().replace(/^@/, "").toLowerCase();
      renderPanel(true);
      savePanel();
    });
    searchWrap.append(search);

    const list = el("ol", "xh-panel-list");
    let scrollTimer = null;
    let lastScroll = 0;
    list.addEventListener("scroll", () => {
      const now = Date.now();
      const remaining = 250 - (now - lastScroll);
      if (remaining <= 0) {
        if (scrollTimer) {
          clearTimeout(scrollTimer);
          scrollTimer = null;
        }
        lastScroll = now;
        savePanel();
      } else if (!scrollTimer) {
        scrollTimer = setTimeout(() => {
          scrollTimer = null;
          lastScroll = Date.now();
          savePanel();
        }, remaining);
      }
    });

    panelEl.append(head, el("div", "xh-panel-info"), searchWrap, list, el("footer", "xh-panel-foot"));
    // Keep X's single-key shortcuts (j, k, l, r…) from firing while typing in the search box.
    // Alt shortcuts (Alt+K, Alt+U, Alt+H) and Escape are allowed through.
    panelEl.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.altKey) return;
      e.stopPropagation();
    });
    document.body.appendChild(panelEl);
  }

  function togglePanel(open, mode, opts) {
    if (!panelEl) buildPanel();
    const focus = !opts || opts.focus !== false;
    if (mode && mode !== panelMode) {
      panelMode = mode;
      panelQuery = "";
      const search = panelEl.querySelector(".xh-panel-search");
      if (search) search.value = "";
      if (open == null) open = true;
    }
    const searchWrap = panelEl.querySelector(".xh-panel-search-wrap");
    if (searchWrap) searchWrap.hidden = (panelMode === "review");
    const show = open == null ? panelEl.hidden : open;
    panelEl.hidden = !show;
    if (show) {
      renderPanel(true);
      if (focus && panelMode !== "review") {
        panelEl.querySelector(".xh-panel-search").focus({ preventScroll: true });
      }
      savePanel();
    } else {
      clearPanel();
    }
  }

  let panelLang = null;
  function renderPanel(force) {
    if (!S || !panelEl || panelEl.hidden) return;
    // The render keys don't include the language: redraw when it changes.
    if (panelLang !== XH.lang) {
      panelLang = XH.lang;
      force = true;
    }
    const searchWrap = panelEl.querySelector(".xh-panel-search-wrap");
    if (searchWrap) searchWrap.hidden = (panelMode === "review");
    if (panelMode === "keys") {
      renderKeysPanel(force);
    } else if (panelMode === "review") {
      renderReviewPanel(force);
    } else if (panelMode === "saved") {
      renderSavedPanel(force);
    } else if (panelMode === "hot") {
      renderHotPanel(force);
    } else {
      renderNfbPanel(force);
    }
  }

  // A row for someone else's post: author, up to three lines of text, details. It links to the post on X.
  function postRow(id, e, meta) {
    const a = el("a", "xh-panel-row xh-post-row");
    a.href = (e.h ? "/" + e.h : "/i") + "/status/" + id;
    const body = el("div", "xh-panel-body");
    if (e.h) {
      const user = el("div", "xh-panel-user");
      user.append(el("span", "xh-panel-name", e.n || e.h), el("span", "xh-panel-handle", "@" + e.h));
      body.append(user);
    }
    const title = e.a && e.a.t;
    if (title) {
      const line = el("span", "xh-post-text");
      line.append(el("span", "xh-post-kind", t("saved_article")), " ", title);
      body.append(line);
    } else body.append(el("span", e.x ? "xh-post-text" : "xh-post-text xh-panel-muted", e.x || t("saved_no_text")));
    body.append(el("span", "xh-panel-meta", meta));
    a.append(makeAvatar(e.h || "x", e.n), body);
    return a;
  }

  // Counts as last seen; counts never seen are left out, not shown as 0.
  function postCounts(e) {
    const parts = [];
    if (typeof e.v === "number") parts.push(XH.compact(e.v) + " " + t("rev_views"));
    if (typeof e.l === "number") parts.push(XH.compact(e.l) + " " + t("rev_likes"));
    if (typeof e.r === "number") parts.push(XH.compact(e.r) + " " + t("unit_replies"));
    return parts;
  }

  function postMatches(e) {
    if (!panelQuery) return true;
    return [e.x, e.h, e.n, e.a && e.a.t, e.a && e.a.s].some((v) => typeof v === "string" && v.toLowerCase().includes(panelQuery));
  }

  function renderSavedPanel(force) {
    panelEl.setAttribute("aria-label", t("saved_title"));
    const now = Date.now();
    const all = Object.entries(S.saved || {}).filter(([id, e]) => store.isId(id) && e && (!e.h || store.isHandle(e.h)));
    const matching = all.filter(([, e]) => postMatches(e)).sort(([, a], [, b]) => b.s - a.s);
    const shown = matching.slice(0, PANEL_MAX);
    const key = JSON.stringify(["saved", shown.map(([id, e]) => [id, e.s, e.v, e.l, e.r, !!e.x, e.n, e.a && e.a.t]), all.length, panelQuery]);
    if (!force && panelEl.dataset.key === key) return;
    panelEl.dataset.key = key;

    panelEl.querySelector(".xh-panel-title").replaceChildren(t("saved_title"), el("span", "xh-panel-count", String(all.length)));
    panelEl.querySelector(".xh-panel-info").replaceChildren(el("p", "xh-panel-muted", t("saved_hint")));
    const list = panelEl.querySelector(".xh-panel-list");
    list.replaceChildren(
      ...shown.map(([id, e]) => {
        const li = el("li");
        const when = e.p === 1 ? t("saved_before") : t("saved_ago", { ago: XH.ago(e.s, now) });
        li.append(postRow(id, e, [when, ...postCounts(e)].join(" · ")));
        return li;
      })
    );
    if (!all.length) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("saved_empty")));
    } else if (!shown.length) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_empty")));
    } else if (matching.length > PANEL_MAX) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_more", { n: PANEL_MAX, total: matching.length })));
    }
    panelEl.querySelector(".xh-panel-foot").replaceChildren(el("div", "xh-panel-foot-text", t("saved_footer", { n: store.MAX_SAVED })));
  }

  // Two tabs: every hot post, or only those whose author the user follows (as far as xh:rel knows).
  function renderHotPanel(force) {
    panelEl.setAttribute("aria-label", t("hot_title"));
    const now = Date.now();
    const all = Object.entries(S.hot || {}).filter(([id, e]) => store.isId(id) && e && store.isHandle(e.h));
    const followed = ([, e]) => {
      const r = S.rel && S.rel[e.h.toLowerCase()];
      return !!(r && r.f);
    };
    const following = all.filter(followed);
    const pool = hotTab === "following" ? following : all;
    const matching = pool.filter(([, e]) => postMatches(e)).sort(([, a], [, b]) => b.q - a.q);
    const shown = matching.slice(0, PANEL_MAX);
    const key = JSON.stringify(["hot", hotTab, shown.map(([id, e]) => [id, e.q, e.v, e.l, e.r, !!e.x, e.n]), all.length, following.length, panelQuery]);
    if (!force && panelEl.dataset.key === key) return;
    panelEl.dataset.key = key;

    panelEl.querySelector(".xh-panel-title").replaceChildren(t("hot_title"), el("span", "xh-panel-count", String(all.length)));
    const tabs = el("div", "xh-hot-tabs");
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", t("hot_title"));
    for (const [k, n] of [["seen", all.length], ["following", following.length]]) {
      const b = el("button", "xh-hot-tab", t("hot_tab_" + k) + " " + n);
      b.type = "button";
      b.dataset.tab = k;
      b.setAttribute("aria-pressed", String(hotTab === k));
      b.addEventListener("click", (e) => {
        if (!e.isTrusted || hotTab === k) return;
        hotTab = k;
        renderPanel(true);
        savePanel();
        const again = panelEl.querySelector('.xh-hot-tab[data-tab="' + k + '"]');
        if (again) again.focus({ preventScroll: true });
      });
      tabs.append(b);
    }
    panelEl.querySelector(".xh-panel-info").replaceChildren(tabs, el("p", "xh-panel-muted", t(hotTab === "following" ? "hot_hint_following" : "hot_hint")));
    const list = panelEl.querySelector(".xh-panel-list");
    const y = list.scrollTop;
    list.replaceChildren(
      ...shown.map(([id, e]) => {
        const li = el("li");
        li.append(postRow(id, e, [t("per_hour", { n: XH.compact(e.q) }), XH.ago(e.t, now), ...postCounts(e)].join(" · ")));
        return li;
      })
    );
    if (!pool.length) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t(hotTab === "following" ? "hot_empty_following" : "hot_empty")));
    } else if (!shown.length) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_empty")));
    } else if (matching.length > PANEL_MAX) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_more", { n: PANEL_MAX, total: matching.length })));
    }
    list.scrollTop = y; // a refresh while open keeps the place in the list
    panelEl.querySelector(".xh-panel-foot").replaceChildren(el("div", "xh-panel-foot-text", t("hot_footer", { n: store.MAX_HOT })));
  }

  function renderNfbPanel(force) {
    panelEl.setAttribute("aria-label", t("nfb_title"));
    const now = Date.now();
    const me = (myHandle() || "").toLowerCase();
    // isHandle: each row links to "/" + handle, so a stored "/evil.com" must never become "//evil.com".
    const all = Object.entries(S.rel).filter(([h, r]) => r && r.f && h !== me && store.isHandle(h));
    const rows = store.notFollowingBack(S.rel, me);
    const matches = ([h, r]) => !panelQuery || h.includes(panelQuery) || (r.n || "").toLowerCase().includes(panelQuery);
    // Mutuals who stopped following back and haven't been dismissed go on top, newest first.
    const isRecent = ([, r]) => r.lostAt != null && !r.ackAt;
    const recent = rows.filter((x) => isRecent(x) && matches(x)).sort(([, a], [, b]) => b.lostAt - a.lostAt);
    const matching = rows.filter((x) => !isRecent(x) && matches(x));
    const shown = matching.slice(0, PANEL_MAX);
    const today = S.days[store.dayKey()] || {};
    const key = JSON.stringify([
      "nfb",
      recent.map(([h, r]) => [h, r.n, r.lostAt, r.mAt, r.fo, r.fg]),
      shown.map(([h, r]) => [h, r.n, r.t, r.fo, r.fg]),
      rows.length,
      S.relMeta.scan,
      today.unfollows,
      me,
      panelQuery,
    ]);
    if (!force && panelEl.dataset.key === key) return;
    panelEl.dataset.key = key;

    panelEl.querySelector(".xh-panel-title").replaceChildren(t("nfb_title"), el("span", "xh-panel-count", String(rows.length)));

    const info = panelEl.querySelector(".xh-panel-info");
    const [before, after] = t("nfb_hint", { link: "\u0000" }).split("\u0000");
    const link = el("a", null, t("nfb_link"));
    link.href = me ? `/${me}/following` : "/";
    const p1 = el("p");
    p1.append(before, link, after);
    const p2 = el("p", "xh-panel-muted", S.relMeta.scan ? t("nfb_scan", { ago: XH.ago(S.relMeta.scan, now) }) : t("nfb_noscan"));
    info.replaceChildren(p1, p2);
    // If X stops sending "followed_by", every account would look like it doesn't follow back.
    const mutual = all.length - rows.length;
    if (all.length >= 20 && mutual === 0) {
      const warnP = el("p", "xh-panel-warn");
      warnP.append(XH.icon("warn", 14), document.createTextNode(" " + t("nfb_suspect", { n: all.length })));
      info.append(warnP);
    }

    const list = panelEl.querySelector(".xh-panel-list");
    list.replaceChildren();
    if (recent.length) {
      list.append(el("li", "xh-panel-section", t("nfb_recent", { n: recent.length })));
      for (const [h, r] of recent) {
        const li = el("li", "xh-panel-recent");
        // When they were last seen as mutuals tells how recent the unfollow really is.
        const meta = [t("nfb_lost", { ago: XH.ago(r.lostAt, now) })];
        if (typeof r.fo === "number") meta.push(t("nfb_size_fo", { n: XH.compact(r.fo) }));
        if (typeof r.fg === "number") meta.push(t("nfb_size_fg", { n: XH.compact(r.fg) }));
        if (r.mAt != null) meta.push(t("nfb_was", { ago: XH.ago(r.mAt, now) }));
        const p = S.people[h];
        if (p && p.likes + p.replies > 0) meta.push(t("nfb_you", { n: p.likes + p.replies }));
        const a = panelRow(h, { name: r.n, meta: meta.join(" · ") });

        const dismiss = el("button", "xh-panel-dismiss");
        dismiss.type = "button";
        dismiss.title = dismiss.ariaLabel = t("nfb_dismiss", { h });
        dismiss.append(XH.icon("close", 14));
        dismiss.addEventListener("click", (e) => {
          if (!e.isTrusted) return;
          store.update(["rel"], (s) => {
            if (s.rel[h]) s.rel[h].ackAt = Date.now();
          });
        });
        li.append(a, dismiss);
        list.append(li);
      }
      if (shown.length) list.append(el("li", "xh-panel-section", t("nfb_rest")));
    }
    list.append(
      ...shown.map(([h, r]) => {
        const li = el("li");
        const meta = [t("nfb_seen", { ago: XH.ago(r.t, now) })];
        if (now - r.t > S.settings.relStaleDays * 86400000) meta[0] += t("rel_stale");
        if (typeof r.fo === "number") meta.push(t("nfb_size_fo", { n: XH.compact(r.fo) }));
        if (typeof r.fg === "number") meta.push(t("nfb_size_fg", { n: XH.compact(r.fg) }));
        const p = S.people[h];
        if (p && p.likes + p.replies > 0) meta.push(t("nfb_you", { n: p.likes + p.replies }));
        li.append(panelRow(h, { name: r.n, meta: meta.join(" · ") }));
        return li;
      })
    );
    if (!shown.length && !recent.length) list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_empty")));
    if (matching.length > PANEL_MAX) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_more", { n: PANEL_MAX, total: matching.length })));
    }

    const foot = panelEl.querySelector(".xh-panel-foot");
    foot.replaceChildren();
    const footText = el("div", "xh-panel-foot-text", t("nfb_footer", {
      n: today.unfollows || 0,
      limit: S.settings.unfollowLimit,
    }));
    const footBar = el("div", "xh-panel-foot-bar");
    const footFill = el("div", "xh-panel-foot-fill");
    const unfollowLimit = S.settings.unfollowLimit || 20;
    const unfollowRatio = Math.min(1, Math.max(0, (today.unfollows || 0) / unfollowLimit));
    footFill.style.width = Math.round(unfollowRatio * 100) + "%";
    if (unfollowRatio >= 1) footFill.dataset.state = "warn";
    footBar.append(footFill);
    foot.append(footText, footBar);
  }

  function renderKeysPanel(force) {
    panelEl.setAttribute("aria-label", t("key_panel_title"));
    const now = Date.now();
    const quietDays = (S.settings && S.settings.quietDays) || 14;

    const all = store.quietKeys(S.keys, S.people, quietDays, now);
    const quietCount = all.filter((item) => item.isQuiet).length;

    const matching = all.filter(
      (item) => !panelQuery || item.h.includes(panelQuery) || (item.entry.h || "").toLowerCase().includes(panelQuery)
    );
    const shown = matching.slice(0, PANEL_MAX);

    const key = JSON.stringify([
      "keys",
      shown.map((x) => [x.h, x.entry.h, x.latest, x.isQuiet]),
      all.length,
      quietCount,
      quietDays,
      panelQuery,
    ]);
    if (!force && panelEl.dataset.key === key) return;
    panelEl.dataset.key = key;

    const countText = all.length + (quietCount > 0 ? " · " + t("key_quiet_count", { n: quietCount }) : "");
    panelEl.querySelector(".xh-panel-title").replaceChildren(t("key_panel_title"), el("span", "xh-panel-count", countText));

    const info = panelEl.querySelector(".xh-panel-info");
    info.replaceChildren(el("p", "xh-panel-muted", t("key_panel_hint")));

    const list = panelEl.querySelector(".xh-panel-list");
    list.replaceChildren(
      ...shown.map((item) => {
        const li = el("li");
        const shownHandle = item.entry.h || item.h;
        const youStr = item.youLast ? XH.ago(item.youLast, now) : t("key_never");
        const themStr = item.themLast ? XH.ago(item.themLast, now) : t("key_never");
        li.append(
          panelRow(item.h, {
            name: (S.rel && S.rel[item.h] && S.rel[item.h].n) || shownHandle,
            shown: shownHandle,
            meta: t("key_both_last", { you: youStr, them: themStr }),
            mark: item.isQuiet ? t("key_quiet") : null,
          })
        );
        return li;
      })
    );

    if (!all.length) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("key_empty_hint")));
    } else if (!shown.length) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_empty")));
    } else if (matching.length > PANEL_MAX) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("nfb_more", { n: PANEL_MAX, total: matching.length })));
    }

    const foot = panelEl.querySelector(".xh-panel-foot");
    foot.replaceChildren(el("div", "xh-panel-foot-text", t("key_panel_footer", { days: quietDays })));
  }

  function renderReviewPanel(force) {
    panelEl.setAttribute("aria-label", t("rev_title"));
    panelEl.querySelector(".xh-panel-title").replaceChildren(t("rev_title"));

    const searchWrap = panelEl.querySelector(".xh-panel-search-wrap");
    if (searchWrap) searchWrap.hidden = true;

    const now = Date.now();
    const mine = S.mine || {};
    const days = S.days || {};
    const hasRecords = Object.keys(mine).length > 0;

    const w = XH.review.week(mine, now);
    const g = XH.review.growth(days, now);
    const grps = XH.review.groups(mine, S.settings, now);
    const topReps = XH.review.topReplies(mine, now, 10);

    let lastReceived = 0;
    for (const r of Object.values(mine)) {
      if (r && typeof r.u === "number" && r.u > lastReceived) {
        lastReceived = r.u;
      }
    }

    const key = JSON.stringify([
      "review",
      Object.keys(mine).length,
      lastReceived,
      w,
      g.d7,
      g.d30,
      topReps.map((r) => [r.id, r.v, r.l]),
      S.settings?.review,
      myHandle(),
    ]);
    if (!force && panelEl.dataset.key === key) return;
    panelEl.dataset.key = key;

    // Info header: summary stats, growth, SVG chart
    const info = panelEl.querySelector(".xh-panel-info");
    info.replaceChildren();

    const summary = el("div", "xh-rev-summary");
    const statReplies = el("div", "xh-rev-stat");
    statReplies.append(
      el("div", "xh-rev-stat-num", XH.compact(w.n)),
      el("div", "xh-rev-stat-label", t("rev_7d_replies"))
    );
    const statMedian = el("div", "xh-rev-stat");
    statMedian.append(
      el("div", "xh-rev-stat-num", w.median != null ? XH.compact(w.median) : "-"),
      el("div", "xh-rev-stat-label", t("rev_7d_median"))
    );
    summary.append(statReplies, statMedian);
    info.append(summary);

    const fmtChange = (n) => (n > 0 ? "+" + XH.compact(n) : XH.compact(n));
    if (g.d7 != null || g.d30 != null) {
      const growthDiv = el("div", "xh-rev-growth");
      if (g.d7 != null) {
        growthDiv.append(el("span", "xh-rev-growth-item", t("rev_growth_7d", { n: fmtChange(g.d7) })));
      }
      if (g.d30 != null) {
        growthDiv.append(el("span", "xh-rev-growth-item", t("rev_growth_30d", { n: fmtChange(g.d30) })));
      }
      info.append(growthDiv);
    } else {
      info.append(el("div", "xh-panel-muted xh-rev-growth-note", t("rev_growth_few_days")));
    }

    const chartWrap = el("div", "xh-rev-chart-wrap");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "xh-rev-chart");
    svg.setAttribute("viewBox", "0 0 300 80");
    svg.setAttribute("aria-hidden", "true");

    const maxReplies = Math.max(1, ...g.series.map((s) => s.replies || 0));
    for (let i = 0; i < 30; i++) {
      const entry = g.series[i];
      const rCount = entry.replies || 0;
      const barHeight = rCount > 0 ? Math.max(3, Math.round((rCount / maxReplies) * 50)) : 1;
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("class", "xh-chart-bar" + (rCount > 0 ? " has-replies" : ""));
      rect.setAttribute("x", String(i * 10 + 2));
      rect.setAttribute("y", String(75 - barHeight));
      rect.setAttribute("width", "6");
      rect.setAttribute("height", String(barHeight));
      rect.setAttribute("rx", "1");
      const titleEl = document.createElementNS("http://www.w3.org/2000/svg", "title");
      titleEl.textContent = `${entry.day}: ${rCount} ${t("hud_replies")}`;
      rect.appendChild(titleEl);
      svg.appendChild(rect);
    }

    const snapshots = g.series.map((s, idx) => ({ ...s, idx })).filter((s) => s.followers !== null);
    if (snapshots.length >= 1) {
      const fVals = snapshots.map((s) => s.followers);
      const minF = Math.min(...fVals);
      const maxF = Math.max(...fVals);
      const fRange = maxF - minF;

      const getY = (val) => {
        if (fRange <= 0) return 40;
        return 60 - Math.round(((val - minF) / fRange) * 45);
      };

      const segments = [];
      let curSeg = [];
      for (let i = 0; i < 30; i++) {
        const entry = g.series[i];
        if (entry.followers !== null) {
          const cx = i * 10 + 5;
          const cy = getY(entry.followers);
          curSeg.push({ cx, cy, day: entry.day, val: entry.followers });
        } else {
          if (curSeg.length) {
            segments.push(curSeg);
            curSeg = [];
          }
        }
      }
      if (curSeg.length) segments.push(curSeg);

      for (const seg of segments) {
        if (seg.length >= 2) {
          const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          polyline.setAttribute("class", "xh-chart-line");
          polyline.setAttribute("points", seg.map((p) => `${p.cx},${p.cy}`).join(" "));
          svg.appendChild(polyline);
        }
        for (const pt of seg) {
          const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          circle.setAttribute("class", "xh-chart-dot");
          circle.setAttribute("cx", String(pt.cx));
          circle.setAttribute("cy", String(pt.cy));
          circle.setAttribute("r", seg.length === 1 ? "2.5" : "1.5");
          const cTitle = document.createElementNS("http://www.w3.org/2000/svg", "title");
          cTitle.textContent = `${pt.day}: ${XH.compact(pt.val)}`;
          circle.appendChild(cTitle);
          svg.appendChild(circle);
        }
      }
    }
    chartWrap.appendChild(svg);
    info.append(chartWrap);

    // List: groups and top replies
    const list = panelEl.querySelector(".xh-panel-list");
    list.replaceChildren();

    if (!hasRecords) {
      list.append(el("li", "xh-panel-muted xh-panel-empty", t("rev_empty_hint")));
    } else {
      list.append(el("li", "xh-panel-section", t("rev_what_gets_seen")));

      const dimKeys = ["delay", "size", "heat"];
      for (const dim of dimKeys) {
        const dimContainer = el("li", "xh-rev-dim");
        dimContainer.append(el("div", "xh-rev-dim-title", t("rev_dim_" + dim)));
        for (const grp of grps[dim]) {
          const row = el("div", "xh-rev-group-row");
          const left = el("div", "xh-rev-group-name");
          left.append(document.createTextNode(t("rev_grp_" + grp.id)));
          if (grp.best) {
            left.append(el("span", "xh-rev-best", t("rev_best")));
          }
          const right = el("span", "xh-rev-val");
          if (grp.median !== null) {
            const b = el("b", null, XH.compact(grp.median));
            const muted = el("span", "xh-panel-muted", ` (${grp.n})`);
            right.append(b, muted);
          } else {
            right.className += " xh-panel-muted";
            right.textContent = `${grp.n} · ${t("rev_few_replies")}`;
          }
          row.append(left, right);
          dimContainer.append(row);
        }
        list.append(dimContainer);
      }

      if (topReps.length) {
        list.append(el("li", "xh-panel-section", t("rev_top_replies")));
        const me = myHandle();
        for (const r of topReps) {
          const li = el("li", "xh-rev-reply-item");
          const a = el("a", "xh-panel-row xh-rev-reply-link");
          a.href = `/${me || "i"}/status/${r.id}`;

          const body = el("div", "xh-panel-body");
          const userRow = el("div", "xh-panel-user");
          if (r.to) {
            userRow.append(el("span", "xh-panel-handle", "@" + r.to));
          }
          userRow.append(el("span", "xh-panel-meta", XH.ago(r.t, now)));
          body.append(userRow);

          if (r.x) {
            body.append(el("div", "xh-rev-text", r.x));
          }

          const metaRow = el("div", "xh-rev-reply-meta");
          const viewsPart = `${XH.compact(r.v)} ${t("rev_views")}`;
          // Likes X never sent are unknown, not zero.
          metaRow.textContent = typeof r.l === "number" ? `${viewsPart} · ${XH.compact(r.l)} ${t("rev_likes")}` : viewsPart;
          body.append(metaRow);

          a.append(makeAvatar(r.to || me || "?", r.to || me), body);
          li.append(a);
          list.append(li);
        }
      }
    }

    // Foot: last-updated and Replies tab link
    const foot = panelEl.querySelector(".xh-panel-foot");
    foot.replaceChildren();

    const pUpdated = el("p", "xh-panel-foot-text");
    if (lastReceived > 0) {
      pUpdated.textContent = t("rev_updated", { ago: XH.ago(lastReceived, now) });
    } else {
      pUpdated.textContent = t("rev_not_updated");
    }
    foot.append(pUpdated);

    const me = myHandle();
    if (me) {
      const pLink = el("p", "xh-panel-foot-text xh-panel-muted");
      const [before, after] = t("rev_replies_hint", { link: "\u0000" }).split("\u0000");
      const a = el("a", "xh-rev-replies-link", t("rev_replies_link"));
      a.href = `/${me}/with_replies`;
      pLink.append(before || "", a, after || "");
      foot.append(pLink);
    }
  }

  // The toolbar popup's button opens the panel in this tab.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "xh-panel") {
      const mode = msg.mode || "nfb";
      if (mode === "keys" && (!S || !S.settings || !S.settings.keyAccounts)) return;
      if (mode === "review" && (!S || !S.settings || !S.settings.review)) return;
      if (mode === "saved" && !savedOn()) return;
      if (mode === "hot" && !hotOn()) return;
      togglePanel(true, mode);
    }
  });

  // ---------- wiring ----------

  let annotateTimer = null;
  new MutationObserver((records) => {
    clearTimeout(annotateTimer);
    annotateTimer = setTimeout(annotateAll, 250);
    if (!S) return;
    // New posts get their badge now, before the frame is drawn. Going back makes X remount a list at a
    // saved position; a post that grows after X has measured it makes X's list jump.
    const fresh = new Set();
    const legacy = !!document.querySelector(XH.posts.LEGACY);
    let posts = null; // without X's post mark: found once for this batch, when something was added
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || node.closest(".xh-badge")) continue;
        if (legacy) {
          const article = node.closest(XH.posts.LEGACY);
          if (article) fresh.add(article);
          else node.querySelectorAll(XH.posts.LEGACY).forEach((a) => fresh.add(a));
          continue;
        }
        if (!posts) posts = findPosts(document);
        for (const p of posts) if (p.contains(node) || node.contains(p)) fresh.add(p);
      }
    }
    fresh.forEach(annotate);
  }).observe(document.body, { childList: true, subtree: true });

  store.onChange((s) => {
    const prevCleared = S && S.settings ? S.settings.savedClearedAt : null;
    const prevHotCleared = S && S.settings ? S.settings.hotClearedAt : null;
    S = s;
    if (!savedOn() || (prevCleared != null && s.settings && s.settings.savedClearedAt !== prevCleared)) dropSavedQueue();
    if (!hotOn() || (prevHotCleared != null && s.settings && s.settings.hotClearedAt !== prevHotCleared)) dropHotQueue();
    if (s && s.settings) XH.setLang(XH.resolveLang(s.settings.lang, navigator.language));
    if (!s.settings.dupWarn) hideDup();
    if (panelMode === "keys" && s.settings && !s.settings.keyAccounts) togglePanel(false);
    if (panelMode === "review" && s.settings && !s.settings.review) togglePanel(false);
    if (panelMode === "saved" && s.settings && !s.settings.savedPosts) togglePanel(false);
    if (panelMode === "hot" && s.settings && !s.settings.hotPosts) togglePanel(false);
    if (!s.settings.localNotes) closeNoteEditor();
    annotateAll();
    renderHud();
    renderPanel();
  });

  store.get().then((s) => {
    S = s;
    if (s && s.settings) XH.setLang(XH.resolveLang(s.settings.lang, navigator.language));
    annotateAll();
    renderHud();
    // Arrived here from Shift+F's profile fallback? Arm the Follow button.
    resumePendingFollow();
    restorePanel();
    // Ask page-hook.js to replay first-page payloads now that S is loaded.
    const meHandle = myHandle();
    const storedMe = s?.relMeta?.me;
    const meId =
      !meHandle || (storedMe?.handle && storedMe.handle.toLowerCase() === meHandle.toLowerCase())
        ? (storedMe?.id || null)
        : null;
    const me = { handle: meHandle, id: meId };
    window.dispatchEvent(new CustomEvent("xh-ready", { detail: JSON.stringify(me) }));
  });

  // Refresh ages once a minute.
  setInterval(annotateAll, 60000);
})();
