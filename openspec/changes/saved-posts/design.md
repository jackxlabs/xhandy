# Design

## What X sends (to be confirmed on real X before fixtures are written)

- Bookmark: `POST /i/api/graphql/<hash>/CreateBookmark` with body `{"variables":{"tweet_id":"<id>"},...}`,
  answered by `{"data":{"tweet_bookmark_put":"Done"}}`.
- Remove: `POST .../DeleteBookmark`, same body, answered by `{"data":{"tweet_bookmark_delete":"Done"}}`.
- Bookmarks page: `GET .../graphql/<hash>/Bookmarks?variables=...` answered by a timeline whose entries hold
  ordinary `Tweet` objects (same shape `collectPosts` already walks).

Seen on real X, 2026-12-10 (Jack, DevTools). X serves two pages. In the morning the Network tab showed
`CreateBookmark` and `DeleteBookmark` (removal answered `{"data":{"tweet_bookmark_delete":"Done"}}`) and
`Bookmarks` for the bookmarks page, plus `BookmarkFoldersSlice`. Later the same account got X's new page (a new
script bundle, requests through fetch): `BookmarkAdd` and `BookmarkDelete` with body
`{"queryId","variables":{"tweetId"}}` (camel case), answered `tweet_bookmark_put` / `tweet_bookmark_delete`
"Done"; the bookmarks page loads `BookmarkTimeline`, answered `data.bookmark_timeline_v2.timeline.instructions[]
.entries[].content.content.tweet_results` (the item in `content.content`, not `content.itemContent`; the
`tweet_results` object also has its own `rest_id`). The like changed too (`tweetId`, unlike renamed
`likeButtonControlUnfavoriteMutation`), fixed in 0.9.3. page-hook reads both pages; the direction comes from
X's answer, not the operation name. Not seen yet: the old layout's bookmarks-page response.

X articles (long-form posts with a title and cover), seen on real X 2026-12-10 (Jack, DevTools, structure only,
no text). On both pages a post that is an article carries `tweet_results.result.article.article_results.result`
with `title`, `preview_text`, `rest_id` (the article's own id), `cover_media_results.result.media_info`
(`original_img_url`, width, height) and `media_entities_results[]` (ids only). A quoted article has the same
under `quoted_tweet_results.result.article`. That card is all the timeline and the new page's `TweetDetail`
gave, even though the new page then showed the whole article: where the new page gets the body is not known
yet. On the old page, opening the article's status page (`TweetDetail`, entries under `content.itemContent`)
also carries the body: `article_results.result.content_state.blocks[].text` (one article: 116 blocks, 13,394
characters, the longest block 605). The block's other fields (type, styles, `entityMap` for links and images)
were checked on a second article (old page again): `content_state` is `{blocks[], entityMap[]}`; each block has
`key`, `text`, `type`, `data`, `inlineStyleRanges[]`, `entityRanges[]` (Draft.js style); `entityMap` is an array of
`{key, value:{type, mutability, data:{entityKey, mediaItems}}}` (19 entries there, the first one media). That
article: 69 blocks, the 37 with at least 20 characters held 2,480 characters. So a bookmarked article can always keep title, summary and cover; the body only when the
user opened it on a page that sends it. To find where the new page gets the body, Jack runs
`probe-article.js` (in this folder; steps in its first comment line) in the X console once his account is on
the new page. It prints field paths, block counts and lengths only, never text, and also parses multipart
responses.

The first task is a manual check in DevTools on a real account that these names and shapes hold, on both the
old and the modern X layout. Fixtures are then written by hand with invented ids and text in that shape.
If X uses another field for "Done", `collectBookmark` accepts only the confirmed one.

## Page hook

- `BOOKMARK_URL = /\/graphql\/[^/]+\/(CreateBookmark|DeleteBookmark)(\?|$)/`. `collectBookmark(url, body,
  json)` mirrors `collectLike`: answer must say Done, the id comes from the body X sent, must match
  `^\d{1,20}$`. Output `[{ id, on }]` in a new payload field `b`.
- The body is captured the same way as for likes: `init.body` for `fetch` (string only), and the existing
  `send` wrapper for XHR, whose WeakMap now also holds bodies of the two bookmark mutations. No new wrapper.
- `BOOKMARKS_URL = /\/graphql\/[^/]+\/Bookmarks(\?|$)/`: when a response URL matches, every post found by
  `collectPosts` is also listed in `b` as `{ id, on: true, page: true }`. Only this exact operation name, so
  search and folder timelines are not mistaken for the full list.
- `collectPosts` sets `text` for every post (today only the user's own, cut at 80). The cut becomes 600
  characters for everyone; `mine` keeps storing at most 80 (cut in content.js where it stores), so its
  stored shape does not change. Each post also carries `name` (author display name, cut at 50) when present.
  Payload size grows by at most about 600 bytes per post, which is small next to what X sends.

## Content script

- A memory-only `postTexts` map (id -> { x, name }) trimmed like the other maps (`MAX_VIEWS` = 5000).
- On `b` entries with `on: true`: build `{ h, n, x, t, v, l, r, s }` from the memory maps (handle, name,
  text, posted at, views, likes, replies, saved at). A post whose text is not in memory (bookmarked from a
  page whose data Xhandy did not see) is saved without `x`; the row shows "Open on X to load the text", and
  the next time the post's data arrives the text is filled in.
- On `on: false`: delete the entry.
- Backfill entries (`page: true`) keep an existing entry's `s` (saved at) and only refresh text and counts.
  New backfilled entries get `s` = the post's own time, so they sort among older saves instead of all
  landing on top; the row shows "saved before Xhandy" when `s` came from the post time (flag `p: 1`).
- Writes are batched: one `store.update(["saved"], ...)` per payload, and at most one every 2 seconds while
  the bookmarks page streams in (pending entries are merged in memory first).

## Storage

`xh:saved`: object id -> `{ h, n?, x?, t?, v?, l?, r?, s, p? }`. `cleanSaved` validates every field on read
and import (id `^\d{1,20}$`, handle a valid X handle, strings cut to their caps, numbers non-negative
integers, unknown fields dropped). Cap 3000 entries: when over, the entries with the oldest `s` go first.
At about 800 bytes each that is about 2.4 MB in one key; a bookmark rewrites that key once. This is
acceptable for a user action. When IndexedDB arrives (CLAUDE.md, service worker only), this part moves
first; the cap and the panel note make the limit visible meanwhile ("Keeps your latest 3000 saves").

No `VERSION` bump: a new part with a default needs no conversion. `replaceAll` accepts exports without
`saved`.

## Panel

`PANEL_MODES` gains `saved`. The view reuses the panel's search box (filter on text, handle, name, case
insensitive, 50 characters as today) and the existing restore logic (`side-panel` requirements apply
unchanged). Rows: name and @handle, text (three lines, clamped with CSS), "saved 3d ago" and counts in the
existing meta style, row link to `https://x.com/<h>/status/<id>`. Empty state explains how to fill it:
"Bookmark posts on X, or open your bookmarks page and scroll, and they appear here."

Shortcut `Alt+M` (unused by Xhandy; X has no Alt shortcuts). The popup gets a "Saved posts" row like the
three existing ones.

## Settings

`settings.savedPosts: true`. Off: page-hook events are still dispatched (the hook does not know settings),
the content script ignores `b`, `Alt+M` does nothing, the popup row is hidden and an open `saved` panel
closes. "Clear saved posts" asks for confirmation and empties `xh:saved` only.
