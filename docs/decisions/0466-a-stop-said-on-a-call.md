# 0466. A stop said on a call leaves a booked visit's messages

- Status: accepted
- Date: 2026-12-27
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md), point 7: what a stop said on a call ends.

## Context

A stop said on a call took back both WhatsApp consents, as a STOP written on WhatsApp does. Whoever had a visit booked then
heard nothing of it: no reminder, no word of a move, none that the technician had arrived.

## Decision

1. **It ends our calls, offers, launch alerts and follow-ups, and not the messages of a visit that is booked,** before it or since. What
   needs no consent goes as ever: money, safety, and an answer they asked for.
2. **It records a no to launch messages, given before or not, and leaves the yes to visit messages as it stands.** So nobody is offered to
   Growth to call for never having answered about launches.
3. **Every other message under the visits consent is held to it in the write that claims the message to send**
   (`src/domain/messages/send-claim.ts`), whether a flow wrote it or not. Which those are is the list a call not read yet goes by
   (`src/config/message-kinds.ts`). It stands until a yes to visit messages given after it.
4. **A yes typed on the site with a number nobody had proved ends no stop,** as anyone may type it: its row says so (`consents.typed`), and it
   is not counted, whatever is booked since. Nor does such a form take the visit's messages away. A code that proves the number within a
   day records the yes as theirs, and one given signed in to the app counts, for a lead as for a client. Our calls to a lead stay stopped by it.
5. **A STOP on WhatsApp, and a word to staff, take back both consents, as before.**

## Alternatives

- **Taking the consent back and letting a visit's messages go without it:** the record would then say no where we go on writing.
- **A purpose of its own for a visit's messages:** its CHECK would mean rebuilding the legal record.

## Consequences

- The app shows "About my visits and issues" on after such a stop. Turned off and on again, it is a yes given after it.
- Tests: `test/worker/messages/said-stop-on-a-call.test.ts`, `test/worker/messages/call-stops.test.ts`,
  `test/worker/flows/held-by-call.test.ts`.
