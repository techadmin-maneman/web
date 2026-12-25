// What the drawer of "To send" holds (apps/ops/src/stock/send-lines.ts): its parcels, the pieces a hair patch's line
// sends, where it could come from, and what a refused line asks once the list is read again.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Stock, StockToSend } from "../../../../../apps/ops/src/api.ts";
import { purchasing } from "../../../../../apps/ops/src/content/purchasing.ts";
import { stock as stockWords } from "../../../../../apps/ops/src/content/stock.ts";
import { stockToSend as copy } from "../../../../../apps/ops/src/content/stock-to-send.ts";
import {
  isReady,
  labelsBy,
  lineOf,
  parcelsOf,
  refusedLine,
  sourcesOf,
  unitsOf,
  withUnits,
  type Line,
  type Pieces,
} from "../../../../../apps/ops/src/stock/send-lines.ts";
import type { Move } from "../../../../../apps/ops/src/stock/to-send.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2031-03-10T06:30:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const LISTED = "2031-03-10T05:00:00.000Z";
const AGAIN = "2031-03-10T06:10:00.000Z";
const place = (id: string, name: string) => ({ id, name });
const AGRA = place("agra", "Agra stockroom");
const DEPOT = place("central", "National warehouse");
const KIT = place("kit", "Rohan Pillai");

const holding = (place_id: string, quantity: number, kept = 0) => ({
  consumable_code: "glue",
  place_id,
  quantity,
  free: quantity - kept,
  lots: [],
});
const STOCK = {
  consumables: [{ code: "glue", name: "Bonding glue", unit: "ml", sku: "bottle", sku_size: 100, hair_system: false }],
  places: [DEPOT, AGRA, KIT],
  other_places: [],
  holdings: [holding("central", 500), holding("agra", 200, 100), holding("kit", 300)],
} as unknown as Stock;

const move = (change: Partial<Move> = {}): Move => ({
  id: "1",
  consumable_code: "glue",
  kind: "transfer",
  from: AGRA,
  supplier: null,
  to: KIT,
  amount: 100,
  there: 200,
  needed_on: "2031-03-11",
  need: null,
  lead_days: null,
  good_on: null,
  sent: null,
  order: null,
  kept_back: null,
  ...change,
});
const line = (change: Partial<Move> = {}) => lineOf(STOCK, move(change), LISTED);
const listing = (...moves: Move[]) => ({ read_at: AGAIN, moves, refills: [] }) as unknown as StockToSend;
const plain = (words: string | null) => words?.replaceAll("\u00a0", " ");
const refuse = (failure: { code: string; fields?: string[] }, list: StockToSend | null, of = line()) =>
  refusedLine(STOCK, of, failure, { list, others: [], pieces: null, labels: [] });

describe("a line", () => {
  it("asks whole SKUs, at least one, and is ready once it has a number and a place", () => {
    expect([line().skus, line({ amount: 250 }).skus, line({ amount: 0 }).skus]).toEqual(["1", "3", "1"]);
    expect(unitsOf(STOCK, { ...line(), skus: " 4 " })).toBe(400);
    const typed = ["", "0", "1.5", "two", "2"].map((skus) => isReady(STOCK, { ...line(), skus }));
    expect(typed).toEqual([false, false, false, false, true]);
    expect(isReady(STOCK, line({ to: null }))).toBe(false);
  });

  it("is in one parcel with those from the same place to the same place, an order with its supplier's", () => {
    const supplier = place("s", "Example Supplies");
    const order = { kind: "order" as const, from: null, supplier, to: AGRA };
    const parcels = parcelsOf([line(), line({ ...order, id: "2" }), line({ id: "3" }), line({ ...order, id: "4" })]);
    expect(parcels.map((parcel) => parcel.map(({ key }) => key))).toEqual([
      ["1", "3"],
      ["2", "4"],
    ]);
  });

  it("could come from each place with enough that is free to send, never where it goes", () => {
    const from = (skus: string, records = true) =>
      sourcesOf(STOCK, { ...line(), skus }, () => records).map(({ id }) => id);
    expect(from("1")).toEqual(["central", "agra"]);
    // The one it leaves now stays, for its own figure to say it is short.
    expect(from("5")).toEqual(["central", "agra"]);
    expect(from("1", false)).toEqual(["agra"]);
    expect(sourcesOf(STOCK, line({ from: DEPOT, to: null, amount: 200 }), () => true).map(({ id }) => id)).toEqual([
      "central",
      "kit",
    ]);
  });

  it("could not come from a place whose stock expires before the last day it is needed", () => {
    const lots = [{ id: "l", lot_code: "SOON", expires_on: "2031-03-12", quantity: 450, free: 450 }];
    const soon = {
      ...STOCK,
      today: "2031-03-10",
      holdings: [{ ...holding("central", 500), lots }],
    } as unknown as Stock;
    const from = (good_on: string | null) => sourcesOf(soon, line({ good_on }), () => true).map(({ id }) => id);
    expect(from("2031-03-12")).toEqual(["central", "agra"]);
    expect(from(null)).toEqual(["central", "agra"]);
    expect(from("2031-03-13")).toEqual(["agra"]);
    // What of the lot is kept is not free to begin with, so it is not taken off again.
    const kept = {
      ...soon,
      holdings: [{ ...holding("central", 500, 400), lots: lots.map((lot) => ({ ...lot, quantity: 400, free: 0 })) }],
    } as unknown as Stock;
    expect(sourcesOf(kept, line({ good_on: "2031-03-13" }), () => true).map(({ id }) => id)).toContain("central");
  });
});

describe("a hair patch's pieces", () => {
  const unit = (code: string, expires_on: string | null, kept = false) => ({
    code,
    lot_code: null,
    expires_on,
    labelled_at: LISTED,
    kept,
  });
  const units = [unit("D", null), unit("C", "2032-01-01"), unit("A", "2031-06-01", true), unit("B", "2031-06-01")];
  const pieces: Pieces = new Map([["agra", [{ consumable_code: "patch", units, unlabelled: 2 }]]]);
  const patch = (skus: string) => ({ ...line({ consumable_code: "patch" }), skus });
  const labels = (...lines: Line[]) => [...labelsBy(STOCK, lines, pieces).values()];

  it("are never ones that expire before the last day they are needed", () => {
    const patch = (good_on: string) => ({ ...line({ consumable_code: "patch", good_on }), skus: "1" });
    expect(labels(patch("2031-06-01"))).toEqual([["B"]]);
    expect(labels(patch("2031-06-02"))).toEqual([["C"]]);
  });

  it("are those soonest to expire, never one kept, and by number where too few have labels", () => {
    expect(labels(patch("1"))).toEqual([["B"]]);
    expect(labels(patch("3"))).toEqual([["B", "C", "D"]]);
    expect(labels(patch("4"))).toEqual([[]]);
    expect(labels({ ...patch("1"), move: move({ consumable_code: "patch", from: DEPOT }) })).toEqual([[]]);
  });

  it("are never the same for two lines, one chosen on another line left to it", () => {
    expect(labels({ ...patch("1"), key: "one" }, { ...patch("2"), key: "two" })).toEqual([["B"], ["C", "D"]]);
    expect(labels({ ...patch("1"), key: "one" }, { ...withUnits(patch("1"), ["B"]), key: "two" })).toEqual([
      ["C"],
      ["B"],
    ]);
  });

  it("chosen by hand are as many as the line sends, and none leaves it not ready", () => {
    const chosen = withUnits(patch("1"), ["D", "C"]);
    expect([chosen.skus, labels(chosen)]).toEqual(["2", [["D", "C"]]]);
    expect(isReady(STOCK, withUnits(patch("1"), []))).toBe(false);
  });

  const NOT_HERE = { code: "invalid_request", fields: ["units"] };
  /** `of` refused, sent with `sent`, where only `left` are still there. */
  const refusedNow = (of: Line, sent: string[], left: string[], ...others: Line[]) => {
    const here = units.filter(({ code }) => left.includes(code));
    const read: Pieces = new Map([["agra", [{ consumable_code: "patch", units: here, unlabelled: 0 }]]]);
    const again = move({ id: "9", consumable_code: "patch" });
    return refusedLine(STOCK, of, NOT_HERE, { list: listing(again), pieces: read, labels: sent, others });
  };

  it("scanned stay, with why, where one is not there", () => {
    const chosen = withUnits(patch("1"), ["D"]);
    expect(refusedNow(chosen, ["D"], ["B", "C"])).toEqual({ ...chosen, refused: stockWords.errors.units });
    expect(refuse(NOT_HERE, listing(), chosen).refused).toBe(stockWords.errors.units);
  });

  it("picked for the person and gone meanwhile are followed by the next, never one of another line's", () => {
    const next = refusedNow(patch("2"), ["B", "C"], ["C", "D"]);
    expect(next).toMatchObject({ units: ["C", "D"], skus: "2", scanned: [], refused: copy.pieceGone(["B"], ["D"]) });
    expect(plain(next.refused)).toBe("B has gone. Now D.");
    // Taking one off by its bin leaves the rest as picked, not scanned.
    const left = withUnits(patch("2"), ["B"], ["B", "C"]);
    expect(refusedNow(left, ["B"], ["C", "D"])).toMatchObject({ units: ["C"], refused: copy.pieceGone(["B"], ["C"]) });
    const other = withUnits({ ...patch("1"), key: "two" }, ["C"]);
    expect(refusedNow(patch("1"), ["B"], ["C", "D"], other).units).toEqual(["D"]);
  });

  it("with none to follow them are said to have gone, and what is left goes by number", () => {
    expect(refusedNow(patch("1"), ["B"], [])).toMatchObject({
      units: null,
      skus: "1",
      refused: copy.pieceGone(["B"], []),
    });
  });
});

describe("a line refused", () => {
  const sent = (at: string, by = "asha.menon@example.com") => move({ id: "t", sent: { transfer_id: "t", at, by } });
  const MET = { code: "already_sent" };
  const SHORT = { code: "invalid_request", fields: ["quantity.held"] };

  it("says who met the need and when, and asks what is left of it", () => {
    const early = sent("2031-03-10T04:00:00.000Z", "neha.kapoor@example.com");
    const over = refuse(MET, listing(early, sent("2031-03-10T06:00:00.000Z")));
    expect(plain(over.refused)).toBe("Asha Menon sent this on Mon 10 Mar, 11:30 am.");
    expect(over.over).toBe(true);
    const left = refuse(MET, listing(sent("2031-03-10T06:00:00.000Z"), move({ id: "9", amount: 200, from: DEPOT })));
    expect(left).toMatchObject({ over: false, skus: "2", listedAt: AGAIN, move: { id: "9", from: DEPOT } });
    expect(refuse(MET, listing()).refused).toBe(copy.already_sent);
  });

  it("goes on to the next place where its own has run out, or to a supplier", () => {
    const next = refuse(SHORT, listing(move({ id: "9", from: DEPOT })));
    expect(plain(next.refused)).toBe("Agra stockroom has run out. Now from National warehouse.");
    expect(next).toMatchObject({ move: { from: DEPOT }, listedAt: AGAIN, over: false });
    const supplier = place("s", "Example Supplies");
    const order = refuse(SHORT, listing(move({ id: "9", kind: "order", from: null, supplier })));
    expect(plain(order.refused)).toBe("Agra stockroom has run out. Now from Example Supplies.");
    const none = refuse(SHORT, listing());
    expect([plain(none.refused), none.over]).toEqual(["Agra stockroom has run out.", true]);
  });

  it("keeps the figure typed where its place still has some, and never takes another line's move", () => {
    const many = { ...line(), skus: "9" };
    const same = refuse(SHORT, listing(move({ id: "9" })), many);
    expect(same).toMatchObject({ skus: "9", refused: stockWords.errors.held, over: false });
    const others = [lineOf(STOCK, move({ id: "2", from: DEPOT }), LISTED)];
    const now = (...moves: Move[]) => ({ list: listing(...moves), others, pieces: null, labels: [] });
    const taken = refusedLine(STOCK, line(), SHORT, now(move({ id: "9", from: DEPOT })));
    expect(taken.over).toBe(true);
    // Two are asked of the same place: one is the other line's, and one is left.
    const second = refusedLine(
      STOCK,
      line(),
      SHORT,
      now(move({ id: "9", from: DEPOT }), move({ id: "9/1", from: DEPOT })),
    );
    expect(second).toMatchObject({ over: false, move: { id: "9/1" } });
  });

  it("each keeps its own amount where two of the same ends are refused", () => {
    const [one, other] = [move({ id: "g", amount: 100 }), move({ id: "g/1", amount: 300 })];
    const lines = [one, other].map((each) => lineOf(STOCK, each, LISTED));
    const left = lines.map((each) =>
      refusedLine(STOCK, each, MET, {
        ...{ list: listing(one, other), pieces: null, labels: [] },
        others: lines.filter((beside) => beside !== each),
      }),
    );
    expect(left.map(({ move: { id }, skus }) => [id, skus])).toEqual([
      ["g", "1"],
      ["g/1", "3"],
    ]);
  });

  it("stays as it was with why alone, for any other refusal or where the list did not come", () => {
    expect(refuse(SHORT, null)).toMatchObject({ over: false, refused: stockWords.errors.held, listedAt: LISTED });
    expect(refuse(MET, null).refused).toBe(copy.already_sent);
    const order = line({ kind: "order", from: null, supplier: place("s", "Example Supplies"), to: AGRA });
    const words = (field: string) => refuse({ code: "invalid_request", fields: [field] }, listing(), order).refused;
    expect(words("lines.0.unit_price")).toBe(copy.unpriced);
    expect(words("delivery_place_id")).toBe(purchasing.draft.noAddress(AGRA.name));
  });
});
