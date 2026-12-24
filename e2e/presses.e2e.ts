// Under a finger a control answers 48 px across. The site's stacked lines stand closer than that, and a press anywhere on
// one is still its own (./presses.ts).

import { expectAFinger, expectPressesTheirOwn } from "./presses.ts";
import { openFooterGroups, test } from "./support.ts";

test.use({ hasTouch: true, isMobile: true });

test("gives a press on a footer's link to it alone", async ({ page }) => {
  await page.goto("/guides");
  await openFooterGroups(page);
  await expectAFinger(page);
  await page.locator("footer").getByRole("link").first().scrollIntoViewIfNeeded();
  await expectPressesTheirOwn(page);
  await page.locator("footer").getByRole("link").last().scrollIntoViewIfNeeded();
  await expectPressesTheirOwn(page);
});
