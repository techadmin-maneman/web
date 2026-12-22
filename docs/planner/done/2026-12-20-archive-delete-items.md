# Archive, restore and delete items

- **Asked:** "Archive and delete items" (the heading of ask 35 in the owner's tech plan for the week of 21 December
  2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

Every consumable and tool SKU on Items can be archived and restored. An SKU made by mistake, never stocked, ordered,
listed by a supplier, used on a visit or tied to a tool piece, can be deleted; any other delete is refused with the
reason. Tool pieces keep retire and lost, with no delete.

## Now

- Archiving exists in the API for any SKU (`POST /api/consumables/{code}/retire`, `src/routes/ops/consumables.ts`, line
  206; `retireConsumable`, `src/domain/inventory/consumables.ts`, line 292), with Hair systems offering it
  (`apps/ops/src/packages/HairSystems.tsx`).
- The plan read that nothing can be deleted. On `origin/main`, an item's record on Items
  (`apps/ops/src/items/ConsumableRecord.tsx`) already has Retire, Restore and Delete at its foot, each shown by access,
  and the record serves tool SKUs too.
- That delete (`deleteConsumable`, `src/domain/inventory/consumables.ts`) goes through only while no stock of it has
  moved, none is held and no job has used it; any other row that names it refuses through the foreign key. Every
  refusal reads the same, that its stock has moved (`apps/ops/src/content/settings.ts`, line 826).
- Tool pieces have retire and lost (`apps/ops/src/tools/ToolDrawer.tsx`), with no delete.

## Change

- Archive and Restore on Items for every consumable and tool SKU, reusing that endpoint. They copy
  `apps/ops/src/items/Retirement.tsx` (Retiring asks for a day; Restoring is one press) or the `DeleteAction` archive
  pattern (`tone="danger"`, `ACTION_ICONS.archive`, ADR 0316 point 7), never `CheckPanel`.
- Delete only an SKU that was never stocked, ordered, listed by a supplier, used on a visit or tied to a tool piece;
  otherwise delete is refused with the reason.
- Built from: "Tools, Items | Two views on a `Segmented` switch; Archive and Restore through `CheckPanel`; Delete is a
  `DeleteAction` that names why it is refused" (the plan's row for asks 34 and 35). The plan's "how screens are built"
  rule replaces that row's
  `CheckPanel` for Archive and Restore, as the first bullet says.

## Not in scope

- Deleting tool pieces: they keep retire and lost as today, with no delete.
- The Tools screen's views (ask 34, the same PR).
- Deleting suppliers, services or stock places.

## Done when

- An SKU made by mistake can be deleted.
- One with stock is refused with "has stock", and one ordered, listed by a supplier, used on a visit or tied to a tool
  piece is refused with that reason.
- An archived SKU can be restored, for a consumable and for a tool SKU.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 35 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Archive and delete items"
2. Said back: every consumable and tool SKU can be archived and restored on Items, and deleted only if nothing ever used
   it, with a refusal that says why; tool pieces keep retire and lost. Is that right? **Answer:** the owner approved the
   whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Much of this is on `origin/main` already (the Items record's Retire, Restore and Delete). The build checks that each
  shows for every consumable and tool SKU through `Retirement.tsx`'s pattern and `DeleteAction`, widens the delete rule
  to the five
  listed, and names the reason for each refusal.
- Built in PR 18 with ask 34; PR 18 needs nothing merged first.
