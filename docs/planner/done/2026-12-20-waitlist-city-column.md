# A city on every waitlist row

- **Asked:** "Waitlist city" (the heading of ask 19 in the owner's tech plan for the week of 21 December 2026; the asks
  were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

Areas > Waiting gets a City column worked out from each pincode, including pincodes we don't serve. Joining the
waitlist fills the person's city, unless ops set one by hand.

## Now

- Areas > Waiting (`apps/ops/src/areas/Waiting.tsx`) shows Pincode, Area, Waiting, Oldest, Referred and Opted in, with
  no city.
- Pincodes outside the service area show "Not in service area".
- The India Post directory is `pincode_directory` (`migrations/0196_pincode_directory.sql`).

## Change

- A City column from the pincode, including pincodes we don't serve, using the India Post directory
  (`pincode_directory`) with a district-to-city map (Gurugram district to Gurgaon, Gautam Buddha Nagar to Noida).
- Joining the waitlist fills the person's city, unless ops set one by hand.

## Not in scope

- City-level waitlist entries and setting a city by hand: ask 8, in the same pull request.

## Done when

- Every waitlist row shows a city, or its district and state.
- A new joiner's profile carries the city.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 19 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Waitlist city"
2. Said back: each row on Areas > Waiting shows a city from its pincode through the India Post directory and a
   district-to-city map, served or not, and joining the waitlist fills the person's city unless ops set one. Is that
   right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time" (20
   December 2026)

## Open

- Build order: PR 8 of the plan, with ask 8; needs PR 5 merged first. City-level entries from ask 8 show under their
  city on this screen.
