-- Migration number: 0252
-- The two-hour reminder before a consultation and the nudges (docs/decisions/0359-reminder-and-nudges.md) are
-- WhatsApp's alone, as a payment link is: the client app's Home already shows the visit and the next step, and no
-- alert is written beside them. The two triggers of 0233 are made again leaving them out.
-- backfill: none. No message of these kinds was written before it.

DROP TRIGGER client_app_alerts_beside_messages;
DROP TRIGGER client_app_alerts_beside_messages_ready;

CREATE TRIGGER client_app_alerts_beside_messages AFTER INSERT ON outbound_messages
WHEN NEW.state NOT IN ('skipped', 'waiting') AND NEW.kind NOT IN (
  'waitlist_confirmation', 'consultation_exists', 'book_in_app', 'address_on_account', 'address_not_served',
  'messages_stopped', 'payment_link', 'consultation_soon', 'fit_nudge', 'fit_last_nudge', 'review_request',
  'referral_nudge'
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
  'referral_nudge'
)
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, NEW.kind, NEW.subject_kind, NEW.subject_id, 'message:' || NEW.id,
          NEW.queued_at);
END;
