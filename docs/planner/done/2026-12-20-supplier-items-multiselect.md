# Add many supplier items at once, figures later

- **Asked:** "Supplier items" (the heading of ask 32 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

On a supplier's items, ops pick many items at once from a searchable list and fill their figures later. A blank
figure is flagged, and a purchase order refuses an item that has no price.

## Now

- A supplier's items are added one at a time with their figures (`apps/ops/src/suppliers/SupplierItems.tsx`, through
  `setSupplierItem` and `removeSupplierItem`).
- The kit in `packages/ui` has no searchable multiselect.

## Change

- Add items adds many items at once from a searchable list, with figures left blank; the supplier item figures become
  optional. It is built from `ListTools` + `Table` + `useRowSelection` (`packages/ui/ListTools.tsx`,
  `packages/ui/Table.tsx`, `packages/ui/useRowSelection.ts`) unless the worker says in the PR why they can't do it.
- The list stays a table; each figure changes through its Change (ADR 0314), and a blank figure shows a badge.
- A purchase order refuses an item that has no price.
- Only if those can't do it: a searchable multiselect is a new part, into `packages/ui` and `/_kit`, in the light and
  dark themes, before any screen uses it.
- Built from: "Supplier items, PO drawer | Add items opens a `FormDrawer` with the multiselect; figures change through
  `EditableRow`; delivery place is a field in the PO drawer" (the plan's row for asks 32 and 33).

## Not in scope

- The purchase order's delivery place (ask 33, the same PR).
- Changing how a figure is used once it is filled in.

## Done when

- Ten items can be added to a supplier in one go.
- Their blank figures are flagged with a badge, and each can be filled through its Change.
- A purchase order with an unpriced item is refused with the item named.
- Add items is built from `ListTools`, `Table` and `useRowSelection`, or the PR says why not and the new multiselect
  shows on `/_kit` in both themes.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 32 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Supplier items"
2. Said back: ops add many items to a supplier at once from a searchable list, leaving figures blank to fill later;
   blanks are flagged, and a purchase order refuses an unpriced item. Is that right? **Answer:** the owner approved the
   whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Built in PR 17 with ask 33; PR 17 needs nothing merged first.
