// Add-ons with a service of the visitor's own patch on /book (docs/decisions/0431-add-ons.md): each ticked beneath the
// service in a box of its own, they make the visit longer and its price higher, and go with the booking. Every name,
// number and price here is made up.

import type { Page } from "@playwright/test";
import { fillAddress } from "./address-form.ts";
import { answerOpen, BOOKED, DYE, mockApi, openDays, openForm, SCALP, toAddress } from "./book-fixtures.ts";
import * as referralCopy from "../site/src/content/referral.ts";
import { axeViolations } from "./a11y.ts";
import { keepsInside } from "./holds.ts";
import { expect, test } from "./support.ts";

const PAY_PAGE = "https://rzp.io/rzp/own-patch-add-ons";
const TO_PAY = { ...BOOKED, state: "to_pay", pay_url: PAY_PAGE, hold_id: "0c7d2b1e-5a9f-4e3b-8d6c-1f2e3a4b5c6d" };
const { consultation } = referralCopy.referral;

/** Rs. 1,200 for their own patch's service, Rs. 800 more with dye and Rs. 500 more with scalp care. */
const priced = (plan: string, addOns: readonly string[]) =>
  openDays().map((day) => ({
    ...day,
    price:
      plan === "own_patch"
        ? 120_000 + (addOns.includes("dye") ? 80_000 : 0) + (addOns.includes("scalp_care") ? 50_000 : 0)
        : null,
  }));
const plans = (page: Page) => page.getByRole("group", { name: consultation.plan.legend });
const ownPatch = (page: Page) => plans(page).getByRole("radio", { name: "Service my own hair patch" });
const dye = (page: Page) => page.getByRole("checkbox", { name: /^Dye · 30 minutes more/ });
const scalp = (page: Page) => page.getByRole("checkbox", { name: /^Scalp care · 20 minutes more/ });

/** /book at the visit, the add-ons given on offer, and Razorpay's page a page of its own. */
async function atTheVisit(page: Page, offered = [DYE, SCALP]) {
  const requests = await mockApi(page, { consultation: { status: 201, body: TO_PAY } });
  const asked = await answerOpen(page, priced, false, false, offered);
  await page.route(PAY_PAGE, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Pay</h1>" }));
  await openForm(page);
  return { requests, asked };
}

test("offers each add-on beneath their own patch's service alone, not ticked", async ({ page }) => {
  await atTheVisit(page);
  await expect(dye(page)).toHaveCount(0);
  await ownPatch(page).check();
  await expect(dye(page)).not.toBeChecked();
  await expect(scalp(page)).not.toBeChecked();
  await expect(page.getByText("Rs. 800", { exact: true })).toBeVisible();
  await expect(page.getByText("Rs. 500", { exact: true })).toBeVisible();
  await expect(page.getByText("60 minutes at home. Rs. 1,200, paid online when you book.")).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await plans(page)
    .getByRole("radio", { name: /^Demo and fit/ })
    .check();
  await expect(dye(page)).toHaveCount(0);
});

test("ticked, asks for the days with them, says the longer visit and its price, and books them", async ({ page }) => {
  const { requests, asked } = await atTheVisit(page);
  await ownPatch(page).check();
  await dye(page).check();
  await expect(page.getByText("90 minutes at home. Rs. 2,000, paid online when you book.")).toBeVisible();
  await scalp(page).check();
  await expect(page.getByText("110 minutes at home. Rs. 2,500, paid online when you book.")).toBeVisible();
  expect(
    asked.some(
      (url) => url.searchParams.get("plan") === "own_patch" && url.searchParams.get("add_ons") === "dye,scalp_care",
    ),
  ).toBe(true);
  expect(await axeViolations(page)).toEqual([]);

  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 2,500" }).click();
  await expect(page).toHaveURL(PAY_PAGE);
  expect(requests[0]?.postDataJSON()).toMatchObject({ own_patch: true, add_ons: ["dye", "scalp_care"] });
});

test("ticks and unticks an add-on from a tap near its box's edge", async ({ page }) => {
  await atTheVisit(page);
  await ownPatch(page).check();
  const box = page.locator("label").filter({ has: dye(page) });
  await box.click({ position: { x: 4, y: 24 } });
  await expect(dye(page)).toBeChecked();
  await box.click({ position: { x: 4, y: 24 } });
  await expect(dye(page)).not.toBeChecked();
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
  expect(requests[0]?.postDataJSON()).not.toHaveProperty("add_ons");
});

test("shows no add-on while none is offered", async ({ page }) => {
  await atTheVisit(page, []);
  await ownPatch(page).check();
  await expect(page.getByText("60 minutes at home. Rs. 1,200, paid online when you book.")).toBeVisible();
  await expect(dye(page)).toHaveCount(0);
  await expect(scalp(page)).toHaveCount(0);
});

test("keeps each add-on's whole price in its card, on the narrowest phone at larger text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await atTheVisit(page);
  await ownPatch(page).check();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "130%";
  });
  for (const addOn of [dye(page), scalp(page)]) await keepsInside(page.locator("label").filter({ has: addOn }));
});
