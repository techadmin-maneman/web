// The booking panel while its booking is on its way: it stays open, as it stands, until the API has answered.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { CLIENT, empty, fails, json } from "./fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { HOLD, LINK_SENT, gate, openVisits, panel } from "./book-visit-fixtures.ts";
import { askedIn } from "../../packages/ui/words.ts";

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
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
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
  // Chromium would close a dialog on a second Escape, which, opened again, has lost its place and the focus.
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
  const four = booking.locator("label", { hasText: /^4:00 pm$/ });
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
  const book = booking.getByRole("button", { name: /^Book Thu/ });
  await book.focus();
  await page.keyboard.press("Enter");
  await reached.passed;
  const sending = booking.getByRole("button", { name: opsCopy.clients.visits.book.booking });
  await expect(sending).toBeFocused();
  await expect(sending).toHaveAttribute("aria-busy", "true");
  await expect(four).toBeVisible();
  expect(await four.evaluate((time) => time.closest("[inert]") !== null)).toBe(true);

  released.open();
  await expect(book).toBeVisible();
  await four.click();
  await expect(booking.getByRole("radio", { name: "4:00 pm", exact: true })).toBeChecked();
});

/** Presses Book on a phone, by the pointer alone, as a locator's own press would scroll the panel; where Book stands. */
async function pressBook(page: Page): Promise<number> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const booking = panel(page);
  await booking.getByRole("radio", { name: "12:00 pm", exact: true }).check();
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

// The chosen day's pale words are for its dark ground, which it has not while nothing can be chosen.
test("says the chosen day's free times in the other days' colour while a booking is sent", async ({ page }) => {
  const released = gate();
  await openVisits(page, {
    "POST /api/visits": async (route) => {
      await released.passed;
      await fails(503, "unavailable")(route);
    },
  });
  await pressBook(page);
  await expect(panel(page).getByRole("button", { name: opsCopy.clients.visits.book.booking })).toBeVisible();
  const free = (words: string) => panel(page).locator("label").getByText(words, { exact: true });
  const other = await free("2 free").evaluate((note) => getComputedStyle(note).color);
  await expect(free("3 free")).toHaveCSS("color", other);
  released.open();
});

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

test("gives the focus back to the time Enter was pressed on, once the booking is refused", async ({ page }) => {
  await openVisits(page, { "POST /api/visits": fails(503, "unavailable") });
  await page.getByRole("button", { name: opsCopy.clients.visits.book.open }).click();
  const booking = panel(page);
  const noon = booking.getByRole("radio", { name: "12:00 pm", exact: true });
  await noon.check();
  await noon.press("Enter");
  await expect(booking.getByRole("alert")).toBeVisible();
  await expect(noon).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(booking.getByRole("radio", { name: "12:30 pm", exact: true })).toBeChecked();
});

/** An unpaid booking in the way of the one being made. */
const HELD_BOOKING = json({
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
});

test("brings the booking in the way into view, and cannot be left while it is let go", async ({ page }) => {
  const released = gate();
  await openVisits(page, {
    "POST /api/visits": fails(409, "already_booked"),
    "POST /api/holds/{id}/let-go": async (route) => {
      await released.passed;
      await empty()(route);
    },
    "GET /api/clients/{id}/held-bookings": HELD_BOOKING,
  });
  const foot = await pressBook(page);
  const inTheWay = opsCopy.clients.visits.book.inTheWay;
  const letGo = panel(page).getByRole("button", { name: inTheWay.letGo });
  await clearOfFoot(letGo, foot);
  await expect(panel(page).getByRole("alert")).toBeInViewport();

  await letGo.click();
  await panel(page)
    .getByRole("group", { name: askedIn(inTheWay.letGoAsk)[0] })
    .getByRole("button", { name: inTheWay.letGo, exact: true })
    .click();
  const cross = panel(page).getByRole("button", { name: opsCopy.CLOSE });
  await expect(cross).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeVisible();
  released.open();
  await expect(cross).toBeVisible();
});

for (const answered of ["letGo", "keep"] as const) {
  test(`a second tap on the answer to what is in the way books nothing: ${answered}`, async ({ page }) => {
    let bookings = 0;
    await openVisits(page, {
      "POST /api/visits": async (route) => {
        bookings += 1;
        await fails(409, "already_booked")(route);
      },
      "POST /api/holds/{id}/let-go": empty(),
      "GET /api/clients/{id}/held-bookings": HELD_BOOKING,
    });
    await pressBook(page);
    const { inTheWay } = opsCopy.clients.visits.book;
    await panel(page).getByRole("button", { name: inTheWay.letGo }).click();
    const question = panel(page).getByRole("group", { name: askedIn(inTheWay.letGoAsk)[0] });
    const act = question.getByRole("button", { name: inTheWay.letGo, exact: true });
    const answer = answered === "letGo" ? act : question.getByRole("button").first();
    await answer.click({ trial: true });
    const box = await answer.boundingBox();
    if (box === null) throw new Error("no answer drawn");
    // At its right, where the drawer's own act is widest.
    const spot = [box.x + box.width - 8, box.y + box.height / 2] as const;
    await page.mouse.click(...spot);
    while (await question.isVisible()) await page.mouse.click(...spot);
    await page.mouse.click(...spot);
    await page.waitForTimeout(600);
    expect(bookings).toBe(1);
    if (answered === "keep") return;
    // Book stands there: another press, now it can be read, is one of its own.
    await page.mouse.click(...spot);
    await expect.poll(() => bookings).toBe(2);
  });
}
