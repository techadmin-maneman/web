# Clients move through a flow as things change, by the paths and fall-offs anyone can see

- **Asked:** "Add conditions that are checked (e.g. if a client is already booked, it starts at x, vs. y)", then "If the flow has a falloff step, that happens." and "If it is corrected, then follow
  up nudges should remain" (22 December 2026)
- **Area:** WhatsApp messages, console, API
- **Size:** L

## Means

A check in a flow has a path for each of its conditions, and a path holds as many steps as it needs. When something about a client changes, they move at once to where the flow says. The flow shows everything
that decides what a client gets: nothing is asked again unseen.

## Now

- The engine works out what is due at set minutes, by walking each flow from its first step (`src/policy/flow-walk.ts`, from PR 30). A client stands nowhere in particular.
- A message is held back by conditions of its own (`unless`), asked again at each pass until its time is over. What ends a whole flow early is its `leaves` (`src/policy/flows.ts`).
- Seven of the 17 flows depend on that: after the demo, after a fit, after the second service, visit day, next service, own hair patch, free service visits running out.

## Change

- **A run holds a place:** the step a client stands at and since when, the messages that have gone, the version they started on, and the step they left when a fall-off took them away.
- **A path has fall-offs:** what may happen while a client is on it, and where they then go: a step, a check, the end, or where they were. The flow as a whole has them too, in place of `leaves`.
- **Each write that changes a client tells the flows,** in the same batch: a fit or a visit booked or cancelled, a patch ordered or its order cancelled, their own patch marked or no longer worn, a consent given or taken back, a demo or a person marked
  lost or put right, the hair questions answered, a free visit used or given back. The client is moved within a minute. A slower pass finds a change that nobody told of.
- **One move for each event,** however often it comes, and in any order. An event that no longer fits where the client stands does nothing. A fall-off to a check asks the check afresh.
- **Going back up a flow is safe:** a message goes once a run; a wait whose time has come, and a message whose time is over, are passed.
- **Lost, then put right:** the client waits on a path where nothing is sent, and goes back to where they were.
- **The seven flows get a new version** by a migration, as drawn. Clients part-way finish on the version they started. `unless` stays readable until no run is on an old version.
- Consent is still asked by each message as it goes, whatever the path.

## Not in scope

- The page that shows and changes them (PRs 31 and 32), new words, new messages, calls.
- A change to any message, its words or its hours.
- A screen that places clients of before in the flows: they are moved by a script (PR 30).

## Done when

- Given the same clients and the same events, the old and the new versions of the seven flows send the same messages, by test, but where a client is moved sooner than a pass would have.
- A client who books and then cancels the same evening is on the booked path within a minute, then back at the check, and gets the nudge that evening, once.
- An event twice, late, out of order, or between a message being chosen and being sent: no message twice, none lost.
- Every event in the list is written by every place in the code that makes that change, held by a test that finds one that does not.

## Questions asked

1. How does a flow show that a message is skipped for some clients: a line on its card, or a note above it? **Answer:** "Add conditions that are checked (e.g. if a client is already booked, it starts at x, vs. y)"
2. The conditions as lines on one card, or a path for each? **Answer:** "Go with B" (a path for each), as a path may hold several steps
3. A client books, then cancels the same evening: does the nudge still go? **Answer:** the flow says what happens: "If the flow has a falloff step, that happens."
4. A demo marked lost by mistake and put right: does the flow end? **Answer:** "If it is corrected, then follow up nudges should remain"

5. Who enters when the flows go live? **Answer:** "only new customers enter the flow. The rest can be added to various stages of the flow later based on their status", "manually/via backend"

## Open

- Nothing. Every place that writes each event is held by `test/node/flows/told.test.ts`: the database tells the flows, and
  the code does of a custom order called off (ADR 0440).
