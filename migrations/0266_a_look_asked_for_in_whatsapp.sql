-- Migration number: 0266
-- A try-on's photograph sent in our form inside WhatsApp: the language of that form, which its look, or what went wrong,
-- is told in, in the same chat (docs/decisions/0378-the-try-on-inside-whatsapp.md). NULL for one from the site.
ALTER TABLE tryon_jobs ADD COLUMN whatsapp_language TEXT CHECK (whatsapp_language IN ('en', 'hi'));
