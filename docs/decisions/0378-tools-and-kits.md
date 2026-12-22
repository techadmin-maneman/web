# 0378. Technicians' tools, their kits, and what they ask for

- Status: accepted, on the owner's approval of 7 December 2026; amended 22 December 2026 (point 9), on the owner's approval of 21 December 2026
- Date: 2026-12-07
- Topic: Field work
- Amends [0087](0087-consumables-and-stock.md): a tool is a stock code too, which no job uses up
- Amends [0158](0158-transfers-in-transit.md): transfers to a technician are grouped in a delivery, and what they did not
  receive is settled by ops
- Amends [0161](0161-pieces-as-units.md): each piece of a tool is a labelled unit, and staff of one city read a piece's
  history only in their city
- Amends [0164](0164-the-kit-screen.md): a delivery is received in one go, saying what did not come
- Amends [0168](0168-bills-in-books.md): a tool's line of a bill posts to fixed assets
- Amends [0185](0185-cycle-counts.md): a count leaves tools out
- Amends [0186](0186-usage-and-shrinkage.md): extra use a technician reports counts as theirs
- Amends [0249](0249-schedule-kit-and-me.md): "Request what's short" is now a request for items, with why
- Amends [0250](0250-guides-and-alerts.md): three alerts of the kit's, always on

## Context

A technician's clipper, dryer and scissors were nowhere in the app. Filling a new technician's kit meant a transfer for
each item. A technician could ask only for what the week ahead was short of, and could not say that something sent never
came. The owner asked on 7 December 2026 for all of it, and approved the screens.

## Decision

1. **A tool is an item, and each piece of it is tracked.** An item marked a tool is counted in pieces, with no levels or
   use. Each piece has its own label, cost and history, and is spare, in use, in repair, on its way, not received,
   missing, lost or retired (`src/policy/tools.ts`). Ops add tools at the warehouse, or receive them on an order.
2. **A kit is issued once, when a technician joins.** Adding a technician puts a task on the board to issue it. A
   template lists the tools and consumables of a kit, and there may be several, such as one for each clipper. Changing a
   template changes only the kits issued after. Whatever is sent later is items. A kit all sent back was never issued.
3. **A kit or items is one delivery,** of a transfer for each item, in whole SKUs. A hair system is never in one: it goes
   for its own fit. Stock on its way counts towards what the technician has.
4. **The technician receives a delivery, marking what did not come.** That is gone from the place that sent it and in
   nobody's kit, and is a task until ops say it is back there or lost. Nobody's pay is cut for a lost tool.
5. **A technician asks for items, saying why:** used extra, running low, spilled or broken, or other. For extra use and
   spills they also say what is left, which puts the kit's count right. Extra use shows as theirs on Usage. One request
   is open at a time; a new one takes its place. Ops send it, in whole or part, or decline it with a reason.
6. **Each calendar quarter a technician confirms the tools they have.** One they cannot find is a task. Switching a
   technician off lists the tools to collect.
7. **The technician is alerted** when a kit or items are sent, and when a request is declined. These cannot be turned off.
8. **In Books a tool is a fixed asset when billed.** Its line posts to `BOOKS_BILL_TOOLS_ACCOUNT`. Depreciation, and
   writing off one lost or retired, are the CA's. No bill is made until all three accounts are set.
9. **Tools lists a row a kind of tool,** with how many there are, where, how they stand and what they cost, opening to
   its pieces (`packages/ui/ExpandRows.tsx`). Where narrows them to one place exactly, not to those under it, and the
   counts and the total with them. Those lost or retired are listed the same way in a panel beneath, never among the
   rest. Whoever reaches some places alone sees only the tools there ([0155](0155-the-stock-place-tree.md), point 6).

## Consequences

- A technician whose kit was stocked before has their kit: migration 0266 records it as issued.
- A phone still on the app from before shows a kit alert without words, and its ask for what is short is refused, until
  it updates.
- Templates and adding tools need a role given nationally; the rest keeps to the caller's cities.
- Tests: `test/worker/inventory/{kit-deliveries,tools}.test.ts`, `e2e/ops/{tools,kit-templates,technicians-kit,tasks-kits}.e2e.ts`,
  `e2e/tech/kit-items.e2e.ts`.
