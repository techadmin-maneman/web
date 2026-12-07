// The hair systems' units a technician's kit holds (./stock-units.ts), as their app picks the one it fits.

import type { Place } from "./stock-places.ts";

/** A hair system's unit a technician's kit holds, by the stock code it is of, and its lot. */
interface KitUnit {
  readonly code: string;
  readonly consumableCode: string;
  readonly lotCode: string | null;
  readonly expiresOn: string | null;
}

interface KitUnitRow {
  readonly code: string;
  readonly consumable_code: string;
  readonly lot_code: string | null;
  readonly expires_on: string | null;
}

const KIT_UNITS = `SELECT u.code, u.consumable_code, l.lot_code, l.expires_on
  FROM stock_units u INDEXED BY stock_units_held JOIN hair_systems h ON h.code = u.consumable_code
    LEFT JOIN stock_lots l ON l.id = u.lot_id
  WHERE u.place = ?1 AND u.state = 'held'`;

const kitUnitOf = (row: KitUnitRow): KitUnit => ({
  code: row.code,
  consumableCode: row.consumable_code,
  lotCode: row.lot_code,
  expiresOn: row.expires_on,
});

/** Every hair system's unit a kit holds, soonest to expire first. */
export async function kitUnits(db: D1Database, kit: Place): Promise<KitUnit[]> {
  const { results } = await db
    .prepare(`${KIT_UNITS} ORDER BY l.expires_on IS NULL, l.expires_on, u.serial`)
    .bind(kit)
    .all<KitUnitRow>();
  return results.map(kitUnitOf);
}

/** The unit a kit holds under a label; null where it holds none. */
export async function kitUnit(db: D1Database, kit: Place, label: string): Promise<KitUnit | null> {
  const row = await db.prepare(`${KIT_UNITS} AND u.code = ?2`).bind(kit, label).first<KitUnitRow>();
  return row === null ? null : kitUnitOf(row);
}
