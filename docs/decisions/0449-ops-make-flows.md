# 0449. Ops make flows of their own

- Status: accepted
- Date: 2026-12-24
- Topic: Messages and the CRM
- Amends [0439](0439-the-flow-engine.md): promotional messages go between two hours; one flow that fails stops no other.
- Amends [0441](0441-calls-in-the-flows.md): a call ends once no try of it can be placed (point 10).
- Amends [0444](0444-ops-change-the-flows.md): steps may follow a message that goes at once (point 4).
- Amends [0445](0445-what-starts-a-flow.md): who starts by a day that is worked out once ops change its figure (point 6),
  and what follows a visit called off or moved (point 9).

## Context

[0445](0445-what-starts-a-flow.md) lets the engine run a flow that starts from any of 32 events, but nobody could make
one. Ops also asked for steps after the messages that go at once, which no run ever stood at, and for promotional
messages to keep to the day.

## Decision

### Making a flow

1. **A flow begins empty with what starts it, or as a copy.** It has a draft and no version in force, so it sends nothing
   and takes nobody until its first publish, which also switches it on. Until then, and only then, it can be deleted.
2. **A copy is made from the version in force,** or from the draft of a flow never published. Each message in it gets a
   name and words of its own, and a call's words wait for a yes of their own: nothing changed in the copy reaches the
   first flow, and nothing is published unseen.
3. **A flow with a locked step has no Copy.** What is locked is held by the code that sends it, which a copy would not have.
4. **Two flows never have one name,** compared as they read: without their capitals, spare spaces or marks nobody sees. Two people taking one at once: the second write is
   undone whole. A rename names the one it was made from, and is refused where someone renamed the flow meanwhile.
5. **Where another flow has the same start, whoever publishes or switches on says whether it stays on.** The write that
   puts the second in force switches the first off, or neither happens
   ([0445](0445-what-starts-a-flow.md), points 8 and 9).

### Steps after a message that goes at once

6. **The message is sent as before; only then does a run begin.** Once it is marked sent, whoever got it stands at the step
   after it, on the version in force as the message was written. Nothing about those steps can hold the message back or
   send it another way, and a fault in beginning them is logged, never thrown, as the message could then go twice.
7. **Eight flows take such steps:** try-on, waitlist, booking, site, recall, moves and referrals, and the visit day after
   what a technician says, whose steps its reminders neither end nor replace. None may come before
   the message, none after one about money, which is locked whole, and none where only the code goes on. Those flows hold
   a list of fall-offs from migration 0331 on, as the timed ones do.

### Hours for promotional messages

8. **Every promotional message of every flow goes between two hours in Settings** (`promotion_hours`, 9 am and 9 pm to
   begin with, and at the widest). One due outside them waits for the next opening. A message about a visit, one a client
   asked for, and Growth's cohort messages are not held. The hours may not end by the reminder hour, the nation's or any
   city's, nor that hour be set past their end: what goes at it would never go
   ([0319](0319-rules-that-hold-together.md)).
9. **The hours are asked as the step comes up and again as the message is sent,** so one tried again at night waits too.
   It counts in the day's limit on the day it goes. Set to "That day only", one that falls due after the hours goes at the
   next opening, or at that day's reminder hour where it goes from that, and not after that day. Carried
   to the next day so, it does not go once a visit it was ahead of has begun, or free visits have ended, nor where the
   wait makes a "today", "tomorrow" or "yesterday" in its words untrue. Nor does it go where its words have the count of
   days there was to that visit or end as it fell due, or from it, beside a word for days, hours or weeks. That is asked
   wherever each stands, so words that count something else are now and then held back too: one not sent costs less than
   one that tells somebody the wrong day. A day to choose ("pick a day"), or any day ("every day"), is none counted.
   One day off, though, any other "day" is taken for the count with no number by it, and in Hindi "एक" with "दिन" is.
   One that waits is let go, not sent, once a message about their visit is due behind it, so a promotion never holds back
   or loses a reminder.

### What follows a call

10. **A call ends once it can ring nobody any more** (`src/domain/calls/ending-calls.ts`): the last hours for one, its own
    cut to those in Settings, are over before its longest is, or its next try would come after them. One come to with no
    hour left ends at once. It comes to what it would have at the end of its longest, so only the time changes: what is
    behind it goes in the evening, not at 11 pm or 4 am, and our own reminder with it. A visit moved later still has its
    call. One under way goes on.
11. **A message right after such a call may not go "At once" where the call follows a wait in days with no time,** as none
    may right after that wait: somebody who may not be called is past the call at midnight. The draft sets it to the
    reminder hour.

### Serving them

12. **Each flow ops made is served alone.** An error in one is logged with its ID, the others are served and their
    messages queued, and the job then fails, so the fault is still told.
13. **A flow going off tries twice to enter whoever had come,** as nothing takes them later where their day is worked out.
14. **More days ahead, once ops raise them, bring forward whoever had not come by the days before.** Their day would fall
    before the change itself, where no look finds it and a flow begun since leaves them out, so they come as ops change
    the figure. The figure it was is read from the activity log.
15. **Whoever is at steps of ops' own comes to their end,** in a flow they made and after a message that goes at once,
    which is walked from as a flow is from its start. A wait from a message or call their way led round counts from when
    they first came to it, kept as a step of the run, and a message come to by a way out is due where the wait before it
    has no time for them. A wait whose time had gone by as they started holds nobody, and still says when it is too late:
    nothing that goes until the visit goes after it, nor "that day only" on another day. A wait for a visit
    that a way out leads someone with none to is refused at publishing.

## Alternatives

- **Holding the message until the steps after it are settled:** a cancel's message would then wait on what ops wrote.
- **Refusing a promotional message outside the hours:** the client would lose it for a wait of hours.
- **Going on past one that waits, and sending it in the morning:** someone who replied, booked or left the flow in the
  night would still get it, and a wait counted from it would begin before it went.

## Consequences

- A call that waits until its hours are over at 9 pm, as one does whose number Growth never decide on, leaves that day no
  time for a promotional message behind it: one that goes that day only goes at the next opening instead.
- A message held as it is sent, not by the engine, is not counted among those waiting on the flow's page.
- When someone came to a way out is not kept, so "That day only" holds back nothing there.
- The messages written for a flow stay in the list of messages once it is deleted.
- After a rollback a flow whose newest version is of a later engine goes on by the one before, but the console cannot show
  or change it.
- Tests: `test/node/flows/made-ends.test.ts`, `test/worker/flows/making.test.ts`, `test/worker/flows/publishing.test.ts`,
  `test/worker/flows/after-visit-messages.test.ts`, `test/worker/flows/promotion-hours.test.ts`,
  `test/worker/flows/made-at-night.test.ts`, `test/worker/calls/how-late.test.ts`, `test/worker/flows/new-lead.test.ts`,
  `test/worker/flows/event-records.test.ts`, `e2e/ops/flow-making.e2e.ts`, `e2e/ops/flow-start.e2e.ts`,
  `e2e/ops/flow-actions.e2e.ts`.
