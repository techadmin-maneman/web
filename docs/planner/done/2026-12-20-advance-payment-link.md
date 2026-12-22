# An advance payment link for a share of the fit price

- **Asked:** "Advance payment" (the heading of ask 5 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, technician app, API, Books
- **Size:** L

## Means

Full prepay stays, and a technician or ops can also send an interested client a link for an advance: a share of the
recommended fit price that ops set. The balance is paid by link before the fit starts, Books gets a customer advance
with no GST, applied to the fit invoice, and the advance is fully refundable until the fit.

## Now

- A fit is booked by paying 100% up front (`docs/decisions/0358-the-fit-is-paid-before-it-starts.md`), and payment
  links don't accept part payment (`src/providers/payments/razorpay.ts`, `accept_partial: false`, line 168).
- Links stay open for `payment_links.holds_hours`, 24 to start (`src/policy/pay-by-link.ts`, line 17).
- The recommended hair patch is read by `recommendedProduct` (`src/domain/clients/hair-profiles.ts`, line 323).
- Since #1126, a visit link past its close is not sent again: ops are told it has closed and to send one from the
  Razorpay dashboard (`src/domain/money/payment-links.ts`, `resendLink`, outcome `closed`; the console's Tasks drawer in
  `apps/ops/src/tasks/PaymentLinkActions.tsx`; the technician's close-out in `src/routes/tech/jobs.close.ts`).

## Change

- Full prepay stays. A technician (tech app) or ops (console) can send an interested client an advance link for a share
  of the recommended fit price (`recommendedProduct`). The amount is computed on the server from the share setting and
  `recommendedProduct`, never taken from the request. The technician's send route serves only a job assigned to that
  technician.
- The advance link is a new template: written, listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so
  nothing sends it before approval, and handed to the owner as a list to submit to MSG91 in the PR description.
  Approval and the switch are a release step for the owner.
- Two new ops settings: the share, 20% to start, and how long the link stays open, 24 hours to start.
- An expired link can be sent again.
- The balance is paid by link before the fit starts, as fits are today (ADR 0358).
- The advance goes to Books as a customer advance with no GST, applied to the fit invoice, which carries the full GST.
- The advance is fully refundable: ops refund it in full from the Payments tab at any time before the fit, through
  Razorpay, and cancelling the fit refunds it in full whatever the notice. The refund route asks
  `inOwnPlaces("money", "manage")`, as `POST /api/payments/{id}/refund` does (`src/policy/console-routes.ts`).
- Built from: "Tech app visit close; person's Payments tab | Tech app `Sheet` then `ConfirmSheet`; console Send advance
  link opens a `FormDrawer`" (the plan's row for asks 24 and 5).

## Not in scope

- Dropping or changing full prepay.
- The client choosing how much to pay, fixed instalments, or part payment on any other link.
- Changing the fit's price or its cancellation fees for clients who paid no advance.

## Done when

- With the share set at 20%, a technician and ops can each send an advance link for 20% of the recommended fit price.
- A client who paid an advance books the fit and gets the balance link before it starts.
- Books shows the customer advance, then the fit invoice with the advance applied.
- A refunded advance and a cancelled fit each return the full advance.
- An expired advance link can be sent again.
- A technician sending for a job not assigned to them is refused; an amount sent in the request is ignored, the server's
  share of `recommendedProduct` is charged; a refund without `money: manage` is refused.
- The advance template is written and listed in `AWAITING_APPROVAL`, and the PR description lists it to submit.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 5 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Advance payment"
2. Said back: besides full prepay, a technician or ops can send an interested client a link for a share of the
   recommended fit price; the balance is paid before the fit, Books nets the advance off the invoice, and the advance
   is refunded in full on request or if the fit is cancelled. Is that right? **Answer:** the owner approved the whole
   plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Settled by the owner's accountant (owner, 21 Dec 2026): no GST on a fit's advance (goods, Notification 66/2017); it
  goes to Books as a customer advance with no tax, applied to the fit invoice, which carries the full GST; a refund or a
  cancelled fit refunds the customer advance, with no GST to reverse; different months change nothing.
- Built in PR 14, which needs PRs 4 and 13 merged first: the words after PR 4's rename, and PR 13's Books sync of
  payments, which the advance receipt joins.
- "An expired link can be sent again": since #1126 a closed visit link is not resent, as Razorpay takes no payment past
  its close. An expired advance link therefore needs a new link made, not the old one sent again.
