# Technician app: frame, sign-in, Me and no signal

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 36
- **Area:** tech
- **Size:** M
- **Needs first:** 9 Numbers and dates; 14 Days, times and choices; 17 Facts and the edit step; 19 Pictures, charts and visits; 20 Asking
  first, and Undo
- **May change what a person sees:**
  - Change 5, Sign in: "Get code" becomes "Send code on WhatsApp".
  - Change 14, Me: Sign out leaves the list and becomes a button under it.

## Means

Every technician screen has the same head, tab bar, strips, sheets and errors, drawn by the shared library. Every
control is at least 48 px and the main one 56 px, so it works with gloves. With no signal each button keeps its name,
and either saves on the phone and sends later or is greyed.

## Now

Paths are under `apps/tech/src/`. Line numbers are today's.

- **Heads:** `frame/CardFrame.tsx:62-81` with a 17 px title at `frame/card-frame.module.css:46`; a second copy at
  `steps/step-frame.module.css:59`; a third in `frame/JobFailed.tsx:29-31`. Tab titles are 20 px on Me
  (`me/me.module.css:22`) and 28 px on Sign in (`login/login.module.css:32`).
- **Strips:** `frame/Banners.tsx` holds StorageFull :44, CameraStorageFull :56, Unsaved :73, NoSignal :96, Stopped :116,
  some on black (`frame/banner.module.css`), some light (`frame/light.module.css:68`, `:80`). `App.tsx:135-175` places
  them. `App.tsx:186-191` draws "checking" on ink.
- **Over the page:** `frame/Interrupted.tsx:124` is a centred Dialog. Sheets pass `rises={false}`, as
  `me/MeScreen.tsx:64`.
- **Sign in:** `login/SignIn.tsx` has Change number and Send a new code as bare words :87-100, "Call ops." as a phone
  link in a line :103-112, a foot that stays off with a helper line :173-191.
- **Me:** Sign out is the last row, `me/MeScreen.tsx:102-107`; `SignOutSheet` :39-58 always asks. Leave has a red
  paragraph `me/LeaveScreen.tsx:117` and its Ask button in the page :121. Bare words also do something at
  `alerts/AlertsScreen.tsx:73` and `schedule/ScheduleScreen.tsx:191-201`.
- **Waiting:** `waiting/WaitingScreen.tsx:55` draws its own problem box, :63 its own small button;
  `waiting/waiting.module.css:42` its own progress bar.
- **No signal:** 12 buttons swap their name for "Needs signal". One is in this ticket, `me/LeaveScreen.tsx:122`.
- **Values:** `styles/look.css` still sets 4 px buttons, 2 px boxes and a 20 px gutter.

All 79 places: `places/36.md`. None is fixed yet.

**Drawings**

- **S-apps, "5":** the Sign in button. **S-moves, "Technician app, Me":** the Sign out button.
- **E-signin:** boxes 56 px with 10 px corners, labels 15 semibold, the language button, the boxed Call ops.
- **E-offline:** the navy strip and the two problem strips.
- **E-hindi:** wrapped lines and the tab labels in Hindi.
- **E-me, E-today:** the ground `--ui-ground`, white cards with 14 px corners and 12 px between, the bell, the tab bar.

**Start from**

1. `apps/tech/src/App.tsx:135-194`
2. `apps/tech/src/frame/CardFrame.tsx`, `Banners.tsx`, `Tabs.tsx`, `Interrupted.tsx`, `States.tsx`
3. `apps/tech/src/lib/opened-from.ts`, `packages/ui/router.tsx:43`, `packages/ui/sheetHistory.ts`
4. `apps/tech/src/login/SignIn.tsx:87-191`
5. `apps/tech/src/me/MeScreen.tsx:30-180`, `me/LeaveScreen.tsx:85-176`
6. `apps/tech/src/waiting/WaitingScreen.tsx`

## Change

Build it in two groups of commits: steps 1 to 6 (frame), then steps 7 to 11 (Sign in, Me,
Leave, Payslips, Alerts, Waiting).

1. **Values.** In `styles/look.css` and `styles/tokens.css`, delete every value the shared set from row 7 now holds:
   button, box, card and sheet corners, field height and text, tap sizes. Keep only `--toast-lift` and the bar heights.
   Side margin becomes 16 px. Move `data-look="light"` to the page root in `apps/tech/index.html` and delete it from
   each screen.
2. **Head.** `CardFrame`, `StepFrame` and `JobFailed` draw the shared `ScreenHead` (row 18): 64 px high at least, a 48 x
   48 px back button, title 20/26 semibold, line beneath 14/20 grey. Tab screens (Today, Schedule, Kit, Me) and Sign in
   use the tab title, 28/34. Titles wrap; none is cut. Delete the three title styles.
3. **Back.** The arrow and the phone's own Back do one thing: return to the screen you came from. Both apps share one
   rule, `back(parent)` in `packages/ui/router.tsx`, which row 31 writes: above nought it steps back, at nought it puts
   `parent` in place of the page. If 31 is not on main yet, write it here as 31 gives it. `CardFrame` calls it with its `back` address as the parent. The visit's
   steps keep today's arrow until row 38. Fold `alertsBack`, `guideBack` and `backOf` in `lib/opened-from.ts` into that
   one rule. `/waiting` gets the arrow (`waiting/WaitingScreen.tsx:242`).
4. **Strips.** One shared strip part draws all of them where they stand today, above the page's title, in today's order: no signal, storage full,
   unsaved, stopped. Each shows when it does today. No signal is the shared `Banner` in navy (row 15), with today's
   words. The others are the shared `Notice` in its `bad` tone, corner 14, with one white button 48 px high for its act
   ("Retry" or "Fix"). A new version is said by row 15's message, so its strip goes. The camera keeps its strip on
   black. Delete `banner.module.css` and the strip rules in `light.module.css`.
5. **Tab bar.** `frame/Tabs.tsx` passes the four tabs to the shared `TabBar` and nothing else: 80 px high, the current
   tab on a 56 x 30 px pill `--ui-pressed`, labels 12 px. The bell stays where it is, 48 x 48 px.
6. **Sheets, loading, failing.** Row 12 gave each sheet its `title`, handle and one cross. Here, delete what is left of
   a "Close" button that only closes. `Interrupted` becomes that sheet, with no cross and no drag, its two buttons in
   today's order. `frame/States.tsx` returns the shared Loading and Failed; "checking" in `App.tsx` is drawn on paper.
   `ListRow` draws the chevron for any row that opens something; delete `frame/Chevron.tsx` and `frame/RowEnd.tsx` once
   rows 37 to 39 stop using them.
7. **Sign in (change 5).** `content.ts:36` `sendCode` becomes "Send code on WhatsApp". Its Hindi goes in
   `lang/app-hi.json`, from the Hindi reader. The button is live as soon as there is signal. A press with a
   short number marks the box red with today's line and moves the focus to it, through `useMissing` (row 15), as every
   form in this app does. It is greyed with no signal, and while a code is being sent. Change number and Send a new code
   become 48 px boxed buttons; Send a new code is greyed while its half minute runs. "Call ops" becomes a 48 px boxed
   button beside "Number not registered?". Delete the helper lines at :173-191 with `content.ts:38` and `:39`, which row
   4 left for this ticket.
8. **Me (change 14).** Take the Sign out row out of `Account` and draw a full-width 56 px white button with `--status-error`
   words, 12 px under the Account card. It keeps today's name. With work still on the phone, or a phone that could not
   be read, it opens `ConfirmSheet` with today's words, Cancel at the left. With nothing waiting it signs out at once.
   While it goes, the button is busy. `leavingCopy.stayed` moves into the message at the foot.
9. **Leave.** Ask keeps its place under the form, at 56 px. It stays live; a press with no kind or no days marks the
   first one missing. Delete the red paragraph at :117. A failure is the shared error line with its reference, above the
   button. Sent, it shows the toast. With no signal the button keeps its name and is greyed.
10. **Payslips, Alerts, Language, Schedule's failed day.** Payslips use `ListRow`. "Turn on" and "Retry" become 48 px
    boxed buttons. The language button on Sign in is 48 px. A failed payslip says so in the toast, with its reference.
11. **Waiting.** The box is the same `Notice`, the bar is the shared `Progress` line, buttons are 48 px. "Delete" keeps
    its question and its red button.
12. **Results.** A write that empties a form or leaves the screen ends in row 15's message, above the bar. A write that
    stays shows its one saved line where it is today.

**How it stays right on a phone in the field**

- **Gloves:** each control measures at least 48 x 48 px and the main one 56 px high, with 8 px between two controls.
- **Both languages:** each screen is walked in English and in Hindi at 360 and 390 px, and again with the text at 130%.
  No word is cut and nothing scrolls sideways.
- **No signal:** each screen opens with the network off from what the phone holds. Each button is either greyed under
  its own name, or saves and sends later.

## Not in scope

- Navigate, Message and Call on Today stay as they are.
- The words of Safety and SOS stay. Only the sheet around them changes.
- "Needs signal" on Kit's buttons goes in row 39, on the visit's steps in row 38, on the job in row 37.
- The month's incentives, quality and the order of the Account list stay. Moving any would need the owner's yes.
- No API route changes.

## Done when

- At 360 and 390 px, in both languages and at 130% text, nothing is cut on any screen above. At 1440 px the app keeps
  its centred column.
- Before and after pictures at 390 px sit in the pull request for Sign in, Today, Me, Leave, Alerts, Waiting and the
  interruption sheet. Apart from the two changes, only the parts differ.
- A booked visit is walked once on local data with the network off, before and after.
- The owner has the first finished screen (Me) to try on their own phone.
- The build stays inside today's budgets: 200 KB first load, 260 KB kept on the phone, both gzipped.

**Checks by name**

- Update: `e2e/tech/shell.e2e.ts` (the tests that expect Send off or a waiting line now expect it live and marking),
  `me.e2e.ts`, `mine.e2e.ts`, `language.e2e.ts`, `offline.e2e.ts`, `outbox.e2e.ts`, `alerts.e2e.ts`,
  `interrupted.e2e.ts`, `layout.e2e.ts`, `ios.e2e.ts`.
- Update: `test/node/front-ends/tech-content.test.ts`, `tech-hindi.test.ts`, `ui-sheet-history.test.ts`;
  `test/node/architecture/safe-area.test.ts` (it reads the frame's stylesheets and names "Get code").
- `today.e2e.ts:331` already measures every target. Widen it to Sign in, Me, Leave, Payslips, Alerts and Waiting.
- New, `frame.e2e.ts` in `e2e/tech/` (new file): the arrow and the phone's Back land on the same screen, from Today, Alerts,
  Schedule and Me.
- New, same file: with the network off, every tab and every Me page opens, shows one strip, and no button changes its
  name.
- New, same file: Sign out goes at once with nothing waiting, and asks with one thing waiting.
- The counts in `one-look.test.ts` in `test/node/architecture/` (new in row 7) fall. Look declarations in the screens' own CSS
  fall by all of `frame`, `login`, `me`, `alerts`, `waiting` and `lang`, about 230 today. No class is passed to a shared
  part from these folders; a plain wrapper places it.
- Say "Send code on WhatsApp" in `docs/tech-field-test.md` and `docs/technician-test-setup.md`. Run `npm run gen`.

## Questions asked

1. Change 5, as this ticket gives it? **Answer:** "ok with the others"
2. Change 14, as this ticket gives it? **Answer:** "Keep all of it"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- The Hindi for "Send code on WhatsApp" is not in the approved list. If the reader has not given it, set `Status: question`
  and ask for it.
- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- Before the pull request opens: set `Status: question` with today's and the new pictures side by side, and wait for the owner's yes.
