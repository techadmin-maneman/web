-- Migration number: 0265
-- contract: docs/decisions/0376-booking-inside-whatsapp.md
-- slot_holds.booked_from gains 'whatsapp', swapped in place as 0120 did for leads.source; no index reads it.
-- backfill: under 2,000 holds on either database, one write each.
ALTER TABLE slot_holds ADD COLUMN booked_from_next TEXT
  CHECK (booked_from_next IN ('app', 'site', 'whatsapp', 'ops'));

UPDATE slot_holds SET booked_from_next = booked_from;

ALTER TABLE slot_holds DROP COLUMN booked_from;

ALTER TABLE slot_holds RENAME COLUMN booked_from_next TO booked_from;
