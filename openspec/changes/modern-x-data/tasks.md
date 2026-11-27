# Tasks

Branch `feat/contrib-ffcclabs` (worktree `../x-helper-contrib`). Every commit carries `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>`. Old, a, b, c layouts must keep passing after every group.

## 1. Modern e2e layout first
- [x] 1.1 Add `modern` to the e2e layouts from his fixtures (timeline, status, profile, notifications, textarea composer, modern CreateTweet mock). Check: it runs and fails where main is broken (record the failing steps), old/a/b/c unchanged.
  Done: baseline of failing steps in `modern-baseline.md`. Lessons: e2e asserts go through `test/safe-assert.mjs`; run the e2e under a memory cap (a failing assert on a Playwright handle used up all memory).

## 2. Finding posts, composer, buttons
- [ ] 2.1 posts.js without `<time>`, tweetInfo time fallbacks, role=link focus, selectors, textarea `composerText`. Check: modern layout's badge, shortcut, duplicate-warning and reply-count steps pass; unit test for snowflake time.
- [ ] 2.2 AI drafts on textarea via `insertText`. Check: modern layout's AI steps pass, including "extension never clicks anything by itself".

## 3. Data, preload, ordering
- [ ] 3.1 Field readers and viewer (`me` field). Check: his `test/modern-data.test.js`; relations never contain the viewer.
- [ ] 3.2 Preload reader with streaming re-read, caps, DOMContentLoaded stop, buffer timeout. Check: unit tests for a script split in two chunks, a 3 MB script skipped, an unrelated `requestId` script.
- [ ] 3.3 Ordering and de-duplication (xh-ready after load, viewer first, two passes, inSeen re-check, like author). Check: unit or e2e: reloading notifications twice does not raise counts; own reply before its parent in one payload still lands in reply review; likes on modern posts count per author.

## 4. Docs and check
- [ ] 4.1 PRIVACY.md, README (both languages, credits), config.yaml rule, release notes line. Check: `npm test`, `CHROMIUM=/usr/bin/chromium npm run e2e` on old, a, b, c, modern; review.
