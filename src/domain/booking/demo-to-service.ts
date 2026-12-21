// A demo changed, at the visit, into a service of the hair patch the client came with
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md). The visit stays the one it is, with its check-in and
// its before photographs: its kind, its length from now and its price change, once, and the work done as a demo is done
// again as a service. Nothing starts until the client agrees, in their app, to our care line and the price.

import { indiaDate, indiaTime } from "../../lib/india-time.ts";
import { minuteOf, placedAt } from "../../policy/day-plan.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { bookedPatchStatements } from "../clients/current-patch.ts";
import { owedForChange } from "../money/changed-demos.ts";
import type { Price } from "../money/price-lookup.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { becomesServiceStatement } from "../visits/demo-becomes-service.ts";
import { visitUpkeep } from "../visits/visit-upkeep.ts";
import { bookableService } from "./bookable-service.ts";
import { loadDayPlans } from "./day-plans.ts";
import type { PricedService } from "./services.ts";
import { pinOfVisit, planRulesOf } from "./start-offers.ts";

/** Why a demo may not be changed. */
export type ServiceRefusal =
  /** Not this technician's demo under way, or the service is not on sale, or not to this client. */
  | "not_offered"
  /** The service would run past the end of their day, or into the drive to their next visit. */
  | "no_room";

export interface Asked {
  readonly technicianId: string;
  readonly jobId: string;
  readonly now: Date;
}

interface ServiceInstead {
  readonly personId: string;
  readonly service: PricedService;
  /** What the client would pay for it: nothing with a free service visit they hold. */
  readonly owed: Price;
  readonly endsAt: Date;
}

type Offered =
  { readonly ok: true; readonly instead: ServiceInstead } | { readonly ok: false; readonly refusal: ServiceRefusal };

/** A demo under way, worked and not closed: its own row, as SQL on appointments `a`. */
const DEMO_UNDER_WAY = `a.type = 'consultation' AND a.one_visit IS NULL AND a.status = 'in_progress'
  AND a.deleted_at IS NULL AND a.technician_draft = 0
  AND NOT EXISTS (SELECT 1 FROM visit_outcomes o WHERE o.appointment_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM job_events e WHERE e.appointment_id = a.id AND e.kind = 'outcome' AND e.superseded = 0)`;

export interface DemoRow {
  readonly person_id: string;
  readonly window_start: string;
  readonly service_pincode: string | null;
  readonly service_city: string | null;
}

/**
 * Whether the technician, at the door, has room for the service from now: clear of the end of their day, of leave, and
 * of the drive to their next visit. What came before it today is behind them, so it holds nothing back.
 */
export async function roomFromNow(
  db: D1Database,
  visit: DemoRow & { readonly id: string },
  asked: Asked,
  minutes: number,
): Promise<boolean> {
  const { technicianId, now } = asked;
  const today = indiaDate(now);
  const inputs = await readOpsInputs(db, now);
  const [plans, pin] = await Promise.all([
    loadDayPlans({
      db,
      technicianIds: [technicianId],
      from: today,
      to: today,
      now,
      inputs,
      leaving: { visitId: visit.id },
    }),
    pinOfVisit(db, { personId: visit.person_id, pincode: visit.service_pincode }),
  ]);
  const day = plans.day(technicianId, today);
  if (day === null) return false;
  const start = minuteOf(indiaTime(now));
  const fromNow = {
    ...day,
    opens: Math.min(day.opens, start),
    home: null,
    stops: day.stops.filter((stop) => stop.start > start),
  };
  return placedAt(fromNow, { minutes, pin, fit: false }, start, planRulesOf(inputs)) !== null;
}

/** The service a demo may be changed into, its price and when it would end; else why not. */
export async function serviceInsteadOf(db: D1Database, asked: Asked): Promise<Offered> {
  const { jobId, technicianId, now } = asked;
  const visit = await db
    .prepare(
      `SELECT a.person_id, a.window_start, a.service_pincode, a.service_city FROM appointments a
       WHERE a.id = ?1 AND a.technician_id = ?2 AND ${DEMO_UNDER_WAY}`,
    )
    .bind(jobId, technicianId)
    .first<DemoRow>();
  if (visit === null) return { ok: false, refusal: "not_offered" };
  const service = await bookableService(db, {
    kind: "service",
    tier: OWN_PATCH_TIER,
    on: indiaDate(new Date(visit.window_start)),
    city: visit.service_city,
    personId: visit.person_id,
  });
  // A link asks for money, so a service priced at nothing is none to change into.
  if (service === null || service.price.amount <= 0) return { ok: false, refusal: "not_offered" };
  if (!(await roomFromNow(db, { ...visit, id: jobId }, asked, service.minutes))) {
    return { ok: false, refusal: "no_room" };
  }
  const endsAt = new Date(now.getTime() + service.minutes * 60_000);
  const personId = visit.person_id;
  const { price: owed } = await owedForChange(db, { visitId: jobId, personId, listed: service.price, now });
  return { ok: true, instead: { personId, service, owed, endsAt } };
}

/**
 * A demo changed into the service: when, how long the service takes, and what the client pays for it in paise, GST
 * included: once agreed, their link's amount, or nothing with none.
 */
export interface ChangedDemo {
  readonly changed_at: string;
  readonly minutes: number;
  readonly price: number;
}

/** The change, where the visit, still this technician's, was changed already: a change asked again is answered as made. */
async function changedAlready(db: D1Database, asked: Asked): Promise<ChangedDemo | null> {
  const row = await db
    .prepare(
      `SELECT c.changed_at, c.minutes, c.amount, c.amount_ex_gst, c.gst_percent, c.agreed_at, a.person_id,
         (SELECT l.amount FROM payment_links l WHERE l.appointment_id = c.appointment_id AND l.add_on IS NULL) AS linked
       FROM changed_demos c JOIN appointments a ON a.id = c.appointment_id
       WHERE c.appointment_id = ?1 AND a.technician_id = ?2`,
    )
    .bind(asked.jobId, asked.technicianId)
    .first<
      Price & {
        changed_at: string;
        minutes: number;
        agreed_at: string | null;
        person_id: string;
        linked: number | null;
      }
    >();
  if (row === null) return null;
  const { changed_at: changedAt, minutes } = row;
  if (row.agreed_at !== null) return { changed_at: changedAt, minutes, price: row.linked ?? 0 };
  const change = { visitId: asked.jobId, personId: row.person_id, listed: row, now: asked.now };
  return { changed_at: changedAt, minutes, price: (await owedForChange(db, change)).price.amount };
}

/**
 * The demo changed into the service, once: asked again, as a tap after the phone stopped waiting for the first, it is
 * answered as changed. Every statement after the first writes only where that one did, at this moment.
 */
export async function changeToService(
  db: D1Database,
  asked: Asked,
): Promise<
  { readonly ok: true; readonly changed: ChangedDemo } | { readonly ok: false; readonly refusal: ServiceRefusal }
> {
  const before = await changedAlready(db, asked);
  if (before !== null) return { ok: true, changed: before };
  const offered = await serviceInsteadOf(db, asked);
  if (!offered.ok) return offered;
  const { jobId, technicianId, now } = asked;
  const { personId, service, endsAt } = offered.instead;
  const at = now.toISOString();
  const { amount, amount_ex_gst: exGst, gst_percent: gst } = service.price;
  const changed = "EXISTS (SELECT 1 FROM changed_demos WHERE appointment_id = ?1 AND changed_at = ?2)";
  await db.batch([
    db
      .prepare(
        `INSERT INTO changed_demos (appointment_id, changed_at, minutes, amount, amount_ex_gst, gst_percent)
         SELECT a.id, ?2, ?4, ?5, ?6, ?7 FROM appointments a
         WHERE a.id = ?1 AND a.technician_id = ?3 AND ${DEMO_UNDER_WAY}
         ON CONFLICT (appointment_id) DO NOTHING`,
      )
      .bind(jobId, at, technicianId, service.minutes, amount, exGst, gst),
    becomesServiceStatement(db, { visitId: jobId, at, endsAt: endsAt.toISOString() }),
    // The demo's own tasks are not the service's, which are done from the first.
    db
      .prepare(
        `UPDATE job_events SET superseded = 1, updated_at = ?2
         WHERE appointment_id = ?1 AND kind = 'checklist' AND superseded = 0 AND ${changed}`,
      )
      .bind(jobId, at),
    ...bookedPatchStatements(db, { personId, visitId: jobId, at }),
    ...visitUpkeep(db, { visits: [jobId] }, at),
  ]);
  // Lost to the visit's close, or to another tap of the same change, which made it.
  const made = await changedAlready(db, asked);
  return made === null ? { ok: false, refusal: "not_offered" } : { ok: true, changed: made };
}
