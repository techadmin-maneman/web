// A phone whose own store stops answering, as an iPhone's can after a sleep (apps/tech/src/store/db.ts): the visit goes
// on from the API's card, the app says nothing is being saved, and loading it again mends it.

import type { Page } from "@playwright/test";
import { broken, signIn, steps, unsaved, visit } from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PROFILE } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { startedThrough, stepAction } from "./steps-fixtures.ts";

/** From the next ask on, until the page is loaded again, every ask of the store goes unanswered. */
async function silence(page: Page): Promise<void> {
  await page.evaluate(() => {
    const unanswered = () => new EventTarget() as unknown as IDBRequest<IDBValidKey>;
    Object.assign(IDBObjectStore.prototype, { get: unanswered, getAll: unanswered, put: unanswered });
  });
}

async function onThePlan(page: Page): Promise<Fake> {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.profile = ROHITS_PROFILE;
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/plan`);
  await expect(stepAction(page).last()).toBeVisible();
  return fake;
}

test("opens the next step all the same, its head whole, and says the phone is not saving", async ({ page }) => {
  await onThePlan(page);
  await silence(page);
  await stepAction(page).last().click();
  // The store's own time runs out first: three seconds, then two.
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(visit.step(3, 4))).toBeVisible();
  const said = page.getByRole("alert").filter({ hasText: unsaved.line });
  await expect(said).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  await said.getByRole("button", { name: broken.reload }).click();
  await expect(said).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible();
});

test("says so above the sign-in, where it cannot tell who they are without signal", async ({ page }) => {
  await onThePlan(page);
  await page.addInitScript(() => {
    const unanswered = () => new EventTarget() as unknown as IDBRequest<IDBValidKey>;
    Object.assign(IDBObjectStore.prototype, { get: unanswered, getAll: unanswered, put: unanswered });
  });
  await page.route("**/api/**", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: unsaved.line })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: signIn.title })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});
