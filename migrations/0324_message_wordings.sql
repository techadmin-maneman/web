-- The words ops give a message and WhatsApp's answer to them (docs/decisions/0442-new-wording-goes-to-whatsapp.md).
-- In tables of their own: the release before this one faults on a template it does not know, and reads neither.

CREATE TABLE message_wordings (
  id TEXT PRIMARY KEY,
  -- The message they are words of, as message_template_versions.message.
  message TEXT NOT NULL,
  version INTEGER NOT NULL,
  -- What WhatsApp knows them by: NULL until we approve them, and kept before they are sent.
  name TEXT UNIQUE,
  -- How we ask WhatsApp to file them, the same in both languages.
  category TEXT NOT NULL CHECK (category IN ('utility', 'marketing')),
  image_header INTEGER NOT NULL CHECK (image_header IN (0, 1)),
  -- New at each edit, so an edit or an approval of words since changed is refused.
  revision TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  -- When both languages had passed, so clients first got them; kept where WhatsApp has since taken one back.
  went_out_at TEXT,
  -- When ops went back to the words going out, so these are no longer new ones; the row and its number are kept.
  let_go_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (message, version)
);

CREATE TABLE message_wording_texts (
  wording_id TEXT NOT NULL REFERENCES message_wordings (id),
  language TEXT NOT NULL CHECK (language IN ('en', 'hi')),
  -- As WhatsApp takes it, its variables numbered from 1.
  body TEXT NOT NULL,
  -- For each variable in turn, the message's param it takes (JSON).
  takes TEXT NOT NULL,
  -- Its buttons in order (JSON).
  buttons TEXT NOT NULL,
  -- Who gave these words, and when; NULL where they are the words before, carried over.
  set_by TEXT,
  set_at TEXT,
  -- 'draft'; 'approved' by us, to be sent; 'asked', sent with no answer yet; 'with_whatsapp'; 'passed'; 'refused';
  -- 'promotional', filed as promotional where we asked for utility. Clients get them once both languages have passed.
  status TEXT NOT NULL,
  -- Why WhatsApp refused them, as it says; NULL where it gave no reason that reads as one.
  reason TEXT,
  asked_at TEXT,
  -- When WhatsApp's answer kept here was asked for: one asked for before it changes nothing.
  read_at TEXT,
  -- Since when they are missing from WhatsApp's list, having been in it; NULL again once they are listed.
  missing_at TEXT,
  PRIMARY KEY (wording_id, language)
);
