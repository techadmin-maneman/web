# Tools by type and by place

- **Asked:** "Tools screen views" (the heading of ask 34 in the owner's tech plan for the week of 21 December 2026; the
  asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console
- **Size:** M

## Means

The Tools screen gets two views: by tool, one row per tool SKU that opens to its pieces, and by location, one row per
place. Retired and lost tools sit apart from the rest.

## Now

- The Tools screen lists tool pieces in one list, each by its label, who has it, where it stands and what it cost
  (`apps/ops/src/tools/ToolsScreen.tsx`, `docs/decisions/0378-tools-and-kits.md`).
- Who sees which places follows `docs/decisions/0155-the-stock-place-tree.md` point 6.

## Change

- Two views. By tool: one row per tool SKU with counts and cost, which expands to its pieces (an expanding table row,
  a new part in `packages/ui` and `/_kit`, light and dark, before the screen uses it). By location: one row per
  warehouse, hub, stockroom or kit.
- Retired and lost tools sit apart from the rest.
- Who sees what follows ADR 0155 point 6.
- Built from: "Tools, Items | Two views on a `Segmented` switch; Archive and Restore through `CheckPanel`; Delete is a
  `DeleteAction` that names why it is refused" (the plan's row for asks 34 and 35). The plan's "how screens are built"
  rule replaces that row's `CheckPanel` for Archive and Restore: they copy
  `apps/ops/src/items/Retirement.tsx` (Retiring asks for a day; Restoring is one press) or the `DeleteAction` archive
  pattern (`tone="danger"`, `ACTION_ICONS.archive`, ADR 0316 point 7), never `CheckPanel`.

## Not in scope

- Archiving and deleting SKUs (ask 35, the same PR).
- What can be done with a tool piece from its record (`apps/ops/src/tools/ToolDrawer.tsx`).

## Done when

- Both views give the same total count.
- A retired tool appears only in the gone group.
- A city login sees only the places ADR 0155 point 6 lets it see, in both views.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 34 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Tools screen views"
2. Said back: Tools shows two views, by tool SKU opening to its pieces and by place, with retired and lost tools kept
   apart. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a
   time" (20 December 2026)

## Open

- Built in PR 18 with ask 35; PR 18 needs nothing merged first.
