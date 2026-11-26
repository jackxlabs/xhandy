# Proposal

## Why
Draft About me only works with the user's own AI key. Xhandy Cloud users, who chose cloud AI so they would not need a key, get an error ("works with your own AI key for now") and the profile button is hidden for them. The server now has an About me mode on its draft endpoint, so the extension can offer the same button to cloud users.

## What Changes
- With Xhandy Cloud as the provider, `xh-ai-about` sends `{ mode: 'about', profile: { bio, posts, language } }` to the existing cloud draft endpoint (`POST /api/v1/ai/x-draft`), where `profile` is exactly what `aboutInput` produces (bio and up to 20 own posts, 4000 characters in all, English or Simplified Chinese). No style examples and no preferences go with it.
- The answer `{ about, usage }` is read again in the extension: an empty or non-string brief is `format`, it is clipped to 600 characters, and a brief that contains the session token is `format`, as for cloud drafts.
- The profile button shows for Xhandy Cloud too (AI on, own profile).
- The `about_cloud` error code and its two strings are removed; nothing else uses them.
- README (features and privacy, English and Chinese), PRIVACY.md and the release-notes template say Draft About me works with Xhandy Cloud and what it sends there.

## Capabilities
### New Capabilities
None.
### Modified Capabilities
- `ai-prompt-preferences`: Draft About me works with Xhandy Cloud as well as the user's own key.

## Impact
src/lib/ai.js (`cloudAboutBody`, `cloudAbout`), src/account.js (about request in `generate`), src/background.js (no `about_cloud`), src/content.js (button condition), src/locales/en.js and zh.js, test/ai.test.js, test/account.test.js, test/ai-background.test.js, test/cloud-e2e.mjs, README.md, PRIVACY.md, docs/release-template.md. Server side in the xhandy-web repository (change `cloud-about`). No new dependencies, permissions or storage keys.

## Out of scope
- Any change to the own-key About me path or its prompt.
- Showing remaining cloud uses in the About me panel.
- Reading posts that are not already on the page, or any request to X.
- Releasing: the server change must be deployed before an extension version with this change ships, or cloud users get "Cloud AI is temporarily unavailable" on the button.

## How the rules are kept
- Acting for the user: unchanged. The button reads only text already on the page after the user's own (trusted) press; the brief goes into a box the user edits and saves.
- Network: no new endpoint, origin or permission. The request goes from the service worker to xhandy.app only when the user has chosen Xhandy Cloud, turned AI on, signed in and pressed the button.
- Storage: nothing new is stored; Save writes `aiAbout` in `xh:settings` as before. PRIVACY.md and README say the bio and posts go to xhandy.app on Xhandy Cloud and are not kept there.
