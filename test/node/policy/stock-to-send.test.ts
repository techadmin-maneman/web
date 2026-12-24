// What to send or order, one situation at a time: which place it comes from, when it is split, and what is ordered.
// Random stock is held to the same rules in stock-to-send-simulation.test.ts.

import { describe, expect, it } from "vitest";
import { stockToSend, type PlaceAt, type Standing, type Terms } from "../../../src/policy/stock-to-send.ts";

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
const lists = (supplierId: string, price: number | null, minimum = 1): Terms => ({
  code: "glue",
  supplierId,
  price,
  packSize: 1,
  minimum,
  leadDays: 14,
});

/** What the kit in Agra is asked to be sent for a visit using 90 ml, of bottles of 100 ml, by what each place holds. */
function asked(
  held: Readonly<Record<string, number>>,
  more: Partial<Standing> = {},
  technicianId: string | null = "kit-agra",
) {
  const moves = stockToSend({
    places: PLACES,
    zones: new Map(),
    sizes: new Map([["glue", 100]]),
    held: Object.entries(held).map(([place, quantity]) => ({ code: "glue", place, quantity })),
    coming: [],
    uses: [
      { code: "glue", day: "2031-03-05", quantity: 90, city: "Agra", technicianId, allotted: technicianId !== null },
    ],
    terms: [],
    ...more,
  });
  return moves.map((move) => [move.kind, move.from ?? move.supplierId, move.to, move.amount]);
}

describe("where it comes from", () => {
  it("is the city's stockroom, then the warehouse, then another city's stockroom, then a kit", () => {
    const all = { "room-agra": 100, central: 100, "room-bhopal": 100, "kit-bhopal": 100 };
    expect(asked(all)).toEqual([["transfer", "room-agra", "kit-agra", 100]]);
    expect(asked({ ...all, "room-agra": 0 })).toEqual([["transfer", "central", "kit-agra", 100]]);
    expect(asked({ "room-bhopal": 100, "kit-bhopal": 100 })).toEqual([["transfer", "room-bhopal", "kit-agra", 100]]);
    expect(asked({ "kit-bhopal": 100 })).toEqual([["transfer", "kit-bhopal", "kit-agra", 100]]);
  });

  it("can be a closed place that still holds some", () => {
    const places = [...PLACES, at("room-closed", "stockroom", "Agra", false)];
    expect(asked({ "room-closed": 100 }, { places }, null)).toEqual([["transfer", "room-closed", "room-agra", 100]]);
  });

  it("is never less than a whole bottle", () => {
    expect(asked({ central: 95 }, { terms: [lists("a", 10)] })).toEqual([["order", "a", "room-agra", 100]]);
  });
});

describe("where no one place has enough", () => {
  const uses = [{ code: "glue", day: "2031-03-05", quantity: 250, city: "Agra", technicianId: null, allotted: false }];

  it("is split: what a place has, and an order for the rest", () => {
    expect(asked({ central: 100 }, { uses, terms: [lists("a", 10)] })).toEqual([
      ["transfer", "central", "room-agra", 100],
      ["order", "a", "room-agra", 200],
    ]);
  });
});

describe("an order", () => {
  it("goes to the cheapest supplier who lists it, raised to their minimum, one with no price last", () => {
    const terms = [lists("unpriced", null), lists("dear", 20), lists("cheap", 10, 5)];
    expect(asked({}, { terms })).toEqual([["order", "cheap", "room-agra", 500]]);
  });

  it("names no supplier where none lists the item", () => {
    expect(asked({})).toEqual([["order", null, "room-agra", 100]]);
  });
});

describe("a city with no stockroom or hub", () => {
  const places = PLACES.filter((place) => place.id !== "room-agra");
  const uses = (technicianId: string | null) => [
    { code: "glue", day: "2031-03-05", quantity: 90, city: "Agra", technicianId, allotted: false },
  ];

  it("is sent to the kit of the technician doing the visit, and to nobody where none is set", () => {
    expect(asked({ central: 100 }, { places, uses: uses("kit-agra") })).toEqual([
      ["transfer", "central", "kit-agra", 100],
    ]);
    expect(asked({ central: 100 }, { places, uses: uses(null) })).toEqual([["transfer", "central", null, 100]]);
  });
});
