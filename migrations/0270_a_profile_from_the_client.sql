-- Migration number: 0270
-- contract: docs/decisions/0385-the-questions-before-a-visit.md
-- hair_profiles takes a version from the client's own answers, neither a technician's nor staff's: the table made again
-- with the looser CHECK. Nothing points at it, and the Worker already deployed reads and writes the same columns.
-- backfill: each hair_profiles row once, with its two indexes: a few hundred rows at most.

CREATE TABLE hair_profiles_widened (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  appointment_id TEXT REFERENCES appointments (id),
  event_id TEXT,
  -- Who recorded it: a technician at a visit, or a member of staff; the client's own answers name neither.
  technician_id TEXT REFERENCES technicians (id),
  staff TEXT,
  created_at TEXT NOT NULL,
  norwood_stage TEXT,
  head_circumference_cm REAL,
  front_to_nape_cm REAL,
  ear_to_ear_cm REAL,
  temple_to_temple_cm REAL,
  base_width_in REAL,
  base_length_in REAL,
  colour TEXT,
  grey_percent INTEGER,
  density_percent INTEGER,
  wave TEXT,
  hairline TEXT,
  product TEXT,
  attachment TEXT,
  -- A JSON array of codes.
  remedies TEXT,
  transplant_year INTEGER,
  skin_and_allergies TEXT,
  head_circumference_in REAL,
  front_to_nape_in REAL,
  ear_to_ear_in REAL,
  temple_to_temple_in REAL,
  CHECK (technician_id IS NULL OR staff IS NULL)
);

-- In the order they were written, which tells apart two of one moment.
INSERT INTO hair_profiles_widened (id, person_id, appointment_id, event_id, technician_id, staff, created_at, norwood_stage, head_circumference_cm,
  front_to_nape_cm, ear_to_ear_cm, temple_to_temple_cm, base_width_in, base_length_in, colour, grey_percent,
  density_percent, wave, hairline, product, attachment, remedies, transplant_year, skin_and_allergies,
  head_circumference_in, front_to_nape_in, ear_to_ear_in, temple_to_temple_in)
SELECT id, person_id, appointment_id, event_id, technician_id, staff, created_at, norwood_stage, head_circumference_cm,
  front_to_nape_cm, ear_to_ear_cm, temple_to_temple_cm, base_width_in, base_length_in, colour, grey_percent,
  density_percent, wave, hairline, product, attachment, remedies, transplant_year, skin_and_allergies,
  head_circumference_in, front_to_nape_in, ear_to_ear_in, temple_to_temple_in
FROM hair_profiles ORDER BY rowid;

DROP TABLE hair_profiles;

ALTER TABLE hair_profiles_widened RENAME TO hair_profiles;

CREATE UNIQUE INDEX hair_profiles_by_event ON hair_profiles (appointment_id, event_id);

CREATE INDEX hair_profiles_by_person ON hair_profiles (person_id, created_at);

-- As 0202 and 0064 left them.
CREATE TRIGGER hair_profiles_only_blanked
BEFORE UPDATE ON hair_profiles
WHEN NEW.id IS NOT OLD.id OR NEW.person_id IS NOT OLD.person_id OR NEW.appointment_id IS NOT OLD.appointment_id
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

CREATE TRIGGER hair_profiles_inches_blanked
AFTER UPDATE OF head_circumference_cm, front_to_nape_cm, ear_to_ear_cm, temple_to_temple_cm ON hair_profiles
BEGIN
  UPDATE hair_profiles SET
    head_circumference_in = iif(NEW.head_circumference_cm IS NULL, NULL, head_circumference_in),
    front_to_nape_in = iif(NEW.front_to_nape_cm IS NULL, NULL, front_to_nape_in),
    ear_to_ear_in = iif(NEW.ear_to_ear_cm IS NULL, NULL, ear_to_ear_in),
    temple_to_temple_in = iif(NEW.temple_to_temple_cm IS NULL, NULL, temple_to_temple_in)
  WHERE id = NEW.id;
END;

CREATE TRIGGER hair_profiles_no_delete
BEFORE DELETE ON hair_profiles
BEGIN
  SELECT RAISE(ABORT, 'a hair profile is kept: an erasure blanks it');
END;
