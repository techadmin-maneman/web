// Random stock, visits, transfers and orders, from fixed seeds: whatever they are, the list of what to send or order
// offers nothing twice, leaves no place below zero or short for its own visits, meets every need it says it meets, asks
// for nothing that could be left out, and gives each row the day its place or city would run short without it.

import { describe, expect, it } from "vitest";
import type { Coming, PlaceAt, Standing, StockMove, Use } from "../../../src/policy/stock-moves.ts";
import { stockToSend } from "../../../src/policy/stock-to-send.ts";

const RUNS = 1500;
const CODE = "glue";
const CITIES = ["Agra", "Bhopal", "Cochin"] as const;
const ZONES = new Map([
  ["Agra", "North"],
  ["Bhopal", "North"],
  ["Cochin", "South"],
]);

/** Numbers that look random and are the same on every run. */
function dice(seed: number) {
  let state = seed + 1;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  return {
    upTo: (most: number) => Math.floor(next() * (most + 1)),
    chance: (of: number) => next() < of,
    one: <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T,
  };
}

const placeOf = (id: string, kind: PlaceAt["kind"], city: string | null, zone: string | null): PlaceAt => ({
  id,
  kind,
  name: id,
  city,
  zone,
  active: true,
});

function world(seed: number): Standing & { readonly size: number } {
  const roll = dice(seed);
  const size = roll.one([1, 10, 100]);
  const amount = (most: number) => roll.upTo(most * (size === 1 ? 3 : size));
  const places: PlaceAt[] = [placeOf("central", "warehouse", null, null)];
  if (roll.chance(0.5)) places.push(placeOf("hub-north", "hub", null, "North"));
  for (const city of CITIES) {
    const zone = ZONES.get(city) ?? null;
    if (roll.chance(0.7)) places.push(placeOf(`room-${city}`, "stockroom", city, zone));
    for (let nth = 0; nth < roll.upTo(3); nth += 1)
      places.push(placeOf(`kit-${city}-${String(nth)}`, "kit", city, zone));
  }
  if (roll.chance(0.2)) places.push({ ...placeOf("kit-left", "kit", "Agra", "North"), active: false });
  const kits = places.filter((place) => place.kind === "kit" && place.active);
  const uses = Array.from({ length: roll.upTo(12) }, (): Use => {
    const kit = kits.length > 0 && roll.chance(0.6) ? roll.one(kits) : null;
    return {
      code: CODE,
      day: `2031-03-${String(1 + roll.upTo(27)).padStart(2, "0")}`,
      quantity: 1 + amount(1),
      city: kit?.city ?? roll.one(CITIES),
      technicianId: kit?.id ?? null,
      allotted: kit !== null && roll.chance(0.8),
    };
  });
  const stores = places.filter((place) => place.kind !== "kit");
  return {
    size,
    places,
    zones: ZONES,
    sizes: new Map([[CODE, size]]),
    held: places.map((place) => ({ code: CODE, place: place.id, quantity: roll.chance(0.4) ? 0 : amount(4) })),
    coming: Array.from({ length: roll.upTo(3) }, (_, nth) => {
      const kind = roll.one(["transfer", "order"] as const);
      const to = roll.one(kind === "order" ? stores : places.filter((place) => place.active)).id;
      const free = (1 + roll.upTo(2)) * size;
      const quantity = free + (kind === "transfer" && roll.chance(0.2) ? size : 0);
      return { kind, id: `on-its-way-${String(nth)}`, code: CODE, to, quantity, free, from: "x" };
    }),
    uses,
    terms: roll.chance(0.8)
      ? [
          {
            code: CODE,
            supplierId: "s1",
            price: 100,
            packSize: roll.one([1, 2]),
            minimum: roll.one([1, 5]),
            leadDays: 7,
          },
        ]
      : [],
  };
}

/** A suggestion is for one city first; what it brings over may be another's. */
const cityOf = (move: StockMove) => move.needs[0]?.city;
const total = <T>(rows: readonly T[], of: (row: T) => number) => rows.reduce((all, row) => all + of(row), 0);
const firstShort = (uses: readonly Use[], cover: number): string | null => {
  let used = 0;
  for (const use of [...uses].sort((a, b) => a.day.localeCompare(b.day)))
    if ((used += use.quantity) > cover) return use.day;
  return null;
};

/** The world after every suggestion is done and everything on its way has come, added up apart from the code. */
function after(at: Standing, moves: readonly StockMove[]) {
  const suggested = moves.filter((move) => move.comingId === null);
  const sent = suggested.filter((move) => move.kind === "transfer");
  const heldAt = (id: string) => at.held.find((row) => row.place === id)?.quantity ?? 0;
  const out = (id: string) => total(sent, (move) => (move.from === id ? move.amount : 0));
  const into = (id: string) => total(sent, (move) => (move.to === id ? move.amount : 0));
  const comes = (id: string, kind: "transfer" | "order") =>
    total(at.coming, (each) => (each.to === id && each.kind === kind ? each.free : 0));
  const toCome = (id: string) => comes(id, "transfer") + comes(id, "order");
  const inCity = (city: string) =>
    at.places.filter(
      (place) => place.active && place.city === city && (place.kind === "kit" || place.kind === "stockroom"),
    );
  const ofKit = (id: string) => at.uses.filter((use) => use.allotted && use.technicianId === id);
  const ofCity = (city: string) => at.uses.filter((use) => use.city === city);
  const uses = (rows: readonly Use[]) => total(rows, (use) => use.quantity);
  const kitEnd = (id: string) => heldAt(id) - out(id) + into(id) + comes(id, "transfer") - uses(ofKit(id));
  const cityEnd = (city: string) =>
    total(inCity(city), ({ id }) => heldAt(id) - out(id) + into(id) + comes(id, "transfer")) - uses(ofCity(city));
  return { suggested, sent, heldAt, out, into, comes, toCome, inCity, ofKit, ofCity, uses, kitEnd, cityEnd };
}

const whole = (units: number, size: number) => Math.max(0, Math.floor(units / size));
const bottles = (units: number, size: number) => Math.max(0, Math.ceil(units / size));

/**
 * Whether a city with a stockroom has all its visits up to a day use, by what it holds after giving, what is on its way
 * and the suggestions named: each kit with whole bottles from the stockroom for what it lacks, and enough in all. With
 * some of it left out, what the stockroom holds is not counted for a kit: too little there is sent from elsewhere whole.
 */
function hasEnough(
  at: Standing & { size: number },
  end: ReturnType<typeof after>,
  city: string,
  day: string,
  less = 0,
) {
  return (rows: readonly StockMove[]): boolean => {
    const upTo = (uses: readonly Use[]) => end.uses(uses.filter((use) => use.day <= day));
    const inCity = end.inCity(city);
    const into = (id: string) => total(rows, (move) => (move.to === id ? move.amount : 0));
    const has = (id: string) => end.heldAt(id) - total(rows, (move) => (move.from === id ? move.amount : 0)) + into(id);
    const direct = (id: string) => has(id) + end.comes(id, "transfer");
    const rooms = inCity.filter((place) => place.kind === "stockroom");
    const inRooms = total(rooms, ({ id }) =>
      whole((less === 0 ? direct(id) : into(id) + end.comes(id, "transfer")) + end.comes(id, "order"), at.size),
    );
    const kits = inCity.filter((place) => place.kind === "kit");
    const lacks = total(kits, ({ id }) => bottles(upTo(end.ofKit(id)) - direct(id), at.size));
    const all = total(inCity, ({ id }) => direct(id)) + total(rooms, ({ id }) => end.comes(id, "order")) - less;
    return lacks * at.size <= inRooms * at.size - less && all >= upTo(end.ofCity(city));
  };
}
const LAST = "2031-03-31";

/** The world once some suggestions are done: a kit has its transfer at once, any other place has it on its way. */
function done(at: ReturnType<typeof world>, moves: readonly StockMove[]): ReturnType<typeof world> {
  const kits = new Set(at.places.filter((place) => place.kind === "kit").map((place) => place.id));
  const change = (id: string) =>
    total(moves, (move) => (move.from === id ? -move.amount : 0) + (move.to === id && kits.has(id) ? move.amount : 0));
  const sent = moves.filter((move) => move.to !== null && !kits.has(move.to));
  return {
    ...at,
    held: at.held.map((row) => ({ ...row, quantity: row.quantity + change(row.place) })),
    coming: [
      ...at.coming,
      ...sent.map((move): Coming => ({
        kind: move.kind,
        id: `done/${move.id}`,
        code: CODE,
        to: move.to ?? "",
        quantity: move.amount,
        free: move.amount,
        from: "x",
      })),
    ],
  };
}
const askedOf = (at: ReturnType<typeof world>) => stockToSend(at).filter((move) => move.comingId === null);

/** The whole bottles a city's places hold at the end, or have on their way to its stockroom, over what its kits lack. */
function beyondKits(at: { size: number }, end: ReturnType<typeof after>, city: string): number {
  return total(end.inCity(city), ({ id, kind }) => {
    const left = end.heldAt(id) - end.out(id);
    if (kind === "stockroom") return whole(left + end.into(id), at.size) + whole(end.comes(id, "transfer"), at.size);
    return whole(Math.min(left, end.kitEnd(id)), at.size) - bottles(-end.kitEnd(id), at.size);
  });
}

/** What a place could still send to a city, in whole SKUs, once everything suggested is sent. */
function stillSpare(
  at: Standing & { size: number },
  end: ReturnType<typeof after>,
  place: PlaceAt,
  to: string,
): number {
  let spare = end.heldAt(place.id) - end.out(place.id);
  if (place.active && place.kind === "kit") spare = Math.min(spare, end.kitEnd(place.id));
  if (place.active && place.city !== null && place.city !== to)
    spare = Math.min(spare, end.cityEnd(place.city), beyondKits(at, end, place.city) * at.size);
  return Math.floor(spare / at.size);
}

const seeds = Array.from({ length: RUNS }, (_, seed) => seed);
const ran = seeds.map((seed) => {
  const at = world(seed);
  const moves = stockToSend(at);
  return { seed, at, moves, end: after(at, moves) };
});

describe("what to send or order, on random stock", () => {
  it("is tried on every kind of answer", () => {
    const all = ran.flatMap(({ moves }) => moves);
    expect(all.filter((move) => move.kind === "transfer" && move.comingId === null).length).toBeGreaterThan(500);
    expect(all.filter((move) => move.kind === "order" && move.supplierId !== null).length).toBeGreaterThan(200);
    expect(all.filter((move) => move.kind === "order" && move.supplierId === null).length).toBeGreaterThan(50);
    expect(all.filter((move) => move.comingId !== null && move.day !== null).length).toBeGreaterThan(100);
  });

  it("offers nothing twice, and leaves no place below zero", () => {
    for (const { seed, at, moves, end } of ran) {
      for (const place of at.places)
        expect(end.heldAt(place.id) - end.out(place.id), String(seed)).toBeGreaterThanOrEqual(0);
      for (const move of end.sent) expect((move.there ?? -1) - move.amount, String(seed)).toBeGreaterThanOrEqual(0);
      expect(new Set(moves.map((move) => move.id)).size, String(seed)).toBe(moves.length);
    }
  });

  it("sends whole bottles, never to the place they are in", () => {
    for (const { seed, at, end } of ran) {
      for (const move of end.suggested) {
        expect(move.amount % at.size, String(seed)).toBe(0);
        expect(move.amount, String(seed)).toBeGreaterThan(0);
        expect(move.from, String(seed)).not.toBe(move.to);
      }
    }
  });

  it("leaves nobody it takes from short", () => {
    for (const { seed, at, end } of ran) {
      for (const place of at.places) {
        if (end.out(place.id) === 0 || !place.active) continue;
        if (place.kind === "kit") expect(end.kitEnd(place.id), String(seed)).toBeGreaterThanOrEqual(0);
        const leaves = end.sent.some(
          (move) => move.from === place.id && !end.inCity(place.city ?? "").some(({ id }) => id === move.to),
        );
        if (place.city !== null && leaves) expect(end.cityEnd(place.city), String(seed)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("meets every need, by an order where no place has any left to send", () => {
    for (const { seed, at, end } of ran) {
      for (const city of CITIES) {
        const kits = end.inCity(city).filter((place) => place.kind === "kit" && end.kitEnd(place.id) < 0);
        const kitsShort = total(kits, (kit) => -end.kitEnd(kit.id));
        if (end.cityEnd(city) >= 0 && kitsShort === 0) continue;
        const zone = ZONES.get(city);
        const stores = at.places.filter(
          (place) => place.kind !== "kit" && (place.city ?? city) === city && (place.zone ?? zone) === zone,
        );
        const ordered = total(end.suggested, (move) =>
          move.kind === "order" && move.needs.some((need) => need.city === city) ? move.amount : 0,
        );
        const inStores = total(stores, ({ id, kind }) =>
          kind === "stockroom"
            ? end.comes(id, "order")
            : end.comes(id, "order") + end.comes(id, "transfer") + end.heldAt(id) - end.out(id) + end.into(id),
        );
        const toChoose = total(end.sent, (move) => (move.to === null && cityOf(move) === city ? move.amount : 0));
        const reach = ordered + inStores + toChoose;
        expect(reach, `${String(seed)} ${city}`).toBeGreaterThanOrEqual(-end.cityEnd(city));
        // What is on its way to the city's stockroom is a kit's to have once it is there.
        const rooms = total(stores, ({ id, kind }) => (kind === "stockroom" ? end.comes(id, "transfer") : 0));
        expect(reach + rooms, `${String(seed)} ${city}`).toBeGreaterThanOrEqual(kitsShort);
        if (ordered === 0) continue;
        // A hub keeps what the cities of its zone with no stockroom need, so what it holds is not all to spare.
        const roomless = (hub: PlaceAt) =>
          CITIES.some(
            (each) => ZONES.get(each) === hub.zone && !end.inCity(each).some(({ kind }) => kind === "stockroom"),
          );
        const others = at.places.filter(
          (from) => (!from.active || from.city !== city) && !(from.kind === "hub" && roomless(from)),
        );
        for (const from of others)
          expect(stillSpare(at, end, from, city), `${String(seed)} ${from.id}`).toBeLessThan(1);
        // Another kit is asked last, once what is to come to the stockroom is not enough for the kits short.
        const lacks = total(kits, (kit) => bottles(-end.kitEnd(kit.id), at.size)) * at.size;
        const toRooms = total(end.inCity(city), ({ id, kind }) => (kind === "stockroom" ? end.toCome(id) : 0));
        for (const kit of kits) {
          const near = at.places.filter(
            (from) => from.id !== kit.id && from.city === city && (from.kind !== "kit" || lacks > toRooms),
          );
          for (const from of near)
            expect(stillSpare(at, end, from, city), `${String(seed)} ${from.id}`).toBeLessThan(1);
        }
      }
    }
  });

  it("asks for no more than is short, once what is on its way is counted", () => {
    for (const { seed, at, end } of ran) {
      for (const kit of at.places.filter((place) => place.kind === "kit" && place.active)) {
        if (end.into(kit.id) === 0 || end.sent.some((move) => move.to === kit.id && move.needs[0]?.of === "city"))
          continue;
        const short = end.uses(end.ofKit(kit.id)) - end.heldAt(kit.id) - end.comes(kit.id, "transfer");
        expect(end.into(kit.id) - short, String(seed)).toBeLessThan(at.size);
        // A parcel on its way to the city's stockroom or hub may have met the first of it.
        if (at.places.some((place) => place.kind !== "kit" && end.toCome(place.id) > 0)) continue;
        const days = end.sent.filter((move) => move.to === kit.id).map((move) => move.day);
        expect(days.sort()[0], String(seed)).toBe(
          firstShort(end.ofKit(kit.id), end.heldAt(kit.id) + end.comes(kit.id, "transfer")),
        );
      }
    }
  });

  it("lets nothing leave a city whose own kit is left short", () => {
    for (const { seed, at, end } of ran) {
      for (const city of CITIES) {
        const own = new Set(end.inCity(city).map((place) => place.id));
        const leaves = end.sent.some(
          (move) => own.has(move.from ?? "") && !own.has(move.to ?? "") && cityOf(move) !== city,
        );
        if (!leaves) continue;
        const ordered = total(end.inCity(city), ({ id }) => whole(end.comes(id, "order"), at.size));
        expect(beyondKits(at, end, city) + ordered, `${String(seed)} ${city}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("sends nothing into a city that could do without a bottle of it", () => {
    let tried = 0;
    for (const { seed, at, end } of ran) {
      for (const city of CITIES) {
        const own = new Set(end.inCity(city).map((place) => place.id));
        if (!end.inCity(city).some((place) => place.kind === "stockroom")) continue;
        if (!end.sent.some((move) => own.has(move.to ?? "") && !own.has(move.from ?? ""))) continue;
        // A kit sent the rest from elsewhere has the last of it from the stockroom at once, not from what is to come.
        const both = end.inCity(city).some(({ id, kind }) => {
          const from = end.sent.filter((move) => kind === "kit" && move.to === id).map((move) => move.from ?? "");
          return from.some((each) => own.has(each)) && from.some((each) => !own.has(each));
        });
        const roomGets = total(end.inCity(city), ({ id, kind }) => (kind === "stockroom" ? end.toCome(id) : 0));
        if (both && roomGets > 0) continue;
        tried += 1;
        expect(hasEnough(at, end, city, LAST, at.size)(end.sent), `${String(seed)} ${city}`).toBe(false);
      }
    }
    expect(tried).toBeGreaterThan(200);
  });

  it("asks for nothing more once it is done, and for something while any one row is not", () => {
    let tried = 0;
    for (const { seed, at, end } of ran) {
      // A row for nobody named cannot be done until somebody is.
      if (end.suggested.some((move) => move.to === null)) continue;
      // Two cities served from one hub may change turns, and it then passes on what it holds already.
      const onward = (move: StockMove) => {
        const hub = at.places.find((place) => place.id === move.from && place.kind === "hub");
        const served = CITIES.filter(
          (city) => ZONES.get(city) === hub?.zone && !end.inCity(city).some(({ kind }) => kind === "stockroom"),
        );
        return served.length > 1 && at.places.some((place) => place.id === move.to && place.kind === "kit");
      };
      const more = askedOf(done(at, end.suggested)).filter((move) => !onward(move));
      expect(more, String(seed)).toEqual([]);
      const orders = end.suggested.filter((move) => move.kind === "order");
      // A supplier's minimum can bring a stockroom more than its city needs, which may do for another row.
      const exact = at.terms.every((each) => each.minimum === 1 && each.packSize === 1);
      const shared = new Set(at.places.filter((each) => ["hub", "warehouse"].includes(each.kind)).map(({ id }) => id));
      const alone = orders.every((move) => shared.has(move.to ?? "")) ? orders : [];
      // Inside a city, what is ordered for its stockroom can stand in for a kit's transfer until it comes.
      const cityOfPlace = new Map(at.places.map((place) => [place.id, place.city]));
      const standsIn = ({ from, to }: StockMove) => {
        const city = cityOfPlace.get(to ?? "") ?? null;
        const within = city !== null && cityOfPlace.get(from ?? "") === city;
        return within && orders.some((order) => cityOfPlace.get(order.to ?? "") === city);
      };
      for (const left of exact || orders.length === 0 ? end.suggested.filter((move) => !standsIn(move)) : alone) {
        tried += 1;
        const others = end.suggested.filter((move) => move !== left);
        expect(askedOf(done(at, others)).length, `${String(seed)} ${left.id}`).toBeGreaterThan(0);
      }
    }
    expect(tried).toBeGreaterThan(500);
  });

  it("gives each of a city's rows the first day it runs short without it", () => {
    let tried = 0;
    for (const { seed, at, moves, end } of ran) {
      // What is on its way to a hub or the warehouse counts too, and which city has it is the list's to say.
      if (at.places.some((place) => place.city === null && end.toCome(place.id) > 0)) continue;
      for (const city of CITIES) {
        if (!end.inCity(city).some((place) => place.kind === "stockroom")) continue;
        // So does what another city's order brings there over what that city needs.
        const shares = end.suggested.some(
          (move) =>
            at.places.some((place) => place.id === move.to && place.city === null) &&
            move.needs.some((need) => need.city === city),
        );
        if (shares) continue;
        const rooms = end.inCity(city).map((place) => place.id);
        const toKits = end.sent.filter((move) => move.needs[0]?.of === "place" || rooms.includes(move.from ?? ""));
        const others = end.sent.filter((move) => !toKits.includes(move) && rooms.includes(move.from ?? ""));
        const ofCity = moves.filter(
          (move) => move.comingId === null && rooms.includes(move.to ?? "") && !toKits.includes(move),
        );
        const days = [...new Set(end.ofCity(city).map((use) => use.day))].sort();
        // What a kit is brought, or is on its way to it, for a later visit of its own is not the city's before then.
        const kitIds = new Set(end.inCity(city).flatMap(({ id, kind }) => (kind === "kit" ? [id] : [])));
        const endBy = (day: string): typeof end => ({
          ...end,
          comes: (id, kind) => {
            const free = end.comes(id, kind);
            if (!kitIds.has(id) || kind === "order") return free;
            const sentIn = total(toKits, (move) =>
              move.to === id && !rooms.includes(move.from ?? "") ? move.amount : 0,
            );
            const has = end.heldAt(id) - end.out(id) + end.into(id) - sentIn;
            const taken = (uses: readonly Use[]) => Math.min(free + sentIn, Math.max(0, end.uses(uses) - has));
            return free - taken(end.ofKit(id)) + taken(end.ofKit(id).filter((use) => use.day <= day));
          },
        });
        ofCity.forEach((move, nth) => {
          tried += 1;
          const first = days.find((day) => {
            return !hasEnough(at, endBy(day), city, day)([...toKits, ...others, ...ofCity.slice(0, nth)]);
          });
          // What is to come to the stockroom may be a kit's, for a later day: the row is then needed sooner.
          if (total(end.inCity(city), ({ id, kind }) => (kind === "stockroom" ? end.toCome(id) : 0)) > 0)
            expect((move.day ?? "") <= (first ?? "9"), `${String(seed)} ${move.id}`).toBe(true);
          else expect(move.day, `${String(seed)} ${move.id}`).toBe(first);
        });
      }
    }
    expect(tried).toBeGreaterThan(100);
  });

  it("names each city short by the first day it, or a kit in it, runs short on what is held", () => {
    let tried = 0;
    for (const { seed, moves, end } of ran) {
      for (const city of CITIES) {
        const inCity = end.inCity(city);
        if (!inCity.some((place) => place.kind === "stockroom")) continue;
        // A kit that gives is short sooner than what it holds says.
        if (inCity.some(({ id, kind }) => kind === "kit" && end.out(id) > 0)) continue;
        // What it sent elsewhere it had to spare.
        const own = new Set(inCity.map((place) => place.id));
        const gone = total(end.sent, (move) => (own.has(move.from ?? "") && !own.has(move.to ?? "") ? move.amount : 0));
        const firsts = [
          firstShort(end.ofCity(city), total(inCity, ({ id }) => end.heldAt(id)) - gone),
          ...inCity.filter(({ kind }) => kind === "kit").map(({ id }) => firstShort(end.ofKit(id), end.heldAt(id))),
        ];
        const first = firsts.filter((day) => day !== null).sort()[0];
        const named = moves.flatMap((move) => move.needs.filter((need) => need.city === city).map((need) => need.day));
        if (first === undefined) continue;
        tried += 1;
        expect(named.sort()[0], `${String(seed)} ${city}`).toBe(first);
      }
    }
    expect(tried).toBeGreaterThan(500);
  });

  it("gives each parcel on its way to a kit the day of what it covers", () => {
    let tried = 0;
    for (const { seed, at, moves, end } of ran) {
      for (const kit of at.places.filter((place) => place.kind === "kit" && place.active)) {
        let cover = end.heldAt(kit.id) - end.out(kit.id);
        for (const each of at.coming.filter((parcel) => parcel.kind === "transfer" && parcel.to === kit.id)) {
          const needs = moves.find((move) => move.comingId === each.id)?.needs ?? [];
          const day = needs.find((need) => need.of === "place")?.day ?? null;
          expect(day, `${String(seed)} ${each.id}`).toBe(firstShort(end.ofKit(kit.id), cover));
          cover += each.free;
          tried += 1;
        }
      }
    }
    expect(tried).toBeGreaterThan(100);
  });
});
