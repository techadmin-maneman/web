-- Leads, which Growth follow up until their first fit (docs/decisions/0413-leads-for-growth.md): who has each, every
-- contact logged with them, and when they are contacted next. Why one was lost stays beside their attribution
-- (docs/decisions/0320-lead-stages.md), with the day to try them again and whether they asked us not to.

CREATE TABLE lead_owners (
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  -- The member of Growth, by the e-mail the Staff list names them by; null until the cron gives them one.
  email TEXT,
  since TEXT NOT NULL,
  -- "system" when given as they left their details; else the member of staff who moved them.
  assigned_by TEXT NOT NULL
);

CREATE INDEX lead_owners_by_email ON lead_owners (email) WHERE email IS NOT NULL;
-- Those waiting for an owner, which the cron looks for each minute.
CREATE INDEX lead_owners_to_give ON lead_owners (since) WHERE email IS NULL;

CREATE TABLE lead_contacts (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people (id),
  way TEXT NOT NULL CHECK (way IN ('call', 'whatsapp', 'met')),
  outcome TEXT NOT NULL CHECK (outcome IN ('spoke', 'later', 'no_answer', 'wrong', 'not_interested')),
  -- In the member of staff's words; cleared when the client is erased.
  note TEXT,
  logged_by TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX lead_contacts_by_person ON lead_contacts (person_id, at);

CREATE TABLE lead_follow_ups (
  -- One a person: the next time they are contacted.
  person_id TEXT PRIMARY KEY REFERENCES people (id),
  at TEXT NOT NULL,
  -- Set with a contact; or the day a lead lost is tried again.
  why TEXT NOT NULL CHECK (why IN ('contact', 'try_again')),
  set_by TEXT NOT NULL,
  set_at TEXT NOT NULL,
  -- Of one tried again: why they were lost, by its code, and their own words.
  lost_reason TEXT,
  lost_objection TEXT
);

CREATE INDEX lead_follow_ups_due ON lead_follow_ups (at);

-- India's day a lead lost is tried again; null to let them go.
ALTER TABLE person_attribution ADD COLUMN lost_try_on TEXT;
-- 1 where they asked us not to contact them again, as they were lost. It stands, whatever becomes of the loss, until they
-- agree to it again, which makes them contactable.
ALTER TABLE person_attribution ADD COLUMN lost_no_contact INTEGER NOT NULL DEFAULT 0 CHECK (lost_no_contact IN (0, 1));
CREATE INDEX person_attribution_to_try ON person_attribution (lost_try_on) WHERE lost_try_on IS NOT NULL;

-- The city staff set: one of ours, by its name, or "elsewhere" for one that is not. The address we visit wins over it.
ALTER TABLE people ADD COLUMN said_city TEXT;

-- Whoever leaves their details, calls or writes is given an owner, once; and a lead lost who does so is lost no more.
CREATE TRIGGER leads_get_an_owner AFTER INSERT ON leads
BEGIN
  INSERT INTO lead_owners (person_id, email, since, assigned_by) VALUES (NEW.person_id, NULL, NEW.created_at, 'system')
    ON CONFLICT (person_id) DO NOTHING;
  UPDATE person_attribution
     SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL, updated_at = NEW.created_at
   WHERE person_id = NEW.person_id AND lost_reason IS NOT NULL AND lost_at < NEW.created_at;
END;

-- And so is one who books.
CREATE TRIGGER lost_leads_who_book AFTER INSERT ON appointments
WHEN NEW.person_id IS NOT NULL AND NEW.deleted_at IS NULL AND NEW.status NOT IN ('cancelled', 'terminated')
BEGIN
  UPDATE person_attribution
     SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         updated_at = COALESCE(NEW.first_seen_at, NEW.synced_at)
   WHERE person_id = NEW.person_id AND lost_reason IS NOT NULL AND lost_at < COALESCE(NEW.first_seen_at, NEW.synced_at);
END;

-- backfill: person_attribution, the few staff marked lost who came back before the triggers above were there to see it: who
-- left their details, booked, or wrote to us with no STOP since.
UPDATE person_attribution
   SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE lost_reason IS NOT NULL
   AND (EXISTS (SELECT 1 FROM leads l WHERE l.person_id = person_attribution.person_id
          AND l.created_at > person_attribution.lost_at)
     OR EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = person_attribution.person_id AND a.deleted_at IS NULL
          AND a.status NOT IN ('cancelled', 'terminated')
          AND COALESCE(a.first_seen_at, a.synced_at) > person_attribution.lost_at)
     OR (EXISTS (SELECT 1 FROM conversations c WHERE c.person_id = person_attribution.person_id
            AND c.last_inbound_at > person_attribution.lost_at)
       AND NOT EXISTS (SELECT 1 FROM consents s WHERE s.person_id = person_attribution.person_id
            AND s.source = 'whatsapp_stop' AND s.created_at > person_attribution.lost_at)));

-- backfill: one row in lead_owners for each person with a lead and no fit yet, a few hundred.
-- Those we have already. One fitted since is a client, and waits for no owner; a service of a patch we did not supply fits
-- nobody (docs/decisions/0406-service-your-own-patch.md).
INSERT INTO lead_owners (person_id, email, since, assigned_by)
SELECT l.person_id, NULL, MIN(l.created_at), 'system'
  FROM leads l JOIN people p ON p.id = l.person_id
 WHERE p.erased_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM appointments a
     WHERE a.person_id = l.person_id AND a.deleted_at IS NULL AND a.status = 'completed'
       AND a.type IN ('first_fit', 'service', 'replacement') AND NOT (a.type = 'service' AND a.tier IS 'own_patch'))
 GROUP BY l.person_id;
