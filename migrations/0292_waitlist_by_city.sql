-- Migration number: 0292
-- The waitlist takes a city with no pincode, and a joiner's entry keeps its pincode's city (ADR 0424). Made again, its
-- pincode and consent time nullable: nothing points at it, and the Worker already deployed names its columns.
-- contract: docs/decisions/0424-a-city-with-no-pincode.md
-- backfill: each waitlist_entries row once, with its three indexes: a few hundred rows at most.

CREATE TABLE waitlist_entries_by_city (
  id TEXT PRIMARY KEY,
  -- Null for someone who waits for a city, whose pincode we do not know.
  pincode TEXT,
  -- The city they wait for, or the one the pincode was in as they joined; null where neither was known.
  city TEXT,
  person_id TEXT NOT NULL REFERENCES people (id),
  referral_code TEXT REFERENCES referral_codes (code),
  -- When they agreed to be contacted: joining by pincode, or before staff said their city; null where they never had.
  contact_consent_at TEXT,
  -- Whether they asked to be told when we launch there, and when we told them. Never asked of a place by city.
  launch_alert INTEGER NOT NULL DEFAULT 0 CHECK (launch_alert IN (0, 1)),
  alerted_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (pincode, person_id),
  CHECK (pincode IS NOT NULL OR city IS NOT NULL),
  CHECK (pincode IS NULL OR contact_consent_at IS NOT NULL)
);

-- Those already waiting keep the city of ours their pincode is in, held or by India Post's district.
INSERT INTO waitlist_entries_by_city
  (id, pincode, city, person_id, referral_code, contact_consent_at, launch_alert, alerted_at, created_at)
SELECT w.id, w.pincode,
  COALESCE(s.city, CASE
    WHEN d.state = 'DELHI' THEN 'Delhi'
    WHEN d.state = 'HARYANA' AND d.district = 'GURUGRAM' THEN 'Gurgaon'
    WHEN d.state = 'HARYANA' AND d.district = 'FARIDABAD' THEN 'Faridabad'
    WHEN d.state = 'UTTAR PRADESH' AND d.district = 'GAUTAM BUDDHA NAGAR' THEN 'Noida'
    WHEN d.state = 'UTTAR PRADESH' AND d.district = 'GHAZIABAD' THEN 'Ghaziabad'
    WHEN d.state = 'MAHARASHTRA' AND d.district IN ('MUMBAI', 'MUMBAI SUBURBAN') THEN 'Mumbai'
    WHEN d.state = 'KARNATAKA' AND d.district = 'BENGALURU URBAN' THEN 'Bengaluru'
  END),
  w.person_id, w.referral_code, w.contact_consent_at, w.launch_alert, w.alerted_at, w.created_at
FROM waitlist_entries w LEFT JOIN serviceable_pincodes s ON s.pincode = w.pincode
  LEFT JOIN pincode_directory d ON d.pincode = w.pincode
ORDER BY w.rowid;

DROP TABLE waitlist_entries;

ALTER TABLE waitlist_entries_by_city RENAME TO waitlist_entries;

CREATE INDEX waitlist_entries_by_pincode ON waitlist_entries (pincode, created_at);
CREATE INDEX waitlist_entries_by_person ON waitlist_entries (person_id);
CREATE UNIQUE INDEX waitlist_entries_once_a_city ON waitlist_entries (city, person_id) WHERE pincode IS NULL;

-- An address says where they are better than the city staff gave, whichever way it is written.
CREATE TRIGGER addresses_end_city_waiting AFTER INSERT ON addresses
WHEN NEW.replaced_at IS NULL
BEGIN
  DELETE FROM waitlist_entries WHERE person_id = NEW.person_id AND pincode IS NULL;
END;
