// Settings, Suppliers (docs/decisions/0165-suppliers.md): who we buy stock from and on what terms, and what each
// supplies. A row opens its record, where each value changes where it reads (docs/decisions/0212-editing-in-place.md).

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, keeping, type Answers, type OpsReply } from "./fixtures.ts";
import { BOOK as PURCHASING, ORDER } from "./purchasing-fixtures.ts";
import { expectTableFits } from "./table-fits.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { tables } from "../../packages/ui/words.ts";

const copy = settingsCopy.suppliers;

const LUMINA_ID = "e2e00000-0000-4000-8000-0000000000c1";
const KESH_ID = "e2e00000-0000-4000-8000-0000000000c2";

const LUMINA = {
  id: LUMINA_ID,
  name: "Lumina Hair Co",
  gstin: null,
  country: "CN",
  currency: "USD",
  contact_name: "Wei Chen",
  contact_phone: null,
  contact_email: null,
  payment_terms_days: 30,
  warranty_days: 90,
  retired_at: null,
  items: [
    {
      consumable_code: "solvent",
      their_code: "SV-500",
      unit_price: 1250,
      gst_percent: 0,
      pack_size: 12,
      minimum_order: 24,
      lead_time_days: 21,
    },
  ],
};

const BOOK = {
  suppliers: [LUMINA],
  consumables: [
    { code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 500 },
    { code: "tape_strips", name: "Tape strips", unit: "strip", sku: "strip", sku_size: 1 },
  ],
  gst_rates: [0, 5, 18, 40],
} satisfies OpsReply<"/api/suppliers">;

async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, { "GET /api/suppliers": json(BOOK), ...extra });
  await page.goto("/suppliers");
  await expect(page.getByRole("heading", { level: 2, name: copy.title, exact: true })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

/** A supplier's page, opened from its row: its details beside the tab, or beneath it on a phone. */
async function pageOf(page: Page, name = "Lumina Hair Co") {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.getByRole("complementary", { name });
}

/** Ten stock items no supplier lists yet, beside the one Lumina lists. */
const TEN = Array.from({ length: 10 }, (_, n) => ({
  code: `item_${String(n + 1).padStart(2, "0")}`,
  name: `Item ${String(n + 1).padStart(2, "0")}`,
  unit: "ml",
  sku: "bottle",
  sku_size: 30,
}));

const blank = (code: string) => ({
  consumable_code: code,
  their_code: null,
  unit_price: null,
  gst_percent: 0,
  pack_size: 1,
  minimum_order: 1,
  lead_time_days: null,
});

test("lists each supplier with its terms, and adds one", async ({ page }) => {
  await open(page, { "POST /api/suppliers": json(BOOK) });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Lumina Hair Co" }) });
  await expect(row).toContainText(copy.countryCurrency("China", "USD"));
  await expect(row).toContainText(copy.terms(30));

  await page.getByRole("button", { name: copy.form.addTitle }).click();
  const form = page.getByRole("dialog", { name: copy.form.addTitle });
  await form.getByLabel(copy.form.name, { exact: true }).fill("Kesh Supplies");
  await form.getByLabel(copy.form.gstin).fill("07aabck1234m1z5");
  await form.getByLabel(copy.form.terms).fill("15");
  const sent = posted(page, "/api/suppliers");
  await form.getByRole("button", { name: copy.form.add, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    name: "Kesh Supplies",
    gstin: "07AABCK1234M1Z5",
    country: "IN",
    currency: "INR",
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 15,
    warranty_days: 0,
  });
  await expect(page.getByRole("status").filter({ hasText: copy.added })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test("opens a supplier's own page from its row, its items first, its details beside them", async ({ page }) => {
  await open(page);
  const details = await pageOf(page);
  await expect(page).toHaveURL(new RegExp(`/suppliers/${LUMINA_ID}/items$`));
  await expect(
    page.getByRole("navigation", { name: shell.crumbs }).getByRole("link", { name: copy.title }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(`^${copy.tabs.items}\\s?1$`) })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText(copy.termsFact(copy.terms(30)))).toBeVisible();
  await expect(details.getByRole("heading", { name: copy.details })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Solvent (500 ml)" })).toContainText("USD 12.50 per bottle");
  expect(await axeViolations(page)).toEqual([]);
});

test("changes a supplier's value where it reads, the rest sent as they stand", async ({ page }) => {
  await open(page, { "POST /api/suppliers/{id}": json(BOOK) });
  const record = await pageOf(page);
  await record.getByRole("button", { name: `${EDITING.change} ${copy.rows.terms}` }).click();
  const terms = record.getByRole("textbox", { name: copy.rows.terms });
  await expect(terms).toHaveValue("30");
  await terms.fill("45");
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}`);
  await terms.press("Enter");
  expect((await sent).postDataJSON()).toEqual({
    name: "Lumina Hair Co",
    gstin: null,
    country: "CN",
    currency: "USD",
    contact_name: "Wei Chen",
    contact_phone: null,
    contact_email: null,
    payment_terms_days: 45,
    warranty_days: 90,
  });
});

test("retires a supplier once asked", async ({ page }) => {
  await open(page, { "POST /api/suppliers/{id}/retire": json(BOOK) });
  const record = await pageOf(page);
  await record.getByRole("button", { name: copy.retiring.label("Lumina Hair Co") }).click();
  await expect(record.getByText(copy.retiring.warning("Lumina Hair Co"))).toBeVisible();
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/retire`);
  await record.getByRole("button", { name: copy.retiring.confirm, exact: true }).click();
  await sent;
});

test("adds ten items in one go, each blank figure a badge, and fills one through its Change", async ({ page }) => {
  const added = { ...LUMINA, items: [...LUMINA.items, ...TEN.map((each) => blank(each.code))] };
  const priced = {
    ...added,
    items: added.items.map((item) => (item.consumable_code === "item_01" ? { ...item, unit_price: 900 } : item)),
  };
  const book = { ...BOOK, consumables: [...BOOK.consumables, ...TEN] };
  const kept = keeping(book);
  await open(page, {
    "GET /api/suppliers": kept.read,
    "POST /api/suppliers/{id}/items/add": kept.to({ ...book, suppliers: [added] }),
    "POST /api/suppliers/{id}/items": kept.to({ ...book, suppliers: [priced] }),
  });
  await pageOf(page);
  await page.getByRole("button", { name: copy.item.addItems }).click();
  const picker = page.getByRole("dialog", { name: copy.item.addItemsTo("Lumina Hair Co") });
  await picker.getByRole("searchbox", { name: copy.item.find }).fill("Item");
  await picker.getByRole("checkbox", { name: tables.chooseAll }).check();
  await expect(picker.getByText(tables.chosen(10))).toBeVisible();
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/items/add`);
  await picker.getByRole("button", { name: copy.item.addCount(10) }).click();
  expect((await sent).postDataJSON()).toEqual({ consumable_codes: TEN.map((each) => each.code) });
  await expect(page.getByRole("status").filter({ hasText: copy.item.added(10) })).toBeVisible();
  await expect(page.getByText(copy.item.noPrice, { exact: true })).toHaveCount(10);
  await expect(page.getByText(copy.item.noLead, { exact: true })).toHaveCount(10);

  await page.getByRole("button", { name: "Item 01 (30 ml)" }).click();
  const item = page.getByRole("dialog", { name: "Item 01 (30 ml)" });
  await expect(item.getByText(copy.item.notSet)).toHaveCount(2);
  await item.getByRole("button", { name: `${EDITING.change} ${copy.item.rows.price("bottle", false)}` }).click();
  await item.getByRole("textbox", { name: copy.item.rows.price("bottle", false) }).fill("9");
  const price = posted(page, `/api/suppliers/${LUMINA_ID}/items`);
  await item.getByRole("textbox", { name: copy.item.rows.price("bottle", false) }).press("Enter");
  expect((await price).postDataJSON()).toEqual({ ...blank("item_01"), unit_price: 900 });
  await expect(page.getByText(copy.item.noPrice, { exact: true })).toHaveCount(9);
  expect(await axeViolations(page)).toEqual([]);
});

test("takes the last item off a supplier's list once asked, the list then empty", async ({ page }) => {
  const removing = changedBy(BOOK, { ...BOOK, suppliers: [{ ...LUMINA, items: [] }] });
  await open(page, {
    "GET /api/suppliers": removing.read,
    "POST /api/suppliers/{id}/items/{code}/remove": removing.write,
  });
  await pageOf(page);
  await page.getByRole("button", { name: "Solvent (500 ml)" }).click();
  const item = page.getByRole("dialog", { name: "Solvent (500 ml)" });
  await item.getByRole("button", { name: copy.item.removing.label("Solvent (500 ml)") }).click();
  await expect(item.getByText(copy.item.removeQuestion("Solvent (500 ml)", "Lumina Hair Co"))).toBeVisible();
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/items/solvent/remove`);
  await item.getByRole("button", { name: copy.item.removing.confirm, exact: true }).click();
  await sent;
  await expect(page.getByText(copy.item.none)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Solvent (500 ml)" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(`^${copy.tabs.items}\\s?0$`) })).toBeVisible();
});

test("goes back to the list while Add items sends, the write landing and nothing said on the list", async ({
  page,
}) => {
  const book = { ...BOOK, consumables: [...BOOK.consumables, ...TEN] };
  const added = { ...book, suppliers: [{ ...LUMINA, items: [...LUMINA.items, blank("item_01")] }] };
  let land: () => void = () => undefined;
  const landed = new Promise<void>((resolve) => {
    land = resolve;
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page, {
    "GET /api/suppliers": json(book),
    "POST /api/suppliers/{id}/items/add": async (route) => {
      await landed;
      await json(added)(route);
    },
  });
  await pageOf(page);
  await page.getByRole("button", { name: copy.item.addItems }).click();
  const picker = page.getByRole("dialog", { name: copy.item.addItemsTo("Lumina Hair Co") });
  await picker.getByRole("checkbox", { name: tables.choose("Item 01 (30 ml)") }).check();
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/items/add`);
  await picker.getByRole("button", { name: copy.item.addCount(1) }).click();
  await sent;
  await page.goBack();
  await expect(page.getByRole("heading", { level: 2, name: copy.title, exact: true })).toBeVisible();
  land();
  await page.waitForResponse((response) => response.url().endsWith("/items/add"));
  await expect(page.getByRole("heading", { level: 2, name: copy.title, exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: copy.item.added(1) })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("asks a supplier registered in India what GST each item carries", async ({ page }) => {
  const kesh = {
    ...LUMINA,
    id: KESH_ID,
    name: "Kesh Supplies",
    gstin: "07AABCK1234M1Z5",
    country: "IN",
    currency: "INR",
    items: [{ ...LUMINA.items[0], unit_price: 65_000, gst_percent: 18, pack_size: 1 }],
  };
  await open(page, {
    "GET /api/suppliers": json({ ...BOOK, suppliers: [kesh] }),
    "POST /api/suppliers/{id}/items": json({ ...BOOK, suppliers: [kesh] }),
  });
  await pageOf(page, "Kesh Supplies");
  await page.getByRole("button", { name: "Solvent (500 ml)" }).click();
  const solvent = page.getByRole("dialog", { name: "Solvent (500 ml)" });
  await expect(solvent).toContainText(copy.item.rows.price("bottle", true));
  await solvent.getByRole("button", { name: `${EDITING.change} ${copy.item.gst}` }).click();
  await solvent.getByRole("combobox", { name: copy.item.gst }).selectOption("5");
  const sent = posted(page, `/api/suppliers/${KESH_ID}/items`);
  await solvent.getByRole("button", { name: EDITING.save, exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({ consumable_code: "solvent", unit_price: 65_000, gst_percent: 5 });
});

test("offers New order before the supplier's orders are read, the drawer waiting for them", async ({ page }) => {
  await open(page, { "GET /api/purchase-orders": () => new Promise<void>(() => undefined) });
  await pageOf(page);
  await page.getByRole("button", { name: purchasing.draft.title }).click();
  await expect(page.getByRole("dialog", { name: purchasing.draft.title })).toBeVisible();
});

test("drafts a new order from a supplier's page with that supplier chosen", async ({ page }) => {
  const orders = {
    orders: [],
    suppliers: [
      { id: KESH_ID, name: "Kesh Supplies", currency: "INR", payment_terms_days: 15, items: LUMINA.items },
      { id: LUMINA_ID, name: "Lumina Hair Co", currency: "USD", payment_terms_days: 30, items: LUMINA.items },
    ],
    consumables: [{ code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 500, sku_cost: 4000 }],
    second_approval_above_rupees: 0,
    acts_at: null,
    more: false,
    delivery_places: [
      { id: "central", kind: "warehouse", name: "National warehouse", active: true, delivery_address: null },
    ],
    receipt_checks: [],
    letterhead: null,
  } satisfies OpsReply<"/api/purchase-orders">;
  const order = {
    id: "po-1",
    number: 1,
    supplier_id: LUMINA_ID,
    currency: "USD",
    state: "drafted" as const,
    expected_on: null,
    note: null,
    gst: 0,
    total: 30_000,
    lines: [
      {
        id: "pl-1",
        consumable_code: "solvent",
        quantity: 24,
        sku_size: 500,
        unit_price: 1250,
        gst_percent: 0,
        received: 0,
        hair_system: false,
      },
    ],
    drafted_by: "ops@maneman.in",
    drafted_at: "2026-12-22T06:30:00.000Z",
    approved_by: null,
    approved_by_name: null,
    second_approved_by: null,
    sent_at: null,
    cancel_reason: null,
    needs_second_approval: false,
    custom_order: null,
    receipts: [],
    delivery_place_id: "central",
  };
  const drafting = changedBy(orders, { ...orders, orders: [order] });
  await open(page, { "GET /api/purchase-orders": drafting.read, "POST /api/purchase-orders": drafting.write });
  await pageOf(page);
  await expect(page.getByRole("link", { name: /^Orders\s?0$/ })).toBeVisible();
  await page.getByRole("button", { name: purchasing.draft.title }).click();
  const draft = page.getByRole("dialog", { name: purchasing.draft.title });
  await expect(draft.getByLabel(purchasing.draft.supplier)).toHaveValue(LUMINA_ID);
  await draft.getByRole("button", { name: purchasing.draft.send }).click();
  // The supplier's orders are read again: the tab counts the new one.
  await expect(page.getByRole("link", { name: /^Orders\s?1$/ })).toBeVisible();
});

test("drafts at the price an item was just given on the supplier's page", async ({ page }) => {
  const unpriced = { ...LUMINA, items: LUMINA.items.map((each) => ({ ...each, unit_price: null })) };
  const ordersOf = (items: OpsReply<"/api/purchase-orders">["suppliers"][number]["items"]) =>
    ({
      orders: [],
      suppliers: [{ id: LUMINA_ID, name: "Lumina Hair Co", currency: "USD", payment_terms_days: 30, items }],
      consumables: [{ code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 500, sku_cost: 4000 }],
      second_approval_above_rupees: 0,
      acts_at: null,
      more: false,
      delivery_places: [
        { id: "central", kind: "warehouse", name: "National warehouse", active: true, delivery_address: null },
      ],
      receipt_checks: [],
      letterhead: null,
    }) satisfies OpsReply<"/api/purchase-orders">;
  const orders = keeping(ordersOf(unpriced.items));
  await open(page, {
    "GET /api/suppliers": json({ ...BOOK, suppliers: [unpriced] }),
    "GET /api/purchase-orders": orders.read,
    "POST /api/suppliers/{id}/items": orders.to(ordersOf(LUMINA.items), json(BOOK)),
  });
  await pageOf(page);
  await page.getByRole("button", { name: "Solvent (500 ml)" }).click();
  const item = page.getByRole("dialog", { name: "Solvent (500 ml)" });
  const label = copy.item.rows.price("bottle", false);
  await item.getByRole("button", { name: `${EDITING.change} ${label}` }).click();
  await item.getByRole("textbox", { name: label }).fill("12.5");
  await item.getByRole("textbox", { name: label }).press("Enter");
  await expect(item.getByText(copy.item.notSet)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(item).toHaveCount(0);

  await page.getByRole("button", { name: purchasing.draft.title }).click();
  const draft = page.getByRole("dialog", { name: purchasing.draft.title });
  await expect(draft.getByLabel(purchasing.draft.supplier)).toHaveValue(LUMINA_ID);
  await expect(draft.getByText(purchasing.draft.noItems)).toHaveCount(0);
  await expect(draft.getByText(purchasing.draft.noPrice, { exact: true })).toHaveCount(0);
});

test("keeps a supplier that lists nothing chosen in New order, and says so", async ({ page }) => {
  const bare = { ...LUMINA, items: [] };
  await open(page, { "GET /api/suppliers": json({ ...BOOK, suppliers: [bare] }) });
  await pageOf(page);
  await page.getByRole("button", { name: purchasing.draft.title }).click();
  const draft = page.getByRole("dialog", { name: purchasing.draft.title });
  await expect(draft.getByText(purchasing.draft.noItems)).toBeVisible();
});

const SCORE = {
  supplier_id: LUMINA_ID,
  name: "Lumina Hair Co",
  currency: "USD",
  orders: 2,
  on_time_in_full_percent: 50,
  lead_days: 12,
  promised_days: 10,
  failed_check_percent: 0,
  damaged_percent: 4,
  claims_settled: 3,
  claims_accepted: 1,
  credited: 0,
};

/** Suppliers to compare: one with an item with no price and a late order, one with neither, and one retired. */
const COMPARED = {
  ...BOOK,
  suppliers: [
    { ...LUMINA, items: LUMINA.items.map((item) => ({ ...item, unit_price: null })) },
    { ...LUMINA, id: KESH_ID, name: "Kesh Supplies", country: "IN", currency: "INR", payment_terms_days: 0 },
    {
      ...LUMINA,
      id: "e2e00000-0000-4000-8000-0000000000c3",
      name: "Old Mill Traders",
      retired_at: "2026-01-05T06:00:00Z",
      items: [],
    },
  ],
} satisfies OpsReply<"/api/suppliers">;

/** Lumina's orders: one late, one not sent whose day has passed as well, and one received. */
const ITS_ORDERS = {
  ...PURCHASING,
  orders: (["sent", "drafted", "received"] as const).map((state, at) => ({
    ...ORDER,
    id: `e2e00000-0000-4000-8000-0000000000d${String(at)}`,
    supplier_id: LUMINA_ID,
    state,
    expected_on: "2020-01-06",
  })),
} satisfies OpsReply<"/api/purchase-orders">;

const comparing = {
  "GET /api/suppliers": json(COMPARED),
  "GET /api/purchase-orders": json(ITS_ORDERS),
  "GET /api/supplier-scorecard": json({ suppliers: [SCORE] }),
} satisfies Answers;

test("compares suppliers by what each has open, how it delivered, and what needs something", async ({ page }) => {
  await open(page, comparing);
  const words = purchasing.scorecard;
  const row = page.getByRole("row").filter({ hasText: "Lumina Hair Co" });
  await expect(row.getByRole("cell")).toHaveText([
    `${copy.noPrice(1)}1`,
    `${copy.late(1)}2`,
    words.percent(50),
    words.days(12, 10),
    new RegExp(`^${words.percent(0)}`),
    words.percent(4),
    words.claims(1, 3),
    copy.terms(30),
  ]);
  await expectTableFits(page, page.getByRole("table"), { to: 700 });
  // Narrowed by where they are; those retired sort alone, with no search of their own.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel(copy.columns.country).selectOption(copy.countryCurrency("India", "INR"));
  await expect(row).toHaveCount(0);
  await page.getByRole("heading", { name: copy.retiredTitle }).click();
  await expect(page.getByRole("link", { name: "Old Mill Traders" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: tables.search })).toHaveCount(1);
  // Nothing narrows those retired, so their table starts at its panel's head; once a head has given way, its order.
  const retired = page.getByRole("region", { name: copy.retiredTitle });
  const gap = () =>
    retired.evaluate((panel) => {
      const [head, table] = [panel.querySelector("summary"), panel.querySelector("table")];
      return Math.round((table?.getBoundingClientRect().top ?? 0) - (head?.getBoundingClientRect().bottom ?? 0));
    });
  expect(await gap()).toBe(0);
  await expect(retired.getByLabel(tables.sortBy)).toBeHidden();
  expect(await axeViolations(page)).toEqual([]);
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(retired.getByLabel(tables.sortBy)).toBeVisible();
});

test("says on a phone's row what a supplier needs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, comparing);
  const row = page.getByRole("link", { name: /Lumina Hair Co/ });
  await expect(row).toContainText(`${copy.itemsMeta(1)}, ${copy.noPrice(1)}`);
  await expect(row).toContainText(`${copy.openMeta(2)}, ${copy.late(1)}`);
  await expect(row).toContainText(copy.onTimeMeta(50));
});

test("leaves out the figures that did not come", async ({ page }) => {
  await open(page, {
    ...comparing,
    "GET /api/purchase-orders": fails(503, "unavailable"),
    "GET /api/supplier-scorecard": fails(503, "unavailable"),
  });
  await expect(page.getByRole("columnheader")).toHaveText([
    copy.columns.supplier,
    copy.columns.items,
    copy.columns.terms,
  ]);
});
