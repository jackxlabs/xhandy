// End-to-end check: loads the unpacked extension into Chromium and serves a fake
// X timeline for https://x.com/home, so no real X account or network is touched.
// Usage: CHROMIUM=/usr/bin/chromium npm run e2e
//
// Every scenario runs once per page layout X might show (XH_LAYOUT picks one; unset runs them all in parallel):
//   old  X's layout as of 0.7.0: each post is article[data-testid="tweet"]
//   a    the post's article has no data-testid
//   b    each post is a plain div (no data-testid, no role) inside X's list cell, div[data-testid="cellInnerDiv"]
//   c       each post is a plain div, no list cell, and no data-testid inside the post either (the e2e finds those
//           elements through data-e2e, which Xhandy never reads)
//   modern  X's new page format: bare <article> inside div[role="link"], no data-testid inside posts, no <time> on
//           timeline posts (Snowflake IDs), <form><textarea> composer, aria-label Follow buttons, modern GraphQL JSON
import { aiE2e } from "./ai-e2e.mjs";
import { cloudFixture, cloudE2e } from "./cloud-e2e.mjs";
import { createModernIds, focusPost, fromSnowflake, modernHtml, toModernGraphQL } from "./modern-x.mjs";
import { chromium } from "playwright-core";
import { evalUntil } from "./poll.mjs";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "./safe-assert.mjs";

const LAYOUTS = ["old", "a", "b", "c", "modern"];
if (!process.env.XH_LAYOUT) {
  // Cap concurrent Chromium instances (default 3; override via XH_CONCURRENCY) so running
  // all 5 layouts does not exhaust RAM/swap, and forward signals so children clean up temp dirs.
  const maxParallel = Math.max(1, Number(process.env.XH_CONCURRENCY) || 3);
  const active = new Set();
  let stopping = false;
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, async () => {
      if (stopping) return;
      stopping = true;
      const code = sig === "SIGTERM" ? 143 : 130;
      const kids = [...active];
      for (const child of kids) child.kill(sig);
      // Wait for children to run their cleanup (cap 10 s) so xh-ext-* / xh-* temp dirs are removed.
      const exited = Promise.all(
        kids.map((child) =>
          child.exitCode !== null || child.signalCode !== null
            ? Promise.resolve()
            : new Promise((resolve) => child.once("close", resolve))
        )
      );
      let timer;
      await Promise.race([
        exited,
        new Promise((resolve) => {
          timer = setTimeout(() => {
            for (const child of active) child.kill("SIGKILL");
            resolve();
          }, 10000);
        }),
      ]);
      clearTimeout(timer);
      process.exit(code);
    });
  }
  const results = new Array(LAYOUTS.length);
  let next = 0;
  const runLayout = (l) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, XH_LAYOUT: l } });
    active.add(child);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      active.delete(child);
      done({ l, code, out });
    });
  });
  await Promise.all(
    Array.from({ length: Math.min(maxParallel, LAYOUTS.length) }, async () => {
      while (!stopping && next < LAYOUTS.length) {
        const idx = next++;
        results[idx] = await runLayout(LAYOUTS[idx]);
      }
    })
  );
  // Let the signal handler finish waiting and exit without printing partial results.
  if (stopping) await new Promise(() => {});
  let bad = false;
  for (const { l, code, out } of results) {
    const lines = out.trimEnd().split("\n");
    console.log(lines.map((x) => `[${l}] ${x}`).join("\n"));
    console.log(`[${l}] ${lines.filter((x) => x.startsWith("ok ")).length} ok, ${lines.filter((x) => x.startsWith("FAIL")).length} failed, exit ${code}\n`);
    if (code !== 0) bad = true;
  }
  process.exit(bad ? 1 : 0);
}
const LAYOUT = process.env.XH_LAYOUT;
if (!LAYOUTS.includes(LAYOUT)) throw new Error("XH_LAYOUT must be one of " + LAYOUTS.join(", "));
const modernIds = LAYOUT === "modern" ? createModernIds() : null;
const PID = (id) => (modernIds && Object.hasOwn(modernIds.idMap, String(id)) ? modernIds.idMap[String(id)] : String(id));
// An in-post element by the data-testid X gives it, wherever this layout put it.
const T = (id) => `:is([data-testid="${id}"], [data-e2e="${id}"])`;
// The fake pages in this run's layout, from the fixtures written in X's old one.
function layout(html, kind = "timeline") {
  if (LAYOUT === "old") return html;
  if (LAYOUT === "modern") return modernHtml(html, kind, modernIds.idMap);
  // X's newer layout marks less in the composer too: b and c have no toolBar or fileInput marks there.
  if (LAYOUT === "b" || LAYOUT === "c") html = html.replace(/ data-testid="(toolBar|fileInput|gifSearchButton|geoButton)"/g, "");
  return html.replace(/<article data-testid="tweet"([^>]*)>([\s\S]*?)<\/article>/g, (_, attrs, inner) => {
    if (LAYOUT === "a") return `<article${attrs}>${inner}</article>`;
    if (LAYOUT === "c") inner = inner.replace(/data-testid="/g, 'data-e2e="');
    const post = `<div data-e2e-post${attrs}>${inner}</div>`;
    return LAYOUT === "b" ? `<div data-testid="cellInnerDiv">${post}</div>` : post;
  });
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = layout(readFileSync(join(root, "test/fixtures/timeline.html"), "utf8"), "timeline");
const profileRaw = readFileSync(join(root, "test/fixtures/profile.html"), "utf8");
const profile = LAYOUT === "modern" ? modernHtml(profileRaw, "profile", modernIds.idMap) : profileRaw;
// The signed-in user's own profile, with a bio and their posts (Draft About me reads them).
const ownProfile = layout(readFileSync(join(root, "test/fixtures/own-profile.html"), "utf8"), "own-profile");
const followingRaw = readFileSync(join(root, "test/fixtures/following.html"), "utf8");
const following = LAYOUT === "modern" ? modernHtml(followingRaw, "following", modernIds.idMap) : followingRaw;
const status = layout(readFileSync(join(root, "test/fixtures/status.html"), "utf8"), "status");
// A status page whose reply box is a real Draft.js editor, like X's (test only: the libraries are devDependencies).
const draftStatus = layout(readFileSync(join(root, "test/fixtures/draft-status.html"), "utf8"), "draft-status");
const modernTimeline = LAYOUT === "modern" ? readFileSync(join(root, "test/fixtures/modern-timeline.html"), "utf8") : "";
const modernPostData = LAYOUT === "modern" ? readFileSync(join(root, "test/fixtures/modern-post-data.json"), "utf8") : "";
const draftVendor = {
  "immutable.js": "immutable/dist/immutable.min.js", "react.js": "react/umd/react.production.min.js",
  "react-dom.js": "react-dom/umd/react-dom.production.min.js", "draft.js": "draft-js/dist/Draft.min.js", "Draft.css": "draft-js/dist/Draft.css",
};
const loadApi = (file) => {
  const raw = readFileSync(join(root, "test/fixtures", file), "utf8");
  return LAYOUT === "modern" ? JSON.stringify(toModernGraphQL(JSON.parse(raw), modernIds)) : raw;
};
const api = {
  HomeTimeline: loadApi("home-timeline.json"),
  UserTweets: loadApi("user-tweets.json"),
  Following: loadApi("following.json"),
};
const modernNotifBase = LAYOUT === "modern"
  ? JSON.parse(
      readFileSync(join(root, "test/fixtures/notifications.json"), "utf8")
        .replace(/viewer_jack/g, "me_test")
        .replace(/"9999"/g, '"99"')
    )
  : null;
// Builds a modern notifications payload, optionally appending one per-load like whose fresh
// L:<userId>:<postId> key lets the reload test confirm this load was processed in xh:inSeen.
function buildModernNotifications(probe) {
  const clone = structuredClone(modernNotifBase);
  if (probe) {
    clone.data.notification_timeline.timeline.instructions[0].entries.push({
      entryId: `notification-probe-${probe.postId}`,
      content: {
        itemContent: {
          __typename: "TimelineNotification",
          id: `notif-probe-${probe.postId}`,
          timestamp_ms: String(1760000010000 + Number(probe.postId)),
          notification_icon: "heart_icon",
          clientEventInfo: { element: "users_liked_your_tweet" },
          template: {
            __typename: "TimelineNotificationAggregateUserActions",
            from_users: [{
              user_results: {
                result: {
                  __typename: "User",
                  rest_id: probe.userId,
                  core: { screen_name: probe.handle, name: probe.handle },
                },
              },
            }],
            target_objects: [{
              tweet_results: {
                result: {
                  __typename: "Tweet",
                  rest_id: probe.postId,
                  core: {
                    user_results: {
                      result: {
                        __typename: "User",
                        rest_id: "99",
                        core: { screen_name: "me_test", name: "Viewer Jack" },
                      },
                    },
                  },
                  legacy: { full_text: `Probe post ${probe.postId}` },
                },
              },
            }],
          },
        },
      },
    });
  }
  return JSON.stringify(toModernGraphQL(clone));
}

// Headless Chromium can't answer the optional host permission prompt, so the extension is loaded
// from a copy whose manifest already grants the local fake AI provider's origin. Only the test copy
// changes; the real manifest keeps it optional.
const extRoot = mkdtempSync(join(tmpdir(), "xh-ext-"));
let cloud, userDataDir, ctx, page, cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  // Bound shutdown waits so temp-dir removal still finishes within the parent runner's 10 s cap.
  const settle = (p) => {
    let t;
    return Promise.race([
      Promise.resolve(p).catch(() => {}),
      new Promise((r) => { t = setTimeout(r, 4000); }),
    ]).finally(() => clearTimeout(t));
  };
  await settle(page?.close());
  await settle(ctx?.close());
  await settle(cloud?.close());
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
  rmSync(extRoot, { recursive: true, force: true });
}
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    await cleanup();
    process.exit(sig === "SIGTERM" ? 143 : 130);
  });
}
cpSync(root, extRoot, { recursive: true, filter: (src) => !/[\\/](node_modules|\.git|dist|openspec)([\\/]|$)/.test(src.slice(root.length)) });
cloud = await cloudFixture();
// Only the disposable test copy points cloud at the local test server; no production runtime override exists.
const aiPath = join(extRoot, "src/lib/ai.js");
const aiSource = readFileSync(aiPath, "utf8");
assert.match(aiSource, /const CLOUD_ENABLED = (true|false);/);
assert.ok(aiSource.includes("const CLOUD_ORIGIN = 'https://xhandy.app';"), "expected CLOUD_ORIGIN in src/lib/ai.js");
writeFileSync(
  aiPath,
  aiSource
    .replace(/const CLOUD_ENABLED = (true|false);/, "const CLOUD_ENABLED = true;")
    .replace("const CLOUD_ORIGIN = 'https://xhandy.app';", `const CLOUD_ORIGIN = ${JSON.stringify(cloud.origin)};`)
);
const testManifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
testManifest.externally_connectable = { matches: ["http://127.0.0.1/*"] };
testManifest.host_permissions = [...(testManifest.host_permissions || []), "http://127.0.0.1/*"];
// The test copy's content scripts also get test/fixtures/clipboard-shim.js (see there), so the e2e can make the Clipboard
// API reject or be missing where Xhandy's content script runs.
cpSync(join(root, "test/fixtures/clipboard-shim.js"), join(extRoot, "e2e-clipboard-shim.js"));
testManifest.content_scripts.find((c) => c.js.includes("src/lib/ai-composer.js")).js.unshift("e2e-clipboard-shim.js");
writeFileSync(join(extRoot, "manifest.json"), JSON.stringify(testManifest, null, 2));

userDataDir = mkdtempSync(join(tmpdir(), "xh-"));
ctx = await chromium.launchPersistentContext(userDataDir, {
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  headless: true,
  locale: "en-US",
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${extRoot}`, `--load-extension=${extRoot}`, "--headless=new"],
});

// The content script runs in an isolated world, so the page can't see XH. Read storage from an
// extension page instead. An unpacked extension's id is derived from its folder path.
const extId = createHash("sha256").update(extRoot).digest("hex").slice(0, 32).replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16)));
async function storedSent() {
  const p = await ctx.newPage();
  try {
    await p.goto(`chrome-extension://${extId}/src/options/options.html`);
    return (await p.evaluate(() => chrome.storage.local.get("xh:sent")))["xh:sent"] || [];
  } finally {
    await p.close();
  }
}

async function storedPart(part) {
  const p = await ctx.newPage();
  try {
    await p.goto(`chrome-extension://${extId}/src/options/options.html`);
    return (await p.evaluate((k) => chrome.storage.local.get("xh:" + k), part))["xh:" + part];
  } finally {
    await p.close();
  }
}

async function updateSettings(patch) {
  const p = await ctx.newPage();
  try {
    await p.goto(`chrome-extension://${extId}/src/options/options.html`);
    await p.evaluate(async (patch) => {
      const cur = (await chrome.storage.local.get("xh:settings"))["xh:settings"] || {};
      await chrome.storage.local.set({ "xh:settings": { ...cur, ...patch } });
    }, patch);
  } finally {
    await p.close();
  }
}

async function setStoredPart(part, value) {
  const p = await ctx.newPage();
  try {
    await p.goto(`chrome-extension://${extId}/src/options/options.html`);
    await p.evaluate(async ({ part, value }) => {
      await chrome.storage.local.set({ ["xh:" + part]: value });
    }, { part, value });
  } finally {
    await p.close();
  }
}

async function clearPace() {
  await setStoredPart("pace", { follows: [], unfollows: [] });
}

// X's bookmarks page: two invented posts, as X loads them while the user scrolls it.
const bookmarkPost = (id, handle, text, views) => ({
  entryId: "tweet-" + id,
  content: { itemContent: { tweet_results: { result: {
    __typename: "Tweet",
    rest_id: id,
    core: { user_results: { result: { __typename: "User", rest_id: "8" + id, legacy: { screen_name: handle, name: "Saver " + id } } } },
    views: { count: String(views) },
    legacy: { full_text: text, created_at: "Mon Nov 30 08:00:00 +0000 2026", favorite_count: 12, reply_count: 3 },
  } } } },
});
const bookmarksPage = { data: { bookmark_timeline_v2: { timeline: { instructions: [{ type: "TimelineAddEntries", entries: [
  bookmarkPost("7001", "saver_one", "Worth keeping: a hook that worked", 800),
  bookmarkPost("7002", "saver_two", "Thread format to study later", 1500),
] }] } } } };

// Whole texts and articles (saved-full-text): an invented long post in a timeline, and invented X articles as X's
// old page answers TweetDetail when the user opens one (card plus Draft.js body blocks).
const LONG_TEXT = "Long read, invented. ".repeat(150); // 3,150 characters
const longPage = { data: { home: { home_timeline_urt: { instructions: [{ type: "TimelineAddEntries", entries: [{
  entryId: "tweet-7301",
  content: { itemContent: { tweet_results: { result: {
    __typename: "Tweet",
    rest_id: "7301",
    core: { user_results: { result: { __typename: "User", rest_id: "87301", legacy: { screen_name: "long_writer", name: "Long Writer" } } } },
    legacy: { full_text: LONG_TEXT.slice(0, 275), created_at: "Mon Nov 30 08:00:00 +0000 2026" },
    note_tweet: { note_tweet_results: { result: { text: LONG_TEXT } } },
  } } } },
}] }] } } } };
const articleDetail = (id) => ({ data: { threaded_conversation_with_injections_v2: { instructions: [{ type: "TimelineAddEntries", entries: [{
  entryId: "tweet-" + id,
  content: { itemContent: { tweet_results: { result: {
    __typename: "Tweet",
    rest_id: id,
    core: { user_results: { result: { __typename: "User", rest_id: "8" + id, legacy: { screen_name: "writer_" + id, name: "Writer " + id } } } },
    legacy: { full_text: "", created_at: "Mon Nov 30 08:00:00 +0000 2026" },
    article: { article_results: { result: {
      rest_id: "9" + id,
      title: "Invented article " + id,
      preview_text: "Invented summary",
      cover_media_results: { result: { media_info: { original_img_url: "https://pbs.twimg.com/media/invented-" + id + ".jpg" } } },
      content_state: { blocks: [
        { key: "a", type: "header-two", text: "Invented heading", data: {}, inlineStyleRanges: [], entityRanges: [] },
        { key: "b", type: "unstyled", text: "Invented paragraph " + id, data: {}, inlineStyleRanges: [], entityRanges: [] },
      ], entityMap: [] },
    } } },
  } } } },
}] }] } } });

// Hot posts: invented timeline items, built when requested so their ages are real. extra: reply, promoted,
// following (X says the user follows the author).
const hotPost = (id, handle, text, views, ageMs, extra = {}) => ({
  entryId: "tweet-" + id,
  content: { itemContent: {
    ...(extra.promoted ? { promotedMetadata: { advertiser_results: {} } } : {}),
    tweet_results: { result: {
      __typename: "Tweet",
      rest_id: id,
      core: { user_results: { result: {
        __typename: "User",
        rest_id: "7" + id,
        legacy: { screen_name: handle, name: "Name " + handle },
        ...(extra.following ? { relationship_perspectives: { following: true, followed_by: false } } : {}),
      } } },
      views: { count: String(views) },
      legacy: {
        full_text: text,
        created_at: new Date(Date.now() - ageMs).toUTCString(),
        favorite_count: 40,
        reply_count: 6,
        ...(extra.reply ? { in_reply_to_status_id_str: "111", in_reply_to_screen_name: "alice" } : {}),
      },
    } },
  } },
});
let hotItems = []; // [id, handle, text, views, ageMs, extra] served at /graphql/<q>/HomeTimeline?hot=1
const hotPage = () => ({ data: { home: { home_timeline_urt: { instructions: [{ type: "TimelineAddEntries", entries: hotItems.map((a) => hotPost(...a)) }] } } } });

// Polls a stored part through the options page until check(value) is true (writes are batched).
async function storedPartUntil(part, check, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    last = await storedPart(part);
    if (check(last || {})) return last || {};
    if (Date.now() > end) throw new Error(`xh:${part} never matched: ${JSON.stringify(last).slice(0, 300)}`);
    await new Promise((res) => setTimeout(res, 400));
  }
}

let failed = false;
const step = async (name, fn) => {
  try {
    await fn();
    console.log("ok  ", name);
  } catch (e) {
    failed = true;
    console.log("FAIL", name, "\n     ", e.message);
  }
};

let modernNotifLoad = 0;
try {
  await ctx.route("https://x.com/**", (r) => {
    const friendship = r.request().url().match(/\/friendships\/(create|destroy)\.json$/);
    if (friendship) {
      // X answers a follow/unfollow with the account (REST v1.1 user object).
      const body = new URLSearchParams(r.request().postData() || "");
      const h = body.get("screen_name");
      const user = { id_str: body.get("user_id"), screen_name: h, name: h[0].toUpperCase() + h.slice(1), following: friendship[1] === "create" };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    }
    // The new page (modern layout) unlikes with likeButtonControlUnfavoriteMutation.
    const like = r.request().url().match(/\/graphql\/[^/]+\/(FavoriteTweet|UnfavoriteTweet|likeButtonControlUnfavoriteMutation)$/);
    if (like) {
      // X answers a like or unlike with "Done" and nothing about the post.
      const body = { data: { [like[1] === "FavoriteTweet" ? "favorite_tweet" : "unfavorite_tweet"]: "Done" } };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    }
    const bookmark = r.request().url().match(/\/graphql\/[^/]+\/(CreateBookmark|DeleteBookmark|BookmarkAdd|BookmarkDelete)$/);
    if (bookmark) {
      // As on real X (2026-12-10): "Done" without the post, the id in the request (tweet_id, or tweetId on the
      // new page).
      let id = "";
      try {
        const v = JSON.parse(r.request().postData() || "{}").variables;
        id = String(v.tweet_id != null ? v.tweet_id : v.tweetId);
      } catch (_) {}
      if (id === "404") {
        return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ errors: [{ code: 144, message: "No status found with that ID." }] }) });
      }
      const put = bookmark[1] === "CreateBookmark" || bookmark[1] === "BookmarkAdd";
      const body = { data: { [put ? "tweet_bookmark_put" : "tweet_bookmark_delete"]: "Done" } };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    }
    if (/\/graphql\/[^/]+\/HomeTimeline\?long=1$/.test(r.request().url())) {
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(longPage) });
    }
    const detail = r.request().url().match(/\/graphql\/[^/]+\/TweetDetail\?article=(\d+)$/);
    if (detail) {
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(articleDetail(detail[1])) });
    }
    if (/\/graphql\/[^/]+\/HomeTimeline\?hot=1$/.test(r.request().url())) {
      const resBody = LAYOUT === "modern" ? toModernGraphQL(hotPage()) : hotPage();
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(resBody) });
    }
    if (/\/graphql\/[^/]+\/(Bookmarks|BookmarkTimeline)(\?|$)/.test(r.request().url())) {
      // X's new page holds each item's post in content.content instead of content.itemContent.
      const resBody = LAYOUT === "modern" ? JSON.parse(JSON.stringify(toModernGraphQL(bookmarksPage)).replaceAll('"itemContent":', '"content":')) : bookmarksPage;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(resBody) });
    }
    const createTweet = r.request().url().match(/\/graphql\/[^/]+\/CreateTweet(\?|$)/);
    if (createTweet) {
      let data = {};
      try { data = JSON.parse(r.request().postData() || "{}"); } catch (_) {}
      const text = data.text || "";
      const to = data.to || "alice";
      if (text.includes("[reject]") || text.includes("[error]")) {
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ errors: [{ code: 187, message: "Status is a duplicate." }] }),
        });
      }
      const full_text = `@${to} ${text}`;
      const toCodePoints = Array.from(`@${to} `).length;
      const textCodePoints = Array.from(text).length;
      const body = {
        data: {
          create_tweet: {
            tweet_results: {
              result: {
                rest_id: to === "bob" ? "556" : "555",
                legacy: {
                  created_at: "Wed Nov 11 12:00:00 +0000 2026",
                  full_text,
                  display_text_range: [toCodePoints, toCodePoints + textCodePoints],
                  in_reply_to_status_id_str: to === "bob" ? PID("222") : PID("111"),
                  in_reply_to_screen_name: to,
                  is_quote_status: false,
                },
              },
            },
          },
        },
      };
      const resBody = LAYOUT === "modern" ? toModernGraphQL(body) : body;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(resBody) });
    }
    const name = Object.keys(api).find((k) => r.request().url().endsWith("/" + k));
    if (name) return r.fulfill({ status: 200, contentType: "application/json", body: api[name] });
    if (LAYOUT === "modern") {
      const reqUrl = r.request().url();
      const parsed = new URL(reqUrl);
      if (parsed.pathname.endsWith("/HomeTimeline") && parsed.searchParams.has("modern_id")) {
        const modernId = parsed.searchParams.get("modern_id");
        const ownId = parsed.searchParams.get("own_id");
        const makeTweet = (id, uid, handle, displayName, viewCount, text) => ({
          entryId: `tweet-${id}`,
          content: {
            itemContent: {
              tweet_results: {
                result: {
                  __typename: "Tweet",
                  rest_id: id,
                  core: {
                    user_results: {
                      result: { __typename: "User", rest_id: uid, core: { name: displayName, screen_name: handle } },
                    },
                  },
                  details: { created_at_ms: fromSnowflake(id), full_text: text },
                  counts: { reply_count: 0, favorite_count: 0 },
                  views: { count: String(viewCount), state: "EnabledWithCount" },
                },
              },
            },
          },
        });
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: {
              home: {
                home_timeline_urt: {
                  instructions: [
                    {
                      type: "TimelineAddEntries",
                      entries: [
                        makeTweet(modernId, "81", "modernfriend", "Modern Friend", 13000, "Outer post"),
                        makeTweet(ownId, "99", "me_test", "Me", 60, "Own post"),
                      ],
                    },
                  ],
                },
              },
            },
          }),
        });
      }
      if (parsed.pathname.endsWith("/NotificationsTimeline")) {
        const load = Number(parsed.searchParams.get("load")) || modernNotifLoad || 1;
        return r.fulfill({
          status: 200,
          contentType: "application/json",
          body: buildModernNotifications({ userId: "802", handle: "probe_fetch", postId: String(8100 + load) }),
        });
      }
      if (reqUrl === "https://x.com/home?layout=modern") {
        // Serve modern GraphQL HomeTimeline views for the dynamic Snowflake IDs on this page.
        const fetchModernHome =
          '<script>(function(){const id=s=>document.querySelector(s)?.pathname.split("/").at(-1)||"";' +
          'fetch("/i/api/graphql/modern/HomeTimeline?modern_id="+id("#modern [data-kind=timestamp]")+"&own_id="+id("#modern-own [data-kind=timestamp]")).then(r=>r.json());})();</script>';
        return r.fulfill({ status: 200, contentType: "text/html", body: modernTimeline.replace("</html>", fetchModernHome + "</html>") });
      }
      if (reqUrl === "https://x.com/home?layout=modern-preload") {
        const packet = JSON.stringify(modernPostData);
        const initial = '<script>window.__INITIAL_DATA__={viewerId:"99",viewerScreenName:"me_test"};</script>';
        const preload = `<script>window.preload={requestId:3,result:{kind:"json",value:${packet}}};document.currentScript.remove()</script>`;
        return r.fulfill({ status: 200, contentType: "text/html", body: modernTimeline.replace("<nav>", initial + preload + "<nav>") });
      }
      if (reqUrl === "https://x.com/home?layout=modern-preload-chunked") {
        // Simulate an inline preload script whose text grows in two chunks:
        // chunk 1 is executed on insertion (SyntaxError, expected) and chunk 2 is
        // appended 300 ms AFTER DOMContentLoaded so only a reader that keeps observing
        // text growth past DOMContentLoaded (until the 10 s safety timeout) passes.
        // Base64-encode both halves so the loader script itself never matches preloadedPayloads().
        const full = `window.preload={requestId:3,result:{kind:"json",value:${JSON.stringify(modernPostData)}}};`;
        const mid = Math.floor(full.length / 2);
        const b1 = Buffer.from(full.slice(0, mid), "utf8").toString("base64");
        const b2 = Buffer.from(full.slice(mid), "utf8").toString("base64");
        const loader = `<script>window.__INITIAL_DATA__={viewerId:"99",viewerScreenName:"me_test"};(function(){const s=document.createElement("script");s.appendChild(document.createTextNode(atob(${JSON.stringify(b1)})));document.head.appendChild(s);const appendRest=()=>setTimeout(()=>s.appendChild(document.createTextNode(atob(${JSON.stringify(b2)}))),300);if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",appendRest,{once:true});else appendRest();})();</script>`;
        return r.fulfill({ status: 200, contentType: "text/html", body: modernTimeline.replace("<nav>", loader + "<nav>") });
      }
      if (reqUrl === "https://x.com/home?layout=modern-bad-preload") {
        const packet = JSON.stringify(modernPostData);
        const initial = '<script>window.__INITIAL_DATA__={viewerId:"99",viewerScreenName:"me_test"};</script>';
        // (a) Contains requestId + escaped \"__typename\" so it reaches JSON.parse and fails there.
        const brokenJson = '<script>window.__xhBrokenJson={requestId:7,result:{kind:"json",value:"{\\"__typename\\":}"}};</script>';
        // (b) Contains requestId with no JSON payload at all.
        const noJson = '<script>window.__xhNoJson={requestId:8,note:"no json"};</script>';
        // (c) Valid preload payload (same as modern-preload) as positive control.
        const validPreload = `<script>window.preload={requestId:3,result:{kind:"json",value:${packet}}};document.currentScript.remove()</script>`;
        return r.fulfill({ status: 200, contentType: "text/html", body: modernTimeline.replace("<nav>", initial + brokenJson + noJson + validPreload + "<nav>") });
      }
      if (parsed.pathname === "/modernfriend/status/2000000000000000000") {
        const created = new Date(Date.now() - 2 * 3600000).toISOString();
        const footer = `
          <span><a data-base-ui-tooltip-trigger data-status aria-current="page" href="/modernfriend/status/2000000000000000000"><time datetime="${created}">12:30 · 26 November</time></a></span>
          <a id="modern-detail-views" href="/modernfriend/status/2000000000000000000/analytics">1,300 views</a>`;
        const flat = parsed.searchParams.get("layout") === "flat";
        const focal = `
          <article id="modern-focal">
            <article id="modern-detail-quote" tabindex="-1"><div><div><div class="x-middot-group">
              <a data-base-ui-tooltip-trigger href="/quoted/status/1900000000000000000">1d</a>
            </div></div></div></article>
            ${flat ? footer : "<div><div><div>" + footer + "</div></div></div>"}
          <div role="group" aria-label="14 replies">
            <a href="/compose/post?in_reply_to=2000000000000000000" aria-label="14 replies. Reply">14</a>
          </div></article>
          <script>document.querySelector("#modern-focal").dataset.nativeHeight =
            document.querySelector("#modern-focal").scrollHeight;</script>`;
        return r.fulfill({ status: 200, contentType: "text/html", body: modernTimeline.replace("</main>", focal + "</main>") });
      }
      if (parsed.pathname === "/modernfriend") {
        const body = `<!doctype html><meta charset="utf-8">
          <nav><a href="/me_test" aria-label="Profile">Profile</a></nav>
          <main><h1>Modern Friend</h1>
            <div><span class="inline-grid"><button data-slot="xds-button" data-base-ui-tooltip-trigger aria-label="Follow @modernfriend">Follow</button></span></div>
            <div role="tablist"><a role="tab">Posts</a></div>
            <script>window.profileFollowClicks=0;document.querySelector('button').addEventListener('click',()=>window.profileFollowClicks++);</script>
          </main>`;
        return r.fulfill({ status: 200, contentType: "text/html", body });
      }
      if (parsed.pathname === "/notifications") {
        const load = ++modernNotifLoad;
        const packet = JSON.stringify(
          buildModernNotifications({ userId: "801", handle: "probe_preload", postId: String(8000 + load) })
        );
        const body = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Notifications</title>
          <script>window.__INITIAL_DATA__={viewerId:"99",viewerScreenName:"me_test"};</script>
          <script>window.preload={requestId:4,result:{kind:"json",value:${packet}}};document.currentScript.remove()</script>
          <nav><a href="/me_test" aria-label="Profile">Profile</a></nav>
          <main><p>Notifications</p></main>
          <script>fetch("/i/api/graphql/jkl/NotificationsTimeline?load=${load}").then((r) => r.json());</script>
          </html>`;
        return r.fulfill({ status: 200, contentType: "text/html", body });
      }
    }
    if (new URL(r.request().url()).pathname === "/me_test/following") return r.fulfill({ status: 200, contentType: "text/html", body: following });
    if (new URL(r.request().url()).pathname === "/me_test") return r.fulfill({ status: 200, contentType: "text/html", body: ownProfile });
    if (new URL(r.request().url()).pathname === "/eve") return r.fulfill({ status: 200, contentType: "text/html", body: profile });
    if (new URL(r.request().url()).pathname === "/ann") return r.fulfill({ status: 200, contentType: "text/html", body: profile.replace(/@eve/g, "@ann").replace(/Eve/g, "Ann") });
    if (new URL(r.request().url()).pathname === "/alice/status/111") return r.fulfill({ status: 200, contentType: "text/html", body: status });
    if (new URL(r.request().url()).pathname === "/alice/status/444") return r.fulfill({ status: 200, contentType: "text/html", body: draftStatus });
    const vendor = new URL(r.request().url()).pathname.match(/^\/e2e-vendor\/([\w.-]+)$/);
    if (vendor && Object.hasOwn(draftVendor, vendor[1])) {
      return r.fulfill({ status: 200, contentType: vendor[1].endsWith(".css") ? "text/css" : "text/javascript", body: readFileSync(join(root, "node_modules", draftVendor[vendor[1]])) });
    }
    return r.fulfill({ status: 200, contentType: "text/html", body: fixture });
  });
  page = await ctx.newPage();
  await page.goto("https://x.com/home");
  await page.bringToFront();

  await step("badges show views per hour, old post is marked stale", async () => {
    await page.waitForSelector("#fresh .xh-badge");
    await page.waitForFunction(() => /15K\/h/.test(document.querySelector("#fresh .xh-badge")?.textContent), null, { timeout: 5000 });
    await page.waitForFunction(() => /^694\/h · old post/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#old .xh-chip.xh-stale"));
  });

  await step("views per hour colour the age chip: hot, warm, normal, none without data", async () => {
    // alice: 30000 views in 2 h. carol: 600 views in 10 min (counted as 30 min).
    // eve: 100 views in 15 min. dan: no view data.
    await page.waitForFunction(() => /^15K\/h/.test(document.querySelector("#fresh .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#fresh .xh-chip.xh-hot"));
    assert.ok(await page.$("#fresh .xh-chip.xh-hot svg"));
    await page.waitForFunction(() => /^1\.2K\/h/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#carol .xh-chip.xh-warm"));
    await page.waitForFunction(() => /^200\/h/.test(document.querySelector("#eve .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#eve .xh-chip.xh-age"));
    assert.strictEqual(await page.$("#dan .xh-chip.xh-age, #dan .xh-chip.xh-hot, #dan .xh-chip.xh-warm, #dan .xh-chip.xh-stale"), null);
  });


  await step("follow relationships from fetch and XHR responses show on badges", async () => {
    await page.waitForFunction(() => /⇄ mutual/.test(document.querySelector("#fresh .xh-badge")?.textContent), null, { timeout: 5000 });
    await page.waitForFunction(() => /← follows you/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });
    await page.waitForFunction(() => /→ you follow/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });

    // When neither follows the other any more, the relationship chip goes away.
    const sendRel = (following) =>
      page.evaluate((following) => {
        window.dispatchEvent(
          new CustomEvent("xh-relations", {
            detail: JSON.stringify({ u: [{ handle: "dan", following, followedBy: false }], v: [], f: [], at: Date.now() }),
          })
        );
      }, following);
    await sendRel(true);
    await page.waitForSelector("#dan .xh-chip.xh-rel-following", { timeout: 5000 });
    await sendRel(false);
    await page.waitForFunction(() => !document.querySelector("#dan .xh-chip[class*='xh-rel-']"), null, { timeout: 5000 });
  });

  await step("liking counts in the HUD and the author's badge", async () => {
    await page.click(`#fresh ${T("like")}`);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "1");
    await page.waitForFunction(() => /1× · today/.test(document.querySelector("#fresh .xh-badge").textContent));
  });

  const box = LAYOUT === "modern" ? "#composer textarea" : '[data-testid="tweetTextarea_0"]';
  const sendBtn = LAYOUT === "modern" ? '#composer button[data-slot="xds-button"]' : '[data-testid="tweetButton"]';
  const waitBoxEmpty = (sel = box) =>
    page.waitForFunction((s) => {
      const el = document.querySelector(s);
      return (el.value ?? el.textContent) === "";
    }, sel);
  const text = "This is a great idea, I use n8n for the same kind of automation";

  await step("a remounted post has its badge in the first frame and doesn't grow later", async () => {
    // Going back makes X remount a list at a saved position; a post that grows afterwards makes it jump.
    const r = await page.evaluate(() => new Promise((res) => {
      const src = document.querySelector("#fresh");
      const clone = src.cloneNode(true);
      clone.removeAttribute("id");
      clone.querySelectorAll(".xh-badge").forEach((n) => n.remove());
      src.before(clone);
      requestAnimationFrame(() => {
        const first = clone.getBoundingClientRect().height;
        const badge = !!clone.querySelector(".xh-badge");
        setTimeout(() => {
          const last = clone.getBoundingClientRect().height;
          clone.remove();
          res({ badge, growth: last - first });
        }, 600);
      });
    }));
    assert.deepStrictEqual(r, { badge: true, growth: 0 });
  });

  await step("a post shown again keeps its badge where it was, even if the badge no longer fits there", async () => {
    // After replying, coming back to a list shows the post with a longer badge ("replied"). X restores the
    // list with the heights it remembers, so the post must not get taller than it was.
    await page.waitForSelector(`#fresh ${T("User-Name")} .xh-badge`);
    const r = await page.evaluate(() => new Promise((res) => {
      const src = document.querySelector("#fresh");
      const clone = src.cloneNode(true);
      clone.removeAttribute("id");
      clone.querySelectorAll(".xh-badge").forEach((n) => n.remove());
      // Like #narrow: the badge that fitted before doesn't fit in the name row now.
      clone.style.width = "150px";
      clone.querySelector(E2E.q("User-Name")).style.overflow = "hidden";
      src.before(clone);
      requestAnimationFrame(() => {
        const first = clone.getBoundingClientRect().height;
        setTimeout(() => {
          const b = clone.querySelector(".xh-badge");
          const star = b.querySelector(".xh-star");
          const out = {
            inNameRow: !!b.closest(E2E.q("User-Name")) && !b.classList.contains("xh-badge-row"),
            growth: clone.getBoundingClientRect().height - first,
            // The star must stay visible inside the cut-off badge, so it can still be clicked.
            starVisible: !star || star.getBoundingClientRect().right <= b.getBoundingClientRect().right + 1,
          };
          clone.remove();
          res(out);
        }, 600);
      });
    }));
    assert.deepStrictEqual(r, { inNameRow: true, growth: 0, starVisible: true });
  });

  await step("sending a reply counts as a reply to that author", async () => {
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, text);
    await page.click(sendBtn);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "1");
    await page.waitForFunction(() => /2× · today/.test(document.querySelector("#fresh .xh-badge").textContent));
  });

  await step("typing a near-duplicate shows the warning", async () => {
    await waitBoxEmpty(box);
    await page.fill(box, "This is a great idea, I use n8n for the same sort of automation!");
    await page.waitForSelector(".xh-dup:not([hidden])", { timeout: 3000 });
    assert.match(await page.textContent(".xh-dup"), /similar to what you sent .* to @alice/);
  });

  await step("an unrelated reply hides the warning", async () => {
    await page.fill(box, "Completely different thought about weekend hiking plans");
    await page.waitForSelector(".xh-dup[hidden]", { state: "attached", timeout: 3000 });
  });

  await step("X keyboard shortcuts: l on a focused post counts, l again un-counts", async () => {
    await focusPost(page, LAYOUT, "old");
    await page.keyboard.press("l");
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "2");
    await page.keyboard.press("l");
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "1");
  });

  await step("X keyboard shortcuts: r then send counts as a reply to the focused author", async () => {
    await focusPost(page, LAYOUT, "old");
    await page.keyboard.press("r");
    await page.fill(box, "Bob, the old post still holds up after three days");
    await page.click(sendBtn);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "2");
    await page.waitForFunction(() => /1× · today/.test(document.querySelector("#old .xh-badge").textContent));
  });

  await step("typing l inside the composer is not counted as a like", async () => {
    await page.click(box);
    await page.keyboard.type("l");
    await page.waitForTimeout(500);
    assert.strictEqual(await page.textContent(".xh-hud [data-k=likes] b"), "1");
    await page.fill(box, "");
  });

  await step("clicks faked by a page script are not counted", async () => {
    await page.evaluate(() => document.querySelector("#fresh " + E2E.q("like")).click());
    await page.waitForTimeout(500);
    if (LAYOUT === "old") {
      assert.strictEqual(await page.textContent(".xh-hud [data-k=likes] b"), "1");
      return;
    }
    // The fake click made X like the post, and X's answer counts that like: without X's old marks, X's answer is
    // what likes are counted from. The click itself still counts nothing (else this would be 3), and X's answer to
    // the unlike takes it back off.
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "2", null, { timeout: 3000 });
    await page.evaluate((id) => xhFavorite(id, false), PID("111"));
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "1", null, { timeout: 3000 });
  });

  // Layout a has the like button's mark but not X's old post mark, so both the click and X's answer see the like.
  if (LAYOUT === "a") {
    await step("a like X answers only after 31 s is still counted once", async () => {
      const likeUrl = /\/graphql\/[^/]+\/FavoriteTweet$/;
      await page.route(likeUrl, async (r) => {
        await new Promise((res) => setTimeout(res, 31000));
        await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { favorite_tweet: "Done" } }) }).catch(() => {});
      });
      let answered;
      const answer = page.waitForResponse(likeUrl, { timeout: 40000 }).then(() => (answered = true));
      try {
        await page.click(`#old ${T("like")}`);
        await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "2", null, { timeout: 3000 });
        await answer;
        await page.waitForTimeout(1000);
        assert.ok(answered);
        assert.strictEqual(await page.textContent(".xh-hud [data-k=likes] b"), "2");
      } finally {
        await page.unroute(likeUrl);
      }
      // Back to 1 for the steps after this one: X's answer to an unlike.
      await page.evaluate(() => xhFavorite("222", false));
      await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === "1", null, { timeout: 3000 });
    });
  }

  // A bookmark request as X sends it: the modern layout uses X's new page (seen 2026-12-10): BookmarkAdd and
  // BookmarkDelete naming the post as tweetId, and BookmarkTimeline for the bookmarks page.
  const bookmarkReq = (id, on = true) =>
    LAYOUT === "modern"
      ? ["/i/api/graphql/Qw1Er2Ty3Ui4Op5As6Df7G/" + (on ? "BookmarkAdd" : "BookmarkDelete"), JSON.stringify({ queryId: "q", variables: { tweetId: id } })]
      : ["/i/api/graphql/bK1mA/" + (on ? "CreateBookmark" : "DeleteBookmark"), JSON.stringify({ variables: { tweet_id: id }, queryId: "bK1mA" })];
  const sendBookmark = (id, on = true) =>
    page.evaluate(([u, b]) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: b }), bookmarkReq(id, on));
  const BOOKMARKS_PAGE_URL = LAYOUT === "modern" ? "/i/api/graphql/Yu5Io6Pa7Sd8Fg9Hj0Kl1Z/BookmarkTimeline?variables=%7B%7D" : "/i/api/graphql/jK7lM/Bookmarks?variables=%7B%7D";

  await step("saved posts: X's answer to a bookmark saves the post, an error saves nothing, removal deletes it", async () => {
    const mark = sendBookmark;
    await setStoredPart("saved", {});
    await mark(PID("111"), true);
    await mark("404", true); // X refuses it
    const saved = await storedPartUntil("saved", (v) => v[PID("111")]);
    const e = saved[PID("111")];
    assert.strictEqual(e.h, "alice");
    assert.ok(typeof e.x === "string" && e.x.includes("111"), "text from the timeline X already sent: " + e.x);
    assert.ok(Math.abs(e.s - Date.now()) < 60000, "saved just now");
    assert.strictEqual(e.p, undefined);
    await page.waitForTimeout(2500);
    assert.strictEqual("404" in (await storedPart("saved")), false, "a refused bookmark is not saved");
    await mark(PID("111"), false);
    await storedPartUntil("saved", (v) => !v[PID("111")]);
  });

  await step("saved posts: the bookmarks page fills the library, keeps earlier saved times and fills missing text", async () => {
    await setStoredPart("saved", {});
    // Bookmarked before this page saw the post: saved without text.
    await sendBookmark("7001");
    const first = (await storedPartUntil("saved", (v) => v["7001"]))["7001"];
    assert.strictEqual(first.x, undefined);
    // The user opens the bookmarks page; X loads it (Xhandy requests nothing).
    await page.evaluate((u) => fetch(u).then((r) => r.json()), BOOKMARKS_PAGE_URL);
    const saved = await storedPartUntil("saved", (v) => v["7002"] && v["7001"] && v["7001"].x);
    assert.strictEqual(saved["7001"].s, first.s, "earlier saved time kept");
    assert.ok(saved["7001"].x.startsWith("Worth keeping"));
    assert.strictEqual(saved["7002"].p, 1, "first seen on the bookmarks page");
    assert.strictEqual(saved["7002"].s, saved["7002"].t, "sorted by when it was posted");
    assert.strictEqual(saved["7002"].h, "saver_two");
    assert.strictEqual(saved["7002"].v, 1500);
  });

  await step("saved posts: Alt+M opens the view, search filters, rows link to posts, reload restores it", async () => {
    await page.keyboard.press("Escape");
    // Alt+M is ignored while typing (like Alt+R); earlier steps leave focus in the composer.
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press("Alt+KeyM");
    await page.waitForSelector(".xh-panel:not([hidden]) .xh-post-row");
    // Focus is now in the panel's search box; Alt+M there closes the view, and opens it again.
    assert.ok(await page.evaluate(() => document.activeElement.classList.contains("xh-panel-search")));
    await page.keyboard.press("Alt+KeyM");
    await page.waitForSelector(".xh-panel", { state: "hidden" });
    await page.keyboard.press("Alt+KeyM");
    await page.waitForSelector(".xh-panel:not([hidden]) .xh-post-row");
    assert.strictEqual(await page.locator(".xh-panel .xh-post-row").count(), 2);
    await page.fill(".xh-panel-search", "THREAD FORMAT");
    await page.waitForFunction(() => document.querySelectorAll(".xh-panel .xh-post-row").length === 1);
    assert.strictEqual(await page.getAttribute(".xh-panel .xh-post-row", "href"), "/saver_two/status/7002");
    assert.ok((await page.textContent(".xh-panel .xh-post-row .xh-panel-meta")).includes("1.5K"));
    await page.reload();
    await page.waitForSelector(".xh-panel:not([hidden]) .xh-post-row");
    assert.strictEqual(await page.inputValue(".xh-panel-search"), "THREAD FORMAT");
    assert.strictEqual(await page.locator(".xh-panel .xh-post-row").count(), 1);
  });

  await step("saved posts: switched off, the view closes, Alt+M does nothing and bookmarks are not saved", async () => {
    await updateSettings({ savedPosts: false });
    await page.waitForSelector(".xh-panel", { state: "hidden" });
    await page.keyboard.press("Alt+KeyM");
    await page.waitForTimeout(300);
    assert.strictEqual(await page.isVisible(".xh-panel"), false);
    await sendBookmark("7003");
    await page.waitForTimeout(2500);
    const saved = await storedPart("saved");
    assert.strictEqual("7003" in saved, false);
    assert.ok(saved["7002"], "the library is kept while off");
    await updateSettings({ savedPosts: true });
    await setStoredPart("saved", {});
  });

  await step("saved posts: a save still waiting is dropped when the library is cleared or the feature is switched off", async () => {
    const mark = (id) => sendBookmark(id);
    // What Options → Clear saved posts writes.
    const clearSavedLikeOptions = async () => {
      const cur = await storedPart("settings");
      await setStoredPart("saved", {});
      await setStoredPart("settings", { ...cur, savedClearedAt: Date.now() });
    };
    // Removing the last saved post (another tab) is not a clear: a save waiting here still lands.
    await setStoredPart("saved", { "7100": { h: "only_one", s: 1 } });
    await page.waitForTimeout(2200);
    await mark("7101"); // written right away
    await storedPartUntil("saved", (v) => v["7101"]);
    await mark("7102"); // waits up to 2 s
    await setStoredPart("saved", {}); // another tab removed the rest
    await storedPartUntil("saved", (v) => v["7102"]);
    await setStoredPart("saved", {});
    await page.waitForTimeout(2200);
    await mark(PID("111"));
    await storedPartUntil("saved", (v) => v[PID("111")]);
    await mark(PID("222")); // waits up to 2 s behind the write above
    await clearSavedLikeOptions();
    await page.waitForTimeout(3000);
    assert.deepStrictEqual(await storedPart("saved"), {}, "cleared posts must not come back");
    await mark(PID("111"));
    await storedPartUntil("saved", (v) => v[PID("111")]);
    await mark(PID("222"));
    await updateSettings({ savedPosts: false });
    await page.waitForTimeout(3000);
    assert.strictEqual(PID("222") in (await storedPart("saved")), false, "nothing is written while switched off");
    await updateSettings({ savedPosts: true });
  });

  await step("saved whole texts: a bookmarked long post keeps its whole text apart from the preview; removal drops it", async () => {
    await setStoredPart("saved", {});
    await setStoredPart("savedFull", {});
    await page.evaluate(() => fetch("/i/api/graphql/lT1/HomeTimeline?long=1").then((r) => r.json()));
    await sendBookmark("7301");
    const full = await storedPartUntil("savedFull", (v) => v["7301"], 15000);
    assert.strictEqual(full["7301"].x, LONG_TEXT);
    assert.strictEqual(Array.from((await storedPart("saved"))["7301"].x).length, 600, "the list keeps the preview");
    await sendBookmark("7301", false);
    await storedPartUntil("savedFull", (v) => !v["7301"], 15000);
  });

  await step("saved articles: open then bookmark, or bookmark then open, keeps the card and the body; the row shows the title", async () => {
    await setStoredPart("saved", {});
    await setStoredPart("savedFull", {});
    const open = (id) => page.evaluate((u) => fetch(u).then((r) => r.json()), "/i/api/graphql/tD1/TweetDetail?article=" + id);
    await open("7401"); // the user reads it, then bookmarks it
    await sendBookmark("7401");
    await sendBookmark("7402"); // bookmarked from somewhere Xhandy saw nothing of
    await storedPartUntil("saved", (v) => v["7402"]);
    await open("7402"); // opened later
    const full = await storedPartUntil("savedFull", (v) => v["7401"] && v["7402"], 20000);
    assert.deepStrictEqual(full["7401"].b, [["h2", "Invented heading"], ["p", "Invented paragraph 7401"]]);
    assert.deepStrictEqual(full["7402"].b, [["h2", "Invented heading"], ["p", "Invented paragraph 7402"]]);
    const saved = await storedPartUntil("saved", (v) => v["7402"] && v["7402"].a);
    assert.deepStrictEqual(saved["7401"].a, { i: "97401", t: "Invented article 7401", s: "Invented summary", c: "https://pbs.twimg.com/media/invented-7401.jpg" });
    // The saved view shows the article's title with a label, and search finds it by title.
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    if (!(await page.locator(".xh-panel:not([hidden])").count())) await page.keyboard.press("Alt+KeyM");
    await page.fill(".xh-panel-search", "invented article 7401");
    await page.waitForFunction(() => document.querySelectorAll(".xh-panel .xh-post-row").length === 1);
    assert.ok(await page.locator(".xh-panel .xh-post-row .xh-post-kind").count(), "article label");
    assert.ok((await page.textContent(".xh-panel .xh-post-row .xh-post-text")).includes("Invented article 7401"));
    await page.fill(".xh-panel-search", "");
    await page.keyboard.press("Escape");
  });

  await step("saved whole texts: at the 3,000-save cap, the save a new bookmark pushes out loses its whole text too", async () => {
    const full = {};
    const saved = {};
    for (let i = 1; i <= 3000; i++) saved[String(8000000 + i)] = { h: "cap_fill", x: "p", s: i };
    full["8000001"] = { x: "c".repeat(700), k: 1 };
    full["8000002"] = { x: "d".repeat(700), k: 1 };
    await setStoredPart("saved", saved);
    await setStoredPart("savedFull", full);
    await page.waitForTimeout(500); // the tab sees the full library
    await sendBookmark("7501"); // a short post: no whole text of its own to write
    const left = await storedPartUntil("savedFull", (v) => !v["8000001"], 20000);
    assert.ok(left["8000002"], "only the save that left the library loses its whole text");
    await setStoredPart("saved", {});
    await setStoredPart("savedFull", {});
  });

  await step("saved articles: settings shows the budget line, and Clear saved posts empties the whole texts too", async () => {
    // Two saved articles with 100-character bodies, set up here so the step does not depend on the ones before.
    const now = Date.now();
    const card = (id) => ({ h: "writer_" + id, s: now, a: { i: "9" + id, t: "Article " + id } });
    await setStoredPart("saved", { 7601: card("7601"), 7602: card("7602") });
    await setStoredPart("savedFull", { 7601: { b: [["p", "a".repeat(100)]], k: now }, 7602: { b: [["p", "b".repeat(100)]], k: now } });
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html#data`);
      await p.waitForFunction(() => /\d/.test(document.getElementById("savedFullUsage").textContent));
      const line = await p.textContent("#savedFullUsage");
      assert.ok(/: 200 of 2,000,000 characters, 2 articles with their text/.test(line), "usage line: " + line);
      p.once("dialog", (d) => d.accept());
      await p.click("#clearSaved");
      await p.waitForFunction(() => /: 0 of 2,000,000 characters, 0 articles/.test(document.getElementById("savedFullUsage").textContent));
    } finally {
      await p.close();
    }
    assert.deepStrictEqual(await storedPart("savedFull"), {});
    assert.deepStrictEqual(await storedPart("saved"), {});
  });

  // Like X: the timeline data arrives, then the posts are drawn (copies of #carol pointing at the new ids).
  // Posts listed in data but not in shown are sent by X and never drawn.
  const showHotPosts = async (items, shown) => {
    hotItems = items;
    await page.evaluate(() => fetch("/i/api/graphql/hT1/HomeTimeline?hot=1").then((r) => r.json()));
    await page.evaluate((posts) => {
      const src = document.querySelector("#carol");
      for (const [id, handle, ageMs] of posts) {
        const c = src.cloneNode(true);
        c.id = "hot-" + id;
        c.removeAttribute("data-xh-tint");
        c.querySelectorAll(".xh-badge").forEach((n) => n.remove());
        for (const a of c.querySelectorAll("a[href]")) {
          const h = a.getAttribute("href");
          if (h === "/carol") a.setAttribute("href", "/" + handle);
          else a.setAttribute("href", h.replace(/^\/carol\/status\/\d+/, "/" + handle + "/status/" + id));
        }
        const time = c.querySelector("time");
        if (time) {
          time.removeAttribute("id");
          time.setAttribute("datetime", new Date(Date.now() - ageMs).toISOString());
        }
        src.before(c);
      }
    }, shown);
  };
  const removeHotPosts = () => page.evaluate(() => document.querySelectorAll('[id^="hot-"]').forEach((n) => n.remove()));
  const H = 3600e3;

  await step("hot posts: fast posts shown on the page are kept; slow, reply, own, promoted and unshown ones are not", async () => {
    await setStoredPart("hot", {});
    const items = [
      ["88001", "hot_fast", "Taking off right now", 10000, 2 * H, {}],
      ["88002", "slow_one", "Barely moving", 300, 1 * H, {}],
      ["88003", "reply_guy", "A fast reply", 20000, 1 * H, { reply: true }],
      ["88004", "me_test", "My own fast post", 20000, 1 * H, {}],
      ["88005", "brand_co", "Buy now", 50000, 1 * H, { promoted: true }],
      ["88006", "unseen_one", "Sent but never drawn", 20000, 1 * H, {}],
      ["88007", "friend_fast", "From someone I follow", 8000, 2 * H, { following: true }],
      ["88008", "too_old", "Old but big", 900000, 60 * H, {}],
    ];
    await showHotPosts(items, items.filter(([id]) => id !== "88006").map(([id, h, , , age]) => [id, h, age]));
    const hot = await storedPartUntil("hot", (v) => v["88001"] && v["88007"]);
    const e = hot["88001"];
    assert.strictEqual(e.h, "hot_fast");
    assert.strictEqual(e.n, "Name hot_fast");
    assert.strictEqual(e.x, "Taking off right now");
    assert.strictEqual(e.v, 10000);
    assert.strictEqual(e.l, 40);
    assert.strictEqual(e.r, 6);
    assert.ok(e.q > 4500 && e.q <= 5000, "views per hour: " + e.q);
    assert.ok(Math.abs(e.s - Date.now()) < 60000, "seen just now");
    await page.waitForTimeout(6000);
    const later = await storedPart("hot");
    for (const id of ["88002", "88003", "88004", "88005", "88006", "88008"]) assert.strictEqual(id in later, false, id);
  });

  await step("hot posts: scrolling 50 fast posts writes the list a few times, seeing the same numbers again writes nothing", async () => {
    const counter = await ctx.newPage();
    try {
      await counter.goto(`chrome-extension://${extId}/src/options/options.html`);
      await counter.evaluate(() => {
        window.hotWrites = 0;
        chrome.storage.onChanged.addListener((changes) => { if (changes["xh:hot"]) window.hotWrites++; });
      });
      await page.bringToFront();
      await page.waitForTimeout(5500); // past the last write's gap
      const items = [];
      for (let i = 0; i < 50; i++) items.push([String(88100 + i), "bulk_" + i, "Bulk post " + i, 5000 + i, 1 * H, {}]);
      for (let b = 0; b < 5; b++) {
        await showHotPosts(items, items.slice(b * 10, b * 10 + 10).map(([id, h, , , age]) => [id, h, age]));
        await page.waitForTimeout(300);
      }
      await storedPartUntil("hot", (v) => items.every(([id]) => v[id]), 12000);
      await page.waitForTimeout(5500);
      const writes = await counter.evaluate(() => window.hotWrites);
      assert.ok(writes >= 1 && writes <= 3, "writes while scrolling: " + writes);
      // Every post is decorated again (a settings change redraws all badges); no number changed, so no write.
      const showSeen = (await storedPart("settings")).showSeen;
      await updateSettings({ showSeen: !showSeen });
      await updateSettings({ showSeen });
      await page.waitForTimeout(6000);
      assert.strictEqual(await counter.evaluate(() => window.hotWrites), writes, "no write without a change");
    } finally {
      await counter.close();
    }
    await removeHotPosts();
    const hot = await storedPart("hot");
    for (const id of Object.keys(hot)) if (id.startsWith("881")) delete hot[id];
    await setStoredPart("hot", hot);
  });

  await step("hot posts: Alt+T opens the view sorted by views per hour; following tab, search, and the tab restored on reload", async () => {
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press("Alt+KeyT");
    await page.waitForSelector('.xh-panel:not([hidden]) .xh-post-row[href="/hot_fast/status/88001"]');
    // Alt+T in the panel's search box closes the view; Alt+M there switches to saved posts.
    await page.keyboard.press("Alt+KeyT");
    await page.waitForSelector(".xh-panel", { state: "hidden" });
    await page.keyboard.press("Alt+KeyT");
    await page.waitForSelector('.xh-panel:not([hidden]) .xh-post-row[href="/hot_fast/status/88001"]');
    await page.keyboard.press("Alt+KeyM");
    await page.waitForSelector(".xh-panel:not([hidden]) .xh-hot-tab", { state: "detached" });
    await page.keyboard.press("Alt+KeyT");
    await page.waitForSelector('.xh-panel:not([hidden]) .xh-post-row[href="/hot_fast/status/88001"]');
    const hrefs = () => page.$$eval(".xh-panel .xh-post-row", (rows) => rows.map((r) => r.getAttribute("href")));
    let list = await hrefs();
    assert.ok(list.indexOf("/hot_fast/status/88001") < list.indexOf("/friend_fast/status/88007"), list.join(" "));
    assert.ok(!list.some((h) => /8800[234568]$/.test(h)), list.join(" "));
    assert.ok((await page.textContent('.xh-panel .xh-post-row[href="/hot_fast/status/88001"] .xh-panel-meta')).includes("/h"));
    await page.click('.xh-hot-tab[data-tab="following"]');
    await page.waitForSelector('.xh-hot-tab[data-tab="following"][aria-pressed="true"]');
    list = await hrefs();
    assert.ok(list.includes("/friend_fast/status/88007"), list.join(" "));
    assert.ok(!list.includes("/hot_fast/status/88001"), list.join(" "));
    await page.click('.xh-hot-tab[data-tab="seen"]');
    await page.fill(".xh-panel-search", "TAKING OFF");
    await page.waitForFunction(() => document.querySelectorAll(".xh-panel .xh-post-row").length === 1);
    await page.fill(".xh-panel-search", "");
    await page.click('.xh-hot-tab[data-tab="following"]');
    await page.reload();
    await page.waitForSelector('.xh-panel:not([hidden]) .xh-hot-tab[data-tab="following"][aria-pressed="true"]');
    assert.ok((await hrefs()).includes("/friend_fast/status/88007"));
    // A tab value that isn't one of ours opens the first tab.
    await page.evaluate(() => {
      const st = JSON.parse(sessionStorage.getItem("xh:panel"));
      sessionStorage.setItem("xh:panel", JSON.stringify({ ...st, h: "<b>bogus</b>" }));
    });
    await page.reload();
    await page.waitForSelector('.xh-panel:not([hidden]) .xh-hot-tab[data-tab="seen"][aria-pressed="true"]');
    assert.ok((await hrefs()).includes("/hot_fast/status/88001"));
  });

  await step("hot posts: switched off, the view closes, Alt+T does nothing and nothing is kept", async () => {
    await updateSettings({ hotPosts: false });
    await page.waitForSelector(".xh-panel", { state: "hidden" });
    await page.keyboard.press("Alt+KeyT");
    await page.waitForTimeout(300);
    assert.strictEqual(await page.isVisible(".xh-panel"), false);
    await showHotPosts([["88200", "off_fast", "While off", 20000, 1 * H, {}]], [["88200", "off_fast", 1 * H]]);
    await page.waitForTimeout(6000);
    const hot = await storedPart("hot");
    assert.strictEqual("88200" in hot, false);
    assert.ok(hot["88001"], "the list is kept while off");
    await removeHotPosts();
    await updateSettings({ hotPosts: true });
  });

  await step("hot posts: clearing empties the list and drops a post still waiting to be written", async () => {
    const clearHotLikeOptions = async () => {
      const cur = await storedPart("settings");
      await setStoredPart("hot", {});
      await setStoredPart("settings", { ...cur, hotClearedAt: Date.now() });
    };
    await page.waitForTimeout(5500);
    await showHotPosts([["88301", "first_fast", "Written now", 20000, 1 * H, {}]], [["88301", "first_fast", 1 * H]]);
    await storedPartUntil("hot", (v) => v["88301"]);
    await showHotPosts([["88302", "second_fast", "Waits for the gap", 20000, 1 * H, {}]], [["88302", "second_fast", 1 * H]]);
    await removeHotPosts(); // gone from the page, so only the waiting write could bring them back
    await clearHotLikeOptions();
    await page.waitForTimeout(6500);
    const hot = await storedPart("hot");
    for (const id of ["88001", "88007", "88301", "88302"]) assert.strictEqual(id in hot, false, id);
  });

  await step("nested composer text is recorded once", async () => {
    if (LAYOUT !== "modern") {
      const count = await page.evaluate(() => document.querySelectorAll('[data-testid^="tweetTextarea_"]').length);
      assert.strictEqual(count, 3, "fixture has 3 nested elements");
    }
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, "Testing nested composer recorded once");
    await page.click(sendBtn);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "3");
    const lastSent = (await storedSent()).at(-1);
    assert.strictEqual(lastSent.text, "Testing nested composer recorded once");
  });

  await step("a confirmed reply counts once, to X's named author", async () => {
    await focusPost(page, LAYOUT, "old");
    await page.keyboard.press("r");
    await page.fill(box, "Bob, this confirms author comes from X");
    await page.click(sendBtn);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "4");
    await page.waitForFunction(() => /2× · today/.test(document.querySelector("#old .xh-badge").textContent));
    const lastSent = (await storedSent()).at(-1);
    assert.strictEqual(lastSent.to, "bob");
    assert.strictEqual(lastSent.kind, "reply");
  });

  await step("a rejected send is not recorded or counted", async () => {
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, "This reply will be rejected [reject]");
    await page.click(sendBtn);
    await page.waitForTimeout(600);
    assert.strictEqual(await page.textContent(".xh-hud [data-k=replies] b"), "4");
    const sentTexts = (await storedSent()).map((x) => x.text);
    assert.ok(!sentTexts.includes("This reply will be rejected [reject]"));
  });

  await step("text from a rejected send does not warn", async () => {
    await waitBoxEmpty(box);
    await page.fill(box, "This reply will be rejected [reject]");
    await page.waitForTimeout(600);
    assert.strictEqual(await page.$(".xh-dup:not([hidden])"), null);
    await page.fill(box, "");
  });

  await step("the third identical short reply warns", async () => {
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, "谢谢");
    await page.click(sendBtn);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "5");

    // The same text within 1.5 s counts as one send (click + Ctrl+Enter); a person is never that fast.
    await page.waitForTimeout(1600);
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, "谢谢");
    await page.click(sendBtn);
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "6");

    await waitBoxEmpty(box);
    await page.fill(box, "谢谢");
    await page.waitForSelector(".xh-dup:not([hidden])", { timeout: 3000 });
    assert.match(await page.textContent(".xh-dup"), /sent.*2 times/i);
    await page.fill(box, "");
    await page.waitForSelector(".xh-dup[hidden]", { state: "attached", timeout: 2000 });
  });

  await step("with no post request, the send is recorded from the composer after 3 s", async () => {
    await page.evaluate(() => { window.__noCreateTweet = true; });
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, "Fallback recording when no post request is seen");
    await page.click(sendBtn);

    await page.waitForTimeout(1000);
    assert.strictEqual(await page.textContent(".xh-hud [data-k=replies] b"), "6");

    if (LAYOUT === "modern") {
      // Modern textarea composers never use the 3 s fallback: only X's CreateTweet confirms a send.
      await page.waitForTimeout(2500);
      assert.strictEqual(await page.textContent(".xh-hud [data-k=replies] b"), "6");
      assert.ok(!(await storedSent()).some((x) => x.text === "Fallback recording when no post request is seen"));
      // Send one confirmed reply so pendingSend closes and later steps count from 7, as in other layouts.
      await page.evaluate(() => { window.__noCreateTweet = false; });
      await page.click(`#fresh ${T("reply")}`);
      await page.fill(box, "One more reply, so the counts match the other layouts");
      await page.click(sendBtn);
      await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "7", null, { timeout: 5000 });
      return;
    }
    if (LAYOUT === "c") {
      // Without X's answer, only the reply button's mark tells whom the send replied to; with no mark it counts as a post.
      const lastSent = await (async () => {
        for (let i = 0; i < 50; i++) {
          const x = (await storedSent()).at(-1);
          if (x && x.text === "Fallback recording when no post request is seen") return x;
          await new Promise((r) => setTimeout(r, 100));
        }
        return null;
      })();
      assert.ok(lastSent, "the send is recorded from the composer");
      assert.strictEqual(lastSent.kind, "post");
      assert.strictEqual(await page.textContent(".xh-hud [data-k=replies] b"), "6");
      // Later steps count from 7 replies, as in the other layouts: X's answer to this one arrives after all.
      await page.evaluate(() => { window.__noCreateTweet = false; });
      await page.click(`#fresh ${T("reply")}`);
      await page.fill(box, "One more reply, so the counts match the other layouts");
      await page.click(sendBtn);
      await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "7", null, { timeout: 5000 });
      return;
    }
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=replies] b")?.textContent === "7", null, { timeout: 5000 });
    const lastSent = (await storedSent()).at(-1);
    assert.strictEqual(lastSent.text, "Fallback recording when no post request is seen");
    assert.strictEqual(lastSent.to, "alice");
    await page.evaluate(() => { window.__noCreateTweet = false; });
  });

  await step("a forged confirmation without a send is ignored", async () => {
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [],
            f: [],
            c: [{ ok: true, kind: "reply", text: "Forged reply text", to: "alice" }],
            at: Date.now(),
          }),
        })
      );
    });
    await page.waitForTimeout(500);
    assert.strictEqual(await page.textContent(".xh-hud [data-k=replies] b"), "7");
    const sentTexts = (await storedSent()).map((x) => x.text);
    assert.ok(!sentTexts.includes("Forged reply text"));
  });

  await step("Shift+F on someone you already follow just says so", async () => {
    await focusPost(page, LAYOUT, "fresh");
    await page.keyboard.press("Shift+F");
    await page.waitForFunction(() => /already follow @alice/.test(document.querySelector(".xh-toast")?.textContent));
  });

  await step("Shift+F focuses Follow in the hover card the user opened; Enter follows", async () => {
    await page.hover(`#old ${T("UserAvatar-Container-bob")}`); // a real pointer, like the user's
    await page.waitForSelector(".hc");
    await focusPost(page, LAYOUT, "old");
    await page.keyboard.press("Shift+F");
    await page.waitForSelector(".xh-follow-focus", { timeout: 4000 });
    if (LAYOUT === "modern") {
      assert.strictEqual(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Follow @bob");
    } else {
      assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.testid), "2-follow");
    }
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "light-follow.png") });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=follows] b")?.textContent === "1");
    await page.waitForFunction(() => /⇄ mutual/.test(document.querySelector("#old .xh-badge").textContent));
  });

  await step("Esc cancels the follow assistant without following", async () => {
    await page.hover(`#dan ${T("UserAvatar-Container-dan")}`);
    await page.waitForSelector(".hc button[aria-label='Follow @dan']");
    await focusPost(page, LAYOUT, "dan");
    await page.keyboard.press("Shift+F");
    await page.waitForSelector(".xh-follow-focus", { timeout: 4000 });
    await page.keyboard.press("Escape");
    await page.waitForSelector(".xh-follow-focus", { state: "detached", timeout: 2000 });
    assert.strictEqual(await page.textContent(".xh-hud [data-k=follows] b"), "1");
  });

  await step("following from a post's ⋯ menu counts too; other menu items don't", async () => {
    await page.click(`#carol ${T("caret")}`);
    await page.click("#mi-mute");
    await page.waitForTimeout(500);
    assert.strictEqual(await page.textContent(".xh-hud [data-k=follows] b"), "1");
    await page.click(`#carol ${T("caret")}`);
    await page.click("#mi-follow");
    await page.waitForFunction(() => /Followed @carol/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 3000 });
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=follows] b")?.textContent === "2", null, { timeout: 3000 });
  });

  await step("Shift+F while typing does nothing", async () => {
    await page.click(box);
    await page.keyboard.press("Shift+F");
    await page.waitForTimeout(600);
    assert.strictEqual(await page.$(".xh-follow-focus"), null);
    await page.fill(box, "");
  });

  await step("theme follows X's background", async () => {
    assert.strictEqual(await page.evaluate(() => document.documentElement.dataset.xhTheme), "light");
    await page.evaluate(() => document.body.classList.add("dark"));
    await page.waitForFunction(() => document.documentElement.dataset.xhTheme === "dark", null, { timeout: 7000 });
    if (process.env.SHOTS) {
      await page.hover(`#dan ${T("UserAvatar-Container-dan")}`);
      await page.waitForSelector(".hc button");
      await focusPost(page, LAYOUT, "dan");
      await page.keyboard.press("Shift+F");
      await page.waitForSelector(".xh-follow-focus", { timeout: 4000 });
      await page.fill(box, "This is a great idea, I use n8n for the same sort of automation!");
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(process.env.SHOTS, "dark.png") });
      await page.keyboard.press("Escape");
      await page.fill(box, "");
      await page.evaluate(() => document.body.classList.remove("dark"));
      await page.fill(box, "This is a great idea, I use n8n for the same sort of automation!");
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(process.env.SHOTS, "light.png") });
      await page.fill(box, "");
    }
  });

  await step("Alt+H hides the HUD", async () => {
    await page.keyboard.press("Alt+KeyH");
    await page.waitForSelector(".xh-hud[hidden]", { state: "attached", timeout: 3000 });
  });

  await step("extension never clicks anything by itself", async () => {
    // The fixture only changes through our own page.click/fill calls above; count clicks the page saw.
    const clicks = await page.evaluate(() => {
      let n = 0;
      document.addEventListener("click", (e) => e.isTrusted || n++, true);
      return new Promise((r) => setTimeout(() => r(n), 2000));
    });
    assert.strictEqual(clicks, 0);
  });
  await step("no hover card: Shift+F falls back to the author's profile, Enter follows there", async () => {
    await focusPost(page, LAYOUT, "eve");
    await page.keyboard.press("Shift+F");
    await page.waitForURL("https://x.com/eve", { timeout: 6000 });
    await page.waitForSelector(".xh-follow-focus", { timeout: 6000 });
    assert.strictEqual(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Follow @eve");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /Alt\+← back/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 3000 });
    await page.keyboard.press("Alt+KeyH"); // stats bar was hidden by an earlier step
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=follows] b")?.textContent === "3", null, { timeout: 3000 });
  });

  await step("an idle profile page doesn't keep rewriting our buttons", async () => {
    await page.waitForSelector("button.xh-top");
    const n = await page.evaluate(() => new Promise((res) => {
      let count = 0;
      const mo = new MutationObserver((ms) => (count += ms.length));
      mo.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { mo.disconnect(); res(count); }, 1500);
    }));
    assert.strictEqual(n, 0);
  });

  await step("extension never fakes mouse or pointer events", async () => {
    // Counted by the fixture since the first page load, so this covers every Shift+F above.
    assert.strictEqual(await page.evaluate(() => +(sessionStorage.syntheticPointer || 0)), 0);
  });

  const panelText = () => page.evaluate(() => document.querySelector(".xh-panel")?.textContent || "");

  await step("Alt+U on your Following page lists only who doesn't follow you back", async () => {
    await page.goto("https://x.com/me_test/following");
    await page.waitForSelector("#zed");
    // Any script on x.com can send this event; a forged handle must not become a "//evil.com" link.
    await page.evaluate(() => {
      const u = [{ handle: "/evil.com", following: true, followedBy: false }, { handle: "fake", id: '1"]', following: true }];
      window.dispatchEvent(new CustomEvent("xh-relations", { detail: JSON.stringify({ u, v: [], at: Date.now() }) }));
    });
    await page.waitForTimeout(1500); // relationships are written in a 1 s batch
    await page.keyboard.press("Alt+KeyU");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });
    await page.waitForFunction(() => /Following page last read/.test(document.querySelector(".xh-panel").textContent), null, { timeout: 3000 });
    const text = await panelText();
    assert.match(text, /@zed/);
    assert.match(text, /Ann Lee@ann/);
    assert.match(text, /@quoted_dave/); // seen earlier on the home timeline
    assert.doesNotMatch(text, /@mia/); // mutual
    assert.doesNotMatch(text, /@alice/); // mutual
    assert.doesNotMatch(text, /@me_test/); // yourself
    assert.doesNotMatch(text, /evil/);
    assert.strictEqual(await page.$('.xh-panel a[href^="//"]'), null);
    assert.match(text, /@fake/); // well-formed handle kept, its broken id dropped
    assert.strictEqual(await page.getAttribute('.xh-panel a[href="/ann"]', "href"), "/ann");
    assert.strictEqual(await page.$(".xh-panel [data-testid$='-unfollow'], .xh-panel button:not(.xh-panel-close)"), null);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "panel.png") });
  });

  await step("panel displays follower and following counts, honors locale, and updates live", async () => {
    // Panel is open on the Following page where ann has both counts, zed has followers only, cal has neither
    // 1. English rendering (default locale is en)
    const annMetaEn = await page.$eval('.xh-panel a[href="/ann"] .xh-panel-meta', (el) => el.textContent);
    assert.match(annMetaEn, /12K followers · 310 following/);

    const zedMetaEn = await page.$eval('.xh-panel a[href="/zed"] .xh-panel-meta', (el) => el.textContent);
    assert.match(zedMetaEn, /5\.2K followers/);
    assert.doesNotMatch(zedMetaEn, /following/);

    const calMetaEn = await page.$eval('.xh-panel a[href="/cal"] .xh-panel-meta', (el) => el.textContent);
    assert.doesNotMatch(calMetaEn, /followers|following/);

    // 2. Chinese locale rendering
    await updateSettings({ lang: "zh" });
    await page.waitForFunction(
      () => /粉丝 1\.2万 · 关注 310/.test(document.querySelector('.xh-panel a[href="/ann"] .xh-panel-meta')?.textContent || ""),
      null,
      { timeout: 4000 }
    );
    const annMetaZh = await page.$eval('.xh-panel a[href="/ann"] .xh-panel-meta', (el) => el.textContent);
    assert.match(annMetaZh, /粉丝 1\.2万 · 关注 310/);

    // Back to English, the language the rest of the suite expects.
    await updateSettings({ lang: "en" });
    await page.waitForFunction(
      () => /12K followers · 310 following/.test(document.querySelector('.xh-panel a[href="/ann"] .xh-panel-meta')?.textContent || ""),
      null,
      { timeout: 4000 }
    );

    // 3. Live update: dispatch xh-relations with counts for cal while panel is open
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "cal", following: true, followedBy: false, followers: 800, followingCount: 50 }],
            v: [],
            at: Date.now(),
          }),
        })
      );
    });
    // Wait for debounce and storage onChange to re-render the row
    await page.waitForFunction(
      () => /800 followers · 50 following/.test(document.querySelector('.xh-panel a[href="/cal"] .xh-panel-meta')?.textContent || ""),
      null,
      { timeout: 4000 }
    );
    const calMetaUpdated = await page.$eval('.xh-panel a[href="/cal"] .xh-panel-meta', (el) => el.textContent);
    assert.match(calMetaUpdated, /800 followers · 50 following/);
  });

  await step("panel search narrows by name or handle", async () => {
    await page.fill(".xh-panel-search", "lee");
    await page.waitForFunction(() => !/@zed/.test(document.querySelector(".xh-panel-list").textContent));
    assert.match(await panelText(), /@ann/);
    await page.fill(".xh-panel-search", "");
  });

  await step("Esc closes the panel", async () => {
    await page.keyboard.press("Escape");
    await page.waitForSelector(".xh-panel[hidden]", { state: "attached", timeout: 2000 });
  });

  await step("unfollowing by hand on X is counted and drops off the list", async () => {
    await page.click(LAYOUT === "modern" ? '#zed button[aria-label="Following @zed"]' : "#zed [data-testid='20-unfollow']");
    await page.click("[data-testid=confirmationSheetConfirm]");
    await page.waitForFunction(() => /Unfollowed @zed/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 3000 });
    await page.keyboard.press("Alt+KeyU");
    await page.waitForFunction(() => /Unfollows today: 1\/20/.test(document.querySelector(".xh-panel").textContent), null, { timeout: 3000 });
    assert.doesNotMatch(await page.textContent(".xh-panel-list"), /@zed/);
  });

  await step("a mutual who stops following back shows on top of the panel until dismissed", async () => {
    const send = (u) => page.evaluate((u) => {
      window.dispatchEvent(new CustomEvent("xh-relations", { detail: JSON.stringify({ u, v: [], at: Date.now() }) }));
    }, u);
    await send([{ handle: "lost_lia", name: "Lia", following: true, followedBy: true }]);
    await page.waitForTimeout(1500); // relationships are written in a 1 s batch
    await send([
      { handle: "lost_lia", name: "Lia", following: true, followedBy: false },
      { handle: "never_kim", following: true, followedBy: false }, // never mutual: no alert
    ]);
    await page.waitForTimeout(1500);
    if (await page.$(".xh-panel[hidden]")) await page.keyboard.press("Alt+KeyU");
    await page.waitForSelector('.xh-panel-recent a[href="/lost_lia"]', { timeout: 3000 });
    assert.match(await page.textContent(".xh-panel-list"), /Recently unfollowed you \(1\)/);
    assert.match(await page.textContent('.xh-panel-recent a[href="/lost_lia"]'), /unfollow noticed just now · still mutual just now/);
    assert.strictEqual(await page.$('.xh-panel-recent a[href="/never_kim"]'), null);
    assert.ok(await page.$('.xh-panel-list li:not(.xh-panel-recent) a[href="/never_kim"]'));
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "panel-recent.png") });

    await page.click(".xh-panel-recent .xh-panel-dismiss");
    await page.waitForSelector(".xh-panel-recent", { state: "detached", timeout: 3000 });
    assert.ok(await page.$('.xh-panel-list li:not(.xh-panel-recent) a[href="/lost_lia"]'));
    assert.doesNotMatch(await page.textContent(".xh-panel-list"), /Recently unfollowed you/);
    const lia = (await storedPart("rel")).lost_lia;
    assert.strictEqual(typeof lia.ackAt, "number");
    assert.strictEqual(typeof lia.lostAt, "number");
    assert.strictEqual(typeof lia.mAt, "number");
    await page.keyboard.press("Escape");
  });

  await step("long display names stay on one line with ellipsis and keep panel width", async () => {
    if (await page.$(".xh-panel[hidden]")) await page.keyboard.press("Alt+KeyU");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });
    const widthBefore = await page.evaluate(() => Math.round(document.querySelector(".xh-panel").getBoundingClientRect().width));

    const longName = "Alice With A Very Long Display Name For Testing UI"; // 50 chars
    assert.strictEqual(longName.length, 50);
    await page.evaluate((name) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "long_user", name, following: true, followedBy: false }],
            v: [],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, longName);
    await page.waitForTimeout(1500); // 1s batch delay
    await page.waitForSelector('.xh-panel a[href="/long_user"]', { timeout: 3000 });

    const widthAfter = await page.evaluate(() => Math.round(document.querySelector(".xh-panel").getBoundingClientRect().width));
    assert.strictEqual(widthAfter, widthBefore, "panel width must not change with long display names");

    const rowMetrics = await page.evaluate(() => {
      const row = document.querySelector('.xh-panel a[href="/long_user"]');
      const user = row.querySelector(".xh-panel-user");
      const name = row.querySelector(".xh-panel-name");
      const rUser = user.getBoundingClientRect();
      return {
        userHeight: rUser.height,
        nameScrollWidth: name.scrollWidth,
        nameClientWidth: name.clientWidth,
      };
    });
    assert.ok(rowMetrics.userHeight <= 26, `name line wrapped: height is ${rowMetrics.userHeight}`);
    assert.ok(rowMetrics.nameScrollWidth > rowMetrics.nameClientWidth, "long display name must overflow and be truncated");
    await page.keyboard.press("Escape");
  });

  await step("a confirmed reply marks the post as replied", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector("#old .xh-badge");
    // #old was replied to in an earlier step and confirmed by X
    await page.waitForFunction(() => /✓ replied/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#old .xh-chip.xh-replied"));

    // Check storage holds the replied id
    const replied = await storedPart("replied");
    assert.ok(replied && typeof replied[PID("222")] === "number");

    // Survives reload
    await page.reload();
    await page.waitForSelector("#old .xh-badge");
    await page.waitForFunction(() => /✓ replied/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#old .xh-chip.xh-replied"));
  });

  await step("a reply from another device (in a response) marks the post", async () => {
    assert.strictEqual(await page.$("#carol .xh-chip.xh-replied"), null);
    await page.evaluate((inReplyTo) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [{ id: "8888", author: "me_test", inReplyTo }],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, PID("444"));
    await page.waitForFunction(() => /✓ replied/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#carol .xh-chip.xh-replied"));

    // Wait for the 2 s batch write and verify it was persisted
    await page.waitForTimeout(2200);
    const replied = await storedPart("replied");
    assert.ok(replied && typeof replied[PID("444")] === "number");
  });

  await step("post replies and author size badge chip shows all data, no own count, and switches off", async () => {
    // 1. Scenario: Own follower count unknown (relMeta.me has no followers yet)
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [{ id, replies: 23, author: "dan", authorFollowers: 46000 }],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, PID("555"));
    await page.waitForFunction(() => /💬 23(?! ·)/.test(document.querySelector("#dan .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#dan .xh-chip.xh-replies"));

    // 2. Scenario: All data known (own follower count 3800 arrives for me_test)
    // 46000 / 3800 = 12.105... -> 12x
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "me_test", followers: 3800 }],
            v: [{ id, replies: 23, author: "dan", authorFollowers: 46000 }],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, PID("555"));
    await page.waitForFunction(() => /💬 23 · 12×/.test(document.querySelector("#dan .xh-badge")?.textContent), null, { timeout: 5000 });

    // Wait for relMeta.me batch write (2 s) and verify persisted
    await page.waitForTimeout(2200);
    const relMeta = await storedPart("relMeta");
    assert.strictEqual(relMeta?.me?.followers, 3800);
    assert.strictEqual(relMeta?.me?.handle, "me_test");

    // 3. Scenario: No data for the post (#eve has no reply_count)
    assert.strictEqual(await page.$("#eve .xh-chip.xh-replies"), null);

    // 4. Scenario: Switched off (showReplies false hides reply chips, showReplied false hides replied chips)
    await updateSettings({ showReplies: false });
    await page.waitForFunction(() => !document.querySelector(".xh-chip.xh-replies"), null, { timeout: 3000 });

    await updateSettings({ showReplies: true, showReplied: false });
    await page.waitForFunction(() => !document.querySelector(".xh-chip.xh-replied") && !!document.querySelector(".xh-chip.xh-replies"), null, { timeout: 3000 });
    assert.ok(await page.$("#dan .xh-chip.xh-replies"));

    // Restore settings
    await updateSettings({ showReplied: true });
    await page.waitForFunction(() => !!document.querySelector("#old .xh-chip.xh-replied"), null, { timeout: 3000 });
  });
  await step("your own posts show no relationship or interaction chips; liking them only counts for the day", async () => {
    await page.evaluate((id) => {
      window.dispatchEvent(new CustomEvent("xh-relations", { detail: JSON.stringify({
        u: [{ handle: "me_test", following: false, followedBy: false }],
        v: [{ id, replies: 14, author: "me_test", authorFollowers: 4600 }],
        f: [], at: Date.now(),
      }) }));
    }, PID("777"));
    await page.waitForFunction(() => /💬 14/.test(document.querySelector("#mine .xh-badge")?.textContent), null, { timeout: 5000 });
    const before = Number(await page.textContent(".xh-hud [data-k=likes] b"));
    await page.click(`#mine ${T("like")}`);
    await page.waitForFunction((n) => document.querySelector(".xh-hud [data-k=likes] b")?.textContent === String(n), before + 1);
    await page.waitForTimeout(400);
    const badge = await page.textContent("#mine .xh-badge");
    assert.doesNotMatch(badge, /not following|you:|\d+×/, "no relationship or interaction chip on your own post");
    assert.doesNotMatch(badge, /4\.6K/, "no follower count of your own account");
  });

  await step("a notifications response counts likes and replies from others", async () => {
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [],
            f: [],
            n: [
              { kind: "like", from: { handle: "liker_bob", id: "102" }, key: "L:102:501", at: Date.now() },
              { kind: "like", from: { handle: "liker_carol", id: "103" }, key: "L:103:502", at: Date.now() },
              { kind: "like", from: { handle: "liker_carol", id: "103" }, key: "L:103:503", at: Date.now() },
              { kind: "reply", from: { handle: "replier_frank", id: "106" }, key: "P:601", at: Date.now() },
              { kind: "like", from: { handle: "me_test", id: "9999" }, key: "L:9999:501", at: Date.now() },
            ],
            at: Date.now(),
          }),
        })
      );
    });

    await page.waitForTimeout(2200);

    const inSeen = await storedPart("inSeen");
    assert.ok(inSeen && typeof inSeen["L:102:501"] === "number");
    assert.ok(inSeen && typeof inSeen["L:103:502"] === "number");
    assert.ok(inSeen && typeof inSeen["L:103:503"] === "number");
    assert.ok(inSeen && typeof inSeen["P:601"] === "number");
    assert.strictEqual(inSeen["L:9999:501"], undefined, "self-like not recorded");

    const people = await storedPart("people");
    assert.strictEqual(people?.liker_bob?.in?.likes, 1);
    assert.strictEqual(people?.liker_carol?.in?.likes, 2);
    assert.strictEqual(people?.replier_frank?.in?.replies, 1);
    assert.strictEqual(people?.me_test?.in, undefined, "user has no in count");
  });

  await step("loading the same notifications twice does not change counts", async () => {
    const beforePeople = await storedPart("people");
    const bobLikesBefore = beforePeople?.liker_bob?.in?.likes;
    const carolLikesBefore = beforePeople?.liker_carol?.in?.likes;
    const frankRepliesBefore = beforePeople?.replier_frank?.in?.replies;

    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [],
            f: [],
            n: [
              { kind: "like", from: { handle: "liker_bob", id: "102" }, key: "L:102:501", at: Date.now() },
              { kind: "like", from: { handle: "liker_carol", id: "103" }, key: "L:103:502", at: Date.now() },
              { kind: "like", from: { handle: "liker_carol", id: "103" }, key: "L:103:503", at: Date.now() },
              { kind: "reply", from: { handle: "replier_frank", id: "106" }, key: "P:601", at: Date.now() },
            ],
            at: Date.now(),
          }),
        })
      );
    });

    await page.waitForTimeout(2200);

    const afterPeople = await storedPart("people");
    assert.strictEqual(afterPeople?.liker_bob?.in?.likes, bobLikesBefore);
    assert.strictEqual(afterPeople?.liker_carol?.in?.likes, carolLikesBefore);
    assert.strictEqual(afterPeople?.replier_frank?.in?.replies, frankRepliesBefore);
  });

  await step("two-direction interaction chip shows both sides, author-only, and honors showInbound", async () => {
    // Bob has 2 replies so far; click like on #old to bring user interactions to 3
    await page.click(`#old ${T("like")}`);

    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [],
            f: [],
            n: [
              { kind: "like", from: { handle: "carol", id: "3" }, key: "L:3:901", at: Date.now() },
              { kind: "like", from: { handle: "carol", id: "3" }, key: "L:3:902", at: Date.now() },
              { kind: "like", from: { handle: "bob", id: "2" }, key: "L:2:910", at: Date.now() },
              { kind: "like", from: { handle: "bob", id: "2" }, key: "L:2:911", at: Date.now() },
              { kind: "like", from: { handle: "bob", id: "2" }, key: "L:2:912", at: Date.now() },
              { kind: "reply", from: { handle: "bob", id: "2" }, key: "P:913", at: Date.now() },
              { kind: "reply", from: { handle: "bob", id: "2" }, key: "P:914", at: Date.now() },
            ],
            at: Date.now(),
          }),
        })
      );
    });

    // Scenario 2: Only author interacted (Carol: 0 user interactions, 2 from Carol)
    await page.waitForFunction(() => /you 0 · them 2 · today/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#carol .xh-chip.xh-seen"));

    // Scenario 1: Both directions (Bob: 3 user interactions, 5 from Bob)
    await page.waitForFunction(() => /you 3 · them 5 · today/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });
    assert.ok(await page.$("#old .xh-chip.xh-seen"));

    // Scenario 3: Reverse view off
    await updateSettings({ showInbound: false });
    await page.waitForFunction(() => /3× · today/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });
    await page.waitForFunction(() => !/them|you \d/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });

    // Restore showInbound setting
    await updateSettings({ showInbound: true });
    await page.waitForFunction(() => /you 0 · them 2 · today/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });
    await page.waitForFunction(() => /you 3 · them 5 · today/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 5000 });

    await page.waitForTimeout(2200);
    const people = await storedPart("people");
    assert.strictEqual(people?.carol?.in?.likes, 2);
    assert.strictEqual(people?.bob?.in?.likes, 3);
    assert.strictEqual(people?.bob?.in?.replies, 2);
  });

  await step("age chip switch hides the age chip and empty badges are removed", async () => {
    // 1. Initial state: #fresh and #dan have badges and age chips
    await page.waitForSelector("#fresh .xh-badge");
    assert.ok(await page.$("#fresh .xh-chip.xh-hot, #fresh .xh-chip.xh-age"));

    // 2. Scenario: Age chip off - hides age chip, posts with other chips keep badge
    await updateSettings({ showAge: false });
    await page.waitForFunction(() => !document.querySelector(".xh-chip.xh-age, .xh-chip.xh-hot, .xh-chip.xh-warm, .xh-chip.xh-stale"), null, { timeout: 3000 });
    assert.ok(await page.$("#fresh .xh-badge"));
    assert.match(await page.textContent("#fresh .xh-badge"), /⇄ mutual/);
    assert.doesNotMatch(await page.textContent("#fresh .xh-badge"), /15K\/h/);

    // 3. Scenario: Nothing left to show - empty badges are removed
    await updateSettings({ showAge: false, showReplies: false, keyAccounts: false });
    await page.waitForFunction(() => document.querySelector("#dan .xh-badge") === null, null, { timeout: 3000 });
    assert.strictEqual(await page.$("#dan .xh-badge"), null);

    // With all chips off, all badges are removed
    await updateSettings({ showAge: false, showRel: false, showReplies: false, showSeen: false, showReplied: false, keyAccounts: false });
    await page.waitForFunction(() => document.querySelectorAll(".xh-badge").length === 0, null, { timeout: 3000 });
    assert.strictEqual(await page.$(".xh-badge"), null);

    // 4. Restore settings to defaults
    await updateSettings({ showAge: true, showRel: true, showReplies: true, showSeen: true, showReplied: true, keyAccounts: true });
    await page.waitForFunction(() => !!document.querySelector("#fresh .xh-badge") && !!document.querySelector("#dan .xh-badge"), null, { timeout: 3000 });
    assert.match(await page.textContent("#fresh .xh-badge"), /15K\/h/);
  });

  await step("interaction chip switch hides both forms", async () => {
    // 1. Initial state: #old shows two-direction interaction chip ("you 3 · them 5 · today")
    await page.waitForFunction(() => /you 3 · them 5 · today/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 3000 });
    assert.ok(await page.$("#old .xh-chip.xh-seen"));

    // 2. Scenario: showSeen off hides the two-direction form (even with showInbound true)
    await updateSettings({ showSeen: false });
    await page.waitForFunction(() => !document.querySelector(".xh-chip.xh-seen"), null, { timeout: 3000 });
    assert.strictEqual(await page.$("#old .xh-chip.xh-seen"), null);
    assert.strictEqual(await page.$("#carol .xh-chip.xh-seen"), null);

    // 3. Scenario: showSeen off also hides the single-direction form (when showInbound false)
    await updateSettings({ showSeen: false, showInbound: false });
    await page.waitForTimeout(400);
    assert.strictEqual(await page.$(".xh-chip.xh-seen"), null);

    // 4. Turning showSeen on restores single-direction form when showInbound is false
    await updateSettings({ showSeen: true, showInbound: false });
    await page.waitForFunction(() => /3× · today/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 3000 });
    assert.ok(await page.$("#old .xh-chip.xh-seen"));

    // 5. Turning showInbound on restores two-direction form
    await updateSettings({ showSeen: true, showInbound: true });
    await page.waitForFunction(() => /you 3 · them 5 · today/.test(document.querySelector("#old .xh-badge")?.textContent), null, { timeout: 3000 });
    assert.ok(await page.$("#old .xh-chip.xh-seen"));

    // 6. Restore settings to defaults
    await updateSettings({ showSeen: true, showInbound: true });
  });

  await step("interaction tint colours posts by two-way interaction and updates live", async () => {
    const now = Date.now();
    const dayMs = 86400000;

    // Seed: one two-way author (alice: shared 20, last = now),
    // one one-sided author (bob: outbound 20, inbound 0, last = now),
    // one old author (carol: shared 1, last = 120 days ago)
    await setStoredPart("people", {
      alice: {
        likes: 12,
        replies: 8,
        last: now,
        in: { likes: 10, replies: 10, quotes: 0, mentions: 0, last: now },
      },
      bob: {
        likes: 20,
        replies: 0,
        last: now,
        in: { likes: 0, replies: 0, quotes: 0, mentions: 0, last: now },
      },
      carol: {
        likes: 1,
        replies: 0,
        last: now - 120 * dayMs,
        in: { likes: 1, replies: 0, quotes: 0, mentions: 0, last: now - 120 * dayMs },
      },
    });

    // Check: the two-way author's post (#fresh, alice) has tint step 8
    await page.waitForSelector('#fresh[data-xh-tint="8"]', { timeout: 5000 });
    assert.ok(await page.$('#fresh[data-xh-tint="8"]'));

    // The other two (#old: bob, #carol: carol) have no tint
    assert.strictEqual(await page.$("#old[data-xh-tint]"), null);
    assert.strictEqual(await page.$("#carol[data-xh-tint]"), null);

    // The user's own post (#mine, me_test) has none
    assert.strictEqual(await page.$("#mine[data-xh-tint]"), null);

    // A tinted post that is also a key account keeps its box-shadow edge and has a background-image that is not "none"
    await setStoredPart("keys", { alice: { h: "alice", t: now } });
    await page.waitForSelector("#fresh[data-xh-key]", { timeout: 5000 });

    const keyStyles = await page.evaluate(() => {
      const el = document.querySelector("#fresh");
      const cs = getComputedStyle(el);
      return {
        hasTint: el.hasAttribute("data-xh-tint"),
        hasKey: el.hasAttribute("data-xh-key"),
        boxShadow: cs.boxShadow,
        backgroundImage: cs.backgroundImage,
      };
    });
    assert.ok(keyStyles.hasTint, "keeps the tint");
    assert.ok(keyStyles.hasKey, "is a key account");
    assert.ok(keyStyles.boxShadow && keyStyles.boxShadow !== "none" && keyStyles.boxShadow.includes("inset"), "keeps box-shadow edge");
    assert.ok(keyStyles.backgroundImage && keyStyles.backgroundImage !== "none", "background-image is not none");

    // X rewrites the article's class on hover (React); the tint must survive without a new annotate
    const afterClassReset = await page.evaluate(() => {
      const el = document.querySelector("#fresh");
      el.className = "x-hover-class";
      const cs = getComputedStyle(el);
      return { tint: el.getAttribute("data-xh-tint"), bg: cs.backgroundImage, edge: cs.boxShadow };
    });
    assert.strictEqual(afterClassReset.tint, "8", "tint survives a class rewrite");
    assert.notStrictEqual(afterClassReset.bg, "none", "background still drawn after a class rewrite");
    assert.ok(afterClassReset.edge.includes("inset"), "key-account edge still drawn after a class rewrite");

    // Change the two-way author's counts via setStoredPart and wait for the class to change without reload (shared 3 -> step 4)
    await setStoredPart("people", {
      alice: {
        likes: 2,
        replies: 1,
        last: now,
        in: { likes: 1, replies: 2, quotes: 0, mentions: 0, last: now },
      },
      bob: {
        likes: 20,
        replies: 0,
        last: now,
        in: { likes: 0, replies: 0, quotes: 0, mentions: 0, last: now },
      },
      carol: {
        likes: 1,
        replies: 0,
        last: now - 120 * dayMs,
        in: { likes: 1, replies: 0, quotes: 0, mentions: 0, last: now - 120 * dayMs },
      },
    });
    await page.waitForFunction(
      () => {
        const el = document.querySelector("#fresh");
        return el && el.getAttribute("data-xh-tint") === "4";
      },
      null,
      { timeout: 5000 }
    );
    assert.ok(await page.$('#fresh[data-xh-tint="4"]'));

    // updateSettings({ showTint: false }) and wait for no article to have a tint
    await updateSettings({ showTint: false });
    await page.waitForFunction(() => !document.querySelector("[data-xh-tint]"), null, { timeout: 5000 });
    assert.strictEqual(await page.$("[data-xh-tint]"), null);

    // Restore showTint true and restore people/keys to clean defaults
    await updateSettings({ showTint: true });
    await setStoredPart("keys", {});
    await setStoredPart("people", {});
    await page.waitForFunction(() => !document.querySelector("[data-xh-tint]"), null, { timeout: 5000 });
  });

  await step("duplicate warning switch turns the warning off", async () => {
    const dupText = "Identical reply for duplicate warning switch test";

    // 1. Turn dupWarn off
    await updateSettings({ dupWarn: false });

    // 2. Open reply composer and send the first copy
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, dupText);
    const repliesBefore = Number(await page.textContent(".xh-hud [data-k=replies] b"));
    await page.click(sendBtn);
    await page.waitForFunction((n) => Number(document.querySelector(".xh-hud [data-k=replies] b")?.textContent) === n, repliesBefore + 1, { timeout: 5000 });

    // 3. Pause 1.6 s between identical sends (guard against < 1.5 s de-dupe)
    await page.waitForTimeout(1600);

    // 4. Open reply again and type the identical text
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, dupText);
    await page.waitForTimeout(600); // debounce timer is 400ms

    // 5. Warning does NOT appear because dupWarn is off
    assert.strictEqual(await page.$(".xh-dup:not([hidden])"), null);

    // 6. Send the duplicate anyway
    await page.click(sendBtn);
    await page.waitForFunction((n) => Number(document.querySelector(".xh-hud [data-k=replies] b")?.textContent) === n, repliesBefore + 2, { timeout: 5000 });

    // 7. Verify both sends are recorded in storage even with dupWarn off
    const sent = await storedSent();
    const count = sent.filter((x) => x.text === dupText).length;
    assert.strictEqual(count, 2, "both sends are recorded in storage");

    // 8. Pause 1.6 s before typing the next duplicate
    await page.waitForTimeout(1600);

    // 9. Turn dupWarn back on and verify the warning now appears for identical text
    await updateSettings({ dupWarn: true });
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, dupText);
    await page.waitForSelector(".xh-dup:not([hidden])", { timeout: 3000 });
    assert.match(await page.textContent(".xh-dup"), /similar to what you sent|sent/i);

    // 10. Clean up composer and restore settings
    await page.fill(box, "");
    await page.waitForSelector(".xh-dup[hidden]", { state: "attached", timeout: 2000 });
    await page.click("#composer-close");
    await page.waitForFunction(() => location.pathname === "/home");
    await updateSettings({ dupWarn: true });
  });

  await step("follow times are stored and bounded", async () => {
    await clearPace();

    // 1. Confirmed follow stores timestamp in follows
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "bounded_f", user_id: "601" }),
      });
    });
    await page.waitForFunction(() => /Followed @bounded_f/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 5000 });

    // 2. Confirmed unfollow stores timestamp in unfollows
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/destroy.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "bounded_f", user_id: "601" }),
      });
    });
    await page.waitForFunction(() => /Unfollowed @bounded_f/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 5000 });

    const pace1 = await storedPart("pace");
    assert.strictEqual(pace1?.follows?.length, 1);
    assert.strictEqual(pace1?.unfollows?.length, 1);
    assert.ok(typeof pace1.follows[0] === "number");
    assert.ok(typeof pace1.unfollows[0] === "number");

    // 3. Stored times are bounded at 100 entries max. 105 recent times pass the pace, so turn
    // reminders off to get the ordinary toast; this step checks storage, not the reminder.
    await updateSettings({ followWarn: false });
    const now = Date.now();
    const overflowTimes = [];
    for (let i = 1; i <= 105; i++) overflowTimes.push(now - 1000 + i);
    await setStoredPart("pace", { follows: overflowTimes, unfollows: [] });

    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "bounded_over", user_id: "602" }),
      });
    });
    await page.waitForFunction(() => /Followed @bounded_over/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 5000 });

    const pace2 = await storedPart("pace");
    assert.strictEqual(pace2?.follows?.length, 100);

    // Restore defaults and clear pace
    await clearPace();
    await updateSettings({ followLimit: 20, unfollowLimit: 20, followPace: 10, unfollowPace: 10, paceMinutes: 60, followWarn: true });
  });

  await step("11th follow within the window shows the pace toast", async () => {
    await clearPace();
    // Daily followLimit high (50) so only pace triggers
    await updateSettings({ followLimit: 50, followPace: 10, paceMinutes: 60, followWarn: true });

    const followsBefore = Number(await page.textContent(".xh-hud [data-k=follows] b"));

    // Follow 10 accounts
    for (let i = 1; i <= 10; i++) {
      await page.evaluate((i) => {
        fetch("/i/api/1.1/friendships/create.json", {
          method: "POST",
          body: new URLSearchParams({ screen_name: `puser_${i}`, user_id: String(200 + i) }),
        });
      }, i);
    }
    await page.waitForFunction(
      (target) => Number(document.querySelector(".xh-hud [data-k=follows] b")?.textContent) === target,
      followsBefore + 10,
      { timeout: 5000 }
    );

    // 11th follow within 60 minutes triggers pace toast
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "puser_11", user_id: "211" }),
      });
    });
    await page.waitForFunction(
      () => /Over 10 follows in an hour/i.test(document.querySelector(".xh-toast")?.textContent),
      null,
      { timeout: 5000 }
    );
    assert.match(await page.textContent(".xh-toast"), /Over 10 follows in an hour\. Following fast can get the account limited\./);

    // Restore defaults and clear pace
    await clearPace();
    await updateSettings({ followLimit: 20, unfollowLimit: 20, followPace: 10, unfollowPace: 10, paceMinutes: 60, followWarn: true });
  });

  await step("daily limit toast wins over pace", async () => {
    await clearPace();
    const followsBefore = Number(await page.textContent(".xh-hud [data-k=follows] b"));

    // Set daily followLimit to followsBefore + 2, and followPace to 2
    await updateSettings({ followLimit: followsBefore + 2, followPace: 2, paceMinutes: 60, followWarn: true });

    // Follow 1
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "win_1", user_id: "301" }),
      });
    });
    await page.waitForFunction((n) => Number(document.querySelector(".xh-hud [data-k=follows] b")?.textContent) === n, followsBefore + 1, { timeout: 5000 });

    // Follow 2
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "win_2", user_id: "302" }),
      });
    });
    await page.waitForFunction((n) => Number(document.querySelector(".xh-hud [data-k=follows] b")?.textContent) === n, followsBefore + 2, { timeout: 5000 });

    // Follow 3 passes BOTH daily limit (followsBefore + 3 > followsBefore + 2) and pace (3 > 2)
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "win_3", user_id: "303" }),
      });
    });
    await page.waitForFunction((n) => Number(document.querySelector(".xh-hud [data-k=follows] b")?.textContent) === n, followsBefore + 3, { timeout: 5000 });

    // Toast priority: daily limit wins over pace
    await page.waitForFunction(() => /Over \d+ follows today/i.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 3000 });
    assert.match(await page.textContent(".xh-toast"), /Over \d+ follows today\. Following fast can get the account limited\./);
    assert.doesNotMatch(await page.textContent(".xh-toast"), /hour|minutes/i);

    // Restore defaults and clear pace
    await clearPace();
    await updateSettings({ followLimit: 20, unfollowLimit: 20, followPace: 10, unfollowPace: 10, paceMinutes: 60, followWarn: true });
  });

  await step("reminders off shows only the ordinary toast", async () => {
    await clearPace();
    // followWarn false: both daily limit and pace exceeded but reminders disabled
    await updateSettings({ followWarn: false, followLimit: 0, followPace: 0 });

    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "nowarn_user", user_id: "401" }),
      });
    });
    await page.waitForFunction(() => /Followed @nowarn_user/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 5000 });
    assert.doesNotMatch(await page.textContent(".xh-toast"), /today|hour|minutes|limited/i);

    // Restore defaults and clear pace
    await clearPace();
    await updateSettings({ followLimit: 20, unfollowLimit: 20, followPace: 10, unfollowPace: 10, paceMinutes: 60, followWarn: true });
  });

  await step("HUD follow count is warn when followWarn is on and the daily limit or the pace is passed", async () => {
    await clearPace();
    // Daily followLimit high so only pace determines warn
    await updateSettings({ followLimit: 99999, followPace: 1, paceMinutes: 60, followWarn: true });

    assert.notStrictEqual(await page.getAttribute(".xh-hud [data-k=follows]", "data-state"), "warn");

    // Follow 1: pace is 1 (<= 1), not warn
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "hud_u1", user_id: "501" }),
      });
    });
    await page.waitForFunction(() => /Followed @hud_u1/.test(document.querySelector(".xh-toast")?.textContent), null, { timeout: 5000 });
    assert.notStrictEqual(await page.getAttribute(".xh-hud [data-k=follows]", "data-state"), "warn");

    // Follow 2: pace is 2 (> 1), HUD turns orange (state="warn")
    await page.evaluate(() => {
      fetch("/i/api/1.1/friendships/create.json", {
        method: "POST",
        body: new URLSearchParams({ screen_name: "hud_u2", user_id: "502" }),
      });
    });
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=follows]")?.dataset.state === "warn", null, { timeout: 5000 });
    assert.strictEqual(await page.getAttribute(".xh-hud [data-k=follows]", "data-state"), "warn");

    // With followWarn off, orange state disappears
    await updateSettings({ followWarn: false });
    await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=follows]")?.dataset.state !== "warn", null, { timeout: 5000 });
    assert.strictEqual(await page.getAttribute(".xh-hud [data-k=follows]", "data-state"), null);

    // Restore defaults and clear pace
    await clearPace();
    await updateSettings({ followLimit: 20, unfollowLimit: 20, followPace: 10, unfollowPace: 10, paceMinutes: 60, followWarn: true });
  });

  await step("star adds and removes a key account on all of its posts", async () => {
    await setStoredPart("keys", {});
    await page.waitForSelector("#fresh .xh-star");
    await page.waitForSelector("#fresh2 .xh-star");

    // Both posts initially have unpressed star, no key chip, no target highlight
    assert.strictEqual(await page.getAttribute("#fresh .xh-star", "aria-pressed"), "false");
    assert.strictEqual(await page.getAttribute("#fresh2 .xh-star", "aria-pressed"), "false");
    assert.strictEqual(await page.$("#fresh .xh-chip.xh-key"), null);
    assert.strictEqual(await page.$("#fresh2 .xh-chip.xh-key"), null);
    assert.strictEqual(await page.$("#fresh[data-xh-key]"), null);
    assert.strictEqual(await page.$("#fresh2[data-xh-key]"), null);

    // Click star on fresh (alice)
    await page.click("#fresh .xh-star");
    await page.waitForSelector('#fresh .xh-star[aria-pressed="true"]', { timeout: 3000 });
    await page.waitForSelector('#fresh2 .xh-star[aria-pressed="true"]', { timeout: 3000 });

    // Both posts now show the highlight; the filled star is the only key marker
    assert.strictEqual(await page.$("#fresh .xh-chip.xh-key"), null);
    assert.strictEqual(await page.$("#fresh2 .xh-chip.xh-key"), null);
    assert.ok(await page.$("#fresh[data-xh-key]"));
    assert.ok(await page.$("#fresh2[data-xh-key]"));

    // Storage updated
    const k = await storedPart("keys");
    assert.ok(k && k.alice);
    assert.strictEqual(k.alice.h, "alice");

    // Click star on fresh2 to remove
    await page.click("#fresh2 .xh-star");
    await page.waitForSelector('#fresh .xh-star[aria-pressed="false"]', { timeout: 3000 });
    await page.waitForSelector('#fresh2 .xh-star[aria-pressed="false"]', { timeout: 3000 });

    assert.strictEqual(await page.$("#fresh .xh-chip.xh-key"), null);
    assert.strictEqual(await page.$("#fresh2 .xh-chip.xh-key"), null);
    assert.strictEqual(await page.$("#fresh[data-xh-key]"), null);
    assert.strictEqual(await page.$("#fresh2[data-xh-key]"), null);

    const kAfter = await storedPart("keys");
    assert.strictEqual(kAfter.alice, undefined);

    await setStoredPart("keys", {});
  });

  await step("clicking the star does not open the post or click anything on X", async () => {
    const urlBefore = page.url();
    assert.strictEqual(urlBefore, "https://x.com/home");

    // Track clicks that reach article
    await page.evaluate(() => {
      window.__articleClicks = 0;
      document.getElementById("old")?.addEventListener("click", () => {
        window.__articleClicks++;
      });
    });

    await page.click("#old .xh-star");
    await page.waitForSelector('#old .xh-star[aria-pressed="true"]', { timeout: 3000 });

    const articleClicks = await page.evaluate(() => window.__articleClicks);
    assert.strictEqual(articleClicks, 0, "star click must not reach X article click handler");
    assert.strictEqual(page.url(), urlBefore);

    // Unstar
    await page.click("#old .xh-star");
    await page.waitForSelector('#old .xh-star[aria-pressed="false"]', { timeout: 3000 });
    assert.strictEqual(page.url(), urlBefore);

    await setStoredPart("keys", {});
  });

  await step("a badge that doesn't fit in the name row moves above the post text, with nothing cut off", async () => {
    await page.waitForSelector("#narrow .xh-badge.xh-badge-row", { timeout: 5000 });
    const r = await page.evaluate(() => {
      const b = document.querySelector("#narrow .xh-badge");
      return {
        beforeText: E2E.id(b.nextElementSibling) === "tweetText",
        inNameRow: !!b.closest(E2E.q("User-Name")),
        clipped: b.scrollWidth > b.clientWidth + 1,
        star: !!b.querySelector(".xh-star"),
      };
    });
    assert.deepStrictEqual(r, { beforeText: true, inNameRow: false, clipped: false, star: true });
    // Badges that fit stay in the name row.
    assert.ok(await page.$(`#fresh ${T("User-Name")} .xh-badge`));
    assert.strictEqual(await page.$("#fresh .xh-badge-row"), null);
  });

  await step("a post with no text whose badge doesn't fit gets its own row below the name row", async () => {
    await page.waitForSelector("#narrow2 .xh-badge.xh-badge-row", { timeout: 5000 });
    const r = await page.evaluate(() => {
      const b = document.querySelector("#narrow2 .xh-badge");
      return {
        inNameRow: !!b.closest(E2E.q("User-Name")),
        afterName: E2E.id(b.previousElementSibling) === "User-Name",
        clipped: b.scrollWidth > b.clientWidth + 1,
        star: !!b.querySelector(".xh-star"),
      };
    });
    assert.deepStrictEqual(r, { inNameRow: false, afterName: true, clipped: false, star: true });
  });

  await step("when X reuses a post's element for another post, the badge starts over and the star stars the new author", async () => {
    await setStoredPart("keys", {});
    await page.waitForSelector("#narrow .xh-badge.xh-badge-row", { timeout: 5000 });
    // Like X's virtual list: the same element now shows a post by alice, with room for the badge.
    await page.evaluate(({ isModern, id }) => {
      const a = document.querySelector("#narrow");
      a.style.width = "";
      const name = a.querySelector(E2E.q("User-Name"));
      name.querySelector("a").setAttribute("href", "/alice");
      const link = document.createElement("a");
      link.href = `/alice/status/${id}`;
      if (isModern) {
        link.setAttribute("data-base-ui-tooltip-trigger", "");
        link.textContent = "1h";
      } else {
        const time = document.createElement("time");
        time.setAttribute("datetime", new Date(Date.now() - 3600e3).toISOString());
        link.append(time);
      }
      name.querySelector('a[href*="/status/"]').replaceWith(link);
    }, { isModern: LAYOUT === "modern", id: PID("113") });
    await page.waitForFunction(() => {
      const b = document.querySelector("#narrow .xh-badge");
      return b && b.closest(E2E.q("User-Name")) && !b.classList.contains("xh-badge-row");
    }, null, { timeout: 5000 });
    await page.click("#narrow .xh-star");
    const keys = await (async () => {
      for (let i = 0; i < 30; i++) {
        const k = await storedPart("keys");
        if (k && Object.keys(k).length) return k;
        await new Promise((r) => setTimeout(r, 100));
      }
      return {};
    })();
    assert.ok(keys.alice, "the star stars the post now shown");
    assert.strictEqual(keys.nina, undefined);
    await setStoredPart("keys", {});
  });

  await step("on a status page the focal post badge stays in its name row when it fits, like a reply", async () => {
    const p = await ctx.newPage();
    try {
      await p.goto("https://x.com/alice/status/111");
      await p.waitForSelector("#focal .xh-badge", { timeout: 5000 });
      await p.waitForSelector("#reply .xh-badge", { timeout: 5000 });

      const focal = await p.evaluate(() => {
        const b = document.querySelector("#focal .xh-badge");
        return {
          beforeText: E2E.id(b.nextElementSibling) === "tweetText",
          inNameRow: !!b.closest(E2E.q("User-Name")),
          hasRowClass: b.classList.contains("xh-badge-row"),
        };
      });
      assert.deepStrictEqual(focal, { beforeText: false, inNameRow: true, hasRowClass: false });

      const reply = await p.evaluate(() => {
        const b = document.querySelector("#reply .xh-badge");
        return {
          inNameRow: !!b.closest(E2E.q("User-Name")),
          hasRowClass: b.classList.contains("xh-badge-row"),
        };
      });
      assert.deepStrictEqual(reply, { inNameRow: true, hasRowClass: false });
    } finally {
      await p.close();
    }
  });

  await step("own posts have no star", async () => {
    assert.strictEqual(await page.$("#mine .xh-star"), null);
  });

  await step("key accounts switch hides star and highlight", async () => {
    await setStoredPart("keys", { alice: { h: "alice", t: Date.now() } });
    await page.waitForSelector('#fresh .xh-star[aria-pressed="true"]', { timeout: 3000 });
    assert.strictEqual(await page.$("#fresh .xh-chip.xh-key"), null);
    assert.ok(await page.$("#fresh[data-xh-key]"));

    // Turn feature off
    await updateSettings({ keyAccounts: false });
    await page.waitForFunction(
      () => !document.querySelector("#fresh .xh-star") && !document.querySelector("#fresh .xh-chip.xh-key") && !document.querySelector("#fresh[data-xh-key]"),
      null,
      { timeout: 5000 }
    );
    assert.strictEqual(await page.$("#old .xh-star"), null);

    // Turn feature back on
    await updateSettings({ keyAccounts: true });
    await page.waitForSelector('#fresh .xh-star[aria-pressed="true"]', { timeout: 5000 });
    assert.strictEqual(await page.$("#fresh .xh-chip.xh-key"), null);
    assert.ok(await page.$("#fresh[data-xh-key]"));

    await setStoredPart("keys", {});
  });

  await step("Alt+S toggles the selected post's author", async () => {
    await setStoredPart("keys", {});
    await focusPost(page, LAYOUT, "old");
    await page.keyboard.press("Alt+KeyS");
    await page.waitForFunction(
      () => /Added @bob to key accounts|已将 @bob 设为重点账号/.test(document.querySelector(".xh-toast")?.textContent || ""),
      null,
      { timeout: 3000 }
    );

    let k = await storedPart("keys");
    assert.ok(k && k.bob);
    await page.waitForSelector('#old .xh-star[aria-pressed="true"]', { timeout: 3000 });

    // Press Alt+S again to remove
    await page.keyboard.press("Alt+KeyS");
    await page.waitForFunction(
      () => /Removed @bob from key accounts|已将 @bob 移出重点账号/.test(document.querySelector(".xh-toast")?.textContent || ""),
      null,
      { timeout: 3000 }
    );

    k = await storedPart("keys");
    assert.strictEqual(k.bob, undefined);
    await page.waitForSelector('#old .xh-star[aria-pressed="false"]', { timeout: 3000 });

    // Alt+S does nothing while typing in composer
    await page.click(box);
    await page.keyboard.press("Alt+KeyS");
    await page.waitForTimeout(500);
    k = await storedPart("keys");
    assert.strictEqual(k.bob, undefined);

    await setStoredPart("keys", {});
  });

  await step("key accounts panel sorts by silence and marks quiet accounts", async () => {
    const now = Date.now();
    const dayMs = 86400000;
    // Seed people and keys data with storage helpers. Test handles at most 15 chars.
    await setStoredPart("people", {
      carol: { likes: 1, replies: 0, last: now - 20 * dayMs, in: { likes: 1, replies: 0, quotes: 0, mentions: 0, last: now - 16 * dayMs } },
      dan: { likes: 0, replies: 0, last: 0 },
      dave: { likes: 0, replies: 0, last: 0, in: { likes: 0, replies: 1, quotes: 0, mentions: 0, last: now - 1 * dayMs } },
    });
    await setStoredPart("keys", {
      carol: { h: "carol", t: now - 50 * dayMs },
      dan: { h: "dan", t: now - 40 * dayMs },
      dave: { h: "dave", t: now - 30 * dayMs },
    });

    await page.keyboard.press("Alt+KeyK");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });

    // Header shows quiet count (2 of 3 are quiet: dan never, carol 16d ago)
    assert.match(await page.textContent(".xh-panel-head"), /2 quiet|2 个沉寂/);

    // Sorted by silence ascending: dan (never), carol (16d), dave (1d)
    const handles = await page.$$eval(".xh-panel-list .xh-panel-handle", (els) => els.map((el) => el.textContent.trim()));
    assert.deepStrictEqual(handles, ["@dan", "@carol", "@dave"]);

    // Quiet marks on dan and carol, not on dave
    assert.ok(await page.$('.xh-panel-list a[href="/dan"] .xh-quiet-mark'));
    assert.ok(await page.$('.xh-panel-list a[href="/carol"] .xh-quiet-mark'));
    assert.strictEqual(await page.$('.xh-panel-list a[href="/dave"] .xh-quiet-mark'), null);

    // Both directions' last interaction via XH.ago
    const carolMeta = await page.$eval('.xh-panel-list a[href="/carol"] .xh-panel-meta', (el) => el.textContent);
    assert.match(carolMeta, /you:.*20 d ago.*them:.*16 d ago|我：.*20天前.*他：.*16天前/);
    const danMeta = await page.$eval('.xh-panel-list a[href="/dan"] .xh-panel-meta', (el) => el.textContent);
    assert.match(danMeta, /you:.*never.*them:.*never|我：.*无.*他：.*无/);

    // Empty hint
    await setStoredPart("keys", {});
    await page.waitForFunction(
      () => /No key accounts yet|还没有重点账号/.test(document.querySelector(".xh-panel-list")?.textContent || ""),
      null,
      { timeout: 3000 }
    );

    // Press Alt+K again to close
    await page.keyboard.press("Alt+KeyK");
    await page.waitForSelector(".xh-panel[hidden]", { state: "attached", timeout: 2000 });

    // Clean up
    await setStoredPart("keys", {});
    await setStoredPart("people", {});
  });

  await step("settings page shows switches and saves them", async () => {
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector(".opt-section");

      // 1. Verify section nav items and only one section visible at a time
      const sections = ["general", "badges", "rel", "dup", "keys", "notes", "data"];
      for (const sec of sections) {
        assert.ok(await p.$(`.opt-nav-item[data-section="${sec}"]`), `nav item for ${sec} should exist`);
        assert.ok(await p.$(`#sec-${sec}`), `section #sec-${sec} should exist`);
      }
      assert.strictEqual(await p.getAttribute('.opt-nav-item[data-section="general"]', "aria-current"), "true");
      assert.strictEqual(await p.$eval("#sec-general", (el) => el.hidden), false);
      assert.strictEqual(await p.$eval("#sec-badges", (el) => el.hidden), true);

      // Section switching: click badges
      await p.click('.opt-nav-item[data-section="badges"]');
      assert.strictEqual(await p.getAttribute('.opt-nav-item[data-section="badges"]', "aria-current"), "true");
      assert.strictEqual(await p.$eval("#sec-badges", (el) => el.hidden), false);
      assert.strictEqual(await p.$eval("#sec-general", (el) => el.hidden), true);

      // 2. Responsive check below 700px: nav sits above section and nothing scrolls horizontally
      if (process.env.SHOTS) {
        await p.setViewportSize({ width: 1280, height: 800 });
        await p.screenshot({ path: join(process.env.SHOTS, "options-1280.png") });
      }
      await p.setViewportSize({ width: 500, height: 800 });
      await p.waitForTimeout(200);
      const scrollW = await p.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(scrollW <= 500, `page must not scroll horizontally at 500px, got ${scrollW}`);
      if (process.env.SHOTS) {
        await p.screenshot({ path: join(process.env.SHOTS, "options-500.png") });
      }
      await p.setViewportSize({ width: 1280, height: 800 });

      // 3. Verify switches placed per feature-settings delta
      assert.ok(await p.$("#sec-general #hud"), "#hud in general");
      assert.ok(await p.$("#sec-general #countTime"), "#countTime in general");
      assert.ok(await p.$("#sec-general #topPosts"), "#topPosts in general");
      for (const id of ["showAge", "showHeat", "showSeen", "showInbound", "showTint", "showReplies", "showReplied", "showRel"]) {
        assert.ok(await p.$(`#sec-badges #${id}`), `switch #${id} in badges`);
      }
      assert.ok(await p.$("#sec-rel #followWarn"), "#followWarn in rel");
      assert.ok(await p.$("#sec-dup #dupWarn"), "#dupWarn in dup");
      assert.ok(await p.$("#sec-keys #keyAccounts"), "#keyAccounts in keys");
      assert.ok(await p.$("#sec-notes #localNotes"), "#localNotes in notes");

      // 4. Units next to number fields
      const unitText = await p.textContent("#sec-badges .input-with-unit:has(#staleHours) .unit");
      assert.strictEqual(unitText, "hours");

      // 5. Verify dependent switches disable/enable based on parent
      assert.strictEqual(await p.isChecked("#showAge"), true);
      assert.strictEqual(await p.isDisabled("#showHeat"), false);
      await p.uncheck("#showAge");
      assert.strictEqual(await p.isDisabled("#showHeat"), true);
      await p.check("#showAge");
      assert.strictEqual(await p.isDisabled("#showHeat"), false);

      assert.strictEqual(await p.isChecked("#showSeen"), true);
      assert.strictEqual(await p.isDisabled("#showInbound"), false);
      await p.uncheck("#showSeen");
      assert.strictEqual(await p.isDisabled("#showInbound"), true);
      await p.check("#showSeen");
      assert.strictEqual(await p.isDisabled("#showInbound"), false);

      // 6. Autosave switches on change (no Save button)
      await p.uncheck("#showAge");
      await p.uncheck("#showSeen");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      await p.click('.opt-nav-item[data-section="dup"]');
      await p.uncheck("#dupWarn");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      await p.click('.opt-nav-item[data-section="rel"]');
      await p.uncheck("#followWarn");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      await p.click('.opt-nav-item[data-section="keys"]');
      await p.uncheck("#keyAccounts");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      // 7. Autosave numbers on blur / typing pause
      await p.click('.opt-nav-item[data-section="rel"]');
      await p.click("#sec-rel details.advanced summary");
      await p.fill("#followPace", "15");
      await p.locator("#followPace").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      await p.fill("#unfollowPace", "25");
      await p.locator("#unfollowPace").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      await p.fill("#paceMinutes", "45");
      await p.locator("#paceMinutes").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      // Verify saved settings in storage via storedPart
      const s = await storedPart("settings");
      assert.strictEqual(s.showAge, false);
      assert.strictEqual(s.showSeen, false);
      assert.strictEqual(s.dupWarn, false);
      assert.strictEqual(s.followWarn, false);
      assert.strictEqual(s.keyAccounts, false);
      assert.strictEqual(s.followPace, 15);
      assert.strictEqual(s.unfollowPace, 25);
      assert.strictEqual(s.paceMinutes, 45);

      // 8. Out-of-range value autosave: pace 2 -> 5
      await p.fill("#paceMinutes", "2");
      await p.locator("#paceMinutes").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      assert.strictEqual(await p.inputValue("#paceMinutes"), "5");
      assert.strictEqual((await storedPart("settings")).paceMinutes, 5);

      // 9. Empty field: stored value kept and aria-invalid set
      await p.click('.opt-nav-item[data-section="badges"]');
      await p.click("#sec-badges details.advanced summary");
      const staleBefore = (await storedPart("settings")).staleHours;
      await p.fill("#staleHours", "");
      await p.locator("#staleHours").blur();
      await p.waitForTimeout(700);
      assert.strictEqual(await p.getAttribute("#staleHours", "aria-invalid"), "true");
      const staleAfter = (await storedPart("settings")).staleHours;
      assert.strictEqual(staleAfter, staleBefore, "stored staleHours must be kept when input is empty");

      // 10. Restore default settings
      await updateSettings({
        showAge: true,
        showSeen: true,
        dupWarn: true,
        followWarn: true,
        keyAccounts: true,
        followPace: 10,
        unfollowPace: 10,
        paceMinutes: 60,
        staleHours: 48,
      });
    } finally {
      await p.close();
    }
  });

  await step("countTime switch persists across reload and shows a dash in the popup and HUD", async () => {
    const prevDays = (await storedPart("days")) || {};
    const d = new Date();
    const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await setStoredPart("days", {
      [todayKey]: { likes: 1, replies: 2, posts: 0, follows: 0, seconds: 3660 },
    });

    const p = await ctx.newPage();
    let pop;
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector("#sec-general #countTime");
      await p.waitForFunction(() => document.getElementById("countTime")?.getAttribute("aria-checked") === "true", null, { timeout: 3000 });
      assert.strictEqual(await p.isChecked("#countTime"), true);

      // Turn countTime off and wait for autosave
      await p.uncheck("#countTime");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      assert.strictEqual((await storedPart("settings")).countTime, false);

      // Reload options page and verify it is still off
      await p.reload();
      await p.waitForSelector("#sec-general #countTime");
      await p.waitForFunction(() => document.getElementById("countTime")?.getAttribute("aria-checked") !== null, null, { timeout: 3000 });
      assert.strictEqual(await p.isChecked("#countTime"), false);

      // HUD time cell shows an en dash while keeping its label
      await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=time] b")?.textContent === "–", null, { timeout: 3000 });
      assert.strictEqual(await page.textContent(".xh-hud [data-k=time] .xh-hud-label"), "on X");

      // Popup #today-time shows an en dash instead of 1:01
      pop = await ctx.newPage();
      await pop.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await pop.waitForFunction(() => Boolean(document.getElementById("today-date")?.textContent), null, { timeout: 3000 });
      assert.strictEqual(await pop.textContent("#today-time"), "–");

      // Turn countTime back on so later tests are unaffected
      await p.check("#countTime");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      assert.strictEqual((await storedPart("settings")).countTime, true);
      await page.waitForFunction(() => document.querySelector(".xh-hud [data-k=time] b")?.textContent === "1:01", null, { timeout: 3000 });
      await pop.reload();
      await pop.waitForFunction(() => Boolean(document.getElementById("today-date")?.textContent), null, { timeout: 3000 });
      assert.strictEqual(await pop.textContent("#today-time"), "1:01");
    } finally {
      await pop?.close();
      await p.close();
      await updateSettings({ countTime: true });
      await setStoredPart("days", prevDays);
    }
  });

  await step("interaction tint controls in options page autosave, validate 0, and disable with switch off", async () => {
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector(".opt-section");
      await p.click('.opt-nav-item[data-section="badges"]');

      // 1. Initial defaults and state
      assert.strictEqual(await p.isChecked("#showTint"), true);
      assert.strictEqual(await p.inputValue("#tintFull"), "20");
      assert.strictEqual(await p.inputValue("#tintHalfLife"), "30");
      assert.strictEqual(await p.isDisabled("#tintFull"), false);
      assert.strictEqual(await p.isDisabled("#tintHalfLife"), false);

      // 2. Autosave number inputs on change (not using updateSettings)
      await p.fill("#tintFull", "35");
      await p.locator("#tintFull").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      let s = await storedPart("settings");
      assert.strictEqual(s.tintFull, 35);

      await p.fill("#tintHalfLife", "45");
      await p.locator("#tintHalfLife").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      s = await storedPart("settings");
      assert.strictEqual(s.tintHalfLife, 45);

      // 3. Out of range is pulled into range (like every number field); an empty field shows the error
      await p.fill("#tintFull", "0");
      await p.locator("#tintFull").blur();
      await p.waitForFunction(() => document.getElementById("tintFull").value === "2", null, { timeout: 3000 });
      assert.strictEqual((await storedPart("settings")).tintFull, 2);
      await p.fill("#tintFull", "");
      await p.locator("#tintFull").blur();
      await p.waitForFunction(() => document.getElementById("tintFull").getAttribute("aria-invalid") === "true", null, { timeout: 3000 });
      assert.strictEqual(await p.$eval("#err-tintFull", (el) => el.hidden), false);
      assert.strictEqual((await storedPart("settings")).tintFull, 2, "stored tintFull is kept when the field is empty");

      // 4. Switch off disables both number inputs and autosaves showTint: false
      await p.uncheck("#showTint");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      s = await storedPart("settings");
      assert.strictEqual(s.showTint, false);
      assert.strictEqual(await p.isDisabled("#tintFull"), true);
      assert.strictEqual(await p.isDisabled("#tintHalfLife"), true);

      // Switch on re-enables both number inputs
      await p.check("#showTint");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });
      s = await storedPart("settings");
      assert.strictEqual(s.showTint, true);
      assert.strictEqual(await p.isDisabled("#tintFull"), false);
      assert.strictEqual(await p.isDisabled("#tintHalfLife"), false);

      // 5. Restore defaults via UI
      await p.fill("#tintFull", "20");
      await p.locator("#tintFull").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      await p.fill("#tintHalfLife", "30");
      await p.locator("#tintHalfLife").blur();
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      s = await storedPart("settings");
      assert.strictEqual(s.showTint, true);
      assert.strictEqual(s.tintFull, 20);
      assert.strictEqual(s.tintHalfLife, 30);
    } finally {
      await p.close();
    }
  });

  await step("switching language in storage turns x.com badges and stats bar to the other language without reload", async () => {
    const p = await ctx.newPage();
    try {
      await p.goto("https://x.com/home");
      await p.waitForSelector(".xh-hud");
      await p.waitForSelector(".xh-chip");

      // Initially browser is en-US and lang is auto -> English HUD and badges
      const initialHudText = await p.textContent(".xh-hud [data-k=time] .xh-hud-label");
      assert.strictEqual(initialHudText, "on X");

      // Switch language to zh in storage via updateSettings
      await updateSettings({ lang: "zh" });

      // Verify stats bar and badge switched to Chinese without reloading the page
      await p.waitForFunction(
        () => document.querySelector(".xh-hud [data-k=time] .xh-hud-label")?.textContent === "在线",
        null,
        { timeout: 5000 }
      );
      assert.strictEqual(await p.textContent(".xh-hud [data-k=likes] .xh-hud-label"), "赞");
      await p.waitForFunction(() => /→ 我关注/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });

      // Switch language back to en
      await updateSettings({ lang: "en" });
      await p.waitForFunction(
        () => document.querySelector(".xh-hud [data-k=time] .xh-hud-label")?.textContent === "on X",
        null,
        { timeout: 5000 }
      );
      assert.strictEqual(await p.textContent(".xh-hud [data-k=likes] .xh-hud-label"), "likes");
      await p.waitForFunction(() => /→ you follow/.test(document.querySelector("#carol .xh-badge")?.textContent), null, { timeout: 5000 });
    } finally {
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("settings page in English shows no Chinese apart from the 中文 option", async () => {
    const p = await ctx.newPage();
    try {
      await updateSettings({ lang: "en" });
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector("section");

      const htmlLang = await p.getAttribute("html", "lang");
      assert.strictEqual(htmlLang, "en");

      const textWithoutZhOption = await p.evaluate(() => {
        const clone = document.body.cloneNode(true);
        const zhOpt = clone.querySelector('#lang option[value="zh"]');
        if (zhOpt) zhOpt.remove();
        return clone.innerText;
      });

      const cjkMatch = textWithoutZhOption.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g);
      assert.strictEqual(cjkMatch, null, `Expected no Chinese characters but found: ${cjkMatch?.join(", ")}`);
    } finally {
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("settings page in Chinese shows no 'English / 中文' pairs", async () => {
    const p = await ctx.newPage();
    try {
      await updateSettings({ lang: "zh" });
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector("section");

      const htmlLang = await p.getAttribute("html", "lang");
      assert.strictEqual(htmlLang, "zh-CN");

      const text = await p.evaluate(() => document.body.innerText);
      assert.ok(!/ \/ /.test(text), `Expected no 'English / 中文' pairs in Chinese settings page`);
    } finally {
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("picking a language saves at once and keeps other fields", async () => {
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector("#lang");

      // Type into other fields first
      await p.click("#sec-general details.advanced summary");
      await p.fill("#dailyReplyGoal", "42");
      await p.click('.opt-nav-item[data-section="keys"]');
      await p.fill("#keyPaste", "test_unsaved_handle");
      await p.click('.opt-nav-item[data-section="general"]');

      // Pick Chinese in language select
      await p.selectOption("#lang", "zh");

      // Verify that lang was saved immediately to storage via storedPart
      await evalUntil(p, async () => {
        const s = (await chrome.storage.local.get("xh:settings"))["xh:settings"];
        return s && s.lang === "zh";
      });

      const savedSettings = await storedPart("settings");
      assert.strictEqual(savedSettings.lang, "zh");
      // Autosave: the goal typed before switching language was saved when the field lost focus.
      assert.strictEqual(savedSettings.dailyReplyGoal, 42);

      // Verify that the page re-rendered into Chinese
      assert.strictEqual(await p.textContent("#sec-badges h2"), "帖子标记");

      // Verify that the other fields keep what was typed
      assert.strictEqual(await p.inputValue("#dailyReplyGoal"), "42");
      await p.click('.opt-nav-item[data-section="keys"]');
      assert.strictEqual(await p.inputValue("#keyPaste"), "test_unsaved_handle");
    } finally {
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("popup follows the chosen language", async () => {
    const p = await ctx.newPage();
    try {
      // 1. In Chinese
      await updateSettings({ lang: "zh" });
      await p.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await p.waitForSelector(".today-grid");

      const todayLabelsZh = await p.$$eval(".today-label", (els) => els.map((el) => el.textContent.trim()));
      assert.deepStrictEqual(todayLabelsZh, ["赞", "回复", "发帖", "关注", "在线"]);
      assert.match(await p.textContent("#keys"), /重点账号/);
      assert.match(await p.textContent("#keys"), /Alt K/);
      assert.match(await p.textContent("#nfb"), /我关注了、没回关我的/);
      assert.match(await p.textContent("#nfb"), /Alt U/);
      assert.match(await p.textContent("[data-i18n=pop_data]"), /默认不联网/);

      // 2. In English
      await updateSettings({ lang: "en" });
      await p.reload();
      await p.waitForSelector(".today-grid");

      const todayLabelsEn = await p.$$eval(".today-label", (els) => els.map((el) => el.textContent.trim()));
      assert.deepStrictEqual(todayLabelsEn, ["likes", "replies", "posts", "follows", "on X"]);
      assert.match(await p.textContent("#keys"), /Key accounts/);
      assert.match(await p.textContent("#keys"), /Alt K/);
      assert.match(await p.textContent("#nfb"), /Not following you back/);
      assert.match(await p.textContent("#nfb"), /Alt U/);
      assert.match(await p.textContent("[data-i18n=pop_data]"), /Offline by default/);
    } finally {
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("popup shows today's numbers and not following back count against seeded storage", async () => {
    const d = new Date();
    const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

    await setStoredPart("days", {
      [todayKey]: { likes: 12, replies: 23, posts: 4, follows: 5, seconds: 3660 },
    });
    await setStoredPart("rel", {
      u1: { f: true, fb: false, t: 100 },
      u2: { f: true, fb: false, t: 100 },
      u3: { f: true, fb: false, t: 100 },
      u4: { f: true, fb: false, t: 100 },
      u5: { f: true, fb: false, t: 100 },
      u6: { f: true, fb: false, t: 100 },
      u7: { f: true, fb: false, t: 100 },
      m1: { f: true, fb: true, t: 100 },
    });
    await setStoredPart("relMeta", { me: { handle: "me_test" } });
    await setStoredPart("keys", {
      qk1: { h: "qk1", t: 100 },
      qk2: { h: "qk2", t: 100 },
    });

    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await p.waitForSelector(".today-grid");
      await p.waitForFunction(() => Boolean(document.getElementById("today-date")?.textContent), null, { timeout: 3000 });

      // Verify today's numbers
      assert.strictEqual(await p.textContent("#today-likes"), "12");
      assert.strictEqual(await p.textContent("#today-replies"), "23");
      assert.strictEqual(await p.textContent("#today-posts"), "4");
      assert.strictEqual(await p.textContent("#today-follows"), "5");
      assert.strictEqual(await p.textContent("#today-time"), "1:01");
      assert.strictEqual(await p.$eval("#today-pace", (el) => el.hidden), false);
      assert.strictEqual(await p.isVisible("#today-pace"), true);
      assert.strictEqual(await p.textContent("#today-pace"), "1 reply every 3 min on X today");
      if (process.env.SHOTS) {
        await p.setViewportSize({ width: 320, height: 600 });
        await p.screenshot({ path: join(process.env.SHOTS, "popup-pace-en.png"), fullPage: true });
      }

      // Verify Not following back count (7)
      assert.strictEqual(await p.textContent("#nfb-count"), "7");

      // Verify Key accounts quiet count (2)
      assert.match(await p.textContent("#keys-count"), /2/);

      // Verify 7-day chart total and bars
      assert.strictEqual(await p.textContent("#chart-total"), "23");
      const bars = await p.$$eval(".chart-bar", (els) => els.length);
      assert.strictEqual(bars, 7);

      // Feature switch: turning keyAccounts off hides Key accounts entry
      await updateSettings({ keyAccounts: false });
      await p.reload();
      await p.waitForSelector(".today-grid");
      assert.strictEqual(await p.$eval("#keys", (el) => el.hidden), true);
      assert.strictEqual(await p.$eval("#nfb", (el) => el.hidden), false);
    } finally {
      await updateSettings({ keyAccounts: true });
      await p.close();
      await setStoredPart("days", {});
      await setStoredPart("rel", {});
      await setStoredPart("keys", {});
      await setStoredPart("relMeta", { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, t: 0 } });
    }
  });

  await step("popup reply pace hides on zero replies, countTime off, or day one, and localizes in Chinese", async () => {
    const d = new Date();
    const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const popupUrl = `chrome-extension://${extId}/src/popup/popup.html`;
    const p = await ctx.newPage();
    const openPopup = async () => {
      if (p.url() === popupUrl) await p.reload();
      else await p.goto(popupUrl);
      await p.waitForSelector(".today-grid");
      await p.waitForFunction(() => Boolean(document.getElementById("today-date")?.textContent), null, { timeout: 3000 });
    };
    try {
      // 1. Replies 0: pace line stays hidden
      await setStoredPart("days", {
        [todayKey]: { likes: 5, replies: 0, posts: 1, follows: 2, seconds: 3660 },
      });
      await openPopup();
      assert.strictEqual(await p.textContent("#today-replies"), "0");
      assert.strictEqual(await p.textContent("#today-time"), "1:01");
      assert.strictEqual(await p.$eval("#today-pace", (el) => el.hidden), true);
      assert.strictEqual(await p.isVisible("#today-pace"), false);

      // 2. countTime off: pace line stays hidden and time shows en dash
      await setStoredPart("days", {
        [todayKey]: { likes: 12, replies: 23, posts: 4, follows: 5, seconds: 3660 },
      });
      await updateSettings({ countTime: false });
      await openPopup();
      assert.strictEqual(await p.textContent("#today-time"), "–");
      assert.strictEqual(await p.$eval("#today-pace", (el) => el.hidden), true);
      assert.strictEqual(await p.isVisible("#today-pace"), false);
      await updateSettings({ countTime: true });

      // 3. First day (empty xh:days): pace line hidden, zero height, rest of popup as before
      await setStoredPart("days", {});
      await openPopup();
      assert.strictEqual(await p.$eval("#today-pace", (el) => el.hidden), true);
      assert.strictEqual(await p.isVisible("#today-pace"), false);
      assert.strictEqual(await p.$eval("#today-pace", (el) => el.getBoundingClientRect().height), 0);
      assert.strictEqual(await p.textContent("#today-likes"), "0");
      assert.strictEqual(await p.textContent("#today-replies"), "0");
      assert.strictEqual(await p.textContent("#today-posts"), "0");
      assert.strictEqual(await p.textContent("#today-follows"), "0");
      assert.strictEqual(await p.textContent("#today-time"), "0:00");
      assert.strictEqual(await p.textContent("#chart-total"), "0");
      assert.strictEqual(await p.$$eval(".chart-bar", (els) => els.length), 7);

      // 4. Chinese interface language
      await setStoredPart("days", {
        [todayKey]: { likes: 12, replies: 23, posts: 4, follows: 5, seconds: 3660 },
      });
      await updateSettings({ lang: "zh" });
      await openPopup();
      assert.strictEqual(await p.$eval("#today-pace", (el) => el.hidden), false);
      assert.strictEqual(await p.isVisible("#today-pace"), true);
      assert.strictEqual(await p.textContent("#today-pace"), "今天每 3 分钟回复 1 条");
      if (process.env.SHOTS) {
        await p.setViewportSize({ width: 320, height: 600 });
        await p.screenshot({ path: join(process.env.SHOTS, "popup-pace-zh.png"), fullPage: true });
      }
    } finally {
      await updateSettings({ countTime: true, lang: "auto" });
      await setStoredPart("days", {});
      await p.close();
    }
  });

  await step("settings page adds pasted key accounts and reports skipped lines", async () => {
    await setStoredPart("keys", {});
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.click('.opt-nav-item[data-section="keys"]');
      await p.waitForSelector("#keyPaste");

      // Paste handles: @alice, bob, not a handle!
      await p.fill("#keyPaste", "@alice\nbob\nnot a handle!");
      await p.click("#keyAddBtn");

      // Report says one line was skipped
      await p.waitForFunction(
        () => /1 line skipped|已跳过 1 行/.test(document.getElementById("keyAddReport")?.textContent || ""),
        null,
        { timeout: 3000 }
      );
      assert.match(await p.textContent("#keyAddReport"), /1.*skip|跳过.*1/i);

      // Verify keys in storage
      const keys = await storedPart("keys");
      assert.ok(keys && keys.alice);
      assert.ok(keys && keys.bob);
      assert.strictEqual(keys["not a handle!"], undefined);

      // Verify list on page shows rows for @alice and @bob
      await p.waitForSelector('.key-row[data-handle="alice"]');
      await p.waitForSelector('.key-row[data-handle="bob"]');
    } finally {
      await setStoredPart("keys", {});
      await p.close();
    }
  });

  await step("removing a key account from settings takes effect at once", async () => {
    await setStoredPart("keys", {
      alice: { h: "alice", t: Date.now() },
      bob: { h: "bob", t: Date.now() },
    });
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.click('.opt-nav-item[data-section="keys"]');
      await p.waitForSelector('.key-row[data-handle="alice"] button.remove');

      // Click remove on alice's row without clicking Save
      await p.click('.key-row[data-handle="alice"] button.remove');

      // Verify alice is removed from storage at once
      await evalUntil(p, async () => {
        const k = (await chrome.storage.local.get("xh:keys"))["xh:keys"] || {};
        return !k.alice;
      });

      const keys = await storedPart("keys");
      assert.strictEqual(keys.alice, undefined);
      assert.ok(keys.bob);

      // Verify alice row is removed from DOM while bob remains
      assert.strictEqual(await p.$('.key-row[data-handle="alice"]'), null);
      assert.ok(await p.$('.key-row[data-handle="bob"]'));
    } finally {
      await setStoredPart("keys", {});
      await p.close();
    }
  });
  await step("import is a labelled button and asks before replacing data", async () => {
    await updateSettings({ lang: "zh" });
    await setStoredPart("keys", { alice: { h: "alice", t: Date.now() } });
    const file = { name: "xhandy.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ keys: { carol: { h: "carol", t: Date.now() } } })) };
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.click('.opt-nav-item[data-section="data"]');
      await p.waitForFunction(() => document.getElementById("import-btn").textContent === "导入 JSON");
      assert.ok(await p.$eval("#import", (el) => el.hidden), "native file input is hidden");

      let asked = 0;
      p.once("dialog", (d) => { asked++; d.dismiss(); });
      await p.setInputFiles("#import", file);
      await p.waitForTimeout(300);
      assert.strictEqual(asked, 1, "cancel dialog shown");
      assert.ok((await storedPart("keys")).alice, "cancel keeps current data");

      p.once("dialog", (d) => { asked++; d.accept(); });
      await p.setInputFiles("#import", file);
      await evalUntil(p, async () => {
        const k = (await chrome.storage.local.get("xh:keys"))["xh:keys"] || {};
        return k.carol && !k.alice;
      });
      assert.strictEqual(asked, 2);
    } finally {
      await setStoredPart("keys", {});
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("profile shows one top posts button", async () => {
    await page.goto("https://x.com/eve");
    await page.waitForSelector("button.xh-top", { timeout: 5000 });
    const count = await page.$$eval("button.xh-top", (els) => els.length);
    assert.strictEqual(count, 1);
    const label = await page.$eval("button.xh-top", (el) => el.getAttribute("aria-label"));
    assert.match(label, /eve/i);
    const text = await page.$eval("button.xh-top", (el) => el.textContent);
    assert.match(text, /Top posts|高赞帖/);
  });

  await step("clicking top posts navigates to search in current tab and clicks nothing on X", async () => {
    await page.waitForSelector("button.xh-top");
    await Promise.all([
      page.waitForURL((url) => /from%3Aeve/.test(url.href || String(url))),
      page.click("button.xh-top"),
    ]);
    const url = page.url();
    assert.match(url, /from%3Aeve/);
    assert.match(url, /min_faves%3A/);
    assert.match(url, /f=top/);
    await page.goBack();
    await page.waitForSelector("button.xh-top", { timeout: 5000 });
    assert.strictEqual(page.url(), "https://x.com/eve");
    const followSel = LAYOUT === "modern"
      ? 'button[aria-label^="Follow @"], button[aria-label^="Following @"]'
      : '[data-testid$="-unfollow"], [data-testid$="-follow"]';
    const followLabel = await page.$eval(followSel, (el) => el.getAttribute("aria-label"));
    assert.ok(followLabel);
    assert.match(followLabel, /Follow @eve/);
  });

  await step("own profile has no top posts button", async () => {
    await page.goto("https://x.com/me_test");
    await page.waitForSelector('[data-testid="UserName"]', { timeout: 5000 });
    await page.waitForTimeout(400);
    const topBtn = await page.$("button.xh-top");
    assert.strictEqual(topBtn, null);
  });

  await step("Alt+B opens top posts for the selected post's author", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    await focusPost(page, LAYOUT, "fresh");
    await Promise.all([
      page.waitForURL((url) => /from%3Aalice/.test(url.href || String(url))),
      page.keyboard.press("Alt+KeyB"),
    ]);
    const url = page.url();
    assert.match(url, /from%3Aalice/);
    assert.match(url, /min_faves%3A/);
    assert.match(url, /f=top/);
    await page.goBack();
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
  });

  await step("Alt+B with nothing selected shows a toast", async () => {
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press("Alt+KeyB");
    await page.waitForFunction(
      () => /Select a post|选中一条帖子/.test(document.querySelector(".xh-toast")?.textContent || ""),
      null,
      { timeout: 3000 }
    );
  });

  await step("top posts switch off hides the button", async () => {
    await page.goto("https://x.com/eve");
    await page.waitForSelector("button.xh-top", { timeout: 5000 });
    await updateSettings({ topPosts: false });
    await page.waitForFunction(() => !document.querySelector("button.xh-top"), null, { timeout: 3000 });
    const currentUrl = page.url();
    await page.keyboard.press("Alt+KeyB");
    await page.waitForTimeout(500);
    assert.strictEqual(page.url(), currentUrl);
    await updateSettings({ topPosts: true });
    await page.waitForSelector("button.xh-top", { timeout: 5000 });
  });

  await step("typing in the note editor does not trigger X shortcuts", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    await focusPost(page, LAYOUT, "fresh");
    const likesBefore = await page.$eval(".xh-hud-likes", (el) => el.textContent).catch(() => "0");
    await page.keyboard.press("Alt+KeyN");
    await page.waitForSelector("div.xh-note", { timeout: 3000 });
    // Type j and l inside the textarea
    await page.type("textarea.xh-note-text", "jl");
    const textVal = await page.$eval("textarea.xh-note-text", (el) => el.value);
    assert.strictEqual(textVal, "jl");
    // Selection still on fresh, like count unchanged
    const isInsideEditor = await page.evaluate(
      () =>
        document.activeElement &&
        (document.activeElement.classList.contains("xh-note-text") ||
          document.activeElement.closest(E2E.post)?.id === "fresh")
    );
    assert.ok(isInsideEditor);
    const likesAfter = await page.$eval(".xh-hud-likes", (el) => el.textContent).catch(() => "0");
    assert.strictEqual(likesAfter, likesBefore);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("div.xh-note"), null, { timeout: 3000 });
  });

  await step("editor saves status, tags and text", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    await focusPost(page, LAYOUT, "fresh");
    await page.keyboard.press("Alt+KeyN");
    await page.waitForSelector("div.xh-note", { timeout: 3000 });
    // Pick status 'reach'
    await page.click('button.xh-note-status[data-s="reach"]');
    // Add tag 'design'
    await page.fill("input.xh-note-tag", "design");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".xh-note-tag-chip", { timeout: 3000 });
    // Fill text
    await page.fill("textarea.xh-note-text", "Met at conference");
    // Click Save
    await page.click("button.xh-note-save");
    await page.waitForFunction(() => !document.querySelector("div.xh-note"), null, { timeout: 3000 });
    // Verify in storage
    const notes = await storedPart("notes");
    assert.ok(notes && notes.alice);
    assert.strictEqual(notes.alice.s, "reach");
    assert.deepStrictEqual(notes.alice.tags, ["design"]);
    assert.strictEqual(notes.alice.text, "Met at conference");
  });

  await step("profile note button opens the editor", async () => {
    await page.goto("https://x.com/eve");
    await page.waitForSelector("button.xh-note-btn", { timeout: 5000 });
    const text = await page.$eval("button.xh-note-btn", (el) => el.textContent);
    assert.match(text, /Note|备注/);
    await page.click("button.xh-note-btn");
    await page.waitForSelector("div.xh-note", { timeout: 3000 });
    const user = await page.$eval("div.xh-note-user", (el) => el.textContent);
    assert.match(user, /@eve/i);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("div.xh-note"), null, { timeout: 3000 });
  });

  await step("Alt+N opens the editor for the selected post's author", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    await focusPost(page, LAYOUT, "fresh");
    await page.keyboard.press("Alt+KeyN");
    await page.waitForSelector("div.xh-note", { timeout: 3000 });
    const user = await page.$eval("div.xh-note-user", (el) => el.textContent);
    assert.match(user, /@alice/i);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("div.xh-note"), null, { timeout: 3000 });
  });

  await step("own profile has no note button", async () => {
    await page.goto("https://x.com/me_test");
    await page.waitForSelector('[data-testid="UserName"]', { timeout: 5000 });
    await page.waitForTimeout(400);
    const noteBtn = await page.$("button.xh-note-btn");
    assert.strictEqual(noteBtn, null);
  });

  await step("note chip appears on all of the account's posts and updates after editing", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge .xh-note", { timeout: 5000 });
    const chipText = await page.$eval("#fresh .xh-badge .xh-note", (el) => el.textContent);
    assert.match(chipText, /To reach out|待破冰/);
    const title = await page.$eval("#fresh .xh-badge .xh-note", (el) => el.getAttribute("title"));
    assert.strictEqual(title, "Met at conference");

    // Edit note via Alt+N and verify chip updates
    await focusPost(page, LAYOUT, "fresh");
    await page.keyboard.press("Alt+KeyN");
    await page.waitForSelector("div.xh-note", { timeout: 3000 });
    await page.fill("textarea.xh-note-text", "Updated conference note");
    await page.click("button.xh-note-save");
    await page.waitForFunction(() => !document.querySelector("div.xh-note"), null, { timeout: 3000 });

    await page.waitForFunction(
      () => document.querySelector("#fresh .xh-badge .xh-note")?.getAttribute("title") === "Updated conference note",
      null,
      { timeout: 3000 }
    );
  });

  await step("a relation with a known id moves the note to the new handle", async () => {
    const existing = (await storedPart("notes")) || {};
    await setStoredPart("notes", {
      ...existing,
      old_user: { h: "old_user", id: "777888", s: "work", text: "Important partner", t: 100, u: 100 },
    });
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "new_user", id: "777888", name: "New User", following: true, followedBy: false }],
            v: [],
            f: [],
            c: [],
            n: [],
            at: Date.now(),
          }),
        })
      );
    });
    await page.waitForTimeout(1400); // Wait for debounce and storage write
    const notes = await storedPart("notes");
    assert.strictEqual(notes.old_user, undefined);
    assert.ok(notes.new_user);
    assert.strictEqual(notes.new_user.s, "work");
    assert.strictEqual(notes.new_user.text, "Important partner");
  });

  await step("notes switch off hides notes and keeps them", async () => {
    await page.goto("https://x.com/eve");
    await page.waitForSelector("button.xh-note-btn", { timeout: 5000 });
    await updateSettings({ localNotes: false });
    await page.waitForFunction(() => !document.querySelector("button.xh-note-btn"), null, { timeout: 3000 });

    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    const noteChips = await page.$$("#fresh .xh-badge .xh-note");
    assert.strictEqual(noteChips.length, 0);

    await focusPost(page, LAYOUT, "fresh");
    await page.keyboard.press("Alt+KeyN");
    await page.waitForTimeout(500);
    const pop = await page.$("div.xh-note");
    assert.strictEqual(pop, null);

    // Stored notes still exist
    const notes = await storedPart("notes");
    assert.ok(notes && notes.alice);

    // Restore setting
    await updateSettings({ localNotes: true });
    await page.goto("https://x.com/eve");
    await page.waitForSelector("button.xh-note-btn", { timeout: 5000 });
  });

  await step("settings lists notes and filters by status", async () => {
    await setStoredPart("notes", {
      alice: { h: "Alice", s: "reach", tags: ["design", "ui"], text: "Met at meetup", t: 1000, u: 1000 },
      bob: { h: "Bob", s: "touch", tags: ["podcast"], text: "Emailed yesterday", t: 2000, u: 2000 },
      charlie: { h: "Charlie", s: "work", tags: ["client", "sponsor"], text: "Ongoing project contract", t: 3000, u: 3000 },
    });
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.click('.opt-nav-item[data-section="notes"]');
      await p.waitForSelector("#noteList .key-row", { timeout: 5000 });
      const initialCount = await p.$$eval("#noteList .key-row", (els) => els.length);
      assert.strictEqual(initialCount, 3);

      // Filter by 'work'
      await p.selectOption("#noteFilter", "work");
      await p.waitForFunction(() => document.querySelectorAll("#noteList .key-row").length === 1, null, { timeout: 3000 });
      const workText = await p.$eval("#noteList .key-row", (el) => el.textContent);
      assert.match(workText, /Charlie/);

      // Reset filter and search by tag 'podcast'
      await p.selectOption("#noteFilter", "");
      await p.waitForFunction(() => document.querySelectorAll("#noteList .key-row").length === 3, null, { timeout: 3000 });
      await p.fill("#noteSearch", "podcast");
      await p.waitForFunction(() => document.querySelectorAll("#noteList .key-row").length === 1, null, { timeout: 3000 });
      const searchPodText = await p.$eval("#noteList .key-row", (el) => el.textContent);
      assert.match(searchPodText, /Bob/);
    } finally {
      await p.close();
    }
  });

  await step("deleting a note in settings removes its chip on x.com", async () => {
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.click('.opt-nav-item[data-section="notes"]');
      await p.waitForSelector('#noteList .key-row[data-handle="alice"]', { timeout: 5000 });
      await p.click('#noteList .key-row[data-handle="alice"] button.remove');
      await p.waitForFunction(() => !document.querySelector('#noteList .key-row[data-handle="alice"]'), null, { timeout: 3000 });
    } finally {
      await p.close();
    }

    // Check on x.com timeline that alice's chip is removed
    await page.goto("https://x.com/home");
    await page.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
    const chips = await page.$$("#fresh .xh-badge .xh-note");
    assert.strictEqual(chips.length, 0);
  });

  await step("stats bar uses a sans-serif font even when the page body has none", async () => {
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    // X leaves <body> on the browser default (serif); reproduce that, then check the bar does not inherit it.
    const fonts = await page.evaluate(() => {
      const prev = document.body.style.fontFamily;
      document.body.style.fontFamily = "serif";
      const hud = getComputedStyle(document.querySelector(".xh-hud")).fontFamily;
      const num = getComputedStyle(document.querySelector(".xh-hud-item b")).fontFamily;
      document.body.style.fontFamily = prev;
      return { hud, num };
    });
    for (const f of [fonts.hud, fonts.num]) {
      assert.ok(/sans-serif/.test(f) && !/^serif$/.test(f), `expected a sans-serif stack, got ${f}`);
    }
  });

  await step("default stats bar is in bottom-right corner and clear of composer", async () => {
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    const hudBox = await page.locator(".xh-hud").boundingBox();
    const composerBox = await page.locator("#composer").boundingBox();
    const vp = page.viewportSize();
    assert.ok(hudBox, "stats bar bounding box must exist");
    assert.ok(composerBox, "composer bounding box must exist");

    // Bottom-right corner: right and bottom distances within ~4px of 16px default
    const rightDist = vp.width - (hudBox.x + hudBox.width);
    const bottomDist = vp.height - (hudBox.y + hudBox.height);
    assert.ok(Math.abs(rightDist - 16) <= 4, `expected right ~16px, got ${rightDist}`);
    assert.ok(Math.abs(bottomDist - 16) <= 4, `expected bottom ~16px, got ${bottomDist}`);

    // Must not overlap composer
    const overlaps =
      hudBox.x < composerBox.x + composerBox.width &&
      hudBox.x + hudBox.width > composerBox.x &&
      hudBox.y < composerBox.y + composerBox.height &&
      hudBox.y + hudBox.height > composerBox.y;
    assert.strictEqual(overlaps, false, "stats bar must not overlap composer");
  });

  await step("short click on stats bar does not drag or update settings", async () => {
    const hudBoxBefore = await page.locator(".xh-hud").boundingBox();
    const settingsBefore = await storedPart("settings");
    const clickX = hudBoxBefore.x + hudBoxBefore.width / 2;
    const clickY = hudBoxBefore.y + hudBoxBefore.height / 2;

    await page.mouse.move(clickX, clickY);
    await page.mouse.down();
    await page.mouse.move(clickX + 1, clickY + 1); // 1.4px movement, under 4px threshold
    await page.mouse.up();

    const hudBoxAfter = await page.locator(".xh-hud").boundingBox();
    assert.strictEqual(hudBoxAfter.x, hudBoxBefore.x, "HUD x should not have moved");
    assert.strictEqual(hudBoxAfter.y, hudBoxBefore.y, "HUD y should not have moved");

    const settingsAfter = await storedPart("settings");
    assert.strictEqual(settingsAfter.hudRight, settingsBefore.hudRight, "hudRight should not change on short click");
    assert.strictEqual(settingsAfter.hudBottom, settingsBefore.hudBottom, "hudBottom should not change on short click");
  });

  await step("dragging stats bar moves it, writes position to storage and survives reload", async () => {
    const hudBox = await page.locator(".xh-hud").boundingBox();
    const startX = hudBox.x + hudBox.width / 2;
    const startY = hudBox.y + hudBox.height / 2;

    // Drag towards top-left: target (80, 80)
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(80, 80, { steps: 5 });
    await page.mouse.up();

    // Verify position moved to top-left area
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-hud");
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.left <= 40 && r.top <= 120;
    }, null, { timeout: 3000 });

    const movedBox = await page.locator(".xh-hud").boundingBox();
    assert.ok(movedBox.x <= 40, `expected HUD near left edge, got x=${movedBox.x}`);
    assert.ok(movedBox.y <= 120, `expected HUD near top, got y=${movedBox.y}`);

    // Verify stored settings written once
    const settings = await storedPart("settings");
    assert.ok(typeof settings.hudRight === "number" && settings.hudRight > 500, `hudRight should be large, got ${settings.hudRight}`);
    assert.ok(typeof settings.hudBottom === "number" && settings.hudBottom > 400, `hudBottom should be large, got ${settings.hudBottom}`);

    // Verify position survives reload
    await page.reload();
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    const reloadedBox = await page.locator(".xh-hud").boundingBox();
    assert.ok(Math.abs(reloadedBox.x - movedBox.x) <= 2, `reloaded x=${reloadedBox.x} should match moved x=${movedBox.x}`);
    assert.ok(Math.abs(reloadedBox.y - movedBox.y) <= 2, `reloaded y=${reloadedBox.y} should match moved y=${movedBox.y}`);
  });

  await step("stats bar stays clamped inside window on resize without overwriting stored position", async () => {
    const storedBefore = await storedPart("settings");
    // Make window narrow
    await page.setViewportSize({ width: 500, height: 600 });
    await page.waitForTimeout(300);

    const clampedBox = await page.locator(".xh-hud").boundingBox();
    assert.ok(clampedBox.x >= 8, `HUD left edge ${clampedBox.x} should be >= 8`);
    assert.ok(clampedBox.x + clampedBox.width <= 500, `HUD right edge should be inside viewport`);

    // Stored settings must NOT have been changed by resize clamping
    const storedAfter = await storedPart("settings");
    assert.strictEqual(storedAfter.hudRight, storedBefore.hudRight, "resize must not overwrite stored hudRight");
    assert.strictEqual(storedAfter.hudBottom, storedBefore.hudBottom, "resize must not overwrite stored hudBottom");

    // Restore viewport size
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);
  });

  await step("stats bar position syncs across tabs via storage.onChanged", async () => {
    const page2 = await ctx.newPage();
    try {
      await page2.goto("https://x.com/home");
      await page2.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });

      // Page 1 drags the bar to a new position
      await page.bringToFront();
      const hud1 = await page.locator(".xh-hud").boundingBox();
      const startX = hud1.x + hud1.width / 2;
      const startY = hud1.y + hud1.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 120, startY + 80, { steps: 5 });
      await page.mouse.up();

      // Wait for page 2 to pick up the new position via storage.onChanged without reloading page 2
      const targetBox1 = await page.locator(".xh-hud").boundingBox();
      await page2.waitForFunction((expectedX) => {
        const hud = document.querySelector(".xh-hud");
        if (!hud) return false;
        return Math.abs(hud.getBoundingClientRect().x - expectedX) <= 3;
      }, targetBox1.x, { timeout: 5000 });

      const box2 = await page2.locator(".xh-hud").boundingBox();
      assert.ok(Math.abs(box2.x - targetBox1.x) <= 3, `page2 x=${box2.x} should match page1 x=${targetBox1.x}`);
      assert.ok(Math.abs(box2.y - targetBox1.y) <= 3, `page2 y=${box2.y} should match page1 y=${targetBox1.y}`);
    } finally {
      await page2.close();
      // Reset position back to default 16 / 16
      await updateSettings({ hudRight: 16, hudBottom: 16 });
    }
  });

  await step("stats bar reset position in settings writes 16/16 and open tab moves back without reload", async () => {
    await page.bringToFront();
    // Move stats bar in page
    await updateSettings({ hudRight: 350, hudBottom: 250 });
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-hud");
      return el && el.style.right === "350px" && el.style.bottom === "250px";
    }, null, { timeout: 4000 });

    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.waitForSelector("#hudReset");
      await p.click("#hudReset");
      await p.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      const s = await storedPart("settings");
      assert.strictEqual(s.hudRight, 16);
      assert.strictEqual(s.hudBottom, 16);

      // Verify open page moved bar back without reload
      await page.waitForFunction(() => {
        const el = document.querySelector(".xh-hud");
        return el && el.style.right === "16px" && el.style.bottom === "16px";
      }, null, { timeout: 5000 });
    } finally {
      await p.close();
      await updateSettings({ hudRight: 16, hudBottom: 16 });
    }
  });

  await step("panel stays open across reload with same view, search, scroll position, and search box unfocused", async () => {
    // Seed rel with accounts to make the panel list scrollable
    const rels = {};
    for (let i = 1; i <= 30; i++) {
      rels[`user_${i}`] = { f: true, fb: false, n: `User ${i}`, t: Date.now() };
    }
    await setStoredPart("rel", rels);

    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });

    // Open Alt+U
    await page.keyboard.press("Alt+KeyU");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });

    // Type a search
    await page.fill(".xh-panel-search", "user_");
    await page.waitForTimeout(100);

    // Scroll the list
    await page.evaluate(() => {
      const el = document.querySelector(".xh-panel-list");
      el.scrollTop = 150;
      el.dispatchEvent(new Event("scroll"));
    });
    // Wait for the throttled 250ms scroll listener to save
    await page.waitForTimeout(300);

    // Reload the page
    await page.reload();
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 5000 });

    // Panel open on the same view
    assert.strictEqual(await page.$eval(".xh-panel", (el) => el.hidden), false);
    assert.match(await page.textContent(".xh-panel-title"), /Not following you back|没回关/);

    // Same search text
    assert.strictEqual(await page.inputValue(".xh-panel-search"), "user_");

    // Same scrollTop
    const st = await page.$eval(".xh-panel-list", (el) => el.scrollTop);
    assert.ok(Math.abs(st - 150) <= 2, `expected scrollTop ~150, got ${st}`);

    // document.activeElement is not the search box
    const isSearchFocused = await page.evaluate(
      () => document.activeElement === document.querySelector(".xh-panel-search")
    );
    assert.strictEqual(isSearchFocused, false, "restored panel must not focus search box");
  });

  await step("panel closed with Esc stays closed after reload", async () => {
    await page.keyboard.press("Escape");
    await page.waitForSelector(".xh-panel[hidden]", { state: "attached", timeout: 3000 });
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem("xh:panel")), null);

    await page.reload();
    await page.waitForTimeout(500);
    const isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "panel must stay closed after reload");
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem("xh:panel")), null);
  });

  await step("open on key accounts, turn keyAccounts off with updateSettings, reload -> closed", async () => {
    await updateSettings({ keyAccounts: true });
    await page.keyboard.press("Alt+KeyK");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });
    assert.match(await page.textContent(".xh-panel-title"), /Key accounts|重点账号/);

    await updateSettings({ keyAccounts: false });
    await page.waitForSelector(".xh-panel[hidden]", { state: "attached", timeout: 3000 });

    await page.reload();
    await page.waitForTimeout(500);
    const isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "panel must be closed after reload with keyAccounts disabled");
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem("xh:panel")), null);

    await updateSettings({ keyAccounts: true });
  });

  await step("malformed JSON or unknown view in xh:panel stays closed and removes key", async () => {
    // Malformed JSON
    await page.evaluate(() => sessionStorage.setItem("xh:panel", "{bad:json"));
    await page.reload();
    await page.waitForTimeout(500);
    let isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "panel must stay closed on malformed JSON");
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem("xh:panel")), null);

    // Unknown view
    await page.evaluate(() =>
      sessionStorage.setItem("xh:panel", JSON.stringify({ m: "unknown_view", q: "", y: 0 }))
    );
    await page.reload();
    await page.waitForTimeout(500);
    isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "panel must stay closed on unknown view");
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem("xh:panel")), null);
  });

  await step("a second page starts closed and does not restore first tab's panel", async () => {
    // Open panel in tab 1
    await page.keyboard.press("Alt+KeyU");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });

    const page2 = await ctx.newPage();
    try {
      await page2.goto("https://x.com/home");
      await page2.waitForTimeout(500);
      const isOpen = await page2.evaluate(() => {
        const el = document.querySelector(".xh-panel");
        return !!el && !el.hidden;
      });
      assert.strictEqual(isOpen, false, "second tab must start with panel closed");
      assert.strictEqual(await page2.evaluate(() => sessionStorage.getItem("xh:panel")), null);
    } finally {
      await page2.close();
    }

    await page.keyboard.press("Escape");
    await page.waitForSelector(".xh-panel[hidden]", { state: "attached", timeout: 3000 });
  });

  await step("with the panel open, clicking a row link keeps the panel open on the profile page", async () => {
    // Ensure rel contains ann
    const rels = (await storedPart("rel")) || {};
    rels.ann = { f: true, fb: false, n: "Ann Lee", t: Date.now() };
    await setStoredPart("rel", rels);

    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });

    // Open panel on nfb
    await page.keyboard.press("Alt+KeyU");
    await page.waitForSelector('.xh-panel-list a[href="/ann"]', { timeout: 3000 });

    // Click the row link to /ann
    await page.click('.xh-panel-list a[href="/ann"]');
    await page.waitForURL("https://x.com/ann", { timeout: 6000 });
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 5000 });

    assert.strictEqual(await page.$eval(".xh-panel", (el) => el.hidden), false);
    assert.match(await page.textContent(".xh-panel-title"), /Not following you back|没回关/);

    // Close panel
    await page.keyboard.press("Escape");
    await page.waitForSelector(".xh-panel[hidden]", { state: "attached", timeout: 3000 });
  });

  await step("recording own posts from confirmations and responses with 10s batching (reply-review 4.1)", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });

    // Ensure review is enabled
    await updateSettings({ review: true, lang: "en" });

    // 1. Sending a reply creates a record with to, pt, pf, ph
    // Make sure we have follower count in relMeta.me for me_test
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "me_test", followers: 3800 }],
            v: [{ id, views: 30000, replies: 10, author: "alice", authorFollowers: 5000, at: 1762855200000 }],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, PID("111"));

    await page.waitForTimeout(500);

    // Send a reply to #fresh (alice, post 111)
    await page.click(`#fresh ${T("reply")}`);
    await page.fill(box, "Interesting insight on automation");
    await page.click(sendBtn);

    // Wait for the 10-second batch to persist to storage
    let mine = null;
    const startWait = Date.now();
    while (Date.now() - startWait < 15000) {
      mine = await storedPart("mine");
      if (mine && mine["555"]) break;
      await page.waitForTimeout(500);
    }

    assert.ok(mine && mine["555"], "expected record 555 in mine");
    const rec555 = mine["555"];
    assert.strictEqual(rec555.k, "r");
    assert.strictEqual(rec555.to, "alice");
    assert.strictEqual(rec555.x, "Interesting insight on automation");
    assert.strictEqual(rec555.pt, 1762855200000);
    assert.strictEqual(rec555.pf, 5000);
    assert.strictEqual(rec555.mf, 3800);
    assert.ok(typeof rec555.ph === "number" && rec555.ph > 0, "ph should be views per hour");
    assert.strictEqual(rec555.v, undefined, "views should be absent initially");
    assert.strictEqual(rec555.l, undefined, "likes should be absent initially");

    // 2. A later response with views and likes updates v, l, u and leaves context untouched
    const resTime = Date.now();
    await page.evaluate(({ at, inReplyTo }) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [{ id: "555", author: "me_test", views: 340, likes: 2, inReplyTo }],
            f: [],
            at,
          }),
        })
      );
    }, { at: resTime, inReplyTo: PID("111") });

    // Wait for batch write (at most 10s)
    const startWaitUpdate = Date.now();
    while (Date.now() - startWaitUpdate < 15000) {
      mine = await storedPart("mine");
      if (mine && mine["555"] && mine["555"].v === 340) break;
      await page.waitForTimeout(500);
    }

    const updated555 = mine["555"];
    assert.strictEqual(updated555.v, 340);
    assert.strictEqual(updated555.l, 2);
    assert.strictEqual(typeof updated555.u, "number");
    assert.strictEqual(updated555.pt, 1762855200000, "pt untouched");
    assert.strictEqual(updated555.pf, 5000, "pf untouched");
    assert.strictEqual(updated555.mf, 3800, "mf untouched");
    assert.strictEqual(updated555.ph, rec555.ph, "ph untouched");
    assert.strictEqual(updated555.to, "alice", "to untouched");

    // 3. An own reply never seen being sent gets a record without ph
    await page.evaluate((inReplyTo) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [
              {
                id: "888",
                author: "me_test",
                inReplyTo,
                to: "alice",
                text: "reply written elsewhere",
                views: 50,
                likes: 1,
                at: 1762856000000,
              },
            ],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, PID("111"));

    const startWait888 = Date.now();
    while (Date.now() - startWait888 < 15000) {
      mine = await storedPart("mine");
      if (mine && mine["888"]) break;
      await page.waitForTimeout(500);
    }

    const rec888 = mine["888"];
    assert.ok(rec888, "expected record 888 in mine");
    assert.strictEqual(rec888.k, "r");
    assert.strictEqual(rec888.v, 50);
    assert.strictEqual(rec888.l, 1);
    assert.strictEqual(rec888.to, "alice");
    assert.strictEqual(rec888.x, "reply written elsewhere");
    assert.strictEqual(rec888.pt, 1762855200000);
    assert.strictEqual(rec888.pf, 5000);
    assert.strictEqual(rec888.mf, 3800);
    assert.strictEqual(rec888.ph, undefined, "ph must never be set from timeline responses");

    // 4. Posts by others create nothing
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [{ id: "999", author: "carol", views: 9999, likes: 500 }],
            f: [],
            at: Date.now(),
          }),
        })
      );
    });

    await page.waitForTimeout(1000);
    mine = await storedPart("mine");
    assert.strictEqual(mine["999"], undefined, "post by another author must not be recorded");

    // 5. With review off nothing is written
    await updateSettings({ review: false });
    await page.evaluate((inReplyTo) => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [],
            v: [{ id: "777", author: "me_test", views: 100, likes: 5 }],
            c: [{ ok: true, id: "778", at: Date.now(), kind: "reply", text: "off", to: "alice", inReplyTo }],
            f: [],
            at: Date.now(),
          }),
        })
      );
    }, PID("111"));

    await page.waitForTimeout(1000);
    mine = await storedPart("mine");
    assert.strictEqual(mine["777"], undefined, "no response record when review off");
    assert.strictEqual(mine["778"], undefined, "no confirmation record when review off");

    // Restore review setting and language
    await updateSettings({ review: true, lang: "en" });
  });

  await step("storing daily follower snapshots and replacing same-day count (growth-record 4.2)", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    await updateSettings({ review: true, lang: "en" });

    const p = await ctx.newPage();
    let todayKey = "";
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      todayKey = await p.evaluate(() => {
        const d = new Date();
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      });
    } finally {
      await p.close();
    }

    // 1. First sighting of the day sets today's follower count
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "me_test", followers: 1204 }],
            v: [],
            f: [],
            at: Date.now(),
          }),
        })
      );
    });

    await page.waitForTimeout(1000);
    let days = await storedPart("days");
    assert.strictEqual(days?.[todayKey]?.followers, 1204, "today's followers should be 1204");

    // 2. Later response on same day replaces it
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "me_test", followers: 1210 }],
            v: [],
            f: [],
            at: Date.now(),
          }),
        })
      );
    });

    await page.waitForTimeout(1000);
    days = await storedPart("days");
    assert.strictEqual(days?.[todayKey]?.followers, 1210, "today's followers should be updated to 1210");

    // 3. Review off: does not set or update follower count
    await updateSettings({ review: false });
    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("xh-relations", {
          detail: JSON.stringify({
            u: [{ handle: "me_test", followers: 1300 }],
            v: [],
            f: [],
            at: Date.now(),
          }),
        })
      );
    });

    await page.waitForTimeout(1000);
    days = await storedPart("days");
    assert.strictEqual(days?.[todayKey]?.followers, 1210, "today's followers should remain 1210 when review is off");

    // Restore setting
    await updateSettings({ review: true, lang: "en" });
  });

  await step("review panel mode opens, displays summary, groups, top replies, and handles empty state (reply-review 5.1)", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    await updateSettings({ review: true, lang: "en" });

    const now = Date.now();
    const dayMs = 86400000;
    const hourMs = 3600000;

    // Seed mine with records:
    // Clear difference case for delay dimension:
    // under_1h: 12 replies, delay 30m, median views 800
    // 6_to_24h: 9 replies, delay 10h, median views 150
    // 1_to_6h: 3 replies, delay 2h, views 50 (fewer than 5 replies -> shows "3" and "not enough replies yet")
    // All replies aged between 24h and 90d (e.g. 2 days old)
    const seededMine = {};
    const age = 2 * dayMs;
    // 12 replies for under_1h
    for (let i = 1; i <= 12; i++) {
      const id = "100" + (i < 10 ? "0" + i : i);
      seededMine[id] = {
        k: "r",
        to: "alice",
        t: now - age,
        pt: now - age - 30 * 60000,
        v: 800,
        l: 10,
        x: `Reply text under 1h ${i}`,
        u: now - 3600000,
      };
    }
    // 9 replies for 6_to_24h
    for (let i = 1; i <= 9; i++) {
      const id = "200" + (i < 10 ? "0" + i : i);
      seededMine[id] = {
        k: "r",
        to: "bob",
        t: now - age,
        pt: now - age - 10 * hourMs,
        v: 150,
        l: 2,
        x: `Reply text 6 to 24h ${i}`,
        u: now - 3600000,
      };
    }
    // 3 replies for 1_to_6h (group with 3 replies)
    for (let i = 1; i <= 3; i++) {
      const id = "300" + (i < 10 ? "0" + i : i);
      seededMine[id] = {
        k: "r",
        to: "carol",
        t: now - age,
        pt: now - age - 2 * hourMs,
        v: 50,
        l: 1,
        x: `Reply text 1 to 6h ${i}`,
        u: now - 3600000,
      };
    }

    await setStoredPart("mine", seededMine);

    // 1. Alt+R while typing in composer does nothing
    await page.click(box);
    await page.keyboard.press("Alt+KeyR");
    await page.waitForTimeout(400);
    let isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "Alt+R while typing in composer must do nothing");

    // Click outside to unfocus composer
    await page.keyboard.press("Escape");
    await focusPost(page, LAYOUT, "fresh");

    // 2. Alt+R opens the Review view
    await page.keyboard.press("Alt+KeyR");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });
    assert.match(await page.textContent(".xh-panel-title"), /Review/);

    // 3. Search wrap is hidden in review mode
    const searchHidden = await page.$eval(".xh-panel-search-wrap", (el) => el.hidden);
    assert.strictEqual(searchHidden, true, "search wrap must be hidden in review mode");

    // 4. A group with 3 replies shows count and "not enough replies yet"
    const panelContent = await page.textContent(".xh-panel");
    assert.match(panelContent, /3 · not enough replies yet/);

    // 5. The best group is marked in the clear-difference case (under 1 hour has best badge)
    const bestBadge = await page.$(".xh-rev-best");
    assert.ok(bestBadge, "best group marker must be present");
    const bestText = await page.textContent(".xh-rev-best");
    assert.strictEqual(bestText, "Best");
    const bestRowText = await page.evaluate(() => {
      const b = document.querySelector(".xh-rev-best");
      return b?.closest(".xh-rev-group-row")?.textContent || "";
    });
    assert.match(bestRowText, /under 1 hour/);
    assert.match(bestRowText, /800/);

    // 6. Top replies are in order (800 views first) and link to /<handle>/status/<id>
    const firstTopLink = await page.$eval(".xh-rev-reply-item a.xh-rev-reply-link", (el) => el.getAttribute("href"));
    assert.match(firstTopLink, /\/status\/100/);

    // 7. Last updated line and replies hint link
    assert.match(panelContent, /Numbers last updated/);
    assert.match(panelContent, /Scrolling your Replies tab refreshes these numbers/);
    const repliesTabLink = await page.$eval("a.xh-rev-replies-link", (el) => el.getAttribute("href"));
    assert.match(repliesTabLink, /\/with_replies/);

    // 8. Pressing Alt+R again closes the view
    await page.keyboard.press("Alt+KeyR");
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-panel");
      return !(!!el && !el.hidden);
    }, null, { timeout: 3000 });
    isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "Alt+R closes the panel");

    // 9. Empty state shows with no records
    await setStoredPart("mine", {});
    await page.keyboard.press("Alt+KeyR");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });
    const emptyText = await page.textContent(".xh-panel-empty");
    assert.match(emptyText, /Replies appear here after you send them or open your Replies tab/);

    // Close panel
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-panel");
      return !(!!el && !el.hidden);
    }, null, { timeout: 3000 });

    // Clean up
    await setStoredPart("mine", {});
  });

  await step("growth figures and SVG chart with line split at gaps (growth-record 5.2)", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    await updateSettings({ review: true, lang: "en" });

    // 1. One snapshot only: shows "after a few days" text instead of figure
    const p = await ctx.newPage();
    let dates = [];
    try {
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      dates = await p.evaluate(() => {
        const out = [];
        const pad = (n) => String(n).padStart(2, "0");
        for (let i = 0; i < 30; i++) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          out.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
        }
        return out;
      });
    } finally {
      await p.close();
    }

    const todayKey = dates[0];

    // Seed days with one snapshot
    await setStoredPart("days", {
      [todayKey]: { followers: 1200, replies: 5 },
    });

    await page.keyboard.press("Alt+KeyR");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });

    let panelText = await page.textContent(".xh-panel-info");
    assert.match(panelText, /Follower growth appears after a few days of use/);
    assert.doesNotMatch(panelText, /for 7 days/);

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-panel");
      return !(!!el && !el.hidden);
    }, null, { timeout: 3000 });

    // 2. Snapshots with 7-day change (+60) and a gap in the series
    // dates[0] (today): 1210 followers
    // dates[1]..dates[4]: followers
    // dates[5]..dates[6]: GAP (no snapshot)
    // dates[7]: 1150 followers (+60 in 7 days)
    // dates[8]..dates[15]: followers
    const daysData = {
      [dates[0]]: { followers: 1210, replies: 4 },
      [dates[1]]: { followers: 1205, replies: 3 },
      [dates[2]]: { followers: 1200, replies: 2 },
      [dates[3]]: { followers: 1190, replies: 1 },
      [dates[4]]: { followers: 1180, replies: 5 },
      // gap at dates[5] and dates[6] (no snapshot)
      [dates[7]]: { followers: 1150, replies: 2 },
      [dates[8]]: { followers: 1140, replies: 3 },
      [dates[9]]: { followers: 1130, replies: 1 },
    };
    await setStoredPart("days", daysData);

    await page.keyboard.press("Alt+KeyR");
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 3000 });

    panelText = await page.textContent(".xh-panel-info");
    // Verify 7-day change text: +60 for 7 days
    assert.match(panelText, /\+60 for 7 days/);

    // Verify SVG chart has polyline split at the gap (dates[5] and dates[6])
    // The continuous run before gap (dates[0]..dates[4]) and after gap (dates[7]..dates[9])
    const polylineCount = await page.$$eval("svg.xh-rev-chart polyline", (els) => els.length);
    assert.strictEqual(polylineCount, 2, "follower polyline must be split at the gap into 2 segments");

    // Close panel
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-panel");
      return !(!!el && !el.hidden);
    }, null, { timeout: 3000 });

    await setStoredPart("days", {});
  });

  await step("popup row, review switch in settings autosaves and closes view when off (reply-review 5.3)", async () => {
    await page.goto("https://x.com/home");
    await page.waitForSelector(".xh-hud:not([hidden])", { timeout: 5000 });
    await updateSettings({ review: true, lang: "en" });

    // 1. Popup row opens the review view in the active X tab
    const p = await ctx.newPage();
    try {
      await p.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await p.waitForSelector("#review");
      assert.strictEqual(await p.$eval("#review", (el) => el.hidden), false);
      assert.match(await p.textContent("#review"), /Review/);
      assert.match(await p.textContent("#review"), /Alt R/);

      // The row's click opens the view in the active tab, which here would be the popup page itself
      // (no other popup row is clicked in e2e either), so the click is a manual check (task 6.1).
    } finally {
      await p.close();
    }
    await page.bringToFront();
    await page.keyboard.press("Alt+KeyR");

    // Verify view opened in X tab
    await page.waitForSelector(".xh-panel:not([hidden])", { timeout: 4000 });
    let isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, true, "review panel should be opened via popup row");

    // 2. Settings page: review switch autosaves
    const optPage = await ctx.newPage();
    try {
      await optPage.goto(`chrome-extension://${extId}/src/options/options.html`);
      await optPage.waitForSelector("#review");
      assert.strictEqual(await optPage.isChecked("#review"), true);

      // Uncheck review switch
      await optPage.uncheck("#review");
      await optPage.waitForFunction(() => document.getElementById("status")?.textContent.includes("Saved"), null, { timeout: 3000 });

      // Verify in storage
      const s = await storedPart("settings");
      assert.strictEqual(s.review, false, "review setting must be autosaved as false");
    } finally {
      await optPage.close();
    }

    // 3. Turning review off closes the open Review view in the X tab
    await page.waitForFunction(() => {
      const el = document.querySelector(".xh-panel");
      return !(!!el && !el.hidden);
    }, null, { timeout: 4000 });
    isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "turning review off must close open Review view");

    // 4. With review off, Alt+R does nothing
    await page.keyboard.press("Alt+KeyR");
    await page.waitForTimeout(500);
    isOpen = await page.evaluate(() => {
      const el = document.querySelector(".xh-panel");
      return !!el && !el.hidden;
    });
    assert.strictEqual(isOpen, false, "Alt+R must do nothing when review is off");

    // 5. Popup row is hidden when switch is off
    const p2 = await ctx.newPage();
    try {
      await p2.goto(`chrome-extension://${extId}/src/popup/popup.html`);
      await p2.waitForSelector(".entry-list");
      assert.strictEqual(await p2.$eval("#review", (el) => el.hidden), true, "popup row must be hidden when review is off");
    } finally {
      await p2.close();
    }

    // Restore setting
    await updateSettings({ review: true, lang: "en" });
  });
  // A failure in their setup (outside their own steps) counts as one failed step and the rest of the run goes on.
  await step("AI scenarios ran to the end", () => aiE2e(ctx, extId, step, LAYOUT));
  await step("cloud scenarios ran to the end", () => cloudE2e(ctx, extId, step, cloud, LAYOUT));

  // ---------- finding posts without X's post mark (src/lib/posts.js), on hand-made pages ----------

  if (LAYOUT === "old") {
    const postsLib = readFileSync(join(root, "src/lib/posts.js"), "utf8");
    // Runs posts.js in a blank page with this body and returns fn's result (fn gets XH.posts).
    const onPage = async (body, fn) => {
      const p = await ctx.newPage();
      try {
        await p.setContent(`<!doctype html><body>${body}</body>`);
        await p.addScriptTag({ content: postsLib });
        return await p.evaluate(fn);
      } finally {
        await p.close();
      }
    };
    const t = (h, id) => `<a href="/${h}/status/${id}"><time datetime="2026-11-25T00:00:00Z"></time></a>`;
    // The ids of found posts, and the status id of each one's own time link.
    const summary = () => XH.posts.find(document).map((p) => (p.id || p.tagName) + ":" + XH.posts.ownTime(p).closest("a").getAttribute("href").split("/").pop());

    await step("posts: X's old layout is found exactly as before; links outside its posts are left alone", async () => {
      const r = await onPage(
        `<main><article data-testid="tweet" id="p1"><div>${t("alice", 1)}</div><button id="b1">like</button></article>
         <article data-testid="tweet" id="p2">${t("bob", 2)}</article>
         <div id="stray">${t("carol", 3)}</div><article id="bare">${t("dan", 4)}</article></main>`,
        () => ({ found: XH.posts.find(document).map((p) => p.id), b1: XH.posts.of(document.getElementById("b1"))?.id, stray: XH.posts.of(document.querySelector("#stray time")), body: XH.posts.of(document.body), none: XH.posts.of(null) })
      );
      assert.deepStrictEqual(r, { found: ["p1", "p2"], b1: "p1", stray: null, body: null, none: null });
    });

    await step("posts: an article without data-testid, a div[data-testid=tweet] and a div[role=article] are posts", async () => {
      const r = await onPage(
        `<main><article id="p1"><div><div>${t("alice", 1)}</div></div><button id="b1">like</button></article>
         <div data-testid="tweet" id="p2"><span>${t("bob", 2)}</span></div>
         <div role="article" id="p3">${t("carol", 3)}</div></main>`,
        () => ({ found: XH.posts.find(document).map((p) => p.id), b1: XH.posts.of(document.getElementById("b1"))?.id })
      );
      assert.deepStrictEqual(r, { found: ["p1", "p2", "p3"], b1: "p1" });
    });

    await step("posts: plain divs are found from their time links, in X's list cells or without them, never nested", async () => {
      const post = (id, h, n) => `<div id="${id}"><div><div><div>${t(h, n)}</div><div lang="en">text</div></div><div><button id="btn-${id}">like</button></div></div></div>`;
      const cells = await onPage(
        `<main><section><div><div data-testid="cellInnerDiv">${post("p1", "alice", 1)}</div><div data-testid="cellInnerDiv">${post("p2", "bob", 2)}</div></div></section></main>`,
        () => ({ found: XH.posts.find(document).map((p) => p.id), btn: XH.posts.of(document.getElementById("btn-p2"))?.id })
      );
      assert.deepStrictEqual(cells, { found: ["p1", "p2"], btn: "p2" });
      const bare = await onPage(
        `<main><div id="list">${post("p1", "alice", 1)}${post("p2", "bob", 2)}${post("p3", "carol", 3)}</div></main>`,
        () => {
          const found = XH.posts.find(document);
          return { found: found.map((p) => p.id), nested: found.some((p) => found.some((q) => q !== p && q.contains(p))), btn: XH.posts.of(document.getElementById("btn-p3"))?.id };
        }
      );
      assert.deepStrictEqual(bare, { found: ["p1", "p2", "p3"], nested: false, btn: "p3" });
    });

    await step("posts: a quoted post stays part of the post quoting it", async () => {
      // Old style: the quote is a div[role=link] box inside the post. Also with the whole post in a link box (a
      // clickable post), and with the quote marked as an article inside an article.
      const quote = (h, n) => `<div role="link" tabindex="0"><div>${t(h, n)}</div><div lang="en">quoted</div></div>`;
      const r1 = await onPage(
        `<main><div id="list"><div id="p1"><div>${t("alice", 1)}</div>${quote("zed", 9)}<button id="b">like</button></div><div id="p2"><div>${t("bob", 2)}</div></div></div></main>`,
        summary
      );
      assert.deepStrictEqual(r1, ["p1:1", "p2:2"]);
      const r2 = await onPage(
        `<main><div id="list"><div id="p1" role="link"><div>${t("alice", 1)}</div>${quote("zed", 9)}</div><div id="p2" role="link"><div>${t("bob", 2)}</div>${quote("yan", 8)}</div></div></main>`,
        summary
      );
      assert.deepStrictEqual(r2, ["p1:1", "p2:2"]);
      const r3 = await onPage(
        `<main><article id="p1"><div>${t("alice", 1)}</div><article id="q"><div>${t("zed", 9)}</div></article><span id="inq">x</span></article><article id="p2">${t("bob", 2)}</article></main>`,
        () => ({ found: XH.posts.find(document).map((p) => p.id), inQuote: XH.posts.of(document.querySelector("#q time"))?.id, own: XH.posts.ownTime(document.getElementById("p1")).closest("a").getAttribute("href") })
      );
      assert.deepStrictEqual(r3, { found: ["p1", "p2"], inQuote: "p1", own: "/alice/status/1" });
    });

    await step("posts: a cell with no time link (an ad), a notification and a lone post", async () => {
      const r = await onPage(
        `<main><section><div><div data-testid="cellInnerDiv"><div id="ad"><a href="/brand">Promoted</a><button id="adbtn">like</button></div></div>
         <div data-testid="cellInnerDiv"><div id="p1"><div>${t("alice", 1)}</div></div></div>
         <div data-testid="cellInnerDiv"><article data-testid="notification" id="n">${t("me_test", 5)}</article></div></div></section></main>`,
        () => ({ found: XH.posts.find(document).map((p) => p.id), ad: XH.posts.of(document.getElementById("adbtn")), n: XH.posts.of(document.querySelector("#n time")) })
      );
      assert.deepStrictEqual(r, { found: ["p1"], ad: null, n: null });
      // Alone on the page and without cells: the post goes up to just below the column, never the page itself.
      const lone = await onPage(
        `<main><section><div id="wrap"><div><div>${t("alice", 1)}</div></div></div></section></main>`,
        () => XH.posts.find(document).map((p) => p.id)
      );
      assert.deepStrictEqual(lone, ["wrap"]);
    });

    await step("posts: a post in a dialog (X's reply box) stays inside the dialog", async () => {
      const r = await onPage(
        `<div id="root"><main><div id="list"><div id="p1"><div>${t("alice", 1)}</div></div><div id="p2"><div>${t("bob", 2)}</div></div></div></main></div>
         <div id="layers"><div><div role="dialog" id="d"><div id="inner"><div id="p3"><div>${t("carol", 3)}</div><div lang="en">parent</div></div><div id="box" contenteditable="true"></div></div></div></div></div>`,
        () => {
          const d = document.getElementById("d");
          const found = XH.posts.find(document);
          return { found: found.map((p) => p.id), inDialog: found.filter((p) => d.contains(p)).map((p) => p.id), box: XH.posts.of(document.getElementById("box"))?.id };
        }
      );
      // The dialog's only post goes up to just below the dialog (here that includes the reply box), never the layer it sits in.
      assert.deepStrictEqual(r, { found: ["p1", "p2", "inner"], inDialog: ["inner"], box: "inner" });
    });

    await step("posts: the structure report has tags, testids and roles only: no text, handles or links", async () => {
      const r = await onPage(
        `<main><section role="region"><div data-testid="cellInnerDiv"><div><div data-testid="UserAvatar-Container-alice"></div><div data-testid="User-Name"><span>Alice Secret</span>${t("alice", 123456)}</div><div data-testid="tweetText" lang="en">private words</div><button data-testid="1234-follow">x</button></div></div></section></main>`,
        () => XH.posts.probe(document)
      );
      assert.match(r, /#1 up: a < div\[User-Name\] < div < div\[cellInnerDiv\] < section\{region\} < main < body < html/);
      assert.match(r, /UserAvatar-Container-\*/);
      assert.match(r, /button\[#-follow\]/);
      assert.match(r, /div\[tweetText\]/);
      assert.match(r, /status-time 1/);
      for (const secret of ["alice", "Alice", "Secret", "private", "123456", "1234", "/status/", "http"]) {
        assert.ok(!r.includes(secret), "report must not contain " + secret + ":\n" + r);
      }
    });
  }

  // ---------- "can't find posts" line in the popup ----------

  // Opens the popup as if from the X tab with this id: in a test the active tab would be the popup page itself.
  async function popupFor(tabId) {
    const p = await ctx.newPage();
    await p.addInitScript((id) => {
      chrome.tabs.query = async () => [{ id }];
    }, tabId);
    await p.goto(`chrome-extension://${extId}/src/popup/popup.html`);
    await p.waitForSelector(".today-grid");
    return p;
  }
  // A new X page and its tab id (without the tabs permission an extension page sees ids, not URLs or titles).
  async function openTab(ext, url) {
    const ids = () => ext.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id));
    const before = new Set(await ids());
    const p = await ctx.newPage();
    const id = (await ids()).find((i) => !before.has(i));
    assert.ok(id, "found the new tab");
    await p.goto(url);
    return { p, id };
  }

  await step("popup says when X's page changed and Xhandy can't find posts, with a report to copy", async () => {
    // A timeline where X changed post permalinks so Xhandy finds no posts on it.
    const blind = LAYOUT === "modern"
      ? fixture
          .replace(/<a data-base-ui-tooltip-trigger href="\/(\w+)\/status\/(\d+)">[^<]*<\/a>/g, '<a href="/$1/post/$2">link</a> <time></time>')
          .replace(/\/status\/\d+\/analytics/g, "/post/0/analytics")
      : fixture.replace(/<a href="\/(\w+)\/status\/(\d+)"><time id="([^"]+)"><\/time><\/a>/g, '<a href="/$1/status/$2">link</a> <time id="$3"></time>');
    assert.notStrictEqual(blind, fixture);
    const blindUrl = /^https:\/\/x\.com\/home\?blind$/;
    await ctx.route(blindUrl, (r) => r.fulfill({ status: 200, contentType: "text/html", body: blind }));
    let ext, x, normal;
    try {
      ext = await ctx.newPage();
      await ext.goto(`chrome-extension://${extId}/src/options/options.html`);
      x = await openTab(ext, "https://x.com/home?blind");
      normal = await openTab(ext, "https://x.com/home");
      await normal.p.waitForSelector("#fresh .xh-badge", { timeout: 5000 });
      // Only after a while: a page still loading is not "changed".
      const early = await popupFor(x.id);
      try {
        await early.waitForTimeout(300);
        assert.strictEqual(await early.$eval("#diag", (el) => el.hidden), true, "no line in the first seconds");
      } finally {
        await early.close();
      }
      await x.p.waitForTimeout(5200);
      // A page where posts are found shows no such line.
      const ok = await popupFor(normal.id);
      try {
        await ok.waitForTimeout(300);
        assert.strictEqual(await ok.$eval("#diag", (el) => el.hidden), true, "no line while posts are found");
      } finally {
        await ok.close();
      }
      for (const lang of ["en", "zh"]) {
        await updateSettings({ lang });
        const p = await popupFor(x.id);
        try {
          await p.waitForSelector("#diag:not([hidden])", { timeout: 3000 });
          const text = await p.textContent("#diag-text");
          if (lang === "en") assert.match(text, /X's page changed and Xhandy can't find the posts on it\. .*@JackHuang47/);
          else assert.match(text, /X 的页面改了，Xhandy 找不到上面的帖子。.*@JackHuang47/);
          assert.strictEqual(await p.getAttribute("#diag-text a", "href"), "https://x.com/JackHuang47");
          assert.strictEqual(await p.textContent("#diag-copy"), lang === "en" ? "Copy report" : "复制报告");
          const report = await p.textContent("#diag-report");
          assert.match(report, /start: time/);
          assert.match(report, /#1 up: /);
          for (const secret of ["alice", "bob", "/status/", "fresh post"]) assert.ok(!report.includes(secret), "report has " + secret);
          // Copying asks nothing of X's page and clicks nothing there.
          await p.click("#diag-copy");
          await p.waitForFunction(() => ["Copied", "已复制"].includes(document.getElementById("diag-copy").textContent) || document.querySelector("#diag details").open, null, { timeout: 3000 });
        } finally {
          await p.close();
        }
      }
    } finally {
      await updateSettings({ lang: "en" });
      await x?.p?.close();
      await normal?.p?.close();
      await ext?.close();
      await ctx.unroute(blindUrl);
    }
  });

  await step("popup links to the author's X account at the bottom, in both languages", async () => {
    const p = await ctx.newPage();
    try {
      for (const [lang, text] of [["zh", "有问题或建议？在 X 上找我 @JackHuang47"], ["en", "Questions or ideas? Find me on X: @JackHuang47"]]) {
        await updateSettings({ lang });
        await p.goto(`chrome-extension://${extId}/src/popup/popup.html`);
        await p.waitForSelector("#contact a");
        assert.strictEqual((await p.textContent("#contact")).trim(), text);
        const a = await p.$eval("#contact a", (el) => ({ href: el.getAttribute("href"), target: el.target, rel: el.rel, text: el.textContent }));
        assert.deepStrictEqual({ href: a.href, target: a.target, rel: a.rel, text: a.text }, { href: "https://x.com/JackHuang47", target: "_blank", rel: "noopener", text: "@JackHuang47" });
        // The last thing in the popup, right under "Data stays in this browser."
        assert.strictEqual(await p.evaluate(() => document.querySelector(".pop-footer").nextElementSibling?.id), "contact");
        // Reachable with the keyboard.
        assert.strictEqual(await p.evaluate(() => { document.querySelector("#contact a").focus(); return document.activeElement === document.querySelector("#contact a"); }), true);
      }
    } finally {
      await updateSettings({ lang: "auto" });
      await p.close();
    }
  });

  await step("popup asks for a store rating after three active days, once", async () => {
    const savedDays = await storedPart("days");
    const p = await ctx.newPage();
    const storeUrl = "https://chromewebstore.google.com/detail/ddchjfknionekeplnehokjbngoeccaan/reviews";
    try {
      const day = { likes: 1, replies: 0, posts: 0, seconds: 60 };
      const open = () => p.goto(`chrome-extension://${extId}/src/popup/popup.html`).then(() => p.waitForSelector("#contact a"));
      // Really on screen, not just without the hidden attribute (the line's own display: flex once beat hidden).
      const shown = () => p.evaluate(() => {
        const el = document.getElementById("rate");
        return getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0;
      });
      await updateSettings({ lang: "en", rateAskDone: false });
      // Two active days and one day with only time on X: not yet.
      await setStoredPart("days", { "2026-12-01": day, "2026-12-02": day, "2026-12-03": { likes: 0, replies: 0, posts: 0, seconds: 900 } });
      await open();
      assert.strictEqual(await shown(), false, "no rating line before three active days");
      await setStoredPart("days", { "2026-12-01": day, "2026-12-02": day, "2026-12-03": { ...day, replies: 2 } });
      for (const [lang, text, link, close] of [
        ["zh", "Xhandy 好用吗？在商店打个分，能帮别人找到它。", "去评分", "不再显示"],
        ["en", "Finding Xhandy useful? A rating helps others find it.", "Rate it", "Don't show again"],
      ]) {
        await updateSettings({ lang });
        await open();
        assert.strictEqual(await shown(), true, `rating line shows in ${lang}`);
        assert.strictEqual((await p.textContent("#rate span")).trim(), text);
        const a = await p.$eval("#rate-link", (el) => ({ href: el.getAttribute("href"), target: el.target, rel: el.rel, text: el.textContent.trim() }));
        assert.deepStrictEqual(a, { href: storeUrl, target: "_blank", rel: "noopener", text: link });
        assert.strictEqual(await p.getAttribute("#rate-close", "aria-label"), close);
        assert.strictEqual(await p.evaluate(() => document.body.scrollWidth <= document.body.clientWidth), true, `popup fits width in ${lang}`);
      }
      // Closing it hides it for good.
      await p.click("#rate-close");
      assert.strictEqual(await shown(), false);
      assert.strictEqual((await storedPart("settings")).rateAskDone, true);
      await open();
      assert.strictEqual(await shown(), false, "closed rating line stays closed");
      // Opening the store link also counts as done. The test stops the navigation itself: Chrome treats the
      // Web Store as a special page and the test browser closes on it.
      await updateSettings({ rateAskDone: false });
      await open();
      await p.evaluate(() => {
        const a = document.getElementById("rate-link");
        a.addEventListener("click", (e) => e.preventDefault());
        a.click();
      });
      assert.strictEqual(await shown(), false);
      let done = false;
      for (let i = 0; i < 20 && !done; i++) {
        done = (await storedPart("settings")).rateAskDone === true;
        if (!done) await new Promise((r) => setTimeout(r, 100));
      }
      assert.strictEqual(done, true, "opening the store link marks the rating line done");
    } finally {
      await setStoredPart("days", savedDays || {});
      await updateSettings({ lang: "auto", rateAskDone: true });
      await p.close();
    }
  });

  await step("signed-out popup privacy line shows sign-in link and opens options at #ai", async () => {
    const p = await ctx.newPage();
    let optPage;
    try {
      await updateSettings({ lang: "en", aiEnabled: false });
      await p.goto(`chrome-extension://${extId}/src/options/options.html`);
      await p.evaluate(() => chrome.storage.local.remove("xh:account"));

      for (const [lang, linkText, fullText] of [
        [
          "zh",
          "登录 xhandy.app",
          "默认不联网。可选：登录 xhandy.app，每月免费 30 次云端 AI 草稿。开启 AI 后只使用你选的服务商或 Xhandy 云端。",
        ],
        [
          "en",
          "sign in to xhandy.app",
          "Offline by default. Optional: sign in to xhandy.app for 30 free cloud AI drafts a month. Enabled AI uses only the provider you choose or Xhandy Cloud.",
        ],
      ]) {
        await updateSettings({ lang });
        await p.goto(`chrome-extension://${extId}/src/popup/popup.html`);
        await p.waitForSelector("#pop-data a", { timeout: 3000 });
        assert.strictEqual((await p.textContent("#pop-data")).trim(), fullText);
        assert.strictEqual((await p.textContent("#pop-data a")).trim(), linkText);
        assert.strictEqual(await p.getAttribute("#pop-data a", "href"), `chrome-extension://${extId}/src/options/options.html#ai`);
        assert.strictEqual(await p.$("#cloud-hint"), null);
        assert.strictEqual(
          await p.evaluate(() => {
            const a = document.querySelector("#pop-data a");
            a.focus();
            return document.activeElement === a;
          }),
          true
        );
        assert.strictEqual(
          await p.evaluate(() => document.body.scrollWidth <= document.body.clientWidth),
          true,
          `popup must fit width without horizontal scroll in ${lang}`
        );
      }

      const newTab = ctx.waitForEvent("page");
      await p.click("#pop-data a");
      optPage = await newTab;
      await optPage.waitForSelector("#sec-ai:not([hidden])", { timeout: 5000 });
      assert.strictEqual(optPage.url(), `chrome-extension://${extId}/src/options/options.html#ai`);
    } finally {
      await updateSettings({ lang: "auto" });
      await optPage?.close();
      await p.close();
    }
  });

  if (LAYOUT === "modern") {
    await step("modern: home shows exact visible heat and preserved mutuals for the outer post", async () => {
      await updateSettings({ lang: "en", showAge: true, showHeat: true, showRel: true });
      const t = Date.now();
      await setStoredPart("rel", {
        modernfriend: { f: true, fb: true, t },
        me_test: { f: true, fb: true, t },
      });
      await page.goto("https://x.com/home?layout=modern");
      await page.waitForSelector("#modern .xh-rel-mutual", { timeout: 4000 });
      await page.waitForSelector("#modern .xh-hot", { timeout: 5000 });
      assert.strictEqual(await page.locator("#modern .xh-badge").count(), 1);
      assert.match(await page.locator("#modern .xh-rel-mutual").innerText(), /mutual/);
      assert.strictEqual(await page.locator("#quoted .xh-badge").count(), 0);
      await page.waitForSelector("#modern-own .xh-age", { timeout: 5000 });
      assert.strictEqual(await page.locator("#modern-own .xh-rel-mutual").count(), 0);
      assert.strictEqual(await page.locator("#no-permalink .xh-badge").count(), 0);

      await updateSettings({ showRel: false });
      await page.locator("#modern .xh-rel-mutual").waitFor({ state: "detached", timeout: 5000 });
      assert.strictEqual(await page.locator("#modern .xh-hot").count(), 1);
      await updateSettings({ showRel: true });
    });

    await step("modern: manual like, unlike, and reply update interaction counts and post tint", async () => {
      await updateSettings({ showTint: true, showSeen: true, showInbound: true });
      const t = Date.now();
      await setStoredPart("people", {
        modernfriend: { likes: 0, replies: 0, last: 0, in: { likes: 4, replies: 0, quotes: 0, mentions: 0, last: t } },
      });
      const like = page.locator("#modern-like");
      await like.click();
      await page.locator("#modern[data-xh-tint]").waitFor({ timeout: 5000 });
      assert.match(await page.locator("#modern").evaluate((e) => getComputedStyle(e).backgroundImage), /linear-gradient/);
      assert.strictEqual((await storedPart("people")).modernfriend.likes, 1);

      await like.click();
      await page.locator("#modern[data-xh-tint]").waitFor({ state: "detached", timeout: 5000 });
      assert.strictEqual((await storedPart("people")).modernfriend.likes, 0);

      await page.locator("#modern-wrapper").press("l");
      await page.locator("#modern[data-xh-tint]").waitFor({ timeout: 5000 });
      assert.strictEqual((await storedPart("people")).modernfriend.likes, 1);
      await page.locator("#modern-wrapper").press("l");
      await page.locator("#modern[data-xh-tint]").waitFor({ state: "detached", timeout: 5000 });

      await page.locator("#modern-reply").click();
      const draft = "A modern reply for the original post";
      await page.locator("#compose textarea").fill(draft);
      // X's own send button: the composer now also holds Xhandy's AI draft button.
      await page.locator('#compose button[data-slot="xds-button"]').click();
      await page.locator("#modern[data-xh-tint]").waitFor({ timeout: 5000 });
      assert.strictEqual((await storedPart("people")).modernfriend.replies, 1);
      assert.strictEqual((await storedSent()).at(-1).text, draft);
    });

    await step("modern: own reply listed before its parent in one payload still lands in reply review with pt/pf/mf", async () => {
      await updateSettings({ review: true });
      await setStoredPart("mine", {});
      await setStoredPart("replied", {});
      await setStoredPart("people", {});
      await setStoredPart("inSeen", {});
      await setStoredPart("relMeta", { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, t: 0 } });
      await page.goto("https://x.com/home?layout=modern-preload");
      const options = await ctx.newPage();
      try {
        await options.goto(`chrome-extension://${extId}/src/options/options.html`);
        await evalUntil(options, async () => {
          const saved = await chrome.storage.local.get(["xh:mine", "xh:replied", "xh:people", "xh:relMeta"]);
          return saved["xh:mine"]?.["1001"]?.v === 320 &&
            saved["xh:replied"]?.["1002"] === 1795505000123 &&
            saved["xh:people"]?.modernfriend?.in?.replies === 1 &&
            saved["xh:relMeta"]?.me?.followers === 100;
        }, null, 16000);
        const stored = await options.evaluate(() => chrome.storage.local.get("xh:mine"));
        assert.deepStrictEqual(
          Object.fromEntries(Object.entries(stored["xh:mine"]["1001"]).filter(([k]) => ["k", "v", "l", "r", "pt", "pf", "mf"].includes(k))),
          { k: "r", v: 320, l: 9, r: 3, pt: 1795504800123, pf: 500, mf: 100 }
        );
      } finally {
        await options.close();
      }
    });

    await step("modern: preload script streamed in two chunks after DOMContentLoaded is still read", async () => {
      await updateSettings({ review: true });
      await setStoredPart("mine", {});
      await setStoredPart("replied", {});
      await setStoredPart("people", {});
      await setStoredPart("inSeen", {});
      await setStoredPart("relMeta", { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, t: 0 } });
      // Executing the truncated first half on insertion produces an expected SyntaxError;
      // exclude only that expected SyntaxError and fail on any other pageerror.
      const unexpectedErrors = [];
      const onErr = (e) => {
        if (e.name === "SyntaxError" || /SyntaxError|Invalid or unexpected token|Unexpected end of input/.test(e.message)) return;
        unexpectedErrors.push(e.message);
      };
      page.on("pageerror", onErr);
      let options;
      try {
        await page.goto("https://x.com/home?layout=modern-preload-chunked");
        options = await ctx.newPage();
        await options.goto(`chrome-extension://${extId}/src/options/options.html`);
        await evalUntil(options, async () => {
          const saved = await chrome.storage.local.get(["xh:mine", "xh:replied", "xh:people", "xh:relMeta"]);
          return saved["xh:mine"]?.["1001"]?.v === 320 &&
            saved["xh:replied"]?.["1002"] === 1795505000123 &&
            saved["xh:people"]?.modernfriend?.in?.replies === 1 &&
            saved["xh:relMeta"]?.me?.followers === 100;
        }, null, 16000);
        assert.deepStrictEqual(unexpectedErrors, []);
      } finally {
        page.off("pageerror", onErr);
        await options?.close();
      }
    });

    await step("modern: broken and non-JSON requestId scripts are ignored without page errors while valid preload data is still read", async () => {
      // pageerror catches uncaught errors in the page's MAIN world (including src/page-hook.js);
      // console "error" also captures error logs from the extension's isolated world (content scripts).
      const errors = [];
      const consoleErrors = [];
      const onErr = (e) => errors.push(e.message);
      const onConsole = (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      };
      page.on("pageerror", onErr);
      page.on("console", onConsole);
      let options;
      try {
        await updateSettings({ review: true });
        await setStoredPart("mine", {});
        await setStoredPart("replied", {});
        await setStoredPart("people", {});
        await setStoredPart("inSeen", {});
        await setStoredPart("relMeta", { last: 0, scan: 0, me: { handle: null, followers: 0, id: null, t: 0 } });
        await page.goto("https://x.com/home?layout=modern-bad-preload");
        await page.waitForSelector("#modern .xh-badge", { timeout: 5000 });
        options = await ctx.newPage();
        await options.goto(`chrome-extension://${extId}/src/options/options.html`);
        await evalUntil(options, async () => {
          const saved = await chrome.storage.local.get("xh:mine");
          return saved["xh:mine"]?.["1001"]?.v === 320;
        }, null, 16000);
        assert.deepStrictEqual(errors, []);
        assert.deepStrictEqual(consoleErrors, []);
        const mine = (await options.evaluate(() => chrome.storage.local.get("xh:mine")))["xh:mine"];
        assert.strictEqual(mine?.["1001"]?.v, 320);
      } finally {
        page.off("pageerror", onErr);
        page.off("console", onConsole);
        await options?.close();
      }
    });

    await step("modern: reloading notifications twice does not raise inbound counts", async () => {
      modernNotifLoad = 0;
      await setStoredPart("people", {});
      await setStoredPart("inSeen", {});
      await page.goto("https://x.com/notifications");
      const options = await ctx.newPage();
      try {
        await options.goto(`chrome-extension://${extId}/src/options/options.html`);
        const readInbound = () => options.evaluate(async () => {
          const people = (await chrome.storage.local.get("xh:people"))["xh:people"] || {};
          const out = {};
          for (const [h, rec] of Object.entries(people)) {
            if (h === "probe_preload" || h === "probe_fetch") continue;
            if (rec?.in) {
              out[h] = {
                likes: rec.in.likes || 0,
                replies: rec.in.replies || 0,
                quotes: rec.in.quotes || 0,
                mentions: rec.in.mentions || 0,
              };
            }
          }
          return out;
        });
        // Current src/content.js writes every newly seen inbound key (L:<likerId>:<postId>) into
        // xh:inSeen in the same flushInbound store.update(["people", "inSeen"], ...) batch as
        // xh:people (on old layouts too), and skips keys already in xh:inSeen. Each /notifications
        // load appends one fresh modern like to both preload and NotificationsTimeline, so waiting
        // for those two keys in xh:inSeen proves both payloads of this load were processed and fails
        // on unadapted src/ instead of mistaking unchanged pre-reload counts for stability.
        const waitProcessed = async (load, timeoutMs = 15000) => {
          const keys = [`L:801:${8000 + load}`, `L:802:${8100 + load}`];
          await evalUntil(options, async (expected) => {
            const seen = (await chrome.storage.local.get("xh:inSeen"))["xh:inSeen"] || {};
            return expected.every((k) => typeof seen[k] === "number");
          }, keys, timeoutMs);
        };
        const waitStableInbound = async (timeoutMs = 20000) => {
          const deadline = Date.now() + timeoutMs;
          let prev = JSON.stringify(await readInbound());
          let stableSince = Date.now();
          let stableReads = 0;
          while (Date.now() < deadline) {
            const delay = Math.min(1000, Math.max(0, deadline - Date.now()));
            await new Promise((r) => setTimeout(r, delay));
            const curObj = await readInbound();
            const cur = JSON.stringify(curObj);
            if (cur === prev) {
              stableReads++;
              if (stableReads >= 3 && Date.now() - stableSince >= 3000) return curObj;
            } else {
              prev = cur;
              stableSince = Date.now();
              stableReads = 0;
            }
          }
          throw new Error(`inbound counts did not stabilize within ${timeoutMs} ms: ${prev}`);
        };
        await waitProcessed(1);
        const first = await waitStableInbound(20000);
        assert.strictEqual(first.liker_bob?.likes, 1);
        assert.strictEqual(first.liker_carol?.likes, 2);
        assert.strictEqual(first.replier_frank?.replies, 1);
        assert.strictEqual(first.replier_grace?.replies, 1);

        // Reload twice: wait for each load's preload + fetch signal before checking stability.
        await page.reload();
        await waitProcessed(2);
        assert.deepStrictEqual(await waitStableInbound(20000), first);
        await page.reload();
        await waitProcessed(3);
        const after = await waitStableInbound(20000);
        assert.deepStrictEqual(after, first);
      } finally {
        await options.close();
      }
    });

    await step("modern: detail page shows one badge on the focal post and none on its quote", async () => {
      await updateSettings({ showRel: true, lang: "en" });
      await setStoredPart("rel", { modernfriend: { f: true, fb: true, t: Date.now() } });
      await page.goto("https://x.com/modernfriend/status/2000000000000000000");
      const badge = page.locator('#modern-focal .xh-badge[data-post="2000000000000000000"]');
      await badge.locator(".xh-rel-mutual").waitFor({ timeout: 5000 });
      // Wait for queueFit's rAF check before asserting inline placement.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      assert.strictEqual(await page.locator("#modern-focal .xh-badge").count(), 1);
      assert.strictEqual(await page.locator("#modern-detail-quote .xh-badge").count(), 0);
      assert.match(await badge.locator(".xh-rel-mutual").innerText(), /mutual/);
      const placement = await page.evaluate(() => {
        const b = document.querySelector("#modern-focal .xh-badge");
        const link = document.querySelector('#modern-focal a[data-status][aria-current]');
        const host = link && (link.closest(".x-middot-group") || link.parentElement);
        return {
          inNameRow: !!host && b.parentElement === host,
          hasRowClass: b.classList.contains("xh-badge-row"),
        };
      });
      assert.deepStrictEqual(placement, { inNameRow: true, hasRowClass: false });
    });

    await step("modern: profiles show Notes and Top posts, and the assistant only focuses Follow", async () => {
      await updateSettings({ localNotes: true, topPosts: true });
      await setStoredPart("rel", { modernfriend: { f: false, fb: false, t: Date.now() } });
      await page.goto("https://x.com/home?layout=modern");
      await page.locator("#modern-wrapper").press("Shift+F");
      await page.waitForURL("https://x.com/modernfriend", { timeout: 5000 });
      await page.waitForSelector('button[aria-label="Follow @modernfriend"].xh-follow-focus', { timeout: 5000 });
      assert.strictEqual(await page.evaluate(() => window.profileFollowClicks), 0);
      await page.keyboard.press("Escape");
      await page.locator("button.xh-note-btn").click();
      await page.waitForSelector("div.xh-note", { timeout: 5000 });
      await page.keyboard.press("Escape");
      await page.locator("button.xh-top").click();
      await page.waitForURL((url) => url.pathname === "/search" && url.searchParams.get("q").includes("from:modernfriend"), { timeout: 5000 });
    });
  }
} finally {
  await cleanup();
}
process.exit(failed ? 1 : 0);
