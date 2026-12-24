# The technician app's approved words: the cuts

- **Asked:** "Also, do a copy pass. I don't want overexplanations and generic AI slop. Be very precise and don't overexplain simple stuff" (23 December 2026)
- **Plan row:** 4
- **Area:** tech
- **Size:** S
- **Needs first:** nothing. The lines that change, with their Hindi, are `2026-12-23-design-04b-technician-hindi.md`.
- **May change what a person sees:** words that go, exactly as `words/technician-app.json` gives them, in both languages. No layout change.

## Means

A technician reads less, in English and in Hindi. The list has 240 lines: 82 go and 158 get shorter. This ticket takes out 50 of the 82. The other 32 go with the screens that need them, and the 158 are `2026-12-23-design-04b-technician-hindi.md`.

## Now

- Of the 240 rows, 229 are in `apps/tech/src/content.ts`. The rest: `visit/tasks.ts` (4), `apps/tech/sw/notice.ts` (3), `apps/tech/pwa.ts`, `today/TodayScreen.tsx`, `steps/SignOff.tsx` and `steps/Checklist.tsx` (one each).
- Every row was matched against main on 23 December 2026: none has moved.
- A line is put into Hindi by its English words (`apps/tech/src/lang/hindi.ts`): first `strings`, then `templates` and `patterns`, in `apps/tech/src/lang/app-hi.json` over the prototype's own file. So a changed English line loses its Hindi until the file has the new one.
- `test/node/front-ends/tech-hindi.test.ts` fails on any line without Hindi that `docs/technician-redesign/REPORT.md` does not list. The list is empty today and stays empty.

**Drawings**

None. Words only.

**Start from**

- `words/technician-app.json`
- `apps/tech/src/content.ts`, in ranges by screen
- `apps/tech/src/lang/hindi.ts:1-60`, `words.ts`, `app-hi.json`
- `test/node/front-ends/tech-hindi.test.ts:140-245`
- `packages/ui/ActionBar.tsx`, `apps/tech/src/steps/StepFrame.tsx:108-140`

## Change

Read and apply each row as ticket 03 says, "How to read a row" and "How to apply a cut". No reader of Hindi is needed: nothing new is written.

1. Cut the 82 rows whose `becomes` is `null`, less the ones that wait, below.
2. Three rows name a place in the code, not a line of words:
   - `today/TodayScreen.tsx:221`: the line under the title goes, with `.allDone`. `LaterToday.tsx:105` still says it.
   - `steps/SignOff.tsx:166` and `steps/Checklist.tsx:118`: these wait, below.
3. `content.ts:1146, 1148`: the last part of the closed visit's second line goes for a no-show and an early close. Delete `early` and `outcomes.no_show`, and let `closedAs` (`steps/CloseOut.tsx:82-87`) answer "" for both: `sub()` leaves out an empty part.
4. `sw/notice.ts:58`: a notice that says only "New alert" takes `body: ""`, as the kit's notices do (`:138`).
5. Take each cut line's key out of `app-hi.json` where no other line uses it. Never edit `design/tech-redesign/strings-hi.json`.

**Rows that wait: 32.** Each is the only thing that says why a greyed button is greyed. Leave them, and list them in the pull request. The ticket named takes each one out, in both languages, as it keeps its button live.

- Ticket 36, Sign in: `content.ts:38, 39`.
- Ticket 37, At the door, Can't be serviced and Can't fit today: `673, 674, 891, 1013`.
- Ticket 38, the visit's steps: `864, 1004, 1039, 1043, 1048, 1049, 1055, 1102, 1103, 1114, 1115, 1117, 1118, 1119, 1367, 1377, 1463, 1464, 1466, 1468, 1739, 1741`, and the fallbacks at `steps/SignOff.tsx:166` and `steps/Checklist.tsx:118`.
- Ticket 39, a kit request: `1875, 1876`.

Check each by its use: a cut that feeds `unfinished`, `helper` or a line under a greyed button waits, whether or not it is listed here. Any other cut goes.

## Not in scope

- Any line not in the list, and the 158 that change.
- The console's words that show in this app (checklists, reasons, item names).
- SOS and safety lines (`frame/Safety.tsx`), and WhatsApp messages to clients.
- Any change of layout: those come with later pull requests.
- Keeping a greyed button live.

## Done when

- No line falls back to English, and the list in REPORT.md is still empty.
- The 82 rows are cut or waiting: 50 and 32.
- Each screen that loses a line is pictured before and after at 390 px in English and in Hindi: no empty row, no doubled rule, nothing moved but up.

**Checks by name**

- `test/node/front-ends/tech-hindi.test.ts`, `tech-content.test.ts`, `css-module-classes.test.ts`
- `test/node/apps/tech/tech-sw-push.test.ts`, `tech-pwa.test.ts`, `tech-when.test.ts`
- `test/node/architecture/copy-typography.test.ts`, `copy-lint.test.ts`, `they-not-he.test.ts`, `test/node/tooling/e2e-copy.test.ts`
- `test/dom/tech-close-out-result.test.ts`, `tech-tell-client.test.ts`, `tech-task-guide.test.ts`
- `e2e/tech/language.e2e.ts`, and the `e2e/tech/` tests of each screen touched, after `npm run build:tech -- --env local`.
- New, in `tech-hindi.test.ts`: every key and template of `app-hi.json` is a line the app can show.

## Questions asked

1. Are the new words right? **Answer:** "Approve all the words"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A cut that would leave a control or a page with no name: leave the line, and list it in the pull request.
- A row whose place in the code cannot be found: change nothing, and list it.
