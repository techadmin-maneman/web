-- Migration number: 0299
-- contract: docs/decisions/0427-free-and-hand-recorded-custom-orders.md
-- custom_orders.amount may be 0, swapped in place as 0265 did, since po_lines reference custom_orders; a `manual:`
-- payment or refund sits in the Razorpay ID columns already.
-- backfill: under 100 custom orders on either database, one write each.
ALTER TABLE custom_orders ADD COLUMN amount_next INTEGER NOT NULL DEFAULT 0 CHECK (amount_next >= 0);

UPDATE custom_orders SET amount_next = amount;

ALTER TABLE custom_orders DROP COLUMN amount;

ALTER TABLE custom_orders RENAME COLUMN amount_next TO amount;
