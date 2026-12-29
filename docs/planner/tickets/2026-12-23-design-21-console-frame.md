# The console's frame on the shared parts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 21
- **Area:** ops
- **Size:** M
- **Needs first:** 9 (numbers and dates), 16 (lists and tables), 17 (facts and the edit step), 19 (pictures, charts, visits), 20 (asking first, and Undo)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

The menu, the top bar, the page's head, the strips over a page and the account menu look and act the same on every page of the console. Each holds what it holds today, in today's order. The rows after this one put their own screens inside this frame and touch it no more.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit's lines for this row still stand on main.

- **Strips drawn three ways.** `frame/Shell.tsx:329-332` stacks four over a page: signed out (`:329`), the SOS strip, the message strip, and not on the Staff list. The first and last share `.lapsed` (`frame/shell.module.css:87-99`), the SOS strip has `frame/sos-banner.module.css:9-45`, and the message strip has its own `Banner` in `frame/MessageBanner.tsx`.
- **A bar that sets its own look.** `frame/shell.module.css` sets type, colour, border or padding 21 times, `frame/sos-banner.module.css` 10 and `frame/navigation.module.css` 8.
- **Counts on tabs in two looks.** A class of its own on a client's tabs (`clients/ClientScreen.tsx:167`) and a supplier's (`suppliers/SupplierScreen.tsx:221`); a red `Badge` on a technician's Kit tab (`technicians/TechnicianScreen.tsx:90`).
- **Notices drawn by the page.** Nine callers place a `Notice`, `Note` or their own block: `cities/CityList.tsx:195`, `supply-plan/SupplyPlanScreen.tsx:83`, `technician-pay/PayStatement.tsx:392` and `:395`, `clients/ClientHead.tsx:81`, `apps/ops/src/packages/PackagesScreen.tsx:337`, `technicians/TechnicianKit.tsx:248`, `purchasing/Letterhead.tsx:206`, `words/WordsPublish.tsx:28`.
- **The page's main button** was an icon alone in most heads (14 files with `DrawerButton … primary`, and a few primary `Button`s). Row 11 gives every one its words.

All 52 places: `places/21.md`. Many of them only say "stays". Read them as a list of what must not move.

**Drawings**

- `C-today`: menu, top bar, head and tiles at a desk. `C-ptoday`: head, chips and tab bar on a phone. `C-dark`: the same frame in the dark theme.

Drawings win on look; the code wins on what the frame holds.

**Start from**

`packages/ui/README.md`; `frame/Shell.tsx:85-379`; `frame/shell.module.css`; `frame/Navigation.tsx:85-219`; `frame/MessageBanner.tsx`; `frame/SosBanner.tsx`; `frame/PageHead.tsx`; `frame/SectionGroups.tsx:95-132`; `frame/Account.tsx`, `frame/Mine.tsx`, `frame/City.tsx`, `frame/Search.tsx`; `frame/More.tsx`, `frame/PhoneTabs.tsx`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

1. **Side menu** (`frame/Navigation.tsx`, `frame/navigation.module.css`): `SideNav` draws all of it, at row 18's sizes and in row 7's navigation colours.
   - A count that is `urgent` is red, any other the menu's grey, as today.
   - Foot: a 48 px account row, `Initials` 28 px, name, then e-mail in `caption`. The fold button stays above it.
   - Groups, entries, sub-entries, counts, the fold and what it remembers stay. Delete the look from `frame/navigation.module.css`; what is left places the mark and the wordmark.
2. **Top bar** (`Bar`, `frame/Shell.tsx:265`): 64 px high, 32 px at the sides, 12 px between. Trail: `Breadcrumbs`. Search box 320 px wide, city 152, Mine 84, each `--control-height` high, white, `--radius-control`, no border. The `/` hint is `caption` in a box with `--radius-tick`. Menu, Trail, search, city and Mine stay in this order and show at the widths they show at today.
3. **Menus that open from the bar.** Rows 12 and 14 have moved most of them. Check, and finish what is left.
   - `frame/Account.tsx:105`, `frame/Mine.tsx:82`: `Popover`. Account's two choices, theme and alerts (`frame/Account.tsx:28`, `:52`), are `Segmented`.
   - `frame/City.tsx:25`: `PickList` in the popover, the chosen city marked. `CityChips` (`:60`): `ToggleGroup`. `CitySelect`: `Select` with `pill`.
   - `frame/Search.tsx:161` and `:184`: `SearchMenu`, with `state` passed. On a phone the `Drawer` at `:183` passes `tall`. The search keeps its place: it is the one thing that may open in the centre.
4. **Strips.** All four are row 15's `Banner`.
   - `red`: the SOS strip, and nothing else, as today. `amber`: signed out, a priority message waiting, not on the Staff list. `navy`: alerts are off.
   - Each keeps its words, its button, its `role` and its live region. The order stays: signed out, SOS, message, not listed. Two or more still stack, and each open SOS has a strip of its own.
   - The SOS strip keeps every word, its time, its map link and its button; both stand together at the strip's end. It is never folded or closed by hand.
   - Delete `.lapsed` and `.lapsedLine`, the look in `frame/sos-banner.module.css`, and the local `Banner` in `frame/MessageBanner.tsx`.
5. **Page head** (`frame/PageHead.tsx`, and `PageHeader` in `frame/Shell.tsx:337`).
   - The title is `PageHeader`'s, in the `page` style, wrapping between words. Today's sentence is the same style. `smallTitleOf` (`frame/Shell.tsx:234`) goes with the part's `smallTitle`, if row 18 left it.
   - The line beside the title (`useHeaderSub`, called by most screens) is `secondary`, on the title's baseline, beneath it on a phone. Its words stay as each screen gives them.
   - A record's initials, badges and facts keep their places.
   - Actions at the right, 8 px apart: the page's main button in words; the rest `IconButton` with their names read out and shown on hover.
   - The page's body is `Page width="full"`, which sets the room at the sides and between blocks.
6. **The page's main button in words.** Row 11 did this for every caller, with the label each has today. Check each page: at most one main button in its head. A head with two keeps the first; the second is `secondary`, so an icon.
   - An Add button that stands in a panel's head or under a list stays there. It is not moved to the page's head.
7. **Tabs.** `frame/SectionGroups.tsx:113` and `:125` keep their two levels, drawn by `Tabs`. A plain count on a tab is the one `Tabs` draws (`clients/ClientScreen.tsx:167`, `suppliers/SupplierScreen.tsx:221`). The count of kit items below zero on a technician's Kit tab (`technicians/TechnicianScreen.tsx:90`) stays a red `Badge` with `small`, its tone read from `lib/state-tones.ts`; drop the class that tab passes. Which tabs carry a count stays.
8. **Notices.** The nine callers above use `Notice` with a tone and nothing else. `words/WordsPublish.tsx:28` stays a `Note`. None is moved, folded or merged with another. Delete the look each sets, `.letterheadNotice` in `purchasing/purchasing.module.css` among them.
9. **Phone frame.** `frame/PhoneTabs.tsx` is row 18's `TabBar`, counts as today. `frame/More.tsx`: `ListRow`, and `Segmented` for its two choices. Search and Account on the phone row are 48 px, white, `--radius-control`.
10. **When a page can't be shown.** `frame/ClosedScreen.tsx` uses `EmptyState` with today's words. The error screen is row 15's `Broken`; check it stands in this frame.
11. **Delete** every rule in `frame/*.module.css` and `lib/*.module.css` that sets type, colour, border, corner, shadow, height or padding on something a shared part draws. What stays places blocks: grid, gaps, widths, sticky, and which width shows what.

## Not in scope

- Moving an Add button, a tab, a notice, a filter or the line beside a title. It would need approval first.
- Merging two levels of tabs, or taking a count off a page that says it twice.
- "Unassigned" and "consult": row 28. Renaming any other page or word.
- `SettingsHub.tsx`: row 30. The insides of any screen: rows 22 to 30.
- The words, order or timing of the SOS and priority strips.
- `flows/`.

## Done when

- At 1440 px and 390 px, before and after pictures of Today, Stock, a client and Settings show the same blocks in the same order.
- Every strip is one part, seen with all four open at once at both widths, in light and dark.
- Every page of the console has at most one main button in its head, in words.
- No file in `frame/` or `lib/` sets a type size, colour, border, corner or padding for something a shared part draws.
- The pull request says "No layout change" and carries the pictures.

**Checks by name**

- Run and update: `test/dom/ui-console-frame.test.ts`, `ops-message-banner.test.ts`, `ops-theme.test.ts`, `ops-error-boundary.test.ts`, `ops-phone-alerts.test.ts`, `test/node/apps/ops/dom/ops-route.test.ts`, `test/node/apps/ops/ops-theme-contrast.test.ts`, `ops-theme-roles.test.ts`.
- Browser: `e2e/ops/console.e2e.ts`, `layout.e2e.ts`, `alignment.e2e.ts`, `people-menu.e2e.ts`, `sos-banner.e2e.ts`, `phones.e2e.ts`, `action-tips.e2e.ts`, `console-speed.e2e.ts`.
- Guards: `test/node/architecture/shared-controls.test.ts`, `one-library.test.ts`, `gold.test.ts`, `control-edges.test.ts`, `text-contrast.test.ts`. The count of look set by screens falls and never rises.
- New in `ops-message-banner.test.ts`: signed out, SOS, message and not listed stand in that order, and each is read out once.
- New in `ui-console-frame.test.ts`: a head shows one worded button, and every other action has a name.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A page's head with no room at 1024 px for its main button in words beside its icons: set `Status: question` with a picture.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- Before the pull request opens: set `Status: question` with today's and the new pictures side by side, and wait for the owner's yes.
