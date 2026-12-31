// The counts of a visit on the shared stepper (packages/ui/Stepper.tsx): what a key held, or a figure typed, comes to.

import { expect, test } from "../support.ts";
import { steps } from "../../apps/tech/src/content.ts";
import { JOB_ID } from "./fixtures.ts";
import { fakeTech } from "./fake-tech.ts";
import { startedThrough, stepAction, writesTo } from "./steps-fixtures.ts";

const copy = steps.consumables;

test("a measure typed goes on to its next five, and is sent as counted", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/consumables`);
  const figure = page.getByRole("button", { name: copy.type("Solvent") });
  await figure.click();
  await page.getByLabel(copy.type("Solvent")).fill("47");
  await page.getByLabel(copy.type("Solvent")).press("Enter");
  await expect(figure).toHaveText("47");
  await page.getByRole("button", { name: copy.more("Solvent", 5, "ml") }).click();
  await expect(figure).toHaveText("50");
  await stepAction(page).click();
  await expect
    .poll(() => writesTo(fake, "consumables").at(-1)?.body)
    .toMatchObject({ items: expect.arrayContaining([{ code: "solvent", quantity: 50 }]) });
});

test("a key held stops at none, and keeps the focus", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await page.goto(`/jobs/${JOB_ID}/consumables`);
  const figure = page.getByRole("button", { name: copy.type("Solvent") });
  const less = page.getByRole("button", { name: copy.less("Solvent", 5, "ml") });
  await figure.click();
  await page.getByLabel(copy.type("Solvent")).fill("20");
  await page.getByLabel(copy.type("Solvent")).press("Enter");
  await less.hover();
  await page.mouse.down();
  await expect(figure).toHaveText("0");
  await expect(less).toHaveAttribute("aria-disabled", "true");
  await page.mouse.up();
  await expect(figure).toHaveText("0");
  await expect(less).toBeFocused();
});
