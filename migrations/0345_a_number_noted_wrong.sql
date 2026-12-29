-- When staff last noted that the person's number is somebody else's; NULL for none. It is kept apart from why a lead is lost,
-- which ends as soon as we hear from them: the note ends as the number changes, or as staff take it back.
ALTER TABLE person_attribution ADD COLUMN number_wrong_at TEXT;

-- Kept by the database, since a number changes in many places.
CREATE TRIGGER a_number_noted_wrong_changes AFTER UPDATE OF mobile_e164 ON people
WHEN NEW.mobile_e164 <> OLD.mobile_e164
BEGIN
  UPDATE person_attribution SET number_wrong_at = NULL WHERE person_id = NEW.id AND number_wrong_at IS NOT NULL;
END;

-- The notes made before now, though the lead is lost no more.
UPDATE person_attribution SET number_wrong_at = (
  SELECT MAX(noted.at) FROM audit_log noted
  WHERE noted.subject_kind = 'person' AND noted.subject_id = person_attribution.person_id AND noted.action = 'client.lost'
    AND json_extract(noted.detail, '$.lost_reason') = 'wrong_number'
    AND NOT EXISTS (SELECT 1 FROM audit_log back WHERE back.subject_kind = 'person'
      AND back.subject_id = person_attribution.person_id AND back.action = 'client.lost_taken_back' AND back.at > noted.at)
    AND NOT EXISTS (SELECT 1 FROM number_change_requests n WHERE n.person_id = person_attribution.person_id
      AND n.state = 'confirmed' AND n.decided_at > noted.at)
);
