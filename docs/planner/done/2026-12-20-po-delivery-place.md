# A purchase order names where it is delivered

- **Asked:** "PO delivery place" (the heading of ask 33 in the owner's tech plan for the week of 21 December 2026; the
  asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

A purchase order names its delivery place: the warehouse, a hub or a stockroom. City ops with reach over that place
receive the delivery there, the stock lands in that place, and the purchase order PDF shows the address.

## Now

- Deliveries are received at the warehouse only (`/api/stock/deliveries` in `src/routes/ops/stock.ts`, "Stock received
  into the national warehouse"; receipts against purchase orders in `src/domain/purchasing/receipts.ts`).
- Recording one needs a national role (`need("supply_chain", "act")`, `src/policy/console-routes.ts`, line 111), as
  `docs/decisions/0155-the-stock-place-tree.md` point 5 has it.

## Change

- A purchase order names its delivery place: warehouse, hub or stockroom.
- City ops with reach over that place receive the delivery there, and the stock lands in that place. The receive route
  (`POST /api/purchase-orders/{id}/receipts`) checks reach over the place stored on the purchase order, never one in
  the request.
- After approval, the place can be changed only by those who may approve the purchase order,
  `need("supply_chain", "manage")` (`src/policy/console-routes.ts`).
- The purchase order PDF shows the delivery address.
- The Books bill doesn't change.
- This changes ADR 0155 point 5.
- Built from: "Supplier items, PO drawer | Add items opens a `FormDrawer` with the multiselect; figures change through
  `EditableRow`; delivery place is a field in the PO drawer" (the plan's row for asks 32 and 33).

## Not in scope

- Deliveries without a purchase order, which stay warehouse-only.
- The Books bill.
- Supplier items (ask 32, the same PR).

## Done when

- A purchase order for a Gurgaon stockroom is received there by Gurgaon ops.
- The stock shows in that stockroom.
- The purchase order PDF carries the stockroom's address.
- A delivery without a purchase order is still received at the warehouse only.
- A receipt naming another place in the request still lands at the stored place; a login out of reach of the stored
  place is refused.
- A login without `supply_chain: manage` cannot change the place after approval.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 33 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "PO delivery place"
2. Said back: each purchase order names the warehouse, a hub or a stockroom; city ops over that place receive it there,
   the stock lands there and the PDF shows the address, while deliveries without a purchase order stay at the
   warehouse. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two
   at a time" (20 December 2026)

## Open

- Built in PR 17 with ask 32; PR 17 needs nothing merged first.
- Default: after approval, only those who may approve a purchase order (`supply_chain: manage`) may change its delivery
  place. The worker confirms it with the owner.
