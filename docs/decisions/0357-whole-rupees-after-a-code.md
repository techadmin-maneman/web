# 0357. What the client pays after a code is a whole rupee

- Status: accepted, on the owner's rulings of 2 December 2026
- Amends [0274](0274-gst-on.md) on what a code leaves of a price (point 2), and [0108](0108-discount-codes.md)
- Date: 2026-12-02
- Topic: Money and Books

## Context

A code's figure is before GST, in whole rupees, and off a price set with its GST it takes that figure with its GST
added (0274, point 2). What was left came to the paisa: on 2 December 2026 a client on production entered a 99% code on
the one visit, and the app showed "From Rs. 209.58". Rs. 21,000 with its 18% in it is Rs. 17,796.61 before GST; 99% of
that is Rs. 17,619 in whole rupees, Rs. 20,790.42 with its GST, which left Rs. 209.58. The owner ruled: "customers
should only see whole numbers".

## Decision

1. **What a code leaves of a price comes to a whole rupee** (`discounted`, `src/policy/discount-codes.ts`): the
   nearest one, with half a rupee or less in the client's favour. 99% off Rs. 21,000 is Rs. 210. The figure before GST
   is worked out from the rupee paid; where nothing was rounded it stays the price's less the code's, as before. The
   code's own figure stays what it was, before GST and in whole rupees: the use records it, and the app's Payments
   shows it.
2. **Taking the code off gives back the price as set** (`undiscounted`), the rounded paise with it, so a client who
   removes a code at the pay step sees the price they started from.
3. **The invoice names the code's figure as its discount only where Books' own sum comes to what was paid**
   (`invoiceLine`, `src/policy/invoice-line.ts`): the price less the code's figure with its GST, as Books takes it.
   Where the rupee was rounded, the line is what was paid with no discount, which Books keeps to the paisa (0274).
4. **The app's GST split is in whole rupees** (`priceFigures`, `apps/app/src/lib/money.ts`): the figure before GST to
   the nearest rupee, and GST the rest, so "Rs. 210" splits "Rs. 178 + Rs. 32 GST". The invoice keeps its paise.
5. **Payments names what a code took off as the pay step did**, GST included: the price before the code, worked out
   as `undiscounted` does, less what was paid (`took_off`, `src/domain/money/client-payments.ts`). "Rs. 20,790 off"
   on both, where Payments said "Rs. 17,619 off", the figure before GST. The console keeps the figure before GST.

## Consequences

- The hold, the payment link, the payment and Books' invoice still agree to the paisa, now on a whole rupee.
- A code whose figure with its GST is not a whole rupee (most percentages, and amounts not a multiple of Rs. 50) is
  invoiced at what was paid, without its discount line; the console's record of the code and its use is unchanged.
- Tests: `test/node/policy/policy-discount-codes.test.ts` ("comes to a whole rupee", "gives back the price as set"),
  `test/worker/vendors/books-invoices.test.ts` ("came to the client's rupee"),
  `test/worker/booking/discount-code-entries.test.ts`, `test/worker/booking/discount-code-entries-site.test.ts`
  ("as their pay step did"), `test/node/front-ends/app-money.test.ts` ("splits in whole rupees"),
  `e2e/app/fitted-records.e2e.ts`.
