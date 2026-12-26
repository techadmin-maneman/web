-- How each AI call was scored, what its team said of the score, and what is counted of a call once its person is erased
-- (docs/decisions/0465-calls-reviewed.md).

-- As the provider first scored it, as JSON: { lines: [{ key, answer, why }], broken: [{ rule, why }] }, a rule by its
-- place in its version's list. Never written over; NULL where none came.
ALTER TABLE calls ADD COLUMN scored TEXT;
-- The score that comes to, to 100; NULL where the call was not scored.
ALTER TABLE calls ADD COLUMN score INTEGER;
-- What its tries cost together, in US cents as the provider reports them.
ALTER TABLE calls ADD COLUMN cost_cents REAL;
-- How it stands, as first scored and then as reviews change it, as JSON: { lines: { key: answer }, broken: [rule] }.
-- NULL where no score came and nobody gave one.
ALTER TABLE calls ADD COLUMN judged TEXT;
ALTER TABLE calls ADD COLUMN score_now INTEGER;
-- How many rules it broke, as it stands.
ALTER TABLE calls ADD COLUMN broken_now INTEGER NOT NULL DEFAULT 0;
-- Who last agreed or changed it, and when; NULL while it waits for its team.
ALTER TABLE calls ADD COLUMN reviewed_by TEXT;
ALTER TABLE calls ADD COLUMN reviewed_at TEXT;
-- How many times it was agreed with or changed: a review names the number it was made over.
ALTER TABLE calls ADD COLUMN reviews INTEGER NOT NULL DEFAULT 0;

CREATE INDEX calls_by_kind ON calls (kind_id, placed_at) WHERE kind_id IS NOT NULL;
CREATE INDEX calls_to_review ON calls (kind_id) WHERE reviewed_at IS NULL AND kind_id IS NOT NULL;
CREATE INDEX calls_reviewed ON calls (reviewed_at) WHERE reviewed_at IS NOT NULL;

-- Everything a team said of a call, each kept: agreed with it, changed a line or the rules, or wrote a note.
CREATE TABLE call_reviews (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- Which review of the call it is, from 1; NULL for a note, which is no verdict.
  nth INTEGER,
  what TEXT NOT NULL CHECK (what IN ('agreed', 'line', 'rules', 'note')),
  -- The line changed, and its new answer.
  line TEXT,
  answer TEXT CHECK (answer IN ('yes', 'partly', 'no', 'not_known')),
  -- The rules it broke, by this review, as JSON.
  broken TEXT,
  -- Why, where they said, or the note itself.
  said TEXT,
  -- The score it left.
  score INTEGER,
  by TEXT NOT NULL,
  at TEXT NOT NULL,
  CHECK ((what = 'note') = (nth IS NULL)),
  CHECK ((what = 'line') = (line IS NOT NULL AND answer IS NOT NULL)),
  CHECK ((what = 'rules') = (broken IS NOT NULL)),
  CHECK (what <> 'note' OR said IS NOT NULL)
);
CREATE UNIQUE INDEX call_reviews_in_turn ON call_reviews (call_id, nth) WHERE nth IS NOT NULL;
CREATE INDEX call_reviews_by_call ON call_reviews (call_id, at);
CREATE INDEX call_reviews_by_person ON call_reviews (person_id);

-- What the weeks count of a call whose person was erased: nothing says whose it was, nor when in the day it was made.
CREATE TABLE call_tallies (
  id TEXT PRIMARY KEY,
  kind_id TEXT NOT NULL REFERENCES call_kinds (id),
  kind_version INTEGER NOT NULL,
  -- The day in India it was placed.
  placed_on TEXT NOT NULL,
  city TEXT,
  answered INTEGER NOT NULL,
  -- Whether it came to the answer its kind is made for; NULL where its kind has none.
  worked INTEGER,
  score INTEGER,
  broken INTEGER NOT NULL,
  -- Each line's answer by its key, as JSON.
  lines TEXT NOT NULL,
  cost_cents REAL
);
CREATE INDEX call_tallies_by_kind ON call_tallies (kind_id, placed_on);

-- A caller to play when a kind of call is tried, kept from a real call in words of our own: it names no call and nobody.
CREATE TABLE call_callers (
  id TEXT PRIMARY KEY,
  kind_id TEXT NOT NULL REFERENCES call_kinds (id),
  name TEXT NOT NULL,
  -- What to say, a line each.
  part TEXT NOT NULL,
  goes_well TEXT NOT NULL,
  kept_by TEXT NOT NULL,
  kept_at TEXT NOT NULL
);
CREATE UNIQUE INDEX call_callers_by_name ON call_callers (kind_id, name COLLATE NOCASE);
