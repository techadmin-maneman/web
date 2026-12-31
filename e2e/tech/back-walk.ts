// The browser's Back through a visit's steps, walked on Chromium (steps-back.e2e.ts) and on WebKit (ios.e2e.ts): page by
// page inside a step, then the plan, then the job, and never a step already finished.

import type { Page } from "@playwright/test";
import * as techCopy from "../../apps/tech/src/content.ts";
import { expect } from "../support.ts";
import { fakeTech, type Fake } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import { startedThrough, stepAction } from "./steps-fixtures.ts";

const { visit, steps, job } = techCopy;

export const onTask = (page: Page, task: number) => expect(page.getByText(visit.task(task, 3))).toBeVisible();

export const onPlan = async (page: Page) => {
  await expect(page.getByRole("list", { name: visit.plan.title })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/plan$`));
};

export const onJob = async (page: Page) => {
  await expect(page.getByRole("button", { name: job.continueJob })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
};

export const onConsumables = (page: Page) =>
  expect(page.getByRole("heading", { level: 1, name: steps.titles.consumables })).toBeVisible();

/** A service's tasks, opened from the job, on the one named. */
export async function onTheTasks(page: Page, task = 3): Promise<Fake> {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}`);
  await page.getByRole("button", { name: job.continueJob }).click();
  for (let at = 1; at < task; at += 1) {
    await onTask(page, at);
    await page.getByRole("button", { name: visit.nextTask }).click();
  }
  await onTask(page, task);
  return fake;
}

export async function backThroughTheVisit(page: Page): Promise<void> {
  await onTheTasks(page);
  await page.goBack();
  await onTask(page, 2);
  // The arrow, and the browser's own, are one way back.
  await page.getByRole("button", { name: steps.back }).click();
  await onTask(page, 1);
  await page.goBack();
  await onPlan(page);
  await page.goBack();
  await onJob(page);

  // Done to the end: Back passes over the three tasks, and Forward does not open them again.
  await page.getByRole("button", { name: job.continueJob }).click();
  for (const at of [1, 2]) {
    await onTask(page, at);
    await page.getByRole("button", { name: visit.nextTask }).click();
  }
  await onTask(page, 3);
  await stepAction(page).click();
  await onConsumables(page);
  await page.goBack();
  await onPlan(page);
  await page.goForward();
  await onPlan(page);
  await page.goBack();
  await onJob(page);
}
