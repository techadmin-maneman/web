-- A demo its technician changed, at the visit, into a service of the hair patch the client came with
-- (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): the price as it stood then, which the client agrees
-- to in their app, and which their payment link asks for.
CREATE TABLE changed_demos (
  appointment_id TEXT PRIMARY KEY REFERENCES appointments (id),
  changed_at TEXT NOT NULL,
  -- How long the service takes, from then.
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  -- In paise: the price with GST, and its parts.
  amount INTEGER NOT NULL CHECK (amount > 0),
  amount_ex_gst INTEGER NOT NULL,
  gst_percent INTEGER NOT NULL,
  -- When the client agreed, to our care line and this price; null until they have.
  agreed_at TEXT
);

-- When a link was closed unpaid with its visit, as one that couldn't be serviced; null on any other.
ALTER TABLE payment_links ADD COLUMN cancelled_at TEXT;

-- When Razorpay said it closed such a link to payment; null while it may still take one.
ALTER TABLE payment_links ADD COLUMN razorpay_cancelled_at TEXT;

-- One who accepted the line before is told too, where their demo was changed and its price waits for them.
DROP TRIGGER client_app_alerts_own_patch_asked_again;
CREATE TRIGGER client_app_alerts_own_patch_asked_again AFTER UPDATE OF asks ON own_patch_acceptances
WHEN NEW.asks > OLD.asks AND (NEW.accepted_at IS NULL
  OR EXISTS (SELECT 1 FROM changed_demos WHERE appointment_id = NEW.asked_for AND agreed_at IS NULL))
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'own_patch_asked', 'appointment', NEW.asked_for,
          'own_patch_asked:' || NEW.asked_for || ':' || NEW.asks, NEW.asked_at);
END;
