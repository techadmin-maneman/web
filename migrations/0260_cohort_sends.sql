-- Migration number: 0260
-- Growth's WhatsApp messages to a PostHog cohort's members (ADR 0367): a row for each member a send queued one for,
-- so no one gets one template twice within the gap. A cohort's message is WhatsApp's alone, as the nudges are, so
-- 0252's two triggers are made again leaving it out.
-- backfill: none. No message of this kind was written before it.

CREATE TABLE cohort_sends (
  id TEXT PRIMARY KEY,
  cohort_id INTEGER NOT NULL REFERENCES usage_cohorts (posthog_id),
  person_id TEXT NOT NULL REFERENCES people (id),
  -- The cohort template sent (COHORT_TEMPLATES, src/config/message-templates.ts).
  template TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Who has had a template within the gap.
CREATE INDEX cohort_sends_person_template ON cohort_sends (person_id, template, created_at);

DROP TRIGGER client_app_alerts_beside_messages;
DROP TRIGGER client_app_alerts_beside_messages_ready;

CREATE TRIGGER client_app_alerts_beside_messages AFTER INSERT ON outbound_messages
WHEN NEW.state NOT IN ('skipped', 'waiting') AND NEW.kind NOT IN (
  'waitlist_confirmation', 'consultation_exists', 'book_in_app', 'address_on_account', 'address_not_served',
  'messages_stopped', 'payment_link', 'consultation_soon', 'fit_nudge', 'fit_last_nudge', 'review_request',
  'referral_nudge', 'cohort_message'
)
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, NEW.kind, NEW.subject_kind, NEW.subject_id, 'message:' || NEW.id,
          NEW.created_at);
END;

CREATE TRIGGER client_app_alerts_beside_messages_ready AFTER UPDATE OF state ON outbound_messages
WHEN OLD.state = 'waiting' AND NEW.state = 'queued' AND NEW.kind NOT IN (
  'waitlist_confirmation', 'consultation_exists', 'book_in_app', 'address_on_account', 'address_not_served',
  'messages_stopped', 'payment_link', 'consultation_soon', 'fit_nudge', 'fit_last_nudge', 'review_request',
  'referral_nudge', 'cohort_message'
)
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, NEW.kind, NEW.subject_kind, NEW.subject_id, 'message:' || NEW.id,
          NEW.queued_at);
END;
