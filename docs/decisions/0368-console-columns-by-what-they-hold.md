# 0368. The console's table columns, as wide as what they hold

- Status: accepted, on the owner's ruling of 6 December 2026 (the UI polish pass)
- Date: 2026-12-06
- Topic: The ops console

## Context

Most of the console's tables laid their columns out by what the rows held, so a column moved as its data changed: a
city's column widened when a long name came in, and a list's figures shifted from page to page. The polish brief asks
every table to declare its widths. The console's prototype draws its tables at content widths, so it gives no width
to copy, and only three column widths were tokens (`--ops-column-narrow`, `--ops-column`, `--ops-column-wide`). A few
screens gave their own columns widths from them.

## Decision

1. **A column says what it holds, and its head's cell takes that kind's width.** `packages/ui/Table.tsx` names five
   kinds (`ColumnWidth`), as `packages/ui/Field.tsx` names a box's (`BoxWidth`):

   | Kind     | Holds                                | The console's width                |
   | -------- | ------------------------------------ | ---------------------------------- |
   | `count`  | a count or a percent                 | `--ops-column-narrow`, 72 px       |
   | `short`  | a date, a city, a short name or code | `--ops-column`, 96 px              |
   | `amount` | an amount, a date with its weekday   | `--ops-column-wide`, 120 px        |
   | `state`  | a state's badge                      | `--ops-column-state`, 160 px (new) |
   | `fit`    | a row's own buttons                  | `--ops-column-fit`, 1% (new)       |

   A sorted table's column list gives it (`width` in `useTableView`'s `Column`); a head written by hand takes
   `columnWidth(kind)`. The row's name, and a column of free words, are given none and take what is left; the row's
   name never less than `--table-column-name` (the console's `--ops-column-state`, 160 px), so the columns given
   widths cannot press it to a word a line on a narrow desk, where the table scrolls in its region instead.
   A value in a column given a width stands on one line (a date with its time, a count with its unit), so no such
   column wraps by accident: where a value is longer than its kind's width, its column grows to it and the name column
   gives up the room. A column of who did something, a link or a sentence holds free words, so it is given no width
   and wraps by its own rule.

2. **The widths are the console's**, set as roles in `apps/ops/src/styles/tokens.css` (`--table-column-*`), which
   `packages/ui/base.css` leaves at `auto` for the other apps.
3. **A row's own buttons stand on one line** at a desk, so the `fit` column is as wide as they are; a phone's card
   still runs them on where they must. Every `ACTIONS` cell takes the `fit` width.
4. A table that compares two columns side by side (an uploaded file's "Now" and "In the file") is `fixed`, so the
   columns given no width share the rest alike.
5. A drawer is narrower than a page, so three drawers' tables bend these rules rather than scroll sideways at a desk.
   On Usage (a technician's items) and Technician pay (their lines) the columns name their kinds, and a long item's name
   or city wraps within its column, a city's no narrower than its kind's width. In a cohort's members (Growth › Cohorts)
   the five columns' least widths, with the name's, outgrow the drawer, so none is given a width, the name has no least
   width, and a long name or city wraps.

## Consequences

- A column keeps its width from page to page and from one city to the next; the name column takes the room a wide
  screen adds.
- A value longer than its kind's width widens its column rather than wrap; below the console's least table width
  (`--ops-table-min`) the table scrolls in its region, as it did.
- A new console table names its columns' kinds; a new kind needs a token beside the `--ops-column` family first.
