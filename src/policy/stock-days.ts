// The day each transfer or order is needed (docs/decisions/0451-what-to-send-or-order.md, point 8): the latest it can come
// with every visit still met. Worked out once every city is met, for what a place gives to a later city can bring forward
// the day it needs what is on its way to it.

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

/** Days are places in the list of days with a visit; this is before the first. */
const NONE = -1;

/** A row and the day it comes. */
interface Dated<Row> extends Brings<Row> {
  /** The kit it goes to; null for the stockroom, which can send it on to any. */
  readonly kit: string | null;
  readonly inside: boolean;
  /** Whether it is for the kit's own visits, and the first of them it is for. */
  readonly forKit: boolean;
  readonly own: number;
  readonly at: number;
  /** Who alone may use it, to see who is short without it. */
  readonly only?: "kit" | "city";
}
interface Kit {
  readonly id: string;
  readonly has: number;
  /** What its own visits use, by each day. */
  readonly used: readonly number[];
  /** What of all it is brought from outside its city they leave over: the city can use no more of that. */
  readonly over: number;
}
/** The city's visits up to one day and its kits' up to another, which are not all met. */
interface Unmet {
  readonly city: number;
  readonly kits: number;
}

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((all, row) => all + of(row), 0);

/** What a kit's visits up to a day use over all that they, or the city's up to its own day, can have of the kit's. */
function lackOf(kit: Kit, rows: readonly Dated<unknown>[], day: number, city: number): number {
  if (day === NONE && city === NONE) return 0;
  // Read for every two days and every row put off, so it makes no lists.
  let [reached, brought] = [0, 0];
  for (const row of rows) {
    const byCity = row.only !== "kit" && city !== NONE && (row.inside || city >= row.at);
    if (row.only !== "city" && day >= row.at) reached += row.amount;
    else if (byCity && row.forKit && !row.inside) brought += row.amount;
    else if (byCity) reached += row.amount;
  }
  return (kit.used[day] ?? 0) - kit.has - reached - Math.min(kit.over, brought);
}

/** A city's visits against what it holds and what comes, for any days the rows come. */
class CityDays<Row> {
  readonly days: readonly string[];
  readonly rows: Dated<Row>[];
  private readonly stock: CityStock<Row>;
  private readonly kits: readonly Kit[];
  /** What the visits met from no kit use, by each day. */
  private readonly used: readonly number[];
  private readonly kept = new Map<
    string,
    { readonly rows: readonly Dated<Row>[]; readonly most: readonly (readonly number[])[] }
  >();
  /** What is lacking even with every row there from the start, which no day can mend. */
  private readonly always: readonly (readonly number[])[];

  constructor(stock: CityStock<Row>) {
    this.stock = stock;
    this.days = [...new Set(stock.uses.map((use) => use.day))].sort();
    this.kits = stock.kits.map(({ id, has, uses, brings }) => {
      const brought = sum(brings, (each) => (each.inside ? 0 : each.amount));
      const forCity = stock.brings.filter((each) => each.toKit === id);
      const left = has + sum([...brings, ...forCity], (each) => each.amount) - sum(uses, (use) => use.quantity);
      return { id, has, used: this.usedBy(uses), over: Math.max(0, Math.min(brought, left)) };
    });
    this.used = this.usedBy(stock.uses).map((all, day) => all - sum(this.kits, ({ used }) => used[day] ?? 0));
    this.rows = [
      ...stock.brings.map((each) => {
        const kit = this.kits.find(({ id }) => id === each.toKit)?.id ?? null;
        return { ...each, kit, inside: false, forKit: false, own: this.days.length, at: 0 };
      }),
      ...stock.kits.flatMap((kit) => this.rowsOf(kit)),
    ];
    this.always = this.lacking(this.rows);
  }

  private usedBy(uses: readonly Use[]): number[] {
    return this.days.map((day) => sum(uses, (use) => (use.day <= day ? use.quantity : 0)));
  }

  /** A kit's rows, each for the first of its own visits that what it holds and the rows before do not meet. */
  private rowsOf({ id, has, uses, brings }: KitStock<Row>): Dated<Row>[] {
    const used = this.usedBy(uses);
    let cover = has;
    return brings.map((each) => {
      const first = used.findIndex((units) => units > cover);
      cover += each.amount;
      return { ...each, kit: id, forKit: true, own: first === NONE ? this.days.length : first, at: 0 };
    });
  }

  /**
   * What is lacking for the city's visits up to one day and its kits' up to the same or a later one, for every two days.
   * The city's visits can use what is anywhere in it; a kit's, what is in the kit or can be sent on from the stockroom.
   * Where no two days lack any, every visit can be met.
   */
  private lacking(rows: readonly Dated<Row>[]): number[][] {
    const { size, has } = this.stock;
    const toRoom = rows.filter((row) => row.kit === null);
    const units = this.days.map((_, day) => sum(toRoom, (row) => (row.at <= day ? row.amount : 0)));
    // A kit is sent whole SKUs, so its own visits take a whole one for any part they lack.
    const whole = this.days.map((_, day) =>
      sum(toRoom, (row) => (row.at <= day ? Math.floor(row.amount / size) * size : 0)),
    );
    const most = this.kits.map((kit) => this.mostOf(kit, rows));
    return [NONE, ...this.days.keys()].map((city, nth) =>
      this.days.map((_, day) => {
        if (day < city) return 0;
        const lacks = (of: (lack: number) => number) => sum(most, (kit) => of(kit[nth]?.[day] ?? 0));
        if (city === NONE) return lacks((lack) => Math.ceil(lack / size) * size) - (whole[day] ?? 0);
        return (this.used[city] ?? 0) + lacks((lack) => lack) - has - (units[day] ?? 0);
      }),
    );
  }
  /** The most a kit's visits lack up to each day, for the city's up to each; kept while its own rows are the same. */
  private mostOf(kit: Kit, all: readonly Dated<Row>[]): readonly (readonly number[])[] {
    const rows = all.filter((row) => row.kit === kit.id);
    const kept = this.kept.get(kit.id);
    if (kept?.rows.length === rows.length && kept.rows.every((row, nth) => row === rows[nth])) return kept.most;
    const most = [NONE, ...this.days.keys()].map((city) => {
      let lack = lackOf(kit, rows, NONE, city);
      return this.days.map((_, day) => (lack = Math.max(lack, lackOf(kit, rows, day, city))));
    });
    if (all === this.rows || kept === undefined) this.kept.set(kit.id, { rows, most });
    return most;
  }

  /** The visits not met with the rows as they are, those no day could meet left out. */
  private unmet(rows: readonly Dated<Row>[]): Unmet[] {
    return this.lacking(rows).flatMap((of, nth) =>
      of.flatMap((units, kits) =>
        units > Math.max(0, this.always[nth]?.[kits] ?? 0) ? [{ city: nth + NONE, kits }] : [],
      ),
    );
  }
  private with(row: Dated<Row>, change: Partial<Dated<Row>>): Dated<Row>[] {
    return this.rows.map((each) => (each === row ? { ...each, ...change } : each));
  }

  /** The first day a visit is not met even with every row there from the start. */
  firstLack(): string | null {
    const firsts = this.always.map((of) => of.findIndex((units) => units > 0)).filter((day) => day !== NONE);
    return this.days[Math.min(...firsts)] ?? null;
  }

  /** Puts a row off as far as it can be, no later than the kit's own visit it is for. */
  putOff(row: Dated<Row>): void {
    const does = (day: number) => this.unmet(this.with(row, { at: day })).length === 0;
    let [at, last] = [does(row.own) ? row.own : 0, row.own];
    while (at < last) {
      const later = Math.ceil((at + last) / 2);
      if (does(later)) at = later;
      else last = later - 1;
    }
    this.rows[this.rows.indexOf(row)] = { ...row, at };
    for (const kit of this.kits) if (kit.id === row.kit) this.mostOf(kit, this.rows);
  }

  /** Who is short without a row, and from when: the kit it goes to, the city, or both. */
  neededBy(dated: Dated<Row>): NeededBy<Row>[] {
    const { row, at, own, forKit, inside } = dated;
    const need = (of: NeededBy<Row>["of"], day: number): NeededBy<Row>[] => {
      const on = this.days[day];
      return on === undefined ? [] : [{ row, of, day: on }];
    };
    if (!forKit) return need("city", at);
    const ofCity = inside ? [] : this.unmet(this.with(dated, { only: "kit" })).filter(({ city }) => city !== NONE);
    const city = Math.min(this.days.length, ...ofCity.map((each) => each.city));
    const kit = Math.min(own, ...this.unmet(this.with(dated, { only: "city" })).map((each) => each.kits));
    return [...need("place", city === at ? kit : at), ...need("city", city)];
  }
}

/** Who needs each row and from when, a kit or the city; a row nobody is short without is left out. */
export function neededDays<Row>(stock: CityStock<Row>): NeededBy<Row>[] {
  const city = new CityDays(stock);
  // Each is put off with those after it still there from the start, so the last to be put off comes soonest: what is on
  // its way before what is still to be sent, then the stockroom's before a kit's, then what a kit needs soonest.
  const soonest = [...city.rows].sort(
    (a, b) => Number(b.coming) - Number(a.coming) || Number(a.kit !== null) - Number(b.kit !== null) || a.own - b.own,
  );
  for (const row of soonest.toReversed()) city.putOff(row);
  return city.rows.flatMap((row) => city.neededBy(row));
}

/** The first day a city is still short with all it holds and is to have. */
export const firstLack = (stock: CityStock<unknown>): string | null => new CityDays(stock).firstLack();
