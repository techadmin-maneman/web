// A control drawn smaller than a finger answers past its edges (packages/brand/tokens.css, --reach), and that reach must
// never lie over the control beside it: a press anywhere on a control is its own.

import type { Locator, Page } from "@playwright/test";
import { expect } from "./support.ts";

/** Each control in the window whose own box a press at its top, foot, side or middle gives to another control's reach. */
const coveredPresses = (page: Page) =>
  page.evaluate(() => {
    const CONTROL = "button, a[href], input, select, textarea, summary, label";
    const whole = (each: Element) => each.closest("label") ?? each;
    const named = (each: Element) => (each.getAttribute("aria-label") ?? each.textContent).trim();
    const noReach = new CSSStyleSheet();
    noReach.replaceSync("*::before, *::after { pointer-events: none !important; }");
    const pressed = (at: readonly (readonly [number, number])[]) =>
      at.map(([x, y]) => document.elementFromPoint(x, y)?.closest(CONTROL) ?? null);
    const drawn = [...document.querySelectorAll(CONTROL)].flatMap((each) => {
      const box = each.getClientRects()[0];
      if (box === undefined || box.width < 6 || box.height < 6) return [];
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return [];
      return [
        {
          each: whole(each),
          at: [
            [x, y],
            [x, box.top + 1],
            [x, box.bottom - 1],
            [box.left + 1, y],
            [box.right - 1, y],
          ] as const,
        },
      ];
    });
    const reached = drawn.map(({ at }) => pressed(at));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, noReach];
    const alone = drawn.map(({ at }) => pressed(at));
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== noReach);
    const covered = drawn.flatMap(({ each }, index) =>
      (reached[index] ?? []).flatMap((hit, point) => {
        const own = alone[index]?.[point] ?? null;
        const isTaken = own !== null && whole(own) === each && (hit === null || whole(hit) !== each);
        return isTaken ? [`${named(each)}, under ${hit === null ? "what is no control" : named(hit)}`] : [];
      }),
    );
    return { controls: drawn.length, covered: [...new Set(covered)] };
  });

/** Fails where a control in the window lies under the reach of the one beside it. */
export async function expectPressesTheirOwn(page: Page): Promise<void> {
  const { controls, covered } = await coveredPresses(page);
  expect(controls, "controls in the window").toBeGreaterThan(0);
  expect(covered, "controls under another's reach").toEqual([]);
}

/** Fails where a finger 23 px above or beneath a control's middle does not press it. */
export async function expectAFingersHeight(control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const presses = await control.evaluate((drawn) => {
    const { left, top, width, height } = drawn.getBoundingClientRect();
    return [-23, 23].map((from) =>
      drawn.contains(document.elementFromPoint(left + width / 2, top + height / 2 + from)),
    );
  });
  expect(presses, "above and beneath its middle").toEqual([true, true]);
}

/** Fails where the page does not take a finger, whose reach is the wider. */
export async function expectAFinger(page: Page): Promise<void> {
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "a touch screen").toBe(true);
}
