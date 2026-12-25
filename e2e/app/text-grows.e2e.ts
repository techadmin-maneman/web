// The client app's Home with a browser's own text at 130% and 200% on a phone: no word cut, nothing sideways (../holds.ts);
// and a payment's row, whose arrow stays beside its amount.

import { growsWith, LARGER_TEXT } from "../holds.ts";
import { expect, test } from "../support.ts";
import { signedIn } from "./text-sizes.ts";

test("Home holds its words at larger text", async ({ page }) => {
  await signedIn(page);
  await expect(page.locator("h1").first()).toBeVisible();
  for (const size of LARGER_TEXT) await growsWith(page, size, `Home at ${String(size.width)} px, ${String(size.text)}`);
});

test("a payment's arrow stands on its amount's line, whatever drops beneath the words", async ({ page }) => {
  await signedIn(page);
  await page.goto("/profile/payments");
  const rows = page.getByRole("main").getByRole("listitem").getByRole("link").filter({ hasText: "Rs. " });
  await expect(rows.first()).toBeVisible();
  for (const { width, text } of [{ width: 390, text: 1 }, ...LARGER_TEXT]) {
    await page.setViewportSize({ width, height: 760 });
    const alone = await rows.evaluateAll((links, by) => {
      document.documentElement.style.fontSize = `${String(by * 100)}%`;
      return links.flatMap((link) => {
        const arrow = link.querySelector(":scope > svg:last-child");
        const [end, own] = [arrow?.previousElementSibling, arrow].map((part) => part?.getBoundingClientRect());
        if (end === undefined || own === undefined) return [`${link.textContent}: no arrow after an amount`];
        const beside = own.top < end.bottom && own.bottom > end.top && own.left >= end.right;
        const inside = own.right <= link.getBoundingClientRect().right;
        return beside && inside ? [] : [link.textContent];
      });
    }, text);
    expect(alone, `${String(width)} px, text at ${String(text * 100)}%`).toEqual([]);
  }
});
