# 0476. A visit moved on a call

- Status: accepted
- Date: 2026-12-28
- Topic: Messages and the CRM

## Context

A call may book a demo ([ADR 0475](0475-a-demo-booked-on-a-call.md)). Somebody who has a visit to come and cannot make it should
have it moved before they hang up, by the rules the app moves one by ([ADR 0046](0046-moving-and-cancelling.md)).

## Decision

- The calling provider asks for a visit to be moved by `POST /api/hooks/calls/move`, proved as the free times are. It names a day
  and a time, and never a visit: it is the one visit to come of whoever the call is with. With two, Care ask which.
- It is moved as the app moves one in place: under the terms it was sold on, its own technician first, by `holdSlot` and
  `moveInPlace`. A kind clients do not move themselves is Care's.
- It is moved only where that costs nothing, counted from when the request came in. Where there is a charge the answer is `late`,
  before any time is offered, and says that there is one, never how much. Care do it.
- Of two moves of one visit, the one asked for last stands, whoever asked and however they land. A move counts from when its hold
  was confirmed: when a call's request came in, or the app's button was pressed. One overtaken by a later is let go, and what was paid
  for it given back.
- A call's hold refuses itself where the visit is not as it was looked at, or another move of it waits. `moveInPlace` writes
  nothing over a visit that changed since its look: it looks again, three times at most, and then leaves it to the half-hour pass.
- Ops' own move is never written over by one asked for before it.
- `moved` is said only where the visit is at that time by a move of this call's, or one to that time waits to be booked.
- The move is in Activity as `visit.move`, by the assistant, written with the move itself.

## Consequences

- A move waiting to be booked has another time asked for passed to Care. It waits seconds, as a rule.
- Two moves asked for in the same millisecond leave the visit where the last to land puts it.
