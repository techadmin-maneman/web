// What fills a panel to its edge turns the panel's round corners with it: a table's heads and a phone's rows, under a
// panel whose title is hidden, as the page says it already. A button at its foot keeps its own four corners.

import type { Locator } from "@playwright/test";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { states, tables } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD } from "./clients-fixtures.ts";
import { answer, CLIENT, fails, json, RECORD } from "./fixtures.ts";
import { KITS } from "./fixtures/kits.ts";
import { onHand, open as openStock, showView, withLot } from "./stock-fixtures.ts";
import { open as openTasks } from "./tasks-fixtures.ts";

const cornersOf = (box: Locator) =>
  box.evaluate((each) => {
    const look = getComputedStyle(each);
    return [
      look.borderTopLeftRadius,
      look.borderTopRightRadius,
      look.borderBottomRightRadius,
      look.borderBottomLeftRadius,
    ];
  });

const SQUARE = ["0px", "0px", "0px", "0px"];

for (const [name, width] of [
  ["a table's heads", 1440],
  ["a phone's rows", 390],
] as const) {
  test(`${name} stay inside the panel's round corners`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openTasks(page);
    const panel = page.getByRole("main").locator("[data-panel]").first();
    await expect(panel.locator("th, li").first()).toBeVisible();
    const square = await panel.evaluate((box) => {
      const edge = box.getBoundingClientRect();
      const filled = [...box.querySelectorAll("*")].filter(
        (each) => !getComputedStyle(each).backgroundColor.endsWith(", 0)"),
      );
      return filled
        .filter((each) => {
          const at = each.getBoundingClientRect();
          return at.width > 0 && at.top - edge.top < 4 && at.left - edge.left < 4;
        })
        .map((each) => ({ tag: each.tagName, corner: parseFloat(getComputedStyle(each).borderTopLeftRadius) }));
    });
    expect(square.length).toBeGreaterThan(0);
    expect(square.filter(({ corner }) => corner < 10)).toEqual([]);
  });
}

test("a failed panel's Try again keeps its own four corners", async ({ page }) => {
  await openClient(page, `/clients/${CLIENT.id}`, {
    [READ_RECORD]: json({ ...RECORD, is_lead: true }),
    "GET /api/leads/{id}": fails(500, "internal_error"),
  });
  await page.getByRole("link", { name: /^Follow-up/u }).click();
  const again = page.locator("[data-panel]").getByRole("button", { name: states.retry });
  await expect(again).toBeVisible();
  const corners = await cornersOf(again);
  expect(new Set(corners).size).toBe(1);
});

test("a list a phone's row opens to is square, wherever its row stands, and turns the panel's corners last", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStock(page);
  const held = onHand(page);
  for (const at of ["Solvent", "Tape strips"]) {
    const row = held.getByRole("button", { name: new RegExp(`^${at}`, "u") }).first();
    await row.click();
    const within = held.locator("li > ul");
    await expect(within).toHaveCount(1);
    expect(await cornersOf(within), at).toEqual(SQUARE);
    await row.click();
  }

  // Nothing follows the templates in their panel, so the last one opened stands in its lower corners.
  await answer(page, { "GET /api/kit-templates": json(KITS) });
  await page.goto("/kit-templates");
  const template = KITS.templates.at(-1)?.name ?? "";
  await page.getByRole("button", { name: new RegExp(`^${template}`, "u") }).click();
  const last = page.getByRole("main").locator("li:last-child > ul");
  await expect(last).toBeVisible();
  const [left, right, lowerRight, lowerLeft] = await cornersOf(last);
  expect([left, right]).toEqual(["0px", "0px"]);
  const outer = await cornersOf(last.locator("xpath=ancestor::ul[1]"));
  expect([lowerRight, lowerLeft]).toEqual(outer.slice(2));
});

test("the bar of chosen rows runs straight from edge to edge of its panel", async ({ page }) => {
  await openStock(page, { "GET /api/stock": json(withLot) });
  await showView(page, stock.views.names.labels);
  const labels = page.getByRole("region", { name: stockLabels.title });
  await labels.getByRole("checkbox").last().check();
  const bar = labels.getByRole("group", { name: tables.chosen(1) });
  await expect(bar).toBeVisible();
  expect(await cornersOf(bar)).toEqual(SQUARE);
});
