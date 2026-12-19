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
- A lead stays in their cohort until they book or Care mark them lost; the time range decides who is shown.
- One client count, ours, with a flag on the row when PostHog's count differs.
- Opening a cohort shows each person's number, city, stage, last contact and the campaign link of their first
  contact; each list adds only those it lacks (the PostHog list already has city and stage).

## Not in scope

- The Funnel page's cohort table and the Settings › Growth › Cohorts tab.
- Changing who a cohort's WhatsApp message or call list reaches.

## Done when

- A lead who joined 60 days ago and stopped 45 days ago shows in a 90-day range (today they are hidden), and a 7-day
  range counts only the last 7 days on both tables.
- A cohort whose PostHog count differs from ours shows one count and a flag on its row.
- An opened cohort lists number, city, stage, last contact and first-contact campaign link for each person.

## Questions asked

1. What should the time range filter by? Options: 1. When they joined, replacing "joined today"; 2. Something else;
   default 1. **Answer:** "When they joined"
2. Which of the gaps the code shows should "fixing the tables" cover? Options: 1. Leads drop off after 30 days; 2.
   Two client counts disagree; 3. Too little on each person; 4. Something else. **Answer:** "All three + adding a
   time period range for the table"
3. Said back how each fix works (no drop-off, one count with a flag, five more fields). Lock these in as written?
   **Answer:** "Yes, as proposed"

## Open

- The range control is the shared date range with presets when that part lands (the "One date range everywhere"
  ask); until then the console's From–To pill.
- To settle before planning, as it changes the build: with no 30-day drop-out, do cohort messages and call lists
  reach every lead in the cohort, or only those in the range or the last 30 days? And does the Settings rule "Leads
  stay in a cohort for" go, or keep a use?
- The miss to learn from: question 1 offered one real option and "Something else". Offer two to four, or ask an open
  question.
- Written before the rule that a ticket ends Questions asked with the say-back; question 3 is the lock-in the owner
  answered, and a ticket written today adds the say-back after it.
