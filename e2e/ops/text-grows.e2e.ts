// The console's Today and a client's page with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways
// but a table (../holds.ts).

import { EDITING } from "../../apps/ops/src/content/common.ts";
import { serviceEvery } from "../../apps/ops/src/content/service-every.ts";
import { growsWith, LARGER_TEXT } from "../holds.ts";
import { expect, test } from "../support.ts";
import { openClient } from "./clients-fixtures.ts";
import { answer, BOARD, CLIENT, json, TASKS, TASKS_READ_ON } from "./fixtures.ts";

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
