-- Migration number: 0256
-- The key each person is measured under in PostHog: the reporting copy's key for them (ADR 0146), kept once it is
-- handed to a page whose number is proved or who is signed in, so a later page's check, the nightly facts and the
-- forgetting all find it.

CREATE TABLE usage_keys (
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  usage_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  -- What PostHog was last told of them, and when; null until the nightly facts first are.
  facts_sent TEXT,
  facts_sent_at TEXT,
  -- When PostHog was told to forget them.
  forgotten_at TEXT
);
