# One set of colours, corners, sizes and speeds

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 7
- **Area:** packages, with the look files of the site, the client app, the technician app and the console
- **Size:** L. One pull request, in four groups of commits (a, b, c, d), in that order
- **Needs first:** 6 (the written rules)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

All four surfaces read their colours, corners, sizes and speeds from one file. A button, a box, a card and a warning look the same wherever they stand, and the console has a light and a dark set of the same names. No screen types a colour or a corner of its own.

## Now

- **The shared file already exists.** `packages/brand/tokens.css` holds the palette (17-110), spaces (161-175), sizes (178-194), motion (198-206) and the roles screens draw in (241-313). `packages/ui/base.css:38-369` holds 225 settings for the shared parts.
- **Its defaults are the old paper look.** Every surface then overrides it: `apps/ops/src/styles/tokens.css` and `theme.css`, `apps/tech/src/styles/look.css`, `apps/app/src/styles/look.css`, `site/src/styles/tokens-site.css`.
- **Corners.** 0 on the site (`tokens-site.css:171-172`) and in the client app (`look.css:49-50`), 4 and 2 in the technician app (`look.css:65-66`), 6 on the console (`tokens.css:258-259`). A card and a field share one role, `--ui-radius-box`.
- **Three reds.** `--error-on-paper` (54), `--error` (71), `--red-700` (85). On the console a warning and an error are the same red (`tokens.css:228-229`).
- **Two whites.** `--white` (50) and `--white-000` (64).
- **Speeds.** 300 ms for a press, 420 ms for a panel, 160 ms for a message. With less motion asked for, everything stops, the spinner too (`base.css:422-428`).
- **The dark theme** is written twice in `theme.css` (9-83 and 85-161), once for a choice and once for the computer's.
- **The drawer's title** has a dark rule under it (`drawer.module.css:85`); a panel's is a hairline (`panel.module.css:39`).
- **Seventeen site names nobody uses** in `tokens-site.css`: `--fs-h1`, `--fs-h2`, `--fs-h3`, `--fs-lead`, `--fs-body`, `--space-2xs`, `--space-xs`, `--space-s`, `--space-m`, `--space-l`, `--space-xl`, `--space-2xl`, `--space-3xl`, `--split-min`, `--split-min-mid`, `--measure-closing`, `--column-min-narrow`.

All 35 places: `places/07.md`.

**Drawings**

- **A-Parts:** colours, corners, the four states. **P-b1, P-b3:** heights of buttons and boxes.
- **C-dark:** the dark column. It is silent on red, amber, blue and their washes; today's values stand and are in the tables.

**Start from**

1. `packages/brand/tokens.css:1-313`, `packages/ui/base.css:1-430`.
2. `apps/ops/src/styles/tokens.css`, `theme.css`, `global.css:21-63`.
3. `apps/tech/src/styles/look.css`, `apps/app/src/styles/look.css`, `site/src/styles/tokens-site.css:100-210`.
4. `test/node/raw-values.ts`, `test/node/contrast.ts`.

## Change

### Part a: the set, in `packages/brand/tokens.css` and `packages/ui`

1. **Colour roles.** Keep today's names. Set these light values as the defaults. The dark column is part b's.

   | Role                                              | Light                                                                  | Dark (console)                                    | For                                                    |
   | ------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------ |
   | `--ui-ground`                                     | `#f1f3f6`                                                              | `#0f1622`                                         | the page                                               |
   | `--ui-raised`                                     | `#ffffff`                                                              | `#182131`                                         | card, sheet, drawer, menu                              |
   | `--ui-box`                                        | `#ffffff`                                                              | `#182131`                                         | a field's box                                          |
   | `--ui-tint`                                       | `#f1f3f6`                                                              | `#222d3f`                                         | a quiet fill inside a card, a pointer resting on a row |
   | `--ui-pressed` (new)                              | `#dde2ea`                                                              | `#2b3648`                                         | a quiet thing pressed, the current tab's pill          |
   | `--ui-shade`, `--ui-box-off`                      | `#eef0f2`                                                              | `#222d3f`                                         | not usable, a placeholder                              |
   | `--ui-text`                                       | `#1f2328`                                                              | `#e8ebf0`                                         | words                                                  |
   | `--ui-title` (new)                                | `#16233a`                                                              | `#f4f6f9`                                         | titles                                                 |
   | `--ui-text-muted`, `-soft`, `-quiet`, `--ui-hint` | `#5f6670`                                                              | `#a3adbc`                                         | words beneath words                                    |
   | `--ui-line`                                       | `#d9dce1`                                                              | `#2b3648`                                         | hairlines                                              |
   | `--ui-line-control`                               | `#858c96`                                                              | `#6b778a`                                         | a control's edge                                       |
   | `--ui-strong`                                     | `#16233a`                                                              | `#c9a363`                                         | main button, what is chosen                            |
   | `--ui-on-strong`                                  | `#ffffff`                                                              | `#16233a`                                         | words on it                                            |
   | `--ui-strong-pressed`                             | `#33435f`                                                              | `#b08b4b`                                         | it, pressed                                            |
   | `--scrim` (new)                                   | `rgba(11, 18, 32, 0.36)`                                               | `rgba(5, 8, 15, 0.6)`                             | behind a sheet, drawer or search                       |
   | `--shadow-float` (new)                            | `0 0 0 1px rgba(22, 35, 58, 0.08), 0 12px 32px rgba(11, 18, 32, 0.16)` | the same with `rgba(0, 0, 0, 0.5)` for the second | menu, message                                          |

   The drawings' edge is `#8c939e`. That is 2.8:1 on the grey page, and `ops-theme-contrast.test.ts` asks for 3:1. `#858c96` is 3.05:1. Use it on every surface.

2. **State roles**, words and wash. Gold is never a state.

   | State                    | Words                        | Wash                                    | Dark words | Dark wash |
   | ------------------------ | ---------------------------- | --------------------------------------- | ---------- | --------- |
   | wrong, late, failed, out | `--status-error` `#b42318`   | `--status-error-wash` (new) `#fbefec`   | `#f08b73`  | `#3a1d17` |
   | waiting, low             | `--status-warning` `#7a5b24` | `--status-warning-wash` (new) `#f7f1e4` | `#d8b271`  | `#33291a` |
   | done, paid, saved        | `--status-done` `#2f6b4f`    | `--status-done-wash` (new) `#e8f3ec`    | `#86d0a4`  | `#1b3527` |
   | nothing to do            | `--status-note` `#4b525c`    | `--status-note-wash` (new) `#eef0f2`    | `#a3adbc`  | `#222d3f` |

   `--status-saved` points at `--status-done`; `--status-attention` and `--ui-attention` at `--status-warning`; `--ui-error` at `--status-error`.

3. **Two grounds.** Add `[data-ground="card"]` (new) beside `[data-ground="ink"]`. It sets one role, `--ui-quiet` (new): the fill of a quiet button. On the page it is `var(--ui-raised)`; inside a card it is `var(--ui-tint)`. `Panel`, `Sheet`, `Drawer`, `Popover` and `Dialog` put the attribute on their own box. On `[data-ground="ink"]`: words `#ffffff`, edge `rgba(253, 253, 251, 0.55)`, main button `--gilt` with navy words, pressed `#b08b4b`.
4. **Corners** (new), and nothing else: `--radius-control: 10px` (buttons, fields, chips you pick), `--radius-card: 14px` (cards, rows' cards, pictures, messages), `--radius-sheet: var(--sp-20)` (sheets, drawers, menus' big panels), `--radius-pill: 999px` (filters, states, counts, bars), `--radius-inner: var(--sp-8)` (a menu's row, a segment inside its track), `--radius-tick: 6px`. A circle stays `50%`. Delete `--ui-radius-button` and `--ui-radius-box`. In `packages/ui` they are used 17 and 41 times: every `--ui-radius-button` becomes `--radius-control`; each `--ui-radius-box` becomes `--radius-control` on a field, chip, key or tick label and `--radius-card` on a panel, tile, card, notice or picture.
5. **Heights** (`base.css`, each a setting of the app that differs).

   | Setting                           | Site | Client app | Technician app | Console, desk | Console, phone |
   | --------------------------------- | ---- | ---------- | -------------- | ------------- | -------------- |
   | `--action-height` main button     | 52   | 52         | 56             | 40            | 48             |
   | `--control-height` any other      | 48   | 48         | 48             | 40            | 48             |
   | `--small-height` in a row or card | 44   | 44         | 48             | 32            | 44             |
   | `--field-height`                  | 52   | 52         | 56             | 40            | 48             |

   Add `--touch: var(--sp-48)` (new), the least area a finger gets; a control drawn lower reaches it with `::after`. `--compact-height` goes: compact becomes small. `--btn-client`, `--btn-lg`, `--btn-md` stay as the scale's steps.

6. **Speeds.** `--duration-quick: 160ms` (a colour, a fade, a message), `--duration-travel: 240ms` (a sheet, a drawer, a menu, in and out). Delete `--duration-toast`; its users take `--duration-quick`. A press has no duration. `--ease-house`, `--duration-hold`, `--duration-spin`, `--duration-phrase` stay. `--sheet-scrim` becomes `--scrim`. The drawings give no milliseconds; these are the numbers rows 11, 12 and 15 use.
7. **Less motion.** Replace the block at `base.css:422-428`: transitions and animations are off, except those that name `mm-fade` (new, opacity only, `--duration-quick`), which a sheet, drawer, menu and message use instead of a slide. A spinner stops turning and fades between 100% and 40% over 1200 ms.
8. **Focus and tap.** Ring: `box-shadow: 0 0 0 2px var(--ui-raised), 0 0 0 4px var(--focus-colour)`, `outline: 2px solid transparent` for forced colours. `--focus-colour` is navy in the light set, `#c9a363` in the dark, white on ink. Set `-webkit-tap-highlight-color: rgba(22, 35, 58, 0.08)` on `html`; no surface sets it today.
9. **The palette** keeps only what a role or a picture points at. Merge `--white-000` into `--white`; `--red-700`, `--error`, `--error-on-paper` into one `--red-700: #b42318`; delete every `--paper*`, `--text*`, `--wash-100`, `--brass-text` name once its last user has moved. `--sos-900` stays. The page rule under a drawer's title becomes `var(--hairline) solid var(--ui-line)`.
10. **The guard**, `one-look.test.ts` in `test/node/architecture/` (new). It reads the CSS and the `<style>` blocks of `site/src` and `apps/*/src`, apart from `styles/`, `apps/ops/src/flows/` and the label sheet. It counts two things, by surface and by folder:
    - every declaration of type, colour, border, corner, height or padding (`font*`, `line-height`, `letter-spacing`, `color`, `background*`, `border*`, `box-shadow`, `height`, `min-height`, `padding*`). The audit counted 3,432. Write the numbers you measure.
    - palette names used, and any `border-radius` that is not one of the six corners or `50%`. This ticket ends at 0.

    A count may only fall. The failure prints the folder, the count kept and the count found. Later tickets call it "row 7's guard". The count of palette names reaches 0 with part d, not before.

### Part b: the console

11. `apps/ops/src/styles/tokens.css`: delete every value part a now holds (`--console-*` 13-52, 135, 176-179, 197-201, 228-229, 258-259). Keep widths, table and board settings.
12. `theme.css`: the dark column above, in both blocks, word for word alike. The navigation stays dark in both: ground `#16233a` (dark `#0a0f18`), current `#33435f`, words `#c8d0dc`, group label `#97a3b5`, rule `#2b3950`, count `#4a5870`, urgent count `#b42318` with white.
13. **Read each `tone="warning"`** in `apps/ops/src` (28 places say so in JSX, and others through a value; `flows/` apart). Late, overdue, failed, expired or out of stock becomes `tone="error"`; low, waiting, held or due soon stays `warning` and turns amber. The words do not change.

### Part c: the client app

14. `apps/app/src/styles/look.css` keeps only what differs: `--ui-ground: var(--white)` with a comment that the frame's row removes it, tab bar and column. Its scrim (177-190) goes. Move the app's 363 palette uses to roles, a commit for each folder. A navy card is `data-ground="ink"`.

### Part d: the technician app and the site

15. `apps/tech/src/styles/look.css`: as step 14, still inside `[data-look="light"]`; the camera keeps `#0b1220` and its own chrome. Its notices take the state roles above.
16. `site/src/styles/tokens-site.css`: corners and reds from the set, the 17 unused names deleted, ground white, every other band `--cool-100`. Its secondary button keeps the navy edge it has today: `--ui-quiet-line: var(--ui-strong)` (new, transparent elsewhere).

Trap: the board, rule and drawing names in this ticket never go in code or comments. `no-audit-ids.test.ts` and `no-history.test.ts` fail on them.

## Not in scope

- Type sizes, weights and faces: row 8. How a part answers a press: row 11. How a sheet leaves: row 12.
- The grey page in the two apps. Their cards are not on it yet; rows 31 and 36 take the white override out.
- Moving `data-look` to the page root and the strips under the technician head: row 36.
- Any change of space, order or width. `apps/ops/src/flows/` is not opened; the shared names it reads must still resolve.
- The printed order and the label sheet keep their own ink.

## Done when

- At 390 and 1440 px, on all four, a button's corner is 10, a card's 14, a sheet's and a drawer's 20.
- On the console "Low" is amber and "Out" is red, in the light and the dark.
- Changing `--radius-control` in one file changes every button and box on all four.
- `grep -rn "ui-radius-\|white-000\|error-on-paper\|duration-toast" packages apps site/src --include=*.css` finds nothing.
- `one-look.test.ts` finds no palette name and no typed corner in a screen, and the pull request gives the count of look declarations before and after.

**Checks by name**

- Update: `test/node/packages/brand-package.test.ts`, `test/node/site/site-tokens.test.ts` (its typed values), `test/node/apps/app/app-tokens.test.ts`, `test/node/apps/tech/tech-contrast.test.ts` (corners and edges), `test/node/apps/ops/ops-theme-contrast.test.ts`, `test/node/architecture/gold.test.ts`, `control-edges.test.ts`, `test/dom/ops-theme.test.ts`.
- Must still pass unchanged: `test/node/apps/ops/ops-theme-roles.test.ts`, `test/node/architecture/text-contrast.test.ts`, `test/node/front-ends/token-values.test.ts` (each px value once: `--notice-pad-x`, `--ops-ten`, `--meter-height`, `--site-gap-page-lede`, `--site-gap-paragraph` and `--site-space-6` repeat 14, 10 and 6 and must point at a shared name).
- (new) `one-look.test.ts`: step 10. (new) in `site-tokens.test.ts`: every name in `tokens-site.css` is used.
- (new) in `ops-theme-contrast.test.ts`: each state's words on its wash are 4.5:1 or more in both themes.
- `e2e/a11y.ts`: `atRest` also waits for `document.getAnimations()` to finish, since a fade now runs under less motion.

## Questions asked

1. White cards on grey (A), or lines on white (B)? **Answer:** "Go with A, but don't change the website layout"
2. Which look? **Answer:** "Mane Man, softer corners"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- A screen where the new colour or corner forces a block to move or wrap is such a thing. Colours and corners as the tables give them are approved.
- The change passes 800 lines. CI warns and does not fail; the description says why it is one.
- No path here is in `SENSITIVE_PATHS`.
