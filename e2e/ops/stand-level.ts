// Whether buttons side by side are level, whatever each is drawn as: its words, or its icon.

import { expect, type Locator } from "@playwright/test";

export async function standLevel(...buttons: readonly Locator[]): Promise<void> {
  const middles = await Promise.all(
    buttons.map(async (button) => {
      const box = await button.boundingBox();
      if (box === null) throw new Error("a button is not drawn");
      return box.y + box.height / 2;
    }),
  );
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(0.5);
}
