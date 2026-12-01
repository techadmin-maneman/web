# 0347. A pincode's neighbourhoods

- Status: accepted, on the owner's ruling of 1 December 2026
- Date: 2026-12-01
- Topic: The ops console
- Amends [0220](0220-opening-a-city-from-india-posts-pincodes.md)

## Context

Each served pincode carries one area name, India Post's post office name unless ops rename it (ADR 0220). The site's
"Areas we cover" lists those names, so Gurgaon read "DLF QE", "Gurgaon Sector 56" and India Post's own "Railwary Road",
and never Golf Course Road or Golf Course Extension Road, which we serve. The owner chose (1 December 2026) that a
pincode carries the names people know it by, shown on the site and matched when a client types one on /book.

## Decision

1. **A pincode's neighbourhoods** are a list of names on `serviceable_pincodes.neighbourhoods` (migration 0247), each
   as an area name is written (`src/policy/area-names.ts`), at most twelve. Its one area name stays: messages and the
   console's lists still use it.
2. **Ops set them** on a pincode's drawer in Areas, and in the Areas CSV's Neighbourhoods column, names split by a
   semicolon; each change is audited (`pincode.neighbourhoods`).
3. **The site lists them** under "Areas we cover" and each city's page: a served pincode's neighbourhoods where it has
   some, its area name where it has none, each once, A to Z (`GET /api/served-cities`).
4. **/book matches them:** letters typed in the pincode box offer the served neighbourhoods they match, each with its
   pincode; choosing one fills the pincode and checks it. Digits are checked as before.
5. The approved Gurgaon names are loaded once, after the release, through the console's own route.

## Consequences

- No official sector-to-pincode list exists and published ones disagree, so a name can sit under more than one
  pincode; the client still sees each name once, and /book offers each of its pincodes.
