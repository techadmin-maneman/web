# A person's birth year, and their age on the profile

- **Asked:** "Birth year" (the heading of ask 21 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, technician app, API
- **Size:** M

## Means

A person can have an optional birth year, from 1940 to the current year minus 18. Ops set it on the profile and the
technician records it during the demo in the tech app. The console shows the age worked out from it.

## Now

- No age, birth year or date of birth field exists anywhere in the product; the only mention is an empty
  `Date_of_Birth` sent to the CRM (`src/providers/crm/zoho.ts`).
- The profile's other values are set on the person's page (`apps/ops/src/clients/ClientScreen.tsx`).

## Change

- An optional birth year on the person, accepted from 1940 to the current year minus 18.
- Ops set it on the profile; the technician records it during the demo in the tech app.
- The console shows the age worked out from it.
- Built from: "Person's page | `EditableRow` (birth year, service interval, city); tech app fields in the visit's
  steps" (the plan's screen by screen row for asks 21, 31 and 8).

## Not in scope

- A full date of birth, or sending the year to the CRM.
- Recording it at any visit other than the demo.

## Done when

- Both routes, ops on the profile and the technician at the demo, save it.
- The profile shows the age.
- A year outside 1940 to the current year minus 18 is refused.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 21 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Birth year"
2. Said back: an optional birth year, 1940 to the current year minus 18, set by ops on the profile or by the technician
   at the demo, with the console showing the age. Is that right? **Answer:** the owner approved the whole plan:
   "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 5 of the plan, with asks 7 and 39; needs nothing first.
