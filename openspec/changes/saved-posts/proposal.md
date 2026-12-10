# Proposal

## Why

People who grow on X bookmark posts they want to learn from or come back to: a hook that worked, a thread
format, an account worth replying to. X's own bookmarks page has no search by text you remember, no way to
see them next to what you are writing, and nothing an AI assistant can use. Xhandy already sees the user's
own likes from X's answer to them; doing the same for bookmarks gives each user a private library of the
posts they chose, built only from what they did, kept in their own browser.

This is the first part of a local library (saved posts here, hot posts in the `hot-posts` change) that later
changes can offer to the user's own AI tools.

## What Changes

- When the user bookmarks a post on X and X confirms it, Xhandy saves that post to a local library: post id,
  author handle and display name, the text (cut at 600 characters), when it was posted, its views, likes and
  replies as last seen, and when it was saved. When the user removes the bookmark on X and X confirms it, the
  post is removed from the library.
- When the user opens X's bookmarks page, every post X loads there is saved too (backfill), as far as the
  user scrolls. Xhandy does not scroll, click or load more by itself.
- A new side panel view, "Saved posts / 收藏", lists the library newest first, with the panel's search box
  filtering by text, handle or name. Each row links to the post on X. It opens with `Alt+M` or from the
  toolbar popup.
- The post text Xhandy reads from X's responses is no longer limited to the user's own posts: every post's
  text is passed from the page hook to the content script (cut at 600 characters) and kept in memory, so a
  post can be saved with its text the moment it is bookmarked.
- A feature switch "Saved posts / 收藏库" (on by default). Turning it off stops saving; the stored library
  stays until the user clears it with a "Clear saved posts" button in the same section.
- Export, import and "clear all data" include the library.

## Capabilities

### New Capabilities
- `saved-posts`: how bookmarks become the local library, how it is shown, searched, limited and cleared.

### Modified Capabilities
<!-- None. The `side-panel` requirements (restore, focus, closing) apply to the new view unchanged, and the
new switch joins the `feature-settings` section; both are stated in the `saved-posts` spec. -->

## Out of scope

- Bookmark folders (X Premium). Posts saved into a folder count as bookmarks if X answers the same
  mutation; folder names are not read.
- Images, videos, quoted posts and link cards: only the text and a link to the post are kept.
- Reading the bookmarks page by itself (auto scroll, background requests, X's API with stored tokens).
- Detecting bookmarks removed on another device or before Xhandy was installed: removal is only seen when
  done in this browser while Xhandy runs.
- Using the library in AI drafts, tags or notes on saved posts, sync to the cloud, and access from the
  user's own AI tools. Each is a later change.
- Moving the library to IndexedDB (see design: the cap keeps `chrome.storage.local` workable for now).

## How the rules are kept

- **Never acts for the user**: Xhandy reacts only after X confirms a bookmark the user made. It never
  bookmarks, unbookmarks, scrolls or clicks. The list rows are plain links.
- **Offline**: no request is added. The data comes from responses X sends the page anyway, cloned as
  `src/page-hook.js` already does for likes. The `XMLHttpRequest.prototype.send` wrapper starts remembering
  the request body of `CreateBookmark` and `DeleteBookmark` as well (the answer has no post id, as with
  likes); it still passes every call through unchanged and reads nothing else. The config.yaml lesson about
  that wrapper is updated to name the two new mutations.
- **Storage**: a new part `xh:saved` in `chrome.storage.local`, with a default and no conversion of old
  data, so old exports still import. README "Privacy" and PRIVACY.md say that the text of posts the user
  bookmarks is stored locally, how much, and how to clear it.
- **Not bot-like**: nothing new happens on X; the user bookmarks by hand at their own pace.

## Impact

- `src/page-hook.js` (`collectPosts` text for every post, new `collectBookmark`, send wrapper, `emit`).
- `src/lib/store.js` (`DEFAULTS.saved`, `cleanSaved`, import), `src/content.js` (memory text map, saving,
  panel view, shortcut), `src/popup/` (one more row), `src/options/` (switch, clear button).
- `src/locales/en.js`, `src/locales/zh.js`, `README.md` (features, Privacy, 中文说明), `PRIVACY.md`,
  `openspec/config.yaml` (parts list, send wrapper lesson).
- Tests: `test/page-hook*.test.js`, `test/store.test.js`, fixtures for the two mutations and the bookmarks
  timeline, `test/e2e.mjs`.
