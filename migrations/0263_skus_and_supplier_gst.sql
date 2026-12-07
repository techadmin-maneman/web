-- What a consumable is bought and sent in, and the GST suppliers charge (docs/decisions/0372-skus-and-supplier-gst.md).
-- sku names one SKU ("bottle"; NULL, its unit), sku_size says how many units it holds, and sku_cost_paise what one
-- costs us (NULL, its units at unit_cost). A supplier's price and an order's line are per SKU, before GST; stock, use
-- and reorder levels stay in the unit.
ALTER TABLE consumables ADD COLUMN sku TEXT;
ALTER TABLE consumables ADD COLUMN sku_size INTEGER NOT NULL DEFAULT 1 CHECK (sku_size > 0);
ALTER TABLE consumables ADD COLUMN sku_cost_paise INTEGER CHECK (sku_cost_paise >= 0);

ALTER TABLE supplier_items ADD COLUMN gst_percent INTEGER NOT NULL DEFAULT 0 CHECK (gst_percent BETWEEN 0 AND 100);

-- Both as they were when the line was drafted.
ALTER TABLE po_lines ADD COLUMN sku_size INTEGER NOT NULL DEFAULT 1 CHECK (sku_size > 0);
ALTER TABLE po_lines ADD COLUMN gst_percent INTEGER NOT NULL DEFAULT 0 CHECK (gst_percent BETWEEN 0 AND 100);
