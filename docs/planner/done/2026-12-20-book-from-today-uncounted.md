# Book demos, services and replacements from today, with no slot counts

- **Asked:** "Book demos, services and replacements from today; no slot counts" (the heading of ask 38 in the owner's
  tech plan for the week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** client app, API
- **Size:** M

## Means

The client app's booking screen stops showing how many times are left or open. A client can book a demo, a service or
a replacement for today from the lead time ops set, and a next service on any day from today, while first fits stay
next-day. The screen opens on today with the due day marked.

## Now

- The booking screen shows how many times are left under each day ("17 left") and how many are open beside morning,
  afternoon and evening (`left` and `open` in `apps/app/src/content/booking.ts`, lines 139 and 142, drawn by
  `TimeChoice` in `packages/ui/TimeChoice.tsx`).
- A service can be booked from tomorrow only (`bookableDays` in `src/domain/visits/next-visit.ts`, line 227, ADR 0086).
- The screen opens on 14 days starting a week before the due day, with no way to go earlier (`OFFER_WEEK` in
  `apps/app/src/booking/BookingSheet.tsx`, line 57).
- Today stays shut in the app for every kind of visit, even though the Booking for today setting allows same-day demos,
  services and replacements from the 3-hour lead time. Traced in code, not tested in the app.

## Change

- Remove both counts; a day or part of the day with nothing open still says Fully booked.
- A client can book a demo, a service or a replacement for today, from the lead time ops set, as the Booking for today
  setting allows.
- First fits stay next-day, because the hair patch is packed the evening before.
- A next service can be booked on any day from today up to the horizon, however far off its due day is; a replacement
  still opens from the month its hair patch falls due.
- The screen opens on today with the due day marked.
- A new ADR records this against ADR 0086 (`docs/decisions/0086-the-next-visit-is-offered.md`).
- Built from: "Client app booking sheet | `DateStrip` and `TimeChoice` without counts" (the plan's screen by screen row
  for ask 38).

## Not in scope

- First fits for today: they stay next-day.
- When a replacement opens: still from the month its hair patch falls due.
- The Booking for today setting itself.

## Done when

- The booking screen shows no counts.
- Tests book a demo, a service and a replacement for later today.
- A test books a service for a day well before its due day.
- A first fit for today is still refused.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 38 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Book demos, services and replacements from today;
   no slot counts"
2. Said back: the app's booking screen loses its counts, opens on today with the due day marked, and lets a client book
   a demo, service or replacement for today from the lead time, and a next service on any day from today. First fits
   stay next-day. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes,
   two at a time" (20 December 2026)

## Open

- Build order: PR 7 of the plan, with asks 31 and 36; needs PR 6 merged first.
