# 0407. The patch they wear that isn't ours

- Status: accepted, on the owner's approval of the drawings on 13 December 2026
- Date: 2026-12-14
- Topic: The ops console
- Amends [0268](0268-the-visits-design-check.md): a consultation that ends in "Not now" also asks what the client wears

## Context

People who wear a patch from elsewhere come to us when it wears out. We met them at a consultation or serviced their
patch, and kept no word of what they wore or when it would end, so nobody called them in time.

## Decision

1. **The record.** Its type (None, French lace, Mono, Silk, Skin, Not known), the month it was fitted and the month it
   ends. The end follows from the type, as our own are worn: French lace and silk six months, mono eight, skin four, which
   ops may change in Settings; Care may set another for the one person. Months and not days, as nobody remembers the day (`src/policy/current-patch.ts`).
2. **Who records it.** Care, on the client's page, "Current patch", which says the day they call. A technician, at the
   close of a consultation or a one visit the client does not go ahead after, and of a service of their own patch: the
   type, which the phone waits for, and the month where they know it. The API takes a close without one, as an older
   build sends it. The same patch recorded again changes nothing, so an end Care set is kept, and a close a phone sends
   again leaves whatever was recorded since it first reached us.
3. **Care call four weeks before.** "Patch ending soon" comes up on Tasks 28 days, also ops' to change, before the first
   of the month the patch ends in, or at once where it is recorded later than that, to be done within two days and closed
   with what came of the call. Another patch recorded brings its own call in time. Care can stop them for anyone who
   asks, and that holds for every patch recorded after.
4. **Until we fit them.** Once we have, they wear ours: the card, the question and the call all go, and nothing is written.
5. **Each is a row of its own**, the last one standing, so a call closed for one patch says nothing of the next, and an
   erasure can blank what each call was closed with before it deletes the rows. They are given in the client's data.
   Where two records are merged the latest stands, its calls stopped where either record's were.
   The audit log, which an erasure leaves, says only that a patch was recorded and which row it is.

## Consequences

- A call is not a message, so it needs no consent to messages; being asked not to call is kept apart from it.
