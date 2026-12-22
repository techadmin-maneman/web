# The rest of the inventory module, redesigned to world class

- **Asked:** "Expand the scope and redesign the rest of the inventory module as well (apart from whatever is being done
  as part of other PRs). I want world class output in line with how the rest of the module looks" (the owner, 21
  December 2026 19:48, on approving PR 17's designs)
- **Area:** console
- **Size:** L (designs first; the build may split in two once the designs are approved)

## Means

Every inventory screen not already being changed by another pull request is looked at against the best products at
the same job and redrawn to world class, in the console's own look: the parts in `packages/ui`, the words already in
the app, and the patterns the rest of the console uses (adding opens a right `FormDrawer`, values change where they
read). Nothing is built until the owner approves the drawings.

## Now

The Inventory menu (`apps/ops/src/route.ts`): Stock (its On hand, Expiring, Movements, Labels and Places tabs,
`apps/ops/src/stock/`), Tools, Counts (`counts/`), Purchasing (`purchasing/`), Supply plan (`supply-plan/`), Quality
(`quality/`), Usage (`usage/`), Items (`items/`), Kit templates (`kit-templates/`, `kit/`) and Suppliers
(`suppliers/`).

## Change

- In scope: Stock (On hand, Expiring, Movements, Labels, and the Places list), Counts, Supply plan, Quality, Usage,
  Kit templates, and the Purchasing and Suppliers list pages as wholes.
- Not here, as other pull requests change them: PR 17 (a supplier's items and Add items, a purchase order's delivery
  place, a place's delivery address), PR 18 (Items: archive and delete SKUs; Tools by type and by place), PR 13 (Books
  status on receipts and claims, merged). Draw this PR's screens as those leave them, and never redraw their parts.
- For each screen, as `.claude/rules/designs.md` says: its job (who opens it, what they decide there, the two or three
  questions it answers at a glance), the best three to five products at that job with pictures, today's screen held
  against them (every figure, column and button says who acts on it; one nobody acts on goes), and what our data
  supports. Then A and B where there is a real choice, every state, 390 and 1440, close-ups.
- Consistency is part of world class here: the same table, filter, empty, loading and refused patterns across every
  inventory screen, matching the screens already redesigned (Purchasing's orders panel, Suppliers' drawer).

## Not in scope

- What PRs 13, 17 and 18 change (above). Any change to how stock is counted, moved or valued, unless a screen cannot
  be made right without one: then ask.

## Done when

- The owner has approved the drawings of every in-scope screen, and each is built as approved, in one pull request or
  two (split by screen once the designs are approved).

## Questions asked

1. The owner's words above. Said back: the inventory screens no other PR touches are researched, redrawn and built
   in the console's own look; nothing built before approval. **Answer:** the owner's message itself (21 Dec 19:48).

## Open

The build is split by screen, as the owner approved. The first pull request builds Stock (On hand, Expiring, Movements,
Labels and Places) and Counts. Still to build, from the same approved drawings: Purchasing, Supply plan, Quality, Usage,
Kit templates and the Suppliers list. This ticket moves to `docs/planner/done/` with those.
