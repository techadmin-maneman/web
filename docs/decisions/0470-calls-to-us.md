# 0470. A call made to us is kept as those we place are

- Status: accepted
- Date: 2026-12-28
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md): a call need have no flow.

## Context

The five kinds of call that came ready include "Calls to us", but a row of `calls` needed a flow, a step and a version, so
there was nowhere to keep one. This is where they are kept, and all that reads them. What finds them, reads them back and
makes a lead or a task of them comes after it, and the assistant answers the main line last.

## Decision

1. **A call to us is a row of `calls` with no flow, once it is over and its person is known.** The table is made again for it.
   Whatever counts, exports, merges or erases calls does the same for both. It takes no part in the day's talks, nor in the
   rule against a wrong number, and one they hung up counts in no week.
2. **Until then it has a row in `calls_to_us`,** with the number it came from. Settled, the row stays some days with its number
   taken out, so the same news twice keeps one call. A call still to be read goes on being its caller's where they give up the
   number they rang from, and goes with them if they are erased. Somebody erased while a call has no number yet may have been
   on it, so Care have "Call not confirmed" with no name, which they close by hand and with no words kept.
3. **Care have one open task for each person and matter:** "Asked for a person", where nobody took the call, and "Problem with
   their patch", both due the same day, or by the time they asked to be called back at. A second call brings the newer note, and
   ends a snooze set before it was read. Closing the task covers only the calls kept by then. This holds for the calls we place too.
   An ask from before the lapse days stands apart: a new one is a task of its own, and does not lapse with it.
4. **A stop comes first.** One who asked not to be called has no task, whatever else they said. Somebody who asked it before
   they rang us may be called about that call.
5. **It shows where their other calls do:** on the Timeline, in their chat, as the last contact of a lead, and to the team that
   reviews its kind.

## Alternatives

- **A table of its own for calls to us:** the Timeline, reviews, weeks, export, merges and erasure would each read two.
- **A row in `calls` from the first ring:** it would need a person before anybody spoke, and somebody who hung up may be nobody's.

## Consequences

- A release from before this one reads a call to us as one of a flow that is not there: it is on no Timeline while that release runs.
- Tests: `test/node/database/migration-0338.test.ts`, `test/worker/calls/calls-to-us-kept.test.ts`,
  `test/worker/calls/erased-calls.test.ts`, `e2e/ops/client-calls-to-us.e2e.ts`.
