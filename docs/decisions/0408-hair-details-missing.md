# 0408. Hair details missing before a fit

- Status: accepted, on the owner's rulings of 13 and 14 December 2026
- Date: 2026-12-14
- Topic: The ops console
- Amends [0178](0178-stock-at-risk.md): a fit whose client's size, colour or density is blank is Care's to fill in before it is stock's

## Context

A fit is paid for in full as it is booked. With the client's size, colour or density blank, nothing can be matched to
them, and the checks that would send them to a hair patch made to order, or warn that none is in stock, are skipped. A
client could pay, and the technician arrive, with no patch to fit. The owner ruled that the payment is taken as before
and Care are alerted.

## Decision

1. **Care get a task at once**, "Hair details missing", for every first fit or replacement still to come whose client's
   latest fit, as we measured it, has no size, colour or density, or who has none. It says the visit and what is blank,
   and opens their hair profile.
2. **It is urgent:** due four hours after the booking, and never later than the visit. Ops may change the hours in
   Settings, as any task's.
3. **It goes by itself** once the three are filled in, or the visit is called off, moved off the books or begun.
4. **Stock at risk comes after it.** With the blanks filled in, a fit that no place in the city holds a patch for is
   Stock at risk, as before; until then that task waits, so one cause is one task.
5. **A consultation and fit in one visit is left out:** the client is measured there.

## Consequences

- Nothing is blocked, and no client is told: the booking and its payment stand.
- A blank grey is not missing: it is nought.
