-- contract: docs/decisions/0416-the-try-on-notice-tells-of-a-call.md
-- When a lead stopped our calls themselves, by a STOP on WhatsApp or the stop link in a visit's message: apart from what
-- staff noted (lost_no_contact), as it is to our messages alone once a fit or a service of theirs is booked. It stands
-- until they agree again, which makes them contactable.
ALTER TABLE person_attribution ADD COLUMN calls_stopped_at TEXT;
