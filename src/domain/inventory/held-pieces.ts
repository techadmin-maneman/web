// The labelled pieces a place holds, of every hair system and tool at once, for Stock's Labels to print
// (docs/decisions/0161-pieces-as-units.md).

import { isUnfit, KEPT } from "./free-stock.ts";
import type { Place } from "./stock-places.ts";
import type { UnitRow } from "./stock-units.ts";

/** A unit a place holds, to print its label. */
interface HeldUnit {
  readonly code: string;
  readonly lotCode: string | null;
  readonly expiresOn: string | null;
  readonly labelledAt: string;
  /** Not to be sent to a visit: reserved to a client's custom order, for repair, expired or recalled. */
  readonly kept: boolean;
}

/** What a place holds of a hair system or a tool: its units, the latest labelled first, and the pieces never labelled. */
export interface HeldPieces {
  readonly code: string;
  readonly units: readonly HeldUnit[];
  readonly unlabelled: number;
}

interface HeldUnitRow extends UnitRow {
  readonly consumable_code: string;
  readonly lot_code: string | null;
  readonly expires_on: string | null;
  readonly labelled_at: string;
}

/** How many of a place's pieces carry no label: what it holds of each lot, and of none, less the units of it. */
function unlabelledOf(total: number, lots: readonly { id: string; quantity: number }[], units: readonly UnitRow[]) {
  const labelled = Map.groupBy(units, (unit) => unit.lot_id);
  const inLots = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  return [...lots, { id: null, quantity: total - inLots }].reduce(
    (sum, lot) => sum + Math.max(0, lot.quantity - (labelled.get(lot.id)?.length ?? 0)),
    0,
  );
}

/** What a place holds of each hair system and tool, by stock code. */
export async function heldPieces(db: D1Database, place: Place, today: string): Promise<HeldPieces[]> {
  const [units, held, lots] = await Promise.all([
    db
      .prepare(
        `SELECT u.id, u.code, u.lot_id, u.consumable_code, l.lot_code, l.expires_on, u.labelled_at,
           ${KEPT} OR ${isUnfit("l", "?2")} AS kept
         FROM stock_units u INDEXED BY stock_units_held LEFT JOIN stock_lots l ON l.id = u.lot_id
         WHERE u.place = ?1 AND u.state = 'held'
         ORDER BY u.labelled_at DESC, u.serial`,
      )
      .bind(place, today)
      .all<HeldUnitRow>(),
    db
      .prepare(
        `SELECT b.consumable_code AS code, b.quantity FROM stock_balances b JOIN consumables c ON c.code = b.consumable_code
         WHERE b.place = ?1 AND b.quantity > 0
           AND (c.tool = 1 OR EXISTS (SELECT 1 FROM hair_systems h WHERE h.code = c.code))`,
      )
      .bind(place)
      .all<{ code: string; quantity: number }>(),
    db
      .prepare(
        `SELECT l.consumable_code AS code, l.id, b.quantity FROM stock_lot_balances b JOIN stock_lots l ON l.id = b.lot_id
         WHERE b.place = ?1 AND b.quantity > 0`,
      )
      .bind(place)
      .all<{ code: string; id: string; quantity: number }>(),
  ]);
  const unitsOf = Map.groupBy(units.results, (unit) => unit.consumable_code);
  const lotsOf = Map.groupBy(lots.results, (lot) => lot.code);
  const totals = new Map(held.results.map((row) => [row.code, row.quantity]));
  return [...new Set([...totals.keys(), ...unitsOf.keys()])].sort().map((code) => {
    const labelled = unitsOf.get(code) ?? [];
    return {
      code,
      units: labelled.map((row) => ({
        code: row.code,
        lotCode: row.lot_code,
        expiresOn: row.expires_on,
        labelledAt: row.labelled_at,
        kept: row.kept === 1,
      })),
      unlabelled: unlabelledOf(totals.get(code) ?? 0, lotsOf.get(code) ?? [], labelled),
    };
  });
}
