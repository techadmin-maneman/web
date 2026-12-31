# Technician app: Today, Schedule, the job and the door

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 37
- **Area:** tech
- **Size:** M
- **Needs first:** 36 Technician: frame
- **May change what a person sees:**
  - Change 4, a job: the grey box marked Map goes. Kilometres and minutes stand under the address.
  - Change 16, At the door: the hint beside Close as no-show goes, and the button takes the full width.

## Means

Today, Schedule, the job's card and the door hold what they hold today, drawn by the shared parts. The technician reads
the address and how far it is without scrolling past an empty box. The three ways to end a visit without doing it each
open the same kind of sheet, and closing with a refund asks first.

## Now

Paths are under `apps/tech/src/`. Line numbers are today's.

- **Today:** `today/TodayScreen.tsx` has the head :73-88, the cards that need a fix :94-164, the no-more line :221.
  `today/LaterToday.tsx:41-80` draws its own job row and :131-152 its own tomorrow row (`today/today.module.css:226`).
  `today/NextJob.tsx:94` sends a message and says so only by changing screen.
- **Schedule:** `schedule/ScheduleScreen.tsx` has the weeks :241-271, the days :305 and the day's hours :225.
  `schedule/schedule.module.css:150` hides the drive icon at narrow widths.
- **Job:** `job/JobCard.tsx:132-142` draws `MapSlot`; its words are `content.ts:526-534`. The address is at :197-209.
  `job/Reschedule.tsx:135` has "Ask ops to reschedule" as bare words. `job/ClientRecord.tsx:65` and
  `guides/HowDone.tsx:11` are hand-drawn rows; the second has no chevron.
- **Sheets:** `job/Reschedule.tsx:57`, `job/TellClient.tsx:70-98`, `steps/CannotFit.tsx:28-70`,
  `steps/CannotService.tsx:61-88`. Failures at `job/Reschedule.tsx:27-36` are plain red paragraphs.
- **Door:** `job/DoorScreen.tsx:195-261` holds `closeHelperOf` and `CloseNoShow`. The row at :130 and its list are its
  own (`job/door.module.css:55`).
- **Ending a visit:** Close as no-show asks (`job/DoorScreen.tsx:246`). "Close and refund"
  (`steps/CannotService.tsx:83`) and "Close" on a fit that cannot be done (`steps/CannotFit.tsx:59`) do not. The links
  that open the last two are bare words, `CannotService.tsx:125` and `CannotFit.tsx:84`.
- **No signal:** `job/Reschedule.tsx:93` swaps its name for "Needs signal".

All 19 places: `places/37.md`. None is fixed yet.

**Drawings**

- **E-job:** the address, the distance line, the three tiles, the reschedule button. Take the look; the code wins on
  which rows a job holds.
- **S-moves, "At the door"; E-noshow; E-door:** the full-width button, greyed while the wait runs.
- **E-today, E-hindi, S-apps "4":** cards and rows. **E-sched:** day tiles and the hours.
- **E-cant:** the sheet's title, pills and foot. **E-sos:** the sheet around Safety, whose words and buttons stay.

**Start from**

1. `apps/tech/src/job/JobCard.tsx:120-222`, `content.ts:526-534`
2. `apps/tech/src/job/JobScreen.tsx:115-140`
3. `apps/tech/src/job/DoorScreen.tsx:100-360`, `content.ts:660-700`
4. `apps/tech/src/steps/CannotFit.tsx`, `steps/CannotService.tsx`, `job/Reschedule.tsx`, `job/TellClient.tsx`
5. `apps/tech/src/today/`, `apps/tech/src/schedule/ScheduleScreen.tsx`

## Change

Build it in two groups of commits: steps 1 to 4 (Today, Schedule, the job), then steps 5 to 9
(the door and the sheets).

1. **Today.** Rows, cards and heads come from `Card`, `ListRow`, `SectionHead` and the problem `Notice` from row 36.
   `LaterToday`'s two rows become `ListRow` with a chevron; the whole row opens the job. The Navigate, Message and Call
   buttons keep their places, sizes and icons. Navigate is 56 px high; Message and Call are 56 x 56 px. "Try again" and
   "Retry" are 48 px boxed buttons. Sending a message ends in the toast with today's words.
2. **Schedule.** Days are the shared `DateStrip` and the week's row is `PeriodStepper`, both as row 14 left them. Hours
   are the shared `DayColumn`. The drive icon shows at every width in both languages: the words wrap instead. Delete the
   rule at `schedule/schedule.module.css:150`.
3. **The job (change 4).** Delete `MapSlot`, its `.map`, `.mapIcon` and `.mapLine` rules, and `copy.map.label`. Directly
   under the address draw one line in `secondary`, from the drive `useDrive` already reads (:124-130):
   - both known: "9.4 km, 25 min drive"; under 1 km in metres, "240 m, 4 min drive"
   - minutes alone: "25 min drive"
   - nothing known: no line
   - no pin on the address: today's words, "No map pin for this address", in the same place

   Distance and minutes come from the shared writer of row 9. The line does not open anything; Navigate does.

4. **The rest of the card.** The card has padding 18 20 20 and 14 px corners. The address is 17/24 semibold. Navigate,
   Call and Message stay three tiles of one height, 72 px, 14 px corners, on `--ui-tint`. "Ask ops to reschedule" keeps its
   place under them, as a full-width boxed button, 48 px high. `HowDone` and the history row become `ListRow` with a
   chevron. The client's alerts stay in the problem `Notice`. Facts use `DescriptionList`.
5. **At the door (change 16).** Delete `closeHelperOf`, `.close`, `.closeHelper` and the lines `waitFirst`,
   `evidenceFirst` and `ready` in `content.ts:673-676`, with their Hindi. Row 4 left the first two for this ticket.
   Close as no-show is one full-width button, 56 px high, 14 px under the note, in the shared `danger` look. Its states:
   - greyed while the wait runs, since a clock runs. The timer above it is what the technician reads.
   - live once the wait is over. A press without the call or the photo opens nothing: it marks the missing row red,
     scrolls to it and moves the focus there.
   - with the call and the photo, a press opens the question.
   - busy while it sends.

   The checklist above it is `StepMark` rows from the library. The wait's bar is `Progress`.

6. **One sheet for each ending.** `CannotFit`, `CannotService` and `Reschedule` use the shared `Sheet` with a title, one
   cross, and buttons at its foot. Reasons are the shared pills in a `ToggleGroup` (row 14), 48 px high. The button
   stays live; a press with no reason or no photo marks it. Delete the lines at `CannotFit.tsx:58` and
   `CannotService.tsx:82` with their words (`content.ts:1013` and `:891`). `TellClient` drops its "Close" button for the
   cross. Its minutes are pills.
7. **What asks.** Three acts ask, each naming the act on its button, with the safe answer on the left and today's words
   for both:
   - Close as no-show: as today, `ConfirmSheet`.
   - Close and refund: a further step in the same sheet, with Back. Its button is "Close and refund" and the step uses
     today's refund line. A visit with nothing paid closes from the first step with no question.
   - Can't fit today: the reason is the question. It closes from its own button with no second one.

   Sending the client an update and asking ops for another time go at once, as today.

8. **Links that open these sheets.** Where today shows bare words under the scanner or the first task, draw boxed
   buttons, 48 px high, in the same place and order. Where two or three stand together they share the row, and stack at
   130% text.
9. **No signal.** Reschedule's button keeps its name and is greyed. Close as no-show keeps its name and is greyed; the
   strip at the top says there is no signal. A check-in still saves on the phone and goes later. Failures use the shared
   error line with its reference, above the buttons.

**How it stays right on a phone in the field**

- **Gloves:** every control on these screens and sheets is at least 48 x 48 px, 8 px apart. A double press still acts
  once.
- **Both languages:** Today, Schedule, the job and the door are walked in English and Hindi at 360 and 390 px, and at
  130% text. The distance line wraps; it is never cut.
- **No signal:** check in, wait, and open every sheet with the network off. The wait counts, the note stays, and nothing
  is lost when signal returns.

## Not in scope

- Navigate wide with Message and Call as icons on Today: it stays.
- A real map on the job. It would need the owner's yes.
- The words of Safety, SOS and 112.
- How long the wait is, or what a no-show costs.
- The rest of the visit's steps: row 38. The one camera behind the door's photo: row 39.

## Done when

- At 390 px, beside today's page, only the parts differ, but for the map box and the no-show button. Before and after
  pictures show both.
- The address and its distance line show on a 390 x 844 px screen without scrolling.
- A visit is refused as a no-show, as can't fit and as can't service on local data, in both languages, and once each
  with the signal lost half-way.
- At 1440 px the column stays centred, as today.

**Checks by name**

- Update: `e2e/tech/job.e2e.ts` (:101 the pin, :351, :369 and :387 the no-show button, :517 no signal),
  `door-rare.e2e.ts`, `today.e2e.ts`, `schedule.e2e.ts`, `reschedule.e2e.ts`, `client-record.e2e.ts`, `guides.e2e.ts`,
  `visit.e2e.ts`, `steps-own-patch.e2e.ts` (:159 the refund), `steps-piece.e2e.ts` (:58 can't fit).
- Update: `test/dom/tech-tell-client.test.ts`, `test/node/front-ends/tech-today.test.ts`, `tech-content.test.ts`,
  `tech-hindi.test.ts`.
- New, `job.e2e.ts`: the distance line for both known, minutes alone, under 1 km, nothing known and no pin.
- New, `job.e2e.ts`: after the wait, a press without the call marks the call and opens no question.
- New, `steps-own-patch.e2e.ts`: Close and refund sends nothing until its second step is pressed; Back keeps the photo
  and the reason.
- New, `language.e2e.ts`: the job and the door in Hindi at 360 px and 130% text.
- The count of look declarations falls by all of `today`, `schedule`, `job` and `guides`, about 240 today, and no class
  is passed to a shared part from them.

## Questions asked

1. Change 4, as this ticket gives it? **Answer:** "ok with the others"
2. Change 16, as this ticket gives it? **Answer:** "Keep all of it"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
