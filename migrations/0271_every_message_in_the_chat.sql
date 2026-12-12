-- Migration number: 0271
-- Every message in the chat, and an alert for each that waits on us (docs/decisions/0388-every-message-in-the-chat.md).
-- backfill: one conversations row for each client sent a message who has no chat, with six indexes: a few hundred; and
-- the chats left open by an erasure, a handful.

-- The words as they went, never the address a button opens; NULL for one sent before they were kept, and once erased.
ALTER TABLE outbound_messages ADD COLUMN text TEXT;
-- The words on its buttons, a JSON array; NULL where it had none.
ALTER TABLE outbound_messages ADD COLUMN buttons TEXT;

-- The words on the buttons under a message of ours, a JSON array; NULL where it had none, or went before they were kept.
ALTER TABLE chat_messages ADD COLUMN buttons TEXT;

-- The phone's own keys, which encrypt a push to it; NULL for a phone turned on before a push said anything.
ALTER TABLE staff_push_subscriptions ADD COLUMN p256dh TEXT;
-- Its secret beside that key, for the same; NULL with it.
ALTER TABLE staff_push_subscriptions ADD COLUMN auth TEXT;

-- When Care's phones last rang for the chat.
ALTER TABLE conversations ADD COLUMN rang_at TEXT;
-- The client's latest message when they did, by when it came (last_inbound_at).
ALTER TABLE conversations ADD COLUMN rang_for TEXT;
-- When every phone of Care's and the admins' last rang for it, nobody on shift having answered.
ALTER TABLE conversations ADD COLUMN everyone_rang_at TEXT;

-- A client's messages, the latest first, for their chat and its line in the list.
CREATE INDEX outbound_messages_by_person ON outbound_messages (person_id, sent_at);
-- Every chat, the latest first, read a page at a time.
CREATE INDEX conversations_by_last_message ON conversations (last_message_at, id);

-- An erasure closes the chat from now on; those it left open close too.
UPDATE conversations
SET state = 'closed', closed_at = (SELECT p.erased_at FROM people p WHERE p.id = conversations.person_id)
WHERE state IN ('open', 'waiting') AND mobile_e164 LIKE 'erased:%';

-- A version 4 UUID, as the Worker makes them; with nothing said in it yet, there is nothing to archive.
INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, archived_through,
  created_at, updated_at)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-'
    || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  p.id, p.mobile_e164, 'closed', sent.last_at, sent.last_at, sent.last_at, sent.last_at, sent.last_at
FROM (SELECT person_id, MAX(sent_at) AS last_at FROM outbound_messages WHERE state = 'sent' AND sent_at IS NOT NULL
        GROUP BY person_id) sent
JOIN people p ON p.id = sent.person_id
WHERE p.erased_at IS NULL AND p.mobile_e164 LIKE '+%'
  AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.person_id = p.id OR c.mobile_e164 = p.mobile_e164);
