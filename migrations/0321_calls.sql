-- The AI calls of a flow, and who asked not to be called (docs/decisions/0441-calls-in-the-flows.md).

-- One for each step that calls, whatever its tries. It keeps no number: that is the person's own as the call is placed.
CREATE TABLE calls (
  -- The step's made_id. A try is known to the provider as this, a dot, and which try it is.
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- NULL once the run is no longer kept, as a call is with its client's chat, for as long as they are ours.
  flow_run_id TEXT REFERENCES flow_runs (id),
  flow_id TEXT NOT NULL REFERENCES flows (id),
  flow_step TEXT NOT NULL,
  -- The version of the flow whose words it says.
  flow_version INTEGER NOT NULL,
  -- due, or due again after a try nobody took; placing, claimed before the provider is asked; placed, until its result
  -- is read; ended; dropped, where it was never placed because it no longer could be.
  state TEXT NOT NULL CHECK (state IN ('due', 'placing', 'placed', 'ended', 'dropped')),
  tries INTEGER NOT NULL DEFAULT 0,
  tries_most INTEGER NOT NULL,
  -- When it may next be placed.
  due_at TEXT NOT NULL,
  -- When the last try was claimed, and when the provider is next asked what became of it.
  placed_at TEXT,
  ask_at TEXT,
  provider TEXT,
  provider_call_id TEXT,
  -- What it came to; while it is due again, what the last try did.
  result TEXT CHECK (result IN ('done', 'asked_for_person', 'asked_not_to_be_called', 'call_later', 'wrong_number',
    'no_answer', 'busy', 'voicemail', 'failed')),
  -- How long they spoke.
  seconds INTEGER,
  -- What was said, as JSON: [{ who: assistant or person, said }].
  transcript TEXT,
  note TEXT,
  -- What the step asked and they answered, as JSON by the question's key. One not here is not known.
  answers TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT,
  UNIQUE (flow_run_id, flow_step),
  CHECK (state <> 'ended' OR result IS NOT NULL)
);
CREATE INDEX calls_by_state ON calls (state, due_at);
CREATE INDEX calls_by_person ON calls (person_id);
CREATE INDEX calls_asked_for_person ON calls (ended_at) WHERE state = 'ended' AND result = 'asked_for_person';
CREATE UNIQUE INDEX calls_by_provider ON calls (provider, provider_call_id) WHERE provider_call_id IS NOT NULL;

-- Each time someone asked us not to call them. It stands until they agree anew to be contacted (consents, contact).
CREATE TABLE call_stops (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- A STOP on WhatsApp, what they told staff, or what they said on a call.
  source TEXT NOT NULL CHECK (source IN ('whatsapp_stop', 'told_staff', 'on_call')),
  at TEXT NOT NULL
);
CREATE INDEX call_stops_by_person ON call_stops (person_id, at);

-- The calls an erased person had, for Care to have the provider delete its copy of each: a JSON list, one a try, of the
-- provider's name and its ID for the call, or our own reference where it gave none that is kept.
ALTER TABLE erasure_follow_ups ADD COLUMN calls TEXT NOT NULL DEFAULT '[]';
