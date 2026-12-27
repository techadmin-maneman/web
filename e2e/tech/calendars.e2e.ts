// The technician app's one period, the days of a leave, in its sheet at every width and text size, in English and in Hindi
// (../calendars.ts).

import type { Page } from "@playwright/test";
import * as techCopy from "../../apps/tech/src/content.ts";
import { calendarHolds, WINDOWS } from "../calendars.ts";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";

async function openLeave(page: Page) {
  await page.goto("/leave");
  const days = page.getByRole("main").locator("button[aria-haspopup=dialog]").first();
  await expect(days).toBeVisible();
  return days;
}

for (const [sized, windows] of Object.entries(WINDOWS)) {
  test(`the days of a leave hold their calendar in English, ${sized}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-04T06:00:00.000Z"));
    await fakeTech(page);
    await calendarHolds(page, windows, techCopy.leave.dates, () => openLeave(page));
  });

  test(`the days of a leave hold their calendar in Hindi, ${sized}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-04T06:00:00.000Z"));
    const fake = await fakeTech(page);
    fake.signedIn = false;
    await page.goto("/");
    await page.getByRole("button", { name: techCopy.languageNames.hi }).click();
    fake.signedIn = true;
    await calendarHolds(page, windows, "तारीखें", () => openLeave(page));
  });
}
