// The technician's Today with a browser's own text at 130% on a phone: no word cut, nothing sideways (../holds.ts).

import { growsWith } from "../holds.ts";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";

test("Today holds its words at 130% text", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await growsWith(page, { width: 390, text: 1.3 }, "Today");
});
