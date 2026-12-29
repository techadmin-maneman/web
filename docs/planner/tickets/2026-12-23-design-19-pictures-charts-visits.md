# One picture, one camera, one visit block, one chart set

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 19
- **Area:** packages, with callers in both apps and the console
- **Size:** L. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 18 (page parts); through it 7 to 12 and 15
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

A picture says so while it loads and when it fails, in the shape it has today. A before-and-after lets the page scroll under a finger. A visit looks the same on the board, on a phone and on Today, and says in words when it is late. A history, a chart, a list of steps and a message bubble are each one part.

## Now

Paths without a root are in `packages/ui/`.

- **A picture** is drawn by hand in 27 places (site 12, customer app 4, technician app 2, console 9), with six grounds while it loads and three corners. Only the customer app offers a second try. A word over a picture is drawn by hand in 11.
- **`Compare.tsx`.** `compare.module.css:19` is `touch-action: none`, so a finger on the picture cannot scroll the page. A tap jumps. The slider is `RangeInput` from `Field.tsx`, which nothing else uses. `ComparePair.tsx` does not show that it opens large.
- **Cameras.** `PhotoCapture.tsx` (square shutter, one use, `site/src/islands/tryon/Upload.tsx`), and two by hand: `apps/tech/src/camera/CaptureScreen.tsx` and `OnePhoto.tsx`, with the shared round `Shutter.tsx`.
- **`PhotoPick.tsx`** only picks. `apps/app/src/issues/RaisePhotos.tsx:62-91` draws the thumbnails, the removal and the failure.
- **Visits.** `Tile.tsx` is a button with no look. The dispatch board (`apps/ops/src/dispatch/DayBoard.tsx:156-169`) makes only the client's name pressable. `DayColumn.tsx` is a pixel a minute, so half an hour is 30 px and its second line is cut.
- **Two histories:** `Timeline.tsx` (5 uses) and `TimelineDays.tsx` (one, `apps/ops/src/clients/Timeline.tsx`).
- **Charts.** `BarChart.tsx` (2 uses), and three by hand: `apps/ops/src/marketing/ByDay.tsx:144`, `marketing/WhyPanels.tsx:129`, `cohorts/cohorts.module.css:78`. `Progress.tsx` jumps to its new value; `apps/tech/src/waiting/waiting.module.css:42` and `DayTimeline.tsx:189-194` draw their own line.
- **Lists.** `NumberedSteps.tsx` and `BulletList.tsx` take plain sentences at 16 and 14 px.

Nothing here is fixed since the audit. No list of places ships with this row; the callers are named here and in each step.

**Drawings**

- `P-b9`: every size above. `P-b3`: the photo tray.
- `C-dispatch`, `C-pdispatch`: the board and its phone list. `E-sched`: a day's hours. `D-photos`: pictures in the customer app. `C-marketing`: the charts in place.

Drawings win on look; the code wins on which visits, pictures, figures and words a screen holds.

**Start from**

`Compare.tsx`, `compare.module.css`, `ComparePair.tsx`, `PhotoCapture.tsx:90-254`, `PhotoPick.tsx`, `DayColumn.tsx`, `DayTimeline.tsx:130-282`, `TimelineDays.tsx`, `Timeline.tsx`, `BarChart.tsx`, `Progress.tsx`, `StepMark.tsx`; then `apps/app/src/issues/RaisePhotos.tsx`, `apps/app/src/photos/PhotoCompare.tsx`, `apps/ops/src/dispatch/DayBoard.tsx:120-200`, `apps/ops/src/marketing/ByDay.tsx`, `apps/tech/src/schedule/ScheduleScreen.tsx:90-130`.

## Change

Hex values below are the drawings'. Use row 7's roles that hold them; type no colour. The site's rules allow no `style` attribute in its built pages: set a changing value with `style.setProperty` from script, as `Compare` does.

### Part a: pictures and cameras

1. **`Photo`** (new). Props: `src` (null while it is asked for), `alt`, `shape` (`4/5`, `4/3`, `3/4`, `1/1`, or `own`, which takes the room its caller gives), `corner` (`card` 14 px, `small` 8 px, `none`), `label?`, `labelAt?` (`start` or `end`), `onOpen?`, `onRetry?`, `small?`, `srcSet`, `sizes`, `loading`.
   - Loading: `--ui-shade` in the picture's own shape, so nothing moves. It fades in over 160 ms, or shows at once with reduced motion or when it is already cached.
   - Failed: `--ui-tint`, a 24 px picture icon and the screen's own words for a failed picture, 13 px muted; `states.failed` in `packages/ui/words.ts` where it has none. With `onRetry` the whole of it is a button that asks again. `small` shows the icon alone and says the words to a screen reader.
   - `onOpen`: the whole picture is a button named by `alt`, dimmed 8% on press at once.
2. **`PhotoLabel`** (new): a word or a date over a picture, 12 px from its edges (8 px on one under 120 px wide). Padding 6 10, corner 8, `rgba(22, 35, 58, .9)`, white 13/18 semibold. It draws the AI label, "Illustration", from `label="illustration"`; use it only where that label is today.
3. **`Compare`.** `children`, `label`, `valueText`, `start` and `lean` stay.
   - Pointer events on the stage move the divider; `touch-action: pan-y`. A finger that goes sideways first (8 px) takes the divider and holds it; one that goes up or down first scrolls the page.
   - A tap glides the divider there in 240 ms; a double tap, or a double click, glides it to 50%. With reduced motion both move at once.
   - Divider 2 px white. Handle 44 px round, 48 to touch, white, `0 1px 6px rgba(11, 18, 32, .28)`, two 16 px arrows; it grows to 52 px while held.
   - The range input stays, unseen, for the keyboard and for screen readers (`valueText` unchanged); it no longer takes the pointer. Its CSS moves from `field.module.css` into `compare.module.css`, and `RangeInput` leaves `Field.tsx`.
   - The lean when first seen stays: 8% over 1100 ms, once, never with reduced motion or after a touch.
4. **`ComparePair`** is two `Photo`s side by side, 4 px apart, in one 14 px corner, 156 px high in a record. "Before" and "After" stand as `PhotoLabel`s. A 36 px button (48 to touch) with an expand icon stands 8 px from the bottom right on `rgba(22, 35, 58, .9)`, named by the pair's own label; the whole pair opens too. `CompareLarge` is `Compare` in a `Sheet` on a phone, and in the panel it opens in today at a desk. A side with no picture says today's words.
5. **`PhotoTray`** (new) takes the place of `PhotoPick` with a tile. Props: `photos` (`key`, `src`, `state`: `sending`, `kept` or `failed`, `progress?`), `max`, `add` (the label), `onPick`, `onRemove`, `onRetry`.
   - Tiles 76 px square, corner 10, 8 px apart, wrapping. The last is Add: dashed 1.5 px, a plus. It goes when `max` is reached.
   - Each picture has a 24 px cross at its top right, 48 px to touch, named by its number as today. Sending draws a line at its foot; failed draws a red edge and "Try again", which sends that one alone.
   - Move `RaisePhotos.tsx`, `apps/app/src/issues/IssueActions.tsx` and `apps/ops/src/care/Composer.tsx`, each with its own limit and words. `PhotoPick` stays inside the tray, not exported.
6. **`PhotoCapture`** is the one camera, in `CameraFrame` (new): ground `#0B1220`, a head 64 px high with the cross at the left and `end` at the right (the torch, where the phone has one), the view, a prompt, tiles, a foot.
   - It takes a list: `takes` (`key`, `label`, `prompt`, `guide?`), one or several. With one there are no tiles, and it closes on the shot, as today. `guide="head"` draws a 150 × 188 px outline, 2 px dashed white at 80%.
   - Prompt: a pill over the top of the view, white, 15/21 semibold on `rgba(11, 18, 32, .6)`, corner 10.
   - Tiles 64 px, corner 10: taken, a 2 px white edge and a tick; now, a 4 px white edge; to do, `#33435F`.
   - `Shutter` is round everywhere: 72 px (76 in the technician app), a 4 px white ring round a white disc. It answers in the frame it is pressed in. "Retake" is a worded button.
   - It rises and leaves like a sheet. Until the view is ready the ground is empty and says "Loading" to a screen reader, as today's states do. Refused, it says the caller's words and offers Try again.
   - Frames, sizes, storage and the phone's buzz stay in `apps/tech/src/camera/capture.ts` and the callers. The site's one use moves here, with its words and its two file inputs as they are. The technician's two uses move in row 39: `CaptureScreen.tsx` and `OnePhoto.tsx` do not change here.

### Part b: visits and histories

7. **`VisitBlock`** (new). Props: `kind` (today's `TimelineKind`, `DayTimeline.tsx:23`), `title`, `line`, `state?` (a `Badge` tone and its word), `size` (`board`, `row`, `short`), `to?`, `onOpen?`, `current?`.
   - Padding 8 12, corner 10, a bar 4 px wide with corner 2 at the left: first fit `--ui-strong` on `--ui-pressed`, service `#C9A363` on `--status-warning-wash`, `consultation` `--ui-line-control` on `--ui-tint`; replacement and one visit keep the two colours they have on the board today. Name 14/20 semibold, line 12/16 (15/21 and 13/18 on a phone), the state a small `Badge` at the end.
   - Late and Under way are always in words. The whole block is one link or button that lights at once; hover, with a mouse only, darkens it 4%. `short` is one line, 40 px high: the name, then the time.
8. **`DayTimeline`** (the dispatch board). Rows 60 px, blocks 44 px high, 8 px from the top, corner 10. Each visit is a `VisitBlock` of size `board`. The now line is 2 px `--status-error`, with the time in a pill at its head, 11/16 semibold white, and "Now, 11:48 am" read out once in the board's caption. Drives keep their hatching. The load line under a technician's name is `ProgressLine`. Names, hours, steps and what opens stay; opening moves from the name to the block (`DayBoard.tsx:156-169`), and the name stays in it.
9. **`DayColumn`** (a technician's day). A minute is `--day-minute`, `calc(1rem / 16)` by itself, so it grows with the phone's text. The part raises it, up to twice, until the shortest visit of 30 minutes or more is 44 px high, and all the hours stretch alike. A visit still under 44 px uses `short`. `DAY_STEP`, the order of blocks and what holds what stay. Hours are 13 px, on a 1 px rule.
10. **`Timeline`** is the one history. Take `TimelineDays.tsx`'s body under the name `Timeline`, and delete the old `Timeline.tsx` and `TimelineDays`. Props: `days` as today, or `items` with no day headings for a short log; `foot`; `TimelineKinds` for its filters, drawn by row 14's pills.
    - Day heading 15/21 semibold muted, stuck to the top while its day scrolls. A line: a 32 px round mark on `--ui-tint` with a 16 px icon, a 2 px `--ui-line` thread to the next, title 15/21 semibold, line 13/18, time 13 px muted at the right.
    - Marks: amber waiting, green done, navy ours, grey theirs. "Waiting" and "Done" are also said to a screen reader.
    - A line that opens lights at once; hover is for a mouse only. Older lines fade in.
    - Callers: `apps/ops/src/activity/Entries.tsx`, `clients/HairHistory.tsx`, `clients/Timeline.tsx`, `tools/ToolHistory.tsx`, `apps/app/src/issues/IssueScreen.tsx`, `home/HairSystemScreen.tsx`. Each keeps its lines, their order and words.
11. **`Tile` goes.** `dispatch/Grid.tsx:100` and `Tray.tsx` use `VisitBlock`; `clients/FindClientScreen.tsx` a `Card` that opens; `apps/app/src/photos/PhotoRow.tsx:83` a `Photo`; `apps/app/src/payments/PaymentsScreen.tsx:127` a `ListRow`. `CaptureScreen.tsx:138` still uses it until row 39, so row 42 deletes the file.

### Part c: charts, steps, bubbles

12. **`BarChart`** keeps its props. Bars 14 px high, corner 7, on a `--ui-tint` track; rows at least 36 px; name, bar, figure. The first bar navy, the rest `#8FA0B8`. Nought draws no bar and "0"; no value draws `NoValue`.
    **`ShareBar`** (new): parts of a whole on one line. `parts` (`key`, `label`, `value`, `tone`), `of?` (its length as a share of a larger one), `height` (24, 12 or 8), 2 px between parts, corner 8.
    **`ColumnChart`** (new): a column for each day. `columns` (`key`, `label`, `parts`, `was?`), a corner of 6 px at the top, `#8FA0B8`, a chosen one navy with its figure over it, last period's mark a 2 px line. Its height and the way it fits its width come from `marketing/ByDay.tsx`: move `useWidths` and the week labels in with it.
    **`Legend`** (new): a 10 px dot and a word, 13 px, wrapping. It replaces `TimelineLegend`, `KindSwatch` and `DriveSwatch`.
    Bars grow once, 240 ms, on first sight; never with reduced motion. A press or hover on a bar shows its exact figure in a tip; the figures are in the page as text or a table too, so the drawing is `aria-hidden`.
    Rows 27 and 28 put the new ones on their pages. Here they stand on the library's page, and the two uses of `BarChart` and the board's legend change.
13. **`Progress`.** `ProgressLine` and `StepProgress` are one line, 6 px high, corner 3, `--ui-line` filled navy, that glides in 240 ms. `words` (new) stands above it, 15/21: "Step 2 of 4". They say their value to a screen reader once. The waiting screen's line (`waiting.module.css:42`) uses it.
    **`StepMark`** is the one set of marks, 28 px: done, a navy disc with a white tick that draws in over 160 ms; now, a 2 px navy ring round a 10 px dot; to do, a 1.5 px `--ui-line-control` ring, with its number where it has one; to fix, red with its mark. The state is said in words.
14. **`NumberedSteps`** takes `items` (`title?`, `text`, `picture?`) or today's `steps`, and `mark` (`number`, `dot`, `tick`). Disc 24 px on `--ui-tint`, 13 px semibold, 14 px to the words, 8 px above and beneath, title 16/24 medium, words 15/21. It sets no room above itself. `BulletList` becomes `mark="dot"` in `apps/app/src/home/HairSystemsScreen.tsx`, and goes.
15. **`Bubble`** (new): one message, at most 82% wide, padding 10 14, corner 14, 15/21. Theirs white; ours `#DCEFE3`; the time 12/16 muted at the right. `**words**`, line breaks and links read as the thread reads them today; long links break. `filled` marks the details filled in: `#F2E4C4`, corner 4. `preview` says "Preview" to a screen reader.
    `MessagePreview` keeps its name and draws a `Bubble`, because `apps/ops/src/flows/SaidRows.tsx` uses it. `cohorts/CohortSend.tsx` and `areas/LaunchPanel.tsx` keep it. The chat (`care/ThreadItems.tsx`) is row 28's; `refer.module.css:420` is row 35's. No message's words change.
    **`Quote`** (new): what a person wrote, in their words: `--ui-tint`, corner 10, padding 12 14, 15/22, line breaks kept, `<blockquote>`. Rows 24 and 34 use it.
16. **README and page.** A row for each new part with "use this, not that"; take out `PhotoPick`, `BulletList`, `TimelineDays`, `RangeInput`. Show each on the library's page loading, failed, empty, long and pressed, at 320, 390 and 1440 px and 130% text, in light and dark.

Exports after this ticket: `Photo`, `PhotoLabel`, `Compare`, `ComparePair`, `CompareLarge`, `PhotoTray`, `PhotoCapture`, `CameraFrame`, `Shutter`, `VisitBlock`, `DayTimeline`, `DayColumn`, `Timeline`, `TimelineKinds` (from `Timeline`), `BarChart`, `ShareBar`, `ColumnChart`, `Legend`, `ProgressLine` and `StepProgress` (from `Progress`), `StepMark`, `NumberedSteps`, `Bubble`, `MessagePreview`, `Quote`, and `Tile` until row 39. Gone: `PhotoPick`, `RangeInput`, `TimelineDays`, `TimelineLegend`, `KindSwatch`, `DriveSwatch`, `BulletList`.

## Not in scope

- Any picture, crop, order of photos or label a page does not have today. New AI labels wait with row 2.
- The site's pictures, comparison and steps: row 41. The site only gets the camera's look and `Compare`'s behaviour.
- The technician's camera screens: row 39. Marketing and Cohorts pages: row 27. The board's words: row 28.
- How long photographs are kept, their size, or where they are sent.
- `apps/ops/src/flows/`.

## Done when

- At 390 px the page scrolls from a finger on any before-and-after, and the divider still follows a sideways one.
- At 1440 px a press anywhere on a visit block opens it, and a late one says "Late".
- With the network cut, every picture this ticket touches says it did not load, in the room it had.
- `grep -rn "TimelineDays\|BulletList\|RangeInput\|KindSwatch\|DriveSwatch\|TimelineLegend" apps packages site/src` finds nothing, and only `CaptureScreen.tsx` imports `Tile`.
- Before and after pictures of the board, a client's Timeline, Photos and Care numbers show the same things in the same places.

**Checks by name**

- Run and update: `test/dom/ui-day-timeline.test.ts`, `ui-day-column.test.ts`, `ui-redesign-parts.test.ts` (step bar, progress line), `ui-qr-camera.test.ts`, `ui-near-view.test.ts`, `ui-fields.test.ts`, `test/node/architecture/safe-area.test.ts`, `one-library.test.ts`, `test/node/front-ends/ui-readme.test.ts`, `ui-package.test.ts`, `css-module-classes.test.ts`.
- Browser: `e2e/ops/dispatch-day-board.e2e.ts`, `dispatch-now.e2e.ts`, `client-timeline.e2e.ts`, `client-try-ons.e2e.ts`, `marketing.e2e.ts`, `cohorts.e2e.ts`; `e2e/tech/schedule.e2e.ts`, `camera.e2e.ts` (unchanged), `outbox.e2e.ts`; `e2e/app/issues.e2e.ts`, `try-on.e2e.ts`, `your-hair-system.e2e.ts`, `fitted-records.e2e.ts`; `e2e/try-flow.e2e.ts`, `e2e/home.e2e.ts`.
- `ui-photo.test.ts` in `test/dom/` (new): it keeps its room while it loads; a failed one says so and asks again; a tray stops at its limit and sends a failed one alone.
- `ui-compare.test.ts` in `test/dom/` (new): a sideways drag moves the divider; an upward one does not; a double tap returns it to the middle; the arrow keys and what is read out stay as today.
- New in `ui-day-column.test.ts`: a 30-minute visit is at least 44 px high or one line, at 100% and 130% text. New in `ui-day-timeline.test.ts`: the block is the link, and Late is in its name.
- `ui-timeline.test.ts` in `test/dom/` (new) and `ui-charts.test.ts`: waiting is said in words; nought and no value differ; the drawing is hidden and the figures are not.
- New in `e2e/app/try-on.e2e.ts`: at 390 px a finger that starts on the picture and goes up scrolls the page.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- A day in `DayColumn` that would grow past twice today's height is such a thing: send its picture.
- This ticket finishes the library. Before the pull request opens: set `Status: question` with the address of the library's page on the local build and its pictures in all four looks, and wait for the owner's yes.
