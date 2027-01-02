// Transfers in transit (docs/decisions/0158-transfers-in-transit.md): stock sent to a warehouse, a hub or a stockroom
// leaves its place when it is sent, of the lots that expire soonest, and arrives only when the other end receives it,
// in full or short; until then it is in transit. One sent back before it arrives returns to where it left, of the
// same lots. Stock handed to a kit arrives at once, as every transfer did before (src/domain/inventory/stock.ts), unless it
// waits for the technician to scan it in (docs/decisions/0164-the-kit-screen.md).
//
// Receiving and sending back each settle the transfer in the first statement of their batch, and every row after it
// is written only where that statement settled it, so two people settling one transfer at once settle it once. A
// technician receiving part of a hair system's top-up may keep the rest on its way: the transfer then carries less and
// stays in transit.

import { auditStatementIfWritten, auditStatementWhen, type AuditEntry } from "../platform/audit.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { notFree } from "./free-stock.ts";
import { takeOut } from "./stock-leaving.ts";
import { lotMoves, type LotTake } from "./stock-lots.ts";
import { placeById, type Place } from "./stock-places.ts";
import { labelledAs, piecesArriving, unitChanges } from "./stock-units.ts";
import {
  consumableExists,
  kindOf,
  movementStatementWhen,
  transferStock,
  unitWritten,
  type Moved,
  type Answered,
  type Moving,
  type Written,
} from "./stock.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";

/** A transfer still on its way, as the Stock page lists it. */
export interface InTransit {
  readonly id: string;
  readonly code: string;
  readonly quantity: number;
  readonly from: Place;
  readonly to: Place;
  readonly sentAt: string;
  readonly sentBy: string;
}

export interface TransferRow {
  readonly id: string;
  readonly consumable_code: string;
  readonly quantity: number;
  readonly from_place: string;
  readonly to_place: string;
  readonly state: "in_transit" | "received" | "cancelled";
  readonly sent_at: string;
  readonly sent_by: string;
}

export const TRANSFER_COLUMNS = "id, consumable_code, quantity, from_place, to_place, state, sent_at, sent_by";

const inTransitOf = (row: TransferRow): InTransit => ({
  id: row.id,
  code: row.consumable_code,
  quantity: row.quantity,
  from: row.from_place,
  to: row.to_place,
  sentAt: row.sent_at,
  sentBy: row.sent_by,
});

/** Every transfer on its way, the oldest first. */
export async function inTransit(db: D1Database): Promise<InTransit[]> {
  const { results } = await db
    .prepare(`SELECT ${TRANSFER_COLUMNS} FROM stock_transfers WHERE state = 'in_transit' ORDER BY sent_at`)
    .all<TransferRow>();
  return results.map(inTransitOf);
}

function entry(
  action: "stock.send" | "stock.receive_transfer" | "stock.send_back",
  code: string,
  written: Written,
  detail: AuditEntry["detail"],
): AuditEntry {
  return {
    surface: written.actor.kind === "technician" ? "tech" : "ops",
    actor: written.actor,
    action,
    subject: { kind: "consumable", id: code },
    requestId: written.requestId,
    detail,
  };
}

/** Whether the item has been sent to the place since a time, but for so many the same press sent: placeholders for each. */
const sentSince = (code: string, place: string, since: string, own: string) =>
  `(SELECT COUNT(*) FROM stock_transfers WHERE consumable_code = ${code} AND to_place = ${place}
     AND sent_at >= ${since} AND state <> 'cancelled') > ${own}`;

const stillOpen = (place: string) => `EXISTS (SELECT 1 FROM stock_places WHERE id = ${place} AND active = 1)`;

/** Where a unit a transfer carries is until it arrives. */
const IN_TRANSIT = ["in_transit"] as const;

/** What a move answers, as one more condition of its first write, and that condition's bind; neither where it answers nothing. */
const answering = (answers: Answered | undefined) => ({
  answered: answers === undefined ? [] : [answers.id],
  stands: (id: string) => (answers === undefined ? "" : ` AND ${answers.stands(id)}`),
});

/**
 * Stock moved from one place to another: handed over at once to a kit, or sent to any other place, or to a kit that
 * waits for its technician's scan, leaving its own now and arriving when received, always at a place still open. Sent
 * from a list read at `listedAt`, it is refused where the same need has been met since, by anyone and from any screen,
 * both pressing at once included, but for the `sentWith` this press has sent there already. It then takes only what is
 * free to send and still good on `goodOn` (./free-stock.ts), as the list counts no other; to a kit, only for its scan.
 */
export function sendStock(db: D1Database, input: Moving & { listedAt?: never }, written: Written): Promise<Moved>;
export function sendStock(db: D1Database, input: Moving, written: Written): Promise<Moved | Refusal<"already_sent">>;
export async function sendStock(
  db: D1Database,
  input: Moving,
  written: Written,
): Promise<Moved | Refusal<"already_sent">> {
  const to = await placeById(db, input.to);
  if (to?.active === false) return refusal("invalid_request", ["place_id"]);
  const atOnce = to?.kind === "kit" && input.waitForScan !== true;
  // Handed over at once, it would pass by all that a transfer from the list is held to.
  if (atOnce && (input.listedAt ?? null) !== null) return refusal("invalid_request", ["wait_for_scan"]);
  if (to === null || atOnce || input.from === input.to) return transferStock(db, input, written);
  if (!(await consumableExists(db, input.code))) return refusal("invalid_request", ["consumable_code"]);
  const fromKind = await kindOf(db, input.from);
  if (fromKind === null) return refusal("invalid_request", ["from"]);
  const [transferId, out] = [crypto.randomUUID(), crypto.randomUUID()];
  const detail = { quantity: input.quantity, from: input.from, to: input.to, transfer: transferId };
  const movement = { code: input.code, reason: "transferred", transferId, note: null } as const;
  const since =
    input.listedAt === undefined || input.listedAt === null ? null : [input.to, input.listedAt, input.sentWith ?? 0];
  const today = indiaDate(written.now);
  const goodOn = input.goodOn ?? today;
  const freeOn = goodOn < today ? today : goodOn;
  const leaves = { ...input, place: input.from, freeOn: since === null ? null : freeOn };
  const { answered, stands } = answering(input.answers);
  const left = await takeOut(db, leaves, ({ units, takes }, leaving) => [
    movementStatementWhen(
      db,
      { movement: { ...movement, place: input.from, kind: fromKind, quantity: -input.quantity }, id: out },
      written,
      since === null
        ? {
            sql: `${leaving.sql} AND ${stillOpen("?19")}${stands("?20")}`,
            binds: [...leaving.binds, input.to, ...answered],
          }
        : {
            sql: `${leaving.sql} AND ${stillOpen("?19")} AND NOT ${sentSince("?13", "?19", "?20", "?21")}
              AND (SELECT quantity FROM stock_balances WHERE consumable_code = ?13 AND place = ?14)
                - ${notFree("?13", "?14", "?22")} >= ?15${stands("?23")}`,
            binds: [...leaving.binds, ...since, freeOn, ...answered],
          },
    ),
    db
      .prepare(
        `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at)
         SELECT ?1, ?2, ?3, ?4, ?5, 'in_transit', ?6, ?7 WHERE EXISTS (SELECT 1 FROM stock_movements WHERE id = ?8)`,
      )
      .bind(
        transferId,
        input.code,
        input.quantity,
        input.from,
        input.to,
        written.actor.id,
        written.now.toISOString(),
        out,
      ),
    auditStatementIfWritten(db, entry("stock.send", input.code, written, detail), written.now, {
      table: "stock_movements",
      id: out,
    }),
    ...lotMoves(db, { movementId: out, place: input.from, takes, sign: -1 }),
    ...unitChanges(db, {
      units,
      state: "in_transit",
      place: input.to,
      movementId: out,
      transferId,
      from: { states: ["held"], place: input.from },
      ...unitWritten(written),
    }),
    ...(input.answers?.settle(transferId) ?? []),
  ]);
  if (left.ok) return { ok: true, lowered: [input.from] };
  if ((await placeById(db, input.to))?.active !== true) return refusal("invalid_request", ["place_id"]);
  if (since === null) return left;
  const sent = await db
    .prepare(`SELECT ${sentSince("?1", "?2", "?3", "?4")} AS already`)
    .bind(input.code, ...since)
    .first<{ already: number }>();
  return sent?.already === 1 ? refusal("already_sent") : left;
}

/**
 * What a transfer still carries of each lot, what it took as it left less any part already received, soonest to
 * expire first, up to `quantity` of it.
 */
export async function lotsSent(db: D1Database, transferId: string, quantity: number): Promise<LotTake[]> {
  const { results } = await db
    .prepare(
      `SELECT lm.lot_id, -SUM(lm.quantity) AS sent FROM stock_movements m
       JOIN stock_lot_moves lm ON lm.movement_id = m.id JOIN stock_lots l ON l.id = lm.lot_id
       WHERE m.transfer_id = ?1 GROUP BY lm.lot_id HAVING SUM(lm.quantity) < 0
       ORDER BY l.recalled_at IS NOT NULL, l.expires_on IS NULL, l.expires_on, l.received_at`,
    )
    .bind(transferId)
    .all<{ lot_id: string; sent: number }>();
  const takes: LotTake[] = [];
  let left = quantity;
  for (const lot of results) {
    if (left <= 0) break;
    const taken = Math.min(left, lot.sent);
    takes.push({ lotId: lot.lot_id, quantity: taken });
    left -= taken;
  }
  return takes;
}

/**
 * What a transfer brings of each lot, and its units' changes, each written only where this request settled it: of a
 * hair system, the units named, or its units before its pieces never labelled; any not arriving went missing on the
 * way. Null where units are named that the transfer does not carry.
 */
async function arrivingAt(
  db: D1Database,
  arrival: { readonly transfer: TransferRow; readonly arrived: number; readonly named: readonly string[] | null },
  settled: { readonly place: Place; readonly movementId: string | null; readonly settlement: string; written: Written },
): Promise<{ readonly takes: readonly LotTake[]; readonly units: D1PreparedStatement[] } | null> {
  const { transfer, arrived, named } = arrival;
  if ((await labelledAs(db, transfer.consumable_code)) === null) {
    return named === null ? { takes: await lotsSent(db, transfer.id, arrived), units: [] } : null;
  }
  const arriving = await piecesArriving(db, transfer, arrived, named);
  if (arriving === null) return null;
  const when = {
    sql: "EXISTS (SELECT 1 FROM stock_transfers WHERE id = ? AND settlement_id = ?)",
    binds: [transfer.id, settled.settlement],
  };
  const moved = { movementId: settled.movementId, from: { states: IN_TRANSIT }, ...unitWritten(settled.written) };
  return {
    takes: arriving.takes,
    units: [
      ...unitChanges(db, { ...moved, units: arriving.units, state: "held", place: settled.place }, when),
      ...unitChanges(db, { ...moved, units: arriving.lost, state: "missing", place: null }, when),
    ],
  };
}

/** A transfer received, or sent back; refused, or settled already by someone else. */
export type Settled =
  | { readonly ok: true; readonly touched: readonly Place[] }
  | Refusal<"invalid_request">
  | Refusal<"not_found">
  | Refusal<"transfer_settled">;

interface Settlement {
  readonly back: boolean;
  readonly arrived: number | null;
  readonly note: string | null;
  readonly units?: readonly string[] | null;
  /** Whether what did not arrive is left open, for ops to find or call lost. */
  readonly shortfallOpen?: boolean;
}

/**
 * A transfer settled: received at the place it was sent to, `arrived` of it, the rest lost on the way; or sent back,
 * all of it arriving where it left.
 */
async function settle(db: D1Database, input: Settlement & { readonly id: string }, written: Written): Promise<Settled> {
  const transfer = await db
    .prepare(`SELECT ${TRANSFER_COLUMNS} FROM stock_transfers WHERE id = ?1`)
    .bind(input.id)
    .first<TransferRow>();
  if (transfer === null) return refusal("not_found");
  if (transfer.state !== "in_transit") return refusal("transfer_settled");
  const settling = await settlementOf(db, transfer, input, written);
  if (!settling.ok) return settling;
  const { arrived, settlement, statements } = settling;
  const place = input.back ? transfer.from_place : transfer.to_place;
  const detail = { transfer: transfer.id, quantity: transfer.quantity, arrived, place };
  const action = input.back ? "stock.send_back" : "stock.receive_transfer";
  const [settled] = await db.batch([
    ...statements,
    auditStatementWhen(
      db,
      entry(action, transfer.consumable_code, written, detail),
      written.now,
      settledBy(transfer.id, settlement, 10),
    ),
  ]);
  // Another request settled it between the read and this batch, which then wrote nothing.
  if (settled?.meta.changes !== 1) return refusal("transfer_settled");
  return { ok: true, touched: [place] };
}

/** Whether the settlement named is the one that settled a transfer, its placeholders from ?first. */
const settledBy = (transferId: string, settlement: string, first: number) => ({
  sql: `EXISTS (SELECT 1 FROM stock_transfers WHERE id = ?${String(first)} AND settlement_id = ?${String(first + 1)})`,
  binds: [transferId, settlement],
});

/** A transfer's settling, ready to write: how much of it arrived, its token, and its statements. */
interface Settling {
  readonly ok: true;
  readonly arrived: number;
  readonly settlement: string;
  readonly statements: D1PreparedStatement[];
}

/**
 * The statements that settle a transfer still on its way. The first settles it, unless another request did, and the
 * rest are written only where it did. Its audit entry is the caller's.
 */
export async function settlementOf(
  db: D1Database,
  transfer: TransferRow,
  input: Settlement,
  written: Written,
): Promise<Settling | Refusal<"invalid_request">> {
  const arrived = input.back ? transfer.quantity : (input.units?.length ?? input.arrived ?? transfer.quantity);
  if (arrived > transfer.quantity) return refusal("invalid_request", ["received"]);
  const place = input.back ? transfer.from_place : transfer.to_place;
  const kind = await kindOf(db, place);
  if (kind === null) return refusal("invalid_request", ["id"]);
  const at = written.now.toISOString();
  const into = crypto.randomUUID();
  const settlement = crypto.randomUUID();
  const movementId = arrived > 0 ? into : null;
  const arrival = { transfer, arrived, named: input.units ?? null };
  const arriving = await arrivingAt(db, arrival, { place, movementId, settlement, written });
  if (arriving === null) return refusal("invalid_request", ["units"]);
  const movement = movementStatementWhen(
    db,
    {
      id: into,
      movement: {
        code: transfer.consumable_code,
        place,
        kind,
        quantity: arrived,
        reason: "transferred",
        transferId: transfer.id,
        note: input.note,
      },
    },
    written,
    settledBy(transfer.id, settlement, 13),
  );
  const shortfall = input.shortfallOpen === true && arrived < transfer.quantity ? "open" : null;
  const statements = [
    db
      .prepare(
        `UPDATE stock_transfers SET state = ?2, received_quantity = ?3, note = ?4, settled_by = ?5, settled_at = ?6,
           settlement_id = ?7, shortfall = ?8
         WHERE id = ?1 AND state = 'in_transit'`,
      )
      .bind(
        transfer.id,
        input.back ? "cancelled" : "received",
        input.back ? null : arrived,
        input.note,
        written.actor.id,
        at,
        settlement,
        shortfall,
      ),
    ...(arrived > 0 ? [movement] : []),
    ...lotMoves(db, { movementId: into, place, takes: arriving.takes, sign: 1 }),
    ...arriving.units,
  ];
  return { ok: true, arrived, settlement, statements };
}

/**
 * Of a hair system's transfer, the units named received and the rest kept on its way, the transfer carrying that much
 * less; written only while it still carries what was read, so two receipts at once land once. Null where every unit
 * it carries is named, for the transfer to be settled.
 */
async function receivePart(
  db: D1Database,
  id: string,
  units: readonly string[],
  written: Written,
): Promise<Settled | null> {
  const transfer = await db
    .prepare(`SELECT ${TRANSFER_COLUMNS} FROM stock_transfers WHERE id = ?1`)
    .bind(id)
    .first<TransferRow>();
  if (transfer?.state !== "in_transit" || units.length >= transfer.quantity) return null;
  const place = transfer.to_place;
  const kind = await kindOf(db, place);
  if (kind === null) return refusal("invalid_request", ["id"]);
  const arriving = await piecesArriving(db, transfer, units.length, units);
  if (arriving === null) return refusal("invalid_request", ["units"]);
  const into = crypto.randomUUID();
  const code = transfer.consumable_code;
  const movement = {
    code,
    place,
    kind,
    quantity: units.length,
    reason: "transferred",
    transferId: id,
    note: null,
  } as const;
  const stillCarries = {
    sql: "EXISTS (SELECT 1 FROM stock_transfers WHERE id = ?13 AND state = 'in_transit' AND quantity = ?14)",
    binds: [id, transfer.quantity],
  };
  const rest = transfer.quantity - units.length;
  const detail = { transfer: id, quantity: transfer.quantity, arrived: units.length, place, on_its_way: rest };
  const [, carried] = await db.batch([
    movementStatementWhen(db, { id: into, movement }, written, stillCarries),
    db
      .prepare(
        "UPDATE stock_transfers SET quantity = ?2 WHERE id = ?1 AND EXISTS (SELECT 1 FROM stock_movements WHERE id = ?3)",
      )
      .bind(id, rest, into),
    auditStatementWhen(db, entry("stock.receive_transfer", code, written, detail), written.now, {
      sql: "EXISTS (SELECT 1 FROM stock_movements WHERE id = ?10)",
      binds: [into],
    }),
    ...lotMoves(db, { movementId: into, place, takes: arriving.takes, sign: 1 }),
    ...unitChanges(db, {
      units: arriving.units,
      state: "held",
      place,
      movementId: into,
      from: { states: IN_TRANSIT },
      ...unitWritten(written),
    }),
  ]);
  // Another receipt, or a settlement, changed what it carries between the read and this batch.
  if (carried?.meta.changes !== 1) return refusal("transfer_settled");
  return { ok: true, touched: [place] };
}

/**
 * The transfer received at the place it was sent to: `received` of it, all of it by default, or of a hair system the
 * units named, the rest lost on the way, or with `restOnItsWay` still to come.
 */
export async function receiveTransfer(
  db: D1Database,
  id: string,
  input: {
    readonly received: number | null;
    readonly note: string | null;
    readonly units?: readonly string[] | null;
    readonly restOnItsWay?: boolean;
  },
  written: Written,
): Promise<Settled> {
  const units = input.units ?? null;
  const part = input.restOnItsWay === true && units !== null ? await receivePart(db, id, units, written) : null;
  return part ?? settle(db, { id, back: false, arrived: input.received, note: input.note, units }, written);
}

/** The transfer sent back to where it left, before it arrived. */
export function sendBack(db: D1Database, id: string, written: Written): Promise<Settled> {
  return settle(db, { id, back: true, arrived: null, note: null }, written);
}
