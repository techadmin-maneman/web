# 0402. Razorpay's fee, read from the payments in its payout

- Status: accepted, on the owner's yes of 13 December 2026
- Date: 2026-12-13
- Topic: Money and Books
- Amends [0261](0261-razorpay-money-in-books.md): point 3 took the fee from the settlement itself

## Context

Razorpay takes its fee, and the GST on it, from each payment before it pays the money out. Its settlement then names no
fee: `fees` and `tax` are 0 on every payout it has made us, by webhook and by API alike. We kept those zeros, so Books
recorded the payouts and never a fee: Razorpay Clearing held what Razorpay had already taken, and the GST on its fee was
never claimed. The figures are in its report of the payments in each day's payouts (`GET /v1/settlements/recon/combined`).

## Decision

1. **The fee is read from the report.** The hour's first catch-up reads, for each payout kept without its fee, the
   report of the day it was paid out, five payouts a run, the least asked for and then the newest first
   (`readSettlementFees`, `src/domain/money/razorpay-settlements.ts`). The settlement's own `fees` and `tax` are no longer read.
2. **A fee is kept only where the report adds up**: the payout's lines, what came in less what went out, must come to
   the amount paid to the bank. A report Razorpay is still writing is read again the next hour.
3. **A fee the report has not given in 48 hourly readings is asked for no more**, so no payout takes a place in the run
   for good. Finance are then told to record it in Books by hand, and why it was not read (`payout_fee:<payout>`).
4. **`razorpay_settlements.fee_read_at`** (migration 0276) marks a payout as read, one whose fee is truly nothing
   included, and `fee_tries` counts the readings that gave none. Payouts kept before it are read by the same catch-up, so none is corrected by hand.

## Consequences

- The payout reaches Books at once, as before, and its fee within about an hour, as its own expense.
- One more call to Razorpay for each payout, within the run's allowance.
- Tests: `test/worker/money/razorpay-settlements.test.ts`, `test/worker/vendors/razorpay-client.test.ts`.
