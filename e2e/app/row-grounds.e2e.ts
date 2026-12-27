// The booking sheet's earliest time is a row on a tint: at rest, under the pointer and held down it stands on one ground,
// each told from the one before, and its words are read at 4.5:1 on each (WCAG 1.4.3).

import { booking } from "../../apps/app/src/content.ts";
import { ratio, three } from "../row-looks.ts";
import { expect, test } from "../support.ts";
import { toWindows } from "./booking-fixtures.ts";

test("lights the earliest time a step on from its tint, and again as it is held down", async ({ page }) => {
  await toWindows(page);
  const sheet = page.getByRole("dialog", { name: booking.when.title });
  const earliest = sheet.getByRole("list").getByRole("button").first();
  await expect(earliest).toBeVisible();
  const [rest, over, held] = await three(page, earliest, "the earliest time");
  expect.soft(ratio(rest, over), "rest and under the pointer").toBeGreaterThan(1.07);
  expect.soft(ratio(over, held), "under the pointer and held down").toBeGreaterThan(1.07);
});
