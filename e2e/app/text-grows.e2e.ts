// The client app's Home with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways (../holds.ts).

import { growsWith, LARGER_TEXT } from "../holds.ts";
import { expect, test } from "../support.ts";
import { signedIn } from "./text-sizes.ts";

test("Home holds its words at larger text", async ({ page }) => {
  await signedIn(page);
  await expect(page.locator("h1").first()).toBeVisible();
  for (const size of LARGER_TEXT) await growsWith(page, size, `Home at ${String(size.width)} px, ${String(size.text)}`);
});
