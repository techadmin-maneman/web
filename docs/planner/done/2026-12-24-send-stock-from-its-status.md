# Send stock from the status that asks for it

- **Asked:** "Check production - items (e.g. Mane Man Active · 7 × 5 in · #1B · 0% grey · 120% density) that have status that need it to be sent somewhere should have button to do it in 1 click. Build that out in one of the new PRs." (24 December 2026)
- **Area:** console
- **Size:** L

## Means

Stock opens on a list of what must be sent or ordered for the visits booked: what, from where, to whom, how much and by when, the soonest first. One press on a row opens the transfer or the order filled in; several can be ticked and sent together.

## Now

- Stock's "Next 4 weeks" says "Send 1 piece to" a technician, "1 piece short" for a city, and lists "Fits at risk", all as words (`apps/ops/src/stock/Demand.tsx:37-57`, `apps/ops/src/content/stock-views.ts`). On hand says Low, Out and Below zero (`apps/ops/src/stock/stock-state.tsx`, `OnHand.tsx`). No row has a button.
- To send, someone opens "Record a movement" from the page's head and types the item, the places and the amount again (`apps/ops/src/stock/RecordMovement.tsx`, `movement-draft.ts`).
- A transfer leaves its place at once and arrives when scanned in (`src/domain/inventory/stock-transit.ts`). A hair patch is sent by its pieces' labels.

## Change

- **A first tab on Stock, "To send"**, in place of Next 4 weeks, Fits at risk, In transit and the two figure tiles. On hand is its own tab.
- **An item opens to a row for each transfer or order**, with From, To, Amount, Needed by, On its way and the button in columns of their own. An item with one move is a single row. The soonest needed first; late in red.
- **Under From, what is there and what is left after that move; under To, what is held of what visits need.** No bottle is counted for two moves.
- **The button opens the drawer filled in** (answer 2): from the city's stockroom or hub if it holds enough, then the warehouse, then any other place, a technician's kit last. A patch's pieces are chosen, the soonest to expire first.
- **Order** where no place has any (answer 3), at the first supplier that lists it. A need met partly by each is two rows.
- **Several at once:** ticks, a bar that counts them, and one drawer that groups them as parcels.
- **On hand:** Low and Out have the same button in a column of its own.
- Once sent, the row says when and by whom until it arrives. Those who may not move stock see no buttons.

## Not in scope

- Sending with no drawer, and an arrival day for a transfer: it says the day it was sent.
- Below zero: a count puts that right, not a transfer.
- Setting reorder levels.

## Done when

- Each of the five statuses opens the drawer with values that can be sent as they are, and the row then says so.
- An item held nowhere opens a purchase order; one held only in a kit opens a transfer from it.
- Nothing already on its way is offered again.

## Questions asked

1. Which statuses get the button? Options: 1. A kit short, a city short, a fit at risk, and Low (suggested); 2. Out as well. **Answer:** "ALl 3, low, and out"
2. What does one click do? Options: 1. Sends at once, with Undo (suggested); 2. Something else. **Answer:** "It opens the transfer drawer with pre-filled values"
3. What if there is nothing to send? Options: 1. Order where there is none anywhere, and a filled-in transfer where only another technician's kit has it (suggested); 2. Something else. **Answer:** "Ok"
4. The drawing of 24 December: an item opens to its transfers, each with From and To, the button in its own column. An item with only one: 1. One row (suggested); 2. A row that opens. **Answer:** "ok with your recommendations, single row for one transfer"

## Open

- None: the drawing and its table of 16 situations are approved.
