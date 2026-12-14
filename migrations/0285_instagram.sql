-- contract: docs/decisions/0414-instagram-in-the-inbox.md
-- Instagram's messages in Care's chats. A chat with an Instagram account is kept under "instagram:" and the account's ID
-- where one on WhatsApp has its number. leads.source and touches.via gain 'instagram', swapped in place as 0120 did.

-- The account's name, "rahul.verma", as it was last read; null for a chat on a number, and once its client is erased.
ALTER TABLE conversations ADD COLUMN instagram_name TEXT;

CREATE TABLE instagram_reads (
  -- Our own account, by Instagram's ID.
  account_id TEXT PRIMARY KEY,
  -- Messages sent before this are never taken: only what is new from the day our account was linked.
  linked_at TEXT NOT NULL,
  -- When its chats were last read well, which the next read goes back to.
  read_at TEXT NOT NULL,
  -- More came after a gap than one run reads: the page the next goes on from, by Meta's own mark for it, and how far back.
  rest_after TEXT,
  rest_since TEXT,
  CHECK ((rest_after IS NULL) = (rest_since IS NULL))
);

-- Someone Care save from an Instagram chat is a lead, and the chat the touch that brought them.
DROP INDEX leads_fsm_unqueued;

ALTER TABLE leads ADD COLUMN source_next TEXT
  CHECK (source_next IN ('form', 'waitlist', 'tryon', 'whatsapp', 'phone', 'instagram'));

-- backfill: leads × 10 (the swap's three statements on a table with nine indexes), a few thousand rows.
UPDATE leads SET source_next = source;

ALTER TABLE leads DROP COLUMN source;

ALTER TABLE leads RENAME COLUMN source_next TO source;

CREATE INDEX leads_fsm_unqueued ON leads (created_at)
  WHERE fsm_queued_at IS NULL AND fsm_request_id IS NULL AND source = 'form' AND first_choice_window IS NOT NULL;

ALTER TABLE touches ADD COLUMN via_next TEXT CHECK (via_next IN ('site', 'whatsapp', 'call', 'instagram'));

-- backfill: touches × 7 (the swap's three statements on a table with six indexes), a few thousand rows.
UPDATE touches SET via_next = via;

ALTER TABLE touches DROP COLUMN via;

ALTER TABLE touches RENAME COLUMN via_next TO via;
