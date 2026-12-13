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
   connection that says nothing, or refuses an ask, is let go with everything waiting on it, and all of that is asked
   again on a fresh one, in the order it was first asked, so an older write never lands over a newer. An ask that was not
   answered, or was refused, has one more try; one let go by another's refusal loses none. The second time is two
   seconds, as is each ask after until one is answered, so a screen that asks several times does not wait for each in
   full.
3. **What has stopped is told by the kind of ask:** a read or a write of one store. Only the same kind answered says it
   works again, since a phone can go on reading while it keeps nothing. A read that failed is asked again by itself once
   the store answers anything. The app does not begin again by itself for thirty seconds a round of sending the store
   stopped, however soon it reads again, so what the phone cannot let go of is not sent over and over.
4. **The screens go on from what is known.** The API's card is shown, and where there is no signal either, the days and
   cards as the app last had them, from its own memory, until the phone is cleared. A line above every screen, the sign-in
   too, says that the phone has stopped saving, with Reload, which mends it; the door's camera, which covers that line,
   draws it too. A sheet whose answer was not kept closes, so the line can be reached. What was sent or kept before stays.
   No screen then says work is synced, uploaded, saved or on its way. The sync mark goes, and the line for no signal says
   no signal alone. Pending uploads says whose work it holds and how much, with nothing to press, or that it could not be
   opened where none was known. Signing out says how much of what was known to wait would be lost, or that anything not
   uploaded would be. Visits ops sent back are drawn from the API's answer. What the phone could not keep is asked for
   again: a photograph of the door, a way to finish the work. A day's jobs wait a second at most to be kept before they
   are shown.
5. **Whose the work on the phone is comes first.** On a sign-in, and on an opening with no signal, anything another
   technician left is dropped: their unsent writes and photographs, the clients' cards, and what they had half done; whose
   it was goes last, so a drop that stops part-way is finished at the next ask. Work set aside for a technician ops
   switched off says it is theirs until the phone has kept who signed in, so it is never left as nobody's; their own
   sign-out wipes it all the same. The phone's own ID stays. Until that has been answered, and from a sign-out until the
   next sign-in, nothing on the phone is shown, sent or added to. A phone that already says it is theirs, and only keeps
   nothing new, shows and sends what waits. Once in, they stay in as signal comes and goes, whatever the store says.
6. **A sign-out is not held up by it, and is final.** The screen says "Signing out…" until the phone is cleared. A wipe the
   browser never answers is tried once more and reported to us, as one it refuses is; a phone it would not clear is still
   signed out, and opens on the sign-in with no signal too, until somebody signs in, as does one whose app was closed
   before the phone was cleared. What was asked of the API or of the store before a phone was cleared writes nothing to it
   after: no day, card, arrival, photograph or way to finish a visit, and no mark on the next technician's work.
7. **A step's head comes from the card in hand,** not from a second read of the store, so the client's name, the steps and
   Safety are there with the step.
8. **A tap being kept says so.** The step's action, the camera's controls and the sheets show that they are
   working until the phone has kept the tap, which on a silent store can take five seconds. A sheet cannot be left
   until then, nor one that asks ops to reschedule until it is answered, so what came of it is seen.
9. **An answer asked for before a write landed is not shown after it.** A day or a card whose job had a write land
   while it was out is asked for again, and the older answer is neither drawn nor kept. Every landing has the screens read
   again, even one that came and went between two looks at the outbox. The close-out goes by the close made on the phone
   where nothing read since says how the job closed, so it never says a job just closed is not.

## Consequences

- A store that answers again by itself after a step opened without it loses at most what was half filled in on that step
  before: the step starts again from the card. Nothing sent, and no photograph, is touched, and what waits goes on sending.
- Tests: `test/node/front-ends/tech-store.test.ts`, `test/node/front-ends/tech-cleared.test.ts`,
  `test/node/front-ends/tech-set-aside.test.ts`, `test/dom/tech-outbox-hook.test.ts`, `test/dom/tech-session.test.ts`, `test/dom/tech-asks.test.ts`,
  `test/dom/tech-day-hook.test.ts`, `test/node/front-ends/tech-outbox-replay.test.ts`,
  `test/dom/tech-close-out-result.test.ts`, `test/dom/ui-held-sheet.test.ts`, `e2e/tech/store-silent.e2e.ts`, `e2e/tech/steps-hair-profile.e2e.ts`,
  `e2e/tech/closed.e2e.ts`.
