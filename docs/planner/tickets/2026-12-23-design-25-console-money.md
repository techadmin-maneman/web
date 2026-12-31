# Payments and pay on the shared parts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 25
- **Area:** ops
- **Size:** M
- **Needs first:** 21 (console: frame), 24 (console: Requests, Charges, Referrals)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Payments, Technician pay, Partner commission and the day's money on Charges keep every figure, table, column and word. A figure looks the same on all of them. A payment, a grade and a payout open the right drawer, and sending pay asks first with the sum on its button.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit lists one group of places for this row, the big figures. The rest was read from the folders on main today.

- **Two looks for a figure.** Payments uses `StatTile` (`ledger/MoneyFigures.tsx:39`, `:46`, `:56`, `:64`). The day's money on Charges is a hand-made `dl` with `.figures`, `.figure`, `.figureName`, `.amount` (`payments/NoShowsScreen.tsx:86-102`).
- **Payments** (`ledger/`): panels at `ledger/LedgerScreen.tsx:212` and `:316`, tables at `:275` and `:322`, a payment already in the right drawer (`ledger/PaymentDrawer.tsx:29`). `ledger/ledger.module.css` sets figure type, cell padding and one colour (lines 3, 35, 41, 46).
- **Technician pay** (`technician-pay/`).
  - Names drawn as bare-word buttons: `technician-pay/PayStatement.tsx:207`, `technician-pay/TechnicianPay.tsx:100`, `technician-pay/PayRates.tsx:49`.
  - Drawers already: `technician-pay/PayStatement.tsx:242`, `technician-pay/TechnicianPay.tsx:137`, `technician-pay/PayRates.tsx:141`.
  - Two notices above the statement (`technician-pay/PayStatement.tsx:260`, `:279`) with a refusal between them (`:393`).
  - "Send to payroll" is the primary button (`technician-pay/PayStatement.tsx:368`), "Download" beside it greyed while the month loads (`:382`).
  - `technician-pay/pay-rates.module.css` (lines 8, 15, 31, 38), `technician-pay/pay-statement.module.css` (5, 9, 15, 40) and `technician-pay/technician-pay.module.css` (7, 11, 18, 23) set type, colour and padding.
- **Partner commission** (`partner-commission/`): three row buttons, Statement, Record payment and Delete payment (`partner-commission/PartnerCommission.tsx:84`, `:98`), the last two greyed while another row's is open (`:87`); a drawer (`:136`) whose Delete asks (`:150`); `partner-commission/partner-commission.module.css` sets type and padding (lines 3, 7, 18).
- The same `.figure` rule, tabular figures, is written in all three folders.
- No dialog in the centre and no native control in any of the three.

The one group of places: `places/25.md`.

**Drawings**

- `C-payments`: figures, filters and table at a desk. `C-payouts`: the month, its notices, its table and Send.
- `C-price`: the edit step for a rate. `C-decide`: the question in the drawer's foot.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md`; `ledger/LedgerScreen.tsx:191-426`; `ledger/MoneyFigures.tsx`; `ledger/PaymentDrawer.tsx`; `payments/NoShowsScreen.tsx:40-110`; `technician-pay/PayStatement.tsx:120-414`; `technician-pay/PayRates.tsx`; `technician-pay/TechnicianPay.tsx:80-160`; `technician-pay/PayForms.tsx`; `partner-commission/PartnerCommission.tsx:40-378`; `partner-commission/PayoutForm.tsx`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

1. **One figure**: `StatTile`, as row 18 draws it.
   - `ledger/MoneyFigures.tsx`: the four tiles stay in today's order with today's notes. The two that count tasks keep opening Tasks on that kind, in the amber of its badge. The two sums stay plain and have no arrow.
   - Charges' three (`payments/NoShowsScreen.tsx:86-102`): three `StatTile`s in the panel, in today's order, the refunded line as the note. The day's box in the panel's head (`:52`) is `DatePicker`, as row 14 leaves it. Delete `.figures`, `.figure`, `.figureName`, `.amount`, `.aside` in `payments/no-shows.module.css`.
2. **Payments** (`ledger/LedgerScreen.tsx`).
   - The period and the filters keep their places, drawn by the shared parts. Download stays an icon button in the head.
   - Both tables: `Table`, heads in view, sums in `FIGURE`, which columns fold kept. The whole row opens the payment's drawer.
   - The two `Note` lines (`:220`, `:317`) stay, in the words row 5 left.
   - `ledger/PaymentDrawer.tsx`: `Drawer`, `DescriptionList`, the link to the client a `TextLink`, no foot where there is nothing to do.
   - Paise show on a single payment and never in a total.
3. **Technician pay, the month** (`technician-pay/PayStatement.tsx`).
   - The month stays a pick from its twelve, drawn by the shared `Select` in the panel's head.
   - The two notices are `Notice`, in today's order. A failure to read is `PanelFailed`; a failure to send is said in the question, not as a third notice.
   - A technician's lines (`:207`) open from the whole row, in the drawer at `:242`. Its table keeps its columns.
   - "Send to payroll" is the page's main button, in words. It asks first with `ConfirmSheet`, in row 1's words: the month, how many people and the total, and a button that names the month. It stays away for the running month and for those who may not send, as today.
   - Download stays an icon button.
4. **Pay rates** (`technician-pay/PayRates.tsx`, `technician-pay/GradeFrom.tsx`, `technician-pay/PayForms.tsx`, `technician-pay/TechnicianPay.tsx`), also shown in Settings as Pay grades.
   - `technician-pay/PayRates.tsx:49` and `technician-pay/TechnicianPay.tsx:100`: the whole row opens the drawer (`RowOpener`).
   - A name or a rate changes in row 17's edit step, a rate as `ValueRow kind="money"` with the day it starts. It saves with one message and Undo.
   - Deleting a grade nobody is on (`technician-pay/PayForms.tsx:168`) asks in the same drawer, in today's words.
   - Adding a grade stays at `technician-pay/PayRates.tsx:110`, in the drawer.
5. **Partner commission** (`partner-commission/`).
   - The three row buttons stay, as `RowButton`s, and are never greyed.
   - Record payment: the drawer, `partner-commission/PayoutForm.tsx` with its boxes and `ActionBar`. Its main button asks with row 20's question, which repeats the sum and the partner.
   - Delete payment (`partner-commission/PartnerCommission.tsx:150`) asks at once with `ConfirmSheet`, in today's words, in the one drawer that opens for it.
   - The month is a `Select`, as today. Nothing owed stays a dash (`partner-commission/PartnerCommission.tsx:46`).
6. **Buttons that wait.** Download keeps its room and shows busy while the month loads. In the forms, Save and Record stay live through `useMissing`.
7. **Delete the look.** Every rule named under Now goes. A figure cell is `FIGURE` from the shared table. A grade or a name in medium is the table's own first cell. `.lines` takes the table's own padding. What is left places blocks.

## Not in scope

- A chart, a new total, a new column, or a figure moved. Each would need approval first.
- What a technician or a partner is owed, how pay is worked out, what goes to payroll, and what the files hold. No server file changes, so `SENSITIVE_PATHS` should not trip. If it does, stop: something outside this ticket was touched.
- How a figure below zero, a share or a day is written: row 9.
- The queues on Charges: row 24. GST lines and invoice words.

## Done when

- Beside today's pages at 1440 and 390 px, only the parts differ: same figures, tables, columns, order and words.
- The figures on Payments and on Charges are one part.
- No press sends pay or records a payout without the question.
- `ledger/`, `technician-pay/` and `partner-commission/` set no type, colour, border or padding.
- The pull request says "No layout change" and carries the pictures.

**Checks by name**

- Browser: `e2e/ops/ledger.e2e.ts`, `technician-pay.e2e.ts`, `partner-commission.e2e.ts`, `technicians-pay-grade.e2e.ts`, `no-shows.e2e.ts`, `periods.e2e.ts`, `clients-money.e2e.ts`.
- Node: `test/node/apps/ops/ops-partner-commission-csv.test.ts`, `ops-csv.test.ts`, `ops-error-maps.test.ts`.
- Guards: `test/node/architecture/one-library.test.ts`, `shared-controls.test.ts`, `text-contrast.test.ts`.
- Keep "heads the day with the board's three figures, as money" in `no-shows.e2e.ts` passing on the new tiles: each figure keeps its name read out before it.
- New in `technician-pay.e2e.ts`: Send opens the drawer with the month, the count and the sum; Cancel sends nothing.
- New in `partner-commission.e2e.ts`: Record payment asks once with the sum, and a refusal leaves the drawer open with what was typed.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
