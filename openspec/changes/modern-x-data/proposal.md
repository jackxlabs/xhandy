# Proposal

## Why
X is moving pages to a new data format. 0.7.1 fixed how Xhandy finds posts on the page, but `src/page-hook.js` still reads only the old GraphQL fields (`legacy.full_text`, `legacy.created_at`, `legacy.reply_count`, `in_reply_to_*`, `viewer_v2`, ...). On new pages views, replies, likes, reply review, reverse interactions and "who am I" can stay empty. We never had a real sample of the new format.

A user (GitHub `ffcclabs`) fixed this on his own fork: branch `xhandy/v0.7.0.9`, commit `9e025c8` (2026-11-26, based on v0.7.0, MIT). He agreed that we port it and credit him (Jack, 2026-11-26). His fixtures are the first real-shape samples we have.

## What Changes
Port the data-format part of `9e025c8` onto main (0.9.0), adapted to the code that changed since 0.7.0 (0.7.1 post detection and the FavoriteTweet XHR wrapper, AI drafts):
- **Post fields:** read text from `note_tweet`, `details.full_text` or `legacy.full_text` with `display_text_range`; time from `details.created_at_ms` or `legacy.created_at`; counts from `counts.*` or `legacy.*`; reply target from `reply_to_results` / `reply_to_user_results` or `legacy.in_reply_to_*`; author followers from `relationship_counts` or `legacy.followers_count`; quotes from `quoted_tweet_results` or `quoted_status_result`; mentions from `mention_entities` or `legacy.entities.user_mentions`; user and tweet results under `id_results`; notification icon from `icon` or `notification_icon`. Old fields keep working.
- **Viewer:** `data.viewer` as well as `data.viewer_v2`; `window.__INITIAL_DATA__.viewerId` / `viewerScreenName` as a fallback; the profile link selector also matches `nav a[aria-label="Profile" | "个人资料" | "個人資料"]`.
- **First-page data:** X embeds the first GraphQL payloads as JSON strings inside inline scripts. Read them with `JSON.parse` only (never execute page code), from inline scripts present at start and added until `load`, each script once; then stop observing.
- **Merging:** a post seen twice merges fields instead of replacing (`{...old, ...new}`).
- **Friendship requests:** the fetch/XHR wrappers also pass friendship responses that the new pages use (`FRIENDSHIP` pattern), still read-only.
- **Tests:** his fixtures `test/fixtures/modern-post-data.json`, `modern-timeline.html` and `test/modern-data.test.js`, plus e2e on a new "modern" page variant alongside old/a/b/c.

Credit: every commit of this change carries `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>`; README credits section and the release notes thank him.

### Out of scope
- His time-tracking feature (separate change `time-breakdown`).
- Any new request to X: the hook still only reads responses X already sends.
- The version bump to 0.7.0.9 (we ship as 0.9.0).

## Impact
- `src/page-hook.js` (field readers, preload reader, viewer), `src/content.js` only where it consumes the new fields, `test/` (fixtures, unit, e2e variant), `README.md` (credits), `openspec/config.yaml` rule on allowed page-hook wrappers (add the preload reader: inline-script text, JSON.parse only, stops at `load`).
