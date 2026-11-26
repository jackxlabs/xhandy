# Tasks

## 1. Cloud About me
- [x] 1.1 `ai.cloudAboutBody(input)` returns `{ mode: 'about', profile: aboutInput(input) }` and `ai.cloudAbout(data)` reads `{ about }`, empty or non-string is `format`, clipped to 600. The About me system prompt is pinned word for word to the same text xhandy-web's test pins. Unit tests in test/ai.test.js.
- [x] 1.2 `XH.account.generate` sends the about body for `xh-ai-about` (no examples, no prefs) and returns `{ about, usage }`; a brief containing the session token is `format`; options-page senders are refused. Unit test in test/account.test.js.
- [x] 1.3 Background no longer returns `about_cloud`; the error code and its strings are removed. `grep -rn about_cloud src test` finds nothing; `npm test` passes.

## 2. Profile button
- [x] 2.1 The button shows on the user's own profile with Xhandy Cloud. e2e in test/cloud-e2e.mjs (all four layouts): button present, nothing sent before the press, one `mode: 'about'` request with only bio, own posts and language after it, nothing saved before Save, saved after Save.

## 3. Docs
- [x] 3.1 README (English and Chinese), PRIVACY.md and docs/release-template.md mention Draft About me on Xhandy Cloud and what it sends. Check: `grep -n "Draft About me" README.md PRIVACY.md`.
