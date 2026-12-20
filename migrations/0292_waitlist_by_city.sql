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

-- Those already waiting keep the city their pincode is in: the one we hold it in, else the one people say for India Post's
-- district, as cityOfDistrict has it (src/policy/india-cities.ts): its name as a title, spelled letter by letter, but for
-- those that go by another.
WITH RECURSIVE titled (state, district, at, name) AS (
  SELECT DISTINCT d.state, d.district, 0, '' FROM waitlist_entries w JOIN pincode_directory d ON d.pincode = w.pincode
  WHERE d.state <> 'NA'
  UNION ALL
  SELECT state, district, at + 1, name || iif(at = 0 OR substr(district, at, 1) NOT GLOB '[A-Z0-9]',
    upper(substr(district, at + 1, 1)), lower(substr(district, at + 1, 1)))
  FROM titled WHERE at < length(district)
), called AS (
  SELECT state, district, CASE state || '|' || district
    WHEN 'ANDHRA PRADESH|EAST GODAVARI' THEN 'Rajahmundry'
    WHEN 'ANDHRA PRADESH|NTR' THEN 'Vijayawada'
    WHEN 'ANDHRA PRADESH|SPSR NELLORE' THEN 'Nellore'
    WHEN 'ANDHRA PRADESH|VISAKHAPATANAM' THEN 'Visakhapatnam'
    WHEN 'ANDHRA PRADESH|Y.S.R.' THEN 'Kadapa'
    WHEN 'ASSAM|KAMRUP METRO' THEN 'Guwahati'
    WHEN 'BIHAR|KAIMUR (BHABUA)' THEN 'Kaimur'
    WHEN 'GUJARAT|AHMADABAD' THEN 'Ahmedabad'
    WHEN 'GUJARAT|KACHCHH' THEN 'Kutch'
    WHEN 'GUJARAT|MAHESANA' THEN 'Mehsana'
    WHEN 'HARYANA|GURUGRAM' THEN 'Gurgaon'
    WHEN 'JHARKHAND|EAST SINGHBUM' THEN 'Jamshedpur'
    WHEN 'KARNATAKA|BENGALURU URBAN' THEN 'Bengaluru'
    WHEN 'KARNATAKA|DAKSHINA KANNADA' THEN 'Mangaluru'
    WHEN 'KARNATAKA|DHARWAD' THEN 'Hubballi-Dharwad'
    WHEN 'KERALA|ERNAKULAM' THEN 'Kochi'
    WHEN 'MAHARASHTRA|MUMBAI SUBURBAN' THEN 'Mumbai'
    WHEN 'MANIPUR|IMPHAL EAST' THEN 'Imphal'
    WHEN 'MANIPUR|IMPHAL WEST' THEN 'Imphal'
    WHEN 'MEGHALAYA|EAST KHASI HILLS' THEN 'Shillong'
    WHEN 'ODISHA|KHORDHA' THEN 'Bhubaneswar'
    WHEN 'PUDUCHERRY|PONDICHERRY' THEN 'Puducherry'
    WHEN 'PUNJAB|S.A.S NAGAR' THEN 'Mohali'
    WHEN 'PUNJAB|SHAHID BHAGAT SINGH NAGAR' THEN 'Nawanshahr'
    WHEN 'SIKKIM|EAST DISTRICT' THEN 'Gangtok'
    WHEN 'TAMIL NADU|THE NILGIRIS' THEN 'Ooty'
    WHEN 'TAMIL NADU|TUTICORIN' THEN 'Thoothukudi'
    WHEN 'TRIPURA|WEST TRIPURA' THEN 'Agartala'
    WHEN 'UTTAR PRADESH|GAUTAM BUDDHA NAGAR' THEN 'Noida'
    WHEN 'UTTAR PRADESH|KANPUR DEHAT' THEN 'Kanpur'
    WHEN 'UTTAR PRADESH|KANPUR NAGAR' THEN 'Kanpur'
    WHEN 'UTTARAKHAND|UDAM SINGH NAGAR' THEN 'Rudrapur'
    WHEN 'WEST BENGAL|24 PARAGANAS NORTH' THEN 'North 24 Parganas'
    WHEN 'WEST BENGAL|24 PARAGANAS SOUTH' THEN 'South 24 Parganas'
    WHEN 'WEST BENGAL|DARJEELING' THEN 'Siliguri'
    WHEN 'WEST BENGAL|PASCHIM BARDHAMAN' THEN 'Asansol-Durgapur'
    WHEN 'BIHAR|AURANGABAD' THEN 'Aurangabad, Bihar'
    WHEN 'HIMACHAL PRADESH|BILASPUR' THEN 'Bilaspur, Himachal Pradesh'
    WHEN 'UTTAR PRADESH|BALRAMPUR' THEN 'Balrampur, Uttar Pradesh'
    WHEN 'UTTAR PRADESH|HAMIRPUR' THEN 'Hamirpur, Uttar Pradesh'
    WHEN 'UTTAR PRADESH|PRATAPGARH' THEN 'Pratapgarh, Uttar Pradesh'
    ELSE CASE state WHEN 'DELHI' THEN 'Delhi' WHEN 'GOA' THEN 'Goa' ELSE replace(name, ' And ', ' and ') END
  END AS city
  FROM titled WHERE at = length(district)
)
INSERT INTO waitlist_entries_by_city
  (id, pincode, city, person_id, referral_code, contact_consent_at, launch_alert, alerted_at, created_at)
SELECT w.id, w.pincode, COALESCE(s.city, called.city),
  w.person_id, w.referral_code, w.contact_consent_at, w.launch_alert, w.alerted_at, w.created_at
FROM waitlist_entries w LEFT JOIN serviceable_pincodes s ON s.pincode = w.pincode
  LEFT JOIN pincode_directory d ON d.pincode = w.pincode
  LEFT JOIN called ON called.state = d.state AND called.district = d.district
ORDER BY w.rowid;

DROP TABLE waitlist_entries;

ALTER TABLE waitlist_entries_by_city RENAME TO waitlist_entries;

CREATE INDEX waitlist_entries_by_pincode ON waitlist_entries (pincode, created_at);
CREATE INDEX waitlist_entries_by_person ON waitlist_entries (person_id);
CREATE UNIQUE INDEX waitlist_entries_once_a_city ON waitlist_entries (city, person_id) WHERE pincode IS NULL;

-- Whoever staff have already said is in a city we do not serve waits for it from the day they said so, as someone set to
-- it from now on does (src/domain/booking/city-waitlist.ts), under the same consent.
-- backfill: a row for each such person, with its three indexes: a few dozen.
WITH said AS (
  SELECT p.id, p.said_city AS city, p.contactable FROM people p
  WHERE p.said_city IS NOT NULL AND p.said_city <> 'elsewhere' AND p.erased_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM cities c WHERE c.name = p.said_city AND c.served = 1 AND c.active = 1)
    AND NOT EXISTS (SELECT 1 FROM addresses a WHERE a.person_id = p.id AND a.replaced_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM waitlist_entries w LEFT JOIN serviceable_pincodes s ON s.pincode = w.pincode
                    WHERE w.person_id = p.id AND COALESCE(s.city, w.city) = p.said_city)
), words AS (
  SELECT person_id, purpose, granted, created_at,
    ROW_NUMBER() OVER (PARTITION BY person_id, purpose ORDER BY created_at DESC, rowid DESC) AS nth
  FROM consents WHERE person_id IN (SELECT id FROM said)
)
INSERT INTO waitlist_entries (id, pincode, city, person_id, contact_consent_at, created_at)
SELECT lower(hex(randomblob(16))), NULL, said.city, said.id,
  CASE
    WHEN launches.granted = 1 THEN launches.created_at
    WHEN launches.granted = 0 OR visits.granted = 0
      OR (said.contactable = 0 AND EXISTS (
        SELECT 1 FROM person_attribution asked WHERE asked.person_id = said.id
          AND (asked.lost_no_contact = 1 OR asked.calls_stopped_at IS NOT NULL)))
      OR EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.person_id = said.id AND w.pincode IS NOT NULL
                 AND w.launch_alert = 0)
      THEN NULL
    WHEN contact.granted = 1 THEN contact.created_at
    WHEN visits.granted = 1 THEN visits.created_at
  END,
  COALESCE((SELECT MAX(l.at) FROM audit_log l WHERE l.subject_kind = 'person' AND l.subject_id = said.id
            AND l.action = 'client.city'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
FROM said
  LEFT JOIN words launches ON launches.person_id = said.id AND launches.purpose = 'whatsapp_launches' AND launches.nth = 1
  LEFT JOIN words contact ON contact.person_id = said.id AND contact.purpose = 'contact' AND contact.nth = 1
  LEFT JOIN words visits ON visits.person_id = said.id AND visits.purpose = 'whatsapp_visits' AND visits.nth = 1;

-- An address says where they are better than the city staff gave, whichever way it is written.
CREATE TRIGGER addresses_end_city_waiting AFTER INSERT ON addresses
WHEN NEW.replaced_at IS NULL
BEGIN
  DELETE FROM waitlist_entries WHERE person_id = NEW.person_id AND pincode IS NULL;
END;
