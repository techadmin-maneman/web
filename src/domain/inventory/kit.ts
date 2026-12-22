// A technician's kit, as their app shows it (docs/decisions/0164-the-kit-screen.md): what it holds of each item, by lot
// soonest to expire first, with its labelled pieces; what is on its way to it, to receive by scanning; and the pieces
// that came off, held as returned until handed back. Never a cost: technicians never see one.
//
// Handing back sends a kit's expired stock to the place it hangs from, in transit until that place receives it, and
// marks each returned piece handed in there, its unit with it.

import { auditStatement } from "../platform/audit.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { isLow } from "../../policy/stock.ts";
import { usableOf } from "./kit-week.ts";
import { placeById, WAREHOUSE, type Place } from "./stock-places.ts";
import { sendStock } from "./stock-transit.ts";
import { kitUnits } from "./kit-units.ts";
import type { Written } from "./stock.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";

interface KitLot {
  readonly lotCode: string;
  readonly expiresOn: string | null;
  readonly quantity: number;
  readonly recalled: boolean;
}

interface KitItem {
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly sku: string;
  readonly skuSize: number;
  readonly quantity: number;
  /** What it holds fit to use: its count less its expired and recalled lots, which go back to ops. */
  readonly usable: number;
  /** What it holds fit to use, at or below the kit level ops set for it: time to ask for more. */
  readonly low: boolean;
  /**
   * Whether ops' own count, the whole balance, finds it low, so they have been told (./low-stock.ts). Where it is low
   * only for its expired or recalled lots, ops are told once those are handed back.
   */
  readonly opsTold: boolean;
  readonly hairSystem: boolean;
  readonly lots: readonly KitLot[];
  /** Its pieces the kit holds labelled, of a hair system. */
  readonly units: readonly {
    readonly code: string;
    readonly lotCode: string | null;
    readonly expiresOn: string | null;
  }[];
}

interface Coming {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly sku: string;
  readonly skuSize: number;
  readonly quantity: number;
  readonly from: string;
  readonly sentAt: string;
  /** The labels of a hair system's pieces on their way. */
  readonly units: readonly string[];
}

interface Returned {
  readonly pieceCode: string;
  readonly returnedAt: string;
  readonly reason: string | null;
}

export interface KitView {
  readonly held: readonly KitItem[];
  readonly coming: readonly Coming[];
  readonly returned: readonly Returned[];
}

type HeldRow = {
  consumable_code: string;
  name: string;
  unit: string;
  sku: string;
  sku_size: number;
  quantity: number;
  reorder_kit: number | null;
  hair_system: number;
};
type LotRow = { code: string; lot_code: string; expires_on: string | null; quantity: number; recalled: number };
type ComingRow = {
  id: string;
  consumable_code: string;
  name: string;
  unit: string;
  sku: string;
  sku_size: number;
  quantity: number;
  from_name: string | null;
  from_place: string;
  sent_at: string;
};

/**
 * The lots a line holds, soonest to expire first, within what it holds in all. Use the kit had no record of took its
 * total below zero but never its lots, so a delivery after it left the lots above the total: what is over came off the
 * soonest to expire, which go first.
 */
function lotsWithin<Lot extends { readonly quantity: number }>(lots: readonly Lot[], held: number): Lot[] {
  let over = lots.reduce((sum, lot) => sum + lot.quantity, 0) - Math.max(held, 0);
  return lots.flatMap((lot) => {
    const cut = Math.min(Math.max(over, 0), lot.quantity);
    over -= cut;
    return lot.quantity === cut ? [] : [{ ...lot, quantity: lot.quantity - cut }];
  });
}

/** An item the kit holds, with its lots as far as its count reaches, what of it is fit to use, and its labels. */
function heldItemOf(
  row: HeldRow,
  lots: readonly LotRow[],
  units: Awaited<ReturnType<typeof kitUnits>>,
  today: string,
): KitItem {
  const itsLots = lotsWithin(
    lots
      .filter((lot) => lot.code === row.consumable_code)
      .map((lot) => ({
        lotCode: lot.lot_code,
        expiresOn: lot.expires_on,
        quantity: lot.quantity,
        recalled: lot.recalled === 1,
      })),
    row.quantity,
  );
  const usable = usableOf({ quantity: row.quantity, lots: itsLots }, today);
  return {
    code: row.consumable_code,
    name: row.name,
    unit: row.unit,
    sku: row.sku,
    skuSize: row.sku_size,
    quantity: row.quantity,
    usable,
    // What runs low is what a technician uses up, fit to use; a hair system comes for its own fit.
    low: row.hair_system !== 1 && isLow(usable, row.reorder_kit),
    opsTold: row.hair_system !== 1 && isLow(row.quantity, row.reorder_kit),
    hairSystem: row.hair_system === 1,
    lots: itsLots,
    units: units
      .filter((unit) => unit.consumableCode === row.consumable_code)
      .map((unit) => ({ code: unit.code, lotCode: unit.lotCode, expiresOn: unit.expiresOn })),
  };
}

/** What a kit holds, what is coming to it, and its pieces to hand back. */
export async function kitView(db: D1Database, kit: Place, today: string): Promise<KitView> {
  const [held, lots, units, coming, returned] = await Promise.all([
    db
      .prepare(
        `SELECT b.consumable_code, c.name, c.unit, COALESCE(c.sku, c.unit) AS sku, c.sku_size, b.quantity, c.reorder_kit,
           EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = b.consumable_code) AS hair_system
         FROM stock_balances b JOIN consumables c ON c.code = b.consumable_code
         WHERE b.place = ?1 AND c.tool = 0 AND (b.quantity <> 0 OR (c.reorder_kit IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = b.consumable_code)))
         ORDER BY c.name COLLATE NOCASE`,
      )
      .bind(kit)
      .all<HeldRow>(),
    db
      .prepare(
        `SELECT l.consumable_code AS code, l.lot_code, l.expires_on, b.quantity, l.recalled_at IS NOT NULL AS recalled
         FROM stock_lot_balances b JOIN stock_lots l ON l.id = b.lot_id
         WHERE b.place = ?1 AND b.quantity > 0 ORDER BY l.expires_on IS NULL, l.expires_on, l.received_at`,
      )
      .bind(kit)
      .all<LotRow>(),
    kitUnits(db, kit),
    db
      .prepare(
        `SELECT t.id, t.consumable_code, c.name, c.unit, COALESCE(c.sku, c.unit) AS sku, c.sku_size, t.quantity,
           t.from_place, t.sent_at, COALESCE(p.name, f.name) AS from_name
         FROM stock_transfers t JOIN consumables c ON c.code = t.consumable_code
         LEFT JOIN stock_places p ON p.id = t.from_place LEFT JOIN technicians f ON f.id = t.from_place
         WHERE t.state = 'in_transit' AND t.to_place = ?1 AND t.delivery_id IS NULL ORDER BY t.sent_at`,
      )
      .bind(kit)
      .all<ComingRow>(),
    db
      .prepare(
        `SELECT piece_code, returned_at, reason FROM piece_returns INDEXED BY piece_returns_held
         WHERE technician_id = ?1 AND handed_in_at IS NULL ORDER BY returned_at`,
      )
      .bind(kit)
      .all<{ piece_code: string; returned_at: string; reason: string | null }>(),
  ]);
  const onTheWay = await unitsOnTheWay(
    db,
    coming.results.map((row) => row.id),
  );
  return {
    held: held.results.map((row) => heldItemOf(row, lots.results, units, today)),
    coming: coming.results.map((row) => ({
      id: row.id,
      code: row.consumable_code,
      name: row.name,
      unit: row.unit,
      sku: row.sku,
      skuSize: row.sku_size,
      quantity: row.quantity,
      from: row.from_name ?? row.from_place,
      sentAt: row.sent_at,
      units: onTheWay.get(row.id) ?? [],
    })),
    returned: returned.results.map((row) => ({
      pieceCode: row.piece_code,
      returnedAt: row.returned_at,
      reason: row.reason,
    })),
  };
}

/** The labels of the pieces each transfer carries, by transfer. */
async function unitsOnTheWay(db: D1Database, transfers: readonly string[]): Promise<Map<string, string[]>> {
  const onTheWay = new Map<string, string[]>();
  if (transfers.length === 0) return onTheWay;
  const { results } = await db
    .prepare(
      `SELECT transfer_id, code FROM stock_units INDEXED BY stock_units_by_transfer
       WHERE transfer_id IN (SELECT value FROM json_each(?1)) AND state = 'in_transit' ORDER BY serial`,
    )
    .bind(JSON.stringify(transfers))
    .all<{ transfer_id: string; code: string }>();
  for (const row of results) onTheWay.set(row.transfer_id, [...(onTheWay.get(row.transfer_id) ?? []), row.code]);
  return onTheWay;
}

/** What a technician hands back: returned pieces by their labels, and whether all the kit's expired stock goes too. */
interface HandedBack {
  readonly pieces: readonly string[];
  readonly expired: boolean;
}

/**
 * The pieces and expired stock handed back to the place the kit hangs from. Refused, naming `pieces`, where a label is
 * not of a piece the kit holds as returned, or `expired`, where expired stock moved as it was handed back.
 */
export async function handBack(
  db: D1Database,
  kit: Place,
  handed: HandedBack,
  written: Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  const to = (await placeById(db, kit))?.parentId ?? WAREHOUSE;
  if (handed.pieces.length > 0) {
    const held = await db
      .prepare(
        `SELECT COUNT(*) AS held FROM piece_returns INDEXED BY piece_returns_held
         WHERE technician_id = ?1 AND handed_in_at IS NULL AND piece_code IN (SELECT value FROM json_each(?2))`,
      )
      .bind(kit, JSON.stringify(handed.pieces))
      .first<number>("held");
    if (held !== new Set(handed.pieces).size || held !== handed.pieces.length)
      return refusal("invalid_request", ["pieces"]);
  }
  // The stock first: refused, it leaves the pieces in the kit, for the whole to be handed back again.
  if (handed.expired) {
    // Each lot by its own ID: the units that leave are the expired and recalled ones, not the soonest to expire.
    for (const lot of await expiredHeld(db, kit, indiaDate(written.now))) {
      const sent = await sendStock(
        db,
        { code: lot.code, quantity: lot.quantity, lotId: lot.lotId, from: kit, to },
        written,
      );
      if (!sent.ok) return refusal("invalid_request", ["expired"]);
    }
  }
  if (handed.pieces.length > 0) {
    await db.batch(piecesHandedIn(db, { kit, to, pieces: handed.pieces }, written));
  }
  return { ok: true };
}

function piecesHandedIn(
  db: D1Database,
  moved: { readonly kit: Place; readonly to: Place; readonly pieces: readonly string[] },
  written: Written,
): D1PreparedStatement[] {
  const at = written.now.toISOString();
  const pieces = JSON.stringify(moved.pieces);
  return [
    auditStatement(
      db,
      {
        surface: "tech",
        actor: written.actor,
        action: "stock.hand_back",
        subject: { kind: "technician", id: moved.kit },
        requestId: written.requestId,
        detail: { pieces: moved.pieces.length, to: moved.to },
      },
      written.now,
    ),
    db
      .prepare(
        `UPDATE piece_returns SET handed_in_at = ?3, handed_in_to = ?4
         WHERE technician_id = ?1 AND handed_in_at IS NULL AND piece_code IN (SELECT value FROM json_each(?2))`,
      )
      .bind(moved.kit, pieces, at, moved.to),
    db
      .prepare(
        `INSERT INTO stock_unit_events (unit_id, at, state, place, actor)
         SELECT id, ?3, 'returned', ?4, ?5 FROM stock_units
         WHERE code IN (SELECT value FROM json_each(?2)) AND state = 'returned' AND place = ?1`,
      )
      .bind(moved.kit, pieces, at, moved.to, written.actor.id),
    db
      .prepare(
        `UPDATE stock_units SET place = ?4, moved_at = ?3
         WHERE code IN (SELECT value FROM json_each(?2)) AND state = 'returned' AND place = ?1`,
      )
      .bind(moved.kit, pieces, at, moved.to),
  ];
}

/**
 * Each lot of expired stock a kit holds, recalled stock among it (docs/decisions/0187-recalls.md), as the kit lists it
 * under Return to ops: every lot of a code read in the kit's own order and kept within its balance as `lotsWithin`
 * keeps it, the excess off the soonest to expire, and of those the ones expired before today or recalled.
 */
async function expiredHeld(
  db: D1Database,
  kit: Place,
  today: string,
): Promise<{ readonly code: string; readonly lotId: string; readonly quantity: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT l.consumable_code AS code, l.id AS lot_id, l.expires_on, l.recalled_at IS NOT NULL AS recalled, b.quantity,
         COALESCE((SELECT quantity FROM stock_balances
           WHERE consumable_code = l.consumable_code AND place = ?1), 0) AS balance
       FROM stock_lot_balances b JOIN stock_lots l ON l.id = b.lot_id
       WHERE b.place = ?1 AND b.quantity > 0
       ORDER BY l.expires_on IS NULL, l.expires_on, l.received_at`,
    )
    .bind(kit)
    .all<{
      code: string;
      lot_id: string;
      expires_on: string | null;
      recalled: number;
      quantity: number;
      balance: number;
    }>();
  const codes = [...new Set(results.map((row) => row.code))];
  return codes.flatMap((code) => {
    const lots = results.filter((row) => row.code === code);
    return lotsWithin(lots, lots[0]?.balance ?? 0)
      .filter((lot) => lot.recalled === 1 || (lot.expires_on !== null && lot.expires_on < today))
      .map((lot) => ({ code, lotId: lot.lot_id, quantity: lot.quantity }));
  });
}
