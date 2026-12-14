-- The hair patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): its type, the month
-- it was fitted and the month it ends, which Care's call comes four weeks before. One new table, which the Worker already
-- deployed does not read.

CREATE TABLE current_patches (
  -- A row each time it is recorded: what Care's call about it is closed by.
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- 'none' for someone who wears none.
  kind TEXT NOT NULL CHECK (kind IN ('none', 'french_lace', 'mono', 'silk', 'skin', 'not_known')),
  -- The month it was fitted, "2026-09"; null where they do not know.
  fitted_month TEXT CHECK (fitted_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  -- The month it ends, "2027-03": worked out from its type, or as staff set it; null where nobody can say.
  ends_month TEXT CHECK (ends_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  -- They asked not to be called about it, which every row after it keeps.
  calls_stopped_at TEXT,
  -- The visit a technician recorded it at; null where Care did.
  appointment_id TEXT REFERENCES appointments (id),
  recorded_at TEXT NOT NULL,
  -- When another took its place; null for the one they wear now.
  replaced_at TEXT,
  CHECK (kind != 'none' OR (fitted_month IS NULL AND ends_month IS NULL))
);

CREATE INDEX current_patches_person ON current_patches (person_id);
CREATE UNIQUE INDEX current_patches_now ON current_patches (person_id) WHERE replaced_at IS NULL;

-- The Tasks board reads those ending in the weeks ahead, every minute.
CREATE INDEX current_patches_ending ON current_patches (ends_month)
  WHERE replaced_at IS NULL AND calls_stopped_at IS NULL AND ends_month IS NOT NULL;
