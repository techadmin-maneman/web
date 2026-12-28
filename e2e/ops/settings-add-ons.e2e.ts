// Settings · Services and fees: each add-on's panel, a new one added from the page's head, and the visits where its price
// or length differ (docs/decisions/0431-add-ons.md). Its prices go to the price book as every price does; the rest to its
// own routes (src/routes/ops/services.add-ons.ts). Until it has a price and a length, no visit can differ from it.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, fails, json, PRICE_ROWS, SERVICES } from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";

const copy = settingsCopy.services.addOns;
const rows = settingsCopy.services.rows;

const change = (scope: Locator, label: string) =>
  scope.getByRole("button", { name: `${EDITING.change} ${label}`, exact: true });
const shown = (scope: Locator, label: string) => change(scope, label).locator("xpath=ancestor::*[@data-roomed][1]");
const dialog = (page: Page) => page.getByRole("dialog");
const dialogBox = (page: Page, label: string) => dialog(page).getByLabel(label, { exact: true });
const panelOf = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const patched = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "PATCH");

const price = (item: string, amount: number, gst = 5, validFrom = "2027-01-01") => ({
  item,
  tier: "standard",
  amount,
  amount_ex_gst: Math.round((amount * 100) / (100 + gst)),
  gst_percent: gst,
  valid_from: validFrom,
  in_force: true,
});

const [UNSET] = SERVICES.add_ons;
if (UNSET === undefined) throw new Error("The fixture seeds dye.");

/** Dye priced at Rs. 800 for 30 min, using the kit's hair dye, and a first fit's own at Rs. 1,200 for 45 min. */
const DYE = {
  ...UNSET,
  minutes: 30,
  consumable: { code: "hair_dye", name: "Hair dye" },
  prices: [price("add_on:dye", 80_000)],
  visits: [
    { kind: "first_fit" as const, tier: "standard", minutes: 45, prices: [price("add_on:dye:first_fit", 120_000)] },
  ],
};
const SET = { ...SERVICES, add_ons: [DYE] };

const MASSAGE = {
  code: "head_massage",
  name: "Head massage",
  minutes: 15,
  goes_with: ["service" as const, "replacement" as const],
  consumable: null,
  offered: true,
  prices: [price("add_on:head_massage", 30_000, 18, "2027-09-21")],
  visits: [],
};

const FIRST_FIT = copy.visitName(copy.kinds.first_fit, "First fit");

test.describe("add-ons in Settings", () => {
  test("reads not priced and not set, not offered till both are, and offers no visit to differ", async ({ page }) => {
    await open(page, "/settings/services");
    const panel = panelOf(page, "Dye");
    await expect(shown(panel, rows.price)).toContainText(settingsCopy.services.unpriced);
    await expect(shown(panel, rows.length)).toContainText(copy.notSet);
    await expect(shown(panel, copy.rows.goesWith)).toContainText("First fits, service visits, replacements");
    await expect(shown(panel, copy.rows.kit)).toContainText(copy.nothing);
    await expect(shown(panel, copy.rows.offered)).toContainText(copy.waiting);
    await expect(panel).not.toContainText(copy.differentFor);
    await expect(panel.getByRole("button", { name: copy.addVisit })).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("lists only the visits that differ, each with its price and length on one row", async ({ page }) => {
    await open(page, "/settings/services", { "GET /api/services": json(SET) });
    const panel = panelOf(page, "Dye");
    await expect(shown(panel, rows.price)).toContainText("Rs. 800");
    await expect(shown(panel, rows.length)).toContainText("30 min");
    await expect(shown(panel, copy.rows.kit)).toContainText("Hair dye");
    await expect(shown(panel, copy.rows.offered)).toContainText(copy.on);
    await expect(panel.getByRole("heading", { name: copy.differentFor })).toBeVisible();
    await expect(shown(panel, FIRST_FIT)).toContainText("Rs. 1,200");
    await expect(shown(panel, FIRST_FIT)).toContainText("45 min");
    await expect(change(panel, copy.visitName(copy.kinds.replacement, "Replacement"))).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test("adds an add-on from the page's head, offered at once", async ({ page }) => {
    const adding = changedBy(SET, { ...SET, add_ons: [DYE, MASSAGE] });
    await open(page, "/settings/services", { "GET /api/services": adding.read, "POST /api/add-ons": adding.write });
    await page.getByRole("button", { name: copy.add, exact: true }).click();
    await expect(dialog(page)).toHaveAccessibleName(copy.add);
    await dialogBox(page, copy.name).fill("Head massage");
    await dialogBox(page, packagesCopy.price.amount).fill("300");
    await dialogBox(page, packagesCopy.price.gst).fill("18");
    await dialogBox(page, copy.minutes).fill("15");
    await dialog(page).getByLabel(copy.kindsOf.service).check();
    await dialog(page).getByLabel(copy.kindsOf.replacement).check();
    await expect(dialogBox(page, copy.rows.kit).locator("option")).toHaveText([
      copy.nothing,
      "Hair dye",
      "Tape, 1 roll",
    ]);
    expect(await axeViolations(page)).toEqual([]);
    const request = posted(page, "/api/add-ons");
    await dialog(page).getByRole("button", { name: copy.create, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({
      name: "Head massage",
      amount: 30_000,
      gst_percent: 18,
      minutes: 15,
      goes_with: ["service", "replacement"],
      consumable: null,
    });
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: copy.added })).toBeVisible();
    await expect(shown(panelOf(page, "Head massage"), copy.rows.goesWith)).toContainText(
      "Service visits, replacements",
    );
  });

  test("says what a new add-on still needs before sending, and why the API refused it", async ({ page }) => {
    const sent: string[] = [];
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "POST /api/add-ons": (route) => {
        sent.push("add");
        return fails(400, "invalid_request", ["name"])(route);
      },
    });
    await page.getByRole("button", { name: copy.add, exact: true }).click();
    await dialog(page).getByRole("button", { name: copy.create, exact: true }).click();
    await expect(dialog(page)).toContainText(copy.errors.name);
    await expect(dialog(page)).toContainText(copy.errors.minutes);
    await expect(dialog(page)).toContainText(copy.errors.goes_with);
    expect(sent).toEqual([]);

    await dialogBox(page, copy.name).fill("Dye");
    await dialogBox(page, packagesCopy.price.amount).fill("800");
    await dialogBox(page, copy.minutes).fill("30");
    await dialog(page).getByLabel(copy.kindsOf.service).check();
    await dialog(page).getByRole("button", { name: copy.create, exact: true }).click();
    await expect(dialog(page)).toContainText(copy.errors.name);
    expect(sent).toEqual(["add"]);
  });

  test("sets its length, the visits it goes with, what it uses and whether it's offered", async ({ page }) => {
    const after = { ...SET, add_ons: [{ ...DYE, minutes: 40, goes_with: ["service" as const], offered: false }] };
    const setting = changedBy(SET, after);
    await open(page, "/settings/services", {
      "GET /api/services": setting.read,
      "PATCH /api/add-ons/dye": setting.write,
    });
    const panel = panelOf(page, "Dye");
    await change(panel, rows.length).click();
    await expect(dialogBox(page, rows.length)).toHaveValue("30");
    await dialogBox(page, rows.length).fill("40");
    let request = patched(page, "/api/add-ons/dye");
    await dialogBox(page, rows.length).press("Enter");
    expect((await request).postDataJSON()).toEqual({ minutes: 40 });
    await expect(shown(panel, rows.length)).toContainText("40 min");

    await change(panel, copy.rows.goesWith).click();
    await panel.getByLabel(copy.kindsOf.first_fit).uncheck();
    await panel.getByLabel(copy.kindsOf.replacement).uncheck();
    request = patched(page, "/api/add-ons/dye");
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await request).postDataJSON()).toEqual({ goes_with: ["service"] });

    await change(panel, copy.rows.kit).click();
    await dialog(page).getByRole("combobox").selectOption({ label: copy.nothing });
    request = patched(page, "/api/add-ons/dye");
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await request).postDataJSON()).toEqual({ consumable: null });

    await change(panel, copy.rows.offered).click();
    await dialog(page).getByRole("combobox").selectOption({ label: copy.off });
    request = patched(page, "/api/add-ons/dye");
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await request).postDataJSON()).toEqual({ offered: false });
    await expect(shown(panel, copy.rows.offered)).toContainText(copy.off);
  });

  test("keeps the box open with the bounds when the length is refused", async ({ page }) => {
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "PATCH /api/add-ons/dye": fails(400, "invalid_request", ["minutes"]),
    });
    const panel = panelOf(page, "Dye");
    await change(panel, rows.length).click();
    await dialogBox(page, rows.length).fill("300");
    await dialogBox(page, rows.length).press("Enter");
    await expect(dialog(page)).toContainText(copy.errors.minutes);
  });

  test("changes a visit's own price from tomorrow and its length, each sent only as changed", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-09-21T06:00:00.000Z"));
    const sent: string[] = [];
    const minutesPath = "/api/add-ons/dye/services/first_fit/standard/minutes";
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      [`POST ${minutesPath}`]: (route) => {
        sent.push("minutes");
        return json(SET)(route);
      },
      "POST /api/prices": (route) => {
        sent.push("price");
        return json({ prices: PRICE_ROWS })(route);
      },
    });
    const panel = panelOf(page, "Dye");
    await change(panel, FIRST_FIT).click();
    await expect(dialogBox(page, packagesCopy.price.amount)).toHaveValue("1200");
    await expect(dialogBox(page, packagesCopy.price.gst)).toHaveValue("5");
    await expect(dialogBox(page, packagesCopy.price.from)).toHaveValue("Wed 22 Sep");
    await expect(dialogBox(page, copy.minutes)).toHaveValue("45");
    await dialogBox(page, copy.minutes).fill("50");
    const minutes = posted(page, minutesPath);
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await minutes).postDataJSON()).toEqual({ minutes: 50 });
    await expect(dialog(page)).toHaveCount(0);
    expect(sent).toEqual(["minutes"]);

    await change(panel, FIRST_FIT).click();
    await dialogBox(page, packagesCopy.price.amount).fill("1300");
    const priced = posted(page, "/api/prices");
    await panel.getByRole("button", { name: EDITING.save }).click();
    expect((await priced).postDataJSON()).toEqual({
      item: "add_on:dye:first_fit",
      tier: "standard",
      amount: 130_000,
      gst_percent: 5,
      valid_from: "2027-09-22",
    });
  });

  test("marks a visit's refused length on its length box, not its price", async ({ page }) => {
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "POST /api/add-ons/dye/services/first_fit/standard/minutes": fails(400, "invalid_request", ["minutes"]),
    });
    const panel = panelOf(page, "Dye");
    await change(panel, FIRST_FIT).click();
    await dialogBox(page, copy.minutes).fill("300");
    await panel.getByRole("button", { name: EDITING.save }).click();
    await expect(dialogBox(page, copy.minutes)).toHaveAttribute("aria-invalid", "true");
    await expect(dialogBox(page, packagesCopy.price.amount)).not.toHaveAttribute("aria-invalid");
  });

  test("adds a visit from the panel's head, its price from today, and asks which visit first", async ({ page }) => {
    await open(page, "/settings/services", {
      "GET /api/services": json(SET),
      "POST /api/add-ons/dye/services/replacement/standard/minutes": json(SET),
      "POST /api/prices": json({ prices: PRICE_ROWS }),
    });
    // Named by its own panel's add-on, as each panel has one.
    await panelOf(page, "Dye")
      .getByRole("button", { name: copy.addVisitTo("Dye"), exact: true })
      .click();
    await expect(dialog(page)).toHaveAccessibleName(copy.addVisitTo("Dye"));
    const visit = dialogBox(page, copy.visit);
    // The offered visits it goes with that have none of their own, in the console's order: a retired one is not offered.
    await expect(visit.locator("option")).toHaveText([
      copy.choose,
      copy.visitName(copy.kinds.first_fit, "Premium"),
      copy.visitName(copy.kinds.service, "Service visit"),
      copy.visitName(copy.kinds.replacement, "Replacement"),
    ]);
    expect(await axeViolations(page)).toEqual([]);
    await dialog(page).getByRole("button", { name: copy.addVisit, exact: true }).click();
    await expect(dialog(page)).toContainText(copy.errors.visit);

    await visit.selectOption({ label: copy.visitName(copy.kinds.replacement, "Replacement") });
    await expect(dialogBox(page, packagesCopy.price.amount)).toHaveValue("800");
    await dialogBox(page, packagesCopy.price.amount).fill("900");
    await dialogBox(page, copy.minutes).fill("40");
    const minutes = posted(page, "/api/add-ons/dye/services/replacement/standard/minutes");
    const priced = posted(page, "/api/prices");
    await dialog(page).getByRole("button", { name: copy.addVisit, exact: true }).click();
    expect((await minutes).postDataJSON()).toEqual({ minutes: 40 });
    expect((await priced).postDataJSON()).toEqual({
      item: "add_on:dye:replacement",
      tier: "standard",
      amount: 90_000,
      gst_percent: 5,
      valid_from: "2027-09-21",
    });
    await expect(dialog(page)).toHaveCount(0);
  });

  test("hands the keyboard to the panel's heading once the last visit is added", async ({ page }) => {
    const own = (kind: "first_fit" | "service" | "replacement", tier: string) => ({
      kind,
      tier,
      minutes: 40,
      prices: [{ ...price(`add_on:dye:${kind}`, 90_000), tier }],
    });
    const before = {
      ...SET,
      add_ons: [{ ...DYE, visits: [...DYE.visits, own("first_fit", "premium"), own("service", "standard")] }],
    };
    const after = {
      ...SET,
      add_ons: [{ ...DYE, visits: [...(before.add_ons[0]?.visits ?? []), own("replacement", "standard")] }],
    };
    const adding = changedBy(before, after);
    // A frame that comes at once, as one may between the page being read again and being drawn again.
    await page.addInitScript(() => {
      window.requestAnimationFrame = (run) => {
        queueMicrotask(() => {
          run(performance.now());
        });
        return 0;
      };
    });
    await open(page, "/settings/services", {
      "GET /api/services": adding.read,
      "POST /api/add-ons/dye/services/replacement/standard/minutes": adding.write,
      "POST /api/prices": json({ prices: PRICE_ROWS }),
    });
    const panel = panelOf(page, "Dye");
    await panel.getByRole("button", { name: copy.addVisit }).click();
    await dialogBox(page, copy.visit).selectOption({ label: copy.visitName(copy.kinds.replacement, "Replacement") });
    await dialogBox(page, copy.minutes).fill("40");
    await dialog(page).getByRole("button", { name: copy.addVisit, exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(panel.getByRole("button", { name: copy.addVisit })).toHaveCount(0);
    await expect(panel.getByRole("heading", { name: "Dye", exact: true })).toBeFocused();
  });
});
