// Settings' Closed days: the days no visit is offered, which the runbook's SQL set before
// (docs/decisions/0088-every-policy-in-the-console.md). Each shows what is still booked on a day before it is closed.

import type { Page } from "@playwright/test";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { WAITING_FOR } from "../../apps/ops/src/content/common.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { expect, test } from "../support.ts";
import { BLACKOUTS, changedBy, fails, json } from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import { chooseDays, daysButton } from "./period.ts";

test.describe("the blackout days", () => {
  // In 2026, so the closed days of 2027 and 2028 carry their year, as a day of another year is written.
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-10-04T06:00:00.000Z"));
  });

  /** The form that closes days, opened from the page's head. */
  async function closeDays(page: Page) {
    await page.getByRole("button", { name: settingsCopy.blackouts.formTitle }).click();
    return page.getByRole("dialog", { name: settingsCopy.blackouts.formTitle });
  }

  test("lists the days run together, why, who added them, and what is still booked on them", async ({ page }) => {
    await open(page, "/settings/closed-days");
    const diwali = page.getByRole("listitem").filter({ hasText: "29 to 30 Oct 2027 · Every city · Diwali" });
    await expect(diwali).toContainText("Closed by ops@maneman.in on 20 Sep 2027");
    await expect(diwali).toContainText("3 visits are still booked. Move them on the dispatch board.");
    // The way to those visits opens the board on the run's first day.
    await expect(diwali.getByRole("link", { name: "See 29 to 30 Oct 2027 on the board" })).toHaveAttribute(
      "href",
      "/dispatch?from=2027-10-29",
    );
    const training = page.getByRole("listitem").filter({ hasText: "Mon 15 Nov 2027 · Every city · Staff training" });
    await expect(training).toContainText(settingsCopy.blackouts.unrecorded);
    await expect(training).not.toContainText("still booked");
    await expect(training.getByRole("link", { name: /on the board/ })).toHaveCount(0);
  });

  test("blacks out the days from the first to the last, with the reason, and shows the list the API answers", async ({
    page,
  }) => {
    const christmas = {
      date: "2027-12-24",
      city: null,
      reason: "Christmas",
      set_by: "ops@maneman.in",
      set_at: "2027-09-21T06:00:00.000Z",
      booked: 0,
    };
    const added = { ...BLACKOUTS, blackouts: [...BLACKOUTS.blackouts, christmas] };
    const days = changedBy(BLACKOUTS, added);
    await open(page, "/settings/closed-days", { "GET /api/blackouts": days.read, "POST /api/blackouts": days.write });
    const form = await closeDays(page);
    await chooseDays(form, { from: "2027-12-24", to: "2027-12-24" });
    await form.getByLabel(settingsCopy.blackouts.reason).fill("  Christmas ");
    const request = posted(page, "/api/blackouts");
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({ from: "2027-12-24", to: "2027-12-24", reason: "Christmas" });
    await expect(form).toHaveCount(0);
    await expect(
      page.getByRole("listitem").filter({ hasText: "Fri 24 Dec 2027 · Every city · Christmas" }),
    ).toBeVisible();
  });

  test("asks for the days beneath their box when sent without them, and sends nothing until they are chosen", async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") asked.push(request.url());
    });
    await open(page, "/settings/closed-days");
    const form = await closeDays(page);
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    await expect(daysButton(form)).toHaveAccessibleDescription(WAITING_FOR.days);
    await expect(daysButton(form)).toHaveAttribute("aria-invalid", "true");
    expect(asked).toEqual([]);
    await chooseDays(form, { from: "2027-12-24", to: "2027-12-25" });
    await expect(daysButton(form)).not.toHaveAttribute("aria-invalid");
    await expect(form.getByText(WAITING_FOR.days)).toHaveCount(0);
  });

  test("gives the calendar its Escape, and the drawer it stands over the next", async ({ page }) => {
    await open(page, "/settings/closed-days");
    const form = await closeDays(page);
    const closed = await daysButton(form).boundingBox();
    await daysButton(form).click();
    const calendar = page.getByRole("group", { name: DATES.dates, exact: true });
    await expect(calendar).toBeVisible();
    // The form beneath stands as it did: the calendar's own boxes are no part of it.
    expect(await daysButton(form).boundingBox()).toEqual(closed);
    await page.keyboard.press("Escape");
    await expect(calendar).toHaveCount(0);
    await expect(form).toBeVisible();
    await expect(daysButton(form)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
  });

  test("takes a day clicked straight after one typed, and waits on Done for a day it cannot take", async ({ page }) => {
    await open(page, "/settings/closed-days");
    const form = await closeDays(page);
    await daysButton(form).click();
    const calendar = page.getByRole("group", { name: DATES.dates, exact: true });
    // Done is the console's square action, whatever height stands beside it.
    const done = await calendar.getByRole("button", { name: DATES.done }).boundingBox();
    expect(done?.height).toBe(done?.width);
    const to = calendar.getByLabel(DATES.to, { exact: true });
    await to.fill("31 Feb");
    await calendar.getByRole("button", { name: DATES.done }).click();
    await expect(to).toHaveAccessibleDescription(DATES.unread);
    await expect(to).toBeFocused();
    // Nothing of the words refused is left once a day is chosen over them.
    await to.fill("");
    await calendar.getByLabel(DATES.from, { exact: true }).fill("24 Dec 2027");
    await calendar.locator('[data-day="2027-12-27"]').click();
    await expect(calendar).toHaveCount(0);
    await expect(daysButton(form)).toHaveAccessibleName(
      `${DATES.dates}: 24 ${DATES.until} 27 Dec 2027, ${DATES.days(4)}`,
    );
    // Words still in a box as Clear is pressed go with the rest.
    await daysButton(form).click();
    await to.fill("30 Dec 2027");
    await calendar.getByRole("button", { name: DATES.clear }).click();
    await expect(daysButton(form)).toHaveAccessibleName(`${DATES.dates}: ${DATES.choose}`);
  });

  test("keeps the days whole where their box is narrow: the count gives way first, then the mark", async ({ page }) => {
    await open(page, "/settings/closed-days");
    const form = await closeDays(page);
    await chooseDays(form, { from: "28 Dec 2027", to: "13 Jan 2028" });
    const box = daysButton(form);
    /** Which of the days, the count and the mark show whole within the box at a width. */
    const seen = (width: string) =>
      box.evaluate((button, wide) => {
        button.style.width = wide;
        const edge = button.getBoundingClientRect();
        return [...button.querySelectorAll("span > span, svg")].map((part) => {
          const { right, bottom, top } = part.getBoundingClientRect();
          return right <= edge.right && top >= edge.top && bottom <= edge.bottom;
        });
      }, width);
    expect(await seen("100%")).toEqual([true, true, true]);
    expect(await seen("250px")).toEqual([true, false, true]);
    expect(await seen("212px")).toEqual([true, false, false]);
  });

  test("closes the days in one city alone, and names it", async ({ page }) => {
    const holi = {
      date: "2028-03-10",
      city: "Gurgaon",
      reason: "Holi",
      set_by: "ops@maneman.in",
      set_at: "2027-09-21T06:00:00.000Z",
      booked: 0,
    };
    const days = changedBy(BLACKOUTS, { ...BLACKOUTS, blackouts: [...BLACKOUTS.blackouts, holi] });
    await open(page, "/settings/closed-days", { "GET /api/blackouts": days.read, "POST /api/blackouts": days.write });
    const form = await closeDays(page);
    await chooseDays(form, { from: "2028-03-10", to: "2028-03-10" });
    await form.getByLabel(opsCopy.areas.add.city).selectOption("Gurgaon");
    await form.getByLabel(settingsCopy.blackouts.reason).fill("Holi");
    const request = posted(page, "/api/blackouts");
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({
      from: "2028-03-10",
      to: "2028-03-10",
      city: "Gurgaon",
      reason: "Holi",
    });
    await expect(page.getByRole("listitem").filter({ hasText: "Fri 10 Mar 2028 · Gurgaon · Holi" })).toBeVisible();
  });

  test("counts the visits the days would strand beneath the boxes, before they are closed", async ({ page }) => {
    await open(page, "/settings/closed-days", { "GET /api/blackouts/booked": json({ booked: 2 }) });
    const form = await closeDays(page);
    await chooseDays(form, { from: "2027-10-29" });
    await expect(form.getByText(settingsCopy.blackouts.stranded(2))).toHaveCount(0);
    await chooseDays(form, { to: "2027-10-30" });
    await expect(form.getByText(settingsCopy.blackouts.stranded(2))).toBeVisible();
  });

  test("says why the API refused the days, of the box it refused", async ({ page }) => {
    await open(page, "/settings/closed-days", { "POST /api/blackouts": fails(400, "invalid_request", ["to"]) });
    const form = await closeDays(page);
    await chooseDays(form, { from: "2027-10-01", to: "2027-12-01" });
    await form.getByLabel(settingsCopy.blackouts.reason).fill("Too long");
    await form.getByRole("button", { name: settingsCopy.blackouts.add, exact: true }).click();
    await expect(form.getByRole("alert")).toHaveText(settingsCopy.blackouts.errors.to);
  });

  // Review of #145, item 7: a run named only its first day's setter.
  test("names who added each run, keeping apart days added by someone else", async ({ page }) => {
    const later = {
      date: "2027-10-31",
      city: null,
      reason: "Diwali",
      set_by: "owner@maneman.in",
      set_at: "2027-09-21T06:00:00.000Z",
      booked: 0,
    };
    const split = {
      ...BLACKOUTS,
      blackouts: [...BLACKOUTS.blackouts.slice(0, 2), later, ...BLACKOUTS.blackouts.slice(2)],
    };
    await open(page, "/settings/closed-days", { "GET /api/blackouts": json(split) });
    await expect(
      page.getByRole("listitem").filter({ hasText: "29 to 30 Oct 2027 · Every city · Diwali" }),
    ).toContainText("Closed by ops@maneman.in on 20 Sep 2027");
    await expect(page.getByRole("listitem").filter({ hasText: "Sun 31 Oct 2027 · Every city · Diwali" })).toContainText(
      "Closed by owner@maneman.in on 21 Sep 2027",
    );
  });

  test("offers a run of days again, the whole run once asked", async ({ page }) => {
    const left = { ...BLACKOUTS, blackouts: BLACKOUTS.blackouts.slice(2) };
    const days = changedBy(BLACKOUTS, left);
    await open(page, "/settings/closed-days", {
      "GET /api/blackouts": days.read,
      "POST /api/blackouts/remove": days.write,
    });
    const request = posted(page, "/api/blackouts/remove");
    await page.getByRole("button", { name: "Reopen 29 to 30 Oct 2027" }).click();
    await expect(page.getByText("Reopen 29 to 30 Oct 2027?")).toBeVisible();
    await page.getByRole("button", { name: settingsCopy.blackouts.reopening.confirm, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({ from: "2027-10-29", to: "2027-10-30" });
    await expect(page.getByRole("listitem").filter({ hasText: "Diwali" })).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: "Staff training" })).toBeVisible();
  });
});
