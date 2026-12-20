-- The tasks about a client, for their Timeline: each span by the record it names, open or closed.
CREATE INDEX task_spans_by_subject ON task_spans (subject_id);
