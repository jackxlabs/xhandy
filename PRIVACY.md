# Xhandy privacy policy

Last updated: 2026-12-02

Xhandy is a browser extension that shows hints while you use X (x.com). It works offline by default; optional account login communicates with xhandy.app, and optional AI assistance sends selected text to your chosen provider or Xhandy Cloud.

## What Xhandy collects

Xhandy has no analytics, no crash reporting and no ads, and makes no network requests by default. Optional account login and cloud AI communicate with xhandy.app only when you use them, as described below.

## What Xhandy stores in your browser

Everything below is kept in your browser's extension storage (`chrome.storage.local`) on your own device.
It is not synced to other devices. Optional AI inputs and optional account requests leave the browser only as described below.

- **Settings** you choose on the Options page (feature switches, limits, thresholds, accounts to highlight, and the stats bar position), including whether you have configured AI, so disabled AI controls stay hidden after an upgrade, and whether you opened or closed the popup's one-time line asking for a store rating (only that yes or no; Xhandy never learns whether or how you rated).
- **Daily counts**: likes, replies, posts, follows, unfollows, time spent on X (counted in 15-second steps only while an X tab is in front and you scrolled, typed or clicked in the last minute; only the daily total is kept, and Options can turn it off), and a daily snapshot of your follower count (when X provides it), per day.
- **Recent follow and unfollow times**: timestamps of up to 100 recent follows and 100 recent unfollows,
  dropped after 24 hours, used only to remind you when you follow or unfollow too fast within a short window.
- **Interaction counts per account**: how many times you liked or replied to an account, and when you last did;
  and how many times that account liked, replied to, quoted or mentioned you, and when it last did.
- **Counted interactions**: up to 20,000 short ids of the interactions above that were already counted, so
  seeing the same notification again does not count it twice.
- **Follow relationships**: for accounts that X has shown in your browser, their handle, display name, user ID,
  whether you follow them and whether they follow you; for mutuals, when Xhandy last saw you follow each other,
  when it noticed they stopped following you back, and when you dismissed that notice; and follower (`fo`) and following (`fg`) counts when X provides them.
- **Panel state across reloads** (`sessionStorage`): whether the side panel is open, which view it is on (not following back, key accounts, review, saved posts or hot posts, and the hot posts tab), its search text and scroll position (`xh:panel`). It is kept per tab, so the panel is still open after you click an account in it, and is removed when you close the panel or the tab.
- **Posts you replied to**: the ids of up to 5,000 posts you replied to, to mark them with `✓ replied`.
- **Your own account**: your handle, account id, follower count (to show how big an author is compared with you), and your own X bio (only your signed-in account, read from X's responses and your own profile page, used to pre-fill About me).
- **Key accounts**: up to 1,000 accounts you starred, with the handle and the timestamp when each was added, used to highlight their posts and list them in the quiet accounts panel and settings page.
- **Notes**: up to 5,000 private notes you wrote about accounts, including each account's status preset, tags, note text, X user ID (when known), and timestamps when created and last edited. Kept only in this browser, never sent anywhere, and can be edited, deleted or cleared from the Options page.
- **Your recent replies and posts**: the text of your last 300, used to warn you before you send a reply
  that is very similar to one you sent before.
- **Saved posts**: up to 3,000 posts you bookmarked on X, or that X loaded on your bookmarks page while you had it open: post id, author handle and display name, the first 600 characters of the text, when it was posted, the view, like and reply counts last seen, and when it was saved (for posts first seen on the bookmarks page, that they were saved before Xhandy). While saved posts are on, removing a bookmark on X in this browser removes it here, with its whole text; past 3,000, the oldest saves are dropped first. For a saved X article, also its id, title, summary and cover image address (the address only; the image is not downloaded). Kept in `xh:saved`, shown in the Saved posts view, and can be turned off or cleared from the Options page without touching your bookmarks on X.
- **Whole texts of saved posts**: for posts in your saved posts, the whole text when it is longer than 600 characters (up to 25,000), and the text of a saved X article when you opened that article on X and Xhandy could read its text from what X sent; on some X pages it cannot. Kept: paragraphs, headings, list items, quotes and code; styles, links and images are not kept. Xhandy never opens an article or asks X for anything to get it. Up to 100,000 characters for one article, about 2 million characters in all (some emoji count as two); when full, the older saves, other than ones just saved, lose their whole texts and article texts first and keep their preview and article card. These are other people's writings you chose to bookmark; they stay in this browser (`xh:savedFull`), are included in exports, and go when you remove the bookmark on X in this browser, clear saved posts or delete all data.
- **Hot posts**: up to 300 fast-growing posts you scrolled past: posts drawn on the page at or above the warm heat level in settings, not older than the old-post limit, and not replies, your own posts or ads. Kept: post id, author handle and display name, the first 600 characters of the text, when it was posted, the view, like and reply counts and views per hour when last seen, and when you last saw it. One not updated for 7 days is no longer shown and is deleted the next time hot posts are saved; when full, the slowest go first. Kept in `xh:hot`, shown in the Hot posts view, and can be turned off or cleared from the Options page.
- **Your own posts and replies performance**: up to 2,000 records of posts and replies written by your signed-in account, holding the post id, whether it is a reply or original post, creation timestamp, the account replied to, the first 80 characters of your text, the latest view, like and reply counts X showed with the time they were received, and reply context available when sent or seen (parent creation time, parent author followers, your followers, and parent views per hour). The oldest records by creation time are dropped first. Kept in `xh:mine` and used for the Review view.

## Where the data comes from

- The X pages you open and your own actions on them (likes, replies, posts, follows, the accounts you star, and the notes you write).
- The data X's own website already sends to your browser while you use it. Xhandy reads copies of these
  responses (follow relationships, view counts, reply and follower counts, your notifications, and X's answers to your own follows, unfollows, likes, bookmarks, posts and
  replies; a post or reply is recorded only once X confirms it was created; for a like or bookmark, Xhandy also reads which post X's own request named; the posts X loads for your bookmarks page; and the text of an X article X sends when you open it).
  Only the posts X itself loads while you use it are read: Xhandy never scrolls, opens pages or requests more.
  Hot posts come from the same data the heat badge already uses; whether a post is an ad is read from X's own mark in that data.
  On X's newer pages part of this data arrives inside the first page itself (as text in the page's scripts) instead of a
  separate response; Xhandy reads that text as data only (it never runs it) and treats it the same way. It also reads
  the signed-in account's id and handle that X puts on the page, only to tell your own posts and replies apart, and your own X bio (from X's responses and your own profile page, only your signed-in account) to pre-fill About me.
  It never changes any of this or sends extra requests to X. Optional AI uses selected text as described below.

## Optional AI assistance

AI is off by default. You choose a provider, model, output language and tone, add your own API key (not required for local Ollama), and explicitly grant access to that provider origin in Options. Only then, when you request a draft or rewrite, the background worker sends the original post text and author display name/handle, your composer text, and optional style examples directly from your browser to the selected provider. With your own key, no request passes through Xhandy servers. The provider processes these inputs under its own privacy policy; choosing a local Ollama service keeps processing local.

Style examples are up to five of your highest-viewed replies from the last 30 days, only when full sent text can be matched unambiguously to the stored performance record. You can disable examples. Connection testing uses only a small synthetic prompt, not your post history. Generated candidates are not persisted by Xhandy. Only clicking a candidate inserts text; sending on X is always manual.

AI preferences are stored in `xh:settings`. They include the optional About me, Avoid and Extra instructions you write under How drafts sound. About me starts pre-filled from your own X bio (only your signed-in account) until you edit it; it stays on this device and is sent, together with Avoid and Extra instructions, inside each draft or rewrite request you start only when AI is on, to your own provider (or to Xhandy Cloud), and nowhere else. They are exported and imported with your other settings. On your own profile, the Draft About me button sends one request only when you press it: your bio and up to 20 of your own posts already shown on the page, 4,000 characters in all, to your own provider (or to xhandy.app when using Xhandy Cloud). The answer is shown for you to edit and is saved only when you press Save. Your key is stored only on this device as `xh:aiKey`, bound to its API base URL. It is not encrypted by Xhandy, included in exports, or overwritten by imports. Import always disables AI. Clearing all data removes the key too. Switching service providers requires configuring and applying their credentials.

## Optional Xhandy account and cloud AI

Signing in explicitly requests access to `https://xhandy.app/*`, then opens the website login page. The website delivers a dedicated extension session. The token, expiry and session ID (when supplied) stay only in this device's `chrome.storage.local` under `xh:account`; they are not encrypted by the extension, exported, or overwritten by import. Import disables AI. Clearing data also deletes this token. Signing out attempts to revoke the server session before deleting it locally; if the website did not supply a session ID or revocation fails, the extension tells you to revoke it on the website Account page. Clearing data alone does not revoke the server session.

After login, opening or refreshing Account retrieves your email, tier and monthly usage from xhandy.app through the background worker. Login does not enable AI. Only after you select Xhandy Cloud, enable AI, and request a draft or rewrite does the worker send the original post and author, your composer text, selected language/tone and optional example replies to xhandy.app. Posts and drafts are limited to 2,000 characters each, with up to five examples of 300 characters each. When you have set How drafts sound, the request also carries About me (up to 600 characters), your Avoid list and Extra instructions (up to 500 characters). With Xhandy Cloud, pressing Draft About me on your own profile sends only your bio and your own posts already shown on the page (the limits above) to xhandy.app, and counts as one cloud AI use. xhandy.app does not retain these inputs, candidates or the About me brief; for your account it records each request's token use, cost, model and outcome, to apply plan limits and track costs. Requests go through xhandy.app to OpenRouter, handled under OpenRouter's own privacy policy, and are passed only to hosting companies it lists as not collecting the data; the model is currently DeepSeek V4.1 Flash, run by one of those hosts, or Qwen3 235B if unavailable (same as https://xhandy.app/en/privacy). The extension does not persist candidates. Cloud connection testing reads usage without sending text or consuming a generation.

## Permissions

- `storage` and `unlimitedStorage`: to keep the data above in your browser. `unlimitedStorage` only lifts
  Chrome's 10 MB limit so a long follow list fits.
- Optional HTTPS host access (or loopback HTTP for local providers): requested only for `https://xhandy.app/*` when you click Sign in or enable Xhandy Cloud, and for the provider origin you select when enabling AI with your own key. Requests are sent only by the extension service worker, without cookies or following redirects. You can disable AI in Options or revoke site access in Chrome.
- `externally_connectable` for `https://xhandy.app/*`: allows only the xhandy.app website to deliver your extension sign-in session back to Xhandy after you sign in.
- Content scripts on `x.com` and `twitter.com` only. Xhandy does not run on any other site.

## Your control

- Export data (excluding API keys and account tokens) to JSON, import it without replacing credentials or enabling AI, or delete all local data including credentials from Options.
- Removing the extension deletes all of its data from your browser.

## Changes

If a future version adds an optional feature that sends data somewhere (for example a sync you set up yourself),
it will be off by default, ask for permission when you turn it on, and be described here first.

## Contact

Questions or concerns: open an issue in the project's GitHub repository.
