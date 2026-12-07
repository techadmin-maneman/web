-- contract: docs/decisions/0376-tools-and-kits.md
-- tech_alerts takes the kit's three kinds and what ops said: the table made again with the wider CHECK, its rows and
-- indexes as they were, and the three triggers that write it, as 0230 left them. Nothing points at it, and the Worker
-- already deployed writes the same columns as before.
-- backfill: each tech_alerts row once, with its indexes: eight days of alerts, a few hundred rows at most.

DROP TRIGGER tech_alerts_job_moved;
DROP TRIGGER tech_alerts_job_reassigned;
DROP TRIGGER tech_alerts_job_cancelled;

CREATE TABLE tech_alerts_widened (
  id TEXT PRIMARY KEY,
  technician_id TEXT NOT NULL REFERENCES technicians (id),
  kind TEXT NOT NULL CHECK (
    kind IN ('time_to_leave', 'day_ahead', 'job_moved', 'job_cancelled', 'job_reassigned', 'running_over', 'kit_sent',
      'items_sent', 'request_declined')
  ),
  -- The job it is about: for the day ahead, the day's first; NULL for the kit's.
  appointment_id TEXT REFERENCES appointments (id),
  -- India's date the alert is for: the job's day, the day ahead's, or the day the kit's was sent.
  date TEXT NOT NULL,
  -- The job's start, or the day ahead's first; and a moved job's start before the move.
  starts_at TEXT,
  was_starts_at TEXT,
  -- Time to leave: when to set off, and the drive.
  leave_by TEXT,
  drive_minutes INTEGER,
  -- Running over: when the job under way must be done to reach this one on time.
  finish_by TEXT,
  -- The day ahead: how many jobs it holds.
  jobs INTEGER,
  -- One alert of a kind for a job, a day, a move to a time, a delivery or a request.
  once_key TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  -- When the push went; NULL while it is to go.
  pushed_at TEXT,
  read_at TEXT,
  -- A request declined: why, in ops' words.
  note TEXT,
  UNIQUE (technician_id, once_key)
);

INSERT INTO tech_alerts_widened (id, technician_id, kind, appointment_id, date, starts_at, was_starts_at, leave_by,
  drive_minutes, finish_by, jobs, once_key, sent_at, pushed_at, read_at)
SELECT id, technician_id, kind, appointment_id, date, starts_at, was_starts_at, leave_by, drive_minutes, finish_by,
  jobs, once_key, sent_at, pushed_at, read_at
FROM tech_alerts;

DROP TABLE tech_alerts;

ALTER TABLE tech_alerts_widened RENAME TO tech_alerts;

CREATE INDEX tech_alerts_inbox ON tech_alerts (technician_id, sent_at);
CREATE INDEX tech_alerts_by_time ON tech_alerts (sent_at);

-- A job still to come in the next seven days, the week the phone's Schedule shows, moved to another time.
CREATE TRIGGER tech_alerts_job_moved AFTER UPDATE OF window_start ON appointments
WHEN NEW.window_start IS NOT OLD.window_start
  AND OLD.technician_draft = 0
  AND NEW.technician_draft = 0
  AND NEW.technician_id IS NOT NULL
  AND NEW.technician_id IS OLD.technician_id
  AND NEW.status IN ('scheduled', 'dispatched')
  AND NEW.deleted_at IS NULL
  AND min(OLD.window_start, NEW.window_start) < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')
  AND max(OLD.window_start, NEW.window_start) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
BEGIN
  INSERT OR IGNORE INTO tech_alerts (id, technician_id, kind, appointment_id, date, starts_at, was_starts_at, once_key, sent_at)
  SELECT lower(hex(randomblob(16))), NEW.technician_id, 'job_moved', NEW.id, date(NEW.window_start, '+330 minutes'),
         NEW.window_start, OLD.window_start, 'job_moved:' || NEW.id || ':' || NEW.window_start,
         strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
   WHERE NOT EXISTS (
     SELECT 1 FROM tech_alert_kinds_off WHERE technician_id = NEW.technician_id AND kind = 'job_changes'
   );
END;

-- A job still to do in the next seven days given to another technician, a late one included as its technician waits at
-- the door: the one who had it is told.
CREATE TRIGGER tech_alerts_job_reassigned AFTER UPDATE OF technician_id ON appointments
WHEN OLD.technician_id IS NOT NULL
  AND OLD.technician_draft = 0
  AND NEW.technician_id IS NOT OLD.technician_id
  AND OLD.status IN ('scheduled', 'dispatched')
  AND OLD.deleted_at IS NULL
  AND OLD.window_start > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 hours')
  AND OLD.window_start < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')
BEGIN
  INSERT OR IGNORE INTO tech_alerts (id, technician_id, kind, appointment_id, date, starts_at, once_key, sent_at)
  SELECT lower(hex(randomblob(16))), OLD.technician_id, 'job_reassigned', NEW.id, date(OLD.window_start, '+330 minutes'),
         OLD.window_start, 'job_reassigned:' || NEW.id || ':' || OLD.window_start, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
   WHERE NOT EXISTS (
     SELECT 1 FROM tech_alert_kinds_off WHERE technician_id = OLD.technician_id AND kind = 'job_changes'
   );
END;

-- A job still to do in the next seven days called off, a late one included.
CREATE TRIGGER tech_alerts_job_cancelled AFTER UPDATE OF status ON appointments
WHEN NEW.status = 'cancelled'
  AND OLD.technician_draft = 0
  AND OLD.status IN ('scheduled', 'dispatched')
  AND NEW.technician_id IS NOT NULL
  AND NEW.window_start > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-12 hours')
  AND NEW.window_start < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')
BEGIN
  INSERT OR IGNORE INTO tech_alerts (id, technician_id, kind, appointment_id, date, starts_at, once_key, sent_at)
  SELECT lower(hex(randomblob(16))), NEW.technician_id, 'job_cancelled', NEW.id, date(NEW.window_start, '+330 minutes'),
         NEW.window_start, 'job_cancelled:' || NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
   WHERE NOT EXISTS (
     SELECT 1 FROM tech_alert_kinds_off WHERE technician_id = NEW.technician_id AND kind = 'job_changes'
   );
END;
