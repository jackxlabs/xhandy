## MODIFIED Requirements

### Requirement: About me from the user's own profile
On the user's own profile, with AI on, the extension SHALL show a Draft About me button, for the user's own key and for Xhandy Cloud. Pressing it SHALL read only the bio and the user's own posts already on the page, send one AI request, and show the result in an editable box. Nothing SHALL be sent before the press and nothing SHALL be saved before the user presses Save. With Xhandy Cloud the request SHALL carry only the bio, the posts and the language, and the brief SHALL be clipped to 600 characters and rejected if it contains the session token.

#### Scenario: Someone else's profile
- **WHEN** the user opens another account's profile
- **THEN** no Draft About me button appears

#### Scenario: Cancel
- **WHEN** the user presses Cancel on the drafted brief
- **THEN** About me is unchanged

#### Scenario: Xhandy Cloud
- **WHEN** the provider is Xhandy Cloud, the user is signed in and presses Draft About me on their own profile
- **THEN** one request with mode about and only the profile goes to xhandy.app, and the brief appears for editing without being saved
