// Stock's On hand as its button's tests see it (stock-on-hand.e2e.ts): places low and out of two items and what each is to
// be sent, one the visits booked ask for; an item to order, one no supplier lists, and one below zero.

import type { Page } from "@playwright/test";
import { answer, CONSUMABLES, json, type Answers, type OpsReply } from "./fixtures.ts";
import { from, move, orderFrom, SALON, short, SHORT_STOCK, TO_SEND, TODAY } from "./stock-to-send-fixtures.ts";

type Reply = OpsReply<"/api/stock/to-send">;
type Move = Reply["moves"][number];
type Places = Parameters<typeof move>[1];

const LEVELS: Record<string, { kit?: number; central?: number; store?: number }> = {
  glue: { kit: 20, central: 400 },
  solvent: { kit: 100, store: 1000 },
  tape: { kit: 5 },
};
/** What each place holds, by item: the warehouse, two stockrooms, and the technicians' kits. */
const HELD: Record<string, Partial<Record<Places, number>>> = {
  glue: { central: 1800, gurgaon: 200, deepak: 20, imran: 0, karan: 10, nitin: 0, rohit: 120, vivek: 0 },
  solvent: {
    central: 6000,
    delhi: 500,
    gurgaon: 2500,
    deepak: 400,
    imran: 300,
    karan: 350,
    nitin: 0,
    rohit: 60,
    vivek: 0,
  },
  tape: { central: 620, deepak: 40, imran: 30, karan: 60, nitin: 6, rohit: 3, vivek: -4 },
  shampoo: { central: 400, gurgaon: 60, deepak: 2 },
  primer: { central: 240, imran: 5 },
  active: { central: 5 },
  signature: { deepak: 1 },
};
const kindOf = (id: string) => SHORT_STOCK.places.find((place) => place.id === id)?.kind;
const levelOf = (code: string, id: string): number | null => {
  const { kit, central, store } = LEVELS[code] ?? {};
  return { kit, warehouse: central, hub: store, stockroom: store }[kindOf(id) ?? "kit"] ?? null;
};

export const LOW_STOCK = {
  ...SHORT_STOCK,
  consumables: SHORT_STOCK.consumables.map((item) => ({
    ...item,
    reorder_kit: LEVELS[item.code]?.kit ?? null,
    reorder_central: LEVELS[item.code]?.central ?? null,
    reorder_store: LEVELS[item.code]?.store ?? null,
  })),
  holdings: Object.entries(HELD).flatMap(([code, held]) =>
    Object.entries(held).map(([place_id, quantity]) => {
      const level = levelOf(code, place_id);
      return {
        consumable_code: code,
        place_id,
        quantity,
        low: level !== null && quantity <= level,
        counted_at: quantity === 0 ? null : "2027-09-18T06:00:00.000Z",
        reserved: 0,
        free: quantity,
        lots: [],
      };
    }),
  ),
} satisfies OpsReply<"/api/stock">;

const refill = (code: string, to: Places, ...moves: Move[]): Reply["refills"][number] => ({
  place_id: to,
  consumable_code: code,
  moves,
});
/** From the warehouse, to lift a place above its level. */
const lift = (code: string, to: Places, amount: number, there: number): Reply["refills"][number] =>
  refill(code, to, move(code, to, amount, null, from("central", there, null)));

/** For the visits booked, from Delhi's stockroom. */
const ROHITS = move("solvent", "rohit", 500, "2027-09-22", from("delhi", 500, short(60, 120)));

export const REFILLS = {
  ...TO_SEND,
  refills: [
    ...(["deepak", "imran", "karan", "nitin", "vivek"] as const).map((kit) => lift("glue", kit, 100, 1800)),
    lift("solvent", "delhi", 1000, 6000),
    refill("solvent", "rohit", ROHITS),
    ...(["nitin", "vivek"] as const).map((kit) => lift("solvent", kit, 500, 6000)),
    // Held below zero, which a count puts right: no button.
    lift("tape", "vivek", 6, 620),
    // One place has some of it, and the rest is ordered.
    refill(
      "tape",
      "rohit",
      move("tape", "rohit", 2, null, from("central", 2, null)),
      move("tape", "delhi", 10, null, orderFrom(SALON, 14, null)),
    ),
    refill("conditioner", "central", move("conditioner", "central", 100, null, orderFrom(SALON, 7, null))),
    refill("knot", "central", move("knot", "central", 60, null, orderFrom(null, null, null))),
  ],
} satisfies Reply;

/** On hand opened on the fake's own day, with the costs or without. */
export async function openLow(page: Page, extra: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(`${TODAY}T06:30:00.000Z`);
  const [cost] = CONSUMABLES.consumables;
  const consumables = LOW_STOCK.consumables.map(({ code, sku_size }) => ({
    ...cost,
    code,
    sku_size,
    sku_cost: 45_000,
  }));
  await answer(page, {
    "GET /api/stock": json(LOW_STOCK),
    "GET /api/stock/to-send": json(REFILLS),
    "GET /api/consumables": json({ ...CONSUMABLES, consumables }),
    ...extra,
  });
  await page.goto("/stock/on-hand");
}
