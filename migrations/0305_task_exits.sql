-- Each task that left the Tasks board (docs/decisions/0434-task-exits.md): how it left and who cleared it, written by
-- the action that cleared it or, where none did, by the look that found it gone. Tasks' Done view lists them.
CREATE TABLE task_exits (
  id TEXT PRIMARY KEY,
  task_group TEXT NOT NULL,
  -- The task's row and episode, as the board names it; with the group, which task it was.
  subject_id TEXT NOT NULL,
  episode TEXT NOT NULL,
  -- The client it was about; NULL for a task about nobody.
  person_id TEXT REFERENCES people (id),
  -- The task's line as the board said it: the client's name, or what a task about nobody named. Blanked on erasure.
  subject TEXT,
  -- The client's city, or a hand-written task's; NULL where none is known. Done is kept to the places a login sees.
  city TEXT,
  opened_at TEXT,
  -- What the task turned on, as the board's facts (JSON), and when it fell due: its second line in Done. NULL where the
  -- look wrote the exit, which reads no task. The facts are blanked on erasure.
  facts TEXT,
  due TEXT,
  how TEXT NOT NULL CHECK (how IN ('closed', 'done', 'call_logged', 'chat_replied', 'wrote_back', 'visit_booked',
    'visit_done', 'marked_lost', 'follow_up_moved', 'payment_recorded', 'lapsed', 'erased', 'other')),
  -- Closed by hand: the reason given.
  reason TEXT,
  -- A member of staff's e-mail; 'client' where the client did it, 'technician:' and their ID where a technician did;
  -- NULL where nobody did.
  closed_by TEXT,
  closed_at TEXT NOT NULL
);

CREATE INDEX task_exits_by_close ON task_exits (closed_at);
CREATE INDEX task_exits_by_person ON task_exits (person_id, closed_at);
-- Whether a task has left since its span opened, which the look asks of each open span.
CREATE INDEX task_exits_by_task ON task_exits (task_group, subject_id, episode, closed_at);

-- Whose each task is, so a look that finds one gone can say who it was about.
ALTER TABLE task_spans ADD COLUMN person_id TEXT REFERENCES people (id);
-- A merge moves a client's spans, and the hourly look for rows come late to a merged record asks after them.
CREATE INDEX task_spans_by_person ON task_spans (person_id);
