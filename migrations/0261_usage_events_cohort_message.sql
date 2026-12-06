-- Migration number: 0261
-- contract: docs/decisions/0367-messaging-a-cohort.md
-- usage_events takes 'cohort_message_sent' (ADR 0367): the table made again with the wider CHECK, its rows and indexes
-- as they were. Nothing points at it, and its columns are the same, so the Worker already deployed writes it as before.
-- backfill: each usage_events row once, with its two indexes: a few thousand writes at most.

CREATE TABLE usage_events_widened (
  -- The ID PostHog is sent, so a send tried again counts once.
  id TEXT PRIMARY KEY,
  event TEXT NOT NULL CHECK (event IN ('consultation_booked', 'consultation_done', 'fit_booked', 'fit_done',
    'first_fit_paid', 'service_paid', 'refunded', 'visit_missed', 'issue_raised', 'cohort_message_sent')),
  -- The visit, payment, refund, report, no-show case or cohort send it is.
  subject_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES people (id),
  occurred_at TEXT NOT NULL,
  -- A payment's: whether it came through a payment link. NULL for every other milestone.
  by_link INTEGER CHECK (by_link IN (0, 1)),
  -- Waiting, sent, given up after its tries, or not for PostHog (with why).
  state TEXT NOT NULL CHECK (state IN ('pending', 'sent', 'failed', 'skipped')),
  tries INTEGER NOT NULL DEFAULT 0,
  next_at TEXT,
  error TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (event, subject_id)
);

INSERT INTO usage_events_widened (id, event, subject_id, person_id, occurred_at, by_link, state, tries, next_at, error,
  sent_at, created_at)
SELECT id, event, subject_id, person_id, occurred_at, by_link, state, tries, next_at, error, sent_at, created_at
FROM usage_events;

DROP TABLE usage_events;

ALTER TABLE usage_events_widened RENAME TO usage_events;

CREATE INDEX usage_events_due ON usage_events (next_at) WHERE state = 'pending';
CREATE INDEX usage_events_by_person ON usage_events (person_id);
