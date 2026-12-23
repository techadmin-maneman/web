# Books settles a visit's payment by itself when a paid add-on is taken off

- **Asked:** "yEs, let the system do it" (23 December 2026), to the question below
- **Area:** money, books
- **Size:** S

## Means

A client pays for a visit and an add-on together, the add-on is taken off, and its part is given back. The rest of that payment is set against the visit's invoice in Books by the system, not by Finance.

## Now

- Books applies only a payment that is wholly kept (`src/domain/books/books-sync-payments.ts:223`), so one with a part given back reads "Settle by hand" (`src/domain/money/payment-ledger.ts:92`) and Finance gets an alert (`books-sync-payments.ts:413-430`).
- The visit's invoice already leaves the add-on out (`src/domain/books/books-sold.ts:122`).

## Change

- Where all that was given back is for add-ons taken off, what is left of the payment is applied to the visit's invoice, once the refund is in Books. No badge, no alert, nothing for Finance.
- While that refund is still on its way, the payment waits: nothing is applied and nobody is told to refund what is left over.
- Any other part refund stays by hand, as now. So does an add-on's together with another.
- A payment already waiting for this is settled the same way and its alert closed. One Finance has marked settled is left alone.

## Not in scope

- Advances, custom orders, and goodwill refunds.

## Done when

- By test: one add-on taken off, two taken off, one with a discount code, one with another part refund (by hand), a refund that fails, one still on its way as the invoice goes in, one marked settled by Finance, and the pass run twice (applied once).
- The payment, the refund, the invoice and what is applied add up to nothing left over.

## Questions asked

1. When a paid add-on is taken off, should the system settle the rest of the payment in Books, rather than someone by hand? Suggested: yes. **Answer:** "yEs, let the system do it"

## Open

- Nothing. Each refund now keeps what it gave back, an add-on or not (`refunds.gave_back`), from the receipt it was asked for under. One made before that is told by its sum, once (`src/domain/money/older-add-on-refunds.ts`), so an older goodwill refund of exactly an add-on's sum, on a visit with that add-on taken off, still counts as the add-on's.
