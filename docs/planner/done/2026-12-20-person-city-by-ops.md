# A person's city, set by ops for leads and clients

- **Asked:** "Person's city" (the heading of ask 8 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

Ops can set the city of a lead or a client, from every city, while no address is on the record; an address still wins
once added. Picking a city we don't serve puts the person on that city's waitlist, alerted when a pincode there
launches only if they have already agreed to be contacted.

## Now

- Ops can set a client's city (`apps/ops/src/clients/CityRow.tsx`) only while no address gives one, and only active
  cities are accepted (`isCityToSay` in `src/domain/clients/said-city.ts`).
- Lead screens have no city field.
- The waitlist is keyed by pincode (`waitlist_entries`, `migrations/0021_referrals.sql`: pincode required, one row per
  pincode and person, a contact consent time required), so a city alone can't go on it.

## Change

- Ops set the city for leads and clients while no address is on the record; the address still wins once added. Every
  city is listed, active or not.
- Picking a city we don't serve adds a city-level waitlist entry: `waitlist_entries` takes a city with no pincode (one
  row per city and person).
- Its consent time is the person's own earlier consent to be contacted (site form or WhatsApp opt-in). Without one, the
  entry is kept with no launch alert and shows "No consent" to ops.
- Areas > Waiting shows city-level entries under their city (ask 19). Launching a pincode in that city alerts its
  city-level entries that have consent. A reused consent is re-checked at send time: a person who has opted out or
  sent STOP since gets no alert.
- Built from: "Person's page | `EditableRow` (birth year, service interval, city); tech app fields in the visit's
  steps" (the plan's screen by screen row for asks 21, 31 and 8).

## Not in scope

- A city set by hand winning over an address.
- Asking a person for consent to be contacted when they have none.

## Done when

- A lead with consent set to an inactive city appears on that city's waitlist and gets the launch alert.
- A lead without consent set to an inactive city appears flagged "No consent" and gets no alert.
- A lead whose earlier consent was reused but who sent STOP since gets no launch alert.
- Adding an address replaces the city as it does today.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 8 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Person's city"
2. Said back: ops set any city for a lead or client while no address is on the record, and a city we don't serve puts
   them on that city's waitlist. They get the launch alert only if they already agreed to be contacted; otherwise ops
   see "No consent". Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then
   "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 8 of the plan, with ask 19; needs PR 5 merged first.
