-- Migration number: 0259
-- The PostHog cohorts Growth marks for the console, and which of our clients are in each, as the daily sync last found
-- them (docs/posthog/DESIGN.md). A member is found by the key they are measured under; a key we hold no one for is
-- counted in PostHog's number and nothing else of it is kept.

CREATE TABLE usage_cohorts (
  posthog_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  -- How many PostHog counts in it, ours or not.
  posthog_count INTEGER NOT NULL DEFAULT 0,
  -- PostHog's last calculation of it, so its members are read again only once that changes.
  calculated_at TEXT,
  synced_at TEXT NOT NULL,
  -- When PostHog no longer had it, or it lost its console mark; its members' rows are kept as they stood.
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
