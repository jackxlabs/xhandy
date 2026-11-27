# Proposal

## Why
The popup already shows "time on X today" (one number, `days[day].seconds`, counted while an X tab is in front). It says nothing useful about growth: an hour of scrolling and an hour of replying look the same. Replying is what grows an account on X (brand positioning: people who grow by replying by hand). A user (`ffcclabs`) built a per-category timer with a daily history page on his fork (`9e025c8`); he agreed we use it. His version works but is off-brand (its own green palette), adds a second service worker, a floating badge on X pages, stores every 5-second segment forever and shows hh:mm:ss everywhere.

CEO decision (2026-11-26): keep his idea and his interval logic, cut and reshape the rest.

## What Changes
- **Two buckets, one insight.** Time on X splits into *Replying and writing* (a reply or post box is focused or open) and *Reading* (everything else). The popup's time card becomes: "1 h 12 min on X · 18 min replying (25%)" / 「在 X 上 1 小时 12 分 · 回复 18 分钟（25%）」 with a thin two-colour bar. No hh:mm:ss; minutes, hours above 60.
- **History on the options page,** not a new page: a "Time on X" section with the last 7 days (bars: replying vs reading) and a 30-day total. Brand tokens from the existing options page; both languages; works at popup and options widths.
- **Finer categories stay internal.** His `reply/home/post/notifications/other` classifier is kept for the two buckets (reply → replying; the rest → reading); the stored data keeps the five categories so a later view can show them.
- **Storage:** today keeps his merged intervals (so two X windows are not double counted); at the first write of a new day, earlier days are compacted to per-category totals in seconds; days older than 90 days are dropped. Writes are batched in the worker (at most one storage write per 30 s, plus on tab hide). Included in backup export/import and cleared by "Clear all data". Never synced, never sent anywhere.
- **One service worker.** His `time-worker.js` handlers move into `src/background.js` with the same sender checks (X top frame for records; options page for pause).
- **Pause:** a "Pause time tracking" switch in the options section (his pause semantics). The existing `seconds` counter keeps counting for old data and becomes the fallback for days without intervals ("not split").
- **Cut:** the floating detail badge on X pages, the separate `time.html` page, the green palette, hh:mm:ss.

Credit: `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>` on the commits that use his code; README credits.

### Out of scope
- Goals, reminders or notifications about time ("you have scrolled 30 min"): maybe later, opt-in only.
- Cloud sync of time data.

## Impact
- New `src/lib/time-usage.js` (his, adapted: buckets, compaction, retention), `src/background.js` (handlers, batching), `src/content.js` (heartbeat, reply-box detection), `src/popup/` (card), `src/options/` (section, pause), `src/lib/store.js` (defaults, clean, backup, clear), locales, `PRIVACY.md`, `README.md`, tests (unit for record/compaction/retention/summary; e2e for the popup card and options section).
