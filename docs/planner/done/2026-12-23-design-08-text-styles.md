# Eight text styles, one face

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 8
- **Area:** packages, with the site, both apps and the console
- **Size:** M. One pull request, in two groups of commits (a, then b)
- **Needs first:** 7 (colours, corners, sizes, speed)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Every word is drawn in one of eight styles, all in IBM Plex Sans. A page's title is the same size on every page of an app. When a person makes the text bigger on their phone or in their browser, all of it grows, and nothing is cut.

## Now

- **Names.** `packages/ui/type.ts` has ten styles: `display`, `title-1` to `title-4`, `body-large`, `body`, `label`, `caption`, `figure`. The technician app calls `typeLook` 5 times, the console 15, the library 4, the site and the client app never.
- **Sizes typed in place.** Lines with `font-size` in a stylesheet: site 142, client app 222, technician app 206, console 208, library 231.
- **Pixels.** `--fs-13` to `--fs-56` (`packages/brand/tokens.css:143-158`) are px, so text does not follow the browser's text size.
- **A second face.** `--title-font` is EB Garamond (`packages/ui/base.css:148`). `var(--font-serif)` is also named in the library in `forms.module.css:130, 332`, `check-panel.module.css:18`, `stat-tile.module.css:26`, `initials.module.css:14`, `figure-grid.module.css:30`, `confirm-sheet.module.css:22`, and on the console in `dispatch/move-picker.module.css:9`, `areas/areas.module.css:143`, `clients/clients.module.css:33, 464`, `suppliers/supplier-screen.module.css:47`, `grievances/grievances.module.css:58`, `payments/no-shows.module.css:58`, `payments/disputes.module.css:11`. The console swaps it for Plex on a screen (`styles/tokens.css:268-272`).
- **A title bigger on a phone.** `page-header.module.css` sets 28 px under 600 px wide; the console's own is 24.
- **Small capitals** for labels (`type.module.css` `.label`, `Caps.tsx`, `--caps-*` in `tokens.css:211-214`).
- **Figures that line up** (`tabular-nums`) are switched on line by line: 122 places.

All 50 places: `places/08.md`.

**Drawings**

- **A-Parts:** the eight styles with their sizes, and the console's smaller set.
- **C-client, D-home, E-today:** a page's title, a card's title and a row, each in place.
- **P-b3:** a field's label, 15/21 at 600.

**Start from**

1. `packages/brand/tokens.css:112-158`, `:210-214`.
2. `packages/ui/type.ts`, `type.module.css`, `base.css:140-175`, `:371-393`, `page-header.module.css:20-90`.
3. `apps/ops/src/styles/tokens.css:130-140`, `:262-275`.
4. `test/node/front-ends/type-scale.test.ts`.

## Change

### Part a: the styles, in `packages/brand` and `packages/ui`

1. **Sizes in rem.** `--fs-13: 0.8125rem` and so on through `--fs-56`, each its px over 16. Add `--fs-12: 0.75rem` (new). Names keep their px. Line heights are ratios, so they grow too. In a media query nothing changes.
2. **The eight names** in `type.ts`: `display`, `page`, `section`, `card`, `body`, `secondary`, `caption`, `figure`. `typeLook(style, className)` keeps its signature. The sizes stand in roles a surface may set, `--type-page-size`, `--type-page-line` and the same for each of the eight (new).

   | Style       | For                                                                    | Site                | Client app and technician app | Console | Weight, spacing        |
   | ----------- | ---------------------------------------------------------------------- | ------------------- | ----------------------------- | ------- | ---------------------- |
   | `display`   | the site's opening lines                                               | today's fluid sizes | none                          | none    | 600, -0.02em           |
   | `page`      | one a page: the title                                                  | today's             | 28 / 34                       | 24 / 30 | 600, -0.015em          |
   | `section`   | a part of a page; the title of a screen under a tab, a sheet, a drawer | today's             | 20 / 26                       | 18 / 24 | 600, -0.01em           |
   | `card`      | a card's or a panel's title                                            | 17 / 24             | 17 / 24                       | 15 / 20 | 600                    |
   | `body`      | what is read                                                           | 16 / 24             | 16 / 24                       | 14 / 20 | 400                    |
   | `secondary` | words beneath words                                                    | 15 / 21             | 15 / 21                       | 13 / 18 | 400, muted             |
   | `caption`   | the least: a time, a source, a count                                   | 13 / 18             | 13 / 18                       | 12 / 16 | 400, muted             |
   | `figure`    | the one number a card is about                                         | 28 / 34             | 28 / 34                       | 24 / 30 | 600, -0.01em, lined up |

   Size / line in px at the browser's own text size. Write each line as a ratio: 34/28 is `calc(34 / 28)`. `page`, `section`, `card` and `figure` take `--ui-title`; `secondary` and `caption` take `--ui-text-muted`; `body` takes the colour it stands in.

3. **One helper.** `strong` (new, exported from `type.ts`): weight 600, nothing else. A field's label and a small heading in a card are `typeLook("secondary", strong)`, with the words' own colour. A button's words are `body` with `strong`.
4. **Where the drawings are silent, today's value stands:**
   - The site's `display`, `page` and `section`. The drawings show 48 px against today's fluid 40 to 80; the site keeps its layout, so it keeps its headline sizes. They only take the style's name, face, weight and spacing.
   - The visit's date on the client app's Home (26 px), the big time on the technician's job (34 px), a count being typed (40 px), the wait's clock (56 px), the count in a badge (11 to 13 px) and the initials in a circle. These keep today's size until their screen's own row. List them in the guard as exceptions, each with its file.
   - A dark theme: sizes do not change with it.
5. **Old names out.** `title-1` and `title-2` become `page` on a page's head and `section` elsewhere. `title-3` becomes `section`. `title-4` becomes `card`. `body-large` becomes `body`. `body` stays. `label` becomes `caption`, in ordinary letters. Today's `figure`, 15 px, becomes the surrounding style; step 6 lines its digits up. Delete the old names, `--title1-size`, `--title3-size`, `--title4-size`, `--title-font`, `--title-weight` and `--caps-*`. `Caps` draws `caption` until row 42 deletes it.
6. **`packages/ui/base.css`.** `body` is `--font-plex`, the `body` style, `font-variant-numeric: tabular-nums`. Headings are 600, `strong` and `b` 600. Delete `font-variant-numeric` lines elsewhere. On the site, `layouts/TextPage.astro` sets `font-variant-numeric: normal` on its own text.
7. **One face.** `--font-serif` and `--font-sans` stay in `tokens.css` for print alone: `purchasing/order-sheet.module.css:18, 40` and `stock/label-sheet.module.css:45`. Every other use goes. The console's swap to Plex on a screen (`apps/ops/src/styles/tokens.css:268-272`) stays for the one page left out below. The technician app stops importing `fonts.css` (`styles/global.css:13`); the console keeps it for print. Plex stays at 400, 500 and 600 (`fonts-plex.css`), Devanagari too.
8. **The library's own 231 lines.** Each part takes a style in place of a size: a title in `Panel`, `Sheet` and `Drawer` is `section`; a row's name `body`; the line under it `secondary`; a table's head `caption` with `strong`; a badge `caption`. Where a part needs a size for the app, it reads the style's role, not `--fs-`.
9. **`page-header.module.css:62`**: delete the phone's 28 px. A phone's title is never bigger than a desk's, and a long one wraps. The two smaller steps for a name with one very long word (20 and 18 px, `.small`, `.smaller`) stay: `e2e/ops/clients-people.e2e.ts:80` holds them. List them in the guard as exceptions.

### Part b: the surfaces

10. **By look, not by name.** In each surface, replace a hand-set size with the style nearest its job. Do the client app, then the technician app, the console, the site. Within 1 px of a style, take the style. Further off, leave the line and let the guard count it; the screen's own row moves it.
11. **Growing text.** With text at 130% and at 200%, at 390 px and at 320 px wide: no words cut, no two parts over each other, no sideways scroll but in a table. Replace a fixed `height` on a thing that holds words with `min-height`.
12. **The guard**, in `test/node/front-ends/type-scale.test.ts`: the count of `font-size`, `line-height`, `font-weight` and `letter-spacing` lines outside `packages/ui/type.module.css`, by surface and by folder. It is the type half of row 7's guard with the library added. It may only fall. Print the counts in the pull request.

Trap: drawing and rule names never go in code. `no-audit-ids.test.ts` fails on them.

## Not in scope

- The site's words, headline sizes, breaks and columns.
- A title moved, added or taken off a page.
- Colour: row 7. What numbers and dates say: row 9.
- `apps/ops/src/flows/`: its own `typeLook` calls take the new names so that it builds, and nothing more. `flow-screen.module.css:18` still names `--font-serif`, so the console's swap to Plex stays for it.
- Printed sheets keep their own sizes.

## Done when

- On any two pages of one app, the title is the same size, at 390 and at 1440 px.
- Chrome's text size at Large makes every word on Home, Today and the console's Clients bigger, with nothing cut.
- A column of amounts lines up digit under digit on all four.
- No serif shows on a screen.
- The count of typed sizes is lower than before on every surface.

**Checks by name**

- Update: `test/node/front-ends/type-scale.test.ts` (its list of styles; `rem` allowed in `tokens.css` alone), `test/node/packages/brand-package.test.ts` (a size's name is its px, its value that over 16), `test/node/raw-values.ts` if it reads the scale, `e2e/site-sizes.e2e.ts`.
- (new) in `type-scale.test.ts`: the eight names exist, and no other.
- (new) in `type-scale.test.ts`: `--font-serif` is read only where step 7 says.
- (new) `text-grows.e2e.ts` in `e2e/`: with the root text at 130%, the first page of each surface has no cut words and no sideways scroll, at 390 px. Use `e2e/holds.ts`.
- Must pass unchanged: `e2e/ops/clients-people.e2e.ts:80-92` (24, 20 and 18 px), now by rule and not by load order.
- Run: `test/node/architecture/copy-typography.test.ts`, `e2e/ops/alignment.e2e.ts`, `e2e/ops/phones.e2e.ts`.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- A page where the new size moves a block to another line at 390 or 1440 px is such a thing.
- The site's `page` or `section` style if one name cannot hold two of today's sizes. Keep both and say so in the description; row 41 names them.
