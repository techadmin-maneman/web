# 0338. Discount codes: every use

- Status: accepted
- Date: 2026-11-30
- Topic: The ops console

## Context

The 22 November redesign gives Discount codes two views under its figures: the codes, and every use of them. The
codes' list, its chips and its figures were built in #995; every use needed a read of its own. The owner asked for it
after access control, and approved the plan on 30 November 2026.

## Decision

1. **The read:** `GET /api/discount-code-uses` (`src/domain/money/discount-uses-list.ts`).
   - Every use of every code, newest first: when it was made, the code, the client, the visit's kind, what it took
     off, and who applied it (the client's app, a technician or a member of staff).
   - Only uses that stand are listed, as the codes' figures count them: not taken off again, not on a hold let go or
     past its time, and not on a cancelled visit. A use on a booked hold shows the visit it became.
   - It is found by any part of a client's name or a code, by one code, or by the days in India it was made on ([0392](0392-rows-deleted-together-totals-and-periods.md)).
   - It comes 50 at a time, the next page from the last use's time and ID, asked with the same search and choices.
   - It needs Finance VIEW (Money under roles), and is kept to the reader's own cities: each use to its client's city.
2. **The page:** a Codes and Every use switch under the figures.
   - Every use shows its search, its Code choice and its days above a table: date, code, client, visit, discount,
     applied by. A phone draws a row a use, the whole row opening the client.
   - The Code choice offers the codes the Codes view lists before anything is typed there: the latest 200 made. An
     older code is found by typing it.
   - Each client opens their page.
   - "Not booked yet" stands for a booking not yet a visit, and "Not priced yet" for a discount not yet priced.
   - The search is asked once typing pauses, as the Codes view's find is.
   - Older uses come with Show older. A read that fails says so where the uses stand, the search and choices kept.

## Consequences

- The prototype's per-code "Download uses" and the figures' renamed tiles are not built; they wait for the owner.
- Tests:
  - `test/worker/ops/discount-code-uses.test.ts`, for the read;
  - `e2e/ops/discount-uses.e2e.ts`, for the page.
