-- Whose hair patch a person wears and when another place last serviced it (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md),
-- beside its type and months. Null where nobody has said, or it is not known.
ALTER TABLE current_patches ADD COLUMN brand TEXT;
-- India's day.
ALTER TABLE current_patches ADD COLUMN last_service_date TEXT
  CHECK (last_service_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]');
-- Where it was recorded, and the member of staff who did in the console; null on rows from before they were kept.
ALTER TABLE current_patches ADD COLUMN recorded_from TEXT
  CHECK (recorded_from IN ('console', 'demo', 'service', 'booking', 'questions'));
ALTER TABLE current_patches ADD COLUMN recorded_by TEXT;

-- backfill: a row for each person with a service of their own hair patch booked or done and no patch on record, as
-- booking one marks them from now on; a few dozen at most.
INSERT INTO current_patches (id, person_id, kind, appointment_id, recorded_at, recorded_from)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-'
    || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  a.person_id, 'not_known', MIN(a.id), MIN(a.first_seen_at), 'booking'
FROM appointments a
WHERE a.type = 'service' AND a.tier = 'own_patch' AND a.deleted_at IS NULL AND a.first_seen_at IS NOT NULL
  AND a.status IN ('scheduled', 'dispatched', 'in_progress', 'completed')
  AND NOT EXISTS (SELECT 1 FROM current_patches p WHERE p.person_id = a.person_id)
  AND EXISTS (SELECT 1 FROM people WHERE id = a.person_id AND erased_at IS NULL)
GROUP BY a.person_id;

-- The Tasks board reads those whose next service is past due, every minute.
CREATE INDEX current_patches_last_service ON current_patches (last_service_date)
  WHERE replaced_at IS NULL AND last_service_date IS NOT NULL;
