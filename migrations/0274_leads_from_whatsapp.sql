-- Migration number: 0274
-- Whoever writes to our number is a lead (docs/decisions/0396-whoever-writes-is-a-lead.md): where their name came from,
-- and whether Care said they are not one. New columns: the Worker already deployed reads and writes none of them.

-- 1 while the name is WhatsApp's, or one typed in a form with the number not proved, or none: a name they give with
-- their number proved takes its place.
ALTER TABLE people ADD COLUMN name_unproved INTEGER NOT NULL DEFAULT 0 CHECK (name_unproved IN (0, 1));

-- When Care marked them "Not a client", and who did; null for everyone else.
ALTER TABLE people ADD COLUMN not_client_at TEXT;
ALTER TABLE people ADD COLUMN not_client_by TEXT;

-- The cron's look for chats nobody is known by, and the look through try-ons each time such a lead is deleted.
CREATE INDEX conversations_of_nobody ON conversations (last_message_at) WHERE person_id IS NULL;
CREATE INDEX tryon_jobs_by_lead ON tryon_jobs (lead_id) WHERE lead_id IS NOT NULL;

-- backfill: none here. Those who wrote before this are made leads by the cron, a few each run (src/domain/care/leads-from-chats.ts).
