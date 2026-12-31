# Technicians on the shared parts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 29
- **Area:** ops
- **Size:** M
- **Needs first:** 21 (console: frame)
- **May change what a person sees:**
  - change 6, on a technician's Leave tab: recording leave opens in the right drawer, where the form opened on the page.
  - change 9, on a technician's week: a day they are on leave says "On leave", where it showed their usual hours.

## Means

The list of technicians and a technician's page keep their head, five tabs, tiles and words. Leave, hours, details and the kit are each changed in the right drawer. The week tells the truth about a day off, as Dispatch does.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit's lines still stand on main.

- **Leave opens on the page.** The button (`technicians/TechnicianLeave.tsx:350`) stands under the list or in the empty state and hides while `LeaveForm` (`:377`) is open beneath. Record is greyed, with a line under it, until the days are chosen (`:233-257`). Taking leave back asks in the list (`:131`).
- **The week shows normal hours on leave.** `hoursOf` (`technicians/TechnicianWeek.tsx:39`) reads the weekly hours alone. The board it has already read (`:52`) carries the week's leave, which `dispatch/DayBoard.tsx:93-95` uses.
- **Pencils.** Hours and reach opened in the centre (`technicians/TechnicianHours.tsx:159`, `:206`); row 17 has made them the edit step, and put the home search (`:303`) in one. "Edit details" (`technicians/TechnicianHead.tsx:121`) opens a drawer whose values each have a pencil again (`technicians/TechnicianForms.tsx:262-296`).
- **Asked in place.** Switching off (`technicians/TechnicianSwitch.tsx:113`), revoking a phone (`technicians/TechnicianPhones.tsx:71`).
- **Look set by the screens:** 71 rules, 51 of them in `technicians/technicians.module.css` (332 lines): the week's cards (`.weekDay:257`, `.weekVisit:279`), the jobs left on a leave (`.stranded:179`).

All 11 places: `places/29.md`. Those in `clients/` belong to row 22, in `purchasing/` and `items/` to row 26, in `suppliers/` to row 26, in `areas/` and `settings/` to row 30, in `care/` to row 28.

**Drawings**

- `S-console` (6, 9): before and after. `C-technician`: the head, tiles, tabs and the week, with Friday on leave. `C-price`: the edit step. `C-nine`: a drawer's foot.

Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md`; `technicians/TechnicianLeave.tsx`; `technicians/TechnicianWeek.tsx`; `dispatch/DayBoard.tsx:85-100`; `technicians/TechnicianHours.tsx:150-345`; `technicians/TechnicianForms.tsx:190-368`; `technicians/TechnicianHead.tsx:100-175`; `technicians/TechnicianSwitch.tsx`; `technicians/TechnicianPhones.tsx`; `technicians/KitPanels.tsx`; `technicians/technicians.module.css`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

1. **Recording leave** (change 6, `technicians/TechnicianLeave.tsx`).
   - "Record leave" stays where it stands today: under the list, or in the empty state. It no longer hides. It opens a `Drawer` titled with its own name read out, `copy.addLabel`.
   - The drawer holds today's boxes in today's order: whole days with their period, or part of a day with its day and two times; the kind; the note. The keyboard starts in the first box. Both ways stay in view, as `RadioWithFields` draws them.
   - Foot: `ActionBar`, Cancel left, the words of `copy.save` right. It stays live through `useMissing`; pressed with no day, it marks the day or the period and sends nothing. `LeaveActions` goes.
   - A refusal stands above the foot, and what was typed stays.
   - Recorded: the drawer closes, the list is read again, `say` says `copy.recorded`, and the keyboard is back on the button.
2. **Taking leave back**: at once, with Undo through row 20's restore route (`…/leave/{id}/restore`). The `CheckPanel` (`:131`) goes. The jobs left on a leave stay beneath it, each with its way to the board; the red rule beside them becomes a `Notice` with `tone="bad"`, its words as they are.
3. **A day on leave** (change 9, `technicians/TechnicianWeek.tsx`).
   - Pass `loaded.value.leave` to the day. Where a period of this technician covers the whole day (`from <= date <= to` and `from_time === null`), the line under the date is "On leave", muted, in place of the hours. Add `onLeave: "On leave"` to `technicians.week` in `content/technicians.ts:153-167`.
   - Leave for part of a day keeps the hours, as today.
   - A day off that is also leave says "On leave".
   - Visits still booked on that day stay listed under it, each opening the board.
4. **The week's cards**: `Card`, at least 120 px high, 12 px above and beneath and 10 px at the sides, 8 px between; the date `secondary` with `strong`, today's in `--status-attention` as now; hours `caption`; a visit is row 19's `VisitBlock` with `size="row"` in its kind's colour, today's words whole as its `title`, wrapping, with no `line`. The days stand as they do today at each width. While the board is read, seven placeholder cards stand in their place (`Loading shape="card"`).
5. **Hours** (`technicians/TechnicianHours.tsx`): check that week, reach and home each open the one edit step, with "Now" and today's value. The home search fills the box and waits for Save.
6. **Edit details** (`technicians/TechnicianHead.tsx:121`, `technicians/TechnicianForms.tsx`): the button opens the drawer of values as today, and each value's own pencil is a step in it, as row 17 did for a letterhead. A value that stands with a pencil of its own elsewhere opens straight at its step. "Add a technician" (`:201`) is a `Drawer` with `ActionBar`. Deleting a technician added by mistake (`:357`) asks in the drawer, in today's words.
7. **Head and tiles** (`technicians/TechnicianHead.tsx:140-170`): row 21's head, `StatTile`s in today's order. Kit short keeps its link. No page lists all of "Visits to come", and Jobs and On time are figures of a period, so those three open nothing, as today.
8. **Switching off** (`technicians/TechnicianSwitch.tsx`): the button stays. It stands in the drawer of details, so it asks there with `ConfirmSheet`, in today's words, with what it leaves to do said above the buttons. The list of what came back is a `Notice` in today's place. Switching on goes at once.
9. **Phones** (`technicians/TechnicianPhones.tsx`): `ListRow`s with their `Badge`. Revoking asks with `ConfirmSheet`, which opens the right drawer. Allowing codes again (`:176`) goes at once, as today.
10. **Kit** (`technicians/TechnicianKit.tsx`, `technicians/KitPanels.tsx`): `Card`, `Table`, the drawers it has (`technicians/KitPanels.tsx:58`, `:84`, `:178`) each with `ActionBar`, Cancel left. Sending items sends from its form; an item lost or sent back asks first, as row 20 has it. A tool's name (`:399`) opens it from the whole row. "Short of" stays a `Notice` (`technicians/TechnicianKit.tsx:248`).
11. **The list** (`technicians/TechniciansScreen.tsx`): the period switch (`:314`), the city and the search in today's places; `Table` with staying heads (`:267`); the whole row opens the page. Those switched off stand in a `Panel` with `folded` (`technicians/SwitchedOff.tsx:32`).
12. **Delete the look** in the folder's six module css files. What is left places the week's columns.

## Not in scope

- Leave for part of a day on the week's card. It would add a line, and needs approval first.
- Recording leave from Dispatch or the list. A tab, a tile or the way to the board moved.
- Asking for leave and deciding it: rows 28 and 24. Care's leave: row 28. The two forms keep their own words: "Record leave" here, "Add leave" there.
- What a day of leave does to bookings and to pay. No server file changes.
- Pay grades: row 25.

## Done when

- At 1440 and 390 px the Leave tab never shows a form on the page.
- A day of leave reads the same on the week and on Dispatch.
- Every pencil and every question on a technician's page is in the right drawer.
- The pull request names changes 6 and 9 and carries before and after pictures.

**Checks by name**

- Browser: `e2e/ops/technicians.e2e.ts`, `technicians-changes.e2e.ts`, `technicians-kit.e2e.ts`, `technicians-kit-leave.e2e.ts`, `technicians-states.e2e.ts`, `technicians-pay-grade.e2e.ts`, `technicians-frappe.e2e.ts`, `phones.e2e.ts`. DOM: `test/dom/ops-technician-hours.test.ts`.
- Update in `technicians-kit-leave.e2e.ts`: "records leave, saying first that nobody can be booked on those days, and shows it at once" (in the drawer), "takes leave back only once asked, saying they can be booked on those days again" (at once, and Undo puts it back), "meets WCAG 2.2 AA, no box in a table, …" (the drawer open).
- Update in `technicians-states.e2e.ts`: "reads their week from its Sunday, each day with their hours and today marked" gains a day on leave.
- Words: `npm run gen`, then `test/node/apps/ops/ops-content.test.ts` and `test/node/words/words-catalogue.test.ts`.
- New in `technicians-states.e2e.ts`: a whole day of leave reads "On leave" with its visits still listed; part of a day keeps its hours; leave that ended earlier in the week still shows on its days.
- New in `technicians-kit-leave.e2e.ts`: Record pressed with no day marks the box and sends nothing; Escape gives the keyboard back to the button.

## Questions asked

1. Changes 6 and 9, as this ticket gives them? **Answer:** "ok with the others"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
