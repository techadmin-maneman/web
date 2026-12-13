-- Migration number: 0275
-- When a payout's fee was read from Razorpay's report of the payments in it (docs/decisions/0402-the-fee-read-from-the-
-- payouts-payments.md). Razorpay's own record of a payout says its fee was nothing. The Worker already deployed writes
-- none, so each payout it keeps is read again, as are those kept before.
-- backfill: none here: the hourly catch-up reads each payout still waiting, a handful in either environment.

ALTER TABLE razorpay_settlements ADD COLUMN fee_read_at TEXT;

-- How many times the report did not give it, so one that never does is left to Finance.
ALTER TABLE razorpay_settlements ADD COLUMN fee_tries INTEGER NOT NULL DEFAULT 0;

-- The payouts whose fee is still to be read, in the order the hourly catch-up asks for them, so it reads only its few.
CREATE INDEX razorpay_settlements_fee_unread ON razorpay_settlements (fee_tries, settled_at DESC)
  WHERE fee_read_at IS NULL;
