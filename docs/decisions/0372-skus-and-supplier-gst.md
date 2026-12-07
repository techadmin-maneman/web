# 0372. Consumables are bought and sent in SKUs, and supplier bills carry GST

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: Field work
- Amends [0087](0087-consumables-and-stock.md): a consumable has a SKU as well as a unit
- Amends [0165](0165-suppliers.md): a supplier's price and quantities are per SKU, and its price has a GST rate
- Amends [0166](0166-purchase-orders.md): an order's lines are in SKUs, and its total and second approval include GST
- Amends [0168](0168-bills-in-books.md): a supplier's bill carries its GST
- Amends [0169](0169-supplier-claims.md): a claim's price is of one SKU, and its credit is before GST
- Amends [0171](0171-vendor-credits.md): a vendor credit carries its GST
- Amends [0174](0174-custom-orders.md): a custom order's purchase order has a GST rate
- Amends [0180](0180-supply-plan.md): every transfer and order it proposes is of whole SKUs
- Amends [0181](0181-tomorrows-kits.md): a kit's shortfall is proposed and told in whole SKUs
- Amends [0185](0185-cycle-counts.md): a count is of whole SKUs and what is loose of an open one
- Amends [0349](0349-stock-movements-from-a-file.md): the file's quantities are in SKUs

## Context

A consumable had one unit, such as ml, for everything: what a visit uses, what a place holds, and what ops order and
send. Nobody can order or send 60 ml of a 250 ml bottle. The owner asked on 7 December 2026 for use and reorder levels
to stay in ml, for replenishment to be in SKUs, and for a shortage never to read in ml.

Supplier bills reached Books with no GST, which ADR 0168 left to the CA. Asked why, the owner was told it was a gap in
the app, not a tax rule, and approved closing it: without GST on the bill, its input credit is never claimed.

## Decision

1. **One SKU is so many units.** A consumable has a SKU ("bottle"), its size in its unit (250 ml) and what one costs. A
   second size is a second consumable, so a size cannot change once a supplier prices it. A hair system is one piece.
2. **The ledger stays in units.** So do visits' use, reorder levels, forecasts and the stock API. Screens show a holding
   as "14 bottles + 60 ml" and a shortage as "1 bottle short". Record a movement and a count take SKUs, and beside them
   what is loose of an open one, but for a delivery.
3. **Orders are in SKUs.** A supplier's price, pack and minimum, an order's lines and what is received of them are per
   SKU. A line keeps the size it was drafted at, and receiving it adds that many units to stock each. The landed cost is
   per SKU on the receipt and per unit on the lot.
4. **Replenishment is whole SKUs.** The supply plan and tomorrow's kits round each shortfall up, and what a place can
   spare down.
5. **A supplier's price is before GST, at one of 0, 5, 18 or 40%.** Only a supplier in India with a GSTIN,
   invoicing in rupees, charges it. An order keeps the rate it was drafted at; its total, and the amount a second
   approval is needed above, include it. A custom order's hair system is listed by no supplier, so it takes the highest
   rate its supplier lists, and 0% where they list nothing.
6. **Bills and vendor credits carry it to Books,** as CGST and SGST from a supplier in our state, else IGST, with both
   states and the supplier's GSTIN as it is then: Books' own copy of the supplier, made once, may lack it. The landed
   cost leaves it out, since it is claimed back. A claim's credit is entered before GST.

## Consequences

- Whatever was added before has a SKU of one unit, priced as it was, so nothing moves. Production held no consumables.
- A movements file downloaded before is refused, since its quantities are in units.
- The unit cost that usage and stock value are reckoned at is the SKU's shared over its size, to the paisa.
- Every table in the console now has rows of one height, with or without a button, and its head shows no lines between
  columns on a scaled screen. The owner noticed both on these screens.
- Tests: `test/worker/inventory/consumables.test.ts`, `test/worker/purchasing/`, `test/worker/vendors/books-bills.test.ts`,
  `e2e/ops/{consumables,suppliers,purchasing,stock,supply-plan}.e2e.ts`.
