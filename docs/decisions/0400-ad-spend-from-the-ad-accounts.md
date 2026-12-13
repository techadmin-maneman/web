# 0400. Ad spend from the ad accounts

- Status: accepted, on the owner's ask of 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0288](0288-attribution-and-conversions.md): Google's and Meta's spend is read from the accounts, not only
  their CSVs
- Amends [0150](0150-spend.md), point 2, for these entries: a cost the account corrects is changed in place

## Context

Google's and Meta's spend came by a CSV staff exported and imported. By 13 December 2026 none had been, so the cost of a
new client read as nothing while three campaigns ran. The owner asked that it be imported by itself.

## Decision

1. **Each hour the cron's `ad_spend` job reads each account's cost by day and campaign**, for the last 30 days and today
   so far, and keeps one Spend entry a day and campaign, in paise before GST, its source "Ad account". Both platforms
   correct a day's cost for weeks, so every read puts the whole range right: a cost that changed, a campaign renamed, two
   campaigns of one name together. An entry older than the range stays as last read.
2. **Read only, with least access.** Google Ads by a service account of its own, with read access to the Ads account and
   nothing else (`GOOGLE_ADS_READER_KEY`): the API's access level is its Google Cloud project's, and the project that
   holds it is not the one our conversions are sent from. Meta by the ad account's insights, under the token the
   Converted clients list is kept with (`META_AUDIENCE_TOKEN`), as a second token would have the same access.
   `AD_SPEND_PROVIDER` turns both off; an account whose secrets are not set is not read.
3. **Nothing counts twice.** An account's entry takes the place of a CSV's for the same day and campaign, and a CSV
   imported after it leaves those days out.
4. **Staff have the last word.** An entry they take off stays off, whatever the account says.
5. **A bad answer changes nothing.** Part of an answer, an account not in rupees, or no cost at all for days that had
   some, counts as a failure: the figures stay as they were, the other account is still read, and after six hours ops are
   told (`ad_spend:google`, `ad_spend:meta`).
6. **The account's reads and changes are not audited one by one**, unlike staff's: each entry says when it was last read,
   and the job's log how many changed.

## Consequences

- Staging reads the live accounts, as a read changes nothing there: its Spend page shows what production's does.
- A day here is the account's day, so each account must keep India's time: checked as it is set up
  ([go-live](../go-live.md)).
- ChatGPT's and Reddit's ads have no read here: their spend is typed on the Spend page.
- Tests: `test/worker/money/ad-spend.test.ts`, `test/worker/money/ad-spend-requests.test.ts`,
  `test/worker/reports/spend.test.ts`.
