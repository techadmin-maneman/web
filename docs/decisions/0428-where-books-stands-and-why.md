# 0428. Where Books stands, and why, on payments, receipts and claims

- Status: accepted, on the owner's approval of the drawn screens, 21 December 2026
- Date: 2026-12-21
- Topic: Money and Books
- Amends [0174](0174-custom-orders.md): a custom order's payment waits in Books for its fit's invoice, which carries the
  order as its own line, and ops are not told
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
2. **The Ledger names where Books stands** as a badge: Synced; Waiting for the invoice, a custom order's payment until
   its fit is invoiced with it too; Recorded, not applied, for a payment the pass found nothing to set against and told
   ops of (`books_unapplied`), a custom order's whose fit was invoiced without it among them, which is kept on the
   payment (`books_unapplied_at`, migration 0309) and so stays once ops mark the alert done; No Books customer, once the
   pass has looked, and for a payment with no client
   or an erased one, as none is ever made; Books refused; Settle by hand, for a payment
   refunded in part with nothing kept, which the pass never sets against an invoice, unless all that went back was for
   add-ons taken off its visit (ADR 0431); Next sync, for a record the pass has not reached. A payment not taken shows a dash. The reasons come from
   the pass's own queries (`src/domain/money/payment-ledger.ts`), and the "In the books" filter picks each.
   The badge has a column of its own at every width, one status a cell; Books' words are in the row's drawer, which a
   payment's date and a claim's number open.
3. **A custom order is a line of its own on its fit's invoice** (the owner's choice, 21 December 2026), after the
   visit's and its add-ons' (ADR 0431): at its order price, a hair system under HSN 67042090, taxed at the fit's own GST
   (`src/domain/books/books-custom-orders.ts`). Its fit is the visit its piece was fitted on. A free order, one refunded
   and one whose piece was put back in the kit have no line. The order's payment, one by hand (ADR 0427) too, is
   recorded when it is taken and set against that invoice beside the visit's own. The order keeps the fit whose sent
   invoice carries it (`custom_orders.invoiced_fit_id`), and until then nothing is set, since against an invoice without
   the line it would use up what the visit's own payment is owed. An invoice sent without the line is never changed: ops
   are told once to invoice the order by hand (`books_unapplied`). In the app the order's payment says its invoice comes
   after the visit until the fit is done, then what that visit's own payment would say, and opens the fit's once it is
   sent; an order refunded before then offers its receipt alone (`src/domain/money/custom-order-invoice.ts`). The
   payment's page shows the GST within it at its fit's rate, or at its hair system's first fit's today until it is
   fitted (`src/domain/money/custom-order-gst.ts`).
4. **Each receipt shows its bill's place in Books, and each claim its vendor credit's,** with the same badge: Synced,
   Books refused with Books' words, No Books vendor, Waiting for the bill (a claim whose receipt has no bill yet), Next
   sync, or a dash for a claim not settled as a credit (`src/domain/books/in-books.ts`). Claims get an "In the books"
   column and filter. Nothing new is sent to Books.
5. **Only a real failure tells ops.** A refusal tells ops at once, as before; a payment waiting for its invoice, a custom
   order's waiting for its fit, and a receipt or claim waiting on a refused vendor, tell nothing beyond the
   vendor's own refusal. A payment to settle by hand waits on ops alone, so Finance is told as each refund of it reaches
   Books (`books_unapplied`). So does a payment with no client, or one erased before a customer was made: Finance is told
   once, to record it by hand (`books_no_client`). Marking either task done keeps the day on the payment
   (`books_settled_at`, migration 0311): it then reads Synced, and the pass never records it as well. More of it
   refunded in part, it waits on Finance again. A payment with no client that was recorded by hand and then refunded
   gives one task a refund, to record by hand too (`books_refund_no_client`); marking it done keeps the day on the refund
   (migration 0315), and a refund the payment's own task named asks for none.
6. **A free custom order may be cancelled until its purchase order is sent;** the same write cancels that purchase
   order. Care may while it is drafted. Once it is approved, only Supply chain MANAGE may, the right that cancels any
   purchase order. The ask stands on its own line beneath the order's row, as a supply plan line's does.

## Consequences

- A custom order fitted at a visit invoiced before its line was carried is invoiced by hand in Books, and its payment
  set against that by hand.
- Tests: `test/worker/money/payment-ledger.test.ts`, `test/worker/vendors/books-sync.test.ts`,
  `test/worker/vendors/books-custom-orders.test.ts`, `test/worker/app/custom-order-invoice.test.ts`,
  `test/worker/vendors/books-bills.test.ts`, `test/worker/vendors/books-sync-kept.test.ts`,
  `test/worker/ops/ops-alerts.test.ts`, `test/worker/purchasing/custom-orders-by-hand.test.ts`,
  `test/dom/ops-custom-orders.test.ts`, `e2e/ops/ledger.e2e.ts`, `e2e/ops/purchasing.e2e.ts`,
  `e2e/ops/supplier-claims.e2e.ts`.
