// How the job's page is set (apps/tech/src/job/JobScreen.tsx): where its lines stand in their cards, and in what colour.

import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

test("sets where a job under way stands in ink, close under its card's top", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.progress = { ...fake.progress, checked_in_at: new Date().toISOString(), started_at: new Date().toISOString() };
  await page.goto(`/jobs/${JOB_ID}`);
  const line = page.getByText(techCopy.job.states.inProgress, { exact: true });
  await expect(line).toBeVisible();
  const { over, color, ink } = await line.evaluate((words) => {
    const card = words.parentElement ?? words;
    const top = card.getBoundingClientRect().top + parseFloat(getComputedStyle(card).paddingTop);
    const { color: own } = getComputedStyle(words);
    return { over: words.getBoundingClientRect().top - top, color: own, ink: getComputedStyle(document.body).color };
  });
  expect(over).toBeLessThanOrEqual(1);
  expect(color).toBe(ink);
});
