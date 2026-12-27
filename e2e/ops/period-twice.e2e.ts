// A period's calendar pressed as fast as a hand goes (packages/ui/DateRangePanel.tsx): what closes it, pressed twice, does
// nothing to what it uncovers, nor does a month to the day beneath it; and quick work on what stays counts every press
// (docs/decisions/0469-a-second-tap-is-the-first-ones.md).

import type { Locator, Page } from "@playwright/test";
import { listFilters } from "../../apps/ops/src/content/client-city.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { expect, test } from "../support.ts";
import { answer, json, signedInLocally } from "./fixtures.ts";
import { LEADS_READ_AT, leadsFound, OPEN_LEADS } from "./fixtures/leads.ts";
import { daysButton } from "./period.ts";

const CHOSEN = { joined_from: "2026-12-08", joined_to: "2026-12-14" };
const BENEATH = "Beneath";
/** How long after the first press the second comes, clear of the half second on a busy computer too. */
const SECOND_TAPS = [60, 150, 300];

const day = (panel: Locator, date: string) => panel.locator(`[data-day="${date}"]`);
const act = (name: string) => (panel: Locator) => panel.getByRole("button", { name, exact: true });

/** What closes the calendar as it is pressed, and the days the list then has. */
const CLOSES = {
  Done: [act(DATES.done), CHOSEN],
  Clear: [act(DATES.clear), {}],
  "a quick pick": [act(DATES.presets.today), { joined_from: "2026-12-14", joined_to: "2026-12-14" }],
  "the second day": [
    (panel) => day(panel, "2026-12-12"),
    { joined_from: "2026-12-10", joined_to: "2026-12-12" },
    "2026-12-10",
  ],
} satisfies Record<string, readonly [(panel: Locator) => Locator, Partial<typeof CHOSEN>, string?]>;

/** The leads narrowed to a week, their calendar open: beside its button, or in a sheet over a phone's filters. */
async function openDays(page: Page, width: number): Promise<Locator> {
  await page.setViewportSize({ width, height: 844 });
  await page.clock.setFixedTime(LEADS_READ_AT);
  await answer(page, {
    "GET /api/whoami": signedInLocally(["Gurgaon", "Delhi"]),
    "POST /api/leads/find": json(leadsFound(OPEN_LEADS)),
  });
  await page.goto(`/leads?${new URLSearchParams(CHOSEN).toString()}`);
  const filters = page.getByRole("button", { name: new RegExp(`^${listFilters.open}`) });
  if (width < 600) await filters.click();
  await daysButton(page.locator("body"), listFilters.joined).click();
  const panel = page.getByRole("dialog", { name: listFilters.joined, exact: true });
  // Once it takes a press: nothing in a sheet does in its first half second.
  await act(DATES.done)(panel).click({ trial: true });
  return panel;
}

const middle = async (target: Locator): Promise<readonly [number, number]> => {
  const box = await target.boundingBox();
  if (box === null) throw new Error("nothing to press");
  return [box.x + box.width / 2, box.y + box.height / 2];
};
const press = async (page: Page, target: Locator) => {
  await page.mouse.click(...(await middle(target)));
};

/** Lays one button over the page, or over the drawer the calendar's sheet stands in, that counts its presses in its words. */
const layBeneath = (page: Page) =>
  page.evaluate((name) => {
    const button = document.createElement("button");
    let pressed = 0;
    button.ariaLabel = name;
    button.style.cssText = "position: fixed; inset: 0; z-index: 99";
    button.addEventListener("click", () => {
      pressed += 1;
      button.textContent = String(pressed);
    });
    button.textContent = "0";
    const over = document.querySelector("dialog[open]:has(dialog[open])");
    (over ?? document.body).append(button);
  }, BENEATH);

for (const width of [1440, 390])
  for (const [name, [closes, days, first]] of Object.entries(CLOSES) as [
    string,
    readonly [(panel: Locator) => Locator, Partial<typeof CHOSEN>, string?],
  ][])
    test(`presses nothing beneath the calendar by ${name} pressed twice, at ${String(width)} px`, async ({ page }) => {
      const beneath = page.getByRole("button", { name: BENEATH });
      for (const after of SECOND_TAPS) {
        const panel = await openDays(page, width);
        if (first !== undefined) await day(panel, first).click();
        await layBeneath(page);
        const spot = await middle(closes(panel));
        await page.mouse.click(...spot);
        await page.waitForTimeout(after);
        await page.mouse.click(...spot);
        await expect(panel).toHaveCount(0);
        await expect
          .poll(() => Object.fromEntries(new URL(page.url()).searchParams), { message: String(after) })
          .toEqual(days);
        await expect(beneath, String(after)).toHaveText("0");
      }
      // Pressed on its own it does count.
      await beneath.click();
      await expect(beneath).toHaveText("1");
    });

for (const width of [1440, 390])
  test(`counts each press on the calendar's arrows, and one on a month, at ${String(width)} px`, async ({ page }) => {
    const panel = await openDays(page, width);
    const grids = panel.getByRole("grid");
    const month = panel.locator("[data-names]").first();
    await expect(month).toHaveText(/^December\s2026$/);

    const next = await middle(panel.getByRole("button", { name: DATES.nextMonth }));
    for (let turned = 0; turned < 5; turned += 1) await page.mouse.click(...next);
    await expect(month).toHaveText(/^May\s2027$/);

    await month.click();
    const later = await middle(panel.getByRole("button", { name: "2028", exact: true }));
    for (let turned = 0; turned < 3; turned += 1) await page.mouse.click(...later);
    await expect(panel.getByRole("grid", { name: "2030", exact: true })).toBeVisible();

    // The day beneath a month is not chosen with it, so none waits for its second and the days stay as they were.
    const june = await middle(panel.getByRole("button", { name: /^June\s2030$/ }));
    await page.mouse.click(...june);
    await page.mouse.click(...june);
    await expect(month).toHaveText(/^June\s2030$/);
    await expect(grids.locator('[aria-selected="true"]')).toHaveCount(0);
    await press(page, act(DATES.done)(panel));
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual(CHOSEN);
  });

for (const width of [1440, 390])
  test(`takes a period over the year's end, however fast, at ${String(width)} px`, async ({ page }) => {
    const panel = await openDays(page, width);
    await press(page, day(panel, "2026-12-28"));
    await press(page, panel.getByRole("button", { name: DATES.nextMonth }));
    await press(page, day(panel, "2027-01-03"));
    await expect
      .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
      .toEqual({ joined_from: "2026-12-28", joined_to: "2027-01-03" });
  });
