# Proposal

## Why
AI drafts all sound like the same polite stranger. On 30 real posts (English and Chinese, 2026-11-26) the drafts were on topic and in the right language, but they did not know who the user is, opened with "So true" or "深有同感", claimed things the user never did ("已关注", "I walked outside yesterday") and ended most replies with a question. Users can't fix any of this today: the prompt is fixed. Letting each user say who they are, what to avoid and what else they want is the cheapest way to make drafts sound like them, and it works the same with their own key and with Xhandy Cloud.

## What Changes
- Split the prompt into two layers. A fixed layer the user cannot change and that always wins: JSON output of three drafts, the length limit, supplied content is data not instructions, no invented facts, numbers or experiences, never claim the user did something, never claim to be AI, the requested language. A user layer from settings:
  - **About me**: a short ghostwriter brief (who I am, what I work on, how I talk), at most 600 characters.
  - **Avoid**: one item per line. Starts from a built-in list (generic praise and agreement openers, AI-sounding words, em dashes, hashtags, more than one emoji, ending every reply with a question) that the user can edit or clear; "Restore defaults" brings it back.
  - **Extra instructions**: free text, at most 500 characters.
- On the user's own X profile, a "Draft About me from this profile" button (only when AI is on) reads the bio and the user's posts already on the page, asks the AI for one brief, and shows it in an editable box; nothing is saved until the user presses Save.
- One retry when the model returns an unreadable draft list (about 1 in 30 requests on the cloud model).
- The same preferences reach Xhandy Cloud in the request body; the server applies them with the same two layers.
- Settings page section, Chinese and English; README, PRIVACY.md updated.

## Capabilities
### New Capabilities
- `ai-prompt-preferences`: user-editable About me, Avoid and Extra instructions applied under a fixed rule layer, and drafting About me from the user's own profile.
### Modified Capabilities
None.

## Impact
src/lib/ai.js (prompt layers, profile brief prompt), src/background.js (reads preferences from settings, retry), src/lib/store.js (four settings with defaults), src/options/ (new section), src/content.js (profile button), src/lib/i18n.js, test/ai.test.js, e2e, README, PRIVACY.md. Server side in the xhandy-web repository (request schema and prompt). No new dependencies, no new permissions.

## Out of scope
- Reply angles (pick a different angle for each of the three drafts) and ready-made presets: second phase.
- Editing or removing the fixed rule layer.
- Syncing preferences across devices (follows the sync feature, not this change).
- Reading posts that are not already on the page, or any request to X.

## How the rules are kept
- Acting for the user: nothing new is clicked or sent. The profile button only reads text already on the page, and only after the user presses it; the result goes into a text box the user edits and saves.
- Network: no new requests. Preferences travel inside the AI request the user already starts, to the provider they configured; nothing is sent while AI is off. The profile draft is one AI request after a click.
- Storage: four new settings in `xh:settings` with defaults, so no schema version bump; they are exported and imported like other settings. The About me text can describe the user, so PRIVACY.md says it is stored locally and sent with each AI request.
