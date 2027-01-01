# Customer app: Rewards, photos, visits and issues

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 35
- **Area:** app
- **Size:** M. One pull request, in two groups of commits (a: Rewards; then b: photos, visits and issues)
- **Needs first:** 31 Customer app, Frame
- **May change what a person sees:**
  - Change 15, Rewards: "How it works" and its three steps go. The first line of the page says it.

## Means

Rewards, Photos, Visits and Issues use the same cards, rows, buttons and pictures as the rest of the app. Nothing on them is drawn by hand. Each keeps today's blocks and order, but for the one that goes.

## Now

Paths are under `apps/app/src/` unless they start with `packages/`. Lines are today's. The audit lists one place, `places/35.md`. These folders were read for the rest. None is fixed yet, apart from what rows 11 to 19 and 31 move.

| Folder                                    | Drawn by hand                                                                                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `refer/ReferScreen.tsx`                   | The navy card and its two figures `:37-62`. The bordered picture of the invite, with "Change the picture" as bare words `:163-184`. "How it works" `:187-200`        |
| `refer/TrackerScreen.tsx`                 | Its own month names `:25-29`. A boxed question to switch the photo card off `:32-96`. Two figures at 34 px and a list of friends `:99-131`. An empty page `:134-143` |
| `refer/ShareSteps.tsx`                    | The picture cards `:44-58`, a head of its own `:65-70`, the consent sheet `:112-155`, the chat bubble `:159-174`, a failure box `:190-203`                           |
| `refer/` styles                           | About 140 look declarations, the most of any folder. Classes used nowhere: `creditLabel`, `creditExpiry`, `actions`, `lines`, `bullet`                               |
| `photos/PhotoCompare.tsx`                 | The date tags on the two pictures `:62`                                                                                                                              |
| `photos/PhotoRow.tsx`, `PhotosScreen.tsx` | The picture tile, its "tap to load again", its empty blocks, and a loading of its own (`PhotosScreen.tsx:26`)                                                        |
| `photos/PhotoSheet.tsx`                   | Its title at 16 px `:87`                                                                                                                                             |
| `issues/RaisePhotos.tsx`                  | The picked pictures and their cross `:64-77`                                                                                                                         |
| `issues/RaiseVisit.tsx`                   | Appears late, once the visits are read `:17`                                                                                                                         |
| `issues/IssueScreen.tsx`                  | A missing issue is one bare line, with no way back `:97`                                                                                                             |
| `visits/VisitScreen.tsx`                  | The missed visit's notice `:98-109`, the ticked list of what was done `:243`, the document buttons `:78`, `:282`                                                     |
| `visits/VisitsScreen.tsx`                 | The date square `:42-50`, the record's card `:142-173`, two empty lines `:201`, `:247`                                                                               |

**Drawings**

- `D-rewards`: the order, the card, the ways to send, the friend's picture, the terms last.
- `S-moves`, "Rewards": the page without the three steps.
- `D-photos`: pickers, compare, tags, pills, thumbnails.
- `D-report`: pills, box, photo tray, visits, foot.
- `D-visits`, `D-visit`: the bar, the rows, the documents, the stars.

**Start from**

`refer/ReferScreen.tsx`, `TrackerScreen.tsx`, `ShareSteps.tsx`, `content/refer.ts:25-130`; then `photos/PhotoCompare.tsx`, `PhotoRow.tsx`, `PhotoSheet.tsx`; `issues/RaiseScreen.tsx:66-145`, `RaisePhotos.tsx`, `IssueActions.tsx`; `visits/VisitScreen.tsx`, `VisitsScreen.tsx`.

## Change

### Part a: Rewards

1. **"How it works" goes (change 15).** Delete `HowItWorks`, and `refer.how` and `fittedStepOf` in `content/refer.ts` (`:32-41`, `:97-101`). "Offer terms" stays where it is, last on the page, as underlined words to the site in a new tab. These are the rows ticket 3 left for this one (`:33`, `:98` and `:101`). `packages/ui/NumberedSteps.tsx` stays.
2. **The navy card.** Row 18's `Card look="ink"`. The promise is its title, in `section`, white. Under a hairline, two figures side by side, in `figure`, `--gilt` as today, with today's words beneath in `caption`.
3. **Ways to send.** "Invite on WhatsApp" is the main button, `size="action"`, with WhatsApp's mark. "Copy link" and "Other apps" stand beneath it, side by side, `variant="secondary"`. Copying keeps the button's words, and row 31's message says "Link copied".
4. **What your friend sees.** A `Card`. The picture is row 19's `Photo`, with today's words beneath it. "Change the picture" is `variant="secondary"`, full width, in the same place.
5. **Friends fitted.** `ListRow`s in a `Card`, here and on "Who has been fitted". Row 9 has moved the tracker's month to `listMonth`; if `MONTHS` or `monthName` is left, delete it. Its two figures are `StatTile`s. "See who has been fitted" is a full-width `ButtonLink variant="secondary"`, 48 px, in the same place.
6. **Nobody fitted yet.** The shared `EmptyState`, with today's words and today's button.
7. **Switch off your photo card.** A boxed button, 48 px, in the same place. It goes at once, with no question, as the switch in Privacy does. The message says the first sentence of `revoke.body` as row 3 left it, "Your link shows the Mane Man example card instead." No Undo: switching on needs its line read first. A failure is row 15's `Refusal`, above the button. Delete the panel and the words only it used (`revoke.title`, `yes`, `no`).
8. **The share sheet** (`ShareSheet.tsx`, `ShareSteps.tsx`).
   - One whole-screen sheet: row 12's `Sheet` with its `title`, one cross at the top right, Back only where there is a step to go back to.
   - The two pictures to pick from are row 14's `ChoiceCard look="picture"`.
   - The consent is `frame/PhotoConsent.tsx`, the part row 34 made, with this sheet's words: "Use the Mane Man example card" on the left, "Allow for referral cards" on the right, stacked if they do not fit side by side. If row 34 has not landed, make the part here: it shows `profile.referralCards.line` and its link every time, and passes on what was pressed.
   - While a card is made, the main button is busy and today's line is read out.
   - The chat is row 19's `Bubble` with `preview`. Send on WhatsApp stays gold, once on the screen. A failure is `Refusal` above the buttons, with today's "Try again" as a boxed button.
9. **Clear out.** Delete the five unused classes, and every look in `refer.module.css`, `refer-screen.module.css` and `share-steps.module.css` that a shared part now sets.

### Part b: photos, visits and issues

10. **Compare** (`PhotoCompare.tsx`). The two pickers are row 13's `Select look="card"`. The pictures stand in row 19's `Compare`, as large as today, each a `Photo` with a `PhotoLabel`. The angles are row 14's `ToggleGroup`. The line about who sees them stays.
11. **Every visit.** Each visit's five pictures are row 19's `Photo`, `shape="3/4"`, `corner="small"`, `small`, 58 px wide, in a `Card`. One that did not load loads again on a press. `PhotosLoading` becomes row 15's shaped loading.
12. **One photo** (`PhotoSheet.tsx`). `Sheet` with its `title`, the picture whole (`Photo shape="own"`), and Download as the `foot`'s one button. Row 1 has taken the "saved" line out. The try-on's pictures use the same parts (`TryOnGroup.tsx`).
13. **Report an issue** (`RaiseScreen.tsx`). Same four questions, same order, each in a `Card`.
    - What it's about: row 14's `ToggleGroup`, in rows that wrap.
    - What's happening: row 13's `TextArea` with `count`.
    - Photos: row 19's `PhotoTray`, with today's limit and words ("Remove photo 1").
    - Linked visit: row 13's `Radio` rows in one `Card`, which holds its place while the visits load.
    - The foot: row 18's `ActionBar` with the main button, "Send report" (row 3's). Row 31 has made it live and marked what is missing.
14. **An issue** (`IssueScreen.tsx`, `IssueActions.tsx`). The log is row 19's `Timeline` with `items`. "Add a photo" is `variant="secondary"`. The box for an update stays on the page, with its two buttons, 52 px. "It's sorted" goes at once, and row 15's message says it in today's log words, "You marked it sorted". No Undo: opening it again needs words. A missing issue keeps today's line, in `EmptyState`, and the head's arrow goes to the list of issues.
15. **Visits** (`VisitsScreen.tsx`). `Segmented`, all three on one row. Rows are `ListRow`; the date square is row 18's `LeadMark` with `day`. The record is a `Card` with row 17's `DescriptionList`. Both empty lines are `EmptyState`, small, with today's words.
16. **A past visit** (`VisitScreen.tsx`). Same blocks, same order.
    - Missed: row 15's `Notice`, `tone="bad"`, with row 3's words.
    - What was done: row 19's `NumberedSteps` with `mark="tick"`.
    - Receipt and invoice: `ListRow`s with a document icon, a spinner while one opens, and no chevron.
    - "The fit isn't right" beside the guarantee goes to a page: underlined words.
    - "Report an issue with this visit" is a full-width `ButtonLink variant="secondary"`, 48 px, in the same place.
    - Stars: row 14's `StarRating`. One tap sends, as today. Thanks stays beneath them.
    - Dispute this charge is `variant="secondary"` and opens today's sheet.
17. **Clear out** the looks set by hand in `photos/`, `visits/` and `issues/`.

## Not in scope

- Moving the update box on an issue into a sheet, or any block to another place.
- The invite's own words, its picture, or what an invite earns.
- The words of the photo line (`2026-12-23-design-01c-photo-notice.md`) and of the consent.
- Notifications and the hair questions: rows 31 and 14.
- The site's invite page: row 40.

## Done when

- Rewards shows no "How it works", and every other block stands where it did.
- `grep -rn "fittedStepOf\|HowItWorks\|monthName" apps/app/src` finds nothing.
- The photo permission is one part, used in Privacy and in the share sheet.
- Beside today's pages at 390 and 1440 px, only the parts and change 15 differ. Before and after pictures of the five drawings' screens and the share sheet's steps are in the pull request.
- At 130% text nothing is cut on any of them.

**Checks by name**

- Part a, update: `e2e/app/refer.e2e.ts` (it reads "How it works" and the boxed question); `test/node/front-ends/app-next-visit-words.test.ts` (its "how an invite works" block goes), `app-referral-card.test.ts`, `app-invite-share.test.ts`, `app-consent-lines.test.ts`; `test/node/apps/app/app-invite-preview.test.ts`; `test/node/architecture/consent-writers.test.ts`, `gold.test.ts`.
- Part b, update: `e2e/app/issues.e2e.ts`, `rating.e2e.ts`, `no-show-dispute.e2e.ts`, `fitted.e2e.ts`, `fitted-records.e2e.ts`, `try-on.e2e.ts`; `test/dom/app-refused-look.test.ts`; `test/node/front-ends/app-documents.test.ts`, `app-upcoming.test.ts`.
- New in `refer.e2e.ts`: switching the photo card off sends one request and shows the message; the consent's line is on the screen before anything is agreed to.
- New in `issues.e2e.ts`: a missing issue's arrow goes to the list; a picked photo is taken out by its cross at 48 px.
- The count of look declarations (row 7's guard) falls in `refer` from about 140 to under 30, and in `photos`, `issues` and `visits` together from about 133 to under 40.
- Run `npm run gen` after the words go. `npm run check:dead` finds no word or class left over.

## Questions asked

1. Change 15, as this ticket gives it? **Answer:** "Keep all of it"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
