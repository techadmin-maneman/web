# Receipts and claims show whether they reached Books

- **Asked:** "POs and Books" (the heading of ask 27 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API, Books
- **Size:** M

## Means

The console shows whether each purchase order receipt reached Books as a bill and each supplier claim as a vendor
credit, with the same reasons and alerts as the Ledger (ask 26). Bills only: nothing new is sent to Books.

## Now

- A received purchase order becomes a Books bill (`src/domain/books/books-bills.ts`,
  `docs/decisions/0168-bills-in-books.md`).
- A supplier claim becomes a vendor credit (`src/domain/books/books-credits.ts`,
  `docs/decisions/0171-vendor-credits.md`).
- The console doesn't show whether either reached Books: nothing under `apps/ops/src/purchasing/` (receipts in
  `apps/ops/src/purchasing/Receiving.tsx`, claims in `apps/ops/src/purchasing/Claims.tsx`) mentions Books.

## Change

- Each receipt shows its Books bill status and each claim shows its vendor-credit status.
- The same reasons and alerts as ask 26.
- Built from: "Custom order drawer, Ledger, receipts | Record payment and Record refund open a `FormDrawer` through
  `CheckPanel`; Books status is a badge with its reason" (the plan's row for asks 16, 17, 26 and 27).

## Not in scope

- Sending anything new to Books: bills only, nothing new is sent.
- Changing how bills or vendor credits are made.

## Done when

- A receipt whose bill failed shows the failure and its reason.
- Each claim shows its vendor-credit status.
- A real failure raises the same alert to ops as ask 26.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 27 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "POs and Books"
2. Said back: each receipt shows its Books bill status and each claim its vendor-credit status, with the Ledger's
   reasons and alerts, and nothing new goes to Books. Is that right? **Answer:** the owner approved the whole plan:
   "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Built in PR 13 with ask 26, which needs PR 12 (asks 16 and 17) merged first.
