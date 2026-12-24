-- Migration number: 0331
-- The flows whose messages all go at once, and that ops may add steps to after them, hold a place as the timed ones have
-- since 0317, so that a call or a fall-off may be added there too (docs/decisions/0445-what-starts-a-flow.md).
-- backfill: the versions of the seven flows, one write each.

UPDATE flow_versions SET definition = json_set(definition, '$.falls', json('[]'))
WHERE flow_id IN ('tryon', 'waitlist', 'booking', 'site', 'recall', 'moves', 'referrals')
  AND json_type(definition, '$.falls') IS NULL;
