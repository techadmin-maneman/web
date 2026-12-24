# 0443. Ops write messages and calls of their own, and the server holds each to its consent

- Status: accepted
- Date: 2026-12-23
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md): an engine 3, for a version with a message ops wrote or a call that says a
  first name, and calls of every version from engine 2 on are looked at
- Amends [0442](0442-new-wording-goes-to-whatsapp.md): the words kept there may be those of a message the code has no
  text for, which has none before them to go out in

## Context

A flow could send only the messages the code holds, and place a call only in the words of its version. Ops are to add
both from the console. A message the code does not know could reach someone who never agreed to its kind, go out with no
button to stop it, or say a detail there is nothing for. WhatsApp may file as promotional what ops called a visit's.

## Decision

1. **Ops choose what a message is, and never its consent.** `flow_messages` holds each one's name and its kind, about a
   visit or promotional. One function gives the consent from the kind (`consentOfOwn`), and another WhatsApp's category
   (`categoryOfOwn`). No column holds a consent, and a request that names one is refused.
2. **The kind is asked at saving, at publishing and at sending.** Words are saved under their kind's category.
   Publishing refuses words filed as another kind, or not passed by WhatsApp in both languages, and a promotional
   message with no stop button. Sending asks all of it again, and the person's latest consent. So words WhatsApp files
   as marketing never go under a visit's consent, whatever ops chose.
3. **Its words are versions in `message_wordings`,** by its ID, and go to WhatsApp as any new words do (ADR 0442). It has
   no others to fall back on, so with none passed it is not sent, and the only words it has cannot be given up. A change
   of kind lets every version go, those going out too, and starts a draft of the newest: the category is the version's.
   So it is refused while a flow that is on sends the message, or someone is still in a version of one that does.
4. **The words may say three details,** by fixed numbers: the first name, the visit's day where the flow is about a
   visit, and the booking link. The link is kept as the address itself, as it is the same for everyone and WhatsApp
   refuses a text that ends on a detail, and nothing but punctuation may stand against it. A message whose words say a
   detail there is nothing for is not sent. The visit's day is asked of every flow that sends the message, as its words
   are saved, approved or gone back to, and as a flow is published. Publishing counts the words going out and any
   approved since that WhatsApp may still pass, not those they replaced. A flow a cancelled visit starts is about that
   visit.
5. **One link button at most, to the booking page, with ops' own label.** The server adds the stop button to a
   promotional message, and a request never names it.
6. **A message goes only from a flow.** Its row in `outbound_messages` has one kind for all of them, `flow_message`, and
   names its run and step. The sender finds the message through those, so one whose flow or step is off, or no longer
   sends it, is not sent. "Once" is told by the step in its flow, not by the kind they share. The app is told of none.
   Nothing reads what its words say, so one of ops' own is held, as it is sent, to all that held its step
   (`src/domain/flows/still-goes.ts`): the engine reads its run again and asks whether it would do that step now, by its
   place, its waits, its checks and how late it may go. What it is about must still stand. A visit moved within its day is
   judged by its new time, and one moved off it is not. A reminder of free visits running out is judged by the days ops
   have set since. A message on a path aside does not go once something has come that takes the person back from there,
   as a client no longer lost. Only the reminder hour is not asked again. So it can be held back where the code's own
   message, which checks its words, still goes, as a thank-you three days late; never the other way.
7. **A copy of one of the code's messages has words of its own and is otherwise that message:** its kind, its details, its
   consent, its stop link and what counts as sent once. Its kind cannot be changed. Where WhatsApp has passed the first's
   words in both languages, the copy goes in them at once, under the first's name there (`sent_as`). One written from a
   visit is refused in a flow that starts from none, or only from cancelled ones.
8. **A call's words are versions too** (`call_wordings`), by flow and step: the script in both languages, what to find
   out, the tries, the hours apart and the longest wait. One approval of ours covers them all, and no one else is asked.
   Publishing refuses a call step that is not an approved version, word for word, and one with new words still to
   approve, in a flow ops made ([0445](0445-what-starts-a-flow.md)) as in one of the code's. The step keeps a copy, so what is placed never depends on the table: approving puts the words in the flow's
   draft, and going back puts earlier approved ones there, and clients hear either once the flow is published. A call
   whose script says a first name is not placed to someone with none. **A test rings one of the team,** by the mobile on
   their staff record and in approved words alone. It has no row in `calls`, so it is in no client's record or limit, and
   the activity log tells who tried which words on whom, without the number.
9. **A version with either needs engine 3** (`engineFor`): the release before cannot send a message ops wrote, and would
   say "{{1}}" aloud. It passes over that version, as ADR 0441 has it.
10. **Words WhatsApp ends while a flow is on are told to ops,** by the alert a flow that is not all going has already
    (`flow_stopped`), for the version in force and any before it that someone is still in. It closes once the words pass.
11. **Its words go to WhatsApp once approved in the console,** in the drawer the code's messages have, where the
    environment submits them (ADR 0442, points 2 and 9).

## Consequences

- After a rollback the flow goes on in the newest version the older release can run. A message ops wrote that is already
  queued makes that release's sender fail, and is not sent. **A call already waiting is placed, and says "{{1}}" as it
  stands,** so each flow that holds one is switched off before such a rollback ([calls.md](../runbook/calls.md)). The
  provider's setting would not do: it is part of a release, so the older one brings its own.
- Where the step of ops' message has an ID of its own, someone who had it can be sent the code's message it replaced after
  a rollback. Forward again, a message the older release queued and had not sent is skipped where its step now sends one
  of ops', and the step reads as sent ([tryon-and-whatsapp.md](../runbook/tryon-and-whatsapp.md)).
- A queued copy goes in the code's words, even with its flow off, where its run was let go of by a merge or its step is no
  longer in the version its run is on: it is the code's message by its kind, and nothing says it was ever a copy.
- The calling provider is given the first name where a script says it, with the number ([erasure.md](../runbook/erasure.md)).
- Consent is read just before a send is claimed, as for every message: a STOP in the moment between the two is not seen.
- The bridge sends none of them, as it sends no words but the code's.
- Whatever publishes a flow must ask `publishWordProblems` beside `publishProblems`, as `faultsNow` does for the one route
  that does ([0444](0444-ops-change-the-flows.md)).
- The API is `/api/flow-messages`, `/api/message-words` and `/api/flows/{flow}/calls/{step}/words`. The console
  changes the words of a message or a call already in a flow; it has no screen yet to write or copy a message, nor to
  add a call.
- One more read for every message a flow sends, and none for any other.
- Tests: `test/node/policy/own-messages.test.ts`, `test/node/policy/call-words.test.ts`,
  `test/worker/messages/own-messages.test.ts`, `test/worker/messages/own-messages-at-whatsapp.test.ts`,
  `test/worker/messages/own-messages-routes.test.ts`, `test/worker/flows/own-sends.test.ts`, `test/worker/flows/still-goes.test.ts`,
  `test/worker/flows/own-steps.test.ts`, `test/worker/flows/own-people.test.ts`,
  `test/worker/flows/call-wordings.test.ts`, `test/worker/calls/placing-calls.test.ts`
