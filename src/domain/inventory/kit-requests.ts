// A technician's request of ops for items (docs/decisions/0378-tools-and-kits.md): any consumable or tool, with why.
// After extra use or a spill they say what is left, which corrects their kit's count. Open until ops send it or decline
// it, or the technician takes it back; one open a kit at a time, which asking again replaces.

import { indiaDate } from "../../lib/india-time.ts";
import type { RequestReason } from "../../config/kit-requests.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import { auditStatementWhen, type AuditEntry } from "../platform/audit.ts";
import { count, type Written } from "./stock.ts";

/** An item asked for, in base units, with the words its SKU is counted in. */
interface RequestedItem {
  readonly code: string;
  readonly name: string;
  readonly quantity: number;
  readonly unit: string;
  readonly sku: string;
  readonly skuSize: number;
  /** What the technician's kit holds of it. */
  readonly held: number;
}

/** An open request. Its reason is null for one from before reasons were asked. */
export interface KitRequest {
  readonly id: string;
  readonly requestedAt: string;
  readonly reason: RequestReason | null;
  readonly note: string | null;
  readonly items: readonly RequestedItem[];
}

/** A request's items, `r.items`, as RequestedItem, in SQL. */
const REQUESTED_ITEMS = `(SELECT json_group_array(json_object('code', c.code, 'name', c.name,
    'quantity', j.value ->> 'quantity', 'unit', c.unit, 'sku', COALESCE(c.sku, c.unit), 'skuSize', c.sku_size,
    'held', COALESCE(b.quantity, 0)))
  FROM json_each(r.items) j JOIN consumables c ON c.code = j.value ->> 'code'
    LEFT JOIN stock_balances b ON b.consumable_code = c.code AND b.place = r.technician_id)`;

/** The technician's open request; null for none. */
export async function openRequestOf(db: D1Database, technicianId: string): Promise<KitRequest | null> {
  const row = await db
    .prepare(
      `SELECT r.id, r.requested_at, r.reason, r.note, ${REQUESTED_ITEMS} AS items
       FROM kit_requests r INDEXED BY kit_requests_open WHERE r.technician_id = ?1 AND r.settled_at IS NULL`,
    )
    .bind(technicianId)
    .first<{ id: string; requested_at: string; reason: RequestReason | null; note: string | null; items: string }>();
  if (row === null) return null;
  return {
    id: row.id,
    requestedAt: row.requested_at,
    reason: row.reason,
    note: row.note,
    items: JSON.parse(row.items) as RequestedItem[],
  };
}

interface Asked {
  /** The phone's own, so one tried again is asked once. */
  readonly id: string;
  readonly technicianId: string;
  /** The request open on the phone, which this one takes the place of; null for none. */
  readonly replaces: string | null;
  readonly reason: RequestReason;
  readonly note: string | null;
  readonly items: readonly {
    readonly code: string;
    readonly skus: number;
    /** What their kit has left of it now, in base units, which its count is put right by. */
    readonly left: number | null;
  }[];
}

/** What a technician may ask for: anything still offered but a hair system, which comes for its own fit. */
export interface Requestable {
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly sku: string;
  readonly skuSize: number;
  readonly tool: boolean;
  /** What their kit's count says it holds, in base units. */
  readonly held: number;
}

export async function requestable(db: D1Database, technicianId: string, today: string): Promise<Requestable[]> {
  const { results } = await db
    .prepare(
      `SELECT c.code, c.name, c.unit, COALESCE(c.sku, c.unit) AS sku, c.sku_size, c.tool,
         COALESCE(b.quantity, 0) AS held
       FROM consumables c LEFT JOIN stock_balances b ON b.consumable_code = c.code AND b.place = ?1
       WHERE (c.retired_date IS NULL OR c.retired_date > ?2)
         AND NOT EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = c.code)
       ORDER BY c.name COLLATE NOCASE`,
    )
    .bind(technicianId, today)
    .all<{ code: string; name: string; unit: string; sku: string; sku_size: number; tool: number; held: number }>();
  return results.map((row) => ({
    code: row.code,
    name: row.name,
    unit: row.unit,
    sku: row.sku,
    skuSize: row.sku_size,
    tool: row.tool === 1,
    held: row.held,
  }));
}

const askedAlready = async (db: D1Database, asked: Asked): Promise<boolean> =>
  (await requestFrom(db, asked.id)) === asked.technicianId;

/** What a request's count of an item changed its kit by, where it was made before the request failed; null if not. */
const countedBy = (
  db: D1Database,
  { id, place }: { readonly id: string; readonly place: string },
): Promise<number | null> =>
  db
    .prepare("SELECT quantity FROM stock_movements WHERE id = ?1 AND technician_id = ?2")
    .bind(id, place)
    .first<number>("quantity");

/**
 * Asks ops for items, in place of the request open. A kit's count is put right first, so one tried again asks the same.
 * Refused, naming `items`, for one named twice or that nobody may ask for; or where the request open is not the one
 * the phone shows (not_changeable).
 */
export async function askForItems(
  db: D1Database,
  asked: Asked,
  written: Written,
): Promise<{ readonly ok: true; readonly lowered: boolean } | Refusal<"invalid_request"> | Refusal<"not_changeable">> {
  if (await askedAlready(db, asked)) return { ok: true, lowered: false };
  const offered = new Map(
    (await requestable(db, asked.technicianId, indiaDate(written.now))).map((item) => [item.code, item]),
  );
  const codes = new Set(asked.items.map((item) => item.code));
  if (codes.size !== asked.items.length || [...codes].some((code) => !offered.has(code))) {
    return refusal("invalid_request", ["items"]);
  }
  const open = await openRequestOf(db, asked.technicianId);
  if ((open?.id ?? null) !== asked.replaces) return refusal("not_changeable");
  /** How far below its count each item was found, in base units. */
  const below = new Map<string, number>();
  for (const { code, left } of asked.items) {
    const item = offered.get(code);
    if (left === null || item === undefined || item.tool) continue;
    const found = { id: `${asked.id}:${code}`, code, place: asked.technicianId, counted: left, note: null };
    const counted = await countedBy(db, found);
    if (counted === null && left !== item.held) await count(db, found, written);
    const change = counted ?? left - item.held;
    if (change < 0) below.set(code, -change);
  }
  const items = asked.items.map(({ code, skus }) => ({
    code,
    quantity: skus * (offered.get(code)?.skuSize ?? 1),
    // Used beyond what its visits record, which Usage counts as theirs (./stock-usage.ts).
    ...(asked.reason === "used_extra" && below.has(code) ? { extra: below.get(code) } : {}),
  }));
  const { id, technicianId, replaces } = asked;
  const at = written.now.toISOString();
  const [, sent] = await db.batch([
    takenBack(db, { id: replaces, technicianId }, at),
    db
      .prepare(
        `INSERT OR IGNORE INTO kit_requests (id, technician_id, items, requested_at, reason, note)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE ?7 IS NULL OR EXISTS (SELECT 1 FROM kit_requests
           WHERE id = ?7 AND technician_id = ?2 AND outcome = 'cancelled' AND settled_at = ?4)`,
      )
      .bind(id, technicianId, JSON.stringify(items), at, asked.reason, asked.note, replaces),
    auditStatementWhen(
      db,
      entry("items.request", technicianId, written, { request: id, items: items.length }),
      written.now,
      { sql: "EXISTS (SELECT 1 FROM kit_requests WHERE id = ?10 AND requested_at = ?11)", binds: [id, at] },
    ),
  ]);
  if (sent?.meta.changes === 1 || (await askedAlready(db, asked))) return { ok: true, lowered: below.size > 0 };
  return refusal("not_changeable");
}

/** A technician's own open request, taken back; nothing, for one of null. */
const takenBack = (
  db: D1Database,
  request: { readonly id: string | null; readonly technicianId: string },
  at: string,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE kit_requests SET settled_at = ?3, outcome = 'cancelled'
       WHERE id = ?1 AND technician_id = ?2 AND settled_at IS NULL`,
    )
    .bind(request.id, request.technicianId, at);

function entry(
  action: "items.request" | "items.cancel" | "items.restore" | "items.decline",
  technicianId: string,
  written: Written,
  detail: AuditEntry["detail"],
): AuditEntry {
  return {
    surface: written.actor.kind === "technician" ? "tech" : "ops",
    actor: written.actor,
    action,
    subject: { kind: "technician", id: technicianId },
    requestId: written.requestId,
    detail,
  };
}

/** The technician's own open request taken back, now or before. One ops settled first stays as it was, and says so. */
export async function cancelRequest(
  db: D1Database,
  request: { readonly id: string; readonly technicianId: string },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"not_changeable">> {
  const at = written.now.toISOString();
  await db.batch([
    takenBack(db, request, at),
    auditStatementWhen(
      db,
      entry("items.cancel", request.technicianId, written, { request: request.id }),
      written.now,
      settledAs(request.id, "cancelled", at),
    ),
  ]);
  return (await isTakenBack(db, request)) ? { ok: true } : refusal("not_changeable");
}

/** Whether a request is this technician's and stands taken back. */
async function isTakenBack(
  db: D1Database,
  request: { readonly id: string; readonly technicianId: string },
): Promise<boolean> {
  const found = await db
    .prepare("SELECT 1 AS found FROM kit_requests WHERE id = ?1 AND technician_id = ?2 AND outcome = 'cancelled'")
    .bind(request.id, request.technicianId)
    .first<number>("found");
  return found !== null;
}

/**
 * Whether request `id` is one `technician` took back and has asked for nothing since: rows are kept in the order they
 * were asked, so only later ones are read.
 */
const backInReach = (id: string, technician: string) =>
  `EXISTS (SELECT 1 FROM kit_requests r WHERE r.id = ${id} AND r.technician_id = ${technician} AND r.outcome = 'cancelled'
     AND NOT EXISTS (SELECT 1 FROM kit_requests n WHERE n.rowid > r.rowid AND n.technician_id = r.technician_id))`;

/**
 * The technician's own request, taken back, open again as it was; what their kit's count was put right by stays.
 * Refused where they had not taken it back (not_found), or have asked for something since (not_changeable).
 */
export async function restoreRequest(
  db: D1Database,
  request: { readonly id: string; readonly technicianId: string },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"not_found"> | Refusal<"not_changeable">> {
  const { id, technicianId } = request;
  // The entry first, while the request still stands as taken back: a second try finds it open and writes neither.
  const [, opened] = await db.batch([
    auditStatementWhen(db, entry("items.restore", technicianId, written, { request: id }), written.now, {
      sql: backInReach("?10", "?11"),
      binds: [id, technicianId],
    }),
    db
      .prepare(`UPDATE kit_requests SET settled_at = NULL, outcome = NULL WHERE id = ?1 AND ${backInReach("?1", "?2")}`)
      .bind(id, technicianId),
  ]);
  if (opened?.meta.changes === 1) return { ok: true };
  return refusal((await isTakenBack(db, request)) ? "not_changeable" : "not_found");
}

/** Whether a request was settled so at this moment, its placeholders from ?10. */
const settledAs = (id: string, outcome: "cancelled" | "declined", at: string) => ({
  sql: "EXISTS (SELECT 1 FROM kit_requests WHERE id = ?10 AND outcome = ?11 AND settled_at = ?12)",
  binds: [id, outcome, at],
});

/** The technician a request is from; null for no such request. */
export const requestFrom = (db: D1Database, id: string): Promise<string | null> =>
  db.prepare("SELECT technician_id FROM kit_requests WHERE id = ?1").bind(id).first<string>("technician_id");

/** A request ops decline, with why, which its technician is told. */
export async function declineRequest(
  db: D1Database,
  declined: { readonly id: string; readonly technicianId: string; readonly reason: string },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"not_changeable">> {
  const { technicianId } = declined;
  const at = written.now.toISOString();
  const [settled] = await db.batch([
    db
      .prepare(
        `UPDATE kit_requests SET settled_at = ?2, outcome = 'declined', declined_reason = ?3
         WHERE id = ?1 AND settled_at IS NULL`,
      )
      .bind(declined.id, at, declined.reason),
    auditStatementWhen(
      db,
      entry("items.decline", technicianId, written, { request: declined.id }),
      written.now,
      settledAs(declined.id, "declined", at),
    ),
    db
      .prepare(
        `INSERT OR IGNORE INTO tech_alerts (id, technician_id, kind, date, once_key, sent_at, note)
         SELECT ?1, ?2, 'request_declined', ?3, ?4, ?5, ?6
         WHERE EXISTS (SELECT 1 FROM kit_requests WHERE id = ?7 AND outcome = 'declined' AND settled_at = ?5)`,
      )
      .bind(
        crypto.randomUUID(),
        technicianId,
        indiaDate(written.now),
        `declined:${declined.id}`,
        at,
        declined.reason,
        declined.id,
      ),
  ]);
  return settled?.meta.changes === 1 ? { ok: true } : refusal("not_changeable");
}
