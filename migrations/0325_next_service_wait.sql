-- Migration number: 0325
-- The wait past the day a service falls due is a figure of its own in Next service, the one in force as this is applied:
-- "At risk after the due date" stays in Settings for the tasks and the reports (docs/decisions/0443-ops-change-the-flows.md).
-- backfill: the 2 versions of Next service, one write each.

UPDATE flow_versions
SET definition = replace(
  definition,
  '{"setting":"booking_days","key":"at_risk_after_due"}',
  CAST(COALESCE((SELECT json_extract(value, '$.at_risk_after_due') FROM ops_settings WHERE name = 'booking_days'), 7) AS TEXT)
)
WHERE flow_id = 'next';

-- The versions with a call, so that the minute's look for calls opens no other, however many ops have published. A
-- version is kept as JSON.stringify writes it, with no space after a name.
CREATE INDEX flow_versions_calling ON flow_versions (flow_id, engine)
  WHERE live_at IS NOT NULL AND instr(definition, '"kind":"call"') > 0;
