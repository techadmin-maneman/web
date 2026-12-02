# 0350. The console's speed

- Status: accepted, on the owner's ruling of 2 December 2026; amends [0031](0031-access-and-audit.md)
- Date: 2026-12-02
- Topic: The ops console

## Context

The owner found the console slow between screens, in production and on staging, and now and then saying "This page
didn't open", and asked for the root cause and a plan to make it world class. Measured on 2 December, through Access's
service token from India, the console's walk through its screens and each call's Server-Timing:

- **Production's database is in Tokyo** (D1's APAC primary, NRT) while mm-api was placed in Singapore, beside staging's
  database: about 80 ms a round trip in production against 10-15 ms on staging.
- **Every read waited on 3 to 10 round trips**: its audit entry first, then the caller's access in two, then the
  screen's own reads, often one after another where they could go together.
- **A cold API isolate cost about half a second more**: a 4.7 MB bundle compiled and evaluated before the first request.
  Half of production's calls in a row met one.
- **A screen's first visit loaded its code after the click, then its data**: 2 to 16 files, then the reads; nothing was
  kept, so a screen opened again read everything again. First visits took 0.8 to 3.5 s, visits again 0.4 to 1.4 s.
- **"This page didn't open"** was a screen's code that could not be fetched (Sentry: "Failed to fetch dynamically
  imported module", 11 on staging and 1 in production): a tab open across a release asks for files the release removed.

## Decision

1. **mm-api runs beside its database**: production's Worker is placed in Tokyo (`aws:ap-northeast-1`), staging's stays
   in Singapore with its database.
2. **A console read waits on at most two round trips**, one for the caller and one for its screen; the clients list,
   which reads the task board first, three. `test/worker/ops/round-trips.test.ts` holds each screen's read to it.
   - The caller's access is read in one: the switch, the zones, the listing and the roles go together.
   - A look's audit entry is written beside its route's reads, and its answer waits for the entry, refused with 503 when
     it could not be written, as before: nothing is answered whose entry was not written. A change still writes its
     entry before it runs (0031).
   - A screen's own reads that do not depend on each other go together.
3. **mm-api is minified**, its source maps kept for Sentry, so a cold isolate has less to compile.

## Consequences

- From India a read costs one crossing to Tokyo and a few short trips there, where it cost one to Singapore and several
  long ones on to Tokyo.
- A read that runs and whose entry then fails was read and not answered; the log holds no look that was not given.
- Staging measures the console as production does: production's service token is on the Staff list, view only (the
  owner's go of 2 December), so the walk can be run against either.
