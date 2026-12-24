// The day each transfer or order is needed (docs/decisions/0451-what-to-send-or-order.md, point 8): the first its kit or
// its city runs short, with every row before it counted. Worked out once every city is met, for what a place gives to a
// later city can bring forward the day it needs what is on its way to it.

import { firstShort, type Use } from "./stock-moves.ts";

/** What a row brings, in units. */
export interface Brings<Row> {
  readonly row: Row;
  readonly amount: number;
}
export interface KitStock<Row> {
  /** What it holds, once it has given what it gives. */
  readonly has: number;
  readonly uses: readonly Use[];
  /** What is on its way to it, then what it is to be sent; `inside` where that comes from its own city's places. */
  readonly brings: readonly (Brings<Row> & { readonly inside: boolean })[];
}
export interface CityStock<Row> {
  readonly size: number;
  /** All its visits, those its kits do included, in day order. */
  readonly uses: readonly Use[];
  /** What its stockroom holds, once it has given what it gives, and what it has of its hub's. */
  readonly has: number;
  readonly kits: readonly KitStock<Row>[];
  /** What is on its way to its stockroom, then what else it is to have, in the order it is counted. */
  readonly brings: readonly Brings<Row>[];
}
export interface NeededBy<Row> {
  readonly row: Row;
  readonly of: "place" | "city";
  readonly day: string;
}

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((all, row) => all + of(row), 0);

/** A kit's rows, each with the day the kit needs it, and what of those from outside its city the kit does not use. */
function kitDays<Row>({ has, uses, brings }: KitStock<Row>) {
  let cover = has;
  const dated = brings.map((each) => {
    const day = firstShort(uses, cover);
    cover += each.amount;
    return { ...each, day };
  });
  const own = has + sum(brings, (each) => (each.inside ? each.amount : 0));
  const outside = cover - own;
  const usedBy = (day: string | null) =>
    Math.min(outside, Math.max(0, sum(uses, (use) => (day === null || use.day <= day ? use.quantity : 0)) - own));
  let over = outside - usedBy(null);
  const spares = dated
    .filter((each) => !each.inside)
    .reverse()
    .map(({ row, amount, day }) => {
      const spare = Math.min(over, amount);
      over -= spare;
      return { row, amount: spare, day };
    })
    .filter((each) => each.amount > 0);
  return { dated, own, usedBy, cover, spares };
}

/** Who needs each row and from when, a kit or the city; a row nobody is short without is left out. */
export function neededDays<Row>({ size, uses, has, kits, brings }: CityStock<Row>): NeededBy<Row>[] {
  const each = kits.map((kit) => ({ kit, ...kitDays(kit) }));
  const needs = each.flatMap(({ dated }) =>
    dated.flatMap(({ row, day }): NeededBy<Row>[] => (day === null ? [] : [{ row, of: "place", day }])),
  );

  // A kit short of any part of a SKU is sent a whole one, and what it is brought for a later visit is not the city's.
  let whole = 0;
  let units = has + sum(each, ({ own }) => own);
  const kitsLack = (day: string) =>
    sum(each, ({ kit, cover }) => {
      const used = sum(kit.uses, (use) => (use.day <= day ? use.quantity : 0));
      return Math.max(0, Math.ceil((used - cover) / size)) * size;
    });
  const days = [...new Set(uses.map((use) => use.day))].map((day) => ({
    day,
    lack: kitsLack(day),
    short: sum(uses, (use) => (use.day <= day ? use.quantity : 0)) - sum(each, ({ usedBy }) => usedBy(day)),
  }));

  // What its kits have over comes first, one the kit needs by then before one it needs later, or not at all.
  const spares = each.flatMap((kit) => kit.spares).sort((a, b) => (a.day ?? "9").localeCompare(b.day ?? "9"));
  for (const { row, amount } of spares) {
    const day = days.find(({ short }) => short > units)?.day;
    if (day === undefined) break;
    needs.push({ row, of: "city", day });
    units += amount;
  }
  for (const { row, amount } of brings) {
    const day = days.find(({ lack, short }) => lack > whole || short > units)?.day;
    if (day === undefined) break;
    needs.push({ row, of: "city", day });
    whole += Math.floor(amount / size) * size;
    units += amount;
  }
  return needs;
}
