// Stock that expires inside the weeks looked ahead to, and what the visits under way are using: each lot is offered only
// for a visit it is still good on the day of, once, and what a visit under way uses is offered to nobody. A handful of
// cases by hand, then random stock from fixed seeds, added up apart from the code.

import { describe, expect, it } from "vitest";
import type { Coming, PlaceAt, Standing, StockMove, Use } from "../../../src/policy/stock-moves.ts";
import { stockToSend } from "../../../src/policy/stock-to-send.ts";

const CODE = "glue";
const ZONES = new Map([
  ["Agra", "North"],
  ["Bhopal", "South"],
]);
const place = (id: string, kind: PlaceAt["kind"], city: string | null): PlaceAt => ({
  ...{ id, kind, name: id, city, active: true },
  zone: ZONES.get(city ?? "") ?? null,
});
const PLACES = [
  place("central", "warehouse", null),
  place("room-agra", "stockroom", "Agra"),
  place("kit-agra", "kit", "Agra"),
  place("kit-bhopal", "kit", "Bhopal"),
];
const march = (day: number) => `2031-03-${String(day).padStart(2, "0")}`;
type Lot = readonly [place: string, quantity: number, until?: number];

const lotsOf = (lots: readonly Lot[]): Standing["held"] =>
  lots.map(([at, quantity, until]) => ({
    ...{ code: CODE, place: at, quantity },
    ...(until === undefined ? {} : { until: march(until) }),
  }));
const use = (day: number, kit: string, quantity: number): Use => ({
  ...{ code: CODE, day: march(day), quantity, technicianId: kit, allotted: true },
  city: PLACES.find(({ id }) => id === kit)?.city ?? null,
});
const world = (held: readonly Lot[], uses: readonly Use[], more: Partial<Standing> = {}): Standing => ({
  ...{ places: PLACES, zones: ZONES, sizes: new Map([[CODE, 10]]), held: lotsOf(held), inUse: [], coming: [], uses },
  terms: [],
  ...more,
});
const said = (moves: readonly StockMove[]) =>
  moves.map((move) => [move.from ?? move.kind, move.to, move.amount, move.day, move.goodOn]);

describe("a lot that expires before the last visit", () => {
  it("is sent for the visits it is good for, and a lasting one for the rest", () => {
    const uses = [use(4, "kit-agra", 10), use(20, "kit-agra", 10)];
    expect(
      said(
        stockToSend(
          world(
            [
              ["central", 100, 9],
              ["central", 100],
            ],
            uses,
          ),
        ),
      ),
    ).toEqual([
      ["central", "kit-agra", 10, march(4), march(4)],
      ["central", "kit-agra", 10, march(20), null],
    ]);
  });

  it("is never offered for a visit after it expires: that one is ordered", () => {
    expect(said(stockToSend(world([["central", 100, 9]], [use(20, "kit-agra", 10)])))).toEqual([
      ["order", "room-agra", 10, march(20), null],
    ]);
    expect(said(stockToSend(world([["central", 100, 20]], [use(20, "kit-agra", 10)])))).toEqual([
      ["central", "kit-agra", 10, march(20), march(20)],
    ]);
  });

  it("does for its own kit's visits up to that day, and does not hide the later ones", () => {
    const [move, ...rest] = stockToSend(
      world(
        [
          ["kit-agra", 20, 9],
          ["central", 100],
        ],
        [use(4, "kit-agra", 10), use(20, "kit-agra", 10)],
      ),
    );
    expect(rest).toEqual([]);
    expect(move).toMatchObject({ from: "central", day: march(20), needs: [{ of: "place", has: 10, uses: 20 }] });
  });

  it("goes from the city's stockroom before a lasting one there, but not from afar while that is there", () => {
    const uses = [use(4, "kit-agra", 10)];
    expect(
      said(
        stockToSend(
          world(
            [
              ["room-agra", 10, 9],
              ["room-agra", 10],
            ],
            uses,
          ),
        ),
      ),
    ).toEqual([["room-agra", "kit-agra", 10, march(4), march(4)]]);
    expect(
      said(
        stockToSend(
          world(
            [
              ["central", 10, 9],
              ["room-agra", 10],
            ],
            uses,
          ),
        ),
      ),
    ).toEqual([["room-agra", "kit-agra", 10, march(4), null]]);
  });

  it("on its way, is not asked for again, and says who needs it", () => {
    const parcel: Coming = {
      ...{ kind: "transfer", id: "t1", code: CODE, to: "kit-agra", quantity: 10, free: 10, from: "central" },
      soon: [{ until: march(9), quantity: 10 }],
    };
    const moves = stockToSend(world([["central", 100]], [use(4, "kit-agra", 10)], { coming: [parcel] }));
    expect(moves).toMatchObject([{ comingId: "t1", day: march(4), needs: [{ of: "place", has: 0, uses: 10 }] }]);
    const later = stockToSend(world([["central", 100]], [use(20, "kit-agra", 10)], { coming: [parcel] }));
    expect(later).toMatchObject([
      { comingId: null, from: "central", day: march(20) },
      { comingId: "t1", day: null },
    ]);
  });
});

describe("a parcel for a kit that its city's own visit needs sooner", () => {
  it("shows by the sooner day, and names the city too", () => {
    const sooner: Use = { ...use(2, "kit-agra", 4), technicianId: null, allotted: false };
    const moves = stockToSend(world([["central", 100, 9]], [sooner, use(5, "kit-agra", 6)]));
    expect(moves).toMatchObject([
      {
        ...{ from: "central", to: "kit-agra", amount: 10, day: march(2), goodOn: march(5) },
        needs: [
          { of: "city", city: "Agra", has: 0, uses: 10, day: march(2) },
          { of: "place", city: "Agra", has: 0, uses: 6, day: march(5) },
        ],
      },
    ]);
  });
});

describe("what a visit under way uses", () => {
  it("stays in its kit, the soonest to expire first, and is offered to nobody", () => {
    const uses = [use(4, "kit-bhopal", 10)];
    expect(stockToSend(world([["kit-agra", 10]], uses))).toMatchObject([{ from: "kit-agra", to: "kit-bhopal" }]);
    const inUse = [{ code: CODE, place: "kit-agra", quantity: 10 }];
    expect(stockToSend(world([["kit-agra", 10]], uses, { inUse }))).toMatchObject([{ kind: "order" }]);
    const both = world(
      [
        ["kit-agra", 10, 9],
        ["kit-agra", 10],
      ],
      uses,
      { inUse },
    );
    expect(said(stockToSend(both))).toEqual([["kit-agra", "kit-bhopal", 10, march(4), null]]);
  });

  it("is counted for none of that kit's later visits", () => {
    const inUse = [{ code: CODE, place: "kit-agra", quantity: 10 }];
    const at = world(
      [
        ["kit-agra", 10],
        ["central", 50],
      ],
      [use(4, "kit-agra", 10)],
      { inUse },
    );
    expect(said(stockToSend(at))).toEqual([["central", "kit-agra", 10, march(4), null]]);
  });
});

/** Numbers that look random and are the same on every run. */
function dice(seed: number) {
  let state = ((seed + 1) * 7919 * 104729) % 2147483647;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  return {
    upTo: (most: number) => Math.floor(next() * (most + 1)),
    chance: (of: number) => next() < of,
    one: <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T,
  };
}

const CITIES = ["Agra", "Bhopal"] as const;
const FAR = 99;
const dayOf = (day: string | null | undefined) => (day === null || day === undefined ? FAR : Number(day.slice(-2)));

function randomWorld(seed: number): Standing & { readonly size: number } {
  const roll = dice(seed);
  const size = roll.one([1, 10]);
  const amount = () => (1 + roll.upTo(2)) * size;
  const places = [
    place("central", "warehouse", null),
    ...(roll.chance(0.3) ? [{ ...place("hub-north", "hub", null), zone: "North" }] : []),
    ...CITIES.flatMap((city) => [
      ...(roll.chance(0.7) ? [place(`room-${city}`, "stockroom", city)] : []),
      ...Array.from({ length: 1 + roll.upTo(1) }, (_, nth) => place(`kit-${city}-${String(nth)}`, "kit", city)),
    ]),
  ];
  const kits = places.filter(({ kind }) => kind === "kit");
  const until = () => (roll.chance(0.6) ? { until: march(1 + roll.upTo(26)) } : {});
  return {
    ...{ size, places, zones: ZONES, sizes: new Map([[CODE, size]]), terms: [] },
    held: places.flatMap(({ id }) =>
      Array.from({ length: roll.upTo(2) }, () => ({ code: CODE, place: id, quantity: amount(), ...until() })),
    ),
    inUse: roll.chance(0.3) ? [{ code: CODE, place: roll.one(kits).id, quantity: 1 + roll.upTo(size) }] : [],
    coming: Array.from({ length: roll.upTo(1) }, (_, nth): Coming => {
      const [free, last] = [amount(), until()];
      const soon = "until" in last ? [{ until: last.until ?? "", quantity: free }] : [];
      const to = roll.one(places.filter(({ kind }) => kind !== "warehouse")).id;
      return { kind: "transfer", id: `t${String(nth)}`, code: CODE, to, quantity: free, free, soon, from: "x" };
    }),
    uses: Array.from({ length: roll.upTo(7) }, (): Use => {
      const kit = roll.one(kits);
      const allotted = roll.chance(0.7);
      return {
        ...{ code: CODE, day: march(1 + roll.upTo(27)), quantity: 1 + roll.upTo(size), city: kit.city, allotted },
        technicianId: allotted ? kit.id : null,
      };
    }),
  };
}

interface Batch {
  readonly place: string;
  readonly until: number;
  left: number;
  /** Who a parcel is for, and by when. */
  readonly needs?: StockMove["needs"];
  readonly from?: string | null;
}
/** What each place holds once the visits under way have used theirs, the soonest to expire first, as a kit is used. */
function batchesOf(at: Standing): Batch[] {
  const batches = at.held
    .map((row): Batch => ({ place: row.place, until: dayOf(row.until), left: row.quantity }))
    .sort((a, b) => a.until - b.until);
  for (const { place: kit, quantity } of at.inUse) takeFrom(batches, kit, quantity, 0);
  return batches;
}
/** Takes from a place the soonest to expire of what is good on a day, as the server does; what was taken. */
function takeFrom(batches: readonly Batch[], from: string, quantity: number, goodOn: number): Batch[] {
  let short = quantity;
  return batches.flatMap((batch) => {
    if (batch.place !== from || batch.until < goodOn) return [];
    const left = Math.min(batch.left, short);
    batch.left -= left;
    short -= left;
    return left === 0 ? [] : [{ ...batch, left }];
  });
}
const total = <T>(rows: readonly T[], of: (row: T) => number) => rows.reduce((all, row) => all + of(row), 0);

/** Whether what is good past each day covers the visits from it: enough, as one good for a later visit is for a sooner. */
const covers = (batches: readonly Batch[], uses: readonly Use[]): boolean =>
  uses.every(({ day }) => {
    const from = dayOf(day);
    const wanted = total(uses, (each) => (dayOf(each.day) >= from ? each.quantity : 0));
    return total(batches, (each) => (each.until >= from ? each.left : 0)) >= wanted;
  });

/** Whether each visit has enough of what is there from a day and good to another, the soonest to expire used first. */
function isInTime(
  windows: readonly { readonly from: number; readonly until: number; readonly left: number }[],
  uses: readonly Use[],
): boolean {
  const open = windows.map((each) => ({ ...each })).sort((a, b) => a.until - b.until);
  return [...uses]
    .sort((a, b) => a.day.localeCompare(b.day))
    .every(({ day, quantity }) => {
      let short = quantity;
      for (const each of open.filter(({ from, until }) => from <= dayOf(day) && until >= dayOf(day))) {
        const taken = Math.min(each.left, short);
        each.left -= taken;
        short -= taken;
      }
      return short === 0;
    });
}

/** Every suggestion done, each from the lots the server would take; false where a place has too little of what is good. */
function done(at: Standing, moves: readonly StockMove[]) {
  const batches = batchesOf(at);
  const sent = moves.filter((move) => move.comingId === null && move.kind === "transfer");
  let isThere = true;
  // Those for what expires soon and the rest can go in either order: the hardest to please last.
  const parcels = [...sent]
    .sort((a, b) => dayOf(a.goodOn) - dayOf(b.goodOn))
    .flatMap((move) => {
      const taken = takeFrom(batches, move.from ?? "", move.amount, dayOf(move.goodOn));
      if (total(taken, ({ left }) => left) !== move.amount) isThere = false;
      return taken.map((batch) => ({ ...batch, place: move.to ?? "", needs: move.needs, from: move.from }));
    });
  const coming = at.coming.flatMap((each): Batch[] => {
    const soon = (each.soon ?? []).map(({ until, quantity }) => ({
      ...{ place: each.to, until: dayOf(until), left: quantity },
    }));
    return [...soon, { place: each.to, until: FAR, left: each.free - total(soon, ({ left }) => left) }];
  });
  return { isThere, left: batches, all: [...batches, ...parcels, ...coming] };
}

const RUNS = Array.from({ length: 3000 }, (_, seed) => {
  const at = randomWorld(seed);
  const moves = stockToSend(at);
  return { seed, at, moves, end: done(at, moves), waits: moves.filter(({ comingId }) => comingId === null) };
});

describe("on random stock, much of it to expire inside the weeks ahead", () => {
  it("is tried on every kind of answer", () => {
    const all = RUNS.flatMap(({ waits }) => waits);
    expect(all.filter(({ kind, goodOn }) => kind === "transfer" && goodOn !== null).length).toBeGreaterThan(500);
    expect(all.filter(({ kind, goodOn }) => kind === "transfer" && goodOn === null).length).toBeGreaterThan(500);
    expect(all.filter(({ kind }) => kind === "order").length).toBeGreaterThan(500);
  });

  it("offers nothing twice, nothing a visit under way uses, and nothing that will have expired", () => {
    for (const { seed, moves, end, waits } of RUNS) {
      expect(end.isThere, String(seed)).toBe(true);
      for (const { goodOn, day } of waits)
        if (goodOn !== null) expect(dayOf(day), String(seed)).toBeLessThanOrEqual(dayOf(goodOn));
      expect(new Set(moves.map(({ id }) => id)).size, String(seed)).toBe(moves.length);
    }
  });

  it("meets every visit with what is good that day, or orders for it", () => {
    for (const { seed, at, end, waits } of RUNS) {
      for (const city of CITIES) {
        const own = at.places.filter((each) => each.city === city);
        const ordered = total(waits, (move) =>
          move.kind === "order" && move.needs.some((need) => need.city === city) ? move.amount : 0,
        );
        const isOwn = (id: string) => own.some((each) => each.id === id);
        const isHubs = (id: string) => id === "hub-north" && city === "Agra";
        const here = end.all.filter(
          (batch) =>
            isOwn(batch.place) ||
            isHubs(batch.place) ||
            (batch.place === "" && batch.needs?.some((need) => need.city === city)),
        );
        const uses = at.uses.filter((each) => each.city === city);
        const label = `${String(seed)} ${city}`;
        expect(covers([...here, { place: "", until: FAR, left: ordered }], uses), label).toBe(true);
        // What comes to the stockroom or the hub, or is ordered, is a kit's to have once it is there.
        const inRoom = here.filter((batch) => !batch.place.startsWith("kit"));
        for (const kit of own.filter(({ kind }) => kind === "kit")) {
          const has = [...here.filter((batch) => batch.place === kit.id), ...inRoom];
          const theirs = uses.filter((each) => each.technicianId === kit.id);
          expect(covers([...has, { place: "", until: FAR, left: ordered }], theirs), `${label} ${kit.id}`).toBe(true);
        }
      }
    }
  });

  it("shows each row by the first day a visit needs it, but for a rare world", () => {
    const late = RUNS.filter(({ at, end, waits }) =>
      CITIES.some((city) => {
        const isOwn = (id: string | null | undefined) =>
          at.places.some((each) => each.id === id && each.city === city) || (id === "hub-north" && city === "Agra");
        const shown = (needs: StockMove["needs"]) =>
          Math.min(FAR, ...needs.filter((need) => need.city === city).map(({ day }) => dayOf(day)));
        const windows = [
          // What leaves one of the city's places for another is the city's to use until it goes.
          ...end.all.flatMap(({ place: id, needs, from, until, left }) =>
            isOwn(id) || needs?.some((need) => need.city === city)
              ? [{ from: needs === undefined || isOwn(from) ? 0 : shown(needs), until, left }]
              : [],
          ),
          ...waits.flatMap(({ kind, needs, amount }) =>
            kind === "order" ? [{ from: shown(needs), until: FAR, left: amount }] : [],
          ),
        ];
        return !isInTime(
          windows,
          at.uses.filter((each) => each.city === city),
        );
      }),
    ).map(({ seed }) => seed);
    expect(late.length, late.join(" ")).toBeLessThanOrEqual(1);
  });

  it("orders nothing the warehouse has left that is good on the day, but for a bottle in a rare world", () => {
    // Where the lot sent expires sooner than the one counted on, that one is left, and offered at the next read.
    const beside = RUNS.filter(({ at, end, waits }) => {
      const left = (day: string | null) =>
        total(end.left, ({ place: id, until, left: units }) => (id === "central" && until >= dayOf(day) ? units : 0));
      return waits.some(({ kind, day }) => kind === "order" && left(day) >= at.size);
    });
    expect(beside.length).toBeLessThanOrEqual(1);
  });

  it("asks for nothing more once it is all done, but for a bottle in a rare world", () => {
    let asked = 0;
    let tried = 0;
    for (const { at, end, waits } of RUNS) {
      // A row for nobody named cannot be done, and what comes to a hub or the warehouse is still to be sent on.
      if (waits.some(({ to }) => to === null || to === "hub-north" || to === "central")) continue;
      tried += 1;
      const orders = waits.filter(({ kind }) => kind === "order");
      const next: Standing = {
        ...{ ...at, inUse: [] },
        held: end.all
          .filter(({ left }) => left > 0)
          .map(({ place: id, until, left }) => ({
            ...{ code: CODE, place: id, quantity: left },
            ...(until === FAR ? {} : { until: march(until) }),
          })),
        coming: orders.map((move, nth) => ({
          ...{ kind: "order", id: `o${String(nth)}`, code: CODE, to: move.to ?? "", from: "x" },
          ...{ quantity: move.amount, free: move.amount },
        })),
      };
      const isInside = ({ from }: StockMove) => (from ?? "").startsWith("room") || from === "hub-north";
      if (stockToSend(next).some((move) => move.comingId === null && !isInside(move))) asked += 1;
    }
    expect(tried).toBeGreaterThan(1500);
    expect(asked).toBeLessThanOrEqual(3);
  });
});
