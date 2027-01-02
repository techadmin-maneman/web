// A purchase order's draft (docs/decisions/0166-purchase-orders.md): from a supplier's list, each line in SKUs at the price
// and GST the supplier lists them at (docs/decisions/0372-skus-and-supplier-gst.md). One made from the list of what to
// order is refused where it has been ordered since (docs/decisions/0451-what-to-send-or-order.md).

import { failedNotNullOn } from "../../lib/d1-errors.ts";
import { drawnNumbers, freshNumber } from "../../lib/references.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import type { Rows } from "../../lib/rows.ts";
import { chargesGst } from "../../policy/suppliers.ts";
import type { Answered } from "../inventory/stock.ts";
import type { Place } from "../inventory/stock-places.ts";
import { auditStatement, opsEntry, type Written } from "../platform/audit.ts";
import { deliverable, stillDeliverable } from "./purchase-orders.ts";

/**
 * Whether any of the items has been ordered to the place since a time, but for so many orders the same press drafted:
 * placeholders for items, place, time and how many.
 */
const orderedSince = (codes: string, place: string, since: string, own: string) =>
  `(SELECT COUNT(DISTINCT o.id) FROM purchase_orders o JOIN po_lines l ON l.po_id = o.id
     WHERE o.drafted_at >= ${since} AND o.state <> 'cancelled'
       AND COALESCE(o.delivery_place_id, 'central') = ${place}
       AND l.consumable_code IN (SELECT value FROM json_each(${codes}))) > ${own}`;

const codesOf = (lines: readonly { readonly code: string }[]) => JSON.stringify(lines.map((line) => line.code));

interface Draft {
  /** What it answers, as a line of the supply plan. */
  readonly answers?: Answered;
  readonly supplierId: string;
  readonly lines: readonly { readonly code: string; readonly quantity: number }[];
  readonly expectedOn: string | null;
  readonly note: string | null;
  readonly deliveryPlaceId: Place;
  /** When the list it was ordered from was read: refused where the place has been ordered an item since. */
  readonly listedAt?: string | null;
  /** How many of those the same press drafted: they refuse nothing. */
  readonly sentWith?: number;
}

type ListedRow = Pick<Rows["supplier_items"], "consumable_code" | "unit_price" | "gst_percent" | "minimum_order"> &
  Pick<Rows["consumables"], "sku_size">;

/**
 * A new order to an active supplier, each line of a stock code it lists, in SKUs, at its listed price and GST, of at
 * least its minimum order, delivered to a place it may be (`deliverable`). Refusal<"invalid_request">, naming the field, otherwise; a line
 * whose item has no price yet as its `lines.<n>.unit_price`. Ordered from a list read at `listedAt`, it is refused where
 * the same need has been met since, by anyone and from any screen, both pressing at once included.
 */
export function draftOrder(
  db: D1Database,
  draft: Draft & { listedAt?: never },
  written: Written,
): Promise<{ readonly ok: true; readonly id: string } | Refusal<"invalid_request">>;
export function draftOrder(
  db: D1Database,
  draft: Draft,
  written: Written,
): Promise<{ readonly ok: true; readonly id: string } | Refusal<"invalid_request"> | Refusal<"already_sent">>;
export async function draftOrder(
  db: D1Database,
  draft: Draft,
  written: Written,
): Promise<{ readonly ok: true; readonly id: string } | Refusal<"invalid_request"> | Refusal<"already_sent">> {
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
    // What it answers no longer stands, it has been ordered since, or the place was closed or emptied of its address
    // after `deliverable` read it: the
    // order's supplier was left unset, which fails the batch whole, and nothing is written.
    if (!failedNotNullOn(error, "purchase_orders.supplier_id")) throw error;
    return (await orderedAlready(db, draft))
      ? refusal("already_sent")
      : refusal("invalid_request", ["delivery_place_id"]);
  }
  return { ok: true, id };
}

async function orderedAlready(db: D1Database, draft: Draft): Promise<boolean> {
  if (draft.listedAt === undefined || draft.listedAt === null) return false;
  const ordered = await db
    .prepare(`SELECT ${orderedSince("?1", "?2", "?3", "?4")} AS already`)
    .bind(codesOf(draft.lines), draft.deliveryPlaceId, draft.listedAt, draft.sentWith ?? 0)
    .first<{ already: number }>();
  return ordered?.already === 1;
}

/** A draft's writes: its audit, the order, its place still open and not ordered for as it is written, and its lines. */
function draftStatements(
  db: D1Database,
  made: {
    readonly id: string;
    readonly at: string;
    readonly draft: Draft;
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
    auditStatement(
      db,
      opsEntry(written, "purchase_order.draft", { kind: "purchase_order", id }, { lines: draft.lines.length }),
      written.now,
    ),
    db
      .prepare(
        `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, expected_on, note, drafted_by, drafted_at,
           updated_at, delivery_place_id)
         SELECT ?1, ${freshNumber("purchase_orders", "?8")}, CASE WHEN ${stillDeliverable("?9")}
           AND (?10 IS NULL OR NOT ${orderedSince("?11", "?9", "?10", "?12")})
           ${draft.answers === undefined ? "" : `AND ${draft.answers.stands("?13")}`} THEN ?2 END, ?3,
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
        draft.listedAt ?? null,
        codesOf(draft.lines),
        draft.sentWith ?? 0,
        ...(draft.answers === undefined ? [] : [draft.answers.id]),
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
    ...(draft.answers?.settle(id) ?? []),
  ];
}
