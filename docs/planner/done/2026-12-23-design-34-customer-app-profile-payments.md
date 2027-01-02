# Customer app: profile, hair patch and payments

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 34
- **Area:** app
- **Size:** M. One pull request, in two groups of commits (a: steps 1 to 4; then b: the rest)
- **Needs first:** 31 Customer app, Frame
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Profile, the hair patch pages and Payments read as lists of plain facts. To change something, a client presses its button, and the same sheet rises from the foot with the box, Cancel and Save. No form stands open on a page.

## Now

Paths are under `apps/app/src/` unless they start with `src/` or `packages/`. Lines are today's.

- **Editing** opens six different things. The address turns into a form on the page (`profile/AddressSection.tsx:49-58`). The mobile number's box always stands open, and two code boxes then take its place (`profile/NumberChangeCard.tsx:148-181`, `:70-129`). The concern form appears under its row (`profile/DataCard.tsx:111-144`). In booking, the address is a whole step (`booking/steps/PayStep.tsx:269`).
- **After a first address is saved** the page says "No address yet." until the fresh profile arrives (`profile/AddressSection.tsx:53-61`).
- **Questions in the page.** Delete my account (`profile/DeletionCard.tsx:73-101`), sign out everywhere else (`profile/SessionsCard.tsx:122-140`), and the photo permission (`profile/ConsentList.tsx:57-72`) each draw a box of their own.
- **The photo permission** is also asked by `refer/ShareSteps.tsx:112-155` and switched off in `refer/TrackerScreen.tsx:32-96`, in other words and other shapes.
- **Facts.** The name on the left and value on the right was drawn six times. Row 17 has made it one row.
- **Amounts** are 40, 22, 17, 16 and 14 px, some bold and some not.

All 15 places: `places/34.md`. None is fixed yet, apart from what rows 12 to 17 and 31 move.

**Drawings**

- `D-profile`: the head, the rows, Sign out.
- `D-address`: the order and look of the boxes. It draws the form in a card on the page with Save first. The sheet, and Cancel on the left, win.
- `D-pays`: the month, the rows, the amounts.
- `P-b7`: the edit sheet on a phone.

**Start from**

`profile/AddressSection.tsx`, `profile/AddressForm.tsx`, `booking/steps/AddressStep.tsx`, `profile/NumberChangeCard.tsx`, `profile/ConsentList.tsx`, `profile/DataCard.tsx`, `profile/SessionsCard.tsx`, `profile/DeletionCard.tsx`, `payments/EntryScreen.tsx`. Row 17's `DrawerStep` is the console's twin of step 1.

## Change

1. **`EditSheet`** (new), `frame/EditSheet.tsx`: row 12's `Sheet` with a form in it. Props: `title`, `now?`, `saveLabel`, `cancelLabel`, `busy`, `problem`, `onSave`, `onBack?`, `onClose`, `children`.
   - Title, then the boxes, then "Now" (`EDITING.now`) with today's value where there is one and one box, in `secondary`.
   - Foot: the sheet's `foot` holds row 18's `ActionBar`: Cancel on the left and the main button on the right, both 52 px, equal in width.
   - Boxes: row 13's `Field` and its boxes, as they are, 14 px between two.
   - It opens with the first box in focus. An error of one box sits under that box. A failure of the whole form is row 15's `Refusal` above the buttons, and what was typed stays.
   - With something typed, a tap outside and a drag down do nothing (`outsideTapCloses={false}`). The cross, Cancel, Escape and Back close it.
   - Saved, it closes, the page shows the new value at once, focus goes back to the button that opened it, and one message says so.
2. **Address** (`AddressSection.tsx`). The card shows the address as today. "Edit address and access notes" becomes a boxed button, 48 px, in the same place. It opens `EditSheet` titled "Your address" with `AddressForm`'s boxes (row 13's `AddressFields` and `AddressSearch`), in today's order, and "Save address" (row 3's).
   - `AddressForm` gives up its own buttons and takes an `id`, so the sheet's button or a booking step's button sends it.
   - With no address the sheet opens as the page opens, as the form does today. Closed, the page says "No address yet." with a boxed "Add your address and access notes".
   - "Find your building" opens the same sheet with the search in focus.
   - The page draws the address just saved, not the one it had. The message has Undo, which sends the old address back. A first address has no Undo.
   - Not served, and a visit booked in this city: today's words, with today's link as a boxed button beneath the error.
3. **The address in booking.** "Change" on Review opens the same sheet over Review, titled the same, with "Save and continue". Cancel keeps the time held. Saved, the hold is let go and the times are read again, as today. A client with no address yet, or with one we do not come to, still meets it as a step (`booking/steps/AddressStep.tsx`), with its button at the step's foot, 52 px.
4. **Mobile number** (`NumberChangeCard.tsx`). The card shows the number now, and the "Change number" button, 48 px.
   - Pressed, `EditSheet` titled "Mobile number" asks for the new one. Its main button is "Change number".
   - Codes sent, the same sheet goes a step on, with Back: the two code boxes, and "Check the codes". A box not full when pressed is marked "Enter 6 digits", row 3's. One already proven keeps "Code accepted."
   - Closed at that step, the card says where the codes went, with "Check the codes" and "Withdraw this change" as boxed buttons.
   - Both proven, the sheet closes and the card shows the waiting line.
   - Withdrawing goes at once, and row 15's message says "Removed" with Undo. Undo calls row 20's restore route for a number change (its R10). Refused, the message says why, in row 20's words.
5. **Switches** (`ConsentList.tsx`, `UsageLine.tsx`). Row 13's `Switch`: the whole row turns it, and it shows when it is busy. Off is at once, with no question. The error stands in the row. Notes and dates stay.
6. **The photo permission, one part.** `PhotoConsent` (new), `frame/PhotoConsent.tsx`: the sheet that asks before the switch goes on. It shows `profile.referralCards.line` and its link to the notice, always, then two buttons whose words the caller passes.
   - Privacy: title "On invite cards I send", "Keep it off" on the left, "Switch on" on the right, in place of `CardsConfirm`.
   - Row 35 uses it for the invite, with that sheet's own words. If row 35 has landed first, use the part it made.
   - The API's `source` stays each caller's own ("app_profile" here). No consent is sent until the line was on the screen and the button pressed.
7. **Your data** (`DataCard.tsx`). "Raise a concern about my data" opens `EditSheet` with one box, "Not now" on the left and today's send button on the right. "Download my data" is a file's row: document icon, no chevron, a spinner while it is fetched. Past concerns stay as they are drawn, on the shared `Quote`.
8. **Signed in on** (`SessionsCard.tsx`). "Sign out" on each device is a boxed button, 48 px to touch, and goes at once. "Sign out everywhere else" asks in row 15's `ConfirmSheet`, with today's words. The card holds its place while the list loads.
9. **Delete account** (`DeletionCard.tsx`). The button keeps its place and words. It asks in `ConfirmSheet`, `tone="danger"`, with the words row 3 left. Once asked for, the card shows today's line and the button is gone, as today.
10. **Profile** (`ProfileScreen.tsx`). Initials (`Initials`, 44 px), name in `section` and number stay at the head. The rows are `ListRow` in one `Card`, in today's order. Sign out stays under them, `variant="secondary"`, 48 px.
11. **Hair patch pages** (`home/HairSystemScreen.tsx`, `HairSystemsScreen.tsx`, `PackageFacts.tsx`). Facts on row 17's part. Each hair patch to compare is a `Card`. `HairSystemScreen.tsx:125` holds its place while it loads.
12. **Payments** (`payments/PaymentsScreen.tsx`, `EntryScreen.tsx`). Rows are `ListRow`, a month's name `SectionHead size="group"`, amounts the row's own end figure. One payment's amount is 40 px, as today: list it in row 8's guard. Its facts are row 17's `DescriptionList`. A document is a `ListRow` with a document icon; one not ready opens its line beneath, as today. The owed rows are row 32's.
13. **GST and nothing to pay.** Use one form for each in this app: "including GST" after a figure, "Total, including GST" for a total, "Free" for a thing with no price. Change only a line that row 3's approved list or row 9 names. Leave every other line as it is.
14. **Clear out.** Delete the forms' own styles in `profile/profile.module.css` (`.form`, `.formField`, `.formLabel`, `.row`, `.primary`, `.secondary`, `.danger`, `.confirm`), and every look set by hand in `profile/`, `payments/` and the three hair patch stylesheets.

## Not in scope

- A way to change the name, the answers to the hair questions, or another brand's hair patch. Each would add something.
- The words of a consent, a notice or the deletion law.
- The order of the switches, rows or cards.
- The site's address form: row 40.
- Any API route.

## Done when

- `grep -rn "<form" apps/app/src/profile` finds only what `EditSheet` or a booking step sends.
- At 390 px no page of Profile or Payments has a box to type in until a button is pressed.
- The address is changed from Profile and from Review in the same sheet.
- Beside today's pages at 390 and 1440 px, only the parts differ. Before and after pictures of Profile, Address, Account, Privacy, Payments and one payment are in the pull request.

**Checks by name**

- Update: `e2e/app/profile.e2e.ts`, `profile-data.e2e.ts`, `profile-consents.e2e.ts`, `booking-address.e2e.ts` (its case about changing the address from Review), `your-hair-system.e2e.ts`, `large-text-sheets.e2e.ts`.
- Update: `test/dom/app-concerns.test.ts`, `address-refused.test.ts`, `building-search.test.ts`; `test/node/front-ends/app-consent-lines.test.ts`, `app-payments.test.ts`, `app-documents.test.ts`, `app-money.test.ts`; `test/node/architecture/consent-writers.test.ts`.
- `app-edit-sheet.test.ts` in `test/dom/` (new): Cancel on the left; a refusal keeps what was typed; saved, focus returns to the opener.
- New in `profile.e2e.ts`: after a first address is saved the page shows it, and never "No address yet."
- New in `booking-address.e2e.ts`: Cancel on Review's address sheet keeps the same hold.
- New in `profile-consents.e2e.ts`: withdrawing a number change, then Undo, brings it back through the restore route.
- The count of look declarations (row 7's guard) falls in `profile` from about 77 to under 20, and in `payments` from about 44 to under 15.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Row 20's restore route for a number change is not on main: set `Status: stuck`. Add no API route here.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
