# Technician app: the visit's steps

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 38
- **Area:** tech
- **Size:** L
- **Needs first:** 36 Technician: frame
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

The steps of a visit keep their order, questions and words. Every count is changed on one stepper with keys big enough
for gloves, and every choice is drawn one way. A step's button stays live and marks what is missing, and a tick means
done and nothing else.

## Now

Paths are under `apps/tech/src/steps/` unless given. Line numbers are today's.

- **The step's frame:** `StepFrame.tsx:82-95` draws its own bar with a typed arrow; `StepAction` :110-139 is off until
  the step is ready, with a helper line. `useStep.ts:108` sends Back to the plan.
- **Counts:** drawn by hand twice, `Consumables.tsx:52-168` and `NextServiceIn.tsx:46-149`, beside
  `packages/ui/Stepper.tsx`.
- **Choices:** radio rows in `OutcomeParts.tsx:28`, `:51`, `CurrentPatch.tsx:144`, `FitWhen.tsx:26`,
  `PieceFields.tsx:52`, `:98`, `OptionsList.tsx:62`. Chips in `Profile.tsx:186`, `:192`, `MatchFields.tsx:80`, `:96`,
  `:104`, `ServicedPatch.tsx:108`, `Consumables.tsx:224`. Buttons that switch on and off in `Outcome.tsx:123`,
  `CurrentPatch.tsx:94`, `CameOffEarly.tsx:38`, `ClosedParts.tsx:129`, `PieceFields.tsx:149`.
- **Adding:** "Add item" unfolds in place, `Consumables.tsx:285`. An add-on goes through two sheets,
  `AddOns.tsx:107-175`.
- **Bare words that do something:** `CameOffEarly.tsx:84`, `:90`, `ServiceInstead.tsx:127`, `SignOff.tsx:111`,
  `OwnPatchAsk.tsx:72`, `FitApproval.tsx:123`, `:199`, `:208`, `AddOns.tsx:186-219`.
- **Asking:** a good act is drawn in red at `Advance.tsx:132` and `ServiceInstead.tsx:147`. "Send link and close"
  (`Outcome.tsx:317`) and "Fit today" (`FitToday.tsx:160`) do not ask.
- **Done marks:** a tick shows on an add-on before the client agrees (`AddOns.tsx:196`). `CloseOut.tsx:404` marks a
  visit closed but not done quietly.
- **Failures:** plain words at `ClosedParts.tsx:80`, `FitApproval.tsx:127`, `Advance.tsx:159`.
- **No signal:** `FitApproval.tsx:124` swaps its name. Six buttons can be pressed and then fail: `ClosedParts.tsx:50`,
  `Advance.tsx:187`, `AddOns.tsx:236`, `FitToday.tsx:140`, `ServiceInstead.tsx:127`, `DiscountCode.tsx:31`.

All 21 places: `places/38.md`. None is fixed yet.

**Drawings**

- **E-plan:** rows, marks, progress. **E-task:** the guide's steps and the alert strip.
- **E-cons:** the stepper and Add item. **E-outcome:** choice rows and pills.
- **E-scan:** the buttons under the scanner. **E-closed:** the disc, title 28/34, and foot.
- Where a drawing leaves out a question the code asks, the code wins.

**Start from**

1. `StepFrame.tsx`, `useStep.ts`, `visit/PlanScreen.tsx`, `visit/engine.ts`
2. `Consumables.tsx`, `NextServiceIn.tsx`, `packages/ui/Stepper.tsx`
3. `Outcome.tsx`, `OutcomeParts.tsx`, `Profile.tsx`, `ProfileFields.tsx`, `MatchFields.tsx`, `PieceFields.tsx`
4. `AddOns.tsx`, `Advance.tsx`, `ServiceInstead.tsx`, `FitToday.tsx`, `FitApproval.tsx`, `SignOff.tsx`,
   `OwnPatchAsk.tsx`
5. `CloseOut.tsx`, `ClosedParts.tsx`

## Change

Build it in three groups of commits, each leaving a whole visit working: **a** steps 1 to 4, **b** steps 5 and 6, **c**
steps 7 to 11.

**a: the frame, the plan and the marks**

1. **Step frame.** The head is `ScreenHead` from row 36. The bar is the shared `StepProgress`: segments 6 px high, 3 px
   corners, 4 px apart, navy when done and now, `--ui-line` to do. "All steps" becomes a 48 px button in the same
   place, with the chevron icon in place of the typed one. The guard against a double press (350 ms, `useSettled`)
   stays.
2. **The step's button.** 56 px, at the foot, with today's words ("Next: Consumables", "Close visit"). It stays live.
   `StepAction` takes the fields not yet answered, in screen order, and uses `useMissing` (row 15) in place of `ready`
   and `unfinished`. A press with something missing marks each one red, scrolls to the first, moves the focus there and
   sends nothing. A line the approved words cut goes with its Hindi, and the field is marked with no words; row 4 left
   those lines for this ticket and lists them. A line that stays is now the field's error line. Where the visit waits
   for the client to pay or for ops, the press moves to the waiting card already on the screen. Delete the helper prop
   and its style. It is greyed only while the step is being kept. It works with no signal, since every step is kept on
   the phone.
3. **Going back.** Next replaces the screen in the history, so Back from any step lands on the plan, as today. A step
   opened from the job's card puts the plan beneath it first. The pages inside a step (`Checklist.tsx:121`,
   `Profile.tsx:345`, `Outcome.tsx:423`) each go in the history: Back goes to the page before, then to the plan.
4. **Plan, checklist and done marks.** `visit/PlanScreen.tsx` rows are `ListRow` with `StepMark`: navy disc and tick
   when done, navy ring now, numbered ring to do, red mark when sent back. The task's guide is `NumberedSteps` with 28
   px discs. The same disc and tick stand before the lines for signed (`SignOff.tsx:90`), paid or free
   (`FitApproval.tsx:153`) and agreed (`OwnPatchAsk.tsx:93`). A sign-off declined (`SignOff.tsx:92`) has none. An add-on
   the client has not agreed to (`AddOns.tsx:196`) shows the to-do ring until they do. The close is row 15's `Outcome`,
   white, with a 56 px navy disc and a tick when the visit was done, and an empty grey disc of the same size when it was
   closed without being done (`CloseOut.tsx:404`). Its foot is the shared `ActionBar` with today's two buttons.

**b: counts and choices**

5. **Counts.** `Consumables` and `NextServiceIn` use the shared `Stepper` as row 13 left it: 56 px keys, `onType` for
   the figure box, 52 x 56 px. Rules it must keep:

- ml and g move by 5; a typed figure stays, and the next press lands on a five (`STEP_BY_UNIT`, `Consumables.tsx:43`)
- the figure is tapped to type, digits only; the most is 999, and for days the limits in `SERVICE_EVERY_DAYS` and
  `mostOf`
- holding a key repeats it; at a limit the key is grey but keeps the focus
- the count is said aloud as it changes, with today's words

Delete both `Figure` parts and their styles. Measurements and years stay plain number boxes (`Profile.tsx:140`,
`:203`, `MatchFields.tsx:43`, `:87`), 56 px high, with the unit in the box.

6. **Choices.** Each keeps its form. Rows are the shared `Radio` or `Checkbox` rows, 60 px high. Chips and on-and-off
   buttons are the shared pill, 48 px high: one of a few in a `ToggleGroup` (row 14), which moves with the arrow keys;
   many of a few as pressed buttons in a named group. Every question's heading is one look, the shared field label. The
   two questions about the client's own patch (`ServicedPatch.tsx:80`, `CurrentPatch.tsx:68`) both stay where they are.

**c: sheets, asking and results**

7. **Adding.** "Add item" is a full-width 48 px button with a plus, in the same place. It opens one sheet that lists
   what can be added (`Picks`, `Consumables.tsx:171-197`); a tap adds the item at one and closes the sheet. `AddOns`
   keeps one sheet: the list, then the time and the price as a second step in the same sheet with Back, then today's Add
   button. The cross closes it.

8. **Buttons.** Every bare word listed above that does something becomes a boxed button, 48 px high, in the same place
   and order. "Remove" on an add-on is a 48 px icon button with its name read aloud. A phone number keeps its call link.

9. **What asks.** Each question is `ConfirmSheet`, the safe answer on the left, the button naming the act:

- Send the advance link: as today, in the plain tone row 15 gave it.
- Change to a service: as today, in the plain tone.
- Send link and close: new question. Its button is "Send link and close"; its body is the amount, from the shared
  writer.
- Fit today: new question. Its button is today's words on `FitToday.tsx:160`; its body is the amount and who pays
  when, from the lines already on the screen.
- Take an add-on off: as today, in red.

Nothing else in a step asks.

10. **Results and failures.** "Resend" and "Sent" end in the shared toast. A link sent again shows its line where it is
    today. A failure in a step is the shared error line with its reference, above the step's button; after a single
    press it is the toast.

11. **No signal.** Every button keeps its name. Acts that the phone keeps (steps, sign-off, own patch, finish the work)
    go later, as today. The six acts that need an answer from the server are greyed with no signal, and live again by
    themselves when it returns.

**How it stays right on a phone in the field**

- **Gloves:** a browser test measures every control on every step: 48 x 48 px at least, the stepper's keys and the
  step's button 56 px, 8 px apart. Holding a stepper key works with a finger that slides a little.
- **Both languages:** a whole visit of each kind (consultation, demo and fit, first fit, replacement, service) is walked
  in English and in Hindi, at 360 and 390 px, and once at 130% text.
- **No signal:** one service visit and one first fit are walked from check-in to close with the network off, then sent
  when it returns. Every step lands once, in order.

## Not in scope

- The order of steps, what each asks, and what must be answered before the next.
- Can't fit today and can't service: row 37. Scanner and camera: row 39. They keep working inside these steps.
- Prices, GST lines and payment rules. No API route changes.

## Done when

- Beside today's screens at 390 px, only the parts differ. Before and after pictures cover each step and each sheet.
- No step's button is greyed while a field is empty. No tick stands beside anything not done.
- At 1440 px the column stays centred.

**Checks by name**

- a updates `e2e/tech/steps.e2e.ts` (:60, :249), `steps-next.e2e.ts` (:76, :184), `steps-hair-profile.e2e.ts` (:300,
  :308 and :344 now expect a live button that marks the field), `visit.e2e.ts`, `closed.e2e.ts`,
  `test/dom/tech-checklist-choice.test.ts`, `tech-close-out-result.test.ts`, `tech-close-out-piece.test.ts`,
  `tech-task-guide.test.ts`.
- b updates `steps.e2e.ts` (:209, :281, :294, :321), `steps-next.e2e.ts:229`, `options-pick.e2e.ts`,
  `steps-piece.e2e.ts:394`, `test/dom/tech-patch-picked.test.ts`.
- c updates `steps-add-ons.e2e.ts`, `steps-service-instead.e2e.ts`, `steps-own-patch.e2e.ts`, `closed.e2e.ts` (:227,
  :570), `test/dom/tech-asks.test.ts`.
- `e2e/tech-live/day.e2e.ts` and `outbox.e2e.ts` run at the end, with `test/node/front-ends/tech-content.test.ts` and
  `tech-hindi.test.ts`.
- New: a press on Next with two things missing marks both, moves to the first and sends nothing.
- New: Back from the second page of the hair profile opens the first page, then the plan.
- New: hold to repeat stops at the limit; a typed 47 ml goes to 50 on the next press; arrow keys move a choice.
- New: Send link and close, and Fit today, send nothing until the second press.
- New: with the network off the six acts are greyed under their own names, and come back alone.
- `steps.e2e.ts` and `steps-piece.e2e.ts` are already over 700 lines: new tests go in new files.
- The count of look declarations falls by all of `steps` and `visit`, about 275 today, and no class is passed to a
  shared part from them.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- The two new questions are named in `asks.ts` in `packages/ui/` (new in row 20) and use lines already on the screen, in both languages. One
  that needs a new sentence: set `Status: question` and ask for its words.
- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
