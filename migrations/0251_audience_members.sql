-- Migration number: 0251
-- Converted clients: each client whose first fit was paid, added once to Google's and Meta's lists of our clients so
-- our ads for a first fitting skip them, and taken off again if they are erased, ask us to stop, or their first fit's
-- payment is refunded in full. A table of its own: the code before this one reads none of it.
-- contract: docs/decisions/0355-converted-clients-audiences.md

CREATE TABLE audience_members (
  person_id TEXT NOT NULL REFERENCES people (id),
  -- google: the Customer Match list; meta: the customer-list custom audience.
  platform TEXT NOT NULL CHECK (platform IN ('google', 'meta')),
  -- pending: to be added; added: on the list; removing: to be taken off; removed: taken off; skipped: never to be
  -- added (a test record, one erased, one who asked us to stop, one with no number, a first fit from before sending
  -- began or refunded in full); failed: an add refused, or given up after its tries.
  state TEXT NOT NULL CHECK (state IN ('pending', 'added', 'removing', 'removed', 'skipped', 'failed')),
  -- The number, hashed as this platform takes it, while the platform may hold it: kept from the first try to add, a
  -- failed one's too, until it is taken off, so a client who leaves is taken off wherever a try may have reached.
  member_hash TEXT,
  tries INTEGER NOT NULL DEFAULT 0,
  next_at TEXT,
  error TEXT,
  added_at TEXT,
  removed_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (person_id, platform)
);

CREATE INDEX audience_members_due ON audience_members (next_at) WHERE state IN ('pending', 'removing');
