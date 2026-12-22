// A movement of stock as its form (./StockForm.tsx) holds it: what every box says, before anything is typed or opened on
// a lot.

import type { Sku } from "@maneman/web-kit/figures";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { holdingOf, skuOf } from "./holdings.ts";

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

/** What the movement moved, or the count found, in the item's unit: whole SKUs, and what was loose. */
export const amountIn = (draft: Draft, item: Sku): number =>
  Number(draft.kind === "count" ? draft.counted : draft.quantity) * item.sku_size + Number(draft.loose);

/** The place it leaves, or where it was counted. */
const placeOf = (draft: Pick<Draft, "kind" | "from" | "place">): string =>
  draft.kind === "transfer" ? draft.from : draft.place;

/** The lots a transfer or a loss may name: those the place it leaves holds. */
export function lotsFor(stock: Stock, draft: Pick<Draft, "kind" | "code" | "from" | "place">) {
  if (draft.kind !== "transfer" && draft.kind !== "write_off") return [];
  return holdingOf(stock, draft.code, placeOf(draft))?.lots ?? [];
}

/** The lot the movement names, if any. */
export const lotOf = (stock: Stock, draft: Draft) => lotsFor(stock, draft).find((each) => each.id === draft.lotId);

/** What the boxes start with for a lot: all that is left of it for a loss, nothing for any other movement. */
function leftOf(stock: Stock, kind: Kind, lot: LotAt): Pick<Draft, "quantity" | "loose"> {
  if (kind !== "write_off") return { quantity: "", loose: "" };
  const { sku_size: size } = skuOf(stock, lot.code);
  const loose = lot.quantity % size;
  return { quantity: String((lot.quantity - loose) / size), loose: loose === 0 ? "" : String(loose) };
}

/** The form opened on a lot: leaving its place for `elsewhere`, or, for a loss, all that is left of it there. */
export function startOfLot(stock: Stock, kind: Kind, lot: LotAt, elsewhere: string): Draft {
  return {
    ...EMPTY,
    kind,
    code: lot.code,
    from: lot.place,
    to: elsewhere,
    place: lot.place,
    lotId: lot.id,
    ...leftOf(stock, kind, lot),
  };
}

export type Box = Exclude<keyof Draft, "units" | "waitForScan">;

/**
 * The draft once a box is changed. A lot is one item's, at one place: changing either, or the kind of movement, lets go
 * of it, but for the lot the form opened on, which stands wherever its item leaves its place.
 */
export function edited(stock: Stock, draft: Draft, change: { box: Box; value: string; lot: LotAt | undefined }): Draft {
  const { box, value, lot } = change;
  const next: Draft = { ...draft, [box]: value };
  if (box !== "code" && box !== "kind" && box !== "from" && box !== "place") return next;
  const kept = lot?.code === next.code && lot.place === placeOf(next) ? lot : undefined;
  const lotId = kept?.id ?? "";
  if (box === "from" || box === "place") return { ...next, lotId };
  // Pieces scanned belong to one stock code and one kind of movement.
  return {
    ...next,
    lotId,
    units: [],
    ...(kept === undefined ? { quantity: "", loose: "" } : leftOf(stock, next.kind, kept)),
  };
}

/** Why the amount cannot leave the lot chosen: more than is left of it there. Pieces scanned count themselves. */
export function overLot(stock: Stock, draft: Draft): string | null {
  if (draft.units.length > 0) return null;
  const lot = lotOf(stock, draft);
  if (lot === undefined) return null;
  const item = skuOf(stock, draft.code);
  return amountIn(draft, item) > lot.quantity ? copy.record.overLot(lot.lot_code, copy.held(lot.quantity, item)) : null;
}
