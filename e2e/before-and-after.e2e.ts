// The home page's befores and afters: one handle and one place for their words, and one result fading into the next.

import type { Locator } from "@playwright/test";
import { expect, test } from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";

/** The results' pairs on the page two frames after a press, by where each divider stands and whether it is leaving. */
const pairsAfter = (press: Locator) =>
  press.evaluate(async (button: HTMLElement) => {
    button.click();
    await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
    const ranges = button.closest("section")?.querySelectorAll<HTMLInputElement>('input[type="range"]') ?? [];
    return [...ranges].map((range) => ({
      at: range.value,
      leaving: range.closest('[inert][aria-hidden="true"]') !== null,
    }));
  });

// The pair leaving lies over the next for a moment, its divider where it was left, out of a reader's and a key's way.
test("results: one pair fades into the next, then is gone, however fast the next is asked for", async ({ page }) => {
  await page.goto("/");
  const results = page.locator('[data-section="results"]');
  await results.scrollIntoViewIfNeeded();
  await expect(results.locator("astro-island")).not.toHaveAttribute("ssr", "");
  const slider = results.getByRole("slider", { name: siteCopy.results.sliderLabel });
  await slider.press("End");
  await expect(slider).toHaveValue("100");

  const next = results.getByRole("button", { name: siteCopy.results.next });
  const [once, twice] = [await pairsAfter(next), await pairsAfter(next)];
  expect(once).toEqual([
    { at: "46", leaving: false },
    { at: "100", leaving: true },
  ]);
  // Pressed again before the first had gone: the one last shown leaves, and no other is left.
  expect(twice).toEqual([
    { at: "46", leaving: false },
    { at: "46", leaving: true },
  ]);
  await expect(results.locator('input[type="range"]')).toHaveCount(1);
  await expect(results.getByText("3 of 4")).toBeVisible();
});

test("both befores and afters have one handle and their words in the top corners", async ({ page }) => {
  await page.goto("/");
  for (const section of ["results", "teaser"]) {
    const slider = page.locator(`[data-section="${section}"] input[type="range"]`);
    await slider.scrollIntoViewIfNeeded();
    const drawn = await slider.evaluate((range) => {
      const stage = range.parentElement;
      const handle = stage?.querySelector("svg")?.parentElement;
      if (!stage || !handle) throw new Error("no handle");
      const { left, right, top } = stage.getBoundingClientRect();
      const look = getComputedStyle(handle);
      const words = [...stage.querySelectorAll("span > span")].map((word) => {
        const box = word.getBoundingClientRect();
        return [Math.round(Math.min(box.left - left, right - box.right)), Math.round(box.top - top)];
      });
      const line = handle.previousElementSibling?.getBoundingClientRect().width;
      return { handle: [handle.offsetWidth, handle.offsetHeight, look.borderRadius], line, words };
    });
    expect(drawn, section).toEqual({
      handle: [44, 44, "50%"],
      line: 2,
      words: [
        [12, 12],
        [12, 12],
      ],
    });
  }
});

test.describe("with less motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("one result takes the last one's place at once", async ({ page }) => {
    await page.goto("/");
    const results = page.locator('[data-section="results"]');
    await results.scrollIntoViewIfNeeded();
    await expect(results.locator("astro-island")).not.toHaveAttribute("ssr", "");
    const next = results.getByRole("button", { name: siteCopy.results.next });
    expect(await pairsAfter(next)).toEqual([{ at: "46", leaving: false }]);
    await expect(results.getByText("2 of 4")).toBeVisible();
  });
});
