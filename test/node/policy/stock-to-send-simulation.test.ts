// Random stock, visits, transfers and orders, from fixed seeds: whatever they are, the list of what to send or order
// offers nothing twice, leaves no place below zero or short for its own visits, and meets every need it says it meets.

import { describe, expect, it } from "vitest";
import {
  stockToSend,
  type PlaceAt,
  type Standing,
  type StockMove,
  type Use,
} from "../../../src/policy/stock-to-send.ts";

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
      return { kind, id: `on-its-way-${String(nth)}`, code: CODE, to, quantity: (1 + roll.upTo(2)) * size, from: "x" };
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
    total(at.coming, (each) => (each.to === id && each.kind === kind ? each.quantity : 0));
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
  return { suggested, sent, heldAt, out, into, comes, inCity, ofKit, ofCity, uses, kitEnd, cityEnd };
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
  if (place.active && place.city !== null && place.city !== to) spare = Math.min(spare, end.cityEnd(place.city));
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
          move.kind === "order" && move.need?.city === city ? move.amount : 0,
        );
        const inStores = total(stores, ({ id, kind }) =>
          kind === "stockroom"
            ? end.comes(id, "order")
            : end.comes(id, "order") + end.comes(id, "transfer") + end.heldAt(id) - end.out(id) + end.into(id),
        );
        const toChoose = total(end.sent, (move) => (move.to === null && move.need?.city === city ? move.amount : 0));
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
        for (const kit of kits) {
          const near = at.places.filter((from) => from.id !== kit.id && from.city === city);
          for (const from of near)
            expect(stillSpare(at, end, from, city), `${String(seed)} ${from.id}`).toBeLessThan(1);
        }
      }
    }
  });

  it("asks for no more than is short, once what is on its way is counted", () => {
    for (const { seed, at, end } of ran) {
      for (const kit of at.places.filter((place) => place.kind === "kit" && place.active)) {
        if (end.into(kit.id) === 0 || end.sent.some((move) => move.to === kit.id && move.need?.of === "city")) continue;
        const short = end.uses(end.ofKit(kit.id)) - end.heldAt(kit.id) - end.comes(kit.id, "transfer");
        expect(end.into(kit.id) - short, String(seed)).toBeLessThan(at.size);
        const days = end.sent.filter((move) => move.to === kit.id).map((move) => move.day);
        expect(days.sort()[0], String(seed)).toBe(
          firstShort(end.ofKit(kit.id), end.heldAt(kit.id) + end.comes(kit.id, "transfer")),
        );
      }
    }
  });
});
