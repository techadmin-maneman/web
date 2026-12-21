// A paid custom order's purchase order (docs/decisions/0174-custom-orders.md): the stock code made to its spec, found
// or added as ops add one, then a purchase order of its own to its supplier, one piece at the supplier's price, whose
// line names the custom order, at the GST the supplier charges on what it lists. It is drafted, and approved and sent
// as any order is (./purchase-orders.ts). Drafted once: a second word of the same payment finds the order drafted
// already, and an order cancelled while its stock code was found is not drafted at all.

import { failedUniqueOn } from "../../lib/d1-errors.ts";
import { drawnNumbers, freshNumber } from "../../lib/references.ts";
import { chargesGst } from "../../policy/suppliers.ts";
import { addHairSystem, hairSystemSpecs, matchingCode } from "../inventory/hair-systems.ts";
import type { Written } from "../platform/audit.ts";

type PaidRow = {
  number: number;
  product: string;
  base_width_in: number;
  base_length_in: number;
  colour: string;
  grey_percent: number;
  density_percent: number;
  supplier_id: string;
  currency: string;
  gstin: string | null;
  country: string;
  gst_percent: number;
  supplier_price: number;
  promised_on: string | null;
  po_id: string | null;
};

/**
 * The stock code made exactly to the order's spec: the one ranged already, else one added for it. Where another try
 * added the same spec that moment, it is refused, or its write is, and the code that try added is this order's too.
 */
async function codeFor(db: D1Database, order: PaidRow, written: Written): Promise<string | null> {
  const found = matchingCode(await hairSystemSpecs(db), order);
  if (found !== null) return found;
  try {
    const added = await addHairSystem(
      db,
      {
        product: order.product,
        baseWidthIn: order.base_width_in,
        baseLengthIn: order.base_length_in,
        colour: order.colour,
        greyPercent: order.grey_percent,
        densityPercent: order.density_percent,
        unitCost: 0,
        reorderKit: null,
        reorderCentral: null,
      },
      written,
    );
    if (added.ok) return added.code;
  } catch (error) {
    // A stock code or name another try took first: its spec is this order's.
    if (!failedUniqueOn(error, "consumables")) throw error;
  }
  return matchingCode(await hairSystemSpecs(db), order);
}

/** The paid order's purchase order, drafted where none is yet. Whether the order has one now. */
export async function draftCustomOrderPo(db: D1Database, orderId: string, written: Written): Promise<boolean> {
  const order = await db
    .prepare(
      `SELECT k.number, k.product, k.base_width_in, k.base_length_in, k.colour, k.grey_percent, k.density_percent,
         k.supplier_id, s.currency, s.gstin, s.country, k.supplier_price, k.promised_on, k.po_id,
         COALESCE((SELECT MAX(i.gst_percent) FROM supplier_items i WHERE i.supplier_id = s.id), 0) AS gst_percent
       FROM custom_orders k JOIN suppliers s ON s.id = k.supplier_id WHERE k.id = ?1 AND k.state = 'paid'`,
    )
    .bind(orderId)
    .first<PaidRow>();
  if (order === null) return false;
  if (order.po_id !== null) return true;
  const code = await codeFor(db, order, written);
  if (code === null) return draftedAlready(db, orderId);
  const poId = crypto.randomUUID();
  const at = written.now.toISOString();
  const note = `Custom order CU-${String(order.number).padStart(4, "0")}`;
  const [, , kept] = await db.batch([
    db
      .prepare(
        `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, expected_on, note, drafted_by, drafted_at,
           updated_at)
         SELECT ?1, ${freshNumber("purchase_orders", "?9")}, ?2, ?3, 'drafted', ?4, ?5, ?6, ?7, ?7
         WHERE EXISTS (SELECT 1 FROM custom_orders WHERE id = ?8 AND po_id IS NULL AND state = 'paid')`,
      )
      .bind(
        poId,
        order.supplier_id,
        order.currency,
        order.promised_on,
        note,
        written.actor.id,
        at,
        orderId,
        drawnNumbers(),
      ),
    db
      .prepare(
        `INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price, custom_order_id, gst_percent)
         SELECT ?1, ?2, ?3, 1, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM purchase_orders WHERE id = ?2)`,
      )
      .bind(crypto.randomUUID(), poId, code, order.supplier_price, orderId, chargesGst(order) ? order.gst_percent : 0),
    db
      .prepare(
        `UPDATE custom_orders SET consumable_code = ?2, po_id = ?3, updated_at = ?4
         WHERE id = ?1 AND po_id IS NULL AND state = 'paid' AND EXISTS (SELECT 1 FROM purchase_orders WHERE id = ?3)`,
      )
      .bind(orderId, code, poId, at),
  ]);
  return kept?.meta.changes === 1 || (await draftedAlready(db, orderId));
}

/** Whether another try drafted the order's purchase order first, so it has one all the same. */
async function draftedAlready(db: D1Database, orderId: string): Promise<boolean> {
  const drafted = await db
    .prepare("SELECT po_id FROM custom_orders WHERE id = ?1")
    .bind(orderId)
    .first<string | null>("po_id");
  return drafted !== null;
}
