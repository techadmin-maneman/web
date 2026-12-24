// Under a finger a control answers 48 px across. The site's stacked lines stand closer than that, and a press anywhere on
// one is still its own (./presses.ts).

import { AGREE_TERMS } from "./book-fixtures.ts";
import { expectAFinger, expectPressesTheirOwn } from "./presses.ts";
import { expect, openFooterGroups, test, visit } from "./support.ts";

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

test("gives a press on an agreement on /book to it alone", async ({ page }) => {
  await visit(page, "/book");
  const agreement = page.getByRole("checkbox", { name: AGREE_TERMS });
  await expect(agreement).toBeAttached();
  await expectAFinger(page);
  await agreement.scrollIntoViewIfNeeded();
  await expectPressesTheirOwn(page);
});
