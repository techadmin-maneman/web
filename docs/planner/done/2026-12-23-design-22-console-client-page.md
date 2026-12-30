# A client's page on the shared parts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 22
- **Area:** ops
- **Size:** M, in two groups of commits (a, b)
- **Needs first:** 21 (console: frame)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

A client's page keeps its head, its tabs and its side column, and every block on them is the shared part. Every pencil opens the right drawer at the value it stands beside. Erasing a client is one step, the same from the client's page and from Deletion requests.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit's lines still stand on main.

- **A pencil opens three ways.** The centre box: `clients/ServiceEveryRow.tsx:29`, `clients/AboutThem.tsx:41` (year of birth). The right drawer: `clients/CurrentPatch.tsx:194`, `clients/VisitAddress.tsx:85`. In the list itself: a note (`clients/StaffNotes.tsx:166` and `:176`).
- **Erasing opens on the page** under Consents (`clients/Erase.tsx:111-183`), and in the drawer from Deletion requests (`deletion-requests/DeletionDecision.tsx:29`). The two draw the same ticks, lists and button twice, with two icons (`userX` and `trash`).
- **Buttons drawn as bare words** in nine of its files, among them `clients/ClientAlerts.tsx:151`, `clients/StaffNotes.tsx:234`, `clients/HairHistory.tsx:108`, `clients/HeldBooking.tsx:104`, `clients/VisitCode.tsx:79`, `clients/FoundUs.tsx:83`, `clients/BookVisit.tsx:294`.
- **Screens that redraw a part.** `clients/clients.module.css` alone sets a look 81 times in 564 lines; the folder's other files and `deletion-requests/` bring this row to about 160.

All 30 places: `places/22.md`. The ones in `technicians/`, `purchasing/` and `items/` belong to rows 29 and 26, and the figures written two ways to row 9.

**Drawings**

- `C-client`: head, tabs, Visits and the side column. `C-ctabs`: the other tabs. `C-pclient`: the page on a phone. `C-dark`: the same, dark.
- `C-price`: the edit step.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md`; `clients/ClientScreen.tsx:70-275`; `clients/ClientHead.tsx:44-155`; `clients/ClientAside.tsx`; `clients/CurrentPatch.tsx:153-237`; `clients/StaffNotes.tsx:40-260`; `clients/Erase.tsx`; `deletion-requests/DeletionDecision.tsx`; `clients/EditClient.tsx:180-270`; `clients/BookVisit.tsx:280-452`; `clients/clients.module.css`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

### Part a: head, side column, pencils, erasing

1. **Head** (`clients/ClientHead.tsx`, `clients/ClientScreen.tsx`). The frame of row 21 draws it: initials, name, badges, facts. "Book a visit" is the main button, in words. Edit, Call, Log a call and WhatsApp are `IconButton`s, in today's order. The steps under it (`NamedSteps`), the "same as" notice (`clients/ClientHead.tsx:81`) and the open tasks keep their places.
2. **Tabs** (`clients/ClientScreen.tsx:156`): the shared `Tabs`: nine for a client, ten for a lead, with the Visits count in row 21's look. On a phone the row scrolls and the open tab is in view.
3. **Side column** (`clients/ClientAside.tsx`): the same blocks in the same order, each a `Card` with `SectionHead`.
   - `clients/ClientAside.tsx:26` is row 18's `StatTile size="small"`. Paid still reads as a nought in rupees, not a dash, when nothing is paid.
   - Facts are `DescriptionList size="small"`.
   - Head buttons that are bare words become icon buttons in the card's head: `clients/CurrentPatch.tsx:194`, `clients/VisitAddress.tsx:85`, `clients/StaffNotes.tsx:234`, `clients/ClientAlerts.tsx:151`.
4. **Pencils: one edit step in the right drawer.** Row 17 has made `EditableRow` and `ValueRow` open it: the value's name, its box with the unit inside, "Now" and today's value, Cancel left, Save right, one message with Undo.
   - Check `clients/ServiceEveryRow.tsx:29`, `clients/AboutThem.tsx:41`, `clients/CityRow.tsx` and every other pencil in `clients/`. None passes a look of its own.
   - A note: its pencil (`clients/StaffNotes.tsx:176`) opens a `DrawerStep` with the words in the box, as the Add button's drawer (`:194`) looks. Delete `NoteForm` (`:41`) and `withChanging`. A colleague's change while it is open keeps the typed words, as today.
   - Taking off a note (`clients/StaffNotes.tsx:184`) or an alert (`clients/ClientAlerts.tsx:103`) is at once, with Undo through row 20's restore routes. Check both.
5. **One erase step** (new part `deletion-requests/EraseStep.tsx`), used by both.
   - A `DrawerStep` of the right drawer: the warning, `ErasureLists`, the two ticks, and the foot: Cancel, then the `destructive` button with the words `copy.confirm(name)`. One icon, `trash`. It is the question row 20 lists for erasing: give the part `act` (new, the key in `asks.ts` in `packages/ui/`), so that `ask-first.test.ts` finds it, and ask nothing after it.
   - The button stays live. Pressed with a tick missing, it marks that tick and moves to it. It sends nothing.
   - `owed`: what is owed, one tick and `copy.anyway`, as the next step of the same drawer with Back. Used only from the client's page, as today.
   - From Consents, the "Erase" section keeps its title and its button (`clients/Erase.tsx:163-178`); the button opens the drawer at this step. The section stays away for a client who has asked for deletion.
   - From Deletion requests, the drawer opens on the request and goes to this step.
   - Closing the drawer puts the keyboard back on the button that opened it. Erased, the page shows what it shows today.
   - Delete `Confirm` (`clients/Erase.tsx:46`) and `ConfirmDelete` (`deletion-requests/DeletionDecision.tsx:29-82`).
6. **Pages with no client** (`NoClient`, `Erased` at `clients/Erase.tsx:187` and `:199`): `EmptyState` with today's words and the link back.

### Part b: the tabs

7. **Visits**: `clients/Visits.tsx` on `ListRow` and `Card`. `clients/BookVisit.tsx` (`:341`, `:373`, `:440`), `clients/CancelVisit.tsx:223`, `clients/CloseVisit.tsx:308`, `clients/VisitCode.tsx:127`: `Drawer`, each with `ActionBar` at its foot, Cancel on the left. Cancelling a visit asks first (row 20). Closing one by hand has no second question: its form is the check. Taking a code off (`clients/VisitCode.tsx:79`) is at once, with Undo. `clients/BookVisit.tsx:294` becomes a button with a box. Export the booking's body from `clients/BookVisit.tsx` so that another drawer can hold it as a step; row 26 uses it.
8. **Hair patch**: `clients/Pieces.tsx`, `clients/HairHistory.tsx:108`, `clients/HeldBooking.tsx:104`, `:109` and `:157`, `clients/CustomOrders.tsx:337-433`, `clients/CustomOrderByHand.tsx:75`, `clients/CustomOrderHandRefund.tsx`, `clients/PieceFailure.tsx:76`. `CheckPanel` becomes `ConfirmSheet`, in the same drawer. Cancelling, refunding, recording a payment by hand and sending a link ask first, in row 20's words. Letting a held booking go does not.
9. **Payments**: `clients/Payments.tsx:110`, `clients/MoneyRecords.tsx:129`, `:224` and `:290`, `clients/RefundPayment.tsx:99`, `clients/SendAdvance.tsx:97`. Tables keep their columns; their heads stay in view. Refund and Send ask first in the same drawer, in row 20's words. Rows that open nothing today still open nothing.
10. **Photos and try-ons**: `clients/Photos.tsx:163` and `:182` are `Photo`; `clients/TryOns.tsx:73` is `ComparePair`, which opens large as today. Each picture keeps its shape and its label.
11. **Timeline** (`clients/Timeline.tsx:79`) and **History**: row 19's `Timeline`. **Messages**: leave `ClientChat` as it is; row 28 redraws the chat in both places.
12. **Referrals**: `clients/FoundUs.tsx:83` a boxed button; `clients/TagToLink.tsx:179` one drawer; `clients/LeadStages.tsx`, `clients/Invite.tsx:193`, `clients/SiteUse.tsx` on `Card`, `ListRow` and `StatTile`. Taking what they told us off (`clients/FoundUs.tsx:153`) asks, in today's words; taking a link off (`clients/TagToLink.tsx:159`) is at once, with Undo, as row 20 has them.
13. **Edit client** (`clients/EditClient.tsx:198-239`): one `Drawer`, with find and merge as `DrawerStep`s, not three drawers. The merge step keeps today's warning and its tick (`clients/MergeClients.tsx:177`), which are its question; nothing asks after it. Its button stays live and marks the tick. Taking a second number off (`clients/EditClient.tsx:129`) goes on asking.
14. **Delete the look** in every module css of `clients/` that steps 1 to 13 empty. `clients/client-list.module.css` and the rules for Find a client wait for row 23.

## Not in scope

- Moving a card, a tab, a badge or a fact, or putting two cards in one. It would need approval first.
- A nought in rupees against a dash for nothing paid: row 9.
- The list of clients and Find a client: row 23. The deletion requests list: row 24.
- Any word of the erasure's warning, its lists or its ticks.
- The privacy and consent words on the Consents tab.

## Done when

- At 1440 and 390 px, before and after pictures of every tab show the same blocks, order and words.
- No pencil on the page opens in the centre or on the page.
- Erase from Consents and from Deletion requests show the same step, pixel for pixel.
- `grep -rn "FigureGrid\|CheckPanel\|TextButton" apps/ops/src/clients` finds nothing.
- The pull request says "No layout change" and carries the pictures.

**Checks by name**

- Browser: `e2e/ops/clients.e2e.ts`, `clients-page.e2e.ts`, `clients-edit.e2e.ts`, `clients-visits.e2e.ts`, `clients-money.e2e.ts`, `clients-consents.e2e.ts`, `clients-invites-photos.e2e.ts`, `clients-people.e2e.ts`, `client-alerts.e2e.ts`, `client-birth-year.e2e.ts`, `client-calls.e2e.ts`, `client-city.e2e.ts`, `client-service-every.e2e.ts`, `client-timeline.e2e.ts`, `client-try-ons.e2e.ts`, `current-patch.e2e.ts`, `staff-notes.e2e.ts`, `link-tag.e2e.ts`, `piece-failures.e2e.ts`, `book-visit.e2e.ts` and its three siblings, `deletions.e2e.ts`.
- DOM: `test/dom/ops-custom-orders.test.ts`, `ops-refund-payment.test.ts`, `ops-erased-client.test.ts`, `ops-reach.test.ts`, `ops-visit-changes.test.ts`, `ops-stock-match.test.ts`, `ops-attribution.test.ts`.
- Guards: `test/node/architecture/shared-controls.test.ts`, `one-library.test.ts`, `front-end-files.test.ts`.
- Update `deletions.e2e.ts` "keeps the erase unusable until ops say they have checked the request": the button is live, marks the ticks and sends nothing.
- New in `clients-consents.e2e.ts`: Erase opens the drawer, and Escape gives the keyboard back to its button.
- New in `staff-notes.e2e.ts`: a note's pencil opens the drawer with its words; a note taken off comes back with Undo.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
