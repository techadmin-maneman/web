-- Migration number: 0325
-- What the system owes back of a payment with no other record of it (docs/decisions/0100-a-refund-is-made-once.md): an
-- add-on taken off, a cancelled fit's advance, a visit closed with its work not done. A cancel's is on visit_changes and
-- a no-show ruling's on no_show_refunds.

CREATE TABLE refunds_owed (
  -- What it is for, once ever, so it is never owed twice.
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('add_on', 'add_on_link', 'advance', 'not_fitted')),
  payment_id TEXT NOT NULL REFERENCES payments (id),
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  -- As ops are told of it, after its sum: "for head wash at visit …".
  what TEXT NOT NULL,
  -- In paise; 0 where nothing was left of the payment.
  amount INTEGER NOT NULL CHECK (amount >= 0),
  created_at TEXT NOT NULL,
  -- When it was sent, or left to Finance; NULL while it is still to be asked for.
  settled_at TEXT
);
CREATE INDEX refunds_owed_by_payment ON refunds_owed (payment_id);
CREATE INDEX refunds_owed_unsettled ON refunds_owed (created_at) WHERE settled_at IS NULL;

-- A cancel's refund still owed may have been asked for with its answer lost, and nothing says so: it counts as asked.
-- backfill: one read of visit_changes, a row for each cancel whose refund is not settled, a handful at most.
INSERT INTO refund_asks (drawer_key, payment_id, amount, receipt, asked_at, nth)
SELECT 'c-' || c.appointment_id, c.payment_id, c.refund_amount, 'c-' || c.appointment_id, c.created_at,
       COALESCE((SELECT MAX(k.nth) FROM refund_asks k WHERE k.payment_id = c.payment_id), 0) + 1
  FROM visit_changes c
 WHERE c.kind = 'cancelled' AND c.refund_amount > 0 AND c.payment_id IS NOT NULL
   AND c.razorpay_refund_id IS NULL AND c.refund_settled_at IS NULL;
