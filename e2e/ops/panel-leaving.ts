// What is seen of a panel closing on the console (packages/ui/overlay-leave.ts): its copy, held against the panel as it
// stood open, and how it moves.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";

interface Left {
  /** The name of the movement the copy goes by. */
  readonly moves: string;
  /** What stands elsewhere in the copy, or at another size, than it did in the panel open. */
  readonly moved: readonly string[];
  readonly parts: number;
}

/** Watches the panel open now, a dialog or a popover, and answers what its copy was as it began to leave. */
export async function leavingOf(page: Page, close: () => Promise<void>): Promise<Left> {
  await expect(page.locator("dialog[open], [popover]:popover-open").last()).toBeVisible();
  await page.evaluate(() => {
    type Place = readonly [string, number, number, number, number];
    const placesIn = (panel: Element): Place[] =>
      [panel, ...panel.querySelectorAll("*")]
        .filter((each) => each.closest("svg") === null)
        .map((each) => {
          const { left, top, width, height } = each.getBoundingClientRect();
          const words = each.children.length === 0 ? each.textContent.slice(0, 30) : "";
          return [`${each.localName} ${words}`.trim(), left, top, width, height] as const;
        });
    const panel = [...document.querySelectorAll("dialog[open], [popover]:popover-open")].at(-1);
    if (panel === undefined) throw new Error("no panel is open");
    const open = placesIn(panel);
    const seen = new Promise<Left>((resolve) => {
      new MutationObserver((_, watching) => {
        const copy = document.querySelector("[data-leaving]");
        if (copy === null) return;
        watching.disconnect();
        const moves = getComputedStyle(copy).animationName;
        // Held where it begins, as a panel that slides is on its way at once.
        for (const each of copy.getAnimations()) {
          each.pause();
          each.currentTime = 0;
        }
        const left = placesIn(copy);
        for (const each of copy.getAnimations()) each.play();
        const moved = open.flatMap((was, at) => {
          const is = left[at];
          if (is === undefined) return [`${was[0]}: gone`];
          const same = was.every((each, n) =>
            typeof each === "number" ? Math.abs(each - Number(is[n])) <= 1 : each === is[n],
          );
          return same ? [] : [`${was.join(" ")} => ${is.join(" ")}`];
        });
        resolve({ moves, moved, parts: left.length });
      }).observe(document.body, { childList: true, subtree: true });
    });
    Object.assign(window, { leavingSeen: seen });
  });
  await close();
  return page.evaluate(() => (window as unknown as { leavingSeen: Promise<Left> }).leavingSeen);
}

/** Nothing of a panel is left on the page: no dialog open, no copy of one. */
export async function expectNoPanel(page: Page): Promise<void> {
  await expect(page.locator("dialog[open], [data-leaving]")).toHaveCount(0);
}
