# A Marketing page under Growth, down to campaign and ad

- **Asked:** "Marketing page" (the heading of ask 2 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** L

## Means

A Growth > Marketing page copies the "Mane Man paid marketing, daily" dashboard, all but its "What to change"
section, under one shared date range. Ad spend is read down to ad level, people and money come from our own rows, and
site sessions from a new daily GA4 read, with a section showing whether the three sources agree.

## Now

- The ad-spend job reads Google and Meta cost by day and campaign only (`src/providers/ad-spend/`, `spend_entries` in
  `migrations/0129_spend_entries.sql`, ADR 0400), with no ad level, impressions or clicks.
- GA4 is send-only (`src/providers/retarget/ga4.ts`); nothing reads it.
- Our own rows hold each visit's UTM fields and click IDs (`touches`, `person_attribution`,
  `migrations/0227_attribution.sql`), and the Funnel page (`apps/ops/src/funnel/FunnelScreen.tsx`) reads only those.
- Spend typed by hand is on the Spend page (`apps/ops/src/spend/SpendScreen.tsx`).
- The dashboard to copy is the owner's pinned Claude artifact "Mane Man paid marketing, daily", built from uploaded ad
  and GA4 files plus database queries. A worker finds it with the claude-artifacts `list_artifacts` tool, query "paid
  marketing".

## Change

- A Growth > Marketing page with the dashboard's sections except "What to change": by channel since launch, where
  people drop off, spend by day, every paid channel by day, whether the sources agree, by campaign, by ad, and Google
  search impression share. The shared date range (PR 3) runs over all of them.
- The ad-spend read grows to ad level: Google Ads at `ad_group_ad` with cost, impressions, clicks and the campaign's
  search impression share; Meta insights at `level=ad` with spend, impressions and clicks. Stored by day, channel,
  campaign and ad in a new table beside `spend_entries`, which keeps its campaign totals. Spend typed on the Spend page
  shows at campaign level.
- People, leads, demos, first fits and revenue come from our own rows: `touches` and `person_attribution` (campaign and
  ad from `utm_campaign`, `utm_content` and click IDs), campaign links (ask 1), leads, visits and payments.
- Site sessions and drop-off come from a new daily read of GA4's Data API by source, medium and campaign, with a
  service-account key held as a secret.
- The page's reads ask `need("growth", "view")`, as `GET /api/spend` (`src/policy/console-routes.ts`); its revenue
  figures also need `money: view`.
- "Whether the sources agree" puts ad-platform clicks, GA4 sessions and our touches side by side per channel per day.
- Built from: "Growth > Marketing | Panels of `StatTile`, `BarChart` and `Table` under one date range" (the plan's
  screen by screen row for ask 2).

## Not in scope

- The dashboard's "What to change" section.
- Changing the Funnel page or the Spend page.
- Sending anything new to GA4, Google Ads or Meta.

## Done when

- For one fixed past date range the worker picks and states, the page's spend, leads and first fits match the figures
  of the artifact "Mane Man paid marketing, daily". Ads are measured only in production (no staging key), so the
  comparison is made outside the repository and the PR description says only "matched" with the dates; committed test data is invented, never real spend, campaign names or counts (the repository is public).
- A login without `money: view` sees no revenue figures.
- Each ad's spend adds up to its campaign's.
- The agreement section shows all three sources: ad-platform clicks, GA4 sessions and our touches.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 2 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Marketing page"
2. Said back: a Growth > Marketing page with the daily dashboard's sections but "What to change", under one date range,
   with ad spend read to ad level, people and money from our own rows and sessions from a new GA4 read. One section
   shows whether ad platforms, GA4 and our touches agree. Is that right? **Answer:** the owner approved the whole plan:
   "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 11 of the plan; needs PR 9 merged first (asks 1 and 10). Needs the shared date range from PR 3.
- To settle during the build (the plan's point for ask 2): a GA4 service account with read access, and Google Ads and
  Meta tokens that can read ad level. Production holds a Google Ads read key since 20 December 2026; ads are measured
  only in production, and there is no staging key.
- Default: the revenue figures need `money: view` besides `growth: view`. The worker confirms it with the owner.
