# 0478. What is taken off is put back by Undo

- Status: accepted. Amended 30 December 2026: a removal answers what it took (item 8)
- Date: 2026-12-29
- Topic: The ops console
- Extends [0474](0474-one-undo-at-a-time.md) and [0477](0477-a-value-changes-in-a-step-with-undo.md) from values to things

## Context

An event, a note, an alert, a visit's discount code, leave and a code switched off went with a press or a
question, and only typing it again brought one back.

## Decision

1. **Each has a route that puts it back,** asking the removal's own permission and reach: 404 where nothing is taken off by that
   ID, 409 where it can no longer go back.
2. **Every reason to refuse stands in the write's own `WHERE`** (`src/domain/platform/put-back.ts`), and its audit entry is written
   only where a row changed: two people at once leave one of each.
3. **Nothing is counted twice.** An event stays off where the same one has been added again.
4. **A visit's code is entered again as a new use,** by the checks of entering it and in the name of whoever first gave it: a use is
   kept as it was written (migration 0279). The visit's add-ons under the old use move to it, so its one limit covers both.
5. **A Care member's leave is written again only as the entry of its deletion holds it,** by ID, person and days. The log does not
   say its kind, which may say someone is ill: the kind goes to whoever took the leave back and returns with the Undo, unchecked, as
   they may record any kind anew.
6. **A link to a Frappe application is let go only once the application is known to be cancelled.** A push that takes leave back ends by
   queuing it again if it stands by then, and Frappe's news of our own cancel (`modified_by` our user) takes no leave off.
7. **Taking off asks nothing first:** one press, then Undo (`apps/ops/src/lib/put-back.ts`). An Undo with no answer is offered again
   within its minute; that try, told there is nothing to put back, reads the list before it says so.
8. **A retirement, a pause, a supplier's item, a price to come, a client's link tag, a stock place, closed days and window times answer what they took,** as `undo`
   (`undo_item` for the item), and the Undo sends that back untouched on the call that puts such a thing back (`putBackAsTaken`). What the
   page had read is never sent.
   - The removal writes, and logs, only where the thing is still on; one that changed nothing answers no `undo`, so no Undo is offered.
   - It goes back only where what stands is still what that removal left: no other day, pause, figure or listing since, the price next
     before it of the same day, and the item's pack and currency those its price was for. Else 409; 404 where the thing is gone.
   - A tag goes back where none stands, whoever takes it back, and by someone the link is not offered to only as this client's own entry says it
     was theirs. Its removal is `POST …/link-tag/take-off`; the DELETE stays for a console still open.
   - A place opens where it is closed and the one above it open, both held in the write, by the call that opens any place: its name and place in
     the tree are as they stand. Refused so, it is 400, as an opening is. A closed place leaves the list, so its Undo is the way back.
   - A place's change writes only the fields it names, so a rename cannot open or close it, and a close holds in its write that nothing is in it,
     under it or on its way there.
   - Closed days go back each for its own reason: those still to come, not closed since and named by the removal's entry, by
     `POST /api/blackouts/restore`. A reason that would be refused today: no `undo`.
   - Window times go back while their day is to come, the change before them is still the last, no visit is booked or held from it, and the
     withdrawal's entry holds those hours. Theirs is `POST /api/slot-times/withdraw`; the DELETE stays for a console still open.
   - Unlike item 1, one that stands already just as it was is answered as put back, and nothing is written.
   - A time is only the name of one pause or retirement, never compared as earlier or later. A retirement day already past comes back only as
     the retirement's own entry says it stood.

## Alternatives

- **Clearing the mark on a code's use:** the database refuses it, and an order made meanwhile at the full price would stand.
- **Leave's links let go as it is put back:** the cancel reaches Frappe through them alone, so an application could stand for good.

## Consequences

- Leave put back once Frappe has cancelled it is a new application there.
- A code a late move carried past its limits may be refused where it stood before.
- For the minute of a release, a visit's code and Care leave go with no Undo where the API is the old one.
- Several taken off together still ask first, and have no Undo.
- An entry of spend asks first and has no Undo: which of two entries counts one cost cannot be told from the times of two
  requests.
- Leave whose sending landed in Frappe with its answer lost has no link until the next pass. Taken back before that, it
  cancels nothing there, and Frappe keeps the application.
- A pause, a retirement or a supplier's item put back and taken off again in the same way within its minute is put back by the first one's Undo; one
  press mends it.
- A tag or a place put back and taken off again within the minute is put back by the first one's Undo too.
- Closed days or hours put back and taken off again within the minute, the same.
- A rule put back to its default has no such Undo yet.
- Tests: `test/worker/ops/undo.test.ts`, `test/worker/money/discount-code-put-back.test.ts`, `test/worker/hr/leave-put-back.test.ts`,
  `test/dom/ops-put-back.test.ts`, `test/dom/ops-take-off.test.ts`, each thing's own, and random runs in `test/worker/hr/leave-put-back-by-chance.test.ts`
  and `test/dom/ops-put-back-random.test.ts`.
