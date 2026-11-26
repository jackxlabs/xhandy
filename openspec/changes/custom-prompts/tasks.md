# Tasks

## 1. Prompt layers
- [x] 1.1 `ai.prefs(settings)` returns `{ about, avoid: [lines], extra }`, clipped to the limits in design.md; built-in Avoid list when `aiAvoidCustom` is false. Unit test: limits, empty values left out, custom empty list stays empty.
- [x] 1.2 `ai.prompt(data, samples, prefs)` adds the style and preference layers after the fixed rules; without prefs the output equals today's prompt plus the default Avoid list. Unit test: fixed rules come first, preference text never appears in the user message, page content never appears in the system prompt.
- [x] 1.3 Background reads prefs from `xh:settings` and passes them; retry once on `format`. Unit test in test/ai-background.test.js: one retry, then `format`.

## 2. Settings
- [x] 2.1 Defaults for `aiAbout`, `aiAvoidCustom`, `aiAvoid`, `aiExtra` in store DEFAULTS; old exports import with the defaults. Unit test in test/store.test.js.
- [x] 2.2 Settings page section "How drafts sound" / 「草稿的口吻」 with the three boxes, character counters, "Restore defaults" for Avoid; Chinese and English strings. e2e: edit, reload, values kept; restore defaults.

## 3. About me from the profile
- [x] 3.1 Profile button on the user's own profile only, when AI is on; reads bio and own posts already shown, clipped to 4000 characters. e2e on the fixture profile page in all four layouts: button only on own profile, nothing sent before the click, nothing saved before Save.
- [x] 3.2 `xh-ai-about` in the worker with its own fixed prompt, one string answer of at most 600 characters. Unit test: prompt keeps page text in the user message; answer longer than 600 is clipped.

## 4. Xhandy Cloud
- [x] 4.1 `cloudBody` sends `prefs` only when set. Unit test.
- [x] 4.2 xhandy-web (feat/custom-prompts, merged into launch/milestone-a 2026-11-26): optional strict `prefs` in `draftInputSchema`, same layers in `draftPrompt`, retry once on unreadable output, privacy page sentence. vitest; `pnpm check`.

## 5. Docs and check
- [x] 5.1 README (feature list, Chinese section, Privacy), PRIVACY.md.
- [x] 5.2 (eval run 2026-11-26: 0 format failures, 0 wrong language, generic openers 2/90. Blind read 2026-11-26: Jack found A and B about the same and accepted the new prompt, since users can edit it themselves) Run `scripts/prompt-eval.mjs` on the 30 real posts with a sample About me and the default Avoid list; side-by-side report against the task-fix run; meets the pass mark in design.md (blind read by Jack is the named manual check).
- [x] 5.3 `npm test`, `CHROMIUM=/usr/bin/chromium npm run e2e`, cross-review.
