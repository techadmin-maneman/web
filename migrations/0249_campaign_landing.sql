-- Migration number: 0249
-- The page a campaign link sends its visitor to, chosen as it is made: /book until now, which every link made before
-- keeps. The code before this one reads no such column, so either serves on it.
-- contract: docs/decisions/0351-a-campaign-links-landing.md

-- book: /book; home: the home page; try: the try-on; areas: its city's Areas page.
ALTER TABLE campaign_links ADD COLUMN landing TEXT NOT NULL DEFAULT 'book'
  CHECK (landing IN ('book', 'home', 'try', 'areas'));
