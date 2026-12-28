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
- Whoever was told WhatsApp will confirm, a demo or a move, and has nothing booked or moved five minutes on, is Customer Care's task:
  "Told it's booked, and it isn't" or "Told it's moved, and it isn't". It is read from what they said yes to (`late_yeses`) held against
  what they have, so nothing that failed has to be remembered. It goes once they have it, once anything of theirs is booked, moved or
  called off since they said it, or once a call reaches them. A stop does not take it away: they wait at home.

## Consequences

- A call to us that is not settled shows its task an hour after the yes. As a rule it is settled in minutes, and shows it then.
- A move waiting to be booked has another time asked for passed to Care. It waits seconds, as a rule.
- Two moves asked for in the same millisecond leave the visit where the last to land puts it.
- The console says which call booked a visit, whatever was changed since, and which moved it to where it is, until anybody moves it
  again. Both lead to the call on the client's Timeline, and the call to the visit or to Care's task. The client's app is told of neither.
- A consent refused is withdrawn only where it took back a yes, however old, or the yes news of launches read as; a first no said on
  a call or anywhere else is not given.
