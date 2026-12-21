// Dye ticked onto a visit as the client books it in the app (docs/decisions/0428-dye.md), for the client of
// e2e/app/booker.ts against the local mm-api, Razorpay faked: offered under the visit chosen with its minutes and
// price, asked for with the days and the hold once ticked, and priced on its own line at the review. The local
// database prices no dye, so Home's services and the days are answered with it, and the hold faked.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { noRealCheckout } from "./checkout-fakes.ts";
import { continueToPayment } from "./picking.ts";
import { holdAs, openSheet, passedThrough, scanOf } from "./booking-fixtures.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { LOCAL_PRICES } from "../prices.ts";
import { rupees } from "../../packages/web-kit/money.ts";

// One client, one hold at a time: a new hold lets the client's earlier one go, so these run one after another.
test.describe.configure({ mode: "default" });

test.beforeEach(async ({ page }) => {
  await noRealCheckout(page);
});

const DYE = { minutes: 30, price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 } };
const copy = appCopy.booking;

/** Home offering dye with the service visit, and the days answered with it, `dye` taken off what reaches the API. */
async function dyeOffered(page: Page): Promise<URL[]> {
  const asked: URL[] = [];
  await passedThrough(page, "**/api/me", (me: { booking?: { services: { type: string }[] } }) =>
    me.booking === undefined
      ? me
      : {
          ...me,
          booking: {
            ...me.booking,
            services: me.booking.services.map((each) => (each.type === "service" ? { ...each, dye: DYE } : each)),
          },
        },
  );
  await passedThrough(
    page,
    /\/api\/availability\?/,
    (days: Record<string, unknown>, url) => {
      asked.push(url);
      return { ...days, dye: DYE };
    },
    (url) => {
      url.searchParams.delete("dye");
      return url;
    },
  );
  return asked;
}

/** Every body the page sends to hold a start. */
function holdsSent(page: Page): unknown[] {
  const sent: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/holds")) sent.push(request.postDataJSON());
  });
  return sent;
}

const visits = (page: Page) => page.getByRole("dialog", { name: copy.service.title });
const dyeBox = (page: Page) => visits(page).getByRole("checkbox", { name: new RegExp(`^${copy.service.dye}`) });

test("offers dye under the visit, unticked, with how much longer it makes it and what it costs", async ({ page }) => {
  await dyeOffered(page);
  await openSheet(page);
  // One service alone, but offered with dye: the visit is shown, to add dye to.
  await expect(visits(page).getByRole("radio", { name: /^Service visit/ })).toBeChecked();
  await expect(visits(page).getByRole("heading", { name: copy.service.addToVisit })).toBeVisible();
  await expect(dyeBox(page)).not.toBeChecked();
  await expect(visits(page)).toContainText(copy.service.dyeMinutes(30));
  await expect(visits(page)).toContainText(rupees(DYE.price.amount));
  await scanOf(page);
});

test("asks the days and the hold with dye once ticked, and prices it on its own line at the review", async ({
  page,
}) => {
  const asked = await dyeOffered(page);
  const held = holdsSent(page);
  const whole = LOCAL_PRICES.service + DYE.price.amount;
  await holdAs(page, {
    service: { tier: "standard", name: "Service visit", minutes: 120 },
    price: { amount: whole, amount_ex_gst: LOCAL_PRICES.service + DYE.price.amount_ex_gst, gst_percent: 0 },
    dye: DYE,
  });
  await openSheet(page);
  await dyeBox(page).check();
  await visits(page).getByRole("button", { name: copy.service.continue }).click();
  await expect(page.getByRole("dialog", { name: copy.when.title })).toBeVisible();
  expect(asked.map((url) => url.searchParams.get("dye"))).toEqual(["true"]);
  await continueToPayment(page);

  const pay = page.getByRole("dialog", { name: copy.pay.title });
  await expect(pay.getByText(copy.pay.withDye("Service visit"), { exact: true })).toBeVisible();
  await expect(pay.getByText(copy.length(120), { exact: true })).toBeVisible();
  await expect(pay.getByRole("definition").filter({ hasText: rupees(LOCAL_PRICES.service) })).toHaveCount(1);
  await expect(pay.getByText(rupees(DYE.price.amount), { exact: true })).toBeVisible();
  await expect(pay.getByRole("button", { name: copy.pay.pay(rupees(whole)) })).toBeVisible();
  expect(held).toMatchObject([{ type: "service", tier: "standard", dye: true }]);
  await scanOf(page);
});

test("books without dye when it is left unticked", async ({ page }) => {
  const asked = await dyeOffered(page);
  const held = holdsSent(page);
  await holdAs(page, {});
  await openSheet(page);
  await visits(page).getByRole("button", { name: copy.service.continue }).click();
  await continueToPayment(page);
  expect(asked.map((url) => url.searchParams.get("dye"))).toEqual([null]);
  expect(held).toHaveLength(1);
  expect(held[0]).not.toHaveProperty("dye");
  await expect(page.getByRole("dialog", { name: copy.pay.title }).getByText(copy.pay.dye, { exact: true })).toHaveCount(
    0,
  );
});

test("says on Home that the next visit has dye", async ({ page }) => {
  await passedThrough(page, "**/api/me", (me: { next_visit?: object | null }) =>
    me.next_visit === undefined || me.next_visit === null ? me : { ...me, next_visit: { ...me.next_visit, dye: true } },
  );
  await logIn(page, fittedClient().mobile);
  await expect(page.getByText(appCopy.home.next.withDye, { exact: true })).toBeVisible();
});
