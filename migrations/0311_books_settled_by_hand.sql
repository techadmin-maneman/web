-- Migration number: 0311
-- A payment ops finished in Books by hand (docs/decisions/0428-where-books-stands-and-why.md): one refunded in part with
-- nothing kept, or one the sync cannot record, with no client of ours or an erased one.
-- backfill: under 100 payments on either database, one write each at most.

-- When ops marked the payment's task done; null while it waits on them, and again once more of it is refunded.
ALTER TABLE payments ADD COLUMN books_settled_at TEXT;

-- Settled before this was kept: its task to settle by hand marked done, and none open.
UPDATE payments SET books_settled_at = (SELECT MAX(a.resolved_at) FROM alerts a
  WHERE a.key = 'books_unapplied:' || payments.id AND instr(a.message, 'Settle payment ' || payments.id || ' ') = 1)
WHERE status = 'partially_refunded' AND NOT EXISTS (SELECT 1 FROM alerts a
  WHERE a.key = 'books_unapplied:' || payments.id AND a.resolved_at IS NULL);
