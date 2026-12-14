-- The photographs in a Care chat (docs/decisions/0410-photos-in-the-chat.md): one a client sent on WhatsApp, copied from
-- the provider as it comes, and one staff send with a reply. The message says in words that a photograph came, so
-- nothing here is read by the Worker already deployed.

CREATE TABLE chat_photos (
  id TEXT PRIMARY KEY,
  -- The chat it is in, which its file's key is under. No foreign key: a stranger's chat is deleted a year after it
  -- closed, and the photographs it leaves go by the hourly job, each file before its row.
  conversation_id TEXT NOT NULL,
  -- Its message, in chat_messages or, once the chat is archived, in the chat's file; null for one staff have uploaded
  -- and not sent, and once its chat is deleted.
  message_id TEXT,
  -- 'coming' until the provider's copy is ours; 'lost' where it could not be had, or is no picture.
  state TEXT NOT NULL CHECK (state IN ('coming', 'kept', 'lost')),
  -- Where the provider holds a client's, for as long as we have not.
  source_url TEXT,
  -- Where ours is, in the client photos bucket, and what it is.
  object_key TEXT,
  content_type TEXT CHECK (content_type IN ('image/jpeg', 'image/png')),
  width INTEGER,
  height INTEGER,
  -- How often it was asked for, and when it is next.
  tries INTEGER NOT NULL DEFAULT 0,
  next_try_at TEXT,
  created_at TEXT NOT NULL,
  CHECK ((state = 'kept') = (object_key IS NOT NULL)),
  CHECK ((state = 'coming') = (source_url IS NOT NULL))
);

CREATE INDEX chat_photos_conversation ON chat_photos (conversation_id);
CREATE UNIQUE INDEX chat_photos_message ON chat_photos (message_id) WHERE message_id IS NOT NULL;
-- What the job every five minutes asks the provider for again.
CREATE INDEX chat_photos_coming ON chat_photos (next_try_at) WHERE state = 'coming';
-- Those with no message, which the hourly job deletes.
CREATE INDEX chat_photos_unsent ON chat_photos (created_at) WHERE message_id IS NULL;
