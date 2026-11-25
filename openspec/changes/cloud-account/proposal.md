# Proposal

## Why

People without an API key need an explicit, optional path to cloud AI. Account status and quota feedback should be visible without changing the manual writing workflow.

## What Changes

- Add account login, local session storage, account status and sign-out.
- Add Xhandy Cloud as the first AI provider, bounded structured requests, localized quota errors and remaining usage.
- Offer setup choices when AI is unconfigured, without enabling networking automatically.
- Update bilingual documentation, privacy disclosures and version to 0.9.0.
- Out of scope: server changes, payments, packaging, publishing and automatic X actions.

## Capabilities

### New Capabilities
- `cloud-account`: Optional extension account sessions and cloud AI access.

### Modified Capabilities
None. The pending ai-assist change remains the baseline for manual candidate insertion.

## Impact

`src/background.js`, new account worker module, `src/lib/ai.js`, `src/lib/ai-composer.js`, `src/lib/store.js`, `src/options/`, `src/locales/`, `manifest.json`, `package.json`, README, PRIVACY and tests. No new dependency. The worker alone sends API requests; login and AI require explicit user actions and optional host permission. Tokens stay outside exported store parts, import preserves them, reset deletes them. Nothing clicks or sends on X.
