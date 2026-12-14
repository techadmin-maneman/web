-- Migration number: 0280
-- Whether a change of number took a client to a second number of theirs (docs/decisions/0397-merging-two-clients.md), so
-- what they said on it before the change is still read as theirs (the issue log), as it was while it was their second.
ALTER TABLE number_change_requests ADD COLUMN was_second INTEGER NOT NULL DEFAULT 0 CHECK (was_second IN (0, 1));

-- Who was confirmed on a number, and when, as the issue log ends an earlier holder's part in its chat.
CREATE INDEX number_change_requests_by_number ON number_change_requests (new_mobile_e164, decided_at)
  WHERE state = 'confirmed';
