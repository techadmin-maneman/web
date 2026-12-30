import { expect, test } from "../support.ts";
import { noRealCheckout } from "./checkout-fakes.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import { CHANGE_SHEET, continueToPayment, OPEN_TIMES } from "./picking.ts";
import {
  toPayment,
  toWindows,
  openSheet,
  holdAs,
  scanOf,
  passedThrough,
  LATE_FEE,
  FIRST_FIT,
  LATE_FEE_LINE,
  INSIDE_NOTICE_LATE_FEE,
} from "./booking-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PRICE } from "../prices.ts";

// One client, one hold at a time: a new hold lets the client's earlier one go, so these run one after another, in
// order. One failing leaves the rest to run.
test.describe.configure({ mode: "default" });

test.beforeEach(async ({ page }) => {
  await noRealCheckout(page);
});

/** A free_until already past: the window starts inside the notice the visit is sold under. */
const PASSED = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

// A visit sold inside its notice said it was free until a time already gone.
test("says a visit sold inside its notice is charged to change from now, never free until a time gone", async ({
  page,
}) => {
  await holdAs(page, { free_until: PASSED() });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.booking.pay.insideNotice.payment(24, PRICE.service))).toBeVisible();
  await expect(pay.getByText(/Free until/)).toHaveCount(0);
});

test("says a first fit sold inside its notice costs its late fee to change from now", async ({ page }) => {
  await holdAs(page, {
    type: "first_fit",
    price: FIRST_FIT,
    late_fee: LATE_FEE,
    late_change_charge: "late_fee",
    free_until: PASSED(),
  });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(INSIDE_NOTICE_LATE_FEE)).toBeVisible();
  await expect(pay.getByText(/Free until/)).toHaveCount(0);
});

test("says a free service visit is not returned for a visit it covers that is sold inside its notice", async ({
  page,
}) => {
  await holdAs(page, { credit: { remaining: 2 }, free_until: PASSED() });
  await toPayment(page);
  const confirm = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(confirm.getByText(appCopy.booking.pay.insideNotice.credit(24))).toBeVisible();
  await expect(confirm.getByText(/Free service visit lost/)).toHaveCount(0);
});

// The times inside the notice are still sold, and marked once one is chosen.
test("marks a time inside the notice, which is still sold, once it is chosen", async ({ page }) => {
  await passedThrough(page, /\/api\/availability\?/, (days: { days: { windows: object[]; starts: object[] }[] }) => ({
    ...days,
    days: days.days.map((day, index) => ({
      ...day,
      windows: day.windows.map((each) => ({ ...each, open: true, change_charged: index === 0 })),
      starts: day.starts.map((each) => ({ ...each, open: true, change_charged: index === 0 })),
    })),
  }));
  await openSheet(page);
  // The first day, whose times are inside the notice, is chosen as the step opens.
  const when = page.getByRole("dialog", { name: appCopy.booking.when.title });
  await when.locator(OPEN_TIMES).first().click();
  await expect(when.getByText(appCopy.booking.when.within(24))).toBeVisible();
  await scanOf(page);
});

// A free booking went through "Continue to payment" and "Pay and confirm" for Rs. 0.
test("takes a visit that costs nothing to Confirm, never to a payment", async ({ page }) => {
  const free = { amount_ex_gst: 0, amount: 0, gst_percent: 0 };
  await passedThrough(page, /\/api\/availability\?/, (days: { days: object[] }) => ({
    ...days,
    price: free,
    days: days.days.map((day) => ({ ...day, price: free })),
  }));
  await holdAs(page, { type: "consultation", price: free, late_change_charge: "nothing" });
  await toWindows(page);
  await continueToPayment(page);
  const confirm = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(confirm.getByText(appCopy.booking.pay.free, { exact: true })).toBeVisible();
  await expect(confirm.getByRole("button", { name: appCopy.booking.pay.confirm })).toBeVisible();
  await expect(confirm.getByRole("button", { name: new RegExp(`^${appCopy.booking.pay.pay("")}`) })).toHaveCount(0);
});

test("says a visit moves or cancels free at any time where the booking is sold so", async ({ page }) => {
  await holdAs(page, { late_change_charge: "nothing" });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.booking.pay.freeAnyTime)).toBeVisible();
  await expect(pay.getByText(/Charged after that/)).toHaveCount(0);
});

test("says a credit is gone after a late cancel only where the booking is sold so", async ({ page }) => {
  await holdAs(page, { credit: { remaining: 2 }, late_change_charge: "nothing" });
  await toPayment(page);
  const pay = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(pay.getByText(appCopy.booking.pay.credit.used)).toBeVisible();
  await expect(pay.getByText(/Free service visit lost/)).toHaveCount(0);
  await expect(pay.getByText(appCopy.booking.pay.freeAnyTime)).toBeVisible();
});

test("says a credit is gone after a cancel inside the notice the booking is sold under", async ({ page }) => {
  await holdAs(page, { credit: { remaining: 2 }, change_notice_hours: 48 });
  await toPayment(page);
  await expect(
    page.getByRole("dialog", { name: appCopy.booking.pay.title }).getByText(appCopy.booking.pay.credit.note(48)),
  ).toBeVisible();
});

test("writes the late fee to move a visit as the review does, and C7's way to C8 is a full target", async ({
  page,
}) => {
  await page.route(/\/api\/appointments\/[0-9a-f-]{36}\/reschedule$/, (route) =>
    route.fulfill({
      json: {
        visit_id: fittedClient().next.id,
        type: "first_fit",
        notice: "late",
        notice_hours: 24,
        free_until: new Date().toISOString(),
        paid: FIRST_FIT.amount,
        credit: null,
        cost: "late_fee",
        price: LATE_FEE,
      },
    }),
  );
  await logIn(page, fittedClient().mobile);
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  const sheet = page.getByRole("dialog", { name: CHANGE_SHEET });
  await expect(sheet.getByText(LATE_FEE_LINE)).toBeVisible();
  const instead = await sheet.getByRole("button", { name: appCopy.change.move.cancelInstead }).boundingBox();
  expect(instead?.height).toBeGreaterThanOrEqual(44);
});

test("draws a change’s outcome in Plex’s semibold, a weight the app loads, never a made-up bold", async ({ page }) => {
  const refusals = [
    { status: 500, code: "internal_error" },
    { status: 409, code: "not_changeable" },
  ];
  await page.route(/\/api\/appointments\/[0-9a-f-]{36}\/reschedule$/, (route) => {
    const { status, code } = refusals.shift() ?? { status: 500, code: "asked_too_often" };
    return route.fulfill({ status, json: { error: { code, request_id: "e2e" } } });
  });
  await logIn(page, fittedClient().mobile);
  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  // Its cost not read, the sheet keeps its title over the refusal.
  const asking = page.getByRole("dialog", { name: CHANGE_SHEET });
  await expect(asking.getByRole("alert").filter({ hasText: appCopy.change.failed })).toBeVisible();
  await asking.getByRole("button", { name: appCopy.booking.close }).last().click();
  await expect(asking).toHaveCount(0);

  await page.getByRole("button", { name: appCopy.home.reschedule }).click();
  const outcome = page.getByRole("dialog").getByRole("heading", { name: appCopy.change.notChangeable });
  await expect(outcome).toBeVisible();
  expect(await outcome.evaluate((heading) => getComputedStyle(heading).fontWeight)).toBe("600");
  expect(await outcome.evaluate((heading) => getComputedStyle(heading).fontFamily)).toContain("IBM Plex Sans");
});
