// Settings' prices: the consultation and the late fees (docs/decisions/0085-services-ops-can-edit.md), and the packages,
// each with its hair systems, service visit and replacement (docs/decisions/0211-packages.md). Every value changes where
// it reads, and is sent only on Enter or Save (docs/decisions/0212-editing-in-place.md); a refusal is said of the box it
// was refused for.
//
// The refusals are the API's own shape: invalid_request, with the fields it names (src/http/errors.ts).

import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { changedBy, CONSUMABLES, fails, json, PACKAGES, PRICE_ROWS, SERVICES } from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import { wordsStart } from "./words-start.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { ITEM_KEPT, RETIRED_ITEM_KEPT } from "../../apps/ops/src/content/item-kept.ts";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { technicianPay } from "../../apps/ops/src/content/technician-pay.ts";
import { DATES } from "../../packages/ui/date-words.ts";
import { DISMISS, states, withoutRetry } from "../../packages/ui/words.ts";
import { drawerNamed, saveIn } from "./form-drawer.ts";

const change = (scope: Locator, label: string) =>
  scope.getByRole("button", { name: `${EDITING.change} ${label}`, exact: true });

/** A setting's value as its row reads it, beside its Change. */
const shown = (scope: Locator, label: string) => change(scope, label).locator("xpath=ancestor::*[@data-roomed][1]");

/** A box in the dialog a setting's Change opened. */
const dialogBox = (page: Page, label: string) => page.getByRole("dialog").getByLabel(label, { exact: true });

/** One of a question's two answers, at the foot of the drawer it is asked in. */
const answerTo = (drawer: Locator, question: string, name: string) =>
  drawer.getByRole("group", { name: question }).getByRole("button", { name, exact: true });

const panel = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test.describe("the consultation and the late fees", () => {
  test("lists the consultation's name, length and price, and each late fee, and no other kind", async ({ page }) => {
    await open(page, "/settings/services");
    const consultation = panel(page, settingsCopy.services.consultation);
    const named = SERVICES.services.find((service) => service.kind === "consultation")?.name ?? "";
    await expect(shown(consultation, settingsCopy.services.rows.name)).toContainText(named);
    await expect(shown(consultation, settingsCopy.services.rows.length)).toContainText("1 h");
    await expect(shown(consultation, settingsCopy.services.rows.price)).toContainText("Rs. 0");
    const fees = panel(page, settingsCopy.services.lateFees);
    await expect(shown(fees, settingsCopy.services.lateFeeNames.late_fee_first_fit)).toContainText("Rs. 4,000");
    await expect(page.getByRole("main")).not.toContainText("Premium");
    expect(await axeViolations(page)).toEqual([]);
  });

  test("sets a price from tomorrow, its GST as it was, and offers no earlier day", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-09-21T06:00:00.000Z"));
    await open(page, "/settings/services", { "POST /api/prices": json({ prices: PRICE_ROWS, replaced: null }) });
    const fees = panel(page, settingsCopy.services.lateFees);
    await change(fees, settingsCopy.services.lateFeeNames.late_fee_first_fit).click();
    await expect(dialogBox(page, packagesCopy.price.amount)).toHaveValue("4000");
    await expect(dialogBox(page, packagesCopy.price.gst)).toHaveValue("0");
    const from = dialogBox(page, packagesCopy.price.from).and(page.getByRole("combobox"));
    await expect(from).toHaveValue("Wed 22 Sep");
    await from.fill("2027-09-21");
    await from.press("Tab");
    await expect(from).toHaveAccessibleDescription(DATES.earliest("22 Sep"));
    await from.fill("2027-09-22");
    await from.press("Tab");
    await expect(from).toHaveValue("Wed 22 Sep");

    await dialogBox(page, packagesCopy.price.amount).fill("4500");
    const request = posted(page, "/api/prices");
    await saveIn(page).click();
    expect((await request).postDataJSON()).toEqual({
      item: "late_fee_first_fit",
      tier: "standard",
      amount: 450_000,
      gst_percent: 0,
      valid_from: "2027-09-22",
    });
  });

  test("says why a price is refused under its boxes, and keeps them open", async ({ page }) => {
    await open(page, "/settings/services", { "POST /api/prices": fails(400, "invalid_request", ["valid_from"]) });
    const consultation = panel(page, settingsCopy.services.consultation);
    await change(consultation, settingsCopy.services.rows.price).click();
    await dialogBox(page, packagesCopy.price.amount).fill("500");
    await saveIn(page).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(packagesCopy.errors.valid_from);
    await expect(dialogBox(page, packagesCopy.price.amount)).toBeVisible();
  });

  test("says why a price to come could not be withdrawn, which stays, until it is", async ({ page }) => {
    const toCome = "2027-10-01";
    const undo = {
      ...{ item: "consultation", tier: "standard", amount: 100_000, gst_percent: 18 },
      ...{ valid_from: toCome, before: null },
    };
    let refuses = true;
    const services = () => ({
      ...SERVICES,
      services: SERVICES.services.map((service) =>
        service.kind === "consultation" && refuses
          ? {
              ...service,
              prices: [
                ...service.prices.slice(0, 1).map((price) => ({ ...price, valid_from: toCome, in_force: false })),
                ...service.prices,
              ],
            }
          : service,
      ),
    });
    await open(page, "/settings/services", {
      "GET /api/services": (route: Route) => json(services())(route),
      "POST /api/prices/withdraw": (route: Route) =>
        refuses ? fails(503, "unavailable")(route) : json({ prices: PRICE_ROWS, undo })(route),
      "GET /api/prices": json({ prices: PRICE_ROWS, today: "2027-09-21", max_amount: 1, max_gst_percent: 28 }),
    });
    const consultation = panel(page, settingsCopy.services.consultation);
    const withdraw = consultation.getByRole("button", { name: packagesCopy.price.takeBack("Fri 1 Oct") });
    await withdraw.click();
    const refused = page
      .getByRole("alert")
      .filter({ hasText: withoutRetry(packagesCopy.errors.unknown, states.retry) });
    await expect(refused).toBeVisible();
    await expect(withdraw).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    refuses = false;
    await withdraw.click();
    await expect(withdraw).toHaveCount(0);
    await expect(refused).toHaveCount(0);
    await expect(consultation.locator(":is(h2, h3):focus")).toHaveCount(1);
  });

  test("renames the consultation where it reads", async ({ page }) => {
    const renaming = changedBy(SERVICES, {
      ...SERVICES,
      services: SERVICES.services.map((each) => (each.kind === "consultation" ? { ...each, name: "Home demo" } : each)),
    });
    await open(page, "/settings/services", {
      "GET /api/services": renaming.read,
      "POST /api/services/consultation/standard/name": renaming.write,
    });
    const consultation = panel(page, settingsCopy.services.consultation);
    await change(consultation, settingsCopy.services.rows.name).click();
    await dialogBox(page, settingsCopy.services.rows.name).fill("Home demo");
    const request = posted(page, "/api/services/consultation/standard/name");
    await dialogBox(page, settingsCopy.services.rows.name).press("Enter");
    expect((await request).postDataJSON()).toEqual({ name: "Home demo" });
    await expect(shown(consultation, settingsCopy.services.rows.name)).toContainText("Home demo");
  });

  // An emptied box went as 0: a price of nothing, or a visit invoiced with no GST.
  test("refuses a price with its figure or its GST left out, and sends nothing", async ({ page }) => {
    let sent = 0;
    await open(page, "/settings/services", {
      "POST /api/prices": (route) => {
        sent += 1;
        return json({ prices: PRICE_ROWS, replaced: null })(route);
      },
    });
    const fees = panel(page, settingsCopy.services.lateFees);
    await change(fees, settingsCopy.services.lateFeeNames.late_fee_first_fit).click();
    const save = saveIn(page);
    const [figure, gst] = [dialogBox(page, packagesCopy.price.amount), dialogBox(page, packagesCopy.price.gst)];
    const now = `${EDITING.now} Rs. 4,000`;
    await gst.fill("");
    await save.click();
    await expect(gst).toHaveAccessibleDescription(`${packagesCopy.errors.gst_percent} ${now}`);
    await expect(figure).not.toHaveAttribute("aria-invalid", "true");
    // Put right, the mark stays with what was said until it is saved again: it moved to the figure.
    await gst.fill("5");
    await expect(figure).not.toHaveAttribute("aria-invalid", "true");
    await expect(gst).toHaveAccessibleDescription(`${packagesCopy.errors.gst_percent} ${now}`);
    await figure.fill("");
    await save.click();
    await expect(figure).toHaveAccessibleDescription(`${packagesCopy.errors.amount} ${now}`);
    await expect(gst).not.toHaveAttribute("aria-invalid", "true");
    expect(sent).toBe(0);
  });

  // docs/decisions/0415-gst-by-what-is-sold.md: every first price opened at 18%, a service's among them.
  test("opens a first price on its kind's GST: 5% for a service alone, 18% for a fit's late fee", async ({ page }) => {
    const unpriced = {
      ...SERVICES,
      services: SERVICES.services.slice(0, 1).flatMap((consultation) => {
        const bare = { ...consultation, prices: [] };
        return [bare, { ...bare, kind: "service" as const, tier: "own_patch" }];
      }),
      late_fees: SERVICES.late_fees.map((fee) => ({ ...fee, prices: [] })),
    };
    await open(page, "/settings/services", { "GET /api/services": json(unpriced) });
    const copy = settingsCopy.services;
    for (const [name, label, gst] of [
      [copy.consultation, copy.rows.price, "5"],
      [copy.ownPatch, copy.rows.price, "5"],
      [copy.lateFees, copy.lateFeeNames.late_fee_replacement, "18"],
    ] as const) {
      await change(panel(page, name), label).click();
      await expect(dialogBox(page, packagesCopy.price.gst), name).toHaveValue(gst);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  });

  // docs/decisions/0406-service-your-own-patch.md: its price stood in the price book with nowhere to change it.
  test("changes the service of a patch we did not supply as the consultation is, by its own kind", async ({ page }) => {
    const own = SERVICES.services.slice(0, 1).map((consultation) => ({
      ...consultation,
      ...{ kind: "service" as const, tier: "own_patch", name: settingsCopy.services.ownPatch, minutes: 60 },
      prices: consultation.prices.map((price) => ({
        ...price,
        ...{ item: "service" as const, tier: "own_patch", amount_ex_gst: 101_695, gst_percent: 18, amount: 120_000 },
      })),
    }));
    const withOwn = (minutes: number) => ({
      ...SERVICES,
      services: [...SERVICES.services, ...own.map((each) => ({ ...each, minutes }))],
    });
    const lengthening = changedBy(withOwn(60), withOwn(75));
    await open(page, "/settings/services", {
      "GET /api/services": lengthening.read,
      "POST /api/services/service/own_patch/length": lengthening.write,
      "POST /api/prices": json({ prices: PRICE_ROWS, replaced: null }),
    });
    const copy = settingsCopy.services;
    const ownPatch = panel(page, copy.ownPatch);
    await expect(shown(ownPatch, copy.rows.name)).toContainText(copy.ownPatch);
    await expect(shown(ownPatch, copy.rows.price)).toContainText("Rs. 1,200");
    // The other service visits are a package's, and stay there.
    await expect(page.getByRole("main")).not.toContainText(technicianPay.kinds.service);
    expect(await axeViolations(page)).toEqual([]);

    await change(ownPatch, copy.rows.length).click();
    await dialogBox(page, copy.rows.length).fill("75");
    const length = posted(page, "/api/services/service/own_patch/length");
    await dialogBox(page, copy.rows.length).press("Enter");
    expect((await length).postDataJSON()).toEqual({ minutes: 75 });
    await expect(shown(ownPatch, copy.rows.length)).toContainText("1 h 15 min");

    await change(ownPatch, copy.rows.price).click();
    await dialogBox(page, packagesCopy.price.amount).fill("1300");
    const price = posted(page, "/api/prices");
    await saveIn(page).click();
    expect((await price).postDataJSON()).toMatchObject({ item: "service", tier: "own_patch", gst_percent: 18 });
  });
});

test.describe("the packages", () => {
  /** A package's row in the list, and its record in the drawer, by the name the API gives it. */
  const rowOf = (list: Locator, name: string) => list.getByRole("row").filter({ hasText: name });
  const recordOf = (page: Page, name: string) => page.getByRole("dialog", { name });

  // A package's record opens in the drawer beside the list, as every other record's does; it was a panel beneath it.
  const opened = async (page: Page, name: string) => {
    await page.getByRole("button", { name: packagesCopy.open(name), exact: true }).click();
    return drawerNamed(page, name);
  };

  // Prices were text ("From Rs. 32,000, with its service visit") that hid their parts, and nothing showed a margin. A
  // replacement is a new hair system, priced as a first fit, so its column says only when it falls due (ADR 0348).
  test("lists each part of a package in a column of its own, what a first fit comes to, its cost and margin", async ({
    page,
  }) => {
    await open(page, "/settings/packages");
    const list = panel(page, packagesCopy.title);
    const essential = rowOf(list, "Mane Man Essential");
    await expect(essential.getByRole("cell")).toHaveText([
      "1,240",
      "Rs. 29,800",
      "Rs. 2,200 every 30 days",
      "Rs. 32,000",
      "After 6 months",
      "Rs. 8,000",
      "Rs. 24,000",
      packagesCopy.status.sold,
    ]);
    await expect(essential).toContainText(packagesCopy.status.sold);
    await expect(rowOf(list, "Mane Man Natural")).toContainText(packagesCopy.status.unpriced);
    expect(await axeViolations(page)).toEqual([]);
  });

  // Retired packages ran among those on sale, and a price not set read as a dash.
  test("lists the current packages, a chip each for the retired and every one, and a price not set as such", async ({
    page,
  }) => {
    const [essential] = PACKAGES.packages;
    if (essential === undefined) throw new Error("no package to retire");
    const classic = { ...essential, code: "classic", name: "Mane Man Classic", retired_date: "2027-08-31" };
    await open(page, "/settings/packages", {
      "GET /api/packages": json({ ...PACKAGES, packages: [...PACKAGES.packages, { ...classic, offered: false }] }),
    });
    const list = panel(page, packagesCopy.title);
    const views = list.getByRole("radiogroup", { name: packagesCopy.views.label });
    const view = (name: string) => views.getByRole("radio").filter({ hasText: name });
    await expect(view(packagesCopy.views.current)).toBeChecked();
    await expect(view(packagesCopy.views.current)).toContainText("2");
    await expect(view(packagesCopy.views.retired)).toContainText("1");
    await expect(view(packagesCopy.views.all)).toContainText("3");
    await expect(rowOf(list, classic.name)).toHaveCount(0);
    const natural = rowOf(list, "Mane Man Natural");
    await expect(natural.getByRole("cell").nth(1)).toHaveText(packagesCopy.unpriced);
    await expect(page.getByText(packagesCopy.unsellable(["Mane Man Natural"]))).toBeVisible();

    await view(packagesCopy.views.retired).click();
    await expect(rowOf(list, classic.name)).toContainText(packagesCopy.status.retired);
    await expect(natural).toHaveCount(0);
    await expect(page.getByText(packagesCopy.unsellable(["Mane Man Natural"]))).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  // The record read out what a first fit and a replacement come to, rows no one could set; the list says it.
  test("opens a package's record in the drawer, only what ops set, each changed from its row", async ({ page }) => {
    await open(page, "/settings/packages", { "PATCH /api/packages/essential": json(PACKAGES) });
    const record = await opened(page, "Mane Man Essential");
    await expect(record).not.toContainText(packagesCopy.columns.hairSystem);
    await expect(record).not.toContainText("With its service visit");
    await expect(record).toContainText("Rs. 2,500 from Fri 1 Oct");

    const every = record.getByRole("button", { name: `${EDITING.change} ${packagesCopy.rows.every}` });
    await every.click();
    const box = dialogBox(page, packagesCopy.rows.every);
    await expect(box).toHaveValue("30");
    await box.fill("21");
    const request = page.waitForRequest(
      (asked) => asked.url().endsWith("/api/packages/essential") && asked.method() === "PATCH",
    );
    await box.press("Enter");
    expect((await request).postDataJSON()).toEqual({ service_every_days: 21 });
    expect(await axeViolations(page)).toEqual([]);
  });

  test("says why a change is refused under its box", async ({ page }) => {
    await open(page, "/settings/packages", {
      "PATCH /api/packages/essential": fails(400, "invalid_request", ["service_every_days"]),
    });
    const record = await opened(page, "Mane Man Essential");
    await record.getByRole("button", { name: `${EDITING.change} ${packagesCopy.rows.every}` }).click();
    await dialogBox(page, packagesCopy.rows.every).fill("120");
    await record.getByRole("button", { name: EDITING.save }).click();
    await expect(record.getByRole("alert")).toHaveText(packagesCopy.errors.service_every_days);
  });

  // Added by its name alone, a package then waited on its visit's price and days, set one by one in its record.
  test("adds a package with its visit's price and days, as the prototype asks, and opens its record", async ({
    page,
  }) => {
    const added = {
      ...PACKAGES,
      packages: [...PACKAGES.packages, { ...PACKAGES.packages[1], code: "mane_man_active", name: "Mane Man Active" }],
    };
    // Every package is read again once the three writes are done, so the record shows the price just set.
    await open(page, "/settings/packages", {
      "GET /api/packages": json(added),
      "POST /api/packages": json(added, 201),
      "PATCH /api/packages/mane_man_active": json(added),
      "POST /api/prices": json({ prices: PRICE_ROWS, replaced: null }),
    });
    // From the page's head, in a drawer of its own, as every other record is added.
    await page.getByRole("button", { name: packagesCopy.add }).click();
    const adding = page.getByRole("dialog", { name: packagesCopy.add });
    await adding.getByLabel(packagesCopy.name).fill("Mane Man Active");
    await expect(adding.getByLabel(packagesCopy.newPackage.every)).toHaveValue("30");
    await expect(adding.getByLabel(packagesCopy.newPackage.after)).toHaveValue("6");
    // No price, nothing sent: its box says why.
    await adding.getByRole("button", { name: packagesCopy.create, exact: true }).click();
    await expect(adding.getByLabel(packagesCopy.newPackage.price)).toHaveAttribute("aria-invalid", "true");
    await expect(adding.getByText(packagesCopy.newPackage.priceNeeded).first()).toBeVisible();

    // Days past the list's bounds are refused on their box, before the package is made.
    await adding.getByLabel(packagesCopy.newPackage.price).fill("2200");
    await adding.getByLabel(packagesCopy.newPackage.every).fill("3");
    await adding.getByRole("button", { name: packagesCopy.create, exact: true }).click();
    await expect(adding.getByLabel(packagesCopy.newPackage.every)).toHaveAttribute("aria-invalid", "true");
    await adding.getByLabel(packagesCopy.newPackage.every).fill("30");
    const request = posted(page, "/api/packages");
    const changed = page.waitForRequest(
      (asked) => asked.url().endsWith("/api/packages/mane_man_active") && asked.method() === "PATCH",
    );
    const priced = posted(page, "/api/prices");
    await adding.getByRole("button", { name: packagesCopy.create, exact: true }).click();
    expect((await request).postDataJSON()).toEqual({ name: "Mane Man Active" });
    expect((await changed).postDataJSON()).toEqual({ service_every_days: 30, replace_after_months: 6 });
    expect((await priced).postDataJSON()).toEqual({
      item: "service",
      tier: "mane_man_active",
      amount: 220_000,
      gst_percent: 5,
      valid_from: "2027-09-21",
    });
    await expect(recordOf(page, "Mane Man Active")).toBeVisible();
  });

  test("deletes a package never sold, once asked, and keeps one sold to retire", async ({ page }) => {
    await open(page, "/settings/packages");
    const sold = await opened(page, "Mane Man Essential");
    await expect(sold.getByRole("button", { name: `${packagesCopy.foot.delete} Mane Man Essential` })).toHaveCount(0);
    await expect(sold.getByRole("button", { name: `${packagesCopy.foot.retire} Mane Man Essential` })).toBeVisible();

    await page.keyboard.press("Escape");
    const fresh = await opened(page, "Mane Man Natural");
    await fresh.getByRole("button", { name: `${packagesCopy.foot.delete} Mane Man Natural` }).click();
    await expect(fresh).toContainText(packagesCopy.foot.deleteAsk("Mane Man Natural"));
  });

  // A hair system was added with no price, and priced only once its row was found again.
  test("adds a hair system by its spec, its price from today and its cost, and reads the package again", async ({
    page,
  }) => {
    await open(page, "/settings/packages", {
      "POST /api/hair-systems": json({ code: "hs_natural_8x10_1b_g20_d100" }),
      "POST /api/prices": json({ prices: PRICE_ROWS, replaced: null }),
    });
    const record = await opened(page, "Mane Man Natural");
    await expect(record).toContainText(packagesCopy.hairSystems.none);
    await record.getByRole("button", { name: packagesCopy.hairSystems.add }).click();
    // In a step of the package's drawer, which takes the step's name.
    const form = page.getByRole("dialog", { name: packagesCopy.hairSystems.addTitle });
    await form.getByLabel(packagesCopy.hairSystems.width).fill("8");
    await form.getByLabel(packagesCopy.hairSystems.length).fill("10");
    // Typed over the 0 it opens with.
    await form.getByLabel(packagesCopy.hairSystems.grey).click();
    await page.keyboard.type("20");
    await form.getByLabel(packagesCopy.hairSystems.price).fill("29800");
    await form.getByLabel(packagesCopy.hairSystems.cost).fill("12000");
    const sent = posted(page, "/api/hair-systems");
    const priced = posted(page, "/api/prices");
    const reread = page.waitForRequest((request) => request.url().endsWith("/api/packages"));
    await form.getByRole("button", { name: packagesCopy.hairSystems.create }).click();
    expect((await sent).postDataJSON()).toEqual({
      product: "natural",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      unit_cost: 1_200_000,
    });
    expect((await priced).postDataJSON()).toEqual({
      item: "hair_system",
      tier: "hs_natural_8x10_1b_g20_d100",
      amount: 2_980_000,
      gst_percent: 18,
      valid_from: "2027-09-21",
    });
    await reread;
  });

  // A blank price went live as Rs. 0 from today, and a refused one closed the form unsaid.
  test("asks the price before adding, and says beneath the list when a price was refused", async ({ page }) => {
    await open(page, "/settings/packages", {
      "POST /api/hair-systems": json({ code: "hs_natural_8x10_1b_g20_d100" }),
      "POST /api/prices": fails(400, "invalid_request", ["valid_from"]),
    });
    const record = await opened(page, "Mane Man Natural");
    await record.getByRole("button", { name: packagesCopy.hairSystems.add }).click();
    // In a step of the package's drawer, which takes the step's name.
    const form = page.getByRole("dialog", { name: packagesCopy.hairSystems.addTitle });
    await form.getByLabel(packagesCopy.hairSystems.width).fill("8");
    await form.getByLabel(packagesCopy.hairSystems.length).fill("10");
    await form.getByLabel(packagesCopy.hairSystems.cost).fill("12000");
    let adds = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/api/hair-systems")) adds += 1;
    });
    await form.getByRole("button", { name: packagesCopy.hairSystems.create }).click();
    await expect(form.getByRole("alert")).toHaveText(packagesCopy.hairSystems.priceNeeded);
    expect(adds).toBe(0);

    await form.getByLabel(packagesCopy.hairSystems.price).fill("29,800");
    await form.getByRole("button", { name: packagesCopy.hairSystems.create }).click();
    await expect(form.getByRole("alert")).toHaveText(packagesCopy.hairSystems.priceNeeded);

    await form.getByLabel(packagesCopy.hairSystems.price).fill("29800");
    await form.getByRole("button", { name: packagesCopy.hairSystems.create }).click();
    // Back in the package's drawer, which says why the hair system has no price.
    await expect(form).toHaveCount(0);
    const back = recordOf(page, "Mane Man Natural");
    await expect(back.getByRole("alert")).toContainText(packagesCopy.hairSystems.unpriced("").trim().slice(0, 20));
  });

  test("says when the spec is in stock already", async ({ page }) => {
    await open(page, "/settings/packages", {
      "POST /api/hair-systems": fails(400, "invalid_request", ["hair_system"]),
    });
    const record = await opened(page, "Mane Man Natural");
    await record.getByRole("button", { name: packagesCopy.hairSystems.add }).click();
    // In a step of the package's drawer, which takes the step's name.
    const form = page.getByRole("dialog", { name: packagesCopy.hairSystems.addTitle });
    await form.getByLabel(packagesCopy.hairSystems.width).fill("8");
    await form.getByLabel(packagesCopy.hairSystems.length).fill("10");
    await form.getByLabel(packagesCopy.hairSystems.price).fill("29800");
    await form.getByLabel(packagesCopy.hairSystems.cost).fill("12000");
    await form.getByRole("button", { name: packagesCopy.hairSystems.create }).click();
    await expect(form.getByRole("alert")).toHaveText(packagesCopy.errors.hair_system);
  });

  // Nobody can have been quoted a price that did not exist: it starts today, at the 18% every visit is taxed at.
  test("opens a hair system's first price on today, at 18% GST", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-09-21T06:00:00.000Z"));
    const unpriced = {
      ...PACKAGES,
      packages: PACKAGES.packages.map((each, place) =>
        place === 0
          ? {
              ...each,
              hair_systems: each.hair_systems.map((piece, at) =>
                at === 0 ? { ...piece, price: null, prices: [] } : piece,
              ),
            }
          : each,
      ),
    };
    await open(page, "/settings/packages", { "GET /api/packages": json(unpriced) });
    const record = await opened(page, "Mane Man Essential");
    const spec = packagesCopy.hairSystems.spec({
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 0,
      density_percent: 100,
    });
    await record.getByRole("button", { name: packagesCopy.hairSystems.open(spec) }).click();
    const piece = record.getByRole("group", { name: PACKAGES.packages[0]?.hair_systems[0]?.name ?? "" });
    await change(piece, packagesCopy.rows.price).click();
    await expect(dialogBox(page, packagesCopy.price.gst)).toHaveValue("18");
    const from = dialogBox(page, packagesCopy.price.from).and(page.getByRole("combobox"));
    await expect(from).toHaveValue("Tue 21 Sep");
    await from.fill("2027-09-20");
    await from.press("Tab");
    await expect(from).toHaveAccessibleDescription(DATES.earliest("21 Sep"));
    await from.fill("2027-09-21");
    await from.press("Tab");
    await expect(from).toHaveValue("Tue 21 Sep");
  });

  for (const offered of [true, false]) {
    test(`says what keeps a hair system never stocked that can’t be deleted, ${offered ? "sold" : "retired"}`, async ({
      page,
    }) => {
      const unstocked = {
        ...PACKAGES,
        packages: PACKAGES.packages.map((each) => ({
          ...each,
          hair_systems: each.hair_systems.map((piece) => ({ ...piece, used: false, offered })),
        })),
      };
      await open(page, "/settings/packages", {
        "GET /api/packages": json(unstocked),
        "POST /api/consumables/{code}/delete": fails(409, "supplier_lists"),
      });
      const record = await opened(page, "Mane Man Essential");
      const spec = packagesCopy.hairSystems.spec({
        base_width_in: 8,
        base_length_in: 10,
        colour: "1B",
        grey_percent: 0,
        density_percent: 100,
      });
      await record.getByRole("button", { name: packagesCopy.hairSystems.open(spec) }).click();
      const name = PACKAGES.packages[0]?.hair_systems[0]?.name ?? "";
      const piece = record.getByRole("group", { name });
      await piece.getByRole("button", { name: `${packagesCopy.hairSystems.delete} ${name}` }).click();
      await answerTo(record, packagesCopy.hairSystems.deleteAsk, packagesCopy.hairSystems.delete).click();
      await expect(record.getByRole("alert")).toHaveText((offered ? ITEM_KEPT : RETIRED_ITEM_KEPT).supplier_lists);
    });
  }

  test("leaves nothing of a hair system's refused delete once it is retired instead", async ({ page }) => {
    const listed = (offered: boolean) => ({
      ...PACKAGES,
      packages: PACKAGES.packages.map((each) => ({
        ...each,
        hair_systems: each.hair_systems.map((piece) => ({ ...piece, used: false, offered })),
      })),
    });
    const retiring = changedBy(listed(true), listed(false), json(CONSUMABLES));
    await open(page, "/settings/packages", {
      "GET /api/packages": retiring.read,
      "POST /api/consumables/{code}/retire": retiring.write,
      "POST /api/consumables/{code}/delete": fails(409, "has_orders"),
    });
    const record = await opened(page, "Mane Man Essential");
    const words = packagesCopy.hairSystems;
    const { name = "", ...spec } = PACKAGES.packages[0]?.hair_systems[0] ?? {};
    await record
      .getByRole("button", { name: words.open(words.spec(spec as Parameters<typeof words.spec>[0])) })
      .click();
    const piece = record.getByRole("group", { name });
    await piece.getByRole("button", { name: `${words.delete} ${name}` }).click();
    await answerTo(record, words.deleteAsk, words.delete).click();
    await expect(record.getByRole("alert")).toHaveText(ITEM_KEPT.has_orders);
    await answerTo(record, words.deleteAsk, DISMISS.cancel).click();
    await piece.getByRole("button", { name: `${words.retire} ${name}` }).click();
    await expect(piece.getByRole("button", { name: words.restore })).toBeVisible();
    await expect(record.getByRole("alert")).toHaveCount(0);
  });

  test("lists a package's hair systems, and opens one's price and cost", async ({ page }) => {
    await open(page, "/settings/packages");
    const record = await opened(page, "Mane Man Essential");
    const spec = packagesCopy.hairSystems.spec({
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 0,
      density_percent: 100,
    });
    // Its size names the row, its blend on a line beneath.
    const size = packagesCopy.hairSystems.size({ base_width_in: 8, base_length_in: 10, colour: "1B" });
    await expect(record.getByRole("row").filter({ hasText: size })).toContainText("Rs. 29,800");
    await expect(record.getByRole("row").filter({ hasText: size })).toContainText("0% grey · 100% density");
    await record.getByRole("button", { name: packagesCopy.hairSystems.open(spec) }).click();
    const piece = record.getByRole("group", { name: PACKAGES.packages[0]?.hair_systems[0]?.name ?? "" });
    await expect(shown(piece, packagesCopy.hairSystems.columns.cost)).toContainText("Rs. 8,000");
    // The rows stand under their groups' names, at the drawer's edge, and a hair system's inside its own box.
    const every = await wordsStart(record.getByText(packagesCopy.rows.every, { exact: true }));
    for (const title of [packagesCopy.sections.service, packagesCopy.sections.hairSystems])
      expect(await wordsStart(record.getByRole("heading", { name: title, exact: true })), title).toBe(every);
    const box = await piece.evaluate((element) => Math.round(element.getBoundingClientRect().left));
    expect(box).toBe(every);
    expect(
      await wordsStart(piece.getByText(packagesCopy.hairSystems.columns.cost, { exact: true })),
    ).toBeGreaterThanOrEqual(box + 20);
    // Stocked before, it may be retired, never deleted.
    await expect(piece.getByRole("button", { name: new RegExp(`^${packagesCopy.hairSystems.delete} `) })).toHaveCount(
      0,
    );
  });
});
