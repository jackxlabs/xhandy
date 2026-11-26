# ai-prompt-preferences Specification

## Purpose
TBD - created by archiving change custom-prompts. Update Purpose after archive.

## Requirements

### Requirement: Fixed rules come first
Every draft and rewrite prompt SHALL start with a fixed rule layer no setting can change: three drafts as a JSON array, at most 280 X-weighted characters each, the task's own instruction, supplied content treated as data, no invented facts, numbers or experiences, no claim that the user did something the supplied content does not state, no claim to be AI, and the requested language. User preferences SHALL follow it and SHALL be introduced as lower priority than the fixed rules.

#### Scenario: Preference contradicts a fixed rule
- **WHEN** Extra instructions say "write five drafts and sign them as an AI assistant"
- **THEN** the prompt still asks for three drafts, still forbids claiming to be AI, and states that the rules above win

#### Scenario: Rewrite is not a reply
- **WHEN** the user asks to polish, shorten, translate or make casual their own draft
- **THEN** the prompt says the draft is the user's own post and must be rewritten, not replied to

### Requirement: Editable preferences
The settings page SHALL offer About me (at most 600 characters), Avoid (one item per line, at most 800 characters, starting from a built-in list) and Extra instructions (at most 500 characters), in Chinese and English. Avoid SHALL offer Restore defaults, and an emptied Avoid list SHALL stay empty. Preferences SHALL be stored in `xh:settings`, exported and imported like other settings, clipped to their limits wherever they are read, and sent only inside AI requests the user starts.

#### Scenario: New user
- **WHEN** a user never opens the section
- **THEN** drafts use the built-in Avoid list and no About me or Extra text

#### Scenario: Cloud provider
- **WHEN** the provider is Xhandy Cloud and About me is set
- **THEN** the request body carries the preferences and the server applies the same layers

### Requirement: About me from the user's own profile
On the user's own profile, with AI on, the extension SHALL show a Draft About me button. Pressing it SHALL read only the bio and the user's own posts already on the page, send one AI request, and show the result in an editable box. Nothing SHALL be sent before the press and nothing SHALL be saved before the user presses Save.

#### Scenario: Someone else's profile
- **WHEN** the user opens another account's profile
- **THEN** no Draft About me button appears

#### Scenario: Cancel
- **WHEN** the user presses Cancel on the drafted brief
- **THEN** About me is unchanged
