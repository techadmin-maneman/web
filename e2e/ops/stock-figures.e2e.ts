// Above Stock's On hand, its value at cost, for those who may read unit costs; and Stock's views in the trail. Every name
// and number here is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, CONSUMABLES, json, STOCK, type Answers, type OpsReply } from "./fixtures.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { roundRupees } from "../../packages/web-kit/money.ts";
import { heldRow, NOTHING_TO_SEND, onHand } from "./stock-fixtures.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { shell } from "../../apps/ops/src/content.ts";
import { rolesOf } from "./fixtures/whoami.ts";

const words = stock.figures;

/** Someone who may run Stock but not read unit costs: every call but the items' own read. */
const NO_COSTS = json({
  signed_in_as: "ops@localhost",
  sign_out: null,
  staff: {
    enforced: true,
    listed: true,
    roles: rolesOf([{ department: "operations", level: "manage", geography: "national", place: null }]),
    may_call: Object.keys(ROUTE_NEEDS).filter((call) => call !== "GET /api/consumables"),
  },
  cities: ["Gurgaon"],
  every_city: true,
} satisfies OpsReply<"/api/whoami">);

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/stock": json(STOCK),
    "GET /api/stock/to-send": json(NOTHING_TO_SEND),
    "GET /api/consumables": json(CONSUMABLES),
    ...extra,
  });
  await page.goto("/stock/on-hand");
  await expect(page.getByRole("heading", { level: 1, name: stock.title })).toBeVisible();
}

/** A figure's tile, by its name. */
const tile = (page: Page, name: string) => page.getByText(name, { exact: true }).locator("..");

test("says the stock's value at cost, over the table's own total", async ({ page }) => {
  await open(page);
  const value = STOCK.holdings.reduce((sum, holding) => {
    const item = CONSUMABLES.consumables.find((each) => each.code === holding.consumable_code);
    return item === undefined ? sum : sum + (Math.max(holding.quantity, 0) * item.sku_cost) / item.sku_size;
  }, 0);
  await expect(tile(page, words.value)).toContainText(roundRupees(value));
  await expect(tile(page, words.value)).toContainText(words.atCost);
  const total = heldRow(page, "Total").getByRole("cell").nth(-2);
  await expect(tile(page, words.value)).toContainText((await total.textContent()) ?? "none");
  expect(await axeViolations(page)).toEqual([]);
});

test("shows the stock's value to nobody who may not read unit costs, and reads none for them", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/consumables") asked.push(request.url());
  });
  await open(page, { "GET /api/whoami": NO_COSTS });
  await expect(heldRow(page, "Tape strips")).toBeVisible();
  await expect(page.getByText(words.value, { exact: true })).toHaveCount(0);
  await expect(onHand(page).getByRole("columnheader", { name: stock.columns.value })).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("says where the costs did not load, rather than waiting on them", async ({ page }) => {
  await open(page, { "GET /api/consumables": (route) => route.abort() });
  await expect(tile(page, words.value)).toContainText(words.unread);
  await expect(heldRow(page, "Tape strips").getByRole("cell").nth(-2)).toHaveText("—None");
});

test("stands a view of Stock's beneath Stock in the trail, as the redesign's Inventory / Stock / Expiring", async ({
  page,
}) => {
  await open(page);
  await page.goto("/stock/expiring");
  const trail = page.getByRole("navigation", { name: shell.crumbs });
  await expect(trail).toContainText(shell.nav.inventory);
  await expect(trail.getByRole("link", { name: stock.title })).toHaveAttribute("href", "/stock");
  await expect(trail).toContainText(stock.views.names.expiring);
});
