# 0451. What to send or order for the visits booked

- Status: accepted
- Date: 2026-12-24
- Topic: Field work
- Amends [0158](0158-transfers-in-transit.md): a transfer on its way is received and sent back from "To send", not from a
  panel of its own.
- Amends [0160](0160-demand-and-opening-counts.md): the Stock page lists neither the weeks' use by city nor the fits at
  risk, and `GET /api/stock/demand` answers only the kits short (points 1 and 5); Tasks still says which fits are at risk.
- Amends [0155](0155-the-stock-place-tree.md): a place a transfer is on its way to stays open (point 13).
- Amends [0308](0308-the-inventory-screens-to-the-22-november-redesign.md): above On hand stands the stock's value alone
  (point 5).

## Context

Stock said in words which kits, cities and fits were short for the visits booked, each worked out apart, so one bottle
could answer two of them and nothing said where it could come from. Ops need one list they can act on: what to send,
from where, to whom, how much and by when, and what to order.

## Decision

1. One working-out for every need together, `src/policy/stock-to-send.ts`, pure and run on each read; nothing is kept.
   `src/domain/purchasing/stock-to-send.ts` reads what it is told.
2. A visit allotted to a technician is met from their kit, and counts in the kit's city; any other, by its city, which
   counts all its open places hold. A city's kits are met before the city, so what reaches a kit from outside is not
   asked for twice. Cities take their turn by the first day they run short.
3. What is on its way to the place, and an open order to the city's stockroom, a draft included, come off first. What
   comes to the hub or the warehouse comes off only what would be ordered, as it still has to be sent on. A kit has what
   its city's stockroom holds before what is on its way there. Where the two together are too little, what is on its way
   comes off, and the first place that holds enough of the rest sends it: one parcel from a place that has it all comes
   before two, even where a bottle on its way to the stockroom is then left there.
4. A transfer comes from the city's stockroom or hub, then the warehouse, then any other place, a kit last: the first
   that holds enough, else what each has, and an order for the rest. A city is never sent stock from its own open places.
5. What a kit needs for its own visits, and a city for its own, is not offered to another. A piece reserved to a client's
   custom order, a tool in repair, or stock expired or recalled is never counted, offered or sent, held or on its way:
   `src/domain/inventory/free-stock.ts` alone says what is free. On hand goes on showing it. One of that client's fits,
   the soonest, asks for no other piece than theirs, unless theirs has expired or been recalled.
6. Amounts are whole bottles, packs or pieces. An order goes to the cheapest supplier who lists the item, raised to their
   minimum and whole packs, and is delivered to the city's stockroom or hub, else the warehouse: never to a kit. One who
   gives both a price and a lead time comes first. What an order brings to a hub or the warehouse over what it was for
   counts for the next city, so one order may answer several. Each kit short of part of a bottle is sent a whole one.
7. A city with no stockroom or hub is sent to the kit of the technician doing the first visit short; with none set, nobody
   is named. Where that technician is of another city, or the visit's city is not known, the visit is met from their kit
   and counts in their city, as if allotted.
8. The day of each row is the latest it can come with every visit booked still met, after the two rules below:
   `src/policy/stock-days.ts`, once every city is met, as what a place gives brings forward the day it needs what is on its
   way to it. A visit met from a kit uses that kit's stock and what the stockroom can send on to it; any other, what is
   anywhere in the city. So a city that would use on the 3rd what a kit holds for the 6th needs a parcel to another kit by
   the 3rd, but one to the stockroom only by the 6th. Rows are put off one at a time, so what is on its way has the soonest
   visits and what is still to be sent the later ones; of two alike, the stockroom's comes before a kit's. What an order is
   raised by, to a whole bottle or a supplier's minimum, puts nothing off. A row that answers several cities keeps each
   one's day, and a city's staff read their own. The two rules can only make a day sooner:
   - A kit's own visits have its parcels in turn, none later than the first that those before it do not meet.
   - The city can use what a kit is brought only over what the kit's own visits need; the parcel then names the city too.
9. What an order still to be placed leaves over is not waited for by a kit while another in its city has some to send.

10. A transfer sent from the list carries when the list was read. It is refused where the same item has been sent to the
    same place since, by anyone and from any screen, so one need is not met twice; it says how many of those its own
    press sent, as one press may send a place an item from two others. An order drafted from it is held the same way,
    over every item on it. Any transfer, from the list or not, goes only to a place still open. What has been written is
    never answered as failed: where the stock cannot be read after it, the answer is a 204.
    Such a transfer takes only what is free to send, named by its label or not, and goes to no place closed since, nor
    to a kit but for its technician's scan.
    What is sent together goes line by line: one that has run out stays in the drawer with why, and the rest go.
11. A place On hand says is low or out has a button of its own, `src/policy/stock-refills.ts`. It opens what the visits ask
    for that place, else what lifts it to one above its level, in whole SKUs, or one where it has none, by points 4 to 6,
    but from one place at most and an order for the rest. Each place is worked out alone against what the visits' moves
    leave. It has none while some is on its way or on order to it. The warehouse is always an order. An order for a kit goes
    to its city, and is the one the visits ask for there; where some is coming there already, there is none.

12. A hair patch's pieces go by their labels: the soonest to expire, or those chosen, each taken off by its bin or added
    by its label. A number typed chooses afresh, so the number and the labels always agree. No two lines take one piece.
13. A hub or a stockroom is not closed while a transfer is on its way to it, as with an open order.
14. The number beside Stock counts what still waits to be sent or ordered in every city reached, as the list does,
    whatever city the console is on; how many places are low is still on Today. One that cannot be counted is left out,
    and Tasks is read without it.
15. A login of one city reads its own needs, their days, and what is on its way to or from its places. Of any other place
    it is told no order, supplier or stock figure, as on Purchasing ([0438](0438-the-buying-screens-by-what-waits.md)): an
    order delivered there is only "On order" or "To order", with no amount, and a transfer does not say what the place it
    leaves holds. An item no supplier lists is said to be so to everyone.

16. Stock is judged by the day it is needed, not by today: a lot is counted, offered and sent only for a visit it is still
    good on the day of. `src/policy/stock-expiry.ts` matches what expires inside the weeks ahead first, the soonest to
    expire before the rest, and points 2 to 9 are worked out on what lasts. A transfer carries the last day it is for.
17. What a visit under way uses, its hair patch and its consumables, stays its technician's until its use is recorded.
    Each until its own is: a fit records its patch a step before its consumables. No label is known until then, so the
    patch is taken to be the free one soonest to expire, as the technician's app lists them first: the drawer does not
    pick it, and a transfer from the list does not take it.

## Consequences

- `test/node/policy/stock-to-send-simulation.test.ts` holds it to random stock, visits, transfers and orders from fixed
  seeds: nothing offered twice, no place below zero or left short, every need met or on order, and no day too late, in
  units. That none is too soon is held only where nothing is in or comes to a stockroom, a hub or the warehouse.
- `test/node/policy/stock-expiry.test.ts` holds points 16 and 17 to random stock the same way. In about one world in 3,000
  it asks for a bottle more, or orders one beside a bottle that expires later than the one sent; the next read puts it right.
- The days count units: what a city borrows from several kits can take each a whole bottle to make up, and is not counted
  so. Two cities can change turns once some rows are done, and the list then asks for a little more.
- The list says what the visits lack, not that a place is low: a level is On hand's to say.
