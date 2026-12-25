// The site's first page with a browser's own text at 130% on a phone: every word grows, none is cut and nothing scrolls
// sideways (./holds.ts). Each app's first page is held the same way in its own folder: ./app/text-grows.e2e.ts,
// ./ops/text-grows.e2e.ts and ./tech/text-grows.e2e.ts.

import { growsWith } from "./holds.ts";
import { expect, test } from "./support.ts";

test("the site's home page holds its words at 130% text", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390", "the width is set here, so one project is enough");
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  await growsWith(page, { width: 390, text: 1.3 }, "the home page");
});
