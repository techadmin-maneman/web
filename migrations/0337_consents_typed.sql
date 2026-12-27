-- Whether a yes was typed on the site with a number nobody had proved, which ends no stop said on a call
-- (docs/decisions/0466-a-stop-said-on-a-call.md).

ALTER TABLE consents ADD COLUMN typed INTEGER NOT NULL DEFAULT 0;

DROP TRIGGER consents_no_update;
CREATE TRIGGER consents_no_update BEFORE UPDATE ON consents
WHEN NEW.id IS NOT OLD.id OR NEW.purpose IS NOT OLD.purpose OR NEW.notice_version IS NOT OLD.notice_version
  OR NEW.granted IS NOT OLD.granted OR NEW.created_at IS NOT OLD.created_at OR NEW.ip_hash IS NOT OLD.ip_hash
  OR NEW.source IS NOT OLD.source OR NEW.typed IS NOT OLD.typed
  OR (NEW.person_id IS NOT OLD.person_id
    AND NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id))
BEGIN
  SELECT RAISE(ABORT, 'consents are append-only');
END;
