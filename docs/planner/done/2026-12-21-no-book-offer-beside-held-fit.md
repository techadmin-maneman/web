# No "Book your first fit" offer while a first fit is held

- **Asked:** "Go with your recommendations for PR 14" (the owner, 21 December 2026, to its question 9, found in review:
  the offer beside a held fit is main's and goes in its own ticket)
- **Area:** client app
- **Size:** S

## Means

A client whose first fit is booked but held until paid still sees "Book your first fit" on the demo card, above the
card that says the fit is held and asks them to pay. The offer should not show while a first fit is held or booked.

## Now

- The demo card's next step comes from `apps/app/src/booking/BookNext.tsx` (`first_fit` → `home.next.bookFirstFit`) and
  `apps/app/src/home/HomeScreen.tsx:330`; the held-booking card shows below it. Seen in PR 14's
  `.handoff-logs/evidence/advance-app-3-home-balance-new-390-built.png`.

## Change

- While the client holds or has booked a first fit, the demo card shows no "Book your first fit" offer; the held or
  booked card is the one next step. A design change on the app's home: draw today and the change at 390 and take it to
  the owner before building.

## Not in scope

- The held-booking card itself (PR 14).

## Done when

- A client with a held first fit sees the held card and no "Book your first fit"; one with none still sees the offer.

## Questions asked

1. The offer beside a held fit was there before PR 14: may it go in a ticket of its own? **Answer:** "Go with your
   recommendations for PR 14"

## Open

- Small: fits beside any plan PR that touches the app's home, or as a short PR of its own.
