// Figures as the apps write them: a quantity in India's grouping, so many of a thing, an amount in its unit or in
// whole SKUs, a share, a distance, a drive and a hair patch's size.

import { lengthShort } from "./visit-length.ts";

/** 1234.5 → "1,234.5", 100000 → "1,00,000": a count or a measure, to one decimal at most. */
export const quantity = (value: number): string => value.toLocaleString("en-IN", { maximumFractionDigits: 1 });

/** A figure as somebody types it: whole or with a point, no nought in front. */
const TYPED = /^(-?)(0|[1-9]\d{0,14})(\.\d+)?$/;

/**
 * A figure typed in a box as it reads at rest: "2200" → "2,200", "100000.50" → "1,00,000.50". Only the commas are added,
 * never a digit rounded away; what is not yet a figure, "007" or "1.", is as it was typed.
 */
export function groupedTyped(typed: string): string {
  const [, sign, whole, rest] = TYPED.exec(typed) ?? [];
  return whole === undefined ? typed : `${sign === "-" ? "−" : ""}${quantity(Number(whole))}${rest ?? ""}`;
}

/** 1, "day", "days" → "1 day"; 3 → "3 days"; 1693 → "1,693 days". */
export const counted = (n: number, one: string, many: string): string =>
  `${quantity(n)} ${Math.abs(n) === 1 ? one : many}`;

/** A per cent's figure without its sign: whole from 10 up, to one decimal below it. */
function shareFigure(value: number): string {
  const size = Math.abs(value);
  const tenths = Math.round(size * 10) / 10;
  return quantity(tenths < 10 ? tenths : Math.round(size));
}

/** The sign of a figure as written, a true minus: none where it is written as nought. */
const signOf = (value: number, figure: string): string => (value < 0 && figure !== "0" ? "−" : "");

/** A share, from its per cent: 94 → "94%", 9.96 → "10%", 1.25 → "1.3%", 5 → "5%". */
export function percent(value: number): string {
  const figure = shareFigure(value);
  return `${signOf(value, figure)}${figure}%`;
}

/** A rate somebody typed, as they typed it: 12.5 → "12.5%", where a share worked out is rounded. */
export const percentTyped = (value: number): string => `${String(value)}%`;

/** A change in a share or a count, from its per cent: "+14%", "−7.5%", and "0%" for none. */
export function percentChange(value: number): string {
  const figure = shareFigure(value);
  return `${value > 0 && figure !== "0" ? "+" : signOf(value, figure)}${figure}%`;
}

const KB = 1024;

/** A file's size: 48900 → "48 KB", 1300000 → "1.2 MB"; the smallest is "1 KB". */
export function fileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / KB));
  return kilobytes < KB ? `${quantity(kilobytes)} KB` : `${quantity(bytes / KB / KB)} MB`;
}

/** What a figure of each row comes to over all of them. */
export const sumOf = <Row>(rows: readonly Row[], figure: (row: Row) => number): number =>
  rows.reduce((sum, row) => sum + figure(row), 0);

/** Units of measure, which never take a plural: "5 ml", not "5 mls". */
const MEASURES = new Set(["ml", "l", "g", "kg", "mg", "cm", "mm", "m", "in"]);

/** Whether a unit is a measure, written after a figure as it is ("5 ml"), rather than a thing counted ("5 strips"). */
export const isMeasure = (unit: string): boolean => MEASURES.has(unit);

/** 1, "piece" → "1 piece"; 6, "piece" → "6 pieces"; 172, "strip" → "172 strips"; 5, "ml" → "5 ml". */
export function amountOf(value: number, unit: string): string {
  return `${quantity(value)} ${Math.abs(value) === 1 ? unit : pluralOf(unit)}`.trim();
}

/** "bottle" → "bottles", "box" → "boxes", "ml" → "ml": a unit as a label of several names it. */
export function pluralOf(unit: string): string {
  if (MEASURES.has(unit) || unit === "") return unit;
  return /(s|x|ch|sh)$/.test(unit) ? `${unit}es` : `${unit}s`;
}

/** What an item is bought and sent in: one SKU ("bottle") holds so many of its units ("ml"). */
export interface Sku {
  readonly unit: string;
  readonly sku: string;
  readonly sku_size: number;
}

/** 3 → "3 bottles". */
export const skusOf = (count: number, item: Pick<Sku, "sku">): string => amountOf(count, item.sku);

/** How many whole SKUs an amount in the item's unit takes: 60 ml is 1 bottle. */
export const skusFor = (amount: number, item: Pick<Sku, "sku_size">): number => Math.ceil(amount / item.sku_size);

/** "Bottle, 250 ml"; "Piece" for a SKU of one unit. */
export function skuName(item: Sku): string {
  const named = isMeasure(item.sku) ? amountOf(1, item.sku) : item.sku.charAt(0).toUpperCase() + item.sku.slice(1);
  return item.sku_size === 1 ? named : `${named}, ${amountOf(item.sku_size, item.unit)}`;
}

/** 810 ml of 250 ml bottles → "3 bottles + 60 ml"; less than one SKU, the amount alone: "60 ml". */
export function inSkus(amount: number, item: Sku): string {
  const whole = Math.floor(amount / item.sku_size);
  const rest = amount - whole * item.sku_size;
  if (rest === 0) return skusOf(whole, item);
  return whole <= 0 ? amountOf(amount, item.unit) : `${skusOf(whole, item)} + ${amountOf(rest, item.unit)}`;
}

/** An item as an order names it, by the size of one: "Solvent (250 ml)"; its name alone for a SKU of one unit. */
export const sizedName = (name: string, item: Pick<Sku, "unit" | "sku_size">): string =>
  item.sku_size === 1 ? name : `${name} (${amountOf(item.sku_size, item.unit)})`;

/** 240 → "240 m", 1400 → "1.4 km": how far, from metres. */
export function distance(metres: number): string {
  const whole = Math.round(metres);
  return whole < 1000 ? `${String(whole)} m` : `${(whole / 1000).toFixed(1)} km`;
}

/** 25, 9.4 → "9.4 km, 25 min drive"; its minutes alone where the kilometres are not known: "25 min drive". */
export const driveWords = (minutes: number, km: number | null): string =>
  `${km === null ? "" : `${distance(km * 1000)}, `}${lengthShort(minutes)} drive`;

/** A hair patch's size, length first: 10, 8 → "10 × 8 in". */
export const patchSize = (length: number, width: number): string => `${String(length)} × ${String(width)} in`;
