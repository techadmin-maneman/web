-- When ops made the flow; NULL for one a release brought, whose starts its own code reads.
ALTER TABLE flows ADD COLUMN made_at TEXT;
CREATE INDEX flows_made ON flows (begins_at) WHERE made_at IS NOT NULL;

-- When it was switched off with those in it left to finish: who started it before then is in it too, though the job that
-- enters them comes later. NULL while it is on, and where those in it were stopped.
ALTER TABLE flows ADD COLUMN takes_until TEXT;
-- When other flows had which starts while this one was off, as JSON: whoever they took then is theirs, though this one is
-- on again. NULL for none.
ALTER TABLE flows ADD COLUMN had_by TEXT;

-- What the calls still needed (docs/decisions/0441-calls-in-the-flows.md).

-- The last moment the call of a step may be placed, such as the evening before the visit it is about; NULL for none.
ALTER TABLE flow_steps_done ADD COLUMN place_by TEXT;
-- The time of the visit that call is ahead of, as it was when the step began; NULL for none. While the visit is at another
-- time the call waits: one moved and moved back keeps its call, and one moved to a later day has it before that day.
ALTER TABLE flow_steps_done ADD COLUMN ahead_of TEXT;

-- When the number a call's last try rang stopped being its person's, so that a wrong number is not rung again and the
-- next one may be. Kept by the database, since a number changes in many places. NULL while the number is still theirs.
ALTER TABLE calls ADD COLUMN number_left_at TEXT;

-- How many tries of a call nobody took on the last day it had one, and that day in India, for how many a person may have in
-- a day across the flows.
ALTER TABLE calls ADD COLUMN missed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE calls ADD COLUMN missed_on TEXT;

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

-- A visit moved whose person is in no flow now, but had no call of one about it, as its day left that no time: they may be
-- brought back for it (src/domain/flows/following-visits.ts).
CREATE TRIGGER flow_events_uncalled_moved AFTER UPDATE OF window_start ON appointments
WHEN NEW.window_start IS NOT OLD.window_start
  AND NOT EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
  AND EXISTS (SELECT 1 FROM flow_runs r JOIN flow_steps_done d ON d.run_id = r.id
    WHERE r.person_id = NEW.person_id AND r.subject_id = NEW.id AND d.kind = 'call' AND d.ahead_of IS NOT NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'visit', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

-- What starts a flow, found by when it was recorded (src/domain/flows/event-starts.ts).
CREATE INDEX visit_changes_by_time ON visit_changes (created_at);
CREATE INDEX waitlist_entries_by_time ON waitlist_entries (created_at);
CREATE INDEX appointments_by_first_seen ON appointments (first_seen_at);
-- On both its terms, so that no other read of the visits done takes it for theirs.
CREATE INDEX appointments_done_by_time ON appointments (synced_at) WHERE status = 'completed' AND one_visit IS NOT 'booked';
CREATE INDEX appointments_nothing_owed ON appointments (nothing_owed_at) WHERE nothing_owed_at IS NOT NULL;
CREATE INDEX dispatch_moves_by_time ON dispatch_moves (created_at);
CREATE INDEX move_proposals_by_time ON move_proposals (created_at);
CREATE INDEX technician_updates_by_time ON technician_updates (created_at);
CREATE INDEX checkins_passed_by_time ON checkins (created_at) WHERE passed = 1;
CREATE INDEX no_show_cases_by_time ON no_show_cases (created_at);
CREATE INDEX no_show_cases_by_ruling ON no_show_cases (decided_at) WHERE decided_at IS NOT NULL;
CREATE INDEX no_show_disputes_by_ruling ON no_show_disputes (ruled_at) WHERE ruled_at IS NOT NULL;
CREATE INDEX pay_links_by_time ON pay_links (made_at);
CREATE INDEX payments_by_time ON payments (MAX(created_at, captured_at));
CREATE INDEX refunds_made ON refunds (processed_at) WHERE processed_at IS NOT NULL;
CREATE INDEX custom_orders_refunded ON custom_orders (refunded_at) WHERE refunded_at IS NOT NULL;
-- When it was granted: updated_at is written again by a later booking. NULL for those before this, whom no flow takes.
ALTER TABLE referral_attributions ADD COLUMN granted_at TEXT;
CREATE INDEX referral_attributions_granted ON referral_attributions (granted_at) WHERE granted_at IS NOT NULL;
CREATE INDEX referral_attributions_ruled ON referral_attributions (reviewed_at) WHERE reviewed_at IS NOT NULL;
CREATE INDEX current_patches_by_time ON current_patches (recorded_at);
CREATE INDEX recalls_by_time ON recalls (raised_at);
