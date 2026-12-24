// What fills a panel to its edge turns the panel's round corners with it: a table's heads and a phone's rows, under a
// panel whose title is hidden, as the page says it already.

import { expect, test } from "../support.ts";
import { open as openTasks } from "./tasks-fixtures.ts";

for (const [name, width] of [
  ["a table's heads", 1440],
  ["a phone's rows", 390],
] as const) {
  test(`${name} stay inside the panel's round corners`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openTasks(page);
    const panel = page.getByRole("main").locator("[data-panel]").first();
    await expect(panel.locator("th, li").first()).toBeVisible();
    const square = await panel.evaluate((box) => {
      const edge = box.getBoundingClientRect();
      const filled = [...box.querySelectorAll("*")].filter(
        (each) => !getComputedStyle(each).backgroundColor.endsWith(", 0)"),
      );
      return filled
        .filter((each) => {
          const at = each.getBoundingClientRect();
          return at.width > 0 && at.top - edge.top < 4 && at.left - edge.left < 4;
        })
        .map((each) => ({ tag: each.tagName, corner: parseFloat(getComputedStyle(each).borderTopLeftRadius) }));
    });
    expect(square.length).toBeGreaterThan(0);
    expect(square.filter(({ corner }) => corner < 10)).toEqual([]);
  });
}
