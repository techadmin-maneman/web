// Book a visit on a phone: the kinds of visit, a card each, whose names and dots stand whole however narrow the phone
// and large the text.

import { clients } from "../../apps/ops/src/content.ts";
import { keepsInside } from "../holds.ts";
import { expect, test } from "../support.ts";
import { openVisits } from "./book-visit-fixtures.ts";

test("keeps each kind of visit's name and dot in its card, two to a line where two fit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openVisits(page);
  await page.getByRole("button", { name: clients.visits.book.open }).click();
  const cards = page.getByRole("dialog").locator('label:has(input[name="book-kind"])');
  await expect(cards).toHaveCount(5);
  const lines = () => cards.evaluateAll((all) => new Set(all.map((card) => card.getBoundingClientRect().top)).size);
  expect(await lines(), "390 px").toBe(3);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "130%";
  });
  await expect.poll(lines, "320 px, text at 130%").toBe(5);
  for (const card of await cards.all()) await keepsInside(card);
});
