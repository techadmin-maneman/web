-- Migration number: 0281
-- A client who wears somebody else's hair patch books a service of their own (docs/decisions/0406-service-your-own-patch.md):
-- Rs. 1,200 with GST, an hour, and one line they accept once in their app before the first. Only new rows, a new table
-- and triggers that write only the client's alerts: the Worker already deployed lists the service for ops, for no client.

-- backfill: one service and its price, from India's today.
INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
SELECT 'service', 'own_patch', 'Service, your own patch', 60, COALESCE(MAX(sort), -1) + 1,
       'migrations/0281_own_patch_service.sql', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM services WHERE kind = 'service';

INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from, amount_paise)
SELECT 'service', 'own_patch', CAST(ROUND(120000 * 100.0 / (100 + gst_percent)) AS INTEGER), gst_percent,
       date('now', '+330 minutes'), 120000
  FROM price_book
 WHERE item = 'service' AND tier = 'standard' AND valid_from <= date('now', '+330 minutes')
 ORDER BY valid_from DESC LIMIT 1;

-- backfill: what it uses and costs start as the standard service's, a few rows.
INSERT INTO consumable_usage (visit_type, tier, consumable_code, quantity, set_by, set_at)
SELECT visit_type, 'own_patch', consumable_code, quantity, 'migrations/0281_own_patch_service.sql',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM consumable_usage WHERE visit_type = 'service' AND tier = 'standard';

CREATE TABLE own_patch_acceptances (
  -- Once a client, for every service of a patch we did not supply.
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  -- Which wording they accepted (OWN_PATCH_TERMS, src/policy/own-patch.ts); null until they do.
  terms_version TEXT,
  accepted_at TEXT,
  -- When a technician last asked for it at the visit, how many times, for which visit, and their phone's event, so one
  -- sent again is answered as it stands. Null while nobody had to ask.
  asked_at TEXT,
  asks INTEGER NOT NULL DEFAULT 0,
  asked_for TEXT REFERENCES appointments (id),
  ask_event_id TEXT,
  CHECK ((accepted_at IS NULL) = (terms_version IS NULL))
);

-- A technician at the door asks the client to accept: an alert in their app each time.
CREATE TRIGGER client_app_alerts_own_patch_asked AFTER INSERT ON own_patch_acceptances
WHEN NEW.asks > 0 AND NEW.accepted_at IS NULL
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'own_patch_asked', 'appointment', NEW.asked_for,
          'own_patch_asked:' || NEW.asked_for || ':' || NEW.asks, NEW.asked_at);
END;

CREATE TRIGGER client_app_alerts_own_patch_asked_again AFTER UPDATE OF asks ON own_patch_acceptances
WHEN NEW.asks > OLD.asks AND NEW.accepted_at IS NULL
BEGIN
  INSERT OR IGNORE INTO client_app_alerts (id, person_id, kind, subject_kind, subject_id, once_key, written_at)
  VALUES (lower(hex(randomblob(16))), NEW.person_id, 'own_patch_asked', 'appointment', NEW.asked_for,
          'own_patch_asked:' || NEW.asked_for || ':' || NEW.asks, NEW.asked_at);
END;
