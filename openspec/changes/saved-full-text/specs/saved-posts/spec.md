# Spec Delta

## ADDED Requirements

### Requirement: Whole text of saved posts
For a saved post whose text X sent to the page, Xhandy SHALL keep the whole text up to 25,000 characters.
The library list SHALL keep showing and searching a preview of at most 600 characters. Hot posts SHALL keep
at most 600 characters.

#### Scenario: Bookmarking a long post
- **WHEN** the user bookmarks a post of 4,000 characters that X sent in the timeline
- **THEN** the library keeps all 4,000 characters and the row shows the first 600

#### Scenario: Long post first seen on the bookmarks page
- **WHEN** a 3,000-character post is loaded on the bookmarks page
- **THEN** its whole text is kept as for a bookmark

### Requirement: Article card
For a saved post that is an X article, Xhandy SHALL keep the article's id, title, summary and cover image
address when X sent them with the post, and the row SHALL show the title and an "Article" label. A card that
belongs to a quoted post SHALL NOT be kept for the quoting post. Image files SHALL NOT be downloaded.

#### Scenario: Article bookmarked from the timeline
- **WHEN** the user bookmarks an article post seen in the timeline
- **THEN** the library row shows its title and the "Article" label

### Requirement: Article body when the user opened it
When X sends the body of an article to the page because the user opened it, and that post is in the library
or is bookmarked within the same visit, Xhandy SHALL keep the body as text blocks with their kind, up to
100,000 characters. Xhandy SHALL NOT open articles, scroll or request anything to get a body. An article
whose body was never sent SHALL show that opening it on X once keeps its text.

#### Scenario: Open then bookmark
- **WHEN** the user opens an article on a page that sends its body, then bookmarks it
- **THEN** the body is kept

#### Scenario: Saved earlier, opened later
- **WHEN** an article was saved from the bookmarks page and the user later opens it on a page that sends its
  body
- **THEN** the body is kept from then on

#### Scenario: Page that does not send the body
- **WHEN** the user bookmarks an article on a page that sends only the card
- **THEN** the card is kept, no request is made, and the row says to open the article on X once

### Requirement: Size budget for whole texts and bodies
The whole texts and article bodies together SHALL be kept at or under 4,000,000 characters. Over that,
the whole texts and bodies of the oldest saves SHALL be dropped first while their previews and cards stay.
The settings page SHALL show how much of the budget is used.

#### Scenario: Over budget
- **WHEN** keeping a new article body would bring the total over 4,000,000 characters
- **THEN** the body is kept and the whole text or body of the oldest save is dropped, and that save still
  has its preview

### Requirement: Removal, clearing, export and import cover whole texts
Removing a bookmark, "Clear saved posts" and deleting all data SHALL remove whole texts and bodies with the
saves. Export SHALL include them; import SHALL accept files with or without them and SHALL drop entries for
posts not in the imported library.

#### Scenario: Removing a bookmark
- **WHEN** the user removes the bookmark of a saved article with a body and X answers Done
- **THEN** its preview, card and body are all gone

#### Scenario: Import of an export from before this change
- **WHEN** the user imports a file that has `saved` but no whole texts
- **THEN** the import succeeds and the saves keep their previews
