// Stock's "To send" list (apps/ops/src/stock/to-send.ts): which rows still wait, which are late, and how each is worded.

import { afterEach, describe, expect, it, vi } from "vitest";
import { stockToSend as copy } from "../../../../../apps/ops/src/content/stock-to-send.ts";
import {
  byItem,
  canDo,
  comesTooLate,
  countsOf,
  isLate,
  openFirst,
  type Move,
} from "../../../../../apps/ops/src/stock/to-send.ts";
import { dayWord } from "../../../../../apps/ops/src/stock/to-send-parts.tsx";

const TODAY = "2031-03-10";
const move = (change: Partial<Move> = {}): Move => ({
  id: "glue/a/b",
  consumable_code: "glue",
  kind: "transfer",
  from: { id: "a", name: "Agra stockroom" },
  supplier: null,
  to: { id: "b", name: "Bhopal stockroom" },
  amount: 100,
  there: 200,
  needed_on: TODAY,
  need: { of: "place", city: "Bhopal", has: 10, uses: 90 },
  lead_days: null,
  good_on: null,
  sent: null,
  order: null,
  kept_back: null,
  ...change,
});
const sent = { transfer_id: "t", at: "2031-03-05T05:30:00.000Z", by: "asha@example.com" };
const order = (expected_on: string | null) =>
  move({
    kind: "order",
    from: null,
    order: { id: "o", number: 1, state: "sent", expected_on, drafted_by: "x", drafted_at: "2031-03-01T06:00:00.000Z" },
  });
const plain = (words: string) => words.replaceAll("\u00a0", " ");

describe("what still waits", () => {
  it("counts what no supplier lists apart, and what is on its way apart from both", () => {
    const listed = { id: "s", name: "Example Supplies" };
    const toOrder = move({ kind: "order", from: null, supplier: listed });
    const nobody = move({ kind: "order", from: null });
    const counts = countsOf([move(), toOrder, nobody, move({ sent }), order(null)]);
    expect(counts).toEqual({ transfer: 1, order: 1, unlisted: 1, way: 2 });
    expect(plain(copy.counts(counts))).toBe("1 to transfer · 1 to order · 1 with no supplier · 2 on their way");
    expect([toOrder, nobody].map(canDo)).toEqual([true, false]);
  });
});

describe("the day it is needed", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Its column is narrower than a day with its year, and a value held whole is then broken inside a figure.
  it("lets only the year of another year go to a line of its own", () => {
    vi.useFakeTimers({ now: new Date("2030-12-28T06:00:00.000Z") });
    expect(dayWord("2031-01-03", "2030-12-28")).toBe("Fri\u00a03\u00a0Jan 2031");
    expect(dayWord("2030-12-31", "2030-12-28")).toBe("Tue\u00a031\u00a0Dec");
  });
});

describe("what is late", () => {
  it("is a transfer sent before today whose day has come, and an order past its day", () => {
    expect(isLate(move({ sent }), "2031-03-05", TODAY)).toBe(true);
    expect(isLate(move({ sent }), TODAY, TODAY)).toBe(false);
    expect(isLate(move({ sent, needed_on: "2031-03-11" }), "2031-03-05", TODAY)).toBe(false);
    expect([order("2031-03-09"), order(TODAY), order(null)].map((each) => isLate(each, null, TODAY))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("is no order that has not been sent yet", () => {
    const unsent = (state: "drafted" | "approved") => {
      const late = order("2031-03-09");
      return isLate({ ...late, order: late.order && { ...late.order, state } }, null, TODAY);
    };
    expect([unsent("drafted"), unsent("approved")]).toEqual([false, false]);
  });

  it("is an order whose supplier takes longer than there is", () => {
    const takes = (lead_days: number) => comesTooLate(move({ lead_days, needed_on: "2031-03-20" }), TODAY);
    expect([takes(10), takes(11)]).toEqual([false, true]);
  });
});

describe("the items", () => {
  it("come the soonest needed first, what nobody is short of last, those of the next days open", () => {
    const items = byItem([
      move({ consumable_code: "tape", needed_on: null }),
      move({ consumable_code: "wipes", needed_on: "2031-03-18" }),
      move({ needed_on: "2031-03-12" }),
      move({ needed_on: TODAY }),
    ]);
    expect(items.map(({ code, first }) => [code, first])).toEqual([
      ["glue", TODAY],
      ["wipes", "2031-03-18"],
      ["tape", null],
    ]);
    expect(items[0]?.moves.map((each) => each.needed_on)).toEqual([TODAY, "2031-03-12"]);
    expect(openFirst(items, TODAY, 7)).toEqual(["glue"]);
  });
});

describe("a row's words", () => {
  const glue = { unit: "ml", sku: "bottle", sku_size: 100 };

  it("say what is there and what is left, in bottles, or in ml where one is open", () => {
    expect(plain(copy.there(200, 100, glue))).toBe("2 bottles there, 1 left");
    expect(plain(copy.there(100, 100, glue))).toBe("1 bottle there, 0 left");
    expect(plain(copy.there(250, 100, glue))).toBe("250 ml there, 150 left");
  });

  it("say what is held of what visits need, a city's by its name", () => {
    expect(plain(copy.has({ has: 10, uses: 90 }, null, glue))).toBe("Has 10 of 90 ml needed");
    expect(plain(copy.has({ has: 230, uses: 520 }, "Bhopal", glue))).toBe("Bhopal has 230 of 520 ml needed");
  });

  it("say how far ahead there is enough", () => {
    expect(plain(copy.enough(1, 28))).toBe("1 item has enough for the next 4 weeks");
    expect(plain(copy.none(10))).toBe("Nothing to send or order for the next 10 days.");
  });
});
