-- What the calls still needed (docs/decisions/0441-calls-in-the-flows.md).

-- The last moment the call of a step may be placed, such as the evening before the visit it is about; NULL for none.
ALTER TABLE flow_steps_done ADD COLUMN place_by TEXT;
