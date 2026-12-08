// What axe cannot see: whether a focused control is drawn as focused
// (WCAG 2.4.7), whether it is hidden under the fixed header or the sticky bar
// (2.4.11), and whether a page reflows into 320 px without scrolling sideways
// (1.4.10), and whether a button's words fit it on one line. Each of these can break while every axe run passes.

import type { Locator, Page } from "@playwright/test";
import { answerOpen, openDays, timesShown } from "./book-fixtures.ts";
import { expect, fakeTurnstile, test, visit } from "./support.ts";
import { wrappedButtons } from "./wrapped-buttons.ts";

test.beforeEach(async ({ page }) => {
  await fakeTurnstile(page);
});

/** Room around a drawn control for a focus ring outside it: an outline and its offset. */
const RING_ROOM = 8;

/**
 * The control's drawing, with room around it, before and after it takes the
 * keyboard's focus. A key press first, so the browser treats the focus as the
 * keyboard's, as it is for someone tabbing, and draws :focus-visible.
 */
async function drawnBeforeAndAfterFocus(page: Page, control: Locator, drawn: Locator): Promise<[Buffer, Buffer]> {
  await page.keyboard.press("Shift");
  await drawn.scrollIntoViewIfNeeded();
  const box = await drawn.boundingBox();
  if (box === null) throw new Error("the control is not drawn");
  const clip = {
    x: Math.max(0, box.x - RING_ROOM),
    y: Math.max(0, box.y - RING_ROOM),
    width: box.width + 2 * RING_ROOM,
    height: box.height + 2 * RING_ROOM,
  };
  const before = await page.screenshot({ clip, animations: "disabled" });
  // A key first, as a keyboard user's: the browser shows the ring for a focus that follows the keyboard.
  await page.keyboard.press("Shift");
  await control.focus();
  expect(await control.evaluate((input) => input.matches(":focus-visible"))).toBe(true);
  const after = await page.screenshot({ clip, animations: "disabled" });
  return [before, after];
}

test.describe("the booking form’s own controls show where the keyboard is", () => {
  for (const path of ["/book?state=served", "/r/RM4K7P?state=served"]) {
    test(`on ${path}: every date and time`, async ({ page }) => {
      await answerOpen(page, () => openDays());
      await visit(page, path);
      await timesShown(page);
      const controls = page.locator("form").locator('input[type="radio"], input[type="checkbox"]');
      await expect(controls.first()).toBeAttached();
      const seen = new Set<string>();
      for (const control of await controls.all()) {
        // One of each radio group: the group's radios are drawn alike.
        const group = (await control.getAttribute("name")) ?? "";
        const kind = `${(await control.getAttribute("type")) ?? ""}:${group}`;
        if (seen.has(kind) || !(await control.isEnabled())) continue;
        seen.add(kind);
        const drawn = control.locator("xpath=ancestor::label[1]");
        const [before, after] = await drawnBeforeAndAfterFocus(page, control, drawn);
        expect(after.equals(before), `${kind} looks the same focused as not`).toBe(false);
      }
      expect(seen.size).toBeGreaterThan(1);
    });
  }
});

/** Whether the focused element's middle is its own, not the header's or the sticky bar's drawn over it. */
function focusIsInSight(page: Page): Promise<{ what: string; inSight: boolean } | null> {
  return page.evaluate(() => {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || focused === document.body) return null;
    const box = focused.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return null;
    const x = Math.min(Math.max(box.left + box.width / 2, 0), window.innerWidth - 1);
    const y = Math.min(Math.max(box.top + box.height / 2, 0), window.innerHeight - 1);
    const top = document.elementFromPoint(x, y);
    const what = `${focused.tagName.toLowerCase()} "${focused.innerText.trim().slice(0, 40)}"`;
    return { what, inSight: top !== null && (focused.contains(top) || top.contains(focused)) };
  });
}

test("no control the keyboard reaches on the home page is hidden under the header or the sticky bar", async ({
  page,
}) => {
  // Where each control comes to rest is the question, so the page jumps to it rather than scrolling smoothly there.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const hidden: string[] = [];
  let previous = "";
  for (let stop = 0; stop < 120; stop += 1) {
    await page.keyboard.press("Tab");
    const seen = await focusIsInSight(page);
    if (seen === null) continue;
    if (seen.what === previous) break;
    previous = seen.what;
    if (!seen.inSight) hidden.push(seen.what);
  }
  expect(hidden).toEqual([]);
});

// The browser scrolls a link half below the foot of the screen only until its box shows, which leaves its ring cut off.
test("a link tabbed to from below the foot of the screen keeps its ring in view", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const privacy = page.locator("footer").getByRole("link", { name: "Privacy", exact: true });
  // The stop before it has the focus, and the page stands with Privacy half below the window or the sticky bar.
  const parked = await privacy.evaluate((link) => {
    const stops = [...document.querySelectorAll<HTMLElement>("footer :is(a[href], summary)")].filter((stop) =>
      stop.checkVisibility(),
    );
    stops[stops.indexOf(link as HTMLElement) - 1]?.focus({ preventScroll: true });
    const bar = document.querySelector<HTMLElement>("[data-sticky-bar]");
    const foot = window.innerHeight - (bar?.offsetHeight ?? 0);
    const box = link.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + box.bottom - foot - box.height / 2, behavior: "instant" });
    const { top, bottom } = link.getBoundingClientRect();
    const room = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom);
    return { foot, top, bottom, room: Number.isNaN(room) ? 0 : room, bar: bar?.getBoundingClientRect().height ?? 0 };
  });
  // The room a scroll keeps at the foot is the bar as drawn, its top rule included, not its rows alone.
  expect(parked.room).toBeGreaterThanOrEqual(parked.bar);
  expect(parked.top).toBeLessThan(parked.foot);
  expect(parked.bottom).toBeGreaterThan(parked.foot);
  await page.keyboard.press("Tab");
  await expect(privacy).toBeFocused();
  const ringBottom = await privacy.evaluate((link) => {
    const style = getComputedStyle(link);
    return link.getBoundingClientRect().bottom + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
  });
  expect(ringBottom).toBeLessThanOrEqual(parked.foot);
});

test("the pages reflow into 320 px, with nothing to scroll sideways", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390", "the width is set here, so one project is enough");
  await page.setViewportSize({ width: 320, height: 640 });
  const wide: string[] = [];
  for (const path of ["/", "/try", "/book", "/book?state=served", "/r/RM4K7P", "/r/RM4K7P?state=served"]) {
    if (path === "/") await page.goto(path);
    else await visit(page, path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 0) wide.push(`${path} is ${String(overflow)} px too wide`);
  }
  expect(wide).toEqual([]);
});

// "Book your free at-home consultation →" ran onto two lines on a phone.
test("keeps every button's words on one line", async ({ page }) => {
  const wrapped: string[] = [];
  for (const path of ["/", "/try", "/book", "/book?state=served", "/r/RM4K7P", "/r/RM4K7P?state=served"]) {
    if (path === "/") await page.goto(path);
    else await visit(page, path);
    // Down the page, so the islands that wait to be seen are drawn.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < height; y += 600)
      await page.evaluate((to) => {
        window.scrollTo(0, to);
      }, y);
    wrapped.push(...(await wrappedButtons(page)).map((button) => `${path}: ${button}`));
  }
  expect(wrapped).toEqual([]);
});
