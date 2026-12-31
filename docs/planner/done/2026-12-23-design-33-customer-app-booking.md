# Customer app: booking, moving and cancelling

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 33
- **Area:** app
- **Size:** M. One pull request, in two groups of commits (a: the figures from the API; then b: the screens)
- **Needs first:** 31 Customer app, Frame; 32 Customer app, Home and paying (its price table and code sheet)
- **May change what a person sees:**
  - Change 2, Review: the same price rows as approving a hair patch.
  - Change 12, Review: "Discount code" is a row above the total, with an Add button, in place of "Have a discount code?" under it.
  - Change 13, picking a time and moving: the earliest and due times are the same rows, each with a Choose button.

## Means

A client books, moves or cancels in the same steps as today, on the shared days, times and boxes. On Review they see each thing they pay for, and the rows add up to the button. Nobody loses a held time or cancels a visit on one press.

## Now

Paths are under `apps/app/src/booking/` unless they start with `src/` or `packages/`. Lines are today's.

- **Earliest and due times** are whole rows to press, titled "Earliest: Tue 18 Nov, 9:30 am" with "Tap to choose it" beneath (`steps/WhenStep.tsx:91-131`). "Later dates" is bare words (`:205`).
- **Review.** Facts, then prices (`steps/PayStep.tsx:245-278`, `:218-242`): a line each for add-ons only (`steps/AddOnChoice.tsx`, `AddOnParts`), the total with the old price struck through, then the code box beneath as a fold-out (`CodeBox.tsx:174`). "Change" beside the address is bare words (`steps/PayStep.tsx:269`).
- **Closing Review** lets the held time go at once, with no question (`BookingSheet.tsx`, `onClose`: `letGo(step.hold)`).
- **Cancelling** has its own hand-made question (`ChangeSheet.tsx:117-161`), then a second screen to close (`:274-285`).
- **Choices.** A visit, a hair patch, a time of day and an add-on each have a form of their own. Row 14 has put them on the shared cards and pills.
- **The address step** alone has a 44 px button at the end of a scrolling form (`steps/AddressStep.tsx:32`); every other step has a 52 px button at the foot (`steps/shared.tsx:97`).

All 20 places: `places/33.md`. Those outside `booking/` are done by rows 31, 32, 34 and 35. None in `booking/` is fixed yet, apart from what rows 12 to 15 and 31 move.

**Drawings**

- `D-review`, `S-price`: Review's card, the code's row above the total, the total.
- `D-when`, `D-move`, `S-moves`: the two rows and Choose, the month's card.
- `D-cancel`: the cost's box and 52 px buttons. The act stands on the right, not on the left as drawn.
- `D-booked`: the navy screen.

**Start from**

`src/domain/booking/holds.ts:119-171`, `src/domain/money/advance-fits.ts`, `src/domain/money/discount-code-holds.ts`; then `steps/PayStep.tsx:200-479`, `CodeBox.tsx`, `BookingSheet.tsx:365-467`, `steps/WhenStep.tsx:85-215`, `ChangeSheet.tsx:101-315`.

**What the API gives**

Review reads `Hold` (`apps/app/src/api-schema.ts:9023`, made in `src/domain/booking/holds.ts:119-171`).

| Line in the table         | Field today                                                               | Enough?                          |
| ------------------------- | ------------------------------------------------------------------------- | -------------------------------- |
| Hair patch, Service visit | None on the hold. `me.booking.services[].parts` is at another day's price | No                               |
| Each add-on               | `add_ons[].name`, `add_ons[].price.amount`, before any code               | Yes                              |
| The code                  | `discount.code`. Its amount is before GST, and null until it is known     | No: the amount off, GST included |
| Total, including GST      | `price.amount`, which already has a kept advance taken off                | Only with no advance             |
| Advance paid              | None                                                                      | No                               |
| To pay now                | `price.amount`                                                            | Yes                              |

## Change

### Part a: the figures from the API

1. In `holds.ts` `asTheAppShows`, the hold's schema in `src/routes/schemas/booking.ts` and nowhere else, add (every field new, nothing changed or removed):
   - `list_parts`: `PriceParts` or null. A first fit's or a replacement's two parts before any code or advance, at the price the hold was made at. Null for any other visit and where a part is not known.
   - `advance`: paise with GST, the advance taken off `price`; null for none.
   - `advance_paid_on`: its Indian day, from `advance_links.paid_at`; null with no advance or no such date.
   - `discount.amount`: paise with GST, what the code takes off; null while it is not known.
     They hold to one sum: parts and add-ons, less the code, less the advance, are `price.amount`. What is charged does not change. Use the names row 32 gave the fit's fields.
2. Run `npm run openapi`.

### Part b: the screens

3. **The two time rows (change 13).** `Earliest` draws one `Card`. Each row is at least 64 px, with today's icon, then "Earliest" or "Due" in `body`, medium, over "Tue 29 Dec, 11:30 am" in `secondary`, then "Choose", `Button variant="secondary" size="small"`, 44 px. A hairline in `--ui-line` between two rows.
   - Only the button is pressed; the row is not. Its name to a screen reader is "Choose Tue 29 Dec, 11:30 am".
   - It does what the row does today: picks the day and the time beneath, and moves the strip to them. The person still presses Continue.
   - In `content/booking.ts`, `earliest` and `dueOn` split into a label and a day with its time. `tapToChoose` goes, if row 3 has not taken it already.
   - Moving a visit uses the same rows.
4. **Days and times.** `DateStrip` (days 64 × 72 px) and `TimeChoice` as row 14 left them, in a `Card` with the month in `card`. "Later dates" is a `size="small"` button in the same place. The time picked stays above Continue, in `secondary`. The step bar is row 19's `StepProgress`.
5. **Review's rows (changes 2 and 12).** `HeldFacts` becomes one `Card`. The facts come first in row 17's `DescriptionList`: Visit, When, Technician, Address. "Change" is the address's `action`, `Button size="small"`. Then row 32's `PriceTable`, in the same card:
   - "Hair patch" and "Service visit", from `list_parts`. For another visit with add-ons, one row by the visit's name, as `AddOnParts` works it out today. For one price and no add-ons, no row: the Visit fact says it.
   - Each add-on. Then the code's row. Then "Total, including GST". Then, with an advance, "Advance paid 20 Nov" and "To pay now".
   - Total on Review: name `card`, amount 20/24 semibold in `--ui-title`, and beneath, on the last total only, the split "Rs. X,XXX + Rs. XXX GST" in `caption`. Add `note` (new) and `size` (new: `"panel"`, row 32's 22/28, or `"review"`) to `PriceTable` for these two.
   - The struck-through old price goes, since the code has its own row.
   - Delete `PriceFacts`' priced branch, `AddOnParts` and their styles.
6. **When a code can be used** stays as `takesACode` says today. A visit on a free service visit, a consultation, a move and a one visit show no code row. A one visit keeps its own lines (`steps/OneVisitPayment.tsx`), and a visit on a free service visit keeps "used" and "left", both on fact rows.
7. **The code** is typed in row 32's `CodeSheet`, over Review. The countdown runs on behind it. If the time runs out, the sheet closes and the "released" step shows. Pay is greyed while a code is on its way. Delete `CodeBox.tsx`, its styles, its export and `booking.pay.code.open`.
8. **The rest of Review** keeps its order: time held, a failed or unfinished payment, the card above, the guarantee, "Moving or cancelling", the ticks, the photo line, Pay. "Moving or cancelling" is a `Card` with its line, row 19's `ProgressLine`: navy for the free part, the track after it. The ticks are row 13's `Checkbox`. Pay is `size="action"`; pressed without the agreement it marks the tick, as row 31 left it.
9. **Closing Review asks first.** While a hold waits for payment (`step.kind` is `pay` or `failed`), the cross, a drag down, Escape and the phone's Back open row 15's `ConfirmSheet`, as row 20 has it: title "Let this time go?", `no` "Keep it", `yes` "Let it go". "Keep it" returns to Review with everything as it was. Not asked: on Back to the times, on "Change" beside the address, while Checkout opens, once paid, or once the time has run out. If the time runs out while the question is open, the question closes and the "released" step shows.
10. **Cancelling** uses `ConfirmSheet` too, with today's words: title "Cancel Saturday's visit", the cost as its `children`, `no` "Keep it" on the left, `yes` the act on the right, whatever the drawing shows. A cost that loses money stands in row 15's `Notice`, `tone="bad"`. A free one is plain `body`. New terms and a failure show above the buttons. Once cancelled the sheet closes and one message says today's done line with the refund's line. Delete the `cancelled` step.
11. **The sheet before it** (`MoveStep`, `ChangeSheet.tsx:101-114`) keeps its two rows and its words, on `ListRow`. Cancel is a further step in the same sheet, with Back to the two rows when the person came from them. A visit that can no longer be changed keeps its line and "Message us". A failure to load shows "Try again" in place of Close, which reads the terms again.
12. **The address step** draws row 34's one form, with its button in row 18's `ActionBar` at the foot, 52 px, as every step has. If row 34 has not merged, keep `AddressForm` and move only the button.
13. **Every other step** (`ServiceStep`, `TierStep`, `AddOnChoice`, `MadeToOrderStep`, `NotServedStep`, `OutcomeSteps`, `RequestSheet`, `BookNext`, `BookButton`) keeps its form, places and words, and draws the shared parts only. The booked and moved screen draws row 15's `Outcome` on navy and keeps its gold Done; its two calendar buttons are `variant="onNavy"`, 48 px, and "Add a note" is 52 px beneath Done. Take out every look set in `booking.module.css` and the four stylesheets in `steps/`.

## Not in scope

- A Back arrow on moving's first step, or fewer steps to move.
- One name for booking a replacement, or for Continue. Words are row 3's.
- What is charged, how long a time is held, or when a change is free.
- The site's booking: row 40.

## Done when

- At 390 px the pick, Review, move and cancel screens match their drawings, and at 130% text no figure is cut.
- Review's rows add up to the figure on Pay in every case above.
- Beside today's screens at 390 and 1440 px, only the parts and changes 2, 12 and 13 differ. Before and after pictures are in the pull request.
- A visit is booked, moved and cancelled once on local data, with the test Checkout.

**Checks by name**

- Part a, extend: `test/worker/booking/client-booking-holds.test.ts`, `add-ons-booking.test.ts`, `discount-code-entries.test.ts`, `one-visit.test.ts`, `test/worker/money/advance-links.test.ts`. The sum in step 1 holds for a service, a service with an add-on, a replacement, a first fit with an advance, and each with a code in rupees and in percent.
- Part b, update: `test/dom/app-when-step.test.ts` (its two "at a tap" cases press Choose), `app-pay-step.test.ts`, `app-hold-start.test.ts`, `app-booking-steps-back.test.ts`, `app-service-step.test.ts`, `app-tier-step.test.ts`, `app-refused-look.test.ts`; `test/node/front-ends/app-late-change.test.ts`, `test/node/apps/app/app-booking-flow.test.ts`.
- Part b, update: `e2e/app/booking.e2e.ts` (the code, about `:131`), `booking-payment.e2e.ts`, `booking-terms.e2e.ts`, `booking-add-ons.e2e.ts`, `booking-services.e2e.ts`, `booking-address.e2e.ts`, `one-visit-booking.e2e.ts`, `fitted-booking.e2e.ts`, `changes.e2e.ts`, `proposed-move.e2e.ts`, `large-text-sheets.e2e.ts`.
- New in `app-pay-step.test.ts`: the rows and their order for each case in part a; no code row where no code can be used.
- New in `booking.e2e.ts`: closing Review asks; "Keep it" keeps the same hold and the ticks; "Let it go" frees the time; Checkout opens with no question.
- New in `changes.e2e.ts`: a cancelled visit closes the sheet, and the message names the refund.
- The count of look declarations in `booking` (row 7's guard) falls from about 98 to under 30. Run `npm run gen`.

## Questions asked

1. Changes 2, 12 and 13, as this ticket gives them? **Answer:** "Keep all of it"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Built in two pull requests: the figures (#1260), then the look, moving and cancelling.
- The count of look declarations in `booking` is 81, not under 30.
- "Your time is over. Checking what became of it." is a new word on Review, on the owner's list to approve.
- `src/domain/booking/holds.ts` changes, and `src/domain/money/` may, so the pull request waits for the `reviewed` label.
- New words, listed in `words/new-words.md`: use them only once that list says approved. Here: "Let this time go?" and "Let it go". "Keep it" is today's.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
