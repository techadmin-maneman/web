// A table keeps to its panel between a phone and a desk: a wider one scrolls beneath its own rows' buttons, its words
// read through them. A column there is no room for gives way, its value beneath another's (packages/ui/Table.tsx), and
// where its head sorted, the Sort list comes in its place.

import type { Locator, Page } from "@playwright/test";
import { expect } from "../support.ts";
import { tables } from "../../packages/ui/words.ts";
import { plainSpaces } from "../../packages/web-kit/kept-whole.ts";

/** From a desk, by the widths a laptop has, down to the first past a phone's: 1410 is where a whole page's table has the
 * least room with every column still its own. */
const WIDTHS = [1440, 1410, 1366, 1280, 1180, 1024, 900, 768, 700, 601];

/** Expects the table to be no wider than what holds it, no words past their own cell, and every column that sorts to sort
 * still, at each width; leaves the window at the narrowest. `to` is the narrowest a table of many columns keeps to its
 * panel: below that it scrolls across. `inset` holds the words to their column too, clear of the cell's own padding. */
export async function expectTableFits(page: Page, table: Locator, { to = 601, inset = false } = {}): Promise<void> {
  for (const width of WIDTHS.filter((each) => each >= to)) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table).toBeVisible();
    const past = await table.evaluate(
      (drawn, { sortBy, inset }) => {
        const room = drawn.parentElement;
        const wordsEnd = (cell: Element) => {
          const words = document.createRange();
          words.selectNodeContents(cell);
          return words.getBoundingClientRect().right;
        };
        // Where a cell's words must end: at its own edge, or past the cells beside it that hold nothing, as a total's do.
        const roomEnd = (cell: Element) => {
          let last = cell;
          for (let next = cell.nextElementSibling; next !== null; next = next.nextElementSibling) {
            if (!next.checkVisibility()) continue;
            if ((next as HTMLElement).innerText.trim() !== "") break;
            last = next;
          }
          return (
            last.getBoundingClientRect().right - (inset ? parseFloat(getComputedStyle(last).paddingRight) - 0.5 : 0)
          );
        };
        // A cell that cuts its one line short with an ellipsis, as a concern's words are, holds more than it shows; and a
        // figure's room for a finger reaches past its cell where its words do not.
        const over = [...drawn.querySelectorAll("th, td")].filter(
          (cell) =>
            cell.checkVisibility() &&
            (inset ? !cell.textContent.startsWith("—") : cell.scrollWidth > cell.clientWidth) &&
            getComputedStyle(cell).textOverflow !== "ellipsis" &&
            wordsEnd(cell) > roomEnd(cell),
        );
        const label = [...document.querySelectorAll("label")].find(
          (each) => each.textContent === sortBy && drawn.closest("main section")?.contains(each) === true,
        );
        return {
          headGone: [...drawn.querySelectorAll("th[aria-sort]")].some((head) => !head.checkVisibility()),
          sortList: label?.control?.checkVisibility() ?? false,
          room: room === null ? 0 : room.scrollWidth - room.clientWidth,
          cells: over.map((cell) => cell.textContent),
        };
      },
      { sortBy: tables.sortBy, inset },
    );
    expect(past.room, `px past its room, the window ${String(width)} px wide`).toBeLessThanOrEqual(0);
    expect(past.cells, `words past their cell, the window ${String(width)} px wide`).toEqual([]);
    expect(past.sortList, `the Sort list where a head has gone, the window ${String(width)} px wide`).toBe(
      past.headGone,
    );
  }
}

/** Expects every row to be as tall as the others, no words on a second line for want of room, from a desk down to `to`;
 * save the rows that say `but`, a fact of their own. */
export async function expectRowsAlike(
  page: Page,
  table: Locator,
  { to = 1280, but }: { to?: number; but?: string } = {},
): Promise<void> {
  const all = table.locator("tbody tr");
  const rows = but === undefined ? all : all.filter({ hasNotText: but });
  for (const width of WIDTHS.filter((each) => each >= to)) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table).toBeVisible();
    const heights = await rows.evaluateAll((each) => each.map((row) => Math.round(row.getBoundingClientRect().height)));
    expect([...new Set(heights)], `the rows' heights, the window ${String(width)} px wide`).toHaveLength(1);
  }
}

/** The table's last row as it is read at a desk: its name, then what each column that adds up comes to. */
export async function expectTotals(page: Page, table: Locator, cells: readonly string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  const foot = table.locator("tfoot :is(th, td)");
  await expect
    .poll(async () => {
      const read = await foot.evaluateAll((all) => all.map((cell) => (cell as HTMLElement).innerText.trim()));
      return read.filter((words) => words !== "").map(plainSpaces);
    })
    .toEqual(cells.map(plainSpaces));
}

/** Expects the badge to stand under its own column's head, on one line and inside its cell, from a desk down to the
 * first width past a phone's. */
export async function expectBadgeInColumn(page: Page, table: Locator, head: string, words: string): Promise<void> {
  const badge = table.locator("tbody").getByText(words, { exact: true });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await expect(badge).toBeVisible();
    const drawn = await badge.evaluate((shown) => {
      const cell = shown.closest("td");
      const box = shown.getBoundingClientRect();
      const heads = shown.closest("table")?.querySelectorAll<HTMLElement>("thead th");
      return {
        head: heads?.[cell?.cellIndex ?? -1]?.innerText.trim(),
        past: cell === null ? Infinity : box.right - cell.getBoundingClientRect().right,
        lines: box.height > parseFloat(getComputedStyle(shown).minHeight) + 1 ? 2 : 1,
      };
    });
    const at = `"${words}", the window ${String(width)} px wide`;
    expect(drawn.head, `the head over ${at}`).toBe(head);
    expect(drawn.past, `px past its cell, ${at}`).toBeLessThanOrEqual(0);
    expect(drawn.lines, `lines of ${at}`).toBe(1);
  }
}

/** The cells that hold more than their width. A head's faint sort arrow, in the room between two columns, is left out. */
export const spilling = (table: Locator): Promise<string[]> =>
  table.evaluate((drawn) => {
    for (const sort of drawn.querySelectorAll<HTMLElement>("thead button")) sort.style.overflow = "clip";
    return [...drawn.querySelectorAll<HTMLElement>("th, td")]
      .filter((cell) => cell.offsetWidth > 0 && cell.scrollWidth > cell.clientWidth)
      .map((cell) => cell.textContent);
  });
