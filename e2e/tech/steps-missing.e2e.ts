// What a step still needs (apps/tech/src/steps/StepFrame.tsx; @maneman/ui/useMissing): its button is live, and pressed
// with something missing it keeps nothing, marks each thing asked and goes to the first; a mark goes as it is answered.

import { expect, test } from "../support.ts";
import { steps } from "../../apps/tech/src/content.ts";
import { JOB_ID } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { findsMissing, startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";

const copy = steps.outcome;

test("marks a result not picked, then its reason, and sends the close once both are given", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos");
  await page.goto(`/jobs/${JOB_ID}/outcome`);

  await expect(stepAction(page)).toBeEnabled();
  await findsMissing(page);
  const result = page.getByRole("group", { name: copy.result });
  await expect(result).toHaveAttribute("aria-invalid", "true");

  // Partly done answers the first, and its reasons, which it opens, are marked at once.
  await page.getByRole("radio", { name: copy.partial, exact: true }).check();
  await expect(result).not.toHaveAttribute("aria-invalid", "true");
  const reasons = page.locator("[data-missing]").getByRole("radiogroup", { name: copy.reason });
  await expect(reasons).toBeVisible();
  await findsMissing(page);
  expect(writesTo(fake, "outcome")).toEqual([]);

  await page.getByRole("radio", { name: "Client stopped it partway" }).click();
  await expect(page.locator("[data-missing]")).toHaveCount(0);
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "outcome").length).toBe(1);
});
