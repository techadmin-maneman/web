-- A run holds a place in its flow, and moves from it as things change (docs/decisions/0440-flows-move-by-events.md), with
-- a new version of the seven flows that held a message back. A run keeps the version it started on.
-- backfill: the 24 rows of flow_versions, one write each.

-- When a version came into force; NULL for the draft, and the newest is in force. The release before this one reads
-- published_at alone, so a version it cannot read has none, and it goes on with the version before.
ALTER TABLE flow_versions ADD COLUMN in_force_at TEXT;
UPDATE flow_versions SET in_force_at = published_at;
DROP INDEX flow_versions_one_draft;
CREATE UNIQUE INDEX flow_versions_one_draft ON flow_versions (flow_id) WHERE in_force_at IS NULL;

-- Since when it stands at its step, and the step a fall-off took it from, for the way back; NULL in a version that is
-- walked from its start.
ALTER TABLE flow_runs ADD COLUMN step_since TEXT;
ALTER TABLE flow_runs ADD COLUMN step_left TEXT;

-- The version it is on, where the release before cannot read that one: `version` is then the newest it can, by which it
-- goes on with the run after a rollback. NULL where the two are one.
ALTER TABLE flow_runs ADD COLUMN walked_version INTEGER;

-- What changed about a person that a flow may move them by, kept until their runs are looked at.
CREATE TABLE flow_events (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- What changed, by the name the code tells it by; for reading, as the facts themselves are asked.
  event TEXT NOT NULL,
  at TEXT NOT NULL,
  -- When their runs were first looked at for it: it goes a minute after, once a pass under way by then has written.
  looked_at TEXT
);
CREATE INDEX flow_events_by_person ON flow_events (person_id);

-- Each change is told by the write that makes it, whoever makes it, and only of a person in a flow. A row a trigger writes
-- is counted among those its statement changed, and an order called off is known by that count, so the code tells of it
-- (src/domain/purchasing/order-told.ts), and a grant of free visits is left to the pass that reads it.
CREATE TRIGGER flow_events_visit_booked AFTER INSERT ON appointments
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'visit', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_visit_changed AFTER UPDATE OF person_id, type, tier, status, one_visit, window_start, deleted_at ON appointments
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'visit', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
-- A merge is told of the record kept, whosever the run is as the batch begins: what that record had already may move them.
CREATE TRIGGER flow_events_merged AFTER UPDATE OF merged_into ON people
WHEN NEW.merged_into IS NOT NULL AND EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id IN (NEW.id, NEW.merged_into) AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.merged_into, 'merged', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_outcome_given AFTER INSERT ON visit_outcomes
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = (SELECT a.person_id FROM appointments a WHERE a.id = NEW.appointment_id) AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), (SELECT a.person_id FROM appointments a WHERE a.id = NEW.appointment_id), 'visit_outcome', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_outcome_changed AFTER UPDATE OF outcome, lost_reason ON visit_outcomes
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = (SELECT a.person_id FROM appointments a WHERE a.id = NEW.appointment_id) AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), (SELECT a.person_id FROM appointments a WHERE a.id = NEW.appointment_id), 'visit_outcome', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_hold_made AFTER INSERT ON slot_holds
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'paid_booking', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_hold_changed AFTER UPDATE OF person_id, state, confirmed_at, expires_at ON slot_holds
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'paid_booking', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_person_lost AFTER INSERT ON person_attribution
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'person_lost', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_person_lost_changed AFTER UPDATE OF lost_reason, lost_no_contact, calls_stopped_at ON person_attribution
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'person_lost', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_consent AFTER INSERT ON consents
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'consent', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_credit AFTER INSERT ON credit_ledger
WHEN NEW.grant_id IS NOT NULL AND EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'free_visit', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_patch_asked AFTER INSERT ON made_to_order_asks
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'patch_ordered', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_patch_ask_changed AFTER UPDATE OF person_id, settled_at ON made_to_order_asks
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'patch_ordered', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_patch_ordered AFTER INSERT ON custom_orders
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'patch_ordered', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_own_patch AFTER INSERT ON current_patches
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'own_patch', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_own_patch_changed AFTER UPDATE OF person_id, kind, replaced_at ON current_patches
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'own_patch', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_hair_answered AFTER INSERT ON hair_profiles
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'hair_questions', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER flow_events_hair_changed AFTER UPDATE OF person_id, norwood_stage, remedies ON hair_profiles
WHEN EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = NEW.person_id AND r.ended_at IS NULL)
BEGIN
  INSERT INTO flow_events (id, person_id, event, at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'hair_questions', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

INSERT INTO flow_versions (flow_id, version, in_force_at, definition) VALUES
  ('day', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"visit_booked","often":"anew"},{"event":"visit_moved","often":"anew"},{"event":"technician_on_the_way","often":"every_time"},{"event":"technician_at_gate","often":"every_time"},{"event":"technician_running_late","often":"every_time"},{"event":"technician_arrived","often":"once_a_subject"}],"only_for":[],"leaves":[],"falls":[{"id":"cancelled","happens":"visit_called_off","next":"end"}],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"technician_on_the_way"}],"next":"on_the_way"},{"when":[{"event":"technician_at_gate"}],"next":"at_gate"},{"when":[{"event":"technician_running_late"}],"next":"running_late"},{"when":[{"event":"technician_arrived"}],"next":"in_time"}],"otherwise":"evening_before"},
    {"id":"evening_before","kind":"wait","until":{"before":"visit","by":{"days":1}},"next":"which_reminder"},
    {"id":"which_reminder","kind":"branch","paths":[{"when":[{"sent":["own_patch_reminder","reminder_questions","reminder"],"within":{"days":1}}],"next":"demo_soon"},{"when":[{"fact":"own_patch_service"}],"next":"own_patch_reminder"},{"when":[{"fact":"questions_left"}],"next":"reminder_questions","falls":[{"id":"which_reminder.answered","happens":"questions_answered","next":"which_reminder"}]}],"otherwise":"reminder"},
    {"id":"own_patch_reminder","kind":"message","template":"own_patch_reminder_v1","goes":"from_reminder_hour","late":"same_day","next":"demo_soon"},
    {"id":"reminder_questions","kind":"message","template":"visit_reminder_questions_v1","goes":"from_reminder_hour","late":"same_day","next":"demo_soon"},
    {"id":"reminder","kind":"message","template":"visit_reminder_v1","goes":"from_reminder_hour","late":"same_day","next":"demo_soon"},
    {"id":"demo_soon","kind":"branch","paths":[{"when":[{"fact":"demo"}],"next":"two_hours_before"}],"otherwise":"end"},
    {"id":"two_hours_before","kind":"wait","until":{"before":"visit","by":{"minutes":120},"if_past":"end"},"next":"told_soon"},
    {"id":"told_soon","kind":"branch","paths":[{"when":[{"sent":["soon"],"within":{"hours":4}}],"next":"told_wait"}],"otherwise":"soon"},
    {"id":"told_wait","kind":"wait","until":{"after":{"step":"soon"},"by":{"hours":4}},"next":"soon"},
    {"id":"soon","kind":"message","template":"consultation_soon_v1","goes":"any_time","late":"until_moment","next":"end"},
    {"id":"on_the_way","kind":"message","template":"technician_on_the_way_v1","goes":"any_time","late":{"minutes":30},"next":"end"},
    {"id":"at_gate","kind":"message","template":"technician_at_gate_v1","goes":"any_time","late":{"minutes":10},"next":"end"},
    {"id":"running_late","kind":"message","template":"technician_running_late_v1","goes":"any_time","late":{"minutes":30},"next":"end"},
    {"id":"in_time","kind":"branch","paths":[{"when":[{"within":{"minutes":{"setting":"arrival_notice_min"}}}],"next":"arrived"}],"otherwise":"end_nothing"},
    {"id":"arrived","kind":"message","template":"technician_arrived_v1","goes":"any_time","late":{"minutes":{"setting":"arrival_notice_min"}},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('after', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"demo_done","often":"once_a_subject"}],"only_for":[],"leaves":[],"falls":[{"id":"lost","happens":"demo_lost","next":"lost_wait"}],"asides":[{"id":"lost_path","name":"Lost","next":"lost_wait","falls":[{"id":"lost_path.right","happens":"demo_put_right","back":true}]}],"steps":[
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"may_follow"},
    {"id":"may_follow","kind":"branch","paths":[{"when":[{"fact":"fit_was_booked"}],"next":"two_days"}],"otherwise":"follow_up","else_falls":[{"id":"may_follow.booked","happens":"first_fit_booked","next":"two_days"}]},
    {"id":"follow_up","kind":"message","template":"consultation_follow_up_v3","goes":"from_reminder_hour","late":{"hours":45},"next":"two_days"},
    {"id":"two_days","kind":"wait","until":{"after":"visit","by":{"days":2}},"next":"going_ahead"},
    {"id":"going_ahead","kind":"branch","paths":[{"when":[{"fact":"own_patch"}],"next":"week_own","falls":[{"id":"going_ahead.unmarked","happens":"own_patch_unmarked","next":"going_ahead"}]},{"when":[{"fact":"fit_booked"},{"fact":"on_order"}],"next":"week_booked","falls":[{"id":"going_ahead.called_off","happens":"fit_or_order_called_off","next":"going_ahead"}]},{"when":[{"not":"agreed_to_launches"}],"next":"week_none","falls":[{"id":"going_ahead.agreed","happens":"agreed_to_launches","next":"going_ahead"}]}],"otherwise":"nudge","else_falls":[{"id":"going_ahead.booked","happens":"fit_booked_or_ordered","next":"week_booked"},{"id":"going_ahead.marked","happens":"own_patch_marked","next":"week_own"}]},
    {"id":"nudge","kind":"message","template":"fit_nudge_v1","goes":"from_reminder_hour","late":"same_day","next":"week"},
    {"id":"week","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"still_going_ahead"},
    {"id":"week_own","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"still_going_ahead"},
    {"id":"week_booked","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"still_going_ahead"},
    {"id":"week_none","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"still_going_ahead"},
    {"id":"still_going_ahead","kind":"branch","paths":[{"when":[{"fact":"own_patch"}],"next":"day_own","falls":[{"id":"still_going_ahead.unmarked","happens":"own_patch_unmarked","next":"still_going_ahead"}]},{"when":[{"fact":"fit_booked"},{"fact":"on_order"}],"next":"day_booked","falls":[{"id":"still_going_ahead.called_off","happens":"fit_or_order_called_off","next":"still_going_ahead"}]},{"when":[{"not":"agreed_to_launches"}],"next":"day_none","falls":[{"id":"still_going_ahead.agreed","happens":"agreed_to_launches","next":"still_going_ahead"}]}],"otherwise":"last_nudge","else_falls":[{"id":"still_going_ahead.booked","happens":"fit_booked_or_ordered","next":"day_booked"},{"id":"still_going_ahead.marked","happens":"own_patch_marked","next":"day_own"}]},
    {"id":"last_nudge","kind":"message","template":"fit_last_nudge_v1","goes":"from_reminder_hour","late":"same_day","next":"end"},
    {"id":"day_own","kind":"wait","until":{"after":"visit","by":{"days":8}},"next":"end"},
    {"id":"day_booked","kind":"wait","until":{"after":"visit","by":{"days":8}},"next":"end"},
    {"id":"day_none","kind":"wait","until":{"after":"visit","by":{"days":8}},"next":"end"},
    {"id":"lost_wait","kind":"wait","until":{"after":"visit","by":{"days":8}},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('fit', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"fit_done","often":"once_a_subject"}],"only_for":[],"leaves":[],"falls":[],"steps":[
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"aftercare"},
    {"id":"aftercare","kind":"message","template":"fit_aftercare_v4","goes":"from_reminder_hour","late":{"hours":45},"next":"first_days"},
    {"id":"first_days","kind":"wait","until":{"after":"visit","by":{"days":{"setting":"check_in_days","key":"first"}}},"next":"first_check_in"},
    {"id":"first_check_in","kind":"message","template":"first_check_in_v1","goes":"from_reminder_hour","late":"same_day","next":"week"},
    {"id":"week","kind":"wait","until":{"after":"visit","by":{"days":7}},"next":"may_ask"},
    {"id":"may_ask","kind":"branch","paths":[{"when":[{"fact":"replacement"},{"fact":"review_asked"}],"next":"weeks"},{"when":[{"not":"agreed_to_launches"}],"next":"day_none","falls":[{"id":"may_ask.agreed","happens":"agreed_to_launches","next":"may_ask"}]}],"otherwise":"review"},
    {"id":"review","kind":"message","template":"review_request_v1","goes":"from_reminder_hour","late":"same_day","next":"weeks"},
    {"id":"day_none","kind":"wait","until":{"after":"visit","by":{"days":8}},"next":"weeks"},
    {"id":"weeks","kind":"wait","until":{"after":"visit","by":{"days":{"setting":"check_in_days","key":"second"}}},"next":"second_check_in"},
    {"id":"second_check_in","kind":"message","template":"second_check_in_v3","goes":"from_reminder_hour","late":"same_day","next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('service', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"service_done","often":"once_a_person"}],"only_for":["second_service"],"leaves":[],"falls":[],"steps":[
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"agreed"},
    {"id":"agreed","kind":"branch","paths":[{"when":[{"not":"agreed_to_launches"}],"next":"two_days","falls":[{"id":"agreed.agreed","happens":"agreed_to_launches","next":"invite"}]}],"otherwise":"invite"},
    {"id":"invite","kind":"message","template":"referral_nudge_v1","goes":"from_reminder_hour","late":{"hours":45},"next":"end"},
    {"id":"two_days","kind":"wait","until":{"after":"visit","by":{"days":2}},"next":"end_nothing"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}'),
  ('credits', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"credits_ending","often":"once_a_subject"}],"only_for":[],"leaves":[],"falls":[],"steps":[
    {"id":"first_days","kind":"wait","until":{"before":"credits_end","by":{"days":{"setting":"credit_reminder_days","key":"first"}},"if_past":"last_days"},"next":"any_first"},
    {"id":"any_first","kind":"branch","paths":[{"when":[{"fact":"credits_used"}],"next":"last_used","falls":[{"id":"any_first.back","happens":"credits_given_back","next":"any_first"}]}],"otherwise":"first","else_falls":[{"id":"any_first.used","happens":"credits_used","next":"last_used"}]},
    {"id":"first","kind":"message","template":"credits_expiring_v2","goes":"from_reminder_hour","late":"until_next_wait","next":"last_after"},
    {"id":"last_days","kind":"wait","until":{"before":"credits_end","by":{"days":{"setting":"credit_reminder_days","key":"last"}},"if_past":"end"},"next":"any_last"},
    {"id":"last_used","kind":"wait","until":{"before":"credits_end","by":{"days":{"setting":"credit_reminder_days","key":"last"}}},"next":"any_last"},
    {"id":"last_after","kind":"wait","until":{"before":"credits_end","by":{"days":{"setting":"credit_reminder_days","key":"last"}}},"next":"any_last"},
    {"id":"any_last","kind":"branch","paths":[{"when":[{"fact":"credits_used"}],"next":"out","falls":[{"id":"any_last.back","happens":"credits_given_back","next":"any_last"}]}],"otherwise":"last","else_falls":[{"id":"any_last.used","happens":"credits_used","next":"out"}]},
    {"id":"last","kind":"message","template":"credits_expiring_v2","goes":"from_reminder_hour","late":"until_moment","next":"end"},
    {"id":"out","kind":"wait","until":{"before":"credits_end","by":{"minutes":0}},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"}
  ]}'),
  ('next', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"service_due","often":"once_a_subject"}],"only_for":[],"leaves":[],"falls":[],"steps":[
    {"id":"before_due","kind":"wait","until":{"before":"service_due","by":{"days":{"setting":"booking_days","key":"reminder_before_due"}}},"next":"booked_yet"},
    {"id":"booked_yet","kind":"branch","paths":[{"when":[{"fact":"booked_since"}],"next":"past_booked","falls":[{"id":"booked_yet.off","happens":"next_visit_called_off","next":"booked_yet"}]}],"otherwise":"overdue","else_falls":[{"id":"booked_yet.booked","happens":"next_visit_booked","next":"past_booked"}]},
    {"id":"overdue","kind":"branch","paths":[{"when":[{"fact":"service_overdue"}],"next":"overdue_reminder"}],"otherwise":"due_reminder"},
    {"id":"due_reminder","kind":"message","template":"next_visit_due_v1","goes":"from_reminder_hour","late":"until_next_wait","next":"past_due"},
    {"id":"overdue_reminder","kind":"message","template":"next_visit_overdue_v1","goes":"from_reminder_hour","late":"until_next_wait","next":"past_due"},
    {"id":"past_due","kind":"wait","until":{"after":"service_due","by":{"days":{"setting":"booking_days","key":"at_risk_after_due"}}},"next":"still_due"},
    {"id":"past_booked","kind":"wait","until":{"after":"service_due","by":{"days":{"setting":"booking_days","key":"at_risk_after_due"}}},"next":"still_due"},
    {"id":"still_due","kind":"branch","paths":[{"when":[{"fact":"booked_since"}],"next":"end"}],"otherwise":"at_risk"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"at_risk","kind":"end","outcome":"care_task"}
  ]}'),
  ('own', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '{"starts":[{"event":"own_patch_marked","often":"once_a_person"},{"event":"own_patch_service_done","often":"once_a_person"}],"only_for":[],"leaves":[],"falls":[],"steps":[
    {"id":"what","kind":"branch","paths":[{"when":[{"event":"own_patch_service_done"}],"next":"few_hours"}],"otherwise":"may_welcome"},
    {"id":"may_welcome","kind":"branch","paths":[{"when":[{"fact":"own_service_booked_or_done"}],"next":"end_nothing"},{"when":[{"fact":"agreed_to_launches"}],"next":"welcome"}],"otherwise":"end_nothing"},
    {"id":"welcome","kind":"message","template":"own_patch_welcome_v1","goes":"any_time","late":"any","next":"few_days"},
    {"id":"few_days","kind":"wait","until":{"after":{"step":"welcome"},"by":{"days":{"setting":"own_patch_nudge_days"}}},"next":"welcomed"},
    {"id":"welcomed","kind":"branch","paths":[{"when":[{"step":"welcome","result":"not_sent"}],"next":"end_nothing"},{"when":[{"fact":"person_lost"},{"not":"own_patch"}],"next":"own_lost","falls":[{"id":"welcomed.right","happens":"person_put_right","back":true}]},{"when":[{"fact":"visit_booked_or_own_service_done"}],"next":"own_booked","falls":[{"id":"welcomed.off","happens":"own_patch_visit_called_off","next":"welcomed"}]},{"when":[{"not":"agreed_to_launches"}],"next":"own_none","falls":[{"id":"welcomed.agreed","happens":"agreed_to_launches","next":"welcomed"}]}],"otherwise":"nudge","else_falls":[{"id":"welcomed.booked","happens":"own_patch_visit_booked","next":"own_booked"},{"id":"welcomed.lost","happens":"lost_or_unmarked","next":"own_lost"}]},
    {"id":"nudge","kind":"message","template":"own_patch_nudge_v1","goes":"from_reminder_hour","late":"same_day","next":"end"},
    {"id":"own_lost","kind":"wait","until":{"after":{"step":"welcome"},"by":{"days":{"setting":"own_patch_nudge_days","plus":1}}},"next":"end"},
    {"id":"own_booked","kind":"wait","until":{"after":{"step":"welcome"},"by":{"days":{"setting":"own_patch_nudge_days","plus":1}}},"next":"end"},
    {"id":"own_none","kind":"wait","until":{"after":{"step":"welcome"},"by":{"days":{"setting":"own_patch_nudge_days","plus":1}}},"next":"end"},
    {"id":"few_hours","kind":"wait","until":{"after":"visit","by":{"hours":3}},"next":"care"},
    {"id":"care","kind":"message","template":"own_patch_care_v1","goes":"from_reminder_hour","late":{"hours":45},"next":"end"},
    {"id":"end","kind":"end","outcome":"done"},
    {"id":"end_nothing","kind":"end","outcome":"nothing_sent"}
  ]}');
