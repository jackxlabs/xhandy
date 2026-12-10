// Helpers for the "modern" e2e layout: converts legacy X HTML fixtures and
// GraphQL JSON mocks into X's new page/data shape without altering old/a/b/c.

export const X_EPOCH = 1288834974657n;

export function toSnowflake(ms, seq = 0) {
  return String(((BigInt(Math.round(ms)) - X_EPOCH) << 22n) | BigInt(seq));
}

export function fromSnowflake(id) {
  return Number((BigInt(id) >> 22n) + X_EPOCH);
}

// Timeline posts on modern X have no <time> element; tweetInfo() reads post time
// from the hook's postTimes map and falls back to Snowflake ID bits. Because several
// timeline posts (#dan, #mine, #fresh2, #narrow, #narrow2, reused 113) have no API
// entry and #old/#carol/#eve have no created_at in the fixtures, we give every
// modern timeline post a real Snowflake ID matching its fixture age and align
// post 111's details.created_at_ms with its 2h age so views/h assertions stay real.
export function createModernIds(now = Date.now()) {
  const specs = [
    ["111", 2 * 3600e3, 1],
    ["112", 3600e3, 2],
    ["113", 3600e3, 3],
    ["222", 3 * 86400e3, 4],
    ["444", 600e3, 5],
    ["555", 1800e3, 6],
    ["666", 900e3, 7],
    ["777", 3600e3, 8],
    ["888", 5 * 3600e3, 9],
    ["889", 5 * 3600e3, 10],
    ["9001", 3600e3, 11],
    ["9002", 86400e3, 12],
    ["9003", 2 * 86400e3, 13],
  ];
  const idMap = {};
  const timeMap = {};
  for (const [oldId, agoMs, seq] of specs) {
    const ms = now - agoMs;
    idMap[oldId] = toSnowflake(ms, seq);
    timeMap[oldId] = ms;
  }
  return { idMap, timeMap };
}

// Focuses a post the way X's j/k does: in modern, focus sits on the div[role="link"]
// wrapper around <article>, while older layouts focus the post element directly.
export async function focusPost(page, layout, id) {
  const sel = layout === "modern" ? `[data-e2e-wrapper="${id}"]` : `#${id}`;
  await page.focus(sel);
}

const RELATIVE_TIME = {
  "t-fresh": "2h",
  "t-fresh2": "1h",
  "t-old": "3d",
  "t-carol": "10m",
  "t-dan": "30m",
  "t-eve": "15m",
  "t-mine": "1h",
  "t-narrow": "5h",
  "t-narrow2": "5h",
  "t-reply": "1h",
  "t-own1": "1h",
  "t-own2": "1d",
  "t-repost": "2d",
};

// Recursively converts a legacy GraphQL response to X's modern shape and drops
// every `legacy` object so a legacy-only reader finds nothing.
export function toModernGraphQL(input, opts = {}) {
  const idMap = opts.idMap || {};
  const timeMap = opts.timeMap || {};
  const mapId = (id) => (id != null && Object.hasOwn(idMap, String(id)) ? idMap[String(id)] : id);
  const ancestors = new Set();

  function convert(node) {
    if (!node || typeof node !== "object") return node;
    if (ancestors.has(node)) throw new Error("toModernGraphQL: cyclic input");
    ancestors.add(node);
    try {
      if (Array.isArray(node)) return node.map(convert);

      const out = {};
      for (const [k, v] of Object.entries(node)) {
        if (k === "legacy") continue;
        if (k === "viewer_v2") {
          out.viewer = convert(v);
        } else if (k === "quoted_status_result") {
          out.quoted_tweet_results = convert(v);
        } else if (k === "notification_icon") {
          out.icon = v;
        } else if (k === "entryId" && typeof v === "string") {
          out[k] = v.replace(/^(tweet-)(\d+)$/, (_, p, id) => p + mapId(id));
        } else {
          out[k] = convert(v);
        }
      }

      // Modern notification templates wrap users and target posts in id_results.
      if (out.__typename === "TimelineNotificationAggregateUserActions") {
        if (Array.isArray(out.from_users)) {
          out.from_users = out.from_users.map((u) =>
            u && u.user_results ? { id_results: u.user_results } : u
          );
        }
        if (Array.isArray(out.target_objects)) {
          out.target_objects = out.target_objects.map((t) =>
            t && t.tweet_results ? { id_results: t.tweet_results } : t
          );
        }
      }

      const legacy = node.legacy;
      if (!legacy || typeof legacy !== "object") return out;

      const isTweet =
        node.__typename === "Tweet" ||
        "full_text" in legacy ||
        "in_reply_to_status_id_str" in legacy ||
        "reply_count" in legacy ||
        "favorite_count" in legacy;

      if (isTweet) {
        const origId = node.rest_id != null ? String(node.rest_id) : null;
        if (origId != null) out.rest_id = String(mapId(origId));

        const details = {};
        if (legacy.full_text !== undefined) details.full_text = legacy.full_text;
        if (Array.isArray(legacy.display_text_range)) details.display_text_range = [...legacy.display_text_range];
        if (legacy.created_at) {
          const ms = origId && Object.hasOwn(timeMap, origId) ? timeMap[origId] : Date.parse(legacy.created_at);
          if (Number.isFinite(ms)) details.created_at_ms = ms;
        }
        if (Object.keys(details).length) out.details = details;

        const counts = {};
        for (const field of ["reply_count", "favorite_count", "retweet_count", "quote_count"]) {
          if (legacy[field] !== undefined) counts[field] = legacy[field];
        }
        if (Object.keys(counts).length) out.counts = counts;

        if (legacy.in_reply_to_status_id_str) {
          out.reply_to_results = {
            __typename: "TweetResults",
            rest_id: String(mapId(legacy.in_reply_to_status_id_str)),
          };
        }
        if (legacy.in_reply_to_screen_name || legacy.in_reply_to_user_id_str) {
          const uid = legacy.in_reply_to_user_id_str;
          const sname = legacy.in_reply_to_screen_name;
          out.reply_to_user_results = {
            ...(uid ? { rest_id: String(uid) } : {}),
            result: {
              __typename: "User",
              ...(uid ? { rest_id: String(uid) } : {}),
              core: { ...(sname ? { screen_name: sname } : {}) },
            },
          };
        }

        if (Array.isArray(legacy.entities?.user_mentions)) {
          out.mention_entities = convert(legacy.entities.user_mentions);
        }
        if (Array.isArray(legacy.entities?.media)) {
          out.media_entities = convert(legacy.entities.media);
        }
        return out;
      }

      // User object with legacy fields.
      const core = { ...(out.core || {}) };
      if (legacy.screen_name && !core.screen_name) core.screen_name = legacy.screen_name;
      if (legacy.name && !core.name) core.name = legacy.name;
      if (Object.keys(core).length) out.core = core;

      const rel = { ...(out.relationship_perspectives || {}) };
      for (const field of ["following", "followed_by", "blocking", "blocked_by", "muting"]) {
        if (legacy[field] !== undefined && rel[field] === undefined) rel[field] = legacy[field];
      }
      if (Object.keys(rel).length) out.relationship_perspectives = rel;

      const rCounts = { ...(out.relationship_counts || {}) };
      if (legacy.followers_count !== undefined && rCounts.followers === undefined) rCounts.followers = legacy.followers_count;
      if (legacy.friends_count !== undefined && rCounts.following === undefined) rCounts.following = legacy.friends_count;
      if (Object.keys(rCounts).length) out.relationship_counts = rCounts;

      const bio = { ...(out.profile_bio || {}) };
      if (typeof legacy.description === "string" && bio.description === undefined) bio.description = legacy.description;
      if (Object.keys(bio).length) out.profile_bio = bio;

      return out;
    } finally {
      ancestors.delete(node);
    }
  }

  return convert(input);
}

// Replaces pattern in html and throws if nothing matched, so fixture edits
// cannot silently turn a modern fixture back into the legacy page.
function must(html, pattern, replacement, what) {
  if (typeof replacement === "function") {
    let matched = false;
    const out = html.replace(pattern, (...args) => {
      matched = true;
      return replacement(...args);
    });
    if (!matched) throw new Error(`modernHtml: expected pattern did not match (${what})`);
    return out;
  }
  const hasMatch =
    typeof pattern === "string"
      ? html.includes(pattern)
      : new RegExp(pattern.source, pattern.flags).test(html);
  if (!hasMatch) throw new Error(`modernHtml: expected pattern did not match (${what})`);
  return html.replace(pattern, replacement);
}

const KNOWN_KINDS = new Set(["timeline", "status", "draft-status", "profile", "own-profile", "following"]);
const POST_KINDS = new Set(["timeline", "status", "draft-status", "own-profile"]);

// Rewrites an existing legacy HTML fixture into X's modern DOM structure.
// kind: "timeline" | "status" | "draft-status" | "profile" | "own-profile" | "following"
export function modernHtml(html, kind, idMap = {}) {
  if (!KNOWN_KINDS.has(kind)) throw new Error(`modernHtml: unknown fixture kind "${kind}"`);
  const mapId = (id) => (Object.hasOwn(idMap, id) ? idMap[id] : id);
  let out = html;

  // Profile link in nav uses aria-label instead of AppTabBar_Profile_Link.
  out = must(
    out,
    /<a data-testid="AppTabBar_Profile_Link" href="\/me_test">[^<]*<\/a>/g,
    '<a aria-label="Profile" href="/me_test">Profile</a>',
    `${kind}: AppTabBar_Profile_Link`
  );

  // Transform every post <article data-testid="tweet"> into a modern post.
  if (POST_KINDS.has(kind)) {
    out = must(
      out,
      /<article data-testid="tweet"([^>]*)>([\s\S]*?)<\/article>/g,
      (_, rawAttrs, rawInner) => {
        const idMatch = rawAttrs.match(/\bid="([^"]+)"/);
        const artId = idMatch ? idMatch[1] : "";
        const isFocal = (kind === "status" || kind === "draft-status") && artId === "focal";
        const hasTabindex = /\btabindex="0"/.test(rawAttrs);

        // Strip data-testid everywhere inside the post (tests keep finding elements via data-e2e).
        let inner = must(rawInner, /data-testid="/g, 'data-e2e="', `${kind}#${artId}: in-post data-testid`);

        // Add modern header class to the name row while preserving style attributes.
        inner = must(
          inner,
          /<div data-e2e="User-Name"([^>]*)>/g,
          '<div data-e2e="User-Name" class="x-middot-group"$1>',
          `${kind}#${artId}: User-Name row`
        );

        // Track this post's handle and mapped status ID for its engagement row.
        let postHandle = "";
        let mappedPostId = "";
        inner = must(
          inner,
          /<a href="\/([A-Za-z0-9_]+)\/status\/(\d+)"><time id="([^"]+)"><\/time><\/a>/,
          (__, handle, origId, timeId) => {
            postHandle = handle;
            mappedPostId = isFocal ? origId : mapId(origId);
            if (isFocal) {
              return `<a data-base-ui-tooltip-trigger data-status aria-current="page" href="/${handle}/status/${origId}"><time id="${timeId}"></time></a>`;
            }
            const label = RELATIVE_TIME[timeId] || "12m";
            return `<a data-base-ui-tooltip-trigger href="/${handle}/status/${mappedPostId}">${label}</a>`;
          },
          `${kind}#${artId}: status permalink <time>`
        );

        // Replace engagement buttons with a modern role="group" engagement row (optional per article).
        const actions = [];
        inner = inner.replace(/<button[^>]*data-e2e="reply"[^>]*>([\s\S]*?)<\/button>\s*/g, (__, txt) => {
          actions.push(
            `<a href="/compose/post?in_reply_to=${mappedPostId}" aria-label="0 replies. Reply" data-e2e="reply">${txt}</a>`
          );
          return "";
        });
        inner = inner.replace(/<button[^>]*data-e2e="like"[^>]*>([\s\S]*?)<\/button>\s*/g, (__, txt) => {
          actions.push(
            `<button type="button" aria-pressed="false" aria-label="0 Likes. Like" data-e2e="like">${txt}</button>`
          );
          return "";
        });
        if (postHandle && mappedPostId) {
          actions.push(`<a href="/${postHandle}/status/${mappedPostId}/analytics" aria-label="View post analytics"></a>`);
          inner = `${inner.trimEnd()}\n        <div role="group" aria-label="Post actions">${actions.join("")}</div>\n      `;
        }

        if (isFocal) {
          return `<article${rawAttrs}>${inner}</article>`;
        }

        // Move tabindex to the div[role="link"] wrapper X focuses with j/k, keeping id/style on <article>.
        const artAttrs = hasTabindex
          ? must(rawAttrs, /\s*tabindex="0"/g, "", `${kind}#${artId}: article tabindex`)
          : rawAttrs;
        const wrapAttrs = [
          'role="link"',
          artId ? `data-e2e-wrapper="${artId}"` : "",
          hasTabindex ? 'tabindex="0"' : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<div ${wrapAttrs}><article${artAttrs}>${inner}</article></div>`;
      },
      `${kind}: article[data-testid="tweet"]`
    );
  }

  if (kind === "timeline") {
    out = must(out, / data-testid="(toolBar|fileInput|gifSearchButton|geoButton)"/g, "", "timeline: composer toolbar testids");
    out = must(
      out,
      "</style>",
      '      textarea[aria-multiline="true"] { width: 100%; box-sizing: border-box; min-height: 40px; border: 1px solid #cfd9de; border-radius: 8px; padding: 8px; font: inherit; resize: none; }\n' +
        '      button[data-slot="xds-button"] { padding: 6px 16px; border-radius: 999px; border: 0; font-weight: 700; background: #0f1419; color: #fff; }\n    </style>',
      "timeline: </style>"
    );

    // Replace the Draft-style composers (reply dialog, home composer, quote dialog) with modern <form><textarea> + xds-button.
    out = must(
      out,
      /<template id="home-composer-tpl">\s*<div id="home-composer" class="cmp">([\s\S]*?)<\/div>\s*<\/template>/,
      (_, body) => {
        let modernBody = must(
          body,
          /<div data-testid="tweetTextarea_0_label" class="cmp-edit">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/,
          '<div class="cmp-edit"><textarea aria-label="Post text" aria-multiline="true" aria-autocomplete="list" placeholder="What\'s happening?"></textarea></div>',
          "timeline: home composer textarea"
        );
        modernBody = must(
          modernBody,
          /<button data-testid="tweetButtonInline">Post<\/button>/,
          '<button type="button" data-slot="xds-button">Post</button>',
          "timeline: home composer send button"
        );
        return `<template id="home-composer-tpl">\n      <form id="home-composer" class="cmp">${modernBody}</form>\n    </template>`;
      },
      "timeline: home composer template"
    );
    out = must(
      out,
      /<template id="quote-dialog-tpl">\s*<div role="dialog" id="quote-composer" class="cmp">([\s\S]*?)<\/div>\s*<\/template>/,
      (_, body) => {
        let modernBody = must(
          body,
          /<div data-testid="tweetTextarea_0_label" class="cmp-edit">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/,
          '<div class="cmp-edit"><textarea aria-label="Add a comment" aria-multiline="true" aria-autocomplete="list" placeholder="Add a comment"></textarea></div>',
          "timeline: quote dialog textarea"
        );
        modernBody = must(
          modernBody,
          /<button data-testid="tweetButton">Post<\/button>/,
          '<button type="button" data-slot="xds-button">Post</button>',
          "timeline: quote dialog send button"
        );
        return `<template id="quote-dialog-tpl">\n      <div role="dialog" id="quote-composer" class="cmp"><form>${modernBody}</form></div>\n    </template>`;
      },
      "timeline: quote dialog template"
    );
    out = must(
      out,
      /<div role="dialog" id="composer" class="cmp">([\s\S]*?)<\/div>\s*<script>/,
      (_, body) => {
        let modernBody = must(
          body,
          /<div data-testid="tweetTextarea_0_label" class="cmp-edit">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/,
          '<div class="cmp-edit"><textarea aria-label="Post your reply" aria-multiline="true" aria-autocomplete="list" placeholder="Post your reply"></textarea></div>',
          "timeline: composer textarea"
        );
        modernBody = must(
          modernBody,
          /<button data-testid="tweetButton">Reply<\/button>/,
          '<button type="button" data-slot="xds-button">Reply</button>',
          "timeline: composer send button"
        );
        return `<div role="dialog" id="composer" class="cmp"><form>${modernBody}</form></div>\n    <script>`;
      },
      "timeline: composer dialog"
    );

    // Guard removed <time> elements in the fixture script.
    out = must(
      out,
      /document\.getElementById\("(t-[^"]+)"\)\.setAttribute/g,
      'document.getElementById("$1")?.setAttribute',
      "timeline: <time> datetime setters"
    );

    // Hover card follow button has no data-testid in modern.
    out = must(
      out,
      'card.innerHTML = `<a href="/${h}"><b>@${h}</b></a><p>bio of ${h}</p><button type="button" data-testid="${ids[h]}-follow" aria-label="Follow @${h}">Follow</button>`;',
      'card.innerHTML = `<a href="/${h}"><b>@${h}</b></a><p>bio of ${h}</p><button type="button" data-slot="xds-button" aria-label="Follow @${h}">Follow</button>`;',
      "timeline: hover card follow button"
    );
    out = must(
      out,
      'ev.target.dataset.testid = ids[h] + "-unfollow";',
      'ev.target.textContent = "Following";',
      "timeline: hover card unfollow update"
    );

    // Match permalink ID explicitly so /analytics links are never mistaken for the post ID.
    out = must(
      out,
      'const postId = (el) => el.closest(E2E.post)?.querySelector(\'a[href*="/status/"]\')?.getAttribute("href").split("/").pop();',
      'const postId = (el) => el.closest(E2E.post)?.querySelector(\'a[data-base-ui-tooltip-trigger][href*="/status/"]\')?.getAttribute("href")?.match(/\\/status\\/(\\d+)$/)?.[1];',
      "timeline: postId helper"
    );

    // Prevent reply <a> links from triggering full page navigation in the fixture.
    out = must(
      out,
      'document.addEventListener("click", (e) => {\n        const btn = e.target.closest(E2E.q("like"));',
      'document.addEventListener("click", (e) => {\n        if (e.target.closest(\'a[href^="/compose/post?in_reply_to="]\')) e.preventDefault();\n        const btn = e.target.closest(E2E.q("like"));',
      "timeline: reply link click preventDefault"
    );

    // X's new page (seen 2026-12-10): the id is variables.tweetId next to an engagementRequest, and the unlike
    // is renamed likeButtonControlUnfavoriteMutation.
    out = must(
      out,
      `        fetch("/i/api/graphql/lI07N6Ot/" + (on ? "FavoriteTweet" : "UnfavoriteTweet"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ variables: { tweet_id: id }, queryId: "lI07N6Ot" }),
        });`,
      `        fetch(on ? "/i/api/graphql/lI07N6Ot/FavoriteTweet" : "/i/api/graphql/Zq3nWk2pQ8rT5vX1yB7cDe/likeButtonControlUnfavoriteMutation", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ queryId: "lI07N6Ot", variables: { tweetId: id, engagementRequest: { impression_id: "e2e" } } }),
        });`,
      "timeline: new page like request"
    );

    // j/k focuses the div[role="link"] wrapper around <article>, and composer is a <textarea>.
    out = must(
      out,
      `      document.addEventListener("keydown", (e) => {
        if (e.key !== "l" || e.target.closest("[contenteditable]")) return;
        const btn = document.activeElement.closest(E2E.post)?.querySelector(E2E.q("like") + "," + E2E.q("unlike"));
        if (!btn) return;
        const on = E2E.id(btn) === "like";
        E2E.set(btn, on ? "unlike" : "like");
        xhFavorite(postId(btn), on);
      });`,
      `      const focusedArticle = () => document.activeElement?.closest(E2E.post) || document.activeElement?.querySelector?.(":scope > " + E2E.post);
      document.addEventListener("keydown", (e) => {
        if (e.key !== "l" || e.target.closest("[contenteditable], textarea, input")) return;
        const btn = focusedArticle()?.querySelector(E2E.q("like") + "," + E2E.q("unlike"));
        if (!btn) return;
        const on = E2E.id(btn) === "like";
        E2E.set(btn, on ? "unlike" : "like");
        btn.setAttribute("aria-pressed", String(on));
        btn.setAttribute("aria-label", on ? "1 Like. Liked" : "0 Likes. Like");
        xhFavorite(postId(btn), on);
      });`,
      "timeline: l shortcut handler"
    );

    out = must(
      out,
      'const replyUrlFor = () => "/compose/post";',
      'const replyUrlFor = (article) => "/compose/post?in_reply_to=" + (postId(article) || "");',
      "timeline: modern reply URL with in_reply_to"
    );

    out = must(
      out,
      'const article = document.activeElement?.closest(E2E.post);',
      'const article = focusedArticle();',
      "timeline: r shortcut focusedArticle"
    );

    // Read and clear textarea.value on send instead of contenteditable.textContent.
    out = must(
      out,
      `      document.addEventListener("click", (e) => {
        if (!e.target.closest('#composer [data-testid="tweetButton"]')) return;
        const box = document.querySelector('#composer [data-testid="tweetTextarea_0"]');
        const text = box ? box.textContent : "";
        if (!window.__noCreateTweet) {
          fetch("https://x.com/i/api/graphql/abc/CreateTweet", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text, to: currentReplyTo }),
          });
        }
        if (replyDialogOpen) closeReplyDialog();
        else if (box) box.textContent = "";
      });`,
      `      document.addEventListener("click", (e) => {
        if (!e.target.closest('#composer button[data-slot="xds-button"]')) return;
        const box = document.querySelector("#composer textarea");
        const text = box ? box.value : "";
        if (!window.__noCreateTweet) {
          fetch("https://x.com/i/api/graphql/abc/CreateTweet", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text, to: currentReplyTo }),
          });
        }
        if (replyDialogOpen) closeReplyDialog();
        else if (box) box.value = "";
      });`,
      "timeline: composer send click handler"
    );
  } else if (kind === "status") {
    out = must(out, / data-testid="(toolBar|fileInput|gifSearchButton|geoButton)"/g, "", "status: inline toolbar testids");
    out = must(
      out,
      "</style>",
      '      textarea[aria-multiline="true"] { width: 100%; box-sizing: border-box; min-height: 40px; border: 1px solid #cfd9de; border-radius: 8px; padding: 8px; font: inherit; resize: none; }\n    </style>',
      "status: </style>"
    );
    out = must(
      out,
      `<div id="inline-reply" class="cmp">
        <div class="cmp-row">
          <div class="cmp-av"><span class="av">M</span></div>
          <div data-testid="tweetTextarea_0_label" class="cmp-edit">
            <div data-testid="tweetTextarea_0RichTextInputContainer">
              <div data-testid="tweetTextarea_0" contenteditable="true" role="textbox" data-placeholder="Post your reply"></div>
            </div>
          </div>
          <div class="cmp-send" id="inline-send"><button data-testid="tweetButtonInline">Reply</button></div>
        </div>
      </div>`,
      `<form id="inline-reply" class="cmp">
        <div class="cmp-row">
          <div class="cmp-av"><span class="av">M</span></div>
          <div class="cmp-edit">
            <textarea aria-label="Post your reply" aria-multiline="true" aria-autocomplete="list" placeholder="Post your reply"></textarea>
          </div>
          <div class="cmp-send" id="inline-send"><button type="button" data-slot="xds-button">Reply</button></div>
        </div>
      </form>`,
      "status: inline-reply composer"
    );
    out = must(
      out,
      'document.getElementById("t-reply").setAttribute',
      'document.getElementById("t-reply")?.setAttribute',
      "status: t-reply datetime setter"
    );
    out = must(
      out,
      'document.querySelector("#inline-reply [contenteditable]")',
      'document.addEventListener("click", (e) => { if (e.target.closest(\'a[href^="/compose/post?in_reply_to="]\')) e.preventDefault(); });\n      document.querySelector("#inline-reply textarea")',
      "status: inline-reply focus listener"
    );
  } else if (kind === "draft-status") {
    // Keep the real Draft.js contenteditable composer (data-testid="tweetTextarea_0" /
    // "tweetButtonInline") on /alice/status/444 even in modern: X can still serve Draft.js
    // on some surfaces, so the Ctrl+V copy/paste fallback must remain verified there.
    // The modern <form><textarea> composer is covered instead by:
    //   - timeline (/home) steps in test/e2e.mjs ("sending a reply counts as a reply to
    //     that author", "typing a near-duplicate shows the warning", "X keyboard shortcuts:
    //     r then send...", "nested composer text is recorded once", "a confirmed reply counts
    //     once...", "with no post request...", "modern: manual like, unlike, and reply..."),
    //     test/ai-e2e.mjs ("AI candidates do not insert before selection...", "AI reply draft
    //     reads the post focused with X's r shortcut", "AI Esc dismisses...", "AI button: one
    //     chip in the reply dialog's toolbar...", "AI tone and language...", "AI button setting
    //     off...", "AI rewrites replace only after selection...", "AI shorten, translate and
    //     casual..."), and test/cloud-e2e.mjs ("cloud candidates preserve composer until
    //     selected...");
    //   - status page (/alice/status/111) steps in test/ai-e2e.mjs ("AI button on a status
    //     page's inline reply box: its own row under the editor, then the toolbar once X shows
    //     it" and "AI reply to an English post asks for English by name...").
  } else if (kind === "own-profile") {
    out = must(
      out,
      "document.getElementById(id).setAttribute",
      "document.getElementById(id)?.setAttribute",
      "own-profile: <time> datetime setter"
    );
  } else if (kind === "profile") {
    out = must(
      out,
      '[data-testid$="-follow"], [data-testid$="-unfollow"]',
      'button[data-slot="xds-button"]',
      "profile: follow button CSS"
    );
    out = must(
      out,
      '\'<div data-testid="UserName"><span>Eve</span><span>@eve</span></div><button type="button" data-testid="9-follow" aria-label="Follow @eve">Follow</button>\';',
      '\'<div data-testid="UserName"><span>Eve</span><span>@eve</span></div><span class="inline-grid"><button type="button" data-slot="xds-button" aria-label="Follow @eve">Follow</button></span>\';',
      "profile: follow button markup"
    );
    out = must(
      out,
      'document.querySelector(\'[data-testid$="-follow"]\')',
      'document.querySelector(\'button[aria-label^="Follow @"]\')',
      "profile: follow button query"
    );
    out = must(
      out,
      'e.target.dataset.testid = "9-unfollow";',
      'e.target.textContent = "Following";',
      "profile: follow click handler"
    );
  } else if (kind === "following") {
    // We have no real HTML sample of X's new Following list yet, so keeping
    // data-testid="UserCell" and data-testid="UserDescription" here (while converting the
    // Follow/Following buttons to button[data-slot="xds-button"] + aria-label) is a guess.
    // Both attributes are kept because following.html styles rows via UserCell and
    // test/ai-e2e.mjs ("Draft About me: only on your own profile...") waits on
    // [data-testid="UserDescription"] at /me_test/following to verify the About me button
    // never mounts next to other users' bios on a Following list.
    out = must(
      out,
      '[data-testid$="-follow"], [data-testid$="-unfollow"]',
      'button[data-slot="xds-button"]',
      "following: follow button CSS"
    );
    out = must(
      out,
      /<button type="button" data-testid="(\d+)-unfollow" aria-label="Following @([^"]+)">Following<\/button>/g,
      '<button type="button" data-slot="xds-button" data-e2e-uid="$1" aria-label="Following @$2">Following</button>',
      "following: unfollow buttons"
    );
    out = must(
      out,
      'const btn = e.target.closest(\'[data-testid$="-unfollow"]\');',
      'const btn = e.target.closest(\'button[aria-label^="Following @"]\');',
      "following: unfollow click query"
    );
    out = must(
      out,
      'user_id: btn.dataset.testid.split("-")[0]',
      "user_id: btn.dataset.e2eUid",
      "following: destroy user_id"
    );
    out = must(
      out,
      'btn.dataset.testid = btn.dataset.testid.replace("-unfollow", "-follow");',
      'btn.setAttribute("aria-label", "Follow @" + handle);',
      "following: unfollow aria-label update"
    );
  }

  return out;
}
