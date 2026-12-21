// A custom order paid for, Rs 30,000 to a supplier of our own; and its piece, fitted on a visit. Every name is made up.

import { env } from "cloudflare:workers";
import { AT, nextSerial, writeRow, type RowOf } from "./rows.ts";

const SUPPLIER = "sup-custom-orders";
const HAIR_SYSTEM = "custom_order_piece";

/** The supplier and the stock code every custom order here is made by and to, written once a test. */
async function ready(): Promise<void> {
  const there = await env.DB.prepare("SELECT 1 FROM suppliers WHERE id = ?1").bind(SUPPLIER).first();
  if (there !== null) return;
  const at = { created_at: AT, updated_at: AT };
  const supplier = { id: SUPPLIER, name: "A Supplier", country: "CN", currency: "USD" };
  await writeRow("suppliers", { ...supplier, payment_terms_days: 30, warranty_days: 90, ...at }, {});
  const piece = { code: HAIR_SYSTEM, name: "A made-to-order hair system", unit: "piece", unit_cost: 1_200_000 };
  await writeRow("consumables", { ...piece, ...at }, {});
}

/** A custom order its client has paid for; `razorpay_payment_id` names the payment that paid it. */
export async function aCustomOrder(row: RowOf<"custom_orders"> & { readonly person_id: string }) {
  await ready();
  return writeRow(
    "custom_orders",
    {
      id: crypto.randomUUID(),
      number: nextSerial(),
      product: "essential",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      supplier_id: SUPPLIER,
      supplier_price: 12_000,
      amount: 3_000_000,
      state: "paid",
      raised_by: "test",
      raised_at: AT,
      updated_at: AT,
    },
    row,
  );
}

/** The custom order's piece, fitted on the visit, with its history saying so. */
export async function aFittedPiece(customOrderId: string, appointmentId: string): Promise<void> {
  const id = crypto.randomUUID();
  const serial = nextSerial();
  await writeRow(
    "stock_units",
    {
      id,
      code: `MM-TST-${String(serial).padStart(7, "0")}-K`,
      serial,
      consumable_code: HAIR_SYSTEM,
      state: "fitted",
      custom_order_id: customOrderId,
      appointment_id: appointmentId,
      labelled_at: AT,
      moved_at: AT,
    },
    {},
  );
  await writeRow(
    "stock_unit_events",
    { unit_id: id, at: AT, state: "fitted", appointment_id: appointmentId, actor: "test" },
    {},
  );
}
