# Record a custom order's payment and its refund by hand

- **Asked:** "Record a custom order's payment and refund by hand" (the heading of ask 17 in the owner's tech plan for
  the week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API, WhatsApp, Books
- **Size:** L

## Means

Ops can mark a custom order paid by recording a payment made outside Razorpay, and can record a refund they paid back
from the bank. Each is written like a real payment or refund, so the client gets a receipt, Books gets the entry and
the purchase order follows. Every custom-order refund, by Razorpay or by hand, sends the client a message.

## Now

- A custom order moves to paid only through its Razorpay link (`src/domain/money/custom-order-links.ts`).
- Its refund (`refundCustomOrder`, `src/domain/money/custom-order-refunds.ts`;
  `docs/decisions/0176-custom-order-refunds.md`)
  takes one of three reasons (not ordered, late, failed check), refunds the full amount through Razorpay, cancels the
  purchase order if it is still drafted or approved, reaches Books once processed, and sends the client no message.
- The refund route needs `money: manage` in the caller's own places (`src/policy/console-routes.ts`, line 165).
- Every refund row needs a Razorpay refund ID (`migrations/0014_payments.sql`, line 41), so nothing can record a
  refund made outside Razorpay.
- A UPI payment taken at a visit is written as a captured payment with a `manual:` reference
  (`docs/decisions/0209-paid-at-the-visit-by-upi.md`).

## Change

- Ops with Money manage mark a custom order paid by recording the payment: amount, how it came (UPI, bank
  transfer or cash), its reference and date. It is written as a captured payment with a `manual:` reference, as ADR
  0209 does for UPI, gets the next receipt number, sends the client their receipt, and reaches Books. The purchase
  order is drafted. This replaces the earlier mark with no payment, because a refund needs a payment to reverse.
- To refund such an order, ops pay it back from the bank and record the refund on the order: amount, reference and date.
  It is written as a refund with a `manual:` ID, the payment shows refunded, the order and purchase order follow ADR
  0176 as a Razorpay refund does, and Books records the refund.
- Both routes, recording a payment and recording a refund, ask Money manage: `inOwnPlaces("money", "manage")`, as
  today's `POST /api/custom-orders/{id}/refund` does (`src/policy/console-routes.ts`). Each route gets its line in
  `test/node/policy/console-routes.test.ts`.
- A `manual:` reference already used is refused, so the same money is never recorded twice.
- Every custom-order refund, by Razorpay or by hand, sends the client a refund message: a new template, written,
  listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so nothing sends it before approval, and handed to
  the owner as a list to submit to MSG91 in the PR description.
- Each record is audited.
- Built from: "Custom order drawer, Ledger, receipts | Record payment and Record refund open a `FormDrawer` through
  `CheckPanel`; Books status is a badge with its reason" (the plan's row for asks 16, 17, 26 and 27).

## Not in scope

- Free custom orders for clients with a paid first fit (ask 16, the same PR).
- Changing the three refund reasons or refunding part of an order.
- Recording payments by hand for anything but a custom order.

## Done when

- A custom order marked paid by hand has a receipt with the next number, a payment in Books and a drafted purchase
  order.
- Its refund recorded by hand shows on the order, shows the payment refunded, cancels a drafted purchase order and
  reaches Books.
- A custom-order refund, by Razorpay or by hand, sends the client the refund message.
- The audit log shows who recorded each payment and refund.
- A login without Money manage is refused on both routes; a reused `manual:` reference is refused;
  `test/node/policy/console-routes.test.ts` holds both routes.
- The refund template is written and listed in `AWAITING_APPROVAL`, and the PR description lists it to submit.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 17 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Record a custom order's payment and refund by hand"
2. Who may record a custom order's payment or refund by hand? Options: 1. Money manage for both; 2. Care pays, Money
   refunds; 3. Customer care for both. **Answer:** "Money manage for both"
3. Said back: ops with Money manage record a custom order's payment taken outside Razorpay, which gives a receipt, a
   Books entry and a drafted purchase order, and record a bank refund on it the same way; every custom-order refund
   messages the client.
   Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time"
   (20 December 2026)

## Open

- The refund message's approval by MSG91 and the switch are a release step for the owner.
- Built in PR 12 with ask 16; PR 12 needs nothing merged first.
