# One row, one table, one foot

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 16
- **Area:** packages, with the console's callers
- **Size:** L. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 11 (buttons, links, the toolbar), 14 (days, times, choices), 15 (the message and the question); through them 7, 8, 9, 10
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Every list in the three apps is drawn by one row or one table. A table's heads stay in view, a press shows at once, and every long list ends the same way. Ticking rows never moves the table.

## Now

- **Heads do not always stay.** `packages/ui/table.module.css:63-65` makes them sticky, but `.scroll` (`:539`) is its own scroll box, so in the 75 places that use `TableScroll` the heads stick to that box and leave with the page.
- **No press.** `table.module.css` and `list-row.module.css` have a hover and no `:active`.
- **Four ways to page.** `TableEnd` (`TableTools.tsx:384`, 74 uses) is bare words with an arrow. `Pager.tsx` and `ListTools.tsx` serve one screen, `apps/ops/src/suppliers/SupplierItems.tsx:255`. `ListPages` (`apps/ops/src/lib/list-pages.tsx:51`) serves `leads/LeadsScreen.tsx:167` and `clients/ClientList.tsx:316`.
- **The ticked bar pushes the table down.** `ChosenActions.tsx:342-367` and `SelectionBar.tsx` stand above it. Its question is a small menu (`ChosenButton`, `:257`). Rows go one by one with "Deleting…" and no count.
- **Three ways to fold.** `Disclosure.tsx`, `ExpandRows.tsx` and `Apart.tsx` (row 18).
- **A row's first cell** is drawn by `RowHead.tsx` in 78 places and by hand in 54 more.
- **Figures** are set right by `FIGURE` (`Table.tsx:197`), and again by hand in six stylesheets: `care/care.module.css:24`, `discount-codes/discount-codes.module.css:22`, `ledger/ledger.module.css:3`, `partner-commission/partner-commission.module.css:7`, `referrals/partners.module.css:7`, `technician-pay/technician-pay.module.css:11`.
- **Five things a click on a row does.** 23 lists open a drawer from the name alone, six from the whole row, `activity/Entries.tsx:77` from the time alone, `counts/CountList.tsx:93` from an icon.

All 101 places: `places/16.md`. Its lines are two commits old; none is fixed since.

**Drawings**

- `P-b6`: every size above; the row, the fold, the table, the ticked bar and the phone list. Its "One decision at a time" is row 18's.
- `C-leads`, `C-tasksall`, `C-payments`: a table, its filters and its foot on a real page. `C-pleads`: the same on a phone.

Drawings win on look; the code wins on which columns, filters, buttons and words a list holds. So these drawn things are not built: "1 to 50 of 312" under a table that says no count today, Stop, a cross on each filter, and several values in one filter.

**Start from**

`packages/ui/Table.tsx`, `table.module.css:40-120, 440-560, 640-760`, `TableTools.tsx`, `useTableView.ts`, `ListRow.tsx`, `ChosenActions.tsx:180-367`, `SelectionBar.tsx`, `useRowSelection.ts`, `ExpandRows.tsx`, `Disclosure.tsx`; then `apps/ops/src/frame/shell.module.css:110-135`, `apps/ops/src/spend/SpendTable.tsx`, `apps/ops/src/suppliers/SupplierItems.tsx:240-310`, `apps/ops/src/tasks/BulkActions.tsx`.

## Change

Look values are row 7's and 8's names. Corners 10, 14, 20, 8 inside a track or menu, 6 on a tick and fully round are `--radius-control`, `--radius-card`, `--radius-sheet`, `--radius-inner`, `--radius-tick` and `--radius-pill`. Type no colour or corner that has a name.

### Part a: the row and the fold

1. **`ListRow`** (`ListRow.tsx`, `list-row.module.css`). Its props stay. Add `waiting` (new): the row drawn as a placeholder.
   - At least 64 px high, 12 px between lead and words, words with 10 px above and beneath. Title in `body`, medium, `--ui-text`; second line in `secondary`. A 1 px `--ui-line` rule between rows, none after the last.
   - End figure 16 px semibold, tabular, never cut. When the title and the figure do not fit on one line the figure goes under the second line; it is not squeezed.
   - Chevron 20 px, `--ui-line-control`, on a row that opens something in the app. A row that leaves the app (`href`) has the up-right arrow, 18 px, `--ui-text-muted`, and "opens in a new tab" read out. A row that does nothing has neither, no hover and no pointer.
   - Pressed: ground `--ui-pressed`, corner 10, reaching 8 px past the words each side, at once, no fade in. Hover, with a mouse only: `--ui-tint`. Focus: the shared ring, drawn inside.
   - `current` works on a link row as on a button row: ground `--ui-pressed` and `aria-current="true"`.
   - Lead mark 36 px round on `--ui-pressed`.
2. **Rows that unfold.** `Disclosure`, `ExpandRows` and `ExpandListRow` keep their names and props and share one look: a box with a 1 px `--ui-line` edge and corner 14; a row 52 px high, 16 px each side, name 14 px medium, figure 14 px semibold; an 18 px chevron that turns from right to down in 160 ms; the open row on `--ui-tint`. What is beneath eases open in 240 ms and stands 46 px in, rows 44 px high. With reduced motion it opens at once and the arrow does not turn. It lights on press like step 1. `aria-expanded` is on the button; a native `details` keeps its own.
   On the site (`site/src/islands/home/FounderNote.tsx:13`, `site/src/islands/invite/HowItWorks.tsx:45`) `Disclosure` keeps today's look and place: pass `look="site"` (new) and leave its rules as they are.
3. **`RowHead`** folds into `Table.tsx`: export `RowHead` from there with the same props (mark, name, detail), and delete `RowHead.tsx` and its rules in `forms.module.css`. The name wraps between words, in `body`, medium, the detail in `caption`. Change the 78 imports.

### Part b: the table, its filters and its foot

4. **`Table` and `TableScroll`.**
   - Panel edge 1 px `--ui-line`, corner 14. Heads 40 px high, in `caption` with `strong`; the sorted one `--ui-text` with a 14 px arrow. Rows at least 52 px, words in `body`, 16 px at each side, 14 px between columns. Set `--table-row-height` to 52 px in `apps/ops/src/styles/tokens.css`.
   - **Heads stay.** `TableScroll` measures itself with a `ResizeObserver`. Where the table fits its box, the box is `overflow: visible`, so the heads stick to the page as `--heads-top` says. Where it is wider, the box scrolls sideways and has `max-height: calc(100dvh - 160px)` with its own upright scroll, so the heads and the sideways bar are both in view. The last column of buttons stays stuck right as today. Once anything has scrolled beneath the heads they carry `0 2px 6px rgba(11, 18, 32, .05)`.
   - Hover `--ui-tint`, pressed `--ui-pressed` at once, ticked `--ui-pressed`. A row with nothing to open has no hover and no pointer.
   - A head that sorts shows its arrow when sorted, and in `--ui-line-control` on hover and on focus. `aria-sort` as today.
   - Figures and money stand right, words left. Delete the six copies of `FIGURE` named above and use it. Move to the right with `FIGURE`: `suppliers/SupplierItems.tsx:294, 301, 302`, `technician-pay/GradeFrom.tsx:186`, `kit-templates/RequestDecision.tsx:73, 74`, `technicians/KitPanels.tsx:154, 155, 296`. Move back to the left, since it is a sentence: `apps/ops/src/packages/PackagesScreen.tsx:117, 123`. The printed order (`purchasing/OrderSheet.tsx:98-101`) stays.
   - Column widths come from `columnWidth`. The tables that set `min-width: var(--ops-table-min)` keep it; they are the wide ones the box scrolls.
5. **The whole row opens.** `RowOpener` (`Table.tsx:143`) becomes the way every row opens: the name is the button or link the keyboard reaches, and its press area covers the row (`::after`, `inset: 0`). Buttons and boxes in the row stand over it. Text in the row can still be selected. Move the 23 lists whose name opens a drawer, `activity/Entries.tsx:77` and `counts/CountList.tsx:93` (its icon goes; the name opens the count). Rows that open nothing today still open nothing.
6. **On a phone (600 px and under).** Lists that use `ViewRows` (26) keep it and get step 1's row in a white card, corner 14, 16 px each side. The others keep their cards (`data-cards`, `table.module.css:687` on) with the same names and order: white, corner 14, 12 px between, the name in `body`, medium, each pair in `secondary` with its name muted at the left and its value right.
7. **`Narrowing`** (`TableTools.tsx:152`) draws every filter over a list.
   - Each filter stays the `Select` it is, in row 13's `pill` look: 34 px high (48 on a phone), fully round, filled navy once it narrows, with its words as today ("Status: Active"). It takes one value, as today, and `useTableView.ts` does not change.
   - Search, period and pills stand in today's order and place. The period is row 14's one control through `PeriodRange`, for every `DateRange` over a list.
   - On a phone the bar holds what it holds today, in today's places. The two lists that have a filters button today (`lib/ListNarrowing.tsx`) keep it, on `DrawerButton`; no other list gains one.
   - How many match is said beside Clear as today, and read out (`role="status"`) 500 ms after the last change.
   - Clear empties the search, every pill and the period, and puts the focus in the search. Escape in a full search box empties it first.
8. **One foot.** `TableEnd` draws every list's end: today's "Show more" as a `secondary` button, `size="control"`, 14 px under the table, only where there is more to show. The new rows appear beneath, focus stays on the button, and the new range is read out, not drawn, in the words of `LIST_TOOLS.pages.range`.
   - Props: `view` and `empty` as today, or `foot` (new: `from`, `to`, `total?`, `words?`, `onPrevious?`, `onNext?`) for a list paged by the API. `lib/list-pages.tsx` keeps `useListPages` and its page or range words, and draws the foot with its two buttons in today's places.
   - `Pager` and `ListTools` go. `SupplierItems.tsx:255` uses `Narrowing` and `TableEnd`, its words from `words.ts` as today.
   - The place is kept when a read brings the rows again: a list shown to 150 stays at 150.
   - Delete `Pager.tsx`, `ListTools.tsx`, their styles and exports.

### Part c: rows ticked

9. **`SelectionBar`** stands at the foot of the list, not above it. Its holder is `position: sticky`, `bottom: 16px` (on a phone 8 px above the tab bar), with no height of its own, so ticking moves nothing. It slides up 16 px and fades in 160 ms, and leaves the same way; with reduced motion it fades. While rows are ticked the list has 72 px of room beneath its last row.
   - `--ink` with `data-ground="ink"`, corner 14, padding 8 8 8 20. "2 chosen" in `secondary` with `strong`, `aria-live="polite"`. The first action in words, `variant="gold"`, 40 px (48 on a phone); the others white icon buttons with names; a cross at the end named `tables.clearChosen`. Escape clears the ticks when no panel is open.
   - Boxes in the table: 24 px, corner 6, navy when ticked. The head's box shows a dash when some are ticked.
10. **`ChosenActions`.** `ChosenAction` gains `drawer` (new, optional): a function given the rows and a `close`, returning the drawer the single act opens, titled with the count. Without it, an act that cannot be undone asks with row 15's `ConfirmSheet` in the right drawer (`ask`, today's words, as its `title`), and one that can goes at once.
    - While it runs, the bar reads today's `sending` words and `tables.count` ("Deleting… 4 of 12") over a 6 px line, fully round, white on white at 25%. Nothing stops it but a lost connection, as today. `done(count)` is said with row 15's `say`, with Undo when `undo` (new, optional: one row put back) is given.
    - A row refused stays ticked, has the red rule at its left (`rowRule("error")`) and its reason under its name.
    - Offline or no answer still stops the run, as `sentOneByOne` does (`:185`).
    - `ChosenButton`, `ChosenSaid` and the `Popover` question go. `ChosenPlace` keeps the focus as it does today.
11. **Callers.** `campaign-links/CampaignLinksScreen.tsx:265`, `care/QuickReplies.tsx:186`, `discount-codes/CodesTable.tsx:230`, `settings/Blackouts.tsx:298`, `settings/QcPoints.tsx:162`, `spend/SpendTable.tsx:155`, `areas/Chosen.tsx` (its own bar), `tasks/BulkActions.tsx:247`, `stock/LabelTable.tsx:162`. Lists with no boxes today get none.
12. **README and page.** One line each: "`ListRow` for a line a person opens; `Table` for columns to compare; `Disclosure` for more of the same thing." Take out `Pager`, `ListTools`, `RowHead`'s own row. On the library's page show each part empty, loading, one row, long words, ticked, running and refused, at 320, 390 and 1440 px and at 130% text.

Exports after this ticket: `ListRow`, `ListRows`, `ViewRow`, `ViewRows` (from `ListRow`), `Disclosure`, `ExpandRows`, `ExpandedRow`, `ExpandListRow`, `useOpened` (from `ExpandRows`), from `Table`: `Table`, `TableScroll`, `RowHead`, `RowOpener`, `RowActions`, `SortButton`, `CellDetail`, `ChooseAll`, `FIGURE`, `SUM`, `ACTIONS`, `CHOOSE`, `MUTED_ROW`, `rowRule`, `givesWay`, `columnWidth`; from `TableTools`: `SortHeads`, `SortOnce`, `PeriodRange`, `Narrowing`, `TableTotal`, `ListTotal`, `TableEnd`; `useTableView`; `SelectionBar`; from `ChosenActions`: `ChosenActions`, `useChoosing`, `useChoosingRows`, `useChosenRun`, `ChooseHead`, `ChooseRow`, `ChooseBox`, `ChooseLine`, `ChosenPlace`, `deletingChosen`. Gone: `Pager`, `ListTools`, `ChosenButton`, `ChosenSaid`, `ruledDisclosureLook`.

## Not in scope

- A drawer for rows that open nothing today (`clients/Visits.tsx:430`, `clients/MoneyRecords.tsx:129, 226, 292`).
- More rows for the nine lists that say "Showing the first" (`ledger/LedgerScreen.tsx:317`, `care/Remedies.tsx:303`, `payments/Decided.tsx:103`, `payments/Charges.tsx:66`, `grievances/GrievancesScreen.tsx:214`, `purchasing/Claims.tsx:202`, `purchasing/OrdersTable.tsx:266`, `purchasing/SupplierClaimsTable.tsx:94`, `stock/Movements.tsx:157`): the API has no next page for them. Draw their line in the foot's look and leave the words.
- Moving or adding a filter, a search box, a column, a count or an Add button. Opening an order in a drawer: row 26.
- The add forms that open in a drawer already: row 17. Figure tiles: row 18.
- Hand-made rows on screens: rows 22 to 41. `apps/ops/src/flows/`.

## Done when

- At 1440 px every console table keeps its heads as the page scrolls, and lights a row on press.
- At 390 px every list is `ListRow` or a card, 48 px or more to touch, with nothing cut at 130% text.
- Ticking, running and clearing never move a row.
- `grep -rn "ListTools\|/Pager\|/RowHead" apps packages site` finds nothing.
- Before and after pictures of Clients, Spend, Stock, Tasks and Suppliers show the same columns, filters and buttons in the same places.

**Checks by name**

- Run and update: `test/dom/ui-chosen-actions.test.ts`, `ui-row-selection.test.ts`, `ui-table-total.test.ts`, `ui-states.test.ts`, `ui-phone-and-pickers.test.ts`, `test/node/packages/ui-table-view.test.ts` (unchanged), `test/node/front-ends/ui-readme.test.ts`, `ui-package.test.ts`, `css-module-classes.test.ts`, `type-scale.test.ts`, `test/node/architecture/shared-controls.test.ts`, `one-library.test.ts`, `console-action-icons.test.ts`, `test/node/apps/ops/ops-theme-contrast.test.ts`.
- Browser: `e2e/ops/several-together.e2e.ts` (its question tests move from a menu to a drawer), `tasks-bulk.e2e.ts`, `periods.e2e.ts`, `spend.e2e.ts`, `suppliers.e2e.ts`, `alignment.e2e.ts`, `layout.e2e.ts`, and what `e2e/ops/table-fits.ts` and `no-box-in-a-table.ts` hold.
- `ui-list-foot.test.ts` in `test/dom/` (new): the range read out, Show more, focus kept, the place kept after a second read, no foot when all is shown.
- New in `ui-chosen-actions.test.ts`: the count goes up as rows go; a refused row keeps its tick and says why.
- `table-heads.e2e.ts` in `e2e/ops/` (new): on one table that fits its panel and one that is wider (Forecast at 1024 px), scrolled to the foot, the heads are still in the window.
- New in `e2e/ops/several-together.e2e.ts`: the first row's top is the same before and after a tick.
- `table-figures.test.ts` in `test/node/architecture/` (new): no stylesheet under `apps/` sets `text-align: end` or `right` with `tabular-nums` on a table cell. It starts at none.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- A table that cannot keep its heads without losing a column is such a thing: send its picture.
