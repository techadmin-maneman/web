// The booking panel while its booking is on its way: it stays open, as it stands, until the API has answered.

import { expect, test } from "../support.ts";
import { CLIENT, fails, json } from "./fixtures.ts";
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

  await booking.getByRole("button", { name: /^Book Thu/ }).press("Enter");
  await reached.passed;
  await expect(cross).toHaveCount(0);
  const sending = booking.getByRole("button", { name: opsCopy.clients.visits.book.booking });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(booking).toBeVisible();
  // Chromium closes a dialog on a second Escape, which, opened again, has lost its place and the focus.
  await expect(sending).toBeFocused();
  // The cross's room is kept, so the head stands still as it goes and comes back.
  expect(await heading.boundingBox()).toEqual(before);

  released.open();
  await expect(booking).toContainText("Payment link sent for Rs. 2,000.");
  await cross.click();
  await expect(booking).toHaveCount(0);
});

test("keeps the time being booked, and its button's words follow the booking", async ({ page }) => {
  const reached = gate();
  const released = gate();
  await openVisits(page, {
    "POST /api/visits": async (route) => {
      reached.open();
      await released.passed;
      await fails(503, "unavailable")(route);
    },
  });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const booking = panel(page);
  const four = booking.locator("label", { hasText: /^4 pm$/ });
  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  const book = booking.getByRole("button", { name: /^Book Thu/ });
  const tip = page.locator("[popover]:popover-open");
  await book.focus();
  await book.hover();
  await expect(tip).toHaveText(/^Book Thu/);

  await page.keyboard.press("Enter");
  await reached.passed;
  await expect(tip).toHaveText(opsCopy.clients.visits.book.booking);
  await expect(four).toBeVisible();
  expect(await four.evaluate((time) => time.closest("[inert]") !== null)).toBe(true);

  released.open();
  await expect(tip).toHaveText(/^Book Thu/);
  await four.click();
  await expect(booking.getByRole("radio", { name: "4 pm", exact: true })).toBeChecked();
});

for (const [code, status] of [
  ["unavailable", 503],
  ["taken", 409],
] as const) {
  test(`brings why a booking was refused into view, clear of the foot: ${code}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openVisits(page, { "POST /api/visits": fails(status, code) });
    await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
    const booking = panel(page);
    await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
    const bar = await booking.getByRole("button", { name: /^Book Thu/ }).boundingBox();
    if (bar === null) throw new Error("Book is not drawn");
    // By the pointer alone: a locator's own press would scroll the panel first.
    await page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2);

    const refusal = booking.getByRole("alert");
    await expect(refusal).toBeVisible();
    await expect
      .poll(async () => {
        const line = await refusal.boundingBox();
        return line === null ? Infinity : line.y + line.height;
      })
      .toBeLessThan(bar.y);
  });
}
