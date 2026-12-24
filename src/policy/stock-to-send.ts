// What to send or order for the visits booked (docs/decisions/0450-what-to-send-or-order.md): each stock code short at a
// technician's kit or in a city, the first day it runs short, and the transfers and orders that meet it, worked out for
// every need together so that nothing is offered twice. Pure: it is told what is held, on its way, on order and booked.
//
// A visit allotted to a technician is met from their kit; any other, by its city, which counts all that its places hold.
// A city's kits are met before the city itself, so what reaches a kit from outside is not asked for again. What a place
// or a city needs for its own visits is never offered to another. Loose units count where they are used from, but only
// whole SKUs can be sent, so a kit is met by whole ones.

import type { Coming, Need, PlaceAt, Standing, StockMove, Use } from "./stock-moves.ts";
import { orderQuantity } from "./supply-plan.ts";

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
type Short = Omit<Need, "day">;
/** What of a parcel nobody is counting on yet: one on its way, or what a suggestion brings over what it was for. */
type Pooled = Coming & { left: number; row: Draft | null; readonly suggested: boolean };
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
  /** What each kit is to have of the parcels on their way to its city's stockroom. */
  private readonly promised = new Map<string, number>();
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
    this.pool = own.coming.map((each) => ({ ...each, left: each.free, row: null, suggested: false }));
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
      needs: [],
      leadDays: null,
      comingId: each.id,
    };
    each.row = row;
    this.moves.push(row);
    return row;
  }

  /** Marks a row as needed by someone from a day; a city once, by its first. */
  private neededBy(row: Draft, short: Short, day: string): void {
    if (row.needs.some((each) => each.of === short.of && each.city === short.city)) return;
    row.needs = [...row.needs, { ...short, day }].sort((a, b) => a.day.localeCompare(b.day));
    row.day = row.needs[0]?.day ?? null;
  }

  /** Counts what is on its way to `places` towards a need, up to `wanted`, or whole SKUs of it; how much it brings. */
  private counted(
    places: readonly string[],
    wanted: number,
    input: { readonly whole: boolean; readonly short: Short; readonly dayAfter: (covered: number) => string },
  ): number {
    let covered = 0;
    for (const each of this.pool) {
      if (covered >= wanted) break;
      const usable = input.whole ? this.wholeOf(each.left) : each.left;
      if (usable === 0 || !places.includes(each.to)) continue;
      this.neededBy(this.listed(each), input.short, input.dayAfter(covered));
      const taken = Math.min(usable, input.whole ? this.upTo(wanted - covered) : wanted - covered);
      each.left -= taken;
      covered += taken;
    }
    return covered;
  }

  private wholeOf(units: number): number {
    return Math.max(0, Math.floor(units / this.size)) * this.size;
  }
  private upTo(units: number): number {
    return Math.max(0, Math.ceil(units / this.size)) * this.size;
  }

  /** What the places in a city hold that are in use. */
  private cityPlaces(city: string | null): PlaceAt[] {
    return this.at.places.filter(
      (place) => place.active && (place.kind === "kit" || place.kind === "stockroom") && place.city === city,
    );
  }

  /** What a place can part with, in whole SKUs, once its own visits, and its city's where it leaves the city, are met. */
  private spare(place: PlaceAt, toCity: string | null): number {
    const own = this.spareHere(place);
    if (!this.isOf(place, place.city) || !place.active || place.city === toCity) return this.wholeOf(own);
    const places = this.cityPlaces(place.city);
    return this.wholeOf(Math.min(own, this.spareOf(places, this.usesOfCity(place.city)), this.beyondKits(places)));
  }

  /** What a place can part with once its own visits are met, its city's left aside. */
  private spareHere(place: PlaceAt): number {
    const left = this.held(place.id) - this.gave(place.id);
    if (!place.active || place.kind !== "kit") return left;
    return Math.min(left, this.spareOf([place], this.usesOfKit(place.id)));
  }

  /**
   * The whole SKUs a city has to send, or on their way to its stockroom, beyond those its kits are short: neither a
   * parcel on its way to one kit nor the loose units in it can be sent to another.
   */
  private beyondKits(places: readonly PlaceAt[]): number {
    const toRooms = this.pool.filter(
      (each) =>
        !each.suggested &&
        each.kind === "transfer" &&
        places.some((place) => place.id === each.to && place.kind === "stockroom"),
    );
    const kits = places.filter((place) => place.kind === "kit");
    return (
      sum(places, (place) => this.wholeOf(this.spareHere(place))) +
      sum(toRooms, (each) => this.wholeOf(each.left)) -
      sum(kits, (kit) => this.upTo(-this.spareOf([kit], this.usesOfKit(kit.id)) - (this.promised.get(kit.id) ?? 0)))
    );
  }

  private spareOf(places: readonly PlaceAt[], uses: readonly Use[]): number {
    const ids = places.map((place) => place.id);
    return (
      sum(ids, (id) => this.held(id) - this.gave(id) + (this.got.get(id) ?? 0)) +
      this.comingTo(ids, "transfer") -
      sum(uses, (use) => use.quantity)
    );
  }

  private comingTo(ids: readonly string[], kind: Coming["kind"]): number {
    return sum(this.pool, (each) => (!each.suggested && each.kind === kind && ids.includes(each.to) ? each.free : 0));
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
    input: {
      readonly to: PlaceAt | null;
      readonly city: string | null;
      readonly withinCity: boolean;
      /** The only places it may come from; any where left out. */
      readonly only?: readonly string[];
      readonly short: Short;
    },
    wanted: number,
    dayAfter: (covered: number) => string,
  ): { readonly met: number; readonly outside: number } {
    const { to, city, short } = input;
    const sources = this.sources(to, city, input.withinCity).filter((place) => input.only?.includes(place.id) ?? true);
    let met = 0;
    let outside = 0;
    while (met < wanted) {
      const rest = this.upTo(wanted - met);
      const has = sources.map((place) => ({ place, spare: this.spare(place, city) })).filter((each) => each.spare > 0);
      const from = has.find((each) => each.spare >= rest) ?? has[0];
      if (from === undefined) break;
      const amount = Math.min(from.spare, rest);
      const row = this.suggest({ kind: "transfer", from: from.place.id, to: to?.id ?? null, amount });
      this.neededBy(row, short, dayAfter(met));
      this.give(from.place.id, amount);
      if (to !== null) this.got.set(to.id, (this.got.get(to.id) ?? 0) + amount);
      met += amount;
      if (!from.place.active || !this.isOf(from.place, city)) outside += amount;
      this.leaveOver(row, met - wanted);
    }
    return { met, outside };
  }

  private suggest(row: Pick<Draft, "kind" | "from" | "to" | "amount"> & Partial<Draft>): Draft {
    const draft: Draft = {
      id: "",
      code: this.code,
      supplierId: null,
      there: null,
      day: null,
      needs: [],
      leadDays: null,
      comingId: null,
      ...row,
    };
    this.moves.push(draft);
    return draft;
  }

  /** What a suggestion brings to a hub or the warehouse over what it was for, for the next city to count on. */
  private leaveOver(row: Draft, over: number): void {
    const shared = this.at.places.some(
      (place) => place.id === row.to && (place.kind === "hub" || place.kind === "warehouse"),
    );
    if (over <= 0 || row.to === null || !shared) return;
    const { kind, code, to } = row;
    this.pool.push({ kind, id: "", code, to, quantity: over, free: over, left: over, from: "", row, suggested: true });
  }

  /** The first day a city, or a kit in it, runs short with what is held and on its way; null where none does. */
  startsShort(group: CityGroup): string | null {
    const ids = this.cityPlaces(group.city).map((place) => place.id);
    const coverOf = (places: readonly string[]) =>
      sum(places, (id) => this.held(id)) + this.comingTo(places, "transfer") + this.comingTo(places, "order");
    const days = [
      firstShort(group.uses, coverOf(ids)),
      ...group.kits.map(({ kit, uses }) => firstShort(uses, coverOf([kit.id]))),
    ];
    return days.filter((day) => day !== null).sort()[0] ?? null;
  }

  /**
   * A kit's own visits met. Where the city's store has too little, even with what is on its way there, the first place
   * that holds the rest sends it. Then the store sends what it holds, and the kit waits only for what it does not.
   * What covers them, and what of that came from outside its city.
   */
  private meetKit(kit: PlaceAt, uses: readonly Use[], store: readonly string[], ofCity: Short) {
    const total = sum(uses, (use) => use.quantity);
    const short: Short = { of: "place", city: kit.city, has: this.held(kit.id), uses: total };
    const start = this.held(kit.id) - this.gave(kit.id) + (this.got.get(kit.id) ?? 0);
    const dayFrom = (cover: number) => (more: number) => firstShort(uses, cover + more) ?? "";
    let cover = start;
    cover += this.counted([kit.id], total - cover, { whole: false, short, dayAfter: dayFrom(cover) });
    if (cover >= total) return { uses, cover, added: 0 };

    const wanted = this.upTo(total - cover);
    const onItsWay = sum(this.pool, (each) => (store.includes(each.to) ? this.wholeOf(each.left) : 0));
    const inStore = sum(this.at.places, (place) => (store.includes(place.id) ? this.spare(place, kit.city) : 0));
    const to = { to: kit, city: kit.city, withinCity: true, short };
    const enough = inStore + onItsWay >= wanted;
    const rest = this.transfers(to, enough ? 0 : wanted - onItsWay, dayFrom(cover));
    cover += rest.met;
    const near = this.transfers({ ...to, only: store }, total - cover, dayFrom(cover));
    cover += near.met;
    const promised = this.counted(store, total - cover, { whole: true, short: ofCity, dayAfter: dayFrom(cover) });
    this.promised.set(kit.id, promised);
    return { uses, cover: cover + promised, added: rest.outside + near.outside + promised };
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
    const own = this.cityPlaces(city);
    const places = own.map((place) => place.id);
    const kitIds = own.filter((place) => place.kind === "kit").map((place) => place.id);
    const short: Short = {
      of: "city",
      city,
      has: sum(places, (id) => this.held(id)),
      uses: sum(uses, (use) => use.quantity),
    };
    const before = short.has - sum(places, (id) => this.gave(id)) + this.comingTo(kitIds, "transfer");
    const first = this.cityTo(city, uses, null);
    const hub = first?.kind === "hub" ? first : null;
    const store = [...places.filter((id) => !kitIds.includes(id)), ...(hub === null ? [] : [hub.id])];
    const kits = [...group.kits]
      .map((each) => ({ ...each, first: firstShort(each.uses, this.held(each.kit.id)) ?? "9" }))
      .sort((a, b) => a.first.localeCompare(b.first) || byName(a.kit, b.kit))
      .map((each) => this.meetKit(each.kit, each.uses, store, short));

    // What the city's places have once its kits are met as far as they can be, a kit's loose units included.
    let cover = before + sum(kits, (kit) => kit.added);
    const upToDay = (rows: readonly Use[], day: string) => sum(rows, (use) => (use.day <= day ? use.quantity : 0));
    /** What is still to come by a day: a whole SKU for each kit short of any of it, and what the city is short in all. */
    const wantedBy = (day: string) => ({
      kits: sum(kits, (kit) => this.upTo(upToDay(kit.uses, day) - kit.cover)),
      all: upToDay(uses, day) - cover,
    });
    const days = [...new Set(uses.map((use) => use.day))];
    const last = days.at(-1) ?? "";
    let filled = 0;
    const wanted = () => {
      const { kits: whole, all } = wantedBy(last);
      return Math.max(whole, all, 0) - filled;
    };
    const dayAfter = (more: number) =>
      days.find((day) => {
        const { kits: whole, all } = wantedBy(day);
        return Math.max(whole, all) > filled + more;
      }) ?? last;
    const looseWanted = () => {
      const { kits: whole, all } = wantedBy(last);
      return Math.max(0, all - whole);
    };

    if (hub !== null) {
      const there = Math.min(Math.max(0, this.held(hub.id) - this.gave(hub.id)), looseWanted());
      this.give(hub.id, there);
      cover += there;
    }
    cover += this.counted(store, looseWanted(), { whole: false, short, dayAfter });
    if (wanted() <= 0) return;
    const to = this.cityTo(city, uses, dayAfter(0));
    filled += this.transfers({ to, city, withinCity: false, short }, wanted(), dayAfter).met;
    // What comes to the hub or the warehouse is not in the city yet, but is not ordered again.
    const zone = city === null ? null : (this.at.zones.get(city) ?? null);
    const onward = [
      ...this.at.places.filter((each) => each.kind === "hub" && each.zone === zone && zone !== null),
      ...this.at.places.filter((each) => each.kind === "warehouse"),
    ];
    for (const place of onward) {
      if (!store.includes(place.id)) filled += this.counted([place.id], wanted(), { whole: true, short, dayAfter });
    }
    if (wanted() > 0) this.order(wanted(), to, dayAfter(0), short);
  }

  /**
   * An order from the supplier who lists it cheapest, one who gives both a price and a lead time first, as the Supply
   * plan chooses among those alone; delivered where one can be: never to a kit.
   */
  private order(wanted: number, to: PlaceAt | null, day: string, short: Short): void {
    const [supplier] = this.at.terms
      .filter((each) => each.code === this.code)
      .sort(
        (a, b) =>
          Number(a.price === null || a.leadDays === null) - Number(b.price === null || b.leadDays === null) ||
          (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER) ||
          (a.leadDays ?? Number.MAX_SAFE_INTEGER) - (b.leadDays ?? Number.MAX_SAFE_INTEGER) ||
          a.supplierId.localeCompare(b.supplierId),
      );
    const skus = this.upTo(wanted) / this.size;
    const warehouse = this.at.places.find((place) => place.kind === "warehouse") ?? null;
    const delivered = to === null || to.kind === "kit" ? warehouse : to;
    const row = this.suggest({
      kind: "order",
      from: null,
      supplierId: supplier?.supplierId ?? null,
      to: delivered?.id ?? null,
      amount: (supplier === undefined ? skus : orderQuantity(skus, supplier.packSize, supplier.minimum)) * this.size,
      leadDays: supplier?.leadDays ?? null,
    });
    this.neededBy(row, short, day);
    // From the warehouse it is sent on in whole SKUs, a part of one with it; a hub's cities are served from the hub.
    this.leaveOver(row, row.amount - (delivered?.kind === "hub" ? wanted : this.upTo(wanted)));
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
