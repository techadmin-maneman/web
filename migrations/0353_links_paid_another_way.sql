-- Migration number: 0353
-- contract: docs/decisions/0209-paid-at-the-visit-by-upi.md
-- What closing the links of a visit paid by UPI reads (src/domain/money/paid-another-way.ts). No row changes.

-- The cron asks Razorpay to close these, the least lately asked about first, and reads only those not yet closed.
CREATE INDEX payment_links_unsettled ON payment_links (payment_checked_at)
  WHERE add_on IS NULL AND paid_at IS NOT NULL AND razorpay_payment_id IS NULL AND razorpay_cancelled_at IS NULL;

-- Whether ops were ever told of a thing, its alert resolved since or not.
CREATE INDEX alerts_by_key ON alerts (key);
