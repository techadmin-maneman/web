// A write pressed twice before the console can draw in between, as a double-click or an impatient second press is:
// it reaches the API once (docs/decisions/0058-one-tap-per-intent.md).

import { expect, type Locator } from "@playwright/test";

/**
 * Presses `button` twice in one go, so the second press lands before the first has made it busy. A question takes no
 * press until it can be read (packages/ui/useRead.ts), which a click made by script does not wait for.
 */
export async function pressTwice(button: Locator): Promise<void> {
  await expect(button).toBeVisible();
  await expect(button.page().locator("dialog[data-unread]")).toHaveCount(0);
  await button.evaluate((element: HTMLElement) => {
    element.click();
    element.click();
  });
}
