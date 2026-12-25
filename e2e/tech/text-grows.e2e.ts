// The technician's Today with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways (../holds.ts);
// and a payslip's month, whole on its line.

import { growsWith, LARGER_TEXT } from "../holds.ts";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";

test("Today holds its words at larger text", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading").first()).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `Today at ${String(size.width)} px, ${String(size.text)}`);
});

test("a payslip's month stands whole on one line, its net pay beneath where there is no room beside it", async ({
  page,
}) => {
  await fakeTech(page);
  await page.goto("/payslips");
  const months = page.getByRole("listitem").getByText(/^(January|December)\s20\d\d$/);
  await expect(months).toHaveCount(2);
  for (const { width, text } of LARGER_TEXT) {
    await page.setViewportSize({ width, height: 760 });
    const lines = await months.evaluateAll((titles, by) => {
      document.documentElement.style.fontSize = `${String(by * 100)}%`;
      return titles.map((title) => {
        const words = document.createRange();
        words.selectNodeContents(title);
        return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
      });
    }, text);
    expect(lines, `${String(width)} px, text at ${String(text * 100)}%`).toEqual([1, 1]);
  }
});
