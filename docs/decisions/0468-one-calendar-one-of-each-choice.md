# 0468. One calendar, one of each choice

- Status: accepted
- Date: 2026-12-27
- Topic: Platform

## Context

A card showed that it was chosen in one of four ways, and a pill in two. Groups read out as radios did not answer the arrow
keys, and each of their options was a stop of its own. Five stars sent on a tap alone, and could not be slid along.

## Decision

1. **A choice shows it is chosen by one mark.** On a pill it is the ground. On a card it is the ring and the dot, tick or
   box of `ticks.tsx`. In segments it is the white tile. A pill's words keep one weight, so nothing beside it moves as it
   is chosen.
2. **One of a few pills is a `ToggleGroup`**: one Tab stop, with the arrows, Home and End to move and choose. `Segmented`
   has the same keys, from `useRadioKeys`. Segments that are buttons (`pressed`) stay a stop each, and so do the filters
   of which several may be on.
3. **A group stays on the page while its choice is read**, and is never inert for its own choice. One drawn anew by each
   choice drops the keyboard to the page, and makes the pill beside the one tapped a new one (0469). Messages keeps its
   views and its search outside the inbox each view draws.
4. **Stars send a tap by its click, and a slide by the finger lifted**; the arrows move them and send nothing until Enter
   or Space. They hold while the rating is on its way, and go back if it is refused. 0469 refuses a click and lets the
   finger's own events through, so a slide asks it, as the finger is set down, whether the press counts (`pressCounts`).
5. **A track of segments takes a second row before it makes a word smaller.** Its options are as wide as the widest where
   the line allows, then give each other room, then go on to another row of the same track. Words stand at the size the
   reader's own text asks, with no most by the screen's width, and a count stays beside its words. Only an option longer
   than the whole line, a client's chat named by a long account, breaks its words. A screen sets how far words keep from
   an option's sides (`--segmented-pad`), and styles nothing inside a track.
6. **Nothing moves while a period is chosen.** Every month is drawn as six weeks. The year's twelve stand over the days,
   which keep their room beneath. A month's name puts its year on a second line for every month alike, or for none, by
   the width of the month against the reader's text. Escape goes back from the year to the days, then closes the panel.
7. **What stands beside its button has one frame**, a menu's and a picker's (`beside-panel.module.css`). `useBeside`
   measures a picker and marks it where what it holds side by side is wider than the window (`data-stacked`), or taller
   (`data-scrolls`). No width is written down for either, since the reader's text decides it as much as the window.
8. **A day or a month has one box**, `DatePicker`, which may be typed in or opens the calendar: beside it at a desk, in a
   sheet on a phone and in both phone apps. A day typed with no year is the nearest that may be chosen, or the next to
   come where days `ahead` are asked for, so an expiry typed in December is never last July's. Where a day just past is
   as likely (part of a day's leave, the end of a training, a society's day) it is whichever is nearer, as in a period.
9. **Words that name no day or time are never sent as none.** The box passes on "" and keeps the words, with why beneath.
   A native form is held by the box's own validity. Anything else asks `goToUnread` as it is pressed, which takes the
   reader to the box: `useMissing`, `EditableRow`, `AddForm`, `CheckPanel` and the technician's `StepFrame` do. A button
   that sends by hand goes through `useMissing({}).press`. Words left in a box give way to a value given from outside it,
   and to the box being turned off.
10. **The phone apps' builds leave out what stands beside a box** (`sheets` in `scripts/build/app-vite-config.ts`), since
    every picker there opens in a sheet, and their service workers keep every script (0284).

## Consequences

- `Chip` and `TickBox` are gone, and `ToggleButton` with `asRadio` or `filled`.
- `DateInput` and `DayInput` are gone, and `test/node/architecture/shared-controls.test.ts` refuses the browser's own box.
- A part that acts on a finger's own events, not a click, asks `pressCounts` too.
- Tests: `test/dom/ui-choice-keys.test.ts`, `test/dom/ui-choice-card.test.ts`, `test/dom/ui-star-rating.test.ts`,
  `test/dom/ui-star-second-tap.test.ts` and `test/dom/ops-chats.test.ts`. `e2e/tracks.ts` measures every track on its
  own screen, from 320 to 1440 px and at text up to 200%. `e2e/calendars.ts` does the same for a period's panel, and
  `test/dom/ui-calendar-months.test.ts` says where the keyboard is after each press. `test/dom/ui-day-callers.test.ts`
  sends a day from every shape of box the screens ask for, and `test/dom/ui-unread-day.test.ts` holds each way of sending.
