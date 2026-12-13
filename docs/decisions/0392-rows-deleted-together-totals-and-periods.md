# 0392. Rows deleted together, a total row, and a period on every dated list

- Status: accepted, on the owner's yes of 13 December 2026 to the drawings
- Date: 2026-12-13
- Topic: The ops console
- Amends [0338](0338-every-use.md): Every use takes a period where it took a month
- Amends [0368](0368-console-columns-by-what-they-hold.md): below 1104 px a column is as narrow as what it holds, and a
  column with no room stands beneath its neighbour

## Context

On 13 December 2026 the owner asked for several things at once: to delete more than one discount code at a time, for
even rows and columns that fit what they hold, for a total wherever a column adds up, for a date range on every list,
and for a payment's reference in a column of its own. Today/New pictures of each were drawn and approved the same day.

## Decision

1. **Rows are ticked and acted on together** (`packages/ui/ChosenActions.tsx`): a box a row, the head's for every row
   shown, and over them the bar Tasks has (0282), with a button for each action and how many it reaches.
   - On discount codes, campaign links, spend, closed days, pincodes, kit templates, quick replies and arrival checks.
     Cities, zones, staff, roles and GST registrations are still deleted one at a time.
   - What nothing has used is deleted; what something has used is switched off or retired, as from its own record
     (0283). Each action says which rows it would reach, by name, and asks once before any goes.
   - No endpoint takes several. The rows go one after another, each the API's own change, with its own check, its own
     entry in Activity and its own refusal. One refused stays ticked, with why. Where the API is out of reach the run
     stops there, and what was done and what was not is said above the page, which may not be able to read itself again;
     the row whose answer never came is counted as neither.
   - A change made elsewhere on the page while a run is under way is kept: the run takes away only its own rows. What a
     write, a page's timer or a return to its tab would have read again waits until the run is over, a page that reads
     itself after a row's own change aside.
   - At a desk. A phone deletes from the record, save Pincodes, whose boxes a phone had. There a choice outlasts a
     search, so pincodes can be found and ticked a few at a time; Delete reaches only the ticked ones on screen.
2. **A total row** (`TableTotal`), over every row that matches the search and the choices, not the page's alone.
   - On Payments, a client's payments, discount codes, spend, funnel, technician pay, partner commission, partners and
     referrals, cities, usage, purchase orders, claims, expiring stock, tools, campaign links and the Care team's
     clients. A client's payment links have none, as drawn: those paid are already in the payments over them.
   - It stands where its column's values do: beneath its neighbour once the column has (`Column.under`), and under a
     phone's list of rows (`ListTotal`).
   - Only where a column adds up. A percentage, an average or a rate has none, nor has a count of people who may be in
     two rows (a code's clients, a link's people).
   - A list cut short has none, as orders and claims past their latest 500: it would add up only what was sent.
   - Suppliers are paid in their own currencies, so orders and claims give a sum for each; those cancelled, rejected or
     withdrawn are left out, and the row's name says so.
3. **A period**, From and To, each end open until chosen, on spend, every use of a code, campaign links, purchase
   orders, claims, returned pieces, stock movements, transfers, recalls, concerns, deletion requests, number changes,
   decided no-shows, remedies, and a client's visits and payments, as Payments and Activity had.
   - Where the page holds every row it narrows them itself (`Column.day`). Four lists are only ever sent their latest,
     so a period is asked of the API: `GET /api/stock/movements` (new), `GET /api/remedies`, `GET /api/no-shows/decided`
     and `GET /api/discount-code-uses`, each at most 500 (uses come a page at a time), saying when more matched. With no
     day chosen each answers as it did.
   - `month` stays on `GET /api/discount-code-uses` for a console page opened before this.
4. **A column with no room stands beneath its neighbour** (`givesWay`, `CellDetail`), in four steps as the table
   narrows: under 1104 px, so as soon as it has less than a 1440 px desk gives it, then 864, 800 and 640. Its head
   goes, and the bar's Sort list sorts by it. Under 1104 px a column's kind no longer sets its least width, so a table
   keeps to a laptop's page. Where there is no value to stand beneath, a dash does, so every row keeps one height.
5. **A payment's reference has its own column**, on a client's payments and payment links, on Payments and on partner
   commission.

## Consequences

- Deleting forty codes is forty calls, a few seconds; nothing is half done, as each row is whole.
- A list that gains a date names it as its column's `day`. One whose rows are sent in part asks the API instead
  (`apps/ops/src/lib/days-asked.ts`), never narrows what it happens to hold. Orders and claims past their latest 500
  do narrow only those sent, as their search does, and the note over them says how many that is.
- Tests: `e2e/ops/several-together.e2e.ts`, `e2e/ops/periods.e2e.ts` and `e2e/ops/table-fits.ts`, which each changed
  table's own tests call; `test/dom/ui-chosen-actions.test.ts`, `test/dom/ui-table-total.test.ts` and
  `test/dom/ops-launches.test.ts` (pincodes).
