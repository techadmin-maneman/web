# CI's checks finish sooner, by preparing each test file faster

- **Asked:** "Can we split the browser and unit tests in 5 instead of 4? It is making the CI process very long", then "how will you optimize test
  preparation to reduce CI time?" (22 December 2026)
- **Area:** API
- **Size:** S

## Means

A pull request's checks finish sooner because each test file gets ready faster. Every test still runs, asks what it asks today, and shares nothing with another.

## Now

- In five parts a whole run took 21 minutes, against 20 to 23 in four. The slowest unit part took 16.9 minutes, the slowest browser part 14.8.
- A unit part spends 1,056 to 2,319 seconds, summed over its workers, getting its files ready, and 236 to 365 running their tests.
- `test/worker/setup.ts` imports `cloudflare:test`, to which the plugin adds the whole Worker (`src/index.ts`), about 1,400 modules, for each of 522 files. `test/worker/helpers.ts` imports the app too.
- Before each test, one batch of about 700 statements puts the database back, also after a test that wrote nothing.
- Each browser part makes the local database and builds the site and the three apps for itself, about three minutes (`.github/workflows/ci.yml`).

## Change

- Measure first, then change one thing at a time, keeping only what a measurement shows is faster:
  - a server test's setup no longer loads the whole Worker, and a test that never calls the app does not either;
  - the largest libraries are bundled once, not fetched module by module for each file;
  - the database is put back only as far as a test changed it, if that can be known for certain;
  - the browser parts share one build and one local database, made once, if passing them on costs less than making them.
- The parts are balanced by how long their files take, if the slowest part still stands far above the average.

## Not in scope

- Removing, joining or loosening a test, or letting one file see what another left.
- More parts: one account runs about 20 jobs at once.

## Done when

- The same files run and the same number of tests pass, before and after.
- The pull request gives each change's own measurement, and this run's times beside #1157's.

## Questions asked

1. The split into five barely helped; what comes next? **Answer:** "how will you optimize test preparation to reduce CI time?"

## Open

None.
