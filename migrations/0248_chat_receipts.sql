-- Migration number: 0248
-- A Care reply's receipts, as WhatsApp reports them for the messages our automatic sends already hold: when it reached
-- the client and when they read it, null until then. The code before this one reads no such column, so either serves on
-- it.
-- contract: docs/decisions/0276-a-message-whatsapp-refuses.md

ALTER TABLE chat_messages ADD COLUMN delivered_at TEXT;
ALTER TABLE chat_messages ADD COLUMN read_at TEXT;
