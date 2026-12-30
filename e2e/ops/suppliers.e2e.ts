// Settings, Suppliers (docs/decisions/0165-suppliers.md): who we buy stock from and on what terms, and what each
// supplies. A row opens its record, where each value changes where it reads (docs/decisions/0212-editing-in-place.md).

import type { Page } from "@playwright/test";
import { three } from "../row-looks.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { answer, changedBy, fails, json, keeping, type Answers, type OpsReply } from "./fixtures.ts";
import { BOOK as PURCHASING, ORDER } from "./purchasing-fixtures.ts";
import { expectBadgeInColumn, expectTableFits } from "./table-fits.ts";
import { settings as settingsCopy } from "../../apps/ops/src/content/settings.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { booksStatus } from "../../apps/ops/src/content/books-status.ts";
import { purchasing } from "../../apps/ops/src/content/purchasing.ts";
import { allBut } from "./fixtures/whoami.ts";
import { shell } from "../../apps/ops/src/content/shell.ts";
import { LIST_TOOLS, SAID, tables } from "../../packages/ui/words.ts";
import { drawerNamed } from "./form-drawer.ts";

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

/** What Lumina lists, as the purchase orders read it: without the supplier's own code, which a line carries. */
const LISTED = [
  {
    consumable_code: "solvent",
    unit_price: 1250,
    gst_percent: 0,
    pack_size: 12,
    minimum_order: 24,
    lead_time_days: 21,
  },
];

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
  const terms = page.getByRole("dialog").getByRole("textbox", { name: copy.rows.terms });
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

test("retires a supplier with one press", async ({ page }) => {
  const retired_at = "2027-09-21T06:00:00.000Z";
  const retired = { ...BOOK, suppliers: [{ ...LUMINA, retired_at }] };
  const retiring = changedBy(BOOK, retired, json({ ...retired, undo: { from: retired_at, was: null } }));
  await open(page, { "GET /api/suppliers": retiring.read, "POST /api/suppliers/{id}/retire": retiring.write });
  const record = await pageOf(page);
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/retire`);
  await record.getByRole("button", { name: copy.retiring.label("Lumina Hair Co") }).click();
  await sent;
  await expect(page.getByRole("status").filter({ hasText: copy.retired })).toBeVisible();
  await expect(page.getByRole("button", { name: SAID.undo, exact: true })).toBeVisible();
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
  const shades = await three(page, picker.locator("tbody tr").first().getByRole("cell").last(), "a ticked item");
  expect(new Set(shades).size, "one shade, under the pointer too").toBe(1);
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/items/add`);
  await picker.getByRole("button", { name: copy.item.addCount(10) }).click();
  expect((await sent).postDataJSON()).toEqual({ consumable_codes: TEN.map((each) => each.code) });
  await expect(page.getByRole("status").filter({ hasText: copy.item.added(10) })).toBeVisible();
  await expect(page.getByText(copy.item.noPrice, { exact: true })).toHaveCount(10);
  await expect(page.getByText(copy.item.noLead, { exact: true })).toHaveCount(10);

  await page.getByRole("button", { name: "Item 01 (30 ml)" }).click();
  const item = await drawerNamed(page, "Item 01 (30 ml)");
  await expect(item.getByText(copy.item.notSet)).toHaveCount(2);
  await item.getByRole("button", { name: `${EDITING.change} ${copy.item.rows.price("bottle", false)}` }).click();
  await item.getByRole("textbox", { name: copy.item.rows.price("bottle", false) }).fill("9");
  const price = posted(page, `/api/suppliers/${LUMINA_ID}/items`);
  await item.getByRole("textbox", { name: copy.item.rows.price("bottle", false) }).press("Enter");
  expect((await price).postDataJSON()).toEqual({ ...blank("item_01"), unit_price: 900 });
  await expect(page.getByText(copy.item.noPrice, { exact: true })).toHaveCount(9);
  expect(await axeViolations(page)).toEqual([]);
});

test("keeps the items ticked as a search hides them, and says how many may be added at once", async ({ page }) => {
  const many = Array.from({ length: 201 }, (_, n) => ({
    ...TEN[0],
    code: `clip_${String(n)}`,
    name: `Clip ${String(n)}`,
  }));
  await open(page, { "GET /api/suppliers": json({ ...BOOK, consumables: [...BOOK.consumables, ...TEN, ...many] }) });
  await pageOf(page);
  await page.getByRole("button", { name: copy.item.addItems }).click();
  const picker = page.getByRole("dialog", { name: copy.item.addItemsTo("Lumina Hair Co") });
  await expect(picker.getByRole("button", { name: copy.item.addItems, exact: true })).toBeDisabled();
  const search = picker.getByRole("searchbox", { name: copy.item.find });
  const all = picker.getByRole("checkbox", { name: tables.chooseAll });
  await search.fill("Item");
  await all.check();
  await search.fill("Nothing by this name");
  await expect(picker.getByText(tables.chosen(10), { exact: true })).toBeVisible();
  await search.fill("Tape");
  await all.check();
  await expect(picker.getByRole("button", { name: copy.item.addCount(11) })).toBeEnabled();
  await search.fill("Item");
  await expect(all).toBeChecked();
  await search.fill("Clip");
  // Fifty at a time: the box takes the rows shown, so it is ticked again once more of them are.
  await all.check();
  for (const to of [100, 150, 200, 201]) {
    await picker.getByRole("button", { name: tables.more }).click();
    const said = picker.getByText(LIST_TOOLS.pages.range(1, to, 201));
    await expect(said).toBeAttached();
    // The way gone, the keyboard is on the line that says so, not lost to the page beneath the drawer.
    if (to === 201) await expect(said).toBeFocused();
    await all.check();
  }
  await expect(picker.getByRole("button", { name: tables.more })).toHaveCount(0);
  // Down to the last of them, the heads are at the very top of what scrolls: no row shows above them.
  await picker.getByRole("row").last().scrollIntoViewIfNeeded();
  const above = await picker
    .getByRole("columnheader")
    .first()
    .evaluate((head) => {
      let scroller = head.parentElement;
      while (scroller !== null && getComputedStyle(scroller).overflowY !== "auto") scroller = scroller.parentElement;
      return head.getBoundingClientRect().top - (scroller?.getBoundingClientRect().top ?? 0);
    });
  expect(Math.abs(above)).toBeLessThanOrEqual(1);
  await expect(picker.getByText(`${tables.chosen(212)} · ${copy.item.atOnce}`, { exact: true })).toBeVisible();
  await expect(picker.getByRole("button", { name: copy.item.addCount(212) })).toBeDisabled();
});

test("asks for no orders, claims or scores of a supplier for a login that may not read them", async ({ page }) => {
  const kept = ["GET /api/purchase-orders", "GET /api/supplier-claims", "GET /api/supplier-scorecard"];
  const asked: string[] = [];
  page.on("request", (request) => {
    const call = `${request.method()} ${new URL(request.url()).pathname}`;
    if (kept.includes(call)) asked.push(call);
  });
  await open(page, { "GET /api/whoami": allBut((call) => kept.includes(call)) });
  await pageOf(page);
  await expect(page.getByRole("button", { name: "Solvent (500 ml)" })).toBeVisible();
  for (const tab of [copy.tabs.orders, copy.tabs.claims]) {
    await expect(page.getByRole("link", { name: new RegExp(`^${tab}`) })).toHaveCount(0);
  }
  expect(asked).toEqual([]);
});

test("gives the way back from a supplier that is not there a finger's height on a phone", async ({ page }) => {
  await answer(page, { "GET /api/suppliers": json(BOOK) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/suppliers/${KESH_ID}`);
  const back = page.getByRole("link", { name: copy.find, exact: true });
  await expect(back).toBeVisible();
  const reach = await back.evaluate((link) => {
    const box = link.getBoundingClientRect();
    const middle = (box.top + box.bottom) / 2;
    const hits = (y: number) => document.elementFromPoint(box.left + 4, y) === link;
    return { above: hits(middle - 21), below: hits(middle + 21) };
  });
  expect(reach).toEqual({ above: true, below: true });
});

test("takes the last item off a supplier's list, and Undo brings it back without its drawer", async ({ page }) => {
  const emptied = { ...BOOK, suppliers: [{ ...LUMINA, items: [] }] };
  const undo_item = { ...LUMINA.items[0], priced_for: { sku: "bottle", sku_size: 500, currency: "USD" } };
  const kept = keeping(BOOK);
  await open(page, {
    "GET /api/suppliers": kept.read,
    "POST /api/suppliers/{id}/items/{code}/remove": kept.to(emptied, json({ ...emptied, undo_item })),
    "POST /api/suppliers/{id}/items": kept.to(BOOK),
  });
  await pageOf(page);
  await page.getByRole("button", { name: "Solvent (500 ml)" }).click();
  const item = page.getByRole("dialog", { name: "Solvent (500 ml)" });
  const sent = posted(page, `/api/suppliers/${LUMINA_ID}/items/solvent/remove`);
  await item.getByRole("button", { name: copy.item.removing.label("Solvent (500 ml)") }).click();
  await sent;
  await expect(page.getByText(copy.item.none)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Solvent (500 ml)" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(`^${copy.tabs.items}\\s?0$`) })).toBeVisible();

  const back = posted(page, `/api/suppliers/${LUMINA_ID}/items`);
  await page.getByRole("button", { name: SAID.undo, exact: true }).click();
  expect((await back).postDataJSON()).toEqual(undo_item);
  await expect(page.getByRole("button", { name: "Solvent (500 ml)" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Solvent (500 ml)" })).toHaveCount(0);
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
  const solvent = await drawerNamed(page, "Solvent (500 ml)");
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
      { id: KESH_ID, name: "Kesh Supplies", currency: "INR", payment_terms_days: 15, items: LISTED },
      { id: LUMINA_ID, name: "Lumina Hair Co", currency: "USD", payment_terms_days: 30, items: LISTED },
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
        their_code: null,
        pack_size: 1,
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
  const orders = keeping(ordersOf(LISTED.map((each) => ({ ...each, unit_price: null }))));
  await open(page, {
    "GET /api/suppliers": json({ ...BOOK, suppliers: [unpriced] }),
    "GET /api/purchase-orders": orders.read,
    "POST /api/suppliers/{id}/items": orders.to(ordersOf(LISTED), json(BOOK)),
  });
  await pageOf(page);
  await page.getByRole("button", { name: "Solvent (500 ml)" }).click();
  const item = await drawerNamed(page, "Solvent (500 ml)");
  const label = copy.item.rows.price("bottle", false);
  await item.getByRole("button", { name: `${EDITING.change} ${label}` }).click();
  await item.getByRole("textbox", { name: label }).fill("12.5");
  await item.getByRole("textbox", { name: label }).press("Enter");
  // Saved: until it is, Escape is not heard, so the answer is never lost.
  await expect(item.getByRole("button", { name: `${EDITING.change} ${label}` })).toBeVisible();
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
  // What each count says stays on one line, its late or unpriced ones with it, and so does its share on time.
  expect(await row.textContent()).toContain(`${copy.itemsMeta(1)},\u00a0${copy.noPrice(1)}`);
  expect(await row.textContent()).toContain(`${copy.openMeta(2)},\u00a0${copy.late(1)}`);
  expect(await row.textContent()).toContain(copy.onTimeMeta(50).replaceAll(" ", "\u00a0"));
  await page.getByRole("heading", { name: copy.retiredTitle }).click();
  const retired = page.getByRole("link", { name: /Old Mill Traders/ });
  await expect(retired).toBeVisible();
  await expect(retired).not.toContainText(copy.itemsMeta(0));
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

test("lists a supplier's claims with In the books a column of its own, narrowed by it", async ({ page }) => {
  const refused = {
    id: "e2e00000-0000-4000-8000-0000000000d1",
    number: 1,
    supplier_id: LUMINA_ID,
    consumable_code: "solvent",
    name: "Solvent",
    quantity: 2,
    reason: "damaged" as const,
    order_number: 3,
    piece_code: null,
    unit_price: 250,
    currency: "USD",
    state: "accepted" as const,
    outcome: "credit" as const,
    credit_amount: 400,
    note: null,
    note_sent: null,
    note_settled: null,
    note_withdrawn: null,
    drafted_at: "2026-09-21T06:30:00.000Z",
    sent_at: "2026-09-22T06:30:00.000Z",
    decided_at: "2026-09-23T06:30:00.000Z",
    photo_id: null,
    failed_points: null,
    books: "refused" as const,
    books_refused: "The bill this credit is applied to is void.",
  };
  const synced = {
    ...refused,
    id: "e2e00000-0000-4000-8000-0000000000d2",
    number: 2,
    books: "applied" as const,
    books_refused: null,
  };
  // The widest a row is: each column at its longest words together.
  const widest = {
    ...refused,
    id: "e2e00000-0000-4000-8000-0000000000d3",
    number: 1003,
    reason: "warranty" as const,
    credit_amount: 1_450_000,
    books: "bill" as const,
    books_refused: null,
  };
  const withdrawn = {
    ...widest,
    id: "e2e00000-0000-4000-8000-0000000000d4",
    number: 1004,
    state: "withdrawn" as const,
    outcome: null,
    credit_amount: null,
    books: "none" as const,
  };
  const read = {
    claims: [refused, synced, widest, withdrawn],
    more: false,
    returns: [],
  } satisfies OpsReply<"/api/supplier-claims">;
  await open(page, { "GET /api/supplier-claims": json(read) });
  await page.goto(`/suppliers/${LUMINA_ID}/claims`);
  const table = page.getByRole("region", { name: copy.tabs.claims }).getByRole("table");
  await expect(table).not.toContainText("is void");
  // Read as cards on a phone, each value says which column's it is; Supplier, the page's own, is none of them.
  await page.setViewportSize({ width: 390, height: 844 });
  const columns = purchasing.claims.columns.filter((_, at) => at !== 1);
  for (const [at, name] of columns.entries()) {
    await expect(table.locator("tbody tr").first().locator(":is(th, td)").nth(at)).toHaveAttribute("data-label", name);
  }
  // The order a claim is from stands under what it is of, however short that is.
  const item = table.locator("tbody tr").first().locator(`td[data-label="${purchasing.claims.columns[2]}"]`);
  await expect(item).toContainText(purchasing.claims.from("PO-0003"));
  const apart = await item.evaluate((cell) => {
    const [words, detail] = [document.createRange(), cell.querySelector("span")];
    if (cell.firstChild !== null) words.selectNode(cell.firstChild);
    return (detail?.getBoundingClientRect().top ?? 0) - words.getBoundingClientRect().bottom;
  });
  expect(apart, "px from the item down to its order").toBeGreaterThanOrEqual(0);
  await expectBadgeInColumn(page, table, purchasing.claims.columns[5], booksStatus.refused);
  await expectTableFits(page, table);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("combobox", { name: purchasing.claims.columns[5] }).selectOption(booksStatus.refused);
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table).toContainText("CL-0001");
  expect(await axeViolations(page)).toEqual([]);
});
