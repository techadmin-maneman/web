// An action in the console is its icon, its words its name and shown above it on a pointer's rest or the keyboard's
// arrival; a page's main one is in its words (docs/decisions/0460-the-main-act-in-words.md). Growth · Spend stands in for
// every page: its head has both, Add spend and Import CSV.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, json, type OpsReply } from "./answer.ts";
import { spend as copy } from "../../apps/ops/src/content/spend.ts";

const NONE_YET: OpsReply<"/api/spend"> = {
  entries: [],
  cities: ["Gurgaon"],
  channels: ["partner"],
  first_day: "2025-09-01",
  today: "2026-09-21",
};

async function open(page: Page) {
  await page.clock.setFixedTime(new Date("2026-09-21T06:30:00.000Z"));
  await answer(page, { "GET /api/spend": json(NONE_YET) });
  await page.goto("/spend");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
  // Another button stands in its place while the page is read.
  await expect(importing(page)).not.toHaveAttribute("data-settling");
}

const importing = (page: Page) => page.getByRole("button", { name: copy.importOne, exact: true });
/** The one label every action's words are shown in, drawn for the eye alone. */
const tip = (page: Page) => page.locator("[popover]:not([data-messages])");

test("draws a page's main act in its words, with no icon and no words above it", async ({ page }) => {
  await open(page);
  const main = page.getByRole("button", { name: copy.addOne, exact: true });
  await expect(main).toHaveText(copy.addOne);
  await expect(main.locator("svg")).toHaveCount(0);
  await main.focus();
  await expect(tip(page)).toBeHidden();
});

test("draws an action as its icon, its words its name", async ({ page }) => {
  await open(page);
  const button = importing(page);
  await expect(button.locator("svg")).toBeVisible();
  const box = await button.boundingBox();
  if (box === null) throw new Error("Import is not drawn");
  // A square, its words out of sight.
  expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
  await expect(tip(page)).toBeHidden();
});

test("shows the words of an action the pointer or the keyboard had reached before they came", async ({ page }) => {
  let come: () => void = () => undefined;
  await page.route(/\/ActionTips-[^/]*\.js$/, async (route) => {
    await new Promise<void>((resolve) => {
      come = resolve;
    });
    await route.continue();
  });
  await open(page);
  await importing(page).hover();
  await expect(tip(page)).toHaveCount(0);
  come();
  await expect(tip(page)).toHaveText(copy.importOne);

  await page.reload();
  await expect(importing(page)).not.toHaveAttribute("data-settling");
  await page.mouse.move(2, 2);
  await importing(page).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(importing(page)).toBeFocused();
  await expect(tip(page)).toHaveCount(0);
  come();
  await expect(tip(page)).toHaveText(copy.importOne);
});

test("shows an action's words above it as the pointer rests, and takes them away on Escape", async ({ page }) => {
  await open(page);
  await importing(page).hover();
  await expect(tip(page)).toBeVisible();
  await expect(tip(page)).toHaveText(copy.importOne);
  const button = await importing(page).boundingBox();
  const label = await tip(page).boundingBox();
  if (button === null || label === null) throw new Error("not drawn");
  expect(label.y + label.height).toBeLessThanOrEqual(button.y);

  await page.keyboard.press("Escape");
  await expect(tip(page)).toBeHidden();
});

// A window drawn narrower moves the action from under its words: they go, rather than stand over another part.
test("takes an action's words away as the window is resized", async ({ page }) => {
  await open(page);
  await importing(page).hover();
  await expect(tip(page)).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect(tip(page)).toBeHidden();
});

test("shows no words for an action the pointer passed over without resting", async ({ page }) => {
  await open(page);
  await importing(page).hover();
  await page.getByRole("heading", { level: 1, name: copy.title }).hover();
  await page.waitForTimeout(700);
  await expect(tip(page)).toBeHidden();
});

test("leaves a right-click at a desk to the browser's menu", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.addEventListener("contextmenu", (event) => {
      document.body.dataset.menuKept = String(!event.defaultPrevented);
    });
  });
  await importing(page).click({ button: "right" });
  await expect(page.locator("body")).toHaveAttribute("data-menu-kept", "true");
});

test("shows an action's words as the keyboard comes to it", async ({ page }) => {
  await open(page);
  await importing(page).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(importing(page)).toBeFocused();
  await expect(tip(page)).toHaveText(copy.importOne);
  await expect(tip(page)).toBeVisible();
});

test.describe("under a finger", () => {
  test.use({ hasTouch: true });

  test("shows an action's words on a long press, and the press does not act", async ({ page }) => {
    await open(page);
    const box = await importing(page).boundingBox();
    if (box === null) throw new Error("Import is not drawn");
    // The words load beside the page, and a press begun before them is only a press.
    await expect(tip(page)).toBeAttached();
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await expect(tip(page)).toBeVisible();
    await expect(tip(page)).toHaveText(copy.importOne);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // Long enough for a click that follows the press to have opened its drawer.
    await page.waitForTimeout(500);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
