# A dye add-on on service visits, first fits and replacements

- **Asked:** "Dye add-on on service visits, first fits and replacements" (the heading of ask 36 in the owner's tech plan
  for the week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** client app, site, console, technician app, Books
- **Size:** L

## Means

A dye can be added to any service visit, first fit or replacement, at booking or on the day, at a price and length ops
set. Added at booking it lengthens the slot and joins the booking's payment; added on the day the client agrees to it in
their app and is sent a payment link as they agree. It uses dye from the technician's kit and shows as its own line on the Books invoice.

## Now

- Dye does not exist anywhere in the code.
- A service visit's length comes from the `services` table (`minutes`), its price from the price book, and it is paid at
  booking or covered by a credit.
- First fit, service visit and replacement are three separate visit kinds (the kind on services and appointments), so a
  first fit or a replacement has no service visit attached to it, and the dye has to attach to that visit itself.

## Change

- A new ops setting for the dye's price (incl. GST) and minutes: one default, which ops can override for any service,
  first fit or replacement type.
- It can be added to any service visit, first fit or replacement: at booking by the client in the app or on the site,
  or by ops in the console, and by the technician during the visit.
- Added at booking, the slot grows by the dye's minutes and its price is added to the booking's payment.
- Added on the day, the client agrees to it in their app and its payment link goes as they agree, as a demo changed
  to a service is paid, sent with the existing pay-by-link template (`payment_link_v1`, ADR 0300), so no new template.
  Not agreed by the close, there is no dye and nothing is owed. It is always allowed; if it runs into the
  technician's next job, ops get an alert that the next client may be kept waiting.
- A visit covered by a credit or a free visit covers the dye too.
- Each dye takes dye out of the technician's kit as a consumable, and low stock is flagged like other consumables.
- Technician pay doesn't change. The dye shows as its own line on the Books invoice.
- Built from: "Booking steps, Book a visit drawer, job card, Rules | A choice in the service step; `EditableRow`
  settings; tech app adds it from a `Sheet`" (the plan's screen by screen row for ask 36).

## Not in scope

- Dye on a demo.
- Any change to technician pay.

## Done when

- Both routes, at booking and on the day, charge the set price on a first fit, a service visit and a replacement.
- A booked dye lengthens the slot.
- A credit-covered visit charges nothing for the dye.
- Kit stock drops by one dye.
- An overrunning dye raises the ops alert.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 36 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Dye add-on on service visits, first fits and
   replacements"
2. Said back: a dye at an ops-set price and length can be added to any service visit, first fit or replacement, at
   booking (longer slot, added to the payment) or on the day (paid by link at close, ops alerted on an overrun).
   Credits cover it, it uses kit stock, and it is its own Books line. Is that right? **Answer:** the owner approved the
   whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 7 of the plan, with asks 31 and 38; needs PR 6 merged first.
- Default: the on-the-day dye link reuses the existing pay-by-link template (`payment_link_v1`); no new
  template goes to MSG91, and the flows screen (PR 16) does not wait on this one.
