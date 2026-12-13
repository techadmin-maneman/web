# 0393. Fit revenue and total revenue

- Status: accepted, on the owner's yes of 13 December 2026
- Date: 2026-12-13
- Topic: Money and Books
- Amends [0288](0288-attribution-and-conversions.md): the funnel gives every payment's revenue beside the first fits'
- Amends [0338](0338-every-use.md): a code's revenue is before GST

## Context

Revenue meant two things. The funnel's was the first fits' alone, before GST; a discount code's was whatever its
bookings paid, GST included. The owner asked for fit revenue to be told from total revenue, and chose both, side by
side.

## Decision

1. **Revenue is what payments brought in, before GST and after refunds**, on every screen
   (`src/domain/money/net-revenue.ts`). A payment refunded in part counts the same part of its amount before GST. One
   taken before payments kept that amount counts in full.
2. **Money received, with GST, is called Collected or Paid**, never revenue: Payments' Collected, a client's Paid.
3. **Fit revenue is first fits only. Total revenue is every payment clients made**: fits, service visits, replacements
   and late fees. The funnel shows both, as figures and for each channel; a channel's return on its spend stays the
   first fits' over the spend.
4. **Total revenue is of the period's payments**, by the day each was paid, in the channel its client came by. A payment
   by a client who came years ago counts in the week it was made, so a channel may have revenue and no new clients.

## Consequences

- A code's revenue reads lower than before by its GST; nothing stored changed.
- `GET /api/growth/acquisition` gains `revenue` on each row and the totals, and the funnel's CSV a column.
- Tests: `test/worker/ops/growth-acquisition.test.ts`, `test/worker/money/discount-codes.test.ts` and
  `e2e/ops/funnel.e2e.ts`.
