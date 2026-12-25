// Stock that expires inside the weeks the list of what to send looks ahead to (docs/decisions/0451-what-to-send-or-order.md,
// point 16). It is good for the visits up to its last day alone, so it is matched to those first, the soonest to expire
// before the rest: where it stands or is going already, then by a transfer. What that leaves of the visits is worked out
// on the stock that lasts (./stock-to-send.ts), which never sees the rest. Pure.

import {
  inTurn,
  type Coming,
  type Need,
  type PlaceAt,
  type Standing,
  type StockMove,
  type Use,
} from "./stock-moves.ts";
import { byName, cityOf, cityTo, kitOf } from "./stock-sources.ts";

/** What there is of one stock code, and the visits' use of it, in day order. */
export type Own = Pick<Standing, "held" | "coming" | "uses">;
type Held = Own["held"][number];

/** A visit's use, with what of it is still to be met. */
interface Asked {
  readonly use: Use;
  readonly kit: string | null;
  readonly city: string | null;
  left: number;
}
/** What of a lot nobody has yet, where it stands or is going to. */
interface Lot {
  readonly place: PlaceAt;
  readonly comingId: string | null;
  left: number;
}
type May = (asked: Asked) => boolean;
/** What of a use nothing that lasts longer covers. */
interface Lack {
  readonly asked: Asked;
  short: number;
}

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((all, row) => all + of(row), 0);

/** What each place holds in all, whatever its lots. */
export function heldBy(held: readonly Held[]): ReadonlyMap<string, number> {
  const all = new Map<string, number>();
  for (const { place, quantity } of held) all.set(place, (all.get(place) ?? 0) + Math.max(0, quantity));
  return all;
}

/** What each place holds, less what the visits under way there are using, the soonest to expire first. */
export function withoutInUse(held: readonly Held[], inUse: Standing["inUse"]): readonly Held[] {
  if (inUse.length === 0) return held;
  const using = new Map<string, number>();
  for (const { place, quantity } of inUse) using.set(place, (using.get(place) ?? 0) + quantity);
  return [...held]
    .sort((a, b) => (a.until ?? "9").localeCompare(b.until ?? "9"))
    .map((row) => {
      const taken = Math.max(0, Math.min(row.quantity, using.get(row.place) ?? 0));
      using.set(row.place, (using.get(row.place) ?? 0) - taken);
      return { ...row, quantity: row.quantity - taken };
    });
}

/** The last day of stock that lasts all the weeks ahead. */
const LASTS = "9";

/** What of a parcel anyone may use has a last day that passes a test. */
const goodOf = (each: Coming, isGood: (until: string) => boolean): number => {
  const soon = each.soon ?? [];
  const lasts = Math.max(0, each.free - sum(soon, ({ quantity }) => quantity));
  return sum(soon, ({ until, quantity }) => (isGood(until) ? quantity : 0)) + (isGood(LASTS) ? lasts : 0);
};

/** Who some uses, in day order, need a move for: the kit it goes to, and each city, from its first day; counted in `told`. */
function needsOf(uses: readonly Asked[], kit: string | null): Need[] {
  const needs: Need[] = [];
  for (const { use, kit: own, city } of uses) {
    const of = kit !== null && own === kit ? "place" : "city";
    if (needs.some((need) => need.of === of && need.city === city)) continue;
    needs.push({ of, city, has: 0, uses: 0, day: use.day });
  }
  return needs;
}

class SoonFirst {
  private readonly at: Standing;
  private readonly size: number;
  private readonly own: Own;
  /** The transfers a set of uses asks of what is held. */
  private readonly work: (own: Own) => readonly StockMove[];
  private readonly asked: Asked[];
  private readonly moves: StockMove[] = [];
  /** What of what is held here is met where it stands, by the kit and by the city that has it. */
  private readonly met = new Map<string, number>();
  /** Who needs each parcel on its way for what of it expires soon. */
  private readonly needs = new Map<string, Need>();

  constructor(at: Standing, size: number, own: Own, work: (own: Own) => readonly StockMove[]) {
    this.at = at;
    this.size = size;
    this.own = own;
    this.work = work;
    this.asked = own.uses.map((use) => ({
      use,
      kit: kitOf(at, use)?.id ?? null,
      city: cityOf(at, use),
      left: use.quantity,
    }));
  }

  /** Takes up to `quantity` off the soonest uses that may have it: how much, and the uses it met. */
  private take(quantity: number, may: May): { readonly units: number; readonly uses: readonly Asked[] } {
    let units = 0;
    const uses: Asked[] = [];
    for (const each of this.asked) {
      if (units >= quantity) break;
      if (each.left === 0 || !may(each)) continue;
      const taken = Math.min(each.left, quantity - units);
      each.left -= taken;
      units += taken;
      uses.push(each);
    }
    return { units, uses };
  }

  private drawsOn(city: string | null, hub: PlaceAt): boolean {
    return cityTo(this.at, city, [], null)?.id === hub.id;
  }

  /** Whether a use is one of the city's own, for no kit, that what is at a place, or comes to it, meets with nothing moved. */
  private isCityUse(asked: Asked, place: PlaceAt): boolean {
    if (!place.active || asked.kit !== null) return false;
    return place.kind === "hub" ? this.drawsOn(asked.city, place) : place.city !== null && place.city === asked.city;
  }

  private meetHere(lot: Lot, until: string, may: May): void {
    const { units, uses } = this.take(lot.left, (each) => each.use.day <= until && may(each));
    lot.left -= units;
    const [first] = uses;
    if (first === undefined) return;
    if (lot.comingId === null) {
      for (const key of [`kit/${lot.place.id}`, `city/${lot.place.city ?? ""}`]) {
        this.met.set(key, (this.met.get(key) ?? 0) + units);
      }
      return;
    }
    this.neededBy(lot, first, first.kit === lot.place.id ? "place" : "city");
  }

  /** Says a parcel on its way is needed for a use, by the soonest there is. */
  private neededBy({ comingId }: Lot, { city, use }: Asked, of: Need["of"]): void {
    const known = this.needs.get(comingId ?? "");
    if (comingId === null || (known !== undefined && known.day <= use.day)) return;
    this.needs.set(comingId, { of, city, has: 0, uses: 0, day: use.day });
  }

  /** What a place holds, and has on its way, whose last day passes a test; one with none lasts them all. */
  private lasting(place: string, isGood: (until: string) => boolean): number {
    return (
      sum(this.own.held, (row) => (row.place === place && isGood(row.until ?? LASTS) ? Math.max(0, row.quantity) : 0)) +
      sum(this.own.coming, (each) => (each.to === place ? goodOf(each, isGood) : 0))
    );
  }

  /** What a kit has for its visits up to a day of what is good after it, once the later ones have theirs. */
  private coverOf(kit: string, until: string): number {
    const late = this.asked.filter((each) => each.kit === kit && each.use.day > until);
    let uncovered = 0;
    let after = 0;
    for (const { use, left } of late.toReversed()) {
      after += left;
      uncovered = Math.max(uncovered, after - this.lasting(kit, (day) => day >= use.day));
    }
    return Math.max(0, this.lasting(kit, (day) => day > until) - (after - uncovered));
  }

  /** The uses up to a day that what is there does not cover, in day order; what covers them goes to the soonest first. */
  private lacking(may: May, cover: number, until: string): { readonly lacks: Lack[]; readonly spare: number } {
    let spare = cover;
    const lacks: Lack[] = [];
    for (const asked of this.asked) {
      if (asked.left === 0 || asked.use.day > until || !may(asked)) continue;
      const short = Math.max(0, asked.left - spare);
      spare = Math.max(0, spare - asked.left);
      if (short > 0) lacks.push({ asked, short });
    }
    return { lacks, spare };
  }

  /** The uses up to a day that neither their kit nor their city can meet with what lasts longer; without its stores, the kits' alone. */
  private lackingBy(until: string, withStores: boolean): Lack[] {
    const stores = new Map<string, number>();
    const places = [...this.at.places].filter((place) => place.active).sort(byName);
    const cities = [...new Set(this.asked.filter(({ left }) => left > 0).map(({ city }) => city))];
    return cities.flatMap((city) => {
      const own = places.filter((place) => place.city === city && city !== null);
      const hub = cityTo(this.at, city, [], null);
      const store = [...own.filter(({ kind }) => kind === "stockroom"), ...(hub?.kind === "hub" ? [hub] : [])];
      for (const { id } of store)
        if (!stores.has(id)) stores.set(id, withStores ? this.lasting(id, (day) => day > until) : 0);
      const kitIds = [...new Set(this.asked.flatMap((each) => (each.city === city ? (each.kit ?? []) : [])))];
      let spare = 0;
      const ofKits = kitIds.flatMap((kit) => {
        const here = this.lacking((each) => each.kit === kit, this.coverOf(kit, until), until);
        spare += here.spare;
        const [first] = here.lacks;
        return first === undefined ? [] : [{ first: first.asked.use.day, lacks: here.lacks }];
      });
      const fromStores = (wanted: number): number => {
        let got = 0;
        for (const { id } of store) {
          const has = Math.min(wanted - got, stores.get(id) ?? 0);
          stores.set(id, (stores.get(id) ?? 0) - has);
          got += has;
        }
        return got;
      };
      const kits = ofKits
        .sort((a, b) => a.first.localeCompare(b.first))
        .flatMap(({ lacks }) => {
          let got = fromStores(Math.ceil(sum(lacks, ({ short }) => short) / this.size) * this.size);
          return lacks.flatMap(({ asked, short }) => {
            const still = Math.max(0, short - got);
            got = Math.max(0, got - short);
            return still === 0 ? [] : [{ asked, short: still }];
          });
        });
      if (!withStores) return kits;
      const idle = own.filter(({ id, kind }) => kind === "kit" && !kitIds.includes(id));
      const cover =
        spare + sum(idle, ({ id }) => this.lasting(id, (day) => day > until)) + fromStores(Number.MAX_SAFE_INTEGER);
      return [...kits, ...this.lacking((each) => each.kit === null && each.city === city, cover, until).lacks];
    });
  }

  /** Sends what of some lots is lacking, each move off the soonest of the uses it is for. */
  private send(lacks: readonly Lack[], lots: readonly Lot[], until: string): void {
    const open = lots.filter(({ comingId, left }) => comingId === null && left > 0);
    const sorted = [...lacks].sort((a, b) => a.asked.use.day.localeCompare(b.asked.use.day));
    const [first] = sorted;
    if (first === undefined || open.length === 0) return;
    const { code } = first.asked.use;
    const held = open.map(({ place, left }) => ({ code, place: place.id, quantity: left }));
    const uses = sorted.map(({ asked, short }) => ({ ...asked.use, quantity: short }));
    for (const move of this.work({ held, coming: [], uses })) {
      const lot = open.find(({ place }) => place.id === move.from);
      if (move.kind !== "transfer" || lot === undefined) continue;
      const isKits = move.needs.some(({ of }) => of === "place");
      const may: May = (each) =>
        isKits ? each.kit === move.to : each.kit === null && move.needs.some(({ city }) => city === each.city);
      const met = this.meetLacks(sorted, move.amount, may);
      if (met.length === 0) continue;
      lot.left -= move.amount;
      // What a move brings over what was lacking is there for others of its place, and what a kit has over, for its city.
      const kit = isKits ? this.at.places.find(({ id }) => id === move.to) : undefined;
      const others = this.meetLacks(
        sorted,
        move.amount - sum(met, ({ units }) => units),
        (each) => kit !== undefined && this.isCityUse(each, kit),
      );
      const more = this.take(
        move.amount - sum([...met, ...others], ({ units }) => units),
        (each) => each.use.day <= until && (may(each) || (kit !== undefined && this.isCityUse(each, kit))),
      );
      const uses = [...[...met, ...others].map(({ asked }) => asked), ...more.uses].sort((a, b) =>
        a.use.day.localeCompare(b.use.day),
      );
      const goodOn = uses.at(-1)?.use.day ?? until;
      this.moves.push({ ...move, needs: needsOf(uses, isKits ? move.to : null), goodOn });
    }
  }

  /** Takes a move's amount off what is lacking, the soonest first: which uses, and how much of each. */
  private meetLacks(lacks: readonly Lack[], amount: number, may: May) {
    let left = amount;
    return lacks.flatMap((lack) => {
      const units = may(lack.asked) ? Math.min(lack.short, left) : 0;
      if (units === 0) return [];
      left -= units;
      lack.short -= units;
      lack.asked.left -= units;
      return [{ asked: lack.asked, units }];
    });
  }

  private lotsUntil(until: string): Lot[] {
    const places = new Map(this.at.places.map((place) => [place.id, place]));
    const lotAt = (id: string, comingId: string | null, left: number): Lot[] => {
      const place = places.get(id);
      return place === undefined || left <= 0 ? [] : [{ place, comingId, left }];
    };
    return [
      ...this.own.held.flatMap((row) => (row.until === until ? lotAt(row.place, null, row.quantity) : [])),
      ...this.own.coming.flatMap((each) =>
        (each.soon ?? []).flatMap((lot) => (lot.until === until ? lotAt(each.to, each.id, lot.quantity) : [])),
      ),
    ];
  }

  /**
   * What expires on a day matched to the visits up to it: a kit's own by what is in it or on its way to it, other kits'
   * from their city's store, the city's own, and last whoever still lacks some, from anywhere.
   */
  meet(until: string): void {
    const lots = this.lotsUntil(until);
    for (const lot of lots) if (lot.place.active) this.meetHere(lot, until, (each) => each.kit === lot.place.id);
    for (const lot of lots.filter(({ place }) => place.kind === "stockroom" || place.kind === "hub")) {
      const { place, comingId } = lot;
      if (!place.active) continue;
      const lacks = this.lackingBy(until, false).filter(({ asked }) =>
        place.kind === "hub" ? this.drawsOn(asked.city, place) : asked.city === place.city,
      );
      if (comingId === null) this.send(lacks, [lot], until);
      else this.promise(lacks, lot);
    }
    for (const lot of lots) this.meetHere(lot, until, (each) => this.isCityUse(each, lot.place));
    this.send(this.lackingBy(until, true), lots, until);
  }

  /** Keeps what is on its way to a city's store for the kits that lack it, to be sent on from there. */
  private promise(lacks: readonly Lack[], lot: Lot): void {
    const whole = Math.floor(lot.left / this.size) * this.size;
    const met = this.meetLacks(lacks, whole, () => true);
    lot.left -= sum(met, ({ units }) => units);
    const [first] = met;
    if (first !== undefined) this.neededBy(lot, first.asked, "city");
  }

  /** What is left to be met by the stock that lasts. */
  rest(): Own {
    return {
      held: this.own.held.filter((row) => row.until === undefined),
      coming: this.own.coming.map((each) => ({ ...each, free: goodOf(each, (until) => until === LASTS) })),
      uses: this.asked.flatMap(({ use, left }) => (left === 0 ? [] : [{ ...use, quantity: left }])),
    };
  }

  /** What a need is of: all the place or the city uses, and what it holds that is good for some of it. */
  private told(need: Need, to: string | null): Need {
    const [lasts, city] = [this.rest().held, need.city];
    const ofCity = new Set(this.at.places.filter((place) => place.active && place.city === city).map(({ id }) => id));
    const isHere = (id: string) => (need.of === "place" ? id === to : city !== null && ofCity.has(id));
    const key = need.of === "place" ? `kit/${to ?? ""}` : `city/${city ?? ""}`;
    return {
      ...need,
      has: sum(lasts, (row) => (isHere(row.place) ? Math.max(0, row.quantity) : 0)) + (this.met.get(key) ?? 0),
      uses: sum(this.asked, (each) =>
        (need.of === "place" ? each.kit === to : each.city === city) ? each.use.quantity : 0,
      ),
    };
  }

  /** The moves of what expires soon with those of the stock that lasts. */
  with(lasting: readonly StockMove[]): StockMove[] {
    return [...this.moves, ...lasting].map((move) => {
      const own = move.comingId === null ? undefined : this.needs.get(move.comingId);
      const known = move.needs.find((need) => need.of === own?.of && need.city === own.city);
      const needs =
        own === undefined || (known !== undefined && known.day <= own.day)
          ? move.needs
          : [...move.needs.filter((need) => need !== known), own].sort((a, b) => a.day.localeCompare(b.day));
      return { ...move, day: needs[0]?.day ?? null, needs: needs.map((need) => this.told(need, move.to)) };
    });
  }
}

/**
 * One stock code's moves in the order they are needed: those of what expires inside the weeks ahead, each good on the
 * last day it is for, then those of the rest. `work` gives the moves a set of uses asks for, and is last asked for those
 * of the stock that lasts.
 */
export function soonFirst(at: Standing, size: number, own: Own, work: (own: Own) => readonly StockMove[]): StockMove[] {
  const code = own.uses[0]?.code ?? own.held[0]?.code ?? own.coming[0]?.code ?? "";
  const days = [
    ...own.held.flatMap(({ until }) => until ?? []),
    ...own.coming.flatMap(({ soon }) => (soon ?? []).map(({ until }) => until)),
  ];
  const held = heldBy(own.held);
  if (days.length === 0) return inTurn(code, work(own), held);
  const soon = new SoonFirst(at, size, own, work);
  for (const day of [...new Set(days)].sort()) soon.meet(day);
  return inTurn(code, soon.with(work(soon.rest())), held);
}
