// Receipts against purchase orders (docs/decisions/0167-receipts-and-landed-cost.md): what arrived of each line at the
// place the order is delivered to, accepted into stock there as a delivery is, in its lot and, of a hair system, each piece labelled
// (src/domain/inventory/stock.ts), its SKUs counted into stock in their units; what was damaged or failed its check,
// which never enters stock and is claimed on the supplier (./supplier-claims.ts); and what one cost landed
// (src/policy/purchasing.ts), kept on the line and on its lot. The order moves on to part received or received.

import { failedNotNullOn, failedUniqueOn } from "../../lib/d1-errors.ts";
import { MICRO_PER_PAISA, MICRO_PER_RUPEE } from "../../config/currencies.ts";
import { landedUnitCosts } from "../../policy/purchasing.ts";
import { auditStatement, type Written } from "../platform/audit.ts";
import { deliveryStatements } from "../inventory/stock.ts";
import { isPlaceWithin, type Place, type PlaceKind } from "../inventory/stock-places.ts";
import { receiptClaimStatements } from "./supplier-claims.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import { receiptInBooks, type RECEIPT_IN_BOOKS } from "../books/in-books.ts";

export interface ReceiptLine {
  readonly poLineId: string;
  readonly received: number;
  readonly damaged: number;
  readonly qcFailed: number;
  /** What a hair system's failed pieces failed, by their IDs, of the checks ops make (./qc-points.ts). */
  readonly qcFailedPoints: readonly string[];
  readonly lotCode: string | null;
  readonly expiresOn: string | null;
}

export interface Receipt {
  readonly id: string;
  readonly poId: string;
  readonly receivedBy: string;
  readonly receivedAt: string;
  readonly supplierInvoice: string | null;
  /** Where Books stands with its bill. */
  readonly books: (typeof RECEIPT_IN_BOOKS)[number];
  /** What Books said when it refused the bill, in its own words; null unless `books` is "refused". */
  readonly booksRefused: string | null;
  readonly lines: readonly (Omit<ReceiptLine, "qcFailedPoints"> & { readonly landedUnitPaise: number })[];
}

type Refused = Refusal<"invalid_request"> | Refusal<"order_state"> | Refusal<"not_found">;

type OrderLineRow = {
  id: string;
  consumable_code: string;
  unit_price: number;
  sku_size: number;
  /** What is still owed of the line: ordered, less what has come in. */
  outstanding: number;
  number: number;
  currency: string;
  state: string;
  /** 1 for a hair system, whose pieces are checked against ops' points as they arrive. */
  hair_system: number;
  /** The place the order is delivered to, as stored on it. */
  place_id: Place;
  place_kind: PlaceKind;
};

/** Whether the order's supplier has had this invoice received already, on any of its orders. */
async function invoiceReceived(db: D1Database, poId: string, invoice: string): Promise<boolean> {
  const found = await db
    .prepare(
      `SELECT 1 FROM receipts r JOIN purchase_orders o ON o.id = r.po_id
       WHERE o.supplier_id = (SELECT supplier_id FROM purchase_orders WHERE id = ?1)
         AND lower(trim(r.supplier_invoice)) = lower(trim(?2)) LIMIT 1`,
    )
    .bind(poId, invoice)
    .first();
  return found !== null;
}

/** Whether the press of this ID is a receipt of the order already. */
const isReceived = async (db: D1Database, { poId, pressId }: { poId: string; pressId: string | null }) =>
  pressId !== null &&
  (await db.prepare("SELECT 1 FROM receipts WHERE id = ?1 AND po_id = ?2").bind(pressId, poId).first()) !== null;

/** What the database refused a receipt for (migrations/0159), as the field it names. */
function refusedField(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("over_received") ? "lines" : null;
}

/**
 * Whether a line names the points its failed pieces failed where it must, and none where it must not: a hair system's
 * line with failed pieces names one or more while ops check any; with every check off, none.
 */
const pointsFit = (line: ReceiptLine, hairSystem: boolean, checks: readonly string[]): boolean =>
  hairSystem && line.qcFailed > 0 && checks.length > 0
    ? line.qcFailedPoints.length > 0 && line.qcFailedPoints.every((point) => checks.includes(point))
    : line.qcFailedPoints.length === 0;

/**
 * What a receipt is checked against: its order's lines, each with the order's number, currency and state; or "in", as
 * its press is a receipt of the order already.
 */
async function checkedReceipt(
  db: D1Database,
  receipt: {
    readonly poId: string;
    readonly lines: readonly ReceiptLine[];
    readonly rateMicro: number | null;
    readonly supplierInvoice: string | null;
    /** The points ops check a hair system against. */
    readonly checks: readonly string[];
    readonly within: ReadonlySet<Place> | null;
    readonly pressId: string | null;
  },
): Promise<
  | "in"
  | {
      readonly ok: true;
      readonly order: OrderLineRow;
      readonly rate: number;
      readonly matched: readonly { readonly line: ReceiptLine; readonly of: OrderLineRow | undefined }[];
    }
  | Refused
> {
  const { results: orderLines } = await db
    .prepare(
      `SELECT l.id, l.consumable_code, l.unit_price, l.sku_size, l.quantity - l.received_quantity AS outstanding, o.number,
         o.currency, o.state, EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = l.consumable_code) AS hair_system,
         p.id AS place_id, p.kind AS place_kind
       FROM po_lines l
       JOIN purchase_orders o ON o.id = l.po_id
       JOIN stock_places p ON p.id = COALESCE(o.delivery_place_id, 'central')
       WHERE l.po_id = ?1`,
    )
    .bind(receipt.poId)
    .all<OrderLineRow>();
  const order = orderLines[0];
  // Received only by one whose places take in where it is delivered, whatever the request says.
  if (order === undefined || !isPlaceWithin(receipt.within, order.place_id)) return refusal("not_found");
  // Before the state, which the receipt itself may have moved on.
  if (await isReceived(db, receipt)) return "in";
  if (order.state !== "sent" && order.state !== "part_received") return refusal("order_state");
  const rate = order.currency === "INR" ? MICRO_PER_RUPEE : receipt.rateMicro;
  if (rate === null || rate <= 0) return refusal("invalid_request", ["rate_micro_rupees"]);
  const matched = receipt.lines.map((line) => ({ line, of: orderLines.find((each) => each.id === line.poLineId) }));
  const stray = matched.findIndex(({ of }) => of === undefined);
  if (stray >= 0) return refusal("invalid_request", [`lines.${String(stray)}`]);
  if (receipt.lines.every((line) => line.received + line.damaged + line.qcFailed === 0)) {
    return refusal("invalid_request", ["lines"]);
  }
  // No line takes more than it still owes, however it arrived.
  const over = matched.findIndex(
    ({ line, of }) => line.received + line.damaged + line.qcFailed > (of?.outstanding ?? 0),
  );
  if (over >= 0) return refusal("invalid_request", [`lines.${String(over)}`]);
  // A hair system's failed pieces name what they failed, of the checks ops make; nothing else names any.
  const unnamed = matched.findIndex(({ line, of }) => !pointsFit(line, of?.hair_system === 1, receipt.checks));
  if (unnamed >= 0) return refusal("invalid_request", [`lines.${String(unnamed)}.qc_failed_points`]);
  if (receipt.supplierInvoice !== null && (await invoiceReceived(db, receipt.poId, receipt.supplierInvoice))) {
    return refusal("invalid_request", ["supplier_invoice"]);
  }
  return { ok: true, order, rate, matched };
}

/** The receipt's own row, its rate in micro-rupees and in the whole paise code deployed before them still reads. */
function receiptRow(
  db: D1Database,
  row: { readonly id: string; readonly receipt: Parameters<typeof receiveOrder>[1]; readonly rate: number },
  written: Written,
): D1PreparedStatement {
  const { id, receipt, rate } = row;
  return db
    .prepare(
      `INSERT INTO receipts (id, po_id, received_by, received_at, supplier_invoice, rupee_rate, rate_micro,
         freight_paise, duty_paise, clearing_paise, note)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
    .bind(
      id,
      receipt.poId,
      written.actor.id,
      written.now.toISOString(),
      receipt.supplierInvoice,
      Math.max(1, Math.round(rate / MICRO_PER_PAISA)),
      rate,
      receipt.extras.freight,
      receipt.extras.duty,
      receipt.extras.clearing,
      receipt.note,
    );
}

/**
 * A receipt against an order sent or part received, its stock landing at the place stored on the order. Refused,
 * naming the field, for a line not of the order, nothing received at all, or an order in another currency with no
 * rupee rate; for an order past receiving, or moved to another place while this was written; or as not found, for one
 * delivered to a place outside `within` (null for every place). One press is one receipt, whatever became of its answer.
 */
export async function receiveOrder(
  db: D1Database,
  receipt: {
    readonly poId: string;
    readonly lines: readonly ReceiptLine[];
    readonly supplierInvoice: string | null;
    /** The points ops check a hair system against (./qc-points.ts). */
    readonly checks: readonly string[];
    /** Micro-rupees to one whole unit of the order's currency; null for an order in rupees. */
    readonly rateMicro: number | null;
    readonly extras: { readonly freight: number; readonly duty: number; readonly clearing: number };
    readonly note: string | null;
    readonly within: ReadonlySet<Place> | null;
    /** Its ID, made of the press it came from (src/lib/receipt-id.ts); null where nothing names that. */
    readonly pressId: string | null;
  },
  written: Written,
): Promise<{ readonly ok: true; readonly id: string } | Refused> {
  const id = receipt.pressId ?? crypto.randomUUID();
  const checked = await checkedReceipt(db, receipt);
  if (checked === "in") return { ok: true, id };
  if (!checked.ok) return checked;
  const { order, rate, matched } = checked;

  const { freight, duty, clearing } = receipt.extras;
  const landed = landedUnitCosts(
    matched.map(({ line, of }) => ({ unitPrice: of?.unit_price ?? 0, received: line.received })),
    { currency: order.currency, micro: rate },
    freight + duty + clearing,
  );
  const lines: D1PreparedStatement[] = [];
  for (const [index, { line, of }] of matched.entries()) {
    const movementId = line.received > 0 ? crypto.randomUUID() : null;
    if (movementId !== null && of !== undefined) {
      const lot = { lotCode: line.lotCode, expiresOn: line.expiresOn };
      const note = `PO-${String(order.number).padStart(4, "0")}`;
      const delivered = await deliveryStatements(
        db,
        {
          code: of.consumable_code,
          quantity: line.received * of.sku_size,
          note,
          lot,
          place: { id: order.place_id, kind: order.place_kind },
        },
        written,
        movementId,
      );
      if (!delivered.ok) return refusal("invalid_request", [`lines.${String(index)}`]);
      lines.push(...delivered.statements);
    }
    lines.push(
      ...lineStatements(
        db,
        { receiptId: id, line, landedUnitPaise: landed[index] ?? 0, skuSize: of?.sku_size ?? 1, movementId },
        written,
      ),
    );
  }
  const batch = [
    receivedAudit(db, { poId: receipt.poId, id, lines: receipt.lines.length }, written),
    receiptRow(db, { id, receipt, rate }, written),
    ...lines,
    // What arrived settles the order: received once every line has all it ordered, part received until then. An order
    // moved to another place since it was read is left with no state, which fails the batch whole.
    db
      .prepare(
        `UPDATE purchase_orders SET change_id = ?3, updated_at = ?2,
           state = CASE WHEN COALESCE(delivery_place_id, 'central') <> ?4 THEN NULL
             WHEN EXISTS (SELECT 1 FROM po_lines WHERE po_id = ?1 AND received_quantity < quantity)
             THEN 'part_received' ELSE 'received' END
         WHERE id = ?1 AND state IN ('sent', 'part_received')`,
      )
      .bind(receipt.poId, written.now.toISOString(), crypto.randomUUID(), order.place_id),
  ];
  try {
    await db.batch(batch);
  } catch (error) {
    if (failedNotNullOn(error, "purchase_orders.state")) return refusal("order_state");
    // The same press landed beside this one.
    if (failedUniqueOn(error, "receipts", "id") && (await isReceived(db, receipt))) return { ok: true, id };
    // A second receipt that landed beside this one took what was owed first.
    const field = refusedField(error);
    if (field === null) throw error;
    return refusal("invalid_request", [field]);
  }
  return { ok: true, id };
}

/** The receipt's audit entry, under its order. */
function receivedAudit(
  db: D1Database,
  receipt: { readonly poId: string; readonly id: string; readonly lines: number },
  written: Written,
): D1PreparedStatement {
  return auditStatement(
    db,
    {
      surface: "ops",
      actor: written.actor,
      action: "purchase_order.receive",
      subject: { kind: "purchase_order", id: receipt.poId },
      requestId: written.requestId,
      detail: { receipt: receipt.id, lines: receipt.lines },
    },
    written.now,
  );
}

/**
 * A receipt's line, what it adds to the order's line, its landed cost on the lot it went into, and its claims on the
 * supplier for what arrived damaged or failed its check.
 */
function lineStatements(
  db: D1Database,
  row: {
    readonly receiptId: string;
    readonly line: ReceiptLine;
    /** What one SKU cost landed, and how many units it holds, over which its lot's cost is shared. */
    readonly landedUnitPaise: number;
    readonly skuSize: number;
    readonly movementId: string | null;
  },
  written: Written,
): D1PreparedStatement[] {
  const { line } = row;
  const lineId = crypto.randomUUID();
  return [
    db
      .prepare(
        `INSERT INTO receipt_lines (id, receipt_id, po_line_id, received, damaged, qc_failed, lot_code, expires_on,
           landed_unit_paise, movement_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(
        lineId,
        row.receiptId,
        line.poLineId,
        line.received,
        line.damaged,
        line.qcFailed,
        line.lotCode,
        line.expiresOn,
        row.landedUnitPaise,
        row.movementId,
      ),
    db
      .prepare("UPDATE po_lines SET received_quantity = received_quantity + ?2 WHERE id = ?1")
      .bind(line.poLineId, line.received),
    ...(row.movementId === null
      ? []
      : [
          db
            .prepare(
              "UPDATE stock_lots SET landed_cost_paise = ?2 WHERE id IN (SELECT lot_id FROM stock_lot_moves WHERE movement_id = ?1)",
            )
            .bind(row.movementId, Math.round(row.landedUnitPaise / row.skuSize)),
          // A tool's piece keeps what it cost.
          db
            .prepare(
              `UPDATE stock_units SET cost_paise = ?2
               WHERE id IN (SELECT unit_id FROM stock_unit_events WHERE movement_id = ?1)
                 AND consumable_code IN (SELECT code FROM consumables WHERE tool = 1)`,
            )
            .bind(row.movementId, row.landedUnitPaise),
          // A custom order's piece is reserved to it as it is labelled (./custom-orders.ts).
          db
            .prepare(
              `UPDATE stock_units SET custom_order_id = (SELECT custom_order_id FROM po_lines WHERE id = ?2)
               WHERE id IN (SELECT unit_id FROM stock_unit_events WHERE movement_id = ?1)
                 AND EXISTS (SELECT 1 FROM po_lines WHERE id = ?2 AND custom_order_id IS NOT NULL)`,
            )
            .bind(row.movementId, line.poLineId),
        ]),
    ...receiptClaimStatements(
      db,
      {
        id: lineId,
        poLineId: line.poLineId,
        damaged: line.damaged,
        qcFailed: line.qcFailed,
        qcFailedPoints: line.qcFailedPoints,
      },
      written,
    ),
  ];
}

type ReceiptRow = {
  id: string;
  po_id: string;
  received_by: string;
  received_at: string;
  supplier_invoice: string | null;
  books: Receipt["books"];
  books_refused: string | null;
};
type LineRow = {
  receipt_id: string;
  po_line_id: string;
  received: number;
  damaged: number;
  qc_failed: number;
  lot_code: string | null;
  expires_on: string | null;
  landed_unit_paise: number;
};

/** The receipts against the orders named, oldest first. */
export async function receiptsOf(db: D1Database, orders: readonly string[]): Promise<Receipt[]> {
  const [receipts, lines] = await Promise.all([
    db
      .prepare(
        `SELECT r.id, r.po_id, r.received_by, r.received_at, r.supplier_invoice, ${receiptInBooks("r", "s")} AS books,
           r.books_refused
         FROM receipts r JOIN purchase_orders o ON o.id = r.po_id JOIN suppliers s ON s.id = o.supplier_id
         WHERE r.po_id IN (SELECT value FROM json_each(?1)) ORDER BY r.received_at, r.rowid`,
      )
      .bind(JSON.stringify(orders))
      .all<ReceiptRow>(),
    db
      .prepare(
        `SELECT l.receipt_id, l.po_line_id, l.received, l.damaged, l.qc_failed, l.lot_code, l.expires_on, l.landed_unit_paise
         FROM receipt_lines l JOIN receipts r ON r.id = l.receipt_id
         WHERE r.po_id IN (SELECT value FROM json_each(?1)) ORDER BY l.rowid`,
      )
      .bind(JSON.stringify(orders))
      .all<LineRow>(),
  ]);
  return receipts.results.map((row) => ({
    id: row.id,
    poId: row.po_id,
    receivedBy: row.received_by,
    receivedAt: row.received_at,
    supplierInvoice: row.supplier_invoice,
    books: row.books,
    booksRefused: row.books === "refused" ? row.books_refused : null,
    lines: lines.results
      .filter((line) => line.receipt_id === row.id)
      .map((line) => ({
        poLineId: line.po_line_id,
        received: line.received,
        damaged: line.damaged,
        qcFailed: line.qc_failed,
        lotCode: line.lot_code,
        expiresOn: line.expires_on,
        landedUnitPaise: line.landed_unit_paise,
      })),
  }));
}
