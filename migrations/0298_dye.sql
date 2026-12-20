-- Dye, added to a service visit, a first fit or a replacement (docs/decisions/0428-dye.md). Its price is in the price
-- book, as item 'dye' and, where a service's differs, 'dye_<kind>' under that service's tier; its minutes are below.

-- How long dye usually adds to a visit, as ops set it beside its price. No row while they have not: dye is offered
-- nowhere until it has minutes and a price.
CREATE TABLE dye_minutes (
  -- There is only ever the one row.
  id INTEGER PRIMARY KEY CHECK (id = 1),
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 5 AND 240),
  -- The Access identity that last set it, and when; the audit log holds each change.
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- How long dye adds to this service, where it differs from the usual; null to take that.
ALTER TABLE services ADD COLUMN dye_minutes INTEGER CHECK (dye_minutes BETWEEN 5 AND 240);

-- Dye booked with a slot, as part of the hold's minutes and amount, which stay the whole: null when none was.
ALTER TABLE slot_holds ADD COLUMN dye_minutes INTEGER CHECK (dye_minutes > 0);
-- In paise: dye's price with GST, and its parts.
ALTER TABLE slot_holds ADD COLUMN dye_amount INTEGER CHECK (dye_amount >= 0);
ALTER TABLE slot_holds ADD COLUMN dye_amount_ex_gst INTEGER;
ALTER TABLE slot_holds ADD COLUMN dye_gst_percent INTEGER;

-- Dye on a visit: booked with it, or added by the technician at it, which the client then agrees to in their app.
CREATE TABLE appointment_dyes (
  appointment_id TEXT PRIMARY KEY REFERENCES appointments (id),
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
  removed_at TEXT
);
