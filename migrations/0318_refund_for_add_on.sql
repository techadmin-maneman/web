-- Migration number: 0318
-- What a refund gave back, for Books to settle the rest of its payment (docs/decisions/0431-add-ons.md).

-- 1 where the refund gave back an add-on taken off its visit, 0 where it gave back anything else; null for one made
-- before this was kept, until the Books sync tells it by its sum.
ALTER TABLE refunds ADD COLUMN for_add_on INTEGER CHECK (for_add_on IN (0, 1));
