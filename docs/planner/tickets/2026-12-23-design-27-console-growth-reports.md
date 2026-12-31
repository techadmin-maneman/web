# Growth and Reports on the shared parts and charts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 27
- **Area:** ops. The three Reports pages (Care numbers, Activity, Driving) are in no plan row; they are part b here
- **Size:** M, in two groups of commits (a, b)
- **Needs first:** 21 (console: frame)
- **May change what a person sees:** Looks and behaviour only. No layout change.

## Means

Marketing, Funnel, Waitlist, Spend, Campaign links and Cohorts, and the three Reports pages, keep their figures, tables, charts, order and words. Their charts, keys and bars are the shared ones in one set of colours. No page draws a chart of its own.

## Now

Paths start at `apps/ops/src/` unless they say otherwise. The audit lists one group of places for this row, the charts. The rest was read from the folders on main today. Referrals is row 24's and Partners row 30's.

- **Five charts and bars, two of them shared.**
  - By day, on Marketing, is an SVG of the page's own: columns of Meta and Google spend, a mark for the days before, dates beneath (`marketing/ByDay.tsx:86-150`), with its own keys (`:165`).
  - The share of each place is another SVG (`marketing/WhyPanels.tsx:129`).
  - How a cohort stands is a bar of spans whose lengths are set from script (`cohorts/standing.tsx:68`, `cohorts/cohorts.module.css:78`), with its own squares and keys.
  - `BarChart` is used on Care numbers (`care/CareNumbersScreen.tsx:86`) and Supply plan (`supply-plan/Accuracy.tsx:106`), `ProgressLine` in Targets, Settings and Purchasing.
- **Buttons drawn as bare words.** `marketing/Brought.tsx:130` and `:227`, `marketing/Name.tsx:34`, `areas/Waiting.tsx:184` and `:194`, `campaign-links/CampaignLinksScreen.tsx:124` and `:181`, `cohorts/LeadGroups.tsx:148`, `:279` and `:341`, `cohorts/PosthogCohorts.tsx:84` and `:102`, `activity/Entries.tsx:77` and `:182`.
- **Hand-made parts.** `marketing/Brought.tsx` draws its own phone cards (`:333`, `:347`), its column chooser in a `Popover` at a desk (`:213`) and a `PickerSheet` on a phone (`:195`). `marketing/WhyPanels.tsx:100` draws an ad's picture. `funnel/FunnelScreen.tsx:37` draws a list of links. `areas/Waiting.tsx:109` draws figures in a `dl`.
- **Look set by the screens.** `marketing/marketing.module.css` is the console's largest after the client page: 71 look rules in 41 classes, 374 lines. `cohorts/cohorts.module.css` has 35 in 363 lines, `activity/activity-screen.module.css` 7. About 115 in all.
- `marketing/Brought.tsx:112` greys a tick for the last column left. `spend/SpendScreen.tsx:181`, `spend/SpendImport.tsx:99` and `campaign-links/CampaignLinkForms.tsx:77` grey their main button until the form is whole.
- No dialog in the centre in any of these folders.

The one group of places: `places/27.md`.

**Drawings**

- `C-marketing`: figures, by day with its keys, and the table of what each brought. `C-funnel`: the switch, the day, the links and the tables.

The other pages are not drawn. Keep their blocks and take the look from these. Drawings win on look; the code wins on what the screen holds.

**Start from**

`packages/ui/README.md` (charts, share bar, legend); `marketing/ByDay.tsx`; `marketing/WhyPanels.tsx:90-150`; `marketing/Brought.tsx`; `marketing/marketing.module.css`; `cohorts/standing.tsx`; `cohorts/CohortDrawer.tsx:85-215`; `cohorts/CohortSend.tsx:155-258`; `cohorts/LeadGroups.tsx`; `areas/Waiting.tsx`; `funnel/FunnelScreen.tsx`; `spend/SpendTable.tsx`; `campaign-links/CampaignLinksScreen.tsx`; `activity/Entries.tsx`; `driving/DrivingScreen.tsx`.

## Change

Part names are the ones rows 11 to 20 leave in `packages/ui`; its README says what each is for. Colours, corners, heights and speeds are row 7's names and text is row 8's styles: type no value a name holds.

### Part a: Growth

1. **By day** (`marketing/ByDay.tsx`): `ColumnChart`, in place of `Chart`, `Bar`, `DateMark` and `useWidths`, which row 19 has moved into it.
   - It draws what is drawn today: two `parts` a day (Meta beneath, Google above), `was` for the same day before, figures over the columns for 14 days or fewer, and dates that thin out as the days grow.
   - `Legend` above it with the same three words. The days as a table stay beneath, in the same `Disclosure`. The chart is hidden from a screen reader and the table is not, as today.
   - No new chart, no line in place of columns.
2. **Share of each place** (`marketing/WhyPanels.tsx:129`): `ShareBar`, one part, `height` 12, in the table's cell. **Ad pictures** (`:100`): `Photo` with `small`.
3. **What each brought** (`marketing/Brought.tsx`, `marketing/Name.tsx`, `marketing/Agree.tsx`).
   - The five tabs, the switch and the tools keep their places. Rows that break into lines unfold with `ExpandRows`; delete `.opener` and its levels.
   - The columns' chooser stays a `Popover` from its button at a desk and a `Sheet` on a phone, with `Checkbox` rows. The last column left on stays ticked and not in use, with today's line saying why.
   - A figure that opens its people (`marketing/Brought.tsx:227`, `campaign-links/CampaignLinksScreen.tsx:181`) is `FigureOpener` (new, in `packages/ui/Table.tsx` beside `RowOpener`): a button that fills its cell, so the whole cell lights on press, its figure in `FIGURE` over a hairline in `--ui-line-control`, as `C-marketing` draws it. It opens the drawer of people as today. Put it on the library's page and in the README. No `TextButton` is left in these folders.
   - On a phone, `Table`'s cards in place of `.card` and `.three`, with the same names and figures in the same order.
4. **Marketing's figures and people** (`marketing/MarketingScreen.tsx:39-44`, `marketing/MarketingPeople.tsx:86`): `StatTile` and `Drawer`. The tiles sum the ads and open nothing, as today.
5. **Funnel** (`funnel/`): the period switch and the day in today's places, by `Segmented` and `DatePicker`. The links at `funnel/FunnelScreen.tsx:37` are `TextLink`s, as they go to another page. The tables keep their columns.
6. **Waitlist** (`areas/Waiting.tsx`). The whole row opens what the pincode or the place opens today. The launch step's figures (`areas/Waiting.tsx:109`) are small `StatTile`s, its day (`areas/Waiting.tsx:140`) `DatePicker`.
7. **Spend** (`spend/`). Add and Import stay in the head, each a `Drawer` with `ActionBar`, `FilePick` for the file. Removing an entry, from its row or ticked, is at once, with Undo through row 20's restore route.
8. **Campaign links** (`campaign-links/`). The whole row opens the link's drawer. Copy is `CopyButton`, an icon in the row. The name (`campaign-links/CampaignLinksScreen.tsx:124`) is the row's opener. People opens as a `DrawerStep` where it stands over the link's own drawer. Deleting a link asks. So does retiring one (`campaign-links/LinkRecord.tsx:151`), in today's words, since nothing brings it back; the same for several ticked.
9. **Cohorts** (`cohorts/`).
   - `StandingBar` becomes `ShareBar` with its five `parts`, `height` 8, `of` as today. With one part chosen, the others take the faint tone they have today; if `ShareBar` has none, add `lit` (new: the key of the part that stays full). `Square`, `Mark` and `.key` become `Legend`. The five colours come from row 7's names and stay told apart in light and dark. None is gold.
   - The choices at `cohorts/CohortPeople.tsx:166` and `cohorts/Whom.tsx:38` are `ToggleGroup`s since row 14; check them.
   - The whole row opens the cohort's drawer. The row's Send and Call stay in the row and open the drawer at that step.
   - Sending a message keeps every line it counts and its preview (`MessagePreview`), and asks first in the same drawer with `ConfirmSheet`, in today's words. None of the message's words change.
10. **Forms**: row 15 has made Save live in `spend/SpendScreen.tsx:181`, `spend/SpendImport.tsx:99` and `campaign-links/CampaignLinkForms.tsx:77`. Their buttons stand in an `ActionBar`.

### Part b: Reports

11. **Care numbers** (`care/CareNumbersScreen.tsx:42-86`): `StatTile` and `BarChart`, in row 19's colours, the count at the end of each.
12. **Activity** (`activity/`). The person asked for is `ToggleButton` with its cross (`activity/ActivityScreen.tsx:151`), the search for a person `SearchMenu` (`:138`). Entries keep the forms they have: rows in a day's panel, and `Timeline` within a record. The whole entry opens its details, and the time (`activity/Entries.tsx:77`, `:182`) stands as plain words. Rows 16 and 19 do this; check it.
13. **Driving** (`driving/DrivingScreen.tsx:76-79`, `:277`): `StatTile`, `Segmented`, `Table`. `driving/driving.module.css` goes.
14. **Delete the look** in every module css named above, each part its own. What is left places blocks.

## Not in scope

- A chart on a page that has none (Funnel, Spend, Usage, Driving), a chart in place of a table, a figure added or moved. Each would need approval first.
- How a figure is counted, what an ad platform is sent, who may message a cohort. No server file changes.
- The words of any message to a person, and the claims on a landing page.
- `supply-plan/Accuracy.tsx`: row 26. `targets/` and `settings/Rules.tsx`'s lines: row 30. Referrals: row 24. Partners: row 30.
- `flows/`.

## Done when

- `grep -rn "<svg" apps/ops/src/marketing apps/ops/src/cohorts` finds nothing.
- Beside today's pages at 1440 and 390 px, only the parts differ: the same charts, figures, tables, order and words.
- The parts of every chart are told apart in light, in dark and in grey print.
- The pull request says "No layout change" and carries the pictures.

**Checks by name**

- Part a: `e2e/ops/marketing.e2e.ts`, `funnel.e2e.ts`, `waitlist.e2e.ts`, `spend.e2e.ts`, `campaign-links.e2e.ts`, `cohorts.e2e.ts`, `several-together.e2e.ts`; `test/dom/ops-cohorts.test.ts`, `ops-lead-groups.test.ts`, `ops-funnel-csv.test.ts`; `test/node/apps/ops/marketing-words.test.ts`, `spend-csv.test.ts`, `test/node/apps/ops/dom/ops-marketing-lines.test.ts`, `ops-waiting.test.ts`.
- Part b: `e2e/ops/activity.e2e.ts`, `driving.e2e.ts`; `test/dom/ops-care-numbers.test.ts`, `ops-activity.test.ts`, `ops-driving.test.ts`; `test/node/apps/ops/activity-sentences.test.ts`, `test/node/apps/ops/dom/ops-activity-filters.test.ts`.
- Guards: `test/node/architecture/one-library.test.ts`, `shared-controls.test.ts`, `text-contrast.test.ts`, `gold.test.ts` (Google's part of a column is not gold).
- New in `marketing.e2e.ts`: the chart's days and the table beneath it hold the same sums for a 7-day and a 60-day period.
- New in `ops-cohorts.test.ts`: the bar's parts add up to the people, and each part has its word in the legend.

## Questions asked

1. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
