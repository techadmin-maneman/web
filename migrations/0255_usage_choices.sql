-- Migration number: 0255
-- Whether a client's use of the app is measured: on until they turn it off in Profile › Privacy, each change its own
-- row. Not a consent, being on unless turned off, so a table of its own; append-only, as consents are.

CREATE TABLE usage_choices (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  measured INTEGER NOT NULL CHECK (measured IN (0, 1)),
  -- Where the change was made: app_profile, the app's Profile › Privacy.
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX usage_choices_person ON usage_choices (person_id, created_at);

CREATE TRIGGER usage_choices_no_update
BEFORE UPDATE ON usage_choices
BEGIN
  SELECT RAISE(ABORT, 'usage choices are append-only');
END;

CREATE TRIGGER usage_choices_no_delete
BEFORE DELETE ON usage_choices
BEGIN
  SELECT RAISE(ABORT, 'usage choices are append-only');
END;
