# Design

## When a post counts as seen

The content script already decorates each post shown on the page (age chip, heat). That pass is where a
post is "seen": data X sent but never rendered is not used. For each decorated post the content script has
the id and, from its memory maps, views, posted time, author, likes, replies, text and name (`saved-posts`
adds text and name). It computes views per hour with the existing `viewsPerHour(info)`.

A post becomes a hot candidate when all hold:
- views per hour >= `settings.heatWarm` (1000 by default; the same number the heat chip uses, so what the
  user sees as warm is what gets kept; independent of the `showHeat` switch);
- it is not a reply (`inReplyTo` absent), not the user's own, and not promoted;
- not older than the stale-post limit (`settings.staleHours`, 48 by default), the age at which the chip
  already says "old post".

## Promoted posts

Ads arrive as ordinary `Tweet` objects inside a timeline item that also has `promotedMetadata`. In
`collectPosts`, when an object has `promotedMetadata` (or `promoted_metadata`) next to `tweet_results`, the
post found under it is marked `ad: true` (built with `saved-posts` task 2.1, tests in `test/saved.test.js`). The
content script skips posts marked `ad`, and posts it has no data for from X at all. To be confirmed on real
X in task 1.1 (old and modern layout); if the marker differs, the confirmed field is used and the fixtures
follow it.

## Storage

`xh:hot`: id -> `{ h, n?, x?, t, v, l?, r?, q, s }` where `q` is views per hour when last seen and `s` when
last seen. `cleanHot` validates like `cleanSaved` and drops entries with `s` older than 7 days on every read
and write. Cap 300: over it, the lowest `q` goes first. About 800 bytes each, so at most about 240 KB.

Writes: candidates are merged in memory and written with `store.update(["hot"], ...)` at most once every 5
seconds, and only when an entry is new, its `v`, `l` or `r` changed, or its text became known. Scrolling never
causes a write per post.

Clearing: "Clear hot posts", "Delete all data" and import set `settings.hotClearedAt` (like
`savedClearedAt`). An open X tab that sees the time change drops what is waiting, and a write never includes
an entry last seen before that time, so cleared posts do not come back from a queued write. A post still on the
page is seen again and kept again; that is expected.

## "People I follow"

A post is in the second tab when `xh:rel[author].f` is true at render time. `rel` is filled from the user
objects X sends with timeline posts (`relationship_perspectives.following` and legacy `following`), so it
covers authors Xhandy has seen; nothing extra is stored. The tab's empty text says the list fills as you
scroll your Following timeline.

## Panel

`PANEL_MODES` gains `hot`; the remembered panel state gains the tab (`seen` or `following`), validated like
the rest (unknown value -> `seen`). Rows: name and @handle, text (three lines), "12K/h · 3h" (views per hour
at last sight, age), likes and replies when known, link to the post. The list re-renders when `xh:hot`
changes while open, keeping the scroll position. The tabs are two buttons with `aria-pressed`; the panel state in
`sessionStorage` (`xh:panel`) gains `h` (the tab). `Alt+T`; popup row "Hot posts".

## Settings

`settings.hotPosts: true`. Off: nothing is collected, Alt+T does nothing, the popup row is hidden and an open
hot view closes; stored posts stay until "Clear hot posts" or they age out.
