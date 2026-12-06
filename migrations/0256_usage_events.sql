-- Migration number: 0256
-- The milestones PostHog hears of from our own records (docs/posthog/DESIGN.md): a client's consultation and first
-- fit booked and done, each payment, each refund, a visit missed and an issue raised. Each is recorded once, beside
-- the write that brings it about, to wait for the cron to send it; one PostHog must not hear of is kept as skipped,
-- with why.

CREATE TABLE usage_events (
  -- The ID PostHog is sent, so a send tried again counts once.
  id TEXT PRIMARY KEY,
  event TEXT NOT NULL CHECK (event IN ('consultation_booked', 'consultation_done', 'fit_booked', 'fit_done',
    'first_fit_paid', 'service_paid', 'refunded', 'visit_missed', 'issue_raised')),
  -- The visit, payment, refund, report or no-show case it is.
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

CREATE INDEX usage_events_due ON usage_events (next_at) WHERE state = 'pending';
CREATE INDEX usage_events_by_person ON usage_events (person_id);
