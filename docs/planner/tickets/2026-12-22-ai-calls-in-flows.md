# AI calls as a step in the flows, beside WhatsApp messages

- **Asked:** "We are adding AI calling as well. Ensure that the workflow will support that as well in addition to WA messages" (22 December 2026), then
  "make it service provider agnostic" (the same day; the first provider is named in the handoff, not here)
- **Area:** console, API, WhatsApp
- **Size:** L

## Means

A flow can phone a person as well as message them. A call is a step like any other: ops place it on the canvas, and the flow goes on by how the call ended. The
company that places the calls can be changed without touching a flow, a screen or a record.

## Now

- The planned engine knows one kind of sending: a message that goes and is done. A call ends minutes later, in one of several ways.
- `outbound_messages` has no outcome, and its `state` allows only waiting, queued, sent, failed and skipped (`migrations/0006_outbound_messages_v2.sql`). Its sender
  only sends WhatsApp templates (`src/queues/messaging.ts`), and a kind it does not know also writes an app alert (`migrations/0304_advance_links.sql`). A call must not be a row there.
- Consents are photos, WhatsApp about visits and WhatsApp about launches (`src/policy/consents.ts`). None is about calls. STOP from a lead also stops calls
  (`src/domain/leads/stopped.ts`); from a client it stops messages only.
- A call staff make is a `lead_contacts` row (`migrations/0284_leads_for_growth.sql`). Any row there clears a waiting chat (`src/domain/care/chat-tasks.ts`), and an
  unanswered one counts as a try (`src/domain/leads/lead-steps.ts`), so an AI call written there as it stands would hide a client who is waiting for a person.
- Nothing stops a message or a call by the time of day at the moment it goes; the reminder hour only starts the evening's jobs (`src/policy/ops-settings.ts`).

## Change

### In the engine, from the start (PRs 29 and 30)

- **A step has a kind:** message, call, wait, branch, end. A flow with a kind this release cannot run is refused at publishing, never skipped in silence.
- **A step may take time.** It either finishes at once or waits for a result, with a time by which the run goes on without one.
- **A step leaves a result**, and a branch can read the result of any step before it. A message's are sent, not sent, replied; a call's are the list below.
- **STOP stops both** (answer 4): said on a call or sent on WhatsApp, it ends messages and calls alike, for a lead and a client. What a client must still be told (a receipt, a refund) goes as it does today.
- **Steps done are their own record** (`flow_steps_done`: run, step, kind, state, result, when), with the once-only key on run and step there, not only on
  `outbound_messages`. The message or the call it made points back to it.
- **Sending is behind one small interface per kind**, so the engine never names WhatsApp or a phone company.
- **Asked before every step that reaches a person, whatever its kind:** erased, no number, asked not to be contacted, the consent that kind needs, and the hours it may go.

### Calls themselves (PR 36)

- **One interface for any provider:** place a call, stop one not yet made, ask how one ended, read what it posts back. The provider's own names, statuses and ids stay in
  its own file under `src/providers/`, in a folder `calling`; a second, made-up provider in the tests proves nothing else knows which one is in use. Which one is used is configuration.
- **What to find out is set in the step** (answer 3): ops name each answer they want from the call, and its type (yes or no, one of a list, a day, a number, words). The interface asks the
  provider for them, checks what comes back against the type, and keeps it. A branch can read any of them; one that is missing or does not fit is "not known", never guessed.
- **The script belongs to the flow** (answer 2): kept, versioned and approved with us, and sent to the provider by its interface. Nothing is written only on the provider's side.
- **Our own results, whoever the provider is:** done, asked for a person, asked not to be called, call later, wrong number, no answer, busy, voicemail, failed. A provider's
  "completed" alone never counts as done.
- **A `calls` record of ours:** who, which run and step, our own reference, the provider's id, result, seconds, tries, transcript, a short note and the answers asked for. No recording. The transcript is seen by those who may read
  the client's chat, and is never logged. In the export, the erasure, merging and the number-change rules.
- **A result can come twice, out of order, unsigned, or never:** it is matched to our reference, checked by a secret of ours and then read back from the provider, a finished call never
  changes, and one with no result is asked for on a timer.
- **Placed once:** the call is claimed before it is placed. If we cannot tell whether it was placed, it is not placed again; it goes to Care.
- **Off** in every environment until switched on, and on staging it calls staff numbers only.

### On the page, beside messages (PRs 31 to 34 and 36)

- **A message and a call are one kind of step** ("The workflow will have them in tandem", 22 December 2026): the same place on the canvas, drawer, approval, test, checks and Timeline. Neither comes later than the other.

- **Call** in the add menu, its drawer (what it says in English and Hindi, by the same toggle and the same one approval as a message; what to find out; tries; how long to
  wait for it), its results and answers as branches, a test call to staff numbers, and the call on the
  client's Timeline, marked as made by the assistant. Drawn first.
- **What starts a call is the flow** (answer 1): any trigger, including a person leaving their number and a person messaging us on WhatsApp, and no list of allowed calls in the code.
- An AI call never closes a task and never clears a waiting chat by itself. "Asked for a person" opens a task for Care.

## Not in scope

- Answering calls that people make to us.
- Cohort calls from Growth.

## Done when

- PRs 29 and 30: a made-up step kind in a test, which answers late, twice, or never, runs through the engine, branches and goes on, with no change to a table or to the engine.
- PR 36: the same tests pass with two providers; no file outside that folder names one.
- PR 34: ops add a call to a flow, choose what follows each result, test it on a staff phone and publish, with no release.

## Questions asked

All on 22 December 2026, each with a suggestion.

1. Which calls come first? Suggested: service calls only. **Answer:** "defined in the workflow. We may call them when they leave their number/WA us. Completely workflow dependent"
2. Where is the call's script written? Suggested: on our page, in both languages. **Answer:** "It should be a part of the workflow, same as WA messages"
3. What is kept of a call? Suggested: the result and a short note, no recording and no transcript. **Answer:** "Transcript, result, short note, and the output that we want"
4. What does STOP stop? Suggested: calls and messages, said on a call or sent on WhatsApp. **Answer:** "It stops both"
5. What if someone asks for a person? Suggested: a task for Care to call them back. **Answer:** "Yes, add a task for care"

## Open

- A recording was not among what the owner asked to keep, so none is kept.
- How long a transcript is kept: as long as a client's chat is, unless the owner says otherwise.
- The hours a call may be placed: one setting, 9 am to 9 pm to begin with; a call due outside them waits for the next morning.
