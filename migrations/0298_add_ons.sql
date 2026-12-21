-- Add-ons, such as dye, added to a service visit, a first fit or a replacement (docs/decisions/0428-add-ons.md). An
-- add-on's price is in the price book, as item 'add_on:<code>' under the standard tier and, where a service's differs,
-- 'add_on:<code>:<kind>' under that service's tier; its minutes are below.

CREATE TABLE add_ons (
  -- Made from the name when the add-on is added and never changed, so a visit booked with it keeps meaning it.
  code TEXT PRIMARY KEY CHECK (code GLOB '[a-z]*' AND code NOT GLOB '*[^a-z0-9_]*'),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  -- How long it usually adds to a visit; null until ops set it. It is offered nowhere until it has minutes and a price.
  minutes INTEGER CHECK (minutes BETWEEN 5 AND 240),
  -- The consumable one of which each takes from the technician's kit; null for none.
  consumable TEXT REFERENCES consumables (code),
  -- 0 once switched off: offered no more, never deleted, and visits booked with it keep it.
  offered INTEGER NOT NULL DEFAULT 1 CHECK (offered IN (0, 1)),
  created_at TEXT NOT NULL,
  -- The Access identity that last changed it, and when; the audit log holds each change.
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- The kinds of visit an add-on goes with: a row each.
CREATE TABLE add_on_visits (
  add_on TEXT NOT NULL REFERENCES add_ons (code),
  kind TEXT NOT NULL CHECK (kind IN ('first_fit', 'service', 'replacement')),
  PRIMARY KEY (add_on, kind)
);

-- How long an add-on adds to one service, where it differs from the add-on's usual minutes.
CREATE TABLE add_on_minutes (
  add_on TEXT NOT NULL REFERENCES add_ons (code),
  kind TEXT NOT NULL,
  tier TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 5 AND 240),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (add_on, kind, tier),
  FOREIGN KEY (kind, tier) REFERENCES services (kind, tier)
);

-- Add-ons booked with a slot, each part of the hold's minutes and amount, which stay the whole.
CREATE TABLE slot_hold_add_ons (
  hold_id TEXT NOT NULL REFERENCES slot_holds (id),
  add_on TEXT NOT NULL REFERENCES add_ons (code),
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  -- In paise: its price with GST, and its parts.
  amount INTEGER NOT NULL CHECK (amount >= 0),
  amount_ex_gst INTEGER NOT NULL,
  gst_percent INTEGER NOT NULL,
  PRIMARY KEY (hold_id, add_on)
);

-- An add-on on a visit: booked with it, or added by the technician at it, which the client then agrees to in their app.
CREATE TABLE appointment_add_ons (
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  add_on TEXT NOT NULL REFERENCES add_ons (code),
  added_at TEXT NOT NULL,
  -- 'booking' when it came with the slot, 'visit' when the technician added it there.
  added_from TEXT NOT NULL CHECK (added_from IN ('booking', 'visit')),
  -- How long it adds, from then.
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  -- In paise: the price with GST, and its parts, as they stood then; 0 on a visit a credit or free visit covers.
  amount INTEGER NOT NULL CHECK (amount >= 0),
  amount_ex_gst INTEGER NOT NULL,
  gst_percent INTEGER NOT NULL,
  -- When the client agreed to it; at booking, when the slot was booked. Null until they have.
  agreed_at TEXT,
  -- When the technician took it off; null while it stands.
  removed_at TEXT,
  -- 1 where the technician added it on the day told it may run into their next visit: ops are told on Tasks.
  late INTEGER NOT NULL DEFAULT 0 CHECK (late IN (0, 1)),
  PRIMARY KEY (appointment_id, add_on)
);
-- Tasks' "May be late for the next visit" reads only the standing add-ons added late.
CREATE INDEX appointment_add_ons_late ON appointment_add_ons (appointment_id) WHERE late = 1 AND removed_at IS NULL;

-- Dye, the first add-on: no minutes and no price, so it stays hidden until ops set both. Dated at the year's start, so it
-- comes before any add-on ops add, whatever day a test's clock says.
INSERT INTO add_ons (code, name, created_at, updated_by, updated_at)
VALUES ('dye', 'Dye', '2026-01-01T00:00:00.000Z', 'migration', '2026-01-01T00:00:00.000Z');
INSERT INTO add_on_visits (add_on, kind) VALUES ('dye', 'first_fit'), ('dye', 'service'), ('dye', 'replacement');
