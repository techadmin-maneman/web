# The page's own parts, and one colour for each state

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 18
- **Area:** packages, with callers in the console and the technician app
- **Size:** L. One pull request, in four groups of commits (a, b, c, d), in that order
- **Needs first:** 11 (buttons and links), 12 (sheets, drawers, menus), 15 (messages and questions); through them 7 to 10
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

A page, a section, a card, a head, tabs, a foot bar, a figure and a state are each one part, the same in all three apps. A state has one colour on every screen: grey nothing to do, green done, amber waiting, red late or failed. A figure that counts things opens its list.

## Now

Paths without a root are under `apps/ops/src/`.

- **States.** Each screen picks its own tone: `stock/stock-state.tsx:28-29`, `stock/OnHand.tsx:212-213`, `today/Needs.tsx:36`, `today/DispatchHome.tsx:44-113`, `clients/Visits.tsx:72-75`, `dispatch/Grid.tsx:79-81`, `dispatch/PhoneVisits.tsx:54-61`, `purchasing/OrdersTable.tsx:33-41`, `technicians/roster-status.tsx:36-41`, `leads/lead-words.ts:14` and 20 more. `Badge.tsx:14` has five tones; `attention` and `warning` mean the same once row 7 is in.
- **Figures.** `StatTile.tsx` (41 tiles in 11 strips) shows a dash while it loads, the same as `NoValue`. `FigureGrid.tsx` is a second, smaller one (`clients/ClientAside.tsx:26`, `suppliers/SupplierScreen.tsx:126`).
- **Cards.** `Panel.tsx` in 122 files, `Apart.tsx` in 7, and 19 cards by hand. Panel's title goes when its body is loading or has failed, so screens add those states by hand.
- **Heads.** `PageHeader.tsx` on the console, `apps/app/src/frame/Shell.tsx:71-99`, and 14 more by hand. `SectionHead.tsx` in the technician app alone; `RowGroupTitle.tsx` in six files; `Caps.tsx` and its look in 45.
- **Foot bars.** `ActionBar.tsx` (the technician app, 4), `FormActions.tsx` (61 files, a wrapping row where the form ends), and one by hand each in `apps/app/src/frame/shell.module.css:110` and `booking/booking.module.css:79`.
- **Tabs.** `Tabs.tsx` is a `nav` of links; `TabButton` is a plain button in three screens. The row wraps to two.
- **A queue.** `DecisionQueue.tsx:34-52`: a decided case vanishes and focus goes to the title.
- **By hand:** the page's column 98 times, a section 46, a lead mark 7, a case's head 5, a dot 2.

All 37 places: `places/18.md`. Its lines are two commits old; none is fixed since.

**Drawings**

- `P-b8`: every size above. `P-b6`, "One decision at a time": the queue's item.
- `C-today`, `C-dispatch`: badges and tiles on a page. `C-dark`: the dark set. `D-home`, `E-today`: heads and the tab bar.

The drawings give three states two colours: Booked (`C-ctabs` amber, `C-today` grey), Refunded (`D-pays` green, others grey), and started or under way (`C-today` amber, `P-b9` grey). Nothing waits in any of them, so all three are grey, as in the table.

**Start from**

`packages/ui/Badge.tsx`, `StatTile.tsx`, `FigureGrid.tsx`, `Panel.tsx`, `Apart.tsx`, `PageHeader.tsx`, `SectionHead.tsx`, `ActionBar.tsx`, `FormActions.tsx`, `Tabs.tsx`, `TabBar.tsx`, `DecisionQueue.tsx` with their styles; then `apps/ops/src/today/DispatchHome.tsx`, `purchasing/OrdersTable.tsx:30-45, 160-170`, `purchasing/OrderFigures.tsx`, `lib/Left.tsx`, `apps/tech/src/steps/StepFrame.tsx:118-140`.

## Change

Hex values below are the drawings'. Use row 7's roles that hold them; type no colour.

### Part a: states and figures

1. **Four tones.** `BadgeTone` is `neutral`, `done`, `attention`, `error`. `StatTone`, `EndTone` and `FigureTone` lose `warning` the same way. `RuleTone` keeps `warning`, drawn as `attention`, because `apps/ops/src/flows/FlowsScreen.tsx:63` passes it.
2. **`lib/state-tones.ts`** (new): one typed map from a state's key to its tone. Every screen reads it; no screen writes a tone for a state by hand. Words stay where they are.

   | Tone        | States                                                                                                                                                                                                                                                                                                                                                                    |
   | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `error`     | out of stock, expired, late or overdue (anywhere), a visit terminated, cancelled by us or missed, no technician on a visit, no pay grade, a payment or message that failed, consent withdrawn, a claim or an order refused, a write-off rate over its limit                                                                                                               |
   | `attention` | low, expiring soon, short of kit, due today, to approve, to send, sent and not received, part received, an open recall, waiting on a client or a supplier, a payment link not paid, a number not checked, "same as" another client, a price or cost not set, retiring on a date, in repair, a recount, a lead new or being tried, on leave today in the technicians' list |
   | `done`      | paid, fitted, finished, received, approved, closed, a lead booked                                                                                                                                                                                                                                                                                                         |
   | `neutral`   | a visit booked, on the way or under way, due later, refunded, in training, on leave on Today, switched off, retired, withdrawn, a lead talking, deciding or lost                                                                                                                                                                                                          |

   `lib/Left.tsx` draws "late" in `error` words, 14 px medium, wherever it is used; columns and words stay. A row that is late has the red rule at its left only where it has a rule today.

3. **`Badge`**: 26 px high, 11 px each side, corner 13, 13 px semibold (22 px, 9 px and 12 px in a table: `small`, new). Red on `--status-error-wash`, amber on `--status-warning-wash`, green on `--status-done-wash`, grey on `--status-note-wash`. No dot before the words; delete `--badge-dot`, `--badge-dot-gap`, `--badge-radius` and `--badge-text` from the three apps. Long words wrap inside the pill. `badgeLook` goes: `dispatch/TrayDrawer.tsx` and `dispatch/BlockDrawer.tsx` use `Badge`.
   `StateWords` (new, same file): the same tone as words with no pill, 15/21 semibold, for the technician app's rows: waiting grey, good navy, needs you red. Rows 36 to 39 use it.
4. **`Dot`** (new): 10 px, `tone` or a visit's kind: first fit navy, service `#C9A363`, demo grey, as the board has them, unread `--status-error`. Always beside its word, `aria-hidden`.
5. **`StatTile`.** White, corner 14, padding 14 16. Name 13/18 muted; figure 24/30 semibold, tabular; note beneath as today. Tones: plain, amber, red.
   - `value={null}` draws a grey block, 70% wide and 24 px high, corner 6, `--ui-shade`, and says "Loading" as today. `NoValue` stays the dash for a figure that does not exist.
   - With `to`, or `onOpen` (new, for a list on the same page), a 16 px arrow stands at the end of the name. The whole tile lights: hover `--ui-tint`, pressed `--ui-pressed` at once. Without either it has no arrow and no hover.
   - `size="small"` (new) takes `FigureGrid`'s place: three across, padding 12 16, figure 16/24 semibold. Move its two callers and delete it.
6. **Each count opens its list, in its badge's colour.** `purchasing/OrderFigures.tsx:19`: To approve and To send amber, Late red. `quality/QualityScreen.tsx:187`: open recalls amber. `stock/StockFigures.tsx:31, 37`: amber. `today/DispatchHome.tsx:113` is amber already. The tiles at `quality/QualityScreen.tsx:150` and `usage/UsageScreen.tsx:32` open the list they count on that page: the tile moves the page to it and puts the keyboard on its title. A tile that is a sum of money or a rate opens nothing.

### Part b: page, section, card, heads

7. **`Page`** (new): the screen's column. Props: `width` (`app` 480 px, `wide`, `full`), `ground` (`page` or `card`), `children`. Room at the sides 16 px in both apps, 32 px on the console at a desk and 16 on a phone. 20 px between blocks at a desk, 12 on a phone. Screens stop setting their own side room as rows 21 to 39 reach them.
8. **`Card`** (new): white, corner 14, padding 16. Props: `look` (`paper`, `tint` `--ui-tint` for a card in a card, `ink` navy `--ui-strong` with words white and lines `#C5CDD9`), `as`, `labelledBy`, `children`. One `ink` card a page. It passes no `className`.
9. **`Section`** (new): a `SectionHead` and what stands under it, 12 px apart. Props: `title`, `end`, `level`, `count`, `children`.
10. **`SectionHead`** in every app. Sizes: `section` 20/26 semibold (17/24 inside a card or as `size="card"`), and `group` 15/21 semibold `--ui-text-muted`. One action at the end: an underlined link that goes to a page, or a 40 px icon button (48 on a phone). A long title wraps; the action stays on its first line. `RowGroupTitle` becomes `size="group"` in its six files; delete it.
    `Caps` and `capsLook`: each place takes `size="group"`, or plain 13 px muted words where it is not a heading. Capital letters go; the words stay. On the site leave `Caps` alone until rows 40 and 41, so the file stays until row 42.
11. **`Panel`** is a `Card` with a head. Its props stay. The head, its count, its actions and any filters always stand; what is loading, failed or empty is drawn beneath them by row 15's `PanelLoading`, `PanelFailed` and `EmptyState`, inset 16 px. The count stands beside the title, 15 px muted.
    `folded` (new) takes the place of `Apart`: a head 52 px high that is a button, `aria-expanded`, an 18 px chevron that turns, the body easing open in 240 ms (at once with reduced motion). Move the seven callers; closed at first as today. Delete `Apart.tsx`.
12. **`PageHeader`** (console). Crumbs 13 px, 32 px high, with a 14 px chevron. Title 24/30 semibold navy, wrapping between words; on a phone 28/34. `smallTitle` goes. `beside`, `meta`, `under`, `over`, `actions` and `tabs` stay where they are.
    **`ScreenHead`** (new) for the two apps. Props: `title`, `line`, `back` (a function or an address), `end`, `size` (`tab` 28/34, `page` 20/26). At least 64 px high, Back 48 × 48 px, `end` one 48 px button. As the title scrolls away a white bar, 48 px high with a hairline beneath, takes its place, with Back, the title at 17 px semibold in the centre, and `end`. Its Back does what the caller gives it; rows 31 and 36 decide where Back goes.
13. **`LeadMark`** (new, in `Initials.tsx`) and `Initials`: 28, 36 or 44 px, round, `--ui-pressed`, navy letters 10, 13 and 16 px. `photo` (new) shows the picture over the letters once it has loaded. `LeadMark` with `day`, `count` or `icon` is a 44 px square, corner 14, `--ui-tint`: the weekday 11/13 over the number 17/20 semibold.
14. **`CaseHead`** (new): who a request is about. `title`, `sub`, `lead`, `end` (what is left). It replaces the heads in `deletion-requests/erasure.module.css:17`, `grievances/grievances.module.css:35`, `number-changes/number-changes.module.css:28`, `payments/no-shows.module.css:152` and `payments/disputes.module.css:9`.
15. **`Layout`.** `Stack` and `Split` answer to their own width (container queries at the widths they use today). `Columns` is on the kit page alone: delete it there and here.

### Part c: what stands at the foot

16. **`ActionBar`** is the one foot bar. Props: `main`, `cancel?`, `second?`, `danger?`. It sets the order: cancel or No at the left, then `second`, `main` last at the right. At a desk they stand at the right, 40 px, 8 px apart. On a phone they share the width, 52 px (56 in the technician app); alone, `main` is full width. `helper` goes with its style: nothing stands under a button.
    - In a drawer or sheet it stands in the panel's foot through row 12's `DrawerFoot`, wherever the form draws it, and submits that form (`form` attribute). On a screen it sticks to the foot above the tab bar, white, a hairline above, with the phone's safe area beneath. In a form on the console's page it stays under the form.
17. **`FormActions`** goes. In its 61 files put the buttons in `main` and `cancel`. Labels stay.
18. **Something missing** is row 15's `useMissing`, already in the console. `main` stays live and is never greyed by a form with a gap. If a file still draws `Missing` beside its buttons, take it out here. `Missing.tsx` itself stays until rows 31 to 39 have moved the apps.

### Part d: moving about

19. **`Tabs`.** 48 px high, 24 px apart, 15 px medium muted; the current one semibold navy over a 2 px line that slides in 160 ms (moves at once with reduced motion). One row that scrolls sideways, with a 24 px fade at an edge that has more, the current tab in view. A count follows in 13 px muted, amber where it waits on someone. Hover: navy words. Pressed: `--ui-pressed` behind, corner 10.
    A row of links stays a `nav` of links with `aria-current="page"`. `TabButton`s become real tabs: `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`; the arrows, Home and End move and choose; one Tab stop (`tasks/TasksScreen.tsx:407`, `marketing/Brought.tsx:357`, `areas/ServedParts.tsx:343`).
20. **`TabBar`.** White, a hairline above, 80 px high with the safe area beneath. Icon 22 px on a 56 × 30 px pill, corner 15, `--ui-pressed` when current; words 12 px, semibold when current. Count 18 px high, navy, white 11 px semibold: a count is not a fault.
21. **`SideNav`.** 232 px wide, navy, padding 16 10 12; entries 32 px high, corner 10, 14 px `#C8D0DC`; current white semibold on `#33435F`; pressed at once; folded 64 px wide with icons in 44 × 36 px. Groups, counts and the fold work as today.
22. **`Breadcrumbs`** and **`SkipLink`** keep their jobs. Put `SkipLink` first in `apps/app/src/frame/Shell.tsx` and `apps/tech/src/App.tsx`, pointing at the page's `main`.
23. **`DecisionQueue`.** Decided, an item slides out to the right and fades in 160 ms, those beneath close the gap, the count falls by one, and the keyboard goes to the next item, or to the title when none is left. `done` goes: what was decided is said with row 15's `say`, with Undo where the caller passes it and never where money moved. The item it draws stays the caller's (`payments/Disputes.tsx:209`, `payments/NoShowsScreen.tsx:396`, `referrals/ReferralsScreen.tsx:217`).
24. **README and page.** One line each: "`Card` holds one thing; `Panel` is a card with a title and a list; `Section` is a title on the page itself; `Badge` is a state; `StatTile` is a count." Show every part and state at 320, 390 and 1440 px, at 130% text, in the four looks and the console's dark.

Exports after this ticket: `Badge`, `StateWords` (from `Badge`), `Dot`, `StatTile`, `Page`, `Card`, `Section`, `SectionHead`, `Caps` and `capsLook` (until rows 40 and 41), `Panel`, `PageHeader`, `ScreenHead`, `Initials`, `LeadMark` (from `Initials`), `CaseHead`, `Stack` and `Split` (from `Layout`), `ActionBar`, `Tabs`, `TabBar`, `SideNav`, `Breadcrumbs`, `SkipLink`, `DecisionQueue`. Gone: `FigureGrid`, `Apart`, `RowGroupTitle`, `FormActions`, `Columns`, `badgeLook`.

## Not in scope

- `Tile`: the visit block and photo tile are row 19's; it goes once they are in.
- Moving a page's blocks, tabs, titles or buttons. Moving a button to a page's head.
- Any word of a badge or a tab. "No technician" and "demo" are row 28's.
- Decisions in a drawer: row 24. Fold rows in a list: row 16. `apps/ops/src/flows/`.

## Done when

- Low reads amber and Out red on Stock, On hand and Today. A tile and the badge it counts have one colour on Purchasing and Quality.
- At 390 px in each app: one head, one tab bar, one foot bar, every control 48 px or more, and tabs on one row.
- At 1440 px in light and dark, before and after pictures of Today, Purchasing, a client and Settings show the same blocks and words in the same order.
- `grep -rn "FigureGrid\|RowGroupTitle\|/Apart\|FormActions" apps packages` finds nothing.

**Checks by name**

- Run and update: `test/dom/ui-console-frame.test.ts`, `ui-dialogs.test.ts` ("a panel"), `ui-states.test.ts` ("tabs"), `ui-redesign-parts.test.ts` (action bar, section head), `test/node/apps/ops/ops-theme-contrast.test.ts`, `ops-theme-roles.test.ts`, `test/node/architecture/text-contrast.test.ts`, `gold.test.ts`, `safe-area.test.ts`, `one-library.test.ts`, `test/node/front-ends/ui-readme.test.ts`, `ui-package.test.ts`, `css-module-classes.test.ts`.
- Browser: `e2e/ops/console.e2e.ts`, `today.e2e.ts`, `layout.e2e.ts`, `stock-figures.e2e.ts`, `purchasing-figures.e2e.ts`, `quality.e2e.ts`, `referrals.e2e.ts`, `e2e/app/layout.e2e.ts`, `e2e/tech/layout.e2e.ts`.
- `state-tones.test.ts` in `test/node/architecture/` (new): under `apps/ops/src` (but `flows/` and `kit/`) no `tone="done"`, `"attention"` or `"error"` is written on a `Badge`; it is read from `state-tones.ts`.
- `ui-page-parts.test.ts` in `test/dom/` (new): a tile that loads is not a dash; a tile that opens is one link; a folded panel says whether it is open.
- `ui-tabs.test.ts` in `test/dom/` (new): arrow keys choose, one Tab stop, links stay links. New in `ui-states.test.ts`: a decided item gives focus to the next.
- `ui-action-bar.test.ts` in `test/dom/` (new): cancel comes first in the page's order, `main` last; in a drawer it stands in the foot and still submits the form.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- **Built:** steps 1 to 6, and 24 for their parts: the four state colours and their map, `Badge`, `StateWords`, `Dot`, `StatTile` with its small size, `Left`, and the colour of each count. "Cancelled" is grey whoever cancelled, as the API does not say who. The menu's counts and More's (`apps/ops/src/frame/`) load before the map, so they keep their own red.
- **Built after it:** steps 19 to 23 and 24 for them. `Tabs` are links and `TabList` changes a page in place; `TabCount` is a tab's count, and the Kit tab's stays the red small badge until row 87. A decided item gives the keyboard to the next: `ui-decision-queue.test.ts`, not `ui-states.test.ts`.
- **Built after that:** steps 7 to 11, 14, 15, 24 for them, and `PageHeader` of step 12. `Panel` with `folded` is the browser's own details and summary, so find still opens it. `SectionHead` keeps the technician app's strong rule until rows 82 to 84 put its sections on cards; a head on any other ground says `plain`. The console's headings keep its own sizes (18/24, 15/20). `Caps` is off Dispatch's board; its other places go as rows 40 and 41 reach them.
- **Built last:** `ScreenHead` of step 12, which rows 77 and 82 take up, steps 16 to 18, and 24 for them. `ActionBar` is the one foot bar and `FormActions` is gone: in a drawer the bar stands in the pinned foot, on a page under its form. Its main button is what the bar holds, not a `main` prop, so a later ticket's "`main`" means that. A row of buttons in the middle of a drawer or a page is no foot and stays where it was; `test/node/architecture/way-out-first.test.ts` names each that holds a Cancel or a Back, with the ticket that has it.
- **Left to others:** the customer app draws its foot by hand twice, with words above and below its button: `frame/shell.module.css` goes with ticket 31 and `booking/booking.module.css` with ticket 33. The line that says what a technician's step waits for goes with ticket 38.
- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
- `packages/ui/package.json` changes, so the pull request waits for the `reviewed` label.
- A state that fits no line of the table in step 2: ask which of the four it is, with the screen's picture.
