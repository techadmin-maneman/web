// A demo changed into a service of the client's own hair patch, as it is paid for
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): at the price it was changed at, which the client
// agrees to in their app, whatever the price book says since. The agreement and its payment link are written together,
// so neither stands without the other; Razorpay is then asked for the link (./payment-links.ts).

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { referenceLink } from "./payments.ts";

/** The kind of service a payment link `l` is for, as SQL: a first fit, or the service of the client's own hair patch. */
export const LINK_KIND = `CASE l.tier WHEN '${OWN_PATCH_TIER}' THEN 'service' ELSE 'first_fit' END`;

/**
 * The client agrees to the price their demo was changed at, with the line: kept on the visit under way, once, and only
 * for the price their app showed, with the link it is paid by. The visit agreed to now, whose link Razorpay is then
 * asked for; null for none.
 */
export async function agreeToPrice(
  db: D1Database,
  agreed: { readonly personId: string; readonly price: number; readonly now: Date },
): Promise<{ readonly appointmentId: string; readonly windowStart: string } | null> {
  const linkId = crypto.randomUUID();
  const at = agreed.now.toISOString();
  const written = await db.batch<{ appointmentId: string; windowStart: string }>([
    db
      .prepare(
        `INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, created_at, updated_at)
         SELECT ?1, c.appointment_id, '${OWN_PATCH_TIER}', c.amount, c.amount_ex_gst, c.gst_percent, ?4, ?4
         FROM changed_demos c JOIN appointments a ON a.id = c.appointment_id
         WHERE a.person_id = ?2 AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)}
           AND c.agreed_at IS NULL AND c.amount = ?3
         LIMIT 1 ON CONFLICT (appointment_id) WHERE add_on IS NULL DO NOTHING`,
      )
      .bind(linkId, agreed.personId, agreed.price, at),
    referenceLink(db, linkId, agreed.now),
    db
      .prepare(
        `UPDATE changed_demos SET agreed_at = ?2
         WHERE appointment_id = (SELECT appointment_id FROM payment_links WHERE id = ?1)
         RETURNING appointment_id AS appointmentId,
           (SELECT window_start FROM appointments WHERE id = appointment_id) AS windowStart`,
      )
      .bind(linkId, at),
  ]);
  return written[2]?.results[0] ?? null;
}
