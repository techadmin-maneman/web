-- Migration number: 0269
-- campaign_links.landing gains the range and the four hair systems, swapped in place as 0265 did; no index reads it.
-- contract: docs/decisions/0380-the-ranges-cards-and-links.md
-- backfill: under 100 links on either database, one write each.

-- book: /book; home: the home page; try: the try-on; range, or a hair system: its page; areas: its city's Areas page.
ALTER TABLE campaign_links ADD COLUMN landing_next TEXT NOT NULL DEFAULT 'book'
  CHECK (landing_next IN ('book', 'home', 'try', 'range', 'essential', 'active', 'natural', 'celebrity', 'areas'));

UPDATE campaign_links SET landing_next = landing;

ALTER TABLE campaign_links DROP COLUMN landing;

ALTER TABLE campaign_links RENAME COLUMN landing_next TO landing;
