// The console's periods, each on its own screen, at every width and text size (../calendars.ts): one for each way a period
// stands. Those of the activity, the ledger and a demand event are walked beside their data (./activity.e2e.ts,
// ./ledger.e2e.ts, ./supply-plan.e2e.ts).

import type { Locator, Page } from "@playwright/test";
import { cohorts } from "../../apps/ops/src/content/cohorts.ts";
import { grievances } from "../../apps/ops/src/content/decisions.ts";
import { listFilters } from "../../apps/ops/src/content/client-city.ts";
import { marketing } from "../../apps/ops/src/content/marketing.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { tables } from "../../packages/ui/words.ts";
import { calendarHolds, WINDOWS } from "../calendars.ts";
import { test } from "../support.ts";
import { answer, GRIEVANCES, json, signedInLocally, TASKS_READ_ON } from "./fixtures.ts";
import { leadGroups } from "./fixtures/cohorts.ts";
import { LEADS_READ_AT, leadsFound, OPEN_LEADS } from "./fixtures/leads.ts";
import { NOW, READ } from "./fixtures/marketing.ts";
import { daysButton } from "./period.ts";
import { open as openSettings } from "./settings-fixtures.ts";
import { open as openTechnicians, pageOf } from "./technicians-fixtures.ts";

/** Each way a period stands: what it is called, and how its button comes on screen. */
const PLACES: Readonly<Record<string, readonly [string, (page: Page) => Promise<Locator>]>> = {
  "among a list's filters, in a drawer on a phone": [
    listFilters.joined,
    async (page) => {
      await page.clock.setFixedTime(LEADS_READ_AT);
      await answer(page, {
        "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
        "POST /api/leads/find": json(leadsFound(OPEN_LEADS)),
      });
      await page.goto("/leads");
      const filters = page.getByRole("button", { name: listFilters.open, exact: true });
      const joined = daysButton(page.locator("body"), listFilters.joined);
      await filters.or(joined).first().waitFor();
      if (await filters.isVisible()) await filters.click();
      return joined;
    },
  ],
  "on a table's line of tools": [
    tables.period,
    async (page) => {
      await page.clock.setFixedTime(TASKS_READ_ON);
      await answer(page, { "GET /api/grievances": json(GRIEVANCES) });
      await page.goto("/grievances");
      return daysButton(page.getByRole("search", { name: grievances.queue.narrow }), tables.period);
    },
  ],
  "at a page's head": [
    marketing.days,
    async (page) => {
      await page.clock.setFixedTime(NOW);
      await answer(page, { "GET /api/growth/marketing": json(READ) });
      await page.goto("/marketing");
      return daysButton(page.getByRole("main"), marketing.days);
    },
  ],
  "among a page's own titles, up to today": [
    cohorts.joined,
    async (page) => {
      await page.clock.setFixedTime(NOW);
      await answer(page, { "GET /api/lead-groups": json(leadGroups()), "GET /api/cohorts": json({ cohorts: [] }) });
      await page.goto("/cohorts");
      return daysButton(page.getByRole("main"), cohorts.joined);
    },
  ],
  "in a drawer, with no quick picks": [
    DATES.dates,
    async (page) => {
      await page.clock.setFixedTime(new Date("2026-09-04T06:00:00.000Z"));
      await openSettings(page, "/settings/closed-days");
      await page.getByRole("button", { name: settings.blackouts.formTitle }).click();
      return daysButton(page.getByRole("dialog", { name: settings.blackouts.formTitle }));
    },
  ],
  "in a form on its page": [
    DATES.dates,
    async (page) => {
      // A technician's page is found on the roster as a desk draws it.
      const drawn = page.viewportSize();
      await page.setViewportSize({ width: 1440, height: 900 });
      await openTechnicians(page);
      const main = await pageOf(page, "Imran Qureshi", "Leave");
      if (drawn !== null) await page.setViewportSize(drawn);
      await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
      return daysButton(main);
    },
  ],
};

for (const [sized, windows] of Object.entries(WINDOWS))
  for (const [where, [label, opened]] of Object.entries(PLACES))
    test(`a period's calendar holds ${where}, ${sized}`, async ({ page }) => {
      await calendarHolds(page, windows, label, () => opened(page));
    });
