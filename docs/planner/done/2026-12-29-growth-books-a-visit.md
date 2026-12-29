# A Growth member can book a visit for a lead

- **Asked:** "BUG: booking a visit fails for Growth staff" (29 December 2026)
- **Area:** API
- **Size:** S

## Means

A member with Growth alone books a visit for a lead from the console, as the roles allow. Today the booking ends in a
server error. Nothing about who may book whom changes.

## Now

- On the console's routes `requireStaffAccess` runs before `keyedWrite` (`src/app.ts:272`).
- For a caller whose own role does not reach the route everywhere but who has Growth, it calls `asksOfALead`. With no
  `:id` in the path, `clientNamed` reads `c.req.json()`, which uses up the raw body (`src/http/lead-asked.ts:24`).
- `keyedWrite` then calls `c.req.raw.clone()` for the request's hash and throws (`src/http/idempotency.ts:220`). It needs
  an `Idempotency-Key`, so tests without one pass.
- `POST /api/visits` is the only `orGrowthsLead` write with no `:id` (`src/policy/console-routes.ts:66`).

## Change

- `clientNamed` reads a clone of the raw request, so the body stays unread for what follows.
- The comment "Kept by Hono" is corrected.

## Not in scope

- `keyedWrite` does not move to `c.req.text()`: it hashes binary uploads too.
- Production and its data.

## Done when

Each written first and seen to fail, with an `Idempotency-Key` and the staff list enforced:

- A Growth-only member books a lead's free demo: 201. The same key and body again give the same answer and one visit.
- The same key with a different body is refused as it is today.
- A Growth-only member booking a fitted client gets the usual `not_permitted` refusal, not a 500.
- A malformed body gets a 400, not a 500.

## Questions asked

1. Does it go before the consent change? Options: 1. Yes; 2. Together; 3. Something else. **Answer:** "PR 1 first; PR 2 does not wait on it."
2. Said back: the owner wrote the change, its cause and its tests; it goes on the plan as they wrote it. Is that right?
   **Answer:** "Add these to the open PR list"

## Open

None.
