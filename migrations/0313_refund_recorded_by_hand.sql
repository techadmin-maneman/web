-- Migration number: 0313
-- A refund of a payment recorded in Books by hand, which the sync has no payment there to take it from
-- (docs/decisions/0428-where-books-stands-and-why.md): Finance record it by hand too.
-- backfill: under 100 refunds on either database, one write each at most.

-- When Finance were told of it with its payment, or marked its own task done; null while neither.
ALTER TABLE refunds ADD COLUMN books_settled_at TEXT;

-- Told of with its payment before this was kept: processed by the time the payment's task was raised.
UPDATE refunds SET books_settled_at = (SELECT MAX(a.first_seen_at) FROM alerts a
  WHERE a.key = 'books_no_client:' || refunds.payment_id)
WHERE status = 'processed' AND books_refund_id IS NULL AND EXISTS (SELECT 1 FROM alerts a
  WHERE a.key = 'books_no_client:' || refunds.payment_id AND a.first_seen_at >= COALESCE(refunds.processed_at, refunds.created_at));
