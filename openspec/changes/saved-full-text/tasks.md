# Tasks

## 1. Confirm X's shapes

- [ ] 1.1 Check X's stated maximum post length (help page) and set the whole-text cap to it if it is not
  25,000. Verify: design.md "What X sends" names the page and date.
- [ ] 1.2 New page body: Jack runs `openspec/changes/saved-posts/probe-article.js` once his account is on X's
  new page and opens an article. Record in design.md the operation or response that carries the body and its
  field path (no real text). Verify: design.md updated; if no response carries it, write that the new page
  keeps the card only and close the task.

## 2. Page hook

- [ ] 2.1 `collectPosts`: `full` (whole text when longer than 600, cut at 25,000) and `article` card (own
  article only, cover address must start with `https://pbs.twimg.com/`). Verify: unit tests with invented
  fixtures on old and new fields: long note tweet gives `text` 600 and `full`, short post has no `full`,
  article card read, quoted article not read for the quoting post, bad cover address dropped.
- [ ] 2.2 `collectArticleBody` for `TweetDetail` into payload field `ab` (kinds, caps of 100,000 characters
  and 3,000 blocks, styles and entities dropped). Verify: unit tests: invented 3-block body, unknown kind
  becomes `p`, atomic block becomes `media` without text, over-cap body cut, timeline responses give no `ab`.
- [ ] 2.3 Body on the new page, only if 1.2 found its source. Verify: unit test with an invented response in
  the recorded shape.

## 3. Store

- [ ] 3.1 `src/lib/store.js`: `a` in `cleanSavedRecord`; part `savedFull` with `DEFAULTS`, `cleanSavedFull`
  (drops ids not in `saved`), budget trim by oldest `s`, export, `replaceAll`, clear and reset in one write.
  Verify: `test/store.test.js`: valid entry kept, each invalid field dropped, orphan dropped, budget trim
  order keeps previews, pre-change export imports, round trip, reset empties both.
- [ ] 3.2 Measure a write of a 12 MB `xh:savedFull` from the content script in the e2e browser. Verify: time
  recorded in design.md; under 200 ms, or the budget lowered until it is.

## 4. Content script and UI

- [ ] 4.1 `longTexts` (200) and `recentBodies` (5) memory maps; queue whole text and body on save, on `ab`
  for a saved id, and on `full` for a saved id without it; removal deletes both; clearing rules as in
  `saved-posts`. Verify: e2e with invented fixtures: bookmark a long post keeps the whole text; open then
  bookmark an article keeps the body; bookmark then open keeps the body; removal removes it; clear during a
  queued body write leaves nothing; "extension never clicks anything by itself" passes unchanged.
- [ ] 4.2 Row for articles (title, "Article" label, "open once" hint) and the budget line in settings, English
  and Chinese. Verify: e2e: article row shows the title and label; settings shows the budget line.

## 5. Docs and release checks

- [ ] 5.1 README (Privacy, 中文说明), PRIVACY.md, `openspec/config.yaml` parts list; check whether
  xhandy.app's privacy page describes what the extension keeps locally and update it if so (xhandy-web
  repository). Verify: reread against proposal.md "How the rules are kept"; `npm test` and e2e counts, one
  layout at a time.
- [ ] 5.2 Manual check on real X (old and new page): bookmark a long post and an article, open the article,
  export, check the export holds the whole text and (old page) the body. Verify: Jack confirms.
