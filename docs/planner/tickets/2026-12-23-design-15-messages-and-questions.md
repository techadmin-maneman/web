# One message, one question, one error, one empty and one loading

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 15
- **Area:** packages; then the console's screens; the parts only for the site and both apps
- **Size:** L. One pull request, in four groups of commits (a, b, c, d), in that order
- **Needs first:** 5 (console words), 11 (buttons and links), 12 (sheets, drawers, menus)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

After every save a person reads one message at the foot of the window, with Undo where the change can be put back. Whatever fails says so, above the button or in that message. One question asks before money, stock, a message to someone or a permanent act. A page waiting for its data keeps its shape.

## Now

- **The message** (`Toast.tsx`) has two looks and two lengths of time, no Undo, no way out, and lives and dies with the screen that draws it. It lands in the first open dialog, not the top one (`Toast.tsx:24`). 84 uses in the console, one in each app.
- **Seven ways to say it worked** in the console, and 13 saves that say nothing.
- **Three questions:** `ConfirmSheet` (technician app, 6 uses, two layouts), `DeleteAction` (34, opens inside the page) and `CheckPanel` (9, a card in the page in the serif).
- **Errors:** `Refusal`, `FormRefusal` and `Refused` are one red line with no icon, mostly beneath the buttons. `InlineMessage` tells error from saved by colour alone. `Notice` (console) and `ProblemCard` (technician) do one job.
- **Waiting:** `Loading` is always one bar and one block (`States.tsx:16-34`). Many console screens return it in place of the whole page. `EmptyState` draws a tick for a list never started.
- **Not ready:** 23 console buttons are greyed over a `Missing` line, ten more with no word.
- **Moved since the audit:** closing a task is now `apps/ops/src/tasks/CloseTask.tsx:122`; `TaskActions.tsx`'s refusals are at 184 and 224.

All 70 places: `places/15.md`. The client app's are done in rows 31 to 35 and the site's in 40 and 41, with the parts made here.

**Drawings**

- `P-b5`: every part. `S-acts`: where each act ends.
- `C-decide`, `C-pdecide`: the question inside a drawer. `D-pays`, `E-closed`: `Outcome`. `E-offline`: `Banner`.

The drawings win on look; the code wins on words and on what a screen holds. `P-b5` shows a mark and a reference on the failure screen, and new wording: leave those out. `Outcome`'s ring is drawn gold there; step 13 says what it is.

**Start from**

`packages/ui/Toast.tsx`, `ConfirmSheet.tsx`, `DeleteAction.tsx`, `CheckPanel.tsx`, `Refusal.tsx`, `Notice.tsx`, `ProblemCard.tsx`, `InlineMessage.tsx`, `States.tsx`, `EmptyState.tsx`, `UpdateReady.tsx`, `hold-open.ts`, `useAskFocus.ts`, `words.ts:125-200`, `README.md` from "## Patterns"; then `apps/ops/src/lib/said.ts`, `apps/ops/src/tasks/BulkActions.tsx:60-90`, `places/15.md`.

## Change

Look values are row 7's and 8's names. Corners 10, 14, 20, 8 inside a track or menu, 6 on a tick and fully round are `--radius-control`, `--radius-card`, `--radius-sheet`, `--radius-inner`, `--radius-tick` and `--radius-pill`. Type no colour or corner that has a name.

### Part a: the message

1. **`say.ts`** (new) holds one message at a time: `say({ words, tone?, undo?, again?, action?, key? })`. A new one takes the last one's place. **`Messages`** (new) draws it, once in each app's `App.tsx`, so it outlives the drawer or page that said it.
   - Look: `--ink` with `data-ground="ink"`, white words in `secondary`, corner 14, at least 52 px, 16 px left, 6 px right; a 20 px icon (tick, warning when it failed), the words, then one button, 40 px (48 on a phone), `--ui-strong-pressed`, corner 10, semibold.
   - Place: the foot of the window, above the app's bars (`--toast-lift`), over everything: it stands in the top dialog (`onTopmost`, row 12) with `popover="manual"`, and moves when one opens or closes. Phones: 16 px each side. A desk: centred, 360 to 480 px.
   - Time: 6 s; 8 s with a button; 12 s for a failure. It waits while a pointer, a finger or the keyboard is on it, and while the page is hidden. It fades and rises 8 px in 160 ms and leaves the same way; it can be swiped down or sideways.
   - It is a `status`; a failure is an `alert`. Its button is reached with Tab after the page's own controls, and focus is never taken.
   - `undo` runs once, shows the button busy, then closes the message; if it is refused, the message says why. `again` is Try again.
   - Its own words: `SAID` (new), in `words.ts`: `saved` (`EDITING.saved`), `added` "Added", `removed` "Removed", `undo` "Undo", `again` (`states.retry`). Nothing else is added to the copy.
2. **`Toast`** stays, as the way today's 86 callers say it: it calls `say` as it appears and as its key changes, and draws nothing. `fullWidth` and `icon` go. `useSaid` (`apps/ops/src/lib/said.ts`) stays.
3. **`UpdateReady`** says that a new version is ready through `Messages`, in today's `copy.line` and `copy.action`. It stays until pressed, swiped away or loaded, gives way to a save's message and comes back after it. Nothing at the top of the screen moves.
4. **`CopyButton`** (new) is a boxed button that shows a tick and `states.ref.copied` for two seconds, spoken. If the page may not copy, the whole reference is shown and selected instead. `ErrorRef` uses it.

### Part b: the question

5. **`ConfirmSheet`** is the one question, kept by name. Props: `yes` (the act and its object, "Refund Rs. X"), `title?`, `body?`, `change?` (pairs of now and new), `children?`, `no?` (`DISMISS.cancel`), `typed?`, `tone?` (`plain`, or `danger` for what is permanent), `onYes`, `onNo`. With no `title`, the title is `yes` with a question mark: "Refund Rs. X?". A question that has a title today keeps it. `onPaper`, `safeLast` and `quietYes` go.
   - Title in the `section` style; body in `body`, muted, 6 px under; a change on one line, the value now muted, an arrow, the new value semibold.
   - Two buttons of equal width, 8 px apart, No at the left and the act at the right: 52 px in the client app, 56 in the technician's. If either would wrap past two lines they stack, No first. `danger` makes the act row 11's `destructive`; else it is `primary`.
   - It opens on No. Escape, Back and the cross are No. A tap outside does nothing.
   - `onYes` may give a promise. While it runs the act is busy, No and the cross wait, and nothing closes. It gives back `null` when done, or the words of the refusal, which show above the buttons, and the question stays.
   - Where: a sheet in the apps. In the console, `QuestionPlace` (new context, set once in `apps/ops/src/App.tsx`) puts it in the right drawer. Inside an open drawer the question stands at the end of its body, on `--ui-tint`, corner 10, 14 by 16 px, its title in the `card` style, its line in `secondary`, scrolled into view, and its two buttons take the foot's place (`DrawerFoot`, row 12). With no drawer open, it opens one, titled by the question. Nothing opens in the centre or in the page.
   - Move the seven callers, with today's titles and words: `MeScreen.tsx:47`, `WaitingScreen.tsx`, `DoorScreen.tsx`, `ServiceInstead.tsx`, `Advance.tsx`, `AddOns.tsx`, the console's kit page (gone since #1187). `Advance` and `ServiceInstead` are `plain`: sending a link is no danger.
6. **`DeleteAction`** and **`CheckPanel`** keep their props and draw `ConfirmSheet`. `DeleteAction` keeps its button where it is; its refusal shows in the question. `CheckPanel`'s `lines`, `warnings` and `children` are the body, and its "Send" becomes a worded button. Delete both stylesheets. Row 20 decides which of the 34 stop asking; row 42 removes the two names.

### Part c: errors, notices, states

7. **`Notice`** for all four surfaces: `tone` (`bad` on `--status-error-wash`, `warning` on `--status-warning-wash`, `info` on `--status-note-wash`), `title?`, `children?`, `action?` (one boxed button, white, 40 px, 48 on a phone, 10 px under), `onOpen?` (the whole notice is a button, with a chevron), `live?`, `level?`. Corner 14, 14 by 16 px, an 18 px icon at the first line, 12 px, title in `secondary` with `strong` on `--ui-text`, line in `secondary`. Its 16 console callers pass what they pass now.
   **`ProblemCard`** (17, technician) keeps its props and draws `Notice` in the `bad` tone; its red edge goes.
8. **`InlineMessage`** is only for a line beside its own field or row: an 18 px icon (warning, tick, none for a note) 6 px before the words; error `--status-error`, saved `--status-saved`, note `--status-note`; it opens over 160 ms.
9. **`Refusal`** draws `Notice` in the `bad` tone, `live`. `FormRefusal` folds into **`Refused`** (24 uses move); both keep the step to the box named, the page read again where `changed` says so, and the drawer's scroll.
10. **`States`.** `Loading` and `PanelLoading` take `shape`: `rows` (the panel's default, with `count` 3 and `people`), `figures`, `text`, `card`, `page`. Blocks `--ui-shade`: a row 64 px, a 36 px round where `people`, bars 12 px and 10 px at 52% and 34%, one of 64 px at the right; a figure's tile `--ui-tint`, corner 14, bars 10 px and 20 px. Nothing shows for the first 200 ms, then it fades in, and the content fades in over it, 160 ms. The word said to a screen reader stays.
    `Failed` and `PanelFailed`: on `--ui-tint`, corner 14, 18 px inside, a warning icon, the message semibold, the reference under it, Try again boxed at the right (under the words on a phone).
11. **`EmptyState`** has one look in two sizes: on `--ui-tint`, corner 14, 28 by 16 px, a 28 px icon with no ring, the line in `body` with `strong`, `detail` in `secondary`, the action 14 px under. `look` and its words stay as callers pass them. The tick shows only with `done` (new), passed by `DecisionQueue.tsx` and queues that are cleared; others show their own `icon`, or none when they name none. `NoValue` and `Note` are not changed.
12. **`ErrorBoundary`** brings one failure screen, `Broken` (new): title in `section`, one or two buttons side by side, the main one at the right, centred on `--ui-tint`, corner 14, 36 by 20 px. Each surface passes the words and the ways out it has today: `apps/tech/src/frame/ErrorBoundary.tsx`, `apps/app/src/frame/ErrorBoundary.tsx`, `apps/ops/src/frame/ErrorBoundary.tsx`, `site/src/islands/IslandBoundary.tsx`.
13. **`Banner`** (new), one line across the window: at least 40 px, corner 10, 14 px medium, an icon and the words centred, one optional button or link at the end; `tone` `navy` (`--ink`, white words), `amber` (`--status-warning-wash`, words `--status-warning`), `red` (`--status-error`, white words); `role` and a class for its place. **`Outcome`** (new): props `state` (`done` or `closed`), `title`, `line?`, `facts?`, `children` (what is next), `ground` (`card` or `ink`). A 56 px disc: `done` is `--ui-strong` with a tick in `--ui-on-strong` (on `ink`, a white disc with a navy tick); `closed` is empty, `--ui-shade`. Never gold: gold is no state. Title in `section`. Rows 21, 31, 33, 36, 38 to 41 put them on the screens; here they stand on the library's page.
14. **`NoticeLine`** is renamed `ConsentLine` in its seven callers (four in the client app, three on the site), words and link untouched. It still opens in a new tab, and says so to a screen reader as row 11's `TextLink newTab` does.

### Part d: the console says it one way

15. **Saves.** Each place under "Seven ways to say it worked" ends in `Messages`: `clients/CancelVisit.tsx:227`, `clients/CloseVisit.tsx:312` and `dispatch/LetIn.tsx:89` close their drawer and say today's words; `tasks/BulkActions.tsx:265`, `dispatch/NoticeLine.tsx` (its call still to make stays as a `Notice`), `payments/NoShowsScreen.tsx:396`, `Disputes.tsx:209`, `referrals/ReferralsScreen.tsx:217` and `clients/HeldBooking.tsx:117` too. Those that change a list in silence say `SAID.added`, `saved` or `removed`. Codes just made (`DiscountCodeForm.tsx:285`) and a client just added (`CallLead.tsx:203`) stay where they are: they are to be copied or opened. A drawer opened to do one thing closes when it is done; a record's drawer stays on the record.
    Undo is passed only where today's API already puts the thing back. Row 20 adds the rest.
16. **Refusals.** In a form, move `Refused` or `Refusal` from beneath the buttons to just above them. After one press on a row, use `say` with the row's name, `tone` failed and `again`: the lines beside buttons in `leads/LeadRows.tsx:255` and `tasks/` (`TaskActions`, `StaffTaskDone`, `Snooze`, `NeedsAHand`, `CallAboutMove`, `PaymentLinkActions`, `SnoozedTasks`), and those at a panel's foot or head in `stock/InTransit.tsx:287`, `clients/Pieces.tsx:192`, `technicians/KitPanels.tsx:333`, `clients/CustomOrders.tsx:433`, `purchasing/Claims.tsx:349`, `supply-plan/DemandEvents.tsx:302`, `spend/SpendScreen.tsx:240`, `technician-pay/PayStatement.tsx:393`, `number-changes/ChangeRows.tsx:111`.
17. **Not ready.** `useMissing` (new): given what a form still needs, by box, with today's words for each, it lets the button stay live; a press sends nothing, marks each box through `RefusedBoxes` (`Field.tsx`), and goes to the first. Use it in the 23 files that draw `Missing` (`grep -rn "<Missing" apps/ops/src`) and the ten greyed with no word, which are listed in the places file. The `Missing` line goes; its words move to the box. Greyed stays only for sending, no signal and a clock. Where a box has no words today, or row 5 cut them, mark it red without any.
    This step also deletes the 18 cut lines that row 5 left waiting, each a key in `apps/ops/src/content/`: `common.ts` `WAITING_FOR.ticks`, `WAITING_FOR.pincode`; `dispatch.ts` `needsReason`; `tasks.ts` `bulk.whyFirst`; `care.ts` `missing.name`, `missing.mobile`; `found-us.ts` `missing.name`, `.mobile`, `.pincode`, `.channel`; `kits.ts` `waits.check`; `purchasing.ts` `receive.tickOne`; `stock.ts` `notTemplate`, `fixFirst`; `areas.ts` `cityFirst`; `campaign-links.ts` `missing.name`, `.pincode`, `.campaign`. Two are read outside `Missing`: `tasks/BulkActions.tsx:150` and `purchasing/ReceiveForm.tsx:119`. The two apps' waiting lines go in rows 31 and 36 to 39.
18. **Waiting.** Where a screen returns `PanelLoading` before it draws anything, draw its panel, title and filters first and put the shape inside. About 21 pages: `grep -rn "return <PanelLoading" apps/ops/src`, leaving out `flows/` and parts of a page. Filters that need the data are drawn and not yet usable. `suppliers/SupplierScreen.tsx:255` and `areas/Launches.tsx:99` use `EmptyState`. `technicians/TechnicianWeek.tsx:52` and `settings/Rules.tsx:191` show a shape instead of nothing.
19. **README.** Rewrite "Patterns" to this ticket; keep its names (Saving, Deleting, Nothing to show, An error, A status, A chosen option), which a test reads. One "use this, not that" line for each part. Every part and state goes on the library's page.

Exports after this ticket: `say` (from `say`), `Messages`, `Toast`, `UpdateReady`, `CopyButton`, `ErrorRef`, `ConfirmSheet`, `QuestionPlace` (from `ConfirmSheet`), `DeleteAction`, `CheckPanel`, `Notice`, `ProblemCard`, `InlineMessage`, `Refusal` and `Refused` (from `Refusal`), `Loading`, `PanelLoading`, `Failed`, `PanelFailed`, `PanelMissing` (from `States`), `EmptyState`, `ErrorBoundary`, `Broken`, `Banner`, `Outcome`, `ConsentLine`, `useMissing`, `Missing` (until the apps leave it), `NoValue`, `Note`, and `SAID` (from `words`). Gone: `FormRefusal`, `NoticeLine`.

## Not in scope

- The list of what asks, and Undo that needs new API: row 20. A value's own edit and its "Saved" beside it: row 17.
- Any screen of the site or the two apps, apart from the seven questions, the failure screens and the renamed consent line.
- Opening a consent notice in a sheet: it would need the site's page inside the app.
- Changing error words. SOS and safety lines keep their words, their roles and their place.
- Closing a drawer with typed words in it, or asking before it.
- `apps/ops/src/flows/`: `Notice`, `EmptyState` and `States` keep the props it passes.

## Done when

- On the library's page each part shows every state, in four looks, at 390 and 1440 px.
- `grep -rn "FormRefusal\|NoticeLine\|fullWidth" packages/ui apps/app apps/tech site/src` finds nothing; in `apps/ops` only `dispatch/NoticeLine.tsx` is left.
- In the console, every save in the places file shows one message at the foot, every refusal has a place on the screen, no question opens in the page, and no page jumps when its data comes.
- `grep -rn "<Missing" apps/ops/src` finds nothing.
- Before and after pictures of each console page touched show the same blocks, order and words.

**Checks by name**

- Run and update: `test/dom/ui-states.test.ts` (the shape), `ui-error-ref.test.ts`, `ui-redesign-parts.test.ts` ("a problem card"), `ui-console-frame.test.ts` ("a tab with nothing yet"), `ops-said.test.ts`, `ops-form-refusal.test.ts`, `ops-error-boundary.test.ts`, `ops-refund-payment.test.ts`, `ops-claim-drawer.test.ts`, `ui-chosen-actions.test.ts`, `web-kit-new-build.test.ts`, `test/node/apps/ops/ops-settings-writes.test.ts`, `ops-error-maps.test.ts`, `ops-content.test.ts`, `test/node/front-ends/refusal.test.ts`, `ui-readme.test.ts`, `ui-package.test.ts`, `test/node/architecture/console-action-icons.test.ts`.
- Browser: `e2e/ops/spend`, `settings-closed-days`, `cities`, `staff`, `clients-visits`, `dispatch-now`, `no-shows`, `referrals`, `tasks-bulk`, `tasks`, `technicians-kit-leave`, `several-together`; `e2e/tech/steps-service-instead`, `outbox`, `door-rare`; `e2e/app/pwa` (`.e2e.ts` each).
- `ui-messages.test.ts` in `test/dom/` (new): one message at a time; it outlives its screen; it stands in the top dialog and moves when that closes; it waits while focused; Undo runs once; a refused Undo says why.
- `ui-question.test.ts` in `test/dom/` (new): it opens on No; Escape is No; the act is busy while it runs; a refusal keeps it open; in a drawer its buttons take the foot's place and give it back.
- `ui-missing.test.ts` in `test/dom/` (new): a press with a box empty sends nothing, marks it and moves there.
- `npm run check:dead`. (`npm run words` covers the site's copy and the message texts, not `packages/ui/words.ts`.)

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- New words, listed in `words/new-words.md`: use them only once that list says approved. Here: "Added", "Removed" and "Undo" (the technician app has an Undo, and its Hindi, today).
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- A line that makes no sense beside its box: mark the box, leave the line out and list it in the pull request.
