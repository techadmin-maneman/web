# Inventory's ten pages on the shared parts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 26
- **Area:** ops
- **Size:** L, in three groups of commits (a, b, c)
- **Needs first:** 21 (console: frame); 22 (console: client) for the booking step in part b
- **May change what a person sees:** change 6, on Purchasing: a purchase order opens in the right drawer, where it opened under the list.

## Means

Stock, Tools, Counts, Purchasing, Supply plan, Quality, Usage, Items, Kit templates and Suppliers keep their blocks, tabs, columns and words. Whatever a row opens is the right drawer, and a further step is in that same drawer. A tile that counts something opens its list, in the colour of its badge.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit's lines still stand on main.

- **An order opens under the list.** `purchasing/PurchasingScreen.tsx:153` draws `OrderPanel` beneath the table, and `:169` the older order a link names. Its Receive (`purchasing/Receiving.tsx:104`), Cancel (`purchasing/OrderPanel.tsx:177`) and Letterhead (`purchasing/Letterhead.tsx:199`) are drawers. "Delivered to" is a pencil (`purchasing/OrderPanel.tsx:279`). A claim already opens in the drawer (`purchasing/Claims.tsx:368`).
- **Tiles that do nothing, and one count in two colours**, as the code is before row 18. Quality's three (`quality/QualityScreen.tsx:150`) and Usage's three (`usage/UsageScreen.tsx:32`) open nothing. On Purchasing every tile that counts is "warning" (`purchasing/OrderFigures.tsx:19`) while the badge of an order to approve is "attention" (`purchasing/OrdersTable.tsx:34`). Open recalls are "warning" on the tile (`quality/QualityScreen.tsx:187`) and "attention" on the badge (`:112`).
- **A decided supply plan line opens nothing** (`supply-plan/Decided.tsx:59`), while one to decide opens `LineDrawer` (`supply-plan/SupplyPlanScreen.tsx:101`).
- **A drawer over a drawer.** Booking a replacement from a recall (`quality/Recall.tsx:107`) opens `BookVisit` over the recall (`:271`).
- **Taking something out of use** has five shapes: a form with a reason (`items/Retirement.tsx:127`, `tools/ToolDrawer.tsx:164`), a day (`apps/ops/src/packages/PackageFoot.tsx:130`), `DeleteAction` (`stock/PlacesPanel.tsx:173`, `suppliers/SupplierRecord.tsx:63`).
- About 64 look rules in the ten folders, 24 of them in the two printed sheets, which stay.

All 19 places: `places/26.md`. Those in `packages/`, `cities/`, `discount-codes/`, `staff/`, `prices/`, `referrals/` and `care/QuickReplies.tsx` are row 30's; `campaign-links/` is row 27's; "0%" against "+0%" (`content/supply-plan.ts:137`, `:146`) and 0 against a dash (`suppliers/Suppliers.tsx:158`) are row 9's.

**Drawings**

- `S-console`: six things that move to the drawer. `C-decide`, `C-price`: the drawer, its foot, its question, its steps. `C-payments`: tiles, filters and a table at a desk. No page of Inventory is drawn; keep each page's own blocks and take the look from these.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md`; `purchasing/PurchasingScreen.tsx:40-194`; `purchasing/OrderPanel.tsx`; `purchasing/OrdersTable.tsx`; `purchasing/OrderFigures.tsx`; `purchasing/Receiving.tsx`; `suppliers/SupplierScreen.tsx`; `quality/QualityScreen.tsx:130-230`; `quality/Recall.tsx:85-290`; `usage/UsageScreen.tsx`; `supply-plan/SupplyPlanScreen.tsx`, `supply-plan/Decided.tsx`, `supply-plan/LineDrawer.tsx`; `stock/StockForm.tsx:380-450`; `tools/ToolDrawer.tsx`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

### Part a: Purchasing and Suppliers

1. **The order's drawer** (change 6). `OrderPanel` becomes `OrderDrawer` in `purchasing/OrderDrawer.tsx` (new; delete `purchasing/OrderPanel.tsx`): a wide `Drawer` over the page.
   - Title: `titleOf` (the number and the supplier). `sub`: where it stands, in the words of `Standing`. The custom order it is for stays an underlined link to the client.
   - Body, in today's order: Delivered to, the lines table, the total line, and the note to the first approver.
   - Foot: `ActionBar` with what the order can take now, for those who may. `main`, in today's words: "Approve" or "Give second approval" while drafted, "Mark sent" once approved, "Receive" once sent. At the left, as icon buttons with their names read out: Cancel order, Close short, Print, in that order. An order with nothing to do shows Print alone.
   - Approve, Mark sent and Close short ask with `ConfirmSheet` in the foot's place, in the words of rows 1 and 20. Receive and Cancel order are `DrawerStep`s with Back. Cancel's reason is needed: its button stays live and marks the empty box, and the step, with today's "Cancel the order", is its question.
   - After a step the drawer stays open on the order as it now stands, the list behind it is read again, `say` says what was done, and the title takes the keyboard. A refusal stands above the foot. "Delivered to" is changed in the edit step.
2. **What opens it.** The whole row; an address (`#order-…`); an order just drafted. A tile only narrows the list.
   - An order the list leaves out (`OlderOrder`, `purchasing/PurchasingScreen.tsx:47`) opens the same drawer at once, and says inside it, in today's words, that it is loading, that it did not load (with Try again), or that there is none.
   - Closing puts the keyboard back on the order's row, or on the list's title where the row is not shown. `useRowPanel` goes from this page.
   - On a supplier's page an order still leads to Purchasing, with its drawer open.
3. **Receive** (`purchasing/Receiving.tsx`): the wide step, its boxes and lines as today, "Record receipt" at the foot. A box refused far above scrolls into view, as today.
4. **Tiles** (`purchasing/OrderFigures.tsx:19`): row 18 gives To approve and To send amber, and Late red. Check it, and give Claims the tone `lib/state-tones.ts` has for an open claim. None of them loses its link.
5. **Claims** (`purchasing/Claims.tsx:271`, `:368`), **draft** (`purchasing/DraftOrder.tsx`) and **Letterhead**: `Drawer`, buttons at the foot. Claiming and withdrawing a claim ask first, in the drawer, in row 20's words.
6. **Suppliers** (`suppliers/`): the list's row opens the supplier's page. `suppliers/SupplierScreen.tsx`'s tabs, facts and scorecard keep their places: `Tabs`, `Fact`, small `StatTile` (`:126`). Retiring a supplier is at once, with Undo.

### Part b: Quality, Usage and Supply plan

7. **Quality** (`quality/`).
   - Open recalls opens the recalls view on the page (`useViewAsked`), as the switch beneath does, in amber. Row 18 makes the tile; check that it moves to the view. The value at risk is a sum and the failures are a rate, so those two open nothing.
   - "Start a recall" stays in the head. Raising and closing a recall ask first, in the drawer, in the words of rows 1 and 20.
   - `quality/Recall.tsx:85-118`: "Book free" opens the booking as a `DrawerStep` of the recall, with Back, on the booking's body row 22 exported from `clients/BookVisit.tsx`. Booked, it goes back to the recall, which says so.
8. **Usage** (`usage/UsageScreen.tsx`): "Flagged" counts, so it opens its list: the page moves to the technicians' panel where one is flagged, otherwise to the places' panel, and its title takes the keyboard. With none flagged it opens nothing and has no arrow. The two sums open nothing. Row 18 makes the tile; check it. Tones follow the badges in the tables.
9. **Supply plan** (`supply-plan/`).
   - `supply-plan/Decided.tsx`: the whole row opens the same `LineDrawer`, with the facts and what was decided, and no foot.
   - `supply-plan/LineDrawer.tsx:190`: Reject left, Approve right, in an `ActionBar`. Approving one line or several asks first; rejecting is a `DrawerStep` with its reason. Several are approved from the place's own button, as today, and ask in the drawer (`supply-plan/LineGroup.tsx:103`).
   - Forecast and Events keep their tables, and `supply-plan/Accuracy.tsx:106` its `BarChart`. Removing an event is at once, with Undo.

### Part c: Stock, Counts, Tools, Items and Kit templates

10. **Stock** (`stock/`): its views and their switch stay.
    - `stock/StockForm.tsx:424`, `stock/UploadMovements.tsx:255`, `stock/RecordMovement.tsx:36`, `stock/Expiring.tsx:245`, `stock/InTransit.tsx:147`, `stock/PrintLabels.tsx:203`, `stock/PlacesPanel.tsx:278` and `:312`: `Drawer` with `ActionBar`, and `ConfirmSheet` for the check. Moving, writing off, losing and sending back ask first, as row 20 has them.
    - `stock/UploadMovements.tsx:142` and `purchasing/StockPhoto.tsx:54` use `FilePick` since row 13; check them. A photo is `Photo`.
11. **Counts** (`counts/`): the count's box is the drawer's own job and stays. The pills of `counts/CountList.tsx` are `ToggleGroup`. Finishing a count asks first.
12. **Tools** (`tools/`): the whole row opens `ToolDrawer`; each act in it that has a form is a `DrawerStep`, not a form under the facts.
13. **Items** (`items/`) and **Kit templates** (`kit-templates/`): the drawers they have, buttons at the foot. `items/ServiceUsage.tsx:188` changes in the edit step.
14. **Out of use**, in all ten folders: Retire has the `archive` icon and Delete the `trash` icon, wherever they stand. The words stay each thing's own.
    - Delete asks, in the drawer. A supplier, a supplier's item (`suppliers/SupplierItems.tsx:138`) and a place (`stock/PlacesPanel.tsx:173`) go at once, with Undo (row 20).
    - Retiring an item (`items/Retirement.tsx:127`) or a tool (`tools/ToolDrawer.tsx:164`) keeps its form, with its day or its reason, as a `DrawerStep`. The form is its question.
15. **Delete the look** in the ten folders' module css, each part its own. The printed sheets (`stock/label-sheet.module.css`, `purchasing/order-sheet.module.css`) keep theirs.

## Not in scope

- Joining tabs or pages, moving a tile, a chart in place of a table. Each would need approval first.
- What an order costs, who may approve it, what a count does to stock. No server file changes.
- The printed order and the printed labels.
- Settings' own stock, purchasing and supply plan pages: row 30. A technician's kit: row 29.
- `flows/`.

## Done when

- No order is drawn on the page at 1440 or 390 px, and one drawer is open at a time on all ten pages.
- Every tile on Purchasing, Quality and Usage that counts something opens it, in its badge's colour. Sums and rates have no arrow.
- The pull request names change 6 and carries before and after pictures.

**Checks by name**

- Part a: `e2e/ops/purchasing.e2e.ts`, `purchasing-cancel.e2e.ts`, `purchasing-delivery.e2e.ts`, `purchasing-figures.e2e.ts`, `supplier-claims.e2e.ts`, `suppliers.e2e.ts`; `test/dom/ops-letterhead.test.ts`; `test/node/apps/ops/purchasing-totals.test.ts`. The tests that say an order is "in view" when its link names one look in the drawer now.
- Part b: `e2e/ops/quality.e2e.ts`, `usage.e2e.ts`, `supply-plan.e2e.ts`; `test/dom/ops-quality.test.ts`, `ops-usage.test.ts`, `ops-supply-plan.test.ts`, `ops-supply-plan-planning.test.ts`.
- Part c: `e2e/ops/stock.e2e.ts`, `stock-expiring.e2e.ts`, `stock-figures.e2e.ts`, `stock-labels.e2e.ts`, `stock-places.e2e.ts`, `stock-upload.e2e.ts`, `counts.e2e.ts`, `consumables.e2e.ts`, `tools.e2e.ts`, `kit-templates.e2e.ts`; `test/dom/ops-counts.test.ts`, `ops-tools.test.ts`.
- Guards: `test/node/architecture/shared-controls.test.ts`, `one-library.test.ts`, `console-action-icons.test.ts`.
- New in `purchasing.e2e.ts`: a row opens the drawer and the list does not move; Approve asks, and Cancel sends nothing; Escape gives the keyboard back to the row.
- New in `quality.e2e.ts`: open recalls opens its view; a booking from a recall stands in one drawer and goes back to it.
- New in `supply-plan.e2e.ts`: a decided line opens with nothing to press.

## Questions asked

1. Change 6, as this ticket gives it? **Answer:** "ok with the others"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
