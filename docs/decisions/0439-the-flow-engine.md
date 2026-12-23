# 0439. The engine that sends the timed flows

- Status: accepted
- Date: 2026-12-22
- Topic: Messages and the CRM
- Amends [0436](0436-flows-as-data.md): the timed messages are sent from the rows, and waits out of order stop nothing
  (point 11); where a run stands also says when it need not be read (point 9).
- Amends [0437](0437-locked-flows.md): the engine asks consent before each message, as its point 7 says.
- Amends [0319](0319-rules-that-hold-together.md): one more rule is held, the check-in days.
- Amends [0047](0047-visit-messages.md): the reminders are written by the engine, at the same minutes.

## Context

The flows are rows ([0436](0436-flows-as-data.md)), and nothing sent from them: seven coded senders did, each with its
own query for who is due. Ops are to edit the flows, and later to have calls placed in them, so one engine has to walk any
flow. A client must notice nothing as it takes over: the same messages, in the same words, at the same minutes.

## Decision

1. **The engine sends every message that waits for a time:** After the demo, After a fit, After the second service, the
   two reminders of Visit day, Next service, Credits running out, and Own patch but for its welcome. The coded senders
   are gone, with no switch between the two.
2. **A message that goes at once is still written by the write it tells of.** Its flow describes it and the engine never
   sends it, so each kind of message has one sender.
3. **A run is one person's way through a flow** (`flow_runs`): the version it started on, what it is about, what it counts
   from, and the instant its waits count from. The same flow, subject and time counted from is one run, so entering
   twice does nothing. A run follows the person, never their number.
4. **A step is done once** (`flow_steps_done`). Its key is the run and the step, whatever kind of step it is, and a
   message is written only beside the row of its step. Two passes at once write one message.
5. **Runs start from the records, at each pass, and not from the writes,** at most 500 a pass, and only for what came about
   once the engine had the flow (`flows.begins_at`, set as the migration runs): a visit booked or moved, a visit closed, a
   patch of their own marked, the first day a service is coming due or credits are running out. It is told by when that
   was recorded, never by the visit's own start. A client from before enters as anyone does when something new happens;
   nobody is entered part-way. A visit moved ends its run and starts another; moved back, the first is opened again with
   the steps it had done.
   Those part-way are placed by hand, at a wait, with `scripts/ops/place-in-flow.ts`: every message before that wait is
   passed over, and one already sent does not go again.
6. **What went before counts, whoever wrote it.** A message of the same kind about the same subject settles its step, and
   the engine writes the kinds and subjects the coded senders wrote, so the release before sees them as its own.
7. **Each wait is judged on its own time.** A run is walked from its start at each pass, as the facts stand. A wait that
   has not come, or a message held back, hides no later wait that counts from the same moment.
8. **No due time is kept.** It is the run's instant and the wait's length, as its setting stands at the pass, so a setting
   changed needs no run mended, and one changed for an evening and put back loses nothing. For the same reason a message
   too late is not noted while its run is open.
9. **The next service's day is worked out at each pass too,** as the client's cadence may change while the run is open. Its
   runs cannot be found by the instant they were entered with. One that stands at a later wait has every step before it
   settled for good, so it is read in full only once that wait has come.
10. **Each of the cron's jobs keeps its minute and serves its own waits,** at most 20 of a kind of message a pass. The evening's lock on
    tomorrow's visits still comes before the reminders.
11. **Each kind of step that reaches a person is behind one small interface** (`src/domain/flows/step-kinds.ts`). Before
    every one, the engine reads whether they are erased, have a number, asked not to be contacted, agreed, and whether the
    hour has come where they are; the kind answers whether the step goes, is held or is let go.
12. **A message not agreed to is still written, and skipped as it is sent.** The client's app is told by that row, and what
    is once a client counts it. Asked not to be contacted holds back the messages about a patch of their own, as before:
    a client who asked it is still told of their visits. A call will stop there instead.
13. **A step may wait for a result.** It is begun, with a time by which the run goes on without one. The first result to
    come is kept; one late, given twice, or for a step not begun changes nothing.
14. **The check-in days are refused where they cross the review request on day 7:** the first after it, or the second
    before it. Days already saved so are not refused until the next save, and each check-in goes on its own day. The
    boxes keep their ranges, 1 to 14 and 2 to 90: a day saved outside its range is read as the default, which would
    change what is sent.
15. **A run ended is kept two years,** as a message sent is, then deleted with its steps
    (`src/domain/privacy/retention.ts`). A message kept longer as evidence is left with no run.

## Consequences

- **Until they are placed, a client part-way, or with a visit booked before the engine took over, has no timed message about
  it:** no reminder the evening before, no check-in, no nudge. Production takes this only with the placing done the same
  day (`docs/go-live.md`, "The timed WhatsApp flows").
- **Two of these come up later, and are placed by hand too:** a client from before whose first reminder day falls before the
  engine took over only once a reminder day or their days between services is changed, and one already due who cancels a
  visit booked before it. The runbook says when to search again. Neither reaches a client whose first visit closed, or
  first credits given, came after.
- A flow added later needs its `begins_at`: with none, nothing starts it.
- **Lengths link to four settings:** the booking days, the check-in days, the credit reminders and the own patch nudge. A
  length linked to any other has no figure, so its wait never comes: `figuresOf` (`src/domain/flows/timed.ts`) has to
  learn a new one.
- A run of Credits running out is told from another by the setting's two days. Once ops type the lengths into the flow,
  its runs need telling apart by those.
- Day 7 is the flow's own (`migrations/0314_flows.sql`) and `REVIEW_REQUEST_DAY`, held equal by a test. Once ops may edit
  that wait, the refusal has to read it from the flow.
- A flow turned off sends nothing ([0443](0443-ops-change-the-flows.md): whoever is in it finishes), and one whose version
  in force cannot be walked sends nothing and tells ops.
- An evening run of the cron reads about 130 rows more, a fixed figure, for each job's steps and for looks that find nobody
  (`scripts/lib/usage-budget.ts`).
- Erasure deletes a person's runs and their steps. The export holds them, and says of each message what became of it, not
  that its step was settled, which is as it is queued.
- **For the first kind of step that waits (a call):** no job calls `goOn` or `letGo` yet, as no flow has one, so the release
  that adds it runs both in a job, or a step never answered waits for good. A branch on a step's `answer` is never met
  until a run carries its answers (`isMet`, `src/policy/flow-walk.ts`): that release adds them.
- A run is entered and the one it takes the place of ended in two writes. Where the second is lost the old run stays open
  and sends nothing, as the time it counts from no longer stands, until its moment closes it.
- Rolling back needs nothing at the time: the release before reads the messages, and does not know of the two tables. For the
  same reason a client merged while it runs leaves their runs on the record let go, so those are moved to the one kept before
  the engine is released again (`docs/runbook/tryon-and-whatsapp.md`, "Rolling back a release of the flows").
- Tests: `test/node/flows/walk.test.ts`, `test/node/flows/flow-times.test.ts`, those in `test/worker/flows/`, and the
  coded senders' own, their expectations unchanged.
