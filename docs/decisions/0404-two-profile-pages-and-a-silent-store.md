# 0404. The hair profile in two pages, and a phone whose store stops answering

- Status: accepted, on the owner's approval of 13 December 2026
- Date: 2026-12-13
- Topic: Field work
- Amends [0106](0106-a-clients-hair-profile.md): the technician's step is two pages, the history asked first
- Amends [0245](0245-the-steps.md): a step's head is drawn from the card the step was opened with

## Context

With fewer questions left, the hair profile's third page held two rows of chips and an empty screen. Technicians had also
met a blank step part-way through a visit. It is reproduced: an iPhone's own store (IndexedDB) can stop, after a sleep,
and never answer again. Every screen waited for it, so a step stayed on its loading shapes for good, although the API had
answered.

## Decision

1. **Two pages, by who answers.** "Ask the client" (or "Check with the client", where the profile already holds answers):
   the Norwood stage, remedies tried, skin conditions and allergies. Then "Measure and match": the base, colour, grey,
   density, product and fixing. The stage alone is needed, as before. A draft kept by an earlier build opens on the first.
2. **The store has a time to answer:** three seconds for an ask, five to write a photograph, and five for the first open,
   which may be moving what an earlier build kept; each ask's time runs from when those before it were answered. A
   connection that says nothing, or fails, is let go with everything waiting on it, and all of that is asked once more on
   a fresh one, in the order it was first asked, so an older write never lands over a newer. The second time is two
   seconds, as is each ask after until one is answered, so a screen that asks several times does not wait for each in
   full.
3. **A store that stays silent is one with nothing kept.** The API's card is shown, and a line above every screen, the
   sign-in too, says that the phone has stopped saving, with Reload, which mends it; the door's camera, which covers that line, draws it too. What was sent or kept before stays.
   No screen then says work is synced, uploaded or saved. The sync mark goes, and the line for no signal says no signal
   alone. Pending uploads says it could not be opened. Signing out says how much of what was known to wait would be lost,
   or that anything not uploaded would be. Visits ops sent back are drawn from the API's answer. What the phone could not
   keep is asked for again: a photograph of the door, a way to finish the work. A day's jobs wait a second at most to be
   kept before they are shown.
4. **Whose the work on the phone is comes first.** On a sign-in, and on an opening with no signal, anything another
   technician left is dropped: their unsent writes and photographs, the clients' cards, and what they had half done. The
   phone's own ID stays. Until that has been answered, nothing waiting is shown, sent or added to.
5. **A sign-out is not held up by it, and is final.** The screen says "Signing out…" until the phone is cleared. A wipe the
   browser never answers is tried once more and reported to us, as one it refuses is. What was asked of the API or of the
   store before a phone was cleared writes nothing to it after: no day, card, arrival or photograph.
6. **A step's head comes from the card in hand,** not from a second read of the store, so the client's name, the steps and
   Safety are there with the step.
7. **A tap being kept says so.** The step's action, the camera's controls and a visit's last sheets show that they are
   working until the phone has kept the tap, which on a silent store can take five seconds.

## Consequences

- A store that answers again by itself after a step opened without it loses at most what was half filled in on that step
  before: the step starts again from the card. Nothing sent, and no photograph, is touched, and what waits goes on sending.
- Tests: `test/node/front-ends/tech-store.test.ts`, `test/node/front-ends/tech-cleared.test.ts`,
  `test/node/front-ends/tech-set-aside.test.ts`, `test/dom/tech-outbox-hook.test.ts`, `test/dom/tech-session.test.ts`,
  `e2e/tech/store-silent.e2e.ts`, `e2e/tech/steps-hair-profile.e2e.ts`.
