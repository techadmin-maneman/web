// The technician's Today with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways (../holds.ts);
// the minutes of a word to a client, each in its pill; and a payslip's month, whole on its line.

import * as techCopy from "../../apps/tech/src/content.ts";
import { growsWith, holds, LARGER_TEXT, named } from "../holds.ts";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";

test("Today holds its words at larger text", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading").first()).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `Today at ${String(size.width)} px, ${String(size.text)}`);
});

for (const language of ["en", "hi"])
  test(`the minutes of a word to a client keep inside their pills, ${language}`, async ({ page }) => {
    await fakeTech(page);
    await page.goto("/");
    await page.getByRole("button", { name: techCopy.today.message("Rohit") }).waitFor();
    await page.evaluate((chosen) => {
      window.localStorage.setItem("mm-tech-language", chosen);
    }, language);
    await page.reload();
    await page.getByRole("button", { name: /Rohit/ }).and(page.locator("[aria-label]")).first().click();
    const minutes = page.getByRole("dialog").getByRole("radio");
    await expect(minutes).toHaveCount(5);
    for (const size of [
      { width: 390, zoom: 1 },
      { width: 320, zoom: 1 },
      { width: 320, zoom: 1.3 },
      { width: 390, zoom: 2 },
    ])
      await holds(page, size, named(size), "dialog[open] [role=group]");
    // Five to a row on an ordinary phone, at its own text size.
    await page.setViewportSize({ width: 390, height: 844 });
    const tops = await minutes.evaluateAll((pills) => pills.map((pill) => pill.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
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

for (const language of ["en", "hi"])
  test(`keeps the three tiles in one row, their words whole, at 360 px with the text at 130%, in ${language}`, async ({
    page,
  }) => {
    await page.addInitScript((lang) => {
      window.localStorage.setItem("mm-tech-language", lang);
    }, language);
    await fakeTech(page);
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto(`/jobs/${JOB_ID}`);
    const call = page.locator('main a[href^="tel:"]');
    await expect(call).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.setProperty("zoom", "1.3");
    });
    const tiles = await call.evaluate((tile) =>
      [...(tile.parentElement?.children ?? [])].map((each) => {
        const word = each.querySelector("span:last-of-type")?.getBoundingClientRect();
        const { top, left, right } = each.getBoundingClientRect();
        return { top, isWhole: word !== undefined && word.left >= left && word.right <= right };
      }),
    );
    expect(tiles).toHaveLength(3);
    expect(new Set(tiles.map(({ top }) => top)).size).toBe(1);
    expect(tiles.every(({ isWhole }) => isWhole)).toBe(true);
  });
