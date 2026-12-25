# One button, one icon button, one link

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 11
- **Area:** packages, with the callers in the client app, the technician app, the console and the site
- **Size:** L. One pull request, in three groups of commits (a, b, c), in that order
- **Needs first:** 10 (the library's page), and through it 7 (colours, corners, sizes, speed) and 8 (text styles)
- **May change what a person sees:** Looks and behaviour only. No layout change. Buttons stay where they are; in a pair, Cancel moves to the left of the main button.

## Means

Everything you press to do something is a button with a box, and it answers the moment it is touched. A page's or a drawer's main button says what it does in words. Underlined words only go to another page.

## Now

- **Twelve looks** in `packages/ui/Button.tsx:16-41` and four sizes (`:49`). Uses, `Button` and its kin: site 25, client app 94, technician app 78, console 275, library 30.
- **A press fades in over 300 ms** (`button.module.css:28-31`). Busy only dims (`:44-46`).
- **The console hides every worded button** behind its icon, Save included (`Button.tsx:110`; `IconActions` in `icon-actions.ts`, turned on in `apps/ops/src/main.tsx`). `test/node/architecture/console-action-icons.test.ts` holds that.
- **Wrappers that repeat it:** `SubmitButton` (40), `CancelButton` (68), `IconLink` (3), `ActionContent`, `DocumentLink`.
- **`IconButton`** has no pressed look, no hover, no busy and no tip.
- **`TextButton` is a button drawn as bare words:** client app 18, technician app 28, site 11, console 71, library 7. On the console 24 of them are icons; about 40 are a record's name in a list.
- **Icons:** one act has several, and one icon several acts. Line weight thins as an icon shrinks (`Icon.tsx:35`).
- **`Spinner`** is one size, 40 px, used once.

All 56 places: `places/11.md`.

**Drawings**

- **P-b1:** every look, size and state above, the icons, tips and links. **C-dark:** gold as the console's dark main button.
- **C-client, C-ctabs, C-nine:** a page's and a drawer's main button in words, the rest as icons. **D-home, E-job:** the two apps.

**Start from**

1. `packages/ui/Button.tsx`, `button.module.css`, `icon-actions.ts`, `base.css:38-60`.
2. `IconButton.tsx`, `IconLink.tsx`, `TextLink.tsx`, `CancelButton.tsx`, `DrawerButton.tsx`, `ActionTips.tsx`, `HoldButton.tsx`, `Shutter.tsx`, `Toolbar.tsx`, `Icon.tsx`, `Spinner.tsx`, all in `packages/ui`.
3. `packages/brand/icons.ts:1-20`, `action-icons.ts`.
4. `test/node/architecture/console-action-icons.test.ts`.

## Change

### Part a: the library

Keep the old names until part c has moved every caller, then take them out.

1. **`Button`.** Props: `variant`, `size`, `tone`, `icon`, `busy`, `busyLabel` (new), `words` (new), `settling`, and a button's own. `ButtonLink` takes the same less the busy ones, and `to` (new) for a page of the app.

   | `variant`         | Look                                                                                                             | Folds in                                       |
   | ----------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
   | `primary`         | `--ui-strong`, `--ui-on-strong`; pressed `--ui-strong-pressed`; not usable `--ui-shade` with `--ui-text-muted`   | `primary`                                      |
   | `secondary` (new) | `--ui-quiet`, `--ui-text`; pressed `--ui-pressed`; `tone="danger"` has `--status-error` words                    | `outline`, `quiet`, `danger`, `dangerQuiet`    |
   | `gold`            | `#c9a363`, navy words; pressed `#b08b4b`; not usable 50%                                                         | `gold`, `goldOnNavy`, `light`                  |
   | `onNavy` (new)    | clear, a 1 px edge `rgba(253, 253, 251, 0.55)`, white words; pressed `rgba(253, 253, 251, 0.16)`; not usable 50% | `outlineOnInk`, `outlineOnNavy`, `dangerOnInk` |
   | `destructive`     | `#b42318`, white; pressed `#8e1b12`                                                                              | `destructive`                                  |

   | `size`                       | Height                                                                       | Words                              | Sides          |
   | ---------------------------- | ---------------------------------------------------------------------------- | ---------------------------------- | -------------- |
   | `action`                     | `--action-height`: 52, 56 technician, 40 console, 48 console on a phone      | 16/20 at 600; console 14/20        | 24; console 16 |
   | `control`, the default       | `--control-height`                                                           | the same                           | the same       |
   | `small` (takes `compact` in) | `--small-height`: 44, 48 technician, 32 console; each 48 to touch on a phone | 15/20 at 600; console 13/18 at 500 | 16; console 12 |

   Corner `--radius-control`. Gap 8 px, icon 18 px. Words wrap onto two lines, with 8 px above and beneath, and are never cut. A control drawn under 48 px gets a 48 px finger's area with `::after` on a touch screen.

2. **A press** changes the fill at once: no `transition` on `:active`. The way back takes `--duration-quick`. A pointer resting on it takes the pressed fill at half strength (`color-mix`).
3. **Busy.** A second press does nothing from the first moment, and `aria-busy` is set. After 150 ms the 18 px spinner stands before `busyLabel`, or before the same words where none is given. The fill stays. The width is that of the longer of the two from the start: both labels share one grid cell and the one not showing is `visibility: hidden`.
4. **Words or an icon** is one rule inside `Button`. Under `IconActions` a button with an `icon` is its icon and a tip, except: `primary`, `gold` and `destructive`, `CancelButton`, `BackButton`, and any with `words`. Those show their words and no icon. Elsewhere words always show.
5. **`IconButton`.** Props: `d`, `label`, `size` (`"md"` 48 px, console 40 and 48 on a phone; `"small"` console 32), `to` or `href`, `newTab`, `count`, `busy`, `edged` until row 13. Corner 10. Clear at rest, `--ui-tint` under a pointer, `--ui-pressed` when pressed, a 22 px spinner in the icon's place when busy. `count`: a pill 18 px high at the top right, 2 px in, `#b42318`, white 11/18 at 600, "99+" past 99. `label` is its name with the count, and its tip on every surface with a pointer. `IconLink` goes.
6. **`TextLink`** goes to a page, and nothing else. Navy, underlined, 4 px beneath, 500. In a table's or list's row: no underline until pointed at, and its press area is the row's full height. `newTab` draws the arrow-out icon, 16 px, after the words, and says "opens in a new tab". Tones: `plain`, `muted`, `onNavy`. An app's own link is `TextLink to=`.
7. **`TextButton`** stays for one job until row 16: a record's name in a list that opens its drawer. Nothing else may use it.
8. **`SubmitButton` goes:** `<Button type="submit" variant="primary" busyLabel=…>`. **`CancelButton`** and **`BackButton`** keep their props, are `secondary`, always in words, and `narrow` goes. In a drawer the one cross is the drawer's own: a drawer that only shows has no Cancel; one with typing or a question has it in words at the foot.
9. **`DrawerButton`** passes `variant`, `size` and `words` through and is announced with `aria-haspopup="dialog"`, not `aria-expanded`. Focus comes back to it once the drawer has gone.
10. **`ActionContent` goes** into step 4. **`DocumentLink` goes** (unused). **`DocumentButton`** keeps its place and gets the pressed and busy looks of a button; row 16 makes it a row.
11. **`Spinner`.** `size`: `"sm"` 18, `"md"` 22, `"lg"` 40. A ring of 2 px (3 at 40), three quarters drawn, one turn in `--duration-spin`. It shows after 150 ms. Less motion: row 7's fade.
12. **`Icon`.** Sizes in `packages/brand/icons.ts:7`: 16, 18, 22, 24, 28. The line keeps one weight to the eye: `strokeWidth` 2, 2, 1.8, 1.6, 1.4. `weight` and `ICON_STROKES.heavy` go. No path changes.
13. **`ActionTips`.** Navy, corner 8, 6 × 10 px inside, 12/16 at 500, 6 px away, a 160 ms fade. 350 ms for the first; its neighbours at once within 500 ms of leaving one. It reads `IconButton` too. A button with `aria-keyshortcuts` shows its keys after the name.
14. **`HoldButton`.** 72 px high, corner 14. At rest `#fbefec` with `#b42318` words. Held: `#8e1b12`, `#b42318` sweeping across it, and a count of 3, 2, 1 drawn at the right, hidden from a screen reader. Let go early, the sweep drains back in 160 ms. New props `busy`, `disabled` and `onTick(secondsLeft)`; `frame/Safety.tsx` calls `buzz()` in it. The words stay exactly as they are today, let go early too.
15. **`Shutter`.** One, round: 72 px, a 4 px white ring, 56 px white inside; pressed `#c5cdd9` at once; `saving` (new) the white ring three quarters drawn and turning; not usable 35%. `PhotoCapture.tsx:133` uses it, and `photo-capture.module.css:172-193` goes.
16. **`Toolbar`.** `onClear` (new) draws Clear at its end when given; `ClearButton` goes; its focus rule moves with it. Filters on a phone stay as `apps/ops/src/lib/ListNarrowing.tsx` draws them today.
17. **One verb, one icon**, in `packages/brand/action-icons.ts`: `VERBS` (new), a table from a verb to its icon. Two verbs never share one; words for the same act (delete, remove) count as one verb.

    | Icon                 | Verb                  | Icon              | Verb              |
    | -------------------- | --------------------- | ----------------- | ----------------- |
    | `plus`               | add                   | `pencil`          | change            |
    | `trash`              | delete, remove        | `userX`           | take a person out |
    | `circleCheck`        | approve               | `circleX`         | decline           |
    | `check`              | done                  | `x`               | close, clear      |
    | `calendarPlus`       | book                  | `calendarSync`    | move a visit      |
    | `calendarX`          | cancel a visit        | `fileX`           | cancel an order   |
    | `send`               | send                  | `userCheck`       | assign            |
    | `phone`              | call                  | `phoneOutgoing`   | log a call        |
    | `undo2`              | undo                  | `archiveArrowUp`  | put back, restore |
    | `archive`            | retire                | `refreshCw`       | try again         |
    | `download`, `upload` | download, upload      | `printer`, `copy` | print, copy       |
    | `banknoteArrowDown`  | refund                | `handCoins`       | record a payment  |
    | `power`, `powerOff`  | switch on, switch off | `eye`, `eyeOff`   | show, hide        |
    | `alarmClock`         | snooze                | `package`         | issue             |
    | `packageCheck`       | receive               | `packageX`        | return            |
    | `arrowUpRight`       | opens a new tab       | `ellipsis`        | more              |

    A verb not here (withdraw, publish, claim, mark sent, keep, erase, uphold, release, close a case, review) passes `words`. An icon used once for its own act may be added with its verb.

### Part b: the console

18. **Looks.** `outline` (137) and `quiet` become `secondary`; `danger` becomes `secondary` with `tone="danger"`; `compact` becomes `small`. The page's main button (`DrawerButton primary`, `Button primary`) and each drawer's Save show their words, with today's label. One `primary` a page, one a drawer.
19. **Order.** In every `FormActions`, Cancel or No is first and the main button last, in the markup, so the keyboard meets them in that order. 62 `CancelButton` uses.
20. **Icons** from `VERBS`, as listed under "Same verb, different icon", "Same icon, different verbs" and "Same verb, different look" in the places. Confirming an act takes the look of the act: a decline is `secondary` until its last press, which is `destructive` only when it cannot be undone.
21. **`TextButton` with an icon** (24, in `tasks/`, `prices/PriceRow.tsx:218`, `areas/Chosen.tsx:178`, `clients/`, `lib/ItemLine.tsx:76`) becomes `IconButton size="small"`. With words that act, `Button size="small"`: `dispatch/Grid.tsx:340`, `dispatch/PhoneWeek.tsx:32`, `marketing/Brought.tsx:130`.
22. **Hand-drawn links** become `TextLink`: `.foundName` (`clients.module.css:146`), `.settleOn` (`deletions-screen.module.css:8`), `.person` (`referrals.module.css:28`), `.decide` (`tasks.module.css:57`), `.show` (`technician-leave.module.css:23`), `.back` (`technicians.module.css:65`), `.named` (`areas.module.css:172`).
23. **A decision** that takes the place of 0316: the main button in words, the rest icons with their names, one icon a verb. Run `npm run adr-index`.

### Part c: both apps, the site, and the old names out

24. **Bare words get a box**, in the same place with the same words: `Button variant="secondary" size="small"`. Client app: all 18 `TextButton`s. Technician app: all 28. Library: `AddressFields.tsx:110`, `DateRangePanel.tsx:149`, `TimeGrid.tsx:72`; with an icon, `EditableRow.tsx:202`, `SelectionBar.tsx:34`, `TableTools.tsx:398`.
25. **One icon a thing** in the client app: a receipt or invoice `receipt`, an issue `flag`, a concern `messageCircle`, the hair questions `listChecks`, free visits `gift`. Files are in the places.
26. **The site** changes names only: `goldOnNavy` to `gold`, `outline` to `secondary`, `outlineOnNavy` to `onNavy`. Its 11 `TextButton`s and 60 borrowed looks wait for rows 40 and 41.
27. **Delete** the old variants, `compact`, `narrow`, and each export folded above. `buttonLook`, `textLinkLook` and `iconButtonLook` stay for the site and routed links until row 42, with the new names.

Trap: rule and drawing names never go in code or comments.

## Not in scope

- What a button with something missing does (it stays live and marks the gap): row 15, `useMissing`. Leave today's `disabled` where it is.
- The foot bar and its place: row 18. Which acts ask first: row 20.
- Filters behind one button on a phone, where a list has none today.
- Safety words: the SOS says what it says today, and "Not sent" when it is let go early, though drawn, is not built. `apps/ops/src/flows/`: change only a name that would stop it building.

## Done when

- On the library's page every control shows its pressed look in the same frame as the touch.
- At 390 px everything you press is 48 px or more to a finger, on all four. At 320 px with text at 130% no label is cut.
- On the console, "Add a client", "Save" and "Cancel" are words, and every icon says its name on hover and on focus.
- `grep -rnE "SubmitButton|IconLink|ActionContent|outlineOn|dangerQuiet|goldOnNavy" packages apps site/src --include=*.tsx --include=*.astro` finds nothing outside `flows/`.

**Checks by name**

- Update: `test/dom/ui-button.test.ts`, `ui-button-looks.test.ts`, `test/node/architecture/gold.test.ts`, `shared-controls.test.ts`, `test/node/packages/brand-package.test.ts`, `test/node/front-ends/ui-readme.test.ts`, `test/node/apps/tech/tech-contrast.test.ts`, `e2e/ops/action-tips.e2e.ts`.
- `console-action-icons.test.ts` changes its rule: a main button shows words; any other names an icon from `VERBS` or passes `words`; its list keeps record names only.
- (new) `brand-verbs.test.ts` in `test/node/packages/`: no icon serves two verbs, on any surface.
- (new) `bare-words.test.ts` in `test/node/architecture/`: the count of `TextButton`, by surface. Only record names on the console and the site's 11 are left; it may only fall.
- (new) in `ui-button.test.ts`: a busy button keeps its width, sends once, and says its busy words.
- Pictures: `npm run kit:pictures`, the buttons group and every group that holds a button.

## Questions asked

1. What carries the words? **Answer:** "Words on the main button"
2. May a button be bare words? **Answer:** "Is there no rule that it has to be a button"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- A button whose words push another control to a new line at 390 or 1440 px is such a thing.
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label. That is expected.
