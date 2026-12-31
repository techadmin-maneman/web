// Purchasing's book of one drafted order, as its browser tests and its DOM tests share it. Everyone in it is made up.

import type { OpsReply } from "./answer.ts";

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
