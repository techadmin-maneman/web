// The booking panel while its booking is on its way: it stays open until the API has answered.

import { expect, test } from "../support.ts";
import { CLIENT, json } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { LINK_SENT, gate, openVisits, panel } from "./book-visit-fixtures.ts";

// Left then, the visit would be booked with nobody told, and booked again.
test("cannot be left by the cross or Escape while a booking is on its way", async ({ page }) => {
  const reached = gate();
  const released = gate();
  await openVisits(page, {
    "POST /api/visits": async (route) => {
      reached.open();
      await released.passed;
      await json(LINK_SENT, 201)(route);
    },
  });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const booking = panel(page);
  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  const cross = booking.getByRole("button", { name: opsCopy.CLOSE });
  const heading = booking.getByRole("heading", { name: `Book a visit for ${CLIENT.name}` });
  const before = await heading.boundingBox();
  await expect(cross).toBeVisible();

  await booking.getByRole("button", { name: /^Book Thu/ }).click();
  await reached.passed;
  await expect(cross).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(booking).toBeVisible();
  // The cross's room is kept, so the head stands still as it goes and comes back.
  expect(await heading.boundingBox()).toEqual(before);

  released.open();
  await expect(booking).toContainText("Payment link sent for Rs. 2,000.");
  await cross.click();
  await expect(booking).toHaveCount(0);
});
