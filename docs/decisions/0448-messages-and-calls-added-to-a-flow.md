# 0448. Ops add a message or a call of their own to a flow

- Status: accepted
- Date: 2026-12-24
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md): a call may have a name, and shows the hours it can really go.
- Amends [0444](0444-ops-change-the-flows.md): a message ops wrote and a call with no words yet may be added; what ops
  publish is of engine 6.

## Context

Ops could write a message or a call's words ([0443](0443-messages-and-calls-ops-write.md)), but no flow took one: an edit
was refused any text the flow did not have. The two now stand side by side in a flow's add menu.

## Decision

1. **The words are kept first, then the step.** The form sends both, one after the other. Where the step is refused, the
   same words are not kept again on the next press. Words changed since are kept anew: the first are in no flow, so they
   reach nobody. Where no answer came but the step landed, the next press counts it as added; if anything typed has
   changed since, the form says it is in the flow already and sends nothing.
2. **A draft may hold what nobody can get yet:** a message ops wrote, or a call that says nothing. Any other text the
   flow did not have is still refused. Approving a call's words writes them into its step.
3. **Publishing is what holds them back.** It is refused until WhatsApp has passed a new message in both languages and
   someone has approved a new call's words, and, for a flow with a call not switched off, until calls are switched on.
4. **A message's consent follows from its kind** and is never sent by the page.
5. **A call may have a name**, for its card and for telling two calls apart. Nobody rung hears it. A release that does not
   know the name cannot read it, so a version published from now on is of engine 6, which the release before passes over.
6. **A call added has an ID made at random.** Counted from the flow, two people adding at once would share one row of
   words.
7. **A call shows its own hours cut to those in Settings**, as the engine places it; "outside call hours" where the two
   never meet.
8. **A branch may ask a call's results at once, and its answers once its words are approved**, as only then does the flow
   hold them.
9. **A wait in days may have a time, from 9 am to 9 pm.** A message right after one may then go at once, not from the
   reminder hour. A wait with none ends as its day begins, as before.
10. **A message at once never goes in the night because a wait's time had passed already.** A visit booked, or brought
    forward, at 11:30 pm is past a wait for 10 am the day before, and its message would go a minute later. It goes at
    once from 9 am to 9 pm, and at night as those hours open (`src/policy/flow-night.ts`). One whose time comes as it
    should goes then. A time over an hour old counts as passed, an hour being the longest between two looks at a flow;
    so does one before the visit was booked or the step before was done. A wait in hours is as it was.

## Consequences

- A draft holding a named call cannot be read by the release before. Going back to that release means discarding the
  draft first.
- How a step is walked does not change, and point 10 reads only waits with a time of day, which no flow of today has, so
  the flows there are send what they sent.
- Ops see nothing of point 10. A message kept until morning may then be too late to go, where it is set to go that day
  alone.
- A visit brought forward between 9 and 10 pm, past a time less than an hour old, still has its message at once.
- Tests: `test/worker/flows/made-at-night.test.ts` and `test/node/flows/night.test.ts` (point 10),
  `test/worker/flows/new-lead.test.ts` (a whole flow written, approved, published and walked),
  `test/node/flows/flow-edits.test.ts`, `test/node/flows/flow-checks.test.ts`, `e2e/ops/flow-new-steps.e2e.ts`.
