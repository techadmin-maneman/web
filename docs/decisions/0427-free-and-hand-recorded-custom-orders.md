# 0427. Free custom orders, and their payments and refunds recorded by hand

- Status: accepted, on the owner's approval of the drawn screens, 21 December 2026
- Date: 2026-12-21
- Topic: Money and Books
- Amends [0174](0174-custom-orders.md): a client with a paid first fit pays nothing, and the purchase order is drafted
  at once
- Amends [0176](0176-custom-order-refunds.md): a refund may be recorded by hand, and every refund messages the client
- Amends [0209](0209-paid-at-the-visit-by-upi.md): a custom order's payment taken outside Razorpay is marked `manual:`

## Context

A custom order could only be paid through its Razorpay link, and refunded only through Razorpay. A client who pays by
UPI or a bank transfer, or whose refund ops paid back from the bank, could not be written down, and a client whose first
fit was paid was still sent a link for their custom order. The owner approved the plan on 20 December 2026 and the
drawings on 21 December 2026.

## Decision

1. **A client with a paid first fit pays nothing for a custom order.** A paid first fit is a first-fit visit, not
   cancelled, with a visit payment captured or partly refunded (`PAYMENT_HELD`), or a one visit whose fit approval is
   paid (ADR 0358); a waived fit does not count. The server decides it when the order is raised, never the request.
   Such an order is saved at Rs. 0, marked paid at once and its purchase order drafted: no link, no payment message,
   nothing to Books. An amount of 0 without a paid first fit is refused, and below Rs. 1 as before (migration 0299).
2. **Raising opens in a right drawer** on the client's Pieces tab, for every client. For a client with a paid first
   fit, the price's place reads "Free" with the day that fit was paid: the orders' answer gives `first_fit_paid_at`,
   the earliest such payment, or null. Each order says how it was paid (`paid_by`: free, razorpay, upi, bank_transfer
   or cash), and the panel follows it: a free order's price reads "Free" and it has no Refund; an unpaid order has
   Record payment beside Cancel order; a paid order has one Refund button, whose drawer refunds through Razorpay or
   records a refund by hand, by how the order was paid.
3. **Money manage records a payment taken outside Razorpay** (`POST /api/custom-orders/{id}/payment`): the order's whole
   price, how it came (UPI, bank transfer or cash), its reference and the day. It is written as a captured payment whose
   Razorpay ID is the reference marked `manual:` (`src/policy/upi.ts`), with the next receipt reference; the client is
   sent their receipt (`custom_order_paid_v1`, in English and Hindi, waiting in `AWAITING_APPROVAL` too), Books records
   it as any payment, the order's Razorpay link is cancelled, and the purchase order is drafted. Any other amount, a day
   ahead, and a reference used already, by hand or for UPI at a visit, are refused.
4. **Money manage records a refund paid back from the bank** (`POST /api/custom-orders/{id}/refund-by-hand`), for an
   order paid by hand, for one of ADR 0176's reasons: the whole price, its reference and the day. It is written as a
   processed refund whose Razorpay ID is the reference marked `manual:`, the payment reads refunded, the order and its
   purchase order follow ADR 0176, and Books records it from the settlement bank account (ADR 0261), only while that
   account is set. An order paid through Razorpay is refunded through Razorpay.
5. **Every custom-order refund messages the client** (`custom_order_refunded_v1`, in English and Hindi), by Razorpay or
   by hand; it waits in `AWAITING_APPROVAL` until MSG91 approves it.
6. **Each record is audited,** with who made it.

## Consequences

- A payment by hand can never be asked of Razorpay, read back or refunded through it.
- Tests: `test/worker/purchasing/custom-orders-by-hand.test.ts`, `test/node/policy/console-routes.test.ts`,
  `test/dom/ops-custom-orders.test.ts`, `test/worker/vendors/books-sync-refunds.test.ts`.
