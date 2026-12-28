// Operations · Purchasing, where an order is delivered (docs/decisions/0155-the-stock-place-tree.md point 5): a new
// order's Delivered to with the address it will print, an opened order's changed where it reads, and the words for an
// order refused for a place with no address or an item with no price.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, changedBy, fails, json, type Answers, type OpsReply } from "./fixtures.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";

const GURGAON_ROOM = "e2e00000-0000-4000-8000-0000000000aa";
const NOIDA_ROOM = "e2e00000-0000-4000-8000-0000000000ab";

const ORDER = {
  id: "po-1",
  number: 7,
  supplier_id: "sup-1",
  currency: "INR",
  state: "drafted" as const,
  expected_on: "2026-10-15",
  note: null,
  gst: 38_880,
  total: 254_880,
  lines: [
    {
      id: "pl-1",
      consumable_code: "solvent",
      quantity: 48,
      sku_size: 500,
      unit_price: 4500,
      gst_percent: 18,
      received: 0,
      hair_system: false,
      their_code: "KS-SOL-500",
      pack_size: 12,
    },
  ],
  drafted_by: "ops@maneman.in",
  drafted_at: "2026-09-21T06:30:00.000Z",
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

const BOOK = {
  orders: [ORDER],
  suppliers: [
    {
      id: "sup-1",
      name: "Kesh Supplies",
      currency: "INR",
      payment_terms_days: 30,
      items: [
        {
          consumable_code: "solvent",
          unit_price: 4500,
          gst_percent: 18,
          pack_size: 12,
          minimum_order: 24,
          lead_time_days: 7,
        },
      ],
    },
  ],
  consumables: [{ code: "solvent", name: "Solvent", unit: "ml", sku: "bottle", sku_size: 500, sku_cost: 4000 }],
  second_approval_above_rupees: 0,
  acts_at: null,
  more: false,
  delivery_places: [
    { id: "central", kind: "warehouse", name: "National warehouse", active: true, delivery_address: null },
    {
      id: GURGAON_ROOM,
      kind: "stockroom",
      name: "Gurgaon stockroom",
      active: true,
      delivery_address: "Unit 4, Sector 44\nGurgaon 122003",
    },
    { id: NOIDA_ROOM, kind: "stockroom", name: "Noida stockroom", active: true, delivery_address: null },
  ],
  receipt_checks: [],
  letterhead: {
    legal_name: "Mane Man Private Limited",
    registered_office: "Plot 12, Okhla Phase II\nNew Delhi 110020",
    cin: "U74999DL2026PTC123456",
    gstin: "06AABCM1234A1Z5",
    deliver_to: "Warehouse 4, Sector 37\nGurgaon 122001",
  },
} satisfies OpsReply<"/api/purchase-orders">;

async function open(page: Page, extra: Answers): Promise<void> {
  await answer(page, {
    "GET /api/purchase-orders": json(BOOK),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    ...extra,
  });
  await page.goto("/purchasing");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

async function newOrder(page: Page) {
  await page.getByRole("button", { name: copy.draft.title }).click();
  await expect(page.getByRole("dialog", { name: copy.draft.title })).toBeVisible();
  // Named for the value being changed while its step is open.
  return page.getByRole("dialog");
}

async function openedOrder(page: Page) {
  await page.getByRole("button", { name: copy.open("PO-0007") }).click();
  return page.getByRole("region", { name: "PO-0007 · Kesh Supplies" });
}

test("delivers a new order where it is picked, its address beneath, and names a place with none", async ({ page }) => {
  await open(page, { "POST /api/purchase-orders": fails(400, "invalid_request", ["delivery_place_id"]) });
  const draft = await newOrder(page);
  const place = draft.getByLabel(copy.draft.deliveredTo);
  await expect(place).toHaveValue("central");
  await expect(draft).toContainText("Warehouse 4, Sector 37");
  await place.selectOption(GURGAON_ROOM);
  await expect(draft).toContainText("Unit 4, Sector 44");
  await place.selectOption(NOIDA_ROOM);
  await expect(draft).toContainText(copy.draft.notSet);
  const sent = posted(page, "/api/purchase-orders");
  await draft.getByRole("button", { name: copy.draft.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ delivery_place_id: NOIDA_ROOM });
  await expect(draft).toContainText(copy.draft.noAddress("Noida stockroom"));
});

test("names the item an order is refused for, its supplier having given no price", async ({ page }) => {
  const suppliers = BOOK.suppliers.map((each) => ({
    ...each,
    items: each.items.map((item) => ({ ...item, unit_price: null })),
  }));
  await open(page, {
    "GET /api/purchase-orders": json({ ...BOOK, suppliers }),
    "POST /api/purchase-orders": fails(400, "invalid_request", ["lines.0.unit_price"]),
  });
  const draft = await newOrder(page);
  await expect(draft).toContainText(copy.draft.noPrice);
  await draft.getByRole("button", { name: copy.draft.send }).click();
  await expect(draft).toContainText(copy.draft.unpriced("Solvent (500 ml)", "Kesh Supplies"));
});

test("changes where an opened order is delivered, the change kept once read again", async ({ page }) => {
  const moving = changedBy(BOOK, { ...BOOK, orders: [{ ...ORDER, delivery_place_id: GURGAON_ROOM }] });
  await open(page, { "GET /api/purchase-orders": moving.read, "POST /api/purchase-orders/{id}/place": moving.write });
  const panel = await openedOrder(page);
  await expect(panel).toContainText("National warehouse");
  await panel.getByRole("button", { name: `${EDITING.change} ${copy.draft.deliveredTo}` }).click();
  await panel.getByRole("combobox", { name: copy.draft.deliveredTo }).selectOption(GURGAON_ROOM);
  const sent = posted(page, "/api/purchase-orders/po-1/place");
  await panel.getByRole("button", { name: EDITING.save, exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ delivery_place_id: GURGAON_ROOM });
  await expect(panel).toContainText("Gurgaon stockroom");
});

test("says only an Operations manager may move an order once it is approved", async ({ page }) => {
  const approved = {
    ...ORDER,
    state: "approved" as const,
    approved_by: "ops@maneman.in",
    approved_by_name: "ops@maneman.in",
  };
  await open(page, {
    "GET /api/purchase-orders": json({ ...BOOK, orders: [approved] }),
    "POST /api/purchase-orders/{id}/place": fails(403, "not_permitted"),
  });
  const panel = await openedOrder(page);
  await panel.getByRole("button", { name: `${EDITING.change} ${copy.draft.deliveredTo}` }).click();
  await panel.getByRole("combobox", { name: copy.draft.deliveredTo }).selectOption(GURGAON_ROOM);
  await panel.getByRole("button", { name: EDITING.save, exact: true }).click();
  await expect(panel).toContainText(copy.draft.approvedOnly);
});

test("prints the supplier's codes and packs for a city login, sent no price list", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  const suppliers = BOOK.suppliers.map((supplier) => ({ ...supplier, items: [] }));
  const orders = [{ ...ORDER, approved_by: "ops@maneman.in", approved_by_name: "Ops desk" }];
  await open(page, { "GET /api/purchase-orders": json({ ...BOOK, orders, suppliers }) });
  const panel = await openedOrder(page);
  await panel.getByRole("button", { name: copy.order.print }).click();
  const sheet = page.locator("#order-sheet");
  await expect(sheet).toContainText("KS-SOL-500");
  await expect(sheet).toContainText(copy.sheet.quantity(ORDER.lines[0]?.quantity ?? 0, "bottle", 12));
});

test("prints a stockroom's own address on an order delivered there, not the warehouse's", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  const order = {
    ...ORDER,
    approved_by: "ops@maneman.in",
    approved_by_name: "Ops desk",
    delivery_place_id: GURGAON_ROOM,
  };
  await open(page, { "GET /api/purchase-orders": json({ ...BOOK, orders: [order] }) });
  const panel = await openedOrder(page);
  await panel.getByRole("button", { name: copy.order.print }).click();
  const sheet = page.locator("#order-sheet");
  await expect(sheet).toContainText(`${copy.sheet.deliverTo}: Unit 4, Sector 44`);
  await expect(sheet).not.toContainText("Warehouse 4, Sector 37");
});
