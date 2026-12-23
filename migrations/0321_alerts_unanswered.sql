-- Migration number: 0321
-- Whether an alert is about a refund Razorpay gave no answer to, which it may have made, so the console heads it as one
-- to check and not as one that failed (docs/decisions/0100-a-refund-is-made-once.md).

-- 1 while the last sighting of it had no answer.
ALTER TABLE alerts ADD COLUMN unanswered INTEGER NOT NULL DEFAULT 0 CHECK (unanswered IN (0, 1));
