# The technician app's changed lines, with their Hindi

- **Asked:** "Also, do a copy pass. I don't want overexplanations and generic AI slop. Be very precise and don't overexplain simple stuff" (23 December 2026)
- **Plan row:** 4, part b
- **Area:** tech
- **Size:** M
- **Needs first:** 4 (the technician app's cuts), and a native Hindi reader's yes to the table in step 7, written in `HANDOFF.md`
- **May change what a person sees:** words only, exactly as `words/technician-app.json` gives them, in both languages. No layout change.

## Means

158 lines in the technician app get shorter, in English and in Hindi. No line falls back to English.

## Now

- The 158 rows are those in `words/technician-app.json` whose `becomes` is not `null`. 156 carry their Hindi. The other two, `apps/tech/pwa.ts:16` and `apps/tech/sw/notice.ts:85`, need none.
- A line is put into Hindi by its English words (`apps/tech/src/lang/hindi.ts`): first `strings`, then `templates` and `patterns`, in `apps/tech/src/lang/app-hi.json` over the prototype's own file. So a changed English line loses its Hindi until the file has the new one.
- `test/node/front-ends/tech-hindi.test.ts` fails on any line without Hindi that `docs/technician-redesign/REPORT.md` does not list. The list is empty and stays empty.
- Line numbers are those of 23 December 2026. Find each line by its words: tickets 4, 9 and 36 to 39 move or remove some.

**Drawings**

- E-hindi: how long Hindi lines wrap at 390 px. Take nothing else from it.

**Start from**

- `words/technician-app.json`
- `apps/tech/src/content.ts`, in ranges by screen
- `apps/tech/src/lang/hindi.ts:1-60`, `apps/tech/src/lang/words.ts`, `apps/tech/src/lang/app-hi.json`
- `test/node/front-ends/tech-hindi.test.ts:140-245`

## Change

Read and apply each row as ticket 03 says, "How to read a row" and "How to apply a changed line". Here `hindi` is the new line in Hindi.

1. **Change the 158 English lines.** Where another ticket has given a line a shared writer for its time, length or distance (ticket 9), keep the writer and change the words around it. Where another ticket has removed the line, list the row as "gone".
2. **Put the Hindi in `app-hi.json`:**
   - No value in the line: `strings`, the new English line as the key, with plain spaces.
   - A value in it: `templates`, with the same `{name}` in both languages. Names must match between the two sides, and need not match the code's.
   - A line that is only a value or two joined by " · " (`{who} · {steps}`, `{day}`, `{reason}`, `{kit}`): no entry. Each part is worded alone.
   - A line that has its Hindi already (14 do): no new entry.
3. **Three rows carry code in their Hindi.** Write them as templates:
   - `content.ts:1386`: "{product} का पेमेंट लिंक।"
   - `content.ts:1896`: "{sent} में से मिले"
   - `content.ts:1949`: two entries, one for "Out · hand back the expired stock" and one for "Out, {short} short · hand back the expired stock".
4. **"Fix step"** stands at `content.ts:313` and `:564`, and the file holds one Hindi for one English line. Use "स्टेप ठीक करें" for both, and mark it for the reader.
5. **Take out the Hindi** of the lines that changed, where no other line uses them. Never edit `design/tech-redesign/strings-hi.json`.
6. **The lock screen and the app's name stay English,** as today: the service worker has no Hindi. `apps/tech/sw/notice.ts:44`: "demo"; its Hindi is not used. `apps/tech/sw/notice.ts:85`: a time always has its minutes, "4:00 pm". `apps/tech/pwa.ts:16`: the English alone.
7. **The reader's table:** screen, today's Hindi, new English, new Hindi, for the 158 rows less those with no Hindi entry. Write it to `.handoff-logs/hindi-table.md`. If the yes in `HANDOFF.md` came with corrections, they are in `app-hi.json` before the pull request opens, and the table goes in its description.

## Not in scope

- Any line not in the list, and the 82 that go: ticket 4, and tickets 36 to 39.
- The console's words that show in this app (checklists, reasons, item names).
- SOS and safety lines (`apps/tech/src/frame/Safety.tsx`), and WhatsApp messages to clients.
- "Send code on WhatsApp" (change 5): ticket 36.

## Done when

- No line falls back to English, and the list in REPORT.md is still empty.
- Every one of the 158 rows is changed, gone or not found, and the three add up.
- Each screen in the list is pictured before and after at 390 px in English and in Hindi, and at 130% text in Hindi: no line cut short.

**Checks by name**

- `test/node/front-ends/tech-hindi.test.ts`, `test/node/front-ends/tech-content.test.ts`
- `test/node/apps/tech/tech-sw-push.test.ts`, `test/node/apps/tech/tech-pwa.test.ts`, `test/node/apps/tech/tech-when.test.ts`
- `test/node/architecture/copy-typography.test.ts`, `copy-lint.test.ts`, `they-not-he.test.ts`, and `test/node/tooling/e2e-copy.test.ts`
- `test/dom/tech-close-out-result.test.ts`, `test/dom/tech-tell-client.test.ts`, `test/dom/tech-task-guide.test.ts`
- `e2e/tech/language.e2e.ts`, and the `e2e/tech/` tests of each screen touched, after `npm run build:tech -- --env local`.

## Questions asked

1. Are the new words right? **Answer:** "Approve all the words"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- With no reader's yes in `HANDOFF.md`: do steps 1 to 6, write the table, set `Status: question` with its path, and stop. The pull request does not open before the yes.
- The reader wants an English line changed: ask about that line, and leave it as it is today in both languages.
- A row whose new words are untrue of what the code does today: change nothing, and list it.
