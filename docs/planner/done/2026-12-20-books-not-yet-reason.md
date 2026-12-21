# The Ledger says why a payment is "Not yet" in Books

- **Asked:** "Why a payment shows "Not yet" in Books" (the heading of ask 26 in the owner's tech plan for the week of 21
  December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API, Books
- **Size:** M

## Means

Where the Ledger shows a payment as "Not yet" in Books, it says why. The sync is fixed so custom-order payments reach
Books, and a real failure alerts ops while waiting for the invoice does not.

## Now

- The Ledger shows a payment's Books status as "Not yet" with no reason (`src/domain/money/payment-ledger.ts`,
  `booksOf`,
  line 61; drawn by `apps/ops/src/ledger/LedgerScreen.tsx`).
- The Books sync applies only visit payments (`src/domain/books/books-sync-payments.ts`, `paymentsToApply`, line 103,
  which takes `p.kind = 'visit'` at line 109), so a custom-order payment is never applied and stays "Not yet" for good.

## Change

- The Ledger says why a payment is "Not yet": waiting for the invoice, no Books customer, Books refused it (with Books'
  reason), or a custom order the sync never applies.
- Fix the sync so custom-order payments are applied.
- A real failure alerts ops; waiting for the invoice does not.
- Built from: "Custom order drawer, Ledger, receipts | Record payment and Record refund open a `FormDrawer` through
  `CheckPanel`; Books status is a badge with its reason" (the plan's row for asks 16, 17, 26 and 27).

## Not in scope

- Books status on purchase order receipts and supplier claims (ask 27, the same PR).
- Any other change to the Ledger or to how payments are sent to Books.

## Done when

- Every "Not yet" on the Ledger carries one of the four reasons.
- A custom-order payment reaches Books.
- A payment Books refused raises an alert to ops, and one waiting for its invoice does not.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 26 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Why a payment shows "Not yet" in Books"
2. Said back: each "Not yet" on the Ledger names its reason, custom-order payments start reaching Books, and only a
   real failure alerts ops. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan",
   then "Yes, two at a time" (20 December 2026)

## Open

- Built in PR 13 with ask 27, which needs PR 12 (asks 16 and 17) merged first, as manual custom-order payments add to
  what the sync applies.
