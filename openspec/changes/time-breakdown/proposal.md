# Proposal

## Why
The popup shows "time on X today", counted every 15 s while an X tab is visible and focused. Two problems: it counts time when the user is away (tab in front, screen locked, phone call), and the number alone says nothing about growth. A user (`ffcclabs`) built a per-category timer with a daily history page (`9e025c8`); he agreed we use his work.

Adversarial review (Gemini Carbon, 2026-11-26) of the first draft (two buckets "replying vs reading", interval storage, history on the options page) showed: minutes spent typing are a cost, not growth (faster replies with AI drafts would look worse); a "25%" needs explaining; interval storage records exact session timestamps; worker batching races "Delete all data"; and a history view in settings is analytics nobody acts on (brand: not a flashy dashboard). CEO decision: cut it down to what helps an impatient user.

## What Changes
- **Count only active time.** The existing 15 s tick counts only when the X tab is visible and focused **and** the user scrolled, typed, clicked or touched within the last 60 s. Locked screen, a call, a tab left open: not counted. (His idea of a stricter foreground check, made stricter.)
- **One positive switch:** "Count time on X" / 「统计在 X 上的时间」 in Options → General next to "Show the stats bar on X", default on. Off means nothing is counted and the time cell shows a dash.
- **One quiet line, only when it means something.** Under the Today grid in the popup, when today has at least 1 reply and at least 5 counted minutes: "1 reply every 6 min on X today" / 「今天每 6 分钟回复 1 条」. Nothing on day one, nothing with zero replies (no nagging). Faster replying (AI drafts) makes this number better, which matches what the user wants.
- **No new storage.** Uses `days[day].seconds` and `days[day].replies` that already exist. No intervals, no categories, no worker messages, nothing new in backups or privacy beyond the sentence that time counts only while active.
- **Cut from his version:** interval storage, five categories, the time history page, the floating badge on X, the green palette, hh:mm:ss, the second service worker.

Credit: the commit carries `Co-authored-by: ffcclabs <340524168+ffcclabs@users.noreply.github.com>` (the stricter foreground idea and the push for more useful time data are his); README credits.

### Out of scope
- Time history, categories, goals or reminders; revisit only if users ask.

## Impact
`src/content.js` (activity gate on the tick), `src/options/` (switch), `src/popup/` (line), `src/lib/store.js` (setting default), locales, `PRIVACY.md` and `README.md` (one sentence), tests (unit for the gate and the line's thresholds; e2e for the line and the switch).
