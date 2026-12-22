# 0428. Where Books stands, and why, on payments, receipts and claims

- Status: accepted, on the owner's approval of the drawn screens, 21 December 2026
- Date: 2026-12-21
- Topic: Money and Books
- Amends [0174](0174-custom-orders.md): a custom order's payment stays in Books with nothing set against it, and ops
  are not told
- Amends [0168](0168-bills-in-books.md): Books' refusal of a bill is kept on the receipt and shown in Purchasing
- Amends [0171](0171-vendor-credits.md): Books' refusal of a vendor credit is kept on the claim and shown in Purchasing
- Amends [0427](0427-free-and-hand-recorded-custom-orders.md): a free order may be cancelled while its purchase order
  is a draft

## Context

The Ledger showed a payment Books did not have yet as "Not yet", with no reason, and Purchasing did not say whether a
receipt's bill or a claim's vendor credit had reached Books at all. Books' reason for a refusal lived only in the alert
to ops, which ops can resolve. A custom order's payment was never set against an invoice, so it stayed "Not yet" for
good. The owner approved the plan on 20 December 2026 and the drawings on 21 December 2026.

## Decision

1. **Books' refusal is kept** on the payment, the receipt and the claim (`books_refused`, migration 0300), and on the
   refund (migration 0309): written by the pass when Books refuses, cleared when Books takes it, when ops mark the
   refusal's alert done (a refused apply is never asked again), and when a payment goes to ops as one with nothing to be
   set against. A payment Books has, refunded in full, reads Synced whatever was refused of it before, unless Books
   refused a refund of it: then it reads Books refused, with the words of the latest refund refused.
2. **The Ledger names where Books stands** as a badge: Synced; Waiting for the invoice; Recorded, not applied, for a
   custom order's payment Books has, and for one the pass found nothing to set against and told ops of
   (`books_unapplied`), which is kept on the payment (`books_unapplied_at`, migration 0309) and so stays once ops mark the
   alert done; No Books customer, once the pass has looked, and for a payment with no client
   or an erased one, as none is ever made; Books refused; Settle by hand, for a payment
   refunded in part with nothing kept, which the pass never sets against an invoice; Next sync, for a record the pass
   has not reached. A payment not taken shows a dash. The reasons come from
   the pass's own queries (`src/domain/money/payment-ledger.ts`), and the "In the books" filter picks each.
   The badge has a column of its own at every width, one status a cell; Books' words are in the row's drawer, which a
   payment's date and a claim's number open.
3. **A custom order's payment is recorded in Books and set against no invoice,** a payment by hand (ADR 0427) too. The
   fit's invoice is made out for the visit alone, so the order's money set against it would use up what the visit's own
   payment is owed. The Ledger says "Recorded, not applied", and ops are not told (no `books_unapplied`). Setting it
   against an invoice waits until the fit's invoice carries the custom order as its own line, at its order price (the
   owner's choice, 21 December 2026), which is a change of its own.
4. **Each receipt shows its bill's place in Books, and each claim its vendor credit's,** with the same badge: Synced,
   Books refused with Books' words, No Books vendor, Waiting for the bill (a claim whose receipt has no bill yet), Next
   sync, or a dash for a claim not settled as a credit (`src/domain/books/in-books.ts`). Claims get an "In the books"
   column and filter. Nothing new is sent to Books.
5. **Only a real failure tells ops.** A refusal tells ops at once, as before; a payment waiting for its invoice, a custom
   order's recorded and not applied, and a receipt or claim waiting on a refused vendor, tell nothing beyond the
   vendor's own refusal. A payment to settle by hand waits on ops alone, so Finance is told as each refund of it reaches
   Books (`books_unapplied`). So does a payment with no client, or one erased before a customer was made: Finance is told
   once, to record it by hand (`books_no_client`). Marking either task done keeps the day on the payment
   (`books_settled_at`, migration 0311): it then reads Synced, and the pass never records it as well. More of it
   refunded in part, it waits on Finance again.
6. **A free custom order may be cancelled until its purchase order is sent;** the same write cancels that purchase
   order. Care may while it is drafted. Once it is approved, only Supply chain MANAGE may, the right that cancels any
   purchase order. The ask stands on its own line beneath the order's row, as a supply plan line's does.

## Consequences

- Every custom order's payment Books has reads "Recorded, not applied" until it is refunded in full; ops settle it by
  hand in Books if they want it set against an invoice before then.
- Tests: `test/worker/money/payment-ledger.test.ts`, `test/worker/vendors/books-sync.test.ts`,
  `test/worker/vendors/books-bills.test.ts`, `test/worker/vendors/books-sync-kept.test.ts`,
  `test/worker/ops/ops-alerts.test.ts`, `test/worker/purchasing/custom-orders-by-hand.test.ts`,
  `test/dom/ops-custom-orders.test.ts`, `e2e/ops/ledger.e2e.ts`, `e2e/ops/purchasing.e2e.ts`,
  `e2e/ops/supplier-claims.e2e.ts`.
