-- Migration number: 0304
-- contract: docs/decisions/0165-suppliers.md
-- A supplier item's price and lead time may wait to be filled in: each column is swapped in place for a nullable one.
-- A purchase order names the place it is delivered to, and each hub and stockroom its delivery address.
-- backfill: each supplier_items row twice and each purchase_orders row once, with their indexes: a few thousand at most.

ALTER TABLE supplier_items ADD COLUMN unit_price_next INTEGER CHECK (unit_price_next >= 0);

UPDATE supplier_items SET unit_price_next = unit_price;

ALTER TABLE supplier_items DROP COLUMN unit_price;

-- One unit's price in the supplier's currency, in its smallest unit: paise for rupees, cents for dollars. Null until
-- ops fill it in, and a purchase order refuses the item until they do.
ALTER TABLE supplier_items RENAME COLUMN unit_price_next TO unit_price;

ALTER TABLE supplier_items ADD COLUMN lead_time_days_next INTEGER CHECK (lead_time_days_next >= 0);

UPDATE supplier_items SET lead_time_days_next = lead_time_days;

ALTER TABLE supplier_items DROP COLUMN lead_time_days;

-- Days from ordering to delivery the supplier quotes. Null until ops fill it in.
ALTER TABLE supplier_items RENAME COLUMN lead_time_days_next TO lead_time_days;

-- The warehouse, hub or stockroom the order is delivered to and received at. Every order drafted before this was
-- delivered to the warehouse.
ALTER TABLE purchase_orders ADD COLUMN delivery_place_id TEXT REFERENCES stock_places (id);

UPDATE purchase_orders SET delivery_place_id = 'central' WHERE delivery_place_id IS NULL;

-- The orders a place still awaits, read before it is closed or loses its address.
CREATE INDEX purchase_orders_by_delivery_place ON purchase_orders (delivery_place_id, state);

-- A hub's or stockroom's address for deliveries, as the lines printed on a purchase order. The warehouse's is the
-- letterhead's own.
ALTER TABLE stock_places ADD COLUMN delivery_address TEXT;
