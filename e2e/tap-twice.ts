// A finger that taps one spot twice, as an impatient or a gloved one does: whatever the first tap brings there takes
// the second (docs/decisions/0058-one-tap-per-intent.md). A question must not (packages/ui/useRead.ts).

import type { Locator, Page } from "@playwright/test";

/** How long after the first tap the second comes: the quickest a finger is, to just short of when a question listens. */
export const SECOND_TAPS = [60, 150, 300, 450];

/** Taps what `opener` is, at its right, where a question's act comes to stand, and the same spot again `after` ms. */
export async function tapTwice(page: Page, opener: Locator, after: number): Promise<void> {
  // Once it takes a press: nothing in a sheet does in its first half second.
  await opener.click({ trial: true });
  const box = await opener.boundingBox();
  if (box === null) throw new Error("nothing to tap");
  const spot = [box.x + box.width * 0.75, box.y + box.height / 2] as const;
  await page.mouse.click(...spot);
  await page.waitForTimeout(after);
  await page.mouse.click(...spot);
}
