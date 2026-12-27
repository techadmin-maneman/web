// Under a finger a control answers 48 px across. Where the console's controls stand closer than that, a press anywhere on
// one is still its own (../presses.ts).

import type { Page } from "@playwright/test";
import { callKinds } from "../../apps/ops/src/content/call-kinds.ts";
import { dispatch } from "../../apps/ops/src/content/dispatch.ts";
import { library } from "../../apps/ops/src/content/library.ts";
import { stockTransit } from "../../apps/ops/src/content/stock-transit.ts";
import { expectAFinger, expectAFingersHeight, expectPressesTheirOwn } from "../presses.ts";
import { expect, test } from "../support.ts";
import { openClient, openTasks } from "./clients-fixtures.ts";
import { answer, BOARD, CLIENT, json, TASKS } from "./fixtures.ts";
import { DEMO_BOOKING, TRIES } from "./fixtures/call-kinds.ts";
import { OPEN } from "./fixtures/flows.ts";
import { LIBRARY, openLibrary } from "./fixtures/library.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { open as openSettings } from "./settings-fixtures.ts";
import { openToSend } from "./stock-to-send-fixtures.ts";

const SCREENS: readonly (readonly [name: string, width: number, open: (page: Page) => Promise<void>])[] = [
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
    "tabs a line under a line, a period's words and its cross",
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
  [
    "each transfer's Receive and Send back",
    1440,
    async (page) => {
      await openToSend(page);
      const item = page.getByRole("button", { name: /^Shampoo sachet/ });
      if ((await item.getAttribute("aria-expanded")) === "false") await item.click();
      const receive = page.getByRole("button", {
        name: stockTransit.receiveLabel("Shampoo sachet", "Delhi stockroom"),
      });
      await receive.scrollIntoViewIfNeeded();
    },
  ],
];

/** An item of the call library, its drawer open on the end of its History. */
const openHistory = async (page: Page) => {
  await openLibrary(page);
  await page.getByRole("button", { name: library.open(LIBRARY.PRICES.name), exact: true }).click();
  const drawer = page.getByRole("dialog", { name: LIBRARY.PRICES.name, exact: true });
  await expect(drawer.getByText(library.history.title, { exact: true })).toBeVisible();
  await expectPressesTheirOwn(page);
  await drawer.getByRole("button").last().scrollIntoViewIfNeeded();
};

/** The library files a kind of call may use, each with its tick. */
const openKindFiles = async (page: Page) => {
  await answer(page, {
    "GET /api/call-kinds/{kind}": json({ kind: DEMO_BOOKING }),
    "GET /api/call-kinds/{kind}/tries": json(TRIES.none),
  });
  await page.goto(`/settings/kinds-of-call/${DEMO_BOOKING.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(DEMO_BOOKING.name);
  const knows = page.getByRole("button", { name: callKinds.tabs.knows, exact: true });
  if ((page.viewportSize()?.width ?? 0) < 600) await knows.click();
  await page.getByRole("button", { name: callKinds.library.title, exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("checkbox").first()).toBeVisible();
};

/** A flow's step that branches, its drawer open on the order of its answers. */
const openBranch = async (page: Page) => {
  await answer(page, { "GET /api/flows/{id}": json({ flow: OPEN }) });
  await page.goto("/settings/flows/after");
  await page.locator('[data-step="may_follow"]').click();
  await page.locator("[data-moves]").last().scrollIntoViewIfNeeded();
};

test.use({ hasTouch: true, isMobile: true });

for (const [name, width, open] of SCREENS)
  test(`gives a press on a control to it alone: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await expectAFinger(page);
    await expectPressesTheirOwn(page);
  });

for (const width of [390, 1440])
  for (const [name, open] of [
    ["the call library's list", openLibrary],
    ["a library item's rows and its History", openHistory],
    ["a kind of call's library files", openKindFiles],
  ] as const)
    test(`gives a press on a control to it alone: ${name}, at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await expectAFinger(page);
      await expectPressesTheirOwn(page);
    });

for (const width of [390, 820, 1440])
  test(`gives a press on a list's Move up, Move down and Remove to it alone at ${String(width)}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openBranch(page);
    await expectAFinger(page);
    await expectPressesTheirOwn(page);
  });

test("gives a setting's Change a finger's height on a phone, where there is room for it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page, "/settings/booking");
  await expectAFinger(page);
  await expectAFingersHeight(
    page
      .getByRole("main")
      .getByRole("button", { name: /^Change / })
      .nth(2),
  );
});
