// Booking from the site against the real local mm-api: the pincode decides, the
// slot is held, and an unserved pincode takes the number instead
// (docs/decisions/0051-booking-from-the-site.md). e2e/book.e2e.ts covers every
// answer the API can give, against a mocked one.

import type { Page } from "@playwright/test";
import { enterNumberCode, expect, fakeTurnstile, randomMobile, test, visit } from "./support.ts";
import { AGREE_TERMS, timesShown } from "./book-fixtures.ts";
import { SERVED, UNSERVED } from "./booking-area.ts";
import { fillAddress } from "./address-form.ts";
import * as siteCopy from "../site/src/content/site.ts";
import * as referralCopy from "../site/src/content/referral.ts";

/** Tomorrow in India, the day the form picks first. */
function tomorrow(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [year = 0, month = 1, day = 1] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

test.beforeEach(async ({ page }) => {
  await fakeTurnstile(page);
});

/**
 * /book's first step against the real API: the name and number kept as a lead (ADR 0116), then the WhatsApp code
 * that proves the number and opens the pincode (ADR 0363).
 */
async function leaveDetails(page: Page, consent: string): Promise<void> {
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill(randomMobile());
  await expect(page.getByRole("checkbox", { name: consent })).toBeChecked();
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  const kept = page.waitForResponse("**/api/lead");
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  expect((await kept).status()).toBe(201);
  await enterNumberCode(page, siteCopy.booking.confirmNumber);
  await expect(page.getByLabel(referralCopy.referral.pincode.label)).toBeFocused();
}

test("a served pincode books a real date and time at the address given, the number proved first, asks its questions, and opens the app signed in", async ({
  page,
}) => {
  await visit(page, "/book");
  await leaveDetails(page, referralCopy.referral.consultation.consent.says);
  await page.getByLabel(referralCopy.referral.pincode.label).fill(SERVED.pincode);
  await page.getByRole("button", { name: referralCopy.referral.pincode.check }).click();
  await expect(page.getByText(`We come to ${SERVED.area}`)).toBeVisible();
  const counted = page.waitForResponse("**/api/lead/served");
  await page.getByRole("button", { name: siteCopy.booking.start }).click();
  expect((await counted).status()).toBe(201);

  await timesShown(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await fillAddress(page);
  const answered = page.waitForResponse("**/api/consultation");
  await page.getByRole("button", { name: referralCopy.referral.consultation.submit }).click();

  // The form picks tomorrow first, and the API answers with the day it booked.
  expect(await (await answered).json()).toMatchObject({ state: "booked", date: tomorrow() });

  // Nobody has answered for a number that has never booked, so all three are asked (ADR 0395).
  const { questions, booked } = referralCopy.referral;
  await page.getByRole("button", { name: new RegExp(questions.row) }).click();
  await page.getByRole("radio", { name: questions.notSure }).check();
  await page.getByRole("button", { name: questions.remedyNames.none, exact: true }).click();
  await page.getByRole("textbox", { name: questions.skin }).fill("None that I know of");
  const kept = page.waitForResponse("**/api/hair-questions");
  await page.getByRole("button", { name: questions.send, exact: true }).click();
  expect((await kept).status()).toBe(204);
  await expect(page.getByText(questions.thanks)).toBeFocused();

  const leaving = page.waitForRequest((request) => request.isNavigationRequest() && request.url().includes("app."));
  await page.getByRole("link", { name: booked.app }).click();
  const opened = new URL((await leaving).url());
  expect(opened.origin).toMatch(/^http:\/\/app\.localhost:\d+$/);
  expect(opened.hash).not.toContain("mobile=");
});

test("a pincode we do not serve takes the number instead", async ({ page }) => {
  await visit(page, "/book");
  await leaveDetails(page, referralCopy.referral.consultation.consent.says);
  await page.getByLabel(referralCopy.referral.pincode.label).fill(UNSERVED.pincode);
  await page.getByRole("button", { name: referralCopy.referral.pincode.check }).click();
  await expect(page.getByText(`We’re not in ${UNSERVED.area} yet`)).toBeVisible();

  await page.getByText(referralCopy.referral.waitlist.contactConsent.says).click();
  await page.getByRole("button", { name: referralCopy.referral.waitlist.submit }).click();

  await expect(page.getByRole("heading", { name: `You are on the ${UNSERVED.area} list` })).toBeVisible();
});
