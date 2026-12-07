// What the Stock page's browser tests share (stock*.e2e.ts): Stock opened with the API answering it, its views, the form
// that records a movement, and stock with a lot, or a stockroom, of its own.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import { answer, json, STOCK, type Answers, type OpsReply } from "./fixtures.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";

/** Nothing booked ahead uses stock. */
export const NO_DEMAND = { days: 28, demand: [], at_risk: [], kits_short: [] };

export async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/stock": json(STOCK), "GET /api/stock/demand": json(NO_DEMAND), ...extra });
  await page.goto("/stock");
  await expect(page.getByRole("heading", { level: 1, name: stock.title })).toBeVisible();
}

/** Stock's views, tabs of their own on a desk with the navigation open; one opened by its tab. */
export const viewTabs = (page: Page) => page.getByRole("navigation", { name: stock.title, exact: true });
export const showView = (page: Page, name: string) => viewTabs(page).getByRole("link", { name, exact: true }).click();

export const posted = (page: Page, path: string, method = "POST") =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === method);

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
    },
  ],
} satisfies OpsReply<"/api/stock">;
