# A demo turned into an own-patch service on the spot

- **Asked:** "Demo turned into an own-patch service on the spot" (the heading of ask 24 in the owner's tech plan for the
  week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** technician app, client app, Books
- **Size:** M

## Means

When someone who wears another brand's hair patch books a demo, the technician can convert it into the own-patch
service and do it there and then. The client accepts the care terms in their app, is sent the payment link at once, and
Books gets the invoice.

## Now

- A person who wears another brand's hair patch sometimes books a demo instead of the own-patch service.
- Fit today (`docs/decisions/0299-fit-today.md`) already lets a technician turn a demo into a first fit at close.
- The own-patch service is sold by ADR 0406 (`docs/decisions/0406-service-your-own-patch.md`), paid by link before
  booking.

## Change

- The same move as Fit today for the own-patch service: at the demo, the technician converts it into the own-patch
  service and does it there and then.
- The client accepts the care terms in their app, and the payment link (the own-patch price) goes by itself the moment
  they do, in the app too. The service does not wait for the payment; the close sends no link, and shows paid or not, with
  Resend. If it then can't be serviced, an unpaid link closes and a paid one is refunded in full. Books gets the invoice.
- Built from: "Tech app visit close; person's Payments tab | Tech app `Sheet` then `ConfirmSheet`; console Send advance
  link opens a `FormDrawer`" (the plan's screen by screen row for asks 24 and 5; the advance link is ask 5).

## Not in scope

- The advance payment link: ask 5, PR 14.
- Changing Fit today.

## Done when

- A converted demo shows as an own-patch service.
- The payment link is sent when the client accepts, not at the close.
- A visit that can't be serviced closes an unpaid link, and refunds a paid one in full.
- The payment reaches Books against that invoice.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 24 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Demo turned into an own-patch service on the spot"
2. Said back: at a demo the technician can convert it into the own-patch service and do it then, as Fit today does for
   a first fit. The client accepts the care terms in their app and pays by link once it's done, and Books gets the
   invoice. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at
   a time" (20 December 2026)

3. After the first drawings. **Answer:** "The payment link needs to be sent automatically once the technician converts the
   demo to a service visit and the client accepts it" (20 December 2026). It replaces "once it's done" above.

## Open

- Build order: PR 6 of the plan, with asks 11, 25 and 29; needs PRs 4 and 5 merged first. A converted demo also marks
  the
  person on ask 11's "Own hair patch clients" list.
