-- Migration number: 0322
-- Each refund of a payment the console asked for, kept before Razorpay is asked (docs/decisions/0100-a-refund-is-made-once.md),
-- so two sent from two drawers at the same moment are never both made.

CREATE TABLE refund_asks (
  -- The key the drawer made once, when it opened: the same drawer pressed again is the same ask.
  drawer_key TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments (id),
  -- In paise.
  amount INTEGER NOT NULL CHECK (amount > 0),
  -- What Razorpay knows the refund by: it makes one refund for each.
  receipt TEXT NOT NULL,
  asked_at TEXT NOT NULL,
  -- When Razorpay answered; NULL while it is being asked, or where it gave no answer or the asking was cut off.
  ended_at TEXT,
  -- What Razorpay said; NULL until it does, as it may have made one it never answered.
  answer TEXT CHECK (answer IN ('made', 'refused')),
  -- Which ask of the payment this is, counting from 1: a drawer pressed again asks anew.
  nth INTEGER NOT NULL CHECK (nth > 0)
);
CREATE INDEX refund_asks_by_payment ON refund_asks (payment_id);
