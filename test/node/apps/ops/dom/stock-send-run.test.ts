// A press of the drawer of "To send" (apps/ops/src/stock/send-run.ts): what each call says of those sent beside it, so
// the server can tell the press's own from another screen's, and what a line left over says when it is pressed again.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Stock } from "../../../../../apps/ops/src/api.ts";
import { lineOf, type Line, type Pieces } from "../../../../../apps/ops/src/stock/send-lines.ts";
import { sendLines, type Ran } from "../../../../../apps/ops/src/stock/send-run.ts";
import type { Move } from "../../../../../apps/ops/src/stock/to-send.ts";

const LISTED = "2031-03-10T05:00:00.000Z";
const AGRA = { id: "agra", name: "Agra stockroom" };
const DEPOT = { id: "central", name: "National warehouse" };
const KIT = { id: "kit", name: "Rohan Pillai" };
const STOCK = {
  consumables: ["glue", "tape"].map((code) => ({ code, name: code, unit: "ml", sku: "bottle", sku_size: 100 })),
  places: [DEPOT, AGRA, { ...KIT, kind: "kit" }],
  other_places: [],
  holdings: [],
} as unknown as Stock;
const NO_PIECES: Pieces = new Map();

const row = (id: string, change: Partial<Move> = {}): Line =>
  lineOf(
    STOCK,
    {
      id,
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
    },
    LISTED,
  );

/** The API, answering each write in turn, out of reach once they run out; nothing can be read again. */
function answering(...writes: (() => Response)[]): { from?: string; sent_with: number; listed_at: string }[] {
  const sent: { from?: string; sent_with: number; listed_at: string }[] = [];
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Promise.reject(new TypeError("Failed to fetch"));
    sent.push(JSON.parse(init.body as string) as (typeof sent)[number]);
    const next = writes.shift();
    return next === undefined ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(next());
  });
  return sent;
}
const done = () => new Response(null, { status: 204 });
const press = (lines: readonly Line[]): Promise<Ran> =>
  sendLines(STOCK, lines, NO_PIECES, () => Promise.resolve({ ok: false, status: 0, requestId: null }));

beforeEach(() => {
  vi.stubGlobal("document", { activeElement: null, querySelector: () => null });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a press of Send", () => {
  it("says how many of its own went before to the same place with the same item, and counts no other", async () => {
    const sent = answering(done, done, done, done);
    const ran = await press([
      row("1"),
      row("2", { from: DEPOT }),
      row("3", { consumable_code: "tape" }),
      row("4", { to: AGRA, from: DEPOT }),
    ]);
    expect(ran.gone).toHaveLength(4);
    expect(sent.map(({ sent_with }) => sent_with).sort()).toEqual([0, 0, 0, 1]);
    expect(sent.find(({ sent_with }) => sent_with === 1)).toMatchObject({ from: "central", to: "kit" });
  });

  it("keeps that count on a row left over, for when it is pressed again", async () => {
    answering(done);
    const { gone, left, stopped } = await press([row("1"), row("2", { from: DEPOT })]);
    expect([gone.length, stopped?.code]).toEqual([1, "unconfirmed"]);
    expect(left).toMatchObject([{ key: "2", listedAt: LISTED, sentWith: 1 }]);
    const again = answering(done);
    expect((await press(left)).left).toEqual([]);
    expect(again).toMatchObject([{ from: "central", listed_at: LISTED, sent_with: 1 }]);
  });
});
