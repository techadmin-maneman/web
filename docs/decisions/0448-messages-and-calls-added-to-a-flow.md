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
   reach nobody. Where no answer came but the step landed, the next press counts it as added only where the flow holds
   that step, there, with the words last kept, as the form now reads. Otherwise the form says it is in the flow already
   and sends nothing.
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
10. **A message at once goes when its step comes,** at any hour. Nothing holds it until morning: holding it holds every
    step behind it, and a visit's reminder or a nudge good for that day alone was then never sent.

## Consequences

- A draft holding a named call cannot be read by the release before. Going back to that release means discarding the
  draft first.
- Nothing about how a step is walked or sent changes, so the flows there are send what they sent.
- Known limit: a message ops set to go at once can go in the night. It does after a visit booked or moved late, as our own
  reminder does; after a wait in hours, or for something to happen, that is over at night; after a call that rang
  nobody and ran out at night; and straight after a wait in days with no time and then a call. No flow of today does the
  last two, and none can: a flow with a call cannot be published while calls are off (point 3). Those two are to be
  settled before calls are switched on, by ending a call when no further try can be placed, not by holding the message.
- Tests: `test/worker/flows/made-at-night.test.ts` (point 10), `test/dom/ops-flow-add-drawers.test.ts` (point 1),
  `test/worker/flows/new-lead.test.ts` (a whole flow written, approved, published and walked),
  `test/node/flows/flow-edits.test.ts`, `test/node/flows/flow-checks.test.ts`, `e2e/ops/flow-new-steps.e2e.ts`.
