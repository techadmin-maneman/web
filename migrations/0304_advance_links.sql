-- Migration number: 0304
-- contract: docs/decisions/0432-an-advance-on-the-fit.md
-- An advance link, a share of the fit price sent before the fit; payments.kind and pay_links.subject_kind gain
-- 'advance', swapped in place as 0265 did, their indexes made again; the triggers of 0294 leave its message out.
-- backfill: under 2,000 payments and pay links on either database, one write each.
CREATE TABLE advance_links (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  -- The visit a technician sent it from at its close; null when ops sent it from the console.
  appointment_id TEXT REFERENCES appointments (id),
  -- The recommended hair system's tier and its fit price with GST when sent, and the share of it the link asks for.
  tier TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  share_percent INTEGER NOT NULL CHECK (share_percent BETWEEN 1 AND 100),
  -- In paise: the advance with GST, and its parts, at the fit's rate.
  amount INTEGER NOT NULL CHECK (amount > 0),
  amount_ex_gst INTEGER NOT NULL,
  gst_percent INTEGER NOT NULL,
  -- Razorpay's link and its address, once Razorpay has made it and sent it to the client; NULL until then.
  razorpay_link_id TEXT UNIQUE,
  short_url TEXT,
  sent_at TEXT,
  closes_at TEXT NOT NULL,
  -- When Razorpay refused to make it; NULL while it may still be asked for.
  refused_at TEXT,
  -- When a send began asking Razorpay for it; a second send leaves it to that ask until it is answered or a minute on.
  asked_at TEXT,
  -- The payment that paid it, once Razorpay's webhook says so.
  razorpay_payment_id TEXT,
  paid_at TEXT,
  -- The fit whose price it was taken off, once that fit is booked; its cancel refunds the advance in full.
  fit_id TEXT REFERENCES appointments (id),
  sent_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- A client's Payments tab and the technician's close read a person's advances, newest first.
CREATE INDEX advance_links_by_person ON advance_links (person_id, created_at);

DROP INDEX payments_refunded_visits;

ALTER TABLE payments ADD COLUMN kind_next TEXT NOT NULL DEFAULT 'visit'
  CHECK (kind_next IN ('visit', 'late_fee', 'advance'));

UPDATE payments SET kind_next = kind;

ALTER TABLE payments DROP COLUMN kind;

ALTER TABLE payments RENAME COLUMN kind_next TO kind;

CREATE INDEX payments_refunded_visits ON payments (appointment_id) WHERE status = 'refunded' AND kind = 'visit';

-- The advance link an advance paid, so its refund and the fit's balance find it.
ALTER TABLE payments ADD COLUMN advance_link_id TEXT REFERENCES advance_links (id);

-- A fit's balance and its cancel find its advance's payment by the link, and the advance by the fit.
CREATE INDEX payments_by_advance_link ON payments (advance_link_id) WHERE advance_link_id IS NOT NULL;

CREATE INDEX advance_links_by_fit ON advance_links (fit_id) WHERE fit_id IS NOT NULL;

-- The kept advance a first fit's hold is priced net of, so booking it takes that advance off the fit.
ALTER TABLE slot_holds ADD COLUMN advance_link_id TEXT REFERENCES advance_links (id);

DROP INDEX pay_links_by_subject;

ALTER TABLE pay_links ADD COLUMN subject_kind_next TEXT NOT NULL DEFAULT 'hold'
  CHECK (subject_kind_next IN ('hold', 'custom_order', 'payment_link', 'advance'));

UPDATE pay_links SET subject_kind_next = subject_kind;

ALTER TABLE pay_links DROP COLUMN subject_kind;

ALTER TABLE pay_links RENAME COLUMN subject_kind_next TO subject_kind;

CREATE INDEX pay_links_by_subject ON pay_links (subject_kind, subject_id, made_at);

DROP TRIGGER client_app_alerts_beside_messages;
DROP TRIGGER client_app_alerts_beside_messages_ready;

CREATE TRIGGER client_app_alerts_beside_messages AFTER INSERT ON outbound_messages
WHEN NEW.state NOT IN ('skipped', 'waiting') AND NEW.kind NOT IN (
  'waitlist_confirmation', 'consultation_exists', 'book_in_app', 'address_on_account', 'address_not_served',
  'messages_stopped', 'payment_link', 'consultation_soon', 'fit_nudge', 'fit_last_nudge', 'review_request',
  'referral_nudge', 'cohort_message', 'own_patch_welcome', 'own_patch_nudge', 'advance_link'
)
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, NEW.kind, NEW.subject_kind, NEW.subject_id, 'message:' || NEW.id,
          NEW.created_at);
END;

CREATE TRIGGER client_app_alerts_beside_messages_ready AFTER UPDATE OF state ON outbound_messages
WHEN OLD.state = 'waiting' AND NEW.state = 'queued' AND NEW.kind NOT IN (
  'waitlist_confirmation', 'consultation_exists', 'book_in_app', 'address_on_account', 'address_not_served',
  'messages_stopped', 'payment_link', 'consultation_soon', 'fit_nudge', 'fit_last_nudge', 'review_request',
  'referral_nudge', 'cohort_message', 'own_patch_welcome', 'own_patch_nudge', 'advance_link'
)
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, NEW.kind, NEW.subject_kind, NEW.subject_id, 'message:' || NEW.id,
          NEW.queued_at);
END;
