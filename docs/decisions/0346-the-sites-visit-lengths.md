# 0346. The site's visit lengths are its own

- Status: accepted, on the owner's ruling of 1 December 2026. Amended 6 December 2026, on the owner's ruling: the
  consultation and fit in one visit is as long as ops set it in the console, and the site's lines for it name no
  length (decision 4)
- Amends [0102](0102-window-times.md), [0213](0213-the-sites-second-copy-round.md) (decision 6) and [0325](0325-search-pages-and-opening-hours.md) (decision 3), which had the site's lengths the console's
- Date: 2026-12-01
- Topic: The site

## Context

[0102](0102-window-times.md) had the site's prose say each kind's length as ops set it on its service:
`/api/site-words` answered the lengths, and each build made them the site's length lines. Once the standard first fit
was retired, the build took the first fit offered, so a package booked longer could change what every page said. A
build that reads no API, a local one, fell back to the scheduling blocks: a first fit of three hours.

The owner ruled on 1 December 2026 that the site's lengths stand apart from the console: 90 minutes for a first fit,
60 minutes for a service visit.

## Decision

1. **The site says its own lengths** (`site/src/content/service.ts`): a consultation 60 minutes, a first fit 90
   minutes, a service visit 60 minutes. Its prose, the referral pages and the guides read them there.
2. **Nothing in the console changes them.** `/api/site-words` no longer answers lengths, the build no longer lays any
   over the site's, and staging's site-words job no longer rebuilds the site when one changes. The Words page can
   still publish other words for the same lines, as for any line.
3. What the console books each service for is unchanged: the booking, the schedule and the app keep reading it.
4. **The one visit's length is the console's, and the site names none** (6 December 2026). Ops set how long a
   consultation and fit in one visit is booked for in Settings › Booking (`one_visit_minutes`, two hours to begin
   with), and the site, the app and the console hold it for that. The site's lines for the one visit say no length, so
   ops can change it without a line saying otherwise: the plan's choice reads "Consultation and fit", and the booked
   lines name the visit. `/api/site-words` still answers the length, each build still lays it over the site's own
   (`visitLength.oneVisit`), which the Words page does not list, and the site-words job still rebuilds the site when it
   changes. No line reads it now; it is kept so that a line can name it again by a change of copy alone, at the cost
   of a rebuild that changes nothing when ops change the setting.

## Consequences

- A changed length in the console no longer reaches what the site says. The one visit's still reaches its build,
  where no line reads it. Changing what the site says of the others is a change here.
- The site can say a length a package is not booked for; the owner chose the site's words to stand.
