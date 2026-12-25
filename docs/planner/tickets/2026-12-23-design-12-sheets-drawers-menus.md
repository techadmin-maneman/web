# One sheet, one drawer, one menu

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 12
- **Area:** packages, with the callers in the client app, the technician app and the console
- **Size:** L. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 10 (the library's page), and through it 7 (colours, corners, sizes, speed) and 8 (text styles)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Everything that opens over a page comes in and leaves the same way, has one head with one cross, and closes the ways a person tries. On a phone it follows the finger and drags shut. A menu fits the window and works from the keyboard.

## Now

- **Leaving is cut off.** `useModal.ts:14-27` closes the dialog as React removes it, so the leave written in `sheet.module.css:80-100` and `drawer.module.css:37-57` is never seen when the caller unmounts.
- **Two heads.** `SheetClose` (`Sheet.tsx:80-104`) is a bare word above the panel, used 19 times in 17 files. `PickerSheet.tsx:36-49` has a title and a cross inside it. Titles are drawn 13 times by hand (see step 4).
- **No drag, no handle.** Thirteen technician sheets and `ConfirmSheet.tsx:62` pass `rises={false}`.
- **The drawer** (`Drawer.tsx:63-125`) takes the cross and Escape only. On a phone it fills the window (`drawer.module.css:161-176`).
- **Three ways to one drawer.** `Drawer` (22 uses), `FormDrawer` (73 uses in 65 files; the same panel put in the page's body, with `busy`) and `DrawerButton.tsx:55-65`, which repeats that wrapping by hand.
- **The menu** (`Popover.tsx:37-61`) moves sideways only. It has no greatest height (`popover.module.css:107-123`), no arrow keys and no motion.
- **The search menu** (`SearchMenu.tsx`) does not bring the marked result into view, and says nothing was found while it is still asking.

Nothing here is fixed since the audit. No list of places ships with this row; the callers are named below.

**Drawings**

- `P-b2`: all sizes above; the menu, the long list, the search and the three moments of the move.
- `C-decide`, `C-price`: the drawer on a real page (12 px in, 20 px corners). `C-pdecide`: the same drawer on a phone.
- `D-cancel`, `E-cant`: a sheet in each app.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/useModal.ts`, `Sheet.tsx`, `sheetHistory.ts`, `hold-open.ts`, `Dialog.tsx`, `Drawer.tsx`, `drawer.module.css`, `FormDrawer.tsx`, `DrawerButton.tsx`, `useBeside.ts`, `Popover.tsx:37-215`, `SearchMenu.tsx:38-223`; then `apps/tech/src/steps/CannotFit.tsx:20-70`, `apps/app/src/booking/ChangeSheet.tsx:225-313`, `apps/ops/src/dispatch/MovePicker.tsx:135-217`.

## Change

### Part a: leaving, and the sheet

1. **Speeds** (`motion.module.css`, `motion.ts`). Row 7 names them: `--duration-travel` (240 ms), a panel in and out; `--duration-quick` (160 ms), a fade or a message; a press has none. `--ease-house` for all. With reduced motion a panel and its backdrop use row 7's `mm-fade` and nothing slides. Write this in the file's head comment in place of the old spec. `ARRIVE` stays. Look values are row 7's and 8's names. Corners 10, 14, 20, 8 inside a track or menu, 6 on a tick and fully round are `--radius-control`, `--radius-card`, `--radius-sheet`, `--radius-inner`, `--radius-tick` and `--radius-pill`. Type no colour or corner that has a name.
2. **`useModal`** keeps its signature, and plays the leave.
   - Add `overlay-leave.ts` (new), `leave(shown)`. Call it once, at the first of: the dialog's `close` event, or the clean-up of `useModal`.
   - It copies the panel (`cloneNode(true)`) into a `<div popover="manual" inert aria-hidden="true" data-leaving>` with the same classes, removes every `id` and `name` in it, copies scroll positions, shows it with `showPopover()`, plays the leave, and removes it at `animationend` or after 300 ms.
   - The real dialog closes at once, so the browser gives focus back and the page can be used straight away.
   - Where `showPopover` is missing (jsdom, an old browser), the panel goes at once.
   - The open look is written for `:is([open], [data-leaving])`. Take out the `overlay` and `display` transitions.
   - Keep `topmost()`, and add `onTopmost(listener)`, told when a dialog opens or closes. Row 15's message uses it.
3. **`Sheet`** draws its own frame. Props: `ref`, `title`, `closeLabel`, `onBack`, `backLabel`, `foot`, `busy`, `held`, `outsideTapCloses`, `onClose`, `onCancel`, `className`, `children`; `labelledBy` stays for a sheet that draws its own head. `title` and `labelledBy` are one or the other in the type. Delete `rises`.
   - Panel: `--ui-raised`, the top corners 20, as wide as the column, no taller than the screen less 24 px, its body scrolling inside. Backdrop `--scrim`.
   - Handle: 36 × 5 px, fully round, `--ui-line`, 8 px from the top, centred, `aria-hidden`.
   - Head: 56 px high, 20 px left, 8 px right. Title in the `section` style (20/26), an `h2`, wrapping when long. Cross 44 px drawn, 48 px to touch, a 22 px icon, an `IconButton`. Back, when `onBack` is given, is a 44 px chevron at the left and the head's left room is then 8 px.
   - Body: 20 px each side, 8 px beneath. Foot: a hairline above, 12 px top, 16 px sides, 20 px beneath plus the phone's safe area. With no foot, the safe area is the body's.
   - Drag: from the handle and the head only (`touch-action: none` there). The panel follows the finger down; the backdrop fades with it. Let go past a third of its height, or faster than 0.5 px a millisecond, and it closes from where it is. Otherwise it springs back in 160 ms. A sheet that is `held`, or has `outsideTapCloses={false}`, does not follow.
   - Escape, a phone's Back, a tap outside and a downward flick all end the same way. Back with `onBack` goes a step back; the cross always closes. `sheetHistory.ts` and `held` work as today.
4. **Move the callers.** `SheetClose` goes. Its words become `closeLabel`, unchanged, read out and not shown. The hand-drawn `h2` becomes `title`; the element that takes focus as a step changes stays the title. Delete each title rule.

   | File                                                                                                        | Title rule to delete                                    |
   | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
   | `apps/app/src/booking/ChangeSheet.tsx`, `DisputeSheet.tsx`, `NoteSheet.tsx`, `RequestSheet.tsx`             | `booking.module.css` `.changeTitle`, `.outcome`         |
   | `apps/app/src/refer/ShareSteps.tsx:112-150` (consent)                                                       | `refer.module.css` `.sheetTitle`                        |
   | `apps/tech/src/frame/Safety.tsx:97`                                                                         | `safety.module.css:9`                                   |
   | `apps/tech/src/job/Reschedule.tsx:57`, `TellClient.tsx:71`                                                  | `reschedule.module.css:26`, `tell-client.module.css:32` |
   | `apps/tech/src/lang/Language.tsx:21`                                                                        | `language.module.css:8`                                 |
   | `apps/tech/src/me/MeScreen.tsx:64`                                                                          | `me.module.css` `.contactTitle`                         |
   | `apps/tech/src/steps/CannotFit.tsx:29`, `CameOffEarly.tsx:30`                                               | `cannot-fit.module.css:17`                              |
   | `apps/tech/src/steps/CannotService.tsx:62`, `Advance.tsx:55`, `AddOns.tsx:118,153`, `ServiceInstead.tsx:65` | `cannot-service.module.css:17`                          |
   | `apps/tech/src/steps/SignOff.tsx:44`                                                                        | `sign-off.module.css` `.title`                          |

   A sheet whose body changes by step passes the step's own title. `ChangeSheet`'s loading step passes `states.loading`.
   Where the old heading stood inside `role="alert"` or `role="status"`, the role stays on what is left and the title takes focus.
   These keep `labelledBy`, `SheetPanel` and their own heads: `BookingSheet.tsx:393` and the choice and share steps in `ShareSteps.tsx` (whole screens: no handle, no drag; the share step's `SheetClose` at `:181` becomes an `IconButton` cross in the same corner, same name), and `PhotoSheet.tsx:71` (handle and drag, its title and Close as today).
   `ConfirmSheet.tsx:62` keeps its own inside; row 15 replaces it.

5. **`PickerSheet`** folds into `Sheet`. `TimeGrid.tsx`, `DateRangePanel.tsx` and `apps/ops/src/marketing/Brought.tsx` draw `<Sheet title closeLabel>`. Its rule that Escape closes the sheet and nothing it stands in (`PickerSheet.tsx:14-26`) moves into `Sheet`, for every sheet. Delete the file, its styles and its export.

### Part b: the drawer

6. **`Drawer`** takes `FormDrawer`'s job. Props: `title`, `titleId?`, `sub?`, `aside?`, `wide?`, `busy?`, `tall?`, `onClose`, `onSubmit?`, `onBack?`, `foot?`, `children`. It draws in `document.body`, sets `InDrawer`, and reads its cross as `CLOSE`. `close={null}` becomes `busy`; `onDismiss` becomes `onClose`.
   - At a desk: 12 px in from the top, right and foot of the window, corners 20 on all four, `--drawer-width` (484 px) or `--drawer-wide-width` (960 px), no edge line, the same backdrop. It slides in from the right and out to the right.
   - Head: 60 px at least, 20 px left (8 px with Back), 8 px right; title in the `section` style (18/24), `sub` beneath in `secondary` (13/18), `aside` before the cross. No dark rule under it; a hairline shows once the body has scrolled.
   - Body 20 px each side and it alone scrolls. Foot: 14 px by 20 px, a hairline above, its buttons at the right, 8 px apart.
   - A click outside closes it, unless something was typed or chosen in it since it opened, or it is held. Then nothing happens. The press must start and end outside. Escape and the cross close it as today.
   - At 600 px and under it is the sheet of step 3, with the same head, handle and drag. `tall` fixes it at its greatest height; `apps/ops/src/frame/Search.tsx:183` uses it, so the box stays put as results come.
   - `onBack` draws Back at the head's left. A change of step slides the body 24 px and fades it, and the title takes focus. The panel does not close and open again.
   - Provide `DrawerFoot` (new context): the foot's element, and a way to stand something in its place while a question is asked. Row 15 uses it.
7. **Move the callers.** Rename the 73 `FormDrawer` uses to `Drawer`; their props carry over. Change the 22 direct uses' `close` and `onDismiss`. `DrawerButton` draws `Drawer` and loses its own portal. `FormDrawer.tsx` stays as a one-line alias, because `apps/ops/src/flows/StepDrawer.tsx:236` uses it and that folder is not touched.
8. **The dispatch move box** (`apps/ops/src/dispatch/MovePicker.tsx:153-216`) uses `Drawer`: its title, its when-line as `sub`, its two buttons as `foot`. Delete `.picker`, `.pickerTitle` and `.pickerWhen`, and the `drawerFrame` export.
9. **`Dialog`** is left as the base under `Sheet`, `Drawer` and two whole-screen uses: `apps/tech/src/frame/Interrupted.tsx` and `apps/tech/src/camera/OnePhoto.tsx`. Those fade in and out for 160 ms. `EditableRow.tsx` uses it until row 17. Dialog and Sheet share one hook for Escape, Back, outside presses and `held`.

### Part c: the menu and the search

10. **`Popover`.** Place it with `useBeside.ts`, in the top layer: beneath its button, above when only that has the room, 8 px from the window's edge, no taller than the room there, scrolling inside. Delete `keepOnPage` and `side`'s own placing.
    - Look: `--ui-raised`, corner 14, 6 px inside, `--shadow-float`, at least 232 px wide. The button is filled `--ui-pressed` while open.
    - Rows: 40 px, corner 8, 10 px each side, 14 px words, an 18 px icon where the item has one, hover and focus on `--ui-tint`, pressed at once on `--ui-pressed`. Danger rows in `--status-error`.
    - It grows from its button's corner (scale .96 and a fade, 160 ms) and leaves the same way.
    - Keys: Down or Enter opens on the first item, or the chosen one. Up, Down, Home and End move. Letters go to the next item that starts with them. Escape closes and gives focus back. Tab closes and goes on. A menu that holds a form or controls (Account's theme, `BulkActions.tsx:108`) keeps Tab inside, with no arrow keys.
    - At 600 px and under it is a `Sheet`, titled by `title` (new, optional), else its `label`, with rows of 52 px; the city menu passes `shell.city.name`. `bare` uses (`DateRange.tsx`) keep their own.
    - No other prop changes.
11. **`PickList`** (new): the panel for a long list. Props: `label`, `items` (`key`, `label`, `detail?`, `person?`, `chosen?`), `onChoose`, `onClose`. Rows 44 px (52 on a phone); a person has 28 px initials; `detail` at 12 px, muted, at the right. Over ten items it has a 40 px search box at the top that takes focus; the letters that match are semibold. The box is read `tables.search`; with no match the panel says `tables.none`. A combobox over a listbox: Up, Down, Enter, Escape. `BulkActions.tsx:165` (give the chosen tasks to someone) and `apps/ops/src/frame/City.tsx:25` use it. Row 13's list box uses it too.
12. **`SearchMenu`.** The marked result scrolls into view (`block: "nearest"`). With words typed, the first result is marked from the start, so what Enter opens is always marked. New prop `state` (`settled`, `finding`, `failed`), passed from `useClientsFound` by `Search.tsx` and `Narrow.tsx`: while finding, the shared spinner stands in place of the magnifier and `none` is not said; when it failed, the panel says `states.failed`. A string label has its match semibold. Rows 48 px, corner 10. It gets the popover's look.
    The header's search and its box stay where they are.
13. **README and page.** Update the rows for `Sheet`, `Dialog`, `Drawer`, `FormDrawer`, `DrawerButton`, `Popover`, `SearchMenu` and `motion`, take out `PickerSheet`, add `PickList`, with "use this, not that" for each. Put every state on the library's page (`shown/` in `packages/ui/`, (new) in row 10): open, a step in, held, long title, long body, with a foot, at 390 and 1440 px.

Exports after this ticket: `Sheet`, `SheetPanel`, `Drawer`, `DrawerFoot` and `InDrawer` (from `Drawer`), `FormDrawer` (an alias of `Drawer`, which also passes `InDrawer` on), `DrawerButton`, `Dialog`, `Popover` with `PopoverItem`, `PopoverChoice`, `PopoverLink`, `PopoverGroup`, `PopoverHeading` and `PopoverNote`, `PickList`, `SearchMenu`, `ARRIVE`. Gone: `SheetClose`, `PickerSheet`, `drawerFrame`.

## Not in scope

- Moving a value's edit into a step of the drawer, or taking away a drawer that opens over a drawer: row 17.
- The question's own look (`ConfirmSheet`, `DeleteAction`, `CheckPanel`): row 15. What asks: row 20.
- Which buttons say words: row 11. The foot bar itself: row 18. Here a foot only keeps Cancel or No on the left of the act.
- `PhotoCapture.tsx`: it gets the leave through `useModal`, nothing else. Row 19.
- Turning the console's header search into a window in the centre, or changing any word in a sheet.
- `apps/ops/src/flows/`.

## Done when

- Every sheet, drawer and menu slides or grows in and leaves the same way, seen on the library's page at 390 and 1440 px, and fades with reduced motion on.
- At 390 px every sheet and drawer has a handle and one cross, drags shut, and closes on Back without leaving the page.
- A 40-name list opened at the foot of a 700 px window stays inside it.
- `grep -rn "SheetClose\|PickerSheet\|rises=\|drawerFrame" apps packages` finds nothing.
- Each screen that opens one holds the same words, boxes and buttons as before, shown by before and after pictures.

**Checks by name**

- Run and update: `test/dom/ui-dialogs.test.ts` (its "rises unless asked not to" case goes), `ui-held-drawer.test.ts`, `ui-held-sheet.test.ts`, `ui-phone-and-pickers.test.ts` (menu, drawer's foot, search), `ui-console-frame.test.ts` ("a button's panel"), `ui-date-and-time-pickers.test.ts`, `ui-chosen-actions.test.ts`, `test/node/front-ends/ui-sheet-history.test.ts`, `ui-readme.test.ts`, `ui-package.test.ts`, `css-module-classes.test.ts`.
- Browser: `e2e/app/large-text-sheets.e2e.ts`, `changes.e2e.ts`, `refer.e2e.ts`, `e2e/tech/reschedule.e2e.ts`, `steps-own-patch.e2e.ts`, `store-silent.e2e.ts`, `interrupted.e2e.ts`, `e2e/ops/dispatch-moves.e2e.ts`, `tasks-bulk.e2e.ts`, `phones.e2e.ts`. They find Close by its name, which stays.
- `ui-overlay-leave.test.ts` in `test/dom/` (new): a panel removed by its caller leaves a copy that is inert, unnamed and gone within 300 ms, and focus is back on the opener at once.
- `ui-sheet-drag.test.ts` in `test/dom/` (new): a drag past a third closes; a short one springs back; a held sheet and a question do not move.
- New in `ui-held-drawer.test.ts`: a click outside closes a drawer nothing was typed in, and leaves one that was.
- New in `ui-phone-and-pickers.test.ts`: arrow keys, letters and Tab in a menu; a long list narrows as typed; a search says nothing was found only once it is answered.
- `npm run check:dead`: no export left unused.

## Questions asked

1. Where does a second step open? **Answer:** "A step in the same drawer"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- If a sheet's words need a place the new head does not have, that is such a thing: send its picture.
