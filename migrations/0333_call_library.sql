-- What the AI calls answer from: our own item, made from the site and Settings, and the files ops add, each a version
-- at a time (src/policy/library.ts). Never a public read: a price file's text is for whoever may see prices.

CREATE TABLE library_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- The name as two are compared: those that read alike have one (src/policy/word-checks.ts).
  name_key TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('knowledge', 'prices', 'script', 'tone')),
  -- New at each change, so a change made over an older one is refused.
  revision TEXT NOT NULL,
  -- NULL for our own, which nobody added and nobody changes.
  added_by TEXT,
  added_at TEXT NOT NULL,
  -- Who last said its text is right; NULL for our own, looked at by itself.
  checked_by TEXT,
  checked_at TEXT NOT NULL,
  -- NULL while a kind of call may use it.
  retired_by TEXT,
  retired_at TEXT
);

CREATE UNIQUE INDEX library_items_by_name ON library_items (name_key);

-- The files as they came, in the private LIBRARY bucket under their ID.
CREATE TABLE library_files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'word', 'pdf')),
  bytes INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  -- NULL until an item takes it; one no item takes is deleted within a day or so.
  taken_at TEXT,
  -- Since when no version in use has it, its item retired or its text replaced; NULL while one does.
  unused_since TEXT,
  -- When its original was deleted, a year after it was last in use.
  deleted_at TEXT
);

CREATE INDEX library_files_untaken ON library_files (uploaded_at) WHERE taken_at IS NULL;
CREATE INDEX library_files_unused ON library_files (unused_since) WHERE unused_since IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE library_versions (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES library_items (id),
  version INTEGER NOT NULL,
  -- The item's role while this was in use. One replaced as a price file stays one, whatever its item is given after.
  role TEXT NOT NULL CHECK (role IN ('knowledge', 'prices', 'script', 'tone')),
  text TEXT NOT NULL,
  -- Of its words, however they are spaced: the same file added twice is found by it.
  text_hash TEXT NOT NULL,
  -- NULL for our own item, which has no file.
  file_id TEXT REFERENCES library_files (id),
  -- NULL for our own item.
  set_by TEXT,
  set_at TEXT NOT NULL,
  -- NULL for the one in use.
  replaced_at TEXT,
  UNIQUE (item_id, version)
);

CREATE UNIQUE INDEX library_versions_in_use ON library_versions (item_id) WHERE replaced_at IS NULL;
CREATE UNIQUE INDEX library_versions_by_text ON library_versions (text_hash) WHERE replaced_at IS NULL;
CREATE INDEX library_versions_by_file ON library_versions (file_id) WHERE file_id IS NOT NULL;

-- Our own item, its text made by the job that keeps it (src/domain/calls/library-own.ts).
INSERT INTO library_items (id, name, name_key, role, revision, added_at, checked_at) VALUES
  ('mane_man', 'Mane Man', 'mane man', 'knowledge', '0333ca11-0000-4000-8000-000000000001',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
