-- Where each person stands in a flow, and the steps each run has done (docs/decisions/0439-the-flow-engine.md). It enters
-- nobody: the engine's own passes do, from what is recorded after it.
-- backfill: the 17 rows of flows, one write each.

-- When the engine took the flow over. Only what is recorded from then on starts it; empty, nothing does.
ALTER TABLE flows ADD COLUMN begins_at TEXT;
UPDATE flows SET begins_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

CREATE TABLE flow_runs (
  id TEXT PRIMARY KEY,
  flow_id TEXT NOT NULL REFERENCES flows (id),
  -- The version it was started on, which it keeps to its end.
  version INTEGER NOT NULL,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- What the event is about, such as a visit: its table's name for it, and its ID.
  subject_kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  -- What started it.
  event TEXT NOT NULL,
  -- What makes this start another one about the same subject, such as the time a visit was moved to.
  counted_from TEXT NOT NULL,
  -- The instant its waits count from.
  moment_at TEXT NOT NULL,
  -- The wait it stands at; NULL before the first pass that walks it.
  step TEXT,
  started_at TEXT NOT NULL,
  -- Both NULL while it is open. Superseded: its visit moved, or the days it was started for changed.
  ended_at TEXT,
  outcome TEXT CHECK (outcome IN ('done', 'nothing_sent', 'care_task', 'left', 'superseded')),
  CHECK ((ended_at IS NULL) = (outcome IS NULL)),
  UNIQUE (flow_id, subject_id, counted_from),
  FOREIGN KEY (flow_id, version) REFERENCES flow_versions (flow_id, version)
);
CREATE INDEX flow_runs_open ON flow_runs (flow_id, moment_at) WHERE ended_at IS NULL;
CREATE INDEX flow_runs_by_person ON flow_runs (person_id);
CREATE INDEX flow_runs_ended ON flow_runs (ended_at) WHERE ended_at IS NOT NULL;

CREATE TABLE flow_steps_done (
  run_id TEXT NOT NULL REFERENCES flow_runs (id),
  -- The step's ID in the run's version. The key is what lets a step be done once.
  step TEXT NOT NULL,
  -- message, or any kind a later release can run.
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('waiting', 'done')),
  -- What it came to, once done.
  result TEXT,
  -- What the step made, such as its message.
  made_id TEXT,
  at TEXT NOT NULL,
  -- For a step that waits, when the run goes on without a result.
  due_at TEXT,
  PRIMARY KEY (run_id, step),
  CHECK ((state = 'done') = (result IS NOT NULL))
);
CREATE INDEX flow_steps_waiting ON flow_steps_done (due_at) WHERE state = 'waiting';

-- The run and step a message was sent by; NULL for one sent by the write it tells of.
ALTER TABLE outbound_messages ADD COLUMN flow_run_id TEXT REFERENCES flow_runs (id);
ALTER TABLE outbound_messages ADD COLUMN flow_step TEXT;
CREATE UNIQUE INDEX outbound_messages_by_flow_step ON outbound_messages (flow_run_id, flow_step)
  WHERE flow_run_id IS NOT NULL;
