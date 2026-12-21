// Dye with a service of the visitor's own patch on /book (docs/decisions/0428-dye.md): ticked beneath the service, it
// makes the visit longer and its price higher, and is sent with the booking. Every name, number and price here is made
// up.

import type { Page } from "@playwright/test";
import { fillAddress } from "./address-form.ts";
import { answerOpen, BOOKED, DYE_PRICE, mockApi, openDays, openForm, toAddress } from "./book-fixtures.ts";
import * as referralCopy from "../site/src/content/referral.ts";
import { axeViolations } from "./a11y.ts";
import { expect, test } from "./support.ts";

const PAY_PAGE = "https://rzp.io/rzp/own-patch-dye";
const TO_PAY = { ...BOOKED, state: "to_pay", pay_url: PAY_PAGE, hold_id: "0c7d2b1e-5a9f-4e3b-8d6c-1f2e3a4b5c6d" };
const { consultation } = referralCopy.referral;
const DYE = { minutes: 30, price: DYE_PRICE };

/** Rs. 1,200 for their own patch's service, Rs. 2,000 with dye. */
const priced = (plan: string, dyed: boolean) =>
  openDays().map((day) => ({ ...day, price: plan === "own_patch" ? (dyed ? 200_000 : 120_000) : null }));
const plans = (page: Page) => page.getByRole("group", { name: consultation.plan.legend });
const ownPatch = (page: Page) => plans(page).getByRole("radio", { name: "Service my own hair patch" });
const dye = (page: Page) => page.getByRole("checkbox", { name: /^Dye · 30 min more/ });

/** /book at the visit, dye on offer or not, and Razorpay's page a page of its own. */
async function atTheVisit(page: Page, offered: typeof DYE | null = DYE) {
  const requests = await mockApi(page, { consultation: { status: 201, body: TO_PAY } });
  const asked = await answerOpen(page, priced, false, false, offered);
  await page.route(PAY_PAGE, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Pay</h1>" }));
  await openForm(page);
  return { requests, asked };
}

test("offers dye beneath their own patch's service alone, not ticked", async ({ page }) => {
  await atTheVisit(page);
  await expect(dye(page)).toHaveCount(0);
  await ownPatch(page).check();
  await expect(dye(page)).not.toBeChecked();
  await expect(page.getByText("Rs. 800", { exact: true })).toBeVisible();
  await expect(page.getByText("60 minutes at home. Rs. 1,200, paid online when you book.")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await plans(page)
    .getByRole("radio", { name: /^Demo and fit/ })
    .check();
  await expect(dye(page)).toHaveCount(0);
});

test("ticked, asks for the days with dye, says the longer visit and its price, and books it", async ({ page }) => {
  const { requests, asked } = await atTheVisit(page);
  await ownPatch(page).check();
  await dye(page).check();
  await expect(page.getByText("90 minutes at home. Rs. 2,000, paid online when you book.")).toBeVisible();
  expect(
    asked.some((url) => url.searchParams.get("plan") === "own_patch" && url.searchParams.get("dye") === "true"),
  ).toBe(true);
  expect(await axeViolations(page)).toEqual([]);

  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 2,000" }).click();
  await expect(page).toHaveURL(PAY_PAGE);
  expect(requests[0]?.postDataJSON()).toMatchObject({ own_patch: true, dye: true });
});

test("unticked again, books the service alone", async ({ page }) => {
  const { requests } = await atTheVisit(page);
  await ownPatch(page).check();
  await dye(page).check();
  await dye(page).uncheck();
  await expect(page.getByText("60 minutes at home. Rs. 1,200, paid online when you book.")).toBeVisible();
  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page).toHaveURL(PAY_PAGE);
  expect(requests[0]?.postDataJSON()).not.toHaveProperty("dye");
});

test("shows no dye while none is offered", async ({ page }) => {
  await atTheVisit(page, null);
  await ownPatch(page).check();
  await expect(page.getByText("60 minutes at home. Rs. 1,200, paid online when you book.")).toBeVisible();
  await expect(dye(page)).toHaveCount(0);
});
