# 0444. Ops change the flows

- Status: accepted
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0439](0439-the-flow-engine.md): a flow turned off, the settings its lengths link to, how runs are told apart
- Amends [0440](0440-flows-move-by-events.md), point 14
- Amends [0443](0443-messages-and-calls-ops-write.md), point 6, on a flow that is off

## Context

The flows are rows, but only a release could change them. Ops are to change when a message goes and who gets it without
one, and a mistake must neither send anything nor lose anyone who is part-way.

## Decision

1. **A change goes to a draft, never to a send.** A flow has at most one: a version with no `live_at`, numbered one past
   the highest. A later release's migration must number its version from the rows for the same reason, never by hand.
2. **Two people cannot write over each other.** Each write names the text it was made from (`based_on`, a hash) and lands
   only while that is still the text; if not, it is refused and the page shows the flow as it now is.
3. **The server checks again as it publishes:** the waits are in order, launch messages go only to those who said yes, every
   path and fall-off leads somewhere, WhatsApp has approved every message, no message has new words still to go out
   ([0442](0442-new-wording-goes-to-whatsapp.md), point 14), and the words ops wrote in it may go out
   ([0443](0443-messages-and-calls-ops-write.md)). Nothing is published while one fails.
4. **What is locked ([0437](0437-locked-flows.md)) is held against the version in force,** at each change and again at
   publishing, and the way to a locked step is locked with it. A message that goes at once may be switched off, never
   delayed or led elsewhere.
5. **Whoever is part-way finishes on the version they started.** A start that came about before a publish is entered on the
   version before it, just before the new one goes live. The page says how many are still on an older one; its steps count
   those on the version in force alone.
6. **What ops publish is of engine 4** ([0441](0441-calls-in-the-flows.md), point 1), so the release before passes over it.
7. **A wait of any length, anywhere, is served.** The engine works out from the version which waits lead to a message, in
   place of a list kept with each sender, and a flow's runs close only after its last wait.
8. **A flow switched off takes nobody new.** Whoever is in it finishes, or is stopped there and then where ops say so, and
   those whose first wait is still to come are in it too: each is entered just before it goes off. On again, it takes
   whoever started meanwhile as well, for the messages still to come, and whom a version published while it was off would
   else pass over (point 15). None goes later than it may, nobody is entered whose run would be closed at once, and nobody
   stopped starts over. A message that goes at once is asked as it is sent. One ops wrote, queued before its flow went off,
   goes unless ops stopped whoever was in it, by the activity log, though the flow is on again by then.
9. **A wait is set in its flow and nowhere else.** The check-in days, the credit reminders, the hours to answer a move, the
   own patch nudge and the service reminder's days are gone from Settings; Find a setting leads to the step. The stored
   values stay, as the versions a release brought still link to them. "At risk after the due date" stays in Settings for
   the reports and tasks that read it, and migration 0327 puts the figure in force into Next service in its place.
10. **Only what a flow can tell may be asked in it.** Conditions and fall-offs offer the facts its engine reads of the people
    in it (`src/policy/flow-answers.ts`), and the server refuses any other.
11. **Growth at Manage changes the flows.** Clients & Care at Manage reads them, with the messages and the words of the
    calls ops write for them, and changes nothing. Clients & Care below that reads none of it.
12. **No message goes at once after a wait in days.** Such a wait is over at midnight, and nothing holds a message back at
    night, so it goes from the reminder hour. The page makes it so in the same edit, and the server refuses any other. A
    wait with a time of day of its own would lift this; none has one yet.
13. **A message whose words name a time goes only while that time holds.** "See you tomorrow" three days ahead would be
    wrong, so a draft whose wait, hour or lateness makes a message's words untrue saves with a warning and is not
    published until the words or the wait change (`src/policy/flow-timing.ts`). Words are refused as they are approved or
    gone back to where a wait in force surely denies them; where nothing says, they are let through. "Today" is true up
    to six hours from a visit, as none starts before 6 am. The sender reads the words it sends the same way and skips
    one that is late for them, whatever kind of message it is (`src/queues/send-content.ts`). All read the words
    themselves, in each language, by one list (`src/policy/time-words.ts`), so words that name no time are held to none.
14. **A run sends one kind of message once a day,** however its steps are ordered. A visit moved has a new run, so the
    reminder of the evening before is held by the visit: one an evening, whatever hour of the next day it is moved to, one
    ops wrote or the code's. Two on one path are two messages, and both go.
15. **A longer first wait takes in whoever it makes start before the flow began,** in the one batch that publishes it, so
    both land or neither; for a flow that is off, in the one that switches it on. No other publish does. It takes in
    whoever counts as started at that moment: one who counts again soon after, as a visit booked then is cancelled the
    next day, is passed over while the new first day still falls before the flow began.
16. **No run is held open past 24 months,** however long its waits.
17. **The versions with a call have an index of their own,** as the look for calls is each minute and versions add up.

## Alternatives

- **Moving whoever is part-way to the new version:** a wait made shorter would send at once to all who stand at it.
- **A lock while someone edits:** a tab left open would keep everyone else out.
- **Keeping the waits in Settings too:** two places for one figure, and the page could not say which holds.

## Consequences

- After a rollback the release before sends by the newest version a release brought, so with the old waits and steps. Of a
  flow that is off it sends nothing timed, even to whoever was finishing it; but a message that goes at once goes again,
  whether ops had switched off the message or its whole flow, as that release never asks.
- A step has no name of its own: a message's comes from the code, and an added wait or branch is called by what it does,
  as is a branch whose condition ops changed.
- Steps cannot be added to a flow whose messages go at once: the engine holds nobody there.
- Free visits still tells its runs apart by the stored setting, which nobody can change now, so a publish restarts nobody.
- `edited_by` and `published_by` are the email signed in with.
- Tests: `test/worker/flows/{drafts,draft-sends,switching,switched-off,edited-waits}.test.ts`,
  `test/node/flows/{flow-edits,flow-checks,flow-diff,flow-answers,served}.test.ts`, `e2e/ops/flow-editing.e2e.ts`.
