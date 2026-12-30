# Technician app: Kit, the camera and the scanner

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 39
- **Area:** tech
- **Size:** M
- **Needs first:** 36 Technician: frame
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Kit keeps its order and its words, on the shared parts. Stock is only handed back or reported missing after one
question. Every photo is taken with one camera, with a torch where the phone has one, and every label is read by one
scanner.

## Now

Paths are under `apps/tech/src/`. Line numbers are today's.

- **Kit's buttons:** Receive is a large filled button for a delivery (`kit/Deliveries.tsx:130`) and a hair system
  (`kit/Arriving.tsx:135`), and a small outlined one for a consumable (`kit/Arriving.tsx:276`). Receive all and Rest to
  come are bare words, hidden with no signal (`kit/Arriving.tsx:236-246`). Cancel request is bare words
  (`kit/Requested.tsx:56`).
- **Asking:** Hand back (`kit/KitScreen.tsx:173`, `:185`) and Report missing (`kit/Arriving.tsx:157`) go at one press.
  So does Cancel request.
- **No signal:** nine buttons swap their name for "Needs signal": `kit/KitScreen.tsx:181`, `:193`,
  `kit/Arriving.tsx:35`, `:142`, `:277`, `kit/Deliveries.tsx:137`, `kit/Tools.tsx:111`, `kit/Requested.tsx:57`,
  `kit/RequestScreen.tsx:216`.
- **Request items:** a screen of its own at `/kit/request` (`kit/RequestScreen.tsx`), opened from
  `kit/Forecast.tsx:108`.
- **Two cameras:** `camera/CaptureScreen.tsx` takes the five angles with a torch, tiles and Retake.
  `camera/OnePhoto.tsx:54-129` takes one photo with no torch and closes on the first press with no look at the result.
  The door (`job/DoorScreen.tsx:352`) and a patch that can't be serviced (`steps/CannotService.tsx:153`) use the second.
- **Retake:** a tap on a taken tile drops that photo at once (`camera/CaptureScreen.tsx:138`).
- **Two scanners:** `steps/PieceScan.tsx:178` opens its camera by itself; `kit/Arriving.tsx:61-117` opens on a press.
- **Values:** `kit/kit.module.css`, `camera/capture.module.css` and `camera/one-photo.module.css` set their own sizes
  and colours.

All 16 places: `places/39.md`. None is fixed yet.

**Drawings**

- **E-kit:** cards, the columns, the buttons. It shows Not received beside Receive; draw both only where the code has
  both.
- **E-cam:** the camera's ground, head, pill, tiles, Retake and shutter.
- **E-scan:** the scanner's frame, and the box to type in.

**Start from**

1. `apps/tech/src/kit/KitScreens.tsx`, `KitBody.tsx`, `Arriving.tsx`, `Deliveries.tsx`, `Forecast.tsx`, `Requested.tsx`, `Tools.tsx`
2. `apps/tech/src/kit/RequestForm.tsx`, `apps/tech/src/route.ts`
3. `apps/tech/src/camera/CaptureScreen.tsx:95-435`, `camera/OnePhoto.tsx`, `camera/capture.ts`,
   `store/outbox.ts:189-250`
4. `apps/tech/src/steps/PieceScan.tsx:120-240`
5. `packages/ui/PhotoCapture.tsx`, `packages/ui/ScanField.tsx`

## Change

Build it in two groups of commits: steps 1 to 5 (Kit), then steps 6 to 8 (camera and scanner).

1. **Kit's screen.** The order stays as in `kit/KitScreen.tsx`. Sections are `Card` and `SectionHead`, 17/24 semibold.
   Rows are `ListRow` or the shared table's phone rows, with the columns of today. A mark such as Low or Expired is a
   `Badge` or one toned word. Empty and failed are the shared states, with today's words and the way to ops.
2. **Kit's buttons.** Receive has one look everywhere: 56 px high, full width of its card, 10 px corners. Report missing
   stands beside it only where both stand today. Hand back, Receive all, Rest to come, Not received and Check tools are
   48 px boxed buttons in today's places. One filled button at most in each card.
3. **Asking.** Hand back and Report missing open `ConfirmSheet`. The title is the act and what it touches, from names
   already on the row: "Hand back 3 hair patches?", "Report 2 missing?". The button is the act in today's words. The
   safe answer is "Cancel", on the left. Receive does not ask: it is the count itself. "Cancel request" goes at once and
   shows today's words in the toast with Undo. Undo calls row 20's restore route (R9).
4. **Request items** keeps its own screen, `/kit/request`, with the same groups, reasons and note, on the shared parts:
   `ScreenHead` with Back, `Stepper` with `onType`, reasons as pills in a `ToggleGroup`, `ActionBar` for Send. Send stays
   live: a press with nothing counted or no reason marks what is missing, through `useMissing`. Delete `content.ts:1875`
   and `:1876`, which row 4 left for this ticket. Sent, the screen goes back to Kit and the message says so. A request
   changed meanwhile keeps today's line.
5. **No signal in Kit.** Every button keeps its name and is greyed, Receive all and Rest to come included. What the
   phone holds stays on the screen. Failures use the shared error line with its reference, where `NotDone` stands today;
   delete `kit/NotDone.tsx`.
6. **One camera.** Both uses take the shared camera from row 19 (`PhotoCapture` in `CameraFrame`), given a list of what
   to take: five angles, or one.
   - Ground and head as row 19's `CameraFrame` has them. Cross left, 48 px round. Torch right, 84 x 48 px, where the
     phone has one.
   - The prompt is a pill over the view, 15/21, 10 px corners. The head-shape guide and Compare stay for the five
     angles.
   - Tiles as row 19 has them. One photo has no tiles.
   - The shutter is 76 px with a 4 px ring. Retake is 92 x 56 px. The view answers within the same frame as the press,
     and the phone buzzes as today.
   - With one photo, the camera closes on the shot, as today.
   - While it opens, today's ground shows. Refused, it shows today's words, Try again, and Continue
     without photos where today has it.

   Delete `camera/OnePhoto.tsx` and its stylesheet, and the drawing rules of `capture.module.css`. Keep
   `camera/capture.ts`: the live view drawn to a canvas, never the gallery, never a file box, and today's size of about
   250 KB.

7. **Retake with Undo.** A tap on a taken tile, or Retake, drops that photo at once and shows the toast with Undo. Read
   the frame from the phone's store before `dropFrame`, and on Undo put it back through `keepFrame` for the same angle.
   The toast goes when the shutter is pressed again. A photo already sent cannot be retaken, as today.
8. **One scanner.** `steps/PieceScan.tsx` and `kit/Arriving.tsx` draw the shared `ScanField` as row 13 left it. A prop
   says whether the camera is live when the screen opens (the fit) or on a press (Kit). The words stay: "Type the code"
   on a fit, "Type it instead" in Kit. Both have the torch, the flash and buzz on a read, and Try again. With no camera,
   the box to type in is open.
9. **Hindi.** Any line added here carries its Hindi in `lang/app-hi.json`. The other lines stay as they are.

**How it stays right on a phone in the field**

- **Gloves:** every control in Kit, Request items, the camera and the scanner measures at least 48 x 48 px, 8 px apart. The
  shutter is reached with one thumb at 360 px. A double press takes one photo.
- **Both languages:** Kit, Request items, the camera's prompts and the scanner are walked in English and Hindi at 360 and
  390 px, and Kit and Request items at 130% text.
- **No signal:** photos are taken and kept with the network off, and sent once when it returns. A label read with no
  signal says it is not checked, as today. Kit opens from what the phone holds, with its buttons greyed under their own
  names.

## Not in scope

- Earlier photos opening larger from the job, the history or their looks. It would need the owner's yes.
- What Kit counts, what it forecasts, or when it says low.
- The order of the five angles, how many there are, and the photo consent.
- The console's stock pages: row 26. No API route changes.

## Done when

- Beside today's Kit and camera at 390 px, only the parts differ. Before and after pictures cover Kit full and empty,
  Request items, the camera open, refused and with five taken, one photo, and both scanners.
- `camera/OnePhoto.tsx` and the scanner inside `kit/Arriving.tsx` are gone, and one camera and one scanner are left in
  the app.
- On a real iPhone and a real Android phone, five angles, one door photo and one label are taken, with the torch on.
- At 1440 px the column stays centred.

**Checks by name**

- Update: `e2e/tech/kit.e2e.ts` (:138 report missing, :301 and :316 hand back, :342 no signal), `kit-items.e2e.ts` (:167
  to :347 the request, :400 the widths), `camera.e2e.ts` (:104 and :119 retake), `steps-piece.e2e.ts` (:37, :307, :319),
  `job.e2e.ts` (:387, :447 the door's photo), `steps-own-patch.e2e.ts` (:159, :200), `ios.e2e.ts`, `offline.e2e.ts`.
- Update: `test/dom/tech-piece-scanner.test.ts`, `ui-qr-camera.test.ts`; `test/node/front-ends/tech-content.test.ts`
  (:205-240 hold that no file box is used), `tech-hindi.test.ts`.
- New, `kit.e2e.ts`: Hand back and Report missing send nothing until the question is answered; Cancel leaves the stock
  as it was.
- New, `kit-items.e2e.ts`: Undo after Cancel request brings the request back once.
- New, `camera.e2e.ts`: Undo after Retake brings the same photo back to the same angle, and one photo reaches the API.
- The count of look declarations falls by all of `kit` and `camera`, about 135 today, and no class is passed to a shared
  part from them.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Built with ticket 37 in pull request 83a: Kit's screen, its buttons, what it asks and its buttons with no network (steps
  1, 2, 3 and 5). Left for 83b, by size: Request items (step 4, and step 5 there), the one camera, Retake with Undo and the
  one scanner (steps 6 to 8), with the lines "Pick an item", "Check what's left" and "Needs signal".
- The two new questions build their words from the row (the act, the count, the item), in both languages. One that needs a new
  sentence or a new Hindi word: set `Status: question` and ask for it.
- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
