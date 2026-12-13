-- A hair patch's size reads length by width, 8 x 6 being 8 front to back and 6 side to side, and a grey left blank is
-- none, as the owner ruled on 13 December 2026 (docs/decisions/0156-hair-systems-in-stock.md,
-- docs/decisions/0106-a-clients-hair-profile.md). Data alone: no table changes shape.

-- Codes typed length first into width-first boxes are turned round: not one made for a custom order, which is as its
-- client was measured, nor one whose size the right way round is a code already, as no two have one spec.
UPDATE hair_systems
SET base_width_in = base_length_in, base_length_in = base_width_in
WHERE base_width_in > base_length_in
  AND code NOT IN (SELECT consumable_code FROM custom_orders WHERE consumable_code IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM hair_systems o
    WHERE o.product = hair_systems.product AND o.base_width_in = hair_systems.base_length_in
      AND o.base_length_in = hair_systems.base_width_in AND o.colour = hair_systems.colour
      AND o.grey_percent = hair_systems.grey_percent AND o.density_percent = hair_systems.density_percent
  );

-- The pieces fitted keep their hair patch's name as they were fitted, so theirs is written again before it is.
UPDATE pieces
SET base = (
  SELECT
    s.name || ' · ' || printf('%g', h.base_length_in) || ' × ' || printf('%g', h.base_width_in) || ' in · #' ||
    h.colour || ' · ' || h.grey_percent || '% grey · ' || h.density_percent || '% density'
  FROM consumables c
  JOIN hair_systems h ON h.code = c.code
  JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
  WHERE c.name = pieces.base
)
WHERE base IN (
  SELECT c.name FROM consumables c
  JOIN hair_systems h ON h.code = c.code
  JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
);

-- By its code first: a name is unique, and a size and its reverse take each other's.
UPDATE consumables
SET name = code
WHERE code IN (
  SELECT h.code FROM hair_systems h JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
);

UPDATE consumables
SET name = (
  SELECT
    s.name || ' · ' || printf('%g', h.base_length_in) || ' × ' || printf('%g', h.base_width_in) || ' in · #' ||
    h.colour || ' · ' || h.grey_percent || '% grey · ' || h.density_percent || '% density'
  FROM hair_systems h
  JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
  WHERE h.code = consumables.code
)
WHERE code IN (
  SELECT h.code FROM hair_systems h JOIN services s ON s.kind = 'first_fit' AND s.tier = h.product
);

-- A profile a technician or ops took with no grey, and the client's answers copied over one, held it blank, which
-- matched no stock code and passed no check. A version is otherwise only ever blanked, so the trigger steps aside for
-- this one write; an erased client's stay blank.
DROP TRIGGER hair_profiles_only_blanked;

UPDATE hair_profiles
SET grey_percent = 0
WHERE grey_percent IS NULL
  AND person_id IN (SELECT id FROM people WHERE erased_at IS NULL)
  AND EXISTS (
    SELECT 1 FROM hair_profiles m
    WHERE m.person_id = hair_profiles.person_id AND m.created_at <= hair_profiles.created_at
      AND (m.technician_id IS NOT NULL OR m.staff IS NOT NULL)
  );

-- As 0270 left it.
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
