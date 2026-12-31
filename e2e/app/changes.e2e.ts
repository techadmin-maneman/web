// Moving and cancelling a visit in the app, for the two clients of e2e/app/changing.ts,
// against the local mm-api, whose FSM and payments are stubs, with Razorpay faked (e2e/app/checkout-fakes.ts).
// The consequence shows before the client confirms.

import type { Page } from "@playwright/test";
import { expect, expectUsage, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changingClients } from "./changing.ts";
import { holdOpen } from "./one-tap.ts";
import { confirmedByRazorpay, fakeCheckout, noRealCheckout } from "./checkout-fakes.ts";
import { CHANGE_SHEET, continueToPayment, OPEN_DAYS } from "./picking.ts";
import { logIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PRICE } from "../prices.ts";
import { PAY_SERVICE } from "./booking-fixtures.ts";
import { wrappedButtons } from "../wrapped-buttons.ts";

// Each client's visit is moved, then cancelled, so these run one after another, in order. One failing leaves the
// rest to run.
test.describe.configure({ mode: "default" });

test.beforeEach(async ({ page }) => {
  await noRealCheckout(page);
});

async function scan(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
}

async function reschedule(page: Page, mobile: string) {
  await logIn(page, mobile);
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  return page.getByRole("dialog", { name: CHANGE_SHEET });
}

/** A day and a time on it, to the review. */
async function pickAnother(page: Page, which: "first" | "last"): Promise<void> {
  const dates = page.getByRole("dialog", { name: appCopy.booking.when.titleMove }).locator(OPEN_DAYS);
  await (which === "first" ? dates.first() : dates.last()).click();
  await continueToPayment(page);
}

// Visits' Paid, on a visit paid for ahead; and the visit opens its own page, with the same ways to change it
// as Home has. Read before the tests below move and cancel it.
test("C1: a paid visit is marked Paid, and opens with Reschedule", async ({ page }) => {
  await logIn(page, changingClients().free.mobile);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.titles.visits }).click();
  const card = page.getByRole("main").getByRole("link").first();
  await expect(card).toContainText(appCopy.visits.paid);
  await card.click();
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  await expect(page.getByRole("dialog", { name: CHANGE_SHEET })).toBeVisible();
});

test("C7: a visit more than 24 hours out moves for free, its payment carried over", async ({ page, usage }) => {
  await confirmedByRazorpay(page);
  const sheet = await reschedule(page, changingClients().free.mobile);
  await expect(sheet.getByText(appCopy.change.move.free(PRICE.service))).toBeVisible();
  await scan(page);
  await sheet.getByRole("button", { name: appCopy.change.move.pick }).click();
  // The furthest day, so the visit stays more than 24 hours out for the cancel below.
  const moves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/reschedule")) moves.push(request.url());
  });
  await pickAnother(page, "last");
  // The review stands where Continue stood: a tap already on its way confirms nothing.
  await page.getByRole("button", { name: appCopy.change.confirmMove }).click({ force: true });
  expect(moves).toEqual([]);
  // Nothing to pay for a free move: what was paid carries over, and nothing asks to pay.
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText("Service visit · moved")).toBeVisible();
  await expect(pay.getByText(appCopy.change.move.carriesOver(PRICE.service))).toBeVisible();
  // This client has decided neither photograph consent, and a move agrees to nothing (ADR 0080).
  await expect(pay.getByText(/^By booking this visit/)).toHaveCount(0);
  await pay.getByRole("button", { name: appCopy.change.confirmMove }).click();
  await expect(page.getByRole("dialog").getByRole("status").getByText(appCopy.booking.confirmed.moved)).toBeVisible();
  await expectUsage(usage, ["visit_rescheduled"]);
});

test("C8: cancelling more than 24 hours out, from the visit’s own page, gives the payment back in full", async ({
  page,
  usage,
}) => {
  await logIn(page, changingClients().free.mobile);
  await page.getByRole("navigation").getByRole("link", { name: appCopy.titles.visits }).click();
  await page.getByRole("main").getByRole("link").first().click();
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  const sheet = page.getByRole("dialog", { name: CHANGE_SHEET });
  await sheet.getByRole("button", { name: appCopy.change.move.cancelInstead }).click();
  const cancel = page.getByRole("dialog", { name: /^Cancel \w+day’s visit$/ });
  await expect(cancel.getByText(appCopy.change.cancel.refund(PRICE.service, "UPI"))).toBeVisible();
  await scan(page);
  // Two taps, the second inside the first's round trip, cancel once (e2e/app/one-tap.ts).
  const held = await holdOpen(page, "**/api/appointments/*/cancel");
  const confirm = cancel.getByRole("button", { name: appCopy.change.cancel.confirm });
  await confirm.click();
  await confirm.click({ force: true });
  // The sheet closes, and one message says so and what comes back, over the page it leaves for.
  await expect(page.getByRole("dialog")).toBeHidden();
  const said = page.getByRole("status").filter({ hasText: /^\w+day’s visit is cancelled\./ });
  await expect(said).toContainText(appCopy.change.cancel.refund(PRICE.service, "UPI"));
  expect(held.asked()).toBe(1);
  // Nothing is left to change on the visit's own page, which goes back to the list.
  await expect(page).toHaveURL(/\/visits$/);
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toBeHidden();
  await expectUsage(usage, ["visit_cancelled"]);
});

test("C8 inside 24 hours shows the charge before anything is cancelled, and Keep it keeps the visit", async ({
  page,
}) => {
  const sheet = await reschedule(page, changingClients().late.mobile);
  // A charge's longer words keep to one line: the pair goes one above the other where they would not fit beside.
  await expect(sheet.getByRole("button", { name: appCopy.change.move.accept })).toBeVisible();
  expect(await wrappedButtons(page)).toEqual([]);
  await sheet.getByRole("button", { name: appCopy.change.move.cancelInstead }).click();
  const cancel = page.getByRole("dialog", { name: /^Cancel \w+day’s visit$/ });
  // What it costs has only just come: a tap already on its way is no answer to it.
  const held = await holdOpen(page, "**/api/appointments/*/cancel");
  await cancel.getByRole("button", { name: appCopy.change.cancel.accept }).click({ force: true });
  expect(held.asked()).toBe(0);
  await expect(cancel.getByText(appCopy.change.cancel.charged(PRICE.service))).toBeVisible();
  await expect(cancel.getByRole("button", { name: appCopy.change.cancel.accept })).toBeVisible();
  // The phone's Back goes to the two rows, and cancels nothing.
  await page.goBack();
  await sheet.getByRole("button", { name: appCopy.change.move.cancelInstead }).click();
  await cancel.getByRole("button", { name: appCopy.change.cancel.keep }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toBeVisible();
});

// A late move books the visit again at its price that day; with none there it is ops' to move, never a retry.
test("C7 inside 24 hours, where the visit has no price that day: ops move it, rather than a try again", async ({
  page,
}) => {
  await page.route("**/api/appointments/*/reschedule", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 422, json: { error: { code: "not_bookable", request_id: "e2e" } } })
      : route.fallback(),
  );
  // The sheet is then titled by the refusal itself, not the visit's day.
  await logIn(page, changingClients().late.mobile);
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  const refused = page.getByRole("dialog", { name: appCopy.change.notChangeable });
  await expect(refused.getByRole("heading")).toBeFocused();
  await expect(refused.getByRole("link", { name: appCopy.change.message })).toBeVisible();
  await scan(page);
});

test("C7 inside 24 hours: a service visit’s move is charged, and the new visit is paid separately", async ({
  page,
}) => {
  await fakeCheckout(page, "paid");
  await confirmedByRazorpay(page);
  const sheet = await reschedule(page, changingClients().late.mobile);
  await expect(sheet.getByText(appCopy.change.move.charged(PRICE.service))).toBeVisible();
  await scan(page);
  await sheet.getByRole("button", { name: appCopy.change.move.accept }).click();
  await pickAnother(page, "first");
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.VISIT_TYPES.service, { exact: true })).toBeVisible();
  await pay.getByRole("button", { name: PAY_SERVICE }).click();
  await expect(page.getByRole("dialog").getByRole("status").getByText(appCopy.booking.confirmed.moved)).toBeVisible();
});
