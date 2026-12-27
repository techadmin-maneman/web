// Operations · Purchasing's book of one drafted order, and the page opened on it, as its browser tests share them.

import type { Page } from "@playwright/test";
import { expect } from "../support.ts";
import { answer, json, type Answers, type OpsReply } from "./fixtures.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";

export const ORDER = {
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
  needs_second_approval: true,
  custom_order: null,
  receipts: [],
  delivery_place_id: "central",
};

export const BOOK = {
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
  ],
  receipt_checks: [
    { id: "base_size", name: "Base size" },
    { id: "colour", name: "Colour against the ring" },
    { id: "density", name: "Hair density" },
    { id: "lace_knots", name: "Lace and knots" },
    { id: "label", name: "Label" },
  ],
  letterhead: null,
} satisfies OpsReply<"/api/purchase-orders">;

export async function open(page: Page, extra: Answers = {}): Promise<void> {
  await answer(page, {
    "GET /api/purchase-orders": json(BOOK),
    "GET /api/supplier-claims": json({ claims: [], more: false, returns: [] }),
    ...extra,
  });
  await page.goto("/purchasing");
  await expect(page.getByRole("heading", { level: 1, name: copy.title })).toBeVisible();
}

export const posted = (page: Page, path: string) =>
  page.waitForRequest((request) => request.url().endsWith(path) && request.method() === "POST");

/** Everything the page has sent since: nothing, while a form still lacks something. */
export function sends(page: Page): readonly string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") urls.push(request.url());
  });
  return urls;
}

/** The form that drafts an order, opened from the page's head. */
export async function newOrder(page: Page) {
  await page.getByRole("button", { name: copy.draft.title }).click();
  return page.getByRole("dialog", { name: copy.draft.title });
}
