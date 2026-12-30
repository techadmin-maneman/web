# Customer app: Home and paying

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 32
- **Area:** app
- **Size:** M. One pull request, in two groups of commits (a: the figures from the API; then b: the screens)
- **Needs first:** 31 Customer app, Frame
- **May change what a person sees:**
  - Change 1, Home and Payments: money owed shows a full Pay button in place of the small "Pay now" link.
  - Change 2, approving the hair patch: a price table, a line each for the hair patch, the visit, add-ons, a code and any advance, then "Total, including GST".

## Means

A client who owes money sees one plain button with the amount on it. A client approving a hair patch sees a short table that adds up, line by line, to the figure on the button. Home keeps every card, in today's order, drawn by one shared card.

## Now

Paths are under `apps/app/src/` unless they start with `src/` or `packages/`. Lines are today's.

- **Money owed.** "Pay now" is small brass words on Home (`home/HomeNotes.tsx:45`). On Payments the whole row is the link, with the same words inside it (`payments/PaymentsScreen.tsx:102-134`). A held visit and a custom order use small brass words too (`home/HeldBookingCard.tsx:119`, also drawn in Visits at `visits/VisitsScreen.tsx:222`; `home/CustomOrderCard.tsx:25`).
- **The approval panel** (`home/FitApprovalPanel.tsx:171-233`): the code box first, then small lines for the parts (`:156-168`), a line for the advance, the pay button, the refund line, "Not this one", which acts on one press (`:217`), and the error last (`:226`).
- **Cards on Home:** six shapes: navy card, white panel, ruled block with a title, the same without one, unruled block, titled block with a link (`home/home.module.css`, `home/live-card.module.css`).
- **Loading.** Five parts of Home draw nothing, then pop in (`home/HeldBookingCard.tsx:54`, `CustomOrderCard.tsx:48`, `HomeRows.tsx:112`, `HairSystemScreen.tsx:125`, `AfterPhotos.tsx:18`).

All 11 places: `places/32.md`. Row 1 has fixed what Home says when a held visit or a custom order does not load. Row 3 has set the words, "Full refund if it isn't fitted today." among them. Row 31 has done the errors, the messages, the page's head and the buttons that wait.

**Drawings**

- `S-price`, `D-approve`, `D-approve2`: the table, the order beneath it, every size in steps 3 and 5.
- `S-apps`, "1": the owed card and its button. `D-pays`: the same on Payments.
- `D-lead`, `D-home`, `D-day`, `D-due`, `D-laptop`: the cards, their space, the ground.
- `D-signoff`: the checks and the two buttons.

**Start from**

`src/domain/money/fitted-price.ts`, `fit-approvals.ts:171-211`, `advance-links.ts:93-128`; then `home/FitApprovalPanel.tsx`, `booking/CodeBox.tsx`, `home/HomeNotes.tsx:33-52`, `payments/PaymentsScreen.tsx:101-134`, `home/HeldBookingCard.tsx`, `home/HomeScreen.tsx:320-478`.

**What the API gives**

`visit.fit_approval` is `ClientFitApproval` (`apps/app/src/api-schema.ts:7800`, `src/routes/schemas/fit-approval.ts:57`).

| Line in the table    | Field today                                                                                            | Enough?                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| Hair patch           | `parts.hair_system.amount`, which already has the code taken off                                       | No: the table needs the price before the code |
| Service visit        | `parts.service_visit.amount`                                                                           | Yes                                           |
| Each add-on          | `add_ons[].name`, `add_ons[].price.amount`, which already has its share of a code in percent taken off | No: the same                                  |
| The code             | `code`, and `list_price.amount − price.amount`                                                         | Yes                                           |
| Total, including GST | `price.amount`                                                                                         | Yes                                           |
| Advance paid         | `advance`                                                                                              | The amount, yes. Its day, no                  |
| To pay now           | `price.amount − advance`, never below 0, as `FitApprovalPanel.tsx:183` works it out                    | Yes                                           |

## Change

### Part a: three figures from the API

1. In `src/domain/money/fit-approvals.ts:171-211` and `src/routes/schemas/fit-approval.ts`, add to `ClientFitApproval` (every field new, nothing changed or removed):
   - `list_parts`: `PriceParts` or null. The two parts before any code. With the add-ons' list prices they add up to `list_price` to the paisa. Null when `parts` is null.
   - `add_ons[].list_price`: `FitPrice`, the add-on's price before the code.
   - `advance_paid_on`: the Indian day (`YYYY-MM-DD`) the advance was paid, from `advance_links.paid_at`; null with no advance, or with no such date.
     Work the first two out in `src/domain/money/fitted-price.ts:33-52`, from the figures it already reads. What is charged does not change.
2. Run `npm run openapi`.

### Part b: the screens

3. **`PriceTable`** (new), `booking/PriceTable.tsx`, exported from `booking/index.ts`. A `<table>` named "Price", each name a row header, each amount in the second cell. Props: `rows` (`key`, `name`, `amount` in paise, `act?`), `code` (the applied code, the amount off, `onAdd`, `onRemove`, `busy`, or absent where no code can be used), `total`, `after?` (rows beneath the total), `toPay?`.
   - Row: at least 48 px, a hairline in `--ui-line` beneath. Name `body` at the left, amount `body` in medium at the right, figures of one width, 10 px between. A long name wraps; an amount never does.
   - Rows, in this order: "Hair patch"; "Service visit"; one for each add-on, by its name; the code; "Total, including GST"; "Advance paid 20 Nov"; "To pay now".
   - The code's row with none: "Discount code", and Add at the right, `Button variant="secondary" size="small"` (44 px, where the drawing has 36). With one: the code itself, an `IconButton` cross named "Remove code" beside it, and the amount off as "−Rs. X,XXX".
   - Total with nothing beneath: name `card`, amount 22/28 semibold in `--ui-title`, 14 px above and 16 beneath, no line. Put 22/28 in row 8's guard as this part's own size.
   - Total with an advance: amount `card`, 14 px above and 12 beneath, with a line. Then "Advance paid 20 Nov" and "−Rs. X,XXX". Then "To pay now", drawn as the last total above.
   - Amounts below zero use row 9's money writer. No advance day known: "Advance paid".
   - Sums to check by: 23,000 + 2,000 = 25,000. 23,000 + 2,000 + 800 − 1,000 = 24,800, then − 5,000 = 19,800.
4. **`CodeSheet`** (new), `booking/CodeSheet.tsx`: Add opens a sheet from the foot titled "Discount code": row 12's `Sheet`, one `Field`, and row 18's `ActionBar` with Cancel on the left and Apply on the right. Its calls and errors are `CodeBox`'s (`booking/CodeBox.tsx`: `CodeCalls`, today's error words). An error sits above the buttons and the code stays typed. Applied, the sheet closes and the row changes. Taking a code off is at once, with no question; the row shows Add again. `CodeBox` stays for Review until row 33.
5. **`FitApprovalPanel`.** A `Card`, 6 px above the table, 16 at the sides and beneath. In order: the table; the pay button, `size="action"`, "Approve and pay Rs. XX,XXX", or "Approve" when nothing is left to pay; "Not this one", `variant="secondary"`, 48 px, 8 px beneath; the refund line, `caption`, centred, 12 px beneath. A failure is row 15's `Refusal`, above the pay button. Delete `Parts`, the advance line and the use of `CodeBox`.
   - The table shows whenever `price` is not null and above 0. With `list_parts` null, or in a Home kept from before part a, it shows the code, total, advance and to-pay rows only.
   - After a code is taken off, `list_parts` still holds, so the rows stay. Nothing jumps while Home is read again.
   - No price that day: today's words, and "Not this one".
6. **"Not this one" asks first**, as row 20 has it, in row 15's `ConfirmSheet` with its `act`: title "Not this one?", line "Choose another with {technician}." (row 3's own words for once it is sent), Cancel on the left, "Not this one" on the right. The visit goes back to the technician only on the second press.
7. **Money owed (change 1).** `PaymentOwed` on Home: a `Card`: "Payment owed" in `secondary`; "Mane Man Natural, Rs. XX,XXX" in `body`, semibold; a full-width `variant="primary"` button, 48 px, "Pay Rs. XX,XXX". It opens the payment link in a new tab, as today. With no link yet, the "on its way" line stays and there is no button. On Payments, `OwedRow` stops being one link: its words stay where they are, and the same button stands beneath them.
8. **The other two that pay.** `HeldLines` and `CustomOrderCard`: the words become the same 48 px button, in the same place, with today's words. `AddOnCards.tsx:26` and `OwnPatchCard.tsx:90` take the same part.
9. **One card.** Every block on Home is row 18's `Card`, 12 px apart in row 18's `Page`. The navy card is `look="ink"` and stays the visit's. Order, headings and words stay. Move over `HomeNotes`, `HeldBookingCard`, `CustomOrderCard`, `AddOnCards`, `OwnPatchCard`, `HairSystemBlock`, `HomeRows` and the prompts in `HomeScreen.tsx:320-470`. `OwnPatchCard` before the visit and `OwnPatchPanel` during it draw one body.
10. **Prompts that book.** The words at `HomeScreen.tsx:347`, `:358`, `:367` and `:387` become buttons in the same place: the first is `variant="primary" size="action"`; any other is `variant="secondary"`, beneath it. "See what that involves" opens a page, so it stays underlined words.
11. **`SignOffPanel`.** The three checks are row 13's `Checkbox` with `row`. The two buttons are 52 px and keep today's words and places. Row 31 has made the button live and marked the empty ticks.
12. **Loading.** The five parts above hold their place with row 15's shaped loading, one line of the card they become. A part that turns out empty closes up in 160 ms. Show loading only where Home already says there is something to come.

## Not in scope

- The table on Review, and the end of `CodeBox`: row 33.
- Moving, joining or hiding any card on Home.
- What is charged, when, or how Checkout runs.
- GST wording anywhere but the total's row.

## Done when

- At 390 px the panel matches `D-approve` and `D-approve2`, and at 130% text no amount is cut or wrapped.
- The rows add up to the total, and the button's figure is the last row's, for each case in `fit-approvals.test.ts`.
- Money owed shows the same button on Home and on Payments.
- Beside today's Home at 390 and 1440 px, only the parts differ. Before and after pictures of each screen drawn are in the pull request.

**Checks by name**

- Part a, extend: `test/worker/money/fit-approvals.test.ts` (list parts and add-ons add up to `list_price` with no code, a code in rupees, a code in percent with an add-on, and a capped code; the advance's day), `discount-code-change.test.ts`, `advance-links.test.ts`.
- Part b, update: `e2e/app/fit-approval.e2e.ts` (it reads the old lines and opens the old code box), `own-patch.e2e.ts`, `add-ons.e2e.ts`, `next-visit.e2e.ts`, `visit-day.e2e.ts`, `layout.e2e.ts`, `large-text.e2e.ts`; `test/dom/app-held-booking.test.ts`, `app-custom-order.test.ts`; `test/node/front-ends/app-payments.test.ts`, `test/node/apps/app/app-live-state.test.ts`, `app-no-figures.test.ts`.
- `app-price-table.test.ts` in `test/dom/` (new): the rows and their order for both sums in step 3; nothing left to pay; a Home without `list_parts`; every row is read as a name and an amount.
- New in `fit-approval.e2e.ts`: "Not this one" asks, and Cancel sends nothing; a code is added in the sheet, and taken off.
- The count of look declarations in `home` (row 7's guard) falls from about 150 to under 40.
- Run `npm run gen`.

## Questions asked

1. Change 1, as this ticket gives it? **Answer:** "ok with the others"
2. Change 2, as this ticket gives it? **Answer:** "Keep all of it"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- `src/domain/money/` changes, so the pull request waits for the `reviewed` label.
- New words, listed in `words/new-words.md`: use them only once that list says approved. Here: "Not this one?".
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
