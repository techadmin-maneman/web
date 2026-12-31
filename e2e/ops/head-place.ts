// Where a control stands in its panel's head, whatever has arrived above the panel meanwhile.

import type { Locator } from "@playwright/test";

/** How far in, and how far down, the control starts from the panel's title. */
export async function placeFrom(title: Locator, control: Locator): Promise<{ across: number; down: number }> {
  const [from, to] = [await title.boundingBox(), await control.boundingBox()];
  if (from === null || to === null) throw new Error("the title or the control is not drawn");
  return { across: Math.round(to.x - from.x), down: Math.round(to.y - from.y) };
}
