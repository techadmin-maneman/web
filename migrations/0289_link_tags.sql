-- The campaign link ops tagged a person to, over their first touch's and beside it (docs/decisions/0421-one-campaign-link-a-person.md):
-- one a person, as their row is.
ALTER TABLE person_attribution ADD COLUMN tagged_link_id TEXT REFERENCES campaign_links (id);
-- The channel that link's visitors come by: the client's while they are tagged, over attributed_channel, which stays.
ALTER TABLE person_attribution ADD COLUMN tagged_channel TEXT CHECK ((tagged_channel IS NULL) = (tagged_link_id IS NULL));
-- The member of staff who tagged them, and when.
ALTER TABLE person_attribution ADD COLUMN tagged_by TEXT CHECK ((tagged_by IS NULL) = (tagged_link_id IS NULL));
ALTER TABLE person_attribution ADD COLUMN tagged_at TEXT CHECK ((tagged_at IS NULL) = (tagged_link_id IS NULL));

-- So a link's tagged people, and whether a link may be deleted, are read without reading everyone's.
CREATE INDEX person_attribution_by_tagged_link ON person_attribution (tagged_link_id) WHERE tagged_link_id IS NOT NULL;
