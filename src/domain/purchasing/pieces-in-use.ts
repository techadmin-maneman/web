// What the visits under way are using of what their technicians' kits hold (docs/decisions/0451-what-to-send-or-order.md,
// point 17): it is offered to nobody and sent nowhere until its use is recorded.

import { statusIn, VISIT_LIVE, VISIT_UNDER_WAY } from "../../config/statuses.ts";
import { isUnfit, KEPT } from "../inventory/free-stock.ts";
import type { Place } from "../inventory/stock-places.ts";
import type { InUse } from "../inventory/stock-units.ts";
import { codedFits, FIT_COLUMNS, weeksAhead, type FitRow } from "./stock-demand.ts";

export type Fit = FitRow & { technician_id: string | null; allotted: number; own_pieces: number };

export const ALLOTTED = "(a.technician_id IS NOT NULL AND a.technician_draft = 0) AS allotted";

/** The pieces made for the visit's client and not yet fitted, held fit to use or still to come: their custom orders paid for. */
export const OWN_PIECES = `(SELECT COUNT(*) FROM custom_orders k WHERE k.person_id = a.person_id AND k.state = 'paid'
    AND k.refunded_at IS NULL AND NOT EXISTS (SELECT 1 FROM stock_units u INDEXED BY stock_units_reserved
      LEFT JOIN stock_lots l ON l.id = u.lot_id
      WHERE u.custom_order_id = k.id AND (u.state NOT IN ('held', 'in_transit') OR ${isUnfit("l", "?3")})))`;

/** A client's soonest fits are left out, one for each piece made for them; `fits` in the order booked. */
export function withoutOwnPieces(fits: readonly Fit[]): Fit[] {
  const seen = new Map<string, number>();
  return fits.filter((fit) => {
    const nth = seen.get(fit.person_id) ?? 0;
    seen.set(fit.person_id, nth + 1);
    return nth >= fit.own_pieces;
  });
}

/**
 * A visit `a` begun, starting before `?1`, whose use is not recorded yet: of its hair patch, or of its consumables, as
 * a fit records the one a step before the other.
 */
export const underWayFor = (
  use: "patch" | "consumables",
): string => `a.window_start < ?1 AND ${statusIn("a.status", VISIT_LIVE)} AND ${statusIn("a.status", VISIT_UNDER_WAY)}
    AND a.deleted_at IS NULL AND a.technician_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM stock_movements used WHERE used.appointment_id = a.id AND used.reason = 'used'
      AND used.consumable_code ${use === "patch" ? "IN" : "NOT IN"} (SELECT code FROM hair_systems))`;

/** The fits under way, starting before `to`, whose hair patch is not recorded yet. */
export const fitsUnderWay = (db: D1Database, today: string, to: string): D1PreparedStatement =>
  db
    .prepare(
      `SELECT ${FIT_COLUMNS}, a.technician_id, ${ALLOTTED}, ${OWN_PIECES} AS own_pieces FROM appointments a
       WHERE ${underWayFor("patch")} AND a.type IN ('first_fit', 'replacement') ORDER BY a.window_start`,
    )
    .bind(to, null, today);

/**
 * The hair patches in use at a place, by stock code: for each fit under way there, the free one soonest to expire, as
 * the technician's app offers them, or one never labelled.
 */
export async function piecesInUse(db: D1Database, today: string, place: Place): Promise<ReadonlyMap<string, InUse>> {
  const { results: begun } = await fitsUnderWay(db, today, weeksAhead(today, 1).to).all<Fit>();
  const here = withoutOwnPieces(begun).filter((fit) => fit.technician_id === place);
  if (here.length === 0) return new Map();
  const fitting = Map.groupBy(await codedFits(db, here), ({ code }) => code);
  const { results: units } = await db
    .prepare(
      `SELECT u.code, u.consumable_code FROM stock_units u INDEXED BY stock_units_held
         LEFT JOIN stock_lots l ON l.id = u.lot_id
       WHERE u.place = ?1 AND u.state = 'held' AND NOT ${KEPT} AND NOT ${isUnfit("l", "?2")}
       ORDER BY l.expires_on IS NULL, l.expires_on, u.serial`,
    )
    .bind(place, today)
    .all<{ code: string; consumable_code: string }>();
  return new Map(
    [...fitting].flatMap(([code, fits]) => {
      if (code === null) return [];
      const labels = units.filter((unit) => unit.consumable_code === code).slice(0, fits.length);
      const inUse = { labels: new Set(labels.map((unit) => unit.code)), unlabelled: fits.length - labels.length };
      return [[code, inUse] as const];
    }),
  );
}
