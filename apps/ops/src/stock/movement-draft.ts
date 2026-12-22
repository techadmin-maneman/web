// A movement of stock as its form (./StockForm.tsx) holds it: what every box says, before anything is typed or opened on
// a lot.

import type { Stock } from "../api.ts";
import { skuOf } from "./holdings.ts";

export const KINDS = ["delivery", "transfer", "count", "write_off"] as const;
export type Kind = (typeof KINDS)[number];

export interface Draft {
  readonly kind: Kind;
  readonly code: string;
  readonly quantity: string;
  readonly from: string;
  readonly to: string;
  readonly place: string;
  readonly counted: string;
  /** What moved, or was counted, of a SKU already open, in the item's unit. */
  readonly loose: string;
  readonly note: string;
  readonly lotCode: string;
  readonly expiresOn: string;
  readonly lotId: string;
  /** A hair system's pieces, by their labels as scanned; their count is the quantity. */
  readonly units: readonly string[];
  /** To a kit: whether it waits for the technician's scan, as it does unless handed over in person. */
  readonly waitForScan: boolean;
}

/** What every box holds before anything is typed. */
export const EMPTY = {
  quantity: "",
  counted: "",
  loose: "",
  note: "",
  lotCode: "",
  expiresOn: "",
  lotId: "",
  units: [],
  waitForScan: true,
};

/** A lot the form opens on: what is left of it, and where. */
export interface LotAt {
  readonly id: string;
  readonly code: string;
  readonly place: string;
  readonly quantity: number;
}

/** The form opened on a lot: leaving its place for `elsewhere`, or, for a loss, all that is left of it there. */
export function startOfLot(stock: Stock, kind: Kind, lot: LotAt, elsewhere: string): Draft {
  const { sku_size: size } = skuOf(stock, lot.code);
  const loose = lot.quantity % size;
  return {
    ...EMPTY,
    kind,
    code: lot.code,
    from: lot.place,
    to: elsewhere,
    place: lot.place,
    lotId: lot.id,
    ...(kind === "write_off"
      ? { quantity: String((lot.quantity - loose) / size), loose: loose === 0 ? "" : String(loose) }
      : {}),
  };
}
