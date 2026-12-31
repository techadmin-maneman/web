// The supply plan's lines, decided (docs/decisions/0180-supply-plan.md): each proposal read with its names and the
// figures behind it; approved, at the whole SKUs ops leave it at, which sends its transfer or drafts its order; or
// rejected with why. Its transfer or order has the line's own ID, so two approvals make one, and one whose answer was
// lost is found. A line is approved only once that is made: whatever fails before leaves it proposed, to approve again.

import { auditStatement, type AuditAction } from "../platform/audit.ts";
import { draftOrder } from "./order-drafts.ts";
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

/** Whether a line's own transfer or order is made, whatever became of the answer. */
const isMade = (line: string) =>
  `(EXISTS (SELECT 1 FROM stock_transfers WHERE id = ${line}.id)
    OR EXISTS (SELECT 1 FROM purchase_orders WHERE id = ${line}.id))`;

/** How long a line being approved is kept from being rejected, or replaced by a new draft. */
const APPROVING_MS = 60_000;

/** A proposal nobody is approving, which may be rejected or replaced; `since` binds `approvingSince`. */
export const openLine = (since: string) =>
  `state = 'proposed' AND (decided_at IS NULL OR decided_at < ${since}) AND NOT ${isMade("plan_lines")}`;
export const approvingSince = (now: Date): string => new Date(now.getTime() - APPROVING_MS).toISOString();

/** How long a decided line stays on the page. */
const DECIDED_SHOWN_DAYS = 7;

/** Every open proposal, the plan's and the evening's kit top-ups, and what was decided in the last week. */
export async function planLines(db: D1Database, now: Date): Promise<PlanLine[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.kind, l.consumable_code, c.name, c.unit, COALESCE(c.sku, c.unit) AS sku, c.sku_size, l.city,
         COALESCE(f.name, ft.name) AS from_name,
         COALESCE(t.name, tt.name) AS to_name, t.kind AS to_kind, s.name AS supplier, s.currency, i.unit_price,
         l.proposed, CASE WHEN l.state = 'proposed' AND NOT ${isMade("l")} THEN NULL ELSE l.quantity END AS quantity,
         l.usable, l.need, l.safety, CASE WHEN ${isMade("l")} THEN 'approved' ELSE l.state END AS state,
         l.reject_reason, o.number AS po_number
       FROM plan_lines l JOIN consumables c ON c.code = l.consumable_code
       LEFT JOIN stock_places f ON f.id = l.from_place LEFT JOIN stock_places t ON t.id = l.to_place
       -- A kit is named by its technician (./stock-places.ts in inventory).
       LEFT JOIN technicians ft ON ft.id = f.technician_id LEFT JOIN technicians tt ON tt.id = t.technician_id
       LEFT JOIN suppliers s ON s.id = l.supplier_id
       LEFT JOIN supplier_items i ON i.supplier_id = l.supplier_id AND i.consumable_code = l.consumable_code
       LEFT JOIN purchase_orders o ON o.id = COALESCE(l.po_id, l.id)
       WHERE (l.state = 'proposed' AND NOT ${isMade("l")}) OR l.decided_at >= ?1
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

const audited = (
  db: D1Database,
  entry: { readonly action: AuditAction; readonly id: string; readonly detail: Record<string, string | number> },
  written: Written,
) =>
  auditStatement(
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
  );

async function notProposed(db: D1Database, id: string): Promise<Decided> {
  const exists = await db.prepare("SELECT 1 FROM plan_lines WHERE id = ?1").bind(id).first();
  return exists === null ? refusal("not_found") : refusal("order_state");
}

type HeldLine = {
  id: string;
  kind: PlanLine["kind"];
  consumable_code: string;
  from_place: string | null;
  to_place: string | null;
  supplier_id: string | null;
  sku_size: number;
};

/** The move an approved line makes: its SKUs sent, or ordered. */
function moveOf(db: D1Database, line: HeldLine, skus: number, written: Written) {
  if (line.kind === "transfer") {
    return sendStock(
      db,
      {
        id: line.id,
        code: line.consumable_code,
        quantity: skus * line.sku_size,
        from: line.from_place ?? "",
        to: line.to_place ?? "",
        waitForScan: true,
      },
      written,
    );
  }
  return draftOrder(
    db,
    {
      id: line.id,
      supplierId: line.supplier_id ?? "",
      lines: [{ code: line.consumable_code, quantity: skus }],
      expectedOn: null,
      note: "Drafted by the supply plan",
      deliveryPlaceId: WAREHOUSE,
    },
    written,
  );
}

/** How many SKUs, and units, the line's transfer or order holds; null where there is none. */
const madeFor = (db: D1Database, line: HeldLine) =>
  db
    .prepare(
      line.kind === "transfer"
        ? "SELECT quantity / ?2 AS skus, quantity AS units FROM stock_transfers WHERE id = ?1"
        : "SELECT quantity AS skus, quantity * sku_size AS units FROM po_lines WHERE po_id = ?1 AND ?2 IS NOT NULL",
    )
    .bind(line.id, line.sku_size)
    .first<{ skus: number; units: number }>();

/** Lets go of a line whose move was refused, unless another approval of it has begun since. */
const letGo = (db: D1Database, id: string, at: string) =>
  db
    .prepare(
      `UPDATE plan_lines SET quantity = NULL, decided_by = NULL, decided_at = NULL
       WHERE id = ?1 AND decided_at = ?2 AND state = 'proposed' AND NOT ${isMade("plan_lines")}`,
    )
    .bind(id, at)
    .run();

/** A proposal approved at so many SKUs: held, its move made, then said to be approved. */
export async function approvePlanLine(db: D1Database, id: string, skus: number, written: Written): Promise<Decided> {
  const at = written.now.toISOString();
  const held = await db
    .prepare(
      `UPDATE plan_lines SET decided_by = ?3, decided_at = ?4,
         quantity = ?2 * (SELECT sku_size FROM consumables WHERE code = plan_lines.consumable_code)
       WHERE id = ?1 AND state = 'proposed'
       RETURNING id, kind, consumable_code, from_place, to_place, supplier_id,
         (SELECT sku_size FROM consumables WHERE code = plan_lines.consumable_code) AS sku_size`,
    )
    .bind(id, skus, written.actor.id, at)
    .first<HeldLine>();
  if (held === null) return notProposed(db, id);
  const [moved] = await Promise.allSettled([moveOf(db, held, skus, written)]);
  const isMoved = moved.status === "fulfilled" && moved.value.ok;
  const made = isMoved ? { skus, units: skus * held.sku_size } : await madeFor(db, held);
  if (made === null) {
    await letGo(db, id, at);
    if (moved.status === "rejected") throw moved.reason;
    return refusal("invalid_request", moved.value.ok ? undefined : moved.value.fields);
  }
  await db.batch([
    db
      .prepare(
        `UPDATE plan_lines SET state = 'approved', reject_reason = NULL, po_id = ?2, quantity = ?3, decided_by = ?4,
           decided_at = ?5
         WHERE id = ?1`,
      )
      .bind(id, held.kind === "order" ? id : null, made.units, written.actor.id, at),
    audited(
      db,
      {
        action: "plan_line.approve",
        id,
        detail: { kind: held.kind, code: held.consumable_code, quantity: made.skus },
      },
      written,
    ),
  ]);
  return { ok: true };
}

/** A proposal rejected, with why, which the plan keeps to learn from. */
export async function rejectPlanLine(db: D1Database, id: string, reason: string, written: Written): Promise<Decided> {
  const [rejected] = await db.batch([
    db
      .prepare(
        `UPDATE plan_lines SET state = 'rejected', reject_reason = ?2, decided_by = ?3, decided_at = ?4
         WHERE id = ?1 AND ${openLine("?5")}`,
      )
      .bind(id, reason, written.actor.id, written.now.toISOString(), approvingSince(written.now)),
  ]);
  if (rejected?.meta.changes !== 1) return notProposed(db, id);
  await audited(db, { action: "plan_line.reject", id, detail: { reason: reason.slice(0, 40) } }, written).run();
  return { ok: true };
}
