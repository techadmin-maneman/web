-- Each ad's figures by the day, read from the ad accounts beside spend_entries' campaign totals
-- (docs/decisions/0400-ad-spend-from-the-ad-accounts.md). Every read writes its range again: the platforms correct a day
-- for weeks. Money in paise before GST. A figure the platform does not give for that ad is null, never 0.
CREATE TABLE ad_days (
  channel TEXT NOT NULL CHECK (channel IN ('google_ads', 'meta_ads')),
  spent_date TEXT NOT NULL,
  ad_id TEXT NOT NULL,
  account_campaign_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  impressions INTEGER NOT NULL CHECK (impressions >= 0),
  clicks INTEGER NOT NULL CHECK (clicks >= 0),
  -- Meta's alone: clicks on the ad's link, those who then reached our page, plays past 3 seconds and to the end of a
  -- video, and WhatsApp chats started.
  link_clicks INTEGER,
  arrived INTEGER,
  views_3s INTEGER,
  views_to_end INTEGER,
  chats INTEGER,
  read_at TEXT NOT NULL,
  PRIMARY KEY (channel, spent_date, ad_id)
);

CREATE INDEX ad_days_by_day ON ad_days (spent_date);

-- What each ad is called and where it belongs, as last read: Meta's ad name, or a Google ad's first headline under its
-- ad group. picture is our own small copy of Meta's picture of the ad, a data: address, as Meta's address for it runs
-- out.
CREATE TABLE ads (
  channel TEXT NOT NULL CHECK (channel IN ('google_ads', 'meta_ads')),
  ad_id TEXT NOT NULL,
  account_campaign_id TEXT NOT NULL,
  name TEXT NOT NULL,
  ad_group TEXT,
  picture TEXT,
  read_at TEXT NOT NULL,
  PRIMARY KEY (channel, ad_id)
);

-- Meta's figures that do not add up from single days, over the seven days to last_date: how often each person saw the
-- ad, and its three ratings, null while Meta has too few views to rate it.
CREATE TABLE ad_weeks (
  ad_id TEXT NOT NULL,
  last_date TEXT NOT NULL,
  frequency REAL,
  quality_ranking TEXT,
  engagement_ranking TEXT,
  conversion_ranking TEXT,
  read_at TEXT NOT NULL,
  PRIMARY KEY (ad_id, last_date)
);

-- Where Meta showed each ad, by the day, its many places grouped in four.
CREATE TABLE ad_places (
  spent_date TEXT NOT NULL,
  ad_id TEXT NOT NULL,
  place TEXT NOT NULL CHECK (place IN ('reels', 'feed', 'stories', 'other')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  impressions INTEGER NOT NULL CHECK (impressions >= 0),
  clicks INTEGER NOT NULL CHECK (clicks >= 0),
  read_at TEXT NOT NULL,
  PRIMARY KEY (spent_date, ad_id, place)
);

-- How much of the searches each Google search campaign could have shown in it was shown in, by the day, and why not:
-- shares of 1, null on a day it did not run. impressions weighs the days when a range is added up.
CREATE TABLE search_share_days (
  spent_date TEXT NOT NULL,
  account_campaign_id TEXT NOT NULL,
  impressions INTEGER NOT NULL CHECK (impressions >= 0),
  shown_share REAL,
  budget_lost_share REAL,
  rank_lost_share REAL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (spent_date, account_campaign_id)
);

-- The site's visits as GA4 counts them, by India's day and the visit's source, medium and campaign
-- (docs/decisions/0425-the-marketing-page.md). Every read writes its range again.
CREATE TABLE site_session_days (
  session_date TEXT NOT NULL,
  source TEXT NOT NULL,
  medium TEXT NOT NULL,
  campaign TEXT NOT NULL,
  sessions INTEGER NOT NULL CHECK (sessions >= 0),
  engaged_sessions INTEGER NOT NULL CHECK (engaged_sessions >= 0),
  read_at TEXT NOT NULL,
  PRIMARY KEY (session_date, source, medium, campaign)
);
