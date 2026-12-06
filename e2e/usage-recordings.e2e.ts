// PostHog's recordings of an invite's landing (site/src/lib/usage.ts), for a visitor who accepted the cookie bar:
// nothing the friend typed, nothing of the referrer, and not the invite's code, which is a person's. /book's and the
// try-on's are checked where their flows are faked (e2e/usage.e2e.ts, e2e/try-flow.e2e.ts); the app's in
// e2e/app/usage-recordings.e2e.ts.

import type { Page } from "@playwright/test";
import { HOUSE_CARD } from "../src/config/house-card.ts";
import * as referralCopy from "../site/src/content/referral.ts";
import * as siteCopy from "../site/src/content/site.ts";
import { fillAddress } from "./address-form.ts";
import { AGREE_TERMS, PERSON_KEY, SERVED } from "./book-fixtures.ts";
import {
  bookWithCode,
  consentGranted,
  digitsAlone,
  expect,
  expectNoPictureRecorded,
  expectNothingPersonalSent,
  fakeTurnstile,
  mockNumberCode,
  recordedOnward,
  test,
  visit,
} from "./support.ts";

test.use({ consentBarAsks: true });

const CODE = "RM4K7P";

const INVITE = {
  state: "valid",
  referrer_first_name: "Rohit",
  partner: null,
  friend_visits: null,
  discount: null,
  card: { state: "personal", version: 2 },
};

const BOOKED = {
  state: "booked",
  date: "2026-09-25",
  window: "morning",
  hours: { start: "09:00", end: "12:00" },
  starts_at: null,
  arrives_by: null,
  area: SERVED.area,
  credits: true,
  invite: "valid",
  one_visit: false,
  person_key: PERSON_KEY,
};

/** The landing's calls, answered as a valid invite to a served pincode that books. */
async function mockInvite(page: Page): Promise<void> {
  await fakeTurnstile(page);
  await mockNumberCode(page);
  // The API cannot say which days are open, so the form draws every window open.
  await page.route(/\/api\/availability\/public\?/, (route) =>
    route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "r" } } }),
  );
  await page.route(`**/api/r/${CODE}`, (route) => route.fulfill({ json: INVITE }));
  await page.route("**/api/og/*", (route) => route.fulfill({ status: 302, headers: { location: HOUSE_CARD } }));
  await page.route("**/api/pincodes/*", (route) => route.fulfill({ json: SERVED }));
  await page.route(`**/api/r/${CODE}/consultation`, (route) => route.fulfill({ status: 201, json: BOOKED }));
}

test("a booking through an invite is recorded with nothing of the friend’s or the referrer’s, and no code", async ({
  page,
  usage,
}) => {
  await consentGranted(page);
  await mockInvite(page);
  await visit(page, `/r/${CODE}`);
  await expect(page.getByText("Rohit sent you this")).toBeVisible();
  await page.getByLabel(referralCopy.referral.pincode.label).fill(SERVED.pincode);
  await page.getByRole("button", { name: referralCopy.referral.pincode.check }).click();
  await fillAddress(page);
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Friend");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill("9810000000");
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await bookWithCode(page);
  await expect(page.getByText(referralCopy.referral.booked.label, { exact: true })).toBeVisible();

  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, [
    CODE,
    "Rohit",
    "Test Friend",
    "9810000000",
    "98100 00000",
    "Flat 402",
    "Palm Grove Society",
    SERVED.area,
    digitsAlone(SERVED.pincode, referralCopy.referral.pincode.placeholder),
  ]);
  expectNoPictureRecorded(usage);
});
