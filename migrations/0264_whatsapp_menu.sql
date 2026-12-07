-- The WhatsApp menu new people get (docs/decisions/0374-the-whatsapp-menu.md): a chat's language, when its person last
-- asked for one of us, and the menu message last sent in it. A chat message's menu is which of the menu's messages ours
-- was, or which button theirs pressed; NULL for words anyone wrote.
-- Expand only: the Worker already deployed reads none of them.
ALTER TABLE conversations ADD COLUMN language TEXT CHECK (language IN ('en', 'hi'));
ALTER TABLE conversations ADD COLUMN asked_for_person_at TEXT;
ALTER TABLE conversations ADD COLUMN menu_sent TEXT;
ALTER TABLE conversations ADD COLUMN menu_sent_at TEXT;

ALTER TABLE chat_messages ADD COLUMN menu TEXT;
