// The technician app's day boxes, a month and a day of a patch we did not supply, and the sheet each opens, at every width
// and text size, in English and in Hindi (../calendars.ts).

import type { Page } from "@playwright/test";
import { dayBoxHolds, WINDOWS } from "../calendars.ts";
import { test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID, ROHITS_PROFILE } from "./fixtures.ts";
import { ago, startedThrough, stepAction } from "./steps-fixtures.ts";

const LANGUAGES = {
  English: { code: "en", fitted: "Fitted", lastService: "Last service" },
  Hindi: { code: "hi", fitted: "फ़िट किया", lastService: "पिछली सर्विस" },
} as const;

/** The month asked at a service, with the hair profile. */
async function openService(page: Page): Promise<void> {
  const fake = await fakeTech(page);
  fake.type = "service";
  fake.service = { tier: "own_patch", name: "Service, your own hair patch" };
  fake.ownPatch = { accepted_at: ago(0), asked_at: ago(1), asks: 1, price: null };
  fake.profile = ROHITS_PROFILE;
  startedThrough(fake, "before_photos", "checklist", "consumables");
  await page.goto(`/jobs/${JOB_ID}/profile`);
  await stepAction(page).click();
}

/** The month and the day asked at the close of a consultation; each control by its place, as its words are in two languages. */
async function openClose(page: Page): Promise<void> {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  fake.lostReasons = [{ id: "moved_away", label: "Client moved to another city" }];
  startedThrough(fake, "before_photos", "checklist", "consumables", "profile");
  await page.goto(`/jobs/${JOB_ID}/outcome`);
  await page.getByRole("radio", { name: /^Mane Man Essential/ }).click();
  await stepAction(page).click();
  // Not now, then why, then yes to wearing one, the first of the last two.
  await page.getByRole("radio").nth(1).click();
  await page.getByRole("button", { name: "Client moved to another city" }).click();
  await page.getByRole("radio").nth(-2).check();
}

for (const [sized, windows] of Object.entries(WINDOWS))
  for (const [language, { code, fitted, lastService }] of Object.entries(LANGUAGES)) {
    test.describe(`in ${language}, ${sized}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.addInitScript((kept) => {
          window.localStorage.setItem("mm-tech-language", kept);
        }, code);
      });

      test("the month's box at a service and its sheet hold", async ({ page }) => {
        await openService(page);
        await dayBoxHolds(page, windows, fitted, page.getByRole("combobox", { name: fitted }), "2021-05");
      });

      test("the day's box at a close and its sheet hold", async ({ page }) => {
        await openClose(page);
        await dayBoxHolds(page, windows, lastService, page.getByRole("combobox", { name: lastService }), "2021-05-26");
      });
    });
  }
