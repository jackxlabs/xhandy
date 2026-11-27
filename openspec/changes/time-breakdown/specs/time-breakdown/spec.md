## ADDED Requirements

### Requirement: Active time on X
The extension SHALL count time on X only while an X tab is visible and focused and the user gave input (scroll, key, pointer or touch) within the last 60 seconds, SHALL let the user turn counting off with a "Count time on X" switch (default on), and SHALL store nothing beyond the existing daily seconds.

#### Scenario: User away
- **WHEN** an X tab stays in front for 10 minutes with no input
- **THEN** at most 60 seconds of that time are counted

#### Scenario: Switch off
- **WHEN** the user turns off "Count time on X"
- **THEN** no time is counted until it is turned on again

### Requirement: Reply pace line
The popup SHALL show one line 「今天每 N 分钟回复 1 条」 (English: "1 reply every N min on X today"), N = round(counted minutes / replies) and at least 1, only when today has at least 1 reply and at least 5 counted minutes.

#### Scenario: Pace
- **WHEN** today has 36 counted minutes and 6 replies
- **THEN** the popup shows 「今天每 6 分钟回复 1 条」

#### Scenario: No replies yet
- **WHEN** today has 40 counted minutes and 0 replies
- **THEN** no pace line is shown
