// What a place has labels for (docs/decisions/0161-pieces-as-units.md): each batch of a hair system's or a tool's pieces
// labelled together, and each lot of a consumable, a row each.

import { sumOf } from "@maneman/web-kit/figures";
import { indiaDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { plainDate, plainDay } from "@maneman/web-kit/plain-date";
import type { Stock, StockUnits } from "../api.ts";
import { stockLabels as copy } from "../content/stock-labels.ts";
import { stock as stockWords } from "../content/stock.ts";
import { holdingOf } from "./holdings.ts";
import type { PrintedLabel } from "./LabelSheet.tsx";

type Item = Stock["consumables"][number];
type Unit = StockUnits["items"][number]["units"][number];

/** The most labels of one lot printed at once. */
export const MAX_COPIES = 200;

export interface LabelRow {
  readonly key: string;
  readonly item: Item;
  readonly lot: string | null;
  readonly expires: string | null;
  /** What the place holds of it, in words. */
  readonly held: string;
  /** When its pieces were labelled; null for a lot. */
  readonly labelled: string | null;
  /** The pieces, each with a label of its own; none for a lot. */
  readonly units: readonly Unit[];
  /** The lot whose one label goes on every box, which the API makes when it is first asked for; null for pieces. */
  readonly lotId: string | null;
  /** How many labels it takes: one a piece, or one a box. */
  readonly labels: number;
}

const labelledEach = (item: Item) => item.hair_system || item.tool;

/** An item's pieces labelled at one time, of one lot, a row; the latest first, as the API lists them. */
function batchRows(item: Item, units: readonly Unit[]): LabelRow[] {
  const batches = new Map<string, Unit[]>();
  for (const unit of units) {
    const key = `${item.code}@${unit.labelled_at}/${unit.lot_code ?? ""}`;
    batches.set(key, [...(batches.get(key) ?? []), unit]);
  }
  return [...batches].map(([key, batch]) => ({
    key,
    item,
    lot: batch[0]?.lot_code ?? null,
    expires: batch[0]?.expires_on ?? null,
    held: copy.items(batch.length),
    labelled: batch[0]?.labelled_at ?? null,
    units: batch,
    lotId: null,
    labels: batch.length,
  }));
}

/** An item's lots at the place, a row each, with a label for each box held. */
function lotRows(stock: Stock, item: Item, place: string): LabelRow[] {
  return (holdingOf(stock, item.code, place)?.lots ?? []).map((lot) => ({
    key: `${item.code}#${lot.id}`,
    item,
    lot: lot.lot_code,
    expires: lot.expires_on,
    held: stockWords.held(lot.quantity, item),
    labelled: null,
    units: [],
    lotId: lot.id,
    labels: Math.min(MAX_COPIES, Math.max(1, Math.ceil(lot.quantity / item.sku_size))),
  }));
}

/** Everything the place has labels for: the pieces, then the lots; those of `first`, an item's code, before the rest. */
export function labelRows(stock: Stock, units: StockUnits, first: string | null): readonly LabelRow[] {
  const unitsOf = new Map(units.items.map((each) => [each.consumable_code, each.units]));
  const rows = [
    ...stock.consumables.filter(labelledEach).flatMap((item) => batchRows(item, unitsOf.get(item.code) ?? [])),
    ...stock.consumables.filter((item) => !labelledEach(item)).flatMap((item) => lotRows(stock, item, units.place_id)),
  ];
  return [...rows.filter((row) => row.item.code === first), ...rows.filter((row) => row.item.code !== first)];
}

/** The day a batch was labelled, its weekday first; null for a lot. */
export const labelledDay = ({ labelled }: LabelRow): string | null =>
  labelled === null ? null : plainDay(indiaDate(labelled));

/** How many labels the rows take together. */
export const labelsOf = (rows: readonly LabelRow[]): number => sumOf(rows, (row) => row.labels);

/** A lot and its expiry as the printed label writes them; null for a piece of no lot. */
export const printedLot = (lotCode: string | null, expiresOn: string | null): string | null =>
  lotCode === null ? null : dotted(lotCode, expiresOn === null ? null : copy.printedExpires(plainDate(expiresOn)));

/** The labels of a batch's pieces, one each. */
export const pieceLabels = (row: LabelRow): readonly PrintedLabel[] =>
  row.units.map((unit) => ({ code: unit.code, name: row.item.name, lot: printedLot(unit.lot_code, unit.expires_on) }));
