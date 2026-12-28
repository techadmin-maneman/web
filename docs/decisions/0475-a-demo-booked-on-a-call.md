# 0475. A demo booked on a call

- Status: accepted
- Date: 2026-12-28
- Topic: Messages and the CRM

## Context

A call may offer the free times for a demo ([ADR 0473](0473-free-times-on-a-call.md)). Whoever says yes to one should have it
before they hang up, by the rules the console books by, and never twice.

## Decision

- The calling provider asks for a demo to be booked by `POST /api/hooks/calls/demo`, proved as the free times are. It names a day,
  a time and what the person said. Whose demo it is, our own record of the call says.
- It is booked as the console books one: `saleFor`, `holdForSale` and `bookPaidHold`, at a start a technician can take. The hold
  keeps the call's ID (`slot_holds.call_id`).
- `booked` is said only of a hold or a visit of this call's that is there to be read at that time. Asked again, the same request
  finds it. An answer that cannot wait is `not_yet`, and the work goes on after it.
- Somebody new is made a person and a phone lead first, as a call that is settled makes them
  ([ADR 0471](0471-what-a-call-to-us-comes-to.md)), dated by when the call began. Refused a time, they are a lead all the same.
- A person has one demo to come, whoever books it. The write that confirms a hold asks for another, as two bookings at one moment
  each find none before it. The site, the app, the console and a call are all refused so.
- A yes to WhatsApp messages about the visit is kept with the visit, under a notice of its own, `whatsapp-visits-call-v1`. A no
  is kept as soon as it is said, whatever comes of the time, since a yes given elsewhere would send the messages all the same.
  Not asked changes nothing.
- Each answer is a row of its own, dated when its request came in, so the latest said stands however late it lands. A yes is not
  kept where a STOP has come since it was said. Nothing is kept of somebody erased meanwhile, and a no follows to the record they were merged into.
- A no said before we have a record of them is kept by the call (`calls_to_us.no_messages_at`). It is theirs in the batch that
  makes them, books for them or settles the call, whichever is first.

## Consequences

- A demo begun and never closed, or held for a day gone by, stands in the way of a new one until ops close it. The caller is passed
  to Care.
- A lead made during a call may be dated back once an earlier call of theirs is read. A flow that has it already does not take it
  again, and one call alone says that it made the lead.
- The Timeline tells the same answer said again on one call once. The ledger and the data export have every row.
- A booking answered `not_yet` that then fails is only logged, as `call_booking_late`.
- A visit is moved on a call by [ADR 0476](0476-a-visit-moved-on-a-call.md).
