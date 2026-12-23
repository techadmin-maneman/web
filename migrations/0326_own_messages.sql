-- The messages and calls ops write themselves for a flow. A message's words are versions in message_wordings, by its ID
-- here; a call's are versions of their own, approved with us alone.

CREATE TABLE flow_messages (
  -- 'own_' and a random end, which no template of the code's begins with.
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- What ops say it is, which its consent follows from (src/policy/own-messages.ts).
  kind TEXT NOT NULL CHECK (kind IN ('visit', 'promotional')),
  -- Whether the flow it is for is about a visit, so its words may say the visit's day.
  about_visit INTEGER NOT NULL CHECK (about_visit IN (0, 1)),
  -- The code's message it was copied from, whose details its words say and which it goes as; NULL for one of ops' own.
  copied_from TEXT,
  -- New at each change, so a change made over an older one is refused.
  revision TEXT NOT NULL,
  made_by TEXT NOT NULL,
  made_at TEXT NOT NULL,
  changed_by TEXT,
  changed_at TEXT
);

-- The template WhatsApp passed these words as, where they were copied with it; NULL where that is their own name.
ALTER TABLE message_wordings ADD COLUMN sent_as TEXT;

CREATE TABLE call_wordings (
  id TEXT PRIMARY KEY,
  flow_id TEXT NOT NULL REFERENCES flows (id),
  -- The step that calls, by its ID in the flow's versions.
  step TEXT NOT NULL,
  version INTEGER NOT NULL,
  -- The script in both languages, what to find out, the tries, the hours apart and the longest wait (JSON).
  words TEXT NOT NULL,
  revision TEXT NOT NULL,
  set_by TEXT NOT NULL,
  set_at TEXT NOT NULL,
  -- One approval for both languages; NULL until someone gives it.
  approved_by TEXT,
  approved_at TEXT,
  UNIQUE (flow_id, step, version)
);

-- The app is told of neither kind of message ops write: 'flow_message' joins the kinds left out.

DROP TRIGGER client_app_alerts_beside_messages;
DROP TRIGGER client_app_alerts_beside_messages_ready;

CREATE TRIGGER client_app_alerts_beside_messages AFTER INSERT ON outbound_messages
WHEN NEW.state NOT IN ('skipped', 'waiting') AND NEW.kind NOT IN (
  'waitlist_confirmation', 'consultation_exists', 'book_in_app', 'address_on_account', 'address_not_served',
  'messages_stopped', 'payment_link', 'consultation_soon', 'fit_nudge', 'fit_last_nudge', 'review_request',
  'referral_nudge', 'cohort_message', 'own_patch_welcome', 'own_patch_nudge', 'advance_link', 'flow_message'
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
  'referral_nudge', 'cohort_message', 'own_patch_welcome', 'own_patch_nudge', 'advance_link', 'flow_message'
)
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, NEW.kind, NEW.subject_kind, NEW.subject_id, 'message:' || NEW.id,
          NEW.queued_at);
END;
