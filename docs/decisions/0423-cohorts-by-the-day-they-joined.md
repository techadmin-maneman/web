# 0423. Cohorts by the day people joined, and where each stands

- Status: accepted, on the owner's approval of the drawn screens, 20 December 2026
- Date: 2026-12-20
- Topic: Platform
- Amends [0391](0391-cohorts-before-a-booking.md): no one leaves a cohort after 30 days, and those who booked or are lost are counted in it
- Amends [0366](0366-posthog-cohorts-in-the-console.md): one count of a cohort's clients, ours
- Amends [0367](0367-messaging-a-cohort.md): whom a send or a call list is for is chosen

## Context

A lead left their cohort 30 days after they stopped, whether or not anyone had contacted them. The page counted who was
stuck at each step, not who had been looked after or who booked in the end, and a message went to a whole cohort or to
no one in it. A PostHog cohort had two counts, ours and PostHog's, with no word on which to believe.

## Decision

1. **One choice of dates stands over both tables** and counts people by the day they joined: when they first reached us,
   their first lead, else the day we first had their details (`src/domain/leads/joined.ts`), as the Leads list counts
   it. The page opens on the last 30 days. The setting `lead_group_days` is gone; a row it left is read by nothing.
2. **Each person has one status** (`src/domain/leads/cohort-status.ts`), the first of these that is so: booked; lost;
   don't contact, as nothing may reach them; contacted; not contacted. Contacted is a call or a meeting logged, a lead
   taken by phone, a message one of us wrote, or a cohort's message that went and that WhatsApp did not refuse. An automatic reply is none of these. The
   bar, the list, the message and the call list all read this one rule. For a PostHog cohort a contact counts only from
   when they came into it, and booked is no status, as their stage says it.
3. **A cohort holds everyone who came to it in the dates**, by the furthest step they reached, booked and lost among
   them. "Not booked" is the contacted, the not contacted and those not to be contacted, so each person is in one row
   and the rows add up to the figure at the top.
4. **The days before are the same number of days just before those chosen**, and their people are counted as they stood
   that many days ago, so both had as long to book. There are none where an end is open. A cohort's own are shown only
   from 16 December 2026 (`STEPS_KEPT_FROM`), the first whole day the steps were kept; everyone's together always are.
5. **A message or a call list is for the not contacted, the contacted, or both**, in the dates chosen. Someone booked,
   lost or not to be contacted can never be chosen, a client in a PostHog cohort who is marked lost included. A list
   narrowed on the screen sends the people it shows (`among`), and the server checks each one's cohort, joining day,
   city and status again. As each message's turn in the line comes, it is still stopped where its person has been
   marked lost since, and one to a cohort of ours where they have booked or come under "Outside our area".
6. **"Not contacted" is a list across our cohorts** too, with one message for all of them. The people outside our area are
   in it and are sent none. `cohort_sends` keeps each person's own cohort.
7. **A PostHog cohort has one count, ours**: its clients who joined in the dates, how many nobody has contacted, and how
   many of all who have been in it booked or paid since. A flag on the row says when PostHog counts the cohort
   differently, read over every city and every date, so a reader of one city is not shown a difference that is only
   theirs. It has no days before, as a client's status on a past day is not kept.
8. **An opened cohort shows each person's** number, city, status, step or stage, last contact and the campaign link they
   are counted under ([0421](0421-one-campaign-link-a-person.md)).

## Consequences

- A number typed wrong, or somebody else's, stays in "Stopped at the WhatsApp code" until it is marked lost. The dates keep
  an old one off the page.
- A cohort's message counts as a last contact in these lists alone; the Leads list is as it was.
- Tests: `test/worker/leads/lead-groups.test.ts`, `test/worker/ops/ops-lead-groups.test.ts`,
  `test/worker/analytics/usage-console.test.ts`, `test/worker/analytics/cohort-sends.test.ts`,
  `test/dom/ops-lead-groups.test.ts`, `test/dom/ops-cohorts.test.ts` and `e2e/ops/cohorts.e2e.ts`.
