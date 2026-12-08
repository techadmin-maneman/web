// A table keeps to its panel between a phone and a desk: a wider one scrolls beneath its own rows' buttons, its words
// read through them. A column there is no room for gives way, its value beneath another's (packages/ui/Table.tsx), and
// where its head sorted, the Sort list comes in its place.

import type { Locator, Page } from "@playwright/test";
import { expect } from "../support.ts";
import { tables } from "../../packages/ui/words.ts";

/** From a narrow laptop down to the first width past a phone's. */
const WIDTHS = [1180, 1024, 900, 768, 700, 601];

/** Expects the table to be no wider than what holds it, no words past their own cell, and every column that sorts to sort
 * still, at each width; leaves the window at the narrowest. */
export async function expectTableFits(page: Page, table: Locator): Promise<void> {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table).toBeVisible();
    const past = await table.evaluate((drawn, sortBy) => {
      const room = drawn.parentElement;
      const over = [...drawn.querySelectorAll("th, td")].filter((cell) => cell.scrollWidth > cell.clientWidth);
      const label = [...document.querySelectorAll("label")].find(
        (each) => each.textContent === sortBy && drawn.closest("main section")?.contains(each) === true,
      );
      return {
        headGone: [...drawn.querySelectorAll("th[aria-sort]")].some((head) => !head.checkVisibility()),
        sortList: label?.control?.checkVisibility() ?? false,
        room: room === null ? 0 : room.scrollWidth - room.clientWidth,
        cells: over.map((cell) => cell.textContent),
      };
    }, tables.sortBy);
    expect(past.room, `px past its room, the window ${String(width)} px wide`).toBeLessThanOrEqual(0);
    expect(past.cells, `words past their cell, the window ${String(width)} px wide`).toEqual([]);
    expect(past.sortList, `the Sort list where a head has gone, the window ${String(width)} px wide`).toBe(
      past.headGone,
    );
  }
}
