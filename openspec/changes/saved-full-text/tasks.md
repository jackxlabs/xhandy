# Tasks

## 1. Confirm X's shapes

- [x] 1.1 Check X's stated maximum post length (help page) and set the whole-text cap to it if it is not
  25,000. Verify: design.md "What X sends" names the page and date.
- [ ] 1.2 New page body: Jack runs `openspec/changes/saved-posts/probe-article.js` once his account is on X's
  new page and opens an article. Record in design.md the operation or response that carries the body and its
  field path (no real text). Verify: design.md updated; if no response carries it, write that the new page
  keeps the card only and close the task.

## 2. Page hook

- [x] 2.1 `collectPosts`: `full` (whole text when longer than 600, cut at 25,000) and `article` card (own
  article only, cover address must start with `https://pbs.twimg.com/`). Verify: unit tests with invented
  fixtures on old and new fields: long note tweet gives `text` 600 and `full`, short post has no `full`,
  article card read, quoted article not read for the quoting post, bad cover address dropped.
- [x] 2.2 `collectArticleBody` for `TweetDetail` into payload field `ab` (kinds, caps of 100,000 characters
  and 3,000 blocks, styles and entities dropped). Verify: unit tests: invented 3-block body, unknown kind
  becomes `p`, atomic block becomes `media` without text, over-cap body cut, timeline responses give no `ab`.
- [ ] 2.3 Body on the new page, only if 1.2 found its source. Verify: unit test with an invented response in
  the recorded shape.

## 3. Store

- [x] 3.1 `src/lib/store.js`: `a` in `cleanSavedRecord`; key `xh:savedFull` (outside `PARTS`, no default), `cleanSavedFull`
  (drops ids not in `saved`), budget trim by oldest `s`, export, `replaceAll`, clear and reset in one write.
  Verify: `test/store.test.js`: valid entry kept, each invalid field dropped, orphan dropped, budget trim
  order keeps previews, pre-change export imports, round trip, reset empties both.
- [x] 3.2 Measure a write of a 12 MB `xh:savedFull` from the content script in the e2e browser. Verify: time
  recorded in design.md; under 200 ms, or the budget lowered until it is.

## 4. Content script and UI

- [x] 4.1 `longTexts` (200) and `recentBodies` (5) memory maps; queue whole text and body on save, on `ab`
  for a saved id, and on `full` for a saved id without it; removal deletes both; clearing rules as in
  `saved-posts`. Verify: e2e with invented fixtures: bookmark a long post keeps the whole text; open then
  bookmark an article keeps the body; bookmark then open keeps the body; removal removes it; clear during a
  queued body write leaves nothing; "extension never clicks anything by itself" passes unchanged.
- [x] 4.2 Row for articles (title, "Article" label, search on title and summary) and the budget line in
  settings (with the "opened on X once" note), English and Chinese; "Clear saved posts" through
  `store.clearSaved()`. Verify: e2e: article row shows the title and label; settings shows the budget line and
  Clear saved posts empties the whole texts.

## 5. Docs and release checks

- [x] 5.1 README (Privacy, 中文说明), PRIVACY.md, `openspec/config.yaml` parts list; check whether
  xhandy.app's privacy page describes what the extension keeps locally and update it if so (xhandy-web
  repository). Verify: reread against proposal.md "How the rules are kept"; `npm test` and e2e counts, one
  layout at a time.
- [ ] 5.2 Manual check on real X (old and new page): bookmark a long post and an article, open the article,
  export, check the export holds the whole text and (old page) the body. Verify: Jack confirms.

## Done (ceo-27, 2026-12-10)

- 1.1: 25,000 from "About X Premium" (design.md). 3.2: 4,000,000 was over the 200 ms target, budget is
  2,000,000 (numbers in design.md).
- Clear during a queued body write: unit test "updateSavedFull sweeps what it wrote when a clear lands between
  its read and its write" (store.test.js) rather than e2e; the queue is also dropped with the saved queue.
- 5.1: README, PRIVACY.md, config.yaml done. xhandy.app's privacy page lists what the extension keeps locally
  but not saved or hot posts yet (neither is released): add saved posts, their whole texts and hot posts there
  in the release that ships this library.

- Codex cross-review, four rounds (reports in ceo-27's scratchpad, `review-full-r*/report.json`): round 1 one
  must-fix (an X tab's prepared write overwrote an import) and one should-fix (whole text left behind at the
  3,000-save cap); round 2 three must-fix (a skipped save batch still queued with a fresh time; an Options
  fallback around the worker queue; an import putting whole texts back after a clear) and one should-fix (the
  settings e2e step checked an empty library); round 3 ready, two should-fix (mark only what the worker kept;
  tests for the worker's entry points); round 4 ready. All fixed except round 4's one should-fix, not done: a
  test of how the content script handles the worker's answer (`kept`, `fullGen`) needs a content-script
  harness this repository does not have (the same gap as other content-only paths); the seven lines are
  covered by reading and by the e2e steps that store whole texts.

- 5.1 (ceo-28, 2026-12-10): xhandy.app privacy page v14 written and fact-checked (xhandy-web branch `copy/privacy-library` @ `6ab3ec6`, not deployed: deploy with the release that ships this library). The fact check also corrected PRIVACY.md (`2564ee5`).
