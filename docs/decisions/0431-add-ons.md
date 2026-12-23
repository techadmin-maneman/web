# 0431. Add-ons on a service visit, a first fit or a replacement

- Status: accepted, on the owner's approval of the drawings on 20 and 21 December 2026
- Date: 2026-12-21
- Topic: Booking and visits
- Amends [0211](0211-packages.md): a visit of any package may carry add-ons, each at a price and length of its own
- Amends [0415](0415-gst-by-what-is-sold.md): each add-on is a line of its own on the visit's invoice, named, a service
  at 5% unless ops set another rate with its price

## Context

Clients ask for their hair to be dyed at a visit, and other extras will follow. Nothing could book one, price it, give
it time on the day or put it on an invoice, and building each extra on its own would repeat the work every time.

## Decision

1. **An add-on is a row** (`add_ons`): a name, the code made from it and never changed, its usual minutes, the kinds
   of visit it goes with (`add_on_visits`), one consumable it takes from the technician's kit (or none), and whether it
   is offered. Ops add one and change it in Settings, Services and fees; one no longer wanted is switched off, never
   deleted, and visits booked with it keep it. Dye is the first, seeded with no minutes and no price.
2. **Where it goes.** An add-on may be added to the kinds of visit it goes with, of service visits, first fits and
   replacements, never a demo on its own: at booking by the client in the app or on the site, or by ops; or at the
   visit by the technician. One visit may take several add-ons, each once.
3. **Its price is in the price book**, dated as every price is (ADR 0061 keeps prices out of the settings): the usual
   one under `add_on:<code>`, its standard tier, and a service's own, where it differs, under `add_on:<code>:<kind>`
   and that service's tier. A city's own price comes before the book's, as for any item. The GST rate is held with each
   price, 5% (SAC 999721) by default while the CA has still to confirm it.
4. **Its length** is its usual minutes, or a service's own (`add_on_minutes`) where it differs. While an add-on has no
   price or no minutes, or is switched off, it is offered nowhere: to clients, ops or technicians.
5. **Booked with a slot,** the slot grows by its minutes and its price joins the payment; the hold's minutes and amount
   stay the whole, with each add-on's part beside them (`slot_hold_add_ons`). A visit's add-ons, booked or added there,
   are rows of `appointment_add_ons`.
   A demo and fit in one visit grows by an add-on's minutes too, but nothing is paid at its booking: the add-on's price
   joins the fit's, on its own line, when the client approves and pays for the hair system they chose (ADR 0358), at
   the price that hair system's add-on has on the day; a visit that fits nothing lets the add-on fall away, with nothing
   owed. As no price is told before the consultation (ADR 0361), the client's app offers it there by its minutes alone.
6. **Added at the visit,** it follows the flow of a demo changed into a service (ADR 0425): the client agrees in their
   app, the payment link (`payment_link_v1`, ADR 0300) goes then, and only the add-on waits for it. Each such add-on
   has a link of its own in `payment_links`, named by its `add_on` and its visit's `add_on_appointment_id` (migration
   0303), beside the visit's own link (`add_on` null, its visit in `appointment_id`), which a visit still has one of;
   every read of the visit's own link says so, and a read of both kinds takes the visit from either column. The link's life
   (Razorpay's make and send, paid, the catch-up, closing, refunds) serves both alike, keyed by the link.
   One that may run into the technician's next visit is still added, kept as `late`, and Tasks shows ops "May be
   late for the next visit" by that next visit until the visit under way closes, the add-on comes off, or the next
   one begins.
7. **The kit.** An add-on that names a consumable is expected of its visit once agreed to: the technician's
   consumables step starts one higher, and a step short of it is short as any other (ADR 0222). The kit moves through
   that step alone (ADR 0087), so nothing is taken at the close by itself.
8. **The invoice.** Each add-on the client agreed to and kept is a line of its own after the visit's, on no Books item,
   named, under SAC 999721 (`ADD_ON_GST`) at the GST held with its price, at what it was sold for: booked with the visit,
   its price less a percent code's share, or under a capped one what the visit cost with it less what it would have cost
   without it; added at the visit, as its link asked. The visit's line is its own payment less
   the add-ons booked with it; an add-on's own link's payment is its line's (`src/domain/books/books-sold.ts`).
   A custom order fitted at the visit is a line after them, as goods (ADR 0428).
   An add-on booked and paid with the visit, then taken off, gives its part of the visit's payment back, and the Books
   sync sets the rest of that payment against the visit's invoice by itself. Each refund keeps what it gave back, an
   add-on or not (`refunds.gave_back`, migration 0319), from the receipt it was asked for under; one made before that was kept
   is told by its sum, once (`src/domain/money/older-add-on-refunds.ts`). The payment waits, with nobody told, until
   Books has every refund of it and nothing that failed is still to send (ADR 0434): what ops send again makes good the
   add-on's refund that failed. Closed for less, the rest is set and ops are told of what is left over. Any other part
   back, beside the add-on's or alone, leaves the payment to be settled by hand (ADR 0428).

## Consequences

- A discount code and a free visit cover add-ons as they cover the visit. A percent code's limit is one for the visit
  and the add-ons together, those added at the visit too: at 10%, at most Rs. 250, a visit of Rs. 2,000 takes Rs. 200
  and an add-on of Rs. 800 added at it the Rs. 50 left.
- Technician pay does not change.
- A new add-on needs no new table, route, screen or wording: it is a row ops add in Settings.
- `appointment_id` stays unique, and blank on an add-on's link, so the Worker before the release that rebuilds
  `payment_links` still writes a visit's own link with its conflict on the visit alone, while the release goes out and
  after any rollback, and never reads an add-on's link as the visit's own. Rolled back with add-on links unpaid, that
  Worker leaves them out (it neither sends nor lists them, nor sees them before an erasure, and cannot record a payment
  made on one, which waits at Razorpay for the catch-up) until the release is back.
