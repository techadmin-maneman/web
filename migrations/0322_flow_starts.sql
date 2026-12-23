-- When ops made the flow; NULL for one a release brought, whose starts its own code reads.
ALTER TABLE flows ADD COLUMN made_at TEXT;

-- What the calls still needed (docs/decisions/0441-calls-in-the-flows.md).

-- The last moment the call of a step may be placed, such as the evening before the visit it is about; NULL for none.
ALTER TABLE flow_steps_done ADD COLUMN place_by TEXT;

-- When the number a call's last try rang stopped being its person's, so that a wrong number is not rung again and the
-- next one may be. Kept by the database, since a number changes in many places. NULL while the number is still theirs.
ALTER TABLE calls ADD COLUMN number_left_at TEXT;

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

-- They wrote to us, or a chat became theirs: told of as the changes of 0317 are. A button that opens no chat for Care
-- leaves last_inbound_at as it was.
CREATE TRIGGER flow_events_chat_opened AFTER INSERT ON conversations
WHEN NEW.last_inbound_at IS NOT NULL AND EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'wrote', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_chat_changed AFTER UPDATE OF person_id, last_inbound_at ON conversations
WHEN NEW.last_inbound_at IS NOT NULL AND (NEW.last_inbound_at IS NOT OLD.last_inbound_at OR NEW.person_id IS NOT OLD.person_id)
  AND EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'wrote', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

-- What starts a flow, found by when it was recorded (src/domain/flows/event-starts.ts).
CREATE INDEX visit_changes_by_time ON visit_changes (created_at);
