# Spec Delta

## Purpose

Let users explicitly connect their Xhandy account and request cloud writing candidates while retaining control of all actions on X.

## ADDED Requirements

### Requirement: Optional account connection
Login SHALL request optional host permission before opening the localized extension login URL. Only auth.session messages from the exact production origin with valid token and future expiry SHALL be accepted. Account requests SHALL originate in the worker.

#### Scenario: Untrusted handoff
- **WHEN** another origin or malformed session sends a message
- **THEN** no session is stored and no request is sent

#### Scenario: Permission denied
- **WHEN** login permission is denied
- **THEN** no login tab opens and the error is localized

### Requirement: Local session lifecycle
Tokens SHALL remain outside exports, survive imports unchanged, and be deleted on reset. A 401 SHALL clear the matching local session and prompt reconnection. Sign-out SHALL revoke the supplied session ID before clearing locally; absent IDs or failed revocation SHALL be disclosed with a website account link.

#### Scenario: Late unauthorized response
- **WHEN** a previous session receives 401 after a new login
- **THEN** the new session is preserved

#### Scenario: Export import and reset
- **WHEN** the user moves or clears data
- **THEN** no token is exported or imported, imported AI is off, and reset deletes the local session

### Requirement: Account status
The bilingual account section SHALL show email, tier, monthly usage and quota from the authenticated endpoints and offer refresh, sign-out and an upgrade link for free accounts.

#### Scenario: Signed in
- **WHEN** the account section opens after login
- **THEN** account details are fetched without generating drafts

### Requirement: Explicit cloud generation
Xhandy Cloud SHALL be first in the provider list, selectable after login without a key. Unconfigured AI SHALL offer cloud login and own-key settings. Enabled cloud generation SHALL send bounded structured input, language, tone, up to five samples and n=3; postText/draft SHALL be at most 2000 characters and samples at most 300.

#### Scenario: Manual insertion
- **WHEN** cloud candidates arrive
- **THEN** remaining usage is shown and the editor stays unchanged until the user selects a candidate; sending remains manual

### Requirement: Safe cloud failures
Quota exhaustion SHALL display a validated reset date when available and an upgrade link. Daily limits SHALL suggest tomorrow. Budget, disabled, unconfigured and provider failures SHALL suggest retry or own-key settings. Rate limits and expired sessions SHALL have localized messages.

#### Scenario: Quota exhausted
- **WHEN** the server returns AI_QUOTA_EXCEEDED
- **THEN** the composer preserves the draft and shows reset information and an upgrade link
