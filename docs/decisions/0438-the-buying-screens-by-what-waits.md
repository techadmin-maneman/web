# 0438. Purchasing, Supply plan, Quality, Usage, Kit templates and Suppliers open on what waits

- Status: accepted, on the owner's approval of the drawn screens, 21 December 2026
- Date: 2026-12-22
- Topic: The ops console
- Amends [0308](0308-the-inventory-screens-to-the-22-november-redesign.md): these six pages are laid out as below
- Amends [0172](0172-supplier-scorecard.md): the scorecard's figures stand on the Suppliers list, not on Purchasing
- Amends [0187](0187-recalls.md): whom an opened recall names, and to whom; and who is told its reason
- Amends [0188](0188-failure-rates-and-value-at-risk.md): a rate above the rest is marked, and what one city is told

## Context

Each page listed all it read, one panel under another, and left the reader to find what needed them. A figure that
nobody acts on hid one that somebody must.

## Decision

1. **Figures head Purchasing, Quality and Usage**, each a count or a sum that somebody acts on, in the warning's ink
   while it is above nought. Purchasing's open the orders or claims they count.
2. **A page of several lists shows one at a time, on a switch** that says how many wait in each: Purchasing's orders and
   claims; the plan's lines to approve, forecast and events; Quality's value at risk, failure rates and recalls.
   Each keeps the view in its address, so a link can open it and a page drawn afresh stays on it.
3. **The Suppliers list compares suppliers**: items, open orders and the scorecard's figures (0172) in one row each, with
   a badge on items with no price and on late orders. Purchasing no longer carries the scorecard.
4. **The supply plan's lines stand in groups**, a place's transfers or a supplier's orders, approved together or one by
   one in the line's drawer. An order says its cost before GST, in its supplier's currency. "Short by" is said of a
   transfer only: an order's Needs are every city's, and its Holds leave out what the cities hold.
5. **A lot at risk is moved or written off from its row on Quality**, in Stock's own drawer. Quality lists each lot that
   will not be used before it expires, however far off; Stock's Expiring lists every lot close to its date.
6. **A one-city login opens Quality**: the value at risk in its own places, and the whole business's failure rates with
   only its own technicians named, a reason typed in somebody's own words read as "Other", and none by supplier. It
   reads every recall in the list, and opens one to its own places and its own cities' clients alone. It is told a
   recall's reason, in somebody's own words, only while one of those places holds the lot or one of those clients wears
   it. Starting and closing a recall need a national role. On Purchasing it reads the claims on orders delivered to its own places, as it
   does the orders, and no returned hair patches, which only a national role settles.
7. **A recall counts the clients who wear it for every reader, and names each only to a login with Clients & care where
   they are**, one-city or national; nobody else is offered to book their replacement.
8. **A kit template opens to its lines** beside what the first place holds, and says how many kits that would fill.
   A technician's use opens to its items in the same way, each in its own unit.
9. **On a phone these lists are rows**, a returned hair patch's with its buttons beneath.

## Consequences

- The three reads behind Quality settle before anything is drawn, so no figure moves what stands beneath it.
- Several kit templates are no longer chosen and deleted together.
