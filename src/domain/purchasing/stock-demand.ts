// The fits booked in the weeks ahead and the hair system each is made to, by the client's hair profile
// (docs/decisions/0160-demand-and-opening-counts.md). One whose hair system no place in its city holds, or whose client
// has no profile to match, is at risk: Tasks says so, and nothing is blocked.

import { addDays, indiaInstant } from "../../lib/india-time.ts";
import { latestFits, type FitToMatch } from "../clients/hair-profiles.ts";
import { bookedProduct, hairSystemSpecs, matchingCode, type HairSystemSpec } from "../inventory/hair-systems.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { bookedAhead } from "../../config/statuses.ts";
import { visitCity } from "../clients/places.ts";

/** A fit booked ahead whose hair system is not in its city, or cannot be named. */
export interface AtRisk {
  readonly appointmentId: string;
  readonly date: string;
  readonly city: string | null;
  /** The stock code it needs; null when the client has no profile to match one by. */
  readonly code: string | null;
}

/** A fit's columns as each read of the fits booked ahead takes them, the appointment as `a`. */
export const FIT_COLUMNS = `a.id, a.person_id, a.type, a.tier, a.window_start, ${visitCity("a")} AS city`;

export interface FitRow {
  readonly id: string;
  readonly person_id: string;
  readonly type: VisitType;
  readonly tier: string | null;
  readonly window_start: string;
  readonly city: string | null;
}

/** The stock code made to a fit's spec: the product it was booked as, by the client's profile. */
function codeFor(
  fit: FitRow,
  profile: FitToMatch | undefined,
  specs: ReadonlyMap<string, HairSystemSpec>,
): string | null {
  if (profile === undefined) return null;
  return matchingCode(specs, { ...profile, product: bookedProduct(fit, profile.product) });
}

/** What each city's places hold of the stock codes named, a kit in its technician's city, read by their keys. */
async function heldByCity(db: D1Database, codes: readonly string[]): Promise<Map<string, number>> {
  const { results } = await db
    .prepare(
      `SELECT b.consumable_code AS code, COALESCE(p.city, t.city) AS city, SUM(b.quantity) AS held
       FROM stock_balances b JOIN stock_places p ON p.id = b.place LEFT JOIN technicians t ON t.id = p.technician_id
       WHERE b.consumable_code IN (SELECT value FROM json_each(?1)) AND b.quantity > 0 GROUP BY 1, 2`,
    )
    .bind(JSON.stringify(codes))
    .all<{ code: string; city: string | null; held: number }>();
  return new Map(results.map((row) => [`${row.code}|${row.city ?? ""}`, row.held]));
}

/** The first fits and replacements booked from `from` to `to`, in their order, with their city. */
const fitsStatement = (db: D1Database, from: string, to: string) =>
  db
    .prepare(
      `SELECT ${FIT_COLUMNS} FROM appointments a WHERE ${bookedAhead("a")}
         AND a.type IN ('first_fit', 'replacement') ORDER BY a.window_start`,
    )
    .bind(from, to);

/** Each fit with the stock code its client's profile matches; null where it matches none, or there is no profile. */
export async function codedFits<Fit extends FitRow>(
  db: D1Database,
  fits: readonly Fit[],
): Promise<{ readonly fit: Fit; readonly code: string | null; readonly hasProfile: boolean }[]> {
  if (fits.length === 0) return [];
  const profiles = await latestFits(
    db,
    fits.map((fit) => fit.person_id),
  );
  const specs = await hairSystemSpecs(db);
  return fits.map((fit) => ({
    fit,
    code: codeFor(fit, profiles.get(fit.person_id), specs),
    hasProfile: profiles.has(fit.person_id),
  }));
}

/** The fits at risk, in order: no code matched, or more fits of it in the city by then than the city holds. */
function risksOf(coded: readonly { fit: FitRow; code: string | null }[], held: ReadonlyMap<string, number>): AtRisk[] {
  const needed = new Map<string, number>();
  const atRisk: AtRisk[] = [];
  for (const { fit, code } of coded) {
    const key = `${code ?? ""}|${fit.city ?? ""}`;
    if (code !== null) needed.set(key, (needed.get(key) ?? 0) + 1);
    if (code === null || (held.get(key) ?? 0) < (needed.get(key) ?? 0)) {
      atRisk.push({ appointmentId: fit.id, date: fit.window_start, city: fit.city, code });
    }
  }
  return atRisk;
}

/** The days ahead from `today` that ops read demand over (`stock_watch`), as the bounds of its booked visits. */
export const weeksAhead = (today: string, days: number) => ({
  from: indiaInstant(today, "00:00").toISOString(),
  to: indiaInstant(addDays(today, days), "00:00").toISOString(),
});

/** The fits at risk in the days ahead from `today`, reading only the stock of the codes they need. */
export async function fitsAtRisk(db: D1Database, today: string, days: number): Promise<AtRisk[]> {
  const { from, to } = weeksAhead(today, days);
  const { results } = await fitsStatement(db, from, to).all<FitRow>();
  const coded = await codedFits(db, results);
  const codes = [...new Set(coded.flatMap((each) => each.code ?? []))];
  return risksOf(coded, await heldByCity(db, codes));
}
