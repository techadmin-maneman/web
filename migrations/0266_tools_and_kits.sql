-- Tools, kit templates, and what is sent to a technician (docs/decisions/0378-tools-and-kits.md).

-- A tool is a stock code too, each piece of it a unit labelled T-0001, as a hair system's pieces are.
ALTER TABLE consumables ADD COLUMN tool INTEGER NOT NULL DEFAULT 0 CHECK (tool IN (0, 1));

-- A tool's own: what it cost (NULL, what its item costs) and India's date it was bought (NULL, the day it was labelled);
-- since when it is in repair; when its technician last said they have it, and since when that they do not.
ALTER TABLE stock_units ADD COLUMN cost_paise INTEGER CHECK (cost_paise >= 0);
ALTER TABLE stock_units ADD COLUMN bought_on TEXT;
ALTER TABLE stock_units ADD COLUMN repair_since TEXT;
ALTER TABLE stock_units ADD COLUMN checked_at TEXT;
ALTER TABLE stock_units ADD COLUMN missed_at TEXT;
-- Why a tool went for repair.
ALTER TABLE stock_unit_events ADD COLUMN note TEXT;
CREATE INDEX stock_units_by_item ON stock_units (consumable_code);
CREATE INDEX stock_units_missed ON stock_units (place) WHERE missed_at IS NOT NULL;

-- What fills a technician's kit in one go, such as one for each clipper.
CREATE TABLE kit_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX kit_templates_name ON kit_templates (name COLLATE NOCASE);

CREATE TABLE kit_template_lines (
  template_id TEXT NOT NULL REFERENCES kit_templates (id),
  consumable_code TEXT NOT NULL REFERENCES consumables (code),
  -- In SKUs.
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (template_id, consumable_code)
);
CREATE INDEX kit_template_lines_by_item ON kit_template_lines (consumable_code);

-- One sending to a technician: their kit, once, when they join, or items after. Each item in it is a stock transfer.
CREATE TABLE kit_deliveries (
  -- Made by the console, so a send tried again is sent once.
  id TEXT PRIMARY KEY,
  technician_id TEXT NOT NULL REFERENCES technicians (id),
  kind TEXT NOT NULL CHECK (kind IN ('kit', 'items')),
  -- The template a kit was filled from, and its name then: it can be renamed or deleted after.
  template_id TEXT,
  template_name TEXT,
  from_place TEXT NOT NULL REFERENCES stock_places (id),
  sent_by TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  -- The sending request's own token, which the rows written with it test for.
  token TEXT NOT NULL
);
CREATE INDEX kit_deliveries_by_technician ON kit_deliveries (technician_id, sent_at);

-- A technician whose kit was stocked before kits were issued has theirs.
-- backfill: one kit_deliveries row for each technician with stock moved into their kit, a few dozen at most.
INSERT INTO kit_deliveries (id, technician_id, kind, from_place, sent_by, sent_at, token)
SELECT lower(hex(randomblob(16))), t.id, 'kit', 'central', 'system', MIN(m.created_at), ''
FROM technicians t JOIN stock_movements m ON m.technician_id = t.id
WHERE m.quantity > 0 AND m.reason <> 'used' AND m.consumable_code NOT IN (SELECT code FROM hair_systems)
GROUP BY t.id;

ALTER TABLE stock_transfers ADD COLUMN delivery_id TEXT REFERENCES kit_deliveries (id);
-- What its technician marked not received: open until ops find it back in the warehouse, or lost.
ALTER TABLE stock_transfers ADD COLUMN shortfall TEXT CHECK (shortfall IN ('open', 'back', 'lost'));
CREATE INDEX stock_transfers_by_delivery ON stock_transfers (delivery_id) WHERE delivery_id IS NOT NULL;
CREATE INDEX stock_transfers_short ON stock_transfers (to_place) WHERE shortfall = 'open';

-- Why the technician asked, in their words too, and what came of it: NULL while open, and for one closed before.
ALTER TABLE kit_requests ADD COLUMN reason TEXT CHECK (reason IN ('used_extra', 'running_low', 'spilled_or_broken', 'other'));
ALTER TABLE kit_requests ADD COLUMN note TEXT;
ALTER TABLE kit_requests ADD COLUMN outcome TEXT CHECK (outcome IN ('sent', 'declined', 'cancelled'));
ALTER TABLE kit_requests ADD COLUMN declined_reason TEXT;
CREATE INDEX kit_requests_used_extra ON kit_requests (requested_at) WHERE reason = 'used_extra';
