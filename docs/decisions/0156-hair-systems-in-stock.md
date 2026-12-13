# 0156. Hair systems in stock

- Status: accepted. Amended 13 December 2026: a size reads length by width.
- Date: 2026-10-12
- Topic: Field work

## Context

The stock ledger counted consumables only (ADR 0087), so the pieces a kit carries were not counted. The owner ruled on 5 October 2026 that the kit ledger counts pieces too, each kept at a level ops set as a consumable's is (open point 168), and on 11 October that a hair system's stock is kept by product, base size, colour, grey and density, matched exactly to the client: no cutting down.

## Decision

1. **A hair system is a stock code in the consumables' ledger**, counted in pieces. Its row of `consumables` holds its name, cost and levels, so the warehouse, hubs, stockrooms and kits hold it, and transfers, counts, losses, low stock and the reporting copy take it as any consumable (ADR 0155).
2. **Its spec is a row of `hair_systems`**: the product, by the tier of its first-fit service, the base's width and length in inches, the colour code, grey and density, as the hair profile records them (ADR 0106). No two stock codes share a spec. Its name is made from the product's name and the spec: "Mane Man Essential 8x10 1B, 20% grey, 100%".
3. **Ops add one in Settings, Consumables**, with Admin MANAGE: `POST /api/hair-systems`. Its cost, levels, retirement and deletion are a consumable's.
4. **A piece fitted comes out of the technician's kit as the piece step lands.** The job card lists the hair systems their kit holds, those made to the client's profile first: the product the client chose on a one visit, paid for on a first fit, or the profile's on a replacement, with the profile's base, colour, grey and density exactly. The step names the one picked as `stock_code`; once however often the step lands, and a later step naming another corrects by the difference. A piece from elsewhere names none, and nothing blocks the fit.
5. **A hair system is never a consumable a service uses**: the consumables step, and each service's expected use, leave them out, and the consumables step never gives one back.

## Consequences

- Lots and expiry, the warning when no exact match is in reach, and the dispatch of pieces between places build on these stock codes.
- Tests: `test/worker/inventory/hair-systems.test.ts`, `test/node/front-ends/tech-piece-form.test.ts`, `e2e/ops/consumables.e2e.ts`, `e2e/tech/piece.e2e.ts`.

## Amended 13 December 2026: length by width

The owner ruled that a size is its length, then its width: 8 × 6 is 8 in front to back and 6 in side to side. Names, the console's table and forms, a custom order, the technician's card and kit, and the copy a client downloads of their own data all read and ask for it so.

The stock codes in production had been typed length first into boxes that asked for the width first, so each was held wider than long, and no client measured on the head could match one. No client's profile in production is wider than long, so none is turned round. Migration 0278 turns round every stock code wider than it is long, but one made for a custom order, which keeps its client's own measurements, and one whose size the right way round is a code already. It writes every name again. A code never changes, so one made before reads as it was typed, and a piece fitted before its package was renamed keeps the name it was fitted under.

Tests: `test/node/database/migration-patch-sizes.test.ts`.
