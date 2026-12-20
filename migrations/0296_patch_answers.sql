-- When the client answered the questions about it before a visit, so they are asked once, whatever they left empty
-- (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
ALTER TABLE current_patches ADD COLUMN answered_at TEXT;
