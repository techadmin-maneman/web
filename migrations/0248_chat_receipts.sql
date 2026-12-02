-- Migration number: 0248
-- A Care reply's receipts, as WhatsApp reports them: when it reached the client and when they read it. The code before
-- this one reads no such column, so either serves on it.
-- contract: docs/decisions/0276-a-message-whatsapp-refuses.md

-- When WhatsApp delivered our reply to the client's phone, as MSG91 reported it; null until then, and for the rest.
ALTER TABLE chat_messages ADD COLUMN delivered_at TEXT;
-- When the client read our reply, as MSG91 reported it; null until then, and for the rest.
ALTER TABLE chat_messages ADD COLUMN read_at TEXT;
