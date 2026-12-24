# 0445. What starts a flow, and who it is for

- Status: accepted
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0439](0439-the-flow-engine.md): how often one person is promoted to (points 18 to 21).
- Amends [0441](0441-calls-in-the-flows.md): when a call is dropped, and when Care's no-calls tick ends (points 11 to 17).
- Amends [0444](0444-ops-change-the-flows.md): what ops publish is of engine 5.

## Context

Each flow a release brought starts from code written for it alone. Ops are to make flows of their own, so a start has to
be something they choose. Two flows may then start from one thing, and one person may be in several at once: called and
promoted to by each.

## Decision

### Starts

1. A flow ops made (`flows.made_at`) starts from the records themselves, read by when they were made, not from a trigger
   for each. Each minute looks an hour back; one minute of each hour looks 48 hours back, for a record written late. One
   job serves these flows and places every flow's calls, as a job of its own would cost each minute two statements.
2. Any of 32 events may start one, and a flow may have several. Sign-in codes and requests about someone's data may not.
3. Nobody is taken from before a flow's first publish (`flows.begins_at`), nor, for a start added later, from before the
   version that added it.
4. Each start says how often: every time, anew (the run before ends), once a subject, or once a person. One that is once
   a person takes nobody who has been in the flow, whichever of its starts they came by. Of two at one moment, the one
   that is taken every time counts first.
5. Four events have no record but today's message: a try-on done, an area opened, a site's booking answered, a booking
   given back. Only a message no flow sent counts. Once a flow sends one of these itself, that start needs another record.
   A refund counts from when Razorpay says it was made, not when it was asked for, and "a friend is fitted" from the
   grant (`referral_attributions.granted_at`, empty for grants older than it, which start nothing).
6. "A service is due" and "free visits end" come with a day: read once an hour, from the national reminder hour.
7. Everything a flow is only for must be so, asked as the person stands at each look. One the engine cannot answer is so
   of nobody.

### Two flows with one start

8. Two flows share a start where both are on with one event, unless what they are only for can never be true of one
   person. Whoever publishes the second, or switches it on again, says of each other flow whether it stays on. Payments,
   Sign-in code and Account are always on, so nothing is asked of those, nor of two flows a release brought.
9. One write does both, and does nothing where any other flow was switched or published since the page was read. Whoever
   started the flow switched off before that moment is in it and finishes (`flows.takes_until`); from then on they are in
   the other alone: a visit moved then starts the flow that is on, and whoever the one switched off still holds finishes
   what they are in. Where the flow that is on does not take that visit, having no such start or not being for them, one
   a release brought still does while it holds them, so that they are reminded: a visit it holds is entered for its new
   time as soon as it is moved, however far on that is, as by then its first run would have closed. One already reminded
   of that it waits for nothing more of is held no longer.
   A visit moved again stays with the flow of ops' own that holds it while that flow's reminder of it, by a wait of days
   before the visit, is still to come, though that one starts once a visit or is off by then, whichever flow is on. One
   past that wait, though a wait of hours before the visit is ahead, or whose waits count from something else or lead to
   no reminder, tells of no new day, so the flow that is on takes the move; and so it does where the other's run has
   ended without telling of the new time, or its reminder of that was refused.
   What tells of a visit is the reminder itself, or a message of ops' own that is not promotional: a review asked for, an
   invite to refer or a check-in is another message, though it goes the evening before.
   A visit is reminded of once an evening: a message by a wait of days before the visit gives way to another flow's, but
   only to one that reaches the client, about the same visit on the same day. While the other is still queued it waits,
   and so it does for five minutes after WhatsApp took it, unless its delivery comes first, as WhatsApp may refuse it yet;
   once that has gone it is dropped; where that was refused or skipped it goes. One refused later than that is Care's to
   tell. One sent of the day the visit stood on before holds back nothing of the new day. The reminder itself
   (`visit_reminder`) counts whatever wait leads to it, and goes once though ops keep both flows on; any other message by
   a wait of hours before the visit is no such reminder, so two flows may each send one. Where ops keep both flows on each
   says its own of the rest. A message refused in the one flow that has a visit is told to Care, as in any flow.
   A flow of ops' own that starts anew as a visit is moved counts its own earlier run too, by the same step. A promotional
   message is no reminder: it neither counts as another flow's reminder nor gives way to one, and has the day's limit. One
   of the code's messages, whatever it says, gives way to the same one of another flow's that evening.
   As a message ops wrote is sent, it is dropped where a later run of its flow about the same thing has said it since, and
   where the visit it is about is called off by then, unless its step is one the flow comes to by that: a fall-off, or the
   way a check before it takes where the visit was called off, and every later check of the same takes then. A flow that
   starts from a visit cancelled, a client not home, or a ruling on either is of a visit that did not happen, so nothing
   of it is dropped for that. The code's messages in a flow of ops' own are dropped so too.
   A visit that takes another's place, as a late move makes, is the same visit: one reminder of the old holds the new. So
   the first is not called off, whatever its row says: in a flow of ops' own its run ends and says nothing more, and the
   new one starts the flow as a visit moved. Where the flow does not start by that, as one that takes a person once,
   starts by bookings alone or is off, the run of a visit booked or moved goes on about the new one, as it does where a
   visit is moved in time.
   A flow switched on again takes whoever started meanwhile, one of ops' own up to 48 hours back, but for those another
   flow took: those in a run of it by the same start, whatever starts it had when (`flows.had_by`). Whoever no other took
   is taken. A service due and free visits ending have a day that is worked out and moves with ops' figures, so for those
   it is when the other flow took them that counts; as one flow takes over from another, whoever the first has by such a
   day stays its own, though it went off before the other was published; and a flow that is off takes nobody by such a
   day, as whoever had come was entered as it went off. One stopped as it goes off takes nobody told of late.
   The moment is that of ops' request. Where a pass enters someone into a flow going off after it, the write is refused
   and ops press again, so nobody is in both.
10. A flow never published has no version in force and can be deleted. One that was published is only ever switched off,
    as people have been in it.

### Replies and calls

11. A reply is words of theirs, or Talk to us, in any chat of theirs. For a fall-off it counts since the run's last message
    that went, or since they entered the flow where none has; for a check, since that step's message.
12. A reply stops a call not yet placed, in a flow that has a reply among what takes someone out of it. Words count from ten minutes before it was placed, as a message may be told of
    late. One already ringing goes on.
13. Ops set when calls are placed (`call_hours`), from 9 am to 9 pm at the widest, and how many conversations a day the
    assistant has with one person across all flows (`person_limits.talks`, 1 to 5, 1 to begin with). A try nobody answered
    is not counted there, nor a wrong number. Those nobody answered have a limit of their own (`person_limits.unanswered`,
    1 to 5, 3 to begin with): a call over it waits for the next day, or comes to no answer where its step's longest wait
    ends first; one with no word of it yet counts as one of them. A call that can never go is refused at publishing: its
    own hours never meet `call_hours`, or the wait before it ends the day before the visit once those are over. Where the
    setting changes later, ops are alerted (`flow_hours:<flow>`) with how many are in the flow before that call, those
    left in one that is off or on an older version among them, until it can go or nobody is left.
14. A wrong number is not rung again by any flow until the number changes.
15. A call after a wait that came on an earlier day than the visit is never placed on the visit's day, though the wait's
    way for a time already gone leads to it too; any other call ahead of a visit, never after it starts. It is held to the time the visit had then (`flow_steps_done.ahead_of`):
    placed, or left ringing, only while the visit is booked for that time. In a flow of ops' own, whoever waits for a call
    whose visit is moved goes back to the wait before it, so the call comes the day before the new date; moved to a day
    that leaves it no moment, it is held for the time it was, in case the visit is moved back. Whoever went on without a
    call, as their visit's day left it no time, goes back to that wait too once the visit is moved to a day that does,
    though they had come to the flow's end: not where they were taken out of it, it is off, or the move starts it again.
    What they were sent since is not sent twice. A visit moved after they were rung about it brings nobody back.
    The checks between a wait and a call are asked from the last step done, so a reminder that went does not lead past it.
16. A day's wait for a call's result is 24 hours. A call is asked about for three days.
17. Care's no-calls tick ends at the client's first fit too (0441 point 7 said only when Care take it off).

### Promotional messages

18. Ops set how many a person gets in a day, across every flow (`person_limits.promotions`, 1 to 5, 1 to begin with). The
    kinds are those WhatsApp files as marketing that a flow sends, with the messages ops wrote and say are promotional
    ([0443](0443-messages-and-calls-ops-write.md)). The own-patch welcome is never held, but counts.
    Growth's cohort messages do not.
19. A day is the date in India, of when a message went. One still waiting to go counts the day after too, and
    another then waits until that has gone or been refused.
20. One over the limit is dropped as it comes up: its step is settled as not sent, no message is written, and the run
    goes on.
21. The write holds the limit as well as the look, so two passes at once send one; the other is dropped at the next look.

### Waits

22. A wait in days may end at a time of day, from 9 am to 9 pm in India. One outside those hours is refused as a draft is
    saved and as it is published; one already stored is run at the nearest hour within them, not stopped.
23. A draft of a flow ops made is held to an edit's limits on size, names, longest waits and messages at night
    ([0444](0444-ops-change-the-flows.md)); its starts, whom it is for and its words are theirs to change.

## Consequences

- Two promotional messages due to one person on one evening: the second no longer goes. Nothing else a client is sent
  today changes.
- A start by day may come up to an hour late, and a city's own reminder hour is not used for it.
- A new event needs its record's SQL (`src/domain/flows/event-records.ts`) and an index on its time. Leaving either out
  fails the typecheck or the plan test.
- What ops publish is of engine 5, as it may use a reply or a time of day: the release before, which runs up to 4
  ([0444](0444-ops-change-the-flows.md), point 6), passes over it, as 0441 point 1 has it.
- That release knows no flow ops made: it starts nobody in one, moves nobody in one, and skips a message of one that was
  queued.
