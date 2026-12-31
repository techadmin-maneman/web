// Booking in the app for the fitted client with an address of
// e2e/app/booker.ts, against the local mm-api, with Razorpay faked
// (e2e/app/checkout-fakes.ts): the address asked for first when there is none
// (ADR 0079), what booking also agrees to on the pay step (ADR 0080), and the
// service booked: picked first where its kind offers more than one, the one
// the app offers chosen (ADR 0085, ADR 0086).

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { checkoutOnTop, confirmedByRazorpay, fakeCheckout, noRealCheckout } from "./checkout-fakes.ts";
import { FREE_UNTIL, toPayment, profileAs, type Hold, holdAs, scanOf, AGREE_TERMS } from "./booking-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PRICE } from "../prices.ts";
import { rupees } from "@maneman/web-kit/money";
import { PAY_SERVICE } from "./booking-fixtures.ts";
import { HELD_FOR } from "./picking.ts";

// One client, one hold at a time: a new hold lets the client's earlier one go, so these run one after another, in
// order. One failing leaves the rest to run.
test.describe.configure({ mode: "default" });

test.beforeEach(async ({ page }) => {
  await noRealCheckout(page);
});

/** A booking with nothing to pay: the API books it at once, and the hold's poll finds it booked. */
async function bookedWithoutPaying(page: Page, hold: () => Hold): Promise<void> {
  await page.route("**/api/bookings", (route) =>
    route.fulfill({ status: 201, json: { hold_id: hold().id, checkout: null } }),
  );
  await page.route(/\/api\/holds\/[0-9a-f-]{36}$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { ...hold(), state: "booked", visit_id: crypto.randomUUID() } })
      : route.fallback(),
  );
}

test("books and pays for a service visit through Razorpay Checkout", async ({ page }) => {
  await fakeCheckout(page, "paid");
  await confirmedByRazorpay(page);
  await profileAs(page, { reminders: true });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(HELD_FOR)).toBeVisible();
  await expect(pay.getByText(PRICE.service, { exact: true })).toBeVisible();
  // Every price is GST-inclusive, and the total says so, though GST is nothing here: no split beneath it.
  await expect(pay.getByText(appCopy.booking.pay.totalWithGst, { exact: true })).toBeVisible();
  await expect(pay.getByText(/\+ Rs\. [\d,]+ GST/)).toHaveCount(0);
  // A line parts the price from the address above it.
  await expect(pay.getByRole("table").locator("..")).toHaveCSS("border-top-style", "solid");
  // The day picked is never tomorrow, so its window is outside the notice whatever the time of day.
  await expect(pay.getByText(FREE_UNTIL)).toBeVisible();
  // Checkout lists the ways to pay, so the sheet offers no choice Checkout would ignore.
  await expect(pay.getByRole("radiogroup")).toHaveCount(0);
  // Already switched on, so the sheet does not ask again.
  // Booking agrees to no photograph consent, whatever the client decided.
  await expect(pay.getByText(/^By booking this visit/)).toHaveCount(0);

  await pay.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await pay.getByRole("button", { name: PAY_SERVICE }).click();
  const confirmed = page.getByRole("dialog", { name: appCopy.booking.confirmed.label.service });
  await expect(confirmed.getByText(appCopy.booking.confirmed.paid(PRICE.service), { exact: true })).toBeVisible();
  await page.getByRole("button", { name: appCopy.booking.confirmed.close }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("lets Checkout’s own window through, in front of the sheet", async ({ page }) => {
  await checkoutOnTop(page);
  await confirmedByRazorpay(page);
  await toPayment(page);
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await page.getByRole("button", { name: PAY_SERVICE }).click();
  await expect(
    page.getByRole("dialog").getByRole("status").getByText(appCopy.booking.confirmed.label.service),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __checkoutOnTop: boolean | null }).__checkoutOnTop)).toBe(
    true,
  );
});

test("stays while Pay is on its way, its cross dim: no way out lets the time go under a booking", async ({ page }) => {
  await holdAs(page, {});
  let answers: () => void = () => undefined;
  await page.route("**/api/bookings", async (route) => {
    await new Promise<void>((resolve) => {
      answers = resolve;
    });
    await route.abort();
  });
  const released: string[] = [];
  await page.route(/\/api\/holds\/[0-9a-f-]{36}$/, (route) => {
    if (route.request().method() === "DELETE") released.push(route.request().url());
    return route.abort();
  });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  const cross = pay.getByRole("button", { name: appCopy.booking.close });
  const colour = () => cross.evaluate((button) => getComputedStyle(button).color);
  const live = await colour();
  await pay.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await pay.getByRole("button", { name: PAY_SERVICE }).click();
  await expect(cross).toBeDisabled();
  expect(await colour()).not.toBe(live);
  // Twice, as a browser closes a dialog on a second Escape whatever the page says.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    window.history.back();
  });
  answers();
  // What came of it is said on the review they are still on.
  await expect(pay.getByRole("alert")).toHaveText(appCopy.booking.notChecked);
  await expect(cross).toBeEnabled();
  expect(await colour()).toBe(live);
  expect(released).toEqual([]);
});

test("confirms a visit a credit covers as a credit used, never as a payment", async ({ page }) => {
  const hold = await holdAs(page, { credit: { remaining: 2 } });
  await bookedWithoutPaying(page, hold);
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.booking.pay.credit.used)).toBeVisible();
  await pay.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await pay.getByRole("button", { name: appCopy.booking.pay.confirm }).click();

  const confirmed = page.getByRole("dialog").getByRole("status");
  await expect(confirmed.getByText(appCopy.booking.confirmed.label.service)).toBeVisible();
  await expect(confirmed.getByText(appCopy.booking.confirmed.credit, { exact: true })).toBeVisible();
  await expect(confirmed.getByText(PRICE.service)).toHaveCount(0);
});

test("shows the price, and opens no Checkout, when the credit went on another booking in the meantime", async ({
  page,
}) => {
  await fakeCheckout(page, "paid");
  const hold = await holdAs(page, { credit: { remaining: 0 } });
  const checkout = { key_id: "rzp_test", order_id: "order_1", amount: 200000, currency: "INR", name: "Mane Man" };
  await page.route("**/api/bookings", (route) =>
    route.fulfill({
      status: 201,
      json: {
        hold_id: hold().id,
        checkout: { ...checkout, description: "Service visit", prefill: { name: "Rohit Malhotra", contact: "" } },
      },
    }),
  );
  await page.route(/\/api\/holds\/[0-9a-f-]{36}$/, (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { ...hold(), credit: null } }) : route.fallback(),
  );
  await toPayment(page);
  const free = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await free.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await free.getByRole("button", { name: appCopy.booking.pay.confirm }).click();

  // Now there is a price to pay, the review asks it.
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.booking.creditGone)).toBeVisible();
  await expect(pay.getByText(appCopy.booking.pay.credit.used)).toHaveCount(0);
  await expect(pay.getByRole("button", { name: PAY_SERVICE })).toBeVisible();
});

// A discount code at the pay step (docs/decisions/0108-discount-codes.md), which no board draws. The API prices the
// hold again; it is answered here, as the local database holds no code.
test("takes a discount code off the price at the pay step, says only that a wrong one does not apply, and takes it off", async ({
  page,
}) => {
  const hold = await holdAs(page, {});
  let applies = false;
  await page.route(/\/api\/holds\/[0-9a-f-]{36}\/discount-code$/, (route) => {
    if (route.request().method() === "DELETE") return route.fulfill({ json: hold() });
    if (!applies) {
      return route.fulfill({ status: 422, json: { error: { code: "code_not_applicable", request_id: "test" } } });
    }
    const list = { amount_ex_gst: 200_000, amount: 200_000, gst_percent: 0 };
    const discount = { code: "WEDDNG25", amount_ex_gst: 20_000, list_price: list };
    return route.fulfill({
      json: { ...hold(), price: { ...list, amount_ex_gst: 180_000, amount: 180_000 }, total: 180_000, discount },
    });
  });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  const sheet = page.getByRole("dialog", { name: appCopy.booking.pay.code.label });
  const box = sheet.getByRole("textbox", { name: appCopy.booking.pay.code.label });
  await pay.getByRole("button", { name: appCopy.booking.priceTable.addCode }).click();
  // The sheet opens over the review, and its box takes the keyboard.
  await expect(box).toBeFocused();
  await box.fill("wrong1");
  await sheet.getByRole("button", { name: appCopy.booking.pay.code.apply }).click();
  await expect(sheet.getByRole("alert")).toHaveText("That code doesn’t apply to this visit.");

  applies = true;
  await box.fill("weddng25");
  await sheet.getByRole("button", { name: appCopy.booking.pay.code.apply }).click();
  await expect(sheet).toHaveCount(0);
  await expect(pay.getByRole("row", { name: "WEDDNG25" })).toContainText(rupees(-20_000));
  await expect(pay.getByRole("button", { name: appCopy.booking.priceTable.removeCode })).toBeFocused();
  await expect(pay.getByRole("button", { name: "Pay Rs. 1,800" })).toBeVisible();
  await scanOf(page);

  await pay.getByRole("button", { name: appCopy.booking.priceTable.removeCode }).click();
  await expect(pay.getByRole("button", { name: PAY_SERVICE })).toBeVisible();
  await expect(pay.getByRole("button", { name: appCopy.booking.priceTable.addCode })).toBeFocused();
});

test("books for a client never asked about WhatsApp with one box to tick, and records no yes of theirs", async ({
  page,
}) => {
  await fakeCheckout(page, "paid");
  await confirmedByRazorpay(page);
  await profileAs(page, { reminders: false });
  const switched: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/consents/")) switched.push(request.url());
  });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByRole("checkbox")).toHaveCount(1);
  await pay.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await pay.getByRole("button", { name: PAY_SERVICE }).click();

  await expect(page.getByRole("dialog").getByText(appCopy.booking.confirmed.label.service)).toBeVisible();
  expect(switched).toEqual([]);
});
