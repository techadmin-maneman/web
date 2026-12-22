// Purchase orders (docs/decisions/0166-purchase-orders.md): drafted from a supplier's list, each line in SKUs at the
// price and GST the supplier lists them at (docs/decisions/0372-skus-and-supplier-gst.md); approved by an Operations
// manager, and by a second one above the amount ops set or in another currency (src/policy/purchasing.ts); marked sent
// once ops have sent it; or cancelled before anything arrives. Receipts move it on from sent
// (src/domain/purchasing/receipts.ts), and one part received may be closed short.
//
// Each change is a conditional write with its audit entry, so two managers approving at once approve once.

import { gstOn } from "../../config/gst.ts";
import { failedNotNullOn } from "../../lib/d1-errors.ts";
import { drawnNumbers, freshNumber } from "../../lib/references.ts";
import type { Rows } from "../../lib/rows.ts";
import { EVERYWHERE, type PlacesReached } from "../../policy/access.ts";
import { needsSecondApproval, ownApprovalNeedsSecond, CANCELLABLE, type PoState } from "../../policy/purchasing.ts";
import { auditStatement, auditStatementWhen, type AuditAction, type Written, opsEntry } from "../platform/audit.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import { chargesGst } from "../../policy/suppliers.ts";
import { reachBinding, withinReach } from "../clients/places.ts";
import { placeById, type Place } from "../inventory/stock-places.ts";

interface PoLine {
  readonly id: string;
  readonly code: string;
  /** In SKUs, as is what is received of it. */
  readonly quantity: number;
  /** How many of the stock code's units one SKU held when it was drafted. */
  readonly skuSize: number;
  /** One SKU's, before GST. */
  readonly unitPrice: number;
  readonly gstPercent: number;
  readonly received: number;
  /** A hair system, whose pieces are checked against ops' points as they arrive. */
  readonly hairSystem: boolean;
}

export interface PurchaseOrder {
  readonly id: string;
  readonly number: number;
  readonly supplierId: string;
  readonly currency: string;
  readonly state: PoState;
  readonly expectedOn: string | null;
  readonly note: string | null;
  /** The warehouse, hub or stockroom it is delivered to and received at. */
  readonly deliveryPlaceId: Place;
  /** The GST in the total. */
  readonly gst: number;
  readonly total: number;
  readonly lines: readonly PoLine[];
  readonly draftedBy: string;
  readonly draftedAt: string;
  readonly approvedBy: string | null;
  /** Who approved it, as the printed order names them. */
  readonly approverName: string | null;
  readonly secondApprovedBy: string | null;
  readonly sentAt: string | null;
  readonly cancelReason: string | null;
  /** The custom order it was drafted for, with its client (none once erased); null for an order of stock. */
  readonly customOrder: CustomOrderOf | null;
}

/** A custom order a purchase order was drafted for (./custom-order-po.ts). */
export interface CustomOrderOf {
  readonly id: string;
  readonly number: number;
  /** The client, null with their name for a reader who may not see them. */
  readonly personId: string | null;
  readonly personName: string | null;
}

type OrderRow = {
  id: string;
  number: number;
  supplier_id: string;
  currency: string;
  state: PoState;
  expected_on: string | null;
  note: string | null;
  delivery_place_id: string;
  drafted_by: string;
  drafted_at: string;
  approved_by: string | null;
  approver_name: string | null;
  second_approved_by: string | null;
  sent_at: string | null;
  cancel_reason: string | null;
  custom_order: string | null;
};

type LineRow = {
  id: string;
  po_id: string;
  consumable_code: string;
  quantity: number;
  sku_size: number;
  unit_price: number;
  gst_percent: number;
  received_quantity: number;
  hair_system: number;
};

/** How many orders the page lists, the open first: past these it says the list is not whole, and adds nothing up. */
export const ORDERS_SHOWN = 500;

// The approver as a printed order names them: a service token by its label on the Staff list, a person by their email.
// A custom order's client is read only within the reach bound at `clients` (reachBinding).
const orderColumns = (clients: string) => `id, number, supplier_id, currency, state, expected_on, note,
  COALESCE(delivery_place_id, 'central') AS delivery_place_id, drafted_by, drafted_at, approved_by,
  COALESCE((SELECT label FROM staff_service_tokens WHERE client_id = approved_by), approved_by) AS approver_name,
  second_approved_by, sent_at, cancel_reason,
  (SELECT json_object('id', k.id, 'number', k.number,
      'person_id', CASE WHEN ${withinReach("client", "pe", clients)} THEN k.person_id END,
      'person_name', CASE WHEN pe.erased_at IS NULL AND ${withinReach("client", "pe", clients)} THEN pe.name END)
    FROM po_lines l JOIN custom_orders k ON k.id = l.custom_order_id JOIN people pe ON pe.id = k.person_id
    WHERE l.po_id = purchase_orders.id AND l.custom_order_id IS NOT NULL LIMIT 1) AS custom_order`;

/** The custom order an order's row names, as SQLite wrote it. */
function customOrderOf(written: string | null): CustomOrderOf | null {
  if (written === null) return null;
  const read = JSON.parse(written) as {
    id: string;
    number: number;
    person_id: string | null;
    person_name: string | null;
  };
  return { id: read.id, number: read.number, personId: read.person_id, personName: read.person_name };
}

/** Each order read with its lines. */
async function withLines(db: D1Database, rows: readonly OrderRow[]): Promise<PurchaseOrder[]> {
  const lines = await db
    .prepare(
      `SELECT id, po_id, consumable_code, quantity, sku_size, unit_price, gst_percent, received_quantity,
         EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = po_lines.consumable_code) AS hair_system
       FROM po_lines WHERE po_id IN (SELECT value FROM json_each(?1)) ORDER BY rowid`,
    )
    .bind(JSON.stringify(rows.map((row) => row.id)))
    .all<LineRow>();
  return rows.map((row) => {
    const own = lines.results
      .filter((line) => line.po_id === row.id)
      .map((line) => ({
        id: line.id,
        code: line.consumable_code,
        quantity: line.quantity,
        skuSize: line.sku_size,
        unitPrice: line.unit_price,
        gstPercent: line.gst_percent,
        received: line.received_quantity,
        hairSystem: line.hair_system === 1,
      }));
    const gst = own.reduce((sum, line) => sum + gstOn(line.quantity * line.unitPrice, line.gstPercent), 0);
    return {
      id: row.id,
      number: row.number,
      supplierId: row.supplier_id,
      currency: row.currency,
      state: row.state,
      expectedOn: row.expected_on,
      note: row.note,
      deliveryPlaceId: row.delivery_place_id,
      gst,
      total: own.reduce((sum, line) => sum + line.quantity * line.unitPrice, gst),
      lines: own,
      draftedBy: row.drafted_by,
      draftedAt: row.drafted_at,
      approvedBy: row.approved_by,
      approverName: row.approver_name,
      secondApprovedBy: row.second_approved_by,
      sentAt: row.sent_at,
      cancelReason: row.cancel_reason,
      customOrder: customOrderOf(row.custom_order),
    };
  });
}

/** What a list of orders, or of claims, is narrowed to: one supplier's, or the one a link names. */
export interface Only {
  readonly supplierId?: string | undefined;
  readonly id?: string | undefined;
}

/**
 * Every open order, then the latest settled, newest first, of those delivered to a place within reach (null for every
 * place) and, where `only` names one, placed with that supplier or that one order; `more` where settled ones are left
 * out. A custom order's client is named only where `clients` reaches them.
 */
export async function purchaseOrders(
  db: D1Database,
  within: ReadonlySet<Place> | null,
  clients: PlacesReached,
  only: Only = {},
): Promise<{ readonly orders: readonly PurchaseOrder[]; readonly more: boolean }> {
  const { results } = await db
    .prepare(
      `SELECT ${orderColumns("?4")}
       FROM purchase_orders
       WHERE (?2 IS NULL OR COALESCE(delivery_place_id, 'central') IN (SELECT value FROM json_each(?2)))
         AND (?3 IS NULL OR supplier_id = ?3) AND (?5 IS NULL OR id = ?5)
       ORDER BY state IN ('received', 'closed', 'cancelled'), drafted_at DESC, rowid DESC LIMIT ?1`,
    )
    .bind(
      ORDERS_SHOWN + 1,
      within === null ? null : JSON.stringify([...within]),
      only.supplierId ?? null,
      reachBinding(clients),
      only.id ?? null,
    )
    .all<OrderRow>();
  return { orders: await withLines(db, results.slice(0, ORDERS_SHOWN)), more: results.length > ORDERS_SHOWN };
}

/** One order with its lines; null for none. */
export async function purchaseOrder(db: D1Database, id: string): Promise<PurchaseOrder | null> {
  const row = await db
    .prepare(`SELECT ${orderColumns("?2")} FROM purchase_orders WHERE id = ?1`)
    .bind(id, reachBinding(EVERYWHERE))
    .first<OrderRow>();
  return row === null ? null : ((await withLines(db, [row]))[0] ?? null);
}

const entry = (written: Written, action: AuditAction, id: string, detail: Record<string, string | number> = {}) =>
  opsEntry(written, action, { kind: "purchase_order", id }, detail);

type Refused = Refusal<"invalid_request">;

/** Whether an order may be delivered to the place: the warehouse, or an open hub or stockroom with an address. */
async function deliverable(db: D1Database, id: Place): Promise<boolean> {
  const place = await placeById(db, id);
  if (!place?.active) return false;
  return place.kind === "warehouse" || (place.kind !== "kit" && place.deliveryAddress !== null);
}

/**
 * `deliverable` as a write reads it as it writes: the place `param` names is still open and addressed. A draft or a
 * move holds to it, so a place closed or emptied of its address after `deliverable` read it takes no order.
 */
const stillDeliverable = (param: string) =>
  `EXISTS (SELECT 1 FROM stock_places WHERE id = ${param} AND active = 1
     AND (kind = 'warehouse' OR (kind <> 'kit' AND delivery_address IS NOT NULL)))`;

type ListedRow = Pick<Rows["supplier_items"], "consumable_code" | "unit_price" | "gst_percent" | "minimum_order"> &
  Pick<Rows["consumables"], "sku_size">;

/**
 * A new order to an active supplier, each line of a stock code it lists, in SKUs, at its listed price and GST, of at
 * least its minimum order, delivered to a place it may be (`deliverable`). Refused, naming the field, otherwise; a line
 * whose item has no price yet as its `lines.<n>.unit_price`.
 */
export async function draftOrder(
  db: D1Database,
  draft: {
    readonly supplierId: string;
    readonly lines: readonly { readonly code: string; readonly quantity: number }[];
    readonly expectedOn: string | null;
    readonly note: string | null;
    readonly deliveryPlaceId: Place;
  },
  written: Written,
): Promise<{ readonly ok: true; readonly id: string } | Refused> {
  const supplier = await db
    .prepare("SELECT currency, gstin, country FROM suppliers WHERE id = ?1 AND retired_at IS NULL")
    .bind(draft.supplierId)
    .first<Pick<Rows["suppliers"], "currency" | "gstin" | "country">>();
  if (supplier === null) return refusal("invalid_request", ["supplier_id"]);
  const { results: listed } = await db
    .prepare(
      `SELECT i.consumable_code, i.unit_price, i.gst_percent, i.minimum_order, c.sku_size
       FROM supplier_items i JOIN consumables c ON c.code = i.consumable_code WHERE i.supplier_id = ?1`,
    )
    .bind(draft.supplierId)
    .all<ListedRow>();
  const priced = draft.lines.map((line) => ({ line, item: listed.find((each) => each.consumable_code === line.code) }));
  const refused = priced.findIndex(({ line, item }) => item === undefined || line.quantity < item.minimum_order);
  if (refused >= 0) return refusal("invalid_request", [`lines.${String(refused)}`]);
  const unpriced = priced.findIndex(({ item }) => item?.unit_price === null);
  if (unpriced >= 0) return refusal("invalid_request", [`lines.${String(unpriced)}.unit_price`]);
  if (new Set(draft.lines.map((line) => line.code)).size !== draft.lines.length)
    return refusal("invalid_request", ["lines"]);
  if (!(await deliverable(db, draft.deliveryPlaceId))) return refusal("invalid_request", ["delivery_place_id"]);

  const id = crypto.randomUUID();
  const at = written.now.toISOString();
  try {
    await db.batch(draftStatements(db, { id, at, draft, supplier, priced }, written));
  } catch (error) {
    // The place was closed or emptied of its address after `deliverable` read it: the order's supplier was left
    // unset, which fails the batch whole, and nothing is written.
    if (failedNotNullOn(error, "purchase_orders.supplier_id")) return refusal("invalid_request", ["delivery_place_id"]);
    throw error;
  }
  return { ok: true, id };
}

/** A draft's writes: its audit, the order, to a place still deliverable as it is written, and its lines. */
function draftStatements(
  db: D1Database,
  made: {
    readonly id: string;
    readonly at: string;
    readonly draft: Parameters<typeof draftOrder>[1];
    readonly supplier: Pick<Rows["suppliers"], "currency" | "gstin" | "country">;
    readonly priced: readonly {
      readonly line: { readonly code: string; readonly quantity: number };
      readonly item: ListedRow | undefined;
    }[];
  },
  written: Written,
): D1PreparedStatement[] {
  const { id, at, draft, supplier, priced } = made;
  return [
    auditStatement(db, entry(written, "purchase_order.draft", id, { lines: draft.lines.length }), written.now),
    db
      .prepare(
        `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, expected_on, note, drafted_by, drafted_at,
           updated_at, delivery_place_id)
         SELECT ?1, ${freshNumber("purchase_orders", "?8")}, CASE WHEN ${stillDeliverable("?9")} THEN ?2 END, ?3,
           'drafted', ?4, ?5, ?6, ?7, ?7, ?9`,
      )
      .bind(
        id,
        draft.supplierId,
        supplier.currency,
        draft.expectedOn,
        draft.note,
        written.actor.id,
        at,
        drawnNumbers(),
        draft.deliveryPlaceId,
      ),
    ...priced.map(({ line, item }) =>
      db
        .prepare(
          `INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price, sku_size, gst_percent)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
        )
        .bind(
          crypto.randomUUID(),
          id,
          line.code,
          line.quantity,
          item?.unit_price ?? 0,
          item?.sku_size ?? 1,
          chargesGst(supplier) ? (item?.gst_percent ?? 0) : 0,
        ),
    ),
  ];
}

/** An order's change, written only where its state still allows it: refused as gone, or as no longer allowed. */
type Changed =
  | { readonly ok: true }
  | Refusal<"not_found">
  | Refusal<"order_state">
  | Refusal<"same_approver">
  | Refusal<"custom_order">;

/**
 * An update of one order. Its SQL sets `change_id = ?1`, this request's token, on the order `?2`, and takes its own
 * values from `?3` on.
 */
interface OrderUpdate {
  readonly sql: string;
  readonly values: readonly (string | number | null)[];
}

/**
 * The update and its audit entry, the entry written only where the update stamped this request's token, so a change
 * refused for its state is never audited, however close in time to another.
 */
async function changed(
  db: D1Database,
  order: { readonly id: string; readonly action: AuditAction; readonly detail?: Record<string, string> },
  update: OrderUpdate,
  written: Written,
): Promise<Changed> {
  const token = crypto.randomUUID();
  const landed = {
    sql: "EXISTS (SELECT 1 FROM purchase_orders WHERE id = ?10 AND change_id = ?11)",
    binds: [order.id, token],
  };
  const [result] = await db.batch([
    db.prepare(update.sql).bind(token, order.id, ...update.values),
    auditStatementWhen(db, entry(written, order.action, order.id, order.detail), written.now, landed),
  ]);
  if (result?.meta.changes === 1) return { ok: true };
  const exists = await db.prepare("SELECT 1 FROM purchase_orders WHERE id = ?1").bind(order.id).first();
  return exists === null ? refusal("not_found") : refusal("order_state");
}

/**
 * An approval: the first, or a second by another manager where the order needs one. An order needing none, or given
 * its second, is approved.
 */
export async function approveOrder(
  db: D1Database,
  id: string,
  rule: {
    readonly aboveRupees: number;
    readonly rupeesToOne: Readonly<Record<string, number>>;
    readonly ownApproval: string;
  },
  written: Written,
): Promise<Changed> {
  const order = await purchaseOrder(db, id);
  if (order === null) return refusal("not_found");
  if (order.state !== "drafted") return refusal("order_state");
  if (order.approvedBy === written.actor.id) return refusal("same_approver");
  const at = written.now.toISOString();
  const twice =
    needsSecondApproval(order, rule.aboveRupees, rule.rupeesToOne) ||
    ownApprovalNeedsSecond(order, written.actor.id, rule.ownApproval);
  const update: OrderUpdate =
    order.approvedBy === null
      ? {
          sql: `UPDATE purchase_orders SET change_id = ?1, approved_by = ?3, approved_at = ?4, state = ?5, updated_at = ?4
                WHERE id = ?2 AND state = 'drafted' AND approved_by IS NULL`,
          values: [written.actor.id, at, twice ? "drafted" : "approved"],
        }
      : {
          sql: `UPDATE purchase_orders SET change_id = ?1, second_approved_by = ?3, second_approved_at = ?4,
                  state = 'approved', updated_at = ?4
                WHERE id = ?2 AND state = 'drafted' AND approved_by IS NOT NULL AND approved_by <> ?3
                  AND second_approved_by IS NULL`,
          values: [written.actor.id, at],
        };
  return changed(db, { id, action: "purchase_order.approve" }, update, written);
}

/**
 * An order delivered somewhere else: while drafted, or, by one who may approve it (`afterApproval`), while approved or
 * sent, before anything of it arrives. Refused as `delivery_place_id` for a place it may not be delivered to.
 */
export async function moveDelivery(
  db: D1Database,
  move: { readonly id: string; readonly placeId: Place; readonly afterApproval: boolean },
  written: Written,
): Promise<Changed | Refusal<"invalid_request">> {
  if (!(await deliverable(db, move.placeId))) return refusal("invalid_request", ["delivery_place_id"]);
  const states = move.afterApproval ? ["drafted", "approved", "sent"] : ["drafted"];
  const update = {
    sql: `UPDATE purchase_orders SET change_id = ?1, delivery_place_id = ?3, updated_at = ?4
          WHERE id = ?2 AND state IN (SELECT value FROM json_each(?5)) AND ${stillDeliverable("?3")}`,
    values: [move.placeId, written.now.toISOString(), JSON.stringify(states)],
  };
  const order = { id: move.id, action: "purchase_order.deliver_to" as const, detail: { place: move.placeId } };
  const done = await changed(db, order, update, written);
  // Nothing written: the place may have closed or lost its address since it was read, before the order changed.
  if (!done.ok && !(await deliverable(db, move.placeId))) return refusal("invalid_request", ["delivery_place_id"]);
  return done;
}

/** An approved order marked sent, once ops have sent it to the supplier. */
export function markSent(db: D1Database, id: string, written: Written): Promise<Changed> {
  const update = {
    sql: `UPDATE purchase_orders SET change_id = ?1, state = 'sent', sent_by = ?3, sent_at = ?4, updated_at = ?4
          WHERE id = ?2 AND state = 'approved'`,
    values: [written.actor.id, written.now.toISOString()],
  };
  return changed(db, { id, action: "purchase_order.send" }, update, written);
}

/** An order part received closed short: what has not arrived will not, and no more is received against it. */
export function closeOrder(db: D1Database, id: string, written: Written): Promise<Changed> {
  const update = {
    sql: `UPDATE purchase_orders SET change_id = ?1, state = 'closed', updated_at = ?3
          WHERE id = ?2 AND state = 'part_received'`,
    values: [written.now.toISOString()],
  };
  return changed(db, { id, action: "purchase_order.close" }, update, written);
}

/**
 * An order cancelled, with why, before anything of it arrived. One carrying a client's custom order is cancelled
 * through the custom order, which refunds them; cancelled here, the client's money would have nowhere to go.
 */
export async function cancelOrder(db: D1Database, id: string, reason: string, written: Written): Promise<Changed> {
  const carries = await db
    .prepare("SELECT 1 FROM po_lines WHERE po_id = ?1 AND custom_order_id IS NOT NULL LIMIT 1")
    .bind(id)
    .first();
  if (carries !== null) return refusal("custom_order");
  const update = {
    sql: `UPDATE purchase_orders SET change_id = ?1, state = 'cancelled', cancelled_by = ?3, cancelled_at = ?4,
            cancel_reason = ?5, updated_at = ?4
          WHERE id = ?2 AND state IN (SELECT value FROM json_each(?6))`,
    values: [written.actor.id, written.now.toISOString(), reason, JSON.stringify([...CANCELLABLE])],
  };
  return changed(db, { id, action: "purchase_order.cancel" }, update, written);
}
