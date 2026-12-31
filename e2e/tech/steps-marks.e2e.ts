// A tick stands beside what is done, and nothing else (packages/ui/StepMark.tsx, Outcome.tsx): a sign-off signed and not
// one declined, an add-on agreed and not one waiting, a visit closed done and not a no-show.

import type { Locator } from "@playwright/test";
import { closeOut, signOff, steps } from "../../apps/tech/src/content.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { addedOf, DYE, fakeAddOns, SCALP } from "./fake-add-ons.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import { errorColour, startedThrough } from "./steps-fixtures.ts";

/** A mark is not read out: its tick is the one drawing in it. */
const tickIn = (where: Locator) => where.locator('span[aria-hidden="true"] svg');

const SIGN_OFF = {
  checks: null,
  flag_text: null,
  declined_reason: null,
  asked_at: new Date().toISOString(),
  asks: 1,
  signed_at: null,
  guarantee_days: null,
};

test("signed has a tick, and declined has none", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "first_fit";
  startedThrough(fake, "before_photos", "piece", "checklist", "consumables", "after_photos");
  fake.signOff = { ...SIGN_OFF, state: "signed", signed_at: new Date().toISOString() };
  await page.goto(`/jobs/${JOB_ID}/sign-off`);
  const signed = page.locator("main p", { hasText: signOff.signed });
  await expect(signed).toBeVisible();
  await expect(tickIn(signed)).toHaveCount(1);

  fake.signOff = { ...SIGN_OFF, state: "declined", declined_reason: "In a hurry" };
  await page.reload();
  const declined = page.locator("main p", { hasText: "In a hurry" });
  await expect(declined).toBeVisible();
  await expect(tickIn(page.locator("main"))).toHaveCount(0);
});

test("an add-on has a tick once the client agrees, and a ring before", async ({ page }) => {
  const fake = await fakeTech(page);
  await fakeAddOns(page, fake, [], [{ ...addedOf(DYE), agreed: true }, addedOf(SCALP)]);
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/plan`);
  const row = (name: string) => page.getByRole("listitem").filter({ hasText: name }).last();
  await expect(row(DYE.name)).toBeVisible();
  await expect(tickIn(row(DYE.name))).toHaveCount(1);
  await expect(tickIn(row(SCALP.name))).toHaveCount(0);
  const bin = row(SCALP.name).getByRole("button", { name: steps.addOns.removeOne(SCALP.name) });
  const box = await bin.boundingBox();
  expect([box?.width, box?.height]).toEqual([48, 48]);
  await expect(bin).toHaveCSS("color", await errorColour(bin));
});

for (const { outcome, title, ticks } of [
  { outcome: "done", title: closeOut.titles.closed, ticks: 1 },
  { outcome: "partial", title: closeOut.titles.closed, ticks: 1 },
  { outcome: "no_show", title: closeOut.titles.no_show, ticks: 0 },
] as const) {
  test(`the close of a visit ${outcome} has ${String(ticks)} tick, under its one heading`, async ({ page }) => {
    const fake = await fakeTech(page);
    startedThrough(fake, "before_photos", "checklist", "consumables", "after_photos", "outcome");
    fake.progress = { ...fake.progress, outcome };
    await page.goto(`/jobs/${JOB_ID}/done`);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveCount(1);
    await expect(heading).toContainText(title.split(",")[0] ?? title);
    await expect(heading).toBeFocused();
    const head = heading.locator("..");
    await expect(head.locator("svg")).toHaveCount(ticks);
    const foot = page.locator("[data-page-foot]");
    // Navigate comes once the day is read, and the foot is drawn anew with it.
    await expect(foot.locator("a")).toBeVisible();
    for (const act of await foot.locator("a, button").all()) {
      expect((await act.boundingBox())?.height).toBeGreaterThanOrEqual(56);
    }
    expect(await axeViolations(page)).toEqual([]);
  });
}
