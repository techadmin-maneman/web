-- Calls made to the main line, kept as those we place are (docs/decisions/0470-calls-to-us.md).
-- contract: docs/decisions/0470-calls-to-us.md
-- calls made again, as one made to us has no flow: nothing points at it. The trigger on people that writes it goes first.
-- backfill: each calls row once, with its nine indexes. None is there until a provider is switched on.

DROP TRIGGER calls_left_their_number;

CREATE TABLE calls_of_both (
  -- The step's made_id, or our own for one made to us. A try is known to the provider as this, a dot, and which try it is.
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- 1 for one they made to us, which is here only once it is over.
  made_to_us INTEGER NOT NULL DEFAULT 0 CHECK (made_to_us IN (0, 1)),
  -- NULL once the run is no longer kept, as a call is with its client's chat, for as long as they are ours.
  flow_run_id TEXT REFERENCES flow_runs (id),
  -- The flow, its step, and the version whose words it says; NULL for one made to us.
  flow_id TEXT REFERENCES flows (id),
  flow_step TEXT,
  flow_version INTEGER,
  -- due, or due again after a try nobody took; placing, claimed before the provider is asked; placed, until its result
  -- is read; ended; dropped, where it was never placed because it no longer could be.
  state TEXT NOT NULL CHECK (state IN ('due', 'placing', 'placed', 'ended', 'dropped')),
  tries INTEGER NOT NULL DEFAULT 0,
  tries_most INTEGER NOT NULL,
  -- When it may next be placed.
  due_at TEXT NOT NULL,
  -- When the last try was claimed, or they called; and when the provider is next asked what became of it.
  placed_at TEXT,
  ask_at TEXT,
  provider TEXT,
  provider_call_id TEXT,
  -- What it came to; until the next try has come to something, what the last one did. hung_up: they called, and said nothing.
  result TEXT CHECK (result IN ('done', 'asked_for_person', 'asked_not_to_be_called', 'call_later', 'wrong_number',
    'no_answer', 'busy', 'voicemail', 'failed', 'hung_up')),
  -- How long they spoke.
  seconds INTEGER,
  -- What was said, as JSON: [{ who: assistant or person, said }].
  transcript TEXT,
  note TEXT,
  -- What was asked and they answered, as JSON by the question's key. One not here is not known.
  answers TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT,
  -- When the number a call's last try rang stopped being its person's. NULL while the number is still theirs.
  number_left_at TEXT,
  -- How many tries of it nobody took on the last day it had one, and that day in India.
  missed INTEGER NOT NULL DEFAULT 0,
  missed_on TEXT,
  -- The kind of call a try went by, and the version its agent carried as it was placed; NULL where it needed no agent.
  kind_id TEXT,
  kind_version INTEGER,
  -- As the provider first scored it, as JSON: { lines: [{ key, answer, why }], broken: [{ rule, why }] }.
  scored TEXT,
  -- The score that comes to, to 100; NULL where the call was not scored.
  score INTEGER,
  -- What its tries cost together, in US cents as the provider reports them.
  cost_cents REAL,
  -- How it stands, as first scored and then as reviews change it, as JSON: { lines: { key: answer }, broken: [rule] }.
  judged TEXT,
  score_now INTEGER,
  -- How many rules it broke, as it stands.
  broken_now INTEGER NOT NULL DEFAULT 0,
  -- Who last agreed or changed it, and when; NULL while it waits for its team.
  reviewed_by TEXT,
  reviewed_at TEXT,
  -- How many times it was agreed with or changed: a review names the number it was made over.
  reviews INTEGER NOT NULL DEFAULT 0,
  -- When it was first placed, whatever its tries since: the week it counts in, kept as that try ends. NULL while the
  -- first is under way, where the provider took none of them, and for one placed by a release that does not keep it,
  -- which counts by its last try.
  first_placed_at TEXT,
  -- Whether Care took a call to us that was passed to them; NULL where it was not passed.
  passed TEXT CHECK (passed IN ('taken', 'missed')),
  -- 1 where they told us, on a call to us, of something wrong with their hair patch.
  told_problem INTEGER NOT NULL DEFAULT 0 CHECK (told_problem IN (0, 1)),
  -- When a call to us was read and kept, some time after it ended; NULL for one we placed.
  settled_at TEXT,
  -- When Care are to call them about a call to us: when it ended, for no time that can be used. NULL where nothing was
  -- asked for, or a follow-up has it.
  call_back_at TEXT,
  UNIQUE (flow_run_id, flow_step),
  CHECK (state <> 'ended' OR result IS NOT NULL),
  CHECK ((made_to_us = 0) = (flow_id IS NOT NULL AND flow_step IS NOT NULL AND flow_version IS NOT NULL)),
  CHECK (made_to_us = 0 OR (state = 'ended' AND flow_run_id IS NULL AND flow_id IS NULL AND flow_step IS NULL
    AND flow_version IS NULL)),
  CHECK (made_to_us = 1 OR (result IS NOT 'hung_up' AND passed IS NULL AND told_problem = 0 AND settled_at IS NULL
    AND call_back_at IS NULL))
);

INSERT INTO calls_of_both (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at,
  placed_at, ask_at, provider, provider_call_id, result, seconds, transcript, note, answers, created_at, ended_at,
  number_left_at, missed, missed_on, kind_id, kind_version, scored, score, cost_cents, judged, score_now, broken_now,
  reviewed_by, reviewed_at, reviews, first_placed_at)
SELECT id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at,
  placed_at, ask_at, provider, provider_call_id, result, seconds, transcript, note, answers, created_at, ended_at,
  number_left_at, missed, missed_on, kind_id, kind_version, scored, score, cost_cents, judged, score_now, broken_now,
  reviewed_by, reviewed_at, reviews, first_placed_at
FROM calls ORDER BY rowid;

DROP TABLE calls;

ALTER TABLE calls_of_both RENAME TO calls;

CREATE INDEX calls_by_state ON calls (state, due_at);
CREATE INDEX calls_by_person ON calls (person_id);
CREATE INDEX calls_asked_for_person ON calls (ended_at)
  WHERE state = 'ended' AND (result = 'asked_for_person' OR call_back_at IS NOT NULL);
CREATE INDEX calls_answered_not_known ON calls (ended_at) WHERE state = 'ended' AND result = 'failed' AND seconds > 0;
CREATE INDEX calls_told_problem ON calls (ended_at) WHERE told_problem = 1;
CREATE UNIQUE INDEX calls_by_provider ON calls (provider, provider_call_id) WHERE provider_call_id IS NOT NULL;
CREATE INDEX calls_by_kind ON calls (kind_id, COALESCE(first_placed_at, placed_at)) WHERE kind_id IS NOT NULL;
CREATE INDEX calls_to_review ON calls (kind_id) WHERE reviewed_at IS NULL AND kind_id IS NOT NULL;
CREATE INDEX calls_reviewed ON calls (reviewed_at) WHERE reviewed_at IS NOT NULL;

CREATE TRIGGER calls_left_their_number AFTER UPDATE OF mobile_e164 ON people
WHEN NEW.mobile_e164 <> OLD.mobile_e164
BEGIN
  UPDATE calls SET number_left_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE person_id = NEW.id AND number_left_at IS NULL;
END;

-- Merged into a record with a number of its own.
CREATE TRIGGER calls_left_with_their_record AFTER UPDATE OF person_id ON calls
WHEN NEW.person_id <> OLD.person_id AND NEW.number_left_at IS NULL
BEGIN
  UPDATE calls SET number_left_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

-- A call's reviews go with it, and to whoever it goes to (0335): these went with the table.
CREATE TRIGGER call_reviews_gone_with_their_call AFTER DELETE ON calls
BEGIN
  DELETE FROM call_reviews WHERE call_id = OLD.id;
END;
CREATE TRIGGER call_reviews_moved_with_their_call AFTER UPDATE OF person_id ON calls
WHEN NEW.person_id <> OLD.person_id
BEGIN
  UPDATE call_reviews SET person_id = NEW.person_id WHERE call_id = NEW.id;
END;

-- Each call to us the provider told of, until it is over and read. Its row then stays some days with no number, so that
-- the same news, or a look through the provider's list, never keeps it twice, nor brings back one that was erased.
CREATE TABLE calls_to_us (
  -- What its row in calls has too, where it is kept.
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_call_id TEXT NOT NULL,
  -- The number they called from; NULL where it was hidden, or one of our own, and once the call is settled.
  mobile_e164 TEXT,
  -- Whose number it was as they called, once it is theirs no more; NULL while it still is, or was nobody's.
  let_go_by TEXT REFERENCES people (id),
  -- The version of its kind the agent had as they called; NULL where none was live.
  kind_version INTEGER,
  heard_at TEXT NOT NULL,
  -- When the provider is next asked what became of it; NULL once it is settled.
  ask_at TEXT,
  settled_at TEXT,
  -- 1 where somebody was erased while no number was known for it, so that it may be theirs: it makes nobody new. Once it is
  -- settled, 1 only where it was left to Care, with nothing of what was said: for that, or as nobody could read it and no
  -- number was known, or it could not be written for days.
  maybe_erased INTEGER NOT NULL DEFAULT 0 CHECK (maybe_erased IN (0, 1)),
  UNIQUE (provider, provider_call_id),
  CHECK (settled_at IS NULL OR (mobile_e164 IS NULL AND let_go_by IS NULL AND ask_at IS NULL))
);
CREATE INDEX calls_to_us_to_ask ON calls_to_us (ask_at) WHERE ask_at IS NOT NULL;
CREATE INDEX calls_to_us_by_number ON calls_to_us (mobile_e164) WHERE mobile_e164 IS NOT NULL;
CREATE INDEX calls_to_us_let_go ON calls_to_us (let_go_by) WHERE let_go_by IS NOT NULL;
CREATE INDEX calls_to_us_settled ON calls_to_us (settled_at) WHERE settled_at IS NOT NULL;
CREATE INDEX calls_to_us_left_to_care ON calls_to_us (settled_at) WHERE maybe_erased = 1 AND settled_at IS NOT NULL;
-- Whether anybody was erased since a call began. A record merged into another has the same mark, and is nobody erased.
CREATE INDEX people_erased ON people (erased_at) WHERE erased_at IS NOT NULL AND merged_into IS NULL;

-- A call still to be read goes on being its caller's once they give up the number they rang from.
CREATE TRIGGER calls_to_us_number_changed AFTER UPDATE OF mobile_e164 ON people
WHEN NEW.mobile_e164 <> OLD.mobile_e164
BEGIN
  UPDATE calls_to_us SET let_go_by = OLD.id WHERE mobile_e164 = OLD.mobile_e164 AND let_go_by IS NULL;
END;
CREATE TRIGGER calls_to_us_second_number_gone AFTER DELETE ON second_numbers
BEGIN
  UPDATE calls_to_us SET let_go_by = OLD.person_id WHERE mobile_e164 = OLD.mobile_e164 AND let_go_by IS NULL;
END;

-- What ops set for the calls to us, a row each: the number Care pick up, the number the assistant answers, and the words
-- said while Care are away, in each language. One with no row is as it comes: no number, or our own words.
CREATE TABLE call_rules (
  key TEXT PRIMARY KEY CHECK (key IN ('care_number', 'line_number', 'away_en', 'away_hi')),
  value TEXT NOT NULL CHECK (value <> ''),
  set_by TEXT NOT NULL,
  set_at TEXT NOT NULL
);

-- Up to when the provider's own list of the calls made to this agent was gone through; NULL until it first is.
ALTER TABLE call_agents ADD COLUMN heard_to TEXT;
-- Since when that list could not be gone through; NULL while it can.
ALTER TABLE call_agents ADD COLUMN not_listed_since TEXT;
