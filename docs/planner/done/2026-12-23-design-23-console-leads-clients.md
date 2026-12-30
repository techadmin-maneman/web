# Leads and Clients on the shared table

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 23
- **Area:** ops
- **Size:** M
- **Needs first:** 21 (console: frame)
- **May change what a person sees:** change 10, on Leads: a lead with no owner says "Nobody yet" in the Owner column, where it showed a dash.

## Means

Leads and Clients keep their filters, columns, order and words, drawn by the shared table, filters and rows. A lead nobody has taken says so in the words the Owner filter already uses. The whole row opens the person's page, and column heads stay in view as the list scrolls.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit lists no places for this row beyond `leads/LeadRows.tsx:234`, which still stands. This list was read from the folders on main today.

**Leads** (`leads/`)

- The Owner cell draws `<NoValue />` for no owner: `leads/LeadRows.tsx:234`, and the same column in the view of leads who wear another brand's hair patch, `leads/OwnPatchRows.tsx:109`. At widths where the column is folded into Follow-up, `leads/LeadRows.tsx:137` already says "Nobody yet" (`copy.page.owner.none`, `content/leads.ts:180`). The filter's words are at `content/leads.ts:58`.
- Steps are `ToggleButton` radios (`leads/LeadFilters.tsx:41`) in a row that scrolls by hand-set `scrollLeft` (`:31-38`). Five `Pick` selects and `JoinedPeriod` follow (`:72-137`).
- `LeadTable` (`leads/LeadRows.tsx:144`) is the shared table without staying heads. Only the name opens the page (`:66`). "Log contact" is an outlined small `Button`, not the row's button (`:177`). "Reopen" is another (`:256`).
- `leads/leads.module.css` sets two colours: `.quiet` (`:9`) and `.late` (`:13`). `.late` is used in three files' cells for one state.
- `leads/LogContact.tsx:299` and `leads/MarkLost.tsx:49` grey their main button until the form is whole.
- `leads/LogContact.tsx:294` and `leads/MarkLost.tsx:44` already open in the right drawer. No dialog in the centre, no button drawn as bare words, no native control.

**Clients** (`clients/ClientList.tsx`, `clients/ClientFilters.tsx`, `clients/FindClientScreen.tsx`, `clients/OwnPatchList.tsx`, `clients/CallLead.tsx`, `clients/CallDrawer.tsx`)

- Views are `ToggleButton` radios (`clients/ClientList.tsx:72`). The table (`:188`) has its own scroll box (`.listScroll`). Only the name opens the page (`:219`).
- `clients/client-list.module.css` sets `.listPackage` (`:19`), `.listPaid` (`:27`) and `.late` (`:42`).
- What a search finds is a hand-made list, `ul.foundList` with `.foundRow`, `.foundName`, `.foundStanding`, `.foundMobile` (`clients/FindClientScreen.tsx:70`). Clients opened lately are hand-made cards, `ul.recentList` with `tileLook(styles.recentCard)` (`:124`). Their look is in `clients/clients.module.css:117-260`.
- A failed search shows a `Refusal` under the whole list (`clients/FindClientScreen.tsx:213`).
- `clients/OwnPatchList.tsx:155` draws a second table for the same page.
- "Add a client" (`clients/CallLead.tsx:186`) already opens in the right drawer.

There is no places file for this row.

**Drawings**

- `C-leads`: head, pills, filters and table at a desk. `C-pleads`: the phone's pills and rows. Neither draws "Log contact"; it stays, as the code has it.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md`; `leads/LeadRows.tsx:60-394`; `leads/OwnPatchRows.tsx:60-116`; `leads/LeadFilters.tsx`; `leads/LeadsScreen.tsx:80-248`; `leads/LogContact.tsx:200-318`; `clients/ClientList.tsx:60-331`; `clients/FindClientScreen.tsx:60-219`; `clients/OwnPatchList.tsx:140-185`; `lib/ListNarrowing.tsx`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

1. **Change 10.** In `leads/LeadRows.tsx:234` and `leads/OwnPatchRows.tsx:109`, `lead.owner === null` draws `copy.page.owner.none`, muted, in place of `<NoValue />`. No word is added: the words exist. The phone's rows name no owner today and stay so.
2. **Leads' filters** (`leads/LeadFilters.tsx`).
   - Steps: row 14's `ToggleGroup` and filter pills, each with its count. The part brings the chosen pill into view, so delete the effect at `:31-38` if the part does it; otherwise keep it.
   - The five picks (`lib/Pick.tsx`) and the join period: the pill `Narrowing` draws (row 16), reading "Source: Google Ads" once chosen and "All sources" until then. They ask the API, so each takes one value, as today. Same order. Same words for each "all".
   - On a phone nothing moves: the Filters button that stands beside the search today (`lib/ListNarrowing.tsx`) stays, with its count, and opens the same filters in a sheet, one under another.
3. **Leads' table** (`LeadTable`): the shared `Table` with staying heads.
   - Its sizes are row 16's. Which columns fold, and at which widths, stay as `givesWay` says today.
   - The whole row opens the person's page (`RowOpener`); the name stays the link a keyboard and a screen reader find. A press inside "Log contact" or "Reopen" does not open the page.
   - `LogCell` (`leads/LeadRows.tsx:173`) and `Reopen` (`leads/LeadRows.tsx:243`) use `RowButton`. Their words and their names read out stay.
   - The red rule at a late row's left (`rowRule`) stays, drawn by the table.
   - `.late` and `.quiet` go: a late day is drawn as `lib/Left.tsx` draws "late", and a muted word is the `secondary` style.
   - `OwnPatchRows` and `LostRows` use the same table with their own columns.
4. **Leads on a phone** (`leads/LeadRows.tsx:340-394`): `ListRow` with `Initials`, name, one line beneath and the day at the end, wrapped as drawn, in red when late.
5. **Log contact and Mark lost** (`leads/LogContact.tsx`, `leads/MarkLost.tsx`, `leads/LostFields.tsx`): `Drawer` with `ActionBar`, Cancel on the left. Save stays live through `useMissing`: pressed with something missing it marks that box, moves to it and sends nothing. The choices stay `Radio`s.
   - After a save, one message at the foot of the page, and the keyboard back on the row's button.
6. **Clients' list** (`clients/ClientList.tsx`): the views as `ToggleGroup`, `ClientFilters` as the pills of step 2, the table as in step 3. Columns stay: Name, City, Stage, Next visit, Needs, Paid. Paid is `FIGURE`. Delete `.listScroll`, `.listPackage`, `.listPaid` and `.late`. `clients/OwnPatchList.tsx` uses the same table.
7. **What a search finds** (`Found`, `clients/FindClientScreen.tsx:60-86`): `ListRow` in the same panel: name, standing beneath, number at the end. The whole row opens the page.
8. **Opened lately** (`Recent`, `:113-137`): the title, then the same clients in the same sideways row, each a `Card` that opens: `Initials` 28 px, name, `Badge`. Delete the hover and card rules in `clients/clients.module.css`.
9. **A search that failed** is said inside the panel, in the place of its results, by `PanelFailed`, with Try again.
10. **Loading**: `PanelLoading shape="rows"` in the table's panel. The filters are always drawn, so nothing jumps.
11. **Delete** `leads/leads.module.css`'s two colours, the three rules named above, and `.foundList` to `.recentNumber` in `clients/clients.module.css` once nothing uses them. What is left places blocks.

## Not in scope

- A new column, a new filter, a filter moved, or the Owner column shown on a phone. Each would need approval first.
- "Nobody yet" anywhere but the Owner column of Leads. Tasks keeps its own words.
- Nothing paid shown as a dash on Clients and as a nought on a client's page: row 9.
- A client's or a lead's own page, and its Follow-up tab's place: row 22. The Leads step names.
- Who may see or log what.

## Done when

- Beside today's page at 1440 and 390 px, only the look and the words in the Owner column differ.
- The Owner column holds a name or "Nobody yet" in every row.
- `leads/` has no module css that sets a colour, a size or a border.
- The pull request names change 10 and carries before and after pictures.

**Checks by name**

- Browser: `e2e/ops/leads.e2e.ts`, `lead-follow-up.e2e.ts`, `whatsapp-leads.e2e.ts`, `client-list.e2e.ts`, `clients-people.e2e.ts`, `phones.e2e.ts`, `periods.e2e.ts`.
- DOM: `test/dom/ops-leads.test.ts`, `ops-lead-overdue.test.ts`, `ops-whatsapp-leads.test.ts`, `ops-older-pages.test.ts`.
- Guards: `test/node/architecture/one-library.test.ts`, `shared-controls.test.ts`, `front-end-files.test.ts`.
- New in `leads.e2e.ts`: a lead with no owner reads "Nobody yet" in the Owner column, in all steps and in the view of those who wear another brand's hair patch.
- New in `leads.e2e.ts` and `client-list.e2e.ts`: pressing anywhere on a row but its button opens the page; the heads are in view after the list has scrolled.
- New in `ops-leads.test.ts`: Save pressed with nothing chosen marks the box and sends nothing.

## Questions asked

1. Change 10, as this ticket gives it? **Answer:** "ok with the others"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Filter pills that cannot hold their words in one line at 1280 px where today's do: set `Status: question` with a picture.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
