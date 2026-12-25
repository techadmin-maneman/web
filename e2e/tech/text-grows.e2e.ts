// The technician's Today with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways (../holds.ts).

import { growsWith, LARGER_TEXT } from "../holds.ts";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";

test("Today holds its words at larger text", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/");
  await expect(page.getByRole("heading").first()).toBeVisible();
  for (const size of LARGER_TEXT)
    await growsWith(page, size, `Today at ${String(size.width)} px, ${String(size.text)}`);
});
