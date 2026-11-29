# 0329. Filters on pills, a period on one pill, and dates written one way

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The 25 November design-vs-built audit found the rest of the console's shared look drawn several ways (its X2, X3, X5,
X8, X10 and X11; [0328](0328-a-notice-in-its-own-wash.md) took the first part). The redesign narrows a list with
filter chips ("Status: all"), switches a period with a segmented control, picks a period on one range pill and a file
from an upload box; the console drew full select boxes, two browser date boxes, Activity's filters folded behind an
icon and the browser's "Choose File · No file chosen". The same range was written three ways, noon three ways, a
client's visits without the weekday every other list gives, a technician's Hours rows without the notes every other
setting row keeps, and cards the redesign sets side by side one above the other. A notice stood above a panel on some
pages and inside one on others, Quality's Start a recall was missing while no lot was in stock, and an empty client
list drew the magnifier of a search that found nothing even when nothing was searched.

## Decision

1. **A filter is a pill.** `Select`'s `pill` draws a list that narrows what a page shows as the redesign's filter
   chip: as wide as its words where the browser sizes a box to them, a box's width at most, its ends as round as a
   chip toggle's. Every table's filters (`TableTools`' `Narrowing`)
   and each page's own filter in its bar take it; `SelectField`'s `pill` also says its name aloud rather than above it.
   Funnel's week or month is a segmented control (`Segmented`).
2. **A period is one pill.** `DateRange` (`packages/ui/DateRange.tsx`) holds the two days, "23 Aug to 21 Sep", each
   written out over the phone's own calendar (`DayInput`) and the pill's whole height its tap, a day not chosen read
   quietly as its name: the Ledger's payments, and Activity's days. A single day picked is a `DayInput` on a pill:
   Charges' day, Funnel's week by its Monday, "Week of 23 Nov", as the figures count it, or its month. A day of
   another year carries its year.
3. **Activity's filters are in view**, in the bar above the log, applied when Show is pressed as before; the same
   filters shown again read nothing again. A chip stands only for what a link set, the client or the visit, as the
   rest show on their pills; Clear keeps those, and a filter changed from outside the form comes into it alone.
4. **A file is picked from an upload box** (`packages/ui/FilePick.tsx`): dashed, an upload glyph and what to choose,
   the browser's own box unseen over it and the chosen file's name once picked. Areas' upload takes it.
5. **Dates one way.** A range of days is written as the redesign writes it, "15 to 22 Nov" within a month and "24 Oct
   to 22 Nov" across two, with the year where it is not this one, "15 to 22 Nov 2027", "24 Dec 2026 to 2 Jan 2027"
   (`rangeEnds`, `@maneman/web-kit/dates`; `plainRange`, `@maneman/web-kit/plain-date`), wherever the console says one;
   one closed day keeps its weekday, "Mon 15 Nov"; noon is "12 pm" as the
   clock writes it; a client's visits lead with the weekday, "Sat 25 Sep" (`plainDay`), as Tasks, Dispatch and Today.
   The booking windows' "9 am–12 noon" is the label the API writes for the client app and the messages too, so it is
   left.
6. **Rows say what they are.** A technician's Hours rows keep a note each, as Settings' rows: whose working day, whose
   radius, and where the first drive is measured from (`OpenRow` takes a `note` as `EditableRow` does). The radius set
   for everyone reads as its distance, its note saying whose it is.
7. **An action that waits stays in view.** `DrawerButton`'s `waitsFor` keeps it where it stands, saying beside its name
   what it waits for: Quality's Start a recall, while no lot is in stock.
8. **Side by side as drawn.** Cities' zones and city prices, and Areas' reach and launches, sit side by side on a desk
   (`Split`), the two the row's height. The supply plan's two tables of five or six columns stay one above the
   other, as half a desk cannot hold them.
9. **A notice stands above its panel** on every page, Words', Packages' and Cities' as the rest.
10. **An empty client list** with no client at all says "No clients yet." under the tick; one a view narrowed to none
    keeps the magnifier.

## Consequences

- The screen-gaps change takes what needs more than the shared look: counts on chips and tabs (Messages' views have no
  counts to read yet), Dispatch's Book a visit and Areas' Add pincodes in their heads.
- Tests: `test/node/packages/web-kit-formats.test.ts` (a range of days), `test/dom/ops-activity.test.ts`,
  `test/dom/ops-rule-drafts.test.ts`, `e2e/ops/funnel.e2e.ts`, and the screens' own e2e.
