-- Migration number: 0317
-- What a payment's failed refunds left to send, closed by Finance for less (docs/decisions/0434-task-exits.md).

-- What the refund was when Finance closed it: 'failed', of which nothing more is owed; or 'sent', which paid towards
-- what was closed, so is owed again only should it fail since. Null for one no closing has met.
ALTER TABLE refunds ADD COLUMN left_closed TEXT CHECK (left_closed IN ('failed', 'sent'));
