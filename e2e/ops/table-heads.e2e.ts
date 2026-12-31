// A long table's heads stay in the window down to its last row, in a table that fits its panel and in one that is wider
// and scrolls in its own box; and a row opens from anywhere on it (packages/ui/Table.tsx). Every name is made up.

import type { Locator, Page } from "@playwright/test";
import { clients } from "../../apps/ops/src/content.ts";
import { marketing } from "../../apps/ops/src/content/marketing.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { supplyPlan } from "../../apps/ops/src/content/supply-plan.ts";
import { expect, test } from "../support.ts";
import { answer, json, type OpsReply } from "./fixtures.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { CONSUMABLES } from "./fixtures/stock.ts";
import { open as openStock } from "./stock-fixtures.ts";

const LISTED = {
  clients: Array.from({ length: 40 }, (_, at) => ({
    id: `11111111-1111-4111-8111-1111111111${String(at + 10)}`,
    name: `Client ${String(at + 1)}`,
    mobile: `+9198100044${String(at + 10)}`,
    stage: "active" as const,
    city: "Gurgaon",
    next_visit: null,
    under_way: false,
    package: null,
    paid: 3540000,
    own_patch: null,
  })),
  counts: { all: 40, booked: 0, nothing_booked: 40, needs: 0 },
  next_cursor: null,
  cities: ["Gurgaon"],
  packages: [],
  care_people: [],
  links: [],
} satisfies OpsReply<"/api/clients">;

const FORECAST = {
  run: { run_on: "2026-12-21", period_days: 7, horizon_periods: 2, due_rate: 0.8, fit_rate: 0.5 },
  lines: Array.from({ length: 60 }, (_, at) => ({
    consumable_code: `item_${String(at >> 1)}`,
    name: `Item ${String((at >> 1) + 1)}`,
    unit: "ml",
    city: "Gurgaon",
    period: at % 2,
    booked: 10,
    due: 0,
    pipeline: 0,
    baseline: 2,
    expected: 12,
    high: 15,
  })),
} satisfies OpsReply<"/api/stock/forecast">;

async function openClients(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 1440, height: 800 });
  await answer(page, { "GET /api/clients": json(LISTED) });
  await page.goto("/clients");
  const list = page.getByRole("region", { name: clients.title, exact: true });
  await expect(list.getByRole("row")).toHaveCount(41);
  return list;
}

test("holds the heads of a table that fits its panel as the page scrolls", async ({ page }) => {
  const list = await openClients(page);
  const box = list.locator("[data-table] > [role=group]");
  await expect(box).not.toHaveAttribute("data-wide");
  await expect(box).not.toHaveAttribute("tabindex");
  await list.getByRole("row").last().scrollIntoViewIfNeeded();
  await expect(list.getByRole("row").nth(1)).not.toBeInViewport();
  for (const head of await list.getByRole("columnheader").all()) await expect(head).toBeInViewport({ ratio: 0.9 });
});

test("holds the heads and the sideways bar of a wider table in its own box", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.clock.setFixedTime(new Date("2026-12-22T06:00:00.000Z"));
  await answer(page, {
    "GET /api/supply-plan": json({ lines: [], past_horizon: [], forecast_days: 56 }),
    "GET /api/demand-events": json({ events: [], cities: ["Gurgaon"] }),
    "GET /api/stock/forecast": json(FORECAST),
    "GET /api/stock/forecast-accuracy": json({ periods: [], items: [] }),
  });
  await page.goto("/supply-plan");
  const view = page.getByRole("radiogroup", { name: supplyPlan.view });
  await view.getByRole("radio", { name: supplyPlan.forecast.title }).click();
  const box = page.getByRole("group", { name: supplyPlan.forecast.title });
  await expect(box).toHaveAttribute("data-wide", "");
  // A stop for the keyboard, so the arrow keys reach the columns past the edge.
  await expect(box).toHaveAttribute("tabindex", "0");
  // Down to the last row, and no further than it takes to see it.
  await box
    .getByRole("row")
    .last()
    .evaluate((row) => {
      row.scrollIntoView({ block: "nearest" });
    });
  await expect(box.getByRole("rowheader").last()).toBeInViewport({ ratio: 0.9 });
  await expect(box.getByRole("row").nth(1)).not.toBeInViewport();
  await expect(box.getByRole("columnheader").first()).toBeInViewport({ ratio: 0.9 });
  const seen = await box.evaluate((each) => {
    const { top, bottom } = each.getBoundingClientRect();
    return { held: (each.querySelector("thead th")?.getBoundingClientRect().top ?? 0) - top, tall: bottom - top };
  });
  expect(Math.abs(seen.held)).toBeLessThanOrEqual(1);
  expect(seen.tall).toBeLessThanOrEqual(800 - 160);
  // The keyboard on the box: its ring stands over the heads held at its top edge.
  await page.keyboard.press("Shift");
  await box.focus();
  await expect(box).toBeFocused();
  const ring = await box.evaluate((each) => {
    const drawn = getComputedStyle(each.parentElement ?? each, "::after");
    const heads = getComputedStyle(each.querySelector("thead th") ?? each);
    return {
      edge: drawn.borderTopStyle,
      wide: drawn.borderTopWidth,
      over: Number(drawn.zIndex) >= Number(heads.zIndex),
    };
  });
  expect(ring).toEqual({ edge: "solid", wide: "2px", over: true });
});

test("shows the whole arrow of the order a head would give, over the head beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openStock(page, { "GET /api/consumables": json(CONSUMABLES) });
  // One in the middle, and the last but one, beside the head of the rows' buttons.
  for (const name of [stock.onHand, stock.columns.value]) {
    const sort = page.getByRole("columnheader", { name, exact: true }).getByRole("button");
    await sort.hover();
    // The arrow's far end is past its own head's edge: what is on top there is the button it belongs to.
    const over = await sort.evaluate((button) => {
      const { right, top, bottom } = button.getBoundingClientRect();
      const edge = button.closest("th")?.getBoundingClientRect().right ?? 0;
      return document.elementFromPoint(edge + 2, (top + bottom) / 2) === button && edge > right;
    });
    expect(over, name).toBe(true);
  }
});

test("opens a row from a word in it, in a tab of its own with Ctrl, and never while its words are selected", async ({
  page,
}) => {
  const list = await openClients(page);
  const city = list.getByRole("row").nth(2).getByRole("cell", { name: "Gurgaon" });
  const tab = page.context().waitForEvent("page");
  await city.click({ modifiers: ["Control"] });
  await expect.poll(async () => new URL((await tab).url()).pathname).toContain(LISTED.clients[1]?.id);
  expect(new URL(page.url()).pathname).toBe("/clients");
  // The words dragged over stay on the page, to be copied.
  const words = await city.evaluate((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, y: (top + bottom) / 2 };
  });
  await page.mouse.move(words.left, words.y);
  await page.mouse.down();
  await page.mouse.move(words.right, words.y, { steps: 4 });
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("Gurgaon");
  expect(new URL(page.url()).pathname).toBe("/clients");
  await list.getByRole("row").nth(2).getByRole("cell").nth(2).click();
  await expect(page).toHaveURL(new RegExp(LISTED.clients[1]?.id ?? "none"));
});

test("stands a phone's cards as far from one side of a fold as from the other", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(NOW);
  await answer(page, { "GET /api/growth/marketing": json(READ) });
  await page.goto("/marketing");
  const days = page.getByRole("region", { name: marketing.byDay.title });
  await days.getByText(marketing.byDay.every, { exact: true }).click();
  const card = days.getByRole("row").last();
  await expect(card).toBeVisible();
  const room = await card.evaluate((each) => {
    const fold = each.closest("details")?.getBoundingClientRect();
    const { left, right } = each.getBoundingClientRect();
    return { left: left - (fold?.left ?? 0), right: (fold?.right ?? 0) - right };
  });
  expect(Math.abs(room.left - room.right)).toBeLessThanOrEqual(1);
});

test("keeps a foot's figures within its card on the smallest phone, in larger text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.clock.setFixedTime(NOW);
  await answer(page, { "GET /api/growth/marketing": json(READ) });
  await page.goto("/marketing");
  const foot = page.getByRole("region", { name: marketing.brought.title, exact: true }).locator("tfoot");
  await expect(foot).toBeVisible();
  await page.evaluate(() => (document.documentElement.style.zoom = "1.3"));
  const over = await foot.locator("tr").evaluateAll((rows) =>
    rows.flatMap((row) => {
      const edge = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight);
      return [...row.querySelectorAll("td")].flatMap((cell) => {
        const words = document.createRange();
        words.selectNodeContents(cell);
        const past = words.getBoundingClientRect().right - edge;
        return past > 1 ? [`${cell.textContent}: ${past.toFixed(1)} px`] : [];
      });
    }),
  );
  expect(over).toEqual([]);

  // With room for both on one line, the days before still go beneath, as the line over the cards says.
  await page.evaluate(() => (document.documentElement.style.zoom = "1"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: marketing.brought.columns }).click();
  await page.getByRole("dialog").getByRole("switch").click();
  await page.keyboard.press("Escape");
  const [figure, before] = await foot
    .locator("td")
    .first()
    .evaluate((cell) => {
      const words = document.createRange();
      words.selectNode([...cell.childNodes].find((node) => node.nodeType === Node.TEXT_NODE) ?? cell);
      return [words, cell.querySelector("span")].map((part) => part?.getBoundingClientRect());
    });
  expect(before?.top, "what the days before came to stands beneath").toBeGreaterThanOrEqual(figure?.bottom ?? Infinity);
});
