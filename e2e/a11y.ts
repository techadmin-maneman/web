// What axe-core finds on a page against WCAG 2.2 AA, rule by rule. A test expects none.

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

export const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** The rules the page breaks. `scope` narrows or widens what axe reads, as `(axe) => axe.include("main")`. */
export async function axeViolations(
  page: Page,
  scope: (axe: AxeBuilder) => AxeBuilder = (axe) => axe,
): Promise<string[]> {
  const results = await atRest(page, () => scope(new AxeBuilder({ page }).withTags(WCAG_22_AA)).analyze());
  return results.violations.map((violation) => violation.id);
}

/**
 * Runs a check with the page at rest: under reduced motion nothing moves, on every surface, and a fade still under way
 * is let end, but for a spinner's, which has no end. The page's own preference is put back after.
 */
export async function atRest<T>(page: Page, check: () => Promise<T>): Promise<T> {
  const reduced = await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    await page.evaluate(async () => {
      const fades = () =>
        document.getAnimations().filter(({ effect, playState }) => {
          return playState !== "finished" && effect?.getComputedTiming().endTime !== Infinity;
        });
      // Those begun meanwhile too, as what was waited for fades in over the shape that stood for it.
      while (fades().length > 0) await Promise.allSettled(fades().map((animation) => animation.finished));
    });
    return await check();
  } finally {
    if (!reduced) await page.emulateMedia({ reducedMotion: "no-preference" });
  }
}
