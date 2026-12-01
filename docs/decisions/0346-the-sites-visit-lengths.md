# 0346. The site's visit lengths are its own

- Status: accepted, on the owner's ruling of 1 December 2026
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

## Consequences

- A changed length in the console no longer reaches the site. Changing what the site says is a change here.
- The site can say a length a package is not booked for; the owner chose the site's words to stand.
