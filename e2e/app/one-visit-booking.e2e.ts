// Booking a consultation and fit in one visit in the app (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md):
// offered beside the consultation to a client who has had none, held for both visits' time, with no price before it.
// The client is one of the booked numbers, whose Home is answered as one with nothing booked. No local technician is
// trained to fit, so the strip is the consultation's own days, and the hold and the booking are answered in the API's
// place, as the site's one visit is (e2e/book.e2e.ts). Every name and number is made up.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { continueToPayment, OPEN_DAYS, WHEN_STEP } from "./picking.ts";
import { signIn } from "./signed-in.ts";
import { AGREE_TERMS, holdAs, passedThrough, profileAs } from "./booking-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";

const NOTHING_PAID = { amount: 0, amount_ex_gst: 0, gst_percent: 0 };
const SAVED_ADDRESS = {
  line1: "House 22, Block D",
  line2: null,
  locality: "Sector 65",
  city: "Gurgaon",
  pincode: "122018",
  access_notes: null,
  flat: "22",
};
const ONE_VISIT = { tier: "mane_man_natural", name: appCopy.ONE_VISIT, minutes: 240 };

interface StripDay {
  readonly windows: readonly { readonly window: string; readonly start: string }[];
  readonly starts: readonly { readonly time: string }[];
}

/** A consultation's day as a one visit's: without the evening, which a one visit never starts in. */
function noEvening(day: StripDay): StripDay {
  const evening = day.windows.find((each) => each.window === "evening");
  if (evening === undefined) return day;
  const windows = day.windows.filter((each) => each !== evening);
  return { ...day, windows, starts: day.starts.filter((start) => start.time < evening.start) };
}

/** The strip and the hold of a one visit, and its booking, each answered as the API would. */
async function oneVisitAnswered(page: Page) {
  await passedThrough(
    page,
    /\/api\/availability\?.*one_visit=true/,
    (strip: { days: StripDay[] }) => ({
      ...strip,
      days: strip.days.map(noEvening),
      type: "first_fit",
      service: ONE_VISIT,
      price: NOTHING_PAID,
    }),
    (asked) => new URL(`${asked.origin}/api/availability?type=consultation`),
  );
  const held = await holdAs(page, {
    one_visit: true,
    service: ONE_VISIT,
    price: NOTHING_PAID,
    late_fee: null,
    late_change_charge: "nothing",
  });
  await page.route("**/api/bookings", (route) =>
    route.fulfill({ status: 201, json: { hold_id: held().id, checkout: null } }),
  );
  await page.route("**/api/holds/*", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { ...held(), state: "booked", visit_id: crypto.randomUUID() } })
      : route.fallback(),
  );
  return held;
}

test("books a consultation and fit in one visit, held for both, with nothing to pay before it", async ({ page }) => {
  await signIn(page);
  // The client's address, which places the visit in a city: the strip's technicians are that city's.
  const saved = await page.evaluate(async (address) => {
    const headers = { "Content-Type": "application/json" };
    return (await fetch("/api/profile/address", { method: "PATCH", headers, body: JSON.stringify(address) })).status;
  }, SAVED_ADDRESS);
  expect(saved).toBe(200);
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  expect((me.booking as { one_visit: unknown }).one_visit).toEqual({ minutes: 240 });
  // Home with nothing booked: the consultation and fit is offered beside the consultation.
  const nothingBooked = { ...me, state: "nothing_booked", consultation: null, next_visit: null, prompt: null };
  await page.route("**/api/me", (route) => route.fulfill({ json: nothingBooked }));
  await profileAs(page, { reminders: true });
  await oneVisitAnswered(page);
  await page.reload();
  await page.getByRole("button", { name: appCopy.home.nothing.book }).click();

  const pick = page.getByRole("dialog", { name: appCopy.booking.service.title });
  await expect(pick.getByRole("radio")).toHaveCount(2, { timeout: 30_000 });
  await pick.getByRole("radio", { name: new RegExp(`^${appCopy.ONE_VISIT}`) }).check();
  await pick.getByRole("button", { name: appCopy.booking.service.continue }).click();

  const free = page.getByRole("dialog", { name: WHEN_STEP }).locator(OPEN_DAYS);
  await expect(free.first()).toBeAttached({ timeout: 30_000 });
  await free.nth(Math.min((await free.count()) - 1, 1 + test.info().parallelIndex)).click();
  const asked = page.waitForRequest((sent) => sent.method() === "POST" && sent.url().endsWith("/api/holds"));
  await continueToPayment(page);
  expect((await asked).postDataJSON()).toMatchObject({ type: "first_fit", one_visit: true });

  const review = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(review.getByText(appCopy.home.oneVisit.unpriced)).toBeVisible();
  await expect(review.getByText(appCopy.booking.pay.free, { exact: true })).toHaveCount(0);
  // Its code is entered once its hair system is chosen and priced, at the visit.
  await expect(review.getByText(appCopy.booking.pay.code.open)).toHaveCount(0);
  await review.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await review.getByRole("button", { name: appCopy.booking.pay.confirm }).click();

  await expect(page.getByText(appCopy.booking.confirmed.oneVisit)).toBeVisible({ timeout: 30_000 });
  // The day booked in the navy's white: Home's card, which the sheet opens inside, draws only its own lines.
  const day = page.getByRole("dialog").getByRole("status").locator("p").first();
  await expect(day).toHaveCSS("color", "rgb(253, 253, 251)");
});
