# Design

## What X sends

From `saved-posts/design.md` (seen on real X 2026-12-10, structure only):

- Long posts: the whole text is in `note_tweet.note_tweet_results.result.text`; `postText()` already prefers
  it and `collectPosts` cuts it to 600. X Premium posts can be up to 25,000 characters ("About X Premium",
  https://help.x.com/en/using-x/x-premium, checked 2026-12-10), which is the cap below.
- Article card, in the timeline, the bookmarks page and `TweetDetail`, on both pages:
  `tweet_results.result.article.article_results.result` with `title`, `preview_text`, `rest_id`,
  `cover_media_results.result.media_info.original_img_url` (plus width and height, not kept). A quoted
  article has the same under `quoted_tweet_results.result.article`; it belongs to the quoted post and is not
  read for the quoting one (same rule as text in `saved-posts`).
- Article body, old page only so far: opening the article's status page loads `TweetDetail` whose article
  result carries `content_state = { blocks[], entityMap[] }`. Each block: `key`, `text`, `type`, `data`,
  `inlineStyleRanges[]`, `entityRanges[]` (Draft.js shape). Two articles seen: 116 blocks / 13,394
  characters, longest block 605; 69 blocks / 2,480 characters in the 37 blocks of 20 characters or more.
- New page: `TweetDetail` has the card only while the page shows the whole article. Where the body comes
  from is unknown; `saved-posts/probe-article.js` finds out (task 1.2).

## Shapes

`xh:saved[id]` gains `a?: { i, t?, s?, c? }`: article id (`^\d{1,20}$`), title (200 characters), summary
(300), cover address (must start with `https://pbs.twimg.com/`, 500 characters). About 600 bytes more per
saved article, nothing for other posts. `x` stays the 600-character preview, so the list, search and every
current reader are unchanged.

`xh:savedFull[id]`: `{ x?, b?, k }` where `x` is the whole text when it is longer than the preview (cut at
25,000), `b` the article body as `[[kind, text], ...]` (cut at 100,000 characters in total and 3,000 blocks),
`k` when it was kept (ms). Kinds kept: `p` (unstyled), `h1`, `h2`, `h3` (header-one/two/three), `ul`, `ol`
(list items), `q` (blockquote), `code` (code-block), `media` (atomic, text dropped). Unknown kinds become
`p`. Styles, `data`, `entityMap` and entity ranges are not kept. An entry exists only for an id that is in
`xh:saved`; `cleanSavedFull` drops the rest.

Why a separate part: `xh:saved` is rewritten on every batch while the bookmarks page streams in (once per
2 seconds at most). With whole texts and bodies inside it, each of those writes would carry every body. The
full part is written only when a long text or a body is first kept, when a bookmark is removed, and by the
budget trim, which are all rare.

## Budget

The total of `x` and `b` lengths across `xh:savedFull` is kept at or under 2,000,000 (String length, so an
emoji counts twice; cheap on every write). Over it, entries go in order of their post's oldest `s` (saved at)
until under, entries just written last. The preview and the card stay in `xh:saved`.

Measured 2026-12-10 (task 3.2, headless Chromium in an extension page, all-Chinese text, five runs each):
4,000,000 characters = 12.0 MB, write 200–340 ms (593 cold), read about 175 ms, over the 200 ms target;
2,000,000 = 6.0 MB, write 98–110 ms (226 cold), read 72–138 ms; 1,000,000 = 3.0 MB, write 53–64 ms. The budget
is 2,000,000. Latin text is a third of those bytes. This is the place the library moves to IndexedDB first
(service worker, per CLAUDE.md), and then the budget and full-text search follow.

`xh:savedFull` is not one of `PARTS`: `store.get()` and the content script never load it. It is written whole,
so every writer goes through the service worker one after another: X tabs send their queued items
(`xh-full-write`, run by `store.updateSavedFull`), and an import sends the file's whole texts (`xh-full-import`,
`store.importSavedFull`) after `replaceAll` wrote the rest and emptied the key. Without that, a write a tab
prepared before an import, or a second tab's write, would put back the whole key it had read (found in review,
2026-12-10). Clear saved posts and Delete all data run there too (`xh-full-clear`, `xh-reset`), so an import
being written can't bring whole texts back after them; if the worker does not answer, Options clears by itself
(deleting must not fail). A tab keeps each item's first queued time, so items queued before an import or a clear
are skipped even when the tab sends them later. A failed import of whole texts is reported, not retried around
the queue. Options reads the key for the budget line and for export.

## Page hook

- `collectPosts`: `text` stays the 600-character cut (used by hot posts, mine, and saved previews). When the
  post's text is longer, `full` carries it cut at 25,000. `article` carries the card when present (own
  article only). Payload growth is only for long posts and articles.
- `collectArticleBody(json)`: walks a `TweetDetail` response, for each `Tweet` with
  `article.article_results.result.content_state.blocks` returns `{ id, b }` in a new payload field `ab`.
  Strings only, blocks validated, same caps as the store. Only `TweetDetail` responses are walked for bodies
  (name from the URL, like `Bookmarks`), so timeline payloads do not grow.
- New page: whatever task 1.2 finds is added here by its operation name, behind the same caps. If the body
  comes in a streamed or multipart response, the hook reads it the same way it already clones responses;
  no new wrapper.

## Content script

- `longTexts`: memory map id -> whole text, at most 200 entries (oldest out), filled from `full`.
- `recentBodies`: memory map id -> blocks, at most 5 entries, filled from `ab`. The user usually bookmarks
  an article while or after reading it; five covers going back and forth without holding many bodies.
- On a save (bookmark or backfill): queue `savedFull` with `x` from `longTexts` and `b` from `recentBodies`
  when present; card from `postCopies` into `xh:saved.a`.
- On `ab` for an id already in the library: queue its body. On `full` for a saved id without `x`: queue it.
- On removal: delete from both parts. The queue follows the clearing rules of `saved-posts` (`savedClearedAt`,
  `store.updateClearable`); the full part uses the same clear time.
- Row: articles show the title instead of the text, with a small "Article" label; search also matches the
  title and summary. Whether a body is kept is not shown per row: the content script would have to load
  `xh:savedFull` for that. Options says how many articles have their text and that opening one on X keeps it.
  Reading the body in the panel is not part of this change.
- `fullKept` and `bodyKept` (memory) remember what this page already wrote, so seeing a saved long post again
  does not make another write; they are emptied with the queue on a clear or when switched off.

## Settings, export, import

- No new switch: `savedPosts` covers it. Off means nothing is kept in either part.
- "Clear saved posts" and "delete all data" empty both parts in the same single write (the reset rule from
  `saved-posts`).
- Export includes `savedFull`; import accepts files with or without it, drops entries whose id is not in
  the imported `saved`, applies caps and the budget.
