-- What somebody said yes to on a call and was told WhatsApp will confirm, as our answer could wait no longer
-- (docs/decisions/0476-a-visit-moved-on-a-call.md): the latest asked for on each call. It is held against what is booked, and is
-- Care's where nothing came of it. No name, no number and no word of theirs.
CREATE TABLE late_yeses (
  -- The call, one we placed or one made to us, which is no row of `calls` until it is settled.
  call_id TEXT PRIMARY KEY,
  what TEXT NOT NULL CHECK (what IN ('demo', 'move')),
  -- The start they said yes to, and when the request came in.
  starts_at TEXT NOT NULL,
  asked_at TEXT NOT NULL,
  -- 'taken' where the time turned out not to be free; NULL while that is not known.
  why TEXT CHECK (why = 'taken'),
  -- Of a move, the visit and the start it was to leave; both NULL where they could not be read.
  visit_id TEXT,
  was_start TEXT,
  CHECK ((visit_id IS NULL) = (was_start IS NULL))
);
-- The job that tells Care of one nobody's record has reads those of the last days alone, each minute.
CREATE INDEX late_yeses_by_time ON late_yeses (asked_at);
