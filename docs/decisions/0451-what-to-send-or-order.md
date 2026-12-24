# 0451. What to send or order for the visits booked

- Status: accepted
- Date: 2026-12-24
- Topic: Field work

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
   custom order, or a tool in repair, is never counted, held or on its way; one of that client's fits, the soonest, asks
   for no other piece.
6. Amounts are whole bottles, packs or pieces. An order goes to the cheapest supplier who lists the item, raised to their
   minimum and whole packs, and is delivered to the city's stockroom or hub, else the warehouse: never to a kit. One who
   gives both a price and a lead time comes first. What an order brings to a hub or the warehouse over what it was for
   counts for the next city, so one order may answer several. Each kit short of part of a bottle is sent a whole one.
7. A city with no stockroom or hub is sent to the kit of the technician doing the first visit short; with none set, nobody
   is named. Where that technician is of another city, or the visit's city is not known, the visit is met from their kit
   and counts in their city, as if allotted.
8. The day of each row is the first its place or city runs short, with every row before it counted: `src/policy/stock-days.ts`,
   once every city is met, as what a place gives brings forward the day it needs what is on its way to it. What is on its
   way counts first, so the soonest visits have it and what is still to be sent is for the later ones. What a kit is
   brought for a later visit of its own does not put off its city's day; what it is brought over that is the city's from
   the first day the city is short, a parcel the kit needs by then before one it does not, and its parcel then names the
   city too. The city has only what it is short by each day, and the kit's next parcel is needed as soon as its own visits
   run through the rest. A row that answers several cities keeps each one's day, and a city's staff read their own.
9. What an order still to be placed leaves over is not waited for by a kit while another in its city has some to send.

## Consequences

- `test/node/policy/stock-to-send-simulation.test.ts` holds it to random stock, visits, transfers and orders from fixed
  seeds: nothing offered twice, no place below zero or left short, and every need met or on order.
- The list says what is short, not that a place is low: a level is On hand's to say.
