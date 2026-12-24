// What On hand's button opens for a Low or Out place, one situation at a time, and on random stock: nothing taken that
// the visits booked count on, whole bottles alone, and never more from a place than it can spare.

import { describe, expect, it } from "vitest";
import type { Coming, PlaceAt, Standing, Terms, Use } from "../../../src/policy/stock-moves.ts";
import { stockRefills } from "../../../src/policy/stock-refills.ts";
import type { Levels } from "../../../src/policy/stock.ts";
import { workedOut } from "../../../src/policy/stock-to-send.ts";

const at = (id: string, kind: PlaceAt["kind"], city: string | null, active = true): PlaceAt => ({
  id,
  kind,
  name: id,
  city,
  zone: null,
  active,
});
const PLACES = [
  at("central", "warehouse", null),
  at("room-agra", "stockroom", "Agra"),
  at("kit-agra", "kit", "Agra"),
  at("room-bhopal", "stockroom", "Bhopal"),
  at("kit-bhopal", "kit", "Bhopal"),
];
const LEVELS: Levels = { reorderKit: 20, reorderCentral: null, reorderStore: null };
const TERMS: Terms = { code: "glue", supplierId: "a", price: 10, packSize: 1, minimum: 1, leadDays: 14 };
const booked = (quantity: number, technicianId: string | null, city = "Agra"): Use => ({
  code: "glue",
  day: "2031-03-05",
  quantity,
  city,
  technicianId,
  allotted: technicianId !== null,
});
const coming = (kind: Coming["kind"], to: string): Coming => ({
  kind,
  id: "on-its-way",
  code: "glue",
  to,
  quantity: 100,
  free: 100,
  from: "x",
});

/** What each place's button opens, for glue in bottles of 100 ml, by what each place holds. */
function opened(held: Readonly<Record<string, number>>, more: Partial<Standing> = {}, levels = LEVELS) {
  const standing: Standing = {
    places: PLACES,
    zones: new Map(),
    sizes: new Map([["glue", 100]]),
    held: Object.entries(held).map(([place, quantity]) => ({ code: "glue", place, quantity })),
    inUse: [],
    coming: [],
    uses: [],
    terms: [TERMS],
    ...more,
  };
  const refills = stockRefills(standing, workedOut(standing), new Map([["glue", levels]]));
  return Object.fromEntries(
    refills.map(({ place, moves }) => [
      place,
      moves.map((move) => [move.kind, move.from ?? move.supplierId, move.to, move.amount]),
    ]),
  );
}

describe("what a Low or Out place's button opens", () => {
  it("is what the visits ask for there, before its level", () => {
    const uses = [booked(290, "kit-agra")];
    expect(opened({ central: 900, "kit-agra": 10, "kit-bhopal": 100 }, { uses })).toEqual({
      "kit-agra": [["transfer", "central", "kit-agra", 300]],
    });
  });

  it("is whole bottles to one above its level", () => {
    const kits = { "kit-agra": 10, "kit-bhopal": 30 };
    expect(opened({ central: 900, ...kits })).toEqual({ "kit-agra": [["transfer", "central", "kit-agra", 100]] });
    expect(opened({ central: 900, ...kits }, {}, { ...LEVELS, reorderKit: 110 })).toEqual({
      "kit-agra": [["transfer", "central", "kit-agra", 200]],
      "kit-bhopal": [["transfer", "central", "kit-bhopal", 100]],
    });
  });

  it("is one bottle for a warehouse with none and no level", () => {
    expect(opened({ "kit-agra": 100, "kit-bhopal": 100 })).toEqual({ central: [["order", "a", "central", 100]] });
  });

  it("is always an order for the warehouse, raised to the supplier's minimum", () => {
    const levels = { ...LEVELS, reorderCentral: 200 };
    const held = { central: 200, "room-bhopal": 900, "kit-agra": 100, "kit-bhopal": 100 };
    expect(opened(held, { terms: [{ ...TERMS, minimum: 5 }] }, levels)).toEqual({
      central: [["order", "a", "central", 500]],
    });
  });

  it("is nothing for a place that is not kept to a level, has enough, is closed, or has some on its way", () => {
    expect(opened({ central: 900, "kit-agra": 21, "kit-bhopal": 21 })).toEqual({});
    const closed = PLACES.map((place) => ({ ...place, active: place.kind !== "kit" }));
    expect(opened({ central: 900 }, { places: closed })).toEqual({});
    const held = { central: 900, "kit-bhopal": 100 };
    expect(opened(held, { coming: [coming("transfer", "kit-agra")] })).toEqual({});
  });

  it("is nothing for a retired item, or one On hand does not list", () => {
    expect(opened({ central: 900 }, { sizes: new Map() })).toEqual({});
    const standing = {
      places: PLACES,
      zones: new Map(),
      sizes: new Map([["glue", 100]]),
      held: [],
      inUse: [],
      coming: [],
    };
    expect(stockRefills({ ...standing, uses: [], terms: [] }, [], new Map())).toEqual([]);
  });
});

describe("where it comes from", () => {
  const short = { "kit-bhopal": 100 };

  it("is the kit's stockroom, then the warehouse, then another stockroom, then a kit", () => {
    const from = (held: Record<string, number>) => opened({ central: 0, ...held })["kit-agra"];
    const all = { ...short, central: 100, "room-agra": 100, "room-bhopal": 100 };
    expect(from(all)).toEqual([["transfer", "room-agra", "kit-agra", 100]]);
    expect(from({ ...all, "room-agra": 0 })).toEqual([["transfer", "central", "kit-agra", 100]]);
    expect(from({ ...short, "room-bhopal": 100 })).toEqual([["transfer", "room-bhopal", "kit-agra", 100]]);
    expect(from(short)).toEqual([["transfer", "kit-bhopal", "kit-agra", 100]]);
  });

  it("is not a kit of the stockroom's own city", () => {
    const levels = { reorderKit: null, reorderCentral: null, reorderStore: 50 };
    const held = { "room-bhopal": 100, "kit-agra": 900 };
    expect(opened(held, {}, levels)["room-agra"]).toEqual([["transfer", "room-bhopal", "room-agra", 100]]);
  });

  it("is never what the visits booked count on", () => {
    const uses = [booked(100, null, "Bhopal")];
    const held = { central: 0, "room-bhopal": 100, "kit-bhopal": 30 };
    expect(opened(held, { uses })["kit-agra"]).toEqual([["order", "a", "room-agra", 100]]);
    // The warehouse's one bottle is on the list for Bhopal's kit.
    const allotted = [booked(100, "kit-bhopal", "Bhopal")];
    expect(opened({ central: 100 }, { uses: allotted })["kit-agra"]).toEqual([["order", "a", "room-agra", 100]]);
  });

  it("is split where no place can spare it all: what one has, and an order for the rest", () => {
    const levels = { ...LEVELS, reorderKit: 210 };
    expect(opened({ central: 100, "kit-bhopal": 220 }, {}, levels)["kit-agra"]).toEqual([
      ["transfer", "central", "kit-agra", 100],
      ["order", "a", "room-agra", 200],
    ]);
  });
});

describe("an order for a kit", () => {
  const held = { "kit-bhopal": 30 };

  it("goes to its city's stockroom, else to the warehouse", () => {
    expect(opened(held)["kit-agra"]).toEqual([["order", "a", "room-agra", 100]]);
    const places = PLACES.filter((place) => place.id !== "room-agra");
    expect(opened(held, { places })["kit-agra"]).toEqual([["order", "a", "central", 100]]);
  });

  it("is the one the visits ask for there, and none where one is there already", () => {
    const uses = [booked(290, null)];
    expect(opened(held, { uses })["kit-agra"]).toEqual([["order", "a", "room-agra", 300]]);
    expect(opened(held, { coming: [coming("order", "room-agra")] })["kit-agra"]).toBeUndefined();
  });

  it("names nobody where no supplier lists it", () => {
    expect(opened(held, { terms: [] })["kit-agra"]).toEqual([["order", null, "room-agra", 100]]);
  });
});

describe("on random stock", () => {
  /** Numbers that look random and are the same on every run. */
  const dice = (seed: number) => {
    let state = ((seed + 1) * 7919 * 104729) % 2147483647;
    return (most: number) => {
      state = (state * 48271) % 2147483647;
      return Math.floor((state / 2147483647) * (most + 1));
    };
  };
  const world = (seed: number): Standing => {
    const upTo = dice(seed);
    return {
      places: PLACES,
      zones: new Map(),
      sizes: new Map([["glue", 100]]),
      held: PLACES.map(({ id }) => ({ code: "glue", place: id, quantity: upTo(2) === 0 ? 0 : upTo(400) })),
      inUse: [],
      coming: upTo(3) === 0 ? [coming("transfer", PLACES[upTo(4)]?.id ?? "central")] : [],
      uses: Array.from({ length: upTo(6) }, () => {
        const city = upTo(1) === 0 ? "Agra" : "Bhopal";
        return booked(1 + upTo(120), upTo(1) === 0 ? null : `kit-${city.toLowerCase()}`, city);
      }),
      terms: [TERMS],
    };
  };
  const levels: Levels = { reorderKit: 120, reorderCentral: 300, reorderStore: 150 };
  /** What each place parts with, on what the visits and one refill ask for. */
  const sentFrom = (moves: readonly { from: string | null; amount: number }[], id: string) =>
    moves.reduce((sum, move) => sum + (move.from === id ? move.amount : 0), 0);

  it("takes no more than is left, in whole bottles, and leaves the visits with no more to order than they had", () => {
    let tried = 0;
    for (let seed = 0; seed < 400; seed += 1) {
      const standing = world(seed);
      const worked = workedOut(standing);
      const asked = worked.flatMap(({ moves }) => moves.filter((move) => move.comingId === null));
      const ordered = (all: typeof asked) =>
        all.reduce((sum, move) => sum + (move.kind === "order" ? move.amount : 0), 0);
      for (const { place, moves } of stockRefills(standing, worked, new Map([["glue", levels]]))) {
        const own = moves.filter((move) => !asked.includes(move));
        expect(moves.every((move) => move.amount > 0 && move.amount % 100 === 0)).toBe(true);
        for (const move of own.filter(({ kind }) => kind === "transfer")) {
          tried += 1;
          const held = new Map(standing.held.map((row) => [row.place, row.quantity]));
          const from = move.from ?? "";
          expect(sentFrom([...asked, move], from), `${String(seed)} ${place}`).toBeLessThanOrEqual(held.get(from) ?? 0);
          held.set(from, (held.get(from) ?? 0) - move.amount);
          held.set(place, (held.get(place) ?? 0) + move.amount);
          const now = { ...standing, held: [...held].map(([id, quantity]) => ({ code: "glue", place: id, quantity })) };
          const then = workedOut(now).flatMap((each) => each.moves.filter(({ comingId }) => comingId === null));
          expect(ordered(then), `${String(seed)} ${place}`).toBeLessThanOrEqual(ordered(asked));
        }
      }
    }
    expect(tried).toBeGreaterThan(200);
  });
});
