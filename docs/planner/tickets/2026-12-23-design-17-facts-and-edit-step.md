# One fact row, and one way to change a value

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 17
- **Area:** packages, with the console's and the customer app's callers
- **Size:** L. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 9 (numbers and dates), 11 (buttons and links), 12 (sheets, drawers, menus), 13 (boxes and ticks), 15 (messages and questions)
- **May change what a person sees:** Looks and behaviour only. No layout change. Rows, pencils and their order stay; what opens from a pencil changes.

## Means

A fact reads the same everywhere: its name at the left, its value at the right. Every pencil on the console opens the same edit step in the right drawer. Saving shows one message with Undo. Nothing is changed in a box at the centre of the screen, in the page itself, or by touching a list.

## Now

- **One pencil, three openings.** `packages/ui/EditableRow.tsx` opens a centred `Dialog` on a page (`ChangeDialog`, `:289`) and boxes in the row inside a drawer (`InlineEditing`, `:245`). `change-in-dialog.ts` says which; `Drawer.tsx:119` turns it off. The two put Save and Cancel in opposite orders.
- **Counts.** 28 rows open in the centre, 63 in place in a drawer, two through `OpenRow` (`counts/CountClasses.tsx:120`, `technicians/TechnicianHours.tsx:303`), and one in the page's own list (`clients/StaffNotes.tsx:176`). Paths here and below without a root are under `apps/ops/src/`.
- **Wrappers.** `RecordRows.tsx` has `TextRow`, `LinesRow`, `FigureRow`, `MoneyRow`, `ChoiceRow` and `ReadRow`, in 36 files. `ReadRow` is a fact and nothing else.
- **Facts.** `DescriptionList.tsx` has three layouts. The customer app has five of its own, under `apps/app/src/`: `booking/steps/Fact.tsx:6`, `booking/steps/OutcomeSteps.tsx:75`, `visits/VisitScreen.tsx:37`, `visits/VisitsScreen.tsx:186`, `payments/EntryScreen.tsx:94`.
- **Adding.** `AddForm.tsx:75-81`: a small plus, Cancel after it, the refusal beneath both. 29 uses.
- **Saved on the pick.** `clients/LostReason.tsx:95`, `technicians/TechnicianHours.tsx:280`, `tasks/BulkActions.tsx:176`.
- **Kit page only.** `SettingRow.tsx`, and `SubNav` and `ChangeBar` in `SettingsLayout.tsx`.

All 77 places: `places/17.md`. Its lines are two commits old; none is fixed since.

**Drawings**

- `P-b7`: the fact row, the edit step with a figure, with a choice and with an error, the phone sheet, the add form, the message after.
- `C-price`: the edit step over a real page. `C-pdecide`: a drawer on a phone.
- `P-b2`: the drawer's own frame, which row 12 has made.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/EditableRow.tsx`, `RecordRows.tsx`, `Drawer.tsx`, `FormDrawer.tsx`, `AddForm.tsx`, `Refusal.tsx`, `DescriptionList.tsx` with `description-list.module.css`, `SettingsLayout.tsx:130-150`; then `apps/ops/src/prices/PriceRow.tsx:60-215`, `suppliers/SupplierRecord.tsx:60-156`, `technicians/TechnicianHours.tsx:150-310`, `apps/ops/src/packages/PackageRecord.tsx`, `apps/app/src/visits/VisitScreen.tsx:30-60, 170-280`.

## Change

Hex values below are the drawings'. Use row 7's roles that hold them; type no colour.

### Part a: the fact

1. **`DescriptionList`** has one look. Props: `items` (`term`, `details`, and `copy?`: a string, new; `action?`: a node, new), `size` (`row` or `small`, new), `inLabel`, `className`. `Fact` takes the same as props.
   - A row at least 52 px high, 8 px between, a 1 px `--ui-line` rule beneath, none on the last. Name 15/21 `--ui-text-muted` at the left. Value 15/21 medium `--ui-text` at the right, tabular, right-aligned. `size="small"`: 40 px, 13 px words, for a side column.
   - Name and value both wrap; the name keeps at least 40% of the row. When the row is under 280 px wide (a container query) the value goes under the name, at the left.
   - Money below nothing is `--status-error`. A value that is missing is `NoValue`, as today.
   - `copy`: a 40 px icon button (48 on a phone), an 18 px icon, 8 px past the row's edge. Pressed, its icon is a tick for 2 s and "Copied" is read out. Use it only where a row has a copy button today.
   - `layout` goes. `row` (a head's facts on one line) becomes `DescriptionLine` (new, same file), with today's look. `list` and `ends` become the one look; delete `endsLook`.
2. **Callers.** `ReadRow` and `ReadLines` (59 uses) become `Fact`, inside the list their record already draws. Replace the customer app's five, and the lists written out at `visits/VisitScreen.tsx:177, 270` and `booking/steps/OneVisitPayment.tsx:11`; keep each list's facts, words and order. On the navy card in `OutcomeSteps` pass `ground="ink"` (new): white words, names at 75%, rules `rgba(255,255,255,.16)`. Delete the rules in `booking.module.css:197`, `outcome-steps.module.css:95`, `visits.module.css:135` and `entry-screen.module.css:31`.
   The site's three lists (`Details.astro:46`, `CompareToggle.module.css:86`, `notices.astro:35`) wait for rows 40 and 41.

### Part b: the edit step

3. **`DrawerStep`** (new, `DrawerStep.tsx` in `packages/ui/`): one more step in the drawer it stands in. Props: `title`, `onBack`, `onClose?`, `foot`, `onSubmit?`, `busy?`, `children`.
   - Inside a `Drawer` it takes over the panel: the drawer's title, body and foot are hidden (`hidden`, still mounted, so nothing typed is lost), and the step's stand in their place, with Back at the head's left (`onBack` of row 12). Back shows what was there, at the same scroll, and focus goes to the button that opened the step.
   - It draws through a portal beside the drawer's body, so its `form` is never inside another. It stops its own `submit` from reaching the drawer's.
   - On a page, with no drawer round it, it opens a `Drawer` with no Back.
   - One step at a time. A second one opened inside a step is the next step, with Back to the first.
4. **`EditableRow`** always opens a `DrawerStep`. Its props stay; the row still reads and holds its pencil where it does today.
   - Title: the row's `label`, 18/24 semibold. The box has the same name, read out and, where a step has more than one box, drawn.
   - Box 44 px high (52 on a phone), 16 px words, its unit inside through `NumberInput`'s `before` and `unit`. Focused, its words selected.
   - Beneath: "Now" and today's value, 13/18 `--ui-text-muted`, 8 px under the box (15/21 on a phone). Every row says it, not only those whose `words.now` is set; `EDITING` supplies it.
   - Foot: Cancel, grey, at the left; Save, navy, at the right of it; both in words, both 40 px at a desk, 52 px and equal in width on a phone.
   - Save sends. While it sends, Save is busy and the drawer holds. Kept: the step closes, focus goes back to the pencil, and row 15's `say` says "Saved" with Undo. The "Saved" beside the value goes; the drawing's longer sentence is not used.
   - Refused: the box has the red edge and its words beneath, above "Now", with focus in the box. Why the whole change was refused stands just above the buttons.
   - Save with nothing changed closes the step and says nothing. Escape, the cross and a click outside follow row 12: with something typed they do nothing but Escape and the cross, which close and drop it as today.
   - `undo` (new, optional): a function that puts the value back, or `false` for none. Left out, Undo sends the first draft again through `save`. `HANDED_ON` (`cities/SwitchOff.tsx:102`) offers none.
   - `prices/PriceRow.tsx`: `undo` withdraws the price just set, or, where it replaced one still to come, sets that one back through `/api/prices/correct`. A first price that starts today has none.
   - `opened` works as today: the step is open as the row appears.
5. **One wrapper with a kind.** Add `ValueRow` (new, in `EditableRow.tsx`) with `kind`: `words`, `lines`, `figure`, `money`, `choice`. It takes the props the five wrappers take today, and `money` draws "Rs." before the box and takes "2,200" as typed. Move the 36 files. `figureOrNone` moves to `ValueRow`'s file. `RecordRows.tsx` stays with `ReadRow` and `ReadLines` alone, drawn by `Fact`, because `apps/ops/src/flows/` imports them; nothing else may.
6. **Delete** `ChangeDialog`, `InlineEditing`, `change-in-dialog.ts`, `SettingRow.tsx`, `SubNav`, `ChangeBar` and `SettingsLayout` with their styles, exports and kit examples. `SettingPairs` moves into `EditableRow.tsx`, unchanged in what it places. `SettingsHub.tsx:239` uses the shared column (`Stack`). `PriceRow.tsx:210` reads `InDrawer` in place of `ChangeInDialog`.
7. **Pencils that open a form.** `OpenRow` keeps its props; `CountClasses.tsx:120` and `TechnicianHours.tsx:303` put their form in a `DrawerStep`. `StaffNotes.tsx:176` is row 22's.
   `discount-codes/CodeRecord.tsx:32-46` changes a code in a `DrawerStep`, not a second drawer in place of the first. `apps/ops/src/packages/PackagesScreen.tsx:262` adds a hair patch in a step of the package's drawer.
8. **One pencil for a value.** `items/ServiceUsage.tsx:94` and `purchasing/Letterhead.tsx:199` open the drawer of values as today; each value's own pencil is then a step in it. `technicians/TechnicianHead.tsx:121` is row 29's.

### Part c: adding, choosing, units

9. **`AddForm`.** Its props stay. In a drawer its buttons stand in the drawer's foot: Cancel, then the add button in words ("Add service"), 40 px (52 and equal on a phone). The refusal of the whole form stands above them. Two short boxes share a row, 12 px apart, and stack under 360 px. Boxes 14 px apart. Leaving with something typed asks with row 15's `ConfirmSheet`, inside the same drawer: "Leave without adding?", "Keep editing" at the left, "Leave" at the right (new words). On a page (`onCancel` null, a list's first item) the buttons stay under the form.
   `care/CareTeam.tsx:273` (leave) and `staff/StaffRoles.tsx:303` (a role) open their form as a `DrawerStep` of the drawer they stand in, not under its list.
10. **Choosing waits for Save.** `LostReason.tsx:95` and `TechnicianHours.tsx:270-290` get Cancel and Save at the foot; the pick only fills the box. `BulkActions.tsx:176`: picking a name closes the list and shows it on the button; "Give 4 tasks to Arjun P." is then the bar's action. It goes at once with Undo.
11. **Units stand in the box.** Take the ", Rs." ending out of the 22 labels listed in the places file and "Cap, Rs. (optional)" in `content/settings.ts:105` (it becomes "Cap (optional)"), and pass `before="Rs."`. `settings/RuleFields.tsx:109` "rupees" becomes "Rs." before the box. `suppliers/SupplierItems.tsx:87` draws the supplier's own currency code before the box. Downloaded files keep their columns.
    Every box starts at the figure as `rupeesTyped` writes it, and typed rupees become paise through `paiseFromRupees` (both in `packages/web-kit/money.ts`). Use them in place of the sums by hand in `technician-pay/PayForms.tsx:89`, `discount-codes/discount-draft.ts:69-70`, `suppliers/SupplierItems.tsx:85` and `purchasing/ClaimSteps.tsx:28`.
12. **Drawer over a drawer.** `tasks/UpiPaymentAction.tsx:45` becomes a `DrawerStep` of the task's drawer. Booking from a task (`tasks/BookFromTask.tsx:120`) and from a recall (`quality/Recall.tsx:91-118`) wait for rows 28 and 26, once row 22 has made the booking's body a part.
13. **README and page.** "`Fact` reads; `ValueRow` changes one value; `EditableRow` changes a value with boxes of its own; `AddForm` makes a new thing; `DrawerStep` is any further step." Show each on the library's page at rest, open, refused, saving and saved, at 390 and 1440 px, 130% text, light and dark.

Exports after this ticket: `DescriptionList`, `Fact`, `DescriptionLine`, `DrawerStep`, `EditableRow`, `ValueRow`, `SettingPairs`, `figureOrNone` and `OpenRow` (from `EditableRow`), `AddForm`, and `ReadRow` and `ReadLines` (from `RecordRows`, for `apps/ops/src/flows/` alone). Gone: `ChangeDialog`, `ChangeInDialog`, `SettingRow`, `SettingsLayout`, `SubNav`, `ChangeBar`, `TextRow`, `LinesRow`, `FigureRow`, `MoneyRow`, `ChoiceRow`.

## Not in scope

- A pencil on a city price, a spend entry or a demand event. They have none today; a new one, and the API to serve it, needs the owner's yes.
- Boxes that stand open on a page: `payments/NoShowsScreen.tsx:320` and `payments/Disputes.tsx:145` are row 24's, `settings/RuleFields.tsx:194` and a new job sheet line row 30's. `areas/OpenCity.tsx:248` and `areas/ServedParts.tsx:295` move only in the row that has their page.
- `supply-plan/LineDrawer.tsx:147` and `counts/CountTask.tsx:87`: that box is the drawer's own job.
- `dispatch/MovePicker.tsx`: row 12 has moved it.
- Which acts ask first: row 20. The customer app's and technician app's own edit sheets: rows 34 and 36.
- Any label's words beyond step 11. `apps/ops/src/flows/`.

## Done when

- At 1440 px every pencil on the console opens the right drawer or a step in the one already open, with Cancel left and Save right. `grep -rn "ChangeInDialog\|SettingRow\|endsLook" apps packages` finds nothing, and only `flows/` imports `RecordRows`.
- At 390 px the same step is a sheet from the foot with two 52 px buttons.
- Changing a price, a supplier's contact and a rule each end in one message, and Undo puts the old value back.
- A long name and a long value both show whole at 320 px and at 130% text.
- Before and after pictures of a supplier, a package, Settings and a visit in the customer app show the same rows in the same order.

**Checks by name**

- Run and update: `test/dom/ui-editable-row.test.ts` (the tests of the centre box and of the row in a drawer now find one step), `ui-console-frame.test.ts` ("Settings' menu" and "a setting" go), `ui-held-drawer.test.ts`, `ops-technician-hours.test.ts`, `ops-rule-drafts.test.ts`, `ops-letterhead.test.ts`, `ops-form-refusal.test.ts`, `ops-task-drawers.test.ts`, `test/node/apps/ops/ops-settings-writes.test.ts`, `test/node/front-ends/ui-readme.test.ts`, `ui-package.test.ts`, `css-module-classes.test.ts`.
- Browser: `e2e/ops/settings.e2e.ts` and the other `settings-*.e2e.ts`, `client-birth-year.e2e.ts`, `client-city.e2e.ts`, `client-service-every.e2e.ts`, `targets.e2e.ts`, `suppliers.e2e.ts`, `cities.e2e.ts`, `technicians-changes.e2e.ts`, `care-team.e2e.ts`, `e2e/app/large-text-sheets.e2e.ts`.
- `ui-drawer-step.test.ts` in `test/dom/` (new): a step hides and keeps what is under it; Back returns focus and scroll; its submit does not send the drawer's form; on a page it opens a drawer.
- New in `ui-editable-row.test.ts`: Save closes and offers Undo; Undo sends the first value; a refusal keeps the step and marks the box; Save with no change sends nothing; every step says Now.
- `edit-step.test.ts` in `test/node/architecture/` (new): under `apps/ops/src` (but `flows/`) nothing imports `@maneman/ui/Dialog`, and no `onChange` of a `Select` calls the API. It starts at none.

## Questions asked

1. Where does an edit open? **Answer:** "A step in the same drawer"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- **Left of this ticket, for one more pull request:** step 10's tasks given together (`tasks/BulkActions.tsx`: a name picked stands on the button, "Give 4 tasks to Arjun P." sends, and Undo gives each task back to who had it, or to nobody, with none where any was refused), and step 11's labels ending ", Rs." (25 with "Cap, Rs. (optional)", the new currency's "Rate, Rs.", "Revenue, Rs. before GST" and "Acquisition cost, Rs.") with the test that finds one. Everything else of the ticket is built.
- **Small, with it:** a comma is taken out of an amount wherever it stands, so "1,50" is kept as 150: only where it groups (`packages/web-kit/money.ts`, `packages/ui/ValueRow.tsx`; reverted commit c625a129f has it). Another reason chosen after a lost answer goes under the first one's key, so "The price", "Too far", "The price" may be answered for with nothing written (`clients/LostReason.tsx`; 6796e6648 with 975271f22 has it). ADR 0477, points 6 and 7: an Undo goes with its message after 8 seconds, a minute at most while it is pointed at, and a colleague's very same figure is not told apart (757aab51e has it). A place typed for "Day starts from" and not chosen is refused with "Pick a place.", not its box's own label, and that box is tied to why by `aria-describedby` (`technicians/TechnicianHours.tsx`; `AddressSearch` drops the row's); why a client is not going ahead, saved with its visits' next read failing and then changed again, has no Undo past the last reason kept (`clients/LostReason.tsx`, `rereads` in `EditableRow`'s way).
- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- New words, listed in `words/new-words.md`: use them only once that list says approved. Here: "Leave without adding?", "Keep editing", "Leave".
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- An old value that cannot be sent again as it stood: give that row `undo={false}` and list it in the pull request.
