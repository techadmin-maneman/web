# Cohorts: a time range by join date, and three table fixes

- **Asked:** "cohorts tab - time ranges for tables; fixing the tables more properly" (15 December 2026)
- **Area:** console, API
- **Size:** M

## Means

Both tables on Growth › Cohorts get a time range that counts people by when they joined. The tables are fixed in
three ways: a lead no longer drops out after 30 days, the two client counts become one with a flag where PostHog
differs, and opening a cohort shows more about each person.

## Now

- The page shows "Not booked yet", then "From PostHog" (`apps/ops/src/cohorts/CohortsScreen.tsx`,
  `apps/ops/src/cohorts/LeadGroups.tsx`). Neither table, nor the list each opens, has a date filter; each has a
  "Joined today" column.
- A lead stays in a "Not booked yet" cohort for 30 days after they stopped (left their details or last wrote to us), a
  number ops can change in Settings › Growth › Cohorts (`src/policy/lead-groups.ts`, `LEAD_GROUP_DAYS`;
  `src/domain/leads/lead-groups.ts`).
- "From PostHog" shows our count of members in the cohort now beside PostHog's own count, and they can differ
  (`src/domain/analytics/usage-console.ts`).
- Opening a not-booked cohort shows name, source, when and how to reach them (`apps/ops/src/cohorts/LeadGroups.tsx`);
  opening a PostHog cohort shows client, city, stage, joined and how to reach them
  (`apps/ops/src/content/cohorts.ts`, `members.columns`).
- The same 30 days also decide who a cohort's WhatsApp message and call list reach
  (`src/domain/analytics/cohort-sends.ts`, `leadGroupDays`).
- Console tables take a From–To period through `packages/ui/TableTools.tsx` when a column has a day.

## Change

- A time range on both tables that counts only people who joined in it, replacing "Joined today".
- No 30-day drop-off: a lead stays in their cohort until they book or opt out; the time range decides who is shown.
- The Settings rule "Leads stay in a cohort for" (`LEAD_GROUP_DAYS`) goes with the drop-off.
- A cohort's WhatsApp message and call list reach only the people the table shows for the chosen range.
- One client count, ours, with a flag on the row when PostHog's count differs.
- Opening a cohort shows each person's number, city, stage, last contact and the campaign link of their first
  contact; each list adds only those it lacks (the PostHog list already has city and stage). The reads keep their
  permission, `inOwnPlaces(["growth", "clients_care"], "view")` (`GET /api/cohorts/{id}`, `GET /api/lead-groups/{id}`
  and their `/calls`); Growth sees clients by name, as today.

## Not in scope

- The Funnel page's cohort table, and the Settings › Growth › Cohorts tab apart from the rule that goes.

## Done when

- A lead who joined 60 days ago and stopped 45 days ago shows in a 90-day range (today they are hidden), and a 7-day
  range counts only the last 7 days on both tables.
- A cohort whose PostHog count differs from ours shows one count and a flag on its row.
- An opened cohort lists number, city, stage, last contact and first-contact campaign link for each person.
- A Growth login opening a cohort, or its call list, sees clients and leads by name and number, as today.
- A cohort message or call list sent with a 7-day range reaches only the leads who joined in those 7 days, and
  Settings no longer shows "Leads stay in a cohort for".

## Questions asked

1. What should the time range filter by? Options: 1. When they joined, replacing "joined today"; 2. Something else;
   default 1. **Answer:** "When they joined"
2. Which of the gaps the code shows should "fixing the tables" cover? Options: 1. Leads drop off after 30 days; 2.
   Two client counts disagree; 3. Too little on each person; 4. Something else. **Answer:** "All three + adding a
   time period range for the table"
3. Said back how each fix works (no drop-off, one count with a flag, five more fields). Lock these in as written?
   **Answer:** "Yes, as proposed"
4. Written up as ask 9 of the owner's tech plan for the week of 21 December 2026 (the asks were confirmed one by one
   with the owner on 18–19 December): no 30-day drop-off, a lead stays until they book or opt out, and the 30-day
   setting goes with it. **Answer (the plan's heading for the ask):** "Cohorts: join-date range and table fixes"
5. With no 30-day window, who should a cohort's message and call list reach? Options: 1. Those in the range; 2. Every
   lead in it; 3. Last 30 days only; default 1. **Answer:** "Those in the range"
6. Said back: both tables count people by join date in the chosen range, a lead stays until they book or opt out, one
   client count with a flag where PostHog differs, five more fields per person, and sends reach only those in the
   range. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a
   time" (20 December 2026)

## Open

- Build order: PR 10 of the plan; needs PRs 3 and 9 merged first: the shared date range with presets from PR 3 (the
  "One date range everywhere" ask), and PR 9's first-contact People count.
- Growth sees clients by name (the owner, 20 December 2026: "growth should have access to everything").
- The first-contact campaign link reads the same first touch as the campaign link People count (ask 1).
- The miss to learn from: question 1 offered one real option and "Something else". Offer two to four, or ask an open
  question.
- Written before the rule that a ticket ends Questions asked with the say-back; question 3 is the lock-in the owner
  answered, and a ticket written today adds the say-back after it.
