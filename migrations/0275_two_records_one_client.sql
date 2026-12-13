-- Migration number: 0275
-- Two records of one client become one (docs/decisions/0397-merging-two-clients.md): the record let go keeps its row,
-- pointing at the one kept, and its number goes on being the client's. The Worker already deployed reads none of it.
-- Records written once may pass to the kept client, and change in nothing else.

-- The client this record was merged into; null for everyone else. A merged record is erased_at from that moment.
ALTER TABLE people ADD COLUMN merged_into TEXT REFERENCES people (id);
CREATE INDEX people_merged ON people (merged_into) WHERE merged_into IS NOT NULL;

-- Once, into another that stands. One merged into a record now merged itself moves on with it.
CREATE TRIGGER people_merged_once BEFORE UPDATE OF merged_into ON people
WHEN NEW.merged_into IS NULL OR NEW.merged_into = NEW.id
  OR NOT EXISTS (SELECT 1 FROM people kept
    WHERE kept.id = NEW.merged_into AND kept.erased_at IS NULL AND kept.merged_into IS NULL)
  OR (OLD.merged_into IS NULL AND OLD.erased_at IS NOT NULL)
  OR (OLD.merged_into IS NOT NULL AND NOT EXISTS (SELECT 1 FROM people was
    WHERE was.id = OLD.merged_into AND was.merged_into = NEW.merged_into))
BEGIN
  SELECT RAISE(ABORT, 'a record is merged once, into one that stands');
END;

-- The numbers a client writes and calls from beside the one they sign in with, from the records merged into theirs.
CREATE TABLE second_numbers (
  mobile_e164 TEXT PRIMARY KEY CHECK (mobile_e164 LIKE '+%'),
  person_id TEXT NOT NULL REFERENCES people (id),
  added_at TEXT NOT NULL
);
CREATE INDEX second_numbers_by_person ON second_numbers (person_id);
-- A number is one client's, first or second: refused in the words of the key that keeps the first ones so.
CREATE TRIGGER people_made_with_no_second_number BEFORE INSERT ON people
WHEN EXISTS (SELECT 1 FROM second_numbers s WHERE s.mobile_e164 = NEW.mobile_e164)
BEGIN
  SELECT RAISE(ABORT, 'UNIQUE constraint failed: people.mobile_e164');
END;
CREATE TRIGGER people_take_no_second_number BEFORE UPDATE OF mobile_e164 ON people
WHEN EXISTS (SELECT 1 FROM second_numbers s WHERE s.mobile_e164 = NEW.mobile_e164 AND s.person_id <> NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'UNIQUE constraint failed: people.mobile_e164');
END;

-- A merge, and the hourly pass behind it, take what is theirs by whose it is: no index of these two led with the client.
CREATE INDEX deletion_requests_by_person ON deletion_requests (person_id);
CREATE INDEX visit_changes_by_person ON visit_changes (person_id);

-- The customer in Books a payment was recorded under, which its invoice goes to even once its client is another record.
ALTER TABLE payments ADD COLUMN books_customer_id TEXT;
-- backfill: payments × 1 (no index holds the column), a few hundred in production.
UPDATE payments SET books_customer_id = (SELECT pe.books_customer_id FROM people pe WHERE pe.id = payments.person_id)
 WHERE books_payment_id IS NOT NULL;

DROP TRIGGER consents_no_update;
CREATE TRIGGER consents_no_update
BEFORE UPDATE OF id, purpose, notice_version, granted, created_at, ip_hash, source ON consents
BEGIN
  SELECT RAISE(ABORT, 'consents are append-only');
END;
CREATE TRIGGER consents_move_by_merge BEFORE UPDATE OF person_id ON consents
WHEN NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id)
BEGIN
  SELECT RAISE(ABORT, 'consents are append-only');
END;

DROP TRIGGER credit_ledger_no_update;
CREATE TRIGGER credit_ledger_no_update
BEFORE UPDATE OF id, kind, visits, grant_id, source_kind, source_id, expires_at, created_at ON credit_ledger
BEGIN
  SELECT RAISE(ABORT, 'credit_ledger is append-only');
END;
CREATE TRIGGER credit_ledger_moves_by_merge BEFORE UPDATE OF person_id ON credit_ledger
WHEN NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id)
BEGIN
  SELECT RAISE(ABORT, 'credit_ledger is append-only');
END;

DROP TRIGGER terms_acceptances_no_update;
CREATE TRIGGER terms_acceptances_no_update
BEFORE UPDATE OF id, terms_version, privacy_version, source, ip_hash, created_at ON terms_acceptances
BEGIN
  SELECT RAISE(ABORT, 'terms acceptances are append-only');
END;
CREATE TRIGGER terms_acceptances_move_by_merge BEFORE UPDATE OF person_id ON terms_acceptances
WHEN NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id)
BEGIN
  SELECT RAISE(ABORT, 'terms acceptances are append-only');
END;

DROP TRIGGER usage_choices_no_update;
CREATE TRIGGER usage_choices_no_update
BEFORE UPDATE OF id, measured, source, created_at ON usage_choices
BEGIN
  SELECT RAISE(ABORT, 'usage choices are append-only');
END;
CREATE TRIGGER usage_choices_move_by_merge BEFORE UPDATE OF person_id ON usage_choices
WHEN NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id)
BEGIN
  SELECT RAISE(ABORT, 'usage choices are append-only');
END;

DROP TRIGGER hair_profiles_only_blanked;
CREATE TRIGGER hair_profiles_only_blanked
BEFORE UPDATE ON hair_profiles
WHEN NEW.id IS NOT OLD.id
  OR (NEW.person_id IS NOT OLD.person_id
    AND NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id))
  OR NEW.appointment_id IS NOT OLD.appointment_id
  OR NEW.event_id IS NOT OLD.event_id OR NEW.technician_id IS NOT OLD.technician_id OR NEW.staff IS NOT OLD.staff
  OR NEW.created_at IS NOT OLD.created_at
  OR (NEW.norwood_stage IS NOT NULL AND NEW.norwood_stage IS NOT OLD.norwood_stage)
  OR (NEW.head_circumference_cm IS NOT NULL AND NEW.head_circumference_cm IS NOT OLD.head_circumference_cm)
  OR (NEW.front_to_nape_cm IS NOT NULL AND NEW.front_to_nape_cm IS NOT OLD.front_to_nape_cm)
  OR (NEW.ear_to_ear_cm IS NOT NULL AND NEW.ear_to_ear_cm IS NOT OLD.ear_to_ear_cm)
  OR (NEW.temple_to_temple_cm IS NOT NULL AND NEW.temple_to_temple_cm IS NOT OLD.temple_to_temple_cm)
  OR (NEW.head_circumference_in IS NOT NULL AND NEW.head_circumference_in IS NOT OLD.head_circumference_in)
  OR (NEW.front_to_nape_in IS NOT NULL AND NEW.front_to_nape_in IS NOT OLD.front_to_nape_in)
  OR (NEW.ear_to_ear_in IS NOT NULL AND NEW.ear_to_ear_in IS NOT OLD.ear_to_ear_in)
  OR (NEW.temple_to_temple_in IS NOT NULL AND NEW.temple_to_temple_in IS NOT OLD.temple_to_temple_in)
  OR (NEW.base_width_in IS NOT NULL AND NEW.base_width_in IS NOT OLD.base_width_in)
  OR (NEW.base_length_in IS NOT NULL AND NEW.base_length_in IS NOT OLD.base_length_in)
  OR (NEW.colour IS NOT NULL AND NEW.colour IS NOT OLD.colour)
  OR (NEW.grey_percent IS NOT NULL AND NEW.grey_percent IS NOT OLD.grey_percent)
  OR (NEW.density_percent IS NOT NULL AND NEW.density_percent IS NOT OLD.density_percent)
  OR (NEW.wave IS NOT NULL AND NEW.wave IS NOT OLD.wave)
  OR (NEW.hairline IS NOT NULL AND NEW.hairline IS NOT OLD.hairline)
  OR (NEW.product IS NOT NULL AND NEW.product IS NOT OLD.product)
  OR (NEW.attachment IS NOT NULL AND NEW.attachment IS NOT OLD.attachment)
  OR (NEW.remedies IS NOT NULL AND NEW.remedies IS NOT OLD.remedies)
  OR (NEW.transplant_year IS NOT NULL AND NEW.transplant_year IS NOT OLD.transplant_year)
  OR (NEW.skin_and_allergies IS NOT NULL AND NEW.skin_and_allergies IS NOT OLD.skin_and_allergies)
BEGIN
  SELECT RAISE(ABORT, 'a hair profile is never changed, only blanked');
END;

-- A use taken off a booking moves too, so the client's change alone is let through beside what was refused before.
DROP TRIGGER discount_code_uses_written_once;
CREATE TRIGGER discount_code_uses_written_once
BEFORE UPDATE OF id, code_id, hold_id, appointment_id, amount_off, given_by, given_by_id, created_at, removed_at,
  removed_by, removed_by_id ON discount_code_uses
WHEN OLD.code_id IS NOT NEW.code_id OR OLD.hold_id IS NOT NEW.hold_id
  OR OLD.appointment_id IS NOT NEW.appointment_id OR OLD.given_by IS NOT NEW.given_by
  OR OLD.given_by_id IS NOT NEW.given_by_id OR OLD.created_at IS NOT NEW.created_at
  OR (OLD.amount_off IS NOT NULL AND OLD.amount_off IS NOT NEW.amount_off) OR OLD.removed_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'a discount code''s use is kept as it was written');
END;
CREATE TRIGGER discount_code_uses_move_by_merge BEFORE UPDATE OF person_id ON discount_code_uses
WHEN NEW.person_id IS NOT (SELECT merged_into FROM people WHERE id = OLD.person_id)
BEGIN
  SELECT RAISE(ABORT, 'a discount code''s use is kept as it was written');
END;
