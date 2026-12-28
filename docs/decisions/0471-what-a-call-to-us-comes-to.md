# 0471. What was asked for on a call to us is left to somebody who sees it

- Status: accepted
- Date: 2026-12-28
- Topic: Messages and the CRM
- Amends [0470](0470-calls-to-us.md): when "Asked for a person" is due.

## Context

[0470](0470-calls-to-us.md) made the place where a call to us is kept, and all that reads it. Nothing found one yet, read it
back, or made anything of what was said on it.

## Decision

1. **The provider's own list is gone through every quarter of an hour,** a day of it at most, and the place it got to moves only
   past what was read whole. An hour without that opens an alert.
2. **A call is read back once it is over, and settled in one batch:** the call, the lead, a stop, a name and a follow-up together
   or not at all. One nobody can read for a day is Care's, as "Call not confirmed".
3. **What was said counts from the end of the call,** however late it is read, and nothing newer gives way to it.
4. **A new number that spoke becomes a lead,** by "Phone". One that hung up or was wrong does not, nor a colleague's.
5. **Who has it next is worked out in one place,** `nextOf` in `src/policy/calls-to-us.ts`: a lead's follow-up where staff would
   see one, else Care. A visit to book, move or cancel is Care's too. A call Care took leaves only a problem told.
6. **"Asked for a person" is due at the time they gave,** not hours after the call. One over 14 days off is Care's at once, as a
   task may leave the board by then.

## Alternatives

- **A follow-up for everybody:** a client's, or a lead's whose visit is booked, is on no list.
- **The allowance as for any task:** whoever asks for Friday would be rung on Monday.

## Consequences

- Nothing is found until a number is linked to the assistant, which comes after this.
- Tests: `test/node/policy/calls-to-us.test.ts`, `test/worker/calls/who-rang-us.test.ts`,
  `test/worker/calls/calls-to-us-found.test.ts`, `test/worker/calls/calls-made-to-us.test.ts`,
  `test/worker/calls/calls-left-to-whom.test.ts`, `test/worker/calls/who-has-a-call.test.ts`,
  `test/worker/calls/calls-to-us-by-chance.test.ts`, `test/worker/calls/while-they-call-us.test.ts`,
  `test/worker/calls/what-stands-since.test.ts`,
  `test/worker/jobs/calls-to-us-job.test.ts`.
