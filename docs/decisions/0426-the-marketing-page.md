# 0426. The Marketing page, and the site's visits from GA4

- Status: accepted, on the owner's approval of the drawn screens, 20 December 2026
- Date: 2026-12-21
- Topic: The ops console
- Amends [0400](0400-ad-spend-from-the-ad-accounts.md): the accounts are read down to the ad
- Amends [0413](0413-leads-for-growth.md): revenue on Growth's pages needs `money: view` as well

## Context

What paid marketing cost and brought was read outside the console, from files exported by hand from the ad accounts and
GA4, joined to our own rows. The console's Spend page held cost by campaign only, and its Funnel page what happened in a
period, so neither said which ad brought which clients, nor whether the ad accounts, GA4 and our own visits agreed.

## Decision

1. **Growth > Marketing, first under Growth,** shows by channel, campaign and ad what each cost and brought, how far its
   people got, and how its ads were seen and clicked, under one date range (ADR [0329](0329-filters-on-pills-and-dates-one-way.md)). Its
   reads ask `growth: view`, as `GET /api/spend`.
2. **People, and all they bring, from the day they joined.** Leads, demos, first fits and revenue are those of the people
   who joined in the days chosen, whenever the demo or payment came, under ADR [0421](0421-one-campaign-link-a-person.md)'s
   one campaign link a person, never worked out again here. The newest days read low until their people are fitted.
3. **Total revenue** is everything those people have paid to date, before GST and less refunds, as
   `src/domain/money/net-revenue.ts` counts it (ADR [0393](0393-fit-revenue-and-total-revenue.md)): first fits, service visits,
   replacements, late fees. Revenue on Marketing and on Funnel needs `money: view` besides `growth: view`; without it the
   figures and their columns are not sent.
4. **A person's ad** is found by the visit's `utm_content` as the ad's ID, else by an ad name no other ad shares, and for
   a WhatsApp ad by the touch's `ad_source_id`. A visit's `utm_campaign` is the campaign link's, which the city is read
   from (`src/policy/channels.ts`), so it is never the ad's. People no ad matches are on a line of their own, and so is
   spend Google does not split by ad, so a campaign's ads always add up to it.
5. **The site's visits are read from GA4's Data API** each hour by the cron's `ad_spend` job: the last 30 days by India's
   day, source, medium and campaign, sessions and engaged sessions, written again whole as the ad costs are. It signs in
   as the read-only service account the Google Ads costs are read with (`GOOGLE_ADS_READER_KEY`), a Viewer of the
   Analytics account and nothing else, with the scope `analytics.readonly`: Google Cloud refuses new keys for the
   project, and one reader with read access alone is no wider than two. `GA4_PROPERTY_ID` names the property, no
   secret. Without it nothing is read, and the page says GA4 is not read yet.
6. **Whether the sources agree** sets the ad accounts' clicks (Meta's on the ad's link, as only those can reach the
   site), GA4's sessions, our own visits and those of them whose page was on screen (0288, point 1; a dash on days before
   pages said so, and in a total with such a day in it) side by side per channel and day. None is taken as the truth: a gap is a tag missing or a click that never loaded the page.
7. **What holds an ad back** is named beside it, past limits kept in Settings: Google's searches missed to budget or to
   rank, Meta's ad seen too often, a weak opening, few who clicked and arrived. It names the problem and gives no advice.
8. **Funnel keeps** its steps, revenue after the first fit and its CSV, and loses its first figures and channel table,
   which Marketing has, so no figure stands in two places. Spend is unchanged.

## Consequences

- Ads are read only in production, as staging has no Google Ads key; GA4 is read on both, each its own property.
- A day's figures on Marketing change for weeks as the accounts correct them, and revenue for older days keeps growing.
- Tests: `test/worker/money/ad-spend.test.ts`, `test/worker/money/ad-spend-requests.test.ts`,
  `test/worker/analytics/site-sessions.test.ts`.
