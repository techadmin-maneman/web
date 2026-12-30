# Book a visit asks for the complete address before the day and time

- **Asked:** "ops console, Book a visit must ask for the complete address before the day and time" (the owner, 30 December
  2026; the ticket is in their own words, set under the planner's headings)
- **Area:** console, API
- **Size:** M

## Means

Rule, decided by the owner: Book a visit does not reach the day and time until the client has a complete address: building
or street, area, city and 6-digit pincode.

## Now

- Seen: with no address saved, Book a visit shows "Full" on all 14 days though times are open.
- Cause: technicians are found by the visit's city (`bookingCity`, `src/domain/booking/occupancy.ts`), which comes from the
  client's current address. With no address the city is null, so nobody matches, every day has no starts, and
  `copy.free(0)` in `BookSteps.tsx` draws "Full".
- Confirmed in main at 5ba018d0a, the same day. A pincode we do not hold gives "Full" for the same reason, as `bookingCity`
  joins the saved address to our pincodes.

## Change

The API (`src/routes/ops/visits.ts`, `visits.schemas.ts`):

- GET /api/visits/availability also returns the client's current address and what stops the booking: `address_required`, `not_served` or null.
  While something stops it, return no days and do not work them out.
- Reuse `isFullAddress` (`src/policy/booking.ts`) and the client app's own rule, `addressRefusal` in `src/routes/client/booking.ts`: a
  consultation needs a pincode taking new clients, any other visit a served one. Move it somewhere shared; do not write a second copy.
- POST /api/visits refuses with the same two codes, so an old tab cannot book around it. Keep existing refusals and their order otherwise.
- Do not change how the app, website, WhatsApp or calls book.

The console (the shared drawer, `apps/ops/src/clients/BookVisit.tsx`, so client page, Tasks, Dispatch and Recall all get it):

- address_required: show the existing `GivenAddressForm` in the same drawer, filled with whatever parts are saved. Show no day, time or Book button.
- Once saved, read availability again and show the days in the same drawer. Keep the visit kind, service, code and prefilled date already chosen.
- not_served: say we don't come to that pincode, with a way to change the address. Never "Full".
- "Full" stays only for a day when no technician is free.
- `BookVisit` is itself a form: do not nest `GivenAddressForm`'s form inside it.
- Staff who may book but may not save an address see a line saying the address is missing, not a form that fails.
- After a save, the client page shows the new address without a reload.
- Use existing `packages/ui` parts and existing words where they fit. A client with a complete, served address sees exactly today's drawer.

## Not in scope

- How the app, website, WhatsApp or calls book.
- A migration. Production and its data.

## Done when

Tests, written first and seen to fail:

- No address, and one with each part missing: address_required, no days; POST refused, nothing held.
- Unserved pincode: not_served. Paused pincode: refused for a consultation, allowed for an existing client's service visit.
- Complete served address: same answer as today.
- Browser: no address, save one, days appear in the same drawer with the earlier choices kept. Run it from the client page, Tasks, Dispatch and Recall.
- Browser: a served address with every technician busy still says "Full".
- A Growth-only member can save a lead's address and then book. (`POST /api/clients/{id}/address` lets Growth on a lead already: `src/policy/client-routes.ts:41`.)

And:

- `npm run gen` after the schema or copy change, then typecheck, lint, format:check and the nearby tests. No migration should be needed; tell the owner if one is.
- No client names, numbers or addresses in code, tests, commits or pull request text: the repo is public.
- Do not touch production or its data.
- Tell the owner what changed, which tests ran with their results, and anything not done.

## Questions asked

1. The ticket said: "STOP before building the console part: show the owner the missing, part-missing and not-served states at 390 px and 1440 px, with any new words, and wait for their yes." Is a drawing needed? **Answer:** "why is drawing needed in 98? This would be covered under
   existing flows, right?" (30 December 2026). So it was built through, from today's parts and words.

## Open

- Nothing.
