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
}

const NOT_YET: OwnPatchAcceptance = { accepted_at: null, asked_at: null, asks: 0 };

/** Where the client's acceptance stands, and whether they were asked for it at this visit: an ask at an earlier one is none. */
export const ownPatchOf = async (
  db: D1Database,
  visit: { readonly personId: string; readonly appointmentId: string },
): Promise<OwnPatchAcceptance> =>
  (await db
    .prepare(
      `SELECT accepted_at, CASE WHEN asked_for = ?2 THEN asked_at END AS asked_at,
         CASE WHEN asked_for = ?2 THEN asks ELSE 0 END AS asks
       FROM own_patch_acceptances WHERE person_id = ?1`,
    )
    .bind(visit.personId, visit.appointmentId)
    .first<OwnPatchAcceptance>()) ?? NOT_YET;

/** Whether the visit is a service of the client's own patch they have yet to accept the line for. */
export const ownPatchAwaited = async (
  db: D1Database,
  visit: { readonly id: string; readonly personId: string; readonly type: VisitType; readonly tier: string | null },
): Promise<boolean> =>
  isOwnPatch(visit.type, visit.tier) &&
  (await ownPatchOf(db, { personId: visit.personId, appointmentId: visit.id })).accepted_at === null;

/**
 * What Home asks of a client with a service of their own patch to come or under way: whether they have accepted. Null
 * where none is.
 */
export async function ownPatchAsked(db: D1Database, personId: string): Promise<{ accepted: boolean } | null> {
  const row = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM own_patch_acceptances WHERE person_id = ?1 AND accepted_at IS NOT NULL) AS accepted
       FROM appointments a WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.type = 'service' AND a.tier = ?2
         AND ${statusIn("a.status", VISIT_LIVE)} LIMIT 1`,
    )
    .bind(personId, OWN_PATCH_TIER)
    .first<{ accepted: number }>();
  return row === null ? null : { accepted: row.accepted === 1 };
}

/** A technician's ask from the visit, under their phone's event: once however often it is sent, nothing once accepted. */
export async function askOwnPatch(
  db: D1Database,
  ask: { readonly personId: string; readonly appointmentId: string; readonly eventId: string; readonly now: Date },
): Promise<OwnPatchAcceptance> {
  await db
    .prepare(
      `INSERT INTO own_patch_acceptances (person_id, asked_at, asks, asked_for, ask_event_id) VALUES (?1, ?2, 1, ?3, ?4)
       ON CONFLICT (person_id) DO UPDATE SET asks = asks + 1, asked_at = excluded.asked_at,
         asked_for = excluded.asked_for, ask_event_id = excluded.ask_event_id
       WHERE accepted_at IS NULL AND ask_event_id IS NOT excluded.ask_event_id`,
    )
    .bind(ask.personId, ask.now.toISOString(), ask.appointmentId, ask.eventId)
    .run();
  return ownPatchOf(db, ask);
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
