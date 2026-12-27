// Add-ons ticked onto a visit as the client books it in the app (docs/decisions/0431-add-ons.md), for the client of
// e2e/app/booker.ts against the local mm-api, Razorpay faked: each offered under the visit chosen with its minutes and
// price, those ticked asked for with the days and the hold, and each priced on its own line at the review. The local
// database prices no add-on, so Home's services and the days are answered with two, and the hold faked.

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

const DYE = { code: "dye", name: "Dye", minutes: 30, price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 } };
const SCALP = {
  code: "scalp_care",
  name: "Scalp care",
  minutes: 20,
  price: { amount: 50_000, amount_ex_gst: 47_619, gst_percent: 5 },
};
const ADD_ONS = [DYE, SCALP];
const copy = appCopy.booking;

/** Home offering two add-ons with the service visit, the days answered with them, `add_ons` kept from the API. */
async function addOnsOffered(page: Page): Promise<URL[]> {
  const asked: URL[] = [];
  await passedThrough(page, "**/api/me", (me: { booking?: { services: { type: string }[] } }) =>
    me.booking === undefined
      ? me
      : {
          ...me,
          booking: {
            ...me.booking,
            services: me.booking.services.map((each) =>
              each.type === "service" ? { ...each, add_ons: ADD_ONS } : each,
            ),
          },
        },
  );
  await passedThrough(
    page,
    /\/api\/availability\?/,
    (days: Record<string, unknown>, url) => {
      asked.push(url);
      return { ...days, add_ons: ADD_ONS };
    },
    (url) => {
      url.searchParams.delete("add_ons");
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
const boxOf = (page: Page, name: string) => visits(page).getByRole("checkbox", { name: new RegExp(`^${name}`) });

test("offers each add-on under the visit, unticked, with how much longer it makes it and what it costs", async ({
  page,
}) => {
  await addOnsOffered(page);
  await openSheet(page);
  // One service alone, but offered with add-ons: the visit is shown, to add them to.
  await expect(visits(page).getByRole("radio", { name: /^Service visit/ })).toBeChecked();
  await expect(visits(page).getByRole("heading", { name: copy.service.addToVisit })).toBeVisible();
  for (const addOn of ADD_ONS) {
    await expect(boxOf(page, addOn.name)).not.toBeChecked();
    const label = visits(page)
      .locator("label")
      .filter({ has: page.getByRole("checkbox", { name: new RegExp(`^${addOn.name}`) }) });
    await expect(label).toContainText(copy.service.addOnMinutes(addOn.minutes));
    await expect(label).toContainText(rupees(addOn.price.amount));
  }
  await scanOf(page);
});

test("ticks and unticks an add-on from a tap near its box's edge", async ({ page }) => {
  await addOnsOffered(page);
  await openSheet(page);
  const box = visits(page)
    .locator("label")
    .filter({ has: page.getByRole("checkbox", { name: /^Dye/ }) })
    .locator("..");
  await expect(boxOf(page, "Dye")).not.toBeChecked();
  // The sheet takes no press until it can be read, and a tap on what is no control does not wait for that.
  await expect(page.locator("dialog[data-unread]")).toHaveCount(0);
  await box.click({ position: { x: 4, y: 4 } });
  await expect(boxOf(page, "Dye")).toBeChecked();
  await box.click({ position: { x: 4, y: 4 } });
  await expect(boxOf(page, "Dye")).not.toBeChecked();
});

test("asks the days and the hold with the add-ons ticked, and prices each on its own line at the review", async ({
  page,
}) => {
  const asked = await addOnsOffered(page);
  const held = holdsSent(page);
  const whole = LOCAL_PRICES.service + DYE.price.amount + SCALP.price.amount;
  await holdAs(page, {
    service: { tier: "standard", name: "Service visit", minutes: 140 },
    price: {
      amount: whole,
      amount_ex_gst: LOCAL_PRICES.service + DYE.price.amount_ex_gst + SCALP.price.amount_ex_gst,
      gst_percent: 0,
    },
    add_ons: ADD_ONS,
  });
  await openSheet(page);
  await boxOf(page, "Scalp care").check();
  await boxOf(page, "Dye").check();
  await visits(page).getByRole("button", { name: copy.service.continue }).click();
  await expect(page.getByRole("dialog", { name: copy.when.title })).toBeVisible();
  expect(asked.map((url) => url.searchParams.get("add_ons"))).toEqual(["scalp_care,dye"]);
  await continueToPayment(page);

  const pay = page.getByRole("dialog", { name: copy.pay.title });
  await expect(
    // In the order the hold answers them, whatever order they were ticked in.
    pay.getByText(copy.pay.withAddOns("Service visit", ["Dye", "Scalp care"]), { exact: true }),
  ).toBeVisible();
  await expect(pay.getByText(copy.length(140), { exact: true })).toBeVisible();
  await expect(pay.getByRole("definition").filter({ hasText: rupees(LOCAL_PRICES.service) })).toHaveCount(1);
  await expect(pay.getByText(rupees(DYE.price.amount), { exact: true })).toBeVisible();
  await expect(pay.getByText(rupees(SCALP.price.amount), { exact: true })).toBeVisible();
  await expect(pay.getByRole("button", { name: copy.pay.pay(rupees(whole)) })).toBeVisible();
  expect(held).toMatchObject([{ type: "service", tier: "standard", add_ons: ["scalp_care", "dye"] }]);
  await scanOf(page);
});

test("books without add-ons when none is ticked", async ({ page }) => {
  const asked = await addOnsOffered(page);
  const held = holdsSent(page);
  await holdAs(page, {});
  await openSheet(page);
  await visits(page).getByRole("button", { name: copy.service.continue }).click();
  await continueToPayment(page);
  expect(asked.map((url) => url.searchParams.get("add_ons"))).toEqual([null]);
  expect(held).toHaveLength(1);
  expect(held[0]).not.toHaveProperty("add_ons");
  await expect(page.getByRole("dialog", { name: copy.pay.title }).getByText("Dye", { exact: true })).toHaveCount(0);
});

test("says on Home which add-ons the next visit has", async ({ page }) => {
  await passedThrough(page, "**/api/me", (me: { next_visit?: object | null }) =>
    me.next_visit === undefined || me.next_visit === null
      ? me
      : { ...me, next_visit: { ...me.next_visit, add_ons: ["Dye", "Scalp care"] } },
  );
  await logIn(page, fittedClient().mobile);
  await expect(page.getByText(appCopy.home.next.withAddOns(["Dye", "Scalp care"]), { exact: true })).toBeVisible();
});
