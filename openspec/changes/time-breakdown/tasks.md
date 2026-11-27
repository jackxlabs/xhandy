# Tasks

Same branch as `modern-x-data`, after it. Commits using his code carry `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>`.

## 1. Data
- [ ] 1.1 `src/lib/time-usage.js`: his record/insert/clean/summary plus two-bucket summary, day compaction to totals and 90-day retention. Check: unit tests for overlap merge, midnight split, compaction on day change, retention, pause boundary, fallback to `seconds`.
- [ ] 1.2 Handlers in `src/background.js` with sender checks and batched writes (≤ 1 per 30 s, flush on hide). Check: unit test in test/ai-background.test.js style for sender checks and batching.
- [ ] 1.3 Store: defaults, clean, backup export/import, clear all. Check: test/store.test.js.

## 2. Surfaces
- [ ] 2.1 Popup card (one line + bar, both languages). Check: e2e on the four layouts after a scripted reply session; screenshot at popup width.
- [ ] 2.2 Options section (7-day bars, 30-day total, pause switch, empty state). Check: e2e; screenshots in both languages; keyboard reachable; contrast.

## 3. Docs and check
- [ ] 3.1 PRIVACY.md and README (what is stored, 90 days, local only), credits. `npm test`, e2e, review.
