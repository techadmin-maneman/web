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
   correct a day's cost for weeks, so every read puts the whole range right: a cost that changed, one taken back, a
   campaign renamed. A campaign is known by the account's own ID for it, kept on the entry (`account_campaign_id`). An
   entry older than the range stays as last read.
2. **Read only, with least access.** Google Ads by a service account of its own, with read access to the Ads account and
   nothing else (`GOOGLE_ADS_READER_KEY`): the API's access level is its Google Cloud project's, and the project that
   holds it is not the one our conversions are sent from. Meta by the ad account's insights, under the token the
   Converted clients list is kept with (`META_AUDIENCE_TOKEN`). In production that one token must manage the list, so it
   may change our ads too. Staging manages no list (ADR [0398](0398-staging-sends-meta-nothing.md)), so its token
   needs `ads_read` alone. `AD_SPEND_PROVIDER` turns both off; an account whose secrets are not set is not read.
3. **Nothing counts twice.** An account's entry takes the place of a CSV's, or a typed one's, for the same day and
   campaign. A CSV imported after it leaves those days out, and one typed after it is refused: under the campaign's own
   name, or under none on a day the account is read for. A cost the account does not hold, such as an agency's fee, is
   typed under a name of its own.
4. **Staff have the last word.** An entry they take off stays off, whatever the account says or calls the campaign, and
   what they import or type in its place stays on.
5. **A bad answer changes nothing.** Part of an answer, an account not in rupees, or no cost at all for days that had
   some, counts as a failure: the figures stay as they were, the other account is still read, and after six hours ops are
   told (`ad_spend:google`, `ad_spend:meta`). A campaign left out of an answer altogether keeps what was last read, so
   one archived or deleted loses nothing; Meta is asked for campaigns of every status all the same, as it may leave
   those two out.
6. **The account's reads and changes are not audited one by one**, unlike staff's: each entry says when it last changed,
   and the job's log how many did.

## Amended 21 December 2026: down to the ad

ADR [0426](0426-the-marketing-page.md). The same hourly read also reads each ad by the day, beside the campaign's entry,
which stays as it was: its cost, views and clicks; for Meta its link clicks, those who reached our page, plays past 3
seconds and to the end, chats started, where it was shown over the last seven days (older days keep what their own
week's reads gave), and over seven days how often each person saw it and its three ratings; for Google each search campaign's share of the searches it could have shown in, and the shares lost to
budget and to rank. A Google ad is named by its first headline under its ad group. The ads' figures follow the
campaigns': a bad answer changes nothing, and every read writes the range again. Each of Meta's lists has its own pages;
places running past theirs leave the places as they were, the rest kept, and ops are told (`ad_places:meta`). Spend typed or imported stays at
campaign level.

## Consequences

- Staging reads the live accounts, as a read changes nothing there: its Spend page shows what production's does.
- A day here is the account's day, so each account must keep India's time: checked as it is set up
  ([go-live](../go-live.md)).
- A CSV imported for a day no read had reached, for a campaign renamed before one did, stays beside the account's entry
  under the new name: staff take it off. So does a cost typed with no campaign before an account's first read, which is
  taken off as the account is connected ([go-live](../go-live.md)).
- ChatGPT's and Reddit's ads have no read here: their spend is typed on the Spend page.
- Tests: `test/worker/money/ad-spend.test.ts`, `test/worker/money/ad-spend-requests.test.ts`,
  `test/worker/reports/spend.test.ts`.
