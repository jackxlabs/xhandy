# Tasks

Depends on `saved-posts` task 2.1 (text and name for every post reach the content script).

## 1. Confirm X's shapes

- [ ] 1.1 Manual check on real X (old and modern layout): how a promoted post is marked in the timeline
  response (`promotedMetadata` or another field) and whether timeline user objects carry the following flag.
  Verify: design.md "Promoted posts" and "People I follow" updated with what was seen (no real data copied).

## 2. Page hook and store

- [x] 2.1 (done with `saved-posts` 2.1, tested in `test/saved.test.js`) `src/page-hook.js` `collectPosts`: `ad: true` for posts under a promoted item. Verify: unit tests
  with an invented promoted item, an ordinary item, and a promoted item in the modern shape.
- [x] 2.2 `src/lib/store.js`: `DEFAULTS.hot = {}`, `cleanHot` (fields, 7-day expiry, cap 300 by lowest `q`),
  export, import, clear all. Verify: `test/store.test.js`: valid entry kept, invalid fields dropped, expiry,
  cap order, pre-change export imports, round trip.

## 3. Content script and UI

- [x] 3.1 `src/content.js`: candidate check in the decorate pass (threshold, stale limit, not reply, own or
  ad), memory merge, writes at most every 5 s and only on change. Verify: e2e with fixtures: a fast post is
  kept, a slow one, a reply, an own post and a promoted post are not; scrolling 50 posts makes at most a few
  writes (count `xh:hot` writes through the options page helper); the steps "extension never clicks anything
  by itself" and "extension never fakes mouse or pointer events" pass unchanged.
- [x] 3.2 Panel view `hot` with two tabs, search, sorting, re-render on change, tab in the remembered panel
  state (validated), `Alt+T`, popup row, English and Chinese texts. Verify: e2e: Alt+T opens it, following
  tab filters by `rel`, sort order, search, reload restores the tab, a malformed tab value falls back to
  `seen`.
- [x] 3.3 Settings switch `hotPosts` and "Clear hot posts". Verify: e2e: switch off → nothing kept, Alt+T
  does nothing, open view closes; clear empties the list.

## 4. Docs and checks

- [x] 4.1 README (feature list, Privacy, 中文说明), `PRIVACY.md`, `openspec/config.yaml` parts list. Verify:
  reread against proposal.md "How the rules are kept"; report `npm test` and e2e results, one layout at a
  time.
- [ ] 4.2 Manual check on real X: scroll Home and Following for a few minutes, open Alt+T. Verify: the posts
  listed are ones that were on screen with a warm or hot chip, no ads or replies, and the following tab
  holds only followed accounts.

## Review

Codex cross-review, four rounds on `6b97c8e..05b2e39`: round 1 must-fix (a batch waiting in the store queue
wrote back after a clear) fixed in `fe3004a`; round 2 must-fix (a clear from another page between read and
write) fixed in `1a297cf` with `store.updateClearable`; round 3 must-fix (that write also put back entries
stored before the clear) fixed in `05b2e39`; round 4: ready to commit, no findings. Should-fix not done:
`src/lib/store.js` is past 1000 lines; split it in its own tidy-up change (load order and test loading
change with it). Checks at `05b2e39`: `npm test` 286 pass; e2e old 162, modern 163 pass; a, b, c not run.

