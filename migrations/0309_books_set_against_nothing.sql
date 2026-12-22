-- Migration number: 0309
-- What the Ledger says of a payment Books could not finish (docs/decisions/0428-where-books-stands-and-why.md): a
-- refund Books refused, in its words, and a payment left with nothing to be set against.
-- backfill: under 100 payments on either database, one write each. A refused refund is asked again within the hour.

-- What Books said when it last refused to record the refund; null once it goes through.
ALTER TABLE refunds ADD COLUMN books_refused TEXT;

-- When the sync found no invoice to set the payment against and left it to ops; null for one set against its invoice.
ALTER TABLE payments ADD COLUMN books_unapplied_at TEXT;

-- One set against its invoice in part has the same alert, whose words name what is left: "Refund Rs. 500 of payment".
UPDATE payments SET books_unapplied_at = books_applied_at
WHERE books_applied_at IS NOT NULL AND EXISTS (SELECT 1 FROM alerts a
  WHERE a.key = 'books_unapplied:' || payments.id AND instr(a.message, 'Refund payment ' || payments.id || ',') = 1);
