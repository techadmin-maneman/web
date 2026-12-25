// The console's Today and a client's page with a browser's own text at 130% on a phone: no word cut, nothing sideways
// but a table (../holds.ts).

import { growsWith } from "../holds.ts";
import { expect, test } from "../support.ts";
import { openClient } from "./clients-fixtures.ts";
import { answer, BOARD, CLIENT, json, TASKS, TASKS_READ_ON } from "./fixtures.ts";

test("Today holds its words at 130% text", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await answer(page, { "GET /api/tasks": json(TASKS), "GET /api/dispatch": json(BOARD) });
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await growsWith(page, { width: 390, text: 1.3 }, "Today");
});

test("a client's page holds its words at 130% text", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await openClient(page, `/clients/${CLIENT.id}`);
  await growsWith(page, { width: 390, text: 1.3 }, "a client's page");
});
