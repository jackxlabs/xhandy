# Tasks

Same branch, after `modern-x-data`.

## 1. Counting
- [x] 1.1 Activity gate (input within 60 s) and the "Count time on X" switch (default on). Check: unit test with fake timers: no input for 61 s stops counting, input resumes it; switch off counts nothing; e2e: switch persists.

## 2. Popup line
- [x] 2.1 「今天每 N 分钟回复 1 条」 / "1 reply every N min on X today" when replies ≥ 1 and minutes ≥ 5; hidden otherwise. Check: unit test for thresholds and rounding (N = round(minutes / replies), at least 1); e2e screenshot at popup width in both languages; day-one popup unchanged.

## 3. Docs and check
- [x] 3.1 PRIVACY.md, README (one sentence each, both languages), credits. `npm test`, e2e, review.
