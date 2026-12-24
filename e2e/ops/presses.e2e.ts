// Under a finger a control answers 48 px across. Where the console's controls stand closer than that, a press anywhere on
// one is still its own (../presses.ts).

import type { Page } from "@playwright/test";
import { dispatch } from "../../apps/ops/src/content/dispatch.ts";
import { expectAFinger, expectPressesTheirOwn } from "../presses.ts";
import { expect, test } from "../support.ts";
import { openClient, openTasks, tabName } from "./clients-fixtures.ts";
import { answer, BOARD, CLIENT, json, TASKS } from "./fixtures.ts";
import { OPEN } from "./fixtures/flows.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { open as openSettings } from "./settings-fixtures.ts";

const SCREENS: readonly (readonly [name: string, width: number, open: (page: Page) => Promise<void>])[] = [
  [
    "a client's tabs, a line under a line",
    390,
    async (page) => {
      await openClient(page, `/clients/${CLIENT.id}`);
      await page
        .getByRole("link", { name: tabName("messages") })
        .last()
        .scrollIntoViewIfNeeded();
    },
  ],
  [
    "the day's pager",
    390,
    async (page) => {
      await answer(page, { "GET /api/dispatch": json(BOARD) });
      await page.goto("/dispatch");
      await expect(page.getByRole("button", { name: dispatch.tools.nextDay, exact: true })).toBeVisible();
    },
  ],
  [
    "a period's words and its cross",
    390,
    async (page) => {
      await page.clock.setFixedTime(NOW);
      await answer(page, { "GET /api/growth/marketing": json(READ) });
      await page.goto("/marketing");
      await expect(page.getByRole("button", { name: /^Clear: / })).toBeVisible();
    },
  ],
  [
    "a row beside its own action",
    1440,
    async (page) => {
      await openClient(page, `/clients/${CLIENT.id}`, { "GET /api/tasks": json(TASKS) });
      await openTasks(page).scrollIntoViewIfNeeded();
    },
  ],
  [
    "a flow's steps, the plus between them and its zoom",
    1440,
    async (page) => {
      await answer(page, { "GET /api/flows/{id}": json({ flow: OPEN }) });
      await page.goto("/settings/flows/after");
      await expect(page.locator('[data-step="follow_up"]')).toBeVisible();
    },
  ],
  [
    "each pincode's Edit",
    1440,
    async (page) => {
      await openSettings(page, "/settings/areas");
      await page
        .getByRole("button", { name: /^Edit \d{6}$/ })
        .last()
        .scrollIntoViewIfNeeded();
    },
  ],
];

test.use({ hasTouch: true, isMobile: true });

for (const [name, width, open] of SCREENS)
  test(`gives a press on a control to it alone: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await expectAFinger(page);
    await expectPressesTheirOwn(page);
  });
