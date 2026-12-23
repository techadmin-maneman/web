-- Migration number: 0320
-- Each refund of a payment the console asked for, kept before Razorpay is asked (docs/decisions/0100-a-refund-is-made-once.md),
-- so two sent from two drawers at the same moment are never both made.

CREATE TABLE refund_asks (
  -- The key the drawer made once, when it opened: the same drawer pressed again is the same ask.
  drawer_key TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments (id),
  -- In paise.
  amount INTEGER NOT NULL CHECK (amount > 0),
  asked_at TEXT NOT NULL,
  -- When Razorpay answered, or gave none; NULL while it is being asked, or where the asking was cut off.
  ended_at TEXT
);
CREATE INDEX refund_asks_by_payment ON refund_asks (payment_id);
