// The site's first page with a browser's own text at 130% and 200% on a phone: every word grows, none is cut and nothing scrolls
// sideways (./holds.ts). Each app's first page is held the same way in its own folder: ./app/text-grows.e2e.ts,
// ./ops/text-grows.e2e.ts and ./tech/text-grows.e2e.ts.

import { growsWith, LARGER_TEXT } from "./holds.ts";
import { expect, test } from "./support.ts";

test("the site's home page holds its words at larger text", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390", "the width is set here, so one project is enough");
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `the home page at ${String(size.width)} px, ${String(size.text)}`);
});
