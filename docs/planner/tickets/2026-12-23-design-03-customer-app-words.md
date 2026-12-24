# The customer app's approved words

- **Asked:** "Also, do a copy pass. I don't want overexplanations and generic AI slop. Be very precise and don't overexplain simple stuff" (23 December 2026)
- **Plan row:** 3
- **Area:** app
- **Size:** M
- **Needs first:** nothing. If ticket 1 is open, let it land first: both take out the line under a saved photo.
- **May change what a person sees:** words only, exactly as `words/customer-app.json` gives them. No layout change.

## Means

The app says each thing once, in fewer words. 277 lines change: 90 go and 187 get shorter.

## Now

Every row was matched against main on 23 December 2026: 275 stand on the line the list gives, and two are split by `\u00a0` in the code (`apps/app/src/content/payments.ts:119, 123`). Nothing has moved. The rows are in 14 files under `apps/app/src/content/` and one shared file, `packages/web-kit/hair-questions.ts`.

**Drawings**

None. Words only. Where a drawing and the list differ, the list wins.

**Start from**

- `words/customer-app.json`
- `apps/app/src/content/` and `apps/app/src/content.ts`
- `apps/app/src/alerts/AlertsScreen.tsx`, `payments/entry.ts:200-220`, `booking/ChangeSheet.tsx:265-285`
- `packages/ui/ListRow.tsx`, `packages/ui/Missing.tsx`

## Change

### 1. How to read a row

`{ "screen", "today", "becomes", "file" }`.

- `file` is a path and a line. `today` is what a person reads: a no-break space shows as a plain one, and `{name}` stands for a value the code puts in.
- `becomes` is the new line, word for word. **`null` means the line goes, and the space it took goes with it.**

### 2. How to apply a changed line

1. Find the string by its words, not by its line number. Compare with `\u00a0`, no-break spaces and plain spaces as one, and `{…}` as any value.
2. Look on the line given, then through the file. One match: change it. Several: take the one whose key and screen fit the row. None: change nothing, and list the row in the pull request as "not found". Do not guess.
3. Keep the same values, conditions, `keptWhole(...)` and plural forms. "{visits}" becomes the same expression that stood there.
4. Where today's line had `\u00a0` between a figure and its unit, or before its last word, the new one has it in the same kind of place.
5. Curly apostrophes, no em dash, "…" only on something under way.

### 3. How to apply a cut

1. **A sentence of a longer line** goes with the space before it. The rest stays.
2. **A whole string**: delete the key, then what drew it: the element, its class if nothing else uses it, and the gap or margin that was only its own.
3. **An optional prop** (`meta`, `hint`, `sub`, `line`): do not pass it. Never pass "" or an empty element.
4. **A prop its part requires:** make it optional in that part, and draw no element without it. In `packages/ui` do this only where every other caller still draws the same.
5. **An item of a list or a pair:** drop the item. A list left with nothing loses its heading too.
6. **A function's branch:** the branch goes. A function left with one answer becomes a string.
7. **A component left with nothing to draw:** delete it, its stylesheet and its test.
8. **A line another element names** (`aria-describedby`, `aria-labelledby`): take the attribute off too. If the line was a control's only name, leave it and list it.
9. No line's loss may leave two rules together, a doubled gap or an empty row.

### 4. Rows that need care

- **A dispute the client won** (`visits.ts:117`): the list says "Charge refunded". Leave today's line, "We looked at your dispute. The charge doesn’t stand.": it changed after the list was written, because the money may not have gone back yet.

- **The three credits rows** (`payments.ts:98, 99, 100`): `count()` answers `counted` for every event, so a row reads "1 visit" beside "Covered". The number stays.
- **Alerts** (`alerts.ts`, 36 rows): `AlertWords.line` becomes optional. `alertWords` and `AlertsScreen.tsx:55` draw a title alone where there is none. In `UPDATES`, an answer with minutes keeps its figure: apply the two rows at `:133` to the answers they quote.
- **A cancelled visit** (`booking.ts:426`): the small heading goes (`apps/app/src/booking/ChangeSheet.tsx:276`). "{visit} is cancelled." stays, and names the sheet as it does today.
- **The questions sent** (`questions.ts:17`): the pair becomes one line, "Answers sent".
- **The shared questions** (`packages/web-kit/hair-questions.ts:12, 33`): the website's booked page draws the same two words (`site/src/content/referral.ts:440`, `site/src/islands/invite/Done.tsx:257`), and the site keeps its words. Leave the shared file as it is. In `apps/app/src/content/questions.ts`, after the spread, set `send: "Send answers"`, and draw the row in `apps/app/src/home/QuestionsRow.tsx:15` without its `meta`.
- **One row ticket 1 changes too:** `photos.ts:22` (cut). If it is done, tick it off.

### 5. Rows that wait

Leave these eight as they are, and say so in the pull request.

- **How it works** (`refer.ts:33, 98, 101` twice, four rows): the block goes whole with change 15, in ticket 35.
- **Three hints** (`common.ts:260, 263, 267`): each is the only thing that says why a greyed button is greyed. Ticket 31 takes them out as it keeps the button live. The shorter hints in the same list change now.
- **Who sees the photos** (`common.ts:194`): "Only you and our team see them." is ticket `2026-12-23-design-01c-photo-notice.md`, after the owner's yes. Leave the whole line.

### 6. After the words

1. Search `apps/app/src`, `test` and `e2e` for each key you removed. `npm run typecheck` finds most; `npm run check:dead` finds exports nobody uses.
2. Browser tests read their words from the content files, and a test holds them to it: never write a new line out in a test. A step that looked for a cut line goes, or looks for what is there now.
3. `npm run gen` is needed only if it changes a file. `src/config/words.json` holds the site's words and the messages, not the app's: if it changes, you have touched something outside this row.
4. Say in the pull request: rows changed, cut, waiting and not found. The four add up to 277.

One pull request, a commit for each content file.

## Not in scope

- Any line not in the list, however long.
- WhatsApp messages, the consent lines (`profile.referralCards.line`, `booking.pay.remind`), the terms, the privacy policy, safety lines, GST and claims.
- Buttons, order, sizes or a sentence moved to another place. Changes 1, 2, 12, 13 and 15.
- The website.

## Done when

- Every row is changed, cut, waiting (eight) or listed as not found.
- At 390 px and at 130% text, each screen in the list is pictured before and after: no empty row, no doubled rule, nothing moved but up.
- The site's build is the same as before (`node scripts/build/dist-hash.ts --out` before, `--compare` after).

**Checks by name**

- `test/node/apps/app/client-copy.test.ts`, `app-content.test.ts`, `app-alert-words.test.ts`, `app-help-line.test.ts`, `app-no-figures.test.ts`
- `test/node/front-ends/app-consent-lines.test.ts`, `app-next-visit-words.test.ts`, `app-add-on-words.test.ts`, `app-one-visit-words.test.ts`, `sent-words.test.ts`, `css-module-classes.test.ts`
- `test/node/architecture/copy-typography.test.ts`, `copy-lint.test.ts`, `client-glossary.test.ts`, `they-not-he.test.ts`
- `test/node/tooling/e2e-copy.test.ts`, `test/node/words/words-catalogue.test.ts`
- The `e2e/app/` tests of each screen touched, after `npm run build:app -- --env local`.
- New, in `test/node/apps/app/app-alert-words.test.ts`: an alert with no line has a title and a page.

## Questions asked

1. Are the new words right? **Answer:** "Approve all the words"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A cut that would leave a control or a page with no name: leave the line, and list it in the pull request.
- A row whose new words are untrue of what the code does today: leave the line, and list it.
- Words that are neither today's nor in the list: write none.
