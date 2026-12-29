# 0446. Who our assistant may call

- Status: accepted. Amended 29 December 2026 by [0479](0479-told-of-their-own-visit.md): points 1 and 2: somebody we have already spoken to is called without asking Growth.
- Date: 2026-12-24
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md): whom a call step rings, and what a call that never went comes to.

## Context

A lead's number is typed by whoever fills in the form, so it may be somebody else's. A message to a wrong number is
ignored; a call from an assistant rings a stranger. The owner's rule: ring every number proved, and leave any other to
Growth.

## Decision

1. A call step rings a number proved by a login or a booking code, or one that wrote to us on WhatsApp: `numberProvedSql`
   in `src/domain/clients/number-checked.ts`, with no second reading of it. A visit booked for someone proves nothing, as
   ops can book one on a mistyped number. A code proves the number it was entered for, never the person: once another
   record was merged into theirs, a code kept before says no longer which number it was for, so only a chat they wrote in
   on the number they have now, or a sign-in that still stands, counts.
2. For any other number, the person waits at the step and Growth have a task, "Call this number?". Growth with Manage
   decide; the list says only the flow, the channel and that the number is not proved, and the task's drawer the rest.
3. Whether a number may be rung is asked as the step falls due and again as the call is placed, on the server
   (`src/domain/calls/who-may-be-called.ts`).
4. A yes is for the number: it holds in every flow until they ask us to stop or change it. A no is for that call alone.
5. The first answer stands. One given after it is told who was first and what they chose.
6. The wait ends by itself when the number is proved, and the call goes; or when they ask us to stop, are erased, change
   their number, are merged into another record or leave the step. The task goes with it.
7. The task closes at the last minute its call could still be placed: the call's own time, or the end of the last calling
   hours before it. Nobody deciding by then is the same as a no, a late answer rings nobody, and where the hours leave a
   call no time at all nobody is asked.
8. A call asked about that rang nobody comes to "Not called", a result of its own, which a check may send anywhere: turned
   down, passed over, given a yes or a proof too late to ring, refused by the provider each time, or dropped as they asked
   not to be called, the number proved wrong in another flow, a fall-off took them off the step, or their flow or visit
   ended. A check that reads such a call sends them by the first path that is theirs, "Not called" among them, and with
   none their run ends there: never by its way for the rest, which may say that we tried to call. It is asked from what is
   written for the call alone, not from the way they came. One they come to while the call is still to be made holds them
   until it has come to something. A step with no check between it and the call goes to them like to anyone, so its words
   must not say that we called. "Not called" never takes the call's own way for no answer, and a call rung before it was
   asked about again keeps what that try came to. A call the provider refused before anybody was asked about it still
   ends "failed".
9. Each wait is a row of `call_asks`: who was asked about, for which call, how it ended, who decided and when. It is
   erased, exported, merged and restored with the person.
10. A check of whether they were not called is of engine 7, as an older Worker cannot read that result.

## Consequences

- Growth have a task for each lead who leaves a number and does nothing else, once a flow that calls is on. Calls stay
  off until the owner switches them on.
- Someone with another record merged into theirs is asked about, though a code proved their number once: on a booking, on
  a try-on, or by a sign-in that has lapsed or was signed out. So is one who enters a booking or try-on code after the
  merge. A yes, a message from the number or a sign-in that stands ends that.
- Leads and a person's page read the same proof, so such a number is no longer proved there either.
- A flow with no call in it is unchanged.
