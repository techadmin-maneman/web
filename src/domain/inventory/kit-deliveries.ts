// What is sent to a technician (docs/decisions/0378-tools-and-kits.md): their kit, once, when they join, and items
// after. Each consumable in it, and each tool's piece, is a stock transfer (./stock-transit.ts), so it leaves its place
// now and reaches the kit when the technician receives it, all in one go, saying what did not come. What did not is
// theirs no longer, and ops find it back where it left, or lost.
//
// A delivery's first statement writes it only while everything in it is there to send, and every other statement only
// where it carries this request's token, so it goes whole or not at all.

import { indiaDate } from "../../lib/india-time.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import { auditStatementWhen, type AuditEntry } from "../platform/audit.ts";
import { hasKit } from "./kit-issued.ts";
import { lotsStillHeld } from "./stock-leaving.ts";
import { lotMoves, soonestFirst, type LotTake } from "./stock-lots.ts";
import type { Place } from "./stock-places.ts";
import { settlementOf, TRANSFER_COLUMNS, type TransferRow } from "./stock-transit.ts";
import { unitChanges } from "./stock-units.ts";
import { kindOf, movementStatementWhen, unitWritten, type Written } from "./stock.ts";

/** What is on its way to a kit of each item, in base units, however it was sent. */
export async function comingTo(
  db: D1Database,
  kit: Place,
): Promise<readonly { readonly code: string; readonly quantity: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT consumable_code AS code, SUM(quantity) AS quantity FROM stock_transfers INDEXED BY stock_transfers_in_transit
       WHERE state = 'in_transit' AND to_place = ?1 GROUP BY consumable_code`,
    )
    .bind(kit)
    .all<{ code: string; quantity: number }>();
  return results;
}

/** What is sent: the console's own ID for it, so a send tried again is sent once. */
interface Sending {
  readonly id: string;
  readonly technicianId: string;
  readonly kind: "kit" | "items";
  readonly templateId: string | null;
  /** The technician's request it answers. */
  readonly requestId: string | null;
  readonly from: Place;
  /** Each item once, in SKUs; a tool's pieces as they come, or the one named. */
  readonly lines: readonly { readonly code: string; readonly quantity: number; readonly unit?: string }[];
  /** Refused with already_sent where anything went under its ID before, received since or not. */
  readonly unlessSent?: boolean;
}

export type Sent =
  | { readonly ok: true; readonly lowered: readonly Place[] }
  | Refusal<"invalid_request">
  | Refusal<"not_changeable">
  | Refusal<"already_sent">;

/** One transfer of a delivery: so much of a consumable, or one piece of a tool. */
interface Parcel {
  readonly code: string;
  readonly quantity: number;
  readonly takes: readonly LotTake[];
  readonly unit: string | null;
}

interface Item {
  readonly code: string;
  readonly sku_size: number;
  readonly tool: number;
  readonly held: number;
}

/** The items sent, with what their place holds of each; no hair system, which goes to a kit for its own fit. */
async function itemsOf(db: D1Database, codes: readonly string[], from: Place): Promise<Map<string, Item>> {
  const { results } = await db
    .prepare(
      `SELECT c.code, c.sku_size, c.tool, COALESCE(b.quantity, 0) AS held
       FROM consumables c LEFT JOIN stock_balances b ON b.consumable_code = c.code AND b.place = ?2
       WHERE c.code IN (SELECT value FROM json_each(?1))
         AND NOT EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = c.code)`,
    )
    .bind(JSON.stringify(codes), from)
    .all<Item>();
  return new Map(results.map((item) => [item.code, item]));
}

/** A tool's pieces a place can send, the first labelled first: none in repair. */
async function piecesToSend(db: D1Database, code: string, from: Place) {
  const { results } = await db
    .prepare(
      `SELECT id, lot_id FROM stock_units INDEXED BY stock_units_held
       WHERE place = ?1 AND consumable_code = ?2 AND state = 'held' AND repair_since IS NULL ORDER BY serial`,
    )
    .bind(from, code)
    .all<{ id: string; lot_id: string | null }>();
  return results;
}

/** The line's parcels; null where its place has not enough. */
async function parcelsOf(
  db: D1Database,
  line: Sending["lines"][number],
  item: Item,
  from: Place,
): Promise<Parcel[] | null> {
  const { code } = line;
  if (item.tool === 1) {
    const there = await piecesToSend(db, code, from);
    const pieces = line.unit === undefined ? there.slice(0, line.quantity) : there.filter(({ id }) => id === line.unit);
    if (pieces.length < line.quantity) return null;
    return pieces.map(({ id, lot_id }) => ({
      code,
      quantity: 1,
      takes: lot_id === null ? [] : [{ lotId: lot_id, quantity: 1 }],
      unit: id,
    }));
  }
  const quantity = line.quantity * item.sku_size;
  if (quantity > item.held) return null;
  return [{ code, quantity, takes: await soonestFirst(db, { code, quantity, place: from }), unit: null }];
}

/** Whether a delivery, earlier in the same batch, is this request's, its placeholders from ?first. */
const sentBy = (id: string, token: string, first: number) => ({
  sql: `EXISTS (SELECT 1 FROM kit_deliveries WHERE id = ?${String(first)} AND token = ?${String(first + 1)})`,
  binds: [id, token],
});

/** What became of the delivery sent under this ID: the same one, tried again; or another, refused. Null for none. */
async function sentBefore(db: D1Database, sending: Sending): Promise<Sent | null> {
  const { results } = await db
    .prepare(
      `SELECT t.consumable_code AS code, SUM(t.quantity) / c.sku_size AS quantity, d.from_place
       FROM kit_deliveries d JOIN stock_transfers t ON t.delivery_id = d.id JOIN consumables c ON c.code = t.consumable_code
       WHERE d.id = ?1 AND d.technician_id = ?2 GROUP BY t.consumable_code`,
    )
    .bind(sending.id, sending.technicianId)
    .all<{ code: string; quantity: number; from_place: string }>();
  if (results.length === 0) return null;
  if (sending.unlessSent === true) return refusal("already_sent");
  const sent = new Map(results.map((row) => [row.code, row.quantity]));
  const same =
    results.every((row) => row.from_place === sending.from) &&
    sent.size === sending.lines.length &&
    sending.lines.every((line) => sent.get(line.code) === line.quantity);
  return same ? { ok: true, lowered: [] } : refusal("not_changeable");
}

/**
 * Sends a technician their kit, or items. Refused where they have their kit, the request it answers is settled, or
 * something else was sent under its ID (not_changeable), or anything was, for one that asks (already_sent); or, naming `lines.<code>`, where the place it is sent from has
 * not enough of an item.
 */
export async function sendDelivery(db: D1Database, sending: Sending, written: Written, tries = 3): Promise<Sent> {
  const { from } = sending;
  const before = await sentBefore(db, sending);
  if (before !== null) return before;
  const fromKind = await kindOf(db, from);
  if (fromKind === null) return refusal("invalid_request", ["from"]);
  const items = await itemsOf(
    db,
    sending.lines.map((line) => line.code),
    from,
  );
  if (items.size !== sending.lines.length) return refusal("invalid_request", ["lines"]);
  const parcels: Parcel[] = [];
  const lacking: string[] = [];
  for (const line of sending.lines) {
    const item = items.get(line.code);
    const found = item === undefined ? null : await parcelsOf(db, line, item, from);
    if (found === null) lacking.push(`lines.${line.code}`);
    else parcels.push(...found);
  }
  if (lacking.length > 0) return refusal("invalid_request", lacking);

  const token = crypto.randomUUID();
  const [sent] = await db.batch([
    deliveryStatement(db, sending, { parcels, token }, written),
    ...parcels.flatMap((parcel) => parcelStatements(db, { sending, parcel, token, fromKind }, written)),
    ...settledWith(db, sending, token, written),
  ]);
  if (sent?.meta.changes === 1) return { ok: true, lowered: [from] };
  // Sent by the same request tried again; or worked out again from what the place holds now.
  const meanwhile = await sentBefore(db, sending);
  if (meanwhile !== null) return meanwhile;
  if (!(await standsToSend(db, sending))) return refusal("not_changeable");
  return tries > 1 ? sendDelivery(db, sending, written, tries - 1) : refusal("invalid_request", ["lines"]);
}

/** A kit not yet issued, and a request still open. */
const STANDS = `(?2 = 'items' OR NOT ${hasKit("?1")})
  AND (?3 IS NULL OR EXISTS (SELECT 1 FROM kit_requests WHERE id = ?3 AND technician_id = ?1 AND settled_at IS NULL))`;

async function standsToSend(db: D1Database, sending: Sending): Promise<boolean> {
  const found = await db
    .prepare(`SELECT 1 WHERE ${STANDS}`)
    .bind(sending.technicianId, sending.kind, sending.requestId)
    .first();
  return found !== null;
}

function deliveryStatement(
  db: D1Database,
  sending: Sending,
  { parcels, token }: { readonly parcels: readonly Parcel[]; readonly token: string },
  written: Written,
): D1PreparedStatement {
  const units = parcels.flatMap((parcel) => (parcel.unit === null ? [] : [parcel.unit]));
  const totals = new Map<string, number>();
  for (const { code, quantity } of parcels) totals.set(code, (totals.get(code) ?? 0) + quantity);
  return db
    .prepare(
      `INSERT INTO kit_deliveries (id, technician_id, kind, template_id, template_name, from_place, sent_by, sent_at, token)
       SELECT ?4, ?1, ?2, ?5, (SELECT name FROM kit_templates WHERE id = ?5), ?6, ?7, ?8, ?9
       WHERE NOT EXISTS (SELECT 1 FROM kit_deliveries WHERE id = ?4) AND ${STANDS}
         AND NOT EXISTS (SELECT 1 FROM json_each(?10) j WHERE COALESCE((SELECT quantity FROM stock_balances
           WHERE consumable_code = j.key AND place = ?6), 0) < j.value)
         AND (SELECT COUNT(*) FROM stock_units WHERE id IN (SELECT value FROM json_each(?11)) AND place = ?6
           AND state = 'held' AND repair_since IS NULL) = ?12
         AND ${lotsStillHeld("?13", "?6")}`,
    )
    .bind(
      sending.technicianId,
      sending.kind,
      sending.requestId,
      sending.id,
      sending.templateId,
      sending.from,
      written.actor.id,
      written.now.toISOString(),
      token,
      JSON.stringify(Object.fromEntries(totals)),
      JSON.stringify(units),
      units.length,
      JSON.stringify(parcels.flatMap((parcel) => parcel.takes)),
    );
}

/** One parcel on its way: out of its place, with its lots, and a tool's piece with it. */
function parcelStatements(
  db: D1Database,
  {
    sending,
    parcel,
    token,
    fromKind,
  }: {
    readonly sending: Sending;
    readonly parcel: Parcel;
    readonly token: string;
    readonly fromKind: NonNullable<Awaited<ReturnType<typeof kindOf>>>;
  },
  written: Written,
): D1PreparedStatement[] {
  const { code, quantity } = parcel;
  const { from, technicianId } = sending;
  const [out, transferId] = [crypto.randomUUID(), crypto.randomUUID()];
  const movement = { code, place: from, kind: fromKind, reason: "transferred", transferId, note: null } as const;
  return [
    movementStatementWhen(
      db,
      { movement: { ...movement, quantity: -quantity }, id: out },
      written,
      sentBy(sending.id, token, 13),
    ),
    db
      .prepare(
        `INSERT INTO stock_transfers
           (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at, delivery_id)
         SELECT ?1, ?2, ?3, ?4, ?5, 'in_transit', ?6, ?7, ?8 WHERE EXISTS (SELECT 1 FROM stock_movements WHERE id = ?9)`,
      )
      .bind(
        transferId,
        code,
        quantity,
        from,
        technicianId,
        written.actor.id,
        written.now.toISOString(),
        sending.id,
        out,
      ),
    ...lotMoves(db, { movementId: out, place: from, takes: parcel.takes, sign: -1 }),
    ...unitChanges(db, {
      units: parcel.unit === null ? [] : [parcel.unit],
      state: "in_transit",
      place: technicianId,
      movementId: out,
      transferId,
      from: { states: ["held"], place: from },
      ...unitWritten(written),
    }),
  ];
}

/** What goes with a delivery: its audit entry, the request it answers settled, and its technician told. */
function settledWith(db: D1Database, sending: Sending, token: string, written: Written): D1PreparedStatement[] {
  const at = written.now.toISOString();
  const items = sending.lines.reduce((sum, line) => sum + line.quantity, 0);
  const sent: AuditEntry = {
    surface: "ops",
    actor: written.actor,
    action: sending.kind === "kit" ? "kit.issue" : "items.send",
    subject: { kind: "technician", id: sending.technicianId },
    requestId: written.requestId,
    detail: { delivery: sending.id, from: sending.from, items },
  };
  return [
    auditStatementWhen(db, sent, written.now, sentBy(sending.id, token, 10)),
    db
      .prepare(
        `UPDATE kit_requests SET settled_at = ?2, outcome = 'sent'
         WHERE id = ?1 AND settled_at IS NULL AND ${sentBy(sending.id, token, 3).sql}`,
      )
      .bind(sending.requestId, at, sending.id, token),
    db
      .prepare(
        `INSERT OR IGNORE INTO tech_alerts (id, technician_id, kind, date, once_key, sent_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE ${sentBy(sending.id, token, 7).sql}`,
      )
      .bind(
        crypto.randomUUID(),
        sending.technicianId,
        sending.kind === "kit" ? "kit_sent" : "items_sent",
        indiaDate(written.now),
        `sent:${sending.id}`,
        at,
        sending.id,
        token,
      ),
  ];
}

/** How an item is counted in a delivery: in its SKU, or in its unit where its SKU's size changed on the way. */
interface Counted {
  readonly quantity: number;
  readonly sku: string;
}

interface ItemWords {
  readonly unit: string;
  readonly sku: string | null;
  readonly sku_size: number;
}

/** So much of an item, in base units, as a delivery counts it. */
function countedIn(quantity: number, item: ItemWords): Counted & { readonly size: number } {
  const size = quantity % item.sku_size === 0 ? item.sku_size : 1;
  return { quantity: quantity / size, sku: size === item.sku_size ? (item.sku ?? item.unit) : item.unit, size };
}

interface DeliveryLine extends Counted {
  readonly transferId: string;
  readonly code: string;
  readonly name: string;
  /** A tool's. */
  readonly label: string | null;
}

/** A delivery on its way, with what it still carries: its tools, then its consumables, each by name. */
export interface Delivery {
  readonly id: string;
  readonly kind: "kit" | "items";
  readonly sentAt: string;
  readonly lines: readonly DeliveryLine[];
}

type ArrivingRow = TransferRow &
  ItemWords & { delivery: string; kind: "kit" | "items"; delivered_at: string; name: string; label: string | null };

async function arrivingRows(db: D1Database, kit: Place): Promise<ArrivingRow[]> {
  const columns = TRANSFER_COLUMNS.split(", ").map((column) => `t.${column}`);
  const { results } = await db
    .prepare(
      `SELECT ${columns.join(", ")}, d.id AS delivery, d.kind, d.sent_at AS delivered_at, c.name, c.unit, c.sku,
         c.sku_size, u.code AS label
       FROM stock_transfers t INDEXED BY stock_transfers_in_transit JOIN kit_deliveries d ON d.id = t.delivery_id
         JOIN consumables c ON c.code = t.consumable_code
         LEFT JOIN stock_units u INDEXED BY stock_units_by_transfer ON u.transfer_id = t.id AND u.state = 'in_transit'
       WHERE t.state = 'in_transit' AND t.to_place = ?1
       ORDER BY d.sent_at, d.id, c.tool DESC, c.name COLLATE NOCASE, u.serial`,
    )
    .bind(kit)
    .all<ArrivingRow>();
  return results;
}

/** What is on its way to a kit, the oldest delivery first. */
export async function deliveriesTo(db: D1Database, kit: Place): Promise<Delivery[]> {
  const rows = await arrivingRows(db, kit);
  return [...new Set(rows.map((row) => row.delivery))].map((id) => {
    const its = rows.filter((row) => row.delivery === id);
    return {
      id,
      kind: its[0]?.kind ?? "items",
      sentAt: its[0]?.delivered_at ?? "",
      lines: its.map((row) => {
        const { quantity, sku } = countedIn(row.quantity, row);
        return { transferId: row.id, code: row.consumable_code, name: row.name, label: row.label, quantity, sku };
      }),
    };
  });
}

/**
 * A delivery received by its technician: all it still carries but what is named not received, as its lines count it,
 * which is left open for ops to find. Received already, or part sent back since, it is what it is.
 */
export async function receiveDelivery(
  db: D1Database,
  input: {
    readonly kit: Place;
    readonly id: string;
    readonly notReceived: readonly { readonly transferId: string; readonly quantity: number }[];
  },
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request"> | Refusal<"not_found">> {
  const delivery = await db
    .prepare("SELECT 1 FROM kit_deliveries WHERE id = ?1 AND technician_id = ?2")
    .bind(input.id, input.kit)
    .first();
  if (delivery === null) return refusal("not_found");
  const rows = (await arrivingRows(db, input.kit)).filter((row) => row.delivery === input.id);
  const short = new Map(input.notReceived.map((each) => [each.transferId, each.quantity]));
  const settling = [];
  let missing = 0;
  for (const row of rows) {
    const { quantity, size } = countedIn(row.quantity, row);
    const lacking = short.get(row.id) ?? 0;
    if (lacking > quantity) return refusal("invalid_request", ["not_received"]);
    missing += lacking;
    const arrived = row.quantity - lacking * size;
    const settled = await settlementOf(db, row, { back: false, arrived, note: null, shortfallOpen: true }, written);
    if (!settled.ok) return settled;
    settling.push(settled);
  }
  if (settling.length === 0) return { ok: true };
  const detail = { delivery: input.id, items: rows.length, not_received: missing };
  await db.batch([
    ...settling.flatMap((each) => each.statements),
    auditStatementWhen(
      db,
      {
        surface: "tech",
        actor: written.actor,
        action: "items.receive",
        subject: { kind: "technician", id: input.kit },
        requestId: written.requestId,
        detail,
      },
      written.now,
      {
        sql: `EXISTS (SELECT 1 FROM stock_transfers WHERE delivery_id = ?10
          AND settlement_id IN (SELECT value FROM json_each(?11)))`,
        binds: [input.id, JSON.stringify(settling.map((each) => each.settlement))],
      },
    ),
  ]);
  return { ok: true };
}
