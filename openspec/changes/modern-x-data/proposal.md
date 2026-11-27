# Proposal

## Why
X is rolling out a new page format. On it, timeline posts have no `<time>` element (the permalink is `<a href="/handle/status/id">12分钟</a>`), the composer is a `<textarea>` instead of Draft.js, buttons and follow buttons lost their `data-testid`s, a focused post is a `div[role=link]` wrapping the article, and the GraphQL data uses new fields and arrives partly inside inline scripts of the first page. 0.7.1 finds posts by `a[href*="/status/"] time`, so on new pages Xhandy can find **zero posts**: no badges, the popup says X changed, reply counting, duplicate warnings, AI drafts and reply review stop. This is the most likely cause of the user report "can't see the list" after 0.7.1.

A user (GitHub `ffcclabs`) fixed all of this on his fork: branch `xhandy/v0.7.0.9`, commit `9e025c8` (2026-11-26, based on v0.7.0, MIT), with the first real-shape fixtures we have. He agreed we port it and credit him (Jack, 2026-11-26).

Adversarial review (Gemini Carbon, 2026-11-26) of the first draft found that it ported only the data fields and would have left new pages broken; this version ports the whole adaptation and fixes the problems found in his code. Decisions are CEO's.

## What Changes
Port his adaptation onto main (0.9.0), merged with what changed since 0.7.0 (0.7.1 post detection and FavoriteTweet XHR wrapper, AI drafts, cloud):
- **Finding posts:** `src/lib/posts.js` also matches status permalinks without `<time>` (excluding analytics, photo, video, quote boxes and notification links); `tweetInfo()` takes the time from the page hook's post times, then from the post id (snowflake: `(id >> 22) + 1288834974657`). A focused `div[role=link]` wrapping one post counts as that post (j/k shortcuts).
- **Composer and buttons:** selectors for the `<textarea>` composer, `xds-button` send and reply buttons, `/compose/post?in_reply_to=` links, follow/unfollow buttons by `aria-label` (`Follow @x`, `关注 @x`, `跟隨 @x`), profile link via `nav a[aria-label=...]`. `composerText()` reads `value` on a textarea. AI drafts on a textarea fill through `execCommand('insertText')` at the selection (a native edit, not a fake paste), so the "click to copy, Ctrl+V" fallback is needed only on Draft.js.
- **Data fields:** old and new fields for text, time, counts, reply target, quotes, mentions, followers, `id_results`, `icon`, `data.viewer`, `window.__INITIAL_DATA__.viewerId/viewerScreenName` (read only).
- **First-page data:** read GraphQL payloads that X embeds as JSON strings in inline scripts, with `JSON.parse` only. Fixed against his version: a script still being streamed is re-read when it grows (track the scanned length, final sweep at `DOMContentLoaded`); stop observing at `DOMContentLoaded` plus a 10 s safety timeout; skip scripts over 2 MB and string literals over 1 MB; clear the hook's buffer after 30 s if the content script never becomes ready.
- **Ordering:** `xh-ready` fires after the store has loaded; the viewer is processed before posts; post times and followers are recorded in a first pass before own replies; `flushInbound` re-checks `inSeen` inside the store update so preload + request (or two tabs) never double-count. 0.7.1's like body (`l`, `body`) is kept in `emit()`; `onLiked()` resolves the author through the new post finder and a post-author map from the hook.
- **Merging:** a post seen twice merges only defined, non-empty fields. The viewer goes as its own `me` field on the relations payload (validated), not as a fake entry in the relations list.
- **Small:** `recordReplied()` keeps the post time and skips no-op writes.
- **Disclosure:** PRIVACY.md and README (both languages) say the hook also reads data X embeds in the first page and the viewer id from the page; `openspec/config.yaml` lists the inline-script reader and the `__INITIAL_DATA__` read as allowed.
- **Tests:** a full **modern** e2e layout (all steps, like old/a/b/c), built from his fixtures, with modern `CreateTweet` mocks; unit tests for streamed scripts, preload + request de-duplication, snowflake time, field merging.

Credit: every commit carries `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>`; README credits and the 0.9.0 release notes thank him.

### Out of scope
- His time tracking (change `time-breakdown`).
- Any new request to X; the hook only reads what X already sends or embeds.

## Impact
`src/lib/posts.js`, `src/content.js`, `src/page-hook.js`, `src/lib/ai-composer.js`, `src/lib/store.js` (relations `me`), `test/` (fixtures, unit, modern e2e layout, CreateTweet mocks), `PRIVACY.md`, `README.md`, `openspec/config.yaml`.
