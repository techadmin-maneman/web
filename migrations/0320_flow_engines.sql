-- A version of a flow says what a release must be able to do to run it, so that a release rolled back to goes on with the
-- newest version it can run and stops no flow (docs/decisions/0441-calls-in-the-flows.md).
-- backfill: the 24 rows of flow_versions, one write each.

-- When a version came into force, whichever release can run it; NULL for the draft. The release before this one reads
-- in_force_at, so that has a date only for a version it can run.
ALTER TABLE flow_versions ADD COLUMN live_at TEXT;
UPDATE flow_versions SET live_at = in_force_at;
DROP INDEX flow_versions_one_draft;
CREATE UNIQUE INDEX flow_versions_one_draft ON flow_versions (flow_id) WHERE live_at IS NULL;

-- 1: messages, waits, checks and fall-offs. 2: calls as well. A release passes over a version past what it can do.
ALTER TABLE flow_versions ADD COLUMN engine INTEGER NOT NULL DEFAULT 1;
-- The minute's calls ask which flows have a version of engine 2, which most minutes is none.
CREATE INDEX flow_versions_by_engine ON flow_versions (engine, flow_id);

-- The version a run is on and its place there, where the release before cannot run that version. version is then the
-- newest it can, and step and step_left are NULL, so it goes on with the run from the first step, past what was done.
-- NULL where the release before runs the same version.
ALTER TABLE flow_runs ADD COLUMN on_version INTEGER;
ALTER TABLE flow_runs ADD COLUMN on_step TEXT;
ALTER TABLE flow_runs ADD COLUMN on_left TEXT;
