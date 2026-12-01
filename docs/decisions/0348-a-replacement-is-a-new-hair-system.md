# 0348. A replacement is priced as a new hair system

- Status: accepted, on the owner's ruling of 1 December 2026
- Date: 2026-12-01
- Topic: Booking and visits
- Amends [0211](0211-packages.md) and [0253](0253-replacement-when-due-and-change-of-hair-system.md)

## Context

A package carried a replacement price of its own, set in Settings › Packages beside its service visit's, and a
replacement was sold at that price and the service visit. The owner, 1 December 2026: "Replacement price as a concept
should not exist. The customer chooses to keep the same patch type or upgrade and the price is the price of the new
patch." Asked, the owner chose that a replacement is the hair system and the service visit, as a first fit is, and that
a client may also move to a cheaper package.

## Decision

1. A replacement is priced as a first fit: the hair system made to the client's hair profile in the package chosen, and
   that package's service visit; until the profile matches one, from the package's cheapest hair system.
2. At a replacement the client keeps their package's hair system or chooses another package's, dearer or cheaper; the
   booking moves them onto that package, as ADR 0253 has it.
3. The console no longer shows or sets a replacement's own price, a city's included; the price book refuses one, as
   it does a first fit's, and GET /api/packages no longer answers it. Rows set before stay in the price book as
   history and are not read, nor taken as making a replacement free. A replacement keeps its length, when it falls
   due, and its cost.
4. A package that sells no hair system, as the standard one the migrations left, sells no replacement. A client on it,
   or on none, chooses another package's. No production client wore a hair system on 1 December 2026.
5. A package no longer sold, its first fit retired, is its own clients' alone at replacement: they may keep it, and no
   one else may move onto it (owner, 1 December 2026). The app, a booking naming it and the console's Book a visit,
   which now offers every replacement the client may choose with their own first, all hold to it
   (src/policy/services.ts `offeredTo`).

## Consequences

- The client app, the console's Book a visit, the technician's options and the invoice all take a replacement's price
  from the one rule (src/policy/packages.ts `priceByParts`, src/domain/booking/client-prices.ts).
- The packages list's Replacement column says only when it falls due; its price is the First fit column's.
- GET /api/published-prices answers `replacement` null, not 503, while the standard package sells no hair system.
