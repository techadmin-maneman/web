// The day each transfer or order is needed (docs/decisions/0451-what-to-send-or-order.md, point 8): the first its kit or
// its city runs short, with every row before it counted. Worked out once every city is met, for what a place gives to a
// later city can bring forward the day it needs what is on its way to it.

import type { Use } from "./stock-moves.ts";

/** What a row brings, in units. */
export interface Brings<Row> {
  readonly row: Row;
  readonly amount: number;
  /** Whether it is on its way to the city already. */
  readonly coming: boolean;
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

/** What a city short on a day has of what one of its kits is brought, by day. */
type Loans = ReadonlyMap<string, number>;
/** A kit's row, the units before it, and the first day the kit draws on it and the first its city does. */
type Dated<Row> = KitStock<Row>["brings"][number] & {
  readonly from: number;
  place: string | null;
  city: string | null;
};

const usedBy = (uses: readonly Use[], day: string) => sum(uses, (use) => (use.day <= day ? use.quantity : 0));
const LAST = "9";

/**
 * A kit's rows, each dated by its own visits and by what its city has of them. The kit uses what it holds first, then
 * its rows in order. What its city's places hold or send it is the city's already, so a loan is only of the others.
 */
function kitRows<Row>({ has, uses, brings }: KitStock<Row>, own: number, loans: Loans): Dated<Row>[] {
  const waiting = [...brings];
  const rows: Dated<Row>[] = [];
  const take = (row: (typeof waiting)[number], at: Partial<Dated<Row>>) => {
    waiting.splice(waiting.indexOf(row), 1);
    rows.push({ ...row, from: sum(rows, (each) => each.amount), place: null, city: null, ...at });
  };
  const events = [
    ...uses.map(({ day, quantity }) => ({ day, amount: quantity, of: "place" as const })),
    ...[...loans].map(([day, amount]) => ({ day, amount, of: "city" as const })),
  ].sort((a, b) => a.day.localeCompare(b.day));

  let used = 0;
  let lent = 0;
  for (const { day, amount, of } of events) {
    const before = Math.max(0, used - has) + lent;
    if (of === "place") used += amount;
    else lent += amount;
    const drawn = Math.max(0, used - has) + lent;
    if (drawn === before) continue;
    for (;;) {
      const next = of === "place" ? waiting[0] : waiting.find((row) => !row.inside);
      const come = sum(rows, (row) => (of === "place" || !row.inside ? row.amount : 0));
      if (next === undefined || come >= (of === "place" ? drawn : Math.max(0, used - own) + lent)) break;
      take(next, { [of]: day });
    }
    for (const row of rows)
      if (row.from < drawn && row.from + row.amount > before && !(of === "city" && row.inside)) row[of] ??= day;
  }
  return [...rows, ...waiting.map((row) => ({ ...row, from: 0, place: null, city: null }))];
}
const comes = (row: Dated<unknown>) => [row.place ?? LAST, row.city ?? LAST].sort()[0] ?? LAST;

/** What a kit is brought from outside its city, and what of that its city may have. */
class KitDays<Row> {
  private readonly loans = new Map<string, number>();
  private readonly kit: KitStock<Row>;
  /** What it holds and what its city's own places send it: the city's from the start. */
  readonly own: number;
  private readonly outside: number;
  private readonly all: number;
  rows: Dated<Row>[];

  constructor(kit: KitStock<Row>) {
    this.kit = kit;
    this.own = kit.has + sum(kit.brings, (each) => (each.inside ? each.amount : 0));
    this.outside = sum(kit.brings, (each) => (each.inside ? 0 : each.amount));
    this.all = sum(kit.uses, (use) => use.quantity);
    this.rows = kitRows(kit, this.own, this.loans);
  }

  /** What it uses, by a day, of what comes from outside. */
  usesOutside(day: string): number {
    return Math.min(this.outside, Math.max(0, usedBy(this.kit.uses, day) - this.own));
  }
  /** What it lacks by a day with all it is brought. */
  lacks(day: string): number {
    return Math.max(0, usedBy(this.kit.uses, day) - this.own - this.outside);
  }
  private get lent(): number {
    return sum([...this.loans.values()], (amount) => amount);
  }
  /** What it has over once its own visits are met. */
  private get over(): number {
    return Math.min(this.outside, this.own + this.outside - this.all) - this.lent;
  }
  /** What its city may have of what the kit is brought by a day already. */
  spare(day: string): number {
    const come = sum(this.rows, (row) => (!row.inside && comes(row) <= day ? row.amount : 0));
    return Math.min(this.over, come - this.usesOutside(day) - this.lent);
  }
  /** The next row its city may have some of, and whether all it is brought is on its way already. */
  next(day: string) {
    const later = this.rows.filter((row) => !row.inside && comes(row) > day);
    const [row] = later;
    if (row === undefined || this.over <= 0) return null;
    const amount = Math.min(this.over, row.amount);
    return { kit: this, amount, coming: later.every((each) => each.coming), day: comes(row) };
  }
  lend(day: string, amount: number): void {
    this.loans.set(day, (this.loans.get(day) ?? 0) + amount);
    this.rows = kitRows(this.kit, this.own, this.loans);
  }
  /** Has back up to `most` of what its city had of it on a day; how much. */
  takeBack(day: string, most: number): number {
    const amount = Math.min(most, this.loans.get(day) ?? 0);
    if (amount > 0) this.lend(day, -amount);
    return amount;
  }
}

/** Who needs each row and from when, a kit or the city; a row nobody is short without is left out. */
export function neededDays<Row>({ size, uses, has, kits, brings }: CityStock<Row>): NeededBy<Row>[] {
  const each = kits.map((kit) => new KitDays(kit));
  const needs: NeededBy<Row>[] = [];

  // A kit short of any part of a SKU is sent a whole one, and what it is brought for a later visit is not the city's.
  let whole = 0;
  let units = has + sum(each, ({ own }) => own);
  const days = [...new Set(uses.map((use) => use.day))].map((day) => ({
    day,
    lack: sum(each, (kit) => Math.ceil(kit.lacks(day) / size)) * size,
    short: usedBy(uses, day) - sum(each, (kit) => kit.usesOutside(day)),
  }));

  // Each time the city is short: what a kit is brought by then already, a parcel on its way, then one still to be sent.
  // A kit's lack takes a whole SKU from the stockroom, which no other kit's can be.
  const rest = [...brings];
  const lenders: KitDays<Row>[] = [];
  for (;;) {
    const next = days.find(({ lack, short }) => lack > whole || short > units);
    if (next === undefined) break;
    const { day } = next;
    const wanted = next.short - units;
    const due = each.map((kit) => ({ kit, amount: kit.spare(day) })).find(({ amount }) => amount > 0);
    const later = each.flatMap((kit) => kit.next(day) ?? []).sort((a, b) => a.day.localeCompare(b.day));
    const other = later.find((lender) => lender.coming) ?? later[0];
    const before = next.lack <= whole && (other?.coming === true || rest[0]?.coming !== true);
    const lender = wanted > 0 ? (due ?? (before || rest.length === 0 ? other : undefined)) : undefined;
    if (lender !== undefined) {
      const amount = Math.min(wanted, lender.amount);
      lender.kit.lend(day, amount);
      lenders.push(lender.kit);
      units += amount;
      continue;
    }
    const taken = rest.shift();
    if (taken === undefined) break;
    needs.push({ row: taken.row, of: "city", day });
    units += taken.amount;
    whole += Math.floor(taken.amount / size) * size;
    // What it brings over what the city is short by that day, the kits keep for later, the last to lend first.
    for (const kit of lenders.toReversed()) units -= kit.takeBack(day, Math.max(0, units - next.short));
  }
  const ofKits = each.flatMap(({ rows }) =>
    rows.flatMap(({ row, place, city }): NeededBy<Row>[] => [
      ...(place === null ? [] : [{ row, of: "place" as const, day: place }]),
      ...(city === null ? [] : [{ row, of: "city" as const, day: city }]),
    ]),
  );
  return [...ofKits, ...needs];
}
