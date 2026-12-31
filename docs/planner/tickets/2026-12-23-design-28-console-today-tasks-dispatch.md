# Today, Tasks, Dispatch and Messages on the shared parts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 28
- **Area:** ops. Messages and Care team are in no plan row; they are part c here
- **Size:** L, in three groups of commits (a, b, c)
- **Needs first:** 21 (console: frame); 22 (console: client) for booking from a task
- **May change what a person sees:**
  - change 7, on Today and Dispatch: "Unassigned" becomes "No technician".
  - change 8, on Dispatch: a demo's block says "demo", not "consult".
  - change 17, in a task's drawer: its main button stands at the foot, not under the facts.

## Means

The boards and lists keep their blocks, order and tabs, drawn by the shared parts. A task is done from one place, the foot of its drawer, with one main button in words. A visit with nobody on it is called the same thing on Today, Dispatch and in Tasks' list.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit's lines still stand on main. The leave drawer of Care team is in this row's audit; the rest of part c was read from `care/` on main today.

- **Words.** `content/today.ts:18` and `content/dispatch.ts:154` say "Unassigned" for a visit; `content/tasks.ts:140` already says "No technician". `content/dispatch.ts:29` says "consult", and `:35` "consult and first fit", while the filter and the drawer say "Demo" (`:38`, `:48`).
- **A task's actions stand in two places.** The foot holds taking, giving, closing, snoozing and some steps (`tasks/TaskDetail.tsx:145-170`). The body holds the rest under the facts (`:172-196`): the payment link's bare words (`tasks/PaymentLinkActions.tsx:68`, `:74`), UPI (`tasks/UpiPaymentAction.tsx:116`), a move's call (`tasks/CallAboutMove.tsx:54`), leave (`tasks/LeaveDecision.tsx:42`), a remedy (`tasks/RemedyDecision.tsx:32`), an item request (`kit-templates/RequestDecision.tsx:122`).
- **Drawers over drawers.** Giving (`tasks/AssignTask.tsx:55`), closing (`tasks/CloseTask.tsx:127`) and booking (`tasks/BookFromTask.tsx:94`) open over the task's own.
- **Dispatch** opens a visit, a tray job, the day's routes, letting in, cancelling and closing in the right drawer already. The move box was the one in the centre (`dispatch/MovePicker.tsx:154`); row 12 has moved it. Its notices are a part of its own (`dispatch/NoticeLine.tsx:8`), its day stepper too (`dispatch/BoardControls.tsx:46`).
- **Leave for a Care person** opened under their record (`care/CareTeam.tsx:273`); row 17 has made it a step. Taking it back is one press that says nothing (`:130`).
- **Look set by the screens:** about 290 rules in the four folders. `dispatch/grid.module.css` has 58, `care/thread.module.css` 48, `dispatch/dispatch.module.css` 31, `care/care.module.css` 30, `dispatch/tray.module.css` 28.

All 3 places: `places/28.md`.

**Drawings**

- `S-console` (7, 8) and `S-moves` (the task's drawer): before and after. `C-tasks`: the drawer and its foot. `C-tasksall`: the list. `C-today`, `C-ptoday`, `C-dispatch`, `C-pdispatch`: the pages. Messages is not drawn: keep it, on the shared parts.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md`; `tasks/TaskDetail.tsx`; `tasks/TaskActions.tsx`; `tasks/PaymentLinkActions.tsx`; `tasks/UpiPaymentAction.tsx`; `tasks/tasks.module.css`; `kit-templates/RequestDecision.tsx:85-150`; `tasks/BulkActions.tsx:88-269`; `today/HomeLayout.tsx`; `dispatch/DispatchScreen.tsx:55-115`; `dispatch/BlockDrawer.tsx:75-220`; `dispatch/MovePicker.tsx`; `dispatch/Grid.tsx`; `care/Thread.tsx`; `care/CareTeam.tsx`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

### Part a: Today and Tasks

1. **Change 7, Today.** `content/today.ts:18` becomes "No technician". It is the tile on Dispatch's home and the City head's. It turns red, the colour of its badge; its link stays.
2. **Today** (`today/`). `StatTile`, `Card`, `ListRow` and `Badge` in `today/HomeLayout.tsx` and `today/Needs.tsx`; each home keeps its tiles, order and lists, its tones from `lib/state-tones.ts`. Delete `today/today.module.css`'s look.
3. **Change 17, the task's foot** (`tasks/TaskDetail.tsx`): `ActionBar`, with `main` for the main button, `cancel` for a Decline, `second` for the icons. The body holds facts, tables, photos and boxes. Every button stands in the foot.
   - Left, as `IconButton`s with their names read out and shown on hover: Take or Hand back, Assign, Close, Snooze, in today's order and only for those who may.
   - Right: the task's other steps as icon buttons, then the one main button in words.

     | Task                | Main button                                                      | Icons before it       |
     | ------------------- | ---------------------------------------------------------------- | --------------------- |
     | Payment owed        | Send again                                                       | Copy link, Record UPI |
     | UPI to record       | Record UPI                                                       |                       |
     | A move not heard of | Told by phone                                                    | Call                  |
     | Leave asked for     | Approve, with Decline in words at its left                       |                       |
     | Remedy to approve   | Approve, with Decline in words at its left                       |                       |
     | Item request        | Send, with Decline in words at its left                          |                       |
     | Written by the team | Done                                                             |                       |
     | The rest            | the first of today's: the way to where it is decided, Book, Call | the others            |

     The words are today's in `content/tasks.ts` and `content/kits.ts`, as row 5 left them; the table names them. Where the main step is not this person's to take, the next one they may take is the main button. With none, the icons stand alone.

   - Sending a payment link, recording a UPI payment and approving or declining a remedy ask first with `ConfirmSheet` in the foot's place, in row 20's words. Leave is decided on the press; its type stays a box in the body. Sending or declining items opens its step, whose own button sends.
   - On a phone the foot has two rows: the icons, then the worded buttons.
   - A failure is a `Refusal` above the foot, or, after a single press, `say` with Try again.
   - Delete `.acts`, `.cardActions`, `.decide`, `.footOwner` and `.footStep` in `tasks/tasks.module.css`, and `CallAboutMove`'s and `PaymentLinkActions`' own rows of bare words.
4. **Steps in the same drawer.** `tasks/AssignTask.tsx`, `tasks/CloseTask.tsx`, the UTR box (`tasks/UpiPaymentAction.tsx:45`, done by row 17), `SendItems` and `DeclineRequest` (`kit-templates/RequestDecision.tsx:98-110`) are `DrawerStep`s with Back, Cancel left and the act right. Booking (`tasks/BookFromTask.tsx`) is one too, on the body row 22 exported; from a row of the list it opens the drawer alone. Giving a task goes at once, with Undo.
5. **The list** (`tasks/TasksScreen.tsx`, `tasks/TaskTable.tsx`, `tasks/TaskFilters.tsx`): tabs, pills and filters in today's places; `Table` at a desk, `ListRow` on a phone; the whole row opens the task. The row's own button stays, as `RowButton`. "Show lapsed" (`tasks/TasksScreen.tsx:78`) is a small `secondary` button; the rows past the first fifty (`:122`) take `TableEnd`'s foot, with today's words. The "Unassigned" pill stays: there it means a task nobody has taken.
6. **Several ticked** (`tasks/BulkActions.tsx`): row 16's bar. Closing is a `ChosenAction` with `drawer`: the reason box, then today's button with its count, in place of the pop-up (`:108`). Giving is as row 17 left it. The result is one message.
7. **Alerts** (`tasks/NeedsAHand.tsx`): `ListRow`, `Disclosure`, and small `secondary` buttons at `:78` and `:90`. **Done** (`tasks/DoneTasks.tsx:272`) and **Snoozed** (`tasks/SnoozedTasks.tsx:115`): `Drawer` with their buttons in an `ActionBar`. **New task** (`tasks/NewTask.tsx:240`): the same, its main button live through `useMissing`.

### Part b: Dispatch

8. **Changes 7 and 8.** `content/dispatch.ts:154` becomes "No technician". `content/dispatch.ts:29` becomes "demo", and `:35`, the same word for the same visit, "demo and first fit" (a new word: see Open). Change the comment at `e2e/ops/dispatch-navigation.e2e.ts:120` too. No other word of Dispatch changes.
9. **The board** (`dispatch/Grid.tsx`, `dispatch/DayBoard.tsx`, `dispatch/Tray.tsx`, `dispatch/Phone*.tsx`): blocks are row 19's `VisitBlock`, in each kind's colour, as tall as the slots it takes; the day view is `DayTimeline`; the key is `Legend`. Row 19 put these in; here the grid, the tray and the phone's lists lose what is left of their own look. The grid's own layout stays in `dispatch/grid.module.css`: columns, rows, what sticks, a slot's height. The tray keeps its place and its count. A visit found by the search keeps its ring; a move not heard of keeps its line.
10. **Moving a visit.** `MovePicker`, already a drawer, opens as a `DrawerStep` where the visit's own drawer is open, else as a drawer. The four lines with a rule at their left (`dispatch/move-picker.module.css:26`) are `Notice`s, their words and order untouched. Move stays live and marks the reason or the box that is missing. With both in, it asks in the foot's place, as row 20 has it.
11. **The visit's drawer** (`dispatch/BlockDrawer.tsx`, `dispatch/TrayDrawer.tsx`): `ActionBar`: Cancel at the left as an icon in red (`danger`), then Close by hand, Let in and Move anyway as icons, Move or Assign the main button in words. Call, WhatsApp, Told by phone and Withdraw stay in the body where they stand. Cancel, Close and Let in (`dispatch/ChangePanel.tsx`) are `DrawerStep`s with Back; cancelling asks, as row 20 has it. `VisitStory` is the shared `Timeline`; the state is `Badge`.
12. **Around the board.** `dispatch/NoticeLine.tsx` goes: a thing done is a message, a call still to make is a `Notice` in today's place. `dispatch/MoveBar.tsx` takes the shared look and keeps its keys. `dispatch/DayRoutes.tsx` is `Drawer` with the picture in `Photo` and the stops in `Timeline`. `dispatch/Toolbar.tsx`'s kinds are `ToggleButton`s with a `Dot`.

### Part c: Messages and Care team

13. **Messages** (`care/MessagesScreen.tsx`, `ChatList`, `Thread`, `ThreadItems`, `Composer`, `ClientPanel`): the three columns, their widths and their order stay. Chats are `ListRow` with an unread `Dot`; the thread is the shared `Bubble` (theirs, ours, a note, an automatic one, failed with Send again); the client's facts are `Fact`s with `size="small"`; a photo is `Photo`. The reply box is `TextArea` with Send in words. A reply goes at once and does not ask. Priority words, times and the WhatsApp texts do not change.
14. **Care team** (`care/CareTeam.tsx`): the whole row opens the record. Leave is added in the `DrawerStep` of row 17 and says "Added"; taking it back (`:130`) goes at once, with Undo through row 20's restore route. Moving all of someone's clients (`:195`) is a `DrawerStep` with its list box, Cancel and "Move"; it goes on that press, as today.
15. **Quick replies** (`care/QuickReplies.tsx:199`, `:211`): `Drawer` with `ActionBar`; deleting asks.
16. **Delete the look** in every module css of these folders, each part its own, but for the grid's layout in step 9.

## Not in scope

- "Unassigned" on Tasks (`content/tasks.ts:99`) and on the library's page (`content/kit.ts:100`).
- A tile, a tab, a column or a filter moved, the tray put elsewhere, or a list in place of the board. Each would need approval first.
- When a client is told of a move, and any word sent to a client. SOS and priority lines keep their words.
- Remedies in Settings: row 24. `flows/`.

## Done when

- No drawer stands over another on Today, Tasks, Dispatch or Care team, at 1440 and 390 px.
- `grep -rn "Unassigned\"\|consult" apps/ops/src/content/today.ts apps/ops/src/content/dispatch.ts` finds only keys and comments.
- The boards at both widths hold the same visits, tiles and lists as before, shown by pictures.
- The pull request names changes 7, 8 and 17 and carries before and after pictures.

**Checks by name**

- Part a: `e2e/ops/today.e2e.ts`, `tasks.e2e.ts`, `tasks-bulk.e2e.ts`, `tasks-decisions.e2e.ts`, `tasks-done.e2e.ts`, `tasks-groups.e2e.ts`, `tasks-kits.e2e.ts`, `tasks-owners.e2e.ts`, `tasks-refund-left.e2e.ts`, `tasks-snoozed.e2e.ts`, `tasks-written.e2e.ts`; `test/dom/ops-task-drawers.test.ts`, `ops-task-read.test.ts`, `ops-tasks-done.test.ts`, `ops-claim-drawer.test.ts`, `ops-call-about-move.test.ts`; `test/node/apps/ops/dom/ops-task-links.test.ts`, `ops-task-views.test.ts`, `ops-today-homes.test.ts`.
- Part b: `e2e/ops/dispatch.e2e.ts` and its eight siblings `dispatch-*.e2e.ts`; `test/dom/ops-dispatch-address.test.ts`, `ops-dispatch-board-reads.test.ts`, `ops-visit-changes.test.ts`; `test/node/apps/ops/ops-dispatch-reasons.test.ts`, `test/node/apps/ops/dom/ops-dispatch-job.test.ts`, `ops-dispatch-landing.test.ts`.
- Part c: `e2e/ops/chats.e2e.ts`, `chats-ours.e2e.ts`, `chat-photos.e2e.ts`, `messages.e2e.ts`, `instagram.e2e.ts`, `care-team.e2e.ts`; `test/dom/ops-chats.test.ts`, `ops-messages.test.ts`, `ops-messages-reports.test.ts`, `ops-chat-close-fault.test.ts`.
- Words: run `npm run gen` after steps 1 and 8, then `test/node/apps/ops/ops-content.test.ts` and `test/node/words/words-catalogue.test.ts`.
- New in `ops-task-drawers.test.ts`: for each line of the table in step 3, the body has no button and the foot has one in words at most, two where it is No and Yes.
- New in `dispatch-kinds.e2e.ts`: a demo's block reads "demo", and one with a first fit "demo and first fit".

## Questions asked

1. Changes 7 and 8, as this ticket gives them? **Answer:** "ok with the others"
2. Change 17, as this ticket gives it? **Answer:** "Keep all of it"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- New words, listed in `words/new-words.md`: use them only once that list says approved. One here, "demo and first fit" in step 8.
- A task of a kind not in the table whose first step is not plain: set `Status: question` and name the kind.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
