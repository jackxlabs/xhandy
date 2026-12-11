# Proposal

## Why

The saved-posts library keeps 600 characters of each bookmarked post. People bookmark long posts and X
articles exactly because they want to come back to the whole thing, and an AI tool the user points at their
library later can only use what was kept: x.com needs a login, so the tool cannot open the link and read the
rest. Xhandy already receives the whole text of long posts (X sends `note_tweet` with the timeline) and, on
one of X's two pages, the body of an article the user opens. Keeping what X already sent, for the posts the
user chose to bookmark, makes the library worth having.

Builds on `saved-posts` (not yet released; this change ships with it or right after it).

## What Changes

- A saved post keeps its whole text, up to 25,000 characters, instead of 600. The library list keeps showing
  a 600-character preview; the full text sits in a separate part so the list stays fast.
- A saved post that is an X article keeps the article card: title, summary, cover image address and the
  article's own id. This comes with the post in the timeline and the bookmarks page, so every saved article
  has it.
- When the user opens an article on X and X sends its body to the page, and the post is saved (before or
  after opening it), Xhandy keeps the body as plain text blocks with their kind (paragraph, heading, list
  item, quote, code, media placeholder), up to 100,000 characters per article.
- The library row of an article shows its title with an "Article" label; the panel search also matches the
  title and summary.
- A total budget of 2,000,000 characters for full texts and article bodies. Over it, the full text and body
  of the oldest saves are dropped first; their 600-character preview and card stay. The settings page shows
  how much of the budget is used, how many articles have their text, and that an article's text is kept once
  it is opened on X.
- Export, import, "Clear saved posts", removing a bookmark and "delete all data" cover the new part.
- Hot posts keep 600 characters (unchanged).

## Capabilities

### New Capabilities
<!-- None. -->

### Modified Capabilities
- `saved-posts`: full text, article card and article body for saved posts; a size budget for them.

## Out of scope

- Requesting anything from X to get a body: no opening, scrolling or fetching. A body is kept only if the
  user opened the article on a page that sent it.
- The body on X's new page until its source is confirmed (task 1.2). Until then saved articles on the new
  page keep the card only; this is complete behaviour, not a half state.
- Images and videos (only the cover image address is kept, never the file), links and text styles inside an
  article, quoted posts, threads (each post of a thread is its own bookmark).
- Searching inside full texts and bodies. The panel search keeps working on the preview, title and author;
  full-text search comes with the move to IndexedDB.
- Sending the library anywhere. Later changes may offer it to the user's own AI tools, each with its own
  switch, permission request and privacy text.

## How the rules are kept

- **Never acts for the user**: nothing new happens on X. Text and bodies come only from responses X sends
  the page when the user scrolls, bookmarks or opens a post. Xhandy never opens an article or loads more.
- **Offline**: no request is added. `src/page-hook.js` keeps cloning X's own responses and reads more fields
  from them (the whole `note_tweet` text, `article.article_results.result`, and the article's
  `content_state` blocks); the send wrapper and the operation names it remembers do not change.
- **Storage**: a new key `xh:savedFull` in `chrome.storage.local` (the extension already has
  `unlimitedStorage`), outside `PARTS` so `store.get()` and the content script never load it; no conversion,
  so old exports still import. `xh:saved` keeps its
  shape and gains one optional field `a` (the article card). README "Privacy" and PRIVACY.md say that the
  whole text of bookmarked posts and the bodies of opened bookmarked articles are stored locally, how much at
  most, and how to clear them. These are other people's writings: they stay in the user's browser.
- **Not bot-like**: no new action on X.

## Impact

- `src/page-hook.js` (`collectPosts` passes the whole text up to 25,000 and the article card; new
  `collectArticleBody` for `content_state`), `src/lib/store.js` (`DEFAULTS.savedFull`, `cleanSavedFull`,
  `a` in `cleanSavedRecord`, budget, export and import, clearing), `src/content.js` (small memory maps for
  long texts and recent bodies, writes, row label), `src/options/` (budget line), `src/locales/`.
- README, PRIVACY.md, `openspec/config.yaml` (parts list).
- Tests: `test/relations.test.js` and `test/modern-data.test.js` (text, card, body), `test/store.test.js`,
  `test/saved.test.js`, `test/e2e.mjs` with invented article fixtures.
