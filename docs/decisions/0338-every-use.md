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
   - A use taken off again is left out.
   - It is found by any part of a client's name or a code, by one code, or by the month it was made in.
   - It comes 50 at a time, the next page from the last use's time and ID.
   - It is asked as the codes are (Finance VIEW, Money under roles), kept to the reader's places: each use to its
     client's city.
2. **The page:** a Codes and Every use switch under the figures.
   - Every use shows its search and its Code and Month choices above a table: date, code, client, visit, discount,
     applied by. A phone draws a row a use.
   - Each client opens their page.
   - "Not yet" stands for a booking not yet a visit and a discount not yet priced.
   - Older uses come with Show older.

## Consequences

- The prototype's per-code "Download uses" and the figures' renamed tiles are not built; they wait for the owner.
- Tests:
  - `test/worker/ops/discount-code-uses.test.ts`, for the read;
  - `e2e/ops/discount-uses.e2e.ts`, for the page.
