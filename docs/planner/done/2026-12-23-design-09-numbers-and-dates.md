# One writer for money, dates, times and counts

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 9
- **Area:** packages, with both apps, the console and the site
- **Size:** M. One pull request, in two groups of commits (a, then b)
- **Needs first:** 3 (the customer app's words), 4 (the technician app's words), 5 (the console's words). They change the same content files, and their words win.
- **May change what a person sees:**
  - Change 11, console and customer app: where one app writes the same thing two ways, as "Rs. -X" and "−Rs. X", the stray takes the form the rest of that app uses.
  - Times always show minutes: "12:00 pm", not "12 noon" or "12 pm".

## Means

An amount, a day, a time, a length, a count, a share, a distance and a phone number are each written one way in an app. A screen asks a named writer for the words and never builds them itself.

## Now

- **The shared writers are good and mostly used:** `packages/web-kit/money.ts`, `figures.ts`, `dates.ts`, `plain-date.ts`, `visit-length.ts`.
- **Times drop ":00".** `indiaClock` and `dayClock` in `dates.ts`; `timeOfDay` and `timeRange` in `src/lib/time-range.ts` also say "12 noon". 79 files in the apps, 3 in the library and 2 on the site call one of the four. The server's messages call them too.
- **Below zero.** `rupees(-50000)` puts the hyphen after "Rs.", as "Rs. -X". Three places put the sign right by hand: `apps/ops/src/partner-commission/PartnerCommission.tsx:43`, `counts/CountTask.tsx:213`, `content/usage.ts:53`.
- **The four strays the change names:** `apps/ops/src/referrals/Partners.tsx:93`, `apps/ops/src/content/dispatch.ts:95` ("1.5 h booked"), `packages/ui/SideNav.tsx` (`{count}`, not grouped), `apps/app/src/booking/steps/PayStep.tsx:82` (time before day).
- **Lengths by hand** in `apps/ops/src/content/common.ts:67`, `technicians.ts:46`, `no-shows.ts:112`, `today.ts:9`, `care.ts:171`, `packages.ts:61`, `settings.ts:654`, and `apps/tech/src/content.ts:479`.
- **No singular:** "1 days" in `apps/ops/src/content/settings.ts:744, 745, 815, 902`, `packages.ts:50, 52, 62, 63`, `purchasing.ts:172`, `partners.ts:37, 50`, `service-every.ts:9, 11`; "every 1 weeks" in `apps/app/src/content/hair-systems.ts:9`.

All 134 places: `places/09.md`.

**Drawings**

- **P-b7:** "Sat 26 Dec, 10:00 am", "Rs. X,XXX", "Incl. GST". **D-when, D-home:** the customer's times. **E-job:** "9.4 km, 25 min drive".
- **E-today** draws "Wed, 23 Dec" with a comma. The approved sheet has none, and the sheet wins.

**Start from**

1. `packages/web-kit/money.ts`, `figures.ts`, `dates.ts`, `plain-date.ts`, `visit-length.ts`; `src/lib/time-range.ts`.
2. `apps/ops/src/content/common.ts:55-80`, `apps/tech/src/lib/when.ts`, `apps/app/src/content/common.ts:95-112`.
3. `test/node/packages/web-kit-formats.test.ts`.

## Change

### The format sheet

X stands for any digit in an amount.

| Kind                  | Site                                | Customer app                             | Technician app                 | Console                                                     | Writer                              |
| --------------------- | ----------------------------------- | ---------------------------------------- | ------------------------------ | ----------------------------------------------------------- | ----------------------------------- |
| Money                 | Rs. X,XXX                           | Rs. X,XXX                                | Rs. X,XXX                      | Rs. X,XXX                                                   | `rupees`                            |
| Below zero            | none                                | −Rs. X                                   | −Rs. X                         | −Rs. X                                                      | `rupees`                            |
| A change in money     | none                                | none                                     | none                           | +Rs. X, −Rs. X, and a bare 0 after "Rs." for no change      | `rupeesChange` (new)                |
| Paise                 | one payment, refund or invoice only | the same                                 | the same                       | the same; totals and averages are whole                     | `rupees`; `roundRupees` for a total |
| An amount in a box    | none                                | none                                     | none                           | 2000, or 123.50                                             | `rupeesTyped`                       |
| Time                  | 9:00 am, 12:00 pm                   | the same                                 | the same                       | the same                                                    | `clockOf`, `clockAt` (new)          |
| Times, from and to    | 10:00–10:30 am                      | 10:00–10:30 am, 11:30 am–12:00 pm        | 11:30 am to 12:00 pm           | 9:00 am to 12:00 pm                                         | `clockRange` (new)                  |
| Day                   | as today                            | Sat 12 Dec                               | Sat 12 Dec                     | Sat 12 Dec                                                  | `plainDay`                          |
| Day, another year     | as today                            | Tue 5 Jan 2027                           | the same                       | the same                                                    | `plainDay`                          |
| Day and time          | none                                | Sat 12 Dec, 12:30 pm                     | the same                       | the same                                                    | `dayTime` (new)                     |
| Days, from and to     | none                                | 20 to 26 Dec                             | 20 to 26 Dec                   | 20 to 26 Dec                                                | `plainRange`, "to" between          |
| Length                | 90 minutes, 2 hours 15 minutes      | the same                                 | 1 h 30 min, 45 min             | 1 h 30 min, 45 min                                          | `lengthWords`; `lengthShort` (new)  |
| Count                 | 1,693                               | 1,693                                    | 1,693                          | 1,693                                                       | `quantity`                          |
| So many of a thing    | 1 day, 3 days                       | the same                                 | the same                       | the same                                                    | `counted` (new)                     |
| Share, 10% and up     | 94%                                 | 94%                                      | 94%                            | 94%                                                         | `percent` (new)                     |
| Share, below 10%      | 1.3%, 5%                            | the same                                 | the same                       | the same                                                    | `percent` (new)                     |
| A change in share     | none                                | none                                     | none                           | +14%, −7.5%, 0%                                             | `percentChange` (new)               |
| Distance              | none                                | none                                     | 240 m, 1.4 km                  | 240 m, 1.4 km                                               | `distance`                          |
| A drive               | none                                | none                                     | 9.4 km, 25 min drive           | the same                                                    | `driveWords` (new)                  |
| Service interval      | as today                            | every 4 weeks, every week, every 30 days | every 28 days, every day       | every 28 days, every day                                    | the app's `written.ts`              |
| Patch size and colour | as today                            | as today                                 | 10 × 8 in · #1B                | the same                                                    | `patchSize` (new)                   |
| Phone number          | as today                            | as today, masked where it is             | +91, then five and five digits | the same                                                    | `mobileWords` (new)                 |
| GST                   | as today                            | as its approved words say                | Rs. X incl. GST                | Rs. X,XXX incl. 18% GST; no rate known: Rs. X,XXX incl. GST | the app's `written.ts`              |
| Nothing there         | none                                | the row is left out                      | the row is left out            | a dash, read "None"                                         | `NoValue`                           |

A few rules the sheet cannot show:

- **The year.** A day that is not in this year carries it. A date a person keeps for years (client since, fitted, joined, invoice, consent, notice in force) keeps its year always and has no weekday: "26 Nov 2026" (`fullDate`, `longDate`).
- **The long day** stays where the customer app draws it as a title: "Saturday 26 Dec" on Home's card and the visit's page, "Monday 25 January" once booked.
- **Shares.** Whole from 10% up. Below 10%, one decimal, left off when it is 0: 0.8%, 1.3%, 5%. So never "94.0%". 9.96 is "10%". A rate somebody typed (GST, an advance) shows as typed.
- **None on the console.** In a table, none is the dash. In a tile, a fact or a total, it is 0, with "Rs." before it for money.
- **The minus** is "−" (U+2212), never a hyphen. Spaces inside a figure do not break: `keptWhole`, as today.

### Part a: times

1. **`packages/web-kit/dates.ts`.** Add `clockOf(instant)`, "9:00 am"; `clockAt("17:00")`, "5:00 pm"; and `clockRange(from, to, join)`, `join` being `"to"` or `"dash"`. With the dash, "am" or "pm" is said once when both ends share it. With "to", always twice. Leave `indiaClock`, `dayClock` and `src/lib/time-range.ts` as they are: the server's messages, exports and notes keep their words. Say in the comment of each which side it is for.
2. **Move every caller** in `apps/*/src`, `packages/ui` and `site/src` to the new three. `apps/tech/src/lib/when.ts:44-57`: `clock` becomes `clockOf`, `arrival` uses `clockRange(…, "to")` and no longer takes the dash out by hand. `apps/app/src/content/common.ts:103-110` and `profile.ts:186` use the dash. `apps/ops/src/settings/WindowTimes.tsx:47` and `dispatch/days.ts:59` use "to", as the rest of the console does.
3. **The site** takes the new three where a time is made by code: the start times to pick, the arrival on Booked and in the invite. Times typed inside its sentences stay.
4. **Tests.** About 300 lines in 79 test files say "9 am", "12 pm" or "12 noon". Change those about screens. Those about messages (`test/worker/`, `test/node/api/lib-time-range.test.ts`) must pass untouched.

### Part b: the rest

5. **`money.ts`.** `rupees` writes a real minus before "Rs.". Add `rupeesChange`. `rupeesTyped` gives two places when there are paise ("123.50"). Delete the three hand-made signs and `apps/ops/src/clients/RefundPayment.tsx:117`, `purchasing/ClaimSteps.tsx:28`, `suppliers/SupplierItems.tsx:85`, `technician-pay/PayForms.tsx:89` and `discount-codes/discount-draft.ts:69-70`'s own division by 100.
6. **`figures.ts`.** Add `counted(n, one, many)`, `percent(value)`, `percentChange(value)` (both take the per cent, not the share of one), `driveWords(minutes, km)` (minutes alone when km is `null`; under 1 km in metres) and `patchSize(length, width)`. **`visit-length.ts`**: `lengthShort`; and `lengthWords(1)` is "1 minute". **`plain-date.ts`**: `dayTime(instant)`. **`mobile.ts`**: `mobileWords`, taken from `apps/ops/src/lib/phone.ts`, which keeps its two worded cases and calls it.
7. **One file an app** for the forms that are its own: `written.ts` in `apps/ops/src/lib/`, `written.ts` in `apps/app/src/lib/`, `written.ts` in `apps/tech/src/lib/` (new). Each holds the app's GST line, service interval and range join, and nothing the shared writers do. The site needs none.
8. **Totals** on Spend, Funnel, Campaign links, Discount codes and Ledger use `roundRupees`, as Marketing does. Rows that are one payment keep paise.
9. **Strays on the console.**
   - Lengths: every hand-made one above becomes `lengthShort`. `content/today.ts:9` no longer rounds 119 minutes down to "1 h"; a day or more is `counted`.
   - Days: `shortDate` in a screen becomes `plainDay`; `lib/day-near.ts` is deleted for it. The same date in a list and in its drawer is one form: `grievances/GrievancesScreen.tsx:79`, `deletion-requests/DeletionsScreen.tsx:74`, `number-changes/NumberChangesScreen.tsx:71`, `cities/CityPrices.tsx:95`, `technician-pay/GradeFrom.tsx:181`, `settings/WindowTimes.tsx:59, 188` take `plainDay`.
   - "Mon, 7 Dec" in `packages/ui/period-words.ts:17` and `cohorts/LeadGroups.tsx:241` loses its comma. So does the pattern beside it that looks for one.
   - "at" between a day and a time becomes the comma: `marketing/MarketingScreen.tsx:57`.
   - Counts through `quantity`: `SideNav`, `Panel.tsx:71`, `Segmented.tsx:47`, `Popover.tsx:162`, `Apart.tsx:38`, and every bare number given to `StatTile`.
   - Shares through `percent`: every one made by `pct` in `marketing/figures.ts:34` (both arguments go), `marketing/WhyPanels.tsx:19, 135`, `care/CareNumbersScreen.tsx:35`, `content/cohorts.ts:22`, `content/funnel.ts:42`, `content/technicians.ts:58`, `content/driving.ts:46`, `content/quality.ts:75`, `content/usage.ts:59`, `content/supply-plan.ts:134`. Changes through `percentChange`: `content/supply-plan.ts:138, 146`, which write "0%", not "+0%", and `content/usage.ts:51`.
   - `content/no-shows.ts:119` and `content/dispatch.ts:409` use `distance` and `driveWords`. `custom-orders.ts:23` and `timeline.ts:122` use `patchSize`.
   - A typed dash becomes `NoValue`: `clients/Consents.tsx:68, 69`. A 0 after "Rs." in a table becomes the dash: `tools/ToolTable.tsx:169`, `technicians/KitPanels.tsx:408`. `usage/Places.tsx:57` writes a dash for 0.
10. **Strays in the apps.** Customer: `PayStep.tsx:82`, `home/HeldBookingCard.tsx:30` and `payments/entry.ts:76` say the day, a comma, the time; "30 min more" (`content/booking.ts:35`) says "30 minutes more"; a friend's month is `listMonth` on both pages ("September", with the year when it is another), and `refer/TrackerScreen.tsx:26`'s own month writer goes. Technician: `dayDate` (`when.ts:36`) is `plainDay`; "1 hour, done by" (`content.ts:911`) is "1 h, done by"; `content.ts:391` says the day first; `content.ts:532` uses `driveWords`.
11. **The guard**, `written-once.test.ts` in `test/node/front-ends/` (new). In `apps/*/src`, `packages/ui` and `site/src` it fails on: `indiaClock`, `dayClock`, `timeOfDay`, `timeRange`; `.toFixed(`; `/ 100` beside a word naming money; a template that ends in ` min`, ` h`, `%`, ` km` or ` days` after a value; `"Rs. ` before a value. It passes over the writers, `*-csv.ts`, `flows/`, and a short list in the test (a chart's "4.2k", "4.6 of 5", "Rs. X.X" back for a rupee), each with its reason.
12. Run `npm run gen`: the word lists are made from the content files.

## Not in scope

- The unit beside a box, out of the label: rows 13 and 17 draw the box. This row only leaves the writers ready.
- Which side a figure stands on in a table: row 16.
- The site's sentences, and "to" in its ranges: they wait with its words.
- Messages, push notices (`apps/tech/sw/`), calendar files, exports, invoices, and anything `src/` writes. `apps/ops/src/flows/`.
- A gap that says something of its own ("Not priced", "Not counted yet"): the approved words settle those.

## Done when

- The console's Partners list shows "−Rs. X" for a partner paid too much.
- Shares below 10% show one decimal, and none shows "94.0%".
- No screen on any surface shows "12 noon", or a time without minutes, apart from the site's own sentences.
- Dispatch says "1 h 30 min booked" under a technician.
- Every line of the sheet has its test.

**Checks by name**

- Update: `web-kit-formats.test.ts`, `test/node/apps/tech/tech-when.test.ts`, `test/node/apps/ops/ops-dates-and-names.test.ts`, `test/node/front-ends/app-money.test.ts`, `tech-clock.test.ts`, `test/dom/ui-date-and-time-pickers.test.ts`, and the `e2e/` lines that name a time.
- Must pass untouched: `test/node/api/lib-time-range.test.ts`, everything in `test/worker/`.
- (new) `format-sheet.test.ts` in `test/node/front-ends/`: one test for each line of the sheet above, by surface, with the example in it. Include noon, midnight, New Year's Eve against 1 January, an amount of minus fifty paise, 0%, 0.8%, 5%, 9.96%, 10%, 94%, 1 day, 999 m and 1,000 m.
- (new) `written-once.test.ts`: step 11.

## Questions asked

1. How should a time on the hour read? **Answer:** "Always show minutes"
2. Change 11, as this ticket gives it? **Answer:** "ok with the others"
3. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A message or an export whose words change in a test: undo that step and say which in the description.
- A place where the approved words (rows 3 to 5) give another form for a figure: use theirs and list it in the pull request.
- Anything else a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and wait.
- No path here is in `SENSITIVE_PATHS`, and `packages/web-kit/package.json` does not change: every writer goes in a module it already exports.
