// Items: what a technician may record using on a job, what one costs us, and what each service is expected to use
// (docs/decisions/0087-consumables-and-stock.md). A row opens its record beside the list, where each value changes
// where it reads and is sent alone (docs/decisions/0212-editing-in-place.md); a refusal says which box it came from.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { askedIn } from "../../packages/ui/words.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, CONSUMABLES, fails, json, type Answers } from "./fixtures.ts";
import { allBut } from "./fixtures/whoami.ts";
import { wordsStart } from "./words-start.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { deleting, EDITING } from "../../apps/ops/src/content/common.ts";
import { ITEM_KEPT, RETIRED_ITEM_KEPT } from "../../apps/ops/src/content/item-kept.ts";

const copy = settingsCopy.consumables;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/consumables": json(CONSUMABLES), ...extra });
  await page.goto("/items");
  await expect(page.getByRole("heading", { level: 2, name: copy.title, exact: true })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("button", { name: copy.open(name), exact: true }) });

async function recordOf(page: Page, name: string) {
  await page.getByRole("button", { name: copy.open(name), exact: true }).click();
  const record = page.getByRole("dialog");
  await expect(record).toBeVisible();
  return record;
}

const change = (record: ReturnType<Page["getByRole"]>, label: string) =>
  record.getByRole("button", { name: `${EDITING.change} ${label}` });

test.describe("the list", () => {
  test("gives each its SKU and cost, and whether it is offered, those retired folded apart", async ({ page }) => {
    await open(page);
    await expect(page).toHaveTitle("Items · Mane Man Ops");

    const tape = row(page, "Tape strips");
    await expect(tape).toContainText("Strip");
    await expect(row(page, "Solvent")).toContainText("Bottle, 100 ml");
    await expect(tape).toContainText("Rs. 12.50");
    // The levels it is low at are on its record and on Stock, not the list.
    await expect(tape).not.toContainText("Kit 5");
    // In use says nothing: only a retirement is a state worth a word.
    await expect(tape).not.toContainText(copy.states.offered);
    await expect(row(page, "Solvent")).toContainText("In use until 1 Oct 2027");
    await expect(row(page, "Shampoo sachet")).toBeHidden();
    await page.getByText(copy.retiredConsumables, { exact: true }).click();
    await expect(row(page, "Shampoo sachet")).toContainText("Retired from 1 Sep 2027");
    // Tables are for finding: nothing in a row but the way to its record.
    await expect(tape.getByRole("button")).toHaveCount(1);

    const shampoo = await recordOf(page, "Shampoo sachet");
    await expect(shampoo.getByRole("button", { name: copy.restoreLabel("Shampoo sachet") })).toBeVisible();
  });

  // Hair systems sat among the consumables, one priced Rs. 0.
  test("lists hair systems apart, a cost of nothing as not set", async ({ page }) => {
    const essential = {
      ...CONSUMABLES.consumables[0],
      code: "HS-ESS-0001",
      name: "Mane Man Essential · 8 × 10 in · #1B · 20% grey · 100% density",
      unit: "piece",
      sku: "piece",
      sku_size: 1,
      sku_cost: 0,
      hair_system: {
        product: "essential",
        base_width_in: 8,
        base_length_in: 10,
        colour: "1B",
        grey_percent: 20,
        density_percent: 100,
      },
    };
    await open(page, {
      "GET /api/consumables": json({ ...CONSUMABLES, consumables: [...CONSUMABLES.consumables, essential] }),
    });
    const consumables = page.getByRole("region", { name: copy.title, exact: true });
    const hairSystems = page.getByRole("region", { name: copy.hairSystems });
    await expect(consumables).not.toContainText(essential.name);
    await expect(hairSystems.getByRole("row").filter({ hasText: essential.name })).toContainText(copy.noCost);
    await expect(hairSystems).not.toContainText("Tape strips");
  });
});

test.describe("a consumable added", () => {
  test("is sent in paise with its levels, an empty level as none", async ({ page }) => {
    await open(page, { "POST /api/consumables": json(CONSUMABLES) });
    await page.getByRole("button", { name: copy.add }).click();
    const add = page.getByRole("group", { name: copy.form.addTitle });
    await add.getByLabel(copy.form.name).fill("Scalp wipes");
    await add.getByLabel(copy.form.sku, { exact: true }).fill("pack");
    await add.getByLabel(copy.form.size, { exact: true }).fill("50");
    await add.getByLabel(copy.form.unit, { exact: true }).fill("wipe");
    await add.getByLabel(copy.form.cost).fill("375");
    // The levels are in the unit, as the jobs use it, whatever it is bought in.
    const kit = add.getByLabel(copy.form.kit("wipe"));
    await kit.fill("10");

    const sent = posted(page, "/api/consumables");
    await kit.press("Enter");
    expect((await sent).postDataJSON()).toEqual({
      name: "Scalp wipes",
      sku: "pack",
      sku_size: 50,
      unit: "wipe",
      sku_cost: 37_500,
      reorder_kit: 10,
      reorder_central: null,
      reorder_store: null,
      shelf_life_days: null,
    });
    await expect(page.getByRole("status").filter({ hasText: copy.form.added })).toBeVisible();
  });

  test("names the box the API refused, and the box a level is not whole in, before sending", async ({ page }) => {
    await open(page, { "POST /api/consumables": fails(400, "invalid_request", ["name"]) });
    await page.getByRole("button", { name: copy.add }).click();
    const add = page.getByRole("group", { name: copy.form.addTitle });
    await add.getByLabel(copy.form.name).fill("tape strips");
    await add.getByLabel(copy.form.sku, { exact: true }).fill("roll");
    await add.getByLabel(copy.form.size, { exact: true }).fill("0");
    await add.getByLabel(copy.form.unit, { exact: true }).fill("strip");
    await add.getByLabel(copy.form.cost).fill("12");
    const store = add.getByLabel(copy.form.store("strip"));
    await store.fill("2.5");
    await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
    await expect(add.getByLabel(copy.form.size, { exact: true })).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveText(copy.wholeSize);

    await add.getByLabel(copy.form.size, { exact: true }).fill("36");
    await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
    await expect(store).toHaveAttribute("aria-invalid", "true");

    await store.fill("");
    await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(copy.errors.name);
    await expect(add.getByLabel(copy.form.name)).toHaveValue("tape strips");
  });
});

test.describe("a consumable's record", () => {
  test("changes each value where it reads, sending only that one", async ({ page }) => {
    await open(page, { "POST /api/consumables/{code}": json(CONSUMABLES) });
    const record = await recordOf(page, "Tape strips");

    await change(record, copy.rows.name).click();
    const name = record.getByRole("textbox", { name: copy.rows.name });
    await name.fill("Contour tape");
    let sent = posted(page, "/api/consumables/tape_strips");
    await name.press("Enter");
    expect((await sent).postDataJSON()).toEqual({ name: "Contour tape" });

    await change(record, copy.rows.cost).click();
    const cost = record.getByRole("textbox", { name: copy.rows.cost });
    await expect(cost).toHaveValue("12.50");
    await cost.fill("15");
    sent = posted(page, "/api/consumables/tape_strips");
    await cost.press("Enter");
    expect((await sent).postDataJSON()).toEqual({ sku_cost: 1500 });
  });

  test("changes the size, and says why one a supplier sells stays", async ({ page }) => {
    await open(page, { "POST /api/consumables/{code}": fails(400, "invalid_request", ["sku_size"]) });
    const record = await recordOf(page, "Solvent");
    await expect(change(record, copy.rows.size).locator("xpath=ancestor::*[@data-roomed][1]")).toContainText("100 ml");
    await change(record, copy.rows.size).click();
    const size = record.getByRole("textbox", { name: copy.rows.size });
    await size.fill("0");
    await size.press("Enter");
    await expect(record.getByRole("alert")).toHaveText(copy.wholeSize);

    await size.fill("250");
    const sent = posted(page, "/api/consumables/solvent");
    await size.press("Enter");
    expect((await sent).postDataJSON()).toEqual({ sku_size: 250 });
    await expect(record.getByRole("alert")).toHaveText(copy.errors.sku_size);
  });

  test("takes an emptied level as none, and says why a level that is not whole stays", async ({ page }) => {
    await open(page, { "POST /api/consumables/{code}": json(CONSUMABLES) });
    const record = await recordOf(page, "Bonding glue");

    await change(record, copy.rows.kit).click();
    const kit = record.getByRole("textbox", { name: copy.rows.kit });
    await kit.fill("2.5");
    await kit.press("Enter");
    await expect(record.getByRole("alert")).toHaveText(copy.errors.reorder_kit);

    await kit.fill("");
    const sent = posted(page, "/api/consumables/bonding_glue");
    await kit.press("Enter");
    expect((await sent).postDataJSON()).toEqual({ reorder_kit: null });
  });

  test("retires one from a day, after saying what that does and what it does not", async ({ page }) => {
    await open(page, { "POST /api/consumables/{code}/retire": json(CONSUMABLES) });
    const record = await recordOf(page, "Bonding glue");
    await record.getByRole("button", { name: copy.retireLabel("Bonding glue") }).click();
    const asking = page.getByRole("dialog", { name: copy.retireLabel("Bonding glue") });
    const from = asking.getByRole("combobox", { name: copy.retiring.from });
    // Words that name no day retire nothing: the press goes to their box, and the question stays.
    await from.fill("31 Feb");
    await from.blur();
    await asking.getByRole("button", { name: copy.retire, exact: true }).click();
    await expect(from).toBeFocused();
    await expect(from).toHaveAttribute("aria-invalid", "true");
    await from.fill("2027-10-15");
    await from.blur();
    await expect(asking).toContainText(copy.retiring.question("Bonding glue", "15 Oct 2027"));

    const sent = posted(page, "/api/consumables/bonding_glue/retire");
    await asking.getByRole("button", { name: copy.retire, exact: true }).click();
    expect((await sent).postDataJSON()).toEqual({ from: "2027-10-15" });
  });

  test("deletes one added by mistake, once asked", async ({ page }) => {
    const left = {
      ...CONSUMABLES,
      consumables: CONSUMABLES.consumables.filter((each) => each.code !== "bonding_glue"),
    };
    const removal = changedBy(CONSUMABLES, left);
    await open(page, { "GET /api/consumables": removal.read, "POST /api/consumables/{code}/delete": removal.write });
    const record = await recordOf(page, "Bonding glue");
    await record.getByRole("button", { name: deleting.label("Bonding glue") }).click();
    for (const said of askedIn(deleting.warning("Bonding glue"))) {
      await expect(record.locator("[data-question]")).toContainText(said ?? "");
    }

    const sent = posted(page, "/api/consumables/bonding_glue/delete");
    await record.getByRole("button", { name: deleting.confirm, exact: true }).click();
    await sent;
    await expect(page.getByRole("status").filter({ hasText: copy.deleted })).toBeVisible();
    await expect(record).toBeHidden();
    await expect(row(page, "Bonding glue")).toHaveCount(0);
  });

  test("says what keeps one that can’t be deleted", async ({ page }) => {
    const kept = ["has_stock", "used_on_visit", "has_orders", "supplier_lists", "in_use"] as const;
    let at = 0;
    await open(page, {
      "POST /api/consumables/{code}/delete": (route) => fails(409, kept[at] ?? "in_use")(route),
    });
    const record = await recordOf(page, "Bonding glue");
    for (; at < kept.length; at += 1) {
      await record.getByRole("button", { name: deleting.label("Bonding glue") }).click();
      await record.getByRole("button", { name: deleting.confirm, exact: true }).click();
      await expect(record.getByRole("alert")).toHaveText(ITEM_KEPT[kept[at] ?? "in_use"]);
    }
  });
});

test.describe("a tool", () => {
  const CLIPPER = {
    ...CONSUMABLES.consumables[0],
    code: "clipper",
    name: "Cordless clipper",
    unit: "piece",
    tool: true,
    sku: "piece",
    sku_size: 1,
    sku_cost: 450_000,
    reorder_kit: null,
    reorder_central: null,
  };
  const withTool = { ...CONSUMABLES, consumables: [...CONSUMABLES.consumables, CLIPPER] };
  const tools = (page: Page) => page.getByRole("region", { name: copy.tools, exact: true });

  test("is listed apart, its record its name and cost alone, and is no service’s to use", async ({ page }) => {
    await open(page, { "GET /api/consumables": json(withTool) });
    await expect(tools(page).getByRole("row").filter({ hasText: CLIPPER.name })).toContainText("Rs. 4,500");
    await expect(page.getByRole("region", { name: copy.title, exact: true })).not.toContainText(CLIPPER.name);
    await expect(tools(page)).not.toContainText("Tape strips");
    await expect(page.getByRole("region", { name: copy.usage.title })).not.toContainText(CLIPPER.name);

    const record = await recordOf(page, CLIPPER.name);
    await expect(change(record, copy.rows.name)).toBeVisible();
    await expect(change(record, copy.rows.cost)).toBeVisible();
    await expect(record.getByRole("button", { name: EDITING.change })).toHaveCount(2);
  });

  test("is added by its name and cost", async ({ page }) => {
    const adding = changedBy(CONSUMABLES, withTool);
    await open(page, { "GET /api/consumables": adding.read, "POST /api/consumables": adding.write });
    await expect(tools(page)).toContainText(copy.noTools);
    await tools(page).getByRole("button", { name: copy.form.addTool }).click();
    const add = page.getByRole("group", { name: copy.form.addTool });
    await add.getByLabel(copy.form.name).fill(CLIPPER.name);
    await add.getByLabel(copy.form.cost).fill("4500");
    const sent = posted(page, "/api/consumables");
    await page.getByRole("dialog").getByRole("button", { name: copy.form.add, exact: true }).click();
    expect((await sent).postDataJSON()).toEqual({ name: CLIPPER.name, tool: true, sku_cost: 450_000 });
    await expect(page.getByRole("status").filter({ hasText: copy.form.added })).toBeVisible();
    await expect(tools(page)).toContainText(CLIPPER.name);
  });

  test("says it has pieces where that keeps it, and is restored once retired", async ({ page }) => {
    const retired = {
      ...CLIPPER,
      name: "Old trimmer",
      code: "old_trimmer",
      offered: false,
      retired_from: "2027-09-01",
    };
    const listed = { ...withTool, consumables: [...withTool.consumables, retired] };
    const restoring = changedBy(listed, {
      ...listed,
      consumables: [...withTool.consumables, { ...retired, offered: true, retired_from: null }],
    });
    await open(page, {
      "GET /api/consumables": restoring.read,
      "POST /api/consumables/{code}/restore": restoring.write,
      "POST /api/consumables/{code}/delete": fails(409, "has_pieces"),
    });
    const kept = await recordOf(page, CLIPPER.name);
    await kept.getByRole("button", { name: deleting.label(CLIPPER.name) }).click();
    await kept.getByRole("button", { name: deleting.confirm, exact: true }).click();
    await expect(kept.getByRole("alert")).toHaveText(ITEM_KEPT.has_pieces);
    // The first is No to the question, the next closes the record.
    await page.keyboard.press("Escape");
    await expect(kept.locator("[data-question]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(kept).toBeHidden();

    await expect(tools(page)).not.toContainText(retired.name);
    await page.getByText(copy.retiredTools, { exact: true }).click();
    const record = await recordOf(page, retired.name);
    await record.getByRole("button", { name: deleting.label(retired.name) }).click();
    await record.getByRole("button", { name: deleting.confirm, exact: true }).click();
    await expect(record.getByRole("alert")).toHaveText(RETIRED_ITEM_KEPT.has_pieces);
    const sent = posted(page, "/api/consumables/old_trimmer/restore");
    await record.getByRole("button", { name: copy.restoreLabel(retired.name) }).click();
    await sent;
    await expect(tools(page)).toContainText(retired.name);
  });

  test("leaves nothing of a refused delete once it is retired instead", async ({ page }) => {
    const retiring = changedBy(withTool, {
      ...withTool,
      consumables: withTool.consumables.map((each) =>
        each.code === CLIPPER.code ? { ...each, offered: false, retired_from: "2027-09-21" } : each,
      ),
    });
    await open(page, {
      "GET /api/consumables": retiring.read,
      "POST /api/consumables/{code}/retire": retiring.write,
      "POST /api/consumables/{code}/delete": fails(409, "has_pieces"),
    });
    const record = await recordOf(page, CLIPPER.name);
    await record.getByRole("button", { name: deleting.label(CLIPPER.name) }).click();
    await record.getByRole("button", { name: deleting.confirm, exact: true }).click();
    await expect(record.getByRole("alert")).toHaveText(ITEM_KEPT.has_pieces);
    await record.getByRole("button", { name: copy.retireLabel(CLIPPER.name) }).click();
    await page
      .getByRole("dialog", { name: copy.retireLabel(CLIPPER.name) })
      .getByRole("button", { name: copy.retire, exact: true })
      .click();
    await expect(record.getByRole("button", { name: copy.restoreLabel(CLIPPER.name) })).toBeVisible();
    await expect(record.getByRole("alert")).toHaveCount(0);
  });

  test("is retired in words of its own: no visit logs it", async ({ page }) => {
    await open(page, { "GET /api/consumables": json(withTool) });
    const record = await recordOf(page, CLIPPER.name);
    await record.getByRole("button", { name: copy.retireLabel(CLIPPER.name) }).click();
    await expect(page.getByRole("dialog", { name: copy.retireLabel(CLIPPER.name) })).toContainText(
      copy.retiring.toolQuestion(CLIPPER.name, "21 Sep 2027"),
    );
  });
});

test.describe("what each service uses", () => {
  test("reads each service's figures in a grid, and changes them a service at a time in a drawer", async ({ page }) => {
    await open(page, { "POST /api/service-usage": json(CONSUMABLES) });
    const grid = page.getByRole("region", { name: copy.usage.title });
    // A service offered a row, an item offered a column (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
    const serviceVisit = CONSUMABLES.services.find((each) => each.visit_type === "service")?.name ?? "";
    const visit = grid.getByRole("row").filter({ has: page.getByRole("rowheader", { name: serviceVisit }) });
    await expect(visit).toContainText("4 strips");
    await expect(visit).toContainText("10 ml");
    await expect(grid.getByRole("rowheader", { name: "Premium first fit" })).toHaveCount(0);
    await grid.getByRole("button", { name: copy.usage.change }).click();
    const uses = page.getByRole("dialog");
    const service = uses.getByLabel(copy.usage.service);
    // Each service by its name alone, a kind at a time; a retired one apart beneath, for a visit sold before.
    await expect(service.locator("optgroup")).toHaveCount(5);
    await expect(service.locator(`optgroup[label="${copy.usage.retired}"] option`)).toHaveText(["Premium first fit"]);
    await expect(service.getByRole("option", { name: /retired/i })).toHaveCount(0);
    await service.selectOption({ label: "Service visit" });

    // Each item's name at the drawer's edge, under the service's.
    expect(await wordsStart(uses.getByText("Tape strips", { exact: true }))).toBe(
      await wordsStart(uses.getByText(copy.usage.service, { exact: true })),
    );
    await expect(change(uses, "Tape strips").locator("xpath=ancestor::*[@data-roomed][1]")).toContainText("4 strips");
    await expect(change(uses, "Solvent").locator("xpath=ancestor::*[@data-roomed][1]")).toContainText("10 ml");
    await expect(change(uses, "Bonding glue").locator("xpath=ancestor::*[@data-roomed][1]")).toContainText(
      copy.usage.none,
    );
    // Retired, and expected by no service: nothing to set.
    await expect(change(uses, "Shampoo sachet")).toHaveCount(0);

    await change(uses, "Tape strips").click();
    const tape = uses.getByRole("textbox", { name: "Tape strips" });
    await expect(tape).toHaveValue("4");
    await tape.fill("6");
    const sent = posted(page, "/api/service-usage");
    await tape.press("Enter");
    expect((await sent).postDataJSON()).toEqual({
      visit_type: "service",
      tier: "standard",
      items: [
        { code: "solvent", quantity: 10 },
        { code: "tape_strips", quantity: 6 },
      ],
    });
  });
});

test("shows an item and changes nothing, to those who may only look", async ({ page }) => {
  await open(page, { "GET /api/whoami": allBut((call) => !call.startsWith("GET ")) });
  await expect(page.getByRole("button", { name: copy.add })).toHaveCount(0);
  const record = await recordOf(page, "Bonding glue");
  await expect(record).toContainText("Rs.");
  // Its cross alone: nothing to change, retire or delete, and no box.
  await expect(record.getByRole("button")).toHaveCount(1);
  await expect(record.getByRole("textbox")).toHaveCount(0);
});

test("keeps a column for an item no longer offered that a service still expects", async ({ page }) => {
  const services = CONSUMABLES.services.map((each) =>
    each.visit_type === "service"
      ? { ...each, expected: [...each.expected, { code: "shampoo_sachet", quantity: 2 }] }
      : each,
  );
  await open(page, { "GET /api/consumables": json({ ...CONSUMABLES, services }) });
  const grid = page.getByRole("region", { name: copy.usage.title });
  const shampoo = CONSUMABLES.consumables.find((each) => each.code === "shampoo_sachet")?.name ?? "";
  await expect(grid.getByRole("columnheader", { name: shampoo })).toContainText(copy.usage.retired);
  // A phone reads each figure as a card, labelled by its column's head, the words apart.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(grid.locator(`td[data-label="${shampoo} ${copy.usage.retired}"]`).first()).toBeVisible();
});

test("meets WCAG 2.2 AA, with a record open and a value being changed", async ({ page }) => {
  await open(page);
  expect(await axeViolations(page)).toEqual([]);

  const record = await recordOf(page, "Tape strips");
  await change(record, copy.rows.unit).click();
  await expect(record.getByRole("textbox", { name: copy.rows.unit })).toBeFocused();
  expect(await axeViolations(page)).toEqual([]);
});
