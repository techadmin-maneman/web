# A custom order is free for a client with a paid first fit

- **Asked:** "Custom order free with a paid fit" (the heading of ask 16 in the owner's tech plan for the week of 21
  December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

When the client has a paid first fit, their custom order costs them nothing: no payment link, no payment message, and
the purchase order is drafted at once. A client without a paid first fit is charged for a custom order as today.

## Now

- Creating a custom order always sends a Razorpay link and a WhatsApp payment message
  (`src/routes/ops/custom-orders.ts`,
  lines 247 to 260, calling `sendCustomOrderLink` in `src/domain/money/custom-order-links.ts`).
- The amount must be at least 100 paise (`src/routes/ops/custom-orders.ts`, line 111); the table itself asks only for
  more than nought (`migrations/0147_custom_orders.sql`, line 20).
- The purchase order is drafted only after payment (`docs/decisions/0174-custom-orders.md`).
- A captured or partly refunded payment is `PAYMENT_HELD` (`src/config/statuses.ts`); a one visit's fit approval is in
  `src/domain/money/fit-approvals.ts` (`docs/decisions/0358-the-fit-is-paid-before-it-starts.md`).

## Change

- When the client has a paid first fit, the custom order is free: no link, no payment message, and the purchase order is
  drafted at once.
- The amount may be 0 in that case, and nothing goes to Books. "Paid first fit" is decided on the server when the order
  is raised, never taken from the request; an amount of 0 without one is refused, and the 100-paise minimum stays
  otherwise.
- A paid first fit is a first-fit visit, not cancelled, with a captured or partly refunded visit payment
  (`PAYMENT_HELD`), or a one visit whose fit approval is paid (`fit_approvals`, ADR 0358).
- Built from: "Custom order drawer, Ledger, receipts | Record payment and Record refund open a `FormDrawer` through
  `CheckPanel`; Books status is a badge with its reason" (the plan's row for asks 16, 17, 26 and 27).

## Not in scope

- Recording a custom order's payment or refund by hand (ask 17, the same PR).
- Any change to custom orders for a client without a paid first fit.
- Custom order prices, refunds and the Books sync.

## Done when

- A custom order for a client with a paid first fit drafts its purchase order at once, with no link and no payment
  message sent.
- That order may be saved with an amount of 0, and nothing for it reaches Books.
- A custom order for a client without a paid first fit still sends the link as today.
- An amount of 0 for a client without a paid first fit is refused, and below 100 paise is refused as today; a test
  shows the server decides the paid first fit at order time.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 16 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Custom order free with a paid fit"
2. Said back: when the client has a paid first fit, a custom order is free, so no link or payment message goes and its
   purchase order is drafted at once; everyone else is charged as today. Is that right? **Answer:** the owner approved
   the whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Built in PR 12 with ask 17; PR 12 needs nothing merged first.
- The plan placed the 100-paise minimum in migration 0147; on `origin/main` it is the route's schema
  (`src/routes/ops/custom-orders.ts`, line 111), so both the schema and the zero case need the change.
