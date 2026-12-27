// What axe-core finds on a page against WCAG 2.2 AA, rule by rule, and each box that stands off its label or its words
// (./box-rooms.ts), so every form a test scans is held to one gap. A test expects none.

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { boxesOutOfPlace } from "./box-rooms.ts";

export const WCAG_22_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** The rules the page breaks, and its boxes out of place. `scope` narrows or widens what axe reads, as `(axe) => axe.include("main")`. */
export async function axeViolations(
  page: Page,
  scope: (axe: AxeBuilder) => AxeBuilder = (axe) => axe,
): Promise<string[]> {
  const [results, boxes] = await atRest(page, async () => [
    await scope(new AxeBuilder({ page }).withTags(WCAG_22_AA)).analyze(),
    await boxesOutOfPlace(page),
  ]);
  return [...results.violations.map((violation) => violation.id), ...boxes];
}

/** Waits until no fade is under way, and marks any that begins from then on. */
const settled = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const fades = () =>
      document.getAnimations().filter(({ effect, playState }) => {
        return playState !== "finished" && effect?.getComputedTiming().endTime !== Infinity;
      });
    // Those begun meanwhile too, as what was waited for fades in over the shape that stood for it.
    while (fades().length > 0) await Promise.allSettled(fades().map((animation) => animation.finished));
    const { documentElement: root } = document;
    root.removeAttribute("data-faded");
    if (root.hasAttribute("data-watched")) return;
    root.setAttribute("data-watched", "");
    // A stylesheet's says so as it begins; one a script begins (packages/ui/motion.ts) does not, so it is heard at its call.
    document.addEventListener("animationstart", () => {
      if (fades().length > 0) root.setAttribute("data-faded", "");
    });
    const animate = Reflect.get(Element.prototype, "animate") as (...how: unknown[]) => Animation;
    Reflect.set(Element.prototype, "animate", function (this: Element, ...how: unknown[]) {
      root.setAttribute("data-faded", "");
      return animate.apply(this, how);
    });
  });

/** How often a page may be read again: one that fades for good is read as it is. */
const READS = 3;

/**
 * Runs a check with the page at rest: under reduced motion nothing moves, on every surface, and a fade still under way
 * is let end, but for a spinner's, which has no end. A page whose answer came as it was read was read half faded in, so it
 * is read again. The page's own preference is put back after.
 */
export async function atRest<const T>(page: Page, check: () => Promise<T>): Promise<T> {
  const reduced = await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    for (let read = 1; ; read += 1) {
      await settled(page);
      const found = await check();
      if (read === READS || (await page.locator("html[data-faded]").count()) === 0) return found;
    }
  } finally {
    if (!reduced) await page.emulateMedia({ reducedMotion: "no-preference" });
  }
}
