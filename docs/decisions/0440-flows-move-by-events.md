# 0440. Clients move through a flow as things change

- Status: accepted
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0436](0436-flows-as-data.md): a path has fall-offs, which take the place of `unless` and `leaves` (points 9 and
  10); a version is in force by a date of its own (point 1).
- Amends [0439](0439-the-flow-engine.md): a run holds a place and goes on from there, not from its start (points 7 and
  9).

## Context

The engine ([0439](0439-the-flow-engine.md)) walks each run from its first step at each hourly pass, and holds a message
back by conditions of its own, asked again unseen. So nobody can say where a client stands, and the flow drawn does not
show all that decides what they get. Seven of the seventeen flows depend on it: After the demo, After a fit, After the
second service, Visit day, Next service, Own hair patch and Free service visits running out.

## Decision

1. **A run holds a place** (`flow_runs`): the step it stands at, since when, and the step a fall-off took it from. What it
   has sent is in `flow_steps_done`, as before. It goes on from where it stands: past a wait that has come, down the path
   a check gives it, past a message that went or is too late.
2. **A path has fall-offs, and so has a flow as a whole.** Each names what may happen while a client is on the path, and
   where they then go: a step, a check, the end, or back to where they were. A check led to is asked afresh. A path only
   a fall-off leads to is an aside, such as "Lost" after a demo.
3. **Where they were is the check above the step they left,** the innermost one, asked again; the step itself where none is above it.
   So a demo marked lost and put right goes on with the messages still to come, and with none twice.
4. **A fall-off is asked of the facts as they stand, and a change only says whom to look at** (`src/policy/flow-changes.ts`).
   A change told twice, late or out of order moves nobody who should not move. Each fall-off is used once a look, so a
   look ends.
5. **The database tells the flows of a change, in the write that makes it.** A trigger on each table a flow asks about
   writes a row in `flow_events`, and only for a person with a run open. No code that writes such a row can forget to.
   Two things are not told so, as a row a trigger writes counts among those its statement changed:
   - a custom order called off, whose code asks for exactly one, tells the flows itself (`src/domain/purchasing/order-told.ts`);
   - free visits granted, whose flow starts from the grant and finds it at its own pass.
6. **Each minute moves those something was told of, and once a day everyone is looked at** (`src/domain/flows/moving.ts`),
   which finds a change nobody told of. A minute takes at most 200 changes, and with none it reads an empty table and
   nothing more, however many clients there are.
7. **That minute sends nothing.** Messages go from their own jobs at their own minutes, which ask the fall-offs again
   before each. So no message changes its hour, and the evening's lock on tomorrow's visits still comes before the
   reminders.
8. **A pass writes only for a run that stands where it was read, with nothing new told of the client since.** Otherwise it
   writes nothing, and the next pass reads them again. A change is kept a minute after it is looked at, to hold back a
   pass that had read them before it.
9. **A run finishes on the version it started,** and both walks stay: a version with `falls`, even none, is walked by place
   (`src/policy/flow-place.ts`), and one without from its start (`src/policy/flow-walk.ts`). `unless` and `leaves` are
   refused beside `falls`. The first walk goes once no run is on such a version.
10. **A version comes into force by `in_force_at`.** The release before reads `published_at` alone and cannot read a flow
    with fall-offs, so the seven new versions have no `published_at` and it goes on with the version before. The API's
    `published_at` is `in_force_at`. A run on one of them keeps that in `flow_runs.walked_version`, with `version` the
    newest the release before can read. So a rollback, which production makes by itself, silences nobody and has no step
    to do for the messages: that release goes on with each run by the version before, and this one, once back, by its own.
11. **Each message's step keeps its ID in both versions,** so what a run has sent is known whichever way it is walked.
12. **The seven new versions send what the old ones do** to the same clients, by test, but for what is under Consequences.
    Two waits are set so that this holds:
    - the way back in Own hair patch closes one day after the nudge's setting, which is four days after the welcome as
      it comes: a plain four would close it before the nudge once the setting is four or more;
    - Free service visits running out ends as the visits do, not at the start of that day, or a visit given back on the
      last day would bring no reminder.
13. **A merge is a change told of the record kept,** whose runs are then looked at. A new number changes no place, as a run
    follows the person. An erasure deletes what was told of them with their runs.
14. **A flow switched off closes its runs once their moment is past,** at the day's look, so they are deleted two years later as
    any other. It moves nobody ([0444](0444-ops-change-the-flows.md): whoever is in it finishes).
15. **A run that stands at a message has the checks since the wait before it asked again** at each look, as what they found
    may have changed while it waited for its hour. So a fall-off that leads straight to a message does not send it where
    the check above that message says no: a fall-off is best led to the check.
16. **A run superseded loses its place.** Opened again, as for a visit moved and moved back, it begins at the first step
    and passes what it had done.
17. **A step only a wait's `if_past` leads to has that wait asked again.** A free visit used up and then given back was
    there before the first reminder's day after all, so that reminder goes.

## Consequences

- **A client who agrees to hear of launches within the week after a demo now gets the nudges still to come.** Before, each was
  let go at its hour, and agreeing later brought none.
- **After a demo, the nudges to book a fit ask whether a client wears a patch of their own now,** where the version before
  asks whether the welcome to it ever went. So one welcomed whose mark is taken back is nudged from then on, and one marked
  and never welcomed is not nudged while they wear it. This is on purpose: the path is drawn and approved as one for whoever
  wears their own patch now.
- Someone who has not agreed and books a first fit stays on that path, whose one fall-off is agreeing. Nothing is sent to
  them there, and the check a week after the demo asks again.
- **With check-in days other than ours, 2 and 21, a message can be lost or come later:** a run loses one whose day comes
  before the wait it stands at. A first check-in after day 7 drops the review request, a second before day 7 drops a message too,
  and a second on day 7 goes an hour after the review. The console refuses the first two as they are saved, and lists
  those already saved as a problem of the flow ([0439](0439-the-flow-engine.md), point 14).
- `Source.waits` (`src/domain/flows/pass.ts`) keeps the order that says which wait a message is judged by: the first in the
  list that leads to it with no wait between. A wait added to a flow is put there in its place.
- **A new fact a flow asks about needs its trigger.** `test/node/flows/told.test.ts` fails for a table a flow reads and no
  trigger watches.
- **A write that counts its rows exactly must not be on a table with such a trigger,** or must count by `RETURNING`: the count
  has the trigger's row in it. None is today, and the same test holds it.
  It reads one file at a time: a count added up in one file of a write made by a function in another is not seen by it,
  and is for the review to find.
- While it is rolled back, the API's read of the flows gives each new version as a draft it cannot read. No page shows it,
  and nothing is sent from it.
- The release before does not clear `flow_events`. Its rows wait, those of a client erased meanwhile included, until this
  release is back. They hold the record's ID, the kind of change and when, and nothing else about them. The runbook has
  the query that deletes an erased client's.
- The export leaves out `flow_events` and where a run stands: what a client was sent is in it already.
- Tests: `test/node/flows/both-versions.test.ts`, `test/node/flows/place.test.ts`, `test/node/flows/told.test.ts`,
  `test/node/flows/runbook-queries.test.ts`, `test/worker/flows/moving.test.ts` and `test/worker/flows/any-place.test.ts`.
