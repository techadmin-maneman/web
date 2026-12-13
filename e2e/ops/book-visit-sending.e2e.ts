// The booking panel while its booking is on its way: it stays open, as it stands, until the API has answered.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { CLIENT, fails, json } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { HOLD, LINK_SENT, gate, openVisits, panel } from "./book-visit-fixtures.ts";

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
  // A scroll still settling takes the words away, so the pointer comes to the button again.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await book.hover();
    await expect(tip).toHaveText(/^Book Thu/, { timeout: 1000 });
  }).toPass();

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

/** Presses Book on a phone, by the pointer alone, as a locator's own press would scroll the panel; where Book stands. */
async function pressBook(page: Page): Promise<number> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const booking = panel(page);
  await booking.getByRole("radio", { name: "12 pm", exact: true }).check();
  const book = await booking.getByRole("button", { name: /^Book Thu/ }).boundingBox();
  if (book === null) throw new Error("Book is not drawn");
  await page.mouse.click(book.x + book.width / 2, book.y + book.height / 2);
  return book.y;
}

/** Holds that a line is drawn, whole, above the panel's foot. */
async function clearOfFoot(line: Locator, foot: number): Promise<void> {
  await expect(line).toBeVisible();
  await expect
    .poll(async () => {
      const box = await line.boundingBox();
      return box === null ? Infinity : box.y + box.height;
    })
    .toBeLessThan(foot);
}

for (const [code, status] of [
  ["unavailable", 503],
  ["taken", 409],
] as const) {
  test(`brings why a booking was refused into view, clear of the foot: ${code}`, async ({ page }) => {
    await openVisits(page, { "POST /api/visits": fails(status, code) });
    const foot = await pressBook(page);
    await clearOfFoot(panel(page).getByRole("alert"), foot);
  });
}

test("brings the booking in the way into view beneath its refusal, once it is read", async ({ page }) => {
  await openVisits(page, {
    "POST /api/visits": fails(409, "already_booked"),
    "GET /api/clients/{id}/held-bookings": json({
      visit: null,
      held: [
        {
          hold_id: HOLD,
          type: "service",
          date: "2027-09-22",
          starts_at: "2027-09-22T06:30:00.000Z",
          amount: 200000,
          url: "https://rzp.io/i/stub4417",
          open_until: "2027-09-22T02:00:00.000Z",
          paid: false,
        },
      ],
    }),
  });
  const foot = await pressBook(page);
  await clearOfFoot(panel(page).getByRole("button", { name: opsCopy.clients.visits.book.inTheWay.letGo }), foot);
  await expect(panel(page).getByRole("alert")).toBeInViewport();
});
