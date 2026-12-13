-- Migration number: 0278
-- What our ads cost, read from the ad accounts (docs/decisions/0400-ad-spend-from-the-ad-accounts.md): one entry a
-- channel, day and campaign, written again as the account corrects it. One staff take off stays off.
-- backfill: none: no entry has come from an ad account yet, and the first read brings the last 30 days.

CREATE UNIQUE INDEX spend_entries_from_accounts ON spend_entries (channel, spent_date, campaign) WHERE source = 'api';
