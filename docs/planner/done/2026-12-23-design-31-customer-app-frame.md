# Customer app: frame, back, messages and errors

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 31
- **Area:** app
- **Size:** M. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 9 Numbers and dates; 14 Days, times and choices; 17 Facts and the edit step; 19 Pictures, charts and visits; 20 Asking first, and Undo
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Every page of the customer app has the same head, and its arrow takes a person back to where they came from. Every save ends the same way: the sheet closes and one message says what happened. Every error sits above the button that failed, and every button stays live and marks what is missing.

## Now

Paths are under `apps/app/src/` unless they start with `packages/`. Lines are today's.

- **Back.** `frame/Shell.tsx:88-98` links to one fixed parent (`route.ts:128-141`), whichever page opened it. It is a new step in the history, so the phone's own Back then returns to the page just left. It goes to the wrong page in 11 places.
- **Titles.** A page under a tab shows one title while it loads and another after (`visits/VisitScreen.tsx:335`, `payments/EntryScreen.tsx:188`, `issues/IssueScreen.tsx:88`). Two pages have one name in the browser and another on the page (`content/common.ts:30`, `:35`).
- **Headings.** 28, 24, 22, 20, 18, 17, 16, 15, 14 and 13 px, set by hand in more than 20 stylesheets. Two pages have two first-level headings (`home/RemakeCard.tsx:13`, `issues/IssueScreen.tsx:62`).
- **After a save.** One message part, used once (`booking/BookButton.tsx:105`). The rest: a sentence with Close in the sheet (3), a full page (1), a line in place (5), words that change on the button (2), nothing at all (9).
- **Errors.** Two reds, two sizes, three not red, six below their button.
- **Not ready.** Three approved cuts wait for this ticket (`content/common.ts:260`, `:263`, `:267`). 15 buttons are greyed with a line beneath (`frame/ActionWithMissing.tsx` and by hand). One does nothing when pressed (`profile/NumberChangeCard.tsx:231`).
- **WhatsApp.** 17 links replace the app in the same tab, 2 rows open a new one, 1 opens by script (`booking/RequestSheet.tsx:61`).

All 69 places: `places/31.md`. None is fixed yet. Rows 11 to 20 move some callers first: skip any place already moved. The screens of a booked visit were read from the code, not seen.

**Drawings**

- `D-signin`: sizes of the title, box and button.
- `D-home`: head, bell, initials, tab bar, ground.
- `D-laptop`: the rail, 224 px, and the page's 16 × 32 px padding.
- `P-b5`: the message, the refusal, the line beside a box.

**Start from**

`packages/ui/router.tsx`, `packages/ui/sheetHistory.ts`, `apps/app/src/route.ts:120-141`, `frame/Shell.tsx`, `App.tsx`, `frame/ActionWithMissing.tsx`, `content/common.ts:15-45`, then `booking/NoteSheet.tsx` as the first sheet to finish.

## Change

### First: walk a booked visit

1. With the API stopped: `npm run db:local`, `npm run db:seed:local`, then `npm run dev:all`. The seed prints three clients' numbers and the login code.
   - At 390 px, as the fitted client: Home, the visit from Home and from Visits, add a note, report an issue on it, Notifications, a past visit, a payment, and back to Home by the arrow alone.
   - As the client whose visit is five days off: move it, then cancel it. As the one whose visit is in three hours: open both sheets and read the cost; confirm nothing.
   - The day itself (on the way, sign-off, approving, a missed visit) comes from the fakes in `e2e/app/on-the-day.ts`: `visit-day.e2e.ts`, `fit-approval.e2e.ts`, `no-show-dispute.e2e.ts`.
     Picture each screen. Write down where Back goes, how each act ends, and anything `places/31.md` does not name. A new find inside parts a to c is fixed here; any other goes in the pull request's description. Walk it again at the end.

### Part a: the head, back, titles, headings and row marks

2. **`back(parent)`** (new) in `packages/ui/router.tsx`.
   - The router keeps a number, `depth`, in `history.state`. `go` pushes `depth + 1`. `go` from an open sheet's entry replaces it with `depth + 1`. `redirect` keeps the number. `sheetHistory.ts` copies the page's state into the sheet's entry. No number reads as 0.
   - `back(parent)` waits for any sheet to leave (`afterSheets`). With `depth` above 0 it calls `history.back()`. At 0 it puts `parent` in place of the page, with no new entry.
   - The number is in the history, so it survives a reload. After a release loads the app afresh it is 0, and the arrow goes to the parent.
   - Row 36 uses this rule. If it has merged first, use the one it wrote and add nothing.
3. **The arrow.** `Shell`'s `back` head keeps its link, with the fixed parent as `href`, so a click that asks for a new tab still works. A plain click calls `back(header.to)`. Delete `label` from the header's type: the arrow is read as "Back" everywhere (`content/profile.ts:45`). Delete "Back to payments" (`content/payments.ts:13`), "Back to refer" (`content/refer.ts:164`) and "Back to visits" (`content/visits.ts:53`) once nothing reads them; a button that shows its words keeps them.
4. **A report just sent.** `issues/RaiseScreen.tsx:62` opens the new issue in place of the form (`redirect`), so Back does not return to an empty form.
5. **Heads.** `Shell` draws row 18's parts.
   - `ScreenHead`: `size="tab"` (28/34) on the four tabs, `size="page"` (20/26, with the arrow, 48 × 48 px) on a page under a tab. Home keeps its mark where a title stands. A long title wraps. Given an address, its `back` draws a link to it whose plain click calls `back(address)`.
   - `end` holds today's two: the bell, an `IconButton` with `to` and `count`, then the initials, `Initials` 44 px in a link 48 px to touch. The bell's count is navy, as the tabs' are.
   - `TabBar` as row 18 left it, with today's four tabs. Counts are navy: they count, they do not warn.
   - `Page` with `width="app"`, ground `--ui-ground`, side room 16 px. Take the white override out of `styles/look.css` (row 7 left it for this row). At a desk the tabs become today's rail: 224 px, white.
6. **Titles hold still.** While a page loads it shows its one word: "Visit", "Payment", "Issue". Once read, the record's own name takes that line at the same height. It never shows the parent's title. The browser's title matches the page: `titles.invited` becomes "Who has been fitted", `titles.privacy` becomes "Privacy and messages".
7. **Three headings,** and no other: the page's (step 5), a card's (row 8's `card`), and a group's over a list (`SectionHead size="group"`). Take out every hand-set heading listed under "Headings" in the places. `RemakeCard`'s and `IssueScreen`'s own first-level headings become second-level. Sheet titles are row 12's. Sign in's title is 28/34.
8. **Row marks.** Row 16's `ListRow` draws a chevron for a page here and an arrow-out for a link that leaves (`home/HomeRows.tsx:79`, `:87`, `profile/ProfileScreen.tsx:98`): take out any `chevron` passed by hand. A document icon and no chevron: `home/InvoiceLine.tsx:21`, `profile/DataCard.tsx:152`. Every row of `alerts/AlertsScreen.tsx:57` gains a chevron. No row moves.

### Part b: one end to every save, one way to close

9. **One message.** Row 15's `Messages` stands once in `App.tsx`, above the tab bar or the page's foot. Each place below calls `say` as its sheet closes. No new words: they are today's, or row 15's `SAID`.

   | Place                                                   | What happens now                             | Words                                                       |
   | ------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------- |
   | `booking/NoteSheet.tsx:97`                              | sheet closes, message                        | "Saved". Undo puts the old note back. A first note has none |
   | `booking/DisputeSheet.tsx:80`                           | sheet closes, message                        | today's `sent` or `already` line                            |
   | `profile/DataCard.tsx:112`                              | message                                      | today's `sent` line                                         |
   | `questions/QuestionsScreen.tsx:34`                      | Home opens, message; delete `Sent`           | today's `copy.sent` title                                   |
   | `refer/ReferScreen.tsx:151`, `refer/ShareSteps.tsx:247` | the button's words stay "Copy link", message | "Link copied"                                               |
   | `profile/UsageLine.tsx:48`                              | message, with Undo                           | "Saved"                                                     |
   | `profile/ConsentList.tsx:98`                            | message, no Undo                             | "Saved"                                                     |
   | `profile/SessionsCard.tsx:32`                           | message, no Undo                             | "Removed"                                                   |
   | `issues/IssueActions.tsx:127`                           | the update shows in the log, message         | "Added"                                                     |
   | `issues/RaiseScreen.tsx:62`                             | the issue's page opens, and is the answer    | none                                                        |
   | `home/ProposedMove.tsx:30`                              | the card shows the new time, message         | "Saved"                                                     |

   These stay in place, because the panel or the row itself shows the result: `home/FitApprovalPanel.tsx:87`, `home/SignOffPanel.tsx:24`, `visits/RateVisit.tsx:49`, `profile/DeletionCard.tsx:51`. The booked and moved screen (`booking/steps/OutcomeSteps.tsx:99`) stays, gold Done and all. Rows 33 to 35 do `ChangeSheet`, the address, the number change and the photo card.

10. **Closing.** Row 12 gives each sheet its one cross. Here, take out what is left: Close at the foot of `photos/PhotoSheet.tsx:108`, with its hand-drawn title now the sheet's `title`, and the arrow in `refer/ShareSteps.tsx:66` that closes, which becomes the cross at the top right. An arrow in a sheet only goes back a step.

### Part c: buttons, errors, WhatsApp, sign in

11. **Buttons.** Row 11's: the main one `variant="primary" size="action"` (52 px), any other `variant="secondary"` (48 px). No page sets a size, padding or colour of its own. Places and words stay. Row 11 has boxed the bare words; here they take that same second button, in the same place: `login/CodeScreen.tsx:83`, `:97`, `:108`, `:119`, `profile/NumberChangeCard.tsx:62`, `profile/SessionsCard.tsx:47`, `:86`. Rows 32 to 35 do the ones on their screens.
12. **Not ready.** Every button named under "A button that cannot be pressed yet" stays live, through row 15's `useMissing`. A press sends nothing, marks each missing part with its line in `missing` as row 3 left it, and goes to the first. The three lines that wait go now: `missing.signOffChecks` (`content/common.ts:260`: the empty ticks are marked, with no words), and the line for both parts missing in `missing.raise` (`:263`) and `missing.questions` (`:267`: each part shows its own short line instead). Greyed only while offline, while a code's clock runs, or while something is being sent. Offline the button keeps its name. Delete `frame/ActionWithMissing.tsx` and every use of `packages/ui/Missing.tsx` in the app. Leave the file itself: the technician app and the console may still use it.
13. **Errors.** A form or sheet that failed says so in row 15's `Refusal`, directly above its buttons. A box, a switch or a row says it in `InlineMessage`, beside itself. Delete the hand-drawn ones listed in the places. The three that are not red follow the same rule. A sheet that failed (`NoteSheet.tsx:107`, `DisputeSheet.tsx:90`) keeps the form and what was typed, with the line above its button. `NoteSheet` keeps "Send it on WhatsApp" as its second button.
14. **WhatsApp.** One look: the button or row with WhatsApp's own mark (`BRAND_MARKS.whatsapp`) before the words. Every link to it opens outside the app, as `home/HomeRows.tsx:87` does today. `RequestSheet.tsx:61` keeps its script, as the words are written on the press. `home/VisitCard.tsx:78-90` and `:136` show the mark when they lead to WhatsApp. Words stay.
15. **Sign in.** `login/MobileScreen.tsx`, `CodeScreen.tsx`, `HelpScreen.tsx`, `MessageUs.tsx`, `LogOut.tsx` on the shared boxes: title 28/34, line `secondary`, boxes 52 px, the code's six boxes 56 px (row 13), button 52 px. The drawing's 56 px box gives way to row 13's. Same steps, same order.
16. **Whole-page failures.** `frame/PageFailed.tsx`, `NotFound.tsx`, `LoadFailed.tsx` and `ErrorBoundary.tsx` draw row 15's `Failed` and `Broken`, with today's words and buttons.

## Not in scope

- Moving, adding or removing any card, row, tab or button that is not named above.
- Changing any approved word. Row 3 does those.
- The price table, the time rows, the edit sheets, Rewards' steps: rows 32 to 35.
- Notifications: only its chevrons and headings change.

## Done when

- Step 1's walk is done before and after, and both are in the pull request.
- `grep -rn "ActionWithMissing\|ui/Missing" apps/app` finds nothing.
- Each page has one first-level heading, and its title does not move as it loads.
- At 390 and 1440 px, before and after pictures of Sign in, Home, Visits, a visit, Profile and an open sheet differ only in the parts.

**Checks by name**

- Update: `test/dom/ui-router.test.ts`, `ui-router-redirect.test.ts`, `app-booking-steps-back.test.ts`, `app-pay-step.test.ts`, `app-when-step.test.ts`, `app-service-step.test.ts`, `app-tier-step.test.ts`, `app-concerns.test.ts` (they expect greyed buttons); `test/node/front-ends/app-route.test.ts`, `ui-sheet-history.test.ts`; `test/node/apps/app/app-content.test.ts`, `app-a11y.test.ts`.
- Update: `e2e/app/shell.e2e.ts`, `login.e2e.ts`, `layout.e2e.ts`, `large-text.e2e.ts`, `issues.e2e.ts`, `profile.e2e.ts`, `refer.e2e.ts`, `no-show-dispute.e2e.ts`, `hair-questions.e2e.ts`.
- New in `ui-router.test.ts`: back steps back after a move in the app; goes to the parent with none; gives the same answer after a reload and with a sheet opened and closed in between.
- `back.e2e.ts` in `e2e/app/` (new): from each of the 11 places, the arrow and the phone's Back land on the page the person came from.
- `app-message.test.ts` in `test/dom/` (new): a message said as a sheet closes is still there on the next page.
- The count of look declarations in the app's own stylesheets (row 7's guard) falls by all of `frame` and `login`, about 110 today.
- Run `npm run gen` after changing words.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A place in step 9 that needs words neither today's nor in `SAID`: leave it silent, and ask with its picture.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- Before the pull request opens: set `Status: question` with today's and the new pictures side by side, and wait for the owner's yes.
