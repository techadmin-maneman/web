-- When staff last noted that the person's number is somebody else's; NULL for none. It is kept apart from why a lead is lost,
-- which ends as soon as we hear from them: the note ends as the number changes, or as staff take it back.
ALTER TABLE person_attribution ADD COLUMN number_wrong_at TEXT;

-- The same of a number they have beside the one they sign in with: found wrong while a record since merged into theirs had it.
ALTER TABLE second_numbers ADD COLUMN number_wrong_at TEXT;

-- Kept by the database, since a number changes in many places. Somebody left with no number signs in with a second one, no code
-- entered on it, so its note becomes theirs; one who had a number has proved the next.
CREATE TRIGGER a_number_noted_wrong_changes AFTER UPDATE OF mobile_e164 ON people
WHEN NEW.mobile_e164 <> OLD.mobile_e164
BEGIN
  UPDATE person_attribution SET number_wrong_at = NULL WHERE person_id = NEW.id AND number_wrong_at IS NOT NULL;
  INSERT INTO person_attribution (person_id, number_wrong_at, updated_at)
  SELECT NEW.id, s.number_wrong_at, s.number_wrong_at FROM second_numbers s
  WHERE s.person_id = NEW.id AND s.mobile_e164 = NEW.mobile_e164 AND s.number_wrong_at IS NOT NULL AND OLD.mobile_e164 NOT LIKE '+%'
  ON CONFLICT (person_id) DO UPDATE SET number_wrong_at = excluded.number_wrong_at;
END;

-- A merge: what a call of ours found is noted first, as the calls that move are marked as of a number left (0338); then the
-- number takes the note with it as it becomes a second one, while the record let go still holds it.
CREATE TRIGGER a_number_found_wrong_is_merged AFTER UPDATE OF merged_into ON people
WHEN OLD.merged_into IS NULL AND NEW.merged_into IS NOT NULL
BEGIN
  INSERT INTO person_attribution (person_id, number_wrong_at, updated_at)
  SELECT NEW.id, c.ended_at, c.ended_at FROM calls c WHERE c.person_id = NEW.id AND c.made_to_us = 0 AND c.state = 'ended'
    AND c.result = 'wrong_number' AND c.number_left_at IS NULL ORDER BY c.ended_at DESC LIMIT 1
  ON CONFLICT (person_id) DO UPDATE SET number_wrong_at = COALESCE(person_attribution.number_wrong_at, excluded.number_wrong_at);
END;
CREATE TRIGGER a_number_noted_wrong_is_second AFTER INSERT ON second_numbers WHEN NEW.number_wrong_at IS NULL
BEGIN
  UPDATE second_numbers SET number_wrong_at = (SELECT a.number_wrong_at FROM people p JOIN person_attribution a ON a.person_id = p.id
    WHERE p.mobile_e164 = NEW.mobile_e164) WHERE mobile_e164 = NEW.mobile_e164;
END;
-- A call under way as they were merged, which found the number wrong after it: the number is a second one by then, or theirs.
CREATE TRIGGER a_number_found_wrong_since_merged AFTER UPDATE OF result ON calls
WHEN NEW.result = 'wrong_number' AND NEW.made_to_us = 0 AND NEW.state = 'ended' AND NEW.number_left_at IS NOT NULL
BEGIN
  UPDATE second_numbers SET number_wrong_at = NEW.ended_at
  WHERE person_id = NEW.person_id AND added_at > NEW.placed_at AND number_wrong_at IS NULL;
  INSERT INTO person_attribution (person_id, number_wrong_at, updated_at)
  SELECT NEW.person_id, NEW.ended_at, NEW.ended_at
  WHERE EXISTS (SELECT 1 FROM people m WHERE m.merged_into = NEW.person_id AND m.erased_at > NEW.placed_at
      AND NOT EXISTS (SELECT 1 FROM second_numbers s WHERE s.person_id = NEW.person_id AND s.added_at = m.erased_at))
    AND NOT EXISTS (SELECT 1 FROM number_change_requests n
      WHERE n.person_id = NEW.person_id AND n.state = 'confirmed' AND n.decided_at > NEW.placed_at)
    AND NOT EXISTS (SELECT 1 FROM audit_log off WHERE off.subject_kind = 'person' AND off.subject_id = NEW.person_id
      AND off.action = 'client.number_remove' AND off.at > NEW.placed_at)
  ON CONFLICT (person_id) DO UPDATE SET number_wrong_at = COALESCE(person_attribution.number_wrong_at, excluded.number_wrong_at);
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

-- backfill: a row a lead noted so, and one a merge of such a lead: a few dozen writes, with no index of the column.
-- The notes made before now, of each record, though the lead is lost no more. A loss taken back ends a note only where that
-- loss was for the wrong number; where it cannot be told, the note stands. Another number since ends it, as does theirs given
-- to a client who proved it. Whoever had given their own number up signs in with that of the record then merged into theirs.
WITH noted_wrong_before AS (
  SELECT noted.subject_id AS person_id, MAX(noted.at) AS at FROM audit_log noted
  WHERE noted.subject_kind = 'person' AND noted.action = 'client.lost' AND json_extract(noted.detail, '$.lost_reason') = 'wrong_number'
    AND NOT EXISTS (SELECT 1 FROM audit_log back WHERE back.subject_kind = 'person' AND back.subject_id = noted.subject_id
      AND back.action = 'client.lost_taken_back' AND back.at > noted.at
      AND 'wrong_number' = (SELECT json_extract(last.detail, '$.lost_reason') FROM audit_log last
        WHERE last.subject_kind = 'person' AND last.subject_id = back.subject_id AND last.action = 'client.lost'
          AND (last.at, last.id) < (back.at, back.id) ORDER BY last.at DESC, last.id DESC LIMIT 1))
    AND NOT EXISTS (SELECT 1 FROM number_change_requests n
      WHERE n.person_id = noted.subject_id AND n.state = 'confirmed' AND n.decided_at > noted.at)
    AND NOT EXISTS (SELECT 1 FROM audit_log given WHERE given.action = 'number_change.decide' AND given.at > noted.at
      AND json_extract(given.detail, '$.released_from') = noted.subject_id)
  GROUP BY noted.subject_id
)
UPDATE person_attribution SET number_wrong_at = theirs.at FROM (
  SELECT whose, MAX(at) AS at FROM (
    SELECT person_id AS whose, at FROM noted_wrong_before
    UNION ALL
    SELECT m.merged_into, b.at FROM noted_wrong_before b JOIN people m ON m.id = b.person_id
      JOIN audit_log merge ON merge.subject_kind = 'person' AND merge.subject_id = m.merged_into AND merge.action = 'client.merge'
        AND json_extract(merge.detail, '$.merged') = m.id
    WHERE NOT EXISTS (SELECT 1 FROM second_numbers s WHERE s.person_id = m.merged_into AND s.added_at = m.erased_at)
      AND merge.at > (SELECT MAX(given.at) FROM audit_log given WHERE given.action = 'number_change.decide'
        AND json_extract(given.detail, '$.released_from') = m.merged_into)
      AND NOT EXISTS (SELECT 1 FROM number_change_requests n
        WHERE n.person_id = m.merged_into AND n.state = 'confirmed' AND n.decided_at > merge.at)
      AND NOT EXISTS (SELECT 1 FROM audit_log off WHERE off.subject_kind = 'person' AND off.subject_id = m.merged_into
        AND off.action = 'client.number_remove' AND off.at > merge.at))
  GROUP BY whose) theirs
WHERE person_attribution.person_id = theirs.whose;

-- A second number came from the record merged in at that very moment.
WITH noted_wrong_before AS (
  SELECT noted.subject_id AS person_id, MAX(noted.at) AS at FROM audit_log noted
  WHERE noted.subject_kind = 'person' AND noted.action = 'client.lost' AND json_extract(noted.detail, '$.lost_reason') = 'wrong_number'
    AND NOT EXISTS (SELECT 1 FROM audit_log back WHERE back.subject_kind = 'person' AND back.subject_id = noted.subject_id
      AND back.action = 'client.lost_taken_back' AND back.at > noted.at
      AND 'wrong_number' = (SELECT json_extract(last.detail, '$.lost_reason') FROM audit_log last
        WHERE last.subject_kind = 'person' AND last.subject_id = back.subject_id AND last.action = 'client.lost'
          AND (last.at, last.id) < (back.at, back.id) ORDER BY last.at DESC, last.id DESC LIMIT 1))
    AND NOT EXISTS (SELECT 1 FROM number_change_requests n
      WHERE n.person_id = noted.subject_id AND n.state = 'confirmed' AND n.decided_at > noted.at)
    AND NOT EXISTS (SELECT 1 FROM audit_log given WHERE given.action = 'number_change.decide' AND given.at > noted.at
      AND json_extract(given.detail, '$.released_from') = noted.subject_id)
  GROUP BY noted.subject_id
)
UPDATE second_numbers SET number_wrong_at = b.at FROM noted_wrong_before b JOIN people m ON m.id = b.person_id
WHERE m.merged_into = second_numbers.person_id AND m.erased_at = second_numbers.added_at;
