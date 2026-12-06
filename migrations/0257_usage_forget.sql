-- Migration number: 0257
-- When PostHog is to forget a client (docs/posthog/DESIGN.md): set as they are erased or turn measurement off, cleared
-- once it has, so the job that tells it reads only the clients waiting.

ALTER TABLE usage_keys ADD COLUMN forget_from TEXT;

CREATE INDEX usage_keys_to_forget ON usage_keys (forget_from) WHERE forget_from IS NOT NULL;

-- Turned off: PostHog is to forget what it holds of them, unless it is waiting to already or has.
CREATE TRIGGER usage_keys_forget_when_off AFTER INSERT ON usage_choices
WHEN NEW.measured = 0
BEGIN
  UPDATE usage_keys SET forget_from = NEW.created_at
   WHERE person_id = NEW.person_id AND forget_from IS NULL AND forgotten_at IS NULL;
END;

-- Turned back on: before PostHog forgot them, they chose to stay; after, it hears of them afresh.
CREATE TRIGGER usage_keys_measured_again AFTER INSERT ON usage_choices
WHEN NEW.measured = 1
BEGIN
  UPDATE usage_keys SET forget_from = NULL, forgotten_at = NULL, facts_sent = NULL, facts_sent_at = NULL
   WHERE person_id = NEW.person_id;
END;

-- Erased: PostHog is to forget them, and their key goes once it has.
CREATE TRIGGER usage_keys_forget_when_erased AFTER UPDATE OF erased_at ON people
WHEN NEW.erased_at IS NOT NULL AND OLD.erased_at IS NULL
BEGIN
  UPDATE usage_keys SET forget_from = NEW.erased_at WHERE person_id = NEW.id;
END;
