-- Migration number: 0273
-- contract: docs/decisions/0391-cohorts-before-a-booking.md
-- cohort_sends made again, its cohort nullable: nothing points at it, and the Worker already deployed writes it as before.
-- backfill: each cohort_sends row once, with its index: none or a few dozen rows.

-- When a WhatsApp code proved the number it was left with.
ALTER TABLE leads ADD COLUMN number_proved_at TEXT;
-- The pincode they last gave with it, when, and whether we took new clients there then.
ALTER TABLE leads ADD COLUMN pincode TEXT;
ALTER TABLE leads ADD COLUMN pincode_at TEXT;
ALTER TABLE leads ADD COLUMN pincode_served INTEGER CHECK (pincode_served IN (0, 1));

-- Growth › Cohorts reads the last 30 days' leads, and whoever wrote in them.
CREATE INDEX leads_by_created ON leads (created_at);

-- Whether a number was proved lately, asked as a lead is kept with it.
CREATE INDEX number_codes_proved ON number_codes (mobile_hash, verified_at) WHERE verified_at IS NOT NULL;

CREATE TABLE cohort_sends_widened (
  id TEXT PRIMARY KEY,
  -- The PostHog cohort it was sent to, or else the cohort of leads.
  cohort_id INTEGER REFERENCES usage_cohorts (posthog_id),
  -- The cohort of leads it was sent to (LEAD_GROUPS, src/policy/lead-groups.ts).
  lead_group TEXT,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- The cohort template sent (COHORT_TEMPLATES, src/config/message-templates.ts).
  template TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK ((cohort_id IS NULL) != (lead_group IS NULL))
);

INSERT INTO cohort_sends_widened (id, cohort_id, person_id, template, created_at)
SELECT id, cohort_id, person_id, template, created_at FROM cohort_sends ORDER BY rowid;

DROP TABLE cohort_sends;

ALTER TABLE cohort_sends_widened RENAME TO cohort_sends;

CREATE INDEX cohort_sends_person_template ON cohort_sends (person_id, template, created_at);
