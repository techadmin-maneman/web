// A fitted one visit's price owed with no link: settled where nothing is left to pay, or owed by UPI at the visit while
// online payment is off; in either case only while the advance it is net of still counts
// (docs/decisions/0432-an-advance-on-the-fit.md).

import { oneVisitOwedAtVisit } from "../booking/hold-slot.ts";
import { queueMessageWhere } from "../messages/queued-messages.ts";
import { advanceStillFor, lessVisitAdvance, type VisitNet } from "./advance-links.ts";
import { fittedPrice } from "./fitted-price.ts";
import type { FittedVisit, LinkSent } from "./payment-links.ts";

/** A code or an advance changing as the visit's price is written makes the price be read again, this many times. */
export const LINK_TRIES = 3;

/**
 * A one visit a discount code made free: what the code took is fixed, nothing is owed, so no link and no task, and
 * the client is told on WhatsApp, once, as a paid visit's client is. The message is queued here and the sweeper sends
 * it within minutes, as it sends any the queue never had. The visit is marked as owing nothing, which settles an
 * invited friend's referral as a payment would (src/domain/referrals/referral-grants.ts). All of it only while the
 * advance it is net of still counts for the visit: it answers whether the visit owes nothing, and false sends the
 * caller to read the price again.
 */
export async function settleFree(db: D1Database, visit: FittedVisit, after: VisitNet, now: Date): Promise<boolean> {
  const told = await db
    .prepare("SELECT 1 FROM outbound_messages WHERE subject_id = ?1 AND kind = 'nothing_to_pay'")
    .bind(visit.appointmentId)
    .first();
  const at = now.toISOString();
  const message = {
    id: crypto.randomUUID(),
    personId: visit.personId,
    kind: "nothing_to_pay",
    subject: { kind: "appointment", id: visit.appointmentId },
    at,
  } as const;
  await db.batch([
    ...after.fix,
    db
      .prepare(
        `UPDATE appointments SET nothing_owed_at = COALESCE(nothing_owed_at, ?2)
         WHERE id = ?1 AND ${advanceStillFor("?3", "?1")}`,
      )
      .bind(visit.appointmentId, at, after.advance?.id ?? null),
    ...after.offVisit({ sql: "EXISTS (SELECT 1 FROM appointments WHERE id = ?2 AND nothing_owed_at = ?4)", by: at }),
    ...(told === null
      ? [queueMessageWhere(db, message, "EXISTS (SELECT 1 FROM appointments WHERE id = ?6 AND nothing_owed_at = ?2)")]
      : []),
  ]);
  const settled = await db
    .prepare("SELECT 1 FROM appointments WHERE id = ?1 AND nothing_owed_at IS NOT NULL")
    .bind(visit.appointmentId)
    .first();
  return settled !== null;
}

/**
 * A fitted one visit while online payment is off (docs/decisions/0209-paid-at-the-visit-by-upi.md): no link, but its
 * booking owes the product's price, less the visit's discount code, by UPI at the visit, as a paid visit ops booked
 * then does; ops record it once it is in the account. A code that leaves nothing to pay settles it, as with a link.
 * The price is written only while the advance it is net of still counts for the visit, else read again.
 */
export async function oweAtVisit(db: D1Database, visit: FittedVisit, now: Date): Promise<LinkSent> {
  const listed = await fittedPrice(db, visit);
  if (listed === null) return "unpriced";
  for (let tries = 0; tries < LINK_TRIES; tries += 1) {
    const after = await lessVisitAdvance(db, visit, listed, now);
    if (after.price.amount === 0) {
      if (await settleFree(db, visit, after, now)) return "free";
      continue;
    }
    const advance = after.advance?.id ?? null;
    const only = { sql: advanceStillFor("?6", "?1"), by: advance };
    await db.batch([
      ...after.fix,
      oneVisitOwedAtVisit(db, visit.appointmentId, after.price, { now, only }),
      ...after.offVisit(),
    ]);
    if (advance === null || (await advanceOfVisit(db, advance, visit.appointmentId))) return "at_visit";
  }
  return "unavailable";
}

/** Whether `advance` still counts for the visit, as the write of a price net of it asked. */
async function advanceOfVisit(db: D1Database, advance: string, appointmentId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT 1 WHERE ${advanceStillFor("?1", "?2")}`)
    .bind(advance, appointmentId)
    .first();
  return row !== null;
}
