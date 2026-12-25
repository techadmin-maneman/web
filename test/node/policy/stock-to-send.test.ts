// What to send or order, one situation at a time: which place it comes from, when it is split, and what is ordered.
// Random stock is held to the same rules in stock-to-send-simulation.test.ts.

import { describe, expect, it } from "vitest";
import type { PlaceAt, Standing, Terms } from "../../../src/policy/stock-moves.ts";
import { stockToSend } from "../../../src/policy/stock-to-send.ts";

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
    inUse: [],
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

  it("goes to one who gives both a price and a lead time before one who does not", () => {
    const terms = [{ ...lists("no-lead", 10), leadDays: null }, lists("both", 20)];
    expect(asked({}, { terms })).toEqual([["order", "both", "room-agra", 100]]);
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

/** One piece at a time, by day: who uses it, what each place holds and what is on its way. */
function pieces(world: {
  readonly held?: Readonly<Record<string, number>>;
  readonly coming?: readonly (readonly [kind: "transfer" | "order", to: string, quantity: number, free?: number])[];
  readonly uses: readonly (readonly [day: number, city: string, quantity: number, kit?: string])[];
  readonly places?: readonly PlaceAt[];
  readonly zones?: ReadonlyMap<string, string>;
  readonly size?: number;
  readonly terms?: readonly Terms[];
}) {
  return stockToSend({
    places: world.places ?? PLACES,
    zones: world.zones ?? new Map(),
    sizes: new Map([["glue", world.size ?? 1]]),
    held: Object.entries(world.held ?? {}).map(([place, quantity]) => ({ code: "glue", place, quantity })),
    inUse: [],
    coming: (world.coming ?? []).map(([kind, to, quantity, free = quantity], nth) => ({
      kind,
      id: `coming-${String(nth + 1)}`,
      code: "glue",
      to,
      quantity,
      free,
      from: "x",
    })),
    uses: world.uses.map(([day, city, quantity, kit]) => ({
      code: "glue",
      day: `2031-03-${String(day).padStart(2, "0")}`,
      quantity,
      city,
      technicianId: kit ?? null,
      allotted: kit !== undefined,
    })),
    terms: world.terms ?? [],
  });
}
const said = (moves: ReturnType<typeof pieces>) =>
  moves.map(({ comingId, kind, from, to, amount, day }) => [
    comingId ?? kind,
    comingId === null ? from : null,
    to,
    amount,
    day === null ? null : Number(day.slice(-2)),
  ]);

describe("what a city holds, and its own kits need", () => {
  it("is not sent away for a parcel still on its way to another of its kits", () => {
    const places = [...PLACES, at("kit-bhopal-2", "kit", "Bhopal")];
    const moves = pieces({
      places,
      held: { "room-bhopal": 1 },
      coming: [["transfer", "kit-bhopal-2", 1]],
      uses: [
        [5, "Agra", 1],
        [10, "Bhopal", 1, "kit-bhopal"],
      ],
    });
    expect(said(moves)).toEqual([
      ["order", null, "room-agra", 1, 5],
      ["transfer", "room-bhopal", "kit-bhopal", 1, 10],
      ["coming-1", null, "kit-bhopal-2", 1, null],
    ]);
  });

  it("is not sent away for loose units in another of its kits", () => {
    const moves = pieces({
      places: [...PLACES, at("kit-bhopal-2", "kit", "Bhopal")],
      size: 100,
      held: { "room-bhopal": 100, "kit-bhopal-2": 95 },
      uses: [
        [5, "Agra", 10],
        [10, "Bhopal", 90, "kit-bhopal"],
      ],
    });
    expect(said(moves)).toEqual([
      ["order", null, "room-agra", 100, 5],
      ["transfer", "room-bhopal", "kit-bhopal", 100, 10],
    ]);
  });
});

describe("what is on its way to the city's stockroom", () => {
  const parcel = { held: { central: 1 }, coming: [["transfer", "room-agra", 1]] } as const;

  it("is not asked for again, before the visit is allotted or after", () => {
    const listed = [["coming-1", null, "room-agra", 1, 5]];
    expect(said(pieces({ ...parcel, uses: [[5, "Agra", 1]] }))).toEqual(listed);
    expect(said(pieces({ ...parcel, uses: [[5, "Agra", 1, "kit-agra"]] }))).toEqual(listed);
  });

  it("does not keep a kit waiting for what the stockroom has already", () => {
    const moves = pieces({ ...parcel, held: { "room-agra": 1 }, uses: [[5, "Agra", 1, "kit-agra"]] });
    expect(said(moves)).toEqual([
      ["transfer", "room-agra", "kit-agra", 1, 5],
      ["coming-1", null, "room-agra", 1, null],
    ]);
  });

  it("covers nobody with a piece reserved to a client's order", () => {
    const moves = pieces({ coming: [["transfer", "room-agra", 2, 1]], uses: [[5, "Agra", 2]] });
    expect(said(moves)).toEqual([
      ["coming-1", null, "room-agra", 2, 5],
      ["order", null, "room-agra", 1, 5],
    ]);
  });
});

describe("the day it is needed", () => {
  it("is of the visit still short, once what is on its way has met the first", () => {
    const uses = [
      [5, "Agra", 1, "kit-agra"],
      [20, "Agra", 1],
    ] as const;
    expect(said(pieces({ coming: [["order", "room-agra", 1]], uses }))).toEqual([
      ["coming-1", null, "room-agra", 1, 5],
      ["order", null, "room-agra", 1, 20],
    ]);
  });

  it("is each parcel's own", () => {
    const moves = pieces({
      coming: [
        ["transfer", "kit-agra", 1],
        ["transfer", "kit-agra", 1],
      ],
      uses: [
        [3, "Agra", 1, "kit-agra"],
        [20, "Agra", 1, "kit-agra"],
      ],
    });
    expect(said(moves).map((row) => row[4])).toEqual([3, 20]);
  });

  it("is sooner for what is on its way than for what is still to be sent", () => {
    const moves = pieces({
      held: { central: 20 },
      coming: [["transfer", "room-agra", 4]],
      uses: [
        [10, "Agra", 4],
        [25, "Agra", 4, "kit-agra"],
      ],
    });
    expect(said(moves)).toEqual([
      ["coming-1", null, "room-agra", 4, 10],
      ["transfer", "central", "room-agra", 4, 25],
    ]);
  });

  it("is in the order they come, for parcels to one kit", () => {
    const moves = pieces({
      coming: [
        ["transfer", "kit-agra", 1],
        ["transfer", "kit-agra", 1],
      ],
      uses: [
        [3, "Agra", 1],
        [20, "Agra", 1],
      ],
    });
    expect(said(moves).map((row) => [row[0], row[4]])).toEqual([
      ["coming-1", 3],
      ["coming-2", 20],
    ]);
  });

  it("is when its city runs short, where what it uses of the stockroom's is what another kit is to have", () => {
    const moves = pieces({
      places: [...PLACES, at("kit-agra-2", "kit", "Agra")],
      size: 10,
      held: { central: 10 },
      coming: [["transfer", "room-agra", 10]],
      uses: [
        [10, "Agra", 3],
        [12, "Agra", 3],
        [20, "Agra", 5, "kit-agra"],
        [25, "Agra", 5, "kit-agra-2"],
      ],
    });
    expect(said(moves)).toEqual([
      ["coming-1", null, "room-agra", 10, 10],
      ["transfer", "central", "kit-agra-2", 10, 12],
    ]);
  });

  it("counts what a kit gives a city met after its own", () => {
    const moves = pieces({
      places: [...PLACES, at("kit-agra-2", "kit", "Agra")],
      held: { central: 1, "kit-agra": 3 },
      coming: [["transfer", "kit-agra", 3]],
      uses: [
        [5, "Agra", 1, "kit-agra-2"],
        [10, "Bhopal", 3],
        [20, "Agra", 3, "kit-agra"],
      ],
    });
    expect(said(moves)).toEqual([
      ["transfer", "central", "kit-agra-2", 1, 5],
      ["transfer", "kit-agra", "room-bhopal", 3, 10],
      ["coming-1", null, "kit-agra", 3, 20],
    ]);
  });
});

describe("what a kit is brought", () => {
  it("does not put off the day its city runs short, where the kit's own visit is later", () => {
    const moves = pieces({
      held: { central: 8 },
      uses: [
        [15, "Agra", 4],
        [26, "Agra", 4, "kit-agra"],
      ],
    });
    expect(said(moves)).toEqual([
      ["transfer", "central", "room-agra", 4, 15],
      ["transfer", "central", "kit-agra", 4, 26],
    ]);
  });

  it("does not put off that day, where one parcel is for an early visit of the kit's and a later one", () => {
    const moves = pieces({
      held: { central: 20 },
      uses: [
        [5, "Agra", 1, "kit-agra"],
        [10, "Agra", 4],
        [25, "Agra", 4, "kit-agra"],
      ],
    });
    expect(said(moves)).toEqual([
      ["transfer", "central", "kit-agra", 5, 5],
      ["transfer", "central", "room-agra", 4, 10],
    ]);
  });

  it("names the city it covers, where the kit has no visit of its own", () => {
    const [parcel, ...rest] = pieces({ coming: [["transfer", "kit-agra", 3]], uses: [[15, "Agra", 2]] });
    expect(rest).toEqual([]);
    expect(parcel?.needs).toEqual([{ of: "city", city: "Agra", has: 0, uses: 2, day: "2031-03-15" }]);
  });

  it("covers its city by what the kit needs already, before a parcel nobody needs", () => {
    const moves = pieces({
      places: [...PLACES, at("kit-agra-2", "kit", "Agra")],
      size: 10,
      held: { central: 10 },
      coming: [["transfer", "kit-agra-2", 10]],
      uses: [
        [5, "Agra", 3, "kit-agra"],
        [10, "Agra", 5],
      ],
    });
    expect(said(moves)).toEqual([
      ["transfer", "central", "kit-agra", 10, 5],
      ["coming-1", null, "kit-agra-2", 10, null],
    ]);
    expect(moves[0]?.needs.map(({ of, day }) => [of, day])).toEqual([
      ["place", "2031-03-05"],
      ["city", "2031-03-10"],
    ]);
  });

  it("is needed by nobody, where another kit is short and the stockroom's parcel does for it", () => {
    const moves = pieces({
      places: [...PLACES, at("kit-agra-2", "kit", "Agra")],
      coming: [
        ["transfer", "kit-agra-2", 1],
        ["transfer", "room-agra", 1],
      ],
      uses: [[5, "Agra", 1, "kit-agra"]],
    });
    expect(said(moves)).toEqual([
      ["coming-2", null, "room-agra", 1, 5],
      ["coming-1", null, "kit-agra-2", 1, null],
    ]);
  });

  it("gives its city some of the first of two parcels, and the kit needs the second later", () => {
    const parcel = ["transfer", "kit-agra", 100] as const;
    const moves = pieces({
      size: 100,
      coming: [parcel, parcel],
      uses: [
        [13, "Agra", 14],
        [16, "Agra", 66, "kit-agra"],
        [23, "Agra", 100, "kit-agra"],
      ],
    });
    expect(moves.map(({ comingId, needs }) => [comingId, needs.map(({ of, day }) => [of, day.slice(-2)])])).toEqual([
      [
        "coming-1",
        [
          ["city", "13"],
          ["place", "16"],
        ],
      ],
      ["coming-2", [["place", "23"]]],
    ]);
  });

  it("gives its city what is over from a parcel it has by then, before one still to be sent to it", () => {
    const moves = pieces({
      size: 100,
      held: { central: 100 },
      coming: [["transfer", "kit-agra", 100]],
      uses: [
        [11, "Agra", 40, "kit-agra"],
        [15, "Agra", 53],
        [25, "Agra", 67, "kit-agra"],
      ],
    });
    expect(moves.map(({ needs }) => needs.map(({ of, day }) => [of, day.slice(-2)]))).toEqual([
      [
        ["place", "11"],
        ["city", "15"],
      ],
      [["place", "25"]],
    ]);
  });

  it("gives its city only what it is short by, so the kit's next parcel is no sooner", () => {
    const parcel = ["transfer", "kit-agra", 4] as const;
    const moves = pieces({
      size: 4,
      coming: [parcel, parcel],
      uses: [
        [1, "Agra", 1],
        [4, "Agra", 3, "kit-agra"],
        [20, "Agra", 1, "kit-agra"],
      ],
    });
    expect(said(moves).map((row) => [row[0], row[4]])).toEqual([
      ["coming-1", 1],
      ["coming-2", 20],
    ]);
  });

  it("is the kit's to keep, where the stockroom's parcel does for the city that day", () => {
    const parcel = ["transfer", "kit-agra", 4] as const;
    const moves = pieces({
      size: 4,
      coming: [parcel, parcel, ["transfer", "room-agra", 8]],
      uses: [
        [1, "Agra", 6],
        [4, "Agra", 3, "kit-agra"],
        [20, "Agra", 3, "kit-agra"],
      ],
    });
    expect(said(moves).map((row) => [row[0], row[4]])).toEqual([
      ["coming-3", 1],
      ["coming-1", 4],
      ["coming-2", 20],
    ]);
  });

  it("is the kit's to keep, where another kit's parcel does for the city that day", () => {
    const moves = pieces({
      places: [...PLACES, at("kit-agra-2", "kit", "Agra")],
      size: 100,
      held: { central: 200 },
      uses: [
        [3, "Agra", 60],
        [10, "Agra", 90, "kit-agra"],
        [25, "Agra", 5, "kit-agra-2"],
      ],
    });
    expect(said(moves)).toEqual([
      ["transfer", "central", "kit-agra-2", 100, 3],
      ["transfer", "central", "kit-agra", 100, 10],
    ]);
  });

  it("is needed when its city would otherwise use what another kit holds for a later visit", () => {
    const places = [...PLACES, at("kit-agra-2", "kit", "Agra")];
    const one = pieces({
      places,
      held: { "kit-agra": 1 },
      coming: [["transfer", "kit-agra-2", 1]],
      uses: [
        [3, "Agra", 1],
        [6, "Agra", 1, "kit-agra"],
      ],
    });
    expect(said(one)).toEqual([["coming-1", null, "kit-agra-2", 1, 3]]);
    const part = pieces({
      places,
      size: 4,
      held: { "room-agra": 2, "kit-agra-2": 5 },
      coming: [["transfer", "kit-agra", 4]],
      uses: [
        [4, "Agra", 4],
        [6, "Agra", 4, "kit-agra-2"],
      ],
    });
    expect(said(part)).toEqual([["coming-1", null, "kit-agra", 4, 4]]);
  });

  it("is not asked for that soon from the stockroom, which can send it on to that kit", () => {
    const moves = pieces({
      held: { "kit-agra": 1 },
      coming: [["transfer", "room-agra", 1]],
      uses: [
        [3, "Agra", 1],
        [6, "Agra", 1, "kit-agra"],
      ],
    });
    expect(said(moves)).toEqual([["coming-1", null, "room-agra", 1, 6]]);
  });

  it("does for its city after the stockroom's, where either would do", () => {
    const moves = pieces({
      coming: [
        ["transfer", "kit-agra", 1],
        ["transfer", "room-agra", 1],
      ],
      uses: [
        [5, "Agra", 1],
        [20, "Agra", 1],
      ],
    });
    expect(said(moves).map((row) => [row[0], row[4]])).toEqual([
      ["coming-2", 5],
      ["coming-1", 20],
    ]);
  });

  it("covers its city by all the kit has over, a parcel and a bottle from the stockroom together", () => {
    const moves = pieces({
      size: 100,
      held: { central: 300, "room-agra": 100 },
      coming: [["transfer", "kit-agra", 100]],
      uses: [
        [5, "Agra", 110, "kit-agra"],
        [10, "Agra", 60],
      ],
    });
    expect(said(moves)).toEqual([
      ["coming-1", null, "kit-agra", 100, 5],
      ["transfer", "room-agra", "kit-agra", 100, 5],
    ]);
  });
});

describe("a visit whose city keeps no stock", () => {
  const places = PLACES.filter((place) => place.id !== "room-agra");

  it("is met from its technician's kit, where that is in another city", () => {
    const drafted = (held: number) =>
      asked({ central: 900, "kit-bhopal": held }, { places }, "kit-bhopal").concat(
        stockToSend({
          places,
          zones: new Map(),
          sizes: new Map([["glue", 100]]),
          held: [{ code: "glue", place: "kit-bhopal", quantity: held }],
          inUse: [],
          coming: [],
          uses: [
            { code: "glue", day: "2031-03-05", quantity: 90, city: null, technicianId: "kit-bhopal", allotted: false },
          ],
          terms: [],
        }).map((move) => [move.kind, move.from, move.to, move.amount]),
      );
    expect(drafted(100)).toEqual([]);
    expect(drafted(0)).toHaveLength(2);
  });

  it("is sent to nobody named, where the first one short has no technician", () => {
    const draft = { code: "glue", quantity: 90, city: "Agra", allotted: false };
    const uses = [
      { ...draft, day: "2031-03-05", technicianId: null },
      { ...draft, day: "2031-03-20", technicianId: "kit-agra" },
    ];
    expect(asked({ central: 900 }, { places, uses })).toEqual([["transfer", "central", null, 200]]);
  });
});

describe("what one city leaves over", () => {
  const places = [at("central", "warehouse", null), { ...at("hub-north", "hub", null), zone: "North" }];
  const zones = new Map([
    ["Agra", "North"],
    ["Bhopal", "North"],
  ]);
  const uses = [
    [5, "Agra", 10],
    [6, "Bhopal", 10],
  ] as const;

  it("is the next city's to use, where one hub serves them both", () => {
    const [move, ...rest] = pieces({ places, zones, uses, size: 100, held: { central: 300 } });
    expect(rest).toEqual([]);
    expect(move).toMatchObject({ from: "central", to: "hub-north", amount: 100, day: "2031-03-05" });
    expect(move?.needs.map((need) => need.city)).toEqual(["Agra", "Bhopal"]);
  });

  it("is counted once, so what is on its way to the hub is no later", () => {
    const moves = pieces({
      places,
      zones,
      size: 100,
      held: { central: 200 },
      coming: [["transfer", "hub-north", 100]],
      uses: [
        [1, "Bhopal", 120],
        [2, "Agra", 60],
        [4, "Bhopal", 60],
        [8, "Bhopal", 40],
      ],
    });
    expect(said(moves)).toEqual([
      ["transfer", "central", "hub-north", 200, 1],
      ["coming-1", null, "hub-north", 100, 4],
    ]);
  });

  it("is the next city's to use, where a supplier's minimum is more than one needs", () => {
    const terms = [lists("a", 10, 5)];
    const both = pieces({
      places: places.slice(0, 1),
      uses: [
        [5, "Agra", 1],
        [6, "Bhopal", 1],
      ],
      terms,
    });
    expect(said(both)).toEqual([["order", null, "central", 5, 5]]);
    const loose = pieces({ places: places.slice(0, 1), uses, terms, size: 100 });
    expect(said(loose)).toEqual([["order", null, "central", 500, 5]]);
  });

  it("is not waited for by a kit, where another in its city has some to send", () => {
    const north = (id: string, city: string) => ({ ...at(id, "kit", city), zone: "North" });
    const moves = pieces({
      places: [...places, north("kit-agra", "Agra"), north("kit-agra-2", "Agra"), north("kit-bhopal", "Bhopal")],
      zones,
      held: { "kit-agra": 4 },
      uses: [
        [5, "Bhopal", 2],
        [9, "Agra", 3, "kit-agra-2"],
        [12, "Agra", 4],
      ],
      terms: [lists("a", 10, 9)],
    });
    expect(said(moves)).toEqual([
      ["order", null, "hub-north", 9, 5],
      ["transfer", "kit-agra", "kit-agra-2", 3, 9],
    ]);
  });

  it("is whole bottles only, where it has to be sent on", () => {
    const moves = pieces({ places: places.slice(0, 1), uses, terms: [lists("a", 10)], size: 100 });
    expect(said(moves)).toEqual([
      ["order", null, "central", 100, 5],
      ["order", null, "central", 100, 6],
    ]);
  });
});

describe("two kits short of a bottle's worth between them", () => {
  it("are a bottle each to order", () => {
    const places = [...PLACES, at("kit-agra-2", "kit", "Agra")];
    const uses = [
      [5, "Agra", 10, "kit-agra"],
      [9, "Agra", 10, "kit-agra-2"],
    ] as const;
    expect(said(pieces({ places, uses, size: 100 }))).toEqual([["order", null, "room-agra", 200, 5]]);
  });
});
