// A job ops cancelled, or gave to another technician, under the phone (docs/decisions/0246-closed-and-sent-back.md):
// a sheet says so once over the screen, with a call to ops and the way back to Today.

import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { JOB_ID } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { startedThrough, stepAction, throughTheTasks } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

const { interrupted } = techCopy;

test("a job ops cancelled under the phone says so once, with a call to ops and the way back to Today", async ({
  page,
}) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await throughTheTasks(page);
  fake.supersede = ["status"];
  await stepAction(page).click();

  // Whose visit, as the prototype words it.
  const dialog = page.getByRole("dialog", { name: interrupted.cancelledOf("Rohit M.") });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: techCopy.ops.call })).toHaveAttribute("href", /^tel:\+/);
  // However short the title, its two ways on stand side by side.
  const call = await dialog.getByRole("link", { name: techCopy.ops.call }).boundingBox();
  const today = await dialog.getByRole("button", { name: interrupted.today }).boundingBox();
  expect(call?.y).toBe(today?.y);
  expect(await axeViolations(page)).toEqual([]);

  // Neither Escape nor the phone's Back puts it away unread, and it has no cross.
  await expect(dialog.getByRole("button")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    history.back();
  });
  await page.waitForTimeout(500);
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: interrupted.today }).click();
  await expect(page.getByRole("heading", { name: techCopy.today.jobs(3) })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a job given to another technician names them", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await throughTheTasks(page);
  fake.moved = true;
  fake.wentTo = { technician: "Sandeep", at: null };
  await stepAction(page).click();

  const dialog = page.getByRole("dialog", { name: interrupted.movedOf("Rohit M.", "Sandeep") });
  await expect(dialog).toBeVisible();
});

test("a job ops closed under the phone says so", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/checklist`);
  await throughTheTasks(page);
  fake.closedByOps = true;
  await stepAction(page).click();

  const dialog = page.getByRole("dialog", { name: interrupted.closedOf("Rohit M.") });
  await expect(dialog).toBeVisible();
});
