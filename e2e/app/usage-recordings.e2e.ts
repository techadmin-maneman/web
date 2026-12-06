// PostHog's recordings of the client app (apps/app/src/lib/usage.ts): every word masked and every picture blanked, so
// nothing of the client's reaches it, their name, number, address or photographs, on any page they open. The fit's
// quote is checked where its flow is faked (e2e/app/fit-approval.e2e.ts).

import * as appCopy from "../../apps/app/src/content.ts";
import {
  digitsAlone,
  expect,
  expectNoPictureRecorded,
  expectNothingPersonalSent,
  recordedOnward,
  test,
} from "../support.ts";
import { fittedClient } from "./fitted.ts";
import { tab } from "./fitted-fixtures.ts";
import { loggedIn } from "./profile-fixtures.ts";
import { logIn } from "./signed-in.ts";

/** The name every seeded client is given (e2e/app/booked-numbers.ts, e2e/app/fitted.ts). */
const NAME = "Rohit Malhotra";

/** The number as typed, and as the app writes it. */
const numbers = (mobile: string) => [mobile, `${mobile.slice(0, 5)} ${mobile.slice(5)}`];

test("a fitted client’s Home, visits, photographs and privacy are recorded with nothing of theirs", async ({
  page,
  usage,
}) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(tab(page, appCopy.titles.home)).toBeVisible();
  await tab(page, appCopy.titles.visits).click();
  await page.getByRole("main").getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // A visit's page has no tabs: back to the list.
  await page.goBack();
  await tab(page, appCopy.titles.photos).click();
  await expect(page.getByRole("region", { name: appCopy.photos.compare })).toBeVisible();
  await page.getByRole("link", { name: appCopy.titles.profile }).click();
  await page.getByRole("link", { name: appCopy.profileMenu.privacy }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.profilePages.privacy })).toBeVisible();

  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, [NAME, ...numbers(client.mobile)]);
  expectNoPictureRecorded(usage);
});

test("an address typed in Profile is recorded with none of it", async ({ page, usage }) => {
  const mobile = await loggedIn(page, "address");
  await page.getByLabel(appCopy.profile.form.flat).fill("Flat 12");
  await page.getByLabel(appCopy.profile.form.line1).fill("Tower B, Palm Grove");
  await page.getByLabel(appCopy.profile.form.locality).fill("Sector 57");
  await page.getByLabel(appCopy.profile.form.city).fill("Gurgaon");
  await page.getByLabel(appCopy.profile.form.pincode).fill("122018");
  await page.getByLabel(appCopy.profile.form.accessNotes).fill("Gate code 7731 · ring twice");
  await page.getByRole("button", { name: appCopy.profile.form.save }).click();
  await expect(page.getByText("Flat 12, Tower B, Palm Grove, Sector 57, Gurgaon 122018")).toBeVisible();

  await recordedOnward(page, usage);
  expectNothingPersonalSent(usage, [
    NAME,
    ...numbers(mobile),
    "Flat 12",
    "Tower B, Palm Grove",
    "Sector 57",
    digitsAlone("122018"),
    "Gate code 7731",
  ]);
  expectNoPictureRecorded(usage);
});
