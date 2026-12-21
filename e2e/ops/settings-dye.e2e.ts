// Settings · Services and fees: dye's price and length, and the visits where they differ (docs/decisions/0428-dye.md).
// Its prices go to the price book as every price does; its minutes to their own routes (src/routes/ops/services.dye.ts). Until
// it has both, no visit can differ from it.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, fails, json, PRICE_ROWS, SERVICES } from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";

const copy = settingsCopy.services.dye;

const change = (scope: Locator, label: string) =>
  scope.getByRole("button", { name: `${EDITING.change} ${label}`, exact: true });
const shown = (scope: Locator, label: string) => change(scope, label).locator("..");
const dialogBox = (page: Page, label: string) => page.getByRole("dialog").getByLabel(label, { exact: true });
const dyePanel = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });

const dyePrice = (item: "dye" | "dye_first_fit", amount: number, validFrom = "2027-01-01") => ({
  item,
  tier: "standard",
  amount,
  amount_ex_gst: Math.round((amount * 100) / 105),
  gst_percent: 5,
  valid_from: validFrom,
  in_force: true,
});

/** Dye priced at Rs. 800 for 30 min, and a first fit's own at Rs. 1,200 for 45 min. */
const SET = {
  ...SERVICES,
  dye: { ...SERVICES.dye, minutes: 30, prices: [dyePrice("dye", 80_000)] },
  services: SERVICES.services.map((each) =>
    each.kind === "first_fit" && each.tier === "standard"
      ? { ...each, dye: { minutes: 45, prices: [dyePrice("dye_first_fit", 120_000)] } }
      : each,
  ),
};

const FIRST_FIT = copy.visitName(copy.kinds.first_fit, "First fit");

test.describe("dye in Settings", () => {
  test("reads not priced and not set, and offers no visit to differ until both are", async ({ page }) => {
    await open(page, "/settings/services");
    const panel = dyePanel(page);
    await expect(shown(panel, settingsCopy.services.rows.price)).toContainText(settingsCopy.services.unpriced);
    await expect(shown(panel, settingsCopy.services.rows.length)).toContainText(copy.notSet);
    await expect(panel).not.toContainText(copy.differentFor);
    await expect(panel.getByRole("button", { name: copy.add })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("lists only the visits that differ, each with its price and length on one row", async ({ page }) => {
    await open(page, "/settings/services", { "GET /api/services": json(SET) });
    const panel = dyePanel(page);
    await expect(shown(panel, settingsCopy.services.rows.price)).toContainText("Rs. 800");
    await expect(shown(panel, settingsCopy.services.rows.length)).toContainText("30 min");
    await expect(panel.getByRole("heading", { name: copy.differentFor })).toBeVisible();
    await expect(shown(panel, FIRST_FIT)).toContainText("Rs. 1,200");
    await expect(shown(panel, FIRST_FIT)).toContainText("45 min");
    await expect(change(panel, copy.visitName(copy.kinds.replacement, "Replacement"))).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("sets the usual length, and says why one is refused", async ({ page }) => {
    const setting = changedBy(SET, { ...SET, dye: { ...SET.dye, minutes: 40 } });
    await open(page, "/settings/services", {
      "GET /api/services": setting.read,
      "POST /api/dye/minutes": setting.write,
    });
    const panel = dyePanel(page);
    await change(panel, settingsCopy.services.rows.length).click();
    await expect(dialogBox(page, settingsCopy.services.rows.length)).toHaveValue("30");
    await dialogBox(page, settingsCopy.services.rows.length).fill("40");
    const request = posted(page, "/api/dye/minutes");
    await dialogBox(page, settingsCopy.services.rows.length).press("Enter");
    expect((await request).postDataJSON()).toEqual({ minutes: 40 });
    await expect(shown(panel, settingsCopy.services.rows.length)).toContainText("40 min");
  });

  test("keeps the box open with the bounds when the length is refused", async ({ page }) => {
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "POST /api/dye/minutes": fails(400, "invalid_request", ["minutes"]),
    });
    const panel = dyePanel(page);
    await change(panel, settingsCopy.services.rows.length).click();
    await dialogBox(page, settingsCopy.services.rows.length).fill("300");
    await dialogBox(page, settingsCopy.services.rows.length).press("Enter");
    await expect(page.getByRole("dialog")).toContainText(copy.errors.minutes);
  });

  test("changes a visit's own price from tomorrow and its length, each sent only as changed", async ({ page }) => {
    const sent: string[] = [];
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "POST /api/services/first_fit/standard/dye-minutes": (route) => {
        sent.push("minutes");
        return json(SET)(route);
      },
      "POST /api/prices": (route) => {
        sent.push("price");
        return json({ prices: PRICE_ROWS })(route);
      },
    });
    const panel = dyePanel(page);
    await change(panel, FIRST_FIT).click();
    await expect(dialogBox(page, packagesCopy.price.amount)).toHaveValue("1200");
    await expect(dialogBox(page, packagesCopy.price.gst)).toHaveValue("5");
    await expect(dialogBox(page, packagesCopy.price.from)).toHaveValue("2027-09-22");
    await expect(dialogBox(page, copy.minutes)).toHaveValue("45");
    await dialogBox(page, copy.minutes).fill("50");
    const minutes = posted(page, "/api/services/first_fit/standard/dye-minutes");
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await minutes).postDataJSON()).toEqual({ minutes: 50 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(sent).toEqual(["minutes"]);

    await change(panel, FIRST_FIT).click();
    await dialogBox(page, packagesCopy.price.amount).fill("1300");
    const price = posted(page, "/api/prices");
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await price).postDataJSON()).toEqual({
      item: "dye_first_fit",
      tier: "standard",
      amount: 130_000,
      gst_percent: 5,
      valid_from: "2027-09-22",
    });
  });

  test("adds a visit with its price from today and its length, and asks which visit first", async ({ page }) => {
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "POST /api/services/replacement/standard/dye-minutes": json(SET),
      "POST /api/prices": json({ prices: PRICE_ROWS }),
    });
    const panel = dyePanel(page);
    await panel.getByRole("button", { name: copy.add }).click();
    const visit = panel.getByLabel(copy.visit, { exact: true });
    // The offered visits with none of their own, in the console's order: a retired one is not offered.
    await expect(visit.locator("option")).toHaveText([
      copy.choose,
      copy.visitName(copy.kinds.first_fit, "Premium"),
      copy.visitName(copy.kinds.service, "Service visit"),
      copy.visitName(copy.kinds.replacement, "Replacement"),
    ]);
    await panel.getByRole("button", { name: copy.add }).click();
    await expect(panel).toContainText(copy.errors.visit);

    await visit.selectOption({ label: copy.visitName(copy.kinds.replacement, "Replacement") });
    await expect(panel.getByLabel(copy.amount, { exact: true })).toHaveValue("800");
    await panel.getByLabel(copy.amount, { exact: true }).fill("900");
    await panel.getByLabel(copy.minutes, { exact: true }).fill("40");
    const minutes = posted(page, "/api/services/replacement/standard/dye-minutes");
    const price = posted(page, "/api/prices");
    await panel.getByRole("button", { name: copy.add }).click();
    expect((await minutes).postDataJSON()).toEqual({ minutes: 40 });
    expect((await price).postDataJSON()).toEqual({
      item: "dye_replacement",
      tier: "standard",
      amount: 90_000,
      gst_percent: 5,
      valid_from: "2027-09-21",
    });
  });
});
