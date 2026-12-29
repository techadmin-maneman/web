-- The holds of the SOS button each SOS stands for (docs/decisions/0248-safety.md, item 4): the phone's random key for
-- each, the oldest first, as a JSON list. One it stands for already never raises it again, however late or often it
-- comes, and "I'm safe" is taken only where it names them all. A key says nothing of anyone.
-- The Worker already deployed names the columns it writes, so its rows stand for none and it reads as before.
ALTER TABLE sos_alerts ADD COLUMN holds TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(holds));
