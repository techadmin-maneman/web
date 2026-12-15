# 0417. The booking form inside WhatsApp finds the building on Google

- Status: accepted, on the owner's approval of the drawings on 15 December 2026
- Date: 2026-12-15
- Topic: Booking and visits
- Amends [0376](0376-booking-inside-whatsapp.md): a step between the address and the check

## Context

The form inside WhatsApp took an address as typed and asked Google to place it within its pincode. Where Google holds the
building under another pincode, or the words are loose, it placed nothing, and the visit was measured from the
pincode's centre until the client found their building in the app. The site's form and the app search Google as the
client types; a form inside WhatsApp cannot. The owner asked that Google check the address there too, by the society or
building's name, and show what it found to confirm.

## Decision

1. **Continue on the address searches Google** for the building and the area typed, near the pincode's city, through
   the search the site and the app use (`suggestBuildings`, src/http/address-save.ts): Autocomplete in a session of
   its own, counted against the number's day (`whatsapp_address_suggest`, 120) and the day's ceiling.
2. **Where it finds buildings, one step lists them** ("Your building", src/domain/whatsapp/building-step.ts): Google's
   first four, a name past WhatsApp's 30 characters cut and given whole beneath, then "It's not listed", and Google's
   name beneath the list, which it asks for against suggestions shown without a map. Where it finds none, or cannot be
   asked, the form goes on to the check as before.
3. **A building picked places the visit**: its place and the search's session go to the check and the booking, which
   places it by the Place ID and closes the session, as a building chosen on the site is (ADR 0054). The address keeps the
   words typed: Google's suggestions are shown, never kept. "It's not listed" places it by its words, as before.
4. **The form is a new one at WhatsApp**: a published form never changes, so staging's are made again, and production's
   drafts with them.

## Consequences

- A visit booked from WhatsApp with a building picked is measured, and checked in at, from the building, and its client
  is not asked afterwards to find it in the app (src/domain/whatsapp/address-in-chat.ts).
- A search left without a pick is billed as Autocomplete requests, as one on the site is.
- A form sent before the new one, still open in a chat, fails at its address; only staging's ever were sent.
- Tests: `test/worker/whatsapp/booking-form-building.test.ts`.
