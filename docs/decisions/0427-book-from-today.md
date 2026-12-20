# 0427. Book from today, with no counts

- Status: accepted, on the owner's approval of the drawings on 20 December 2026
- Date: 2026-12-21
- Topic: Booking and visits
- Amends [0086](0086-the-next-visit-is-offered.md), whose next visit was booked from tomorrow and whose sheet opened a
  week before the day offered, and [0253](0253-replacement-when-due-and-change-of-hair-system.md), whose replacement
  opened never before tomorrow

## Context

The app opened every visit from tomorrow, even where Booking for today let ops take a demo, a service or a replacement
for later today. Its sheet opened a week before the day offered, so a service could not be booked well before it fell
due, and it said how many times were left under each day and how many were open in each part of it, which nobody acted
on.

## Decision

1. **From today.** A demo, a service and a replacement may be booked in the app from today, at the starts Booking for
   today allows from the lead time ops set (`earliestOn`, src/domain/booking/start-offers.ts). A replacement still opens
   from the month its hair patch falls due, now never before today (`replacementOpens`, src/policy/next-visit.ts).
2. **First fits stay next-day**, as the hair patch is packed the evening before.
3. **Any day to the horizon.** A next service may be booked on any day from today to the horizon, however far off its
   due day (`bookableDays`, src/domain/visits/next-visit.ts). The horizon is counted from tomorrow, as before.
4. **The sheet opens on today**, with the due day marked, and a line under Earliest to book that day.
5. **No counts.** A day or part of a day says nothing of how many times are left; one with nothing open still says Fully
   booked.

## Consequences

- The day offered (`offeredDay`) is unchanged: the due day, or tomorrow once it has passed.
- The console books by its own range (`bookableRange`, src/domain/booking/visit-booking.ts), unchanged.
