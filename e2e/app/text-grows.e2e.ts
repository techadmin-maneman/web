// The client app's Home with a browser's own text at 130% on a phone: no word cut, nothing sideways (../holds.ts).

import { growsWith } from "../holds.ts";
import { expect, test } from "../support.ts";
import { signedIn } from "./text-sizes.ts";

test("Home holds its words at 130% text", async ({ page }) => {
  await signedIn(page);
  await expect(page.locator("h1").first()).toBeVisible();
  await growsWith(page, { width: 390, text: 1.3 }, "Home");
});
