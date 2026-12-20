# One date range everywhere

- **Asked:** "One date range everywhere" (the heading of ask 18 in the owner's tech plan for the week of 21 December
  2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, technician app, client app
- **Size:** L

## Means

Every From/To pair in the console, the technician app and the client app becomes one shared date range: a calendar
with presets, typed dates and a clear button. Each screen keeps filtering exactly as it does today.

## Now

- `packages/ui/DateRange.tsx` is one pill over native day pickers. The only screen that imports it directly is the
  Ledger (`apps/ops/src/ledger/LedgerScreen.tsx`); it also reaches Activity (`apps/ops/src/activity/Narrow.tsx`), a
  discount code's uses (`apps/ops/src/discount-codes/EveryUse.tsx`) and the Clients and Leads joined filter
  (`apps/ops/src/lib/ListNarrowing.tsx`) through `PeriodRange` in `packages/ui/TableTools.tsx`.
- Other day fields are native: `DayInput` (`packages/ui/Field.tsx`) on Funnel (`apps/ops/src/funnel/FunnelScreen.tsx`),
  No-shows (`apps/ops/src/payments/NoShowsScreen.tsx`) and the tech app's Leave (`apps/tech/src/me/LeaveScreen.tsx`),
  and bare date fields in Purchasing (`apps/ops/src/purchasing/DraftOrder.tsx`,
  `apps/ops/src/purchasing/ReceiveForm.tsx`), Stock (`apps/ops/src/stock/LotFields.tsx`), the supply plan
  (`apps/ops/src/supply-plan/DemandEvents.tsx`) and a custom order (`apps/ops/src/clients/RaiseCustomOrder.tsx`).
- The plan also names Spend, Settings rules and Leave in the console as From/To pairs of two native fields.

## Change

- Extend `packages/ui/DateRange.tsx` into the one date range component and replace every From/To pair with it.
- On desktop, a calendar in a `Popover` with two months side by side; on a phone and in the technician and client
  apps, one month in a `Sheet` (today's `DateRange` opens the phone's own calendar, `packages/ui/DateRange.tsx`).
  Presets (Today, Yesterday, Last 7 days, Last 30 days, This month, Last month, Custom), typed dates accepted, and a
  clear button.
- Built from: "Every From/To pair and time field | New date range in a `Popover`; new time picker" (the plan's screen
  by screen row for asks 18 and 20). New parts first: the date range with presets goes into `packages/ui` and
  `/_kit`, in the light and dark themes, before any screen uses it.

## Not in scope

- The time picker: ask 20, in the same pull request.
- A single day field that is not half of a From/To pair.
- Changing what any screen filters by.

## Done when

- No native From/To pair is left in the console, the technician app or the client app.
- Pictures at 1440 px show two months in a `Popover`; at 390 px and in the technician and client apps, one month in a
  `Sheet`.
- Each screen that had one filters exactly as it did before.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 18 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "One date range everywhere"
2. Said back: every From/To pair in the console, technician app and client app becomes the one shared date range,
   with a two-month calendar, presets, typed dates and a clear button. Each screen filters exactly as before. Is that
   right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time" (20
   December 2026)

## Open

- Build order: PR 3 of the plan, with ask 20; needs nothing first. Later pull requests reuse this part (the cohorts
  tables, the Done view on Tasks and the Marketing page).
- PR 3 also brings `docs/patterns.md` up to date: it still names `SettingForm` and `ActionCheck`, which no longer exist
  in the code (the plan's note under "How every screen is built").
- The plan says the date range is used only on the Ledger; the code also uses it through `PeriodRange` on the screens
  above. Which of the native fields listed are true From/To pairs is to check while building.
