# Leads who write to us first keep a call task until they write back

- **Asked:** "Leads who write to us first keep a call task until they write back" (the heading of ask 37 in the owner's
  tech plan for the week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** API, console
- **Size:** M

## Means

A lead who writes to us first on WhatsApp gets a call task, as a site lead does. Our replies and unanswered calls keep
it open; it closes, and the lead shows In touch, only when they write back after we reached out or when a call where we
spoke to them is logged.

## Now

- A lead who wrote to us first on WhatsApp shows as In touch as soon as anyone in Care replies once in the chat
  (`src/domain/leads/lead-steps.ts`, `stepSql`, line 40). Automatic messages (menu, after-hours, questions, login code)
  don't count, and a test proves it (`test/worker/leads/leads.test.ts`, line 181, "is in touch once they wrote and were
  answered").
- They never get a call task: only site and try-on leads are owed one (`owedACallSql`, `src/domain/leads/lead-steps.ts`,
  line 76), because `docs/decisions/0413-leads-for-growth.md` says someone who only wrote to us has agreed to no call.
- So after that first reply they drop off every list unless someone sets a follow-up by hand.

## Change

- A lead who writes to us first gets a call task, as a site lead does.
- Our replies in the chat and unanswered calls leave the task open and the lead New or Trying to reach.
- The task closes, and the lead shows In touch, when they write back on WhatsApp after we reached out, or when a call
  where we spoke to them is logged.
- A STOP or "don't call me" prevents the call task, or closes it if it is open.
- This reverses ADR 0413 point 4 for these leads, and a new decision record says so and states what the permission to
  call rests on.

## Not in scope

- Call tasks for site and try-on leads, which stay as they are.
- Phone calling itself (ask 15, parked).
- The WhatsApp reply task closing on a logged call (ask 12, the same PR).

## Done when

- A test shows a WhatsApp lead keeping the call task through our reply and through an unanswered call, staying New or
  Trying to reach.
- The same lead loses the task and shows In touch once they write back.
- Another loses the task on a logged call where we spoke to them.
- A lead who sent STOP or asked not to be called gets no call task, and an open one closes.
- A new decision record reverses ADR 0413 point 4 for these leads and states what the permission to call rests on.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 37 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Leads who write to us first keep a call task until
   they write back"
2. Said back: a lead who writes to us first gets a call task that our replies and unanswered calls don't close; it
   closes, and they show In touch, when they write back or a call where we spoke to them is logged. Is that right?
   **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time"
   (20 December 2026)

## Open

- Whether each lead the owner saw had a human reply was not checked, since no records were read.
- Built in PR 15 with asks 12 and 23; PR 15 needs PRs 3 and 5 merged first: PR 3's date range for ask 23, and PR 5's
  Timeline, whose task lines ask 23
  finishes with how and who.
