// The line down Dispatch's day at the minute it is now: at its time under the hours in every row, over a visit and an
// empty stretch alike, moving as the minutes pass with nothing read again.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, BOARD, json } from "./fixtures.ts";
import { READ_BOARD } from "./dispatch-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";

const day = (page: Page) => page.getByRole("table", { name: opsCopy.dispatch.day.label("Fri 19 Sep") });

/** How far past noon each row's line stands by the hours over it, in minutes. */
const minutesPastNoon = (page: Page): Promise<number[]> =>
  day(page).evaluate((table) => {
    const left = (minute: number) =>
      table.querySelector(`th[data-step="${String(minute)}"]`)?.getBoundingClientRect().left ?? 0;
    const [noon, one] = [left(720), left(780)];
    return [...table.querySelectorAll("tbody tr")].map((row) => {
      const line = row.querySelector('[data-line="now"] line')?.getBoundingClientRect();
      return line === undefined ? Number.NaN : Math.round(((line.left - noon) / (one - noon)) * 60);
    });
  });

async function openAt(page: Page, time: string): Promise<void> {
  await page.clock.install({ time });
  await answer(page, { [READ_BOARD]: json(BOARD) });
  await page.goto("/dispatch?view=day");
  await expect(day(page)).toBeVisible();
}

test("stands at its minute in every row, and moves as the minutes pass", async ({ page }) => {
  await openAt(page, "2025-09-19T12:20:00+05:30");
  const each = (minutes: number) => BOARD.technicians.map(() => minutes);
  await expect.poll(() => minutesPastNoon(page)).toEqual(each(20));

  await page.clock.fastForward("25:00");
  await expect.poll(() => minutesPastNoon(page)).toEqual(each(45));
});

test("is not drawn outside the hours the day shows", async ({ page }) => {
  await openAt(page, "2025-09-19T07:10:00+05:30");
  await expect(day(page).locator('[data-line="now"]')).toHaveCount(0);
});
