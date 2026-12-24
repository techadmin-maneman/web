-- Whether to call a number nobody has proved is theirs, which Growth decide (docs/decisions/0446-who-may-be-called.md).

-- One for each time a call waits for a yes: again for the same call where the number changes before it is made.
CREATE TABLE call_asks (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES people (id),
  flow_id TEXT NOT NULL REFERENCES flows (id),
  flow_step TEXT NOT NULL,
  asked_at TEXT NOT NULL,
  -- call and dont_call are what Growth decided; proved, that they showed the number is theirs; passed, that the time for the
  -- call did; let_go, that the call was wanted no longer. NULL while it waits.
  outcome TEXT CHECK (outcome IN ('call', 'dont_call', 'proved', 'passed', 'let_go')),
  ended_at TEXT,
  -- The e-mail of whoever decided.
  decided_by TEXT,
  -- When the number asked about stopped being theirs, so that a yes is for that number alone. NULL while it is.
  number_left_at TEXT,
  CHECK ((outcome IS NULL) = (ended_at IS NULL)),
  CHECK ((decided_by IS NOT NULL) = (outcome IS NOT NULL AND outcome IN ('call', 'dont_call')))
);
CREATE UNIQUE INDEX call_asks_open ON call_asks (call_id) WHERE outcome IS NULL;
CREATE INDEX call_asks_by_person ON call_asks (person_id);

CREATE TRIGGER call_asks_left_their_number AFTER UPDATE OF mobile_e164 ON people
WHEN NEW.mobile_e164 <> OLD.mobile_e164
BEGIN
  UPDATE call_asks SET number_left_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE person_id = NEW.id AND number_left_at IS NULL;
END;

-- Merged into a record with a number of its own.
CREATE TRIGGER call_asks_left_with_their_record AFTER UPDATE OF person_id ON call_asks
WHEN NEW.person_id <> OLD.person_id AND NEW.number_left_at IS NULL
BEGIN
  UPDATE call_asks SET number_left_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
