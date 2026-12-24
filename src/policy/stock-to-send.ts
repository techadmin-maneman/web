// What to send or order for the visits booked (docs/decisions/0451-what-to-send-or-order.md): each stock code short at a
// technician's kit or in a city, the first day it runs short, and the transfers and orders that meet it, worked out for
// every need together so that nothing is offered twice. Pure: it is told what is held, on its way, on order and booked.
//
// A visit allotted to a technician is met from their kit; any other, by its city, which counts all that its places hold.
// A city's kits are met before the city itself, so what reaches a kit from outside is not asked for again. What a place
// or a city needs for its own visits is never offered to another. Loose units count where they are used from, but only
// whole SKUs can be sent, so a kit is met by whole ones.

import { firstLack, neededDays, type Brings } from "./stock-days.ts";
import {
  firstShort,
  inTurn,
  type Coming,
  type Need,
  type PlaceAt,
  type Standing,
  type StockMove,
  type Use,
} from "./stock-moves.ts";
import { byName, cityOf, cityTo, deliveredTo, isOf, kitOf, sourcesOf, supplierOf } from "./stock-sources.ts";
import { orderQuantity } from "./supply-plan.ts";

const sum = <T>(rows: readonly T[], of: (row: T) => number): number => rows.reduce((all, row) => all + of(row), 0);
const unitsOf = (uses: readonly Use[]): number => sum(uses, (use) => use.quantity);

type Draft = { -readonly [Key in keyof StockMove]: StockMove[Key] };
type Short = Omit<Need, "day">;
/** What of a parcel nobody is counting on yet: one on its way, or what a suggestion brings over what it was for. */
type Pooled = Coming & { left: number; row: Draft | null; readonly suggested: boolean };
/** What a city is to have of a row, or its kit alone; the row is listed once somebody needs it. */
type Share = Brings<() => Draft> & {
  readonly city: string | null;
  readonly kit: string | null;
  readonly inside: boolean;
  readonly toKit: string | null;
};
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
  /** What each kit and city is to have, in the order it is counted; what is on its way to a place of its own aside. */
  private readonly shares: Share[] = [];
  /** What each city's own visits have of what its hub holds. */
  private readonly ofHub = new Map<string | null, number>();
  readonly code: string;
  readonly size: number;
  private readonly at: Standing;
  private readonly heldAt: ReadonlyMap<string, number>;
  private readonly kitOf: ReadonlyMap<Use, PlaceAt | null>;
  private readonly ofKit: ReadonlyMap<string | undefined, Use[]>;
  private readonly ofCity: ReadonlyMap<string | null, Use[]>;
  /** What each kit's visits, by its ID, and each city's use in all, added up once: it is asked for at every turn. */
  private readonly usedOfKit: ReadonlyMap<string | undefined, number>;
  private readonly usedOfCity: ReadonlyMap<string | null, number>;

  constructor(code: string, size: number, at: Standing, own: Pick<Standing, "held" | "coming" | "uses">) {
    this.code = code;
    this.size = size;
    this.at = at;
    this.heldAt = new Map(own.held.map((row) => [row.place, Math.max(0, row.quantity)]));
    this.kitOf = new Map(own.uses.map((use) => [use, kitOf(at, use)]));
    this.ofKit = Map.groupBy(own.uses, (use) => this.kitOf.get(use)?.id);
    this.ofCity = Map.groupBy(own.uses, (use) => cityOf(at, use));
    this.usedOfKit = new Map([...this.ofKit].map(([kit, uses]) => [kit, unitsOf(uses)]));
    this.usedOfCity = new Map([...this.ofCity].map(([city, uses]) => [city, unitsOf(uses)]));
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

  /** Marks a row as needed by someone from a day; a city once, by its earliest. */
  private neededBy(row: Draft, short: Short, day: string): void {
    const known = row.needs.find((each) => each.of === short.of && each.city === short.city);
    if (known !== undefined && known.day <= day) return;
    row.needs = [...row.needs.filter((each) => each !== known), { ...short, day }].sort((a, b) =>
      a.day.localeCompare(b.day),
    );
    row.day = row.needs[0]?.day ?? null;
  }

  /** Counts what is on its way to `places` for a city, up to `wanted`, or whole SKUs of it; how much it brings. */
  private counted(places: readonly string[], wanted: number, city: string | null, whole: boolean): number {
    let covered = 0;
    for (const each of this.pool) {
      if (covered >= wanted) break;
      const usable = whole ? this.wholeOf(each.left) : each.left;
      if (usable === 0 || !places.includes(each.to)) continue;
      const amount = Math.min(usable, whole ? this.upTo(wanted - covered) : wanted - covered);
      if (!this.cityPlaces(city).some((place) => place.id === each.to)) {
        const coming = !each.suggested && cityTo(this.at, city, [], null)?.id === each.to;
        this.shares.push({ row: () => this.listed(each), amount, coming, city, kit: null, inside: false, toKit: null });
      }
      each.left -= amount;
      covered += amount;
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
  spare(place: PlaceAt, toCity: string | null): number {
    const own = this.spareHere(place);
    if (!isOf(place, place.city) || !place.active || place.city === toCity) return this.wholeOf(own);
    const places = this.cityPlaces(place.city);
    return this.wholeOf(Math.min(own, this.spareOf(places, this.usedOfCity.get(place.city)), this.beyondKits(places)));
  }

  /** What a place can part with once its own visits are met, its city's left aside. */
  private spareHere(place: PlaceAt): number {
    const left = this.held(place.id) - this.gave(place.id);
    if (!place.active || place.kind !== "kit") return left;
    return Math.min(left, this.spareOf([place], this.usedOfKit.get(place.id)));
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
      sum(kits, (kit) => this.upTo(-this.spareOf([kit], this.usedOfKit.get(kit.id)) - (this.promised.get(kit.id) ?? 0)))
    );
  }

  private spareOf(places: readonly PlaceAt[], used = 0): number {
    const ids = places.map((place) => place.id);
    return (
      sum(ids, (id) => this.held(id) - this.gave(id) + (this.got.get(id) ?? 0)) + this.comingTo(ids, "transfer") - used
    );
  }

  private comingTo(ids: readonly string[], kind: Coming["kind"]): number {
    return sum(this.pool, (each) => (!each.suggested && each.kind === kind && ids.includes(each.to) ? each.free : 0));
  }

  private usesOfKit(kit: string): readonly Use[] {
    return this.ofKit.get(kit) ?? [];
  }
  private usesOfCity(city: string | null): readonly Use[] {
    return this.ofCity.get(city) ?? [];
  }

  /** Suggests transfers, for a kit's own visits or a city's, until `wanted` is met or none is left; how much they bring. */
  private transfers(
    input: {
      readonly to: PlaceAt | null;
      readonly city: string | null;
      readonly forKit: boolean;
      /** The only places it may come from; any where left out. */
      readonly only?: readonly string[];
    },
    wanted: number,
  ): number {
    const { to, city, forKit } = input;
    const sources = sourcesOf(this.at, to, city, forKit).filter((place) => input.only?.includes(place.id) ?? true);
    let met = 0;
    while (met < wanted) {
      const rest = this.upTo(wanted - met);
      const has = sources.map((place) => ({ place, spare: this.spare(place, city) })).filter((each) => each.spare > 0);
      const from = has.find((each) => each.spare >= rest) ?? has[0];
      if (from === undefined) break;
      const amount = Math.min(from.spare, rest);
      const row = this.suggest({ kind: "transfer", from: from.place.id, to: to?.id ?? null, amount });
      const inside = from.place.active && isOf(from.place, city);
      const kit = forKit ? (to?.id ?? null) : null;
      // What it brings to a hub or the warehouse over what is wanted is the next city's to count, not this one's too.
      this.shares.push({
        row: () => row,
        amount: this.isShared(row.to) ? Math.min(amount, wanted - met) : amount,
        coming: false,
        city,
        kit,
        inside,
        toKit: to?.kind === "kit" ? to.id : null,
      });
      this.give(from.place.id, amount);
      if (to !== null) this.got.set(to.id, (this.got.get(to.id) ?? 0) + amount);
      met += amount;
      this.leaveOver(row, met - wanted);
    }
    return met;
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

  /** Whether a place is a hub or the warehouse, whose stock more than one city may have. */
  private isShared(id: string | null): boolean {
    return this.at.places.some((place) => place.id === id && (place.kind === "hub" || place.kind === "warehouse"));
  }

  /** What a suggestion brings to a hub or the warehouse over what it was for, for the next city to count on. */
  private leaveOver(row: Draft, over: number): void {
    if (over <= 0 || row.to === null || !this.isShared(row.to)) return;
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
   * A kit's own visits met; what they still lack. Where the city's store has too little, even with what is on its way
   * there, the first place that holds the rest sends it. Then the store sends what it holds, and the kit waits only for
   * what it does not.
   */
  private meetKit(kit: PlaceAt, uses: readonly Use[], store: readonly string[]): number {
    const { city } = kit;
    let lacks = unitsOf(uses);
    lacks -= this.held(kit.id) - this.gave(kit.id) + (this.got.get(kit.id) ?? 0);
    lacks -= this.counted([kit.id], lacks, city, false);
    if (lacks <= 0) return 0;

    // What an order still to be placed leaves over is not waited for while another kit has some to send.
    const onItsWay = sum(this.pool, (each) =>
      store.includes(each.to) && !each.suggested ? this.wholeOf(each.left) : 0,
    );
    const inStore = sum(this.at.places, (place) => (store.includes(place.id) ? this.spare(place, city) : 0));
    const wanted = this.upTo(lacks);
    const to = { to: kit, city, forKit: true };
    if (inStore + onItsWay < wanted) lacks -= this.transfers(to, wanted - onItsWay);
    lacks -= this.transfers({ ...to, only: store }, lacks);
    const promised = this.counted(store, lacks, city, true);
    this.promised.set(kit.id, promised);
    return lacks - promised;
  }

  /** A city's visits met: its kits first, then the city, then an order for what no place has. */
  meetCity(group: CityGroup): void {
    const { city, uses } = group;
    const own = this.cityPlaces(city);
    const places = own.map((place) => place.id);
    const kitIds = own.filter((place) => place.kind === "kit").map((place) => place.id);
    const first = cityTo(this.at, city, uses, null);
    const hub = first?.kind === "hub" ? first : null;
    const store = [...places.filter((id) => !kitIds.includes(id)), ...(hub === null ? [] : [hub.id])];
    const lacks = [...group.kits]
      .map((each) => ({ ...each, first: firstShort(each.uses, this.held(each.kit.id)) ?? "9" }))
      .sort((a, b) => a.first.localeCompare(b.first) || byName(a.kit, b.kit))
      .map((each) => this.meetKit(each.kit, each.uses, store));

    // A whole SKU for each kit still short of any of it; and what the city is short in all, a kit's loose units counted.
    const whole = sum(lacks, (each) => this.upTo(each));
    let all =
      unitsOf(uses) -
      sum(places, (id) => this.held(id) - this.gave(id) + (this.got.get(id) ?? 0)) -
      this.comingTo(kitIds, "transfer") -
      sum(group.kits, ({ kit }) => this.promised.get(kit.id) ?? 0);
    if (hub !== null) {
      const there = Math.max(0, Math.min(this.held(hub.id) - this.gave(hub.id), all - whole));
      this.give(hub.id, there);
      this.ofHub.set(city, there);
      all -= there;
    }
    all -= this.counted(store, all - whole, city, false);
    let wanted = Math.max(whole, all);
    if (wanted <= 0) return;
    const to = cityTo(this.at, city, uses, this.stillShort(city));
    wanted -= this.transfers({ to, city, forKit: false }, wanted);
    // What comes to the hub or the warehouse is not in the city yet, but is not ordered again.
    const zone = city === null ? null : (this.at.zones.get(city) ?? null);
    const onward = [
      ...this.at.places.filter((each) => each.kind === "hub" && each.zone === zone && zone !== null),
      ...this.at.places.filter((each) => each.kind === "warehouse"),
    ];
    for (const place of onward) {
      if (!store.includes(place.id)) wanted -= this.counted([place.id], wanted, city, true);
    }
    if (wanted > 0) this.order(wanted, to, city);
  }

  /** What a city's places hold and are to have, once what they give is taken off, for the day each row is needed. */
  private stockOf(city: string | null) {
    const own = this.cityPlaces(city);
    const left = (place: PlaceAt) => this.held(place.id) - this.gave(place.id);
    const comes = (place: PlaceAt) =>
      this.pool
        .filter((each) => !each.suggested && each.to === place.id && each.free > 0)
        .map((each) => ({ row: () => this.listed(each), amount: each.free, coming: true, inside: false, toKit: null }));
    const rooms = own.filter((place) => place.kind === "stockroom");
    return {
      size: this.size,
      uses: this.usesOfCity(city),
      has: sum(rooms, left) + (this.ofHub.get(city) ?? 0),
      kits: own
        .filter((place) => place.kind === "kit")
        .map((kit) => ({
          id: kit.id,
          has: left(kit),
          uses: this.usesOfKit(kit.id),
          brings: [...comes(kit), ...this.shares.filter((each) => each.kit === kit.id)],
        })),
      brings: [...rooms.flatMap(comes), ...this.shares.filter((each) => each.city === city && each.kit === null)],
    };
  }

  /** The first day a city is still short, with every row so far counted. */
  private stillShort(city: string | null): string | null {
    return firstLack(this.stockOf(city));
  }

  /** Names who needs each row, and from which day, once every city is met. */
  dateRows(cities: readonly CityGroup[]): void {
    for (const { city } of cities) {
      const stock = this.stockOf(city);
      const has = sum(this.cityPlaces(city), (place) => this.held(place.id));
      const uses = unitsOf(stock.uses);
      for (const { row, of, day } of neededDays(stock)) {
        const kit = row().to ?? "";
        const short: Short = of === "city" ? { of, city, has, uses } : { of, city, ...this.standingOf(kit) };
        this.neededBy(row(), short, day);
      }
    }
  }
  private standingOf(kit: string): { readonly has: number; readonly uses: number } {
    return { has: this.held(kit), uses: this.usedOfKit.get(kit) ?? 0 };
  }

  /** An order for what no place has, delivered where one can be: never to a kit. */
  private order(wanted: number, to: PlaceAt | null, city: string | null): void {
    const supplier = supplierOf(this.at.terms, this.code);
    const skus = this.upTo(wanted) / this.size;
    const delivered = deliveredTo(this.at, to);
    const row = this.suggest({
      kind: "order",
      from: null,
      supplierId: supplier?.supplierId ?? null,
      to: delivered?.id ?? null,
      amount: (supplier === undefined ? skus : orderQuantity(skus, supplier.packSize, supplier.minimum)) * this.size,
      leadDays: supplier?.leadDays ?? null,
    });
    // What it is raised by, to a minimum or a whole SKU, puts nothing else off.
    this.shares.push({
      row: () => row,
      amount: wanted,
      coming: false,
      city,
      kit: null,
      inside: false,
      toKit: null,
    });
    // From the warehouse it is sent on in whole SKUs, a part of one with it; a hub's cities are served from the hub.
    this.leaveOver(row, row.amount - (delivered?.kind === "hub" ? wanted : this.upTo(wanted)));
  }

  /** The code's cities, each with the kits its allotted visits are met from, the soonest short first. */
  groups(): CityGroup[] {
    return [...this.ofCity]
      .map(([city, uses]): CityGroup => {
        const kits = [...new Set(uses.flatMap((use) => this.kitOf.get(use) ?? []))];
        return { city, uses, kits: kits.map((kit) => ({ kit, uses: this.usesOfKit(kit.id) })) };
      })
      .map((group) => ({ group, day: this.startsShort(group) ?? "9" }))
      .sort((a, b) => a.day.localeCompare(b.day) || (a.group.city ?? "").localeCompare(b.group.city ?? ""))
      .map(({ group }) => group);
  }

  /** What a place holds once its moves have left it. */
  left(place: PlaceAt): number {
    return this.held(place.id) - this.gave(place.id);
  }

  /** The moves in the order they are needed, each with what its place holds when its turn comes. */
  settled(): StockMove[] {
    return inTurn(this.code, this.moves, this.heldAt);
  }
}

/** One stock code worked out: its moves, each in the order needed, and what a place has left, and can spare, after them. */
export interface Worked {
  readonly code: string;
  readonly moves: readonly StockMove[];
  readonly left: (place: PlaceAt) => number;
  /** In whole SKUs, to send to a city; what the place and its own city need is not spare. */
  readonly spare: (place: PlaceAt, toCity: string | null) => number;
}

/** Every stock code in use, or on its way, worked out for the visits booked. */
export function workedOut(at: Standing): Worked[] {
  const uses = Map.groupBy(
    [...at.uses].sort((a, b) => a.day.localeCompare(b.day)),
    (use) => use.code,
  );
  const held = Map.groupBy(at.held, (row) => row.code);
  const coming = Map.groupBy(at.coming, (row) => row.code);
  return [...new Set([...at.sizes.keys(), ...coming.keys()])].sort().map((code) => {
    const size = at.sizes.get(code);
    // A retired item is asked for by nobody, but what of it is on its way still has to be received.
    const own = { held: held.get(code) ?? [], coming: coming.get(code) ?? [], uses: uses.get(code) ?? [] };
    const working = new Working(code, size ?? 1, at, size === undefined ? { ...own, uses: [] } : own);
    const cities = working.groups();
    for (const city of cities) working.meetCity(city);
    working.dateRows(cities);
    return {
      code,
      moves: working.settled(),
      left: (place) => working.left(place),
      spare: (place, toCity) => working.spare(place, toCity),
    };
  });
}

/** Every transfer and order the visits booked ask for, and what is on its way: by item, each in the order needed. */
export const stockToSend = (at: Standing): StockMove[] => workedOut(at).flatMap(({ moves }) => moves);
