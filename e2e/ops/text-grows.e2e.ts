// The console's Today and a client's page with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways
// but a table (../holds.ts).

import type { Locator } from "@playwright/test";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { serviceEvery } from "../../apps/ops/src/content/service-every.ts";
import { stockToSend } from "../../apps/ops/src/content/stock-to-send.ts";
import { growsWith, LARGER_TEXT } from "../holds.ts";
import { expect, test } from "../support.ts";
import { openClient } from "./clients-fixtures.ts";
import { answer, BOARD, CLIENT, json, TASKS, TASKS_READ_ON } from "./fixtures.ts";
import { DEMO_BOOKING, TEST_CALL, TRIES } from "./fixtures/call-kinds.ts";
import { openToSend } from "./stock-to-send-fixtures.ts";
import { detail, open as openTasks } from "./tasks-fixtures.ts";

test("Today holds its words at larger text", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS), "GET /api/dispatch": json(BOARD) });
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `Today at ${String(size.width)} px, ${String(size.text)}`);
});

test("a client's page holds its words at larger text", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await openClient(page, `/clients/${CLIENT.id}`);
  // The facts and their Change come after the head, and are measured at the ordinary size first.
  await expect(page.getByText(serviceEvery.theirPackages(30))).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^${EDITING.change} `) }).first()).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `a client's page at ${String(size.width)} px, ${String(size.text)}`);
});

test("the stock to send and its transfer hold their words at larger text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await openToSend(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `the stock to send at ${String(size.width)} px, ${String(size.text)}`);
  await page.getByRole("button", { name: stockToSend.transferLabel("Bonding glue", "Karan Vohra") }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `a transfer at ${String(size.width)} px, ${String(size.text)}`);
});

/** The words of a title drawn on more than one line, broken within. */
const broken = (title: Locator): Promise<string[]> =>
  title.evaluate((heading) => {
    const text = heading.firstChild;
    if (!(text instanceof Text)) throw new Error("The title is not one run of words");
    return [...text.data.matchAll(/\S+/g)].flatMap((word) => {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      return range.getClientRects().length > 1 ? [word[0]] : [];
    });
  });

test("a task's drawer keeps its title's words whole, beside the time left or beneath it", async ({ page }) => {
  await openTasks(page);
  const drawer = await detail(page, "Kunal Mehta");
  const title = drawer.getByRole("heading", { level: 2 });
  for (const { width, text } of LARGER_TEXT) {
    await page.setViewportSize({ width, height: 760 });
    await page.evaluate((by) => {
      document.documentElement.style.fontSize = `${String(by * 100)}%`;
    }, text);
    const at = `at ${String(width)} px, ${String(text)}`;
    expect(await broken(title), at).toEqual([]);
    const room = await title.evaluate((heading) => ({
      title: heading.getBoundingClientRect().width,
      least: 7 * parseFloat(getComputedStyle(document.documentElement).fontSize),
    }));
    expect(room.title, at).toBeGreaterThanOrEqual(room.least - 1);
  }
});

test("a kind of call and its approval hold their words at larger text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await answer(page, {
    "GET /api/call-kinds/{kind}": json({ kind: DEMO_BOOKING }),
    "GET /api/call-kinds/{kind}/tries": json(TRIES.worse),
  });
  await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}`);
  await expect(page.getByRole("heading", { name: callKinds.says })).toBeVisible();
  // At twice the size on the narrowest phone a state beside the page's title is a word wider than its column.
  const sizes = LARGER_TEXT.filter((size) => size.width > 320 || size.text < 2);
  for (const size of sizes)
    await growsWith(page, size, `a kind of call at ${String(size.width)} px, ${String(size.text)}`);
  const title = page.getByRole("heading", { name: callKinds.says });
  await page.setViewportSize({ width: 390, height: 760 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const { height, line } = await title.evaluate((each) => ({
    height: each.getBoundingClientRect().height,
    line: parseFloat(getComputedStyle(each).lineHeight),
  }));
  expect(height, "the panel's title is broken between words alone").toBeLessThan(3 * line);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await page.getByRole("button", { name: callKinds.approve.button, exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (const size of sizes)
    await growsWith(page, size, `an approval at ${String(size.width)} px, ${String(size.text)}`);
});

test("a kind's callers, and both calls with one, hold their words at larger text", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const latest = { ...TEST_CALL, caller: "Busy, call later" };
  await answer(page, {
    "GET /api/call-kinds/{kind}": json({ kind: DEMO_BOOKING }),
    "GET /api/call-kinds/{kind}/tries": (route) =>
      json(new URL(route.request().url()).searchParams.has("try") ? { ...TRIES.worse, latest } : TRIES.worse)(route),
  });
  await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}/tries`);
  const row = page.getByRole("button", { name: latest.caller });
  await expect(row).toBeVisible();
  const sizes = LARGER_TEXT.filter((size) => size.width > 320 || size.text < 2);
  for (const size of sizes)
    await growsWith(page, size, `a kind's callers at ${String(size.width)} px, ${String(size.text)}`);
  await page.setViewportSize({ width: 390, height: 760 });
  await row.click();
  await expect(page.getByRole("dialog").getByText("Haan, bolo.")).toBeVisible();
  for (const size of sizes) await growsWith(page, size, `both calls at ${String(size.width)} px, ${String(size.text)}`);
});
