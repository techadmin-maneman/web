// What ops move out of a place: worked out from what the place holds, and written only while it still holds it
// (docs/decisions/0157-lots-and-expiry.md, 0161-pieces-as-units.md). A job's use is not held to it, as a fit can take a
// piece no count found (src/domain/field/job-use.ts).

import { type Refusal, refusal } from "../../lib/refusal.ts";
import type { LotTake } from "./stock-lots.ts";
import type { Place } from "./stock-places.ts";
import { lotShort, takenFrom, type InUse, type Taken } from "./stock-units.ts";

/** What a place holds of one consumable: the sum of its rows, as its balance keeps it. */
export async function heldOf(db: D1Database, code: string, place: Place): Promise<number> {
  const row = await db
    .prepare("SELECT quantity FROM stock_balances WHERE consumable_code = ?1 AND place = ?2")
    .bind(code, place)
    .first<{ quantity: number }>();
  return row?.quantity ?? 0;
}

/**
 * The test that a place still holds what is taken of each lot, a JSON list of LotTake: `takes` and `place` are the
 * placeholders that hold them.
 */
export const lotsStillHeld = (takes: string, place: string) =>
  `NOT EXISTS (SELECT 1 FROM json_each(${takes}) t GROUP BY t.value ->> 'lotId'
    HAVING SUM(t.value ->> 'quantity') > COALESCE((SELECT quantity FROM stock_lot_balances
      WHERE lot_id = t.value ->> 'lotId' AND place = ${place}), 0))`;

/** An SQL test of the movement that leaves, its placeholders from ?13, after the row's own. */
interface Leaving {
  readonly sql: string;
  readonly binds: readonly (string | number)[];
}

/**
 * What a movement out of a place by ops is written under: the place holds at least what leaves, and of each lot what is
 * taken of it, and every unit named is still held there.
 */
export function leavingCondition(out: {
  readonly code: string;
  readonly place: Place;
  readonly quantity: number;
  readonly units: readonly string[];
  readonly takes: readonly LotTake[];
}): Leaving {
  return {
    sql: `COALESCE((SELECT quantity FROM stock_balances WHERE consumable_code = ?13 AND place = ?14), 0) >= ?15
      AND (SELECT COUNT(*) FROM stock_units WHERE id IN (SELECT value FROM json_each(?16)) AND place = ?14
        AND state = 'held') = ?17
      AND ${lotsStillHeld("?18", "?14")}`,
    binds: [out.code, out.place, out.quantity, JSON.stringify(out.units), out.units.length, JSON.stringify(out.takes)],
  };
}

/** How often what leaves is worked out again when a lot it takes from moved between the read and the write. */
const LEAVING_TRIES = 3;

/**
 * Takes stock out of a place, by the statements `statementsOf` gives, the movement out first and the rest written only
 * where it is. Worked out again where another movement took from the same lot meanwhile; refused, naming the field,
 * where the place, or the lot named, holds less than leaves, or a unit named is not there.
 */
export async function takeOut(
  db: D1Database,
  out: {
    readonly code: string;
    readonly place: Place;
    readonly quantity: number;
    readonly lotId?: string | null;
    readonly units?: readonly string[] | null;
    /** Only what is free to send that day (./free-stock.ts); what the place then holds is the caller's to test. */
    readonly freeOn?: string | null;
    /** What the visits under way there use of it, left out of what is free. */
    readonly inUse?: InUse | undefined;
  },
  statementsOf: (taken: Taken, leaving: Leaving) => D1PreparedStatement[],
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  for (let tries = 0; tries < LEAVING_TRIES; tries += 1) {
    const taken = await takenFrom(db, { ...out, named: out.units ?? null, byOps: true });
    if (taken === null) return refusal("invalid_request", [(out.units ?? null) === null ? "quantity.held" : "units"]);
    const short = lotShort(out, taken.takes);
    if (short !== null) return refusal("invalid_request", [short]);
    const leaving = leavingCondition({ ...out, units: taken.units, takes: taken.takes });
    const [left] = await db.batch(statementsOf(taken, leaving));
    if (left?.meta.changes !== 0) return { ok: true };
    if ((await heldOf(db, out.code, out.place)) < out.quantity) break;
  }
  return refusal("invalid_request", ["quantity.held"]);
}
