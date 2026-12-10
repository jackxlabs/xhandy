# Tasks

## 1. Confirm X's shapes

- [ ] 1.1 Manual check on real X (old and modern layout), DevTools Network: bookmark and remove a post, open
  the bookmarks page. Record in design.md the operation names, the request body field for the post id, the
  "Done" fields and whether the bookmarks timeline holds `Tweet` objects as `collectPosts` expects. Verify:
  design.md "What X sends" updated with what was seen (no real ids or text copied).

## 2. Page hook

- [ ] 2.1 `src/page-hook.js`: `collectPosts` sets `text` (600 characters) and `name` (50) for every post;
  `content.js` keeps storing at most 80 characters in `mine`. Verify: unit tests for text on another
  author's post, a note tweet cut at 600, `name` present and absent; existing whole-object assertions
  updated; a test that `mine.x` is still at most 80 characters.
- [ ] 2.2 `collectBookmark` and `BOOKMARKS_URL` backfill in a new payload field `b`; the XHR body WeakMap
  and the fetch `init.body` read also cover the two bookmark mutations. Verify: unit tests with invented
  fixtures: Done answer with id from the body (fetch and XHR), error answer, answer without Done, body
  without a valid id, `Bookmarks` timeline gives `page: true` entries, `BookmarkSearchTimeline` gives none,
  every call still passes through unchanged.

## 3. Store

- [ ] 3.1 `src/lib/store.js`: `DEFAULTS.saved = {}`, `cleanSaved` (fields and caps as in design.md), cap of
  3000 by oldest `s`, export and `replaceAll` handle it, clear all empties it. Verify: `test/store.test.js`:
  valid entry kept, each invalid field dropped, over-cap trimming order, import of a pre-change export, round
  trip.

## 4. Content script and UI

- [ ] 4.1 `src/content.js`: memory `postTexts`, handling of `b` (save, remove, backfill keeping `s`, `p: 1`
  for backfilled), batched writes, text filled in later. Verify: e2e steps with a fake bookmark mutation and
  a fake bookmarks timeline in `test/fixtures/`: saved after Done, not after error, removed after delete,
  backfill keeps the earlier saved time; the steps "extension never clicks anything by itself" and
  "extension never fakes mouse or pointer events" pass unchanged.
- [ ] 4.2 Panel view `saved` (rows, search, empty state, limit note), `Alt+M`, popup row, restore via
  `PANEL_MODES`. Verify: e2e: Alt+M opens the view, search filters case-insensitively, a row links to the
  post, reload restores the view; English and Chinese texts in `src/locales/`.
- [ ] 4.3 Settings switch `savedPosts` and "Clear saved posts". Verify: e2e: switch off via
  `updateSettings` → bookmark not saved, Alt+M does nothing, open view closes; clear empties the library.

## 5. Docs and release checks

- [ ] 5.1 README (feature list, Privacy, 中文说明), `PRIVACY.md`, `openspec/config.yaml` (parts list and the
  send wrapper lesson naming the two bookmark mutations). Verify: reread against proposal.md "How the
  rules are kept"; report `npm test` and e2e results, one layout at a time.
- [ ] 5.2 Manual check on real X: bookmark three posts, remove one, open the bookmarks page and scroll a
  little, search the view. Verify: the library matches X's bookmarks that were loaded.
