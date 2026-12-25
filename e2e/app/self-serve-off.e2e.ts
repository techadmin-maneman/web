// The client app with self-serve booking off, as production will run until the
// owner switches it on (docs/decisions/0045-self-serve-booking.md). Locally it
// is on, so the switch is turned off in the one answer the app reads it from,
// /api/me, and everything else is the local mm-api's. Off, no booking sheet
// opens anywhere: booking is Ask for a time, whose pick goes to ops on WhatsApp
// (gap G4), changing a visit goes to them with a message ready, and a first
// consultation is booked on the public site.

import type { Page } from "@playwright/test";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { addDays, indiaDate } from "../../packages/web-kit/dates.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { bookedNumber } from "./booked-numbers.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PRICE } from "../prices.ts";

/**
 * Passes /api/me through with booking.self_serve false and no kind the client books, and anything else `also` changes. Only the browser resolves
 * app.localhost, so the answer is fetched from the app's server by its address, on the app's own host.
 */
async function selfServeOff(page: Page, also: Record<string, unknown> = {}): Promise<void> {
  await page.route("**/api/me", async (route) => {
    const answer = await route.fetch({
      url: `http://127.0.0.1:${String(PORTS.app)}/api/me`,
      headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
    });
    if (!answer.ok()) return route.fulfill({ response: answer });
    const me = (await answer.json()) as { booking: Record<string, unknown> };
    await route.fulfill({
      response: answer,
      json: { ...me, ...also, booking: { ...me.booking, self_serve: false, self_serve_kinds: [] } },
    });
  });
}

const WHATSAPP = "^https://wa\\.me/\\d+\\?text=";

test("a fitted client reschedules through WhatsApp, and asks ops for a time to book", async ({ page }) => {
  await selfServeOff(page);
  // WhatsApp opens in a new window; the address it opens is kept to be read.
  await page.addInitScript(() => {
    window.open = (url?: string | URL) => {
      (window as { opened?: string }).opened = String(url);
      return null;
    };
  });
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();

  await expect(page.getByRole("link", { name: appCopy.home.reschedule })).toHaveAttribute(
    "href",
    new RegExp(`${WHATSAPP}${encodeURIComponent("I’d like to change or cancel my service visit on")}`),
  );
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toHaveCount(0);

  // With nothing booked, Visits offers the next visit at its foot: asked for on WhatsApp.
  await page.unroute("**/api/me");
  await selfServeOff(page, { next_visit: null });
  // Home offers the next visit with what it costs, which ops book on WhatsApp.
  await page.goto("/");
  await expect(page.getByText(appCopy.booking.withOps(PRICE.service))).toBeVisible();
  await page.route("**/api/visits", async (route) => {
    const answer = await route.fetch({
      url: `http://127.0.0.1:${String(PORTS.app)}/api/visits`,
      headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
    });
    await route.fulfill({ response: answer, json: { ...((await answer.json()) as object), upcoming: [] } });
  });
  await page.goto("/visits");
  await page.getByRole("button", { name: appCopy.home.next.book }).click();
  const request = appCopy.booking.request;
  const sheet = page.getByRole("dialog", { name: request.title });
  await expect(sheet).toBeVisible();
  const send = sheet.getByRole("button", { name: request.send });
  await expect(send).toBeDisabled();
  await expect(sheet.getByText(appCopy.missing.pickDate)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  const tomorrow = addDays(indiaDate(new Date().toISOString()), 1);
  await sheet.getByRole("radiogroup", { name: request.day }).getByRole("radio").first().check();
  await sheet.getByRole("radio", { name: appCopy.WINDOW_NAMES.afternoon }).click();
  await send.click();
  // Who is asking, so ops need not ask back, and the day and part of the day they picked.
  const asked = `I’d like to book my next visit: ${plainDay(tomorrow)}, afternoon. Rohit Malhotra.`;
  await expect
    .poll(() => page.evaluate(() => (window as { opened?: string }).opened))
    .toMatch(new RegExp(`${WHATSAPP}${encodeURIComponent(asked)}`));
  const toast = page.getByRole("status").filter({ hasText: request.opening });
  await expect(toast).toBeVisible();
  await expect(sheet).toHaveCount(0);
  // With the tabs at a desk's left the page's action stands at the window's foot, where the toast stood over it.
  await page.setViewportSize({ width: 1440, height: 900 });
  const book = page.getByRole("button", { name: appCopy.home.next.book });
  await expect
    .poll(async () => {
      const [over, under] = [await toast.boundingBox(), await book.boundingBox()];
      return over !== null && under !== null && over.y + over.height <= under.y;
    })
    .toBe(true);
});

test("a client with nothing booked is sent to the public site to book a consultation", async ({ page }) => {
  // A lead whose consultation has gone, as after cancelling it: nothing next, nothing asked for.
  await selfServeOff(page, { next_visit: null, consultation: null });
  await logIn(page, bookedNumber());

  const book = page.getByRole("link", { name: appCopy.home.nothing.book });
  await expect(book).toHaveAttribute("href", /\/book$/);
  await expect(page.getByRole("button", { name: appCopy.home.nothing.book })).toHaveCount(0);
});

// Paid by UPI at the visit while booking in the app is off: Payments' note holds as it does with Razorpay on.
test("Payments says the one rule while booking in the app is off", async ({ page }) => {
  await selfServeOff(page);
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  await page.goto("/profile/payments");
  await expect(page.getByRole("main").getByRole("link").first()).toBeVisible();
  await expect(page.getByText(appCopy.payments.note)).toBeVisible();
});
