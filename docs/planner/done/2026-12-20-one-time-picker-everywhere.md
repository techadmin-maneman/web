# One time picker everywhere

- **Asked:** "One time picker everywhere" (the heading of ask 20 in the owner's tech plan for the week of 21 December
  2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console
- **Size:** M

## Means

Every time field uses one shared picker, tapped or typed, in 15-minute steps with quick picks such as Now. It replaces
both the browser's time popup and Technician Hours' own list. The booking slot picker stays as it is.

## Now

- `packages/ui/TimeInput.tsx` wraps the browser's native time popup. It is used by Log contact
  (`apps/ops/src/leads/LogContact.tsx`), New task (`apps/ops/src/tasks/NewTask.tsx`), Close visit
  (`apps/ops/src/clients/CloseVisit.tsx`), Settings rules (`apps/ops/src/settings/RuleFields.tsx`) and windows
  (`apps/ops/src/settings/WindowTimes.tsx`).
- Technician Hours uses its own list of 76 quarter-hours from 05:00 to 23:45
  (`apps/ops/src/technicians/TechnicianHours.tsx`, line 33).
- The booking slot picker is `TimeChoice` (`packages/ui/TimeChoice.tsx`).

## Change

- One shared time picker that replaces both `TimeInput` and Technician Hours' list: tap or type, 15-minute steps, quick
  picks such as Now.
- Built from: "Every From/To pair and time field | New date range in a `Popover`; new time picker" (the plan's screen
  by screen row for asks 18 and 20). New parts first: the time picker goes into `packages/ui` and `/_kit`, in the
  light and dark themes, before any screen uses it.

## Not in scope

- The booking grid: `TimeChoice` (the slot picker) and `DateStrip` (its days) stay as they are.
- The date range: ask 18, in the same pull request.

## Done when

- Every time field uses the shared picker.
- Technician Hours saves the same values as before.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 20 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "One time picker everywhere"
2. Said back: one shared time picker, tap or type in 15-minute steps with quick picks such as Now, replaces the
   browser's time popup and Technician Hours' list. The booking slot picker stays as it is. Is that right?
   **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time"
   (20 December 2026)

## Open

- Build order: PR 3 of the plan, with ask 18; needs nothing first.
