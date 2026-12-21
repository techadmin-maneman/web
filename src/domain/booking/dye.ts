// Dye on a service (docs/decisions/0428-dye.md): its minutes and its price, the service's own where they differ, else
// the usual ones (dye_minutes, and the price book's `dye`); null wherever dye is not offered.

import { priceFrom, priceInForce, type Price } from "../money/price-lookup.ts";
import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { DYE_MINUTES_BOUNDS, DYE_VISITS, takesDye } from "../../policy/dye.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { cityOfPerson } from "../cities/cities.ts";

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
    .prepare(`SELECT ${dyeColumns("?3", "?4")} FROM services s WHERE s.kind = ?1 AND s.tier = ?2`)
    .bind(kind, tier, on, city)
    .first<DyeRow>();
  return row === null ? null : dyeOf(row);
}

/** Each service's dye, in the order given, in one read: null for each that dye is not offered with. */
export async function dyesFor(
  db: D1Database,
  services: readonly { readonly kind: VisitType; readonly tier: string }[],
  at: { readonly on: string; readonly city: string | null },
): Promise<(Dye | null)[]> {
  if (!services.some((service) => takesDye(service.kind))) return services.map(() => null);
  const kinds = DYE_VISITS.map((kind) => `'${kind}'`).join(", ");
  const { results } = await db
    .prepare(`SELECT ${dyeColumns("?1", "?2")} FROM services s WHERE s.kind IN (${kinds})`)
    .bind(at.on, at.city)
    .all<DyeRow>();
  const byService = new Map(results.map((row) => [`${row.kind}/${row.tier}`, dyeOf(row)]));
  return services.map((service) => byService.get(`${service.kind}/${service.tier}`) ?? null);
}

interface DyeRow {
  readonly kind: string;
  readonly tier: string;
  readonly minutes: number | null;
  readonly price: string | null;
}

/** A service's dye minutes and price as read: its own where set, else the usual ones; `on` and `city` as parameters. */
const dyeColumns = (on: string, city: string) =>
  `s.kind, s.tier, COALESCE(s.dye_minutes, (SELECT m.minutes FROM dye_minutes m WHERE m.id = 1)) AS minutes,
          COALESCE(${priceInForce("'dye_' || s.kind", "s.tier", on, city)},
                   ${priceInForce("'dye'", `'${STANDARD_TIER}'`, on, city)}) AS price`;

/** Dye from its row: null while it lacks minutes or a price. */
function dyeOf(row: DyeRow): Dye | null {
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
      .prepare("UPDATE services SET dye_minutes = ?3, updated_by = ?4, updated_at = ?5 WHERE kind = ?1 AND tier = ?2")
      .bind(kind, tier, minutes, actor.id, now.toISOString()),
  ]);
  return null;
}

/**
 * A service held with dye: its minutes and price grown by the dye's, the whole that the hold keeps, and the dye's own
 * part beside them for the visit's invoice and a refund of it alone.
 */
export function withDye(
  held: { readonly minutes: number; readonly price: Price },
  dye: Dye,
): { readonly minutes: number; readonly price: Price; readonly dye: Dye } {
  const { minutes, price } = held;
  return {
    minutes: minutes + dye.minutes,
    price: {
      amount: price.amount + dye.price.amount,
      amount_ex_gst: price.amount_ex_gst + dye.price.amount_ex_gst,
      gst_percent: price.gst_percent,
    },
    dye,
  };
}

/**
 * A service as it is held: grown by dye's minutes and price where dye is asked for, at its price on the day in the
 * client's city; null where dye is asked for and none is offered. A consultation and fit in one visit grows by the
 * minutes only: nothing is paid at its booking, and the dye's price is owed with the fit (`dyeOwedWithFit`).
 */
export async function heldWithDye(
  db: D1Database,
  asked: {
    readonly personId: string;
    readonly type: VisitType;
    readonly date: string;
    readonly dye: boolean;
    readonly oneVisit: boolean;
  },
  service: { readonly minutes: number; readonly price: Price; readonly tier: string },
): Promise<{ readonly minutes: number; readonly price: Price; readonly dye?: Dye } | null> {
  if (!asked.dye) return service;
  const city = await cityOfPerson(db, asked.personId);
  const dye = await dyeFor(db, { kind: asked.type, tier: service.tier, on: asked.date, city });
  if (dye === null) return null;
  const held = withDye(service, dye);
  return asked.oneVisit ? { ...held, price: service.price } : held;
}

/**
 * For the batch that books a hold: the dye it was held with, now the visit's, agreed as it is booked; nothing for a
 * hold without one. A credit that pays for the visit pays for the dye too.
 */
export function bookedDye(db: D1Database, booked: { readonly holdId: string; readonly at: string }) {
  return db
    .prepare(
      `INSERT INTO appointment_dyes (appointment_id, added_at, added_from, minutes, amount, amount_ex_gst, gst_percent,
         agreed_at)
       SELECT appointment_id, ?2, 'booking', dye_minutes, CASE WHEN use_credit = 1 THEN 0 ELSE dye_amount END,
         CASE WHEN use_credit = 1 THEN 0 ELSE dye_amount_ex_gst END, dye_gst_percent, ?2
       FROM slot_holds WHERE id = ?1 AND state = 'booked' AND dye_minutes IS NOT NULL AND appointment_id IS NOT NULL
       ON CONFLICT (appointment_id) DO NOTHING`,
    )
    .bind(booked.holdId, booked.at);
}

/**
 * Dye booked with a consultation and fit in one visit, owed with the fit once the client chooses their hair system
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): at its price on the visit's day for the hair system fitted,
 * or as booked while dye has no price that day. Null for a visit without dye, with it taken off, or not a one visit.
 */
export async function dyeOwedWithFit(
  db: D1Database,
  visit: { readonly appointmentId: string; readonly tier: string; readonly day: string },
  city: string | null,
): Promise<Dye | null> {
  const [booked, priced] = await Promise.all([
    db
      .prepare(
        `SELECT d.minutes, d.amount, d.amount_ex_gst, d.gst_percent FROM appointment_dyes d
         JOIN appointments a ON a.id = d.appointment_id
         WHERE d.appointment_id = ?1 AND d.agreed_at IS NOT NULL AND d.removed_at IS NULL AND a.one_visit IS NOT NULL`,
      )
      .bind(visit.appointmentId)
      .first<{ minutes: number; amount: number; amount_ex_gst: number; gst_percent: number }>(),
    dyeFor(db, { kind: "first_fit", tier: visit.tier, on: visit.day, city }),
  ]);
  if (booked === null) return null;
  const { minutes, amount, amount_ex_gst, gst_percent } = booked;
  return { minutes, price: priced?.price ?? { amount, amount_ex_gst, gst_percent } };
}

/** For the batch that closes a one visit that fitted nothing: its dye falls away with the fit, and nothing is owed. */
export function dyeFallsAway(db: D1Database, appointmentId: string, at: string): D1PreparedStatement {
  return db
    .prepare("UPDATE appointment_dyes SET removed_at = COALESCE(removed_at, ?2) WHERE appointment_id = ?1")
    .bind(appointmentId, at);
}
