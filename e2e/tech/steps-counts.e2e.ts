// The counts of a visit on the shared stepper (packages/ui/Stepper.tsx): what a key held, or a figure typed, comes to.

import type { Page } from "@playwright/test";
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

/** The consumables step as a technician comes back to it, from the visit's plan. */
async function openedAgain(page: Page): Promise<void> {
  await page.goto(`/jobs/${JOB_ID}/consumables`);
  await expect(stepAction(page)).toBeVisible();
}

const tape = (page: Page) => page.getByRole("button", { name: copy.type("Tape strips") });
const solvent = (page: Page) => page.getByRole("button", { name: copy.type("Solvent") });
const oneMore = (page: Page) => page.getByRole("button", { name: copy.more("Tape strips", 1, "strip") }).click();

test("counts opened again are the ones sent, and looking at them sends nothing", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await openedAgain(page);
  for (let more = 0; more < 3; more += 1) await oneMore(page);
  await stepAction(page).click();
  await expect.poll(() => writesTo(fake, "consumables")).toHaveLength(1);

  await openedAgain(page);
  await expect(tape(page)).toHaveText("7");
  await expect(solvent(page)).toHaveText("10");
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  // Changed for real, it goes; the look before it sent nothing.
  await openedAgain(page);
  await oneMore(page);
  await stepAction(page).click();
  await expect
    .poll(() => writesTo(fake, "consumables").map((write) => write.body))
    .toMatchObject([
      { items: [{ code: "tape_strips", quantity: 7 }, { code: "solvent" }] },
      { items: [{ code: "tape_strips", quantity: 8 }, { code: "solvent" }] },
    ]);
});

test("counts changed with no signal follow the first, once", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist");
  await openedAgain(page);
  fake.online = false;
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  for (const count of ["5", "6"]) {
    await openedAgain(page);
    await oneMore(page);
    await expect(tape(page)).toHaveText(count);
    await stepAction(page).click();
    await expect(page).not.toHaveURL(/consumables$/);
  }
  fake.online = true;
  await page.reload();
  await expect
    .poll(() => writesTo(fake, "consumables").map((write) => write.body))
    .toMatchObject([
      { items: [{ code: "tape_strips", quantity: 4 }, { code: "solvent" }] },
      { items: [{ code: "tape_strips", quantity: 6 }, { code: "solvent" }] },
    ]);
});

test("counts sent from another phone are looked at with nothing sent", async ({ page }) => {
  const fake = await fakeTech(page);
  startedThrough(fake, "before_photos", "checklist", "consumables");
  await openedAgain(page);
  await expect(tape(page)).toHaveText("4");
  await stepAction(page).click();
  await expect(page).not.toHaveURL(/consumables$/);
  expect(writesTo(fake, "consumables")).toEqual([]);
});
