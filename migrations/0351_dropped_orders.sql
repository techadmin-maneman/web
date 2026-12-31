-- Migration number: 0351
-- The Checkout orders a discount code let go as it changed a hold's price (docs/decisions/0100-a-refund-is-made-once.md).
-- Checkout may still be open on one in another window: a payment it takes there books nothing, and is given back.

CREATE TABLE dropped_orders (
  -- Razorpay's own ID for it, which no client can write.
  order_id TEXT PRIMARY KEY,
  hold_id TEXT NOT NULL REFERENCES slot_holds (id),
  dropped_at TEXT NOT NULL,
  -- The payment made on it since, and when it was owed back; NULL while there is none.
  payment_id TEXT REFERENCES payments (id),
  owed_at TEXT,
  -- When it was sent, or left to Finance; NULL while it is still to be asked for.
  settled_at TEXT
);
CREATE INDEX dropped_orders_by_hold ON dropped_orders (hold_id);
CREATE INDEX dropped_orders_by_payment ON dropped_orders (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX dropped_orders_owed ON dropped_orders (owed_at) WHERE owed_at IS NOT NULL AND settled_at IS NULL;
