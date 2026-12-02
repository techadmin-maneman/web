-- Migration number: 0250
-- The client's approval of the hair system the technician chose at a one visit, and its payment, before the fit starts:
-- one row a visit. A new table, and triggers that write only the client's app alerts and this table; the code before
-- this one reads neither, so either serves on it.
-- contract: docs/decisions/0358-the-fit-is-paid-before-it-starts.md

CREATE TABLE fit_approvals (
  appointment_id TEXT PRIMARY KEY REFERENCES appointments (id),
  -- The first fit's service the technician chose, by its tier.
  tier TEXT NOT NULL,
  -- asked: waiting for the client; not_this_one: the client asked for another; paid: paid in the app; free: a code left
  -- nothing to pay; withdrawn: the client decided against the fit, or it was not fitted that day, before paying.
  state TEXT NOT NULL CHECK (state IN ('asked', 'not_this_one', 'paid', 'free', 'withdrawn')),
  -- Each ask a new one: the first, and one for each hair system chosen again.
  asks INTEGER NOT NULL,
  -- The technician's phone event that asked last, so the same event sent again lands once.
  ask_event_id TEXT,
  technician_id TEXT,
  asked_at TEXT NOT NULL,
  answered_at TEXT,
  -- Checkout's order for the price as it stood when the client tapped pay, and that price in paise; both NULL until then,
  -- and again once the price changes, so the next pay makes an order for the new one.
  razorpay_order_id TEXT UNIQUE,
  order_amount INTEGER,
  order_amount_ex_gst INTEGER,
  order_gst_percent INTEGER,
  -- The discount code's use the order was priced under; NULL for none. A payment pays the approval only while the visit
  -- still has that code, and no other.
  order_use_id TEXT,
  razorpay_payment_id TEXT,
  paid_at TEXT,
  -- When ops were told the client had not paid a quarter of an hour after the ask; NULL until then.
  unpaid_alerted_at TEXT,
  -- When the cron last asked Razorpay of the order, where its webhook may not have come; NULL until then.
  caught_up_at TEXT,
  updated_at TEXT NOT NULL
);

-- The quarter-hourly look for asks still unpaid.
CREATE INDEX fit_approvals_open ON fit_approvals (state, asked_at);

-- backfill: none. Each trigger writes one alert for the one row it is fired by.

-- The technician asks the client to approve the hair system they chose.
CREATE TRIGGER client_app_alerts_fit_approval_asked AFTER INSERT ON fit_approvals
WHEN NEW.state = 'asked'
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  SELECT lower(hex(randomblob(16))), a.person_id, 'fit_approval_asked', 'appointment', NEW.appointment_id,
         'fit_approval_asked:' || NEW.appointment_id || ':' || NEW.asks, NEW.asked_at
    FROM appointments a WHERE a.id = NEW.appointment_id;
END;

-- And again, for each hair system chosen again.
CREATE TRIGGER client_app_alerts_fit_approval_asked_again AFTER UPDATE OF asks ON fit_approvals
WHEN NEW.state = 'asked' AND NEW.asks > OLD.asks
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  SELECT lower(hex(randomblob(16))), a.person_id, 'fit_approval_asked', 'appointment', NEW.appointment_id,
         'fit_approval_asked:' || NEW.appointment_id || ':' || NEW.asks, NEW.asked_at
    FROM appointments a WHERE a.id = NEW.appointment_id;
END;

-- A discount code put on the visit, or taken off, by anyone, on the visit or on the hold that booked it: the order made
-- for the price before it is let go, so the next pay makes one for the price as it now stands.
CREATE TRIGGER fit_approvals_code_entered AFTER INSERT ON discount_code_uses
WHEN NEW.appointment_id IS NOT NULL OR NEW.hold_id IS NOT NULL
BEGIN
  UPDATE fit_approvals SET razorpay_order_id = NULL, order_amount = NULL, order_amount_ex_gst = NULL,
    order_gst_percent = NULL, order_use_id = NULL, updated_at = NEW.created_at
  WHERE state = 'asked' AND appointment_id =
    COALESCE(NEW.appointment_id, (SELECT h.appointment_id FROM slot_holds h WHERE h.id = NEW.hold_id));
END;

CREATE TRIGGER fit_approvals_code_removed AFTER UPDATE OF removed_at ON discount_code_uses
WHEN (NEW.appointment_id IS NOT NULL OR NEW.hold_id IS NOT NULL) AND NEW.removed_at IS NOT NULL
  AND OLD.removed_at IS NULL
BEGIN
  UPDATE fit_approvals SET razorpay_order_id = NULL, order_amount = NULL, order_amount_ex_gst = NULL,
    order_gst_percent = NULL, order_use_id = NULL, updated_at = NEW.removed_at
  WHERE state = 'asked' AND appointment_id =
    COALESCE(NEW.appointment_id, (SELECT h.appointment_id FROM slot_holds h WHERE h.id = NEW.hold_id));
END;
