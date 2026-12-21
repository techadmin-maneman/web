-- Migration number: 0302
-- contract: docs/decisions/0430-add-ons.md
-- payment_links made again to hold a link per add-on added at a visit beside the visit's own: nothing points at it.
-- An add-on's link names its visit apart, so appointment_id stays unique for the deployed Worker's upserts to name.
-- backfill: each payment_links row once, with its six indexes: a few hundred rows at most.

CREATE TABLE payment_links_with_add_ons (
  id TEXT PRIMARY KEY,
  -- The visit whose own link this is; null on an add-on's link.
  appointment_id TEXT UNIQUE REFERENCES appointments (id),
  -- The add-on the technician added at the visit, which this link asks for alone; null for the visit's own link.
  add_on TEXT REFERENCES add_ons (code),
  -- The visit the add-on was added at; null on the visit's own link.
  add_on_appointment_id TEXT REFERENCES appointments (id),
  -- The visit's service, by its tier.
  tier TEXT NOT NULL,
  -- In paise: the price with GST, and its parts, as the price book gave them.
  amount INTEGER NOT NULL,
  amount_ex_gst INTEGER NOT NULL,
  gst_percent INTEGER NOT NULL,
  -- Razorpay's link and its address, once Razorpay has made it and sent it to the client; NULL until then.
  razorpay_link_id TEXT UNIQUE,
  short_url TEXT,
  sent_at TEXT,
  -- When Razorpay refused to make it, which ops are told of; NULL while it may still be asked for.
  refused_at TEXT,
  -- The payment that paid it, once Razorpay's webhook says so.
  razorpay_payment_id TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- The reference its payment will have, "MM-2026-0841"; null on a link written before references.
  reference TEXT,
  reference_year INTEGER,
  reference_number INTEGER,
  -- When the cron last asked Razorpay whether it was paid.
  payment_checked_at TEXT,
  -- When it stops taking a payment, ops' days after it was sent.
  closes_at TEXT,
  -- When it was closed unpaid, with its visit or its add-on; null on any other.
  cancelled_at TEXT,
  -- When Razorpay said it closed such a link to payment; null while it may still take one.
  razorpay_cancelled_at TEXT,
  CHECK ((add_on IS NULL) = (appointment_id IS NOT NULL) AND (add_on IS NULL) = (add_on_appointment_id IS NULL)),
  UNIQUE (add_on_appointment_id, add_on)
);

INSERT INTO payment_links_with_add_ons (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, razorpay_link_id,
  short_url, sent_at, refused_at, razorpay_payment_id, paid_at, created_at, updated_at, reference, reference_year,
  reference_number, payment_checked_at, closes_at, cancelled_at, razorpay_cancelled_at)
SELECT id, appointment_id, tier, amount, amount_ex_gst, gst_percent, razorpay_link_id, short_url, sent_at, refused_at,
  razorpay_payment_id, paid_at, created_at, updated_at, reference, reference_year, reference_number, payment_checked_at,
  closes_at, cancelled_at, razorpay_cancelled_at
FROM payment_links ORDER BY rowid;

DROP TABLE payment_links;

ALTER TABLE payment_links_with_add_ons RENAME TO payment_links;

-- The Tasks board reads the links still unpaid, however many have been paid.
CREATE INDEX payment_links_unpaid ON payment_links (created_at) WHERE paid_at IS NULL;

-- The cron asks Razorpay again for a link a close could not have made, and reads only those.
CREATE INDEX payment_links_unsent ON payment_links (created_at) WHERE sent_at IS NULL AND refused_at IS NULL;

-- The next number of a year is read across payments, links and holds.
CREATE UNIQUE INDEX payment_links_reference_number ON payment_links (reference_year, reference_number);

-- Razorpay's word that a link is paid names it by its reference.
CREATE UNIQUE INDEX payment_links_reference ON payment_links (reference);
