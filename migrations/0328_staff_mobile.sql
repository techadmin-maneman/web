-- Migration number: 0328
-- The mobile a message or a call is tried on before clients get it, kept on the staff record it is of; never a
-- client's (docs/decisions/0442-new-wording-goes-to-whatsapp.md).

ALTER TABLE staff ADD COLUMN mobile_e164 TEXT CHECK (mobile_e164 LIKE '+%');
