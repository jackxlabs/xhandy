# Proposal

## Why

Replying early to a post that is taking off is one of the few things that reliably brings new people to a
small account, and studying what takes off is how people learn to write for X. Xhandy already colours a
post's age chip by views per hour, but the moment the user scrolls on, the post is gone. Users ask "what was
that post that was blowing up an hour ago?" and "what is doing well among the people I follow?".

Xhandy can answer both from posts the user has already scrolled past, without any server reading X for them:
keep the fastest-growing ones for a few days, in two lists.

This change builds on `saved-posts` (post text and display name reach the content script).

## What Changes

- While the user browses X, every original post shown on the page (not replies, not ads, not the user's own)
  whose views per hour reach the user's "warm" heat threshold (default 1000/h, the existing setting) is kept
  as a hot post: id, author handle and name, text (600 characters), posted at, views, likes, replies, views
  per hour and when it was last seen. Seeing the post again refreshes its numbers.
- Hot posts are kept for 7 days after they were last seen, at most 300; when over, the slowest go first.
- A new side panel view, "Hot posts / 热帖", opened with `Alt+T` or from the toolbar popup, with two tabs:
  "Seen by me / 我刷到的" (all hot posts) and "From people I follow / 我关注的人的" (only authors Xhandy knows
  the user follows). Both sort by views per hour, fastest first; the search box filters by text, handle or
  name. Rows link to the post and show views per hour, age and counts.
- A feature switch "Hot posts / 热帖" (on by default) and a "Clear hot posts" button. Export, import and
  "clear all data" include hot posts.

## Capabilities

### New Capabilities
- `hot-posts`: which posts are kept as hot, for how long, and how they are shown.

### Modified Capabilities
<!-- None. The `side-panel` requirements apply to the new view unchanged; the switch joins the
`feature-settings` section, stated in the `hot-posts` spec. -->

## Out of scope

- Any reading of X beyond what the user scrolls past: no server-side collection, no background requests, no
  "trending" or search timelines opened for the user, no auto scroll.
- Posts X sent but never showed on the page (prefetched further down the timeline).
- Replies and the user's own posts (own posts are in the review panel).
- Alerts or notifications when something gets hot, and any reply prompt or AI draft from the list.
- Topic grouping, scores beyond views per hour, sync, and access from the user's own AI tools (later
  changes).

## How the rules are kept

- **Never acts for the user**: the view only lists links; replying, liking or quoting stays by hand on X.
- **Offline**: no request is added; data comes from responses X sends the page, already read for the heat
  chip. The page hook only adds a flag for promoted posts from the same response.
- **Storage**: a new part `xh:hot` in `chrome.storage.local`, bounded to 300 posts and 7 days, with a
  default and no conversion. README "Privacy" and PRIVACY.md say that the text of fast-growing posts the user
  scrolled past is stored locally for up to 7 days and how to clear it.
- **Not bot-like**: nothing new happens on X.

## Impact

- `src/page-hook.js` (`collectPosts` marks promoted posts), `src/lib/store.js` (`DEFAULTS.hot`, `cleanHot`),
  `src/content.js` (collect on decorate, batched writes, panel view, shortcut), `src/popup/`, `src/options/`.
- `src/locales/en.js`, `src/locales/zh.js`, `README.md`, `PRIVACY.md`, `openspec/config.yaml` (parts list).
- Tests: `test/page-hook*.test.js`, `test/store.test.js`, fixtures with a promoted post, `test/e2e.mjs`.
