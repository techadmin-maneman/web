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
  readonly id: string;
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
  /** What is on its way to its stockroom, then what else it is to have, in order; `toKit` where it goes to a kit. */
  readonly brings: readonly (Brings<Row> & { readonly toKit: string | null })[];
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
  readonly id: string;
  /** What it holds and what its city's own places send it: the city's from the start. */
  readonly own: number;
  private readonly outside: number;
  private readonly all: number;
  rows: Dated<Row>[];

  constructor(kit: KitStock<Row>) {
    this.kit = kit;
    this.id = kit.id;
    this.own = kit.has + sum(kit.brings, (each) => (each.inside ? each.amount : 0));
    this.outside = sum(kit.brings, (each) => (each.inside ? 0 : each.amount));
    this.all = sum(kit.uses, (use) => use.quantity);
    this.rows = kitRows(kit, this.own, this.loans);
  }

  /** What its visits after a day, up to `last`, use of its own and lack: only the stockroom, or its own rows, make it up. */
  keeps(day: string, last: string): number {
    const own = Math.min(this.own, this.all) - Math.min(this.own, usedBy(this.kit.uses, day));
    const lent = sum([...this.loans], ([on, amount]) => (on > day ? amount : 0));
    return Math.max(0, own - lent) + this.lacks(last) - this.lacks(day);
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

/** What reaches a kit for its city: some of what the kit is brought, or a row sent to it where the city has no stockroom. */
interface Loan<Row> {
  kit: KitDays<Row> | null;
  readonly day: string;
  amount: number;
  /** Whether a parcel had to come sooner for it. */
  readonly sooner: boolean;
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

  // What a kit holds for a later visit the city may use sooner only where the stockroom can make it up. What reaches
  // another kit cannot, so that is needed from the day the kit's own is used.
  const toKits: Loan<Row>[] = [];
  let toRoom = has;
  const own = sum(each, (kit) => kit.own);
  const usedFrom = (to: string, last: string) =>
    days
      .map(({ day, short }) => {
        const got = sum(toKits, (loan) => (loan.day <= day ? loan.amount : 0));
        return {
          day,
          amount: short + sum(each, (kit) => (kit.id === to ? 0 : kit.keeps(day, last))) - own - toRoom - got,
        };
      })
      .find(({ amount }) => amount > 0) ?? { day: last, amount: 0 };

  // Each time the city is short: what a kit is brought by then already, a parcel on its way, then one still to be sent.
  // A kit's lack takes a whole SKU from the stockroom, which no other kit's can be.
  const rest = [...brings];
  let lenders: Loan<Row>[] = [];
  let latest = "";
  for (;;) {
    const next = days.find(({ lack, short }) => lack > whole || short > units);
    if (next === undefined) break;
    if (next.day !== latest) lenders = [];
    latest = next.day;
    const wanted = next.short - units;
    const from = wanted > 0 ? each.map((kit) => ({ kit, ...usedFrom(kit.id, next.day) })) : [];
    const due = from
      .map(({ kit, day, amount }) => ({ kit, from: day, amount: Math.min(amount, kit.spare(day)) }))
      .find(({ amount }) => amount > 0);
    const later = from
      .flatMap(({ kit, day, amount }) => {
        const row = kit.next(day);
        return row === null || amount <= 0 ? [] : [{ ...row, from: day, amount: Math.min(amount, row.amount) }];
      })
      .sort((a, b) => a.day.localeCompare(b.day));
    const other = later.find((lender) => lender.coming) ?? later[0];
    const [room] = rest;
    // Of two alike, the stockroom's where a kit's would have to come before the day the city is short.
    const waits =
      other !== undefined &&
      other.from < next.day &&
      room?.toKit === null &&
      room.amount > 0 &&
      room.coming === other.coming;
    const before = next.lack <= whole && !waits && (other?.coming === true || room?.coming !== true);
    const lender = wanted > 0 ? (due ?? (before || room === undefined ? other : undefined)) : undefined;
    if (lender !== undefined) {
      const { kit, from: day } = lender;
      const loan = { kit, day, amount: Math.min(wanted, lender.amount), sooner: due === undefined };
      kit.lend(day, loan.amount);
      units += loan.amount;
      // A parcel come sooner that has enough over does for the others that day, and theirs are left for later.
      for (const other of loan.sooner ? lenders : []) {
        if (!other.sooner || other.kit === kit || other.amount > kit.spare(other.day)) continue;
        other.kit?.takeBack(other.day, other.amount);
        kit.lend(other.day, other.amount);
        other.kit = kit;
      }
      lenders.push(loan);
      toKits.push(loan);
      continue;
    }
    const taken = rest.shift();
    if (taken === undefined) break;
    const day = taken.toKit === null || wanted <= 0 ? next.day : usedFrom(taken.toKit, next.day).day;
    needs.push({ row: taken.row, of: "city", day });
    if (taken.toKit === null) toRoom += taken.amount;
    else toKits.push({ kit: null, day, amount: taken.amount, sooner: true });
    units += taken.amount;
    whole += Math.floor(taken.amount / size) * size;
    // What it brings over what the city is short by that day, the kits keep for later, the last to lend first.
    for (const loan of lenders.toReversed()) {
      const back = loan.kit?.takeBack(loan.day, Math.min(loan.amount, Math.max(0, units - next.short))) ?? 0;
      loan.amount -= back;
      units -= back;
    }
  }
  const ofKits = each.flatMap(({ rows }) =>
    rows.flatMap(({ row, place, city }): NeededBy<Row>[] => [
      ...(place === null ? [] : [{ row, of: "place" as const, day: place }]),
      ...(city === null ? [] : [{ row, of: "city" as const, day: city }]),
    ]),
  );
  return [...ofKits, ...needs];
}
