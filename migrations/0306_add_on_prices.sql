-- What an add-on added at a visit was priced from, and the take-off that ended it (docs/decisions/0431-add-ons.md).
-- backfill: each appointment_add_ons row once, no index on the columns written: a few hundred rows at most.

-- In paise: its price before any code or credit, which a code that changes later is taken off again; null on one booked
-- with the slot.
ALTER TABLE appointment_add_ons ADD COLUMN listed_amount INTEGER;
ALTER TABLE appointment_add_ons ADD COLUMN listed_amount_ex_gst INTEGER;
-- The visit's code it was priced under; null where none stood, a credit paid for the visit, or it was booked.
ALTER TABLE appointment_add_ons ADD COLUMN code_use_id TEXT REFERENCES discount_code_uses (id);
-- The take-off that ended it, so what that take-off gives back is given once; null while it stands, or where it fell
-- away with its visit.
ALTER TABLE appointment_add_ons ADD COLUMN removal_id TEXT;

-- Those added before: priced from what they were written at, under the code then on the visit.
UPDATE appointment_add_ons AS d SET listed_amount = d.amount, listed_amount_ex_gst = d.amount_ex_gst,
  code_use_id = (SELECT u.id FROM discount_code_uses u LEFT JOIN slot_holds h ON h.id = u.hold_id AND h.state = 'booked'
                 WHERE COALESCE(u.appointment_id, h.appointment_id) = d.appointment_id
                   AND u.created_at <= d.added_at AND (u.removed_at IS NULL OR u.removed_at > d.added_at) LIMIT 1)
WHERE d.added_from = 'visit';
