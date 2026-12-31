// A movement recorded by hand as it is sent: what the boxes of its form (./StockForm.tsx) come to, the address it goes to
// and the row it writes at once, by which one whose answer was lost is found in the stock (./lost-movements.ts).

import type { Stock, StockCount, StockDelivery, StockTransfer, StockWriteOff } from "../api.ts";
import { skuOf } from "./holdings.ts";
import { amountIn, type Draft } from "./movement-draft.ts";
import { stockApi } from "./stock-api.ts";

type Movement = Stock["movements"][number];

/** A movement as it is sent, and the row it writes at once; none for a count, whose row is a difference. */
export interface Write {
  readonly url: string;
  /** Every field its body may have, null for one it leaves out. */
  readonly fields: Readonly<Record<string, unknown>>;
  readonly row: Pick<Movement, "consumable_code" | "place_id" | "quantity" | "reason"> | null;
  readonly send: () => ReturnType<typeof stockApi.recordDelivery>;
}

const written = (
  code: string,
  place: string,
  quantity: number,
  reason: "received" | "transferred" | "written_off",
): Write["row"] => ({ consumable_code: code, place_id: place, quantity, reason });

const deliveryOf = (body: StockDelivery, warehouse: string): Write => ({
  url: "/api/stock/deliveries",
  fields: body,
  row: written(body.consumable_code, warehouse, body.quantity, "received"),
  send: () => stockApi.recordDelivery(body),
});

/** Its row where it leaves: where it goes, a hub's or a kit's waits until it is received. */
const transferOf = (body: StockTransfer): Write => ({
  url: "/api/stock/transfers",
  // To send's transfers go to the same address, each with when its list was read.
  fields: { lot_id: null, units: null, wait_for_scan: null, listed_at: null, ...body },
  row: written(body.consumable_code, body.from, -body.quantity, "transferred"),
  send: () => stockApi.recordTransfer(body),
});

const writeOffOf = (body: StockWriteOff): Write => ({
  url: "/api/stock/write-offs",
  fields: { units: null, ...body },
  row: written(body.consumable_code, body.place_id, -body.quantity, "written_off"),
  send: () => stockApi.recordWriteOff(body),
});

const countOf = (body: StockCount): Write => ({
  url: "/api/stock/counts",
  fields: body,
  row: null,
  send: () => stockApi.recordCount(body),
});

/** The warehouse a delivery goes into, which is "central" in the ledger. */
export const warehouseOf = (stock: Stock) => stock.places.find((each) => each.kind === "warehouse")?.id ?? "central";

/** Whether a transfer goes to a technician's kit. */
export const toAKit = (stock: Stock, draft: Draft) =>
  draft.kind === "transfer" && stock.places.some((place) => place.id === draft.to && place.kind === "kit");

/** The pieces named, where any were scanned. */
const scannedOf = (draft: Draft) => (draft.units.length === 0 ? {} : { units: [...draft.units] });

/** The movement its boxes come to, as it is sent. */
export function writeOf(stock: Stock, draft: Draft): Write {
  const code = draft.code;
  const amount = amountIn(draft, skuOf(stock, code));
  const note = draft.note.trim() === "" ? null : draft.note.trim();
  switch (draft.kind) {
    case "delivery":
      return deliveryOf(
        {
          consumable_code: code,
          quantity: amount,
          note,
          lot_code: draft.lotCode.trim() === "" ? null : draft.lotCode.trim(),
          expires_on: draft.expiresOn === "" ? null : draft.expiresOn,
        },
        warehouseOf(stock),
      );
    case "transfer":
      return transferOf({
        consumable_code: code,
        quantity: amount,
        from: draft.from,
        to: draft.to,
        ...(draft.lotId === "" ? {} : { lot_id: draft.lotId }),
        ...scannedOf(draft),
        ...(toAKit(stock, draft) ? { wait_for_scan: draft.waitForScan } : {}),
      });
    case "count":
      return countOf({
        consumable_code: code,
        place_id: draft.place,
        counted: amount,
        note,
        lot_code: draft.lotCode.trim() === "" ? null : draft.lotCode.trim(),
        expires_on: draft.expiresOn === "" ? null : draft.expiresOn,
      });
    case "write_off":
      return writeOffOf({
        consumable_code: code,
        place_id: draft.place,
        quantity: amount,
        note: draft.note.trim(),
        lot_id: draft.lotId === "" ? null : draft.lotId,
        ...scannedOf(draft),
      });
  }
}
