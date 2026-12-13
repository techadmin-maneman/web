// A phone whose own store stops answering, as an iPhone's can after a sleep (apps/tech/src/store/db.ts): the visit goes
// on from the API's card, the app says nothing is being saved, and loading it again mends it.

import type { Page } from "@playwright/test";
import {
  broken,
  capture,
  me,
  profile,
  queue,
  signIn,
  steps,
  today,
  unsaved,
  visit,
} from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { JOB_ID, ROHITS_PROFILE } from "./fixtures.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";

/** From here until the page is loaded again, every ask of the store goes unanswered. */
function silence(): void {
  const unanswered = () => new EventTarget() as unknown as IDBRequest<IDBValidKey>;
  const asks = { get: unanswered, getAll: unanswered, getKey: unanswered };
  Object.assign(IDBObjectStore.prototype, asks, { put: unanswered, add: unanswered, delete: unanswered });
  Object.assign(IDBIndex.prototype, asks);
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
  const fake = await onThePlan(page);
  await page.evaluate(silence);
  await stepAction(page).last().click();
  // The store's own time runs out first: three seconds, then two.
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(visit.step(3, 4))).toBeVisible();
  const said = page.getByRole("alert").filter({ hasText: unsaved.line });
  await expect(said).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // Nothing is sent that the phone could not keep, and what they chose stays on the screen.
  await stepAction(page).click();
  await page.getByRole("radio", { name: profile.colours["2"], exact: true }).click();
  await stepAction(page).click();
  await page.waitForTimeout(3_000);
  await expect(page.getByRole("radio", { name: profile.colours["2"], exact: true })).toBeChecked();
  await expect(said).toBeVisible();
  expect(writesTo(fake, "profile")).toEqual([]);

  await said.getByRole("button", { name: broken.reload }).click();
  await expect(said).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: steps.titles.profile })).toBeVisible();
  await stepAction(page).click();
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "profile").length).toBe(1);
});

/** Another of the app's screens, opened without loading the app again. */
async function openWithin(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test("opens Today on the day's jobs, and no screen says all is synced, uploaded or saved", async ({ page }) => {
  const fake = await onThePlan(page);
  await page.evaluate(silence);
  await openWithin(page, "/");
  await expect(page.getByRole("heading", { level: 1, name: today.jobs(3) })).toBeVisible();
  const said = page.getByRole("alert").filter({ hasText: unsaved.line });
  await expect(said).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(today.sync.synced, { exact: true })).toHaveCount(0);

  await openWithin(page, "/waiting");
  await expect(page.getByText(broken.message, { exact: true })).toBeVisible();
  await expect(page.getByText(queue.nothing, { exact: true })).toHaveCount(0);
  await expect(page.getByText(queue.noneWaiting, { exact: true })).toHaveCount(0);

  await openWithin(page, "/me");
  await expect(page.getByRole("link", { name: me.pending })).toHaveText(me.pending);
  await page.getByRole("button", { name: me.signOut }).click();
  const leaving = page.getByRole("dialog", { name: me.sheet.title });
  await expect(leaving).toContainText(unsaved.line);
  await leaving.getByRole("button", { name: me.sheet.cancel }).click();

  startedThrough(fake);
  await openWithin(page, `/jobs/${JOB_ID}/before-photos`);
  await expect(page.getByRole("button", { name: capture.take })).toBeVisible();
  await expect(page.getByText(capture.saved, { exact: true })).toHaveCount(0);
});

test("says so above the sign-in, where it cannot tell who they are without signal", async ({ page }) => {
  await onThePlan(page);
  await page.addInitScript(silence);
  await page.route("**/api/**", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: unsaved.line })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: signIn.title })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});
