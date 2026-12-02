# 0358. The fit is paid before it starts

- Status: accepted, on the owner's rulings of 2 December 2026
- Amends [0105](0105-a-consultation-and-fit-in-one-visit.md) (a one visit is paid once fitted),
  [0299](0299-fit-today.md) (Fit today paid once fitted), [0108](0108-discount-codes.md) (who enters a one visit's
  code), [0269](0269-the-one-visits-note-on-book.md) and [0272](0272-the-one-visit-is-paid-through-razorpay-only.md)
  (the words that say so)
- Date: 2026-12-02
- Topic: Money and Books

## Context

A consultation and fit in one visit, and a fit the technician books at the door (Fit today), were paid by a Razorpay
link sent once the client was fitted. The owner ruled on 2 December 2026 that the fit is paid before it starts: "The
hair system is selected by technician and payment is first", "it has to be approved by the client. The client then
enters their discount code themselves", and the payment opens in the app, with no link on WhatsApp or SMS. Bookings stay
free.

The owner's answers to the plan's questions, the same day:

1. A client who cannot pay in the app is not fitted that day: the visit closes as a consultation and ops book a prepaid
   first fit.
2. Paid, then decided against: refunded in full at the close. Paid, then not fitted that day (the piece damaged, the
   scalp unsuitable): ops refund it, or keep it against the fit they book.
3. A hair system changed after paying is ops' to settle: part of it refunded for a cheaper one, all of it for a dearer
   one and a new ask. No top-ups.
4. The fit starts only once the app shows it paid.
5. Ops are told of an ask still unpaid a quarter of an hour on.
6. The terms' clause on a Free Visit, and the words in the apps, the site and the WhatsApp messages, change with it.

## Decision

1. **The technician sends the hair system chosen to the client** (`POST /api/tech/jobs/{id}/fit-approval`, through the
   phone's outbox like the sign-off's ask): one row a visit in `fit_approvals` (migration 0250), asked again for another
   hair system, or the same one, which tells the client afresh. The technician never sees an amount. The ask reaches the
   client as an alert in their app, pushed where they allow it (`fit_approval_asked`, ADR 0255), never on WhatsApp.
2. **The client approves and pays in their own app.** Their visit carries the hair system, its price on the visit's
   day (`fittedPrice`, as the link priced it) and what is left once their code is off, in whole rupees (ADR 0357). They
   enter or take off their code (`/api/visits/{id}/fit-approval/discount-code`), and pay
   (`POST /api/visits/{id}/fit-approval/pay`): Checkout on an order made for the price as it stands, the one made before
   while the price is the same, else a new one. A code that leaves nothing to pay approves it free. "Not this one" sends
   it back to the technician (`/not-this-one`).
3. **Razorpay's capture pays it** (`payment.captured` on an order whose notes name the visit), the payment kept as the
   visit's with the order's split before GST, and the client's receipt queued once, in `link_paid_v1`'s words. The
   technician may ask Razorpay where its word has not come (`/fit-approval/check`). A payment on an order let go since,
   as the hair system or the code changed, is ops' to give back (`fit_paid_off_order`).
4. **The fit waits for it.** With `PAY_BEFORE_FIT` on and payments online, a one visit's piece step that fits today is
   refused (`not_paid`, 409) until the approval is paid or free, for the same hair system.
5. **The close.** A fit paid before it started sends no link and owes nothing; a free one is settled as before. A visit
   that fitted nothing lets an unpaid ask go (`withdrawn`); one decided against after paying is refunded in full (receipt
   `nf-<visit>`, ADR 0100), and ops told if Razorpay will not (`fit_refund`); one booked for another day after paying
   is a Tasks row, "not fitted", until it is refunded or the client's next first fit is booked
   (`REFUND_OWED_NOT_FITTED`).
6. **Ops are told of an ask unpaid after 15 minutes** (`fit_unpaid`, the five-minute cron), once an ask.
7. **The switch.** `PAY_BEFORE_FIT` is off everywhere until the technician's and the client's screens ship; off, a one
   visit is paid by a link once fitted, as before, and the routes refuse. The screens' pull requests turn it on, local
   first, then staging; production only on the owner's word.

## Consequences

- The payment link stays for a one visit closed by ops by hand, or while the switch or online payment is off.
- Google and Meta are told of the first fit's payment when it is paid, before the fit; a refund does not take it back,
  as with a first fit paid in the app.
- The terms' clause 165 changes before production (the owner's wording, 2 December 2026).
- Tests: `test/worker/money/fit-approvals.test.ts`.
