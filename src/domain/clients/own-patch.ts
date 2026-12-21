// Whether a client has accepted that we cannot guarantee a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md): once, in their own app, for every such service. A technician at the
// visit may ask, as they ask for a sign-off (../field/sign-offs.ts), and the visit's work does not start before it.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { isOwnPatch, OWN_PATCH_TIER, type OwnPatchWording } from "../../policy/own-patch.ts";

export interface OwnPatchAcceptance {
  readonly accepted_at: string | null;
  readonly asked_at: string | null;
  readonly asks: number;
  /**
   * On a demo changed into the service, the price they agree to with the line, in paise, GST included: agreed to at
   * this visit, whatever they accepted before (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md). Nothing
   * with a free service visit, less a discount code; once agreed, their link's amount, or nothing with none. Null on
   * one booked, which is paid for ahead.
   */
  readonly price: number | null;
}

/** When the client accepted, for the visit `visit`: at that visit itself where it was changed from a demo. */
const ACCEPTED_AT = (visit: string) =>
  `CASE WHEN EXISTS (SELECT 1 FROM changed_demos WHERE appointment_id = ${visit})
     THEN (SELECT agreed_at FROM changed_demos WHERE appointment_id = ${visit}) ELSE o.accepted_at END`;

/** A demo changed into the service: the price it was changed at, and, once agreed, the amount of its link, if any. */
export interface ChangedPrice {
  readonly amount: number;
  readonly amount_ex_gst: number;
  readonly gst_percent: number;
  readonly agreed: number;
  readonly linked: number | null;
}

/** The changed demo on visit `visit`, as columns named for ChangedPrice, each null where it is no changed demo. */
const CHANGED_COLUMNS = (visit: string) =>
  `c.amount, c.amount_ex_gst, c.gst_percent, c.agreed_at IS NOT NULL AS agreed,
   (SELECT l.amount FROM payment_links l WHERE l.appointment_id = ${visit} AND l.add_on IS NULL) AS linked`;

export type AcceptanceRow = Omit<OwnPatchAcceptance, "price"> & ChangedPrice;

/** Where the client's acceptance stands on the visit, with its changed demo's columns, each null for none. */
export const acceptanceOf = (db: D1Database, visit: { readonly personId: string; readonly appointmentId: string }) =>
  db
    .prepare(
      `SELECT ${ACCEPTED_AT("?2")} AS accepted_at, CASE WHEN o.asked_for = ?2 THEN o.asked_at END AS asked_at,
         CASE WHEN o.asked_for = ?2 THEN o.asks ELSE 0 END AS asks, ${CHANGED_COLUMNS("?2")}
       FROM (SELECT 1) LEFT JOIN own_patch_acceptances o ON o.person_id = ?1
         LEFT JOIN changed_demos c ON c.appointment_id = ?2`,
    )
    .bind(visit.personId, visit.appointmentId)
    .first<AcceptanceRow>();

/** Whether the visit is a service of the client's own patch they have yet to accept the line for. */
export const ownPatchAwaited = async (
  db: D1Database,
  visit: { readonly id: string; readonly personId: string; readonly type: VisitType; readonly tier: string | null },
): Promise<boolean> =>
  isOwnPatch(visit.type, visit.tier) &&
  ((await acceptanceOf(db, { personId: visit.personId, appointmentId: visit.id }))?.accepted_at ?? null) === null;

/**
 * Where the payment for a demo changed into the service stands: its link to pay, still to be made, paid, or agreed with
 * nothing to pay.
 */
export const CHANGED_PAYMENTS = ["to_pay", "no_link", "paid", "free"] as const;

/** What Home asks of a client with a service of their own patch to come or under way. */
export interface OwnPatchAsked {
  readonly accepted: boolean;
  /** A demo changed into the service: what they agree to pay, in paise, how long it takes, and its payment after. */
  readonly changed: {
    readonly price: number;
    readonly minutes: number;
    readonly payment: (typeof CHANGED_PAYMENTS)[number];
    readonly url: string | null;
  } | null;
}

export interface AskedRow extends ChangedPrice {
  accepted: number;
  id: string;
  minutes: number | null;
  url: string | null;
  paid_at: string | null;
}

/** The client's service of their own patch to come or under way, the one under way first, as a row; null for none. */
export function askedRowOf(db: D1Database, personId: string, now: Date): Promise<AskedRow | null> {
  return db
    .prepare(
      `SELECT ${ACCEPTED_AT("a.id")} IS NOT NULL AS accepted, a.id, ${CHANGED_COLUMNS("a.id")}, c.minutes,
         CASE WHEN l.closes_at > ?4 AND l.cancelled_at IS NULL THEN l.short_url END AS url, l.paid_at
       FROM appointments a LEFT JOIN own_patch_acceptances o ON o.person_id = a.person_id
         LEFT JOIN changed_demos c ON c.appointment_id = a.id LEFT JOIN payment_links l
           ON l.appointment_id = a.id AND l.add_on IS NULL
       WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.type = 'service' AND a.tier = ?2
         AND ${statusIn("a.status", VISIT_LIVE)}
       ORDER BY a.status = ?3 DESC, a.window_start LIMIT 1`,
    )
    .bind(personId, OWN_PATCH_TIER, "in_progress", now.toISOString())
    .first<AskedRow>();
}

/** A technician's ask from the visit, under their phone's event: once however often it is sent, nothing once accepted. */
export async function askOwnPatch(
  db: D1Database,
  ask: { readonly personId: string; readonly appointmentId: string; readonly eventId: string; readonly now: Date },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO own_patch_acceptances (person_id, asked_at, asks, asked_for, ask_event_id) VALUES (?1, ?2, 1, ?3, ?4)
       ON CONFLICT (person_id) DO UPDATE SET asks = asks + 1, asked_at = excluded.asked_at,
         asked_for = excluded.asked_for, ask_event_id = excluded.ask_event_id
       WHERE (accepted_at IS NULL
           OR EXISTS (SELECT 1 FROM changed_demos WHERE appointment_id = excluded.asked_for AND agreed_at IS NULL))
         AND ask_event_id IS NOT excluded.ask_event_id`,
    )
    .bind(ask.personId, ask.now.toISOString(), ask.appointmentId, ask.eventId)
    .run();
}

/** The client's own acceptance, from their app: the first stands, with its wording and its time. */
export async function acceptOwnPatch(
  db: D1Database,
  accepted: { readonly personId: string; readonly wording: OwnPatchWording; readonly now: Date },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO own_patch_acceptances (person_id, accepted_at, terms_version) VALUES (?1, ?2, ?3)
       ON CONFLICT (person_id) DO UPDATE SET accepted_at = excluded.accepted_at, terms_version = excluded.terms_version
       WHERE accepted_at IS NULL`,
    )
    .bind(accepted.personId, accepted.now.toISOString(), accepted.wording)
    .run();
}
