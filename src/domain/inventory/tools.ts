// Technicians' tools (docs/decisions/0376-tools-and-kits.md): each piece of a stock code marked a tool is a unit with
// its own label (./stock-units.ts), read here with where it stands, what it cost, and everything that happened to it.
// What changes one is in ./tool-changes.ts.

import { toolStatusOf, type ToolStatus } from "../../policy/tools.ts";
import { allPlaces, type Place, type StockPlace } from "./stock-places.ts";

export interface Tool {
  readonly id: string;
  readonly label: string;
  readonly code: string;
  readonly name: string;
  readonly status: ToolStatus;
  /** Where it is, is going, or last was. */
  readonly place: StockPlace | null;
  /** India's date. */
  readonly boughtOn: string;
  /** In paise, before GST. */
  readonly cost: number;
  /** When it came to where it is. */
  readonly movedAt: string;
  /** When its technician last said they have it; null for never. */
  readonly checkedAt: string | null;
}

interface ToolRow {
  readonly id: string;
  readonly label: string;
  readonly code: string;
  readonly name: string;
  readonly state: string;
  readonly place: string | null;
  readonly bought_on: string;
  readonly cost: number;
  readonly moved_at: string;
  readonly repair_since: string | null;
  readonly checked_at: string | null;
  readonly missed_at: string | null;
  readonly not_received: number;
}

/** The transfer a unit, `u`, last went by. */
export const LAST_TRANSFER = `(SELECT e.transfer_id FROM stock_unit_events e
  WHERE e.unit_id = u.id AND e.transfer_id IS NOT NULL ORDER BY e.at DESC, e.rowid DESC LIMIT 1)`;

const TOOLS = `SELECT u.id, u.code AS label, c.code, c.name, u.state, u.moved_at, u.repair_since, u.checked_at, u.missed_at,
    COALESCE(u.place, (SELECT e.place FROM stock_unit_events e
      WHERE e.unit_id = u.id AND e.place IS NOT NULL ORDER BY e.at DESC, e.rowid DESC LIMIT 1)) AS place,
    COALESCE(u.bought_on, date(u.labelled_at, '+330 minutes')) AS bought_on,
    COALESCE(u.cost_paise, c.sku_cost_paise, c.unit_cost) AS cost,
    u.state = 'missing' AND EXISTS (SELECT 1 FROM stock_transfers s
      WHERE s.id = ${LAST_TRANSFER} AND s.shortfall = 'open') AS not_received
  FROM consumables c CROSS JOIN stock_units u INDEXED BY stock_units_by_item ON u.consumable_code = c.code
  WHERE c.tool = 1`;

function toolOf(row: ToolRow, places: ReadonlyMap<Place, StockPlace>): Tool {
  const place = places.get(row.place ?? "") ?? null;
  return {
    id: row.id,
    label: row.label,
    code: row.code,
    name: row.name,
    status: toolStatusOf({
      state: row.state,
      inKit: place?.kind === "kit",
      inRepair: row.repair_since !== null,
      missed: row.missed_at !== null,
      notReceived: row.not_received === 1,
    }),
    place,
    boughtOn: row.bought_on,
    cost: row.cost,
    movedAt: row.moved_at,
    checkedAt: row.checked_at,
  };
}

const placesById = async (db: D1Database): Promise<ReadonlyMap<Place, StockPlace>> =>
  new Map((await allPlaces(db)).map((place) => [place.id, place]));

/** Every tool we ever had, by its item's name and then its label. */
export async function allTools(db: D1Database): Promise<Tool[]> {
  const [places, { results }] = await Promise.all([
    placesById(db),
    db.prepare(`${TOOLS} ORDER BY c.name COLLATE NOCASE, u.serial`).all<ToolRow>(),
  ]);
  return results.map((row) => toolOf(row, places));
}

export async function toolById(db: D1Database, id: string): Promise<Tool | null> {
  const [places, row] = await Promise.all([
    placesById(db),
    db.prepare(`${TOOLS} AND u.id = ?1`).bind(id).first<ToolRow>(),
  ]);
  return row === null ? null : toolOf(row, places);
}

/** The tools with a technician: those their kit holds, and those on their way to it or not received. */
export async function toolsWith(db: D1Database, technicianId: string): Promise<Tool[]> {
  return (await allTools(db)).filter(
    (tool) => tool.place?.id === technicianId && tool.status !== "lost" && tool.status !== "retired",
  );
}

/** What happened to a tool, beside the states a unit passes through. */
export const TOOL_EVENTS = ["in_repair", "repaired", "checked", "not_found"] as const;

/** One line of a tool's history. */
export interface ToolEvent {
  readonly at: string;
  readonly what: string;
  /** Where it then was, or was going. */
  readonly place: StockPlace | null;
  /** The kit template it went in. */
  readonly template: string | null;
  /** Why it was lost, retired or sent for repair. */
  readonly note: string | null;
}

export interface ToolRecord {
  readonly tool: Tool;
  /** Whom it was bought from, and on which order; null for one added by hand. */
  readonly purchase: { readonly supplier: string; readonly order: number } | null;
  readonly history: readonly ToolEvent[];
}

/** A tool with whom it was bought from and its history, oldest first. */
export async function toolRecord(db: D1Database, id: string): Promise<ToolRecord | null> {
  const [tool, places, purchase, events] = await Promise.all([
    toolById(db, id),
    placesById(db),
    db
      .prepare(
        `SELECT s.name AS supplier, o.number AS "order"
         FROM stock_unit_events e JOIN receipt_lines l ON l.movement_id = e.movement_id
         JOIN receipts r ON r.id = l.receipt_id JOIN purchase_orders o ON o.id = r.po_id
         JOIN suppliers s ON s.id = o.supplier_id
         WHERE e.unit_id = ?1 LIMIT 1`,
      )
      .bind(id)
      .first<{ supplier: string; order: number }>(),
    db
      .prepare(
        `SELECT e.at, e.state AS what, e.place, d.template_name AS template, COALESCE(m.note, e.note) AS note
         FROM stock_unit_events e LEFT JOIN stock_transfers t ON t.id = e.transfer_id
         LEFT JOIN kit_deliveries d ON d.id = t.delivery_id LEFT JOIN stock_movements m ON m.id = e.movement_id
         WHERE e.unit_id = ?1 ORDER BY e.at, e.rowid`,
      )
      .bind(id)
      .all<{ at: string; what: string; place: string | null; template: string | null; note: string | null }>(),
  ]);
  if (tool === null) return null;
  return {
    tool,
    purchase,
    history: events.results.map((event) => ({ ...event, place: places.get(event.place ?? "") ?? null })),
  };
}
