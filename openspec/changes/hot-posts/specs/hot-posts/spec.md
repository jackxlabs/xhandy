# Spec Delta

## Purpose
Hot posts keep, for a few days, the fast-growing posts the user has scrolled past on X, so the user can come
back to them and see what is taking off among the accounts they follow, using only what X already showed
them.

## ADDED Requirements

### Requirement: Which posts are kept
Xhandy SHALL keep a post as hot when it was shown on the page, is not older than the stale-post limit in settings (48 hours by default), its
views per hour reach the warm heat threshold in settings, and it is not a reply, not the user's own post and
not promoted. It SHALL keep the post's id, author handle, and when known the display name, text cut at 600
characters, posted time, views, likes and replies, its views per hour and when it was last seen. Seeing the
post again SHALL refresh these numbers. Posts X sent but never showed on the page SHALL NOT be kept.

#### Scenario: A post taking off
- **WHEN** the user scrolls past a 2-hour-old post with 10K views and the warm threshold is 1000/h
- **THEN** the post is kept as hot with 5K/h

#### Scenario: Below the threshold
- **WHEN** the user scrolls past a post at 300 views per hour
- **THEN** it is not kept

#### Scenario: Promoted post
- **WHEN** a promoted post above the threshold is shown in the timeline
- **THEN** it is not kept

#### Scenario: Reply
- **WHEN** a fast-growing reply is shown in a conversation
- **THEN** it is not kept

### Requirement: How long and how many
Hot posts SHALL be removed 7 days after they were last seen, and at most 300 SHALL be kept; over that, the
posts with the lowest views per hour SHALL be removed first.

#### Scenario: Aged out
- **WHEN** a hot post was last seen 8 days ago
- **THEN** it is no longer listed or stored

### Requirement: Hot posts view
The side panel SHALL have a "Hot posts / 热帖" view, opened with Alt+T or from the toolbar popup, with two
tabs: "Seen by me / 我刷到的" listing all hot posts, and "From people I follow / 我关注的人的" listing those
whose author Xhandy knows the user follows. Both SHALL sort by views per hour, highest first, and the search
box SHALL filter by text, handle or name ignoring case. Each row SHALL link to the post and show views per
hour, age and the counts known. The open tab SHALL be restored with the panel.

#### Scenario: Following tab
- **WHEN** the list holds hot posts from an account the user follows and from one they do not
- **THEN** the following tab shows only the first

#### Scenario: Tab restored
- **WHEN** the user is on the following tab, clicks a row and the post loads
- **THEN** the panel is open on the hot view, following tab

### Requirement: No reading beyond the page
Hot posts SHALL be built only from data X sent to pages the user opened. Xhandy SHALL NOT make requests,
open pages, or scroll to find hot posts.

#### Scenario: Idle tab
- **WHEN** an X tab stays open with no scrolling for an hour
- **THEN** no new hot posts are added except from posts X itself added to the page

### Requirement: Switch, clearing, export and import
The features section SHALL have a "Hot posts / 热帖" switch, on by default. When off, nothing SHALL be kept,
Alt+T SHALL do nothing, the popup SHALL hide the view's row and an open hot view SHALL close. A "Clear hot
posts" button SHALL empty the list after confirmation. Export SHALL include hot posts, import SHALL accept
files with or without them and drop invalid or expired entries, and clearing all data SHALL empty them.

#### Scenario: Switch off
- **WHEN** the switch is off and the user scrolls past a fast-growing post
- **THEN** nothing is kept

#### Scenario: Old export
- **WHEN** the user imports an export made before this change
- **THEN** the import succeeds and the hot list is empty
