# 0370. The site books only a start time

- Status: accepted, on the owner's approval of 6 December 2026
- Date: 2026-12-07
- Topic: Booking and visits
- Amends [0210](0210-booking-by-start-time.md): the site's forms never fall back to the windows
- Amends [0121](0121-the-site-and-the-app-book-with-the-same-parts.md): `WindowChoice`, its first part, is gone

## Context

Since ADR 0210 a client picks a start time. /book and an invite's page still drew Morning, Afternoon and Evening until
the times loaded, and for good where they failed to. A visitor quick enough, or on a poor connection, booked a window
with no start, which the rest of the system no longer plans by. The owner approved taking it out on 6 December 2026:
"ask again, say why".

## Decision

1. **Times only.** Nothing shows under Time until the times load, but the room a whole day's take is kept
   (`--flow-times-h`, less the evening's for the one visit), so the button and an invite's address keep their places as
   they come in. The windows remain only as the headings the times are listed under.
2. **Times that fail to load say why.** The form's existing line, "We couldn't reach Mane Man. Check your connection
   and try again.", shows above the button as soon as they fail. An answer that takes longer than 20 seconds, as long as
   a booking waits, has failed.
3. **The button asks again.** Pressed with no start chosen, it does not move on, send a WhatsApp code or book. It waits
   for the times, asked for again where they failed, and reads "One moment…" until they come or fail.
4. **The times are shown before they are booked.** Once they come, the day's first open one is chosen, brought into view
   and focused, and the visitor presses on from there. Pressed at /book's address step, the button waits there, and goes
   back to the visit once they come: after a reload there too, which forgets the time they chose. The page ignores taps
   for a moment as the times come, for the second of two on the button.
5. **A window is open where a start in it is.** The form reads this from the starts, not from the API's flag for the
   window, so a window whose last start booking refused is shut with it.

## Consequences

- Every booking from the site carries `starts_at`. The API still takes one without it, for pages opened before the
  release.
- The box Cloudflare's check sits in takes no room in the booking forms until its widget shows, as in a city's hero
  ([0364](0364-the-form-in-the-city-hero.md)): it moved the button 16 px as the form was first touched, which a button
  pressed to wait would show.
- Until the times load, the one visit says it is paid for in the app, as production takes it
  ([0358](0358-the-fit-is-paid-before-it-starts.md)): it said a payment link, and moved the page as it was corrected.
- `WindowChoice` is deleted from `@maneman/ui`: the site was the last to draw it.
- Tests: `e2e/book-times.e2e.ts`, `test/node/site/site-booking.test.ts`.
