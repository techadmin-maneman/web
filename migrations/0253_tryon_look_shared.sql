-- Migration number: 0253
-- A try-on look shared, told to Meta and GA4 for retargeting alone: a table of its own, and on the job the visitor's
-- GA4 IDs and the gate's notice the claim agreed to.
-- contract: docs/decisions/0362-tryon-look-shared.md
-- backfill: none. No look is told as shared before this release; the cron sends only what is recorded after it.

ALTER TABLE tryon_jobs ADD COLUMN ga_client_id TEXT;
ALTER TABLE tryon_jobs ADD COLUMN ga_session_id TEXT;
-- The gate's notice the claim agreed to (src/config/notices.ts); null for a job claimed before this release.
ALTER TABLE tryon_jobs ADD COLUMN gate_notice TEXT;

CREATE TABLE retarget_signals (
  -- The ID each platform is sent.
  event_id TEXT PRIMARY KEY,
  signal TEXT NOT NULL CHECK (signal IN ('tryon_look_shared')),
  -- The try-on's first look: a second look of the same photograph is the same signal.
  subject_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- When WhatsApp first reported the look delivered (or read).
  occurred_at TEXT NOT NULL,
  -- Each platform's send: waiting, sent, given up after its tries, or not for it (with why).
  meta_state TEXT NOT NULL CHECK (meta_state IN ('pending', 'sent', 'failed', 'skipped')),
  meta_tries INTEGER NOT NULL DEFAULT 0,
  meta_next_at TEXT,
  meta_error TEXT,
  meta_sent_at TEXT,
  ga4_state TEXT NOT NULL CHECK (ga4_state IN ('pending', 'sent', 'failed', 'skipped')),
  ga4_tries INTEGER NOT NULL DEFAULT 0,
  ga4_next_at TEXT,
  ga4_error TEXT,
  ga4_sent_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (signal, subject_id)
);

CREATE INDEX retarget_signals_meta_due ON retarget_signals (meta_next_at) WHERE meta_state = 'pending';
CREATE INDEX retarget_signals_ga4_due ON retarget_signals (ga4_next_at) WHERE ga4_state = 'pending';
CREATE INDEX retarget_signals_by_person ON retarget_signals (person_id);
