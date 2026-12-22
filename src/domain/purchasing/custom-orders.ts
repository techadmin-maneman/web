// Custom orders (docs/decisions/0174-custom-orders.md): a hair system made for one client to their exact spec, where no
// stock code is (./stock-match.ts). Ops raise one from the client's page with its supplier, the supplier's price, what
// the client pays and the date the supplier promised; the client pays it in full by a payment link
// (src/domain/money/custom-order-links.ts); only then is it ordered, on a purchase order of its own (./custom-order-po.ts).
// A client whose first fit is paid pays nothing for it: the order is raised paid, at 0, and ordered at once
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md).

import { tellOfOrder } from "../flows/told.ts";
import { drawnNumbers, freshNumber } from "../../lib/references.ts";
import { latestFits } from "../clients/hair-profiles.ts";
import { auditStatement, auditStatementWhen } from "../platform/audit.ts";
import { MATCHED_FIELDS } from "../inventory/stock-match.ts";
import type { Written } from "../platform/audit.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import { resolveAlertStatement } from "../platform/alerts.ts";
import { PAYMENT_HELD, statusIn, visitOwnPayment } from "../../config/statuses.ts";

/** Where an order stands, as ops and the client read it: its own state, and its purchase order's once paid. */
type CustomOrderStatus = "awaiting_payment" | "paid" | "ordered" | "arrived" | "refunded" | "cancelled";

/** How a paid order was paid: free with the client's fit, through its Razorpay link, or by hand in the way recorded. */
type PaidBy = "free" | "razorpay" | "upi" | "bank_transfer" | "cash";

export interface CustomOrder {
  readonly id: string;
  readonly number: number;
  readonly personId: string;
  readonly product: string;
  readonly baseWidthIn: number;
  readonly baseLengthIn: number;
  readonly colour: string;
  readonly greyPercent: number;
  readonly densityPercent: number;
  readonly note: string | null;
  readonly supplierId: string;
  readonly supplierPrice: number;
  readonly currency: string;
  readonly amount: number;
  readonly promisedOn: string | null;
  readonly status: CustomOrderStatus;
  readonly shortUrl: string | null;
  readonly linkSentAt: string | null;
  /** When the money came: the payment's own time, the day ops gave for one recorded by hand. */
  readonly paidAt: string | null;
  /** Null until it is paid. */
  readonly paidBy: PaidBy | null;
  readonly poNumber: number | null;
  /** Its purchase order's ID, to open it on Purchasing; null until it is paid. */
  readonly poId: string | null;
  /** Where its piece is held once it has arrived, the warehouse or a kit; null before, or once fitted. */
  readonly pieceAt: string | null;
  readonly refundReason: "not_ordered" | "late" | "failed_check" | null;
  readonly raisedAt: string;
  /** Who may still cancel it, as `cancelCustomOrder` holds it; null for nobody. */
  readonly cancelledBy: Canceller | null;
}

/** Care, or, once its purchase order is approved, only whoever may cancel a purchase order. */
type Canceller = "care" | "supply_manager";

type OrderRow = {
  id: string;
  number: number;
  person_id: string;
  product: string;
  base_width_in: number;
  base_length_in: number;
  colour: string;
  grey_percent: number;
  density_percent: number;
  note: string | null;
  supplier_id: string;
  supplier_price: number;
  currency: string;
  amount: number;
  promised_on: string | null;
  state: "awaiting_payment" | "paid" | "cancelled";
  short_url: string | null;
  link_sent_at: string | null;
  paid_at: string | null;
  paid_by: PaidBy | null;
  po_number: number | null;
  po_id: string | null;
  po_state: string | null;
  piece_at: string | null;
  refunded_at: string | null;
  refund_reason: CustomOrder["refundReason"];
  raised_at: string;
};

const ORDER_SQL = `SELECT k.id, k.number, k.person_id, k.product, k.base_width_in, k.base_length_in, k.colour,
    k.grey_percent, k.density_percent, k.note, k.supplier_id, k.supplier_price, s.currency, k.amount,
    k.promised_on, k.state, k.short_url, k.link_sent_at,
    COALESCE((SELECT y.captured_at FROM payments y WHERE y.razorpay_payment_id = k.razorpay_payment_id), k.paid_at)
      AS paid_at,
    CASE WHEN k.amount = 0 THEN 'free' WHEN k.state <> 'paid' THEN NULL
      WHEN k.razorpay_payment_id LIKE 'manual:%'
        THEN (SELECT y.method FROM payments y WHERE y.razorpay_payment_id = k.razorpay_payment_id)
      ELSE 'razorpay' END AS paid_by,
    o.number AS po_number, o.id AS po_id,
    o.state AS po_state, k.refunded_at, k.refund_reason, k.raised_at,
    (SELECT COALESCE(sp.name, t.name, u.place) FROM stock_units u INDEXED BY stock_units_reserved
       LEFT JOIN stock_places sp ON sp.id = u.place LEFT JOIN technicians t ON t.id = u.place
      WHERE u.custom_order_id = k.id AND u.state IN ('held', 'in_transit') LIMIT 1) AS piece_at
  FROM custom_orders k JOIN suppliers s ON s.id = k.supplier_id LEFT JOIN purchase_orders o ON o.id = k.po_id`;

function statusOf(row: OrderRow): CustomOrderStatus {
  if (row.state !== "paid") return row.state;
  if (row.refunded_at !== null) return "refunded";
  if (row.po_state === "received") return "arrived";
  return row.po_state === "sent" || row.po_state === "part_received" ? "ordered" : "paid";
}

/** `cancellableSql`, read from the row: unpaid, or free and not refunded with its purchase order not yet sent. */
function cancellerOf(row: OrderRow): Canceller | null {
  if (row.state === "awaiting_payment") return "care";
  if (row.state !== "paid" || row.amount !== 0 || row.refunded_at !== null) return null;
  if (row.po_state === "approved") return "supply_manager";
  return row.po_state === null || row.po_state === "drafted" ? "care" : null;
}

const orderOf = (row: OrderRow): CustomOrder => ({
  id: row.id,
  number: row.number,
  personId: row.person_id,
  product: row.product,
  baseWidthIn: row.base_width_in,
  baseLengthIn: row.base_length_in,
  colour: row.colour,
  greyPercent: row.grey_percent,
  densityPercent: row.density_percent,
  note: row.note,
  supplierId: row.supplier_id,
  supplierPrice: row.supplier_price,
  currency: row.currency,
  amount: row.amount,
  promisedOn: row.promised_on,
  status: statusOf(row),
  shortUrl: row.short_url,
  linkSentAt: row.link_sent_at,
  paidAt: row.paid_at,
  paidBy: row.paid_by,
  poNumber: row.po_number,
  poId: row.po_id,
  pieceAt: row.piece_at,
  refundReason: row.refund_reason,
  raisedAt: row.raised_at,
  cancelledBy: cancellerOf(row),
});

/** The client's custom orders, newest first. */
export async function customOrdersOf(db: D1Database, personId: string): Promise<CustomOrder[]> {
  const { results } = await db
    .prepare(`${ORDER_SQL} WHERE k.person_id = ?1 ORDER BY k.raised_at DESC, k.rowid DESC`)
    .bind(personId)
    .all<OrderRow>();
  return results.map(orderOf);
}

/** One custom order; null where there is none. */
export async function customOrder(db: D1Database, id: string): Promise<CustomOrder | null> {
  const row = await db.prepare(`${ORDER_SQL} WHERE k.id = ?1`).bind(id).first<OrderRow>();
  return row === null ? null : orderOf(row);
}

export interface NewCustomOrder {
  readonly personId: string;
  readonly supplierId: string;
  readonly supplierPrice: number;
  readonly amount: number;
  readonly promisedOn: string | null;
  readonly note: string | null;
}

/** Whether the client's latest profile holds every part of the spec an order is made to. */
export async function specReady(db: D1Database, personId: string): Promise<boolean> {
  const spec = (await latestFits(db, [personId])).get(personId);
  return spec !== undefined && MATCHED_FIELDS.every((field) => spec[field] !== null);
}

/**
 * When the client's first fit was paid, or null where they have no paid first fit: a first-fit visit not cancelled
 * whose visit payment is held, or a one visit whose fit they paid for in the app
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). A fit waived by a code is not paid, nor is one whose
 * only payment paid an add-on's own link (docs/decisions/0431-add-ons.md).
 */
export async function paidFirstFit(db: D1Database, personId: string): Promise<string | null> {
  return db
    .prepare(
      `SELECT MIN(at) AS at FROM (
         SELECT COALESCE(y.captured_at, y.created_at) AS at FROM appointments a
         JOIN payments y ON y.appointment_id = a.id AND ${visitOwnPayment("y")} AND ${statusIn("y.status", PAYMENT_HELD)}
         WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.status <> 'cancelled' AND a.type = 'first_fit'
         UNION ALL
         SELECT COALESCE(f.paid_at, f.updated_at) FROM appointments a
         JOIN fit_approvals f ON f.appointment_id = a.id AND f.state = 'paid'
         WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.status <> 'cancelled')`,
    )
    .bind(personId)
    .first<string | null>("at");
}

/**
 * A custom order raised to the client's latest profile: awaiting payment, or, for a client with a paid first fit, paid
 * at 0 whatever amount was asked. Refused, naming the field, for a profile missing any part of the spec, a supplier
 * retired or gone, or an amount of 0 for a client who pays.
 */
export async function raiseCustomOrder(
  db: D1Database,
  raised: NewCustomOrder,
  written: Written,
): Promise<{ readonly ok: true; readonly id: string; readonly free: boolean } | Refusal<"invalid_request">> {
  const spec = (await latestFits(db, [raised.personId])).get(raised.personId);
  if (spec === undefined || MATCHED_FIELDS.some((field) => spec[field] === null))
    return refusal("invalid_request", ["profile"]);
  const supplier = await db
    .prepare("SELECT 1 FROM suppliers WHERE id = ?1 AND retired_at IS NULL")
    .bind(raised.supplierId)
    .first();
  if (supplier === null) return refusal("invalid_request", ["supplier_id"]);
  const free = (await paidFirstFit(db, raised.personId)) !== null;
  if (!free && raised.amount === 0) return refusal("invalid_request", ["amount"]);
  const amount = free ? 0 : raised.amount;
  const id = crypto.randomUUID();
  const at = written.now.toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO custom_orders (id, number, person_id, product, base_width_in, base_length_in, colour, grey_percent,
           density_percent, note, supplier_id, supplier_price, amount, promised_on, state, paid_at, raised_by,
           raised_at, updated_at)
         SELECT ?1, ${freshNumber("custom_orders", "?16")}, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13,
           ?17, CASE WHEN ?17 = 'paid' THEN ?15 END, ?14, ?15, ?15`,
      )
      .bind(
        id,
        raised.personId,
        spec.product,
        spec.base_width_in,
        spec.base_length_in,
        spec.colour,
        spec.grey_percent,
        spec.density_percent,
        raised.note,
        raised.supplierId,
        raised.supplierPrice,
        amount,
        raised.promisedOn,
        written.actor.id,
        at,
        drawnNumbers(),
        free ? "paid" : "awaiting_payment",
      ),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: written.actor,
        action: "custom_order.raise",
        subject: { kind: "client", id: raised.personId },
        requestId: written.requestId,
        detail: { custom_order: id, amount, free },
      },
      written.now,
    ),
  ]);
  return { ok: true, id, free };
}

/**
 * Whether the order may still be cancelled: one not yet paid, or a free one whose purchase order is in one of `states`,
 * as it then cost nothing and nothing is ordered. A paid one is refunded instead, never cancelled.
 */
const cancellableSql = (states: string): string => `(k.state = 'awaiting_payment'
  OR (k.state = 'paid' AND k.amount = 0 AND k.refunded_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM purchase_orders o WHERE o.id = k.po_id AND o.state NOT IN (${states}))))`;

/**
 * A custom order cancelled where it still may be, and a free one's purchase order with it: a draft by Care, one approved
 * only by whoever may cancel a purchase order. Whether it was.
 */
export async function cancelCustomOrder(db: D1Database, id: string, by: Canceller, written: Written): Promise<boolean> {
  const states = by === "supply_manager" ? "'drafted', 'approved'" : "'drafted'";
  const at = written.now.toISOString();
  const [cancelled] = await db.batch([
    db
      .prepare(
        `UPDATE custom_orders AS k SET state = 'cancelled', updated_at = ?2 WHERE k.id = ?1 AND ${cancellableSql(states)}`,
      )
      .bind(id, at),
    tellOfOrder(db, id, at),
    db
      .prepare(
        `UPDATE purchase_orders SET state = 'cancelled', cancelled_by = ?3, cancelled_at = ?2, cancel_reason =
             (SELECT printf('CU-%04d cancelled before it was sent', number) FROM custom_orders WHERE id = ?1),
           updated_at = ?2
         WHERE id = (SELECT po_id FROM custom_orders WHERE id = ?1 AND state = 'cancelled' AND updated_at = ?2)
           AND state IN (${states})`,
      )
      .bind(id, at, written.actor.id),
    auditStatementWhen(
      db,
      {
        surface: "ops",
        actor: written.actor,
        action: "custom_order.cancel",
        subject: { kind: "custom_order", id },
        requestId: written.requestId,
      },
      written.now,
      {
        sql: "EXISTS (SELECT 1 FROM custom_orders WHERE id = ?10 AND state = 'cancelled' AND updated_at = ?11)",
        binds: [id, at],
      },
    ),
  ]);
  if (cancelled?.meta.changes !== 1) return false;
  // A link that could not be made is no longer owed.
  await resolveAlertStatement(db, `custom_order_link:${id}`, written.now).run();
  return true;
}

/**
 * The pieces a kit holds reserved to another client's custom order than the visit's, by label, each with its stock
 * code: the piece step never offers them (docs/decisions/0175-custom-pieces-reserved.md).
 */
export async function reservedForOthers(
  db: D1Database,
  kit: string,
  appointmentId: string,
): Promise<Map<string, string>> {
  const { results } = await db
    .prepare(
      `SELECT u.code, u.consumable_code FROM stock_units u JOIN custom_orders k ON k.id = u.custom_order_id
       WHERE u.place = ?1 AND u.state = 'held' AND u.custom_order_id IS NOT NULL
         AND k.person_id IS NOT (SELECT person_id FROM appointments WHERE id = ?2)`,
    )
    .bind(kit, appointmentId)
    .all<{ code: string; consumable_code: string }>();
  return new Map(results.map((row) => [row.code, row.consumable_code]));
}
