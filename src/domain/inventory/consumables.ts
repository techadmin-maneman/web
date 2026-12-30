// The consumables ops keep in the console (docs/decisions/0087-consumables-and-stock.md). What each service is expected
// to use of them is in ./expected-use.ts.
//
// A consumable is named by a code made from its first name and never changed,
// so a rename, a phone's queued step and the stock ledger all keep to it.
// Retiring one stops the technician app offering it from a day; its rows in
// the ledger stay, and restoring it offers it again.

import { failedForeignKey } from "../../lib/d1-errors.ts";
import { type AuditEntry, auditStatement, auditStatementIfDeleted, opsEntry, type Written } from "../platform/audit.ts";
import { auditIfChanged, dayPutBack, type PutBack, type TakenOff } from "../platform/put-back.ts";
import { freshCode } from "../../lib/slug.ts";
import { insertRow } from "../../lib/sql.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";

export interface Consumable {
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  /** A technicians' tool, each piece labelled (./tools.ts); otherwise what a job uses up. */
  readonly tool: boolean;
  /** What it is bought and sent in, "bottle", and how many units one holds (docs/decisions/0372-skus-and-supplier-gst.md). */
  readonly sku: string;
  readonly skuSize: number;
  /** In paise, for one SKU. Ours alone: it reaches no invoice. */
  readonly skuCost: number;
  /** In paise, for one unit: the SKU's cost shared over what it holds. */
  readonly unitCost: number;
  readonly reorderKit: number | null;
  readonly reorderCentral: number | null;
  /** A city stockroom or a hub is low at or below this; null tells nothing of a store. */
  readonly reorderStore: number | null;
  /** The day in India it is no longer offered from; null while it is. */
  readonly retiredDate: string | null;
  /** Days from delivery to expiry, for a lot the supplier gives none; null for one that does not expire. */
  readonly shelfLifeDays: number | null;
}

interface ConsumableRow {
  code: string;
  name: string;
  unit: string;
  tool: number;
  sku: string | null;
  sku_size: number;
  sku_cost_paise: number | null;
  unit_cost: number;
  reorder_kit: number | null;
  reorder_central: number | null;
  reorder_store: number | null;
  retired_date: string | null;
  shelf_life_days: number | null;
}

const COLUMNS = `code, name, unit, tool, sku, sku_size, sku_cost_paise, unit_cost, reorder_kit, reorder_central, reorder_store,
  retired_date, shelf_life_days`;

const consumableOf = (row: ConsumableRow): Consumable => ({
  code: row.code,
  name: row.name,
  unit: row.unit,
  tool: row.tool === 1,
  sku: row.sku ?? row.unit,
  skuSize: row.sku_size,
  skuCost: row.sku_cost_paise ?? row.unit_cost * row.sku_size,
  unitCost: row.unit_cost,
  reorderKit: row.reorder_kit,
  reorderCentral: row.reorder_central,
  reorderStore: row.reorder_store,
  retiredDate: row.retired_date,
  shelfLifeDays: row.shelf_life_days,
});

/** Every consumable, retired ones too, by name. */
export async function allConsumables(db: D1Database): Promise<Consumable[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM consumables ORDER BY name COLLATE NOCASE`)
    .all<ConsumableRow>();
  return results.map(consumableOf);
}

async function consumableCoded(db: D1Database, code: string): Promise<Consumable | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM consumables WHERE code = ?1`).bind(code).first<ConsumableRow>();
  return row === null ? null : consumableOf(row);
}

/** Whether the technician app offers it on a day in India: not retired, or retired from a later day. */
export const isOffered = (consumable: Consumable, today: string): boolean =>
  consumable.retiredDate === null || consumable.retiredDate > today;

/** A new consumable's code, from its name: "Tape strips" is tape_strips, a second tape_strips_2. */
const codeFor = (name: string, taken: ReadonlySet<string>): string => freshCode(name, 32, "consumable", taken);

/** What ops write, with who and why, so every change lands with its audit entry. */
type Saved =
  { readonly ok: true; readonly consumable: Consumable; readonly undo?: TakenOff } | Refusal<"invalid_request">;

/** The other consumable already called this, whatever the case; null when the name is free. */
async function namedAlready(db: D1Database, name: string, except: string | null): Promise<string | null> {
  const row = await db
    .prepare("SELECT code FROM consumables WHERE name = ?1 COLLATE NOCASE AND code IS NOT ?2")
    .bind(name, except)
    .first<{ code: string }>();
  return row?.code ?? null;
}

/** One unit's cost, in paise, of a SKU's. */
const unitCostOf = (item: { readonly skuCost: number; readonly skuSize: number }): number =>
  Math.round(item.skuCost / item.skuSize);

interface NewConsumable {
  readonly name: string;
  readonly unit: string;
  readonly tool?: boolean;
  readonly sku: string;
  readonly skuSize: number;
  readonly skuCost: number;
  readonly reorderKit: number | null;
  readonly reorderCentral: number | null;
  readonly reorderStore?: number | null;
  readonly shelfLifeDays?: number | null;
}

/** Adds one, with its audit entry. A name taken already, retired or not, is refused: restore that one instead. */
export async function addConsumable(db: D1Database, added: NewConsumable, written: Written): Promise<Saved> {
  if ((await namedAlready(db, added.name, null)) !== null) return refusal("invalid_request", ["name"]);
  const { results } = await db.prepare("SELECT code FROM consumables").all<{ code: string }>();
  const code = codeFor(added.name, new Set(results.map((row) => row.code)));
  const at = written.now.toISOString();
  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor: written.actor,
        action: "consumable.add",
        subject: { kind: "consumable", id: code },
        requestId: written.requestId,
        detail: { unit: added.unit, sku: added.sku, sku_size: added.skuSize, sku_cost: added.skuCost },
      },
      written.now,
    ),
    insertRow(db, "consumables", {
      code,
      name: added.name,
      unit: added.unit,
      tool: added.tool === true ? 1 : 0,
      sku: added.sku,
      sku_size: added.skuSize,
      sku_cost_paise: added.skuCost,
      unit_cost: unitCostOf(added),
      reorder_kit: added.reorderKit,
      reorder_central: added.reorderCentral,
      reorder_store: added.reorderStore ?? null,
      shelf_life_days: added.shelfLifeDays ?? null,
      created_at: at,
      updated_at: at,
    }),
  ]);
  const consumable = await consumableCoded(db, code);
  if (consumable === null) throw new Error("the consumable was not written");
  return { ok: true, consumable };
}

/** A change ops make: only the fields named change. */
interface ConsumableChange {
  readonly name?: string | undefined;
  readonly unit?: string | undefined;
  readonly sku?: string | undefined;
  readonly skuSize?: number | undefined;
  readonly skuCost?: number | undefined;
  readonly reorderKit?: number | null | undefined;
  readonly reorderCentral?: number | null | undefined;
  readonly reorderStore?: number | null | undefined;
  readonly shelfLifeDays?: number | null | undefined;
}

/** Whether its SKU may hold another number of units: not a hair system's one piece, nor one a supplier prices. */
async function maySizeChange(db: D1Database, code: string): Promise<boolean> {
  const kept = await db
    .prepare(
      `SELECT 1 FROM supplier_items WHERE consumable_code = ?1
       UNION ALL SELECT 1 FROM hair_systems WHERE code = ?1 LIMIT 1`,
    )
    .bind(code)
    .first();
  return kept === null;
}

/** What changed, each field's before and after, for the audit entry. */
function changesOf(was: Consumable, now: Consumable): Record<string, string | number> {
  const detail: Record<string, string | number> = {};
  if (now.name !== was.name) Object.assign(detail, { name_from: was.name, name_to: now.name });
  if (now.unit !== was.unit) Object.assign(detail, { unit_from: was.unit, unit_to: now.unit });
  if (now.sku !== was.sku) Object.assign(detail, { sku_from: was.sku, sku_to: now.sku });
  if (now.skuSize !== was.skuSize) Object.assign(detail, { sku_size_from: was.skuSize, sku_size_to: now.skuSize });
  if (now.skuCost !== was.skuCost) Object.assign(detail, { sku_cost_from: was.skuCost, sku_cost_to: now.skuCost });
  // -1 for no level, which no level can be.
  if (now.reorderKit !== was.reorderKit) {
    Object.assign(detail, { reorder_kit_from: was.reorderKit ?? -1, reorder_kit_to: now.reorderKit ?? -1 });
  }
  if (now.reorderCentral !== was.reorderCentral) {
    Object.assign(detail, {
      reorder_central_from: was.reorderCentral ?? -1,
      reorder_central_to: now.reorderCentral ?? -1,
    });
  }
  if (now.reorderStore !== was.reorderStore) {
    Object.assign(detail, { reorder_store_from: was.reorderStore ?? -1, reorder_store_to: now.reorderStore ?? -1 });
  }
  if (now.shelfLifeDays !== was.shelfLifeDays) {
    Object.assign(detail, { shelf_life_from: was.shelfLifeDays ?? -1, shelf_life_to: now.shelfLifeDays ?? -1 });
  }
  return detail;
}

/**
 * Renames it, or changes its unit, its SKU, its cost, its levels or its shelf life, with the audit entry naming each
 * before and after. A SKU's size is refused once a supplier prices it: another size is another consumable.
 */
export async function changeConsumable(
  db: D1Database,
  code: string,
  change: ConsumableChange,
  written: Written,
): Promise<Saved | null> {
  const was = await consumableCoded(db, code);
  if (was === null) return null;
  if (change.name !== undefined && (await namedAlready(db, change.name, code)) !== null) {
    return refusal("invalid_request", ["name"]);
  }
  if (change.skuSize !== undefined && change.skuSize !== was.skuSize && !(await maySizeChange(db, code))) {
    return refusal("invalid_request", ["sku_size"]);
  }
  const sku = { skuSize: change.skuSize ?? was.skuSize, skuCost: change.skuCost ?? was.skuCost };
  const now: Consumable = {
    ...was,
    ...sku,
    name: change.name ?? was.name,
    unit: change.unit ?? was.unit,
    // An item sold by its unit goes on being, whatever the unit is called.
    sku: change.sku ?? (was.sku === was.unit ? change.unit : undefined) ?? was.sku,
    unitCost: unitCostOf(sku),
    reorderKit: change.reorderKit === undefined ? was.reorderKit : change.reorderKit,
    reorderCentral: change.reorderCentral === undefined ? was.reorderCentral : change.reorderCentral,
    reorderStore: change.reorderStore === undefined ? was.reorderStore : change.reorderStore,
    shelfLifeDays: change.shelfLifeDays === undefined ? was.shelfLifeDays : change.shelfLifeDays,
  };
  const detail = changesOf(was, now);
  if (Object.keys(detail).length === 0) return { ok: true, consumable: was };

  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor: written.actor,
        action: "consumable.change",
        subject: { kind: "consumable", id: code },
        requestId: written.requestId,
        detail,
      },
      written.now,
    ),
    db
      .prepare(
        `UPDATE consumables SET name = ?2, unit = ?3, unit_cost = ?4, reorder_kit = ?5, reorder_central = ?6,
           updated_at = ?7, shelf_life_days = ?8, reorder_store = ?9, sku = ?10, sku_size = ?11, sku_cost_paise = ?12
         WHERE code = ?1`,
      )
      .bind(
        code,
        now.name,
        now.unit,
        now.unitCost,
        now.reorderKit,
        now.reorderCentral,
        written.now.toISOString(),
        now.shelfLifeDays,
        now.reorderStore,
        now.sku,
        now.skuSize,
        now.skuCost,
      ),
  ]);
  return { ok: true, consumable: now };
}

/**
 * Retires it from a day in India, today or later; or, with null, restores it.
 * Nothing already recorded moves: the ledger keeps its rows, and a job whose
 * phone queued it before it went is still understood.
 */
export async function retireConsumable(
  db: D1Database,
  code: string,
  from: string | null,
  written: Written & { readonly today: string },
): Promise<Saved | null> {
  const was = await consumableCoded(db, code);
  if (was === null) return null;
  if (from !== null && from < written.today) return refusal("invalid_request", ["from"]);
  if (from === was.retiredDate) return { ok: true, consumable: was };
  const detail: AuditEntry["detail"] =
    from === null ? { retired_from: was.retiredDate ?? "" } : { from, was: was.retiredDate };
  const action = from === null ? "consumable.restore" : "consumable.retire";
  const [changed] = await db.batch([
    db
      .prepare("UPDATE consumables SET retired_date = ?2, updated_at = ?3 WHERE code = ?1 AND retired_date IS ?4")
      .bind(code, from, written.now.toISOString(), was.retiredDate),
    auditIfChanged(db, opsEntry(written, action, { kind: "consumable", id: code }, detail), written.now),
  ]);
  // Another day was set since it was read: that one is what this takes.
  if (changed?.meta.changes !== 1) return retireConsumable(db, code, from, written);
  const undo = from === null ? {} : { undo: { from, was: was.retiredDate } };
  return { ok: true, consumable: { ...was, retiredDate: from }, ...undo };
}

/** Takes one retirement back, to the day that stood before it. */
export const undoRetirement = (db: D1Database, code: string, undo: TakenOff, written: Written): Promise<PutBack> =>
  dayPutBack(db, {
    table: "consumables",
    key: { code },
    took: "consumable.retire",
    undo,
    entry: opsEntry(
      written,
      "consumable.restore",
      { kind: "consumable", id: code },
      { retired_from: undo.from, to: undo.was },
    ),
    now: written.now,
  });

/**
 * Why one stays on record: a tool's labelled pieces, stock held now, a visit that used it, an order of it, stock held
 * once, or a supplier who lists it. The first that holds is the one said; `in_use` is anything else that names it, as a
 * kit template, an add-on, a count or the supply plan.
 */
export type Kept = "has_pieces" | "has_stock" | "used_on_visit" | "has_orders" | "supplier_lists" | "in_use";

/** Which of those holds for the consumable ?1; null where none does. */
const KEPT = `(SELECT CASE
  WHEN EXISTS (SELECT 1 FROM consumables c JOIN stock_units u ON u.consumable_code = c.code WHERE c.code = ?1 AND c.tool = 1)
    THEN 'has_pieces'
  WHEN EXISTS (SELECT 1 FROM stock_balances WHERE consumable_code = ?1 AND quantity > 0) THEN 'has_stock'
  WHEN EXISTS (SELECT 1 FROM consumables_used WHERE consumable_code = ?1) THEN 'used_on_visit'
  WHEN EXISTS (SELECT 1 FROM po_lines WHERE consumable_code = ?1) THEN 'has_orders'
  WHEN EXISTS (SELECT 1 FROM stock_movements WHERE consumable_code = ?1)
    OR EXISTS (SELECT 1 FROM stock_balances WHERE consumable_code = ?1) THEN 'has_stock'
  WHEN EXISTS (SELECT 1 FROM supplier_items WHERE consumable_code = ?1) THEN 'supplier_lists'
END)`;

/**
 * Deletes one added by mistake, with what each service was set to use of it, while nothing else names it. One that has
 * been stocked, ordered, listed by a supplier or used is retired instead, and stays on record.
 */
export async function deleteConsumable(
  db: D1Database,
  code: string,
  written: Written,
): Promise<"deleted" | Kept | null> {
  const was = await consumableCoded(db, code);
  if (was === null) return null;
  const unkept = (statement: string) => db.prepare(`${statement} AND ${KEPT} IS NULL`).bind(code);
  const audit = {
    surface: "ops" as const,
    actor: written.actor,
    action: "consumable.delete" as const,
    subject: { kind: "consumable", id: code },
    requestId: written.requestId,
    detail: { name: was.name },
  };
  try {
    await db.batch([
      unkept("DELETE FROM consumable_usage WHERE consumable_code = ?1"),
      unkept("DELETE FROM hair_systems WHERE code = ?1"),
      unkept("DELETE FROM consumables WHERE code = ?1"),
      auditStatementIfDeleted(db, audit, written.now, { table: "consumables", column: "code", value: code }),
    ]);
  } catch (error) {
    // A row the question missed still names it; the foreign key refuses the whole batch, and nothing changes.
    if (!failedForeignKey(error)) throw error;
  }
  if ((await consumableCoded(db, code)) === null) return "deleted";
  return (await db.prepare(`SELECT ${KEPT} AS kept`).bind(code).first<Kept | null>("kept")) ?? "in_use";
}
