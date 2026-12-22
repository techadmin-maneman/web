// What changes a technicians' tool (docs/decisions/0378-tools-and-kits.md): one added, in repair or back in use, moved,
// lost and found again, or retired; and its technician saying they have it.

import { type Refusal, refusal } from "../../lib/refusal.ts";
import { auditStatement, auditStatementIfWritten, opsEntry } from "../platform/audit.ts";
import { sendDelivery, type Sent } from "./kit-deliveries.ts";
import { settleNotReceived } from "./not-received.ts";
import { leavingCondition } from "./stock-leaving.ts";
import { lotMoves } from "./stock-lots.ts";
import { placeById, WAREHOUSE, type Place } from "./stock-places.ts";
import { takenFrom, unitChanges } from "./stock-units.ts";
import {
  deliveryStatements,
  kindOf,
  movementStatementWhen,
  transferStock,
  unitWritten,
  type Written,
} from "./stock.ts";
import { LAST_TRANSFER, toolById, type Tool, type TOOL_EVENTS } from "./tools.ts";

type Changed = { readonly ok: true } | Refusal<"not_found"> | Refusal<"not_changeable">;

/** Tools added by hand at the warehouse, each labelled: those bought before, or without an order. */
export async function addTools(
  db: D1Database,
  added: {
    readonly code: string;
    readonly quantity: number;
    /** In paise, each. */
    readonly cost: number;
    readonly boughtOn: string;
  },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  const tool = await db.prepare("SELECT 1 FROM consumables WHERE code = ?1 AND tool = 1").bind(added.code).first();
  if (tool === null) return refusal("invalid_request", ["consumable_code"]);
  const movementId = crypto.randomUUID();
  const { code, quantity } = added;
  const delivered = await deliveryStatements(db, { code, quantity, note: null }, written, movementId);
  if (!delivered.ok) return delivered;
  const detail = { quantity, cost: added.cost, bought_on: added.boughtOn };
  await db.batch([
    auditStatement(db, opsEntry(written, "tool.add", { kind: "consumable", id: code }, detail), written.now),
    ...delivered.statements,
    db
      .prepare(
        `UPDATE stock_units SET cost_paise = ?2, bought_on = ?3
         WHERE id IN (SELECT unit_id FROM stock_unit_events WHERE movement_id = ?1)`,
      )
      .bind(movementId, added.cost, added.boughtOn),
  ]);
  return { ok: true };
}

/** A line of a tool's history beside the states a unit passes through, where its unit is as a test, on `u`, says. */
function eventStatement(
  db: D1Database,
  event: {
    readonly what: (typeof TOOL_EVENTS)[number];
    /** Its binds from ?5. */
    readonly where: string;
    readonly binds: readonly string[];
    readonly note?: string | null | undefined;
  },
  written: Written,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO stock_unit_events (unit_id, at, state, place, actor, note)
       SELECT u.id, ?1, ?2, u.place, ?3, ?4 FROM stock_units u WHERE ${event.where}`,
    )
    .bind(written.now.toISOString(), event.what, written.actor.id, event.note ?? null, ...event.binds);
}

/** A tool's cost put right, or the tool sent for repair, with why, or back from it. */
export async function changeTool(
  db: D1Database,
  id: string,
  change: {
    readonly cost?: number | undefined;
    readonly inRepair?: boolean | undefined;
    readonly note?: string | undefined;
  },
  written: Written,
): Promise<Changed> {
  const tool = await toolById(db, id);
  if (tool === null) return refusal("not_found");
  const statements: D1PreparedStatement[] = [];
  const subject = { kind: "tool", id } as const;
  if (change.cost !== undefined && change.cost !== tool.cost) {
    const detail = { cost_from: tool.cost, cost_to: change.cost };
    statements.push(
      db.prepare("UPDATE stock_units SET cost_paise = ?2 WHERE id = ?1").bind(id, change.cost),
      auditStatement(db, opsEntry(written, "tool.change", subject, detail), written.now),
    );
  }
  if (change.inRepair !== undefined && change.inRepair !== (tool.status === "in_repair")) {
    if (!HELD.has(tool.status)) return refusal("not_changeable");
    const what = change.inRepair ? "in_repair" : "repaired";
    const note = change.inRepair ? change.note : null;
    statements.push(
      eventStatement(db, { what, where: "u.id = ?5 AND u.state = 'held'", binds: [id], note }, written),
      db
        .prepare("UPDATE stock_units SET repair_since = ?2, missed_at = NULL WHERE id = ?1 AND state = 'held'")
        .bind(id, change.inRepair ? written.now.toISOString() : null),
      auditStatement(db, opsEntry(written, change.inRepair ? "tool.repair" : "tool.repaired", subject), written.now),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return { ok: true };
}

/** A tool somewhere we hold it. */
const HELD: ReadonlySet<Tool["status"]> = new Set(["spare", "in_use", "in_repair", "missing"]);

/** A tool moved: handed over at once, or to a technician sent as items, under the console's own ID for the sending. */
export async function moveTool(
  db: D1Database,
  id: string,
  move: { readonly to: Place; readonly deliveryId: string },
  written: Written,
): Promise<Sent | Refusal<"not_found">> {
  const [tool, to] = await Promise.all([toolById(db, id), placeById(db, move.to)]);
  if (tool === null) return refusal("not_found");
  if (!HELD.has(tool.status) || tool.place === null) return refusal("not_changeable");
  const inKit = to?.kind === "kit";
  if (to?.active !== true || to.id === tool.place.id || (inKit && tool.status === "in_repair")) {
    return refusal("invalid_request", ["to"]);
  }
  const { code, place: from, label } = tool;
  return inKit
    ? sendDelivery(
        db,
        {
          id: move.deliveryId,
          technicianId: to.id,
          kind: "items",
          templateId: null,
          requestId: null,
          from: from.id,
          lines: [{ code, quantity: 1, unit: id }],
        },
        written,
      )
    : transferStock(db, { code, quantity: 1, from: from.id, to: to.id, units: [label] }, written);
}

/** A tool lost, or retired, with why: out of the stock, its place or kit no longer holding it. */
export async function loseTool(
  db: D1Database,
  id: string,
  gone: { readonly as: "lost" | "retired"; readonly note: string },
  written: Written,
): Promise<Changed> {
  const tool = await toolById(db, id);
  if (tool === null) return refusal("not_found");
  const { code, place } = tool;
  const kind = place === null ? null : await kindOf(db, place.id);
  if (!HELD.has(tool.status) || place === null || kind === null) return refusal("not_changeable");
  const taken = await takenFrom(db, { code, place: place.id, quantity: 1, named: [tool.label] });
  if (taken === null) return refusal("not_changeable");
  const movementId = crypto.randomUUID();
  const movement = { code, place: place.id, kind, quantity: -1, reason: "written_off", note: gone.note } as const;
  const [left] = await db.batch([
    movementStatementWhen(
      db,
      { movement, id: movementId },
      written,
      leavingCondition({ code, place: place.id, quantity: 1, ...taken }),
    ),
    auditStatementIfWritten(
      db,
      opsEntry(written, gone.as === "lost" ? "tool.lost" : "tool.retire", { kind: "tool", id }),
      written.now,
      { table: "stock_movements", id: movementId },
    ),
    ...lotMoves(db, { movementId, place: place.id, takes: taken.takes, sign: -1 }),
    ...unitChanges(db, {
      units: taken.units,
      state: gone.as === "lost" ? "missing" : "written_off",
      place: null,
      movementId,
      from: { states: ["held"], place: place.id },
      ...unitWritten(written),
    }),
  ]);
  return left?.meta.changes === 0 ? refusal("not_changeable") : { ok: true };
}

/** The transfer a tool not received went by, and where from. */
const transferOf = (db: D1Database, id: string) =>
  db
    .prepare(
      `SELECT t.id, t.from_place FROM stock_units u JOIN stock_transfers t ON t.id = ${LAST_TRANSFER} WHERE u.id = ?1`,
    )
    .bind(id)
    .first<{ id: string; from_place: Place }>();

/** Where a tool goes back to once found: where it left, with its technician, or the warehouse. */
export async function foundAt(db: D1Database, tool: Tool): Promise<Place> {
  if (tool.status === "missing" && tool.place !== null) return tool.place.id;
  const transfer = tool.status === "not_received" ? await transferOf(db, tool.id) : null;
  return transfer?.from_place ?? WAREHOUSE;
}

/** A tool not received, lost, or not found by its technician, found: back where `foundAt` says. */
export async function findTool(db: D1Database, id: string, written: Written): Promise<Changed> {
  const tool = await toolById(db, id);
  if (tool === null) return refusal("not_found");
  if (tool.status === "not_received") {
    const transfer = await transferOf(db, id);
    return transfer === null ? refusal("not_found") : settleNotReceived(db, transfer.id, "back", written);
  }
  if (tool.status === "missing") {
    await db.batch([
      eventStatement(db, { what: "checked", where: "u.id = ?5 AND u.missed_at IS NOT NULL", binds: [id] }, written),
      db
        .prepare("UPDATE stock_units SET missed_at = NULL, checked_at = ?2 WHERE id = ?1")
        .bind(id, written.now.toISOString()),
      auditStatement(db, opsEntry(written, "tool.found", { kind: "tool", id }), written.now),
    ]);
    return { ok: true };
  }
  if (tool.status !== "lost") return refusal("not_changeable");
  const movementId = crypto.randomUUID();
  const lotId = await db.prepare("SELECT lot_id FROM stock_units WHERE id = ?1").bind(id).first<string>("lot_id");
  const movement = {
    code: tool.code,
    place: WAREHOUSE,
    kind: "warehouse",
    quantity: 1,
    reason: "counted",
    note: null,
  } as const;
  const [found] = await db.batch([
    movementStatementWhen(db, { movement, id: movementId }, written, {
      sql: "EXISTS (SELECT 1 FROM stock_units WHERE id = ?13 AND state = 'missing')",
      binds: [id],
    }),
    auditStatementIfWritten(db, opsEntry(written, "tool.found", { kind: "tool", id }), written.now, {
      table: "stock_movements",
      id: movementId,
    }),
    ...lotMoves(db, {
      movementId,
      place: WAREHOUSE,
      takes: lotId === null ? [] : [{ lotId, quantity: 1 }],
      sign: 1,
    }),
    ...unitChanges(db, {
      units: [id],
      state: "held",
      place: WAREHOUSE,
      movementId,
      from: { states: ["missing"] },
      ...unitWritten(written),
    }),
    db
      .prepare(
        `UPDATE stock_units SET repair_since = NULL
         WHERE id = ?1 AND EXISTS (SELECT 1 FROM stock_movements WHERE id = ?2)`,
      )
      .bind(id, movementId),
  ]);
  return found?.meta.changes === 0 ? refusal("not_changeable") : { ok: true };
}

/**
 * What a technician says of the tools they carry: the labels they have, and those they cannot find. A label no longer
 * in their kit is passed over.
 */
export async function checkTools(
  db: D1Database,
  technicianId: string,
  said: { readonly have: readonly string[]; readonly missing: readonly string[] },
  written: Written,
): Promise<void> {
  /** The tools their kit holds under the labels bound, from ?first. */
  const theirs = (first: number) =>
    `u.place = ?${String(first)} AND u.state = 'held' AND u.code IN (SELECT value FROM json_each(?${String(first + 1)}))
       AND u.consumable_code IN (SELECT code FROM consumables WHERE tool = 1)`;
  const at = written.now.toISOString();
  const [have, missing] = [JSON.stringify(said.have), JSON.stringify(said.missing)];
  await db.batch([
    eventStatement(db, { what: "checked", where: theirs(5), binds: [technicianId, have] }, written),
    eventStatement(db, { what: "not_found", where: theirs(5), binds: [technicianId, missing] }, written),
    db
      .prepare(`UPDATE stock_units AS u SET checked_at = ?1, missed_at = NULL WHERE ${theirs(2)}`)
      .bind(at, technicianId, have),
    db
      .prepare(`UPDATE stock_units AS u SET missed_at = COALESCE(missed_at, ?1) WHERE ${theirs(2)}`)
      .bind(at, technicianId, missing),
    auditStatement(
      db,
      {
        surface: "tech",
        actor: written.actor,
        action: "tool.check",
        subject: { kind: "technician", id: technicianId },
        requestId: written.requestId,
        detail: { have: said.have.length, missing: said.missing.length },
      },
      written.now,
    ),
  ]);
}
