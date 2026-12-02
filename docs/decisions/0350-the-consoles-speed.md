# 0350. The console's speed

- Status: accepted, on the owner's ruling of 2 December 2026
- Date: 2026-12-02
- Topic: The ops console
- Amends [0031](0031-access-and-audit.md)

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
3. **mm-api is minified**, its source maps kept for Sentry, so a cold isolate has less to compile. Building each
   surface's app only when first asked was measured and left: it takes 2 ms; the bundle's evaluation is the cost.
4. **The console fetches every page's code once it has opened** (`preloadScreens`, `packages/ui/lazyScreen.ts`), two
   seconds on, four files at a time while the browser is idle, and the pages those make in a later round; none where
   the browser asks to save data. A page opened later draws without waiting for its files.
5. **A page opened again shows its last answer at once** and reads again behind it. A read made anew for each opening
   gives `useLoad` a key naming everything it asks, so it is found again and never another's: each answer is kept
   under the key its read was asked under, and a key changed in place shows its own last answer or loading, never the
   last key's rows. The dispatch board keeps its last board for each week and city.
6. **A release out under the open console loads it afresh at the next page.** Each build writes `build.json` with its
   commit; the console reads it every two minutes and as it comes back into view, and once it names another build the
   next page a link opens is a full load, on the release's own files (`packages/web-kit/new-build.ts`), in place of a
   sheet's entry where one is open. Back and Forward still move in place, on the code the tab already holds. A tab
   holds every page's code within seconds of opening (point 4), so a release seldom removes one it has yet to fetch;
   one that does still loads the page again once, as before. That full load drops what was typed and not saved on the
   page being left, as moving away from it in place already does.

## Consequences

- From India a read costs one crossing to Tokyo and a few short trips there, where it cost one to Singapore and several
  long ones on to Tokyo.
- A read that runs and whose entry then fails was read and not answered; the log holds no look that was not given.
- A page's part whose fetch failed in the background may stay failed in a browser that keeps a failed module, so its
  opening loads the page again once, as a release's missing file does.
- A board reopened from what was kept and then refused shows the failure, not the board, as before; a page refused a
  write because its data changed reads afresh, nothing kept shown under "Here's the latest".
- The console's first visit fetches all its code, about 500 KB compressed in all, in the background; a phone saving
  data fetches each page's as it opens, as before.
- Staging measures the console as production does: production's service token is on the Staff list, view only (the
  owner's go of 2 December), so the walk can be run against either.
