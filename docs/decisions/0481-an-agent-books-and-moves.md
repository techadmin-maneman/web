# 0481. An agent books and moves a visit by tools of its own

- Status: accepted
- Date: 2026-12-30
- Topic: Messages and the CRM
- Amends [0473](0473-free-times-on-a-call.md): point 4, as these answers have longer than two seconds.
- Amends [0480](0480-every-call-as-the-owners-agent.md): point 7, which is now of a kind that may book nothing.

## Context

Our API offers free times, books a demo and moves a visit for whoever a call is with ([0473](0473-free-times-on-a-call.md),
[0475](0475-a-demo-booked-on-a-call.md), [0476](0476-a-visit-moved-on-a-call.md)), and no agent had a way to ask it. One real call on staging
showed that the provider hands our reference back whole, waits ten seconds for an answer, and says one sentence as a tool begins.

## Decision

1. **A kind's agent has the tools for what the kind may book:** free times with a demo, with a move, or with both. "Books and moves" is a new
   choice, kept as one that books a demo with a mark beside it (`moves_too`), so that the release before can read the kind.
2. **It says a visit is booked or moved only on the tool's own answer.** One that is late, lost or an error is never told as failed, as it may
   have been done, and never as done. The same request may be sent again, as it books or moves once.
3. **Free times that name a visit are for moving that visit**, and lead to no demo. It says which visit it is before it offers a time, and both
   times before it moves one.
4. **These answers have six seconds from when the request came in.** Past them it is "going through", and goes on. The question as a call comes in
   keeps its 1.8 seconds. The work is kept alive from its start, so that a caller who hangs up leaves nothing half booked.
5. **A call's reference may be asked with 20 times in an hour**, counted before the hour's limit of all calls, which an ask over it does not touch.
6. **What it cannot do is a person's:** to cancel, a move with a charge, and what its kind may not book. On our line it passes them to Care where
   Care are there. On a call we place it offers a call back.
7. **Whoever wanted a visit and was told neither that it is done nor that WhatsApp will confirm it has asked for a person**, and so has
   whoever lives where we do not come yet: it is Customer Care's task.
8. **A code entered on the site writes no yes again where a no to the same was said on a call after it.** Where that leaves no yes, somebody who
   asked not to be contacted stays so, and that is meant. A stop taken back by a form and its code is as
   [0466](0466-a-stop-said-on-a-call.md) has it.

## Consequences

- A call to a staff phone that tries a kind is no client's, so its tools leave everything to Care and book nothing.
- After a rollback, a new version of a kind made by the release before no longer moves visits.
- Care may ring somebody who hung up before they heard that they are booked.
- What the provider's documents do not say of an optional field left out is seen on the first call to a staff phone.
