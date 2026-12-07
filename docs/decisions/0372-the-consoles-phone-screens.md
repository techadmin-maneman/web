# 0372. The console's phone screens

- Status: accepted, on the owner's rulings of 7 December 2026 (the UI polish pass)
- Date: 2026-12-07
- Topic: The ops console
- Amends [0313](0313-the-settings-screens-to-the-22-november-redesign.md): on a phone Settings opens on its groups
- Amends [0235](0235-full-size-check-fixes.md): on a phone Dispatch's choices are lists
- Amends [0314](0314-change-everywhere-and-forms-in-a-grid.md): a form's boxes fill their cells

## Context

The console's phone screens were checked against the mobile design
(`design/ops-redesign/Ops Console Mobile.dc.html`). It gives the layout; the words, colours and type stay the console's
(ADR 0225). Dispatch stood every kind of visit and every technician as a chip, which filled half the screen before the
first visit, and its week was a desk's grid that scrolled sideways. Settings opened on its first page under two rows of
tabs. A page's one button had a line of its own beneath the title. A client's visits were a table's cards.

On 7 December the owner also found forms whose boxes ended at different places, a button off the line of the box
beside it, and a panel whose last row was taller than the rest.

## Decision

1. **Dispatch on a phone chooses from three lists**, the city, the kind of visit and the technician, in place of a chip
   for each. The day or week and Day or Week share one row. The day and the week each list one technician's visits,
   with their leave and the visits a proposed move would bring; the week goes a day at a time.
2. **Settings on a phone opens on its groups**, a row each naming the pages it holds. An open page has its group's pages
   as tabs, and a way back before its title. A desk still opens on the first page.
3. **A page's one button stands on the title's row**, beside the search; two or more have a row of their own.
4. **A client's visits on a phone are rows**: when, over what it is and who comes, how it stands at the end, and its
   buttons beneath.
5. **A cohort's drawer, and Every rate set's, name the city beneath the name**, not in a column, so no word breaks.
6. **Every box on a form's grid fills its cell**, whatever it holds, so a column's boxes start and end together, and a
   label on two lines lowers its neighbour's box with its own. In a drawer, off the grid, every box but a figure is as
   wide as the drawer; on a page a box off the grid keeps its width by what it holds.
7. **A panel that ends in a row ends with it.** The room at a panel's foot is for words and buttons; a row has its own.

## Consequences

- Dispatch's city is no longer a row of chips under its title on a phone; Today's still is.
- Tests: `e2e/ops/dispatch-phone.e2e.ts`, `e2e/ops/phones.e2e.ts`, `e2e/ops/alignment.e2e.ts`,
  `test/node/apps/ops/dom/ops-route.test.ts`.
