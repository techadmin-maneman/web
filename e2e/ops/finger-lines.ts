// A group's tick lines under a finger (packages/ui/field.module.css): on a touch screen each unruled line is a finger's
// height, the lines touch without overlapping, and a press near a line's edge ticks that line.

import type { Locator } from "@playwright/test";
import { expect } from "../support.ts";

/** The smallest touch target, packages/brand/tokens.css's --tap. */
const TAP = 44;

/** Fails where a tick line in `group` is short of a finger, overlaps another, or misses a press at its edge. */
export async function expectFingerLines(group: Locator): Promise<void> {
  const page = group.page();
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "a touch screen").toBe(true);
  const lines = group.locator("label");
  const boxes = await lines.evaluateAll((labels) =>
    labels.map((label) => {
      const { top, bottom, left, right } = label.getBoundingClientRect();
      return { name: label.textContent.trim(), top, bottom, left, right };
    }),
  );
  expect(boxes.length, "tick lines").toBeGreaterThan(1);
  for (const box of boxes) expect(box.bottom - box.top, box.name).toBeGreaterThanOrEqual(TAP);
  for (const [index, one] of boxes.entries()) {
    for (const other of boxes.slice(index + 1)) {
      const apart =
        one.bottom <= other.top + 0.5 ||
        other.bottom <= one.top + 0.5 ||
        one.right <= other.left + 0.5 ||
        other.right <= one.left + 0.5;
      expect(apart, `${one.name} and ${other.name} overlap`).toBe(true);
    }
  }
  for (const [index, { name }] of boxes.entries()) {
    const line = lines.nth(index);
    await line.scrollIntoViewIfNeeded();
    const box = await line.evaluate((label) => label.getBoundingClientRect().toJSON() as DOMRect);
    const tick = line.getByRole("checkbox");
    const was = await tick.isChecked();
    await page.touchscreen.tap(box.left + 8, box.top + 2);
    await expect(tick, `a press at ${name}'s top edge`).toBeChecked({ checked: !was });
    await page.touchscreen.tap(box.left + 8, box.bottom - 2);
    await expect(tick, `a press at ${name}'s foot`).toBeChecked({ checked: was });
  }
}
