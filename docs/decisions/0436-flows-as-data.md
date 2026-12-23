# 0436. The flows of messages are rows

- Status: accepted
- Date: 2026-12-22
- Topic: Messages and the CRM

## Context

What starts each automatic message, how long it waits and what decides between two of them is spread over the senders:
the nudges, the follow-ups, the reminders and every write that queues a message. Ops cannot see it, and changing a wait
of two days takes a release. Ops are to see and change every flow on one page, and later to have calls placed in a flow
beside the messages.

## Decision

1. **A row for each flow, and one for each version of it.** `flows` holds its name, its place in the list, whether it is
   on, and what of it is locked ([0437](0437-locked-flows.md)). `flow_versions` holds what starts it, whom it is for,
   when they leave it and its steps, as one JSON definition. The newest version published is in force; the one with no
   date is the draft, and a flow has at most one. What starts a flow is versioned with its steps, so a draft changes no
   send.
2. **Steps are a list, each naming what follows by its ID.** The first is where a run starts. An ID lasts from version
   to version, so a run, a lock and a later branch can all name a step.
3. **Five kinds of step:** a message, a call, a wait, a branch and an end. Each kind has a fixed list of results, and a
   branch reads those of any step before it, an answer given on a call, which event came, how long ago, whether a
   message went lately, or whether a fact from a fixed list is so. Ops choose from these lists; nobody writes a query.
4. **One description says what a definition may hold** (`src/policy/flows.ts`). It is checked when the rows are read and
   by test when they are seeded: a step that leads to a missing one, leads back to itself, is led to by nothing, or
   reads a step not before it is a problem. The read tells of a broken row beside its flow, and hides no other.
5. **A length is a number, or a link to the setting that holds it.** The read gives the link and what the setting stands
   at. A link lasts only until waits can be edited in the flow, which then holds the number itself. Days are India's
   calendar days; hours and minutes are exact.
6. **A call is described and cannot be published.** No release can place one yet, so publishing refuses a flow that
   holds one.
7. **Nothing names who carries a message or places a call,** in a table or a type.
8. **A later kind needs no migration.** An email or an SMS is a new kind in `src/policy/flows.ts` with its results, and
   code that can run it.
9. **A run stands at a wait, or at its start, never at a branch.** A message that may not go yet, for its hour or for
   what it is held back by (`unless`), leaves the run at its last wait, and the branches after that wait are asked again
   on the next pass: what is sent is chosen as it goes. Past `late` the message is not sent and the run goes on. This is
   how the hourly jobs work today, which ask everything again each time.
10. **`leaves` ends a run for good,** so it is only for what cannot come undone: today, a visit cancelled. What can, such
    as a fit booked and then called off, holds a message back instead.
11. **The read tells of waits out of order.** Two waits that count from one moment can each be a setting, and the settings
    allow the first check-in after a fit on day 14 and the second on day 2, either side of the review on day 7. A wait
    whose day comes before the one it follows would drop its message, so the flow has a problem while they stand so.
12. **The seventeen flows are seeded as the code sends today.** A test holds every kind of message to one owning flow, or
    to a named exception: a cohort's message, the answer to STOP, and the questions before a visit, which are written only
    while the reminder that asks them awaits approval. It reads every wait from the code's own constant or setting, and
    walks the flows whose path turns on what has changed since they began.

## Consequences

- Nothing sends from these rows yet: the senders are as they were, and the rows are read by the console's API alone.
- Until something does, a change to a coded wait changes the seeded row too, by a migration, or the test fails.
- The engine may not take over a flow while the read tells of a problem in it, and publishing will refuse one.
- Growth at View reads the flows, as it does the Words page. So does Clients & Care at Manage, which may change nothing.
- Tests: `test/node/policy/flows.test.ts`, `test/node/flows/seeded-flows.test.ts`, `test/worker/flows/flows.test.ts`.
