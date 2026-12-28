-- The call a demo was booked on (docs/decisions/0475-a-demo-booked-on-a-call.md): the ID of one we placed, or of one made to us,
-- which is no row of `calls` until it is settled. NULL for every other hold.
ALTER TABLE slot_holds ADD COLUMN call_id TEXT;
CREATE INDEX slot_holds_call ON slot_holds (call_id) WHERE call_id IS NOT NULL;

-- When somebody we had no record of last said no, on this call, to messages about a visit: theirs once they are on record.
ALTER TABLE calls_to_us ADD COLUMN no_messages_at TEXT;
