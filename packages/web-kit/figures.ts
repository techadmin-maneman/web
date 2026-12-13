// Figures as the apps write them: a quantity in India's grouping, an amount in its unit or in whole SKUs, and a
// distance in metres or kilometres.

/** 1234.5 → "1,234.5", 100000 → "1,00,000": a count or a measure, to one decimal at most. */
export const quantity = (value: number): string => value.toLocaleString("en-IN", { maximumFractionDigits: 1 });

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
  return metres < 1000 ? `${String(Math.round(metres))} m` : `${(metres / 1000).toFixed(1)} km`;
}
