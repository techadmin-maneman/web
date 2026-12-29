-- When staff last noted that the person's number is somebody else's; NULL for none. It is kept apart from why a lead is lost,
-- which ends as soon as we hear from them: the note ends as the number changes, or as staff take it back.
ALTER TABLE person_attribution ADD COLUMN number_wrong_at TEXT;

-- Kept by the database, since a number changes in many places.
CREATE TRIGGER a_number_noted_wrong_changes AFTER UPDATE OF mobile_e164 ON people
WHEN NEW.mobile_e164 <> OLD.mobile_e164
BEGIN
  UPDATE person_attribution SET number_wrong_at = NULL WHERE person_id = NEW.id AND number_wrong_at IS NOT NULL;
END;

-- The Worker before this one writes the reason alone, as a release goes out or is put back. A merge gives a record the reason of
-- the other, which had another number, and leaves `updated_at` as it was: hence that column here.
CREATE TRIGGER a_number_noted_wrong_by_reason AFTER UPDATE OF updated_at ON person_attribution
WHEN NEW.lost_reason = 'wrong_number' AND OLD.lost_reason IS NOT 'wrong_number' AND NEW.number_wrong_at IS NULL
BEGIN
  UPDATE person_attribution SET number_wrong_at = NEW.updated_at WHERE person_id = NEW.person_id;
END;
CREATE TRIGGER a_number_noted_wrong_at_first AFTER INSERT ON person_attribution
WHEN NEW.lost_reason = 'wrong_number' AND NEW.number_wrong_at IS NULL
BEGIN
  UPDATE person_attribution SET number_wrong_at = NEW.updated_at WHERE person_id = NEW.person_id;
END;

-- The notes made before now, though the lead is lost no more. A loss taken back ends a note only where that loss was for the
-- wrong number; where it cannot be told, the note stands.
UPDATE person_attribution SET number_wrong_at = (
  SELECT MAX(noted.at) FROM audit_log noted
  WHERE noted.subject_kind = 'person' AND noted.subject_id = person_attribution.person_id AND noted.action = 'client.lost'
    AND json_extract(noted.detail, '$.lost_reason') = 'wrong_number'
    AND NOT EXISTS (SELECT 1 FROM audit_log back WHERE back.subject_kind = 'person'
      AND back.subject_id = person_attribution.person_id AND back.action = 'client.lost_taken_back' AND back.at > noted.at
      AND 'wrong_number' = (SELECT json_extract(last.detail, '$.lost_reason') FROM audit_log last
        WHERE last.subject_kind = 'person' AND last.subject_id = back.subject_id AND last.action = 'client.lost'
          AND (last.at, last.id) < (back.at, back.id) ORDER BY last.at DESC, last.id DESC LIMIT 1))
    AND NOT EXISTS (SELECT 1 FROM number_change_requests n WHERE n.person_id = person_attribution.person_id
      AND n.state = 'confirmed' AND n.decided_at > noted.at)
);
