// What technicians marked not received (docs/decisions/0378-tools-and-kits.md): gone from the place that sent it and in
// nobody's kit, until ops find it back where it left, or lost.

import { type Refusal, refusal } from "../../lib/refusal.ts";
import { auditStatementWhen, opsEntry } from "../platform/audit.ts";
import { lotMoves } from "./stock-lots.ts";
import type { Place } from "./stock-places.ts";
import { lotsSent } from "./stock-transit.ts";
import { unitChanges } from "./stock-units.ts";
import { kindOf, movementStatementWhen, unitWritten, type Written } from "./stock.ts";
import { LAST_TRANSFER } from "./tools.ts";

/** So much of an item sent to a technician that they did not receive. */
export interface NotReceived {
  readonly transferId: string;
  readonly code: string;
  readonly name: string;
  /** A tool's. */
  readonly label: string | null;
  /** In base units. */
  readonly quantity: number;
  readonly unit: string;
  readonly sku: string;
  readonly skuSize: number;
  /** What it was sent in: their kit, by its template's name, or items. */
  readonly kind: "kit" | "items";
  readonly template: string | null;
  readonly from: Place;
  readonly sentAt: string;
  /** Whether more of it was sent since, so it need not be again. */
  readonly sentAgain: boolean;
}

interface Row {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly label: string | null;
  readonly quantity: number;
  readonly unit: string;
  readonly sku: string | null;
  readonly sku_size: number;
  readonly kind: "kit" | "items";
  readonly template: string | null;
  readonly from_place: string;
  readonly sent_at: string;
  readonly sent_again: number;
}

/** A tool's piece a transfer, `t`, carried and lost. */
const LOST_PIECE = `FROM stock_units u INDEXED BY stock_units_by_item
  WHERE u.consumable_code = t.consumable_code AND u.state = 'missing' AND ${LAST_TRANSFER} = t.id`;

/** What a technician has not received and ops have not settled, the oldest first. */
export async function notReceivedBy(db: D1Database, technicianId: string): Promise<NotReceived[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.consumable_code AS code, c.name, (SELECT u.code ${LOST_PIECE}) AS label,
         t.quantity - t.received_quantity AS quantity, c.unit, c.sku, c.sku_size, d.kind, d.template_name AS template,
         t.from_place, t.sent_at,
         EXISTS (SELECT 1 FROM kit_deliveries n JOIN stock_transfers s ON s.delivery_id = n.id
           WHERE n.technician_id = t.to_place AND n.sent_at > t.settled_at AND s.consumable_code = t.consumable_code
             AND s.state <> 'cancelled') AS sent_again
       FROM stock_transfers t INDEXED BY stock_transfers_short JOIN consumables c ON c.code = t.consumable_code
         JOIN kit_deliveries d ON d.id = t.delivery_id
       WHERE t.to_place = ?1 AND t.shortfall = 'open' ORDER BY t.sent_at, c.name COLLATE NOCASE`,
    )
    .bind(technicianId)
    .all<Row>();
  return results.map((row) => ({
    transferId: row.id,
    code: row.code,
    name: row.name,
    label: row.label,
    quantity: row.quantity,
    unit: row.unit,
    sku: row.sku ?? row.unit,
    skuSize: row.sku_size,
    kind: row.kind,
    template: row.template,
    from: row.from_place,
    sentAt: row.sent_at,
    sentAgain: row.sent_again === 1,
  }));
}

interface OpenShortfall {
  readonly consumable_code: string;
  readonly quantity: number;
  readonly from_place: string;
  readonly to_place: string;
  readonly unit: string | null;
}

/** An open shortfall, by its transfer; null for none. */
export async function shortfallOf(db: D1Database, transferId: string): Promise<OpenShortfall | null> {
  return db
    .prepare(
      `SELECT t.consumable_code, t.quantity - t.received_quantity AS quantity, t.from_place, t.to_place,
         (SELECT u.id ${LOST_PIECE}) AS unit
       FROM stock_transfers t WHERE t.id = ?1 AND t.shortfall = 'open'`,
    )
    .bind(transferId)
    .first<OpenShortfall>();
}

/** What was not received found back where it was sent from, or lost. Settled already, it is not found. */
export async function settleNotReceived(
  db: D1Database,
  transferId: string,
  outcome: "back" | "lost",
  written: Written,
): Promise<{ readonly ok: true; readonly at: Place } | Refusal<"not_found">> {
  const short = await shortfallOf(db, transferId);
  const kind = short === null ? null : await kindOf(db, short.from_place);
  if (short === null || kind === null) return refusal("not_found");
  const { consumable_code: code, quantity, from_place: place } = short;
  const [settlement, into] = [crypto.randomUUID(), crypto.randomUUID()];
  const settledHere = (first: number) => ({
    sql: `EXISTS (SELECT 1 FROM stock_transfers WHERE id = ?${String(first)} AND settlement_id = ?${String(first + 1)})`,
    binds: [transferId, settlement],
  });
  const entry = opsEntry(
    written,
    outcome === "back" ? "items.found" : "items.lost",
    { kind: "consumable", id: code },
    { transfer: transferId, quantity, technician: short.to_place },
  );
  const movement = { code, place, kind, quantity, reason: "transferred", transferId, note: null } as const;
  const piece = {
    units: short.unit === null ? [] : [short.unit],
    from: { states: ["missing"] as const },
    ...unitWritten(written),
  };
  const [settled] = await db.batch([
    db
      .prepare("UPDATE stock_transfers SET shortfall = ?2, settlement_id = ?3 WHERE id = ?1 AND shortfall = 'open'")
      .bind(transferId, outcome, settlement),
    auditStatementWhen(db, entry, written.now, settledHere(10)),
    ...(outcome === "lost"
      ? unitChanges(
          db,
          { ...piece, state: "missing", place: null, movementId: null },
          {
            sql: "EXISTS (SELECT 1 FROM stock_transfers WHERE id = ? AND settlement_id = ?)",
            binds: [transferId, settlement],
          },
        )
      : [
          movementStatementWhen(db, { id: into, movement }, written, settledHere(13)),
          ...lotMoves(db, { movementId: into, place, takes: await lotsSent(db, transferId, quantity), sign: 1 }),
          ...unitChanges(db, { ...piece, state: "held", place, movementId: into }),
        ]),
  ]);
  return settled?.meta.changes === 1 ? { ok: true, at: place } : refusal("not_found");
}
