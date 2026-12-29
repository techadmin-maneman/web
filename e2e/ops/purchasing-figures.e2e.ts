// Operations · Purchasing, what waits on someone (apps/ops/src/purchasing/OrderFigures.tsx): each figure narrowing the
// list to the orders it counts, the switch between the orders and the claims, and an order as a phone lists it.

import type { Page } from "@playwright/test";
import { CLOSE, states } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fails, json, type OpsReply } from "./fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { heldBack } from "./form-drawer.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { BOOK, newOrder, open, ORDER } from "./purchasing-fixtures.ts";
import { expectTableFits } from "./table-fits.ts";

/** Four orders: one to approve, one to send, one on its way past its day and one before it. */
const WAITING = (() => {
  const order = (number: number, state: "drafted" | "approved" | "sent" | "part_received", expected_on: string) => ({
    ...ORDER,
    id: `po-${String(number)}`,
    number,
    state,
    expected_on,
  });
  return {
    ...BOOK,
    orders: [
      order(4, "drafted", "2020-01-06"),
      order(3, "approved", "2020-01-06"),
      { ...order(2, "part_received", "2020-01-06"), lines: ORDER.lines.map((line) => ({ ...line, received: 12 })) },
      order(1, "sent", "2099-01-05"),
    ],
  } satisfies OpsReply<"/api/purchase-orders">;
})();

const figure = (page: Page, words: string) => page.getByRole("link", { name: new RegExp(`^${words}`) });

/** The orders listed, by number, in the page's order. */
const listed = (page: Page) =>
  page.getByRole("region", { name: copy.orders, exact: true }).getByRole("button", { name: /^Open PO-/ });

const opens = (numbers: readonly number[]) => numbers.map((number) => copy.number(number));

test("counts what waits on someone, and each figure narrows the list to those it counts", async ({ page }) => {
  await open(page, { "GET /api/purchase-orders": json(WAITING) });
  await expect(figure(page, copy.figures.to_approve)).toHaveText(`${copy.figures.to_approve}1`);
  await expect(figure(page, copy.figures.to_send)).toHaveText(`${copy.figures.to_send}1`);
  await expect(figure(page, copy.figures.late)).toHaveText(`${copy.figures.late}1${copy.figures.onTheirWay(2)}`);
  await expect(listed(page)).toHaveText(opens([4, 3, 2, 1]));
  // One not sent yet is never late, whatever its day.
  const row = (number: number) => page.getByRole("row").filter({ hasText: copy.number(number) });
  await expect(row(2).getByText(copy.late, { exact: true })).toBeVisible();
  await expect(row(3).getByText(copy.late, { exact: true })).toHaveCount(0);
  await expect(row(2)).toContainText(copy.itemsIn(0, 1));
  expect(await axeViolations(page)).toEqual([]);

  await figure(page, copy.figures.to_approve).click();
  await expect(listed(page)).toHaveText(opens([4]));
  await figure(page, copy.figures.to_send).click();
  await expect(listed(page)).toHaveText(opens([3]));
  await figure(page, copy.figures.late).click();
  await expect(listed(page)).toHaveText(opens([2]));
  await expect(page.getByLabel(copy.columns.expected, { exact: true })).toHaveValue(copy.late);
  await page.goBack();
  await expect(listed(page)).toHaveText(opens([3]));

  // Widened by hand, the same figure narrows again.
  await page.getByLabel(copy.columns.state, { exact: true }).selectOption("");
  await expect(listed(page)).toHaveCount(4);
  await figure(page, copy.figures.to_send).click();
  await expect(listed(page)).toHaveText(opens([3]));
});

test("gives each figure the colour of the badges it counts, and lights one whole under the pointer", async ({
  page,
}) => {
  await open(page, { "GET /api/purchase-orders": json(WAITING) });
  const row = (number: number) => page.getByRole("row").filter({ hasText: copy.number(number) });
  const badges = {
    to_approve: row(4).getByText(copy.states.drafted, { exact: true }),
    to_send: row(3).getByText(copy.states.approved, { exact: true }),
    late: row(2).getByText(copy.late, { exact: true }),
  };
  const colours = new Set<string>();
  for (const [name, badge] of Object.entries(badges)) {
    const colour = await badge.evaluate((drawn) => getComputedStyle(drawn).color);
    const count = figure(page, copy.figures[name as keyof typeof badges]).getByText("1", { exact: true });
    await expect(count, name).toHaveCSS("color", colour);
    colours.add(colour);
  }
  // What waits on someone is one colour, and what is late another.
  expect(colours.size).toBe(2);
  const tile = figure(page, copy.figures.late);
  await expect(tile).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await tile.hover();
  await expect(tile).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("keeps what the list is narrowed to as a drawer closes", async ({ page }) => {
  await open(page, { "GET /api/purchase-orders": json(WAITING) });
  await figure(page, copy.figures.late).click();
  await page.getByLabel(copy.columns.state, { exact: true }).selectOption(copy.states.part_received);
  const draft = await newOrder(page);
  await draft.getByRole("button", { name: CLOSE }).click();
  await expect(draft).toBeHidden();
  await expect(listed(page)).toHaveText(opens([2]));
  await expect(page.getByLabel(copy.columns.state, { exact: true })).toHaveValue(copy.states.part_received);
});

test("opens the claims by their figure, and the orders again by the switch or Back", async ({ page }) => {
  await open(page, { "GET /api/purchase-orders": json(WAITING) });
  const claims = page.getByRole("region", { name: copy.claims.title, exact: true });
  const views = page.getByRole("radiogroup", { name: copy.show });
  await figure(page, copy.figures.claims).click();
  await expect(claims).toContainText(copy.claims.none);
  await expect(listed(page)).toHaveCount(0);
  await views.getByRole("radio", { name: new RegExp(`^${copy.orders}`) }).click();
  await expect(listed(page)).toHaveCount(4);
  // Loaded again, the page shows what its switch was last turned to.
  await page.reload();
  await expect(listed(page)).toHaveCount(4);
  await figure(page, copy.figures.claims).click();
  await expect(claims).toBeVisible();
  await page.goBack();
  await expect(listed(page)).toHaveCount(4);
});

test("shows the orders, the one just drafted open, where it was drafted over the claims", async ({ page }) => {
  await open(page, { "GET /api/purchase-orders": json(WAITING), "POST /api/purchase-orders": json(WAITING) });
  await figure(page, copy.figures.claims).click();
  const draft = await newOrder(page);
  await draft.getByRole("button", { name: copy.draft.send }).click();
  await expect(draft).toBeHidden();
  await expect(page.getByRole("region", { name: `${copy.number(4)} · Kesh Supplies` })).toBeVisible();
  await expect(page).toHaveURL(/\/purchasing$/);
  await expect(listed(page)).toHaveCount(4);
});

test("keeps the orders to their panel as the window narrows, each value that gives way said beneath another", async ({
  page,
}) => {
  const custom_order = {
    id: "co-1",
    number: 42,
    person_id: "22000000-0000-4000-8000-000000000001",
    person_name: "Neha Kapoor",
  };
  const suppliers = BOOK.suppliers.map((supplier) => ({ ...supplier, name: "Hairline Supplies" }));
  const orders = WAITING.orders.map((order, at) =>
    at === 0 ? { ...order, custom_order, currency: "USD", total: 12_250_000 } : order,
  );
  await open(page, { "GET /api/purchase-orders": json({ ...WAITING, suppliers, orders }) });
  const table = page.getByRole("region", { name: copy.orders, exact: true }).getByRole("table");
  await expectTableFits(page, table, { to: 700 });
  // A small laptop keeps whom each is from in its own column.
  await page.setViewportSize({ width: 1280, height: 900 });
  const heads = table.getByRole("columnheader");
  await expect(heads.filter({ hasText: copy.columns.supplier })).toBeVisible();
  await expect(heads.filter({ hasText: copy.columns.place })).toBeHidden();
  await page.setViewportSize({ width: 700, height: 900 });
  const row = table.getByRole("row").filter({ hasText: copy.number(2) });
  for (const words of [
    "Hairline Supplies",
    copy.itemsIn(0, 1),
    `${copy.late} · ${copy.order.expected("6 Jan 2020")}`,
  ]) {
    await expect(row.getByText(words).filter({ visible: true })).toHaveCount(1);
  }
});

test("keeps its figures and its switch, at nought, while there is nothing yet", async ({ page }) => {
  await open(page, {
    "GET /api/purchase-orders": json({ ...BOOK, orders: [] }),
    "GET /api/supplier-claims": json({ claims: [], returns: [], more: false }),
  });
  await expect(page.getByRole("main").getByText(copy.none, { exact: true })).toBeVisible();
  await expect(figure(page, copy.figures.to_approve)).toHaveText(`${copy.figures.to_approve}0`);
  await expect(figure(page, copy.figures.claims)).toHaveText(`${copy.figures.claims}0`);
  await expect(page.getByRole("radiogroup", { name: copy.show })).toBeVisible();
});

test("draws nothing until the claims have answered too, so no count moves the switch", async ({ page }) => {
  const claims = heldBack(json({ claims: [], returns: [], more: false }));
  const orders = page.waitForResponse("**/api/purchase-orders");
  await open(page, {
    "GET /api/purchase-orders": json(WAITING),
    "GET /api/supplier-claims": claims.reply,
  });
  await (await orders).finished();
  // Two frames on, orders drawn as they came would be on the page.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  await expect(page.getByRole("main").getByText(states.loading)).toBeAttached();
  expect(await listed(page).count()).toBe(0);
  await expect(page.getByRole("radiogroup", { name: copy.show })).toHaveCount(0);
  claims.release();
  await expect(listed(page)).toHaveCount(4);
  await expect(page.getByRole("radiogroup", { name: copy.show })).toBeVisible();
});

test("says that the orders could not be read, and reads them again", async ({ page }) => {
  let tries = 0;
  await open(page, {
    "GET /api/purchase-orders": (route) => {
      tries += 1;
      return (tries === 1 ? fails(503, "unavailable") : json(WAITING))(route);
    },
  });
  await expect(page.getByText(states.failed)).toBeVisible();
  await page.getByRole("button", { name: states.retry }).click();
  await expect(listed(page)).toHaveCount(4);
});

test("counts only what a login may act on, and asks for no claims it may not read", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (sent) => asked.push(new URL(sent.url()).pathname));
  await open(page, {
    "GET /api/purchase-orders": json(WAITING),
    "GET /api/whoami": allBut((call) => call.endsWith("/approve") || call.includes("/api/supplier-claims")),
  });
  await expect(figure(page, copy.figures.to_send)).toBeVisible();
  await expect(figure(page, copy.figures.to_approve)).toHaveCount(0);
  await expect(page.getByText(copy.figures.claims, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: copy.show })).toHaveCount(0);
  await expect(listed(page)).toHaveCount(4);
  expect(asked).not.toContain("/api/supplier-claims");
});

test("shows the orders where the claims could not be read, their figure saying so", async ({ page }) => {
  await open(page, {
    "GET /api/purchase-orders": json(WAITING),
    "GET /api/supplier-claims": fails(503, "unavailable"),
  });
  await expect(page.getByText(states.failed)).toBeVisible();
  await expect(listed(page)).toHaveCount(4);
});

test("says on a phone's row what an order is late by and costs, with the total at the foot", async ({ page }) => {
  const inDollars = WAITING.orders.map((order) =>
    order.number === 1 ? { ...order, currency: "USD", total: 1_250_000 } : order,
  );
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, { "GET /api/purchase-orders": json({ ...WAITING, orders: inDollars }) });
    const orders = page.getByRole("region", { name: copy.orders, exact: true });
    const row = (number: number) => orders.getByRole("listitem").filter({ hasText: copy.number(number) });
    await expect(row(2)).toContainText(copy.itemsIn(0, 1));
    await expect(row(2)).toContainText(copy.late);
    await expect(row(2)).toContainText("Rs. 2,548.80");
    await expect(row(3)).not.toContainText(copy.late);
    // An amount never parts from its currency, nor what has come from what was ordered.
    expect(await row(2).textContent()).toContain("Rs.\u00a02,548.80");
    expect(await row(1).textContent()).toContain("USD\u00a012,500.00");
    // A delivery place's name is never cut across two lines.
    expect(await row(2).textContent()).toContain("National\u00a0warehouse");
    expect(await row(2).textContent()).toContain("Received 0\u00a0of\u00a01\u00a0item");
    // Three at Rs. 2,548.80, and the one in dollars.
    await expect(orders).toContainText("Rs. 7,646.40 + USD 12,500.00");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      `px wider than the page at ${String(width)}`,
    ).toBe(0);
  }
  expect(await axeViolations(page)).toEqual([]);
});
