-- Migration number: 0319
-- What a refund gave back (docs/decisions/0431-add-ons.md, docs/decisions/0434-task-exits.md).

-- 'add_on' an add-on taken off its visit, for Books to settle the rest of its payment; 'dispute' what a no-show's
-- charge had kept; 'other' anything else. The first two are each owed for themselves, so neither ever makes good
-- another refund that failed. Null for one made before this was kept, until the Books sync tells an add-on's by its sum.
ALTER TABLE refunds ADD COLUMN gave_back TEXT CHECK (gave_back IN ('add_on', 'dispute', 'other'));

UPDATE refunds SET gave_back = 'dispute'
 WHERE razorpay_refund_id IN (SELECT razorpay_refund_id FROM no_show_refunds
                               WHERE why = 'refunded on dispute' AND razorpay_refund_id IS NOT NULL);
