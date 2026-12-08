# 0383. An address with no place on the map

- Status: accepted, on the owner's approval of 8 December 2026
- Date: 2026-12-08
- Topic: Messages and the CRM
- Amends [0376](0376-booking-inside-whatsapp.md): a booking whose address has no place on the map is asked for its building

## Context

A form inside WhatsApp has no map search, so its address is typed, and Google places it from its words
([0054](0054-address-capture.md)). Where Google finds nothing, or only the area, the visit is booked all the same: the
technician goes by the typed words, their drive is estimated, and their arrival is measured loosely or not at all. The app
asks such a client for their building, but someone who booked on WhatsApp may not open the app before the visit.

## Decision

1. **The chat asks,** once the booking's confirmation has gone: the app's own words, and a button that opens its address
   page, where the building search is. In English or Hindi, as the form was.
2. **Only where the app would ask:** an address with no pin, or a rough one, as it stands when the confirmation goes. One
   already on the account counts, since the visit goes there.
3. **Once, and never in the way.** One that does not go is kept in the chat as failed and not tried again; the booking and
   its confirmation stand.

## Consequences

- It is a message in the chat rather than a template, so WhatsApp has nothing to approve. A confirmation held up more than
  a day after they last wrote goes alone.
- A booking on the site is not asked: its form has the search.
- Tests: `test/worker/whatsapp/address-in-chat.test.ts`.
