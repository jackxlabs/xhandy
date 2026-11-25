# Design

## Context

See proposal.md. Existing AI has an opt-in worker and native candidate insertion. The server authentication contract and routes were inspected read-only on 2026-11-24.

## Goals / Non-Goals

Keep cloud tokens and networking in the worker, reuse the composer, and keep imported data offline. Do not change X selectors or server code.

## Decisions

- Use a fixed production origin, exact external sender.origin validation, bounded session fields and a prior permission grant. No runtime base override, token decoding, redirect or cookie authentication. Test setup rewrites the constant and manifest only in a temporary extension copy.
- Store session in xh:account outside PARTS. Options requests sanitized account status via messaging; content never reads the token. No schema migration is needed for an independent secret key.
- Login grants account communication only. Cloud generation still requires selecting the provider and enabling AI. The unconfigured composer exposes setup choices but sends no generation request while disabled. Existing configured users disabling AI still lose composer controls.
- Use /me, /entitlements and /usage when the account section opens or the user refreshes it; no polling. Cloud connection test reads usage and consumes no generation quota.
- Reuse generation timeout/cancellation and bounded JSON reader for both providers. Cloud sends structured fields (no prompt), three candidates, Unicode-safe clipping within UTF-16 limits to also satisfy stricter JS validators, and at most five samples. Show sanitized usage without persisting content.
- Server errors are mapped from allowlisted codes only; quota reset is validated as a timestamp. Unknown bodies are never displayed.
- Current login.tsx sends only token and expiresAt; /me has no session ID and bearer callers cannot list sessions. Accept optional id/sessionId for forward compatibility. Without an ID, clear locally and explicitly tell the user to revoke from the website Account page. Never guess an ID or claim server revocation succeeded. This known integration gap needs the website to include the already-created session.id in its handoff.
- Sign-out clears local credentials even on network failure; failures disclose that remote revocation was not confirmed. Compare session tokens before clearing on late 401/sign-out so a newly logged-in session survives.
- Keep sign-out notices through storage notifications and account section refreshes until a new sign-in. Transient account errors retain refresh/sign-out controls while a valid local session remains.
- Treat empty 204 revocations as success and map non-JSON HTTP failures by status. Usage is an auxiliary lookup: a failure must not replace a known quota error or discard fetched email/tier; an explicit 401 still clears the matching session.
- Reuse one Unicode clipping helper and derive a separate host permission pattern without ports. Requests and external sender checks retain the exact origin, including ports in disposable test copies.

## Risks / Trade-offs

- Missing /usage and /ai/x-draft in the inspected server checkout → implement the brief's contract; verify against a local fake server, record live integration as unverified.
- Broad existing optional HTTPS permission → explicitly list xhandy.app and request only its origin for login.
- Session race on reset/sign-out → serialize external handoff and account clears, cancel active AI on account changes, and suppress stale responses.
- Server usage shape is not implemented yet → accept the documented flat usage object or a usage envelope; invalid usage is shown as unavailable, never invented.

## Migration Plan

Bump manifest/package to 0.9.0. Preserve existing AI settings and keys; no automatic cloud selection or enabling. Reset deletes the new key. No pack, commit, push or release.

Store version 6 remembers prior AI configuration when AI was enabled or the own-provider credential key exists (including an empty Ollama key). Check key presence via getBytesInUse without reading its secret into content scripts. Fresh installations still offer setup; explicitly saving disabled AI hides the toolbar even when an unfinished Custom endpoint fails validation. Migration writes only settings and version and retries failed writes.

## Review fixes and verification (2026-11-24)

- Original Gemini Neon report: `/home/jack/.cache/hq-review/x-helper/20261124-162743-388551/report.md`. Re-ran `node REVIEW/proof/verify.mjs` in its review copy: all original defect reproductions confirmed. Must-fix 1–5, should-fix 6–7 and optional 8 are addressed, with regression coverage in `test/account.test.js`, `test/ai-ui.test.js`, `test/ai.test.js` and `test/store.test.js`.
- `npm test`: passed all 13 test files. Running each test file separately with `node <test-file>` also passed all 185 individual tests. Restoring the pre-fix implementations in `/tmp/xhandy-fix-regression` makes the new defect tests fail, including logout notification order, disconnected controls, HTML/204 handling, auxiliary usage failures, legacy migration and null session IDs.
- `node --check test/cloud-e2e.mjs` and `git diff --check`: passed. Browser cases cover transient account errors, usage failure, HTML draft errors, 204 logout and persistent missing-ID revocation warnings. Chromium e2e is intentionally left for Jack per this task's instruction: `CHROMIUM=/usr/bin/chromium npm run e2e`.
- High-risk paths: account/session handling, optional host permissions and storage migration. No new shortcut. The migration uses the existing Chrome storage API's [getBytesInUse](https://developer.chrome.com/docs/extensions/reference/api/storage/StorageArea) to check credential presence without loading its value.
- Independent re-review attempted with the cross-review skill (`--deep`, cache redirected to `/tmp/xhandy-review-cache`). It could not start: the sandbox blocks agy's log directory and local listening socket. No fresh independent approval is claimed. Failure details: `/tmp/xhandy-review-cache/hq-review/x-helper/20261124-171454-2/agy.err`.
- Not verified: Chromium execution, real xhandy.app integration and packaging. No commit, push, upload or publication performed.
- Existing navigation issues noted by the original review remain separate follow-ups: own-key setup should open the AI section directly; switching options sections should keep URL hashes in sync.
