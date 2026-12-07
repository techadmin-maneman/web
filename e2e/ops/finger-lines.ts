// A group's tick lines under a finger (packages/ui/field.module.css): on a touch screen each unruled line is a finger's
// height, each row of lines meets the row above it with no gap, and a press near a line's edge ticks that line.

import type { Locator } from "@playwright/test";
import { expect } from "../support.ts";

/** The smallest touch target, packages/brand/tokens.css's --tap. */
const TAP = 44;

/** Fails where a tick line in `group` is short of a finger, stands apart from or over the row above, or misses a press at
 * its edge. */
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
  for (const [index, line] of boxes.entries()) {
    const above = boxes[index - 1];
    // A line beside the one before it shares its row; one on a new row starts where that row ends.
    if (above === undefined || Math.abs(line.top - above.top) < 0.5) continue;
    expect(Math.abs(line.top - above.bottom), `${line.name} meets the row above`).toBeLessThan(0.5);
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
