// What each service is expected to use of the consumables (docs/decisions/0087-consumables-and-stock.md). Ops set it in
// the console, and the technician app reads it with the job. A job's use is kept in our records, never as a line of the
// client's invoice.

import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { type Refusal, refusal } from "../../lib/refusal.ts";
import { takesStep } from "../../policy/in-job-steps.ts";
import { allServices, serviceOf } from "../booking/services.ts";
import { auditStatement, type Written } from "../platform/audit.ts";

/** A service, as the console keeps it: a kind of visit at a tier (docs/decisions/0085-services-ops-can-edit.md). */
interface Service {
  readonly visitType: VisitType;
  readonly tier: string;
}

/** A service whose expected use ops set: with its name, and the day it is retired from, where it is. */
interface UsageService extends Service {
  readonly name: string;
  readonly retiredDate: string | null;
}

/**
 * Every service the console holds that uses the kit, in its order, retired ones too: a visit sold before its service
 * was retired is still done, and its technician's steppers still start at what the service uses. A consultation uses
 * nothing (docs/decisions/0240-consultation-rules-and-inches.md). A service's expected use is checked against these
 * rows; consumable_usage has no foreign key to them, since its table came first (migrations 0049 and 0050).
 */
export async function servicesForUse(db: D1Database): Promise<UsageService[]> {
  const usingKit = (await allServices(db)).filter((service) => takesStep("consumables", service.kind));
  return usingKit.map((service) => ({
    visitType: service.kind,
    tier: service.tier,
    name: service.name,
    retiredDate: service.retired_date,
  }));
}

/**
 * The service a job was sold as: its visit's own (appointments.tier), from the hold that booked it; its kind's
 * standard one where the visit names no other.
 */
export async function serviceOfJob(
  db: D1Database,
  job: { readonly id: string; readonly type: VisitType },
): Promise<Service> {
  const row = await db
    .prepare("SELECT tier FROM appointments WHERE id = ?1")
    .bind(job.id)
    .first<{ tier: string | null }>();
  return { visitType: job.type, tier: row?.tier ?? STANDARD_TIER };
}

/** One consumable a service is expected to use, and how many of its unit. */
interface Expected {
  readonly visitType: VisitType;
  readonly tier: string;
  readonly code: string;
  readonly quantity: number;
}

/** What every service is expected to use. */
export async function expectedUse(db: D1Database): Promise<Expected[]> {
  const { results } = await db
    .prepare(
      `SELECT u.visit_type, u.tier, u.consumable_code, u.quantity FROM consumable_usage u
       JOIN consumables c ON c.code = u.consumable_code
       ORDER BY u.visit_type, u.tier, c.name COLLATE NOCASE`,
    )
    .all<{ visit_type: VisitType; tier: string; consumable_code: string; quantity: number }>();
  return results.map((row) => ({
    visitType: row.visit_type,
    tier: row.tier,
    code: row.consumable_code,
    quantity: row.quantity,
  }));
}

/**
 * Sets what one service is expected to use, the whole list at once, with its
 * audit entry: a consumable left out is expected no more. Refused for a
 * consultation, which uses nothing, a service the console does not hold, a
 * consumable nobody added, or one named twice, each by the field a form can
 * point at. A retired service may still be
 * set: a visit sold before it was retired is still done.
 */
export async function setExpectedUse(
  db: D1Database,
  input: { readonly service: Service; readonly items: readonly { code: string; quantity: number }[] } & Written,
): Promise<{ readonly ok: true } | Refusal<"invalid_request">> {
  const { service, items } = input;
  if (!takesStep("consumables", service.visitType)) return refusal("invalid_request", ["visit_type"]);
  if ((await serviceOf(db, service.visitType, service.tier)) === null) return refusal("invalid_request", ["tier"]);
  // A hair system is fitted to the client, not used by the service: the piece step takes it (piece-use.ts). A tool is
  // never used up.
  const { results } = await db
    .prepare("SELECT code FROM consumables WHERE tool = 0 AND code NOT IN (SELECT code FROM hair_systems)")
    .all<{ code: string }>();
  const known = new Set(results.map((row) => row.code));
  const seen = new Set<string>();
  const fields = items.flatMap((item, index) => {
    const wrong = !known.has(item.code) || seen.has(item.code);
    seen.add(item.code);
    return wrong ? [`items.${String(index)}.code`] : [];
  });
  if (fields.length > 0) return refusal("invalid_request", fields);

  const at = input.now.toISOString();
  const codes = JSON.stringify(items.map((item) => item.code));
  await db.batch([
    auditStatement(
      db,
      {
        surface: "ops",
        actor: input.actor,
        action: "consumable.usage",
        subject: { kind: "service", id: `${service.visitType}/${service.tier}` },
        requestId: input.requestId,
        detail: Object.fromEntries(items.map((item) => [item.code, item.quantity])),
      },
      input.now,
    ),
    db
      .prepare(
        `DELETE FROM consumable_usage
         WHERE visit_type = ?1 AND tier = ?2 AND consumable_code NOT IN (SELECT value FROM json_each(?3))`,
      )
      .bind(service.visitType, service.tier, codes),
    ...items.map((item) =>
      db
        .prepare(
          `INSERT INTO consumable_usage (visit_type, tier, consumable_code, quantity, set_by, set_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT (visit_type, tier, consumable_code) DO UPDATE SET
             quantity = excluded.quantity, set_by = excluded.set_by, set_at = excluded.set_at`,
        )
        .bind(service.visitType, service.tier, item.code, item.quantity, input.actor.id, at),
    ),
  ]);
  return { ok: true };
}

/** A consumable as the technician's step offers it: its words, its unit, and what this job's service expects. */
interface Offered {
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  /** How many the service is expected to use; nought for one it lists no use for. */
  readonly expected: number;
  /** How many the technician's kit holds, by its ledger; below nought where more was used than it held. */
  readonly in_kit: number;
}

/**
 * One of its consumable for each add-on the job holds, agreed to and not taken off, by consumable
 * (docs/decisions/0431-add-ons.md): expected of the job as its service's own use is, `job` the placeholder of its ID.
 */
export const addOnUse = (job: string): string => `SELECT o.consumable AS code, COUNT(*) AS quantity
  FROM appointment_add_ons d JOIN add_ons o ON o.code = d.add_on
  WHERE d.appointment_id = ${job} AND d.agreed_at IS NOT NULL AND d.removed_at IS NULL AND o.consumable IS NOT NULL
  GROUP BY o.consumable`;

/**
 * Every consumable the technician may record on a job, those its service
 * and its add-ons expect first, each with the quantity its stepper starts at. Nothing
 * retired by the job's day is offered, no tool, and no hair system: the piece step takes the one fitted.
 */
export async function offeredForJob(
  db: D1Database,
  service: Service,
  job: { readonly id: string; readonly today: string; readonly kit: string },
): Promise<Offered[]> {
  const { results } = await db
    .prepare(
      `SELECT c.code, c.name, c.unit, COALESCE(u.quantity, 0) + COALESCE(x.quantity, 0) AS expected,
         COALESCE((SELECT b.quantity FROM stock_balances b WHERE b.consumable_code = c.code AND b.place = ?4), 0) AS in_kit
       FROM consumables c
       LEFT JOIN consumable_usage u ON u.consumable_code = c.code AND u.visit_type = ?1 AND u.tier = ?2
       LEFT JOIN (${addOnUse("?5")}) x ON x.code = c.code
       WHERE (c.retired_date IS NULL OR c.retired_date > ?3) AND c.tool = 0
         AND c.code NOT IN (SELECT code FROM hair_systems)
       ORDER BY expected = 0, c.name COLLATE NOCASE`,
    )
    .bind(service.visitType, service.tier, job.today, job.kit, job.id)
    .all<Offered>();
  return results;
}
