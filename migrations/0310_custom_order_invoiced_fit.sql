-- Migration number: 0310
-- The fit whose Books invoice carries a custom order as its own line (docs/decisions/0428-where-books-stands-and-why.md),
-- which the order's payment is then set against. Null until that invoice is sent.
ALTER TABLE custom_orders ADD COLUMN invoiced_fit_id TEXT REFERENCES appointments (id);
