# The library's page, and its pictures compared

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 10
- **Area:** packages, with a local page on all four surfaces, and CI
- **Size:** M. One pull request, in two groups of commits (a, then b)
- **Needs first:** 7 (colours, corners, sizes, speed), 8 (text styles)
- **May change what a person sees:** Looks and behaviour only. No layout change. The page is in local builds alone; nobody else can open it.

## Means

Every shared part stands on one page, in every state, in each surface's own look. Every pull request takes that page's pictures again and compares them with the ones kept. A part that looks different cannot merge until someone has said yes to the difference.

## Now

- **The console has a page**, `/_kit`: `apps/ops/src/kit/KitScreen.tsx`, `ConsoleKit.tsx`, `OpeningKit.tsx`, `PickersKit.tsx`, `Pairs.tsx`, `PairDrawings.tsx`, words in `content/kit.ts`. `apps/ops/src/main.tsx:16-35` mounts it when `import.meta.env.MM_ENV === "local"`, so no other build carries it.
- **The technician app has another**, `/_parts`: `apps/tech/src/parts/`, mounted the same way (`main.tsx:16-36`). `scripts/lib/spa-build.ts:84` leaves its script out of the size budget by its name, `PartsScreen-`.
- **The client app and the site have none.** The two pages repeat samples, and neither shows every part.
- **Pictures are taken and compared with nothing.** `npm run fidelity:ops` (`scripts/fidelity/fidelity-kit.ts`) shoots `/_kit` in light and dark into `docs/fidelity/ops/kit.png` and `kit-dark.png`. The nightly run takes them again and keeps them as a file (`.github/workflows/nightly-browser.yml:76-103`).
- **What the repo already has:** Playwright 1.65 with its own picture comparison; CI's `browser` job in a pinned image with fixed fonts, which builds all four surfaces (`ci.yml:353-397`); `serveDirectory` (`scripts/lib/static-server.ts`); `STILL` (`scripts/lib/fidelity.ts`); `e2e/holds.ts` for large text. Nothing new is installed.

No places ship with this row.

**Drawings**

- **P-b1 to P-b9:** the nine groups, their order and the states each part is drawn in. Take the arrangement only. The parts look as they do today until rows 11 to 20.

**Start from**

1. `apps/ops/src/main.tsx:14-42`, `apps/ops/src/kit/KitScreen.tsx`, `apps/tech/src/parts/PartsScreen.tsx`.
2. `scripts/fidelity/fidelity-kit.ts`, `scripts/lib/fidelity.ts`, `scripts/lib/static-server.ts`.
3. `site/astro.config.ts:110-130`, `scripts/lib/spa-build.ts:78-95`.
4. `.github/workflows/ci.yml:353-413`, `scripts/lib/auto-merge.ts:28-200`, `playwright.config.ts`.

## Change

### Part a: one page, on all four

1. **`shown/` in `packages/ui/` (new).** Nine files, one a group, each exporting its samples:

   | File           | Group                    | Holds                                                                      |
   | -------------- | ------------------------ | -------------------------------------------------------------------------- |
   | `buttons.tsx`  | Buttons and links        | buttons, icon buttons, links, hold, shutter, tips, toolbar, icons, spinner |
   | `sheets.tsx`   | Sheets, drawers, menus   | sheet, drawer, dialog, popover, search menu                                |
   | `boxes.tsx`    | Boxes and ticks          | every field, tick, dot, switch, code, search, address                      |
   | `days.tsx`     | Days, times, choices     | date, period, time, pills, cards                                           |
   | `messages.tsx` | Messages and questions   | toast, notice, error, question, empty, loading                             |
   | `lists.tsx`    | Lists and tables         | rows, tables, paging, ticked rows                                          |
   | `facts.tsx`    | Facts and the edit step  | facts, values, add forms                                                   |
   | `page.tsx`     | Page parts               | heads, panels, tabs, menus, foot bar, tiles, badges                        |
   | `pictures.tsx` | Pictures, charts, visits | photos, before and after, visit blocks, history, charts                    |

   A sample is `{ part, state, draw }`: the export's name, a word for the state, and a function that draws it. `words.ts` in `shown/` in `packages/ui/` (new) holds their words. Move the samples that exist from the two old pages; write the missing ones. Show parts **as they are today**: rows 11 to 20 redraw them.

2. **States.** Each part shows those it has, of: at rest, pointer over, pressed, keyboard focus, chosen, busy, not usable, wrong, empty, a long name (40 letters with no space, and a two-line sentence). For the three a mouse makes, the sample puts `data-force="hover"`, `"active"` or `"focus-visible"` on the control; the picture script turns them on.
3. **`LibraryPage` (new, `LibraryPage.tsx` in `shown/` in `packages/ui/`).** Props: `look`, `"site" | "app" | "tech" | "ops"`. A plain list of the nine groups, each a `section` with an `h2` and `data-group="buttons"`. Each sample stands under its part's name and state, on the page's ground and, for a part drawn on both, on a card and on navy. Three words in the address:
   - `?group=buttons` shows one group.
   - `?open=drawer` opens that one sheet, drawer, dialog or menu, since only one can be open at a time.
   - `?theme=dark` on the console.

   The clock is fixed at 10:00 am on 23 December 2026 in India, through the web kit's `clock.ts`. No sample asks the API, and none draws a real name, number or photograph: the samples' people are "Rohan M." and "Karan B.", the number the one in `STANDARD.md`, "Numbers and dates" (+91 followed by five and five digits).

4. **Mount it at `/_kit` on each**, when the build is local, as the console does today:
   - `apps/ops/src/main.tsx`: `KitScreen` becomes `LibraryPage look="ops"`, still inside `IconActions`.
   - `apps/tech/src/main.tsx`: `/_parts` becomes `/_kit`, inside `data-look="light"`.
   - `apps/app/src/main.tsx`: the same gate (new).
   - Site: `library.astro` in `site/src/routes/` (new) draws it with `client:only="preact"`. The `mm-shown-pages` hook in `site/astro.config.ts:117-124` adds the route when `environment === "local"`. It is not indexed and in no sitemap.
   - `scripts/lib/spa-build.ts:84`: `LOCAL_ONLY` becomes `"LibraryPage-"`.
5. **Delete** `apps/ops/src/kit/`, `apps/ops/src/content/kit.ts`, `apps/tech/src/parts/`. The console's pair drawings move to `shown/pictures.tsx`.
6. **`packages/ui`:** export `./shown` in `package.json`, add `shown/*.tsx` to `tsconfig.json`'s `include`, one row in `README.md`.
7. **Say where it is.** `docs/patterns.md:3, 13`, `docs/fidelity-method.md:18-20`, and a new decision that amends 0239's sixth point: one page, `/_kit`, on every surface. Run `npm run adr-index`.

### Part b: the pictures

8. **`playwright.kit.config.ts` (new)** and `kit/pictures.kit.ts` in `e2e/` (new). It serves the four local builds with `serveDirectory` on ports of its own. It needs no API and no database. Six looks:

   | Look                    | Window    | Address                    |
   | ----------------------- | --------- | -------------------------- |
   | `site-390`, `site-1440` | 390, 1440 | site `/_kit`               |
   | `app`                   | 390       | client app `/_kit`         |
   | `tech`                  | 390       | technician app `/_kit`     |
   | `ops-light`             | 1440      | console `/_kit`            |
   | `ops-dark`              | 1440      | console `/_kit?theme=dark` |

9. **What is taken.** One picture a group and a look, 54 in all, of that group's `section`; and one a look for each thing that opens, of the window. Before each: fonts ready, `STILL` added, the clock fixed, and each `data-force` turned on through the browser's own `CSS.forcePseudoState`.
10. **How they are compared.** Playwright's `toHaveScreenshot`, kept in `docs/fidelity/kit/<look>-<group>.png` (new, `snapshotPathTemplate`). `threshold: 0.2`, `maxDiffPixels: 10`, `animations: "disabled"`, `caret: "hide"`, `scale: "css"`, no retries. A picture that is missing fails.
11. **Large text, not pictured.** For each look but `site-1440` and the two console ones: the page at 320 px wide with text at 130% has no cut words and no sideways scroll, by `holds` in `e2e/holds.ts`.
12. **Commands** in `package.json`: `kit:check` compares, `kit:pictures` writes them again. Both run in CI's image, so fonts match: the script calls Docker with the image named in `ci.yml`, or runs straight away when it is inside it. With no Docker, open the pull request once, download the `kit-pictures` file from the failed run, and commit the new pictures in it.
13. **CI.** In `ci.yml`'s `browser` job, `lighthouse` part, after Lighthouse: `npm run kit:check`. On failure upload `kit-pictures`: for each difference, the kept picture, the new one and the two laid over each other. Keep it 14 days.
14. **A changed picture waits for a yes.** Add `kit/` in `docs/fidelity/` (new) to `SENSITIVE_PATHS` in `scripts/lib/auto-merge.ts`, with the comment "How every shared part looks". Its reason (`:195`) becomes "it touches money, personal data, the merge rule, a workflow or how the shared parts look". A pull request that writes a picture again then waits for `reviewed`.
15. **Take out the old pictures:** `scripts/fidelity/fidelity-kit.ts`, the `fidelity:ops` command, its line in `nightly-browser.yml:96` with the job's name and comment, `docs/fidelity/ops/`, and its lines in `scripts/README.md:141-142`, `docs/fidelity/README.md` and `docs/fidelity-method.md`.
16. **The pull request's habit.** In `.claude/skills/pr/SKILL.md`, one line: a pull request that changes `kit/` in `docs/fidelity/` (new) shows each changed picture, before and after, in its description. A difference no ticket calls for is not kept: set `Status: question` first.

Trap: a picture must be the same twice. Before the pull request opens, run `kit:check` three times on the same build. A sample that moves gets a fixed value, not a wider tolerance.

## Not in scope

- Redrawing a part. A part that looks wrong here is its own row's.
- A page anyone can open on staging or live.
- A service, a package or an account for comparing pictures.
- Pictures of whole screens: each screen's row takes its own, before and after, for its pull request.

## Done when

- `/_kit` opens on all four local builds at 390 and 1440 px, with the same nine groups in the same order.
- Changing `--radius-control` by 2 px on a branch turns CI red, and its file shows the old, the new and the difference.
- The same branch with its pictures written again passes, and waits for `reviewed`.
- `/_kit` on staging is each surface's own page for an address it does not have.

**Checks by name**

- Update: `test/node/tooling/spa-build.test.ts:33, 63`, `test/node/architecture/content-gate.test.ts:110`, `test/node/tooling/auto-merge.test.ts`, `test/node/tooling/ci-workflow.test.ts`, `test/node/front-ends/ui-readme.test.ts`.
- Must pass: `test/node/tooling/docs-paths.test.ts`, `scripts-readme.test.ts`, `pr-size.test.ts` (pictures are not counted).
- (new) `library-page.test.ts` in `test/node/front-ends/`: every export of `packages/ui` that draws has a sample. A short list in the test names the ones that draw nothing (`classes`, `router`, the hooks), and may only fall.
- (new) in the same file: a staging and a live build carry no `LibraryPage-` script, and the site's has no `/_kit`.
- (new) `kit/pictures.kit.ts` in `e2e/`: steps 9 to 11.
- (new) in `auto-merge.test.ts`: a pull request that changes `app-buttons.png` in `kit/` in `docs/fidelity/` waits for the label.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Pictures that differ between two runs of the same build after the values are fixed: set `Status: question`, naming the part and why.
- More than 15 MB of pictures: set `Status: question` with the size before committing them.
- `packages/ui/package.json`, `package.json`, a workflow and `scripts/lib/auto-merge.ts` change, so the pull request waits for the `reviewed` label. That is expected.
- `kit/` in `docs/fidelity/` (new) in `SENSITIVE_PATHS`: from then on, every later ticket that redraws a part waits for that label too.
