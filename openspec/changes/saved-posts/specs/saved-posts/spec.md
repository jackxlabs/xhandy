# Spec Delta

## Purpose
Saved posts turn the posts a user bookmarks on X into a private, searchable library kept in their own
browser, built only from what the user did and what X already sent to the page.

## ADDED Requirements

### Requirement: A confirmed bookmark is saved
When the user bookmarks a post on X and X answers that the bookmark was made, Xhandy SHALL save the post to
the library with its id, author handle, and, when X sent them to the page, the author's display name, the
text cut at 600 characters, the time it was posted and its views, likes and replies, plus the time it was
saved. A bookmark X refuses or that fails SHALL NOT be saved. Xhandy SHALL NOT bookmark anything itself.

#### Scenario: Bookmark from the timeline
- **WHEN** the user bookmarks a post they scrolled past and X answers Done
- **THEN** the post is in the library with its text, author and counts

#### Scenario: Failed bookmark
- **WHEN** X answers the bookmark request with an error
- **THEN** nothing is added to the library

#### Scenario: Text not seen yet
- **WHEN** the user bookmarks a post whose data Xhandy has not seen on this page
- **THEN** the post is saved without text, its row says to open it on X, and the text is filled in the
  next time X sends that post's data

### Requirement: A confirmed removal is removed
When the user removes a bookmark on X and X answers that it was removed, Xhandy SHALL delete the post from
the library.

#### Scenario: Remove bookmark
- **WHEN** the user removes the bookmark of a saved post and X answers Done
- **THEN** the post is no longer in the library

### Requirement: Bookmarks page backfill
When X loads posts for the user's bookmarks page, Xhandy SHALL save each of them as if bookmarked, keeping
the saved time of posts already in the library. Posts first seen this way SHALL be marked as saved before
Xhandy and sort by their posting time. Xhandy SHALL NOT scroll, click or request more pages; only what the
user loads is saved. Timelines other than the full bookmarks list (search, folders) SHALL NOT be read as
bookmarks.

#### Scenario: Scrolling the bookmarks page
- **WHEN** the user opens their bookmarks page and scrolls until X has loaded 60 posts
- **THEN** those 60 posts are in the library and no request was made by Xhandy

#### Scenario: Already saved
- **WHEN** a post saved three days ago appears on the bookmarks page
- **THEN** its saved time is still three days ago and its counts are updated

### Requirement: Saved posts view
The side panel SHALL have a "Saved posts / 收藏" view, opened with Alt+M or from the toolbar popup, listing
the library newest saved first. The search box SHALL filter by text, handle or display name, ignoring case.
Each row SHALL show the author, up to three lines of text, how long ago it was saved (or "saved before
Xhandy") and the counts last seen, and SHALL link to the post on X. Counts never seen SHALL be left out, not
shown as 0. With an empty library the view SHALL explain how to fill it. The panel's restore, focus and
closing behaviour SHALL apply to this view as to the others.

#### Scenario: Searching
- **WHEN** the library holds a post containing "Cold Email" and the user types "cold email"
- **THEN** that post is listed and posts without the words are not

#### Scenario: Opening a post
- **WHEN** the user clicks a row
- **THEN** the post opens on X and the panel is open on the same view after the page loads

### Requirement: Library size limit
The library SHALL keep at most 3000 posts. When a save would exceed this, the posts with the oldest saved
time SHALL be dropped first. The view SHALL say that the latest 3000 saves are kept.

#### Scenario: Over the limit
- **WHEN** the library holds 3000 posts and the user bookmarks one more
- **THEN** the new post is saved and the oldest saved post is dropped

### Requirement: Switch, clearing, export and import
The features section of the settings page SHALL have a "Saved posts / 收藏库" switch, on by default. When
off, nothing SHALL be saved or removed, Alt+M SHALL do nothing, the popup SHALL hide the view's row and an
open saved view SHALL close; the library SHALL be kept. A "Clear saved posts" button SHALL empty the library
after confirmation. Export SHALL include the library, import SHALL accept files with or without it and SHALL
drop invalid entries, and clearing all data SHALL empty it.

#### Scenario: Switch off
- **WHEN** the switch is off and the user bookmarks a post
- **THEN** the library is unchanged

#### Scenario: Old export
- **WHEN** the user imports an export made before this change
- **THEN** the import succeeds and the library is empty

#### Scenario: Invalid entry in an import
- **WHEN** an import holds a saved entry whose id is not a number
- **THEN** that entry is dropped and the rest is imported
