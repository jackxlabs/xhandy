## ADDED Requirements

### Requirement: Time split into replying and reading
The extension SHALL count foreground time on X per local day in five internal categories (reply, home, post, notifications, other), SHALL show it as two buckets (replying and writing; reading) in the popup and on the options page, SHALL keep it only in the browser, and SHALL keep at most 90 days.

#### Scenario: Popup card
- **WHEN** the user spent 72 minutes on X today, 18 of them with a reply box open
- **THEN** the popup shows 「在 X 上 1 小时 12 分 · 回复 18 分钟（25%）」 (English: "1 h 12 min on X · 18 min replying (25%)") and a two-colour bar

#### Scenario: Two X windows
- **WHEN** two X windows are in front at the same time for 10 minutes
- **THEN** those 10 minutes are counted once

#### Scenario: Retention
- **WHEN** a new day starts
- **THEN** earlier days are stored as per-category totals and days older than 90 days are removed

#### Scenario: Pause
- **WHEN** the user turns on "Pause time tracking"
- **THEN** no new time is recorded until they turn it off
