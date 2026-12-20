// Dye on a service (docs/decisions/0428-dye.md): its minutes and its price, the service's own where they differ, else
// the usual ones (dye_minutes, and the price book's `dye`); null wherever dye is not offered.

import { priceFrom, priceInForce, type Price } from "../money/price-lookup.ts";
import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { DYE_MINUTES_BOUNDS, takesDye } from "../../policy/dye.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";

export interface Dye {
  readonly minutes: number;
  readonly price: Price;
}

/**
 * Dye on a service of this kind and tier, on a day (India's date) in a city: null for a demo, a service the table does
 * not hold, or while dye lacks minutes or a price.
 */
export async function dyeFor(
  db: D1Database,
  {
    kind,
    tier,
    on,
    city,
  }: { readonly kind: VisitType; readonly tier: string; readonly on: string; readonly city: string | null },
): Promise<Dye | null> {
  if (!takesDye(kind)) return null;
  const row = await db
    .prepare(
      `SELECT COALESCE(s.dye_minutes, (SELECT m.minutes FROM dye_minutes m)) AS minutes,
              COALESCE(${priceInForce("'dye_' || s.kind", "s.tier", "?3", "?4")},
                       ${priceInForce("'dye'", `'${STANDARD_TIER}'`, "?3", "?4")}) AS price
       FROM services s WHERE s.kind = ?1 AND s.tier = ?2`,
    )
    .bind(kind, tier, on, city)
    .first<{ minutes: number | null; price: string | null }>();
  if (row === null) return null;
  const price = priceFrom(row.price);
  return row.minutes !== null && price !== null ? { minutes: row.minutes, price } : null;
}

/** Why dye's minutes were not changed: outside DYE_MINUTES_BOUNDS, or no service of that kind and tier takes dye. */
export type DyeRefusal = { readonly refused: "invalid"; readonly field: "minutes" } | { readonly refused: "not_found" };

interface DyeWrite {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

const isDyeMinutes = (minutes: number): boolean =>
  Number.isInteger(minutes) && minutes >= DYE_MINUTES_BOUNDS.min && minutes <= DYE_MINUTES_BOUNDS.max;

/** How long dye usually adds to a visit; null until ops have set it. */
export async function usualDyeMinutes(db: D1Database): Promise<number | null> {
  const row = await db.prepare("SELECT minutes FROM dye_minutes WHERE id = 1").first<{ minutes: number }>();
  return row?.minutes ?? null;
}

/** Each service's own dye minutes, by "<kind>/<tier>", where they differ from the usual. */
export async function serviceDyeMinutes(db: D1Database): Promise<ReadonlyMap<string, number>> {
  const { results } = await db
    .prepare("SELECT kind, tier, dye_minutes FROM services WHERE dye_minutes IS NOT NULL")
    .all<{ kind: string; tier: string; dye_minutes: number }>();
  return new Map(results.map((row) => [`${row.kind}/${row.tier}`, row.dye_minutes]));
}

/** Dye's usual minutes, from now on, audited with the change; null once kept, or where nothing changed. */
export async function setUsualDyeMinutes(
  db: D1Database,
  { minutes, actor, requestId, now }: DyeWrite & { readonly minutes: number },
): Promise<DyeRefusal | null> {
  if (!isDyeMinutes(minutes)) return { refused: "invalid", field: "minutes" };
  const from = await usualDyeMinutes(db);
  if (from === minutes) return null;
  const at = now.toISOString();
  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "dye.minutes",
        subject: { kind: "dye", id: "usual" },
        requestId,
        detail: { from, to: minutes },
      },
      now,
    ),
    db
      .prepare(
        `INSERT INTO dye_minutes (id, minutes, updated_by, updated_at) VALUES (1, ?1, ?2, ?3)
         ON CONFLICT (id) DO UPDATE SET minutes = excluded.minutes, updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      )
      .bind(minutes, actor.id, at),
  ]);
  return null;
}

/**
 * How long dye adds to one service, from now on, audited with the change: null minutes to take the usual again. A hold
 * or visit made before keeps the minutes it was made with.
 */
export async function setServiceDyeMinutes(
  db: D1Database,
  input: DyeWrite & { readonly kind: VisitType; readonly tier: string; readonly minutes: number | null },
): Promise<DyeRefusal | null> {
  const { kind, tier, minutes, actor, requestId, now } = input;
  if (!takesDye(kind)) return { refused: "not_found" };
  const service = await db
    .prepare("SELECT dye_minutes FROM services WHERE kind = ?1 AND tier = ?2")
    .bind(kind, tier)
    .first<{ dye_minutes: number | null }>();
  if (service === null) return { refused: "not_found" };
  if (minutes !== null && !isDyeMinutes(minutes)) return { refused: "invalid", field: "minutes" };
  if (service.dye_minutes === minutes) return null;
  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor,
        action: "service.dye_minutes",
        subject: { kind: "service", id: `${kind}/${tier}` },
        requestId,
        detail: { from: service.dye_minutes, to: minutes },
      },
      now,
    ),
    db
      .prepare(
        "UPDATE services SET dye_minutes = ?3, updated_by = ?4, updated_at = ?5 WHERE kind = ?1 AND tier = ?2",
      )
      .bind(kind, tier, minutes, actor.id, now.toISOString()),
  ]);
  return null;
}
