# 0441. Calls in the flows, and versions a release cannot run

- Status: accepted; points 4, 5 and 9 amended by [0457](0457-an-agent-for-each-kind-of-call.md), point 7 by [0466](0466-a-stop-said-on-a-call.md)
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0440](0440-flows-move-by-events.md): which version a release goes by, and how a run is kept for the release
  before (point 10).

## Context

A flow is to place calls beside its messages. The release before this one stops a whole flow whose newest version it
cannot read, and stands still at a step it cannot run, so a version with a call would silence its flow after a rollback,
which production makes by itself.

A call differs from a message in three ways. It can only be taken back before it is placed. Its result comes minutes
later, from somebody else's system, and may never come. And whoever places it will change: the owner starts with one
provider and may move to another.

## Decision

1. **A version says what a release must be able to do to run it** (`flow_versions.engine`): 1 is messages, waits, checks
   and fall-offs, 2 calls as well. A release goes by the newest version in force that it can run and passes over any
   other. `live_at` says when a version came into force; `in_force_at`, which the release before reads, has a date only
   where the engine is 1. Whoever publishes a version writes all three.
2. **A run on a version the release before cannot run keeps its place apart** (`on_version`, `on_step`, `on_left`). What
   that release reads is the newest version it can run, and no step, so it goes on from the first step past all that was
   done, and sends no message twice. This release, once back, goes on from the place kept.
3. **A release that meets a run on a version past it does the same by itself,** so a later engine needs no more columns.
4. **One interface, and our own words behind it** (`src/providers/calling/`): place, stop, read. Results, answers, hours
   and scripts are ours (`src/policy/calls.ts`), so a change of provider is one file and one setting. The same tests run
   on two of them, one made up. A status of theirs we do not know is no result: read as an end, it could have them rung
   twice.
5. **A call is one row whatever its tries** (`calls`); how many, how far apart and in which hours are the step's own, from 9 am to 9 pm at the widest. The
   job that runs each minute makes it, and claims it before the provider is asked. An answer lost on the way leaves it claimed: it is never placed again, and Care are asked to call.
   While a try is under way, the Timeline tells of the one before.
6. **The webhook is believed only for there being news.** It proves itself by our token, and the call is then read back
   from the provider. A call no webhook tells of is read on a timer.
7. **Whether they may be called stands beside the message consents.** They may unless a `call_stops` row is newer than
   their last yes to `contact` given inside WhatsApp, where the number is theirs for certain: the site's waitlist takes
   any number typed, so a yes there never undoes a stop. A STOP on WhatsApp, a word to staff and a word on a call each stop calls and messages.
   Care's tick that they asked not to be called about their patch stops the assistant's calls too, until Care take it off:
   no yes of theirs ends it.
   Both rules, the hours and where the run stands are asked again as the call is claimed. Whoever had sent STOP or told
   staff before the table was there has a row from then.
8. **The number is read as the call is placed,** and `calls` keeps none, so a changed number moves nothing.
9. **An assistant's call is not a logged contact.** It clears no waiting chat and closes no task. Someone who asked for a
   person, and a call nobody can confirm, are each a task for Care, which a logged call that reached them closes. The second is on the Timeline as not confirmed
   by the task's own rule, until a result comes. A call they answered whose result nobody can tell opens that same task:
   it may have been a wish not to be called, so no other call goes to them until Care have reached them.
10. **No recording is kept.** The transcript has a route of its own, for those who may read that person's chats, and is
    never in the Timeline's answer.
11. **An erasure takes the calls at once, and Care finish the provider's copy by hand.** A call still with the provider is
    stopped. The task the erasure opens names each try, by the provider's ID or by our reference, for the provider's API
    has no way to delete one call.

12. **What calls off a call already planned is a fall-off,** or its run standing no more. The checks that led to it are
    not asked again, where those before a message held for its hour are: a call may have had a try by then. So a version
    that calls must hold a place (`falls`), and what should call one off, a fit booked, is a fall-off of its path.

## Alternatives

- **Trying a call again when its placing is not confirmed,** as a message is: the person may be called twice in a minute.
- **Calls as `lead_contacts` rows:** one that reached them would clear a chat they still wait on.
- **A purpose of its own in `consents`:** its CHECK would mean rebuilding the legal record, and the release before does not
  know a new purpose.

## Consequences

- Nobody is called until `CALLING_PROVIDER` names a provider ([the runbook](../runbook/calls.md)). On staging only the
  numbers in `CALLING_ALLOWLIST` are.
- Changing provider with calls open leaves each of those to Care.
- Tests: `test/worker/flows/release-before.test.ts`, `test/worker/flows/switch.test.ts`, `test/worker/calls/`,
  `test/worker/messages/stop-messages.test.ts`, `test/worker/ops/client-calls.test.ts`.
