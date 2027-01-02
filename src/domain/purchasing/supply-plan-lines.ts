// The supply plan's lines, decided (docs/decisions/0180-supply-plan.md): each proposal read with its names and the
// figures behind it; approved, at the whole SKUs ops leave it at, which sends its transfer or drafts its order; or
// rejected with why. A line is approved in the batch that makes its move, so it reads approved exactly where one was made,
// whatever answer is lost; one whose move is refused, as stock moved since, stays proposed.

import { auditStatementWhen, type AuditAction } from "../platform/audit.ts";
import { draftOrder } from "./order-drafts.ts";
import type { Answered } from "../inventory/stock.ts";
import { sendStock } from "../inventory/stock-transit.ts";
import { WAREHOUSE } from "../inventory/stock-places.ts";
import type { Written } from "../platform/audit.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";

export interface PlanLine {
  readonly id: string;
  readonly kind: "transfer" | "order";
  readonly code: string;
  readonly name: string;
  /** What one is counted in: strip, ml, sachet. */
  readonly unit: string;
  /** What it is sent and ordered in, and how many units one holds. */
  readonly sku: string;
  readonly skuSize: number;
  readonly city: string | null;
  readonly from: string | null;
  readonly to: string | null;
  /** Whether it goes to a technician's kit, which `to` names by its technician. */
  readonly toKit: boolean;
  readonly supplier: string | null;
  /** An order's price for one SKU as its supplier lists it, before GST, in their currency; null where none is listed. */
  readonly unitPrice: number | null;
  readonly currency: string | null;
  /** In SKUs, as is the quantity approved. */
  readonly proposed: number;
  readonly quantity: number | null;
  /** In units, as are the need and the safety stock. */
  readonly usable: number;
  readonly need: number;
  readonly safety: number;
  readonly state: "proposed" | "approved" | "rejected";
  readonly rejectReason: string | null;
  readonly poNumber: number | null;
}

type LineRow = {
  id: string;
  kind: PlanLine["kind"];
  consumable_code: string;
  name: string;
  unit: string;
  sku: string;
  sku_size: number;
  city: string | null;
  from_name: string | null;
  to_name: string | null;
  to_kind: string | null;
  supplier: string | null;
  unit_price: number | null;
  currency: string | null;
  proposed: number;
  quantity: number | null;
  usable: number;
  need: number;
  safety: number;
  state: PlanLine["state"];
  reject_reason: string | null;
  po_number: number | null;
};

/** How long a decided line stays on the page. */
const DECIDED_SHOWN_DAYS = 7;

/** Every open proposal, the plan's and the evening's kit top-ups, and what was decided in the last week. */
export async function planLines(db: D1Database, now: Date): Promise<PlanLine[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.kind, l.consumable_code, c.name, c.unit, COALESCE(c.sku, c.unit) AS sku, c.sku_size, l.city,
         COALESCE(f.name, ft.name) AS from_name,
         COALESCE(t.name, tt.name) AS to_name, t.kind AS to_kind, s.name AS supplier, s.currency, i.unit_price,
         l.proposed, l.quantity, l.usable, l.need, l.safety, l.state, l.reject_reason, o.number AS po_number
       FROM plan_lines l JOIN consumables c ON c.code = l.consumable_code
       LEFT JOIN stock_places f ON f.id = l.from_place LEFT JOIN stock_places t ON t.id = l.to_place
       -- A kit is named by its technician (./stock-places.ts in inventory).
       LEFT JOIN technicians ft ON ft.id = f.technician_id LEFT JOIN technicians tt ON tt.id = t.technician_id
       LEFT JOIN suppliers s ON s.id = l.supplier_id
       LEFT JOIN supplier_items i ON i.supplier_id = l.supplier_id AND i.consumable_code = l.consumable_code
       LEFT JOIN purchase_orders o ON o.id = l.po_id
       WHERE l.state = 'proposed' OR l.decided_at >= ?1
       ORDER BY l.kind DESC, c.name COLLATE NOCASE, l.city`,
    )
    .bind(new Date(now.getTime() - DECIDED_SHOWN_DAYS * 24 * 60 * 60 * 1000).toISOString())
    .all<LineRow>();
  return results.map((row) => ({
    id: row.id,
    kind: row.kind,
    code: row.consumable_code,
    name: row.name,
    unit: row.unit,
    sku: row.sku,
    skuSize: row.sku_size,
    city: row.city,
    from: row.from_name,
    to: row.to_name,
    toKit: row.to_kind === "kit",
    supplier: row.supplier,
    unitPrice: row.unit_price,
    currency: row.currency,
    proposed: Math.ceil(row.proposed / row.sku_size),
    quantity: row.quantity === null ? null : Math.ceil(row.quantity / row.sku_size),
    usable: row.usable,
    need: row.need,
    safety: row.safety,
    state: row.state,
    rejectReason: row.reject_reason,
    poNumber: row.po_number,
  }));
}

export type Decided =
  { readonly ok: true } | Refusal<"not_found"> | Refusal<"order_state"> | Refusal<"invalid_request">;

/** The record of a line decided, written only where `condition` holds (../platform/audit.ts auditStatementWhen). */
const recorded = (
  db: D1Database,
  entry: { readonly action: AuditAction; readonly id: string; readonly detail: Record<string, string | number> },
  written: Written,
  condition: Parameters<typeof auditStatementWhen>[3],
) =>
  auditStatementWhen(
    db,
    {
      surface: "ops",
      actor: written.actor,
      action: entry.action,
      subject: { kind: "plan_line", id: entry.id },
      requestId: written.requestId,
      detail: entry.detail,
    },
    written.now,
    condition,
  );

async function notProposed(db: D1Database, id: string): Promise<Decided> {
  const exists = await db.prepare("SELECT 1 FROM plan_lines WHERE id = ?1").bind(id).first();
  return exists === null ? refusal("not_found") : refusal("order_state");
}

type ProposedRow = {
  kind: PlanLine["kind"];
  consumable_code: string;
  from_place: string | null;
  to_place: string | null;
  supplier_id: string | null;
  sku_size: number;
};

/** The line as the move it makes answers it: approved with the move, by who made it, at what was moved. */
function approvalOf(
  db: D1Database,
  id: string,
  { skus, ...line }: ProposedRow & { readonly skus: number },
  written: Written,
): Answered {
  const isOrder = line.kind === "order";
  const moves = isOrder ? "purchase_orders" : "stock_transfers";
  return {
    id,
    stands: (bound) => `EXISTS (SELECT 1 FROM plan_lines WHERE id = ${bound} AND state = 'proposed')`,
    settle: (moveId) => [
      db
        .prepare(
          `UPDATE plan_lines SET state = 'approved', decided_by = ?2, decided_at = ?3, quantity = ?4, po_id = ?5
           WHERE id = ?1 AND EXISTS (SELECT 1 FROM ${moves} WHERE id = ?6)`,
        )
        .bind(id, written.actor.id, written.now.toISOString(), skus * line.sku_size, isOrder ? moveId : null, moveId),
      recorded(
        db,
        { action: "plan_line.approve", id, detail: { kind: line.kind, code: line.consumable_code, quantity: skus } },
        written,
        { sql: `EXISTS (SELECT 1 FROM ${moves} WHERE id = ?10)`, binds: [moveId] },
      ),
    ],
  };
}

/** A proposal approved at so many SKUs, in the batch that sends its transfer or drafts its order; or why it was not. */
export async function approvePlanLine(db: D1Database, id: string, skus: number, written: Written): Promise<Decided> {
  const line = await db
    .prepare(
      `SELECT l.kind, l.consumable_code, l.from_place, l.to_place, l.supplier_id, c.sku_size
       FROM plan_lines l JOIN consumables c ON c.code = l.consumable_code WHERE l.id = ?1 AND l.state = 'proposed'`,
    )
    .bind(id)
    .first<ProposedRow>();
  if (line === null) return notProposed(db, id);
  const answers = approvalOf(db, id, { ...line, skus }, written);
  const moved =
    line.kind === "transfer"
      ? await sendStock(
          db,
          {
            answers,
            code: line.consumable_code,
            quantity: skus * line.sku_size,
            from: line.from_place ?? "",
            to: line.to_place ?? "",
            waitForScan: true,
          },
          written,
        )
      : await draftOrder(
          db,
          {
            answers,
            supplierId: line.supplier_id ?? "",
            lines: [{ code: line.consumable_code, quantity: skus }],
            expectedOn: null,
            note: "Drafted by the supply plan",
            deliveryPlaceId: WAREHOUSE,
          },
          written,
        );
  if (moved.ok) return { ok: true };
  // Approved, rejected or replaced since it was read: the stock it found gone may be what the other approval sent.
  const still = await db.prepare("SELECT 1 FROM plan_lines WHERE id = ?1 AND state = 'proposed'").bind(id).first();
  return still === null ? notProposed(db, id) : refusal("invalid_request", moved.fields);
}

/** A proposal rejected, with why, which the plan keeps to learn from. */
export async function rejectPlanLine(db: D1Database, id: string, reason: string, written: Written): Promise<Decided> {
  const [rejected] = await db.batch([
    db
      .prepare(
        `UPDATE plan_lines SET state = 'rejected', reject_reason = ?2, decided_by = ?3, decided_at = ?4
         WHERE id = ?1 AND state = 'proposed'`,
      )
      .bind(id, reason, written.actor.id, written.now.toISOString()),
    recorded(db, { action: "plan_line.reject", id, detail: { reason: reason.slice(0, 40) } }, written, {
      sql: "changes() = 1",
      binds: [],
    }),
  ]);
  return rejected?.meta.changes === 1 ? { ok: true } : notProposed(db, id);
}
