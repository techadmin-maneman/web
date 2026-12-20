# 0391. Cohorts of people who have not booked yet

- Status: accepted, on the owner's approval of the drawn page, 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0366](0366-posthog-cohorts-in-the-console.md) on what Growth › Cohorts shows, and [0367](0367-messaging-a-cohort.md) on whom a cohort's message goes to and who has had it

## Context

Growth › Cohorts showed eight cohorts marked in PostHog, and almost all were of clients: someone who left their name on
/book and stopped was in none of them. PostHog also leaves out whoever declined cookies, so its cohorts miss people we
could call today. Growth work on the people who have not booked, and our own records hold every one of them.

## Decision

1. **Seven cohorts of our own**, under "Not booked yet", read from our records as the page opens
   (`src/domain/leads/lead-groups.ts`): saw the times and picked none, who gave a pincode we serve; stopped at the
   pincode, who proved their number and gave none; stopped at the WhatsApp code; outside our area; tried a look; wrote
   on WhatsApp; met or called.
2. **Each person is in one, the furthest they got**, for 30 days from when they left us their details or last wrote,
   which Growth may change (`lead_group_days`). Booking or asking for a visit takes them out, as does Care marking them
   lost; a time held and let go unpaid is no booking. A test record is in none.
3. **A lead is marked as it goes on:** when the WhatsApp code proves its number, and at each pincode given after it,
   with whether we took new clients there then. Book, which opens the times, still gives it the pincode's city; a
   pincode given after it that we do not serve puts them outside our area all the same. A client's number is answered
   alike, and no step of theirs is marked, only that the code proved their number (ADR 0419).
4. **The pincode says where they are** until they leave an address, so staff given one city see its leads too. A lead
   from before this release may have a city and no pincode: its city says it.
5. **A cohort is messaged and called as a PostHog cohort is** (ADR 0367): the consent, the gap, the paced line and the
   call rule are the same, and a message had from one kind of cohort holds back the other's. Only the invitation to book
   is offered. The people outside our area are sent none, since it would ask them to book where we do not go: the
   launch's own message is theirs. Each message is checked again as its turn in the line comes: someone who has booked,
   been lost or come under "Outside our area" since the send gets none. A message of either kind stopped at its turn,
   before any try, was never had, so it holds nobody back from the next. A call is about their own enquiry, since they have no visit or
   quote yet.
6. **The PostHog cohorts stay**, beneath, only while one is marked for the console.

## Consequences

- How a person is reached, which ADR 0367 reads for a cohort's members, is now in `src/domain/privacy/reached-by.ts`.
- A number typed wrong, or somebody else's, is a person here until 30 days pass: "Stopped at the WhatsApp code" says the
  number was never proved.
- A lead from before this release holds no marks, so one with no city is under "Stopped at the WhatsApp code", whether or
  not they entered it.
- A page of the release before says nothing of a code entered by someone who declined cookies, nor of a pincode: its
  leads read as having stopped a step sooner.
- `cohort_sends` is made again with its cohort's column nullable, since a message to one of these names the cohort of
  ours instead. Nothing points at the table, and the release before writes it unchanged.
- Tests: `test/worker/leads/lead-groups.test.ts`, `test/worker/ops/ops-lead-groups.test.ts`,
  `test/worker/site/public-lead.test.ts`, `test/worker/site/number-codes.test.ts`, `test/dom/ops-lead-groups.test.ts`
  and `test/node/database/migration-0273.test.ts`.
