## ADDED Requirements

### Requirement: Old and new X data formats
The page hook SHALL read post text, time, counts, reply target, quotes, mentions, author followers and the signed-in user from both X's older GraphQL fields and its newer ones (`details`, `counts`, `reply_to_results`, `reply_to_user_results`, `id_results`, `quoted_tweet_results`, `mention_entities`, `data.viewer`), and SHALL read the GraphQL payloads X embeds as JSON strings in inline scripts of the first page using JSON parsing only. It SHALL NOT send any request of its own or execute page code.

#### Scenario: New-format reply
- **WHEN** X returns a post whose text is in `details.full_text`, whose time is in `details.created_at_ms` and whose reply target is in `reply_to_user_results`
- **THEN** the post's badge shows its age and views, and if it is the user's own reply it appears in reply review with the right target

#### Scenario: First-page data
- **WHEN** the first page embeds the timeline payload in an inline script and no GraphQL request follows
- **THEN** the badges for those posts still show views and age

#### Scenario: Unrelated inline script
- **WHEN** an inline script contains `requestId` but no JSON payload
- **THEN** nothing is read and no error is thrown
