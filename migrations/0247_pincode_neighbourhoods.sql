-- Migration number: 0247
-- A served pincode's neighbourhoods, the names people know it by (Golf Course Road, Sohna Road), beside the one area
-- name India Post gives it: the site lists them under "Areas we cover", and /book matches them to the pincode. A JSON
-- array of names, empty until ops give some. The code before this one reads no such column, so either serves on it.
-- contract: docs/decisions/0347-a-pincodes-neighbourhoods.md

ALTER TABLE serviceable_pincodes ADD COLUMN neighbourhoods TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(neighbourhoods) AND json_type(neighbourhoods) = 'array');
