// The console's day boxes and the calendar each opens, at every width and text size (../calendars.ts): one for each way a
// box stands. What is typed is the widest a box says, a Wednesday in May of another year.

import type { Locator, Page } from "@playwright/test";
import { noShows } from "../../apps/ops/src/content.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { currentPatch } from "../../apps/ops/src/content/current-patch.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { technicians } from "../../apps/ops/src/content/technicians.ts";
import { dayBoxHolds, WINDOWS } from "../calendars.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_RECORD } from "./clients-fixtures.ts";
import { CLIENT, json, SERVICES, TASKS_READ_ON } from "./fixtures.ts";
import { NEW_RECORD } from "./fixtures/clients.ts";
import { open as openCharges } from "./no-shows-fixtures.ts";
import { open as openSettings } from "./settings-fixtures.ts";
import { open as openTechnicians, pageOf } from "./technicians-fixtures.ts";

const { addOns } = settings.services;

/** Dye with its price and length, and a first fit's own, which is a row to change where it reads. */
function dyeOfItsOwn() {
  const [dye] = SERVICES.add_ons;
  if (dye === undefined) throw new Error("the fixture has no add-on");
  const price = (item: string) => ({
    ...{ item, tier: "standard", amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 },
    ...{ valid_from: "2026-01-01", in_force: true },
  });
  const visit = { kind: "first_fit" as const, tier: "standard", minutes: 45, prices: [price("add_on:dye:first_fit")] };
  return { ...SERVICES, add_ons: [{ ...dye, minutes: 30, prices: [price("add_on:dye")], visits: [visit] }] };
}

interface Place {
  readonly label: string;
  /** What is typed in it; none for a pill, which has a day of its own. */
  readonly day?: string;
  /** Opens the screen it is on, as a desk draws it. */
  readonly open: (page: Page) => Promise<Locator>;
}

const PLACES: Readonly<Record<string, Place>> = {
  "in a drawer's form": {
    label: settings.discountCodes.expires,
    day: "2028-05-24",
    open: async (page) => {
      await page.clock.setFixedTime(TASKS_READ_ON);
      await openSettings(page, "/settings/discount-codes");
      await page.getByRole("button", { name: settings.discountCodes.make }).click();
      return page.getByRole("dialog").getByRole("combobox", { name: settings.discountCodes.expires });
    },
  },
  "in a row changed where it reads": {
    label: packagesCopy.price.from,
    day: "2028-05-24",
    open: async (page) => {
      await page.clock.setFixedTime(TASKS_READ_ON);
      await openSettings(page, "/settings/services", { "GET /api/services": json(dyeOfItsOwn()) });
      const row = `${EDITING.change} ${addOns.visitName(addOns.kinds.first_fit, "First fit")}`;
      await page.getByRole("region", { name: "Dye", exact: true }).getByRole("button", { name: row }).click();
      return page.getByRole("combobox", { name: packagesCopy.price.from });
    },
  },
  "among a drawer's other boxes": {
    label: technicians.leave.day,
    day: "2028-05-24",
    open: async (page) => {
      await openTechnicians(page);
      const main = await pageOf(page, "Imran Qureshi", "Leave");
      await main.getByRole("button", { name: "Record leave for Imran Qureshi" }).click();
      await page.getByRole("dialog").getByRole("radio", { name: technicians.leave.partDay }).check();
      return page.getByRole("dialog").getByRole("combobox", { name: technicians.leave.day, exact: true });
    },
  },
  "as a pill": {
    label: noShows.money.pick,
    open: async (page) => {
      await openCharges(page);
      return page.getByRole("button", { name: new RegExp(`^${noShows.money.pick}: `) });
    },
  },
  "for a month": {
    label: currentPatch.fitted,
    day: "2026-05",
    open: async (page) => {
      await page.clock.setFixedTime(TASKS_READ_ON);
      await openClient(page, `/clients/${CLIENT.id}/visits`, { [READ_RECORD]: json(NEW_RECORD) });
      await page.getByRole("button", { name: currentPatch.mark, exact: true }).click();
      await page.getByRole("dialog").getByLabel(currentPatch.kind).selectOption("silk");
      return page.getByRole("dialog").getByRole("combobox", { name: currentPatch.fitted });
    },
  },
};

for (const [sized, windows] of Object.entries(WINDOWS))
  for (const [where, { label, day, open }] of Object.entries(PLACES))
    test(`a day's box and its calendar hold ${where}, ${sized}`, async ({ page }) => {
      await dayBoxHolds(page, windows, label, await open(page), day);
    });

test("a day chosen before, which may be chosen no more, is still told from the rest", async ({ page }) => {
  await page.clock.setFixedTime(TASKS_READ_ON);
  await openSettings(page, "/settings/discount-codes");
  const { discountCodes: codes } = settings;
  await page.getByRole("radiogroup", { name: codes.views.label }).getByText(codes.views.all).click();
  await page.getByRole("button", { name: codes.open("TYPO10"), exact: true }).click();
  const record = page.getByRole("dialog", { name: "TYPO10" });
  await record.getByRole("button", { name: codes.change, exact: true }).click();
  await record.getByRole("combobox", { name: codes.expires }).click();
  const days = page.getByRole("dialog", { name: codes.expires, exact: true });
  const groundOf = (date: string) =>
    days.locator(`[data-day="${date}"]`).evaluate((day) => getComputedStyle(day).backgroundColor);
  await expect(days.locator('[data-day="2027-09-01"]')).toBeDisabled();
  expect(await groundOf("2027-09-01")).not.toBe(await groundOf("2027-09-02"));
});
