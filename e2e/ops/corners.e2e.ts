// What fills a panel to its edge turns the panel's round corners with it: a table's heads and a phone's rows, under a
// panel whose title is hidden, as the page says it already. A button at its foot keeps its own four corners, and a rule
// runs unbroken from edge to edge.

import type { Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { library } from "../../apps/ops/src/content/library.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { states, tables } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { openClient, openTasks as clientTasks, READ_RECORD } from "./clients-fixtures.ts";
import { answer, CLIENT, fails, json, RECORD, TASKS, TASKS_READ_ON } from "./fixtures.ts";
import { KITS } from "./fixtures/kits.ts";
import { openLibrary } from "./fixtures/library.ts";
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

/** The colours along the last line of pixels of a box, past the round of its corners. */
const coloursAtFoot = async (page: Page, box: Locator) => {
  const at = await box.boundingBox();
  if (at === null) throw new Error("The box is not on screen");
  const strip = await page.screenshot({
    clip: {
      x: Math.round(at.x) + 20,
      y: Math.round(at.y + at.height) - 1,
      width: Math.round(at.width) - 40,
      height: 1,
    },
  });
  const { data, info } = await sharp(strip).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return new Set(Array.from({ length: info.width }, (_, x) => data.subarray(x * 3, x * 3 + 3).join(" ")));
};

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
  const [left, right, ...lower] = await cornersOf(last);
  expect([left, right]).toEqual(["0px", "0px"]);
  const outer = await cornersOf(last.locator("xpath=ancestor::ul[1]"));
  expect(lower).toEqual(outer.slice(2));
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

for (const width of [390, 1440]) {
  test(`what a folded panel opens to stays inside its round corners, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openLibrary(page);
    await page.getByRole("heading", { name: library.retiredTitle, exact: true }).click();
    const panel = page.getByRole("region", { name: library.retiredTitle, exact: true });
    const last = panel.locator("li, tbody > tr").last();
    await expect(last).toBeVisible();
    const [, , lowerRight, lowerLeft] = await cornersOf(panel);
    expect(lowerRight).not.toBe("0px");
    expect(await cornersOf(last)).toEqual(["0px", "0px", lowerRight, lowerLeft]);
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the rule under a table's heads is whole across its columns, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1440, height: 844 });
    await openTasks(page);
    const heads = page.getByRole("main").locator("thead > tr").first();
    await expect(heads).toBeVisible();
    expect(await heads.locator("th").count()).toBeGreaterThan(2);
    const line = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = "var(--ui-line)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return (colour.match(/\d+/gu) ?? []).slice(0, 3).join(" ");
    });
    // Where two heads meet at a part pixel, the rule's colour is rounded twice: one level of 255 apart, and no more.
    const levels = (colour: string) => colour.split(" ").map(Number);
    const off = [...(await coloursAtFoot(page, heads))].filter((colour) =>
      levels(colour).some((level, at) => Math.abs(level - (levels(line)[at] ?? 0)) > 1),
    );
    expect(off).toEqual([]);
  });
}

for (const width of [390, 1440]) {
  test(`a row beside its own action leaves the list's corners there to it, at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(TASKS_READ_ON);
    await openClient(page, `/clients/${CLIENT.id}`, { "GET /api/tasks": json(TASKS) });
    const list = clientTasks(page);
    const rows = list.getByRole("listitem");
    await expect(rows.first()).toBeVisible();
    const [topLeft, topRight, , lowerLeft] = await cornersOf(list);
    expect(topLeft).not.toBe("0px");
    for (const each of [rows.first(), rows.last()]) await expect(each.locator("> span").last()).not.toBeEmpty();

    const first = await cornersOf(rows.first().locator("> :first-child"));
    const last = await cornersOf(rows.last().locator("> :first-child"));
    const isPhone = width === 390;
    expect(first, "the first row").toEqual([topLeft, isPhone ? topRight : "0px", "0px", "0px"]);
    expect(last, "the last row").toEqual(["0px", "0px", "0px", isPhone ? "0px" : lowerLeft]);
  });
}
