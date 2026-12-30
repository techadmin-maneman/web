// How Schedule's day is laid out (packages/ui/DayColumn.tsx), measured on the engine a test runs on: browsers share a
// table's spare height differently, so Chromium (./schedule.e2e.ts) and WebKit (./ios.e2e.ts) both hold it.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID, todayInIndia } from "./fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";
import { tab } from "./tabs.ts";

/** Every row is one height, each hour's words stand on its line, and at 10:00 am now is a third down a job from 9:30 to 11. */
export async function expectHoursInStep(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date(`${todayInIndia()}T04:30:00.000Z`));
  await fakeTech(page);
  await page.goto("/");
  await tab(page, techCopy.tabs.schedule).click();
  await expect(page.locator(`table a[href="/jobs/${JOB_ID}"]`)).toBeVisible();
  const { rows, words, now } = await page.getByRole("table").evaluate((table, job) => {
    const hours = [...table.querySelectorAll("th")];
    const block = table.querySelector(`a[href="/jobs/${job}"]`)?.closest("td");
    const box = block?.getBoundingClientRect();
    const line = block?.querySelector("svg line")?.getBoundingClientRect();
    return {
      rows: [...table.querySelectorAll("tr")].slice(0, -1).map((row) => row.getBoundingClientRect().height),
      words: hours.map((hour) => {
        const said = hour.querySelector("span")?.getBoundingClientRect();
        return Math.abs((said?.top ?? 0) - hour.getBoundingClientRect().top);
      }),
      now: box === undefined || line === undefined ? null : (line.top - box.top) / box.height,
    };
  }, JOB_ID);
  expect(rows.length).toBeGreaterThan(100);
  expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(0.1);
  expect(Math.max(...words)).toBeLessThan(1);
  expect(now).toBeCloseTo(1 / 3, 1);
}
