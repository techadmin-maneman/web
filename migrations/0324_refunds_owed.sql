-- Migration number: 0324
-- What the system owes back of a payment with no other record of it (docs/decisions/0100-a-refund-is-made-once.md): an
-- add-on taken off, a cancelled fit's advance, a visit closed with its work not done. A cancel's is on visit_changes and
-- a no-show ruling's on no_show_refunds.

CREATE TABLE refunds_owed (
  -- What it is for, once ever, so it is never owed twice.
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('add_on', 'add_on_link', 'advance', 'not_fitted')),
  payment_id TEXT NOT NULL REFERENCES payments (id),
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  -- As ops are told of it: "head wash at visit …".
  what TEXT NOT NULL,
  -- In paise; 0 where nothing was left of the payment.
  amount INTEGER NOT NULL CHECK (amount >= 0),
  created_at TEXT NOT NULL,
  -- When it was sent, or left to Finance; NULL while it is still to be asked for.
  settled_at TEXT
);
CREATE INDEX refunds_owed_by_payment ON refunds_owed (payment_id);
CREATE INDEX refunds_owed_unsettled ON refunds_owed (created_at) WHERE settled_at IS NULL;
