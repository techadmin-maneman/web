# One of each box, tick, dot, switch and count

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 13
- **Area:** packages, with the callers on the site, in both apps and in the console
- **Size:** L. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 10 (the library's page), 12 (sheets, drawers, menus) for `PickList`
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Every box a person types in, ticks or switches looks the same, shows when it is hovered, chosen, wrong, busy or not in use, and says what is wrong in one place. A screen names what it asks; the library draws the rest.

## Now

- **The field** (`Field.tsx:87-126`): the error stands under a hint that stays, and is read out only where a screen passes `announce`.
- **Figures** (`Field.tsx:189-204`) have no sign, no unit and no commas. `EditableRow.tsx:268,308` and `SettingRow.tsx:56` add a unit of their own.
- **Labels tied by hand:** 14 loose `Label`s: `apps/ops/src/prices/PriceRow.tsx:156`, `technicians/Training.tsx:61`; `site/src/islands/PersonFields.tsx:50,79`, `NumberCodeField.tsx:47`, `home/HeroForm.tsx:144,190,235`, `invite/ConsultationFields.tsx:180`, `invite/PincodePanel.tsx:161`; `AddressFields.tsx:54`, `AddressSearch.tsx:198`, `DayColumn.tsx:172,174`.
- **Two ticks, three dots, two counts, three file boxes:** `Checkbox` and `CheckRow`; the browser's radio (`field.module.css`, `.check`), the choice card's and none shared; `Stepper.tsx` and the ones drawn in `apps/tech/src/steps/Consumables.tsx:113-168` and `NextServiceIn.tsx`; `FilePick`, `FileInput` and the hidden inputs.
- **Lists:** 78 `Select` in the console, a painted caret, no search however long.
- **`CodeField.tsx:62`** cuts a pasted "123 456" at six characters before the space goes.
- `MobileInput.tsx` leaves the spacing to each form, and hides "+91" from a screen reader.

No list of places ships with this row; the callers are named here.

**Drawings**

- `P-b3`: every part and state. Its photo tray belongs to row 19.
- `P-b2`, "Pick from a long list": the list over ten.
- `D-address` (address), `D-signin` (mobile), `D-signoff` (tick rows), `E-cons` (counts), `C-price` (a figure with its sign), `C-tasks` (20 px ticks).

**Start from**

`packages/ui/Field.tsx`, `field.module.css`, `base.css:112-230`, `CodeField.tsx`, `MobileInput.tsx`, `SearchInput.tsx`, `Stepper.tsx`, `AddressFields.tsx`, `AddressSearch.tsx:40-240`, `ScanField.tsx`, `packages/web-kit/mobile.ts`; then `site/src/islands/PersonFields.tsx`, `apps/app/src/home/SignOffPanel.tsx:60-135`.

## Change

Common to every box, once, in `field.module.css`:

| State                         | Look                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| Rest                          | `--ui-box`, 1 px `--ui-line-control`, corner 10, 14 px each side, words 16 px                   |
| Hover                         | Edge navy                                                                                       |
| Typing                        | 2 px navy edge, drawn inside so nothing moves                                                   |
| Wrong                         | 1 px `--status-error`; the words beneath in the same red, `secondary` style, 6 px under the box |
| Can’t be changed (`readOnly`) | `--ui-tint`, no edge, an 18 px lock at the end                                                  |
| Not in use (`disabled`)       | `--ui-box-off`, no edge, words `--ui-text-muted`                                                |

Heights: 52 px on the site and in the client app, 56 in the technician app, 40 on the console at a desk (words 14 px), 48 on the console on a phone. Read them from `--field-height`. The label is `typeLook("secondary", strong)`, 6 px above its box. Look values are row 7's and 8's names. Corners 10, 14, 20, 8 inside a track or menu, 6 on a tick and fully round are `--radius-control`, `--radius-card`, `--radius-sheet`, `--radius-inner`, `--radius-tick` and `--radius-pill`. Type no colour or corner that has a name. The drawing's box edge is a little lighter than `--ui-line-control`; the name wins.

### Part a: words and figures

1. **`Field`.** The error takes the hint's line: one line shows at a time, and both ids stay in `aria-describedby` only while drawn. It is always a live region, so `announce` goes. With no hint, the line opens over 160 ms. A label that ends in "(optional)" keeps those words, set in the regular weight and muted. The first box refused takes focus, as `FormRefusal` scrolls to it today.
2. **`Label`** folds into `Field`. Move the 14 callers. On the site each hand-made `FieldError` beside it goes too; the site compiles `Field` with Preact, so check `onInput` still reaches the box. `DayColumn`'s two stay inside the part, unexported.
3. **`TextInput`.** One 14 px inset for any icon at either end, 8 px from the words. `clearable` (new, off unless asked) draws a 36 px Clear once something is typed. No caller asks for it in this row but `SearchInput`.
4. **`NumberInput`.** Add `before` ("Rs.") and `unit` ("days", "%"), drawn inside the box in the muted colour and read with the label. It stays `type="number"`, so `min`, `max`, `step` and every caller's `onChange` work as today. While it does not have focus, the figure is drawn over it in India's grouping, "2,200" (`quantity` in `packages/web-kit/figures.ts`), `aria-hidden`, and the raw figure is drawn clear. `EditableRow` and `SettingRow` pass their `unit` down and lose their own span.
   Labels that carry "Rs." or "days" keep their words here. Row 17 moves the unit into the box.
5. **`TextArea`** grows with its words from three lines to eight, then scrolls (`field-sizing: content`, with a height set from `scrollHeight` where that is missing). `count` (new) shows today's `charactersLeft` words at the foot right, in the `caption` style, when a tenth of the room or 30 characters is left, whichever is more, and always once it is full. **`WordsField`** folds into it: `<Field><TextArea maxLength count /></Field>` in its 8 callers (`SignOff.tsx:50`, `DataCard.tsx:47`, `DisputeSheet.tsx:62`, `NoteSheet.tsx:73`, `RaiseScreen.tsx:126`, `IssueActions.tsx:150`, `SignOffPanel.tsx:41`, `HairQuestions.tsx:185`). Delete the file.
6. **`SearchInput`.** 40 px at a desk, 48 on a phone. The clear cross once typed in; Escape clears a full box and leaves an empty one to its drawer. `finding` (new) puts the shared spinner in the magnifier's place.
7. **`MobileInput`.** "+91", a hairline, then the number. It spaces the number itself with `formatMobileField` and takes any pasted form; the seven callers stop calling it on the way in. The prefix is part of the box's name, so a screen reader hears it. It has the not-in-use look.
8. **`CodeField`.** Six boxes, 56 px high, corner 10, 8 px apart, figures 22 px semibold. The next one has the 2 px navy edge. Take the digits out before counting them, so "123 456" pastes whole (`maxLength` goes). `checking` (new) dims the boxes to `--ui-tint` and holds typing. Wrong: red edges and one 6 px shake of 240 ms; no shake with reduced motion. Its error line is the `Field`'s.

### Part b: choosing

9. **`Select`** stays the browser's own control, so labels, `required` and forms work as they do. The caret becomes the set's `selectArrow` icon, 18 px, 14 px from the edge. A `pill` whose value is not its first option is filled `--ui-strong`, words `--ui-on-strong`.
   With more than ten options, at a pointer that is fine, a press, Space, Enter or Down opens `PickList` beside it (search at the top) in place of the browser's list. It reads its options and groups from the `<option>`s, sets the value and sends the `change` event, so no caller changes. On a touch screen the browser's own opens.
   **`SelectCard`** folds in as `look="card"`: what it chooses, small, over what is chosen, with the caret. Its one caller is `apps/app/src/photos/PhotoCompare.tsx:31`.
10. **`FieldRows`** folds into `Field.tsx`: `SelectField` and `TextField` are exported from there, and take `required`, `disabled`, `autoComplete` and `box` as well. Change the 34 callers' imports. Delete the file.
11. **`Checkbox`.** 24 px on the site and in both apps, 20 on the console, corner 6, edge `--ui-line-control`, filled `--ui-strong` when ticked. The tick draws in over 120 ms, or shows at once with reduced motion. Hover: navy edge. Pressed: the box goes to `--ui-tint` at once. Not in use: filled `--ui-line-control` when ticked, its words `--ui-text-muted`. The whole line answers, 48 px high on a phone.
    **`CheckRow`** folds in as `row`: the line at least 48 px high, ruled beneath as today. Its caller is `apps/app/src/home/SignOffPanel.tsx:85`. A screen reader now hears a tick box, not a pressed button.
12. **`Radio`.** Draw one mark, `RadioDot` (new, inside `Field.tsx`): 24 px, 1 px `--ui-line-control`; chosen, a 7 px `--ui-strong` ring on `--ui-box`; not in use, `--ui-line`. The native radio lies over it unseen. Row 14's choice card uses the same one. (`Dot` is row 18's name for a small coloured mark.)
13. **`Switch`.** 52 × 32 px, fully round, a 26 px white knob 3 px in, `--ui-strong` on and `--ui-line-control` off. The knob slides in 160 ms and widens to 30 px while pressed. The words it is named by (`labelledBy`) toggle it too. `busy` (new) puts the shared spinner in the knob and holds it. A failure puts it back; the words of the failure stay where the screen draws them. Pass `busy` from `apps/app/src/profile/ConsentList.tsx:112`, `UsageLine.tsx:67` and `apps/tech/src/alerts/AlertList.tsx:62`.
14. **`Stepper`.** One track, `--ui-tint`, corner 10: a 56 px key, the figure in 44 px at 20 px semibold, a 56 px key. On the console the keys are 40 px, 48 on a phone. A key held repeats after 400 ms, then every 120 ms, and stops at its limit. The figure rolls up or down in 120 ms. `onType` (new, with `typeLabel`) makes the figure a button in a box, 52 × 56 px, that opens a `NumberInput`, as `Consumables.tsx:52-96` does by hand today.
    Its three callers (`RequestScreen.tsx:113`, `Deliveries.tsx:72`, `PartsScreen.tsx:134`) change nothing. `Consumables` and `NextServiceIn` move to it in row 38.

### Part c: address, file, scan

15. **`AddressFields`** is built from `Field`; a marked part keeps its hint until it is wrong. `AddressFieldsWords` and the order of the parts stay. Unfolding the folded parts puts the keyboard in the first of them. Delete `address-fields.module.css`'s label, hint and error.
16. **`AddressSearch`.** The list floats over the form in the popover's look (corner 14, 6 px inside), 6 px under the box: rows 52 px, a 20 px pin, the name in `secondary` on `--ui-text`, the place in `caption`. It lights the row under a pointer or a finger, and closes when the box is left. While it looks, the spinner stands at the box's end. Google's name stays under the list. The box beneath is never pushed down.
17. **`FilePick`** is the one upload box: dashed 1.5 px `--ui-line-control`, corner 14, 76 px high; `--ui-strong` edge on `--ui-tint` while a file is over it; then the file on `--ui-tint` with its name (cut in the middle), its size, and a 40 px Remove. Reading and refused are drawn in it, the refusal in the caller's words.
    Move `apps/ops/src/spend/SpendImport.tsx:79`, `stock/UploadMovements.tsx:142` and `purchasing/StockPhoto.tsx:54` to it. `words` becomes optional and is "Choose a file" (`words.ts`), in place of the browser’s own words; `areas/ServedParts.tsx:302` keeps the ones it passes. `FileInput` stays for the site's two hidden inputs (`site/src/islands/tryon/Upload.tsx:241-242`), with no look.
18. **`ScanField` and `QrCamera`.** The picture is 132 px high at least and keeps its room while the camera opens. The frame is 84 px, a 3 px white line, corner 14. On a read it turns `--camera-read` (new, `#86d0a4`, in `packages/brand/tokens.css`) with a tick for 600 ms and names what it read, and the phone buzzes once (`navigator.vibrate(30)`), before the picture closes. A refused camera says so and offers Try again, through `useCamera`'s second answer. The words come from `ScanWords`; add `retry`, using `states.retry`.
19. **`RadioWithFields`** keeps every box in view, whichever way is chosen. Boxes under a way not chosen take the rest look, not a grey one, since they can be typed in; typing in one still chooses its way.
20. **README and page.** Update the rows, one "use this, not that" each; take out `WordsField`, `CheckRow`, `SelectCard`, `FieldRows`. Put each box on the library's page in every state above, in all four looks, at 320, 390 and 1440 px and at 130% text.

Exports after this ticket: from `Field`: `Field`, `RefusedBoxes`, `TextInput`, `NumberInput`, `TextArea`, `Select`, `SelectField`, `TextField`, `Checkbox`, `Radio`, `RadioDot`, `Fieldset`, `ChoiceGroup`, `Choice`, `FileInput`, and until rows 14 and 19 `DateInput`, `DayInput`, `RangeInput`. Each from its own file: `SearchInput`, `MobileInput`, `CodeField`, `Switch`, `Stepper`, `AddressFields`, `AddressSearch`, `FilePick`, `ScanField`, `QrCamera`, `RadioWithFields`. Gone: `Label`, `WordsField`, `CheckRow`, `SelectCard`, `FieldRows`.

## Not in scope

- Torch on the scan, and folding away the boxes of a way not chosen: each adds or hides something on a screen, so it needs the owner's yes.
- The city filled in from the pincode: the form asks for both today, and keeps asking.
- New hints, new limits, new words, or "(optional)" on a label that does not have it.
- Units out of labels and into boxes: row 17. Date and time boxes: row 14.
- Greyed buttons and the lines under them: rows 11 and 15, and each screen's own row.
- `apps/ops/src/flows/`.

## Done when

- The library's page shows each box in every state, in four looks; the seven points of the bar hold at 320 px and at 130% text.
- `grep -rn "WordsField\|CheckRow\|SelectCard\|FieldRows\|announce" apps site/src packages/ui --include=*.tsx` finds nothing but unrelated words.
- Every form on the site, in both apps and in the console asks the same things in the same order, in the same words, shown by before and after pictures.

**Checks by name**

- Run and update: `test/dom/ui-fields.test.ts` (the hint and error case changes), `ui-code-field.test.ts`, `ui-redesign-parts.test.ts` (stepper, radio), `ui-qr-camera.test.ts`, `building-search.test.ts`, `address-refused.test.ts`, `ops-form-refusal.test.ts`, `ui-editable-row.test.ts`, `test/node/front-ends/ui-package.test.ts`, `ui-readme.test.ts`, `test/node/architecture/shared-controls.test.ts`, `control-edges.test.ts`, `test/node/packages/web-kit-address.test.ts`, `ui-scan.test.ts`.
- Browser: `e2e/app/visit-day.e2e.ts:178` and `large-text-sheets.e2e.ts:205` find the sign-off ticks as pressed buttons; make them tick boxes. Also `e2e/app/login.e2e.ts`, `booking-address.e2e.ts`, `profile-consents.e2e.ts`, `e2e/ops/spend.e2e.ts`, `stock-upload.e2e.ts`, `supplier-claims.e2e.ts`, `e2e/tech/kit.e2e.ts`, `e2e/book-errors.e2e.ts`, `book-number.e2e.ts`.
- New in `ui-fields.test.ts`: the error replaces the hint and is announced; "123 456" fills six boxes; a figure reads "2,200" at rest and sends 2200; a list of eleven opens the searchable one at a desk and the browser's on touch; ticking by its words works for a tick, a dot and a switch.
- New in `ui-redesign-parts.test.ts`: a held key repeats and stops at its limit; `onType` keeps the figure in bounds.
- `npm run check:dead`.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- New words, listed in `words/new-words.md`: use them only once that list says approved. Here: "Choose a file".
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- If the site's bundle or Lighthouse budget fails because a form now carries `Field`, stop and say by how much.
