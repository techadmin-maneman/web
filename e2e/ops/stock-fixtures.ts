// What the Stock page's browser tests share (stock*.e2e.ts): Stock opened with the API answering it, its views, the form
// that records a movement, and stock with a lot, a stockroom, or a technicians' tool, of its own.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import { answer, IMRAN, json, STOCK, type Answers, type OpsReply } from "./fixtures.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";

/** Nothing booked ahead uses stock. */
export const NO_DEMAND = { days: 28, demand: [], at_risk: [], kits_short: [] };

/** Stock as its fake answers it, on the fake's own day: a date in another year is written with its year. */
export async function open(page: Page, extra: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(`${STOCK.today}T06:30:00.000Z`);
  await answer(page, { "GET /api/stock": json(STOCK), "GET /api/stock/demand": json(NO_DEMAND), ...extra });
  await page.goto("/stock");
  await expect(page.getByRole("heading", { level: 1, name: stock.title })).toBeVisible();
}

/** Stock's views, tabs of their own on a desk with the navigation open; one opened by its tab. */
export const viewTabs = (page: Page) => page.getByRole("navigation", { name: stock.title, exact: true });
export const showView = (page: Page, name: string) => viewTabs(page).getByRole("link", { name, exact: true }).click();

export const posted = (page: Page, path: string, method = "POST") =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === method);

/** On hand's panel, and one of its rows by its name: an item's or a place's, and once open those beneath it. */
export const onHand = (page: Page) => page.getByRole("region", { name: stock.onHand });
export const heldRow = (page: Page, name: string) =>
  onHand(page)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name }) });
export const openRow = (page: Page, name: string) => onHand(page).getByRole("button", { name, exact: true }).click();
export const showBy = (page: Page, by: "item" | "place") =>
  page.getByRole("radio", { name: new RegExp(`^${stock.show[by]}`) }).click();

/** The form that records a movement, opened from the page's head. */
export async function recording(page: Page) {
  await page.getByRole("button", { name: stock.record.title }).click();
  return page.getByRole("dialog", { name: stock.record.title });
}

const LOT = { id: "lot-1", lot_code: "TS-0901", expires_on: "2027-10-31", quantity: 120 };
export const withLot = {
  ...STOCK,
  holdings: STOCK.holdings.map((holding) =>
    holding.consumable_code === "tape_strips" && holding.place_id === "central" ? { ...holding, lots: [LOT] } : holding,
  ),
};

export const ROOM = "e2e00000-0000-4000-8000-0000000000aa";
export const withRoom = {
  ...STOCK,
  places: [
    ...STOCK.places,
    {
      id: ROOM,
      kind: "stockroom",
      name: "Gurgaon stockroom",
      parent_id: "central",
      zone: "NCR",
      city: "Gurgaon",
      active: true,
      delivery_address: null,
    },
  ],
} satisfies OpsReply<"/api/stock">;

export const SENT = {
  consumable_code: "solvent",
  from: "central",
  to: ROOM,
  sent_at: "2027-09-20T06:00:00.000Z",
  sent_by: "ops@maneman.in",
};

/** Two transfers of solvent on their way to the stockroom. */
export const ON_THE_WAY = {
  ...withRoom,
  in_transit: [
    { ...SENT, id: "tr-1", quantity: 200 },
    { ...SENT, id: "tr-2", quantity: 50 },
  ],
} satisfies OpsReply<"/api/stock">;

export const CLIPPER = {
  code: "clipper",
  name: "Cordless clipper",
  unit: "piece",
  tool: true,
  sku: "piece",
  sku_size: 1,
  retired: false,
  hair_system: false,
  reorder_kit: null,
  reorder_central: null,
  reorder_store: null,
};
/** Three of the tool at the warehouse, and one on its way to Imran. */
export const withTool = {
  ...STOCK,
  consumables: [...STOCK.consumables, CLIPPER],
  holdings: [
    ...STOCK.holdings,
    {
      consumable_code: CLIPPER.code,
      place_id: "central",
      quantity: 3,
      low: false,
      counted_at: null,
      reserved: 0,
      lots: [],
    },
  ],
  in_transit: [
    {
      id: "tr-5",
      consumable_code: CLIPPER.code,
      quantity: 1,
      from: "central",
      to: IMRAN,
      sent_at: "2027-09-20T06:00:00.000Z",
      sent_by: "ops@maneman.in",
    },
  ],
} satisfies OpsReply<"/api/stock">;
