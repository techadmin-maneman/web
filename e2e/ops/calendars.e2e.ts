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
import { ratio } from "../row-looks.ts";
import { expect, test } from "../support.ts";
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
  "among a drawer's other boxes": [
    DATES.dates,
    async (page) => {
      // A technician's page is found on the roster as a desk draws it.
      const drawn = page.viewportSize();
      await page.setViewportSize({ width: 1440, height: 900 });
      // The drawer left open on a phone gives up its entry in the history as the window widens: a page loaded before that
      // step back is done is left again by it.
      await expect.poll(() => page.evaluate(() => JSON.stringify(window.history.state))).not.toContain('"sheet"');
      await openTechnicians(page);
      const main = await pageOf(page, "Imran Qureshi", "Leave");
      if (drawn !== null) await page.setViewportSize(drawn);
      await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
      return daysButton(page.getByRole("dialog"));
    },
  ],
};

for (const [sized, windows] of Object.entries(WINDOWS))
  for (const [where, [label, opened]] of Object.entries(PLACES))
    test(`a period's calendar holds ${where}, ${sized}`, async ({ page }) => {
      await calendarHolds(page, windows, label, () => opened(page));
    });

/** The colours of today's ring and of what it is drawn on, as they are seen: each laid over those beneath it. */
const ringOf = (today: Locator) =>
  today.evaluate((node) => {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (pen === null) throw new Error("no colour can be read");
    const over = (colour: string) => {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(" ");
    };
    const under: Element[] = [];
    for (let part: Element | null = node; part !== null; part = part.parentElement) under.unshift(part);
    const ground = under.map((part) => over(getComputedStyle(part).backgroundColor)).at(-1) ?? "";
    const ring = /^(.+\)) 0px 0px 0px 1\.5px inset$/.exec(getComputedStyle(node).boxShadow)?.[1];
    return { ground, ring: ring === undefined ? ground : over(ring) };
  });

/** The leads joined from the first to the last of the days, their calendar open, on 14 December. */
async function openJoined(page: Page, from: string, to: string): Promise<Locator> {
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    "POST /api/leads/find": json(leadsFound(OPEN_LEADS)),
  });
  await page.goto(`/leads?joined_from=${from}&joined_to=${to}`);
  await daysButton(page.locator("body"), listFilters.joined).click();
  return page.getByRole("dialog", { name: listFilters.joined, exact: true });
}

const STANDS = {
  "outside the days chosen": ["2026-12-01", "2026-12-05"],
  "between their ends": ["2026-12-01", "2026-12-31"],
  "at their end": ["2026-12-01", "2026-12-14"],
} as const;

for (const colorScheme of ["light", "dark"] as const)
  for (const [where, [from, to]] of Object.entries(STANDS))
    test(`marks today ${where}, in the ${colorScheme} console`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      const today = (await openJoined(page, from, to)).locator('[data-day][aria-current="date"]');
      await expect(today).toHaveAccessibleName(/14 December/);
      const { ring, ground } = await ringOf(today);
      expect(ratio(ring, ground)).toBeGreaterThanOrEqual(3);
    });

test("tells today, the days chosen and those between in high contrast colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  const panel = await openJoined(page, "2026-12-01", "2026-12-31");
  const lookOf = (date: string) =>
    panel.locator(`[data-day="${date}"]`).evaluate((node) => {
      const isOutlined = (part: Element) => {
        const { outlineColor, outlineStyle } = getComputedStyle(part);
        return outlineStyle === "solid" && outlineColor !== "rgba(0, 0, 0, 0)";
      };
      const isHeavy = Number(getComputedStyle(node).fontWeight) >= 600;
      return { isHeavy, isRinged: isOutlined(node), isInBand: isOutlined(node.closest("td") ?? node) };
    });
  expect(await lookOf("2026-12-01")).toEqual({ isHeavy: true, isRinged: false, isInBand: false });
  expect(await lookOf("2026-12-10")).toEqual({ isHeavy: false, isRinged: false, isInBand: true });
  expect(await lookOf("2026-12-14")).toEqual({ isHeavy: false, isRinged: true, isInBand: true });
  // Its own ring stands inside its tile, or it would be one more box of the band.
  const { offset, width } = await panel.locator('[data-day="2026-12-14"]').evaluate((node) => {
    const { outlineOffset, outlineWidth } = getComputedStyle(node);
    return { offset: parseFloat(outlineOffset), width: parseFloat(outlineWidth) };
  });
  expect(offset + width).toBeLessThanOrEqual(-2);
  expect(await lookOf("2027-01-05")).toEqual({ isHeavy: false, isRinged: false, isInBand: false });
});
