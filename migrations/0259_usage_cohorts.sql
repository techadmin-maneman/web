-- Migration number: 0259
-- contract: docs/decisions/0366-posthog-cohorts-in-the-console.md
-- The PostHog cohorts Growth marks for the console and our clients in each, found by their keys, as the hourly sync
-- last found them (ADR 0366). New tables, and a trigger whose DELETE touches only the new usage_cohort_members: the
-- Worker already deployed reads and writes none of it.

CREATE TABLE usage_cohorts (
  posthog_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  -- How many PostHog counts in it, ours or not.
  posthog_count INTEGER NOT NULL DEFAULT 0,
  -- PostHog's last calculation of it, so its members are read again only once that changes.
  calculated_at TEXT,
  -- The run that last found its members as PostHog has them; null before one has.
  synced_at TEXT,
  -- When PostHog no longer had it, or it lost its console mark; its members left then.
  removed_at TEXT
);

CREATE TABLE usage_cohort_members (
  cohort_id INTEGER NOT NULL REFERENCES usage_cohorts (posthog_id),
  person_id TEXT NOT NULL REFERENCES people (id),
  joined_at TEXT NOT NULL,
  left_at TEXT,
  PRIMARY KEY (cohort_id, person_id, joined_at)
);

-- A client's cohorts, for their page and Care's chat.
CREATE INDEX usage_cohort_members_person ON usage_cohort_members (person_id);

-- One open membership a client in each cohort.
CREATE UNIQUE INDEX usage_cohort_members_open ON usage_cohort_members (cohort_id, person_id) WHERE left_at IS NULL;

-- Turned measurement off: their cohorts go at once, as PostHog is to forget them.
CREATE TRIGGER usage_cohort_members_forget_when_off AFTER INSERT ON usage_choices
WHEN NEW.measured = 0
BEGIN
  DELETE FROM usage_cohort_members WHERE person_id = NEW.person_id;
END;
