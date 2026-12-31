// The way back through a visit in a real browser's history (apps/tech/src/steps/usePages.ts, useStep.ts): from each page
// of a step, from the step after it, past a sheet, read again, and as ops close the visit meanwhile. The same walk runs
// on WebKit in ios.e2e.ts.

import * as techCopy from "../../apps/tech/src/content.ts";
import { expect, test } from "../support.ts";
import { backThroughTheVisit, onConsumables, onJob, onPlan, onTask, onTheTasks } from "./back-walk.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID, ROHITS_PROFILE } from "./fixtures.ts";
import { deviceRecordOnPhone } from "./on-phone.ts";
import { ago, startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";

const { visit, steps, safety, profile } = techCopy;

test("goes back page by page, then to the plan and the job, and never to a finished step", async ({ page }) => {
  await backThroughTheVisit(page);
});

test("All steps reaches the plan from any page, and from the step after one of three", async ({ page }) => {
  const fake = await onTheTasks(page);
  await page.getByRole("button", { name: visit.allSteps }).click();
  await onPlan(page);
  await page.goBack();
  await onJob(page);

  await page.getByRole("button", { name: techCopy.job.continueJob }).click();
  // Opened where it was left: the arrow goes through the pages, the browser's Back leaves for the plan.
  await onTask(page, 3);
  await stepAction(page).click();
  await onConsumables(page);
  await page.getByRole("button", { name: visit.allSteps }).click();
  await onPlan(page);
  await page.goBack();
  await onJob(page);
  expect(writesTo(fake, "checklist")).toHaveLength(1);
});

test("Back closes a sheet over a later page and moves no page", async ({ page }) => {
  await onTheTasks(page, 2);
  await page.getByRole("button", { name: safety.title }).click();
  const sheet = page.getByRole("dialog", { name: safety.title });
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await onTask(page, 2);
  await page.goBack();
  await onTask(page, 1);
});

test("a page read again opens where it was, and goes back from there", async ({ page }) => {
  await onTheTasks(page);
  await page.reload();
  await onTask(page, 3);
  await page.goBack();
  await onTask(page, 2);
  await page.goBack();
  await onTask(page, 1);
  await page.goBack();
  await onPlan(page);
});

test("a visit ops closed meanwhile opens its job, from a later page and by Back", async ({ page }) => {
  const fake = await onTheTasks(page);
  fake.progress = { ...fake.progress, outcome: "done" };
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}(/plan)?$`));
});

test("the profile sent from its second page leaves no draft, and opens again as the card has it", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.job.continueJob }).click();
  await page.getByRole("radio", { name: profile.stages.IV, exact: true }).click();
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: profile.match.title })).toBeVisible();
  await expect.poll(() => deviceRecordOnPhone(page, "profile_draft")).not.toBeNull();
  await page.goBack();
  await expect(page.getByRole("radio", { name: profile.stages.IV, exact: true })).toBeChecked();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: profile.match.title })).toBeVisible();
  fake.profile = ROHITS_PROFILE;
  await stepAction(page).click();
  await expect(page.getByRole("heading", { level: 1, name: techCopy.options.title })).toBeVisible();
  expect(await deviceRecordOnPhone(page, "profile_draft")).toBeNull();

  await page.goBack();
  await onPlan(page);
  await expect.poll(() => writesTo(fake, "profile")).toHaveLength(1);
  await page.getByRole("link", { name: new RegExp(`^.*${steps.titles.profile}`) }).click();
  await expect(page.getByRole("radio", { name: profile.stages.IV, exact: true })).toBeVisible();
  await page.goBack();
  await onPlan(page);
});

test("from Start visit, the job is beneath the plan once", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.progress = { ...fake.progress, checked_in_at: ago(30), wait_ends_at: ago(15), distance_m: 40 };
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: techCopy.job.atTheDoor }).click();
  await page.getByRole("button", { name: techCopy.job.start }).click();
  await expect(page).toHaveURL(/\/before-photos$/);
  await page.goBack();
  await onPlan(page);
  await page.goBack();
  await onJob(page);
});
