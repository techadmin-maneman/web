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
2. **The store has a time to answer:** five seconds to open, three to read, ten to write. A connection that says nothing is
   let go and asked once more on a fresh one; after that each ask has two seconds until one is answered, so a screen that
   asks several times does not wait for each in full. Nothing is asked twice across a wipe.
3. **A store that stays silent is one with nothing kept.** The API's card is shown, and a line above every screen, the
   sign-in too, says that the phone has stopped saving, with Reload, which mends it. What was sent or kept before stays.
   No screen then says work is synced, uploaded or saved: the sync mark goes, Pending uploads says it could not be
   opened, and signing out says what the line says, since what it would lose is not known. A day's jobs wait a second at
   most to be kept before they are shown, and the app opens without waiting to keep who is signed in.
4. **Whose the work on the phone is comes first.** Work set aside for a switched-off technician is dropped as somebody
   else signs in; where the store would not answer then, nothing waiting is shown, sent or added to until it has been.
5. **A sign-out is not held up by it.** A wipe the browser never answers is tried once more and reported to us, as one it
   refuses is.
6. **A step's head comes from the card in hand,** not from a second read of the store, so the client's name, the steps and
   Safety are there with the step.

## Consequences

- A store that answers again by itself after a step opened without it loses at most what was half filled in on that step
  before: the step starts again from the card. Nothing sent, and no photograph, is touched.
- Tests: `test/node/front-ends/tech-store.test.ts`, `test/node/front-ends/tech-set-aside.test.ts`,
  `test/dom/tech-outbox-hook.test.ts`, `e2e/tech/store-silent.e2e.ts`, `e2e/tech/steps-hair-profile.e2e.ts`.
