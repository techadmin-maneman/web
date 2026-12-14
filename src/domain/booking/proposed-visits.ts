// A consultation a form asked for, which stands for the visit until one is on record: the latest lead with a date,
// and what it asked for. The Home card shows it (GET /api/me), and both the Home card and the console count it
// towards a client being a lead.

import type { VisitWindow } from "../../config/booking.ts";
import type { BookingWindow } from "../../config/scheduling.ts";
import type { Plan } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { askedWindowOf } from "./asked-windows.ts";

/** A booking a form left: the date it booked, the first form's rough window if it had one, and the city named. */
export interface ProposedBooking {
  readonly proposed_visit_date: string;
  readonly first_choice_window: VisitWindow | null;
  readonly city: string | null;
}

/** What a form's booking asked for. */
export interface Asked {
  readonly window: BookingWindow;
  /** Asked for with no slot held: ops confirm the time on WhatsApp. */
  readonly requested: boolean;
  readonly plan: Plan;
  /** The discount code typed on /book for a one visit; null for none. */
  readonly code: string | null;
}

/** Whether a hold is of a kind the forms book, in SQL. */
export const heldByForm = (hold: string): string =>
  `(${hold}.type = 'consultation' OR ${hold}.one_visit = 1 OR ${hold}.tier = '${OWN_PATCH_TIER}')`;

/** The plan a form's hold was made for, in SQL. */
export const planOfHold = (hold: string): string =>
  `CASE WHEN ${hold}.tier = '${OWN_PATCH_TIER}' THEN 'own_patch' WHEN ${hold}.one_visit = 1 THEN 'one_visit' ELSE 'consultation' END`;

/** The plan a request left for ops asked for, in SQL: never their own patch, which is booked paid or not at all. */
export const PLAN_OF_REQUEST = "CASE WHEN one_visit = 1 THEN 'one_visit' ELSE 'consultation' END";

/** The latest booking a form left with a date; null when none has. */
export function latestProposal(db: D1Database, personId: string): Promise<ProposedBooking | null> {
  return db
    .prepare(
      `SELECT proposed_visit_date, first_choice_window, city FROM leads
       WHERE person_id = ?1 AND proposed_visit_date IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId)
    .first<ProposedBooking>();
}

/**
 * The booking Home shows as the client's consultation: only while no visit of theirs is on record, and only until
 * its day has passed, when the client may book again.
 */
export async function standingProposal(
  db: D1Database,
  personId: string,
  booking: ProposedBooking | null,
  today: string,
): Promise<ProposedBooking | null> {
  if (booking === null) return null;
  if (booking.proposed_visit_date < today) return null;
  if (await hasVisit(db, personId)) return null;
  return booking;
}

async function hasVisit(db: D1Database, personId: string): Promise<boolean> {
  const visit = await db
    .prepare("SELECT 1 FROM appointments WHERE person_id = ?1 AND deleted_at IS NULL LIMIT 1")
    .bind(personId)
    .first();
  return visit !== null;
}

/**
 * What a booking asked for. A lead from the site's first form carries its own rough choice, and booked nothing: ops fixed the hour on
 * WhatsApp. A booking from the site's form asked on the slot it held or, while self-serve booking is off, on the
 * request ops confirm. Null when neither is found.
 */
export async function askedFor(db: D1Database, personId: string, booking: ProposedBooking): Promise<Asked | null> {
  if (booking.first_choice_window !== null) {
    return { window: askedWindowOf(booking.first_choice_window), requested: true, plan: "consultation", code: null };
  }
  const asked = await db
    .prepare(
      `SELECT asked, requested, plan, code FROM (
         SELECT requested_window AS asked, 1 AS requested, ${PLAN_OF_REQUEST} AS plan, discount_code AS code, created_at
           FROM consultation_requests
         WHERE person_id = ?1 AND requested_date = ?2
         UNION ALL
         SELECT h.window_label AS asked, 0 AS requested, ${planOfHold("h")} AS plan, NULL AS code, h.created_at
           FROM slot_holds h
         WHERE h.person_id = ?1 AND h.date = ?2 AND ${heldByForm("h")}
       ) ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId, booking.proposed_visit_date)
    .first<{ asked: BookingWindow; requested: number; plan: Plan; code: string | null }>();
  if (asked === null) return null;
  return { window: asked.asked, requested: asked.requested === 1, plan: asked.plan, code: asked.code };
}
