-- Migration number: 0350
-- Which browser a client's session was opened on: the SHA-256 of a name the browser keeps in a cookie, which says
-- nothing of a person (docs/decisions/0029-sessions.md). A sign in ends the other client sessions of its browser. Null
-- for a session opened before this, or by a page that names none. The code already deployed neither reads nor writes it.
ALTER TABLE sessions ADD COLUMN browser TEXT;
CREATE INDEX sessions_by_browser ON sessions (browser) WHERE browser IS NOT NULL;
