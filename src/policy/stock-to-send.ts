// What to send or order for the visits booked (docs/decisions/0450-what-to-send-or-order.md): each stock code short at a
// technician's kit or in a city, the first day it runs short, and the transfers and orders that meet it, worked out for
// every need together so that nothing is offered twice. Pure: it is told what is held, on its way, on order and booked.
//
// A visit allotted to a technician is met from their kit; any other, by its city, which counts all that its places hold.
// A city's kits are met before the city itself, so what reaches a kit from outside is not asked for again. What a place
// or a city needs for its own visits is never offered to another.

import { orderQuantity } from "./supply-plan.ts";

export interface PlaceAt {
  readonly id: string;
  readonly kind: "warehouse" | "hub" | "stockroom" | "kit";
  readonly name: string;
  readonly city: string | null;
  readonly zone: string | null;
  readonly active: boolean;
}

/** What a day's visits use of a stock code, in units. */
export interface Use {
  readonly code: string;
  readonly day: string;
  readonly quantity: number;
  readonly city: string | null;
  /** The technician doing it: allotted, or as drafted. */
  readonly technicianId: string | null;
  readonly allotted: boolean;
}

/** A transfer on its way, or what an open order still brings, to a place. */
export interface Coming {
  readonly kind: "transfer" | "order";
  readonly id: string;
  readonly code: string;
  readonly to: string;
  readonly quantity: number;
  /** The place it was sent from, or the supplier it was ordered from. */
  readonly from: string;
}

export interface Terms {
  readonly code: string;
  readonly supplierId: string;
  readonly price: number | null;
  readonly packSize: number;
  readonly minimum: number;
  readonly leadDays: number | null;
}

export interface Standing {
  readonly places: readonly PlaceAt[];
  /** The active cities' zones. */
  readonly zones: ReadonlyMap<string, string | null>;
  /** The codes that may be sent or ordered, a retired one left out, with the size of its SKU. */
  readonly sizes: ReadonlyMap<string, number>;
  /** What each place can part with: what it holds, less what is reserved to a client's order. */
  readonly held: readonly { readonly code: string; readonly place: string; readonly quantity: number }[];
  readonly coming: readonly Coming[];
  readonly uses: readonly Use[];
  readonly terms: readonly Terms[];
}

/** Whose stock runs short: a kit's, or a whole city's; what it holds, and what its visits use. */
export interface Need {
  readonly of: "place" | "city";
  readonly city: string | null;
  readonly has: number;
  readonly uses: number;
}

/** One transfer or order: suggested, or on its way already. */
export interface StockMove {
  readonly id: string;
  readonly code: string;
  readonly kind: "transfer" | "order";
  /** A transfer's place; null for an order. */
  readonly from: string | null;
  /** An order's supplier; null for a transfer, and where no supplier lists the item. */
  readonly supplierId: string | null;
  /** Null where a city has no stockroom or hub, and its visit no technician. */
  readonly to: string | null;
  readonly amount: number;
  /** What the place it leaves holds when its turn comes; null for an order, and for what is on its way. */
  readonly there: number | null;
  /** The first day it runs short without this; null for what is on its way to nobody short. */
  readonly day: string | null;
  readonly need: Need | null;
  readonly leadDays: number | null;
  /** The transfer or the order it is on its way as; null while it still waits. */
  readonly comingId: string | null;
}

const KIND_RANK = { stockroom: 0, hub: 1, warehouse: 2, kit: 3 } as const;
const byName = (a: PlaceAt, b: PlaceAt) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.name.localeCompare(b.name);
const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((all, row) => all + of(row), 0);

/** The first day the uses, in day order, pass what covers them; null while they do not. */
function firstShort(uses: readonly Use[], cover: number): string | null {
  let used = 0;
  for (const use of uses) {
    used += use.quantity;
    if (used > cover) return use.day;
  }
  return null;
}

type Draft = { -readonly [Key in keyof StockMove]: StockMove[Key] };
type Pooled = Coming & { left: number; row: Draft | null };
type CityGroup = {
  readonly city: string | null;
  readonly uses: readonly Use[];
  readonly kits: readonly { readonly kit: PlaceAt; readonly uses: readonly Use[] }[];
};

/** One stock code's working: what each place has given, and what each coming parcel still has to give. */
class Working {
  readonly moves: Draft[] = [];
  private readonly given = new Map<string, number>();
  private readonly got = new Map<string, number>();
  private readonly pool: Pooled[];
  readonly code: string;
  readonly size: number;
  private readonly at: Standing;
  private readonly heldAt: ReadonlyMap<string, number>;
  private readonly uses: readonly Use[];

  constructor(code: string, size: number, at: Standing, own: Pick<Standing, "held" | "coming" | "uses">) {
    this.code = code;
    this.size = size;
    this.at = at;
    this.heldAt = new Map(own.held.map((row) => [row.place, Math.max(0, row.quantity)]));
    this.uses = own.uses;
    this.pool = own.coming.map((each) => ({ ...each, left: each.quantity, row: null }));
    // A transfer is listed until it arrives, whether or not anyone is short of it.
    for (const each of this.pool) if (each.kind === "transfer") this.listed(each);
  }

  private held(place: string): number {
    return this.heldAt.get(place) ?? 0;
  }
  private gave(place: string): number {
    return this.given.get(place) ?? 0;
  }
  private give(place: string, quantity: number): void {
    this.given.set(place, this.gave(place) + quantity);
  }

  /** The row a parcel on its way is listed as. */
  private listed(each: Pooled): Draft {
    if (each.row !== null) return each.row;
    const row: Draft = {
      id: each.id,
      code: this.code,
      kind: each.kind,
      from: each.kind === "transfer" ? each.from : null,
      supplierId: each.kind === "order" ? each.from : null,
      to: each.to,
      amount: each.quantity,
      there: null,
      day: null,
      need: null,
      leadDays: null,
      comingId: each.id,
    };
    each.row = row;
    this.moves.push(row);
    return row;
  }

  /** Counts what is on its way to `places` towards a need, up to `wanted`; how much it covers. */
  private counted(places: readonly string[], wanted: number, day: string | null, need: Need): number {
    let covered = 0;
    for (const each of this.pool) {
      if (covered >= wanted) break;
      if (each.left === 0 || !places.includes(each.to)) continue;
      const row = this.listed(each);
      if (row.need === null) Object.assign(row, { day, need });
      const taken = Math.min(each.left, wanted - covered);
      each.left -= taken;
      covered += taken;
    }
    return covered;
  }

  /** What the places in a city hold that are in use. */
  private cityPlaces(city: string | null): PlaceAt[] {
    return this.at.places.filter(
      (place) => place.active && (place.kind === "kit" || place.kind === "stockroom") && place.city === city,
    );
  }

  /** What a place can part with, in whole SKUs, once its own visits, and its city's where it leaves the city, are met. */
  private spare(place: PlaceAt, toCity: string | null): number {
    let spare = this.held(place.id) - this.gave(place.id);
    if (place.active && place.kind === "kit") spare = Math.min(spare, this.spareOf([place], this.usesOfKit(place.id)));
    if (place.active && (place.kind === "kit" || place.kind === "stockroom") && place.city !== toCity) {
      spare = Math.min(spare, this.spareOf(this.cityPlaces(place.city), this.usesOfCity(place.city)));
    }
    return Math.max(0, Math.floor(spare / this.size)) * this.size;
  }

  private spareOf(places: readonly PlaceAt[], uses: readonly Use[]): number {
    const ids = places.map((place) => place.id);
    const coming = sum(this.pool, (each) => (each.kind === "transfer" && ids.includes(each.to) ? each.quantity : 0));
    return (
      sum(ids, (id) => this.held(id) - this.gave(id) + (this.got.get(id) ?? 0)) +
      coming -
      sum(uses, (use) => use.quantity)
    );
  }

  private readonly kits = new Map<string, PlaceAt>();
  private kitOf(use: Use): PlaceAt | null {
    if (!use.allotted || use.technicianId === null) return null;
    const known = this.kits.get(use.technicianId);
    const kit = known ?? this.at.places.find((place) => place.id === use.technicianId && place.active) ?? null;
    if (kit !== null) this.kits.set(kit.id, kit);
    return kit;
  }
  private usesOfKit(kit: string): Use[] {
    return this.uses.filter((use) => this.kitOf(use)?.id === kit);
  }
  /** A visit counts in its technician's city once it is allotted, as their kit does. */
  private usesOfCity(city: string | null): Use[] {
    return this.uses.filter((use) => {
      const kit = this.kitOf(use);
      return (kit === null ? use.city : kit.city) === city;
    });
  }

  /** Where a transfer to a place may come from, the first choice first. */
  private sources(to: PlaceAt | null, city: string | null, withinCity: boolean): PlaceAt[] {
    const zone = city === null ? (to?.zone ?? null) : (this.at.zones.get(city) ?? null);
    const rank = (place: PlaceAt): number => {
      if (place.kind === "kit") return 3;
      if (place.kind === "stockroom" && place.city === city && city !== null) return 0;
      if (place.kind === "hub" && place.zone === zone && zone !== null) return 0;
      return place.kind === "warehouse" ? 1 : 2;
    };
    return this.at.places
      .filter((place) => place.id !== to?.id && (withinCity || !place.active || !this.isOf(place, city)))
      .sort((a, b) => rank(a) - rank(b) || byName(a, b));
  }
  private isOf(place: PlaceAt, city: string | null): boolean {
    return (place.kind === "kit" || place.kind === "stockroom") && place.city === city;
  }

  /** Suggests transfers until `wanted` is met or nothing is left to send; how much they bring, and from outside. */
  private transfers(
    input: { readonly to: PlaceAt | null; readonly city: string | null; readonly withinCity: boolean; need: Need },
    wanted: number,
    dayAfter: (covered: number) => string | null,
  ): { readonly met: number; readonly outside: number } {
    const { to, city, need } = input;
    const sources = this.sources(to, city, input.withinCity);
    let met = 0;
    let outside = 0;
    while (met < wanted) {
      const rest = Math.ceil((wanted - met) / this.size) * this.size;
      const has = sources.map((place) => ({ place, spare: this.spare(place, city) })).filter((each) => each.spare > 0);
      const from = has.find((each) => each.spare >= rest) ?? has[0];
      if (from === undefined) break;
      const amount = Math.min(from.spare, rest);
      this.moves.push({
        id: "",
        code: this.code,
        kind: "transfer",
        from: from.place.id,
        supplierId: null,
        to: to?.id ?? null,
        amount,
        there: null,
        day: dayAfter(met),
        need,
        leadDays: null,
        comingId: null,
      });
      this.give(from.place.id, amount);
      if (to !== null) this.got.set(to.id, (this.got.get(to.id) ?? 0) + amount);
      met += amount;
      if (!from.place.active || !this.isOf(from.place, city)) outside += amount;
    }
    return { met, outside };
  }

  /** The first day a city, or a kit in it, runs short with what is held and on its way; null where none does. */
  startsShort(group: CityGroup): string | null {
    const ids = this.cityPlaces(group.city).map((place) => place.id);
    const coverOf = (places: readonly string[]) =>
      sum(places, (id) => this.held(id)) + sum(this.pool, (each) => (places.includes(each.to) ? each.quantity : 0));
    const days = [
      firstShort(group.uses, coverOf(ids)),
      ...group.kits.map(({ kit, uses }) => firstShort(uses, coverOf([kit.id]))),
    ];
    return days.filter((day) => day !== null).sort()[0] ?? null;
  }

  /** A kit's own visits met; what of them no place can send, and what came from outside its city. */
  private meetKit(kit: PlaceAt, uses: readonly Use[]) {
    const held = this.held(kit.id);
    const total = sum(uses, (use) => use.quantity);
    const need: Need = { of: "place", city: kit.city, has: held, uses: total };
    let cover = held;
    cover += this.counted([kit.id], total - cover, firstShort(uses, cover), need);
    const wanted = total - cover;
    if (wanted <= 0) return { unmet: 0, day: null, outside: 0 };
    const { met, outside } = this.transfers({ to: kit, city: kit.city, withinCity: true, need }, wanted, (covered) =>
      firstShort(uses, cover + covered),
    );
    return { unmet: Math.max(0, wanted - met), day: firstShort(uses, cover + met), outside };
  }

  /** Where a city's stock goes: its stockroom, its zone's hub, else the kit of the technician doing the visit. */
  private cityTo(city: string | null, uses: readonly Use[], day: string | null): PlaceAt | null {
    const open = this.at.places.filter((place) => place.active);
    const room = open.filter((place) => place.kind === "stockroom" && place.city === city && city !== null);
    const zone = city === null ? null : (this.at.zones.get(city) ?? null);
    const hub = open.filter((place) => place.kind === "hub" && place.zone === zone && zone !== null);
    const [first] = [...room.sort(byName), ...hub.sort(byName)];
    if (first !== undefined) return first;
    const visit = uses.find((use) => use.technicianId !== null && (day === null || use.day >= day));
    return open.find((place) => place.id === visit?.technicianId) ?? null;
  }

  /** A city's visits met: its kits first, then the city, then an order for what no place has. */
  meetCity(group: CityGroup): void {
    const { city, uses } = group;
    const places = this.cityPlaces(city).map((place) => place.id);
    const held = sum(places, (id) => this.held(id));
    const total = sum(uses, (use) => use.quantity);
    const gaveBefore = sum(places, (id) => this.gave(id));
    const kits = [...group.kits]
      .map((each) => ({ ...each, first: firstShort(each.uses, this.held(each.kit.id)) ?? "9" }))
      .sort((a, b) => a.first.localeCompare(b.first) || byName(a.kit, b.kit))
      .map((each) => this.meetKit(each.kit, each.uses));
    const unmet = sum(kits, (kit) => kit.unmet);
    const kitDay = kits.flatMap((kit) => kit.day ?? []).sort()[0] ?? null;

    const toKits = sum(this.pool, (each) => (this.isKit(each.to) && places.includes(each.to) ? each.quantity : 0));
    let cover = held - gaveBefore + toKits + sum(kits, (kit) => kit.outside);
    // Loose units in several kits can add up to enough for a city whose own kit is still short.
    cover = Math.min(cover, total - unmet);
    if (cover >= total) return;
    const need: Need = { of: "city", city, has: held, uses: total };
    const dayAfter = (more: number) =>
      [firstShort(uses, cover + more), more < unmet ? kitDay : null].filter((day) => day !== null).sort()[0] ?? null;
    const to = this.cityTo(city, uses, dayAfter(0));
    const count = (ids: readonly string[]) => {
      if (total > cover) cover += this.counted(ids, total - cover, dayAfter(0), need);
    };

    count(places.filter((id) => !this.isKit(id)));
    if (to?.kind === "hub") {
      const there = Math.min(Math.max(0, this.held(to.id) - this.gave(to.id)), total - cover);
      this.give(to.id, there);
      cover += there;
      count([to.id]);
    }
    if (cover >= total) return;
    cover += this.transfers({ to, city, withinCity: false, need }, total - cover, dayAfter).met;
    // What comes to the hub or the warehouse is not in the city yet, but is not ordered again.
    const zone = city === null ? null : (this.at.zones.get(city) ?? null);
    count(
      this.at.places.filter((each) => each.kind === "hub" && each.zone === zone && zone !== null).map(({ id }) => id),
    );
    count(this.at.places.filter((each) => each.kind === "warehouse").map(({ id }) => id));
    if (cover < total) this.order(total - cover, to, dayAfter(0), need);
  }

  private isKit(id: string): boolean {
    return this.at.places.some((place) => place.id === id && place.kind === "kit");
  }

  /** An order from the supplier who lists it cheapest, delivered where one can be: never to a kit. */
  private order(wanted: number, to: PlaceAt | null, day: string | null, need: Need): void {
    const [supplier] = this.at.terms
      .filter((each) => each.code === this.code)
      .sort(
        (a, b) =>
          (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER) ||
          (a.leadDays ?? Number.MAX_SAFE_INTEGER) - (b.leadDays ?? Number.MAX_SAFE_INTEGER) ||
          a.supplierId.localeCompare(b.supplierId),
      );
    const skus = Math.ceil(wanted / this.size);
    const warehouse = this.at.places.find((place) => place.kind === "warehouse");
    this.moves.push({
      id: "",
      code: this.code,
      kind: "order",
      from: null,
      supplierId: supplier?.supplierId ?? null,
      to: (to === null || to.kind === "kit" ? warehouse : to)?.id ?? null,
      amount: (supplier === undefined ? skus : orderQuantity(skus, supplier.packSize, supplier.minimum)) * this.size,
      there: null,
      day,
      need,
      leadDays: supplier?.leadDays ?? null,
      comingId: null,
    });
  }

  /** The code's cities, each with the kits its allotted visits are met from, the soonest short first. */
  groups(): CityGroup[] {
    const cities = new Set(
      this.uses.map((use) => this.kitOf(use)?.city ?? (this.kitOf(use) === null ? use.city : null)),
    );
    return [...cities]
      .map((city): CityGroup => {
        const uses = this.usesOfCity(city);
        const kits = [...new Set(uses.flatMap((use) => this.kitOf(use) ?? []))];
        return { city, uses, kits: kits.map((kit) => ({ kit, uses: this.usesOfKit(kit.id) })) };
      })
      .map((group) => ({ group, day: this.startsShort(group) ?? "9" }))
      .sort((a, b) => a.day.localeCompare(b.day) || (a.group.city ?? "").localeCompare(b.group.city ?? ""))
      .map(({ group }) => group);
  }

  /** The moves in the order they are needed, each with what its place holds when its turn comes. */
  settled(): StockMove[] {
    const left = new Map(this.heldAt);
    const seen = new Map<string, number>();
    return this.moves
      .sort(
        (a, b) => (a.day ?? "9").localeCompare(b.day ?? "9") || Number(a.kind === "order") - Number(b.kind === "order"),
      )
      .map((move): StockMove => {
        if (move.comingId !== null) return move;
        const key = `${this.code}/${move.from ?? move.supplierId ?? ""}/${move.to ?? ""}`;
        const nth = seen.get(key) ?? 0;
        seen.set(key, nth + 1);
        const id = nth === 0 ? key : `${key}/${String(nth)}`;
        if (move.from === null) return { ...move, id };
        const there = left.get(move.from) ?? 0;
        left.set(move.from, there - move.amount);
        return { ...move, id, there };
      });
  }
}

/** Every transfer and order the visits booked ask for, and what is on its way: by item, each in the order needed. */
export function stockToSend(at: Standing): StockMove[] {
  const uses = Map.groupBy(
    [...at.uses].sort((a, b) => a.day.localeCompare(b.day)),
    (use) => use.code,
  );
  const held = Map.groupBy(at.held, (row) => row.code);
  const coming = Map.groupBy(at.coming, (row) => row.code);
  return [...new Set([...uses.keys(), ...coming.keys()])].sort().flatMap((code) => {
    const size = at.sizes.get(code);
    // A retired item is asked for by nobody, but what of it is on its way still has to be received.
    const own = { held: held.get(code) ?? [], coming: coming.get(code) ?? [], uses: uses.get(code) ?? [] };
    const working = new Working(code, size ?? 1, at, size === undefined ? { ...own, uses: [] } : own);
    for (const group of working.groups()) working.meetCity(group);
    return working.settled();
  });
}
