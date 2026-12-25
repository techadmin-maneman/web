// What axe cannot see in the technician app: a screen that scrolls sideways on a phone 320 px wide (WCAG
// 1.4.10), its board drawn at 390 and the narrowest phones in use 320; and a choice's name lighter than drawn.

import { expect, test } from "../support.ts";
import { JOB_ID } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";

const SCREENS = ["/", `/jobs/${JOB_ID}`, `/jobs/${JOB_ID}/checklist`, "/waiting"] as const;

test("reflows Today, a job’s card, a step and the waiting list into 320 px without scrolling sideways", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await fakeTech(page);
  for (const path of SCREENS) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide, `${path} scrolls sideways`).toBeLessThanOrEqual(320);
  }
});

test("a choice of the job’s result is named in the medium weight", async ({ page }) => {
  await fakeTech(page);
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  const names = page.getByRole("radio").locator("xpath=following-sibling::span");
  await expect(names.first()).toBeVisible();
  const drawn = await names.evaluateAll((all) =>
    all.map((name) => [getComputedStyle(name).fontSize, getComputedStyle(name).fontWeight].join(" ")),
  );
  expect(new Set(drawn)).toEqual(new Set(["16px 500"]));
});

test("draws Call ops and WhatsApp ops side by side at 390 px, each on one line", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/kit");
  const links = page.getByRole("main").locator('a[href^="tel:"], a[href*="wa.me"], a[href*="whatsapp"]');
  await expect(links).toHaveCount(2);
  const drawn = await links.evaluateAll((all) =>
    all.map((link) => {
      const words = document.createRange();
      words.selectNodeContents(link.lastChild ?? link);
      return { top: link.getBoundingClientRect().top, lines: words.getClientRects().length };
    }),
  );
  expect(drawn.map(({ lines }) => lines)).toEqual([1, 1]);
  expect(drawn[0]?.top).toBe(drawn[1]?.top);
});
